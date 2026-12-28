import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument, slice } from "../document.ts";
import type { RecurrenceException } from "../model.ts";
import { visibleTitle } from "../title.ts";
import { parseOrg, parseOverride } from "../parser.ts";
import { removeProperty, upsertProperty } from "../drawer.ts";
import { appendAgendaItemToSource, deleteOrgBlockInSource, editEntryFields, formatCapture, toggleCheckboxInSource,
  toggleDoneInSource, type EntryFields } from "../sourceEdit.ts";
import { expandOccurrences, parseTimestamps } from "../timestamp.ts";
import { generateAgenda } from "../../agenda/generate.ts";

const stamp = "<2026-04-21 9:00 +1w>";
const literal = ["* TODO Fake", "DEADLINE: " + stamp, ":PROPERTIES:", ":SERIES-UNTIL: 2026-04-21",
  ":END:", "- [ ] Fake", "#+end_quote", ",#+end_src", stamp].join("\r\n");
const fields: EntryFields = { title: "Real", status: "TODO", priority: "", tags: "",
  scheduled: "", deadline: "", when: "", boxes: [], body: "" };

describe("source documents", () => {
  it.each(["", "\r\n", " unowned  \r\n*\t🐟 é\r** new\n\n#+BeGiN_sRc\n" + literal, ":no-closer:\nunknown\t  "])(
    "tiles an arbitrary input with exact line spans", source => {
      const doc = parseDocument(source);
      let pos = 0;
      for (const { line } of doc.elements) {
        expect(line.start).toBe(pos);
        expect(slice(source, line)).toBe(line.text + line.eol);
        pos = line.end;
      }
      expect(pos).toBe(source.length);
      expect(serializeDocument(doc)).toBe(source);
    });

  it.each(["src", "example", "export", "comment"])("keeps every line in an opaque %s block literal", kind => {
    const block = "  #+BEGIN_" + kind + " args\r\n" + literal + "\r\n  #+END_" + kind;
    const source = block + "\r\n* TODO Real\n" + block + "\n  + [ ] Yes\n" + stamp;
    const doc = parseDocument(source);
    const [entry] = parseOrg(source);
    expect(doc.headings).toHaveLength(1);
    expect(doc.objects.map(o => slice(source, o))).toEqual([stamp]);
    expect(entry.checkboxItems).toEqual([{ text: "Yes", checked: false }]);
    expect(entry.exceptions.size).toBe(0);
    const line = entry.sourceLineNumber;
    expect(toggleCheckboxInSource(source, line, 0)).toBe(source.replace("  + [ ] Yes", "  + [X] Yes"));
    const [ts] = entry.timestamps;
    const done = toggleDoneInSource(source, line, ts.offset);
    expect(done.replace(/^:LOGBOOK:\r?\n- State .*\n:END:\r?\n/m, "")).toBe(source.replace("TODO Real", "DONE Real"));
    const withNote = upsertProperty(source, entry, "EXCEPTION-NOTE-2026-04-21", "ready");
    expect(removeProperty(withNote, entry, "EXCEPTION-NOTE-2026-04-21")).toBe(source);
    expect(toggleDoneInSource(source, 2)).toBe(source);
  });

  it("distinguishes outline sections, subtree ends, nested items, and structured block contents", () => {
    const source = ["* Tasks", "*** TODO Real", "#+begin_quote", "- [ ] first", "  1) [X] nested " + stamp,
      "#+begin_example", "a fake " + stamp, "#+end_example", "#+end_quote", "**** child", "** sibling", "* End"].join("\n");
    const doc = parseDocument(source);
    const [tasks, real, child, sibling, end] = doc.headings;
    expect(real.parent).toBe(tasks);
    expect(child.parent).toBe(real);
    expect(sibling.parent).toBe(tasks);
    expect(real.sectionEnd).toBe(child.line.start);
    expect(real.subtreeEnd).toBe(sibling.line.start);
    expect(tasks.subtreeEnd).toBe(end.line.start);
    expect(doc.elements[4].parentItem?.number).toBe(4);
    expect(doc.elements[6].container?.parent?.name).toBe("quote");
    expect(parseOrg(source)[1].timestamps.map(ts => ts.origin?.context)).toEqual(["item"]);
    expect(appendAgendaItemToSource(source, "* TODO Capture")).toBe(source + "\n* TODO Capture\n");
  });

  it("preserves object syntax that the agenda cannot interpret", () => {
    const source = ["#+title: file", "* Real", "[2026-04-20] <2026-02-30> <2026-05-01 +1h>",
      ":custom-2:", stamp, ":end:", "# comment " + stamp, ": " + stamp, "| " + stamp + " |",
      "#+begin_verse", "- [ ] " + stamp, "#+end_verse", "** COMMENT hidden", stamp, "*** TODO child"].join("\n");
    const doc = parseDocument(source);
    const [entry] = parseOrg(source);
    expect(doc.headings).toHaveLength(3);
    expect(parseOrg(source)).toHaveLength(1);
    expect(entry.timestamps.map(t => t.origin?.context)).toEqual(["table", "text"]);
    expect(entry.checkboxItems).toEqual([]);
    expect(doc.objects.filter(o => o.kind === "inactive")).toHaveLength(1);
    expect(doc.objects.filter(o => o.kind === "active")).toHaveLength(6);
  });

  it("protects inline literal objects, including a multiline link and multiline verbatim", () => {
    const source = ["* Event", "Before [[" + stamp, "][" + stamp + "]] after",
      "=literal", stamp + "= and ~" + stamp + "~", "src_elisp{" + stamp + "} {{{m(" + stamp + ")}}}",
      "@@html:" + stamp + "@@ \\(" + stamp + "\\)", "Actual " + stamp].join("\n");
    expect(parseOrg(source)[0].timestamps.map(ts => ts.offset)).toEqual([source.lastIndexOf(stamp)]);
  });

  it("rejects invalid dates, times, repeaters and range endpoints atomically", () => {
    for (const raw of ["<2025-02-29>", "<2026-06-31>", "<2026-04-21 24:15>", "<2026-04-21 08:60>",
      "<2026-04-21 +0w>", "<2026-04-21 +1q>", "<2026-04-21 +99999999999999999w>",
      "<2026-04-21>--<2026-04-20>", "<2026-04-21>--<2026-04-31>"])
      expect(parseTimestamps(raw), raw).toEqual([]);
    expect(parseOverride("reschedule 2026-02-29 14:00")).toBeNull();
    expect(parseOverride("reschedule 2026-12-11 26:30")).toBeNull();
    expect(parseTimestamps("<2028-02-29 8:00 +2w -1d>")[0].startTime).toBe("08:00");
  });

  it("preserves file-declared states and ignores declarations inside examples", () => {
    const src = ["#+SEQ_TODO: OPEN(o) | FILED(f)", "#+begin_example", "#+TODO: FAKE | NOPE", "#+end_example",
      "* OPEN Real", stamp, "* FAKE Example", ""].join("\n");
    const doc = parseDocument(src);
    expect(slice(src, doc.headings[0].status!)).toBe("OPEN");
    const [custom, plain] = parseOrg(src);
    expect(custom.customStatus).toBe("OPEN");
    expect([custom.todo, custom.title, plain.title]).toEqual([null, "Real", "FAKE Example"]);
    expect(toggleDoneInSource(src, 5)).toBe(src);
    expect(editEntryFields(src, 5, { ...fields, status: "", title: "Renamed" }, { ...fields, status: "" }))
      .toBe(src.replace("* OPEN Real", "* OPEN Renamed"));
  });

  it("adds an active date to a task and changes status without moving or rewriting its contents", () => {
    const original = "* TODO [#A] Real :tag:\r\nSCHEDULED: <2027-01-01 Fri>\r\n:PROPERTIES:\r\n:ID: one\r\n:END:\r\nNotes\r\n** Child";
    const dated = { ...fields, when: stamp };
    const output = editEntryFields(original, 1, dated, fields);
    expect(output).toBe(original.replace("Notes", stamp + "\r\nNotes"));
    const plain = { ...dated, status: "" };
    const demoted = editEntryFields(output, 1, plain, dated);
    expect(demoted).toBe(output.replace("TODO ", ""));
    expect(editEntryFields(demoted, 1, dated, plain)).toBe(output);
  });

  it("appends an undated note at the root outside an unclosed literal", () => {
    const src = "* Journal\r\n** Note\r\n#+begin_example\r\ntext";
    expect(appendAgendaItemToSource(src, "* New")).toBe("* New\r\n" + src);
  });

  it("quarantines an unterminated literal and captures before its owning subtree", () => {
    const src = "* Tasks\r\n** TODO Real\r\n#+begin_example\r\n" + literal;
    const doc = parseDocument(src);
    expect(doc.unclosed.map(c => c.name)).toEqual(["example"]);
    const output = appendAgendaItemToSource(src, "* TODO Captured");
    expect(output).toBe("* TODO Captured\r\n" + src);
    expect(parseOrg(output).map(e => e.title)).toEqual(["Captured", "Tasks", "Real"]);
  });

  it("preserves malformed and unsupported ranges on the same line", () => {
    const src = "* TODO Real\n<2026-04-21>--<2026-04-22";
    expect(parseOrg(src)[0].timestamps).toEqual([]);
    expect(parseTimestamps("<2026-04-21>--[2026-04-22]")).toEqual([]);
    expect(parseTimestamps("<2026-04-21 9:00 --1d +2w>")[0].repeater?.value).toBe(2);
  });

  it.each([
    [`Foo  (${stamp})  bar`, "New title", `New title  (${stamp})`],
    [`Møte ${stamp}, Oslo`, "Kjøp melk", `Kjøp melk ${stamp}`],
    [`En${stamp}To`, "Ta med mat", `Ta med mat ${stamp}`],
    [`Reise ${stamp} fra <2026-04-22> Oslo`, "Betal", `Betal ${stamp} <2026-04-22>`],
    [`Før ${stamp} etter`, "Før møtet", `Før ${stamp} møtet`],
    [`${stamp}  First`, "New title", `${stamp}  New title`],
    [`First ${stamp}`, "New title", `New title ${stamp}`],
    [stamp, "New title", `New title ${stamp}`],
    [`First =${stamp}= ${stamp}`, `New =${stamp}=`, `New =${stamp}= ${stamp}`],
  ])("renames the visible text of %s without rewriting its dates", (title, next, expected) => {
    const source = `** TODO [#A] ${title} :work:\r\nBody`;
    const before = { ...fields, title: visibleTitle(parseOrg(source)[0]) };
    const result = editEntryFields(source, 1, { ...before, title: next }, before, { visibleTitle: true });
    expect(result).toBe(source.replace(title, expected));
    expect(visibleTitle(parseOrg(result)[0])).toBe(next);
  });

  it("keeps an unsupported sibling date when deleting a supported date", () => {
    const src = "* TODO Real\n<2026-04-21>\n<2026-04-22 09:00 +1h>";
    const [date] = parseOrg(src)[0].timestamps;
    expect(editEntryFields(src, 1, fields, { ...fields, when: date.raw }, { when: date.offset })).toBe("* TODO Real\n<2026-04-22 09:00 +1h>");
  });

  it("retains first and last line formatting when editing a description in place", () => {
    const src = "* TODO Real\r\n  #+begin_src description :exports none\n  first\r\n  middle\r  last\n  #+END_SRC  ";
    expect(editEntryFields(src, 1, { ...fields, body: "first\nnew\nlast" }, { ...fields, body: "first\nmiddle\nlast" }))
      .toBe(src.replace("middle", "new"));
  });

  it("deletes duplicate properties across adjacent drawers with an unterminated last line", () => {
    const src = "* Real\r\n:properties:\r\n:a: one\r\n:end:\r\n:properties:\r\n:a: two\r\n:end:";
    expect(removeProperty(src, parseOrg(src)[0], "A").trimEnd()).toBe("* Real");
  });

  it("keeps unmatched object openers within the bounds of a long paragraph", () => {
    const src = "* Real\n" + "[".repeat(100000) + "\n\n" + stamp;
    expect(parseOrg(src)[0].timestamps.map(t => t.offset)).toEqual([src.indexOf(stamp)]);
  });

  it("only brings real base slots into the visible range, including distant shifts", () => {
    const ts = parseTimestamps(stamp)[0];
    const shifted = { override: { kind: "shift" as const, offsetMinutes: -28 * 1440 }, note: "shifted" };
    const bogus = { override: { kind: "reschedule" as const, date: ts.date, startTime: null, endTime: null }, note: "fake" };
    const exceptions = new Map<string, RecurrenceException>([["2026-05-19", shifted], ["2026-03-01", bogus]] as const);
    const hits = expandOccurrences(ts, exceptions, new Date(2026, 3, 21), new Date(2026, 3, 21, 23, 59));
    expect(hits.map(o => o.note)).toEqual([null, "shifted"]);
  });

  it("edits one endpoint on the second of two identical ranges in mixed-EOL prose", () => {
    const range = "<2026-04-21\t9:00 +2w -1d>--<2026-04-25 11:00>";
    const source = "* TODO Real\r\n# 🐟\n" + range + " before " + range + " after\r";
    const [entry] = parseOrg(source, "work.org");
    const rows = generateAgenda([entry], new Date(2026, 3, 21), 1)[0].items;
    const second = rows[1].sourceTimestamp;
    expect(second.origin).toEqual({ sourceFile: "work.org", line: 3, start: source.lastIndexOf(range),
      end: source.lastIndexOf(range) + range.length, context: "text" });
    const after = editEntryFields(source, 1, { ...fields, when: "<2026-04-21 10:00 +2w>" },
      { ...fields, when: "<2026-04-21 09:00 +2w>" },
      { when: second.offset, dates: [{ offset: second.offset!, end: "<2026-04-26 12:00>" }] });
    expect(after).toBe(source.slice(0, second.offset) + range.replace("9:00", "10:00").replace("25 11", "26 12") + " after\r");
  });

  it("keeps duplicate series notes attached when a sibling advances or is removed", () => {
    const source = "* TODO Real\r\n" + stamp + " " + stamp;
    const [entry] = parseOrg(source);
    const key = entry.timestamps[1].seriesKey + "EXCEPTION-NOTE-2026-04-28";
    const noted = upsertProperty(source, entry, key, "second");
    const [a, b] = parseOrg(noted)[0].timestamps;
    expect(a.exceptions?.size).toBe(0);
    expect(b.exceptions?.size).toBe(1);
    const advanced = editEntryFields(noted, 1, { ...fields, when: a.raw.replace("21", "28") },
      { ...fields, when: a.raw }, { when: a.offset });
    expect(parseOrg(advanced)[0].timestamps.map(t => [t.date, t.exceptions!.size])).toEqual([["2026-04-28", 0], ["2026-04-21", 1]]);
    const removed = editEntryFields(noted, 1, fields, { ...fields, when: a.raw }, { when: a.offset });
    expect(parseOrg(removed)[0].timestamps[0].exceptions?.get("2026-04-28")?.note).toBe("second");
  });
});

describe("timestamp boundaries", () => {
  it("keeps the whole diary expression opaque even where Org 9.7.11 exposes a date", () => {
    const source = '* Event\n<%%(and (> 2 1) (string= "<2026-12-12>" "x"))>';
    expect(parseDocument(source).headings[0].stamps).toEqual([]);
  });

  it("ignores comparisons and quoted delimiters inside diary expressions", () => {
    const source = String.raw`* Event
<%%(and (> 2 1) (string= "\")> <2026-12-12>" "x"))> <2026-12-13>`;
    expect(parseOrg(source)[0].timestamps.map(t => t.date)).toEqual(["2026-12-13"]);
  });

  it("keeps multiline verbatim within its list item", () => {
    const source = "* Event\n- =literal\n  <2026-12-12>= <2026-12-13>\n- =open\n- <2026-12-14>=";
    expect(parseOrg(source)[0].timestamps.map(t => t.date)).toEqual(["2026-12-13", "2026-12-14"]);
  });

  const mixed = "* TODO Practice\nSCHEDULED: <2026-12-12 Sat +1w>\n<2026-12-13 Sun>";
  const advanced = /^\* TODO Practice\nSCHEDULED: <2026-12-19 Sat \+1w>\n:LOGBOOK:\n- State "DONE" +from "TODO" +\[[^\n]+\]\n:END:\n<2026-12-13 Sun>$/;
  it("advances the plan when completing from a one-off event row", () => {
    const completed = toggleDoneInSource(mixed, 1, mixed.lastIndexOf("<"));
    expect(completed).toMatch(advanced);
  });

  it("ignores stale offsets while retaining heading-wide completion without an offset", () => {
    expect(toggleDoneInSource(mixed, 1, 1)).toBe(mixed);
    expect(toggleDoneInSource(mixed, 1)).toMatch(advanced);
  });
});

it("keeps a leading BOM outside first-line syntax and edit spans", () => {
  const source = "\uFEFF* TODO First\r\n* Second\r\n";
  expect(serializeDocument(parseDocument(source))).toBe(source);
  expect(serializeDocument(parseDocument("\uFEFF"))).toBe("\uFEFF");
  expect(parseOrg(source)[0]).toMatchObject({ title: "First", todo: "TODO", sourceLineNumber: 1 });
  expect(deleteOrgBlockInSource(source, 1)).toBe("\uFEFF* Second\r\n");
});

it("keeps panel captures and renamed subtrees visible with literal COMMENT titles", () => {
  const draft = { ...fields, title: "COMMENT plan", priority: "[#A]" };
  const captured = appendAgendaItemToSource("", formatCapture(draft, 1));
  expect(captured).toBe("* TODO [#A] ,COMMENT plan\n");
  expect(parseOrg(captured)[0].title).toBe(",COMMENT plan");
  const source = "* TODO Real\n** TODO Child";
  const renamed = editEntryFields(source, 1, draft, fields);
  expect(parseOrg(renamed).map(entry => entry.title)).toEqual([",COMMENT plan", "Child"]);
  expect(editEntryFields(renamed, 1, { ...draft, title: ",COMMENT plan" })).toBe(renamed);
  expect(formatCapture({ ...fields, status: "", title: "COMMENT" }, 1)).toBe("* ,COMMENT");
});

describe("prose descriptions", () => {
  it("edits only the first direct prose region, preserving blank lines and surrounding structure", () => {
    const prefix = "* TODO Real\r\n:PROPERTIES:\r\n:X: y\r\n:END:\r\n" + stamp +
      "\r\n- Item\r\n  continuation\r\n| table |\r\n#+begin_quote\r\nquote\r\n#+end_quote\r\n";
    const suffix = "\r\n\r\n# break\r\nLater notes\r\n** Child\r\nChild notes";
    const source = prefix + "First\r\n\r\nSecond" + suffix;
    const body = parseOrg(source)[0].body;
    expect(body).toBe("First\n\nSecond");
    expect(editEntryFields(source, 1, { ...fields, body: "New\nline" }, { ...fields, body }))
      .toBe(prefix + "New\r\nline" + suffix);
    expect(editEntryFields(source, 1, fields, { ...fields, body })).toBe(prefix + suffix.slice(2));
  });

  it("keeps numbered lists, nested bullets, continuations and inline dates editable as Org", () => {
    const body = "Instructions\n\n1) Measure\n   - Width :: twice\n     across the front\n2) Check " + stamp;
    const source = formatCapture({ ...fields, body }, 1);
    expect(source).toBe("* TODO Real\n" + body);
    const [entry] = parseOrg(source);
    expect(entry.body).toBe(body);
    expect(entry.timestamps).toHaveLength(1);
    expect(editEntryFields(source, 1, { ...fields, body: body.replace("twice", "once") }))
      .toBe(source.replace("twice", "once"));
  });

  it("captures prose with active inline dates and protects literal structure", () => {
    const body = "Meet at " + stamp + ".\n\nBring notes.";
    const source = formatCapture({ ...fields, body }, 1);
    expect(source).toBe("* TODO Real\n" + body);
    expect(parseOrg(source)[0].timestamps).toHaveLength(1);
    const literal = "* Another heading\n- [ ] Literal";
    expect(parseOrg(formatCapture({ ...fields, body: literal }, 1)).map(e => e.body)).toEqual([literal]);
  });

  it("prefers and edits a legacy block without touching nearby prose", () => {
    const source = "* TODO Real\nNotes\n#+begin_src description\n  Old\n#+end_src\nMore";
    expect(parseOrg(source)[0].body).toBe("Old");
    expect(editEntryFields(source, 1, { ...fields, body: "New" })).toBe(source.replace("Old", "New"));
  });
});
