import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import https from "node:https";
import { generateVAPIDKeys } from "web-push";
import { plan } from "../src/reminders.ts";
import { createPush } from "./push.mjs";

let directory: string;
let content: string;
const device = {
  endpoint: "https://web.push.apple.com/Q123",
  keys: { auth: Buffer.alloc(16, 7).toString("base64url"), p256dh: generateVAPIDKeys().publicKey },
  body: "Starter om 1 time · {time}",
};
const start = (send?: Function) => createPush({
  directory, target: "/agenda.org", subject: "mailto:admin@example.org",
  readSources: () => ({ content, version: content }), plan, send,
});

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "mediant-push-"));
  content = "* Review\n<2026-04-21 Tue 00:30>";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 3, 20, 23, 29));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  rmSync(directory, { recursive: true, force: true });
});

it("signs and encrypts a midnight reminder, retaining keys and receipts across restarts", async () => {
  const received: Buffer[] = [];
  const listener = http.createServer((req, res) => {
    expect(req.headers.authorization).toMatch(/^vapid /i);
    expect(req.headers["content-encoding"]).toBe("aes128gcm");
    expect(req.headers.ttl).toBe("120");
    req.on("data", data => received.push(data));
    req.on("end", () => res.writeHead(201).end());
  });
  await new Promise<void>(resolve => listener.listen(0, "127.0.0.1", resolve));
  const address = listener.address();
  if (!address || typeof address === "string") throw new Error();
  // Exercise web-push through encryption and signing, redirect only the transport.
  vi.spyOn(https, "request").mockImplementation((options, cb) =>
    http.request({ ...options, hostname: "127.0.0.1", port: address.port }, cb));
  try {
    const push = start();
    expect(push.update("PUT", device)).toBe(true);
    expect(statSync(join(directory, readdirSync(directory)[0])).mode & 0o777).toBe(0o600);
    await push.tick();
    expect(received).toHaveLength(0);
    vi.advanceTimersByTime(60000);
    await push.tick();
    content = content.replace("Review", "Renamed");
    const restarted = start();
    expect(restarted.publicKey).toBe(push.publicKey);
    await restarted.tick();
    expect(received).toHaveLength(1);
    expect(Buffer.concat(received).includes("Review")).toBe(false);
  } finally {
    listener.close();
  }
});

it("uses each device's planning templates for timed tasks after restart", async () => {
  content = "* TODO Review\nSCHEDULED: <2026-04-21 00:30> DEADLINE: <2026-04-21 00:30>";
  const send = vi.fn();
  start(send).update("PUT", {
    ...device, locale: "nb", scheduledBody: "Planlagt om 1 time · {time}", deadlineBody: "Frist om 1 time · {time}",
  });
  vi.advanceTimersByTime(60000);
  await start(send).tick();
  expect(send.mock.calls.map(call => JSON.parse(call[1]).body).sort()).toEqual([
    "Frist om 1 time · 00:30", "Planlagt om 1 time · 00:30",
  ]);
});

it("sends the computed anniversary title once without a fictional event time", async () => {
  content = "* Birthday\n:PROPERTIES:\n:SHOW-YEARS: t\n:END:\n<2000-04-21 +1y>";
  const send = vi.fn();
  const push = start(send);
  push.update("PUT", { ...device, locale: "nb" });
  await push.tick();
  expect(send).not.toHaveBeenCalled();
  vi.setSystemTime(new Date(2026, 3, 21, 9));
  await push.tick();
  await push.tick();
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][1])).toMatchObject({ title: "Birthday (26 år)", body: "" });
});

it("rechecks files and respects moves, skips, series limits, closure and identical slots", async () => {
  const send = vi.fn();
  const push = start(send);
  push.update("PUT", device);
  await push.tick();
  content = [
    "* DONE Closed", "SCHEDULED: <2026-04-21 Tue 00:30>",
    "* CANCELLED Closed", "<2026-04-21 Tue 00:30>",
    "* Duplicate", "<2026-04-21 Tue 00:30> and <2026-04-21 Tue 00:30>",
    "* Moved", ":PROPERTIES:", ":EXCEPTION-2026-04-20: shift +1h", ":END:", "<2026-04-20 Mon 23:30 +1w>",
    "* Skip", ":PROPERTIES:", ":EXCEPTION-2026-04-21: cancelled", ":END:", "<2026-04-21 Tue 00:30 +1w>",
    "* Cut", ":PROPERTIES:", ":SERIES-UNTIL: 2026-04-21", ":END:", "<2026-04-14 Tue 00:30 +1w>",
  ].join("\n");
  vi.advanceTimersByTime(60000);
  await push.tick();
  const payloads = send.mock.calls.map(call => JSON.parse(call[1]));
  expect(payloads.map(p => p.title).sort()).toEqual(["Duplicate", "Duplicate", "Moved"]);
  expect(new Set(payloads.map(p => p.tag)).size).toBe(3);
  expect(payloads[0].body).toBe("Starter om 1 time · 00:30");
});

it("rejects arbitrary hosts and invalid keys, removes expired and unsubscribed devices", async () => {
  const send = vi.fn().mockRejectedValue({ statusCode: 410 });
  const push = start(send);
  expect(push.update("PUT", { ...device, endpoint: "https://localhost/" })).toBe(false);
  expect(push.update("PUT", { ...device, keys: {} })).toBe(false);
  push.update("PUT", device);
  const second = { ...device, endpoint: "https://fcm.googleapis.com/another" };
  push.update("PUT", second);
  push.update("DELETE", second);
  vi.advanceTimersByTime(60000);
  await push.tick();
  await start(send).tick();
  expect(send).toHaveBeenCalledTimes(1);
});

it("retries transient failures only during the delivery window", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const send = vi.fn().mockRejectedValue({ statusCode: 503 });
  const push = start(send);
  push.update("PUT", device);
  vi.advanceTimersByTime(60000);
  await push.tick();
  vi.advanceTimersByTime(15000);
  await push.tick();
  vi.advanceTimersByTime(120000);
  await push.tick();
  expect(send).toHaveBeenCalledTimes(2);
});

it("rechecks directory membership before sending", async () => {
  const send = vi.fn();
  const files = [{ path: "removed.org", content, version: "1" }];
  const push = createPush({
    directory, target: "/org", subject: "mailto:admin@example.org",
    readSources: () => ({ files }), plan, send,
  });
  push.update("PUT", device);
  await push.tick();
  files.pop();
  vi.advanceTimersByTime(60000);
  await push.tick();
  expect(send).not.toHaveBeenCalled();
});

it("displays a background notification and opens the agenda on click", async () => {
  const events = new Map();
  const showNotification = vi.fn();
  const openWindow = vi.fn();
  const scope = "https://agenda.example.org/";
  const worker = {
    addEventListener: (name: string, fn: Function) => events.set(name, fn),
    registration: { scope, showNotification },
    clients: { matchAll: async () => [], openWindow },
  };
  const { runInNewContext } = await import("node:vm");
  const { readFileSync } = await import("node:fs");
  runInNewContext(readFileSync("public/push-worker.js", "utf8"), { self: worker });
  const message = { title: "Review", body: "Starts in 1 hour · 12:00", tag: "123" };
  let pending;
  const waitUntil = (promise: Promise<void>) => { pending = promise; };
  events.get("push")({ data: { json: () => message }, waitUntil });
  await pending;
  expect(showNotification).toHaveBeenCalledWith("Review", { body: message.body, tag: "123", icon: "/rabbit-192.png" });
  events.get("notificationclick")({ notification: { close: vi.fn() }, waitUntil });
  await pending;
  expect(openWindow).toHaveBeenCalledWith(scope);
});

it("sends an immediate test to only the registered requester, leaving reminders intact", async () => {
  const send = vi.fn();
  const push = start(send);
  const second = { ...device, endpoint: "https://fcm.googleapis.com/second" };
  push.update("PUT", device);
  push.update("PUT", second);
  expect(await push.sendTest({ ...second, keys: {} })).toBe(410);
  expect(await push.sendTest({ ...second, endpoint: "https://web.push.apple.com/unknown" })).toBe(410);
  expect(send).not.toHaveBeenCalled();
  expect(await push.sendTest(second)).toBe(204);
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][0].endpoint).toBe(second.endpoint);
  expect(JSON.parse(send.mock.calls[0][1])).toMatchObject({ title: "Mediant", body: "Web Push · Test" });
  expect(send.mock.calls[0][2].TTL).toBe(60);
  vi.advanceTimersByTime(60000);
  await push.tick();
  expect(send).toHaveBeenCalledTimes(3);
});

it("retains subscriptions on a transient test failure and forgets expired devices", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const send = vi.fn().mockRejectedValueOnce({ statusCode: 503 }).mockRejectedValueOnce({ statusCode: 404 });
  const push = start(send);
  push.update("PUT", device);
  expect(await push.sendTest(device)).toBe(502);
  expect(await push.sendTest(device)).toBe(410);
  expect(await start(send).sendTest(device)).toBe(410);
  expect(send).toHaveBeenCalledTimes(2);
});

it("catches up within two minutes of the due time and drops stale reminders after downtime", async () => {
  const send = vi.fn();
  start(send).update("PUT", device);
  content += "\n* Stale\n<2026-04-21 Tue 00:29>";
  vi.advanceTimersByTime(150000);
  await start(send).tick();
  expect(send).toHaveBeenCalledOnce();
  expect(JSON.parse(send.mock.calls[0][1]).title).toBe("Review");
  expect(send.mock.calls[0][2].TTL).toBe(30);
});

it("rechecks an external edit before sending remaining reminders during a slow delivery", async () => {
  content += "\n* TODO Other\nSCHEDULED: <2026-04-21 Tue 00:30>";
  const send = vi.fn(async () => {
    content = content.replace("* TODO Other", "* DONE Other").replace("* Review", "* CANCELLED Review");
    await push.tick();
  });
  const push = start(send);
  push.update("PUT", device);
  vi.advanceTimersByTime(60000);
  await push.tick();
  expect(send).toHaveBeenCalledOnce();
});

it("sends all-day openings at 09:00 on their effective day, independently of year counts", async () => {
  content = [
    "* Trip", "<2026-04-21>--<2026-04-23>",
    "* Annual", "<2000-04-21 +1y>",
    "* First", ":PROPERTIES:", ":SHOW-YEARS: t", ":END:", "<2026-04-21 +1y>",
    "* Moved", ":PROPERTIES:", ":EXCEPTION-2026-04-20: shift +1d", ":END:", "<2026-04-20 +1w>",
    "* Skip", ":PROPERTIES:", ":EXCEPTION-2026-04-21: cancelled", ":END:", "<2026-04-21 +1w>",
    "* TODO Planning", "SCHEDULED: <2026-04-21> DEADLINE: <2026-04-21>",
    "* DONE Closed", "<2026-04-21>",
    "* Already started", "<2026-04-20 12:00>--<2026-04-22 14:00>",
  ].join("\n");
  const send = vi.fn();
  const push = start(send);
  push.update("PUT", device);
  vi.setSystemTime(new Date(2026, 3, 21, 8, 59));
  await push.tick();
  expect(send).not.toHaveBeenCalled();
  vi.setSystemTime(new Date(2026, 3, 21, 9));
  await push.tick();
  expect(send.mock.calls.map(call => JSON.parse(call[1]).title).sort())
    .toEqual(["Annual", "Closed", "First", "Moved", "Trip"]);
  content = content.replace("* Annual", "* Annual\n:PROPERTIES:\n:SHOW-YEARS: t\n:END:");
  await push.tick();
  vi.setSystemTime(new Date(2026, 3, 22, 9));
  await push.tick();
  expect(send).toHaveBeenCalledTimes(5);
});

it("only reminds one hour before a timed range opens", () => {
  const files = [{ path: "", content: "* Trip\n<2026-04-21 11:15>--<2026-04-23 14:00>" }];
  expect(plan(files, new Date(2026, 3, 21))).toMatchObject([{ due: new Date(2026, 3, 21, 10, 15).getTime() }]);
  expect(plan(files, new Date(2026, 3, 22))).toEqual([]);
});

it("rechecks the sibling Inbox when only its version changes", async () => {
  const send = vi.fn();
  let inboxSource = { content: "* Thought", version: "1" };
  const push = createPush({
    directory, target: "/agenda.org", subject: "mailto:admin@example.org", send, plan,
    readSources: () => ({ content: "", version: "unchanged", inboxSource }),
  });
  push.update("PUT", device);
  await push.tick();
  inboxSource = { content, version: "2" };
  vi.advanceTimersByTime(60000);
  await push.tick();
  expect(send).toHaveBeenCalledOnce();
  expect(JSON.parse(send.mock.calls[0][1]).title).toBe("Review");
});
