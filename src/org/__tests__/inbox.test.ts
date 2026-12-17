import { describe, expect, it } from "vitest";
import { appendQuickCapture, deleteSubtree, parseQuickCapture, refileSubtree } from "../sourceEdit.ts";
import { plan } from "../../reminders.ts";

describe("Inbox capture and refile", () => {
  it.each([
    ["A question? !! #home", "inbox", "* [#B] A question?  :home:"],
    ["TODO Reply", "Tasks", "** TODO Reply"],
    ["TODO: Reply", "Tasks", "** TODO Reply"],
    ["Reply :t", "Tasks", "** TODO Reply"],
    [":t Reply :a tomorrow", "Tasks", "** TODO Reply"],
    ["Visit :m", "Tasks", "** SOMEDAY Visit"],
    ['Ask :w="A B"', "Tasks", "** WAITING Ask"],
    ["Meeting :a tomorrow 10:00", "Events", "** Meeting"],
    ["Attend :s tomorrow", "Tasks", "** TODO Attend"],
    ["Pay :d tomorrow", "Tasks", "** TODO Pay"],
    ["Day :n :a tomorrow", "Tasks", "** NEXT Day"],
  ])("routes %s", (raw, target, expected) => {
    const capture = parseQuickCapture(raw)!;
    expect(capture.target).toBe(target);
    expect(appendQuickCapture("", capture)).toContain(expected + "\n");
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

  it("excludes Inbox dates from server reminders", () => {
    const content = "* TODO Call\n<2026-04-20 Mon 13:00>";
    const today = new Date(2026, 3, 20);
    expect(plan([{ path: "work.org", content }], today)).toHaveLength(1);
    expect(plan([{ path: "inbox.org", content }], today)).toEqual([]);
  });
});
