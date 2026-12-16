// @vitest-environment happy-dom

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const originalTz = process.env.TZ;
process.env.TZ = "Europe/Oslo";

afterAll(() => {
  if (originalTz === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTz;
  }
});

describe("scheduleNotifications", () => {
  let notificationMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    localStorage.clear();
    localStorage.setItem("mediant-notifications", "on");
    notificationMock = vi.fn();
    (notificationMock as unknown as { permission: string }).permission = "granted";
    vi.stubGlobal("Notification", notificationMock);
  });

  it("shows the anniversary text at 09:00 local time without a start-time message", async () => {
    vi.setSystemTime(new Date(2027, 2, 29, 8, 59));
    const { scheduleNotifications } = await import("../notifications.ts");
    scheduleNotifications([{ title: "Mormor har bursdag (92 år)", dateStr: "2027-03-29", startTime: null }]);
    vi.advanceTimersByTime(59999);
    expect(notificationMock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(notificationMock).toHaveBeenCalledWith("Mormor har bursdag (92 år)", expect.objectContaining({ body: "" }));
  });

  it("treats today as the local calendar day, not the UTC date", async () => {
    vi.setSystemTime(new Date("2026-04-24T22:30:00Z"));
    const { scheduleNotifications } = await import("../notifications.ts");

    scheduleNotifications([
      { title: "Night shift", dateStr: "2026-04-25", startTime: "02:00" },
    ]);

    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(notificationMock).toHaveBeenCalledWith("Night shift", expect.objectContaining({
      body: "Starts in 1 hour · 02:00",
      tag: "mediant-2026-04-25-02:00-Night shift",
    }));
  });
});
