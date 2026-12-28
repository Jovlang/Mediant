import { afterEach, expect, it, vi } from "vitest";
import cases from "../../../test/semantics.json";
import { taskState } from "../../org/model.ts";
import { parseOrg } from "../../org/parser.ts";
import { setTaskStateInSource, toggleDoneInSource } from "../../org/sourceEdit.ts";
import { formatYMD } from "../../org/timestamp.ts";
import { collectInboxItems, collectUndatedTasks, generateAgenda } from "../generate.ts";
import { buildProjectIndex } from "../projects.ts";

const now = new Date(cases.now.replace(" ", "T"));
const org = (lines: string[]) => lines.join("\n") + "\n";

it.each(cases.inbox)("$name", ({ file, source, groups }) => {
  const items = collectInboxItems(parseOrg(org(source), file));
  expect(items.map(group => group.map(entry => entry.title))).toEqual(groups);
});

it.each(cases.outlines)("$name", ({ source, tasks, later, waiting }) => {
  const entries = parseOrg(org(source));
  const index = buildProjectIndex(entries, now);
  const rows = collectUndatedTasks(entries, now, index);
  const owner = (entry: typeof entries[number]) =>
    index.membership(entry.sourceFile, entry.sourceLineNumber)?.owner?.title ?? null;
  expect(rows.filter(r => r.section === "tasks").map(({ entry }) =>
    [entry.title, index.effectiveState(entry), owner(entry)])).toEqual(tasks);
  expect(rows.filter(r => r.section === "later").map(({ entry, laterDate }) =>
    [entry.title, laterDate, owner(entry)])).toEqual(later);
  expect(rows.filter(r => r.section === "waiting").map(r => r.entry.title)).toEqual(waiting);
});

it.each(cases.calendars)("$name", ({ source, days, rows }) => {
  const agenda = generateAgenda(parseOrg(org(source)), now, days);
  expect(agenda.flatMap(day => day.items.map(item => [
    formatYMD(day.date), item.entry.title, item.baseDate, item.startTime, item.skipped, item.instanceNote,
  ]))).toEqual(rows);
});

afterEach(() => { vi.useRealTimers(); });

it.each(cases.edits)("$name", ({ source, action, expected }) => {
  vi.useFakeTimers({ now });
  const text = org(source);
  const state = taskState(action);
  if (action !== "complete" && !state) throw new Error(action);
  const result = state ? setTaskStateInSource(text, 1, state) : toggleDoneInSource(text, 1);
  expect(result).toBe(org(expected));
});
