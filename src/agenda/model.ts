import type { OrgEntry, OrgPlanning } from "../org/model.ts";
import type { OccurrenceInstance, OrgTimestamp } from "../org/timestamp.ts";

/**
 * Display categories — determined at agenda generation time,
 * not during parsing. These reflect UI needs, not Org semantics.
 */
export type RenderCategory = "all-day" | "timed" | "deadline" | "scheduled";

/**
 * A summary of the per-occurrence override applied to this item.
 * `detail` is a short, renderer-ready string (e.g. `"+45m"`,
 * `"from 2026-05-11 17:00-18:00"` or `"from 17:00-18:00"`) suitable
 * for chip text / tooltips.
 */
export interface AgendaItemOverride {
  readonly kind: "cancelled" | "shift" | "reschedule";
  readonly detail: string;
}

/**
 * A single item in the agenda view.
 * Links back to the full OrgEntry for access to title, tags, body, etc.
 *
 * `baseDate` / `baseStartMinutes` describe the unshifted slot and are
 * only populated for occurrences expanded from a *repeating* timestamp
 * (the only places where per-occurrence exceptions take effect). They
 * are `null` for one-off timestamps.
 */
export interface AgendaItem {
  readonly elapsedYears?: number;
  readonly range?: {
    readonly opening: Date;
    readonly day: number;
    readonly total: number;
    readonly closingTime: string | null;
  };
  readonly entry: OrgEntry;
  readonly date: Date;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly category: RenderCategory;
  readonly sourceTimestamp: OrgTimestamp;
  readonly baseDate: string | null;
  readonly baseStartMinutes: number | null;
  readonly instanceNote: string | null;
  readonly override: AgendaItemOverride | null;
  readonly skipped: boolean;
}

/** Completing work leaves the event in place. Cancellation covers the whole heading. */
export function isClosedAppearance(item: AgendaItem): boolean {
  return item.entry.todo === "CANCELLED" || (item.entry.todo === "DONE" &&
    (item.category === "scheduled" || item.category === "deadline"));
}

/**
 * All agenda items for a single calendar day.
 */
export interface AgendaDay {
  readonly date: Date;
  readonly items: readonly AgendaItem[];
}

/**
 * An upcoming deadline shown in the global deadlines section.
 * Separate from per-day AgendaItems — deadlines are displayed
 * at the top of the agenda, not inside a specific day card.
 */
export interface DeadlineItem {
  readonly availability?: { readonly earliest: string; readonly conflict: boolean };
  readonly entry: OrgEntry;
  readonly dueDate: Date;
  readonly daysUntil: number;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly sourceTimestamp: OrgTimestamp;
  readonly baseDate: string | null;
  readonly instanceNote: string | null;
}

/**
 * An open commitment that is past a planning date.
 * Shown in the "Overdue" section at the top of the agenda.
 */
export interface OverdueItem {
  readonly entry: OrgEntry;
  readonly dueDate: Date;
  readonly daysOverdue: number;
  readonly kind: "deadline" | "scheduled";
  readonly sourceTimestamp: OrgTimestamp;
  readonly baseDate: string | null;
  readonly instanceNote: string | null;
}

export interface EarliestItem {
  readonly entry: OrgEntry;
  readonly earliest: string;
}

/**
 * A task list row. Waiting and Later can also include dated tasks.
 */
export interface UndatedTaskItem {
  readonly entry: OrgEntry;
  readonly laterDate?: string;
  readonly section: "later" | "tasks" | "waiting" | "someday" | "done" | "cancelled";
}

/**
 * A 7-day view. Always 7 elements: index 0 = start date, index 6 = start date + 6.
 */
export type AgendaWeek = readonly [
  AgendaDay,
  AgendaDay,
  AgendaDay,
  AgendaDay,
  AgendaDay,
  AgendaDay,
  AgendaDay,
];

export type ProjectState = "active" | "upcoming" | "waiting" | "someday" | "completed" | "cancelled" | "custom";

export interface ProjectMembership {
  /** Nearest enclosing outcome, excluding the heading itself. */
  readonly owner: OrgEntry | null;
  /** Enclosing outcome that suspends ordinary action availability. */
  readonly blockedBy: OrgEntry | null;
}

export interface ProjectReview {
  /** The first step can start later than other deferred actions in a sequence. */
  readonly sequenceStart?: string;
  readonly reason: "next" | "no-next" | "waiting" | "later" | "events" | "subprojects" | "empty" | "review-outcome";
  readonly needsAttention: boolean;
}

export interface ProjectEvent {
  readonly entry: OrgEntry;
  readonly date: Date;
  readonly startTime: string | null;
  readonly baseDate: string;
  readonly timestamp: OrgTimestamp;
}

export interface ProjectPlan extends OrgPlanning {
  readonly entry: OrgEntry;
  readonly slot: OccurrenceInstance;
}

export interface ProjectActionRow {
  readonly entry: OrgEntry;
  readonly plans: readonly ProjectPlan[];
}

export interface Project extends ProjectMembership {
  readonly notes: readonly OrgEntry[];
  readonly events: readonly ProjectEvent[];
  /** Informational dates on directly owned headings without a status. */
  readonly scheduled: readonly ProjectPlan[];
  readonly deadlines: readonly ProjectPlan[];
  readonly entry: OrgEntry;
  readonly state: ProjectState;
  readonly earliest: string | null;
  /** Direct actions include closed history in outline order. */
  readonly actions: readonly OrgEntry[];
  readonly subprojects: readonly OrgEntry[];
  readonly openCount: number;
  readonly nextCount: number;
  readonly todoCount: number;
  readonly waiting: readonly OrgEntry[];
  readonly laterCount: number;
  readonly earliestStart: string | null;
  readonly somedayCount: number;
  /** Only active, unsuspended outcomes participate in automatic review. */
  readonly review: ProjectReview | null;
}

export interface ProjectIndex {
  /** Next availability transition in milliseconds, or Infinity. */
  readonly nextAvailability: number;
  /** Latest local or inherited date and optional time, even if it has passed. */
  readonly effectiveEarliest: (entry: OrgEntry) => string | null;
  readonly laterDate: (entry: OrgEntry) => string | null;
  /** Effective task state for entries in this snapshot. The editor uses entry.todo. */
  readonly effectiveState: (entry: OrgEntry) => OrgEntry["todo"];
  readonly projects: readonly Project[];
  readonly needsAttention: readonly Project[];
  readonly membership: (file: string, line: number) => ProjectMembership | undefined;
  readonly project: (file: string, line: number) => Project | undefined;
}
