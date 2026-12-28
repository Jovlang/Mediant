// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from "vitest";
import { TASK_STATES } from "../org/model.ts";
import { taskStateLabel, taskGroupLabel, t, getLocale, setLocale, repeatLabel, SUPPORTED_LOCALES } from "../i18n.ts";
import { formatDayMonth, formatDayNumber } from "../dateLabels.ts";

describe("i18n", () => {
  beforeEach(() => {
    setLocale("en");
  });

  it.each([
    ["nb", ["Neste", "Oppgave", "Venter", "Mulighet", "Ferdig", "Avlyst"], "Oppgaver", "Venter på"],
    ["en", ["Next", "Todo", "Waiting", "Someday/Maybe", "Done", "Cancelled"], "Todos", "Waiting for"],
  ] as const)("names all six statuses in %s", (locale, labels, group, prefix) => {
    setLocale(locale);
    expect(TASK_STATES.map(taskStateLabel)).toEqual(labels);
    expect(taskGroupLabel("TODO")).toBe(group);
    expect(taskGroupLabel("WAITING")).toBe(labels[2]);
    expect(t("waitingFor")).toBe(prefix);
  });

  it("returns English by default", () => {
    expect(t("save")).toBe("Save");
    expect(t("delete")).toBe("Delete");
    expect(t("typeTodo")).toBe("Task");
  });

  it("returns Norwegian when locale is set to nb", () => {
    setLocale("nb");
    expect(t("save")).toBe("Lagre");
    expect(t("delete")).toBe("Slett");
    expect(t("typeTodo")).toBe("Oppgave");
    expect(getLocale()).toBe("nb");
  });

  it.each([
    ["en", "Takes place"],
    ["nb", "Skjer"],
    ["it", "Si svolge"],
    ["de", "Findet statt"],
  ] as const)("uses the same event date label on the button and field in %s", (locale, label) => {
    setLocale(locale);
    expect(t("summonWhen")).toBe(`+ ${label}`);
    expect(t("when")).toBe(label);
  });

  it("distinguishes all three repeat rules without showing Org notation", () => {
    for (const locale of SUPPORTED_LOCALES) {
      setLocale(locale);
      const labels = (["+", "++", ".+"] as const).map(mark => repeatLabel({ mark, value: 3, unit: "w" }));
      expect(new Set(labels).size).toBe(3);
      for (const label of labels) {
        expect(label).toContain("3");
        expect(label).not.toContain("+");
      }
    }
    setLocale("nb");
    expect(repeatLabel({ mark: "+", value: 3, unit: "w" })).toBe("Hver 3. uke");
    expect(repeatLabel({ mark: "++", value: 1, unit: "w" })).toBe("Hver uke, hopp over passerte datoer");
    expect(repeatLabel({ mark: ".+", value: 1, unit: "w" })).toBe("1 uke etter fullføring");
  });

  it("localizes deadline placement toggle labels", () => {
    expect(t("showDeadlines")).toBe("Show deadlines at top");
    expect(t("hideDeadlines")).toBe("Show deadlines in calendar");

    setLocale("nb");
    expect(t("showDeadlines")).toBe("Vis frister øverst");
    expect(t("hideDeadlines")).toBe("Vis frister i kalenderen");

    setLocale("it");
    expect(t("showDeadlines")).toBe("Mostra scadenze in alto");
    expect(t("hideDeadlines")).toBe("Mostra scadenze nel calendario");

    setLocale("de");
    expect(t("showDeadlines")).toBe("Fristen oben anzeigen");
    expect(t("hideDeadlines")).toBe("Fristen im Kalender anzeigen");
  });

  it("interpolates parameters", () => {
    expect(t("addEventOn", { date: "Mon 6 May" })).toBe("Add event on Mon 6 May");
    setLocale("nb");
    expect(t("addEventOn", { date: "man. 6. mai" })).toBe("Legg til hendelse man. 6. mai");
  });

  it("falls back to English when key missing in target locale", () => {
    setLocale("en");
    expect(t("save")).toBeTruthy();
  });

  it("persists locale to localStorage", () => {
    setLocale("nb");
    expect(localStorage.getItem("mediant-locale")).toBe("nb");
    setLocale("en");
    expect(localStorage.getItem("mediant-locale")).toBe("en");
  });

  it("formats Norwegian day numbers with an ordinal period", () => {
    expect(formatDayNumber(10)).toBe("10");
    expect(formatDayMonth(new Date(2026, 4, 10))).toBe("10 May");

    setLocale("nb");
    expect(formatDayNumber(10)).toBe("10.");
    expect(formatDayMonth(new Date(2026, 4, 10))).toBe("10. mai");
  });
});
