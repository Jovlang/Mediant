import type { RenderCategory } from "../agenda/model.ts";
import { t } from "../i18n.ts";

const STORAGE_KEY = "mediant-notifications";
let activeTimers: ReturnType<typeof setTimeout>[] = [];

export function notificationsEnabled(): boolean {
  return localStorage.getItem(STORAGE_KEY) === "on";
}

export function setNotificationsEnabled(on: boolean): void {
  localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
}

/**
 * Request notification permission if not yet granted.
 * Returns true if permission is granted.
 */
export async function requestPermission(): Promise<boolean> {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const result = await Notification.requestPermission();
  return result === "granted";
}

/**
 * Cancel all pending notification timers.
 */
export function clearScheduled(): void {
  for (const t of activeTimers) clearTimeout(t);
  activeTimers = [];
}

/** Include tomorrow's early starts whose reminders fall before midnight. */
export function scheduleNotifications(
  items: readonly { category: RenderCategory | "reminder"; title: string; due: number; id: string; startTime: string | null }[],
): void {
  clearScheduled();

  if (!notificationsEnabled()) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;

  const now = Date.now();

  for (const item of items) {
    const delay = item.due - now;
    // Only schedule if the notification time is in the future
    if (delay > 0) {
      const timer = setTimeout(() => {
        new Notification(item.title, {
          icon: "/rabbit-192.png",
          body: item.startTime ? t(item.category === "deadline" ? "notificationDueIn1Hour"
            : item.category === "scheduled" ? "notificationScheduledIn1Hour"
            : "notificationStartsIn1Hour", { time: item.startTime }) : "",
          tag: `mediant-${item.id}`,
        });
      }, delay);
      activeTimers.push(timer);
    }
  }
}
