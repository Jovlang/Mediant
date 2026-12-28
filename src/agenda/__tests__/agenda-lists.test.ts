import { expect, it } from "vitest";
import fixture from "../../../test/agenda-lists.json";
import { parseOrg } from "../../org/parser.ts";
import { collectDeadlines, collectOverdueItems, collectUndatedTasks } from "../generate.ts";

it("shares deadline and task list placement with the Emacs agenda", () => {
  const entries = parseOrg(fixture.source);
  const now = new Date(fixture.now.replace(" ", "T"));
  const titles = ({ entry }: { entry: { title: string } }) => entry.title;
  expect(collectDeadlines(entries, now).filter(d => d.daysUntil <= 30).map(titles)).toEqual(fixture.deadlines);
  expect(collectOverdueItems(entries, now).map(titles)).toEqual(fixture.overdue);
  const tasks = collectUndatedTasks(entries, now);
  for (const key of ["tasks", "later", "waiting", "someday", "done", "cancelled"] as const) {
    expect(tasks.filter(row => row.section === key).map(titles)).toEqual(fixture[key]);
  }
  expect(tasks.find(row => row.section === "later")?.laterDate).toBe(fixture.earliest);
});
