import type { OrgEntry, TaskState } from "../org/model.ts";
import { formatYMD } from "../org/timestamp.ts";
import type { Project, ProjectEvent, ProjectIndex } from "./model.ts";
import { scheduledStart, upcomingEvents } from "./projects.ts";

type Group = TaskState | "later" | "notes";
export interface Area {
  readonly tag: string;
  readonly entry: OrgEntry;
  readonly projects: readonly Project[];
  readonly groups: ReadonlyMap<Group, readonly OrgEntry[]>;
  readonly events: readonly ProjectEvent[];
}

export function buildAreas(entries: readonly OrgEntry[], index: ProjectIndex, date: Date) {
  const today = formatYMD(date);
  const declarations = new Map<string, OrgEntry[]>();
  const conflicts: OrgEntry[] = [];
  for (const entry of entries) {
    if (entry.areaConflict) conflicts.push(entry);
    if (!entry.areaTag) continue;
    const definitions = declarations.get(entry.areaTag) ?? [];
    definitions.push(entry);
    declarations.set(entry.areaTag, definitions);
  }

  const members = new Map<string, OrgEntry[]>();
  for (const entry of entries) {
    for (const tag of entry.effectiveTags) {
      if (!declarations.has(tag)) continue;
      const list = members.get(tag) ?? [];
      list.push(entry);
      members.set(tag, list);
    }
  }
  const areas: Area[] = [];
  for (const [tag, definitions] of declarations) {
    if (definitions.length > 1) {
      conflicts.push(...definitions);
      continue;
    }
    const entry = definitions[0];
    const projects: Project[] = [];
    const groups = new Map<Group, OrgEntry[]>();
    const events: ProjectEvent[] = [];
    for (const item of members.get(tag) ?? []) {
      for (const event of upcomingEvents(item, date)) events.push(event);
      const project = index.project(item.sourceFile, item.sourceLineNumber);
      if (project) {
        projects.push(project);
        continue;
      }
      let group: Group = index.effectiveState(item) ?? "notes";
      if (group === "notes" && (item === entry || item.timestamps.length || item.planning.length || item.customStatus)) continue;
      if (group === "TODO" || group === "NEXT") {
        const blocked = index.membership(item.sourceFile, item.sourceLineNumber)?.blockedBy;
        if (blocked || (scheduledStart(item) ?? "") > today) group = "later";
      }
      const rows = groups.get(group) ?? [];
      rows.push(item);
      groups.set(group, rows);
    }
    events.sort((a, b) => a.date.getTime() - b.date.getTime() || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
    areas.push({ tag, entry, projects, groups, events });
  }
  return { areas, conflicts };
}
