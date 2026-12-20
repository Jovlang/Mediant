import { describe, expect, it } from "vitest";
import { parseOrg } from "../parser.ts";
import { editEntryFields, formatCapture, type EntryFields } from "../sourceEdit.ts";

const fields: EntryFields = {
  title: "Foretak", status: "", priority: "", tags: "", body: "",
  boxes: [], when: "", scheduled: "", deadline: "",
};

describe("local PROJECT designation", () => {
  it("reads legacy placement and ignores inherited, commented and opaque content", () => {
    const entries = parseOrg([
      "* Foretak", "Notes", ":PROPERTIES:", ":project:  T  ", ":END:",
      "** Child", "* COMMENT Hidden", ":PROPERTIES:", ":PROJECT: t", ":END:",
      "* Example", "#+begin_src org", ":PROPERTIES:", ":PROJECT: t", ":END:", "#+end_src",
    ].join("\n"));
    expect(entries.map(e => [e.title, e.isProject])).toEqual([
      ["Foretak", true], ["Child", false], ["Example", false],
    ]);
  });

  it.each([
    [":PROJECT: t\n:project: t\n:END:", "duplicate"],
    [":PROJECT: nil\n:END:\n:PROPERTIES:\n:PROJECT: t\n:END:", "duplicate"],
    [":PROJECT: maybe\n:END:", "unknown-value"],
    [":PROJECT: t", "unclosed-drawer"],
  ])("protects ambiguous source %s", (content, reason) => {
    const source = "* Foretak\n:PROPERTIES:\n" + content;
    expect(parseOrg(source)[0]).toMatchObject({ isProject: false, projectConflict: reason });
    expect(editEntryFields(source, 1, { ...fields, title: "New" })).toBe(source.replace("Foretak", "New"));
    expect(() => editEntryFields(source, 1, { ...fields, isProject: true })).toThrow(reason);
  });

  it("preserves nil until enabled and keeps unrelated properties in place", () => {
    const source = "* Foretak\n:PROPERTIES:\n:ID:  abc\n:project: nil\n:OTHER: x\n:END:";
    expect(parseOrg(source)[0].isProject).toBe(false);
    expect(editEntryFields(source, 1, { ...fields, isProject: false })).toBe(source);
    const enabled = editEntryFields(source, 1, { ...fields, isProject: true });
    expect(enabled).toBe(source.replace("nil", "t"));
    expect(editEntryFields(enabled, 1, { ...fields, isProject: false })).toBe(source.replace(":project: nil\n", ""));
  });

  it("shares one drawer after planning on capture and simultaneous edits", () => {
    const next = { ...fields, status: "WAITING", isProject: true, waitingFor: "Ada",
      scheduled: "<2027-01-11 Mon>", deadline: "<2027-03-01 Mon>" };
    const expected = ["* WAITING Foretak", "DEADLINE: <2027-03-01 Mon> SCHEDULED: <2027-01-11 Mon>",
      ":PROPERTIES:", ":PROJECT: t", ":WAITING_FOR: Ada", ":END:"];
    expect(formatCapture(next, 1)).toBe(expected.join("\n"));
    const source = "* Foretak\r\n** Child\r\n";
    const updated = editEntryFields(source, 1, next);
    expect(updated).toBe([...expected, "** Child", ""].join("\r\n"));
    expect(editEntryFields(updated, 1, next)).toBe(updated);
    expect(editEntryFields(updated, 1, { ...next, waitingFor: "", isProject: false }))
      .toBe([...expected.slice(0, 2), "** Child", ""].join("\r\n"));
  });

  it.each(["* Foretak", "* Foretak\r\n", "* Foretak\n** Child"])("round trips %j", source => {
    const next = { ...fields, isProject: true };
    const updated = editEntryFields(source, 1, next);
    expect(parseOrg(updated)[0].isProject).toBe(true);
    expect(editEntryFields(updated, 1, fields)).toBe(updated);
    expect(editEntryFields(updated, 1, { ...fields, isProject: false })).toBe(source);
  });
});

it("round-trips local execution changes alongside planning without touching descendants", () => {
  const source = "* Foretak\r\n:PROPERTIES:\r\n:ID: keep\r\n:END:\r\n** TODO Call\r\n";
  const next = { ...fields, isProject: true, status: "WAITING", waitingFor: "Ada",
    scheduled: "<2027-01-11 Mon>", projectMode: "parallel" as const };
  const created = editEntryFields(source, 1, next);
  expect(created).toContain(":PROJECT-MODE: parallel\r\n");
  expect(parseOrg(created).map(e => e.projectMode)).toEqual(["parallel", undefined]);
  const changed = editEntryFields(created, 1, { ...next, projectMode: "sequential" });
  expect(changed).toBe(created.replace("parallel", "sequential"));
  expect(editEntryFields(changed, 1, { ...next, projectMode: null }))
    .toBe(created.replace(":PROJECT-MODE: parallel\r\n", ""));
  expect(editEntryFields(created.replace("parallel", "PARALLEL"), 1, next)).toBe(created.replace("parallel", "PARALLEL"));
});
