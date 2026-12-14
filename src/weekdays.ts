// Shared by source timestamp edits and localized calendar headers.
export const DAY_ABBREVS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const DAY_ABBREVS_NB = ["søn", "man", "tir", "ons", "tor", "fre", "lør"] as const;
export const DAY_ABBREVS_IT = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"] as const;
export const DAY_ABBREVS_DE = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"] as const;

export const DAY_NAMES_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const DAY_NAMES_NB = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"] as const;
export const DAY_NAMES_IT = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"] as const;
export const DAY_NAMES_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"] as const;

export const STATE_LOG_DAYS = {
  en: DAY_ABBREVS_EN,
  nb: ["sø.", "ma.", "ti.", "on.", "to.", "fr.", "lø."],
  it: DAY_ABBREVS_IT,
  de: DAY_ABBREVS_DE,
} as const;

/** Keep the weekday vocabulary already used in a source timestamp. */
export function sourceWeekday(date: Date, sample: string): string {
  const tables: readonly (readonly string[])[] = [STATE_LOG_DAYS.nb, DAY_ABBREVS_EN, DAY_ABBREVS_NB, DAY_ABBREVS_IT,
    DAY_ABBREVS_DE, DAY_NAMES_EN, DAY_NAMES_NB, DAY_NAMES_IT, DAY_NAMES_DE];
  const table = tables.find(days => days.includes(sample)) ?? DAY_ABBREVS_EN;
  return table[date.getDay()];
}
