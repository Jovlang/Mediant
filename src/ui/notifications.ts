import { reminderTime } from "../reminders.ts";
import { t } from "../i18n.ts";

const STORAGE_KEY = "mediant-notifications";
let activeTimers: ReturnType<typeof setTimeout>[] = [];

function formatLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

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

/**
 * Schedule today’s timed events and morning anniversary reminders.
 * Refresh when sources, the local calendar day or notification settings change.
 *
 * A null start time identifies an all-day anniversary.
 */
export function scheduleNotifications(
  items: readonly { title: string; dateStr: string; startTime: string | null }[],
): void {
  clearScheduled();

  if (!notificationsEnabled()) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;

  const now = Date.now();
  const todayStr = formatLocalDateKey(new Date());

  for (const item of items) {
    if (item.dateStr !== todayStr) continue;

    const fireAt = reminderTime(new Date(now), item.startTime);
    const delay = fireAt - now;

    // Only schedule if the notification time is in the future
    if (delay > 0) {
      const timer = setTimeout(() => {
        new Notification(item.title, {
          icon: "/icon.svg",
          body: item.startTime ? t("notificationStartsIn1Hour", { time: item.startTime }) : "",
          tag: `mediant-${item.dateStr}-${item.startTime}-${item.title}`,
        });
      }, delay);
      activeTimers.push(timer);
    }
  }
}
