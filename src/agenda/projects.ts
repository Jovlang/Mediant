import type { OrgEntry } from "../org/model.ts";
import { expandOccurrences, formatYMD, toDate } from "../org/timestamp.ts";
import type { Project, ProjectEvent, ProjectIndex, ProjectMembership, ProjectReview, ProjectState } from "./model.ts";
import { outstandingPlan } from "./planning.ts";

function scheduledSlot(entry: OrgEntry) {
  let first: ReturnType<typeof outstandingPlan> = null;
  for (const plan of entry.planning) {
    if (plan.kind !== "scheduled") continue;
    const slot = outstandingPlan(entry, plan.timestamp);
    if (slot && (!first || slot.date < first.date)) first = slot;
  }
  return first;
}

export function scheduledStart(entry: OrgEntry): string | null {
  const slot = scheduledSlot(entry);
  return slot ? formatYMD(slot.date) : null;
}

function stateOf(entry: OrgEntry, start: string | null, today: string): ProjectState {
  if (entry.customStatus) return "custom";
  switch (entry.todo) {
    case "WAITING": return "waiting";
    case "MAYBE": return "someday";
    case "DONE": return "completed";
    case "CANCELLED": return "cancelled";
    default: return start && start > today ? "upcoming" : "active";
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
  start: string | null;
  actions: OrgEntry[];
  events: ProjectEvent[];
  children: OutlineProject[];
}

function summarise(project: OutlineProject, today: string, promoted: Set<OrgEntry>): Project {
  const { children, ...details } = project;
  project.events.sort((a, b) => a.date.getTime() - b.date.getTime() ||
    (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  const waiting: OrgEntry[] = [];
  let nextCount = 0, todoCount = 0, somedayCount = 0, scheduledCount = 0;
  let earliest: ReturnType<typeof scheduledSlot> = null;
  const mode = project.state === "active" && !project.blockedBy ? project.entry.projectMode : undefined;
  let first = true;
  let waitingFirst = false;
  let sequenceSlot: ReturnType<typeof scheduledSlot> = null;
  for (const action of project.actions) {
    if (action.todo === "WAITING") {
      if (first && mode === "sequential") waitingFirst = true;
      waiting.push(action);
      first = false;
    } else if (action.todo === "MAYBE") somedayCount++;
    else if (action.todo === "NEXT" || action.todo === "TODO") {
      const slot = scheduledSlot(action);
      if (slot && formatYMD(slot.date) > today) {
        if (first && mode === "sequential") sequenceSlot = slot;
        scheduledCount++;
        if (!earliest || slot.date < earliest.date) earliest = slot;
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
    if (sequenceSlot) return "scheduled";
    if (todoCount) return "no-next";
    if (waiting.length) return "waiting";
    if (scheduledCount) return "scheduled";
    if (children.some(c => c.state === "active" || c.state === "waiting" || c.state === "upcoming")) return "subprojects";
    // Custom workflows give no evidence that the child's outcome was achieved.
    if (somedayCount || children.some(c => c.state === "someday" || c.state === "custom")) return "no-next";
    if (project.events.length) return "events";
    return project.actions.length || children.length ? "review-outcome" : "empty";
  }

  const reason = reviewReason();
  const scheduled = reason === "scheduled" ? sequenceSlot ?? earliest : null;
  const needsAttention = reason === "no-next" || reason === "empty" || reason === "review-outcome";
  return {
    ...details, subprojects: children.map(c => c.entry),
    openCount: nextCount + todoCount + waiting.length + scheduledCount,
    nextCount, todoCount, waiting, scheduledCount, earliestStart: earliest ? formatYMD(earliest.date) : null, somedayCount,
    review: project.state === "active" && !project.blockedBy
      ? {
          reason, needsAttention,
          ...(scheduled && sequenceSlot && { sequenceStart: formatYMD(sequenceSlot.date) }),
          ...(scheduled?.startTime && { scheduledTime: { startTime: scheduled.startTime, endTime: scheduled.endTime } }),
        } : null,
  };
}

/** Supply complete, file-by-file outlines in source order, before agenda filtering. */
export function buildProjectIndex(entries: readonly OrgEntry[], referenceDate: Date): ProjectIndex {
  const today = formatYMD(referenceDate);
  const outlines: OutlineProject[] = [];
  const stack: OutlineProject[] = [];
  const files = new Map<string, Map<number, ProjectMembership & { project?: Project }>>();
  let file: string | undefined;
  for (const entry of entries) {
    if (entry.sourceFile !== file) {
      stack.length = 0;
      file = entry.sourceFile;
      files.set(file, new Map());
    }
    while (stack.length && stack[stack.length - 1].entry.level >= entry.level) stack.pop();
    const parent = stack.at(-1);
    const owner = parent?.entry ?? null;
    const blockedBy = parent && parent.state !== "active" && parent.state !== "custom"
      ? parent.entry : parent?.blockedBy ?? null;
    files.get(file)!.set(entry.sourceLineNumber, { owner, blockedBy });
    if (entry.isProject) {
      const start = scheduledStart(entry);
      const project: OutlineProject = {
        entry, owner, blockedBy, start, state: stateOf(entry, start, today), actions: [], children: [], events: [],
      };
      parent?.children.push(project);
      outlines.push(project);
      stack.push(project);
    } else if (entry.todo) parent?.actions.push(entry);

    // An event belongs to the nearest outcome, including its own heading.
    // Only explicit task states participate in action counts.
    const outcome = stack.at(-1);
    if (!outcome || entry.todo === "CANCELLED") continue;
    for (const event of upcomingEvents(entry, referenceDate)) outcome.events.push(event);
  }

  const promoted = new Set<OrgEntry>();
  const projects = outlines.map(outline => summarise(outline, today, promoted));
  for (const project of projects) {
    const { sourceFile, sourceLineNumber } = project.entry;
    files.get(sourceFile)!.get(sourceLineNumber)!.project = project;
  }
  const membership = (file: string, line: number) => files.get(file)?.get(line);
  return {
    effectiveState: entry => promoted.has(entry) ? "NEXT" : entry.todo,
    projects, membership, project: (file, line) => membership(file, line)?.project,
    needsAttention: projects.filter(p => p.review?.needsAttention),
  };
}
