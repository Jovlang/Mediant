#!/usr/bin/env node
// Mediant local server. Serves the built UI and local Org files over localhost
// with read/write access and change notifications.
//
// Default source:  ./Mediant.org
// Explicit file:   mediant ~/org/todo.org
// Directory target: mediant ~/org/
//   Reads top-level .org files and captures new entries to ~/org/Mediant.org.

import http from "node:http";
import net from "node:net";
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
                     captures new entries in ~/org/Mediant.org

Options:
  --port N        Port to listen on (default: 4242)
  --daemon        Fork to background and print the PID
  --help, -h      Show this message

Stop a daemonised instance with: pkill mediant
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

const targetPath = path.resolve(args.target ?? DEFAULT_SOURCE_FILE);
const targetStat = fs.statSync(targetPath, { throwIfNoEntry: false });
const directoryMode = args.target !== null && targetStat?.isDirectory() === true;
const sourceDir = directoryMode ? targetPath : path.dirname(targetPath);

if (!directoryMode) {
  if (!targetPath.endsWith(".org")) die(`Source must be an .org file: ${targetPath}`);
  if (!fs.statSync(sourceDir, { throwIfNoEntry: false })?.isDirectory()) {
    die(`Source directory not found: ${sourceDir}`);
  }
  if (targetStat && !targetStat.isFile()) die(`Not a regular file: ${targetPath}`);
  if (!targetStat) fs.writeFileSync(targetPath, "", { flag: "a" });
}

function probePort(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", (e) => resolve(e.code === "EADDRINUSE" ? "in-use" : "error"));
    probe.once("listening", () => probe.close(() => resolve("free")));
    probe.listen(port, "127.0.0.1");
  });
}

// Daemon mode: re-exec ourselves detached with the flag stripped and exit.
if (args.daemon && !process.env.MEDIANT_CHILD) {
  const status = await probePort(args.port);
  if (status === "in-use") {
    die(`mediant: port ${args.port} is already in use — another daemon may already be running`);
  }
  const childArgs = process.argv.slice(1).filter((a) => a !== "--daemon");
  const child = spawn(process.execPath, childArgs, {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, MEDIANT_CHILD: "1" },
  });
  child.unref();
  console.log(`mediant: started in background (pid ${child.pid})`);
  console.log(`mediant: http://localhost:${args.port}`);
  console.log(`mediant: stop with: pkill mediant`);
  process.exit(0);
}

process.title = "mediant";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "..", "dist");
if (!fs.existsSync(distDir) || !fs.existsSync(path.join(distDir, "index.html"))) {
  die(`No build found at ${distDir}\nRun: npm run build`);
}

const MIME = {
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
  if (!directoryMode) return [targetPath];
  return fs.readdirSync(sourceDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".org"))
    .map(entry => path.join(sourceDir, entry.name))
    .sort();
}

function sourceStat(file) {
  const options = { bigint: directoryMode, throwIfNoEntry: false };
  const stat = directoryMode ? fs.lstatSync(file, options) : fs.statSync(file, options);
  return stat?.isFile() ? stat : null;
}

function fileVersion(stat) {
  if (!stat) return "";
  // Directory tokens also detect replacement with another file at the same mtime.
  if (directoryMode) return `${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}`;
  return String(stat.mtimeMs);
}

function readSource(file) {
  const flags = fs.constants.O_RDONLY | fs.constants.O_NONBLOCK
    | (directoryMode ? fs.constants.O_NOFOLLOW : 0);
  let fd;
  try {
    fd = fs.openSync(file, flags);
    const stat = fs.fstatSync(fd, { bigint: directoryMode });
    if (stat.isFile()) {
      return { content: fs.readFileSync(fd, "utf-8"), version: fileVersion(stat) };
    }
  } catch (e) {
    if (e.code !== "ENOENT" && !(directoryMode && e.code === "ELOOP")) throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return { content: "", version: "" };
}

function readSources() {
  if (!directoryMode) return readSource(targetPath);
  const files = sourcePaths().flatMap(file => {
    const source = readSource(file);
    return source.version ? [{ path: path.basename(file), ...source }] : [];
  });
  return { files, inbox: DEFAULT_SOURCE_FILE };
}

function sourceVersions() {
  const versions = new Map();
  for (const file of sourcePaths()) {
    const version = fileVersion(sourceStat(file));
    if (version) versions.set(file, version);
  }
  return versions;
}

let watchedVersions = sourceVersions();

function broadcastChange() {
  changeSerial += 1;
  for (const res of sseClients) {
    try { res.write(`data: ${changeSerial}\n\n`); } catch {}
  }
}

let watchTimer = null;
function startWatcher(directory, isSourceName) {
  try {
    fs.watch(directory, { recursive: false }, (_event, name) => {
      if (name && !isSourceName(name)) return;
      if (watchTimer) clearTimeout(watchTimer);
      watchTimer = setTimeout(() => {
        try {
          const versions = sourceVersions();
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

startWatcher(sourceDir, directoryMode ? name => name.endsWith(".org") : name => name === path.basename(targetPath));
if (!directoryMode) {
  // An explicitly selected symlink can point to a file in another directory.
  const realSource = fs.realpathSync(targetPath);
  if (realSource !== targetPath) {
    startWatcher(path.dirname(realSource), name => name === path.basename(realSource));
  }
}

function writeDirectorySource(file, content, stat) {
  if (stat) fs.accessSync(file, fs.constants.W_OK);
  const tempDir = fs.mkdtempSync(path.join(sourceDir, ".mediant-"));
  const tempFile = path.join(tempDir, "source");
  try {
    fs.writeFileSync(tempFile, content, "utf-8");
    if (stat) fs.chmodSync(tempFile, Number(stat.mode & 0o777n));

    const version = fileVersion(sourceStat(file));
    if (version !== fileVersion(stat)) return { version, conflict: true };
    if (stat) {
      fs.renameSync(tempFile, file);
    } else {
      try {
        fs.linkSync(tempFile, file);
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        return { version: fileVersion(sourceStat(file)), conflict: true };
      }
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  return { version: fileVersion(sourceStat(file)) };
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

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = (req.url ?? "/").split("?")[0];

  if (url === "/api/source" && req.method === "GET") {
    try {
      const body = JSON.stringify(readSources());
      console.log(`mediant: read  ${new Date().toISOString()}  ${targetPath}`);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(body);
    } catch (e) {
      res.writeHead(500); res.end(`read failed: ${e.message}`);
    }
    return;
  }

  if (url === "/api/source" && req.method === "PUT") {
    try {
      const rawBody = await readBody(req);
      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        res.writeHead(400); res.end("invalid JSON");
        return;
      }
      const { content, version } = payload ?? {};
      if (typeof content !== "string" || typeof version !== "string") {
        res.writeHead(400); res.end("missing content or version");
        return;
      }

      let file = targetPath;
      if (directoryMode) {
        const name = payload.path;
        if (typeof name !== "string" || !name.endsWith(".org") || path.basename(name) !== name
          || name.includes("\0")) {
          res.writeHead(400); res.end("expected a top-level .org filename");
          return;
        }
        file = path.join(sourceDir, name);
      }

      const stat = sourceStat(file);
      const onDisk = fileVersion(stat);
      if (version !== onDisk) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ version: onDisk }));
        return;
      }
      if (directoryMode && !stat && payload.path !== DEFAULT_SOURCE_FILE) {
        res.writeHead(404); res.end("source file not found");
        return;
      }

      let result;
      if (directoryMode) {
        result = writeDirectorySource(file, content, stat);
      } else {
        fs.writeFileSync(file, content, "utf-8");
        result = { version: fileVersion(sourceStat(file)) };
      }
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

  res.writeHead(405, { Allow: "GET, PUT" });
  res.end();
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") die(`Port ${args.port} is in use`);
  die(`server error: ${e.message}`);
});

server.listen(args.port, "127.0.0.1", () => {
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
