import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { generateAgenda, collectUndatedTasks } from "../../agenda/generate.ts";
import { plan } from "../../reminders.ts";
import { parseOrg } from "../parser.ts";
import { replaceOrgBlockInSource } from "../sourceEdit.ts";

const line = "%%(org-anniversary 1935 3 29) Mormor fyller %d år 🎂";

it("projects each year separately and keeps the original heading, tags and ordinary yearly event", () => {
  const entries = parseOrg("#+FILETAGS: :home:\n* Family :family:\n** Mormors bursdag :bursdag:\n" + line +
    "\n<2027-03-29 Mon +1y>", "family.org");
  const items = generateAgenda(entries, new Date(2027, 2, 29), 367).flatMap(day => day.items);
  expect(items.map(item => item.anniversaryTitle).filter(Boolean)).toEqual(["Mormor fyller 92 år 🎂", "Mormor fyller 93 år 🎂"]);
  expect(items.filter(item => !item.anniversaryTitle).map(item => item.entry.title)).toEqual(["Mormors bursdag", "Mormors bursdag"]);
  expect(items[0].entry.effectiveTags).toEqual(["bursdag", "family", "home"]);
  expect(entries[1].anniversaries?.[0].origin).toMatchObject({ sourceFile: "family.org", line: 4 });
  expect(entries[1].anniversaries?.[0].raw).toBe(line);
});

it.skipIf(spawnSync("emacs", ["--version"]).error?.message.includes("ENOENT"))(
  "matches Emacs org-diary-sexp-entry before, on and after a leap-day origin", () => {
    const dates = [[2, 28, 1999], [3, 1, 1999], [2, 29, 2000], [2, 28, 2001], [3, 1, 2001],
      [2, 29, 2004], [3, 1, 2004], [3, 1, 2100]];
    const oracle = `(progn (require 'org-agenda) (require 'diary-lib) (require 'json)
      (princ (json-encode (vconcat (mapcar (lambda (day)
        (org-diary-sexp-entry "(org-anniversary 2000 2 29)" "Turns %d" day))
        '(${dates.map(d => "(" + d.join(" ") + ")").join(" ")}))))))`;
    const result = spawnSync("emacs", ["-Q", "--batch", "--eval", oracle], { encoding: "utf8", timeout: 15000 });
    expect(result.status, result.stderr).toBe(0);
    const entries = parseOrg("* Leap\n%%(org-anniversary 2000 2 29) Turns %d");
    const actual = dates.map(([m, d, y]) => generateAgenda(entries, new Date(y, m - 1, d), 1)[0].items[0]?.anniversaryTitle ?? null);
    expect(actual).toEqual([null, null, null, null, "Turns 1", "Turns 4", null, "Turns 100"]);
    expect(actual).toEqual(JSON.parse(result.stdout));
  });

it("keeps unsupported expressions, protected contexts and invalid dates out of the agenda", () => {
  const source = [line, "* Test", "%%(other \"<2027-03-29>\") ignored", "%%(org-anniversary (+ 1900 35) 3 29) ignored",
    "%%(org-anniversary 1900 2 29) invalid", "%%(org-anniversary 1935 3 29 t) extra",
    "# " + line, ": " + line, "  " + line, "<" + line + ">", "prefix " + line,
    ":LOGBOOK:", line, ":END:", ":PROPERTIES:", line, ":END:",
    "src_js{start", line, "}", "[[https://example.org][start", line, "]]", "~code", line, "end~",
    ...["src", "example", "comment", "export"].flatMap(k => ["#+begin_" + k, line, "#+end_" + k]),
    "* COMMENT Hidden", "** Child", line].join("\n");
  const entries = parseOrg(source);
  expect(entries.flatMap(e => e.anniversaries)).toEqual([]);
  expect(generateAgenda(entries, new Date(2027, 2, 29), 1)[0].items).toEqual([]);
});

it("edits one diary line at its field spans and round-trips mixed endings and other sexps", () => {
  const source = "* Family\r\n%%(other 1 2) untouched\n" + line + "\r\n%%(org-anniversary\t1980  03 29)   Turns %d  \r\n";
  const draft = "* Family\n" + line + "\n%%(org-anniversary 1981 4 29) Age %d";
  const updated = replaceOrgBlockInSource(source, 1, draft);
  expect(updated).toBe(source.replace("1980  03", "1981  04").replace("Turns", "Age"));
  expect(replaceOrgBlockInSource(updated, 1, source)).toBe(source);
});

it("keeps plain messages and literal percentages across a year boundary", () => {
  const entries = parseOrg("* Family\r%%(org-anniversary 2020 12 31) Celebrate\r%%(org-anniversary 2000 1 1) %d years · 100%%");
  const days = generateAgenda(entries, new Date(2026, 11, 31), 2);
  expect(days.map(day => day.items.map(item => item.anniversaryTitle))).toEqual([["Celebrate"], ["27 years · 100%"]]);
});

it("plans one morning reminder for an open anniversary, independent of ordinary all-day dates", () => {
  const content = "* TODO Family\n" + line + "\n* DONE Closed\n" + line + "\n* Holiday\n<2027-03-29 Mon +1y>";
  expect(collectUndatedTasks(parseOrg(content))).toHaveLength(0);
  expect(plan([{ path: "family.org", content }], new Date(2027, 2, 28))).toEqual([
    expect.objectContaining({ title: "Mormor fyller 92 år 🎂", startTime: null, due: new Date(2027, 2, 29, 9).getTime() }),
  ]);
});
