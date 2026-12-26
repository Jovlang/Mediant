import { expect, it } from "vitest";
import { plan } from "../reminders.ts";
import { parseOrg } from "../org/parser.ts";

const today = new Date(2027, 0, 5);
const due = (content: string) => plan([{ path: "", content }], today).map(r => new Date(r.due));

it("reminds once without creating an agenda date or a task", () => {
  const note = "* Mamma\n:PROPERTIES:\n:REMIND: 2027-01-05, 2027-01-05 09:00\n:END:";
  expect(parseOrg(note)[0]).toMatchObject({ todo: null, timestamps: [], planning: [] });
  expect(due(note)).toEqual([new Date(2027, 0, 5, 9)]);
  for (const state of ["DONE", "CANCELLED"]) expect(due(note.replace("* ", "* " + state + " "))).toEqual([]);
});

it("schedules independent reminders beyond the default horizon and replaces defaults", () => {
  expect(due(`* TODO Apply
SCHEDULED: <2027-01-06> DEADLINE: <2027-01-08 15:00>
:PROPERTIES:
:REMIND: 2027-01-05 12:00, scheduled -1d, deadline -3d, event -30m
:END:
<2027-01-06 00:15>`)).toEqual([12, 9, 15, 23].map(h => new Date(2027, 0, 5, h, h === 23 ? 45 : 0)));
});

it("follows moved occurrences into the target window and ignores skipped ones", () => {
  expect(due(`* Concert
:PROPERTIES:
:REMIND: event -1d
:EXCEPTION-2027-01-05: reschedule 2027-01-07 11:00
:EXCEPTION-2027-01-06: cancelled
:SERIES-UNTIL: 2027-01-07
:END:
<2027-01-05 12:00 +1d>`)).toEqual([new Date(2027, 0, 6, 11)]);
});
