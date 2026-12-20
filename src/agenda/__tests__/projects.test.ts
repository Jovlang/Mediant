import { describe, expect, it } from "vitest";
import { parseOrg } from "../../org/parser.ts";
import { toggleDoneInSource } from "../../org/sourceEdit.ts";
import { buildProjectIndex } from "../projects.ts";

const today = new Date(2027, 0, 12, 12);
const marker = ":PROPERTIES:\n:PROJECT: t\n:END:";
const root = "* TODO Outcome\n" + marker;
const index = (source: string) => buildProjectIndex(parseOrg(source), today);

describe("project ownership", () => {
  it("keeps kitchen actions, reference material and Wiring in their own contexts", () => {
    const source = [
      "* TODO Kitchen ready for use", "SCHEDULED: <2027-01-11 Mon> DEADLINE: <2027-03-01 Mon>", marker,
      "The new layout must leave room for the dining table.", "** Measurements", "*** NEXT Measure the alcove",
      "*** TODO Choose cabinets", "** WAITING Receive estimate", ":PROPERTIES:", ":WAITING_FOR: Ada", ":END:",
      "** TODO Wiring inspected", marker, "*** NEXT Book electrician", "** Reference",
      "Supplier visit <2027-01-19 Tue 14:00>", "- [ ] Call", "* NEXT Outside",
    ].join("\n");
    const entries = parseOrg(source);
    const before = structuredClone(entries);
    const result = buildProjectIndex(entries, today);
    const [kitchen, wiring] = result.projects;
    expect(kitchen.actions.map(a => a.title)).toEqual(["Measure the alcove", "Choose cabinets", "Receive estimate"]);
    expect(kitchen).toMatchObject({ openCount: 3, nextCount: 1, todoCount: 1, start: "2027-01-11",
      waiting: [{ waitingFor: "Ada" }], review: { reason: "next" } });
    expect(kitchen.subprojects).toEqual([wiring.entry]);
    expect(wiring.owner).toBe(kitchen.entry);
    expect(wiring.openCount).toBe(1);
    expect(result.membership("", entries[7].sourceLineNumber)?.owner).toBe(kitchen.entry);
    expect(result.membership("", entries[8].sourceLineNumber)?.owner).toBeNull();
    expect(entries).toEqual(before);
    const done = index(source.replace("NEXT Measure", "DONE Measure").replace("NEXT Book", "DONE Book"));
    expect(done.needsAttention.map(p => p.review?.reason)).toEqual(["no-next", "review-outcome"]);
    expect(done.projects[0].waiting[0].waitingFor).toBe("Ada");
  });

  it("resets ancestry at file boundaries and resolves equal titles and lines by file", () => {
    const entries = ["a.org", "b.org"].flatMap(file => parseOrg(
      "**** TODO Outside\n" + root + "\n**** Notes\n****** TODO First\n******* NEXT Second", file));
    const result = buildProjectIndex(entries, today);
    for (const file of ["a.org", "b.org"]) {
      expect(result.membership(file, 1)?.owner).toBeNull();
      const project = result.project(file, 2)!;
      expect(project.entry.sourceFile).toBe(file);
      expect(project.openCount).toBe(2);
      expect(result.membership(file, 8)?.owner).toBe(project.entry);
      expect(result.project(file, 8)).toBeUndefined();
    }
  });

  it("propagates suspension through active descendants without losing their own status", () => {
    const result = index(["* WAITING Parent", marker, "** Middle", marker, "**** TODO Inner", marker,
      "***** NEXT Action", root].join("\n"));
    const [parent, middle, inner, active] = result.projects;
    expect(inner.state).toBe("active");
    expect(inner.owner).toBe(middle.entry);
    expect(inner.blockedBy).toBe(parent.entry);
    expect(result.membership("", 13)?.blockedBy).toBe(parent.entry);
    expect(inner.review).toBeNull();
    expect(result.needsAttention).toEqual([active]);
  });
});

describe("weekly review", () => {
  it("distinguishes Foretak from Partitura even with the same open count", () => {
    const source = ["* WAITING Foretak", ":PROPERTIES:", ":PROJECT: t", ":WAITING_FOR: Brønnøysundregisteret",
      ":END:", "* TODO Partitura", marker, "** DONE Audio-synced page turns"].join("\n");
    const result = index(source);
    const [foretak, partitura] = result.projects;
    expect(foretak).toMatchObject({ state: "waiting", entry: { waitingFor: "Brønnøysundregisteret" },
      openCount: 0, review: null });
    expect(partitura).toMatchObject({ openCount: 0, state: "active", actions: [{ todo: "DONE" }],
      review: { reason: "review-outcome" } });
    expect(result.needsAttention).toEqual([partitura]);
    expect(index(source.replace("DONE", "TODO")).needsAttention[0].review?.reason).toBe("no-next");
    expect(index(source.replace("DONE", "NEXT")).needsAttention).toEqual([]);
  });

  it.each([
    ["** NEXT Act\nDEADLINE: <2028-01-01 Sat>\n<2028-02-01 Tue>", "next", false],
    ["** TODO Decide\n** WAITING Reply", "no-next", true],
    ["** WAITING Reply\n** NEXT Later\nSCHEDULED: <2027-02-01 Mon>", "waiting", false],
    ["** TODO Later\nSCHEDULED: <2027-02-01 Mon>", "scheduled", false],
    ["** Child\n" + marker, "subprojects", false],
    ["** WAITING Child\n" + marker, "subprojects", false],
    ["** Child\nSCHEDULED: <2027-02-01 Mon>\n" + marker, "subprojects", false],
    ["** SOMEDAY Child\n" + marker, "no-next", true],
    ["** SOMEDAY Idea", "no-next", true],
    ["** Notes\n- [ ] Check", "empty", true],
    ["** CANCELLED Old\n** DONE Child\n" + marker, "review-outcome", true],
  ] as const)("classifies %s", (body, reason, needsAttention) => {
    expect(index(root + "\n" + body).projects[0].review).toEqual({ reason, needsAttention });
  });

  it("counts each open action once and reviews an empty child independently", () => {
    const result = index([root, "** NEXT Act", "** SOMEDAY Idea", "** TODO Later",
      "SCHEDULED: <2027-03-10 Wed> DEADLINE: <2027-03-12 Fri>", "** NEXT Later still",
      "SCHEDULED: <2027-02-01 Mon>", "** WAITING Reply", "** DONE History", "** Child", marker].join("\n"));
    expect(result.projects[0]).toMatchObject({ openCount: 5, scheduledCount: 2, earliestStart: "2027-02-01",
      nextCount: 1, somedayCount: 1, todoCount: 0, review: { reason: "next" } });
    expect(result.needsAttention).toEqual([result.projects[1]]);
  });

  it.each([["WAITING", "waiting"], ["SOMEDAY", "someday"], ["DONE", "completed"], ["CANCELLED", "cancelled"]])(
    "keeps %s ahead of future starts", (status, state) => {
      expect(index("* " + status + " Project\nSCHEDULED: <2027-02-01 Mon>\n" + marker).projects[0])
        .toMatchObject({ state, review: null });
    });

  it("leaves custom states uninterpreted and does not count an outcome as its own NEXT", () => {
    const result = index(["#+TODO: OPEN | FILED", "* OPEN Custom", marker, "** NEXT Child", marker].join("\n"));
    expect(result.projects[0]).toMatchObject({ state: "custom", review: null });
    expect(result.projects[1]).toMatchObject({ blockedBy: null, review: { reason: "empty" } });
  });

  it("releases a moved project and a skipped repeating action at local midnight", () => {
    const entries = parseOrg(["* Outcome", "SCHEDULED: <2027-01-01 Fri +1w>", ":PROPERTIES:", ":PROJECT: t",
      ":EXCEPTION-2027-01-01: reschedule 2027-01-12 16:00", ":END:", "** NEXT Act",
      "SCHEDULED: <2027-01-05 Tue 14:00 +1w>", ":PROPERTIES:", ":EXCEPTION-2027-01-05: cancelled", ":END:"].join("\n"));
    const before = buildProjectIndex(entries, new Date(2027, 0, 11, 23, 59, 59, 999));
    expect(before.projects[0]).toMatchObject({ state: "upcoming", start: "2027-01-12",
      earliestStart: "2027-01-12", review: null });
    expect(before.membership("", 7)?.blockedBy).toBe(entries[0]);
    const after = buildProjectIndex(entries, new Date(2027, 0, 12));
    expect(after.projects[0]).toMatchObject({ state: "active", review: { reason: "next" } });
    expect(after.membership("", 7)?.blockedBy).toBeNull();
  });

  it("keeps the final repeating action open after completion", () => {
    const source = root + "\n** NEXT Check\nSCHEDULED: <2027-01-12 Tue +1w>";
    expect(index(toggleDoneInSource(source, 5)).projects[0]).toMatchObject({
      openCount: 1, earliestStart: "2027-01-19", review: { reason: "scheduled" },
    });
  });
});

describe("upcoming project events", () => {
  it("keeps events independent of review and assigns each date to its nearest project", () => {
    const result = index([root, "** Notes", "*** Train", "<2027-01-13 Wed 13:02>",
      "** Past", "<2027-01-11 Mon>", "** CANCELLED Cancelled", "<2027-01-14 Thu>",
      "** Child", marker, "*** Return", "<2027-05-01 Sat>", "* Outside", "<2027-01-14 Thu>"].join("\n"));
    const [parent, child] = result.projects;
    expect(parent.events.map(e => e.entry.title)).toEqual(["Train"]);
    expect(child.events.map(e => e.entry.title)).toEqual(["Return"]);
    expect(child).toMatchObject({ openCount: 0, nextCount: 0, review: { reason: "empty", needsAttention: true } });
    expect(parent.openCount).toBe(0);
  });

  it("orders effective starts and keeps the original slot for edits within the 30-day window", () => {
    const [project] = index([root, "** Meeting", ":PROPERTIES:",
      ":EXCEPTION-2027-01-12: cancelled", ":EXCEPTION-2027-01-19: reschedule 2027-01-13 10:45", ":END:",
      "<2027-01-12 Tue 09:00 +1w>", "** Briefing", "<2027-01-13 Wed 08:00>",
      "** Dinner", "<2027-01-13 Wed 18:00>"].join("\n")).projects;
    expect(project.events.map(e => [e.baseDate, e.startTime])).toEqual([
      ["2027-01-13", "08:00"], ["2027-01-19", "10:45"], ["2027-01-13", "18:00"],
      ["2027-01-26", "09:00"], ["2027-02-02", "09:00"], ["2027-02-09", "09:00"],
    ]);
    expect(project.events[1].date.getDate()).toBe(13);
    expect(project.openCount).toBe(0);
    expect(project.review?.needsAttention).toBe(true);
  });
});
