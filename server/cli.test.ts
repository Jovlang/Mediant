// @ts-nocheck

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const distDir = path.join(repoRoot, "dist");
const distIndex = path.join(distDir, "index.html");

let createdDistFixture = false;
const runningServers: Array<() => Promise<void>> = [];

beforeAll(async () => {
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
  it("serves the Org source as JSON with version info", async () => {
    const server = await startServer("** TODO First\n");
    const response = await fetch(server.url("/api/source"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/application\/json/);
    const data = await response.json();
    expect(data.content).toBe("** TODO First\n");
    expect(data.version).toBeTruthy();
    expect(data.files).toBeUndefined();
    expect(data.inbox).toBeUndefined();
  });

  it("writes updates with JSON body and returns a new version", async () => {
    const server = await startServer("** TODO Before\n");
    const initial = await fetch(server.url("/api/source"));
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

    await forceMtimeTick();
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

  it("pushes SSE version updates when the org file changes externally", async () => {
    const server = await startServer("** TODO Watch me\n");
    const stream = await openEventStream(server.port, "/api/events");

    const initialVersion = await stream.nextEvent();
    expect(initialVersion).toBeTruthy();

    await forceMtimeTick();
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
      method: "PUT",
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
  });

  it("creates the directory inbox on its first write and returns a usable version", async () => {
    const server = await startServerInDirectory({});
    const get = async () => (await fetch(server.url("/api/source"))).json();
    expect(await get()).toEqual({ files: [], inbox: "Mediant.org" });
    expect(existsSync(path.join(server.dirPath, "Mediant.org"))).toBe(false);

    const put = async (content, version) => fetch(server.url("/api/source"), {
      method: "PUT",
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
        method: "PUT",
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

async function startServerInDirectory(files: Record<string, string>): Promise<{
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
  const proc = spawn(process.execPath, ["server/cli.mjs", tmpDir, "--port", String(port)], {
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

async function forceMtimeTick(): Promise<void> {
  await sleep(25);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
