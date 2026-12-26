import { availability } from "./agenda/availability.ts";
import { generateAgenda } from "./agenda/generate.ts";
import { isClosedAppearance, type RenderCategory } from "./agenda/model.ts";
import type { OrgEntry } from "./org/model.ts";
import { formatYMD } from "./org/timestamp.ts";
import { parseOrg } from "./org/parser.ts";

function atTime(date: Date, startTime: string | null): number {
  const [hour, minute] = (startTime ?? "09:00").split(":").map(Number);
  return new Date(date).setHours(hour, minute, 0, 0);
}

function defaults(entries: OrgEntry[], today: Date, days: number) {
  const counts = new Map<string, number>();
  return generateAgenda(entries, today, days).flatMap(day => day.items.flatMap(item => {
    const { entry, startTime, date, skipped, baseDate } = item;
    if (skipped || isClosedAppearance(item)) return [];
    if (entry.todo === "MAYBE" && (item.category === "scheduled" || item.category === "deadline")) return [];
    if (item.range && item.range.day > 1) return [];
    if (!startTime && item.category !== "all-day") return [];
    const dateStr = formatYMD(date);
    const due = atTime(date, startTime) - (startTime ? 3600000 : 0);
    // Keep identity stable across title changes and unrelated line insertions.
    const key = item.sourceTimestamp.seriesKey;
    const slot = JSON.stringify([entry.sourceFile, key, baseDate, dateStr, startTime]);
    const index = counts.get(slot) ?? 0;
    counts.set(slot, index + 1);
    return [{ category: item.category, title: entry.title, elapsedYears: item.elapsedYears, dateStr, startTime, due, id: JSON.stringify([slot, index]) }];
  }));
}

interface NotificationItem {
  category: RenderCategory | "reminder";
  title: string;
  elapsedYears?: number;
  dateStr: string;
  startTime: string | null;
  due: number;
  id: string;
}

export function reminders(entries: OrgEntry[], today: Date, days: number): NotificationItem[] {
  const items: NotificationItem[] = defaults(entries.filter(e => !e.reminders), today, days);
  const start = new Date(today).setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + days);
  const counts = new Map<string, number>();
  for (const { entry, earliest } of availability(entries)) {
    if (!entry.reminders || entry.todo === "CANCELLED") continue;
    const seen = new Set<number>();
    function add(due: number, elapsedYears?: number) {
      if (due < start || due >= end.getTime() || seen.has(due)) return;
      seen.add(due);
      const slot = JSON.stringify(["reminder", entry.sourceFile, due]);
      const index = counts.get(slot) ?? 0;
      counts.set(slot, index + 1);
      items.push({ category: "reminder", title: entry.title, elapsedYears, dateStr: formatYMD(new Date(due)),
        startTime: null, due, id: JSON.stringify([slot, index]) });
    }
    for (const rule of entry.reminders) {
      if (rule.target === "absolute") {
        if (entry.todo !== "DONE") add(atTime(new Date(rule.date + "T00:00"), rule.time ?? null));
        continue;
      }
      // Project only the possible target days, even for long lead times.
      const minutes = rule.unit === "d" ? 0 : rule.amount * (rule.unit === "h" ? 60 : 1);
      if (rule.target === "earliest") {
        if (earliest && entry.todo !== "DONE" && entry.todo !== "MAYBE") {
          const [day, time] = earliest.split(" ");
          const date = new Date(day + "T00:00");
          if (rule.unit === "d") date.setDate(date.getDate() - rule.amount);
          add(atTime(date, time ?? null) - minutes * 60000);
        }
        continue;
      }
      const first = new Date(start + minutes * 60000);
      if (rule.unit === "d") first.setDate(first.getDate() + rule.amount);
      for (const day of generateAgenda([entry], first, days + (minutes ? 2 : 0))) {
        for (const item of day.items) {
          const role = item.category === "timed" || item.category === "all-day" ? "event" : item.category;
          if (role !== rule.target || item.skipped || isClosedAppearance(item) ||
              (role !== "event" && entry.todo === "MAYBE") || (item.range && item.range.day > 1)) continue;
          const date = new Date(day.date);
          if (rule.unit === "d") date.setDate(date.getDate() - rule.amount);
          add(atTime(date, item.startTime) - minutes * 60000, item.elapsedYears);
        }
      }
    }
  }
  return items;
}

export function plan(files: { path: string; content: string }[], today: Date) {
  return reminders(files.flatMap(file => parseOrg(file.content, file.path)), today, 2);
}
