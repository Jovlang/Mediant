import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { parseDocument } from "../document.ts";
import { parseOrg } from "../parser.ts";
import { upsertProperty } from "../drawer.ts";

// Org's :begin is one-based and counts Unicode characters. Convert explicitly
// before comparing with the JavaScript UTF-16 spans used by browser edits.
const oracle = `(progn
  (require 'org) (require 'org-element) (require 'json)
  (with-temp-buffer
    (insert (getenv "MEDIANT_ORACLE_ORG")) (org-mode)
    (let ((tree (org-element-parse-buffer)) headings stamps boxes blocks)
      (org-element-map tree '(headline timestamp planning item src-block quote-block example-block)
        (lambda (node)
          (pcase (org-element-type node)
            ('headline (push (list (org-element-property :begin node) (org-element-property :level node)) headings))
            ('timestamp (when (memq (org-element-property :type node) '(active active-range))
                          (push (org-element-property :begin node) stamps)))
            ('planning (dolist (key '(:scheduled :deadline))
                         (let ((stamp (org-element-property key node)))
                           (when stamp (push (org-element-property :begin stamp) stamps)))))
            ('item (when (org-element-property :checkbox node) (push (org-element-property :begin node) boxes)))
            (_ (push (org-element-property :post-affiliated node) blocks)))))
      (goto-char (point-min)) (org-next-visible-heading 1)
      (princ (json-encode (list (vconcat (nreverse headings)) (vconcat (sort stamps #'<))
        (vconcat (nreverse boxes)) (vconcat (nreverse blocks)) (org-entry-get nil "SERIES-UNTIL")))))))`;

it.skipIf(spawnSync("emacs", ["--version"]).error?.message.includes("ENOENT"))(
  "agrees with batch org-element about source locations and reads an edited drawer through org-entry-get", () => {
    const body = ["#+TITLE: 🐟", "* TODO A 🐟 <2026-04-21>", "  DEADLINE: <2026-04-22 Wed> SCHEDULED: <2026-04-21 9:15>",
      "#+begin_src description", "  ,* not a heading", "  - [ ] <2026-06-06>", "#+end_src",
      "** Child", "#+begin_quote", " - [X] lunch <2026-04-20>", "   + [ ] groceries", "#+begin_example",
      "  <2026-05-05>", "#+end_example", "#+end_quote", "paragraph =<2026-05-07>= then <2026-04-24 Fri +2w>",
      "| cell <2026-04-25>--<2026-04-26> |", "# <2026-06-06>", "* Last",
      "- =literal", "  <2026-12-12>= <2026-12-13>", ""].join("\n");
    const source = upsertProperty(body, parseOrg(body)[0], "SERIES-UNTIL", "2026-06-10");
    const result = spawnSync("emacs", ["-Q", "--batch", "--eval", oracle], { env: { ...process.env, MEDIANT_ORACLE_ORG: source }, encoding: "utf8", timeout: 15000 });
    expect(result.status, result.stderr).toBe(0);
    const [heads, stamps, boxes, blocks, cutoff] = JSON.parse(result.stdout) as
      [[number, number][], number[], number[], number[], string];
    const offset = (pos: number) => Array.from(source).slice(0, pos - 1).join("").length;
    const doc = parseDocument(source);
    expect(doc.headings.map(h => [h.line.start, h.level])).toEqual(heads.map(([p, level]) => [offset(p), level]));
    expect(doc.headings.flatMap(h => h.stamps.map(s => s.start))).toEqual(stamps.map(offset));
    expect(doc.headings.flatMap(h => h.boxes.map(b => b.line.start))).toEqual(boxes.map(offset));
    expect(doc.elements.filter(e => e.kind === "block").map(e => e.line.start)).toEqual(blocks.map(offset));
    expect(cutoff).toBe("2026-06-10");
  });
