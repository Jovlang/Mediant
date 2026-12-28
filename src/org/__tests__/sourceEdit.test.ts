import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendAgendaItemToSource,
  appendOrgTextToSource,
  appendQuickCapture, parseQuickCapture, waitingExpression, waitingCompletion,
  deleteOrgBlockInSource,
  moveSubtreesToRoot, swapSiblingSubtrees,
  replaceOrgBlockInSource,
  setTaskStateInSource,
  toggleCheckboxInSource,
  toggleDoneInSource,
} from "../sourceEdit.ts";
import { parseOrg } from "../parser.ts";
import { parseDocument } from "../document.ts";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 22, 10, 0, 0));
});

describe("swapSiblingSubtrees", () => {
  it("preserves BOM, CRLF, opaque blocks, drawers and an unterminated EOF", () => {
    const prefix = "\uFEFF#+TITLE: Notes\r\n";
    const first = "* A\r\n:PROPERTIES:\r\n:ID: stable\r\n:END:\r\n** Child";
    const last = "* B\r\n#+begin_src text\r\n* Literal\r\n#+end_src";
    const doc = parseDocument(prefix + first + "\r\n" + last);
    expect(swapSiblingSubtrees(doc, doc.headings[0], doc.headings[2])).toBe(prefix + last + "\r\n" + first);
  });

  it.each(["* A\n** Child", "*** Deep\n** Shallow", "* A\n* COMMENT Hidden\n* B", "* A\n* B\n* C"])(
    "refuses to reparent or skip headings in %s", source => {
      const doc = parseDocument(source);
      expect(swapSiblingSubtrees(doc, doc.headings[0], doc.headings.at(-1)!)).toBe(source);
    });
});

describe("replaceOrgBlockInSource", () => {
  it("replaces heading and planning lines", () => {
    const source =
      "** TODO Task\n" +
      "SCHEDULED: <2026-04-07 ti.>";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** TODO Task renamed\nDEADLINE: <2026-04-09 to.>",
    );

    expect(updated).toBe(
      "** TODO Task renamed\n" +
      "DEADLINE: <2026-04-09 to.>",
    );
  });

  it("replaces old checkbox lines with newText checkboxes", () => {
    const source =
      "** TODO Task\n" +
      "- [ ] First\n" +
      "- [X] Second";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** TODO Task\n- [X] Replacement",
    );

    expect(updated).toBe(
      "** TODO Task\n" +
      "- [X] Replacement",
    );
  });

  it("preserves additional bare timestamps when replacing the first event timestamp", () => {
    const source =
      "** Event\n" +
      "<2026-04-07 ti. 10:00>\n" +
      "<2026-04-08 on. 11:00>";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** Event updated\n<2026-04-07 ti. 12:00>",
    );

    expect(updated).toBe(
      "** Event updated\n" +
      "<2026-04-07 ti. 12:00>\n" +
      "<2026-04-08 on. 11:00>",
    );
  });

  it("preserves inactive bare timestamps when replacing an entry", () => {
    const source =
      "** TODO Jeg burde lage mitt eget tivoli.\n" +
      "[2026-05-16 lø. 17:53]";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** TODO Jeg burde lage mitt eget tivoli.",
    );

    expect(updated).toBe(
      "** TODO Jeg burde lage mitt eget tivoli.\n" +
      "[2026-05-16 lø. 17:53]",
    );
  });

  it("preserves raw prose lines and blank lines not owned by newText", () => {
    const source =
      "** TODO Task\n" +
      "SCHEDULED: <2026-04-07 ti.>\n" +
      "\n" +
      "Some hand-written notes.\n" +
      "Meet at <2026-05-18 ma. 14:00> sharp.";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** TODO Task renamed",
    );

    expect(updated).toBe(
      "** TODO Task renamed\n" +
      "\n" +
      "Some hand-written notes.\n" +
      "Meet at <2026-05-18 ma. 14:00> sharp.",
    );
  });

  it("removes prior planning lines when the new block contains a planning line", () => {
    const source =
      "** TODO Task\n" +
      "DEADLINE: <2026-04-10 fr.>\n" +
      "SCHEDULED: <2026-04-07 ti.>";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** TODO Task\nSCHEDULED: <2026-04-11 lø.>",
    );

    expect(updated).toBe(
      "** TODO Task\n" +
      "SCHEDULED: <2026-04-11 lø.>",
    );
  });

  it("removes old bare event timestamps when converting an event to an unscheduled TODO", () => {
    const source =
      "** Event\n" +
      "<2026-04-07 ti. 10:00>";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** TODO Event",
    );

    expect(updated).toBe(
      "** TODO Event",
    );
  });

  it("removes old planning lines when converting a scheduled TODO to an event", () => {
    const source =
      "** TODO Task\n" +
      "SCHEDULED: <2026-04-07 ti.>";

    const updated = replaceOrgBlockInSource(
      source,
      1,
      "** Task\n<2026-04-08 on. 11:00>",
    );

    expect(updated).toBe(
      "** Task\n" +
      "<2026-04-08 on. 11:00>",
    );
  });

  it("is a no-op when the source line is out of range", () => {
    const source = "** TODO Task\n";
    expect(replaceOrgBlockInSource(source, 5, "** TODO Other\n")).toBe(source);
  });

  it("does not treat heading-like text inside a #+begin_src description block as an entry boundary", () => {
    const source =
      "** Event\n" +
      "#+begin_src description\n" +
      "  * not a heading\n" +
      "#+end_src\n" +
      "** Next\n";
    const out = replaceOrgBlockInSource(
      source,
      1,
      "** Event\n#+begin_src description\n  * not a heading\n#+end_src",
    );
    expect(out).toBe(
      "** Event\n#+begin_src description\n  * not a heading\n#+end_src\n** Next\n",
    );
  });

  it("preserves PROPERTIES drawer when the description block is replaced", () => {
    const source =
      "** Yoga\n" +
      "#+begin_src description\n" +
      "  Old body.\n" +
      "#+end_src\n" +
      ":PROPERTIES:\n" +
      ":EXCEPTION-2026-04-27: cancelled\n" +
      ":END:\n";
    const out = replaceOrgBlockInSource(
      source,
      1,
      "** Yoga\n#+begin_src description\n  New body.\n#+end_src",
    );
    expect(out).toContain(":EXCEPTION-2026-04-27: cancelled");
    expect(out).toContain("New body.");
    expect(out).not.toContain("Old body.");
  });

  it("replaces entry that has description block + PROPERTIES and another entry follows", () => {
    const source =
      "** Yoga\n" +
      "#+begin_src description\n" +
      "  Notes.\n" +
      "#+end_src\n" +
      ":PROPERTIES:\n" +
      ":EXCEPTION-2026-04-27: cancelled\n" +
      ":END:\n" +
      "** Run\n";
    const out = replaceOrgBlockInSource(
      source,
      1,
      "** Yoga :health:\n#+begin_src description\n  Updated.\n#+end_src",
    );
    // Following entry is intact
    expect(out).toContain("** Run\n");
    // Exception property is preserved
    expect(out).toContain(":EXCEPTION-2026-04-27: cancelled");
    expect(out).toContain("Updated.");
  });
});

const todoLog = ':LOGBOOK:\n- State "DONE"       from "TODO"       [2026-04-22 Wed 10:00]\n:END:\n';
const nextLog = ':LOGBOOK:\n- State "DONE"       from "NEXT"       [2026-04-22 Wed 10:00]\n:END:\n';

describe("toggleDoneInSource", () => {
  it("reopens a cancelled task without advancing its repeater", () => {
    const source = "** CANCELLED Review\nSCHEDULED: <2026-04-22 Wed +1w>\n";
    expect(toggleDoneInSource(source, 1)).toBe(source.replace("CANCELLED", "TODO"));
  });

  it("completes a waiting task with a deadline and reopens it as TODO", () => {
    const source = "** WAITING Reply\nDEADLINE: <2026-04-24 Fri>\n";
    const completed = toggleDoneInSource(source, 1);
    const log = ':LOGBOOK:\n- State "DONE"       from "WAITING"    [2026-04-22 Wed 10:00]\n:END:\n';
    expect(completed).toBe(source.replace("WAITING", "DONE") + log);
    expect(toggleDoneInSource(completed, 1)).toBe(source.replace("WAITING", "TODO") + log);
  });

  it("logs closed states newest first below properties, preserving CRLF and the final line", () => {
    vi.setSystemTime(new Date(2026, 11, 11, 11, 35));
    const source = "* SOMEDAY Read\r\n:PROPERTIES:\r\n:ID: book\r\n:END:\r\nNotes";
    const done = setTaskStateInSource(source, 1, "DONE", "nb");
    const log = '- State "DONE"       from "SOMEDAY"    [2026-12-11 fr. 11:35]';
    expect(done).toBe(source.replace("SOMEDAY", "DONE").replace("Notes", ":LOGBOOK:\r\n" + log + "\r\n:END:\r\nNotes"));
    expect(setTaskStateInSource(done, 1, "DONE")).toBe(done);
    const cancelled = setTaskStateInSource(done, 1, "CANCELLED", "nb");
    expect(cancelled).toBe(done.replace("DONE", "CANCELLED").replace(log,
      '- State "CANCELLED"  from "DONE"       [2026-12-11 fr. 11:35]\r\n' + log));
  });

  it("reuses an indented logbook while preserving old body logs, literal text and child drawers", () => {
    const body = '#+begin_src text\n:LOGBOOK:\n:END:\n#+end_src\n- State "TODO" from "NEXT" [2026-04-01 Wed 09:00]\n';
    const child = "** Child\n:LOGBOOK:\n:END:";
    const source = "* TODO Review\n  :logbook:\n  CLOCK: [2026-04-21 Tue 10:00]\n  :END:\n" + body + child;
    expect(toggleDoneInSource(source, 1)).toBe(source.replace("TODO Review", "DONE Review")
      .replace("  CLOCK:", '  - State "DONE"       from "TODO"       [2026-04-22 Wed 10:00]\n  CLOCK:'));
    const nested = body + "  :LOGBOOK:\n  :END:\n" + child;
    expect(toggleDoneInSource("* TODO Review\n" + nested, 1)).toBe("* DONE Review\n" + todoLog + nested);
  });

  it("leaves a recurring event intact when its task is completed", () => {
    const source = "** MAYBE Read\n<2026-04-22 Wed +1w>\n";
    expect(toggleDoneInSource(source, 1).replace(/^:LOGBOOK:\n- State .*\n:END:\n/m, "")).toBe(source.replace("MAYBE", "DONE"));
  });

  it("flips TODO to DONE without touching the rest of the block for non-repeating items", () => {
    const source =
      "** TODO Task :work:\n" +
      "SCHEDULED: <2026-04-07 ti.>\n" +
      "Body.\n";

    expect(toggleDoneInSource(source, 1)).toBe(
      "** DONE Task :work:\n" +
      "SCHEDULED: <2026-04-07 ti.>\n" +
      todoLog +
      "Body.\n",
    );
  });

  it("advances all repeating plans from any row without advancing the concert", () => {
    const source = "* NEXT Concert\nSCHEDULED: <2026-04-20 Mon +1w> DEADLINE: <2026-04-21 Tue +1w>\n<2026-04-22 Wed +1w>";
    for (const match of source.matchAll(/</g)) {
      expect(toggleDoneInSource(source, 1, match.index)).toBe(source.replace("04-20", "04-27").replace("04-21", "04-28").replace("\n<", "\n" + nextLog + "<"));
    }
  });

  it("advances past skipped plans using the original slot and stops at the exclusive cutoff", () => {
    const source = "* TODO Practice\nSCHEDULED: <2026-04-01 Wed +1w>\n:PROPERTIES:\n" +
      ":EXCEPTION-2026-04-01: cancelled\n:EXCEPTION-2026-04-08: shift +1d\n" +
      ":EXCEPTION-2026-04-15: cancelled\n:SERIES-UNTIL: 2026-04-29\n:END:\n";
    const last = toggleDoneInSource(source, 1);
    expect(last).toBe(source.replace("<2026-04-01", "<2026-04-22") + todoLog);
    expect(toggleDoneInSource(last, 1)).toContain("* DONE Practice\nSCHEDULED: <2026-04-22 Wed +1w>");
  });

  it("advances + repeaters by exactly one interval and keeps TODO", () => {
    const source =
      "** TODO Rent\n" +
      "DEADLINE: <2026-04-01 Wed +1m>\n";

    expect(toggleDoneInSource(source, 1)).toBe(
      "** TODO Rent\n" +
      "DEADLINE: <2026-05-01 Fri +1m>\n" + todoLog,
    );
  });

  it("advances ++ repeaters until they land in the future", () => {
    const source =
      "** TODO Call Father\n" +
      "DEADLINE: <2026-04-01 Wed ++1w>\n";

    expect(toggleDoneInSource(source, 1)).toBe(
      "** TODO Call Father\n" +
      "DEADLINE: <2026-04-29 Wed ++1w>\n" + todoLog,
    );
  });

  it("advances ++ yearly repeaters until they land in the future", () => {
    const source =
      "** TODO Tax\n" +
      "DEADLINE: <2024-04-01 Mon ++1y>\n";

    expect(toggleDoneInSource(source, 1)).toBe(
      "** TODO Tax\n" +
      "DEADLINE: <2027-04-01 Thu ++1y>\n" + todoLog,
    );
  });

  it("advances .+ repeaters from today", () => {
    const source =
      "** TODO Batteries\n" +
      "DEADLINE: <2026-04-01 Wed .+1m>\n";

    expect(toggleDoneInSource(source, 1)).toBe(
      "** TODO Batteries\n" +
      "DEADLINE: <2026-05-22 Fri .+1m>\n" + todoLog,
    );
  });

  it("advances .+ yearly repeaters from today", () => {
    const source =
      "** TODO Passport\n" +
      "DEADLINE: <2024-04-01 Mon .+1y>\n";

    expect(toggleDoneInSource(source, 1)).toBe(
      "** TODO Passport\n" +
      "DEADLINE: <2027-04-22 Thu .+1y>\n" + todoLog,
    );
  });

  it("uses the current time for timed ++ repeaters", () => {
    const source =
      "** TODO Trash\n" +
      "DEADLINE: <2026-04-08 Wed 20:00 ++1d>\n";

    expect(toggleDoneInSource(source, 1)).toBe(
      "** TODO Trash\n" +
      "DEADLINE: <2026-04-22 Wed 20:00 ++1d>\n" + todoLog,
    );
  });

  it("does nothing for headings without TODO/DONE", () => {
    const source = "** Plain heading\n";
    expect(toggleDoneInSource(source, 1)).toBe(source);
  });

  it("does not confuse description block content as an entry boundary when toggling", () => {
    const source =
      "** TODO Task\n" +
      "#+begin_src description\n" +
      "  * not a heading\n" +
      "  ** also not a heading\n" +
      "#+end_src\n";
    expect(toggleDoneInSource(source, 1)).toBe(
      "** DONE Task\n" +
      todoLog +
      "#+begin_src description\n" +
      "  * not a heading\n" +
      "  ** also not a heading\n" +
      "#+end_src\n",
    );
  });

  it("advances repeater correctly when entry has a description block", () => {
    const source =
      "** TODO Yoga\n" +
      "SCHEDULED: <2026-04-22 Wed +1w>\n" +
      "#+begin_src description\n" +
      "  Bring mat.\n" +
      "#+end_src\n";
    const out = toggleDoneInSource(source, 1);
    expect(out).toContain("SCHEDULED: <2026-04-29 Wed +1w>");
    expect(out).toContain("#+begin_src description\n  Bring mat.\n#+end_src");
  });
});

describe("toggleCheckboxInSource", () => {
  it("flips an unchecked box to X", () => {
    const source =
      "** TODO Buy stuff\n" +
      "- [X] Milk\n" +
      "- [ ] Bread\n" +
      "- [ ] Eggs\n";

    expect(toggleCheckboxInSource(source, 1, 1)).toBe(
      "** TODO Buy stuff\n" +
      "- [X] Milk\n" +
      "- [X] Bread\n" +
      "- [ ] Eggs\n",
    );
  });

  it("flips a checked box back to unchecked", () => {
    const source =
      "** TODO Buy stuff\n" +
      "- [X] Milk\n" +
      "- [X] Bread\n" +
      "- [ ] Eggs\n";

    expect(toggleCheckboxInSource(source, 1, 0)).toBe(
      "** TODO Buy stuff\n" +
      "- [ ] Milk\n" +
      "- [X] Bread\n" +
      "- [ ] Eggs\n",
    );
  });

  it("only edits the target entry's block, not subsequent entries' checkboxes", () => {
    const source =
      "** TODO First\n" +
      "- [ ] A\n" +
      "** TODO Second\n" +
      "- [ ] B\n";

    expect(toggleCheckboxInSource(source, 1, 0)).toBe(
      "** TODO First\n" +
      "- [X] A\n" +
      "** TODO Second\n" +
      "- [ ] B\n",
    );
  });

  it("supports indented checkbox items", () => {
    const source =
      "** TODO Outer\n" +
      "  - [ ] Indented\n";

    expect(toggleCheckboxInSource(source, 1, 0)).toBe(
      "** TODO Outer\n" +
      "  - [X] Indented\n",
    );
  });

  it("is a no-op when the index is out of range", () => {
    const source =
      "** TODO Buy stuff\n" +
      "- [ ] Milk\n";

    expect(toggleCheckboxInSource(source, 1, 5)).toBe(source);
  });

  it("is a no-op when the parent line is not a heading", () => {
    const source =
      "** TODO Task\n" +
      "- [ ] Item\n";

    expect(toggleCheckboxInSource(source, 2, 0)).toBe(source);
  });
});

describe("deleteOrgBlockInSource", () => {
  it("promotes every descendant one level when deleting a parent", () => {
    const source = `* Prosjekt A
* TODO Prosjekt B
** TODO Kjøp materialer
*** TODO Sammenlign priser
** TODO Bestill transport`;

    expect(deleteOrgBlockInSource(source, 2)).toBe(`* Prosjekt A
* TODO Kjøp materialer
** TODO Sammenlign priser
* TODO Bestill transport`);
  });

  it("preserves literal stars, line endings and the next sibling's subtree", () => {
    const blocks = "#+begin_src text\r\n*** Literal\r\n#+end_src\r\n" +
      "#+begin_src description\r\n* Literal\r\n#+end_src\r\n";
    const sibling = "** Other\r\n*** Child\r\n";
    const source = "* Root\r\n** TODO Remove\r\nBody\r\n*** Keep\r\n" + blocks + sibling;

    expect(deleteOrgBlockInSource(source, 2)).toBe("* Root\r\n** Keep\r\n" + blocks + sibling);
  });

  it("removes an entry block and keeps neighboring entries intact", () => {
    const source =
      "** One\n" +
      "Body1.\n" +
      "** Two\n" +
      "Body2.\n" +
      "** Three\n" +
      "Body3.\n";

    expect(deleteOrgBlockInSource(source, 3)).toBe(
      "** One\n" +
      "Body1.\n" +
      "** Three\n" +
      "Body3.\n",
    );
  });

  it("preserves the preceding entry’s blank separator", () => {
    const source =
      "** One\n" +
      "Body1.\n" +
      "\n" +
      "** Two\n" +
      "Body2.\n";

    expect(deleteOrgBlockInSource(source, 4)).toBe(
      "** One\n" +
      "Body1.\n\n",
    );
  });

  it("removes entry with a description block cleanly, leaving next entry intact", () => {
    const source =
      "** One\n" +
      "#+begin_src description\n" +
      "  * heading-like content\n" +
      "#+end_src\n" +
      "** Two\n";

    expect(deleteOrgBlockInSource(source, 1)).toBe("** Two\n");
  });

  it("removes entry with description block and PROPERTIES without leaving orphan lines", () => {
    const source =
      "** Yoga\n" +
      "#+begin_src description\n" +
      "  Notes.\n" +
      "#+end_src\n" +
      ":PROPERTIES:\n" +
      ":EXCEPTION-2026-04-27: cancelled\n" +
      ":END:\n" +
      "** Run\n";

    const out = deleteOrgBlockInSource(source, 1);
    expect(out).toBe("** Run\n");
  });
});

describe("appendOrgTextToSource", () => {
  it("appends a block with a single separating newline", () => {
    const source = "** Existing\n";
    expect(appendOrgTextToSource(source, "** New\nBody.")).toBe(
      "** Existing\n** New\nBody.\n",
    );
  });

  it("preserves trailing blank lines before appending", () => {
    const source = "** Existing\n\n";
    expect(appendOrgTextToSource(source, "** New")).toBe(
      "** Existing\n\n** New\n",
    );
  });
});

describe("appendAgendaItemToSource", () => {
  it("appends tasks at the root", () => {
    expect(appendAgendaItemToSource("", "* TODO Follow up")).toBe(
      "* TODO Follow up\n",
    );
  });

  it("appends events at the root", () => {
    expect(appendAgendaItemToSource("", "* Meeting\n<2026-04-24 Fri 10:00>")).toBe(
      "* Meeting\n" +
      "<2026-04-24 Fri 10:00>\n",
    );
  });
});

function captureTask(source: string, raw: string) {
  const capture = parseQuickCapture("TODO " + raw);
  return capture ? appendQuickCapture(source, capture) : source;
}

describe("quick task capture", () => {
  it.each([
    ["! Send søknad :n :d 15.01", "NEXT [#C] Send søknad\nDEADLINE: <2027-01-15 Fri>"],
    ["!! Kjøp skjorte :s mon #shopping", "TODO [#B] Kjøp skjorte  :shopping:\nSCHEDULED: <2026-04-27 Mon>"],
    ["Øve sang :n #music", "NEXT Øve sang  :music:"],
    ["Spania-solariebrillene :w Posten", "WAITING Spania-solariebrillene\n:PROPERTIES:\n:WAITING_FOR: Posten\n:END:"],
    ["Elisp backend :m", "SOMEDAY/MAYBE Elisp backend"],
    ["Tannlege :a tue 14:00", "TODO Tannlege\n<2026-04-28 Tue 14:00>"],
    ["Tannlege :a tir 14:00", "TODO Tannlege\n<2026-04-28 Tue 14:00>"],
    ["Tannlege :a 28 apr 14:00", "TODO Tannlege\n<2026-04-28 Tue 14:00>"],
    ["Tannlege :a +6 14:00", "TODO Tannlege\n<2026-04-28 Tue 14:00>"],
  ])("captures %s using editor date shorthand", (input, expected) => {
    expect(captureTask("", input)).toBe(`* ${expected}\n`);
  });

  it.each([
    "!! Kjøp skjorte :s mon",
    "Kjøp skjorte !! :s mon",
    "Kjøp skjorte :s mon !!",
  ])("keeps priority independent of marker position in %s", input => {
    expect(captureTask("", input)).toBe(
      "* TODO [#B] Kjøp skjorte\nSCHEDULED: <2026-04-27 Mon>\n",
    );
  });

  it("combines inline states, priorities and tags while keeping contact text", () => {
    expect(captureTask("", "Permit reply :w Posten #work"))
      .toContain("* WAITING Permit reply  :work:\n:PROPERTIES:\n:WAITING_FOR: Posten");
    expect(captureTask("", "Prepare rehearsal :n #music !"))
      .toContain("* NEXT [#C] Prepare rehearsal  :music:");
    expect(captureTask("", "Implement Elisp backend :m !!"))
      .toContain("* SOMEDAY/MAYBE [#B] Implement Elisp backend");
  });

  it("writes planning before active timestamps across the year boundary", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 18));
      const source = captureTask("* Tasks\r\n",
        "Piano rehearsal :a tomorrow 14:00 :n :d 15.01 :s mon #music");
      expect(source).toBe("* Tasks\r\n* NEXT Piano rehearsal  :music:\r\n" +
        "SCHEDULED: <2027-01-04 Mon> DEADLINE: <2027-01-15 Fri>\r\n<2027-01-01 Fri 14:00>\r\n");
      expect(parseOrg(source)[1].planning).toHaveLength(2);
      expect(parseOrg(source)[1].timestamps).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["Task :d 31.02", "Task :s", "Task :a tomorrow 25:00", "Task :d mon :d tue"])(
    "leaves source intact for invalid capture %s", text => {
      expect(captureTask("* Tasks", text)).toBe("* Tasks");
    });

  it("appends after existing outlines without reusing their headings", () => {
    const source = "* Tasks\n** TODO Existing\n* Projects\n** TODO Planned\n";
    expect(captureTask(source, "Quick task")).toBe(source + "* TODO Quick task\n");
  });

  it("normalizes multiline heading text into a single safe heading", () => {
    expect(captureTask("* Tasks\n", "  First\n** Injected\r\n  Second  ")).toBe(
      "* Tasks\n" +
      "* TODO First ** Injected Second\n",
    );
  });

  it("keeps captured Org-looking syntax as plain undated task text", () => {
    const updated = captureTask(
      "",
      "[#A] Ship <2026-04-20 Mon> [1/2] :work:",
    );

    expect(updated).toBe(
      "* TODO #A Ship (2026-04-20 Mon) (1/2) ;work;\n",
    );

    const task = parseOrg(updated).find(entry => entry.todo === "TODO");
    expect(task?.title).toBe("#A Ship (2026-04-20 Mon) (1/2) ;work;");
    expect(task?.priority).toBeNull();
    expect(task?.localTags).toEqual([]);
    expect(task?.timestamps).toEqual([]);
    expect(task?.planning).toEqual([]);
  });

  it("leaves the source unchanged for blank captures", () => {
    const source = "* Tasks\n";
    expect(captureTask(source, " \n\t ")).toBe(source);
  });

  it("parses leading ! as [#C] priority", () => {
    const updated = captureTask("", "! Buy milk");
    expect(updated).toBe("* TODO [#C] Buy milk\n");
    const task = parseOrg(updated).find(e => e.todo === "TODO")!;
    expect(task.priority).toBe("C");
    expect(task.title).toBe("Buy milk");
  });

  it("parses leading !! as [#B] priority", () => {
    const updated = captureTask("", "!! Buy milk");
    expect(updated).toBe("* TODO [#B] Buy milk\n");
    expect(parseOrg(updated).find(e => e.todo === "TODO")!.priority).toBe("B");
  });

  it("parses leading !!! as [#A] priority", () => {
    const updated = captureTask("", "!!! Buy milk");
    expect(updated).toBe("* TODO [#A] Buy milk\n");
    expect(parseOrg(updated).find(e => e.todo === "TODO")!.priority).toBe("A");
  });

  it("does not treat !!!! as a priority marker", () => {
    const updated = captureTask("", "!!!! Buy milk");
    expect(updated).toBe("* TODO !!!! Buy milk\n");
    expect(parseOrg(updated).find(e => e.todo === "TODO")!.priority).toBeNull();
  });

  it("parses trailing #tag as a real org tag", () => {
    const updated = captureTask("", "Buy milk #home");
    expect(updated).toBe("* TODO Buy milk  :home:\n");
    const task = parseOrg(updated).find(e => e.todo === "TODO")!;
    expect(task.localTags).toContain("home");
    expect(task.title).toBe("Buy milk");
  });

  it("parses multiple trailing #tags", () => {
    const updated = captureTask("", "Send report #work #urgent");
    expect(updated).toBe("* TODO Send report  :work:urgent:\n");
    const task = parseOrg(updated).find(e => e.todo === "TODO")!;
    expect(task.localTags).toEqual(["work", "urgent"]);
  });

  it("combines priority and tags", () => {
    const updated = captureTask("", "!!! Ship it #work #release");
    expect(updated).toBe("* TODO [#A] Ship it  :work:release:\n");
    const task = parseOrg(updated).find(e => e.todo === "TODO")!;
    expect(task.priority).toBe("A");
    expect(task.localTags).toEqual(["work", "release"]);
    expect(task.title).toBe("Ship it");
  });
});

it("keeps quick captures beginning with the Org COMMENT keyword visible", () => {
  for (const text of ["COMMENT", "COMMENT on draft", "!! COMMENT on draft #work :n"]) {
    const source = captureTask("", text);
    expect(parseOrg(source)[0].title).toMatch(/^,COMMENT/);
  }
  expect(parseOrg(captureTask("", "COMMENTARY"))[0].title).toBe("COMMENTARY");
});

it("inserts directly after a BOM at EOF or before the first heading", () => {
  const bom = "\uFEFF";
  expect(appendOrgTextToSource(bom, "* First")).toBe(bom + "* First\n");
  expect(captureTask(bom, "First")).toBe(bom + "* TODO First\n");
  const broken = "* Notes\r\n#+begin_src js";
  expect(captureTask(bom + broken, "First"))
    .toBe(bom + "* TODO First\r\n" + broken);
  expect(appendOrgTextToSource(bom + "x", "* Next")).toBe(bom + "x\n* Next\n");
});

it("captures waiting names separately from titles, dates and tags", () => {
  const capture = (text: string) => parseOrg(captureTask("", text))[0];
  expect(capture("Refund :w=Janus")).toMatchObject({ todo: "WAITING", title: "Refund", waitingFor: "Janus" });
  expect(capture('Reply :w="Oslo kommune" #work :d 15.01')).toMatchObject({
    title: "Reply", waitingFor: "Oslo kommune", localTags: ["work"], planning: [{ kind: "deadline" }],
  });
  expect(capture("Reply :w Posten")).toMatchObject({ title: "Reply", waitingFor: "Posten" });
  expect(capture("Svar på søknad :w Oslo kommune :d man #jobb")).toMatchObject({
    title: "Svar på søknad", waitingFor: "Oslo kommune", localTags: ["jobb"],
    planning: [{ kind: "deadline", timestamp: { date: "2026-04-27" } }],
  });
  expect(capture("Reply :w #work")).toMatchObject({ todo: "WAITING", waitingFor: undefined, localTags: ["work"] });
  expect(capture("Reply :w")).toMatchObject({ todo: "WAITING", title: "Reply" });
  expect(capture("Reply :w Team:d #A-B :unknown !important :deadline !! #work")).toMatchObject({
    waitingFor: "Team:d #A-B :unknown !important :deadline", priority: "B", localTags: ["work"],
  });
  expect(capture("Reply :w Oslo kommune #work")).toMatchObject({ waitingFor: "Oslo kommune", localTags: ["work"] });
  expect(capture("Reply :s mon :w Oslo kommune !!!")).toMatchObject({ waitingFor: "Oslo kommune", priority: "A" });
  for (const text of ['Reply :w="Oslo', "Reply :w=", "Reply :w=A :w=B", "Reply :w A :w B",
    "Reply :w A :n", "Reply :w A :d", "Reply :d mon :unknown", "Reply :w A :d 31.02", "Reply :w A !! !"]) {
    expect(captureTask("", text)).toBe("");
  }
});

it("keeps marker-like names intact when choosing a waiting suggestion", () => {
  for (const name of ["Anna Smith", "Team #42", "Group :s North", "Office !"]) {
    const expression = waitingExpression(name, false);
    expect(parseOrg(captureTask("", "Ask " + expression))[0].waitingFor).toBe(name);
  }
  expect(waitingCompletion("Ask :w City :office")).toMatchObject({ query: "City :office" });
  for (const marker of [":d", ":s", ":a", "#work", "!!", ":n"]) {
    expect(waitingCompletion("Ask :w City " + marker)).toBeNull();
  }
});

describe("checklists on task advancement", () => {
  it("prepends one timestamp per weekly review without closing the task", () => {
    const source = "* TODO Weekly Review :gtd:\nSCHEDULED: <2027-01-03 Sun 09:00 +1w>\n- [X] Inbox";
    const first = toggleDoneInSource(source, 1);
    vi.setSystemTime(new Date(2026, 3, 29, 11, 15));
    expect(toggleDoneInSource(first, 1)).toBe(
      "* TODO Weekly Review :gtd:\nSCHEDULED: <2027-01-17 Sun 09:00 +1w>\n" +
      todoLog.replace(":LOGBOOK:\n", ':LOGBOOK:\n- State "DONE"       from "TODO"       [2026-04-29 Wed 11:15]\n') + "- [ ] Inbox");
  });

  it("resets nested markers and statistics only in the advancing section", () => {
    const untouched = "\n#+begin_src text\n- [X] example\n#+end_src\n** TODO Child [1/1]\n- [X] child";
    const source = "* TODO Review [2/2] ~[90%]~ :gtd:\nSCHEDULED: <2026-12-20 Sun 09:00 +1w>\n- [-] Inbox [50%]\n  - [x] Mail\n  - [ ] Files\n- [X] Calendar" + untouched;
    expect(toggleDoneInSource(source, 1)).toBe(
      "* TODO Review [0/2] ~[90%]~ :gtd:\nSCHEDULED: <2026-12-27 Sun 09:00 +1w>\n" + todoLog +
      "- [ ] Inbox [0%]\n  - [ ] Mail\n  - [ ] Files\n- [ ] Calendar" + untouched);
    for (const state of ["DONE", "CANCELLED"] as const)
      expect(setTaskStateInSource(source, 1, state)).toContain("- [-] Inbox [50%]\n  - [x] Mail");
  });

  it("resets on a task rule, but preserves the last run at cutoff", () => {
    const source = "* NEXT Review [100%]\nDEADLINE: <2026-12-20 Sun>\n:PROPERTIES:\n:RRULE: FREQ=WEEKLY\n:END:\n- [X] Mail";
    expect(toggleDoneInSource(source, 1)).toBe(source.replace("20 Sun", "27 Sun").replace("100%", "0%").replace("- [X]", nextLog + "- [ ]"));
    expect(toggleDoneInSource(source.replace(":END:", ":SERIES-UNTIL: 2026-12-27\n:END:"), 1)).toContain("- [X] Mail");
  });

  it.each(["", "<2026-12-20 Sun +1w>\n"])("preserves a one-off task checklist with event %s", event => {
    expect(toggleDoneInSource("* TODO Review [1/1]\n" + event + "- [X] Mail", 1)).toContain("- [X] Mail");
  });
});

describe("moveSubtreesToRoot", () => {
  const doc = parseDocument("* Trip\r\n** MAYBE Visit\r\n*** Notes\r\nText\r\n** Other\r\n** MAYBE Ski");
  it("keeps outline order, nested material and line endings when appending ideas", () => {
    expect(moveSubtreesToRoot(doc, [6, 2])).toBe(
      "* Trip\r\n** Other\r\n* MAYBE Visit\r\n** Notes\r\nText\r\n* MAYBE Ski\r\n");
  });
  it("rejects overlapping or missing headings", () => {
    expect(() => moveSubtreesToRoot(doc, [2, 3])).toThrow("Overlapping");
    expect(() => moveSubtreesToRoot(doc, [2, 4])).toThrow("Missing");
  });
});

it.each(["SOMEDAY", "MAYBE", "SOMEDAY/MAYBE"])("keeps %s when editing or reselecting Someday/Maybe", keyword => {
  const source = `* ${keyword} Idea`;
  expect(parseOrg(source)[0].todo).toBe("MAYBE");
  expect(replaceOrgBlockInSource(source, 1, "* MAYBE Trip")).toBe(`* ${keyword} Trip`);
  expect(setTaskStateInSource(source, 1, "MAYBE")).toBe(source);
  expect(setTaskStateInSource("* TODO Idea", 1, "MAYBE")).toBe("* SOMEDAY/MAYBE Idea");
  expect(setTaskStateInSource(source, 1, "NEXT")).toBe("* NEXT Idea");
});

it.each(["SOMEDAY/MAYBE: Trip", "SOMEDAY: Trip", "MAYBE: Trip", "Trip :m"])("captures %s as SOMEDAY/MAYBE", raw => {
  expect(appendQuickCapture("", parseQuickCapture(raw)!).trim()).toBe("* SOMEDAY/MAYBE Trip");
});
