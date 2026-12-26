import { describe, expect, it } from "vitest";
import { parseOrg } from "../../org/parser.ts";
import { toggleDoneInSource } from "../../org/sourceEdit.ts";
import { buildProjectIndex, projectActionRows } from "../projects.ts";

const today = new Date(2027, 0, 12, 12);
const marker = ":PROPERTIES:\n:PROJECT: t\n:END:";
const root = "* TODO Outcome\n" + marker;
const index = (source: string) => buildProjectIndex(parseOrg(source), today);

describe("project ownership", () => {
  it("lists undated notes under their nearest project without changing review", () => {
    const [parent, child] = index(["#+TODO: OPEN | FILED", root, "** Reference", "*** Details",
      "** Past", "<2026-01-01>", "** Scheduled", "SCHEDULED: <2027-01-13>", "** Due", "DEADLINE: <2027-01-15>",
      "** OPEN Custom", "** Child", marker, "*** Ideas", "* Outside"].join("\n")).projects;
    expect(parent.notes.map(e => e.title)).toEqual(["Reference", "Details"]);
    expect(child.notes.map(e => e.title)).toEqual(["Ideas"]);
    expect(child).toMatchObject({ openCount: 0, actions: [], review: { reason: "empty", needsAttention: true } });
  });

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
    expect(kitchen).toMatchObject({ openCount: 3, nextCount: 1, todoCount: 1, earliest: null,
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

describe("project dates", () => {
  it("sorts the displayed plans after skips and moves without changing the outline or sequence", () => {
    const source = [root.replace(":END:", ":PROJECT-MODE: sequential\n:END:"),
      "** TODO First", "SCHEDULED: <2027-01-11 Mon +1w>", ":PROPERTIES:",
      ":EXCEPTION-2027-01-11: cancelled", ":END:",
      "** TODO Expired", "DEADLINE: <2027-01-10 Sun +1w>", ":PROPERTIES:",
      ":SERIES-UNTIL: 2027-01-10", ":END:",
      "** TODO Moved", "DEADLINE: <2027-02-01 Mon 10:00 +1w>", ":PROPERTIES:",
      ":EXCEPTION-2027-02-01: reschedule 2027-01-15 08:00", ":END:",
      "** TODO Later", "DEADLINE: <2027-01-15 Fri 09:00>",
      "** TODO Untimed", "SCHEDULED: <2027-01-16 Sat +1w>", ":PROPERTIES:",
      ":EXCEPTION-2027-01-16: shift -12h", ":END:"].join("\n");
    const result = index(source);
    const [project] = result.projects;
    const rows = projectActionRows(project.actions);
    expect(rows.map(row => row.entry.title)).toEqual(["Untimed", "Moved", "Later", "First", "Expired"]);
    expect(project.actions.map(a => a.title)).toEqual(["First", "Expired", "Moved", "Later", "Untimed"]);
    expect(project.review).toEqual({ reason: "next", needsAttention: false });
  });

  it("keeps statusless deadlines with the nearest project, separate from actions, events and outcomes", () => {
    const source = ["#+TODO: OPEN | FILED", "* Parent", "DEADLINE: <2027-02-20>", marker,
      "** Notes", "*** Cutoff", "DEADLINE: <2027-02-01> DEADLINE: <2027-01-17 09:00>",
      "** Registration", "SCHEDULED: <2027-01-14> DEADLINE: <2027-01-15 10:00 +1d>",
      ":PROPERTIES:", ":EXCEPTION-2027-01-15: cancelled",
      ":EXCEPTION-2027-01-16: reschedule 2027-01-17 08:30-09:00", ":END:",
      "** Start only", "SCHEDULED: <2027-01-13>", "** TODO Submit", "DEADLINE: <2027-01-18>",
      "** OPEN Custom", "DEADLINE: <2027-01-19>", "** Child", "DEADLINE: <2027-01-21>", marker,
      "*** Ruling", "DEADLINE: <2027-01-20>", "*** Ended", "DEADLINE: <2027-01-16 +1d>",
      ":PROPERTIES:", ":SERIES-UNTIL: 2027-01-16", ":END:", "* Outside", "DEADLINE: <2027-01-22>"].join("\n");
    const [parent, child] = index(source).projects;
    expect(parent.scheduled.map(p => [p.entry.title, p.slot.baseDate])).toEqual([
      ["Start only", "2027-01-13"], ["Registration", "2027-01-14"],
    ]);
    expect(parent.deadlines.map(d => [d.entry.title, d.slot.baseDate])).toEqual([
      ["Registration", "2027-01-16"], ["Cutoff", "2027-01-17"], ["Cutoff", "2027-02-01"],
    ]);
    const [moved, early, late] = parent.deadlines;
    expect(moved.slot).toMatchObject({ date: new Date(2027, 0, 17, 8, 30), startTime: "08:30", endTime: "09:00" });
    expect(early.timestamp).toBe(early.entry.planning[1].timestamp);
    expect(late.timestamp).toBe(late.entry.planning[0].timestamp);
    expect(parent).toMatchObject({ openCount: 1, actions: [{ title: "Submit" }], events: [], review: { reason: "no-next" } });
    expect(child).toMatchObject({ openCount: 0, actions: [], events: [], deadlines: [{ entry: { title: "Ruling" } }],
      review: { reason: "empty", needsAttention: true } });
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
    ["** WAITING Reply\n** NEXT Later\nSCHEDULED: <2027-02-01 Mon>", "next", false],
    ["** TODO Later\nSCHEDULED: <2027-02-01 Mon>", "no-next", true],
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
    expect(result.projects[0]).toMatchObject({ openCount: 4, laterCount: 0, earliestStart: null,
      nextCount: 2, somedayCount: 1, todoCount: 1, review: { reason: "next" } });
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

  it("releases a project and its repeating action at local midnight independently of moved plans", () => {
    const entries = parseOrg(["* Outcome", "SCHEDULED: <2027-01-01 Fri +1w>", ":PROPERTIES:", ":PROJECT: t",
      ":EARLIEST: 2027-01-12", ":EXCEPTION-2027-01-01: reschedule 2027-01-25 16:00", ":END:", "** NEXT Act",
      "SCHEDULED: <2027-01-05 Tue 14:00 +1w>", ":PROPERTIES:", ":EXCEPTION-2027-01-05: cancelled", ":END:"].join("\n"));
    const before = buildProjectIndex(entries, new Date(2027, 0, 11, 23, 59, 59, 999));
    expect(before.projects[0]).toMatchObject({ state: "upcoming", earliest: "2027-01-12",
      earliestStart: "2027-01-12", review: null });
    expect(before.laterDate(entries[1])).toBe("2027-01-12");
    const after = buildProjectIndex(entries, new Date(2027, 0, 12));
    expect(after.projects[0]).toMatchObject({ state: "active", review: { reason: "next" } });
    expect(after.laterDate(entries[1])).toBeNull();
  });

  it("keeps the final repeating action open after completion", () => {
    const source = root + "\n** NEXT Check\nSCHEDULED: <2027-01-12 Tue +1w>";
    expect(index(toggleDoneInSource(source, 5)).projects[0]).toMatchObject({
      openCount: 1, earliestStart: null, review: { reason: "next" },
    });
  });
});

describe("upcoming project events", () => {
  it("assigns events to the nearest project and defers empty project review", () => {
    const result = index([root, "** Notes", "*** Train", "<2027-01-13 Wed 13:02>",
      "** Past", "<2027-01-11 Mon>", "** CANCELLED Cancelled", "<2027-01-14 Thu>",
      "** Child", marker, "*** Return", "<2027-05-01 Sat>", "* Outside", "<2027-01-14 Thu>"].join("\n"));
    const [parent, child] = result.projects;
    expect(parent.events.map(e => e.entry.title)).toEqual(["Train"]);
    expect(child.events.map(e => e.entry.title)).toEqual(["Return"]);
    expect(child).toMatchObject({ openCount: 0, nextCount: 0, review: { reason: "events", needsAttention: false } });
    expect(parent.openCount).toBe(0);
  });

  it("defers outcome review only while an upcoming event remains", () => {
    const source = [root, "** DONE Book", "** Train"].join("\n");
    const upcoming = index(source + "\n<2027-01-13 Wed>");
    expect(upcoming.needsAttention).toHaveLength(0);
    expect(upcoming.projects[0].review?.reason).toBe("events");
    expect(index(source + "\n<2027-01-11 Mon>").needsAttention[0].review?.reason).toBe("review-outcome");
    expect(index(source + "\n<2027-01-13 Wed>\n** TODO Pack").needsAttention[0].review?.reason).toBe("no-next");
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
    expect(project.review?.needsAttention).toBe(false);
  });
});

describe("automatic project availability", () => {
  const outcome = (mode: string) => root.replace(":END:", ":PROJECT-MODE: " + mode + "\n:END:");
  const actions = ["** TODO Pack", "** TODO Print", "** NEXT Call"];
  it.each([
    ["sequential", ["NEXT", "TODO", "NEXT"]],
    [" PARALLEL ", ["NEXT", "NEXT", "NEXT"]],
    ["other", ["TODO", "TODO", "NEXT"]],
    ["parallel\n:PROJECT-MODE: parallel", ["TODO", "TODO", "NEXT"]],
  ])("projects %s without modifying source states", (mode, expected) => {
    const result = index([outcome(mode), ...actions].join("\n"));
    const p = result.projects[0];
    expect(p.actions.map(result.effectiveState)).toEqual(expected);
    expect(p.nextCount).toBe(expected.filter(s => s === "NEXT").length);
    expect(p.actions.map(a => a.todo)).toEqual(["TODO", "TODO", "NEXT"]);
  });

  it.each([
    ["** WAITING Reply", "waiting"],
    ["** TODO Later\n:PROPERTIES:\n:EARLIEST: 2027-01-13\n:END:", "later"],
    ["** SOMEDAY Idea", "next"], ["** DONE Finished", "next"], ["** CANCELLED Old", "next"],
  ])("handles a leading %s", (first, reason) => {
    const result = index([outcome("sequential"), first, "** TODO Pack"].join("\n"));
    expect(result.projects[0].review).toMatchObject({ reason, needsAttention: false });
    expect(result.effectiveState(result.projects[0].actions[1])).toBe(reason === "next" ? "NEXT" : "TODO");
  });

  it("reports the first start, honours explicit overrides and releases a completed step", () => {
    const source = [outcome("sequential"), "** TODO First", ":PROPERTIES:", ":EARLIEST: 2027-02-01", ":END:",
      "** TODO Second", ":PROPERTIES:", ":EARLIEST: 2027-01-15", ":END:", "** TODO Third"].join("\n");
    expect(index(source).projects[0]).toMatchObject({ earliestStart: "2027-01-15",
      review: { reason: "later", sequenceStart: "2027-02-01" } });
    expect(index(source + "\n** NEXT Call").projects[0].nextCount).toBe(1);
    const released = index(source.replace("TODO First", "DONE First").replace("TODO Second", "DONE Second"));
    expect(released.effectiveState(released.projects[0].actions[2])).toBe("NEXT");
  });

  it("keeps a repeating step in sequence until closed", () => {
    const source = [outcome("sequential"), "** TODO Check", "SCHEDULED: <2027-01-12 Tue +1d>", "** TODO Pack"].join("\n");
    const first = index(source).projects[0];
    expect(first.nextCount).toBe(1);
    const advanced = toggleDoneInSource(source, first.actions[0].sourceLineNumber, undefined, "en");
    expect(index(advanced).projects[0].review?.reason).toBe("next");
    expect(buildProjectIndex(parseOrg(advanced), new Date(2027, 0, 13)).projects[0].nextCount).toBe(1);
  });

  it("keeps nested execution local and respects suspended ancestors", () => {
    const result = index([outcome("sequential"), "** Child", marker, "*** TODO Manual", "** TODO Parent",
      "* WAITING Hold", marker, "*" + outcome("parallel"), "*** TODO Blocked"].join("\n"));
    expect(result.projects.map(p => p.nextCount)).toEqual([1, 0, 0, 0]);
  });
});
