import type { OrgEntry } from "../org/model.ts";
import type { UndatedTaskItem } from "./model.ts";

export function waitingName(entry: OrgEntry): string | undefined {
  return entry.todo === "WAITING" ? entry.waitingFor : undefined;
}

export function groupTasks(items: readonly UndatedTaskItem[], by: "name" | "tag", locale: string) {
  const groups = new Map<string, { name: string; items: UndatedTaskItem[] }>();
  for (const item of items) {
    const names = by === "tag" ? item.entry.effectiveTags : [waitingName(item.entry) ?? ""];
    for (const name of names.length ? names : [""]) {
      const key = by === "name" ? name.toLowerCase() : name;
      const group = groups.get(key) ?? { name, items: [] };
      group.items.push(item);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) =>
    Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, locale));
}
