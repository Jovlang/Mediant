import { getLocale, t } from "./i18n.ts";

import {
  DAY_ABBREVS_EN, DAY_ABBREVS_NB, DAY_ABBREVS_IT, DAY_ABBREVS_DE,
  DAY_NAMES_EN, DAY_NAMES_NB, DAY_NAMES_IT, DAY_NAMES_DE,
} from "./weekdays.ts";

const MONTH_ABBREVS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTH_ABBREVS_NB = ["jan.", "feb.", "mars", "apr.", "mai", "juni", "juli", "aug.", "sep.", "okt.", "nov.", "des."] as const;
const MONTH_ABBREVS_IT = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"] as const;
const MONTH_ABBREVS_DE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"] as const;

const MONTH_NAMES_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
const MONTH_NAMES_NB = [
  "januar", "februar", "mars", "april", "mai", "juni",
  "juli", "august", "september", "oktober", "november", "desember",
] as const;
const MONTH_NAMES_IT = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
] as const;
const MONTH_NAMES_DE = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
] as const;

function pickByLocale(en: readonly string[], nb: readonly string[], it: readonly string[], de: readonly string[]): readonly string[] {
  const locale = getLocale();
  if (locale === "nb") return nb;
  if (locale === "it") return it;
  if (locale === "de") return de;
  return en;
}

export const DAY_ABBREVS = new Proxy([] as readonly string[], {
  get(_, prop) {
    return Reflect.get(pickByLocale(DAY_ABBREVS_EN, DAY_ABBREVS_NB, DAY_ABBREVS_IT, DAY_ABBREVS_DE), prop);
  },
});

export const DAY_NAMES = new Proxy([] as readonly string[], {
  get(_, prop) {
    return Reflect.get(pickByLocale(DAY_NAMES_EN, DAY_NAMES_NB, DAY_NAMES_IT, DAY_NAMES_DE), prop);
  },
});

export const MONTH_ABBREVS = new Proxy([] as readonly string[], {
  get(_, prop) {
    return Reflect.get(pickByLocale(MONTH_ABBREVS_EN, MONTH_ABBREVS_NB, MONTH_ABBREVS_IT, MONTH_ABBREVS_DE), prop);
  },
});

export const MONTH_NAMES = new Proxy([] as readonly string[], {
  get(_, prop) {
    return Reflect.get(pickByLocale(MONTH_NAMES_EN, MONTH_NAMES_NB, MONTH_NAMES_IT, MONTH_NAMES_DE), prop);
  },
});

export function formatDayNumber(day: number): string {
  return getLocale() === "nb" ? `${day}.` : String(day);
}

export function formatDayMonth(date: Date, monthNames: readonly string[] = MONTH_NAMES): string {
  return `${formatDayNumber(date.getDate())} ${monthNames[date.getMonth()]}`;
}

export function formatAgendaDay(date: Date, showYear: boolean, relative?: "today" | "tomorrow"): string {
  const prefix = relative ? `${t(relative)} ·` : DAY_NAMES[date.getDay()];
  return `${prefix} ${formatDayMonth(date)}${showYear ? ` ${date.getFullYear()}` : ""}`;
}

export function formatLocalDay(value: string, alwaysShowYear = false): string {
  const [iso, time] = value.split(" ");
  const date = new Date(iso + "T00:00");
  const year = date.getFullYear();
  return formatDayMonth(date) + (alwaysShowYear || year !== new Date().getFullYear() ? " " + year : "") + (time ? " " + time : "");
}
