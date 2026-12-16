import { expect, it } from "vitest";
import { generateAgenda } from "../../agenda/generate.ts";
import { parseOrg } from "../parser.ts";
import { serializeDocument, parseDocument } from "../document.ts";

it("counts from the original year using the unshifted slot across New Year", () => {
  const source = `* Family :home:
** Birthday
:PROPERTIES:
:SHOW-YEARS: t
:EXCEPTION-2026-12-31: reschedule 2027-01-01
:END:
<2000-12-31 +1y>
%%(org-anniversary 2000 12 31) ignored %d`;
  const entries = parseOrg(source);
  expect(serializeDocument(parseDocument(source))).toBe(source);
  const [item] = generateAgenda(entries, new Date(2027, 0, 1), 1)[0].items;
  expect(item.elapsedYears).toBe(26);
  expect(item.entry.effectiveTags).toEqual(["home"]);
  expect(item.sourceTimestamp.date).toBe("2000-12-31");
  expect(generateAgenda(entries, new Date(2000, 11, 31), 1)[0].items[0].elapsedYears).toBeUndefined();
  expect(generateAgenda(entries, new Date(2027, 11, 31), 1)[0].items).toHaveLength(1);
});

it("keeps other repeaters, tasks, disabled properties and diary expressions inert", () => {
  const entries = parseOrg(`* Event
:PROPERTIES:
:SHOW-YEARS: t
:END:
<2025-03-15 +1m> <2025-03-15 +2y>
* TODO Task
:PROPERTIES:
:SHOW-YEARS: t
:END:
<2025-03-15 +1y>
* Disabled
:PROPERTIES:
:SHOW-YEARS: nil
:END:
<2025-03-15 +1y>
%%(org-anniversary 2000 3 15) ignored %d`);
  const items = generateAgenda(entries, new Date(2027, 2, 15), 1)[0].items;
  expect(items).toHaveLength(4);
  expect(items.every(item => item.elapsedYears === undefined)).toBe(true);
});
