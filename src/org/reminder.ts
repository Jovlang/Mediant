import { validDate, validTime } from "./timestamp.ts";

export type Reminder =
  | { readonly target: "absolute"; readonly date: string; readonly time?: string }
  | { readonly target: "event" | "earliest" | "scheduled" | "deadline"; readonly amount: number; readonly unit: "m" | "h" | "d" };

export function parseReminders(raw: string): Reminder[] | undefined {
  const result: Reminder[] = [];
  for (const part of raw.split(",")) {
    const value = part.trim();
    const relative = /^(event|earliest|scheduled|deadline) -([1-9]\d{0,5})([mhd])$/.exec(value);
    if (relative) {
      const [, target, amount, unit] = relative;
      if (Number(amount) > { m: 525600, h: 8760, d: 365 }[unit]!) return;
      result.push({ target: target as "event" | "earliest" | "scheduled" | "deadline", amount: Number(amount), unit: unit as "m" | "h" | "d" });
    } else {
      const [date, time, extra] = value.split(/\s+/);
      if (extra || !validDate(date) || (time && !validTime(time))) return;
      result.push({ target: "absolute", date, time: time?.padStart(5, "0") });
    }
  }
  return result;
}

export function formatReminders(rules: readonly Reminder[]): string {
  return rules.map(r => r.target === "absolute" ? r.date + (r.time ? " " + r.time : "")
    : r.target + " -" + r.amount + r.unit).join(", ");
}
