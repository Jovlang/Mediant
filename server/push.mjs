import { createHash, ECDH, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { generateVAPIDKeys, sendNotification } from "web-push";

const hash = value => createHash("sha256").update(value).digest("hex");
const grace = 120_000;

function validEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 4096) return false;
  if (!URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return false;
  const host = url.hostname;
  return host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com"
    || host === "web.push.apple.com" || host.endsWith(".push.apple.com")
    || host.endsWith(".notify.windows.com");
}

export function createPush({ directory, target, subject, readSources, plan, send = sendNotification }) {
  if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(subject)) throw new Error("Invalid MEDIANT_VAPID_SUBJECT");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, hash(target) + ".json");
  const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8"))
    : { keys: generateVAPIDKeys(), devices: [] };
  function save() {
    const temp = file + "." + randomUUID();
    fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
    fs.renameSync(temp, file);
  }
  if (!fs.existsSync(file)) save();

  function update(method, data) {
    const { endpoint, keys, body, scheduledBody = body, deadlineBody = body } = data ?? {};
    if (!validEndpoint(endpoint)) return false;
    const existing = state.devices.find(d => d.subscription.endpoint === endpoint);
    const next = state.devices.filter(d => d !== existing);
    if (method === "PUT") {
      if (typeof keys?.p256dh !== "string" || typeof keys.auth !== "string"
        || !/^[\w-]{87}$/.test(keys.p256dh) || !/^[\w-]{22}$/.test(keys.auth)
        || [body, scheduledBody, deadlineBody].some(text => typeof text !== "string" || text.length > 120)) return false;
      try { ECDH.convertKey(Buffer.from(keys.p256dh, "base64url"), "prime256v1"); }
      catch { return false; }
      const subscription = { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } };
      const locale = ["en", "nb", "it", "de"].includes(data.locale) ? data.locale : "en";
      next.push({ subscription, body, scheduledBody, deadlineBody, locale, since: existing?.since ?? Date.now(), sent: existing?.sent ?? {} });
    } else if (method !== "DELETE") return false;
    const previous = state.devices;
    state.devices = next;
    try { save(); }
    catch (error) {
      state.devices = previous;
      throw error;
    }
    return true;
  }

  async function deliver(device, message, ttl) {
    try {
      await send(device.subscription, JSON.stringify(message), {
        vapidDetails: { ...state.keys, subject }, timeout: 8000,
        TTL: ttl, urgency: "high", topic: message.tag.slice(0, 32),
      });
      return 204;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        if (state.devices.includes(device)) update("DELETE", device.subscription);
        return 410;
      }
      console.warn("mediant: push delivery failed", error.statusCode ?? "network error");
      return 502;
    }
  }

  function sendTest(data) {
    const device = state.devices.find(({ subscription }) =>
      subscription.endpoint === data?.endpoint && subscription.keys.auth === data?.keys?.auth);
    if (!device) return 410;
    return deliver(device, { title: "Mediant", body: "Web Push · Test", tag: hash(randomUUID()) }, 60);
  }

  let busy = false;
  let refreshPending = false;
  let cache;
  async function tick() {
    if (busy) {
      // A file may have changed while a provider was accepting a delivery.
      refreshPending = true;
      return;
    }
    if (!state.devices.length) return;
    busy = true;
    try {
      const now = Date.now();
      const today = new Date(now);
      const snapshot = readSources();
      const files = snapshot.files ?? [
        { path: "", content: snapshot.content, version: snapshot.version },
        ...(snapshot.inboxSource ? [{ ...snapshot.inboxSource, path: "inbox.org" }] : []),
      ];
      const version = JSON.stringify([today.toDateString(), files.map(f => [f.path, f.version])]);
      if (cache?.version !== version) cache = { version, items: plan(files, today) };
      for (const device of state.devices) {
        const { sent } = device;
        for (const [key, time] of Object.entries(sent)) if (time < now - grace) delete sent[key];
        for (const { due, id, title, category, startTime, elapsedYears } of cache.items) {
          if (refreshPending) return;
          const remaining = due + grace - Date.now();
          if (due < device.since || due > now || remaining <= 0) continue;
          const tag = hash(id);
          if (sent[tag] || !state.devices.includes(device)) continue;
          const template = category === "deadline" ? device.deadlineBody
            : category === "scheduled" ? device.scheduledBody : device.body;
          const years = elapsedYears && new Intl.NumberFormat(device.locale ?? "en", {
            style: "unit", unit: "year", unitDisplay: "long",
          }).format(elapsedYears);
          const status = await deliver(device, {
            title: title.slice(0, 350) + (years ? " (" + years + ")" : ""), tag,
            body: startTime ? (template ?? device.body).replaceAll("{time}", startTime) : "",
          }, Math.ceil(remaining / 1000));
          if (status === 410) break;
          if (status !== 204) continue;
          sent[tag] = due;
          save();
        }
      }
    } finally {
      busy = false;
      if (refreshPending) {
        refreshPending = false;
        await tick();
      }
    }
  }
  return { publicKey: state.keys.publicKey, tick, update, sendTest };
}
