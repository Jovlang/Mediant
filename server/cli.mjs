#!/usr/bin/env node
// Mediant local server. Serves the built UI and local Org files over localhost
// with read/write access and change notifications.
//
// Default source:  ./Mediant.org
// Explicit file:   mediant ~/org/todo.org
// Directory target: mediant ~/org/
//   Reads top-level .org files and defaults new captures to ~/org/inbox.org.

import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const DEFAULT_SOURCE_FILE = "Mediant.org";

const HELP = `Usage: mediant [file.org | directory] [options]

Serve the Mediant agenda UI against an Org file or directory.

  Default:           mediant
                     uses ./Mediant.org
  Explicit file:     mediant ~/org/todo.org
  Directory target:  mediant ~/org/
                     reads top-level .org files

  New notes, tasks and events default to inbox.org beside the selected
  file or in the selected directory (~/org/inbox.org in the example).
  The default filing destination is the selected file or Mediant.org
  in directory mode.

Options:
  --port N        Port to listen on (default: 4242)
  --daemon        Fork to background and print the PID
  --help, -h      Show this message

Stop a daemonised instance with: kill <pid>
`;

function die(msg) {
  console.error(msg);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { target: null, port: 4242, daemon: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      console.log(HELP);
      process.exit(0);
    } else if (a === "--daemon") {
      args.daemon = true;
    } else if (a === "--port") {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v <= 0 || v > 65535) die("--port requires a valid port number");
      args.port = v;
    } else if (a.startsWith("-")) {
      die(`Unknown option: ${a}\n\n${HELP}`);
    } else if (args.target === null) {
      args.target = a;
    } else {
      die(`Unexpected argument: ${a}`);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "..", "dist");
if (!fs.existsSync(distDir) || !fs.existsSync(path.join(distDir, "index.html"))) {
  die(`No build found at ${distDir}\nRun: npm run build`);
}

const selectedPath = path.resolve(args.target ?? DEFAULT_SOURCE_FILE);
const targetPath = path.basename(selectedPath) === "inbox.org" && !fs.statSync(selectedPath, { throwIfNoEntry: false })?.isDirectory()
  ? path.join(path.dirname(selectedPath), DEFAULT_SOURCE_FILE) : selectedPath;
const draftScope = createHash("sha256").update(targetPath).digest("hex");
const targetStat = fs.statSync(targetPath, { throwIfNoEntry: false });
const directoryMode = args.target !== null && targetStat?.isDirectory() === true;
const sourceDir = directoryMode ? targetPath : path.dirname(targetPath);

const inboxPath = path.join(sourceDir, "inbox.org");
const recoveryPath = path.join(sourceDir, ".mediant-refile");
if (!directoryMode) {
  if (!targetPath.endsWith(".org")) die(`Source must be an .org file: ${targetPath}`);
  if (!fs.statSync(sourceDir, { throwIfNoEntry: false })?.isDirectory()) {
    die(`Source directory not found: ${sourceDir}`);
  }
  if (targetStat && !targetStat.isFile()) die(`Not a regular file: ${targetPath}`);
  if (!targetStat) fs.writeFileSync(targetPath, "", { flag: "a" });
}

// Wait for the actual listener, including all startup work in the child.
if (args.daemon && !process.env.MEDIANT_CHILD) {
  const childArgs = process.argv.slice(1).filter((a) => a !== "--daemon");
  const child = spawn(process.execPath, childArgs, {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    env: { ...process.env, MEDIANT_CHILD: "1" },
  });
  child.once("error", error => die(error.message));
  child.once("exit", (code, signal) => die(`mediant: startup failed (${signal ?? code})`));
  const message = await new Promise(resolve => child.once("message", resolve));
  if (message !== "ready") die(message.error);
  child.disconnect();
  child.unref();
  console.log(`mediant: started in background (pid ${child.pid})`);
  console.log(`mediant: http://localhost:${args.port}`);
  console.log(`mediant: stop with: kill ${child.pid}`);
  process.exit(0);
}
process.title = "mediant";

const MIME = {
  ".webmanifest": "application/manifest+json",
  ".html": "text/html; charset=utf-8",
  ".js":   "application/javascript; charset=utf-8",
  ".mjs":  "application/javascript; charset=utf-8",
  ".css":  "text/css; charset=utf-8",
  ".svg":  "image/svg+xml",
  ".png":  "image/png",
  ".jpg":  "image/jpeg",
  ".ico":  "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

const MAX_BODY_BYTES = 16 * 1024 * 1024;

const sseClients = new Set();
let changeSerial = 0;

function sourcePaths() {
  if (!directoryMode) return [targetPath, inboxPath];
  return fs.readdirSync(sourceDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".org"))
    .map(entry => path.join(sourceDir, entry.name))
    .sort();
}

function documentVersion(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readDocument(file) {
  const noFollow = directoryMode || file === inboxPath;
  const flags = fs.constants.O_RDONLY | fs.constants.O_NONBLOCK
    | (noFollow ? fs.constants.O_NOFOLLOW : 0);
  let fd;
  try {
    fd = fs.openSync(file, flags);
    const stat = fs.fstatSync(fd, { bigint: true });
    if (stat.isFile()) {
      const bytes = fs.readFileSync(fd);
      return { bytes, version: documentVersion(bytes), stat };
    }
  } catch (e) {
    if (e.code !== "ENOENT" && !(noFollow && e.code === "ELOOP")) throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return { bytes: Buffer.alloc(0), version: "", stat: null };
}

class InvalidEncoding extends Error {
  constructor(file) {
    super("Invalid UTF-8 in " + path.basename(file));
    this.file = path.basename(file);
  }
}

function rejectEncoding(res, name) {
  res.writeHead(422, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error: "invalid-utf8", path: name }));
}

function readSource(file) {
  const { bytes, version } = readDocument(file);
  if (!isUtf8(bytes)) throw new InvalidEncoding(file);
  return { content: bytes.toString("utf8"), version };
}

function readSources() {
  if (!directoryMode) {
    const inboxSource = readSource(inboxPath);
    return { ...readSource(targetPath), ...(inboxSource.version && { inboxSource }) };
  }
  const files = sourcePaths().flatMap(file => {
    const source = readSource(file);
    return source.version ? [{ path: path.basename(file), ...source }] : [];
  });
  return { files, inbox: DEFAULT_SOURCE_FILE };
}

// Always check directory membership, even when a rename only reports one name.
// Reuse unchanged paths only for notifications, never for GET or PUT.
function sourceVersions(previous = new Map(), dirty = null) {
  const versions = new Map();
  for (const file of sourcePaths()) {
    const cached = dirty && !dirty.has(file) ? previous.get(file) : undefined;
    const version = cached ?? readDocument(file).version;
    if (version) versions.set(file, version);
  }
  return versions;
}

let watchedVersions = sourceVersions();

let push;
if (process.env.MEDIANT_VAPID_SUBJECT) {
  const { createPush } = await import("./push.mjs");
  const { plan } = await import("../dist/server/server.js");
  push = createPush({
    directory: process.env.MEDIANT_PUSH_DIR || path.join(os.homedir(), ".mediant", "push"),
    target: targetPath, subject: process.env.MEDIANT_VAPID_SUBJECT, readSources, plan,
  });
}

function checkReminders() {
  push?.tick().catch(() => console.warn("mediant: could not refresh push reminders"));
}

function broadcastChange() {
  checkReminders();
  changeSerial += 1;
  for (const res of sseClients) {
    try { res.write(`data: ${changeSerial}\n\n`); } catch {}
  }
}

let watchTimer = null;
const dirtyFiles = new Set();
let rescan = false;
function startWatcher(directory, isSourceName) {
  try {
    fs.watch(directory, { recursive: false }, (_event, name) => {
      if (name && !isSourceName(name)) return;
      if (!name) rescan = true;
      else dirtyFiles.add(directoryMode || (directory === sourceDir && name === "inbox.org") ? path.join(directory, name) : targetPath);
      if (watchTimer) clearTimeout(watchTimer);
      watchTimer = setTimeout(() => {
        try {
          const versions = sourceVersions(watchedVersions, rescan ? null : dirtyFiles);
          dirtyFiles.clear();
          rescan = false;
          if (versions.size === watchedVersions.size
            && [...versions].every(([file, version]) => watchedVersions.get(file) === version)) return;
          watchedVersions = versions;
          broadcastChange();
        } catch {}
      }, 100);
    });
  } catch (e) {
    console.warn(`mediant: file watch unavailable (${e.message}) — external edits won't push`);
  }
}

startWatcher(sourceDir, directoryMode ? name => name.endsWith(".org") : name => name === path.basename(targetPath) || name === "inbox.org");
if (!directoryMode) {
  // An explicitly selected symlink can point to a file in another directory.
  const realSource = fs.realpathSync(targetPath);
  if (realSource === inboxPath) die("Choose an agenda file distinct from inbox.org");
  if (realSource !== targetPath) {
    startWatcher(path.dirname(realSource), name => name === path.basename(realSource));
  }
}

// Metadata only tells us when to repeat the byte check before committing.
// Never use a watcher snapshot to authorize a write.
function sameSnapshot(a, b) {
  return b?.isFile() && a.dev === b.dev && a.ino === b.ino
    && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && a.size === b.size;
}

function writeSource(file, bytes, expected, current) {
  const version = documentVersion(bytes);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      // Resolve only explicitly selected symlinks. Stage on the same filesystem.
      const destination = !directoryMode && file !== inboxPath && current.stat ? fs.realpathSync(file) : file;
      const tempDir = fs.mkdtempSync(path.join(path.dirname(destination), ".mediant-"));
      const tempFile = path.join(tempDir, "source");
      try {
        fs.writeFileSync(tempFile, bytes);
        if (!current.stat) {
          // Exclusive creation cannot overwrite a newly arrived file or link.
          fs.linkSync(tempFile, destination);
          return { version };
        }
        fs.accessSync(destination, fs.constants.W_OK);
        fs.chmodSync(tempFile, Number(current.stat.mode & 0o777n));
        const selected = destination === file || sameSnapshot(current.stat, fs.statSync(file, { bigint: true }));
        if (selected && sameSnapshot(current.stat, fs.lstatSync(destination, { bigint: true }))) {
          fs.renameSync(tempFile, destination);
          return { version };
        }
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch (e) {
      if (e.code === "EEXIST" && !current.stat) {
        return { version: readDocument(file).version, conflict: true };
      }
      if (e.code !== "ENOENT") throw e;
    }
    // The path changed during staging. Retry identical replacements with
    // their own permissions, but never carry a stale edit onto new content.
    current = readDocument(file);
    if (current.version !== expected) return { version: current.version, conflict: true };
  }
  throw new Error("Source changed repeatedly during save");
}

// Keep a private recovery copy until both replacements have succeeded.
// Never undo a write over a concurrent editor's changes. A leftover record
// blocks retries and is surfaced on GET, including after a process restart.
function commitRefile(file, current, bytes, sourceFile, sourceDoc, remaining) {
  const record = { source: sourceFile, destination: file, before: current.version, after: documentVersion(bytes),
    inbox: sourceDoc.bytes.toString("base64"), remaining: documentVersion(remaining) };
  fs.writeFileSync(recoveryPath, JSON.stringify(record), { flag: "wx", mode: 0o600 });
  const saved = writeSource(file, bytes, current.version, current);
  if (saved.conflict) {
    fs.unlinkSync(recoveryPath);
    return null;
  }
  if (readDocument(file).version !== saved.version) return null;
  const removed = writeSource(sourceFile, remaining, sourceDoc.version, sourceDoc);
  if (removed.conflict || readDocument(file).version !== saved.version || readDocument(sourceFile).version !== removed.version) return null;
  fs.unlinkSync(recoveryPath);
  return { version: saved.version, inboxVersion: removed.version };
}

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }
  if (urlPath === "/") urlPath = "/index.html";
  const resolved = path.resolve(distDir, "." + urlPath);
  if (!resolved.startsWith(distDir + path.sep) && resolved !== distDir) {
    res.writeHead(403); res.end(); return;
  }
  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  });
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > limit) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const bytes = Buffer.concat(chunks);
      if (!isUtf8(bytes)) return reject(new SyntaxError("invalid UTF-8"));
      resolve(bytes.toString("utf8"));
    });
    req.on("error", reject);
  });
}

// Match the public authority including any non-default port. Proxies
// must pass the original Host through to the listener.
const allowedHosts = new Set([
  `localhost:${args.port}`, `127.0.0.1:${args.port}`,
  ...(args.port === 80 ? ["localhost", "127.0.0.1"] : []),
  ...(process.env.MEDIANT_ALLOWED_HOSTS ?? "").toLowerCase().split(",").map(host => host.trim()).filter(Boolean),
]);

const server = http.createServer(async (req, res) => {
  const host = req.headers.host?.toLowerCase();
  const origin = req.headers.origin?.toLowerCase();
  if (!allowedHosts.has(host) || (origin !== undefined && origin !== `http://${host}` && origin !== `https://${host}`)) {
    res.writeHead(403).end();
    return;
  }
  const url = (req.url ?? "/").split("?")[0];

  const pushTest = url === "/api/push/test" && req.method === "POST";
  if (push && (pushTest || (url === "/api/push" && ["PUT", "DELETE"].includes(req.method)))) {
    if (req.headers["content-type"] !== "application/json"
      || (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")) {
      res.writeHead(403).end();
      return;
    }
    try {
      const data = JSON.parse(await readBody(req, 8192));
      if (pushTest) res.writeHead(await push.sendTest(data)).end();
      else res.writeHead(push.update(req.method, data) ? 204 : 400).end();
    } catch (error) {
      res.writeHead(error instanceof SyntaxError ? 400 : 500).end();
    }
    return;
  }

  if (url === "/api/source" && req.method === "GET") {
    res.setHeader("Mediant-Draft-Scope", draftScope);
    if (!directoryMode) res.setHeader("Mediant-Source-Name", encodeURIComponent(path.basename(targetPath)));
    if (fs.existsSync(recoveryPath)) res.setHeader("Mediant-Refile-Recovery", "required");
    if (push) res.setHeader("Mediant-Push-Key", push.publicKey);
    try {
      const body = JSON.stringify(readSources());
      console.log(`mediant: read  ${new Date().toISOString()}  ${targetPath}`);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(body);
    } catch (e) {
      if (e instanceof InvalidEncoding) return rejectEncoding(res, e.file);
      res.writeHead(500); res.end(`read failed: ${e.message}`);
    }
    return;
  }

  const refile = url === "/api/refile" && req.method === "POST";
  if (refile || (url === "/api/source" && req.method === "PUT")) {
    if (req.headers["mediant-draft-scope"] && req.headers["mediant-draft-scope"] !== draftScope) {
      res.writeHead(412).end("source target changed");
      return;
    }
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      res.writeHead(415).end("expected application/json");
      return;
    }
    try {
      let payload;
      try {
        payload = JSON.parse(await readBody(req));
      } catch {
        res.writeHead(400); res.end("invalid JSON");
        return;
      }
      const { content, version } = payload ?? {};
      if ((!refile && typeof content !== "string") || typeof version !== "string") {
        res.writeHead(400); res.end("missing content or version");
        return;
      }

      let file = payload.path === "inbox.org" ? inboxPath : targetPath;
      if (!directoryMode && payload.path && file !== inboxPath) {
        res.writeHead(400).end("unknown file");
        return;
      }
      if (directoryMode) {
        const name = payload.path;
        if (typeof name !== "string" || !name.endsWith(".org") || path.basename(name) !== name
          || name.includes("\0")) {
          res.writeHead(400); res.end("expected a top-level .org filename");
          return;
        }
        file = path.join(sourceDir, name);
      }

      // Finish module loading before taking either snapshot. From here
      // through both replacements no other HTTP request can interleave.
      const operations = refile ? await import("../dist/server/server.js") : null;
      const current = readDocument(file);
      if (version !== current.version) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ version: current.version }));
        return;
      }
      if (directoryMode && !current.stat && payload.path !== DEFAULT_SOURCE_FILE && file !== inboxPath) {
        res.writeHead(404); res.end("source file not found");
        return;
      }

      if (refile) {
        const sourceVersion = payload.sourceVersion ?? payload.inboxVersion;
        if ((file === inboxPath && payload.action?.kind !== "move") || typeof sourceVersion !== "string") {
          res.writeHead(400).end("invalid refile");
          return;
        }
        let sourceFile = inboxPath;
        if (!directoryMode && payload.sourcePath === "" && file === inboxPath) {
          sourceFile = targetPath;
        } else if (payload.sourcePath !== undefined && payload.sourcePath !== "inbox.org") {
          const name = payload.sourcePath;
          if (!directoryMode || typeof name !== "string" || !name.endsWith(".org") ||
              path.basename(name) !== name || name.includes("\0") || payload.action?.kind !== "move") {
            res.writeHead(400).end("invalid source");
            return;
          }
          sourceFile = path.join(sourceDir, name);
        }
        const sourceDoc = readDocument(sourceFile);
        if (!sourceDoc.stat || sourceDoc.version !== sourceVersion ||
            (current.stat && current.stat.dev === sourceDoc.stat.dev && current.stat.ino === sourceDoc.stat.ino)) {
          res.writeHead(409).end("source changed or aliases destination");
          return;
        }
        if (fs.existsSync(recoveryPath)) {
          res.writeHead(409).end("check .mediant-refile before retrying");
          return;
        }
        let result;
        try {
          const decode = bytes => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
          result = operations.refileSubtree(decode(sourceDoc.bytes), payload.line, decode(current.bytes), payload.action);
        } catch {
          res.writeHead(400).end("invalid subtree or destination");
          return;
        }
        if (Buffer.byteLength(result.destination) > 4 * 1024 * 1024) {
          res.writeHead(413).end("destination too large");
          return;
        }
        const moved = commitRefile(file, current, Buffer.from(result.destination), sourceFile, sourceDoc, Buffer.from(result.inbox));
        if (!moved) {
          res.writeHead(409).end("refile conflict");
          return;
        }
        watchedVersions.set(file, moved.version);
        watchedVersions.set(sourceFile, moved.inboxVersion);
        broadcastChange();
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ...moved, ...result }));
        return;
      }
      // A matching digest can also come from a conflict response, without a successful GET.
      if (!isUtf8(current.bytes)) return rejectEncoding(res, path.basename(file));
      if (!content.isWellFormed()) return res.writeHead(400).end("invalid Unicode content");
      const bytes = Buffer.from(content, "utf8");
      const result = current.stat && current.bytes.equals(bytes)
        ? { version: current.version }
        : writeSource(file, bytes, version, current);
      if (result.conflict) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ version: result.version }));
        return;
      }

      if (watchedVersions.get(file) !== result.version) {
        watchedVersions.set(file, result.version);
        broadcastChange();
      }
      console.log(`mediant: write ${new Date().toISOString()}  ${file}  ${content.length} bytes`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ version: result.version, combined: String(changeSerial) }));
    } catch (e) {
      res.writeHead(500); res.end(`write failed: ${e.message}`);
    }
    return;
  }

  if (url === "/api/events" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`data: ${changeSerial}\n\n`);
    sseClients.add(res);
    const ping = setInterval(() => {
      try { res.write(": ping\n\n"); } catch {}
    }, 30000);
    req.on("close", () => {
      clearInterval(ping);
      sseClients.delete(res);
    });
    return;
  }

  if (req.method === "GET") { serveStatic(req, res); return; }

  res.writeHead(405, { Allow: "GET, PUT, POST" });
  res.end();
});

server.on("error", (e) => {
  const error = e.code === "EADDRINUSE" ? `Port ${args.port} is in use` : `server error: ${e.message}`;
  if (process.env.MEDIANT_CHILD && process.connected) {
    process.send({ error }, () => process.exit(1));
  } else die(error);
});

server.listen(args.port, "127.0.0.1", () => {
  if (push) {
    checkReminders();
    setInterval(checkReminders, 15000).unref();
  }
  if (process.env.MEDIANT_CHILD && process.connected) process.send("ready");
  if (!process.env.MEDIANT_CHILD) {
    console.log(`mediant: serving ${targetPath}`);
    console.log(`mediant: http://localhost:${args.port}`);
  }
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
