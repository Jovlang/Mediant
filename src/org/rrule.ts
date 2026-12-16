// Calendar predicates for the date-only subset of RFC 5545 §3.3.10.
// A candidate is always a real civil date. No stepping from a clamped date.
export const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
export interface Rule {
  readonly raw: string;
  readonly frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  readonly interval: number;
  readonly months: readonly number[];
  readonly monthDays: readonly number[];
  readonly days: readonly { readonly weekday: number; readonly ordinal: number }[];
}

export function parseRule(raw: string): Rule | null {
  const fields = new Map<string, string>();
  for (const part of raw.toUpperCase().split(";")) {
    const match = /^(FREQ|INTERVAL|BYMONTH|BYMONTHDAY|BYDAY)=([^=]+)$/.exec(part);
    if (!match || fields.has(match[1])) return null;
    fields.set(match[1], match[2]);
  }
  const frequency = fields.get("FREQ");
  if (frequency !== "DAILY" && frequency !== "WEEKLY" && frequency !== "MONTHLY" && frequency !== "YEARLY") return null;
  const step = fields.get("INTERVAL") ?? "1";
  const interval = Number(step);
  if (!/^\d+$/.test(step) || interval < 1 || interval > 2147483647) return null;
  const list = (key: string) => fields.get(key)?.split(",") ?? [];
  const months = list("BYMONTH");
  const monthDays = list("BYMONTHDAY");
  if (months.some(s => !/^\d{1,2}$/.test(s) || +s < 1 || +s > 12)) return null;
  if (frequency === "WEEKLY" && monthDays.length) return null;
  if (monthDays.some(s => !/^[+-]?\d{1,2}$/.test(s) || !+s || Math.abs(+s) > 31)) return null;
  const days = [];
  for (const token of list("BYDAY")) {
    const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(token);
    if (!m) return null;
    const ordinal = Number(m[1] ?? 0);
    if (m[1] && (!ordinal || Math.abs(ordinal) > 53 || frequency === "DAILY" || frequency === "WEEKLY")) return null;
    days.push({ weekday: weekdays.findIndex(d => d === m[2]), ordinal });
  }
  return { raw, frequency, interval, months: months.map(Number), monthDays: monthDays.map(Number), days };
}

// UTC is only a serial number for the local Y/M/D, independent of DST.
function serial(d: Date) {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
}
function monday(d: Date) {
  return serial(d) - (d.getDay() + 6) % 7;
}

function periodsSince(frequency: Rule["frequency"], start: Date, date: Date) {
  const years = date.getFullYear() - start.getFullYear();
  return frequency === "YEARLY" ? years
    : frequency === "MONTHLY" ? years * 12 + date.getMonth() - start.getMonth()
    : frequency === "WEEKLY" ? (monday(date) - monday(start)) / 7
    : serial(date) - serial(start);
}

// Jump over inactive periods when looking for a successor in a sparse rule.
export function alignRulePeriod(rule: Rule, start: Date, cursor: Date) {
  const remainder = periodsSince(rule.frequency, start, cursor) % rule.interval;
  if (!remainder) return;
  const jump = rule.interval - remainder;
  switch (rule.frequency) {
    case "YEARLY": cursor.setFullYear(cursor.getFullYear() + jump, 0, 1); break;
    case "MONTHLY": cursor.setMonth(cursor.getMonth() + jump, 1); break;
    case "WEEKLY": cursor.setDate(cursor.getDate() + jump * 7 - (cursor.getDay() + 6) % 7); break;
    case "DAILY": cursor.setDate(cursor.getDate() + jump); break;
  }
}

export function matchesRule(rule: Rule, start: Date, date: Date): boolean {
  const { frequency, interval, months, monthDays, days } = rule;
  const year = date.getFullYear(), month = date.getMonth(), day = date.getDate();
  if (serial(date) < serial(start) || periodsSince(frequency, start, date) % interval) return false;
  if (months.length && !months.includes(month + 1)) return false;
  if (frequency === "WEEKLY" && !days.length && date.getDay() !== start.getDay()) return false;
  if (!monthDays.length && !days.length) {
    if (frequency === "YEARLY" && !months.length && month !== start.getMonth()) return false;
    if ((frequency === "MONTHLY" || frequency === "YEARLY") && day !== start.getDate()) return false;
  }
  const remaining = new Date(year, month + 1, 0).getDate() - day;
  if (monthDays.length && !monthDays.includes(day) && !monthDays.includes(-1 - remaining)) return false;
  const wholeYear = frequency === "YEARLY" && !months.length;
  const before = wholeYear ? serial(date) - Date.UTC(year, 0, 1) / 86400000 : day - 1;
  const after = wholeYear ? Date.UTC(year, 11, 31) / 86400000 - serial(date) : remaining;
  return !days.length || days.some(({ weekday, ordinal }) => weekday === date.getDay() &&
    (!ordinal || ordinal === 1 + Math.floor(before / 7) || ordinal === -1 - Math.floor(after / 7)));
}
