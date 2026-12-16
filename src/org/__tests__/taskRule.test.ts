import { afterEach, expect, it, vi } from "vitest";
import { collectDeadlines, collectOverdueItems, generateAgenda } from "../../agenda/generate.ts";
import { reminders } from "../../reminders.ts";
import { parseOrg } from "../parser.ts";
import { setTaskStateInSource, toggleDoneInSource } from "../sourceEdit.ts";

const task = (rule: string, stamp = "2026-04-20 Mon 09:00-10:00", props = "") =>
  `* NEXT Report
DEADLINE: <${stamp}>
:PROPERTIES:
:KEEP: original
:RRULE: ${rule}
${props}:END:
Body`;
const weekly = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH";
const done = (source: string) => toggleDoneInSource(source, 1);
afterEach(() => { vi.useRealTimers(); });

it("keeps only the outstanding deadline, including its overdue age and timed reminder", () => {
  const source = task(weekly);
  const entries = parseOrg(source);
  const today = new Date(2026, 3, 24);
  expect(collectDeadlines(entries, today)).toEqual([]);
  expect(collectOverdueItems(entries, today)).toMatchObject([{ daysOverdue: 4, baseDate: "2026-04-20" }]);
  expect(generateAgenda(entries, today, 30).flatMap(d => d.items)).toEqual([]);
  expect(reminders(entries, today, 30)).toEqual([]);
  const first = done(source);
  expect(first).toBe(source.replace("20 Mon", "23 Thu"));
  expect(collectOverdueItems(parseOrg(first), today)).toMatchObject([{ daysOverdue: 1 }]);
  const next = parseOrg(done(first));
  expect(collectDeadlines(next, today)).toMatchObject([{ daysUntil: 10, baseDate: "2026-05-04" }]);
  expect(reminders(next, today, 30)).toMatchObject([{ dateStr: "2026-05-04", startTime: "09:00" }]);
});

it("skips elapsed slots with the original fortnight phase, including today's clock", () => {
  vi.useFakeTimers();
  const source = task(weekly, undefined, ":RRULE-MODE: skip\n").replace("DEADLINE", "SCHEDULED");
  vi.setSystemTime(new Date(2026, 4, 4, 8));
  expect(done(source)).toContain("SCHEDULED: <2026-05-04 Mon 09:00-10:00>");
  vi.setSystemTime(new Date(2026, 4, 4, 9));
  expect(done(source)).toContain("SCHEDULED: <2026-05-07 Thu 09:00-10:00>");
  vi.setSystemTime(new Date(2026, 4, 12));
  expect(done(source)).toContain("SCHEDULED: <2026-05-18 Mon 09:00-10:00>");
});

it("crosses short months, retains monthly phase and stops at the exclusive cutoff", () => {
  expect(done(task("FREQ=MONTHLY;BYDAY=-1FR", "2027-01-29"))).toContain("<2027-02-26>");
  expect(done(task("FREQ=MONTHLY", "2027-01-31"))).toContain("<2027-03-31>");
  const source = task("FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1,15", "2027-01-15", ":SERIES-UNTIL: 2027-03-15\n");
  const last = done(source);
  expect(last).toContain("<2027-03-01>");
  expect(done(last)).toContain("* DONE Report\nDEADLINE: <2027-03-01>");
  expect(done(done(last))).toContain("* TODO Report");
});

it("preserves ordinary completion for ambiguous or invalid rules and prioritizes inline repeaters", () => {
  const source = task(weekly);
  expect(done(source.replace("DEADLINE:", "SCHEDULED: <2026-04-18> DEADLINE:"))).toContain("* DONE");
  expect(done(source.replace(weekly, "FREQ=UNKNOWN"))).toContain("* DONE");
  expect(done(task(weekly, "2026-04-20 +1d"))).toContain("<2026-04-21 +1d>");
});

it("preserves source formatting and warnings through leap years and long intervals", () => {
  const source = task("FREQ=YEARLY;INTERVAL=2", "2024-02-29 tor 9:00 -3d").replaceAll("\n", "\r\n");
  expect(done(source)).toBe(source.replace("2024-02-29 tor", "2028-02-29 tir"));
  expect(done(task("FREQ=DAILY;INTERVAL=2147483647"))).toContain("* DONE");
  expect(done(task("FREQ=MONTHLY;INTERVAL=13;BYMONTHDAY=1", "2026-12-01"))).toContain("<2028-01-01>");
});

it("leaves explicit status changes and closed task reminders independent of completion", () => {
  const source = task(weekly);
  const closed = setTaskStateInSource(source, 1, "DONE");
  expect(closed).toContain("DEADLINE: <2026-04-20 Mon 09:00-10:00>");
  expect(reminders(parseOrg(closed), new Date(2026, 3, 20), 30)).toEqual([]);
});
