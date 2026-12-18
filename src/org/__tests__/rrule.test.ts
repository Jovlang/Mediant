import { describe, expect, it } from "vitest";
import cases from "../../../test/rrule.json";
import { generateAgenda } from "../../agenda/generate.ts";
import { reminders } from "../../reminders.ts";
import { parseRule } from "../rrule.ts";
import { parseOrg } from "../parser.ts";
import { expandRecurrences, formatYMD } from "../timestamp.ts";

const date = (s: string) => new Date(s + "T00:00");
const event = (props: string, stamp = "<2027-01-29 Fri 15:00-16:00>") =>
  `* Review\n:PROPERTIES:\n${props}\n:END:\n${stamp}`;

describe("RRULE", () => {
  for (const [raw, start, from, to, expected] of cases as [string, string?, string?, string?, string[]?][]) {
    it(raw, () => {
      if (!start) return expect(parseRule(raw)).toBeNull();
      const ts = parseOrg(event(":RRULE: " + raw, `<${start}>`))[0].timestamps[0];
      expect(expandRecurrences(ts, date(from!), date(to!)).map(formatYMD)).toEqual(expected);
    });
  }

  it("keeps an event rule on its calendar when task status changes", () => {
    for (const status of ["TODO", "DONE", "SOMEDAY"]) {
      const entries = parseOrg(event(":RRULE: FREQ=DAILY").replace("* ", "* " + status + " "));
      expect(reminders(entries, date("2027-01-29"), 3)).toHaveLength(3);
    }
  });

  it("keeps conflicting, unsupported and ambiguous rules inert", () => {
    const rule = ":RRULE: FREQ=DAILY";
    for (const source of [event(rule + ";UNTIL=20280101"), event(rule + "\n" + rule),
      event(rule, "<2027-01-29 +1w>"),
      event(rule, "<2027-01-29> <2027-02-01>")]) {
      expect(parseOrg(source)[0].timestamps.every(ts => !ts.rule)).toBe(true);
    }
  });

  it("keeps the base slot and duration of a distant move and omits skipped reminders", () => {
    const entries = parseOrg(event(`:RRULE: FREQ=MONTHLY;BYDAY=-1FR
:EXCEPTION-2027-01-29: reschedule 2027-04-01 13:00
:EXCEPTION-NOTE-2027-01-29: Notes
:EXCEPTION-2027-02-26: cancelled
:EXCEPTION-2027-02-27: reschedule 2027-04-01
:SERIES-UNTIL: 2027-03-26`));
    const items = generateAgenda(entries, date("2027-04-01"), 1)[0].items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ baseDate: "2027-01-29", startTime: "13:00", endTime: "14:00", instanceNote: "Notes" });
    expect(reminders(entries, date("2027-01-29"), 100).map(r => r.dateStr)).toEqual(["2027-04-01"]);
  });

  it("keeps wall-clock times across DST and skips missing local starts", () => {
    const props = ":RRULE: FREQ=DAILY;INTERVAL=2";
    const ts = parseOrg(event(props, "<2027-03-26 02:30>"))[0].timestamps[0];
    const dates = expandRecurrences(ts, date("2027-03-26"), date("2027-03-31"));
    const gap = new Date(2027, 2, 28, 2, 30).getHours() !== 2;
    expect(dates.map(d => d.getDate())).toEqual(gap ? [26, 30] : [26, 28, 30]);
    expect(dates.every(d => d.getHours() === 2 && d.getMinutes() === 30)).toBe(true);
    const moved = parseOrg(event(props + "\n:EXCEPTION-2027-03-27: shift +1d", "<2027-03-27 10:00-11:00>"));
    const agenda = generateAgenda(moved, date("2027-03-27"), 2);
    expect(agenda[0].items).toEqual([]);
    expect(agenda[1].items[0]).toMatchObject({ baseDate: "2027-03-27", startTime: "10:00", endTime: "11:00" });
  });

  it("validates only the requested days and real exception keys for an old series", () => {
    const ts = parseOrg(event(":RRULE: FREQ=DAILY", "<0100-01-01>"))[0].timestamps[0];
    expect(expandRecurrences(ts, date("9999-12-30"), date("9999-12-31")).map(formatYMD))
      .toEqual(["9999-12-30", "9999-12-31"]);
  });

  it("counts unshifted years for annual reminders", () => {
    const entries = parseOrg(event(":RRULE: FREQ=YEARLY;BYDAY=-1FR\n:SHOW-YEARS: t", "<2020-12-25>"));
    expect(reminders(entries, date("2027-12-31"), 1)[0]).toMatchObject({ elapsedYears: 7 });
  });
});
