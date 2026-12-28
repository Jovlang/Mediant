import { expect, it } from "vitest";
import cases from "../../../test/source-locations.json";
import { parseDocument } from "../document.ts";

it.each(cases)("locates $name in Unicode character offsets", ({ source, rows }) => {
  const position = (offset: number) => Array.from(source.slice(0, offset)).length;
  const document = parseDocument(source);
  expect(document.headings.flatMap(heading => heading.stamps.map(({ context, start, end }) => ({
    heading: position(heading.line.start),
    kind: context === "scheduled" || context === "deadline" ? context : "event",
    start: position(start),
    end: position(end),
  })))).toEqual(rows);
});
