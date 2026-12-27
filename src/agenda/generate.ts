/**
 * Agenda generation: transforms OrgEntry[] into a rolling day range.
 *
 * This is where Org semantics get classified into render categories.
 * The parser output (OrgEntry) stays faithful to Org; this module
 * decides what "all-day", "timed", "deadline", and "scheduled" mean
 * for display purposes.
 *
 * Classification rules:
 *   | Source             | Has time? | → Category   |
 *   |--------------------|-----------|--------------|
 *   | Active timestamp   | No        | "all-day"    |
 *   | Active timestamp   | Yes       | "timed"      |
 *   | DEADLINE planning  | Either    | "deadline"   |
 *   | SCHEDULED planning | Either    | "scheduled"  |
 *
 * Recurrence expansion is always bounded to the requested day range.
 * Closed entries are included (the UI renders them as dimmed grey).
 *
 * Range semantics: startDate 00:00:00 through the final requested day
 * at 23:59:59, local time.
 */

import { isClosedTask, type OrgEntry, type RecurrenceOverride } from "../org/model.ts";
import { buildProjectIndex } from "./projects.ts";
import { outstandingPlan } from "./planning.ts";
import type { OccurrenceInstance, OrgTimestamp } from "../org/timestamp.ts";
import {
  closingEndpoint,
  formatYMD,
  hasRemainingEvent,
  expandOccurrences,
  isDateOnly,
  toDate,
} from "../org/timestamp.ts";
import type { AgendaItem, AgendaItemOverride, AgendaDay, AgendaWeek, DeadlineItem, EarliestItem, OverdueItem, UndatedTaskItem, RenderCategory } from "./model.ts";

// ── Public API ───────────────────────────────────────────────────────

export const INBOX = "inbox.org";

/** Only the level-one heading determines whether its subtree needs clarification. */
export function collectInboxItems(entries: readonly OrgEntry[]): readonly (readonly OrgEntry[])[] {
  const items: OrgEntry[][] = [];
  let current: OrgEntry[] | undefined;
  for (const entry of entries) {
    if (entry.sourceFile !== INBOX) continue;
    if (entry.level === 1) {
      current = undefined;
      if (entry.areaTag || entry.areaConflict || entry.isProject
        || entry.todo || entry.customStatus || entry.planning.length || entry.timestamps.length) continue;
      current = [];
      items.push(current);
    }
    current?.push(entry);
  }
  return items;
}

/**
 * Generate an agenda spanning `dayCount` consecutive days from `startDate`.
 *
 * @param entries - parsed OrgEntry[] from the parser
 * @param startDate - first day of the range
 * @param dayCount - number of consecutive days to include (must be >= 1)
 * @returns readonly AgendaDay[] of length `dayCount`, each day with sorted items
 */
export function generateAgenda(
  entries: OrgEntry[],
  startDate: Date,
  dayCount: number,
): readonly AgendaDay[] {
  if (!Number.isInteger(dayCount) || dayCount < 1) {
    throw new RangeError("dayCount must be a positive integer");
  }

  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(start);
  end.setDate(end.getDate() + dayCount - 1);
  end.setHours(23, 59, 59, 999);

  const days: AgendaDay[] = [];
  for (let i = 0; i < dayCount; i++) {
    const date = new Date(start);
    date.setDate(date.getDate() + i);
    days.push({ date, items: [] });
  }

  const rangeStart = start;
  const rangeEnd = end;

  for (const entry of entries) {
    // Active timestamps → "all-day" or "timed"
    for (const ts of entry.timestamps) {
      const category: RenderCategory = isDateOnly(ts) ? "all-day" : "timed";
      collectOccurrences(entry, ts, category, rangeStart, rangeEnd, days);
    }

    // Planning lines → "scheduled" or "deadline"
    for (const plan of entry.planning) {
      const category: RenderCategory = plan.kind === "deadline" ? "deadline" : "scheduled";
      collectOccurrences(entry, plan.timestamp, category, rangeStart, rangeEnd, days);
    }
  }

  // Sort items within each day
  for (let i = 0; i < dayCount; i++) {
    const sorted = [...days[i].items].sort(compareItems);
    days[i] = { date: days[i].date, items: sorted };
  }

  return days;
}

/**
 * Generate a 7-day agenda from parsed Org entries.
 *
 * @param entries - parsed OrgEntry[] from the parser
 * @param startDate - first day of the 7-day range
 * @returns AgendaWeek (7 consecutive days starting from startDate), each day with sorted items
 */
export function generateWeek(entries: OrgEntry[], startDate: Date): AgendaWeek {
  return generateAgenda(entries, startDate, 7) as unknown as AgendaWeek;
}

/**
 * Collect all upcoming deadlines from entries, relative to a reference date.
 * Returns deadlines sorted by due date (soonest first).
 * Includes informational deadlines and possibilities until their date passes.
 */
export function collectDeadlines(entries: OrgEntry[], referenceDate: Date, projects = buildProjectIndex(entries, referenceDate)): DeadlineItem[] {
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const results: DeadlineItem[] = [];

  for (const entry of entries) {
    if (isClosedTask(entry.todo)) continue;
    for (const plan of entry.planning) {
      if (plan.kind !== "deadline") continue;
      const occurrence = outstandingPlan(entry, plan.timestamp);
      if (!occurrence || occurrence.date < today) continue;
      const daysUntil = diffCalendarDays(occurrence.date, today);
      const earliest = entry.todo === "NEXT" || entry.todo === "TODO" ? projects.laterDate(entry) : null;
      // A date-only deadline allows the whole day, including a timed release.
      const due = formatYMD(occurrence.date) + " " + (occurrence.startTime?.padStart(5, "0") ?? "23:59");
      results.push({
        entry,
        availability: earliest ? { earliest, conflict: due < earliest } : undefined,
        dueDate: occurrence.date,
        daysUntil,
        startTime: occurrence.startTime,
        endTime: occurrence.endTime,
        sourceTimestamp: plan.timestamp,
        baseDate: plan.timestamp.repeater || plan.timestamp.taskRule ? occurrence.baseDate : null,
        instanceNote: occurrence.note,
      });
    }
  }

  results.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  return results;
}

/**
 * Collect missed planning dates for commitments.
 * Returns items sorted by most overdue first (highest daysOverdue).
 * Only includes open tasks where daysOverdue > 0.
 */
export function collectOverdueItems(entries: OrgEntry[], referenceDate: Date): OverdueItem[] {
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const results: OverdueItem[] = [];

  for (const entry of entries) {
    if (entry.todo !== "NEXT" && entry.todo !== "TODO" && entry.todo !== "WAITING") continue;

    for (const plan of entry.planning) {
      const occurrence = outstandingPlan(entry, plan.timestamp);
      if (!occurrence || occurrence.date >= today) continue;
      const daysOverdue = diffCalendarDays(today, occurrence.date);
      results.push({
        entry,
        dueDate: occurrence.date,
        daysOverdue,
        kind: plan.kind,
        sourceTimestamp: plan.timestamp,
        baseDate: plan.timestamp.repeater || plan.timestamp.taskRule ? occurrence.baseDate : null,
        instanceNote: occurrence.note,
      });
    }
  }

  results.sort((a, b) => {
    const overdueDiff = b.daysOverdue - a.daysOverdue;
    if (overdueDiff !== 0) return overdueDiff;
    return a.dueDate.getTime() - b.dueDate.getTime();
  });
  return results;
}

/** Availability lasts on today's card even after the action leaves Later. */
export function collectEarliestToday(entries: readonly OrgEntry[], today: Date, projects = buildProjectIndex(entries, today)) {
  const day = formatYMD(today);
  const actions: EarliestItem[] = [];
  for (const entry of entries) {
    if (entry.isProject || (entry.todo !== "NEXT" && entry.todo !== "TODO")) continue;
    const earliest = projects.effectiveEarliest(entry);
    if (earliest?.slice(0, 10) !== day) continue;
    if (projects.membership(entry.sourceFile, entry.sourceLineNumber)?.blockedBy) continue;
    actions.push({ entry, earliest });
  }
  return actions.sort((a, b) => a.earliest.localeCompare(b.earliest));
}

/**
 * Waiting includes every WAITING heading, even when dated. Keep source
 * order within each group, with NEXT tasks first and closed tasks last.
 */
export function collectUndatedTasks(entries: OrgEntry[], referenceDate: Date, projects = buildProjectIndex(entries, referenceDate)): UndatedTaskItem[] {
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const day = formatYMD(today);
  const sections = { NEXT: "tasks", TODO: "tasks", DONE: "done", CANCELLED: "cancelled", WAITING: "waiting", MAYBE: "someday" } as const;
  const order = { NEXT: 0, TODO: 1, WAITING: 1, MAYBE: 1, DONE: 2, CANCELLED: 3 };
  const results: UndatedTaskItem[] = [];

  for (const entry of entries) {
    if (!entry.todo) continue;
    if (entry.todo !== "WAITING") {
      if (entry.isProject && entry.todo !== "MAYBE") continue;
      if (projects.membership(entry.sourceFile, entry.sourceLineNumber)?.blockedBy) continue;
    }
    // Availability is independent of where an event or plan is displayed.
    const laterDate = projects.laterDate(entry);
    if (laterDate && (entry.todo === "NEXT" || entry.todo === "TODO")) {
      results.push({ entry, section: "later", laterDate });
      continue;
    }
    if (entry.todo !== "WAITING" && (entry.timestamps.length || entry.planning.length)) {
      if (isClosedTask(entry.todo)) continue;
      // Past plans already have an overdue row, except for possibilities.
      if (entry.planning.some(p => {
        const plan = outstandingPlan(entry, p.timestamp);
        return plan && (entry.todo !== "MAYBE" || plan.date >= today);
      })) continue;
      if (entry.timestamps.some(ts => {
        if (!ts.repeater && !ts.rule) return (ts.endDate ?? ts.date) >= day;
        const until = ts.seriesUntil === undefined ? entry.seriesUntil : ts.seriesUntil;
        if (!until) return true;
        const end = closingEndpoint(ts);
        const span = end ? diffCalendarDays(toDate(end), toDate(ts)) : 0;
        return hasRemainingEvent(ts, addDays(today, -span), until, ts.exceptions ?? entry.exceptions);
      })) continue;
    }
    results.push({ entry, section: sections[entry.todo] });
  }

  results.sort((a, b) => {
    if (a.laterDate || b.laterDate) {
      if (!a.laterDate || !b.laterDate) return a.laterDate ? 1 : -1;
      return a.laterDate.localeCompare(b.laterDate);
    }
    return order[projects.effectiveState(a.entry)!] - order[projects.effectiveState(b.entry)!]
      || a.entry.sourceFile.localeCompare(b.entry.sourceFile)
      || a.entry.sourceLineNumber - b.entry.sourceLineNumber;
  });
  return results;
}

// ── Helpers ──────────────────────────────────────────────────────────

/**
 * Expand a timestamp's recurrences into the date range (applying any
 * per-occurrence exceptions), create AgendaItems, and assign them to
 * the correct day slots.
 *
 * Category is derived from the base timestamp and stays stable across
 * occurrences — a rescheduled or shifted occurrence keeps the same
 * render category as its base.
 */
function collectOccurrences(
  entry: OrgEntry,
  ts: OrgTimestamp,
  category: RenderCategory,
  rangeStart: Date,
  rangeEnd: Date,
  days: AgendaDay[],
): void {
  // Include earlier openings whose last day can still reach the window.
  const closing = closingEndpoint(ts);
  const span = closing ? diffCalendarDays(toDate(closing), toDate(ts)) : 0;
  const start = addDays(rangeStart, -span);
  const planning = category === "scheduled" || category === "deadline";
  let occurrences: OccurrenceInstance[];
  if (planning && (ts.repeater || ts.taskRule)) {
    occurrences = [];
    outstandingPlan(entry, ts, occurrences);
  } else {
    occurrences = expandOccurrences(ts, ts.exceptions ?? entry.exceptions, start, rangeEnd,
      ts.seriesUntil === undefined ? entry.seriesUntil : ts.seriesUntil);
  }
  for (const occ of occurrences) {
    if (occ.date < start || occ.date > rangeEnd) continue;
    const first = diffCalendarDays(occ.date, rangeStart);
    const item = buildAgendaItem(entry, ts, category, occ);
    for (let i = Math.max(0, first); i <= first + span && i < days.length; i++) {
      const items = days[i].items as AgendaItem[];
      if (!span) {
        items.push(item);
        continue;
      }
      // Only the opening starts an event and can trigger a reminder.
      const continuation = i > first;
      items.push({
        ...item,
        date: continuation ? days[i].date : occ.date,
        category: continuation && category === "timed" ? "all-day" : category,
        startTime: continuation ? null : occ.startTime,
        endTime: continuation ? null : occ.endTime,
        range: {
          opening: occ.date,
          day: i - first + 1,
          total: span + 1,
          closingTime: i === first + span ? closing?.startTime ?? null : null,
        },
      });
    }
  }
}

function buildAgendaItem(
  entry: OrgEntry,
  ts: OrgTimestamp,
  category: RenderCategory,
  occ: OccurrenceInstance,
): AgendaItem {
  const hasRepeater = !!(ts.repeater || ts.rule || ts.taskRule);
  // Moving an occurrence across New Year does not change its anniversary.
  const years = Number(occ.baseDate.slice(0, 4)) - Number(ts.date.slice(0, 4));
  const annual = ts.rule ? ts.rule.frequency === "YEARLY" && ts.rule.interval === 1
    : ts.repeater?.unit === "y" && ts.repeater.value === 1;
  const showYears = entry.showYears && !entry.todo && annual;
  return {
    ...(showYears && years > 0 && { elapsedYears: years }),
    entry,
    date: occ.date,
    startTime: occ.startTime,
    endTime: occ.endTime,
    category,
    sourceTimestamp: ts,
    baseDate: hasRepeater ? occ.baseDate : null,
    baseStartMinutes: hasRepeater ? occ.baseStartMinutes : null,
    instanceNote: occ.note,
    override: summarizeOverride(occ.override, occ.baseDate, ts),
    skipped: occ.override?.kind === "cancelled",
  };
}

function summarizeOverride(
  override: RecurrenceOverride | null,
  baseDate: string,
  ts: OrgTimestamp,
): AgendaItemOverride | null {
  if (override === null) return null;
  if (override.kind === "cancelled") {
    return { kind: "cancelled", detail: "Skipped occurrence" };
  }
  if (override.kind === "shift") {
    return { kind: "shift", detail: formatShiftDetail(override.offsetMinutes) };
  }
  return { kind: "reschedule", detail: formatRescheduleDetail(baseDate, ts, override) };
}

function formatShiftDetail(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  if (abs % 1440 === 0) return `${sign}${abs / 1440}d`;
  if (abs % 60 === 0) return `${sign}${abs / 60}h`;
  return `${sign}${abs}m`;
}

function formatRescheduleDetail(
  baseDate: string,
  ts: OrgTimestamp,
  override: Extract<RecurrenceOverride, { kind: "reschedule" }>,
): string {
  const baseTime = formatBaseTimeRange(ts.startTime, ts.endTime);
  if (!baseTime) return `from ${baseDate}`;
  if (override.date === baseDate) return `from ${baseTime}`;
  return `from ${baseDate} ${baseTime}`;
}

function formatBaseTimeRange(start: string | null, end: string | null): string {
  if (!start) return "";
  return end ? `${start}-${end}` : start;
}

function diffCalendarDays(a: Date, b: Date): number {
  const aMidnight = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const bMidnight = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return Math.round((aMidnight - bMidnight) / (1000 * 60 * 60 * 24));
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * Effective sort order for an item:
 *   0. all-day
 *   1. untimed deadlines and untimed scheduled (can't be placed on the timeline)
 *   2. anything with a start time — timed events, scheduled-with-time,
 *      and timed deadlines all interleave by startTime
 */
function effectiveOrder(item: AgendaItem): number {
  if (item.category === "all-day") return 0;
  if (!item.startTime) return 1;
  return 2;
}

/**
 * Sort comparator for AgendaItems within a day.
 *
 * Order:
 *   1. all-day items (alphabetical)
 *   2. untimed deadlines and untimed scheduled (alphabetical)
 *   3. everything with a time (timed events, scheduled-with-time,
 *      timed deadlines) interleaved by startTime
 */
function compareItems(a: AgendaItem, b: AgendaItem): number {
  const orderDiff = effectiveOrder(a) - effectiveOrder(b);
  if (orderDiff !== 0) return orderDiff;

  // Within same effective group
  if (a.startTime && b.startTime) {
    const timeDiff = a.startTime.localeCompare(b.startTime);
    if (timeDiff !== 0) return timeDiff;
  } else if (a.startTime && !b.startTime) {
    return -1;
  } else if (!a.startTime && b.startTime) {
    return 1;
  }

  return a.entry.title.localeCompare(b.entry.title);
}
