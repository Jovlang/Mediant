import { expect, it } from "vitest";
import { parseOrg } from "../../org/parser.ts";
import { parseQuickCapture, toggleDoneInSource } from "../../org/sourceEdit.ts";
import { reminders } from "../../reminders.ts";
import { collectDeadlines, collectUndatedTasks, generateAgenda } from "../generate.ts";
import { buildProjectIndex } from "../projects.ts";

const day = (d: number) => new Date(2027, 0, d);
const earliest = (d: number) => ":PROPERTIES:\n:EARLIEST: 2027-01-" + d + "\n:END:";
const project = (d: number) => earliest(d).replace(":END:", ":PROJECT: t\n:PROJECT-MODE: parallel\n:END:");

it("inherits the latest date only from enclosing projects, resetting at siblings and files", () => {
  const entries = [
    ...parseOrg(["* Parent", project(14), "** Child", project(12), "*** Notes", earliest(28),
      "**** NEXT Print", earliest(15), "*** TODO Pack", "** NEXT Call", earliest(11), "* TODO Outside"].join("\n"), "a.org"),
    ...parseOrg("* New", "b.org"), ...parseOrg("* Trip\n" + project(23), "c.org"), ...parseOrg("** NEXT Act", "d.org"),
  ];
  const index = buildProjectIndex(entries, day(10));
  expect(entries.map(index.effectiveEarliest)).toEqual([14, 14, 28, 15, 14, 14, null, null, 23, null]
    .map(d => d && "2027-01-" + d));
  expect(index.needsAttention).toEqual([]);
  expect(collectUndatedTasks(entries, day(10), index).filter(i => i.section === "later").map(i => i.entry.title))
    .toEqual(["Pack", "Call", "Print"]);
  expect(entries[4].earliest).toBeUndefined();
  const open = buildProjectIndex(entries, day(14));
  expect(open.effectiveState(entries[4])).toBe("NEXT");
  expect(open.projects[1]).toMatchObject({ nextCount: 1, laterCount: 1 });
  expect(buildProjectIndex(entries, day(15)).projects[1].nextCount).toBe(2);
});

it("keeps a Friday plan actionable on Monday without duplicating it in Tasks", () => {
  const entries = parseOrg(["* Trip", "SCHEDULED: <2027-01-22>", project(11), "** TODO Pack",
    "SCHEDULED: <2027-01-15> DEADLINE: <2027-01-10>", ":PROPERTIES:", ":REMIND: earliest -1d", ":END:"].join("\n"));
  const monday = buildProjectIndex(entries, day(11));
  expect(monday.projects[0].review?.reason).toBe("next");
  expect(monday.effectiveState(entries[1])).toBe("NEXT");
  expect(collectUndatedTasks(entries, day(11), monday)).toEqual([]);
  expect(collectUndatedTasks(entries, day(10))).toMatchObject([{ section: "later" }]);
  expect(collectDeadlines(entries, day(10))).toHaveLength(1);
  expect(generateAgenda(entries, day(15), 1)[0].items).toHaveLength(1);
  expect(reminders(entries, day(10), 1).map(r => r.due)).toEqual([new Date(2027, 0, 10, 9).getTime()]);
});

it("keeps noncommitments in their own lists and never schedules an implicit alert", () => {
  const entries = parseOrg(["* Trip", project(15), "** WAITING Reply", "** MAYBE Try", "** DONE Sent",
    "** CANCELLED Old", "** Note", "** TODO Pack", "** NEXT Print"].join("\n"));
  expect(collectUndatedTasks(entries, day(14)).map(i => i.section)).toEqual(["waiting", "someday", "done", "cancelled", "later", "later"]);
  expect(generateAgenda(entries, day(15), 1)[0].items).toEqual([]);
  expect(reminders(entries, day(15), 2)).toEqual([]);
});

it("keeps the absolute date through completion and validates an optional single start time", () => {
  const source = "* NEXT Weekly\nSCHEDULED: <2027-01-12 Tue +1w>\n" + earliest(11);
  const next = toggleDoneInSource(source, 1);
  expect(next).toContain("2027-01-19");
  expect(next).toContain(earliest(11));
  expect(parseOrg("* TODO Bad\n" + earliest(32))[0].earliest).toBeUndefined();
  expect(parseQuickCapture("Pack :e 11/01/2027")?.text).toBe("* TODO Pack\n" + earliest(11));
  expect(parseQuickCapture("Pack :e 11/01/2027 12:00")?.text).toContain(":EARLIEST: 2027-01-11 12:00");
  expect(parseQuickCapture("Pack :e 11/01/2027 12:00-13:00")).toBeNull();
  expect(parseOrg("* TODO Bad\n" + earliest(11).replace("01-11", "01-11 24:00"))[0].earliest).toBeUndefined();
});

it("uses the latest inherited minute for availability, sorting and relative reminders", () => {
  const entries = parseOrg(["* Home", project(11).replace("01-11", "01-11 21:00"),
    "** TODO Later", earliest(11).replace("01-11", "01-11 21:15"),
    "** TODO Plants", earliest(11).replace("01-11", "01-11 09:00").replace(":END:", ":REMIND: earliest -30m\n:END:"),
    "** NEXT Kitchen", earliest(11)].join("\n"));
  const at = (hour: number, minute: number) => new Date(2027, 0, 11, hour, minute);
  const before = buildProjectIndex(entries, at(20, 59));
  expect(before.nextAvailability).toBe(at(21, 0).getTime());
  expect(before.projects[0].state).toBe("upcoming");
  expect(collectUndatedTasks(entries, at(20, 59), before).map(row => row.entry.title)).toEqual(["Plants", "Kitchen", "Later"]);
  expect(reminders(entries, day(11), 1).map(r => r.due)).toEqual([at(20, 30).getTime()]);
  const open = buildProjectIndex(entries, at(21, 0));
  expect(open.projects[0]).toMatchObject({ state: "active", nextCount: 2, laterCount: 1 });
  expect(open.nextAvailability).toBe(at(21, 15).getTime());
  expect(buildProjectIndex(entries, at(21, 15)).projects[0].nextCount).toBe(3);
});

it("keeps deadline order and flags only deadlines strictly before effective availability", () => {
  const entries = parseOrg(["* Trip", project(14).replace("01-14", "01-14 07:00"),
    "** TODO Equal", "DEADLINE: <2027-01-14 07:00>",
    "** NEXT Too early", "DEADLINE: <2027-01-14 06:59>",
    "** TODO Same day", "DEADLINE: <2027-01-14>",
    "** TODO Earlier day", "DEADLINE: <2027-01-13>",
    "** WAITING Reply", "DEADLINE: <2027-01-15>",
  ].join("\n"));
  expect(collectDeadlines(entries, day(10)).map(d => [d.entry.title, d.availability?.conflict])).toEqual([
    ["Earlier day", true], ["Same day", false], ["Too early", true], ["Equal", false], ["Reply", undefined],
  ]);
});
