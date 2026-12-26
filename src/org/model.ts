import type { OrgTimestamp } from "./timestamp.ts";

export const TASK_STATES = ["NEXT", "TODO", "WAITING", "MAYBE", "DONE", "CANCELLED"] as const;

export type TaskState = (typeof TASK_STATES)[number];
export const TASK_KEYWORDS = [...TASK_STATES, "SOMEDAY", "SOMEDAY/MAYBE"] as const;

export function taskState(keyword: string): TaskState | undefined {
  return keyword === "SOMEDAY" || keyword === "SOMEDAY/MAYBE" ? "MAYBE" : TASK_STATES.find(state => state === keyword);
}

export type ProjectMode = "parallel" | "sequential";
export type TodoState = TaskState | null;

export function isClosedTask(state: string | null | undefined): boolean {
  return state === "DONE" || state === "CANCELLED";
}

export type Priority = "A" | "B" | "C" | null;

/**
 * A single checkbox list item (`- [ ] text` / `- [X] text`).
 */
export interface CheckboxItem {
  readonly text: string;
  readonly checked: boolean;
}

/**
 * A SCHEDULED or DEADLINE planning entry attached to a heading.
 */
export interface OrgPlanning {
  readonly kind: "scheduled" | "deadline";
  readonly timestamp: OrgTimestamp;
}

/**
 * Behaviour override for a single recurrence occurrence.
 * Stored in the entry's property drawer keyed by the base (unshifted)
 * occurrence date. See `RecurrenceException`.
 */
export type RecurrenceOverride =
  | { readonly kind: "cancelled" }
  | { readonly kind: "shift"; readonly offsetMinutes: number }
  | {
      readonly kind: "reschedule";
      readonly date: string;
      readonly startTime: string | null;
      readonly endTime: string | null;
    };

/**
 * A per-occurrence deviation from the base recurrence.
 *
 * `override` is behaviour (cancelled / shift / reschedule).
 * `note` is metadata — independent of any override, so a single
 * occurrence can e.g. be shifted AND carry a note, or be cancelled
 * AND carry a note (the note remains visible in the edit panel even
 * if the occurrence is not rendered).
 */
export interface RecurrenceException {
  readonly override: RecurrenceOverride | null;
  readonly note: string | null;
}

/**
 * A single parsed Org heading with all its associated data.
 *
 * This is the parser's output — it mirrors Org semantics faithfully
 * without any agenda/display classification. Classification into
 * render categories (all-day, timed, deadline, scheduled) happens
 * later in the agenda generation stage.
 *
 * Cardinality:
 *   - planning: zero, one, or multiple entries. A heading may have
 *     both a SCHEDULED and a DEADLINE, or multiples of either.
 *   - timestamps: zero or more active timestamps found in the body
 *     or as standalone lines under the heading.
 *   - body: zero or more lines of free text, joined with newlines.
 *     Empty string if no body text.
 *
 * Debug context:
 *   sourceLineNumber points to the heading's line in the .org file
 *   (1-based). Combined with raw timestamp text on OrgTimestamp, this
 *   provides enough context to trace parser output back to source.
 */
export interface OrgEntry {
  /** Local PROJECT property only. Membership is derived from the outline. */
  readonly areaTag?: string;
  readonly areaConflict?: boolean;
  readonly isProject: boolean;
  readonly projectMode?: ProjectMode;
  readonly projectModeConflict?: boolean;
  readonly projectConflict?: "duplicate" | "unknown-value" | "unclosed-drawer";
  /** Local YYYY-MM-DD with optional HH:MM, as written on this heading. */
  readonly earliest?: string;
  readonly reminders?: readonly import("./reminder.ts").Reminder[];
  readonly waitingFor?: string;
  readonly showYears?: boolean;
  readonly level: number;
  readonly customStatus?: string;
  readonly todo: TodoState;
  readonly priority: Priority;
  readonly title: string;
  /** Source offset of the first character of the unmodified title. */
  readonly titleStart?: number;
  readonly localTags: readonly string[];
  readonly effectiveTags: readonly string[];
  readonly planning: readonly OrgPlanning[];
  readonly timestamps: readonly OrgTimestamp[];
  readonly checkboxItems: readonly CheckboxItem[];
  readonly body: string;
  readonly sourceLineNumber: number;
  /** Relative path of the .org file this entry was parsed from. Empty string in static mode. */
  readonly sourceFile: string;
  /**
   * Per-occurrence deviations keyed by base date (YYYY-MM-DD).
   * Always present; an empty map means no exceptions. The map is
   * populated from any `:EXCEPTION-<date>:` / `:EXCEPTION-NOTE-<date>:`
   * properties on the heading, regardless of whether the entry actually
   * has a repeating timestamp — on non-recurring entries the map is
   * **parsed but inert** (expansion never runs, so nothing ever applies).
   * That is intentional; don't "fix" it by applying the map to a single
   * timestamp.
   */
  readonly exceptions: ReadonlyMap<string, RecurrenceException>;
  /**
   * Exclusive end date of the recurring series (`YYYY-MM-DD`), or `null`
   * if the series has no end. Populated from a `:SERIES-UNTIL:` property
   * in the heading's `:PROPERTIES:` drawer.
   *
   * This cutoff is evaluated against the occurrence's **base slot**
   * (the unshifted date implied by the repeater), not the final rendered
   * date after a shift or reschedule. In practice:
   *   - a base occurrence dated exactly `seriesUntil` is excluded
   *   - a reschedule keyed to a base date at/after `seriesUntil` is
   *     ignored, because that slot no longer exists in the series
   *   - a reschedule keyed to a base date before `seriesUntil` may still
   *     land after the end date, because the original slot was valid
   *
   * This matches the "split into two headings" model: the successor
   * heading may start *on* `seriesUntil` without overlap, while moved
   * occurrences from the earlier heading can still appear after the
   * handoff when they originate from an earlier base slot.
   *
   * Like `exceptions`, this is parsed regardless of whether the entry
   * has a repeater. On non-recurring entries it is **parsed but inert**
   * (expansion never runs).
   */
  readonly seriesUntil: string | null;
}
