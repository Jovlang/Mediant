import type { OrgEntry } from "../org/model.ts";
import { formatYMD } from "../org/timestamp.ts";
import type { Project, ProjectIndex, ProjectMembership, ProjectReview, ProjectState } from "./model.ts";
import { outstandingPlan } from "./planning.ts";

function scheduledStart(entry: OrgEntry): string | null {
  let start: string | null = null;
  for (const plan of entry.planning) {
    if (plan.kind !== "scheduled") continue;
    const slot = outstandingPlan(entry, plan.timestamp);
    if (!slot) continue;
    const date = formatYMD(slot.date);
    if (!start || date < start) start = date;
  }
  return start;
}

function stateOf(entry: OrgEntry, start: string | null, today: string): ProjectState {
  if (entry.customStatus) return "custom";
  switch (entry.todo) {
    case "WAITING": return "waiting";
    case "SOMEDAY": return "someday";
    case "DONE": return "completed";
    case "CANCELLED": return "cancelled";
    default: return start && start > today ? "upcoming" : "active";
  }
}

interface OutlineProject extends ProjectMembership {
  entry: OrgEntry;
  state: ProjectState;
  start: string | null;
  actions: OrgEntry[];
  children: OutlineProject[];
}

function summarise(project: OutlineProject, today: string): Project {
  const { children, ...details } = project;
  const waiting: OrgEntry[] = [];
  let nextCount = 0, todoCount = 0, somedayCount = 0, scheduledCount = 0;
  let earliestStart: string | null = null;
  for (const action of project.actions) {
    if (action.todo === "WAITING") waiting.push(action);
    else if (action.todo === "SOMEDAY") somedayCount++;
    else if (action.todo === "NEXT" || action.todo === "TODO") {
      const start = scheduledStart(action);
      if (start && start > today) {
        scheduledCount++;
        if (!earliestStart || start < earliestStart) earliestStart = start;
      } else if (action.todo === "NEXT") nextCount++;
      else todoCount++;
    }
  }

  function reviewReason(): ProjectReview["reason"] {
    if (nextCount) return "next";
    if (todoCount) return "no-next";
    if (waiting.length) return "waiting";
    if (scheduledCount) return "scheduled";
    if (children.some(c => c.state === "active" || c.state === "waiting" || c.state === "upcoming")) return "subprojects";
    // Custom workflows give no evidence that the child's outcome was achieved.
    if (somedayCount || children.some(c => c.state === "someday" || c.state === "custom")) return "no-next";
    return project.actions.length || children.length ? "review-outcome" : "empty";
  }

  const reason = reviewReason();
  const needsAttention = reason === "no-next" || reason === "empty" || reason === "review-outcome";
  return {
    ...details, subprojects: children.map(c => c.entry),
    openCount: nextCount + todoCount + waiting.length + scheduledCount + somedayCount,
    nextCount, todoCount, waiting, scheduledCount, earliestStart, somedayCount,
    review: project.state === "active" && !project.blockedBy ? { reason, needsAttention } : null,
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
        entry, owner, blockedBy, start, state: stateOf(entry, start, today), actions: [], children: [],
      };
      parent?.children.push(project);
      outlines.push(project);
      stack.push(project);
    } else if (entry.todo) parent?.actions.push(entry);
  }

  const projects = outlines.map(outline => summarise(outline, today));
  for (const project of projects) {
    const { sourceFile, sourceLineNumber } = project.entry;
    files.get(sourceFile)!.get(sourceLineNumber)!.project = project;
  }
  const membership = (file: string, line: number) => files.get(file)?.get(line);
  return {
    projects, membership, project: (file, line) => membership(file, line)?.project,
    needsAttention: projects.filter(p => p.review?.needsAttention),
  };
}
