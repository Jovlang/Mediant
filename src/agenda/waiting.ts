import type { OrgEntry } from "../org/model.ts";
import type { UndatedTaskItem } from "./model.ts";

export function waitingName(entry: OrgEntry): string | undefined {
  return entry.todo === "WAITING" ? entry.waitingFor : undefined;
}

export function groupWaiting(items: readonly UndatedTaskItem[], locale: string) {
  const groups = new Map<string, { name: string; items: UndatedTaskItem[] }>();
  for (const item of items) {
    const name = waitingName(item.entry) ?? "";
    const key = name.toLowerCase();
    const group = groups.get(key) ?? { name, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) =>
    Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, locale));
}
