import { alignRulePeriod, matchesRule, type Rule } from "./rrule.ts";
import type { StampContext } from "./document.ts";
import type { RecurrenceException, RecurrenceOverride } from "./model.ts";

/**
 * Timestamp parsing, normalization, and recurrence expansion.
 *
 * This module is the single owner of all timestamp/date logic.
 * Nothing else in the codebase should parse timestamp strings or
 * do date arithmetic on Org timestamps directly.
 *
 * Responsibility boundary:
 *   - timestamp.ts: parse timestamp text → OrgTimestamp, convert to Date,
 *     expand recurrences within a date range.
 *   - parser.ts: detect Org constructs (headings, planning lines, body),
 *     call into this module for timestamp extraction, assemble OrgEntry.
 *   - agenda/generate.ts: classify OrgEntry timestamps into render
 *     categories and build the week view.
 *
 * Local-time convention:
 *   All Date objects use the runtime's local timezone. Org files do not
 *   encode timezone information, so we treat all dates/times as local.
 *   This is intentional for v1 — no timezone normalization is performed.
 */

// ── Types ────────────────────────────────────────────────────────────

/**
 * A repeater attached to an Org timestamp, e.g. +1w, .+1w, ++1w.
 */
export interface OrgRepeater {
  readonly mark: "+" | ".+" | "++";
  readonly value: number;
  readonly unit: "d" | "w" | "m" | "y";
}

/**
 * A parsed Org-mode active timestamp.
 *
 * Components are stored as strings to stay close to the source text.
 * Conversion to JS Date objects happens via the helper functions below
 * (toDate, toEndDate), not at parse time.
 *
 * `raw` preserves the original text exactly as it appeared in the .org
 * file, including angle brackets and day name — useful for debugging.
 */
export interface OrgTimestamp {
  readonly date: string;
  readonly endDate: string | null;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly repeater: OrgRepeater | null;
  readonly raw: string;
  /** Absolute UTF-16 offset in the originating document snapshot. */
  readonly offset?: number;
  readonly origin?: {
    readonly sourceFile: string;
    readonly line: number;
    readonly start: number;
    readonly end: number;
    readonly context: StampContext;
  };
  readonly hasScopedProperties?: boolean;
  readonly rule?: Rule;
  /** Planning dates advance on completion, never during agenda expansion. */
  readonly taskRule?: Rule;
  readonly skipMissed?: boolean;
  readonly ruleKey?: string;
  readonly seriesKey?: string;
  readonly exceptions?: ReadonlyMap<string, RecurrenceException>;
  readonly seriesUntil?: string | null;
}

/** Candidate recognition consumes an entire range even when its semantics are unsupported. */
export const timestampCandidate = /(?:<[0-9]{4}-[^<>\r\n]*>|\[[0-9]{4}-[^\[\]\r\n]*\])(?:--(?:<[^<>\r\n]*>?|\[[^\[\]\r\n]*\]?))?/g;

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return year >= 100 && month >= 1 && month <= 12 && day >= 1
    && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function validTime(value: string): boolean {
  return /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Fixed-width local values keep date and minute ordering consistent across project ancestry. */
export function validEarliest(value: string): boolean {
  return validDate(value.slice(0, 10)) && (value.length === 10 ||
    (value.length === 16 && value[10] === " " && validTime(value.slice(11))));
}

// Named field extents let the editor retain tabs, weekday spelling, warnings
// and an independently authored closing endpoint.
const endpoint = /^<(?<date>\d{4}-\d{2}-\d{2})(?:[ \t]+(?<weekday>[^\s+\-\]><0-9:]+))?(?:[ \t]+(?<time>\d{1,2}:\d{2}(?:-\d{1,2}:\d{2})?))?(?:[ \t]+(?<earlyWarning>--?\d+[hdwmy]))?(?:[ \t]+(?<repeat>(?<mark>\.\+|\+\+|\+)(?<count>\d+)(?<unit>[dwmy])))?(?:[ \t]+(?<warning>--?\d+[hdwmy]))?[ \t]*>$/du;

export function readEndpoint(raw: string) {
  const match = endpoint.exec(raw);
  const fields = match?.groups;
  if (!fields || !validDate(fields.date)) return null;
  const times = fields.time?.split("-") ?? [];
  if (!times.every(validTime)) return null;
  if (fields.earlyWarning && fields.warning) return null;
  const count = Number(fields.count);
  if (fields.repeat && (!Number.isSafeInteger(count) || count <= 0)) return null;
  const repeater: OrgRepeater | null = fields.repeat
    ? { mark: fields.mark as OrgRepeater["mark"], value: count, unit: fields.unit as OrgRepeater["unit"] }
    : null;
  return { date: fields.date, startTime: times[0]?.padStart(5, "0") ?? null,
    endTime: times[1]?.padStart(5, "0") ?? null, repeater, fields, spans: match.indices!.groups! };
}

export function readTimestamp(raw: string): OrgTimestamp | null {
  const boundary = raw.indexOf(">--<");
  const opening = readEndpoint(boundary < 0 ? raw : raw.slice(0, boundary + 1));
  if (!opening) return null;
  const closing = boundary < 0 ? null : readEndpoint(raw.slice(boundary + 3));
  if (boundary >= 0 && (!closing || closing.date < opening.date || closing.repeater)) return null;
  const { date, startTime, endTime, repeater } = opening;
  return { date, startTime, endTime, repeater, endDate: closing?.date ?? null, raw };
}

/** A range is one agenda object with two independently editable endpoints. */
export function closingEndpoint(ts?: OrgTimestamp | null): OrgTimestamp | null {
  if (!ts?.endDate) return null;
  return readTimestamp(ts.raw.slice(ts.raw.indexOf(">--") + 3));
}

export function parseTimestamps(text: string): OrgTimestamp[] {
  return [...text.matchAll(timestampCandidate)].flatMap(match => readTimestamp(match[0]) ?? []);
}

// ── Date conversion helpers ──────────────────────────────────────────

/**
 * Convert an OrgTimestamp to a local Date.
 * If the timestamp has a start time, the Date reflects that time.
 * If date-only, the Date is set to midnight (00:00:00) local time.
 */
export function toDate(ts: OrgTimestamp): Date {
  if (ts.startTime) {
    const [h, m] = ts.startTime.split(":").map(Number);
    const [y, mo, d] = ts.date.split("-").map(Number);
    return new Date(y, mo - 1, d, h, m, 0, 0);
  }
  const [y, mo, d] = ts.date.split("-").map(Number);
  return new Date(y, mo - 1, d, 0, 0, 0, 0);
}

/**
 * Convert end time to a local Date on the same day, or null if no end time.
 */
export function toEndDate(ts: OrgTimestamp): Date | null {
  if (!ts.endTime) return null;
  const [h, m] = ts.endTime.split(":").map(Number);
  const [y, mo, d] = ts.date.split("-").map(Number);
  return new Date(y, mo - 1, d, h, m, 0, 0);
}

/** True if the timestamp has no time component (date-only). */
export function isDateOnly(ts: OrgTimestamp): boolean {
  return ts.startTime === null;
}

/** True if the timestamp has a start time. */
export function isTimed(ts: OrgTimestamp): boolean {
  return ts.startTime !== null;
}

// ── Recurrence expansion ─────────────────────────────────────────────

/**
 * Recurrence semantics for agenda display:
 *
 *   Nd  — every N days from the base date
 *   Nw  — every N*7 days from the base date
 *   Nm  — same day-of-month, every N months from the base date.
 *          If the target month has fewer days, clamp to that month's
 *          last valid day (e.g., Jan 31 + 1m → Feb 28 in non-leap years).
 *   Ny  — same month-and-day, every N years from the base date.
 *          Leap day (Feb 29) + 1y in a non-leap year → Mar 1.
 *
 * All three repeater marks (`+`, `.+`, `++`) generate the same
 * forward-from-base series here. They diverge only when advancing on
 * TODO → DONE; that logic lives in `nextRepeaterDate` in `sourceEdit.ts`.
 */

/**
 * Generate all occurrence dates of a (possibly repeating) timestamp
 * that fall within [rangeStart, rangeEnd] inclusive.
 *
 * Non-repeating timestamps are checked for inclusion as-is.
 * Never generates dates outside the given range.
 *
 * Returned dates are local-time Date objects matching the timestamp's
 * time (or midnight for date-only timestamps).
 *
 * `seriesUntil` (exclusive `YYYY-MM-DD`) truncates repeating series by
 * **base occurrence date**, not by the final rendered date after an
 * override. That means:
 *   - a base occurrence on `seriesUntil` itself is excluded
 *   - a reschedule keyed to a base slot at/after `seriesUntil` is
 *     ignored, because there is no longer a slot to move
 *   - a valid base slot before `seriesUntil` may still be rescheduled to
 *     a later calendar day and remain visible
 *
 * Non-repeating timestamps ignore `seriesUntil` (inert).
 */
export function expandRecurrences(
  ts: OrgTimestamp,
  rangeStart: Date,
  rangeEnd: Date,
  seriesUntil: string | null = null,
  limit = Infinity,
): Date[] {
  const baseDate = toDate(ts);

  if (ts.rule) {
    const results: Date[] = [];
    const cursor = new Date(Math.max(rangeStart.getTime(), parseYMDWithTime(ts.date, null).getTime()));
    cursor.setHours(12, 0, 0, 0);
    const last = formatYMD(rangeEnd);
    const start = parseYMDWithTime(ts.date, null);
    for (; cursor.getFullYear() <= 9999; cursor.setDate(cursor.getDate() + 1)) {
      const key = formatYMD(cursor);
      if (key > last || (seriesUntil && key >= seriesUntil)) break;
      if (!matchesRule(ts.rule, start, cursor)) continue;
      const candidate = parseYMDWithTime(key, ts.startTime);
      // The spring-forward gap has no such local occurrence.
      if (ts.startTime && formatHHMM(candidate) !== ts.startTime) continue;
      if (candidate >= rangeStart && candidate <= rangeEnd) results.push(candidate);
      if (results.length >= limit) break;
    }
    return results;
  }

  if (!ts.repeater) {
    if (baseDate >= rangeStart && baseDate <= rangeEnd) {
      return [baseDate];
    }
    return [];
  }

  const results: Date[] = [];
  const { value, unit } = ts.repeater;
  const untilDate = seriesUntil !== null ? parseYMDWithTime(seriesUntil, null) : null;

  // Repeaters generate occurrences forward from the base date only.
  // Walk forward from base, skip until rangeStart, stop after rangeEnd.
  let candidate = new Date(baseDate);

  if ((unit === "d" || unit === "w") && candidate < rangeStart) {
    const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
    const days = value * (unit === "w" ? 7 : 1);
    const steps = Math.floor((dayNumber(rangeStart) - dayNumber(candidate)) / days);
    if (steps > 0) candidate = stepDate(candidate, steps * value, unit);
  }

  // Fast-forward: skip occurrences before rangeStart
  while (candidate < rangeStart) {
    if (untilDate !== null && candidate >= untilDate) return results;
    candidate = stepDate(candidate, value, unit);
  }

  // Collect occurrences within the range
  while (candidate <= rangeEnd && results.length < limit) {
    if (untilDate !== null && candidate >= untilDate) break;
    results.push(new Date(candidate));
    candidate = stepDate(candidate, value, unit);
  }

  return results;
}

function addMonthsClamped(date: Date, months: number): Date {
  const result = new Date(date);
  const originalDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));
  return result;
}

export function stepDate(
  date: Date,
  step: number,
  unit: OrgRepeater["unit"],
): Date {
  const result = new Date(date);
  switch (unit) {
    case "d":
      result.setDate(result.getDate() + step);
      break;
    case "w":
      result.setDate(result.getDate() + step * 7);
      break;
    case "m":
      return addMonthsClamped(result, step);
    case "y":
      result.setFullYear(result.getFullYear() + step);
      break;
  }
  return result;
}

// ── Per-occurrence exceptions ────────────────────────────────────────

/**
 * One concrete occurrence of a (possibly recurring) timestamp, with any
 * per-occurrence exception already applied.
 *
 * `date`, `startTime`, `endTime` are the *final* values after applying
 * any shift/reschedule. `baseDate` and `baseStartMinutes` describe the
 * unshifted slot — used by the agenda renderer to surface the original
 * position and by the edit panel to round-trip back to the right
 * `:EXCEPTION-<date>:` property key.
 *
 * `override` is the override that was applied (`cancelled`, `shift`, or
 * `reschedule`), or `null` if no override was applied.
 */
export interface OccurrenceInstance {
  readonly date: Date;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly baseDate: string;
  readonly baseStartMinutes: number | null;
  readonly override: RecurrenceOverride | null;
  readonly note: string | null;
}

/**
 * Expand a timestamp's occurrences into a date range, applying any
 * per-occurrence exceptions on the way.
 *
 * For non-recurring timestamps, the exception map and `seriesUntil` are
 * both **inert** by design (mirrors the `OrgEntry.exceptions` and
 * `OrgEntry.seriesUntil` invariants): the base timestamp is emitted
 * as-is and both extras are ignored.
 *
 * For recurring timestamps:
 *   - cancelled occurrences stay visible on their original slot
 *   - shifted occurrences move their start (and end, if present); if the
 *     shift crosses midnight, the final calendar day moves with it but
 *     `baseDate` stays at the original slot
 *   - rescheduled occurrences move to a new date and (optionally) new
 *     time, preserving base duration when only a start time is given
 *   - notes attach to the final occurrence
 *   - reschedules that pull an occurrence from outside the page into the
 *     range are surfaced by iterating the exception map directly
 *   - `seriesUntil` (exclusive) truncates the series by base slot —
 *     any occurrence whose base slot is at or after that date is
 *     dropped, including reschedules surfaced by the Step 2 pass
 *   - conversely, a base slot before `seriesUntil` may still produce a
 *     final occurrence after the cutoff if it was rescheduled there
 */
export function expandOccurrences(
  ts: OrgTimestamp,
  exceptions: ReadonlyMap<string, RecurrenceException>,
  rangeStart: Date,
  rangeEnd: Date,
  seriesUntil: string | null = null,
): OccurrenceInstance[] {
  if (ts.taskRule) {
    const slots: OccurrenceInstance[] = [];
    currentTaskOccurrence(ts, slots, exceptions);
    return slots.filter(occ => occ.date >= rangeStart && occ.date <= rangeEnd);
  }
  // Non-recurring: inert. Emit the single base occurrence (if any), no overrides.
  if (!ts.repeater && !ts.rule) {
    return expandRecurrences(ts, rangeStart, rangeEnd).map((date) =>
      buildOccurrence(ts, date, null, null),
    );
  }

  const results: OccurrenceInstance[] = [];
  const seenBaseKeys = new Set<string>();

  for (const baseDate of expandRecurrences(ts, rangeStart, rangeEnd, seriesUntil)) {
    const baseKey = formatYMD(baseDate);
    seenBaseKeys.add(baseKey);
    const exception = exceptions.get(baseKey) ?? null;
    const occ = applyException(ts, baseDate, baseKey, exception);
    if (occ.date < rangeStart || occ.date > rangeEnd) continue;
    results.push(occ);
  }

  // A moved slot may enter the window from any distance. Validate the
  // original slot against the same recurrence and exclusive cutoff.
  for (const [baseKey, exception] of exceptions) {
    if (seenBaseKeys.has(baseKey) || !exception.override || exception.override.kind === "cancelled") continue;
    if (!validDate(baseKey) || (seriesUntil !== null && baseKey >= seriesUntil)) continue;
    const baseDate = parseYMDWithTime(baseKey, ts.startTime);
    const occ = applyException(ts, baseDate, baseKey, exception);
    if (!(occ.date >= rangeStart && occ.date <= rangeEnd)) continue;
    if (!expandRecurrences(ts, baseDate, baseDate, seriesUntil).length) continue;
    results.push(occ);
  }

  return results;
}

/** Test a finite event series without expanding its entire remaining lifetime.
 * At most one slot per exception can be skipped or moved before the window.
 * A move into the window may also originate before it. */
export function hasRemainingEvent(ts: OrgTimestamp, start: Date, until: string,
  exceptions: ReadonlyMap<string, RecurrenceException>): boolean {
  const end = parseYMDWithTime(until, null);
  for (const base of expandRecurrences(ts, start, end, until, exceptions.size + 1)) {
    const key = formatYMD(base);
    const occ = applyException(ts, base, key, exceptions.get(key) ?? null);
    if (occ.override?.kind !== "cancelled" && occ.date >= start) return true;
  }
  for (const [key, exception] of exceptions) {
    if (!exception.override || exception.override.kind === "cancelled" || key >= until) continue;
    const base = parseYMDWithTime(key, ts.startTime);
    if (base < start && applyException(ts, base, key, exception).date >= start &&
      expandRecurrences(ts, base, base, until).length) return true;
  }
  return false;
}

// A cancelled task slot exposes its successor without completing the task.
// Each iteration consumes one distinct cancellation, so the exception map
// bounds the search even for a series without a cutoff.
export function currentTaskOccurrence(ts: OrgTimestamp, slots?: OccurrenceInstance[],
  exceptions = ts.exceptions): OccurrenceInstance | null {
  let base: string | null = ts.date;
  while (base && (!ts.seriesUntil || base < ts.seriesUntil)) {
    const occ = applyException(ts, parseYMDWithTime(base, ts.startTime), base, exceptions?.get(base) ?? null);
    slots?.push(occ);
    if (occ.override?.kind !== "cancelled") return occ;
    if (ts.taskRule) {
      base = nextTaskDate(ts.taskRule, base, ts.startTime, { until: ts.seriesUntil });
    } else if (ts.repeater) {
      const next = stepDate(parseYMDWithTime(base, ts.startTime), ts.repeater.value, ts.repeater.unit);
      if (!Number.isFinite(next.getTime()) || next.getFullYear() > 9999) return null;
      base = formatYMD(next);
    } else return null;
  }
  return null;
}

/** Resolve the displayed date and time of an already selected base slot. */
export function occurrenceForSlot(ts: OrgTimestamp, baseKey: string): OccurrenceInstance {
  return applyException(ts, parseYMDWithTime(baseKey, ts.startTime), baseKey, ts.exceptions?.get(baseKey) ?? null);
}

function applyException(
  ts: OrgTimestamp,
  baseDate: Date,
  baseKey: string,
  exception: RecurrenceException | null,
): OccurrenceInstance {
  const baseStartMinutes = ts.startTime !== null ? hhmmToMinutes(ts.startTime) : null;

  if (exception === null) {
    return buildOccurrence(ts, baseDate, null, null, baseKey, baseStartMinutes);
  }

  const { override, note } = exception;

  if (override?.kind === "cancelled") {
    return buildOccurrence(ts, baseDate, override, note, baseKey, baseStartMinutes);
  }

  if (override?.kind === "shift") {
    const shiftedStart = new Date(baseDate);
    if (ts.rule || ts.taskRule) shiftedStart.setMinutes(shiftedStart.getMinutes() + override.offsetMinutes);
    else shiftedStart.setTime(baseDate.getTime() + override.offsetMinutes * 60_000);
    const finalStartTime = ts.startTime !== null ? formatHHMM(shiftedStart) : null;
    let finalEndTime: string | null = null;
    if (ts.startTime !== null && ts.endTime !== null) {
      let durationMin =
        hhmmToMinutes(ts.endTime) - hhmmToMinutes(ts.startTime);
      if (durationMin < 0) durationMin += 1440; // wrap: end was next-day
      finalEndTime = ts.rule || ts.taskRule
        ? minutesToHHMM((hhmmToMinutes(finalStartTime!) + durationMin) % 1440)
        : formatHHMM(new Date(shiftedStart.getTime() + durationMin * 60_000));
    }
    return {
      date: shiftedStart,
      startTime: finalStartTime,
      endTime: finalEndTime,
      baseDate: baseKey,
      baseStartMinutes,
      override,
      note,
    };
  }

  if (override?.kind === "reschedule") {
    let finalStartTime: string | null = ts.startTime;
    let finalEndTime: string | null = ts.endTime;
    if (override.startTime !== null) {
      finalStartTime = override.startTime;
      if (override.endTime !== null) {
        finalEndTime = override.endTime;
      } else if (ts.startTime !== null && ts.endTime !== null) {
        // Preserve base duration, with same wrap-around handling as shift.
        let durationMin = hhmmToMinutes(ts.endTime) - hhmmToMinutes(ts.startTime);
        if (durationMin < 0) durationMin += 1440;
        const newStartMin = hhmmToMinutes(override.startTime);
        const newEndMin = (newStartMin + durationMin) % 1440;
        finalEndTime = minutesToHHMM(newEndMin);
      } else {
        finalEndTime = null;
      }
    }
    const finalDate = parseYMDWithTime(override.date, finalStartTime);
    return {
      date: finalDate,
      startTime: finalStartTime,
      endTime: finalEndTime,
      baseDate: baseKey,
      baseStartMinutes,
      override,
      note,
    };
  }

  // No override but possibly a note.
  return buildOccurrence(ts, baseDate, null, note, baseKey, baseStartMinutes);
}

function buildOccurrence(
  ts: OrgTimestamp,
  date: Date,
  override: RecurrenceOverride | null,
  note: string | null,
  baseKey?: string,
  baseStartMinutes?: number | null,
): OccurrenceInstance {
  return {
    date,
    startTime: ts.startTime,
    endTime: ts.endTime,
    baseDate: baseKey ?? formatYMD(date),
    baseStartMinutes:
      baseStartMinutes !== undefined
        ? baseStartMinutes
        : ts.startTime !== null
          ? hhmmToMinutes(ts.startTime)
          : null,
    override,
    note,
  };
}

// ── Small date/time helpers used by exception application ────────────

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function formatYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${String(y).padStart(4, "0")}-${m}-${d}`;
}

export function formatHHMM(date: Date): string {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export function hhmmToMinutes(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

function minutesToHHMM(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function parseYMDWithTime(ymd: string, time: string | null): Date {
  const [y, mo, d] = ymd.split("-").map(Number);
  if (time === null) return new Date(y, mo - 1, d, 0, 0, 0, 0);
  const [h, mi] = time.split(":").map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

// Every match belongs to a period congruent to the original period and
// preserves any implicit weekday/month/day. It is therefore a safe new anchor.
// Never anchor on the completion date, even when skipping missed slots.
export function nextTaskDate(rule: Rule, date: string, time: string | null, options: {
  inclusive?: boolean;
  skipThrough?: Date;
  until?: string | null;
}): string | null {
  const { inclusive, skipThrough, until } = options;
  const start = parseYMDWithTime(date, null);
  const cursor = new Date(start);
  cursor.setHours(12);
  if (!inclusive) cursor.setDate(cursor.getDate() + 1);
  if (skipThrough && cursor < skipThrough) {
    cursor.setTime(skipThrough.getTime());
    cursor.setHours(12, 0, 0, 0);
  }
  // Gregorian weekdays and month lengths repeat after 400 years. Multiplying
  // by the interval restores the phase too, even for impossible filters.
  const endYear = Math.min(9999, cursor.getFullYear() + 400 * rule.interval);
  for (; cursor.getFullYear() <= endYear; cursor.setDate(cursor.getDate() + 1)) {
    if (rule.interval > 1) alignRulePeriod(rule, start, cursor);
    if (!Number.isFinite(cursor.getTime()) || cursor.getFullYear() > endYear || (until && formatYMD(cursor) >= until)) break;
    if (!matchesRule(rule, start, cursor)) continue;
    const key = formatYMD(cursor);
    const slot = parseYMDWithTime(key, time);
    if (time && formatHHMM(slot) !== time) continue;
    if (!skipThrough || slot > skipThrough) return key;
  }
  return null;
}
