import { generateAgenda } from "./agenda/generate.ts";
import { isClosedAppearance } from "./agenda/model.ts";
import type { OrgEntry } from "./org/model.ts";
import { formatYMD } from "./org/timestamp.ts";
import { parseOrg } from "./org/parser.ts";

function reminderTime(date: Date, startTime: string | null): number {
  const [hour, minute] = (startTime ?? "09:00").split(":").map(Number);
  return new Date(date).setHours(hour, minute, 0, 0) - (startTime ? 3600000 : 0);
}

export function reminders(entries: OrgEntry[], today: Date, days: number) {
  const counts = new Map<string, number>();
  return generateAgenda(entries, today, days).flatMap(day => day.items.flatMap(item => {
    const { entry, startTime, date, skipped, baseDate } = item;
    if (skipped || isClosedAppearance(item)) return [];
    if (entry.todo === "MAYBE" && (item.category === "scheduled" || item.category === "deadline")) return [];
    if (item.range && item.range.day > 1) return [];
    if (!startTime && item.category !== "all-day") return [];
    const dateStr = formatYMD(date);
    const due = reminderTime(date, startTime);
    // Keep identity stable across title changes and unrelated line insertions.
    const key = item.sourceTimestamp.seriesKey;
    const slot = JSON.stringify([entry.sourceFile, key, baseDate, dateStr, startTime]);
    const index = counts.get(slot) ?? 0;
    counts.set(slot, index + 1);
    return [{ category: item.category, title: entry.title, elapsedYears: item.elapsedYears, dateStr, startTime, due, id: JSON.stringify([slot, index]) }];
  }));
}

export function plan(files: { path: string; content: string }[], today: Date) {
  return reminders(files.flatMap(file => parseOrg(file.content, file.path)), today, 2);
}
