import { generateAgenda } from "./agenda/generate.ts";
import { isClosedTask, type OrgEntry } from "./org/model.ts";
import { formatYMD } from "./org/timestamp.ts";
import { parseOrg } from "./org/parser.ts";

export function reminders(entries: OrgEntry[], today: Date, days: number) {
  const counts = new Map<string, number>();
  return generateAgenda(entries, today, days).flatMap(day => day.items.flatMap(item => {
    const { entry, startTime, date, skipped, baseDate } = item;
    if (!startTime || skipped || isClosedTask(entry.todo)) return [];
    const [hour, minute] = startTime.split(":").map(Number);
    const due = new Date(date).setHours(hour, minute, 0, 0) - 3600000;
    const dateStr = formatYMD(date);
    // Keep identity stable across title changes and unrelated line insertions. Count equal slots
    // so even two identical timestamps on one heading get separate reminders.
    const slot = JSON.stringify([entry.sourceFile, item.sourceTimestamp.seriesKey, baseDate, dateStr, startTime]);
    const index = counts.get(slot) ?? 0;
    counts.set(slot, index + 1);
    return [{ title: entry.title, dateStr, startTime, due, id: JSON.stringify([slot, index]) }];
  }));
}

export function plan(files: { path: string; content: string }[], today: Date) {
  return reminders(files.flatMap(file => parseOrg(file.content, file.path)), today, 2);
}
