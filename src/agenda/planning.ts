import type { OrgEntry } from "../org/model.ts";
import { currentTaskOccurrence, toDate, type OccurrenceInstance, type OrgTimestamp } from "../org/timestamp.ts";

// Planning represents the stored obligation. Only an explicit skip exposes
// its successor. Calendar events continue to expand over the visible range.
export function outstandingPlan(entry: OrgEntry, ts: OrgTimestamp, slots?: OccurrenceInstance[]) {
  if (ts.repeater || ts.taskRule) {
    const plan = ts.seriesUntil === undefined ? { ...ts, seriesUntil: entry.seriesUntil } : ts;
    return currentTaskOccurrence(plan, slots, ts.exceptions ?? entry.exceptions);
  }
  return { date: toDate(ts), startTime: ts.startTime, endTime: ts.endTime, baseDate: ts.date,
    baseStartMinutes: null, override: null, note: null };
}
