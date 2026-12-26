import { expect, it } from "vitest";
import { parseOrg } from "../../org/parser.ts";
import { buildAreas } from "../areas.ts";
import { buildProjectIndex } from "../projects.ts";

const today = new Date(2026, 3, 7);
const declaration = "* Tool\n:PROPERTIES:\n:AREA: dev\n:END:\n";

it("uses only effective tags across files, keeping project state and event exceptions", () => {
  const entries = [
    ...parseOrg(declaration + "** NEXT Unrelated\n* NEXT Case :Dev:\n* NEXT Independent :dev:", "home.org"),
    ...parseOrg(`#+FILETAGS: :dev:
* Outcome :dev:
:PROPERTIES:
:PROJECT: t
:PROJECT-MODE: sequential
:END:
** TODO First
** TODO Second
** NEXT Future
SCHEDULED: <2026-04-08 Wed>
** TODO Deferred
:PROPERTIES:
:EARLIEST: 2026-04-09
:END:
** WAITING Feedback
** MAYBE Idea
** DONE History
** Note
** Event
:PROPERTIES:
:EXCEPTION-2026-04-07: cancelled
:END:
<2026-04-07 Tue +1w>
* MAYBE Paused
:PROPERTIES:
:PROJECT: t
:END:
** NEXT Blocked`, "work.org"),
  ];
  const index = buildProjectIndex(entries, today);
  const { areas: [area] } = buildAreas(entries, index, today);
  expect(area.projects.map(p => p.entry.title)).toEqual(["Outcome", "Paused"]);
  expect(Object.fromEntries([...area.groups].map(([k, v]) => [k, v.map(e => e.title)]))).toEqual({
    NEXT: ["Independent", "First", "Future"], TODO: ["Second"], later: ["Deferred", "Blocked"],
    WAITING: ["Feedback"], MAYBE: ["Idea"], DONE: ["History"], notes: ["Note"],
  });
  expect(area.events.map(e => e.date.getDate())).toEqual([14, 21, 28, 5]);
  expect(index.needsAttention).toHaveLength(0);
});

it("keeps malformed and repeated declarations inert", () => {
  const entries = parseOrg("* A\n:PROPERTIES:\n:AREA: a b\n:END:\n* B\n:PROPERTIES:\n:AREA: a\n:AREA: b\n:END:");
  expect(buildAreas(entries, buildProjectIndex(entries, today), today)).toEqual({ areas: [], conflicts: entries });
});
