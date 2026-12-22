// @vitest-environment happy-dom

import { parseOrg } from "../../org/parser.ts";
import { reminders } from "../../reminders.ts";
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

  it.each([
    ["", ["09:00", "12:00", "19:00"]],
    ["WAITING ", ["09:00", "12:00", "19:00"]],
    ["SOMEDAY ", ["19:00"]],
    ["SOMEDAY/MAYBE ", ["19:00"]],
    ["MAYBE ", ["19:00"]],
    ["DONE ", ["19:00"]],
    ["CANCELLED ", []],
  ] as const)("selects reminders by date role for '%s'", (status, expected) => {
    const entries = parseOrg("* " + status + "Concert\nSCHEDULED: <2027-02-12 09:00> DEADLINE: <2027-02-12 12:00>\n<2027-02-12 19:00>");
    expect(reminders(entries, new Date(2027, 1, 12), 1).map(r => r.startTime)).toEqual(expected);
  });

  it("distinguishes scheduled times, deadlines and events in Norwegian", async () => {
    localStorage.setItem("mediant-locale", "nb");
    vi.setSystemTime(new Date(2027, 1, 12, 7, 59));
    const { scheduleNotifications } = await import("../notifications.ts");
    const entries = parseOrg("* TODO Concert\nSCHEDULED: <2027-02-12 09:00> DEADLINE: <2027-02-12 12:00>\n<2027-02-12 19:00>");
    scheduleNotifications(reminders(entries, new Date(), 1));
    vi.advanceTimersByTime(11 * 3600000);
    expect(notificationMock.mock.calls.map(call => call[1].body)).toEqual([
      "Planlagt om 1 time · 09:00", "Frist om 1 time · 12:00", "Starter om 1 time · 19:00",
    ]);
  });

  it("shows a plain all-day event at 09:00 local time without a start-time message", async () => {
    vi.setSystemTime(new Date(2027, 2, 29, 8, 59));
    const { scheduleNotifications } = await import("../notifications.ts");
    scheduleNotifications(reminders(parseOrg("* Holiday\n<2027-03-29>"), new Date(), 2));
    vi.advanceTimersByTime(59999);
    expect(notificationMock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(notificationMock).toHaveBeenCalledWith("Holiday", expect.objectContaining({ body: "" }));
  });

  it("notifies before midnight for a start tomorrow", async () => {
    vi.setSystemTime(new Date(2026, 3, 24, 23, 29));
    const { scheduleNotifications } = await import("../notifications.ts");
    scheduleNotifications(reminders(parseOrg("* Night shift\n<2026-04-25 00:30>"), new Date(), 2));
    vi.advanceTimersByTime(60000);
    expect(notificationMock).toHaveBeenCalledWith("Night shift", expect.objectContaining({
      body: "Starts in 1 hour · 00:30",
    }));
  });

  it("treats today as the local calendar day, not the UTC date", async () => {
    vi.setSystemTime(new Date("2026-04-24T22:30:00Z"));
    const { scheduleNotifications } = await import("../notifications.ts");

    scheduleNotifications(reminders(parseOrg("* Night shift\n<2026-04-25 02:00>"), new Date(), 2));

    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(notificationMock).toHaveBeenCalledWith("Night shift", expect.objectContaining({
      body: "Starts in 1 hour · 02:00",
      tag: expect.stringMatching(/^mediant-/),
    }));
  });
});
