// @ts-nocheck

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const distDir = path.join(repoRoot, "dist");
const distIndex = path.join(distDir, "index.html");

let createdDistFixture = false;
const runningServers: Array<() => Promise<void>> = [];

beforeAll(async () => {
  const { build } = await import("vite");
  await build({ logLevel: "silent", build: { ssr: "src/server.ts", outDir: "dist/server" } });
  if (!existsSync(distIndex)) {
    await fs.mkdir(distDir, { recursive: true });
    await fs.writeFile(distIndex, "<!doctype html><title>Mediant test fixture</title>\n", "utf-8");
    createdDistFixture = true;
  }
});

afterEach(async () => {
  while (runningServers.length > 0) {
    await runningServers.pop()!();
  }
});

afterAll(async () => {
  if (createdDistFixture) {
    await fs.rm(distDir, { recursive: true, force: true });
  }
});

describe("server/cli.mjs", () => {
  it.each(["single", "directory"])("creates inbox.org on demand and commits both versions in %s mode", async mode => {
    const single = mode === "single";
    const server = single ? await startServer("* Main\n") : await startServerInDirectory({});
    const dir = single ? path.dirname(server.orgPath) : server.dirPath;
    const file = path.join(dir, "inbox.org");
    const url = server.url("/api/source");
    const get = async () => (await fetch(url)).json();
    const put = body => fetch(body.action ? server.url("/api/refile") : url, {
      method: body.action ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const before = await get();
    expect(existsSync(file)).toBe(false);
    const content = "* Think\r\n** Child\r\n* Keep\r\n";
    const saved = await put({ path: "inbox.org", content, version: "" });
    expect(saved.status).toBe(200);
    const { version } = await saved.json();
    const after = await get();
    expect(single ? after.inboxSource : after.files[0]).toMatchObject({ content, version });
    const destination = single ? server.orgPath : path.join(dir, "Mediant.org");
    const body = { path: single ? "" : "Mediant.org", content: (before.content ?? "") + "* Think\r\n** Child\r\n",
      version: before.version ?? "", inboxVersion: version, line: 1, action: { kind: "move", parent: null } };
    expect((await put({ ...body, version: "stale" })).status).toBe(409);
    expect(await fs.readFile(file, "utf8")).toBe(content);
    await fs.appendFile(file, "* External\n");
    expect((await put(body)).status).toBe(409);
    expect(await fs.readFile(file, "utf8")).toBe(content + "* External\n");
    if (single) expect(await fs.readFile(destination, "utf8")).toBe(before.content);
    else expect(existsSync(destination)).toBe(false);
    await fs.writeFile(file, content);
    const responses = await Promise.all([put(body), put(body)]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    const result = await responses.find(r => r.ok).json();
    expect(result.inboxVersion).toBe(createHash("sha256").update("* Keep\r\n").digest("hex"));
    expect(result.version).toBe(createHash("sha256").update(body.content).digest("hex"));
    expect(await fs.readFile(destination, "utf8")).toBe(body.content);
    expect(await fs.readFile(file, "utf8")).toBe("* Keep\r\n");
    expect(existsSync(path.join(dir, ".mediant-refile"))).toBe(false);
  });

  it.each(["single", "directory"])("moves a subtree into an Inbox project with both versions in %s mode", async mode => {
    const original = "* NEXT Call\n** Notes\n* Keep\n";
    const single = mode === "single";
    const server = single ? await startServer(original) : await startServerInDirectory({ "work.org": original });
    const dir = single ? path.dirname(server.orgPath) : server.dirPath;
    const project = "* TODO Kitchen\n:PROPERTIES:\n:PROJECT: t\n:END:\n";
    await fs.writeFile(path.join(dir, "inbox.org"), project);
    const snapshot = await (await fetch(server.url("/api/source"))).json();
    const source = single ? snapshot : snapshot.files.find(f => f.path === "work.org");
    const inbox = single ? snapshot.inboxSource : snapshot.files.find(f => f.path === "inbox.org");
    const move = (sourceVersion, version) => fetch(server.url("/api/refile"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourcePath: single ? "" : "work.org", sourceVersion,
        path: "inbox.org", version, line: 1, action: { kind: "move", parent: 1 } }),
    });
    expect((await move("stale", inbox.version)).status).toBe(409);
    expect((await move(source.version, "stale")).status).toBe(409);
    expect((await move(source.version, inbox.version)).status).toBe(200);
    expect(await fs.readFile(path.join(dir, "inbox.org"), "utf8")).toBe(project + "** NEXT Call\n*** Notes\n");
    expect(await fs.readFile(single ? server.orgPath : path.join(dir, "work.org"), "utf8")).toBe("* Keep\n");
  });

  it("files between ordinary documents only with a valid source name and both versions", async () => {
    const server = await startServerInDirectory({
      "a.org": "* TODO Concert\n<2027-02-12 Fri>\n** Music\n* Keep\n",
      "b.org": "* Project\n",
    });
    const { files: [a, b] } = await (await fetch(server.url("/api/source"))).json();
    const move = (sourcePath, sourceVersion) => fetch(server.url("/api/refile"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourcePath, sourceVersion, path: b.path, version: b.version,
        line: 1, action: { kind: "move", parent: 1 } }),
    });
    expect((await move("../a.org", a.version)).status).toBe(400);
    expect((await move(a.path, "stale")).status).toBe(409);
    expect((await move(a.path, a.version)).status).toBe(200);
    expect(await fs.readFile(path.join(server.dirPath, a.path), "utf8")).toBe("* Keep\n");
    expect(await fs.readFile(path.join(server.dirPath, b.path), "utf8")).toBe(
      "* Project\n** TODO Concert\n<2027-02-12 Fri>\n*** Music\n");
  });

  it("detects an external inbox edit between replacements and flags the partial move", async () => {
    const preload = `
      import fs from "node:fs";
      import path from "node:path";
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        rename(from, to);
        if (to.endsWith("work.org")) fs.appendFileSync(path.join(path.dirname(to), "inbox.org"), "* New\\n");
      };
    `;
    const server = await startServerInDirectory({ "work.org": "* Work\n", "inbox.org": "* Thought\n" }, preload);
    const url = server.url("/api/source");
    const { files } = await (await fetch(url)).json();
    const put = body => fetch(body.action ? server.url("/api/refile") : url, {
      method: body.action ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const body = { ...files[1], content: "* Work\n** Thought\n", inboxVersion: files[0].version, line: 1, action: { kind: "move", parent: 1 } };
    expect((await put(body)).status).toBe(409);
    const response = await fetch(url);
    expect(response.headers.get("Mediant-Refile-Recovery")).toBe("required");
    const current = (await response.json()).files;
    expect(current[0].content).toBe("* Thought\n* New\n");
    expect(current[1].content).toBe(body.content);
    const record = JSON.parse(await fs.readFile(path.join(server.dirPath, ".mediant-refile"), "utf8"));
    expect(Buffer.from(record.inbox, "base64").toString()).toBe("* Thought\n");
    expect((await put({ ...current[1], content: body.content + "** Thought\n",
      inboxVersion: current[0].version, line: 1, action: body.action })).ok).toBe(false);
    expect(await fs.readFile(path.join(server.dirPath, "work.org"), "utf8")).toBe(body.content);
  });

  it("reports daemon readiness only after binding and fails on a busy port or missing build", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mediant-daemon-"));
    const port = await getFreePort();
    const cli = path.join(repoRoot, "server/cli.mjs");
    const launch = script => spawnSync(process.execPath, [script, "--daemon", "--port", String(port)],
      { cwd: dir, encoding: "utf8", timeout: 3000 });
    let pid;
    try {
      const copy = path.join(dir, "server/cli.mjs");
      await fs.mkdir(path.dirname(copy));
      await fs.copyFile(cli, copy);
      const missing = launch(copy);
      expect(missing.status).toBe(1);
      expect(missing.stderr).toContain("No build found");
      const started = launch(cli);
      pid = Number(started.stdout.match(/pid (\d+)/)?.[1]);
      expect(started.status).toBe(0);
      expect(pid).toBeGreaterThan(0);
      expect((await fetch(`http://127.0.0.1:${port}/api/source`)).status).toBe(200);
      const busy = launch(cli);
      expect(busy.status).toBe(1);
      expect(busy.stderr).toContain("in use");
      expect(busy.stdout).not.toContain("started");
    } finally {
      if (pid) process.kill(pid, "SIGTERM");
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("checks public hosts, origins and source media types before writing", async () => {
    const server = await startServer("original");
    const url = server.url("/api/source");
    const { version } = await (await fetch(url)).json();
    const request = (host, origin, type = "application/json") => new Promise((resolve, reject) => {
      const req = http.request(url, {
        method: origin ? "PUT" : "GET",
        headers: { host, ...(origin && { origin }), "content-type": type },
      }, response => {
        response.resume();
        resolve(response.statusCode);
      });
      req.on("error", reject);
      req.end(origin ? JSON.stringify({ version, content: "updated" }) : undefined);
    });
    expect(await request("evil.example")).toBe(403);
    expect(await request("other.example:8443")).toBe(200);
    expect(await request("agenda.example", "https://evil.example")).toBe(403);
    expect(await request("agenda.example", "null")).toBe(403);
    expect(await request("agenda.example", "https://agenda.example", "text/plain")).toBe(415);
    expect(await fs.readFile(server.orgPath, "utf8")).toBe("original");
    expect(await request("agenda.example", "https://agenda.example")).toBe(200);
  });

  it("serves the Org source as JSON with version info", async () => {
    const server = await startServer("** TODO First\n");
    const response = await fetch(server.url("/api/source"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/application\/json/);
    expect(response.headers.get("Mediant-Source-Name")).toBe("agenda.org");
    const data = await response.json();
    expect(data.content).toBe("** TODO First\n");
    expect(data.version).toBeTruthy();
    expect(data.files).toBeUndefined();
    expect(data.inbox).toBeUndefined();
  });

  it("writes updates with JSON body and returns a new version", async () => {
    const server = await startServer("** TODO Before\n");
    const initial = await fetch(server.url("/api/source"));
    const scope = initial.headers.get("Mediant-Draft-Scope");
    expect(scope).toMatch(/^[0-9a-f]{64}$/);
    const wrongTarget = await fetch(server.url("/api/source"), {
      method: "PUT",
      headers: { "Content-Type": "application/json", "Mediant-Draft-Scope": "other" },
      body: JSON.stringify({ content: "wrong file", version: "" }),
    });
    expect(wrongTarget.status).toBe(412);
    const initData = await initial.json();
    const version = initData.version;
    expect(version).toBeTruthy();

    const put = await fetch(server.url("/api/source"), {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ content: "** TODO After\n", version }),
    });

    expect(put.status).toBe(200);
    const putResult = await put.json();
    expect(putResult.version).toBeTruthy();
    expect(putResult.version).not.toBe(version);

    const reread = await fetch(server.url("/api/source"));
    expect(reread.headers.get("Mediant-Draft-Scope")).toBe(scope);
    const rereadData = await reread.json();
    expect(rereadData.content).toBe("** TODO After\n");
    expect(rereadData.version).toBe(putResult.version);
  });

  it("rejects stale version writes with 409 and keeps the on-disk content", async () => {
    const server = await startServer("** TODO Original\n");
    const initial = await fetch(server.url("/api/source"));
    const initData = await initial.json();
    const staleVersion = initData.version;
    expect(staleVersion).toBeTruthy();

    await fs.writeFile(server.orgPath, "** TODO External\n", "utf-8");

    const put = await fetch(server.url("/api/source"), {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ content: "** TODO Client write\n", version: staleVersion }),
    });

    expect(put.status).toBe(409);
    const conflict = await put.json();
    expect(conflict.version).toBeTruthy();
    expect(conflict.version).not.toBe(staleVersion);
    expect(await fs.readFile(server.orgPath, "utf-8")).toBe("** TODO External\n");
  });

  it.each(["single", "directory", "inbox"])("rejects invalid UTF-8 without replacing bytes in %s mode", async mode => {
    const server = mode === "directory" ? await startServerInDirectory({ "work.org": "* Other\n" })
      : await startServer("* Other\n");
    const file = mode === "directory" ? path.join(server.dirPath, "notes.org")
      : mode === "inbox" ? path.join(path.dirname(server.orgPath), "inbox.org") : server.orgPath;
    const name = path.basename(file);
    const original = "* TODO Kjøp melk\n* TODO Ring\n";
    const bytes = Buffer.from(original, "latin1");
    await fs.writeFile(file, bytes);
    const url = server.url("/api/source");
    const read = await fetch(url);
    expect(read.status).toBe(422);
    expect(await read.json()).toEqual({ error: "invalid-utf8", path: name });

    const version = createHash("sha256").update(bytes).digest("hex");
    const put = expected => fetch(url, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: expected, content: bytes.toString().replace("TODO Ring", "DONE Ring"),
        ...(mode === "single" ? {} : { path: name }) }),
    });
    expect((await put("stale")).status).toBe(409);
    expect((await put(version)).status).toBe(422);
    expect(await fs.readFile(file)).toEqual(bytes);

    await fs.writeFile(file, original);
    const data = await (await fetch(url)).json();
    expect((data.inboxSource ?? data.files?.find(f => f.path === name) ?? data).content).toBe(original);
  });

  it("rejects malformed UTF-8 and lone surrogate escapes in save requests", async () => {
    const server = await startServer("* Task\n");
    const url = server.url("/api/source");
    const { version } = await (await fetch(url)).json();
    for (const body of [Buffer.from(JSON.stringify({ version, content: "ø" }), "latin1"),
      JSON.stringify({ version, content: "\ud800" })]) {
      const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
      expect(response.status).toBe(400);
    }
    expect(await fs.readFile(server.orgPath, "utf8")).toBe("* Task\n");
  });

  it.each(["single", "directory"])("versions exact bytes across saves and replacements in %s mode", async mode => {
    const initial = "\uFEFF* Før\r\nSecond line\n";
    const server = mode === "single" ? await startServer(initial)
      : await startServerInDirectory({ "work.org": initial });
    const file = server.orgPath ?? path.join(server.dirPath, "work.org");
    const digest = content => createHash("sha256").update(content).digest("hex");
    const get = async () => {
      const data = await (await fetch(server.url("/api/source"))).json();
      return data.files?.[0] ?? data;
    };
    const put = async (content, version) => {
      const response = await fetch(server.url("/api/source"), {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, version, ...(mode === "directory" && { path: "work.org" }) }),
      });
      return { status: response.status, ...await response.json() };
    };
    const stream = await openEventStream(server.port, "/api/events");
    try {
      const token = Number(await stream.nextEvent());
      expect(await get()).toMatchObject({ content: initial, version: digest(initial) });
      const first = initial + "A\r\n";
      const saved = await put(first, digest(initial));
      expect(saved).toMatchObject({ status: 200, version: digest(first), combined: String(token + 1) });
      expect(await stream.nextEvent()).toBe(saved.combined);
      await fs.chmod(file, 0o600);
      await sleep(200);
      expect((await get()).version).toBe(saved.version);
      const second = initial + "B\r\n";
      const next = await put(second, saved.version);
      expect(next).toMatchObject({ status: 200, version: digest(second), combined: String(token + 2) });
      expect(await stream.nextEvent()).toBe(next.combined);
      expect(await fs.readFile(file)).toEqual(Buffer.from(second));
      expect((await fs.stat(file)).mode & 0o777).toBe(0o600);

      await fs.writeFile(file + ".tmp", second);
      await fs.rename(file + ".tmp", file);
      const fixed = new Date("2026-01-01T00:00:00Z");
      await fs.utimes(file, fixed, fixed);
      await sleep(200);
      expect(await put(second, next.version)).toMatchObject({ status: 200, combined: next.combined });
      const third = initial + "C\r\n";
      expect(await put(third, next.version)).toMatchObject({ status: 200, combined: String(token + 3) });
      expect(await stream.nextEvent()).toBe(String(token + 3));

      // Same inode, length and mtime, different bytes. Do not wait for fs.watch.
      await fs.utimes(file, fixed, fixed);
      const stale = (await get()).version;
      const external = initial + "D\r\n";
      await fs.writeFile(file, external);
      await fs.utimes(file, fixed, fixed);
      expect(await put(first, stale)).toMatchObject({ status: 409, version: digest(external) });
      expect(await fs.readFile(file)).toEqual(Buffer.from(external));
      expect(await stream.nextEvent()).toBe(String(token + 4));
    } finally {
      await stream.close();
    }
  });

  it("rechecks replacements between staging and rename", async () => {
    // Interleave an external rename deterministically in the CLI child process.
    const preload = `
      import fs from "node:fs";
      import path from "node:path";
      const write = fs.writeFileSync;
      fs.writeFileSync = (file, ...args) => {
        write(file, ...args);
        if (path.basename(file) !== "source") return;
        const dir = path.dirname(path.dirname(file));
        const replacement = path.join(dir, "replacement");
        if (fs.existsSync(replacement)) fs.renameSync(replacement, path.join(dir, "work.org"));
      };
    `;
    const server = await startServerInDirectory({ "work.org": "before", replacement: "before" }, preload);
    const url = server.url("/api/source");
    const get = async () => (await (await fetch(url)).json()).files[0];
    const put = (version, content) => fetch(url, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: "work.org", version, content }),
    });
    expect((await put((await get()).version, "first")).status).toBe(200);
    await fs.writeFile(path.join(server.dirPath, "replacement"), "other");
    const stale = await put((await get()).version, "second");
    expect(stale.status).toBe(409);
    expect(await get()).toMatchObject({ content: "other", version: (await stale.json()).version });
    expect(await fs.readdir(server.dirPath)).toEqual(["work.org"]);
  });

  it("preserves an explicitly selected symlink on atomic save", async () => {
    const server = await startServer("original");
    const target = server.orgPath + ".target";
    await fs.rename(server.orgPath, target);
    await fs.symlink(target, server.orgPath);
    const url = server.url("/api/source");
    const { version } = await (await fetch(url)).json();
    const saved = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version, content: "edited" }) });
    expect(saved.status).toBe(200);
    expect(await fs.readlink(server.orgPath)).toBe(target);
    expect(await fs.readFile(target, "utf8")).toBe("edited");
  });

  it("pushes SSE version updates when the org file changes externally", async () => {
    const server = await startServer("** TODO Watch me\n");
    const stream = await openEventStream(server.port, "/api/events");

    const initialVersion = await stream.nextEvent();
    expect(initialVersion).toBeTruthy();

    await fs.writeFile(server.orgPath, "** TODO Changed elsewhere\n", "utf-8");

    const changedVersion = await stream.nextEvent();
    expect(changedVersion).toBeTruthy();
    expect(changedVersion).not.toBe(initialVersion);

    await stream.close();
  });

  it("loads top-level Org files and writes only the requested file", async () => {
    const server = await startServerInDirectory({
      "Mediant.org": "** TODO Main task\n",
      "work.org": "** TODO Work task\n",
      "notes.txt": "** TODO Ignore text file\n",
      "nested.org/hidden.org": "** TODO Ignore subdirectory\n",
    });
    await fs.symlink(path.join(server.dirPath, "work.org"), path.join(server.dirPath, "alias.org"));

    const source = await (await fetch(server.url("/api/source"))).json();
    expect(source.inbox).toBe("Mediant.org");
    expect(source.files.map(({ path, content }) => [path, content])).toEqual([
      ["Mediant.org", "** TODO Main task\n"],
      ["work.org", "** TODO Work task\n"],
    ]);

    const main = source.files[0];
    const work = source.files[1];
    const put = async (path, content, version) => fetch(server.url("/api/source"), {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, content, version }),
    });
    expect((await put("work.org", "** DONE Work task\n", work.version)).status).toBe(200);
    expect((await put("work.org", "** TODO Stale edit\n", work.version)).status).toBe(409);
    expect(await fs.readFile(path.join(server.dirPath, "Mediant.org"), "utf-8")).toBe(main.content);
    expect(await fs.readFile(path.join(server.dirPath, "work.org"), "utf-8")).toBe("** DONE Work task\n");
    expect((await put("Mediant.org", "** TODO New capture\n", main.version)).status).toBe(200);
    expect((await put("../work.org", "", "")).status).toBe(400);
    expect((await put("nested.org/hidden.org", "", "")).status).toBe(400);
    expect((await put("alias.org", "", "")).status).toBe(404);
    await fs.unlink(path.join(server.dirPath, "Mediant.org"));
    await fs.symlink("work.org", path.join(server.dirPath, "Mediant.org"));
    expect((await put("Mediant.org", "overwrite", "")).status).toBe(409);
    expect(await fs.readFile(path.join(server.dirPath, "work.org"), "utf-8")).toBe("** DONE Work task\n");
  });

  it("creates the directory inbox on its first write and returns a usable version", async () => {
    const server = await startServerInDirectory({});
    const get = async () => (await fetch(server.url("/api/source"))).json();
    expect(await get()).toEqual({ files: [], inbox: "Mediant.org" });
    expect(existsSync(path.join(server.dirPath, "Mediant.org"))).toBe(false);

    const put = async (content, version) => fetch(server.url("/api/source"), {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: "Mediant.org", content, version }),
    });
    const first = await put("** TODO First capture\n", "");
    expect(first.status).toBe(200);
    const { version } = await first.json();
    expect((await get()).files[0].version).toBe(version);
    expect((await put("** TODO Second capture\n", version)).status).toBe(200);
  });

  it("streams changes when directory sources are added, replaced, renamed, or removed", async () => {
    const server = await startServerInDirectory({ "work.org": "** TODO Work\n" });
    const stream = await openEventStream(server.port, "/api/events");
    const getFiles = async () => (await (await fetch(server.url("/api/source"))).json()).files;
    let token = await stream.nextEvent();
    const nextChange = async () => {
      const next = await stream.nextEvent();
      expect(Number(next)).toBeGreaterThan(Number(token));
      token = next;
      return getFiles();
    };

    try {
      await fs.writeFile(path.join(server.dirPath, "personal.org"), "** TODO Personal\n");
      expect((await nextChange()).map(file => file.path)).toEqual(["personal.org", "work.org"]);

      await fs.writeFile(path.join(server.dirPath, "temp"), "** NEXT Changed\n");
      await fs.rename(path.join(server.dirPath, "temp"), path.join(server.dirPath, "work.org"));
      const replaced = (await nextChange()).find(file => file.path === "work.org");
      expect(replaced.content).toBe("** NEXT Changed\n");

      await fs.rename(path.join(server.dirPath, "work.org"), path.join(server.dirPath, "renamed.org"));
      expect((await nextChange()).map(file => file.path)).toEqual(["personal.org", "renamed.org"]);

      await fs.unlink(path.join(server.dirPath, "renamed.org"));
      expect((await nextChange()).map(file => file.path)).toEqual(["personal.org"]);
      const stale = await fetch(server.url("/api/source"), {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: "work.org", content: "Stale edit", version: replaced.version }),
      });
      expect(stale.status).toBe(409);
      expect(existsSync(path.join(server.dirPath, "work.org"))).toBe(false);
    } finally {
      await stream.close();
    }
  });

  it("creates Mediant.org in the current directory when no target is given", async () => {
    const server = await startServerDefault();
    expect(await fs.readFile(server.orgPath, "utf-8")).toBe("");

    const response = await fetch(server.url("/api/source"));
    const data = await response.json();
    expect(data.content).toBe("");
    expect(data.version).toBeTruthy();
  });
});

async function startServer(initialSource: string): Promise<{
  port: number;
  orgPath: string;
  url: (pathname: string) => string;
}> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediant-server-test-"));
  const orgPath = path.join(tmpDir, "agenda.org");
  await fs.writeFile(orgPath, initialSource, "utf-8");

  const port = await getFreePort();
  const proc = spawn(process.execPath, ["server/cli.mjs", orgPath, "--port", String(port)], {
    cwd: repoRoot,
    env: { ...process.env, MEDIANT_ALLOWED_HOSTS: "agenda.example, other.example:8443" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await waitForServerReady(proc, port);

  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    proc.kill("SIGTERM");
    await Promise.race([
      onceExit(proc),
      sleep(1_000),
    ]);
    if (proc.exitCode === null && !proc.killed) {
      proc.kill("SIGKILL");
      await onceExit(proc);
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  };
  runningServers.push(stop);

  return {
    port,
    orgPath,
    url: (pathname: string) => `http://127.0.0.1:${port}${pathname}`,
  };
}

async function startServerInDirectory(files: Record<string, string>, preload?: string): Promise<{
  port: number;
  dirPath: string;
  url: (pathname: string) => string;
}> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediant-server-test-"));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(tmpDir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, "utf-8");
  }

  const port = await getFreePort();
  const options = preload ? ["--import", "data:text/javascript," + encodeURIComponent(preload)] : [];
  const proc = spawn(process.execPath, [...options, "server/cli.mjs", tmpDir, "--port", String(port)], {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
  });

  await waitForServerReady(proc, port);

  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    proc.kill("SIGTERM");
    await Promise.race([
      onceExit(proc),
      sleep(1_000),
    ]);
    if (proc.exitCode === null && !proc.killed) {
      proc.kill("SIGKILL");
      await onceExit(proc);
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  };
  runningServers.push(stop);

  return {
    port,
    dirPath: tmpDir,
    url: (pathname: string) => `http://127.0.0.1:${port}${pathname}`,
  };
}

async function startServerDefault(): Promise<{
  port: number;
  orgPath: string;
  url: (pathname: string) => string;
}> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediant-server-test-"));
  const orgPath = path.join(tmpDir, "Mediant.org");

  const port = await getFreePort();
  const proc = spawn(process.execPath, [path.join(repoRoot, "server/cli.mjs"), "--port", String(port)], {
    cwd: tmpDir,
    stdio: ["ignore", "pipe", "pipe"],
  });

  await waitForServerReady(proc, port);

  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    proc.kill("SIGTERM");
    await Promise.race([
      onceExit(proc),
      sleep(1_000),
    ]);
    if (proc.exitCode === null && !proc.killed) {
      proc.kill("SIGKILL");
      await onceExit(proc);
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  };
  runningServers.push(stop);

  return {
    port,
    orgPath,
    url: (pathname: string) => `http://127.0.0.1:${port}${pathname}`,
  };
}

function waitForServerReady(proc: ReturnType<typeof spawn>, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";

    const onStdout = (chunk: Buffer): void => {
      stdout += chunk.toString("utf-8");
      if (stdout.includes(`http://localhost:${port}`)) {
        cleanup();
        resolve();
      }
    };
    const onStderr = (chunk: Buffer): void => {
      stderr += chunk.toString("utf-8");
    };
    const onExit = (): void => {
      cleanup();
      reject(new Error(`server exited before becoming ready\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    };

    const cleanup = (): void => {
      proc.stdout?.off("data", onStdout);
      proc.stderr?.off("data", onStderr);
      proc.off("exit", onExit);
      clearTimeout(timer);
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`timed out waiting for server on port ${port}\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, 5_000);

    proc.stdout?.on("data", onStdout);
    proc.stderr?.on("data", onStderr);
    proc.on("exit", onExit);
  });
}

function onceExit(proc: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((resolve) => {
    if (proc.exitCode !== null) {
      resolve();
      return;
    }
    proc.once("exit", () => resolve());
  });
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("failed to allocate a free port"));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
    server.on("error", reject);
  });
}

async function openEventStream(port: number, pathname: string): Promise<{
  nextEvent: () => Promise<string>;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const req = http.get({
      host: "127.0.0.1",
      port,
      path: pathname,
      headers: { Accept: "text/event-stream" },
    });

    req.on("response", (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`unexpected SSE status ${res.statusCode}`));
        return;
      }

      const queue: string[] = [];
      let pendingResolve: ((value: string) => void) | null = null;
      let pendingReject: ((error: Error) => void) | null = null;
      let buffer = "";

      const flush = (value: string): void => {
        if (pendingResolve) {
          const resolveNext = pendingResolve;
          pendingResolve = null;
          pendingReject = null;
          resolveNext(value);
        } else {
          queue.push(value);
        }
      };

      res.setEncoding("utf-8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        while (buffer.includes("\n\n")) {
          const splitAt = buffer.indexOf("\n\n");
          const rawEvent = buffer.slice(0, splitAt);
          buffer = buffer.slice(splitAt + 2);
          const dataLine = rawEvent
            .split("\n")
            .find((line) => line.startsWith("data: "));
          if (dataLine) {
            flush(dataLine.slice("data: ".length));
          }
        }
      });

      res.on("error", (error) => {
        if (pendingReject) pendingReject(error);
      });

      resolve({
        nextEvent: () => {
          if (queue.length > 0) return Promise.resolve(queue.shift()!);
          return new Promise((resolveNext, rejectNext) => {
            const timeout = setTimeout(() => {
              pendingResolve = null;
              pendingReject = null;
              rejectNext(new Error("timed out waiting for SSE event"));
            }, 4_000);
            pendingResolve = (value: string) => {
              clearTimeout(timeout);
              resolveNext(value);
            };
            pendingReject = (error: Error) => {
              clearTimeout(timeout);
              rejectNext(error);
            };
          });
        },
        close: async () => {
          req.destroy();
        },
      });
    });

    req.on("error", reject);
  });
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
