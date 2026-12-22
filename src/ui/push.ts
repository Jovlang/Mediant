import { getLocale, t } from "../i18n.ts";

let publicKey = "";
const preference = "mediant-push-key";

export function pushConfigured(): boolean {
  return !!publicKey;
}

export function pushEnabled(): boolean {
  return pushConfigured() && localStorage.getItem(preference) === publicKey;
}

export class PushError extends Error {}

export async function pushStep<T>(step: string, action: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DOMException("", "TimeoutError")), 30000);
    });
    return await Promise.race([action(), timeout]);
  } catch (error) {
    // Keep subscription URLs and keys out of diagnostics.
    const reason = error instanceof Error || error instanceof DOMException ? error.name : "Error";
    throw new PushError(`${step} (${reason})`);
  } finally {
    clearTimeout(timer);
  }
}

async function save(subscription: PushSubscription, method: "PUT" | "DELETE") {
  const response = await pushStep("/api/push", () => fetch("/api/push", {
    signal: AbortSignal.timeout(29000),
    method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...subscription.toJSON(), locale: getLocale(),
      body: t("notificationStartsIn1Hour"),
      scheduledBody: t("notificationScheduledIn1Hour"),
      deadlineBody: t("notificationDueIn1Hour"),
    }),
  }));
  if (response.status !== 204) throw new PushError(`/api/push (HTTP ${response.status})`);
}

let activeManager: PushManager | undefined;

async function manager() {
  if (activeManager) return activeManager;
  const registration = await pushStep("Service Worker", async () => {
    await navigator.serviceWorker.register("/push-worker.js");
    return navigator.serviceWorker.ready;
  });
  if (!registration.pushManager) throw new PushError("PushManager (NotSupportedError)");
  activeManager = registration.pushManager;
  return activeManager;
}

export async function configurePush(key: string) {
  publicKey = key;
  if (!navigator.serviceWorker) return;
  const push = await manager();
  if (!pushEnabled()) return;
  // Reconcile an existing subscription on launch without prompting for permission.
  const current = await pushStep("PushManager.getSubscription", () => push.getSubscription());
  if (current && Notification.permission === "granted") await save(current, "PUT");
  else localStorage.removeItem(preference);
}

export async function setPushEnabled(on: boolean) {
  const push = await manager();
  let subscription = await pushStep("PushManager.getSubscription", () => push.getSubscription());
  if (on) {
    const applicationServerKey = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")),
      char => char.charCodeAt(0));
    const bytes = subscription?.options.applicationServerKey;
    if (subscription && bytes && new Uint8Array(bytes).some((value, i) => applicationServerKey[i] !== value)) {
      await pushStep("PushSubscription.unsubscribe", () => subscription!.unsubscribe());
      subscription = null;
    }
    subscription ??= await pushStep("PushManager.subscribe", () =>
      push.subscribe({ userVisibleOnly: true, applicationServerKey }));
    await save(subscription, "PUT");
    localStorage.setItem(preference, publicKey);
  } else {
    if (subscription) {
      await save(subscription, "DELETE");
      await pushStep("PushSubscription.unsubscribe", () => subscription!.unsubscribe());
    }
    localStorage.removeItem(preference);
  }
}

// Only the server can confirm acceptance by the push provider.
export async function sendTestPush(): Promise<boolean> {
  const push = await manager();
  const subscription = await pushStep("PushManager.getSubscription", () => push.getSubscription());
  if (subscription) {
    const response = await fetch("/api/push/test", {
      signal: AbortSignal.timeout(30000),
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription.toJSON()),
    });
    if (response.status === 204) return true;
    if (response.status !== 410) throw new Error("Push test failed");
    await pushStep("PushSubscription.unsubscribe", () => subscription!.unsubscribe());
  }
  localStorage.removeItem(preference);
  return false;
}
