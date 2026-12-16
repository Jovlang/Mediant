/**
 * Expand shorthand date input to YYYY-MM-DD. Accepts:
 *   DD, DD/MM, DD/MM/YYYY — numeric forms (month/year default to today's)
 *   DD mon, DD mon YYYY    — month-name forms (year defaults to today's)
 *   +N                    — N days from today (N >= 0)
 *   mon..sun, man..søn    — next occurrence of that weekday, strictly forward
 */
function expandDate(raw: string): string {
  if (!raw) return "";
  const now = new Date();
  const fmt = (d: Date): string => {
    if (!Number.isFinite(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const validateDateParts = (year: number, month: number, day: number): string => {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return "";
    if (month < 1 || month > 12 || day < 1 || day > 31) return "";
    const candidate = new Date(year, month - 1, day);
    if (!Number.isFinite(candidate.getTime())) return "";
    if (
      candidate.getFullYear() !== year
      || candidate.getMonth() !== month - 1
      || candidate.getDate() !== day
    ) return "";
    return fmt(candidate);
  };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (raw.toLowerCase() === "tomorrow") raw = "+1";
  if (/^\d{1,2}\.\d{1,2}$/.test(raw)) raw = raw.replace(".", "/");
  const full = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (full) {
    const yearRaw = Number(full[3]);
    const year = full[3].length === 2 ? 2000 + yearRaw : yearRaw;
    return validateDateParts(year, Number(full[2]), Number(full[1]));
  }
  const dm = raw.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (dm) {
    const day = Number(dm[1]);
    const month = Number(dm[2]);
    const thisYear = validateDateParts(now.getFullYear(), month, day);
    if (thisYear) {
      const [year, candidateMonth, date] = thisYear.split("-").map(Number);
      const candidate = new Date(year, candidateMonth - 1, date);
      if (candidate >= today) return thisYear;
    }
    return validateDateParts(now.getFullYear() + 1, month, day);
  }
  const namedMonth = raw.match(/^(\d{1,2})\s+([\p{L}.]+)(?:\s+(\d{2}|\d{4}))?$/u);
  if (namedMonth) {
    const normalizeMonthToken = (token: string): string =>
      token
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/\.$/, "");
    const monthIndexes: Readonly<Record<string, number>> = {
      jan: 1, gen: 1,
      feb: 2,
      mar: 3, mars: 3,
      apr: 4,
      may: 5, mai: 5, mag: 5,
      jun: 6, juni: 6, giu: 6,
      jul: 7, juli: 7, lug: 7,
      aug: 8, ago: 8,
      sep: 9, set: 9,
      oct: 10, okt: 10, ott: 10,
      nov: 11,
      dec: 12, des: 12, dez: 12, dic: 12,
    };
    const day = Number(namedMonth[1]);
    const month = monthIndexes[normalizeMonthToken(namedMonth[2])] ?? 0;
    if (!month) return "";
    if (namedMonth[3]) {
      const yearRaw = Number(namedMonth[3]);
      const year = namedMonth[3].length === 2 ? 2000 + yearRaw : yearRaw;
      return validateDateParts(year, month, day);
    }
    const thisYear = validateDateParts(now.getFullYear(), month, day);
    if (thisYear) {
      const [year, candidateMonth, date] = thisYear.split("-").map(Number);
      const candidate = new Date(year, candidateMonth - 1, date);
      if (candidate >= today) return thisYear;
    }
    return validateDateParts(now.getFullYear() + 1, month, day);
  }
  const d = raw.match(/^(\d{1,2})$/);
  if (d) {
    const day = Number(d[1]);
    const thisMonth = validateDateParts(now.getFullYear(), now.getMonth() + 1, day);
    if (thisMonth) {
      const [year, month, date] = thisMonth.split("-").map(Number);
      const candidate = new Date(year, month - 1, date);
      if (candidate >= today) return thisMonth;
    }
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return validateDateParts(nextMonth.getFullYear(), nextMonth.getMonth() + 1, day);
  }

  const plus = raw.match(/^\+(\d+)$/);
  if (plus) {
    const target = new Date(now);
    target.setDate(target.getDate() + Number(plus[1]));
    return fmt(target);
  }

  const weekdayIndexes: Readonly<Record<string, number>> = {
    sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
    søn: 0, man: 1, tir: 2, ons: 3, tor: 4, fre: 5, lør: 6,
    dom: 0, lun: 1, mar: 2, mer: 3, gio: 4, ven: 5, sab: 6,
    so:  0, mo:  1, di:  2, mi:  3, do:  4, fr:  5, sa:  6,
  };
  const idx = weekdayIndexes[raw.toLowerCase()] ?? -1;
  if (idx >= 0) {
    const delta = ((idx - now.getDay() + 7) % 7) || 7;
    const target = new Date(now);
    target.setDate(target.getDate() + delta);
    return fmt(target);
  }

  return "";
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(-([01]\d|2[0-3]):[0-5]\d)?$/;

/**
 * Parse a combined date/time field. Accepts "<date>" or "<date> <time>".
 * Date forms: DD, DD/MM, DD/MM/YYYY, DD mon. Time forms: HH:MM or HH:MM-HH:MM.
 * Returns null on invalid input.
 */
export function parseDateTime(raw: string, fallbackDate?: string): { date: string; time: string } | null {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { date: "", time: "" };

  let time = "";
  let dateRaw: string;
  const last = parts[parts.length - 1];
  if (TIME_RE.test(last)) {
    time = last;
    dateRaw = parts.slice(0, -1).join(" ");
  } else {
    dateRaw = parts.join(" ");
  }

  if (!dateRaw) {
    if (!time) return null;
    if (fallbackDate) return { date: fallbackDate, time };
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return { date: today, time };
  }
  const date = expandDate(dateRaw);
  if (!date) return null;
  return { date, time };
}
