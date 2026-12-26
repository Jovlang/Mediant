import type { ProjectPlan } from "../agenda/model.ts";
import { formatLocalDay } from "../dateLabels.ts";
import { t } from "../i18n.ts";
import { formatYMD } from "../org/timestamp.ts";

/** Compare effective values before localization. A range has extra information to show. */
export function earliestLabel(value: string, plans: readonly ProjectPlan[]) {
  const [day, time] = value.split(" ");
  const match = plans.find(({ kind, slot }) => kind === "scheduled" && !slot.endTime &&
    formatYMD(slot.date) === day && (slot.startTime?.padStart(5, "0") ?? undefined) === time);
  return { match, label: t(match ? "earliestScheduled" : "earliest") + " " + formatLocalDay(value) };
}
