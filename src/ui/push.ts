import { t } from "../i18n.ts";

let publicKey = "";
const preference = "mediant-push-key";

export function pushConfigured(): boolean {
  return !!publicKey;
}

export function pushEnabled(): boolean {
  return pushConfigured() && localStorage.getItem(preference) === publicKey;
}

async function save(subscription: PushSubscription, method: "PUT" | "DELETE") {
  const response = await fetch("/api/push", {
    method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...subscription.toJSON(), body: t("notificationStartsIn1Hour") }),
  });
  if (response.status !== 204) throw new Error("Subscription update failed");
}

async function manager() {
  await navigator.serviceWorker.register("/push-worker.js");
  return (await navigator.serviceWorker.ready).pushManager;
}

export async function configurePush(key: string) {
  publicKey = key;
  if (!navigator.serviceWorker) return;
  const push = await manager();
  if (!pushEnabled()) return;
  // Reconcile an existing subscription on launch without prompting for permission.
  const current = await push.getSubscription();
  if (current && Notification.permission === "granted") await save(current, "PUT");
  else localStorage.removeItem(preference);
}

export async function setPushEnabled(on: boolean) {
  const push = await manager();
  let subscription = await push.getSubscription();
  if (on) {
    const applicationServerKey = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")),
      char => char.charCodeAt(0));
    const bytes = subscription?.options.applicationServerKey;
    if (subscription && bytes && new Uint8Array(bytes).some((value, i) => applicationServerKey[i] !== value)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await push.subscribe({ userVisibleOnly: true, applicationServerKey });
    await save(subscription, "PUT");
    localStorage.setItem(preference, publicKey);
  } else {
    if (subscription) {
      await save(subscription, "DELETE");
      await subscription.unsubscribe();
    }
    localStorage.removeItem(preference);
  }
}

// Only the server can confirm acceptance by the push provider.
export async function sendTestPush(): Promise<boolean> {
  const subscription = await (await manager()).getSubscription();
  if (subscription) {
    const response = await fetch("/api/push/test", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription.toJSON()),
    });
    if (response.status === 204) return true;
    if (response.status !== 410) throw new Error("Push test failed");
    await subscription.unsubscribe();
  }
  localStorage.removeItem(preference);
  return false;
}
