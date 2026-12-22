import { describe, expect, it } from "vitest";
import { appendQuickCapture, deleteSubtree, moveWithinSource, parseQuickCapture, refileSubtree } from "../sourceEdit.ts";
import { plan } from "../../reminders.ts";

describe("Inbox capture and refile", () => {
  it.each([
    ["A question? !! #home", "* [#B] A question?  :home:"],
    ["TODO Reply", "* TODO Reply"],
    ["TODO: Reply", "* TODO Reply"],
    ["Reply :t", "* TODO Reply"],
    [":t Reply :a tomorrow", "* TODO Reply"],
    ["Visit :m", "* SOMEDAY/MAYBE Visit"],
    ['Ask :w="A B"', "* WAITING Ask"],
    ["Meeting :a tomorrow 10:00", "* Meeting"],
    ["Attend :s tomorrow", "* TODO Attend"],
    ["Pay :d tomorrow", "* TODO Pay"],
    ["Day :n :a tomorrow", "* NEXT Day"],
  ])("captures %s at the root", (raw, expected) => {
    const capture = parseQuickCapture(raw)!;
    expect(appendQuickCapture("", capture)).toContain(expected + "\n");
  });

  it("moves in either direction within a file and rejects cycles", () => {
    const source = "* A\n** TODO B\n*** C\n* D\n";
    const move = (parent: number | null) => moveWithinSource(source, 2, { kind: "move", parent });
    expect(move(4)).toBe("* A\n* D\n** TODO B\n*** C\n");
    expect(move(null)).toBe("* A\n* D\n* TODO B\n** C\n");
    expect(moveWithinSource(source, 4, { kind: "move", parent: 2 })).toBe("* A\n** TODO B\n*** C\n*** D\n");
    expect(() => move(2)).toThrow();
    expect(() => move(3)).toThrow();
  });

  const block = "* Idea  :one:two:\r\n:PROPERTIES:\r\n:ID: abc\r\n:X:  42\r\n:END:\r\n" +
    "#+begin_src description\r\n  body  \r\n* literal\r\n#+end_src\r\n" +
    "Text <2026-04-20 Mon>\r\n*** TODO Child\r\n- [X] note  \r\n\r\n";
  const head = "\uFEFF#+TITLE: Thoughts\r\n";
  const tail = "* Keep\n";
  it("round trips a whole subtree through a nested parent, preserving literal stars and mixed EOLs", () => {
    const dest = "* A\n** B\n* C\n";
    const moved = refileSubtree(head + block + tail, 2, dest, { kind: "move", parent: 2 });
    expect(moved.inbox).toBe(head + tail);
    expect(moved.destination).toBe("* A\n** B\n" + block.replace("* Idea", "*** Idea").replace("*** TODO", "***** TODO") + "* C\n");
    const back = refileSubtree(moved.destination, 3, head, { kind: "move", parent: null });
    expect(back.destination).toBe(head + block);
    expect(back.inbox).toBe(dest);
    expect(deleteSubtree(head + block + tail, 2)).toBe(head + tail);
  });

  it.each(["SOMEDAY", "MAYBE", "SOMEDAY/MAYBE"])("keeps %s when filing without a status change", keyword => {
    const source = `* ${keyword} Visit\n`;
    const moved = refileSubtree(source, 1, "", { kind: "task", state: "MAYBE" });
    expect(moved.destination).toBe("* Tasks\n*" + source);
  });

  it("converts only the root and preserves existing event dates", () => {
    const task = refileSubtree(block, 1, "* Tasks\n", { kind: "task", state: "NEXT" });
    expect(task.destination).toBe("* Tasks\n" + block.replace("* Idea", "** NEXT Idea").replace("*** TODO", "**** TODO"));
    const event = refileSubtree(task.destination, 2, "", { kind: "event" });
    expect(event.destination).toBe(task.destination.replace("Tasks", "Events").replace("NEXT ", ""));
  });

  it("adds event dates outside drawers and before descendants", () => {
    const result = refileSubtree("* TODO Go\n:PROPERTIES:\n:ID: 1\n:END:\n** Child", 1, "* Other", {
      kind: "event", timestamp: "<2026-04-20 Mon 10:00>",
    });
    expect(result.destination).toBe("* Other\n* Events\n** Go\n:PROPERTIES:\n:ID: 1\n:END:\n<2026-04-20 Mon 10:00>\n*** Child");
  });

  it("rejects missing targets, ambiguous boundaries and undated event conversions", () => {
    expect(() => refileSubtree(block, 1, "", { kind: "move", parent: 9 })).toThrow();
    expect(() => refileSubtree(block, 1, "#+begin_src\n", { kind: "move", parent: null })).toThrow();
    expect(() => refileSubtree(tail, 1, "", { kind: "event" })).toThrow();
  });

  it("includes Inbox dates in server reminders", () => {
    const content = "* TODO Call\n<2026-04-20 Mon 13:00>";
    const today = new Date(2026, 3, 20);
    expect(plan([{ path: "work.org", content }], today)).toHaveLength(1);
    expect(plan([{ path: "inbox.org", content }], today)).toHaveLength(1);
  });
});
