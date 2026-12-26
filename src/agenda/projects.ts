import { availability } from "./availability.ts";
import type { OrgEntry } from "../org/model.ts";
import { expandOccurrences, formatYMD, toDate } from "../org/timestamp.ts";
import type {
  Project, ProjectActionRow, ProjectEvent, ProjectIndex, ProjectMembership, ProjectPlan, ProjectReview, ProjectState,
} from "./model.ts";
import { outstandingPlan } from "./planning.ts";

export function projectPlans(entry: OrgEntry, kind?: ProjectPlan["kind"]): readonly ProjectPlan[] {
  const plans: ProjectPlan[] = [];
  for (const plan of entry.planning) {
    if (kind && plan.kind !== kind) continue;
    const slot = outstandingPlan(entry, plan.timestamp);
    if (slot) plans.push({ entry, ...plan, slot });
  }
  return plans;
}

function comparePlans(a: ProjectPlan, b: ProjectPlan) {
  // A shift can change the hour on an untimed Date without giving it a display time.
  return formatYMD(a.slot.date).localeCompare(formatYMD(b.slot.date)) ||
    (a.slot.startTime ?? "").localeCompare(b.slot.startTime ?? "");
}

function earliestPlan(plans: readonly ProjectPlan[]) {
  let first: ProjectPlan | undefined;
  for (const plan of plans) {
    if (!first || comparePlans(plan, first) < 0) first = plan;
  }
  return first;
}

/** Sort display rows only. Sequential availability and subtree moves use outline order. */
export function projectActionRows(actions: readonly OrgEntry[]): readonly ProjectActionRow[] {
  const rows = actions.map(entry => {
    const plans = projectPlans(entry);
    return { entry, plans, first: earliestPlan(plans) };
  });
  return rows.sort((a, b) => {
    if (!a.first || !b.first) return Number(!a.first) - Number(!b.first);
    return comparePlans(a.first, b.first);
  });
}

function stateOf(entry: OrgEntry, deferred: boolean): ProjectState {
  if (entry.customStatus) return "custom";
  switch (entry.todo) {
    case "WAITING": return "waiting";
    case "MAYBE": return "someday";
    case "DONE": return "completed";
    case "CANCELLED": return "cancelled";
    default: return deferred ? "upcoming" : "active";
  }
}

export function upcomingEvents(entry: OrgEntry, referenceDate: Date): ProjectEvent[] {
  const events: ProjectEvent[] = [];
  if (entry.todo === "CANCELLED") return events;
  const startDay = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const repeatEnd = new Date(startDay);
  repeatEnd.setDate(repeatEnd.getDate() + 30);
  repeatEnd.setMilliseconds(-1);
  for (const timestamp of entry.timestamps) {
    const end = timestamp.repeater || timestamp.rule ? repeatEnd : toDate(timestamp);
    if (end < startDay) continue;
    const until = timestamp.seriesUntil === undefined ? entry.seriesUntil : timestamp.seriesUntil;
    for (const slot of expandOccurrences(timestamp, timestamp.exceptions ?? entry.exceptions, startDay, end, until)) {
      if (slot.override?.kind === "cancelled") continue;
      const { date, startTime, baseDate } = slot;
      events.push({ entry, timestamp, date, startTime, baseDate });
    }
  }
  return events;
}

interface OutlineProject extends ProjectMembership {
  entry: OrgEntry;
  state: ProjectState;
  earliest: string | null;
  actions: OrgEntry[];
  notes: OrgEntry[];
  scheduled: ProjectPlan[];
  deadlines: ProjectPlan[];
  events: ProjectEvent[];
  children: OutlineProject[];
}

function summarise(project: OutlineProject, laterDate: ProjectIndex["laterDate"], promoted: Set<OrgEntry>): Project {
  const { children, ...details } = project;
  project.scheduled.sort(comparePlans);
  project.deadlines.sort(comparePlans);
  project.events.sort((a, b) => a.date.getTime() - b.date.getTime() ||
    (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  const waiting: OrgEntry[] = [];
  let nextCount = 0, todoCount = 0, somedayCount = 0, laterCount = 0;
  let earliestStart: string | null = null;
  const mode = project.state === "active" && !project.blockedBy ? project.entry.projectMode : undefined;
  let first = true;
  let waitingFirst = false;
  let sequenceStart: string | null = null;
  for (const action of project.actions) {
    if (action.todo === "WAITING") {
      if (first && mode === "sequential") waitingFirst = true;
      waiting.push(action);
      first = false;
    } else if (action.todo === "MAYBE") somedayCount++;
    else if (action.todo === "NEXT" || action.todo === "TODO") {
      const start = laterDate(action);
      if (start) {
        if (first && mode === "sequential") sequenceStart = start;
        laterCount++;
        if (!earliestStart || start < earliestStart) earliestStart = start;
      } else if (action.todo === "NEXT") nextCount++;
      else if (mode === "parallel" || (mode === "sequential" && first)) {
        promoted.add(action);
        nextCount++;
      } else todoCount++;
      first = false;
    }
  }

  function reviewReason(): ProjectReview["reason"] {
    if (nextCount) return "next";
    if (waitingFirst) return "waiting";
    if (sequenceStart) return "later";
    if (todoCount) return "no-next";
    if (waiting.length) return "waiting";
    if (laterCount) return "later";
    if (children.some(c => c.state === "active" || c.state === "waiting" || c.state === "upcoming")) return "subprojects";
    // Custom workflows give no evidence that the child's outcome was achieved.
    if (somedayCount || children.some(c => c.state === "someday" || c.state === "custom")) return "no-next";
    if (project.events.length) return "events";
    return project.actions.length || children.length ? "review-outcome" : "empty";
  }

  const reason = reviewReason();
  const needsAttention = reason === "no-next" || reason === "empty" || reason === "review-outcome";
  return {
    ...details, subprojects: children.map(c => c.entry),
    openCount: nextCount + todoCount + waiting.length + laterCount,
    nextCount, todoCount, waiting, laterCount, earliestStart, somedayCount,
    review: project.state === "active" && !project.blockedBy
      ? {
          reason, needsAttention,
          ...(reason === "later" && sequenceStart && { sequenceStart }),
        } : null,
  };
}

/** Supply complete, file-by-file outlines in source order, before agenda filtering. */
export function buildProjectIndex(entries: readonly OrgEntry[], referenceDate: Date): ProjectIndex {
  const now = referenceDate.getTime();
  let nextAvailability = Infinity;
  const outlines: OutlineProject[] = [];
  const byEntry = new Map<OrgEntry, OutlineProject>();
  const files = new Map<string, Map<number, ProjectMembership & { project?: Project }>>();
  const dates = new Map<OrgEntry, string>();
  const deferred = new Map<OrgEntry, string>();
  for (const { entry, owner, earliest } of availability(entries)) {
    if (earliest) {
      dates.set(entry, earliest);
      const [day, time = "00:00"] = earliest.split(" ");
      const start = new Date(day + "T" + time).getTime();
      if (start > now) {
        deferred.set(entry, earliest);
        nextAvailability = Math.min(nextAvailability, start);
      }
    }
    const file = entry.sourceFile;
    if (!files.has(file)) files.set(file, new Map());
    const parent = owner ? byEntry.get(owner) : undefined;
    const blockedBy = parent && parent.state !== "active" && parent.state !== "custom" && parent.state !== "upcoming"
      ? parent.entry : parent?.blockedBy ?? null;
    files.get(file)!.set(entry.sourceLineNumber, { owner, blockedBy });
    if (entry.isProject) {
      const project: OutlineProject = {
        entry, owner, blockedBy, earliest, state: stateOf(entry, deferred.has(entry)),
        actions: [], notes: [], children: [], scheduled: [], deadlines: [], events: [],
      };
      parent?.children.push(project);
      outlines.push(project);
      byEntry.set(entry, project);
    } else if (entry.todo) {
      parent?.actions.push(entry);
    } else if (parent && !entry.customStatus) {
      if (!entry.timestamps.length && !entry.planning.length) parent.notes.push(entry);
      for (const plan of projectPlans(entry)) {
        const group = plan.kind === "scheduled" ? parent.scheduled : parent.deadlines;
        group.push(plan);
      }
    }

    // An event belongs to the nearest outcome, including its own heading.
    // Only explicit task states participate in action counts.
    const outcome = entry.isProject ? byEntry.get(entry) : parent;
    if (!outcome || entry.todo === "CANCELLED") continue;
    for (const event of upcomingEvents(entry, referenceDate)) outcome.events.push(event);
  }

  const promoted = new Set<OrgEntry>();
  const effectiveEarliest = (entry: OrgEntry) => dates.get(entry) ?? null;
  const laterDate = (entry: OrgEntry) => deferred.get(entry) ?? null;
  const projects = outlines.map(outline => summarise(outline, laterDate, promoted));
  for (const project of projects) {
    const { sourceFile, sourceLineNumber } = project.entry;
    files.get(sourceFile)!.get(sourceLineNumber)!.project = project;
  }
  const membership = (file: string, line: number) => files.get(file)?.get(line);
  return {
    effectiveEarliest, laterDate, nextAvailability,
    effectiveState: entry => promoted.has(entry) ? "NEXT" : entry.todo,
    projects, membership, project: (file, line) => membership(file, line)?.project,
    needsAttention: projects.filter(p => p.review?.needsAttention),
  };
}
