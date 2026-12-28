// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgendaItem, AgendaWeek, DeadlineItem, OverdueItem, UndatedTaskItem } from "../../agenda/model.ts";

const notificationsState = {
  enabled: false,
};

const notificationFns = vi.hoisted(() => ({
  clearScheduled: vi.fn(),
  requestPermission: vi.fn(async () => true),
  setNotificationsEnabled: vi.fn((on: boolean) => {
    notificationsState.enabled = on;
  }),
}));

vi.mock("../notifications.ts", () => ({
  notificationsEnabled: () => notificationsState.enabled,
  setNotificationsEnabled: notificationFns.setNotificationsEnabled,
  requestPermission: notificationFns.requestPermission,
  clearScheduled: notificationFns.clearScheduled,
  scheduleNotifications: vi.fn(),
}));

import { createNotificationToggle, renderAgenda } from "../render.ts";
import { collectDeadlines } from "../../agenda/generate.ts";
import { parseOrg } from "../../org/parser.ts";
import { parseQuickCapture } from "../../org/sourceEdit.ts";
import { setLocale, SUPPORTED_LOCALES, t } from "../../i18n.ts";

describe("renderAgenda", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    notificationsState.enabled = false;
    notificationFns.clearScheduled.mockClear();
    notificationFns.requestPermission.mockClear();
    notificationFns.setNotificationsEnabled.mockClear();
    setLocale("en");
  });

  it("keeps search focus and selection on refresh and matches only visible occurrences", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const date = new Date(2026, 3, 20);
    const anniversary = { ...makeItem({ date, title: "Opening" }), elapsedYears: 12 };
    const closed = makeItem({ date, category: "scheduled", entry: makeEntry({ title: "12 years ago", todo: "DONE" }) });
    const draw = (items: AgendaItem[]) => renderAgenda(container, makeWeek([items]), [], [], [], date, {
      hideCompletedAndSkipped: true,
    });
    draw([anniversary, closed]);
    container.querySelector<HTMLButtonElement>(".search-toggle")!.click();
    const input = container.querySelector<HTMLInputElement>("#agenda-search")!;
    input.value = "years 12";
    input.dispatchEvent(new Event("input"));
    expect(container.querySelector(".item-title-text")?.textContent).toBe("Opening (12 years)");
    expect(container.querySelectorAll(".item-title")).toHaveLength(1);
    input.setSelectionRange(1, 4);
    draw([closed]);
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 4]);
    expect(container.querySelector(".search-status")?.textContent).toBe("No matches");
    expect(container.querySelectorAll(".day-block")).toHaveLength(1);
    expect(container.querySelector(".is-today .date-label")?.textContent).toBe("Today · 20 April");
    draw([anniversary]);
    expect(container.querySelector(".search-status")?.textContent).toBe("");
    input.value = "   ";
    input.dispatchEvent(new Event("input"));
    expect(container.querySelectorAll(".day-block")).toHaveLength(7);
  });

  it("shows explicit deadline times below titles and applies occurrence shifts", () => {
    const date = new Date(2026, 3, 20);
    const entries = parseOrg(`* TODO Today
DEADLINE: <2026-04-20 Mon 19:00>
* TODO Untimed
DEADLINE: <2026-04-21 Tue>
* TODO Shifted
DEADLINE: <2026-04-22 Wed 08:00-09:00 +1w>
:PROPERTIES:
:EXCEPTION-2026-04-22: shift +1h
:END:`);
    const container = document.createElement("div");
    renderAgenda(container, makeWeek([]), collectDeadlines(entries, date), [], [], date);
    const rows = [...container.querySelectorAll(".deadline-item")];
    expect(rows.map(row => row.querySelector(".item-metadata")?.textContent))
      .toEqual(["19:00", undefined, "09:00–10:00"]);
  });

  it("omits only structural title timestamps and keeps their source addresses", () => {
    const stamp = "<2026-04-20 Mon>";
    const repeat = "<2026-04-20 Mon 09:00 +1w>";
    const range = stamp + "--<2026-04-21 Tue>";
    const literal = `=${stamp}= ~${stamp}~ [[url][${stamp}]] [2026-04-20] <2026-02-30>`;
    const title = `${stamp}  Plan 🐟   ${repeat}     with ${literal} ${range}`;
    const source = `* TODO [#A] ${title} :work:`;
    const [entry] = parseOrg(source);
    const date = new Date(2026, 3, 20);
    const items = entry.timestamps.map(sourceTimestamp => makeItem({ entry, date, sourceTimestamp }));
    const container = document.createElement("div");
    renderAgenda(container, makeWeek([items]), [], [], [], date);
    const titles = [...container.querySelectorAll(".item-title-text")];
    expect(titles.map(node => node.textContent)).toEqual(Array(3).fill(`Plan 🐟 with ${literal}`));
    expect(titles.map(node => Number(node.closest("[data-timestamp]")?.getAttribute("data-timestamp"))))
      .toEqual([source.indexOf(stamp), source.indexOf(repeat), source.indexOf(range)]);
    expect(entry.title).toBe(title);
  });

  const saturday = "<2026-12-19 Sat 19:00>";
  const sunday = "<2026-12-20 Sun 19:00>";
  it.each([
    [`Møte med Ola ${saturday}`, "Møte med Ola"],
    [`Konsert (${saturday})`, "Konsert"],
    [`${saturday} Konsert`, "Konsert"],
    [`Konsert ${saturday} abc ${sunday}`, "Konsert abc"],
    [`Konsert ( ${saturday} ), Oslo`, "Konsert, Oslo"],
    [`Konsert (${saturday} Oslo) ${sunday}!`, "Konsert (Oslo)!"],
    [`Konsert ${saturday}  ${sunday}, Oslo`, "Konsert, Oslo"],
    [`Test () (<2026-02-30>) [2026-12-19] <dato> ${saturday}`, "Test () (<2026-02-30>) [2026-12-19] <dato>"],
  ])("cleans up only the gaps left by active dates in %s", (title, expected) => {
    const [entry] = parseOrg("* " + title);
    const date = new Date(2026, 11, 19);
    const container = document.createElement("div");
    const item = makeItem({ entry, date, sourceTimestamp: entry.timestamps[0] });
    renderAgenda(container, makeWeek([[item]], date), [], [], [], date);
    expect(container.querySelector(".item-title-text")?.textContent).toBe(expected);
  });

  it("keeps a timestamp-only heading accessible for editing", () => {
    const [entry] = parseOrg("* <2026-04-20 Mon>");
    const date = new Date(2026, 3, 20);
    const container = document.createElement("div");
    renderAgenda(container, makeWeek([[makeItem({ entry, date })]]), [], [], [], date);
    const title = container.querySelector(".item-title")!;
    expect(title.textContent).toBe("");
    expect(title.getAttribute("aria-label")).toBe("Edit event");
    expect(title.getAttribute("data-action")).toBe("edit");
  });

  it("renders overdue, deadlines, days, and undated tasks in order", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({ title: "All-day event", date: new Date(2026, 3, 20), category: "all-day" }),
        makeItem({ title: "Today event", date: new Date(2026, 3, 20, 14, 0), startTime: "14:00", tags: ["work"] }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);
    const overdue: OverdueItem[] = [{
      entry: makeEntry({ title: "Late task", todo: "TODO", priority: "B", tags: ["work"], sourceLineNumber: 7 }),
      dueDate: new Date(2026, 3, 18),
      daysOverdue: 2,
      kind: "deadline",
      sourceTimestamp: makeTimestamp("2026-04-18"),
      baseDate: "2026-04-18",
      instanceNote: "Call before paying",
    }, {
      entry: makeEntry({ title: "Late follow-up", todo: "TODO", sourceLineNumber: 8 }),
      dueDate: new Date(2026, 3, 17),
      daysOverdue: 3,
      kind: "scheduled",
      sourceTimestamp: makeTimestamp("2026-04-17"),
      baseDate: "2026-04-17",
      instanceNote: null,
    }];
    const deadlines: DeadlineItem[] = [{
      entry: makeEntry({
        title: "Upcoming",
        todo: "TODO",
        priority: "A",
        tags: ["music"],
        checkboxItems: [
          { text: "Confirm time", checked: true },
          { text: "Send notes", checked: false },
        ],
      }),
      dueDate: new Date(2026, 3, 21),
      daysUntil: 1,
      startTime: null,
      endTime: null,
      sourceTimestamp: makeTimestamp("2026-04-21"),
      baseDate: "2026-04-21",
      instanceNote: "Bring receipt",
    }, {
      entry: makeEntry({ title: "Upcoming no priority", todo: "TODO", sourceLineNumber: 9 }),
      dueDate: new Date(2026, 3, 22),
      daysUntil: 2,
      startTime: null,
      endTime: null,
      sourceTimestamp: makeTimestamp("2026-04-22"),
      baseDate: "2026-04-22",
      instanceNote: null,
    }];
    const undated: UndatedTaskItem[] = [{
      section: "tasks",
      entry: makeEntry({
        title: "Someday",
        todo: "TODO",
        tags: ["music"],
        sourceLineNumber: 11,
        checkboxItems: [
          { text: "Draft outline", checked: false },
        ],
      }),
    }];

    renderAgenda(container, week, deadlines, overdue, undated, new Date(2026, 3, 20, 12, 30));

    const sections = Array.from(container.children).map((el) => (el as HTMLElement).className);
    expect(sections).toEqual([
      "agenda-header",
      "temporal-gravity-section",
      "days-card",
      "undated-section tasks-section",
    ]);
    const firstDayHeader = container.querySelector<HTMLElement>(".day-header");
    expect(firstDayHeader?.dataset.action).toBeUndefined();
    const firstDayLabel = firstDayHeader?.querySelector<HTMLElement>(".date-label");
    expect(firstDayLabel?.dataset.action).toBe("add-on-date");
    expect(firstDayLabel?.dataset.date).toBe("2026-04-20");
    expect(firstDayLabel?.tabIndex).toBe(0);
    expect(firstDayLabel?.getAttribute("role")).toBe("button");
    expect(firstDayLabel?.getAttribute("aria-label")).toBe("Add event on Monday 20 April");
    const allDayRow = container.querySelector<HTMLElement>(".allday-item");
    expect(allDayRow?.querySelector(".item-all-day-marker")).toBeNull();
    expect(allDayRow?.querySelector(".item-metadata")?.textContent).toBe("all day");

    expect(container.querySelector(".overdue-header")).toBeNull();
    expect(container.querySelector(".someday-header")).toBeNull();
    expect(container.querySelector(".temporal-gravity-section .item-time")?.textContent).toBe("-2d");
    expect(container.querySelector(".temporal-gravity-section .item-title")?.getAttribute("data-base-date")).toBe("2026-04-18");
    expect(container.querySelector(".temporal-gravity-section .item-title .item-priority")?.textContent).toBe("!!");
    const overdueNote = container.querySelector(".temporal-gravity-section .item-instance-note") as HTMLElement | null;
    expect(overdueNote?.textContent).toBe("Call before paying");
    expect(overdueNote?.closest(".item-title-stack")).not.toBeNull();
    const firstOverdueRow = container.querySelectorAll<HTMLElement>(".temporal-gravity-section .overdue-item")[0];
    expect(firstOverdueRow?.querySelector(".tag[data-tag='work']")?.textContent).toBe("#work");
    const secondOverdueRow = container.querySelectorAll<HTMLElement>(".temporal-gravity-section .overdue-item")[1];
    expect(secondOverdueRow?.querySelector(".item-title .item-priority")).toBeNull();
    expect(container.querySelector(".temporal-gravity-section .deadline-item .item-title")?.getAttribute("data-base-date")).toBe("2026-04-21");
    expect(container.querySelector(".temporal-gravity-section .deadline-item .item-time")?.textContent).toBe("1d");
    expect(container.querySelector(".temporal-gravity-section .deadline-item")?.classList.contains("deadline-urgency-critical")).toBe(true);
    expect(container.querySelector(".temporal-gravity-section .deadline-item .item-title .item-priority")?.textContent).toBe("!!!");
    const deadlineNote = container.querySelector(".temporal-gravity-section .deadline-item .item-instance-note") as HTMLElement | null;
    expect(deadlineNote?.textContent).toBe("Bring receipt");
    expect(deadlineNote?.closest(".item-title-stack")).not.toBeNull();
    const firstDeadlineRow = container.querySelectorAll<HTMLElement>(".temporal-gravity-section .deadline-item")[0];
    expect(firstDeadlineRow?.querySelector(".tag[data-tag='music']")?.textContent).toBe("#music");
    const deadlineCheckboxes = Array.from(container.querySelectorAll<HTMLElement>(".temporal-gravity-section .checkbox-item"));
    expect(deadlineCheckboxes.map((item) => item.textContent)).toEqual(["Confirm time", "Send notes"]);
    expect(deadlineCheckboxes[0]?.classList.contains("checkbox-checked")).toBe(true);
    expect(container.querySelector(".temporal-gravity-section .item-title-stack > .checkbox-list")).not.toBeNull();
    const timedRow = container.querySelector<HTMLElement>(".timed-item");
    expect(timedRow?.querySelector(".tag[data-tag='work']")?.closest(".item-title-stack")).not.toBeNull();
    expect(timedRow?.querySelector(".tag[data-tag='work']")?.textContent).toBe("#work");
    expect(timedRow?.querySelector(":scope > .item-metadata")).toBeNull();
    const secondDeadlineRow = container.querySelectorAll<HTMLElement>(".temporal-gravity-section .deadline-item")[1];
    expect(secondDeadlineRow?.querySelector(".item-title .item-priority")).toBeNull();
    const somedayCheckboxes = Array.from(container.querySelectorAll<HTMLElement>(".tasks-section .checkbox-item"));
    expect(somedayCheckboxes.map((item) => item.textContent)).toEqual(["Draft outline"]);
    expect(somedayCheckboxes[0]?.getAttribute("data-line")).toBe("11");
    expect(container.querySelector(".tasks-section .checkbox-list")).not.toBeNull();
    const overdueTime = container.querySelector(".temporal-gravity-section .item-time");
    expect(overdueTime?.getAttribute("data-action")).toBe("toggle-done");
    expect(overdueTime?.getAttribute("data-line")).toBe("7");
  });

  it("uses title-first in-day rows with time and tags in secondary metadata", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({
          title: "Fridans folkeswing Lysholmbygget",
          date: new Date(2026, 4, 13, 18, 30),
          startTime: "18:30",
          tags: ["musikk", "sosialt"],
        }),
        makeItem({
          title: "Gå i toget med folkeswing",
          date: new Date(2026, 4, 17, 12, 0),
          startTime: "12:00",
          endTime: "13:00",
          tags: ["musikk", "sosialt"],
        }),
        makeItem({
          title: "Nasjonaldagen",
          date: new Date(2026, 4, 17),
          category: "all-day",
          tags: ["helligdag"],
        }),
        makeItem({
          title: "Levér eksamen i arrkomp",
          date: new Date(2026, 4, 17),
          category: "deadline",
          tags: ["studie"],
          entry: makeEntry({ title: "Levér eksamen i arrkomp", todo: "TODO", tags: ["studie"], sourceLineNumber: 17 }),
        }),
        makeItem({
          title: "Betal restskatten",
          date: new Date(2026, 4, 31),
          category: "deadline",
          tags: ["økonomi"],
          entry: makeEntry({ title: "Betal restskatten", todo: "TODO", tags: ["økonomi"], sourceLineNumber: 18 }),
        }),
        makeItem({
          title: "Summér forrige måneds dagligvarer",
          date: new Date(2026, 5, 1),
          category: "scheduled",
          tags: ["økonomi"],
          entry: makeEntry({ title: "Summér forrige måneds dagligvarer", todo: "TODO", tags: ["økonomi"], sourceLineNumber: 19 }),
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 4, 17, 9, 0));

    const rows = Array.from(container.querySelectorAll<HTMLElement>(".allday-item, .timed-item, .scheduled-item, .day-deadline-item"));
    expect(rows).toHaveLength(6);
    expect(rows.every(row => row.querySelector(":scope > .item-lead") === null)).toBe(true);
    expect(rows.every(row => row.firstElementChild?.classList.contains("item-title") || row.firstElementChild?.classList.contains("item-title-stack"))).toBe(true);
    expect(container.querySelector(".timed-item .item-time")).toBeNull();
    const timedMetadata = Array.from(container.querySelectorAll<HTMLElement>(".timed-item .item-metadata"));
    expect(timedMetadata.map(meta => meta.textContent)).toEqual([
      "18:30·#musikk#sosialt",
      "12:00–13:00·#musikk#sosialt",
    ]);
    expect(container.querySelector(".allday-item .item-all-day-marker")).toBeNull();
    expect(container.querySelector(".allday-item .item-metadata")?.textContent).toBe("all day·#helligdag");
    const deadlineRows = Array.from(container.querySelectorAll<HTMLElement>(".day-deadline-item"));
    expect(deadlineRows.map(row => row.querySelector(".item-metadata")?.textContent)).toEqual(["deadline·#studie", "deadline·#økonomi"]);
    expect(deadlineRows.every(row => row.querySelector(".item-metadata .item-state-text") !== null)).toBe(true);
    expect(deadlineRows.every(row => row.querySelector(".item-metadata .item-state-mark") === null)).toBe(true);
    expect(deadlineRows.every(row => row.querySelector(".item-metadata .item-meta-tags") !== null)).toBe(true);
    expect(container.querySelector(".scheduled-item .item-metadata .item-state-text")).not.toBeNull();
    expect(container.querySelector(".scheduled-item .item-metadata")?.textContent).toBe("scheduled·#økonomi");
  });

  it("exposes list keys and row checkbox indexes so toggles can route source mutations", () => {
    const container = document.createElement("div");
    const entry = makeEntry({
      title: "Errands",
      todo: "TODO",
      checkboxItems: [
        { text: "Milk", checked: true },
        { text: "Bread", checked: false },
      ],
      sourceLineNumber: 17,
    });
    const week = makeWeek([
      [makeItem({
        entry,
        date: new Date(2026, 3, 20),
        category: "scheduled",
        sourceTimestamp: makeTimestamp("2026-04-20"),
      })],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 10, 0));

    const list = container.querySelector<HTMLElement>(".days-card .checkbox-list-items");
    expect(list).not.toBeNull();
    expect(list!.dataset.line).toBe("17");

    const labels = Array.from(container.querySelectorAll<HTMLElement>(".days-card .checkbox-label"));
    expect(labels.map((el) => el.textContent)).toEqual(["Milk", "Bread"]);
    expect(labels.every((el) => el.dataset.action === undefined)).toBe(true);

    const rows = Array.from(container.querySelectorAll<HTMLElement>(".days-card .checkbox-item"));
    expect(rows.map((el) => el.dataset.action)).toEqual(["toggle-checkbox", "toggle-checkbox"]);
    expect(rows.map((el) => el.dataset.checkboxIndex)).toEqual(["0", "1"]);
    expect(rows.every((el) => el.dataset.line === "17")).toBe(true);
  });

  it("hides empty day blocks when requested", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [makeItem({ title: "Today event", date: new Date(2026, 3, 20, 14, 0), startTime: "14:00" })],
      [],
      [],
      [makeItem({ title: "Thursday event", date: new Date(2026, 3, 23, 9, 0), startTime: "09:00" })],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 12, 30), {
      hideEmptyDays: true,
    });

    const days = Array.from(container.querySelectorAll<HTMLElement>(".day-block"));
    expect(days).toHaveLength(2);
    expect(days.map(day => day.querySelector(".date-label")?.textContent)).toEqual([
      "Today · 20 April",
      "Thursday 23 April",
    ]);
    const toggle = container.querySelector<HTMLButtonElement>(".hide-empty-days-toggle");
    expect(toggle?.textContent).toBe("Show empty days");
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    expect(toggle?.classList.contains("is-on")).toBe(true);
  });

  it("renders Norwegian date labels with an ordinal period", () => {
    setLocale("nb");
    const container = document.createElement("div");
    const week = makeWeek([
      [makeItem({ title: "Søndag", date: new Date(2026, 4, 10, 14, 0), startTime: "14:00" })],
      [],
      [],
      [],
      [],
      [],
      [],
    ], new Date(2026, 4, 10));

    renderAgenda(container, week, [], [], [], new Date(2026, 4, 10, 12, 30));

    expect(container.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("10.–16. mai");
    expect(container.querySelector<HTMLElement>(".date-label")?.textContent).toBe("I dag · 10. mai");
    expect(container.querySelector<HTMLElement>(".date-label")?.getAttribute("aria-label")).toBe("Legg til hendelse søndag 10. mai");

    renderAgenda(container, makeWeek([[], [makeItem({ title: "Mandag", date: new Date(2026, 4, 11) })]], new Date(2026, 4, 10)), [], [], [], new Date(2026, 4, 10, 12, 30));
    expect(container.querySelectorAll<HTMLElement>(".date-label")[1]?.textContent).toBe("I morgen · 11. mai");
  });

  it("shows the new year on the first visible January heading", () => {
    setLocale("nb");
    const container = document.createElement("div");
    const today = new Date(2026, 11, 28, 18);
    const week = makeWeek([[], [], [], [], [], [makeItem({ date: new Date(2027, 0, 2) })]], today);
    const labels = () => [...container.querySelectorAll(".days-card .date-label")].map(label => label.textContent);
    renderAgenda(container, week, [], [], [], today);
    expect(labels()).toEqual([
      "I dag · 28. desember", "I morgen · 29. desember", "onsdag 30. desember", "torsdag 31. desember",
      "fredag 1. januar 2027", "lørdag 2. januar", "søndag 3. januar",
    ]);
    renderAgenda(container, week, [], [], [], today, { hideEmptyDays: true });
    expect(labels()).toEqual(["I dag · 28. desember", "lørdag 2. januar 2027"]);
  });

  it("renders separate Norwegian sections for undated tasks, waiting, and someday", () => {
    setLocale("nb");
    const container = document.createElement("div");
    const undated: UndatedTaskItem[] = [
      { section: "tasks", entry: makeEntry({ todo: "TODO", title: "Ring veterinæren" }) },
      { section: "waiting", entry: makeEntry({ todo: "WAITING", title: "Svar fra kommunen" }) },
      { section: "someday", entry: makeEntry({ todo: "MAYBE", title: "Les Shakespeare" }) },
    ];

    renderAgenda(container, makeWeek([]), [], [], undated, new Date(2026, 3, 20, 8, 30));

    const headings = [...container.querySelectorAll(".undated-section .date-label")];
    expect(headings.map(heading => heading.textContent)).toEqual(["Når jeg har tid", "Venter · 1", "Muligheter"]);
    expect(container.querySelector(".waiting-section .item-title-text")?.textContent).toBe("Svar fra kommunen");
    expect(container.querySelector(".someday-section .item-title-text")?.textContent).toBe("Les Shakespeare");
  });

  it.each([
    ["en", "MAYBE", "someday", "Someday/Maybe"],
    ["nb", "MAYBE", "someday", "Mulighet"],
    ["en", "TODO", "tasks", "Todo"],
    ["nb", "TODO", "tasks", "Oppgave"],
    ["en", "WAITING", "waiting", "Waiting"],
    ["nb", "WAITING", "waiting", "Venter"],
  ] as const)("localizes status marks in %s for %s", (locale, todo, section, label) => {
    setLocale(locale);
    const container = document.createElement("div");
    const entry = makeEntry({ todo, title: "Travel" });
    renderAgenda(container, makeWeek([]), [], [], [{ section, entry }], new Date(2026, 3, 20));
    const mark = container.querySelector<HTMLElement>(`.${section}-section .item-state`)!;
    expect(mark.textContent).toBe(label);
    expect(mark.title).toBe(label);
    expect(mark.getAttribute("aria-description")).toBe(label);
    expect(mark.dataset.state).toBe(todo);
  });

  it("remembers all undated section folds independently in a fresh agenda", () => {
    setLocale("nb");
    let container = document.createElement("div");
    const items: UndatedTaskItem[] = [
      { section: "tasks", entry: makeEntry({ todo: "TODO", title: "TODO" }) },
      { section: "waiting", entry: makeEntry({ todo: "WAITING", title: "WAITING" }) },
      { section: "someday", entry: makeEntry({ todo: "MAYBE", title: "MAYBE" }) },
    ];
    const draw = () => renderAgenda(container, makeWeek([]), [], [], items, new Date());
    const heading = (kind: string) => container.querySelector<HTMLButtonElement>(`.${kind}-section button.day-header`)!;
    draw();
    expect(heading("tasks").getAttribute("aria-expanded")).toBe("true");
    heading("tasks").click();
    heading("waiting").click();
    container = document.createElement("div");
    draw();
    expect(heading("tasks").getAttribute("aria-expanded")).toBe("false");
    expect(heading("waiting").getAttribute("aria-expanded")).toBe("false");
    expect(heading("someday").getAttribute("aria-expanded")).toBe("true");
    heading("someday").click();
    heading("waiting").click();
    container = document.createElement("div");
    draw();
    expect(heading("tasks").getAttribute("aria-expanded")).toBe("false");
    expect(heading("waiting").getAttribute("aria-expanded")).toBe("true");
    expect(heading("someday").getAttribute("aria-expanded")).toBe("false");
    expect(heading("tasks").textContent).toBe("Når jeg har tid");
    expect(heading("waiting").textContent).toBe("Venter · 1");
    expect(heading("someday").textContent).toBe("Muligheter");
  });

  it("hides completed and skipped items when requested", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({ title: "Open task", date: new Date(2026, 3, 20, 9, 0), startTime: "09:00", entry: makeEntry({ title: "Open task", todo: "TODO" }) }),
        makeItem({ title: "Finished", date: new Date(2026, 3, 20, 10, 0), startTime: "10:00", entry: makeEntry({ title: "Finished", todo: "DONE" }) }),
        makeItem({ title: "Dropped", date: new Date(2026, 3, 20, 10, 0), startTime: "10:00", entry: makeEntry({ title: "Dropped", todo: "CANCELLED" }) }),
        makeItem({ title: "Skipped", date: new Date(2026, 3, 20, 11, 0), startTime: "11:00", skipped: true }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);
    const undated: UndatedTaskItem[] = [
      { section: "tasks", entry: makeEntry({ title: "Pending idea", todo: "TODO", sourceLineNumber: 30 }) },
      { section: "done", entry: makeEntry({ title: "Done idea", todo: "DONE", sourceLineNumber: 31 }) },
      { section: "cancelled", entry: makeEntry({ title: "Dropped idea", todo: "CANCELLED", sourceLineNumber: 32 }) },
    ];

    renderAgenda(container, week, [], [], undated, new Date(2026, 3, 20, 8, 30), {
      hideCompletedAndSkipped: true,
    });

    const titles = Array.from(container.querySelectorAll<HTMLElement>(".days-card .item-title")).map((el) => el.textContent);
    expect(titles).toEqual(["Open task", "Finished"]);
    const concert = container.querySelectorAll(".days-card .item-title")[1];
    expect(concert.closest(".item-done")).toBeNull();
    expect(concert.closest(".timed-item")?.querySelector(".item-state")).toBeNull();

    const somedayTitles = Array.from(container.querySelectorAll<HTMLElement>(".tasks-section .item-title")).map((el) => el.textContent);
    expect(somedayTitles).toEqual(["Pending idea"]);
    expect(container.querySelector(".done-section, .cancelled-section")).toBeNull();

    const toggle = container.querySelector<HTMLButtonElement>(".hide-completed-toggle");
    expect(toggle?.textContent).toBe("Show completed & skipped");
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    expect(toggle?.classList.contains("is-on")).toBe(true);

    renderAgenda(container, week, [], [], undated, new Date(2026, 3, 20), {
      hideCompletedAndSkipped: true,
      activeTaskState: "CANCELLED",
    });
    expect(Array.from(container.querySelectorAll(".item-done .item-title"), el => el.textContent))
      .toEqual(["Dropped", "Dropped idea"]);
    expect(container.querySelector(".item-meta-state")?.textContent).toContain("cancelled");
    expect(container.querySelector(".undated-item")?.textContent).toContain("cancelled");
  });

  it("deduplicates only the upcoming deadline appearance when overview shows it", () => {
    const container = document.createElement("div");
    const entry = makeEntry({ title: "Prepare application", todo: "TODO", sourceLineNumber: 42 });
    const scheduledTimestamp = makeTimestamp("2026-04-20");
    const deadlineTimestamp = makeTimestamp("2026-04-22");
    const week = makeWeek([
      [
        makeItem({
          entry,
          date: new Date(2026, 3, 20),
          category: "scheduled",
          sourceTimestamp: scheduledTimestamp,
        }),
      ],
      [],
      [
        makeItem({
          entry,
          date: new Date(2026, 3, 22),
          category: "deadline",
          sourceTimestamp: deadlineTimestamp,
        }),
      ],
      [],
      [],
      [],
      [],
    ]);
    const deadlines: DeadlineItem[] = [
      makeDeadlineItem({
        entry,
        dueDate: new Date(2026, 3, 22),
        daysUntil: 2,
        sourceTimestamp: deadlineTimestamp,
      }),
    ];

    renderAgenda(container, week, deadlines, [], [], new Date(2026, 3, 20, 9, 0));

    expect(container.querySelectorAll(".temporal-gravity-section .deadline-item")).toHaveLength(1);
    expect(container.querySelectorAll(".days-card .scheduled-item")).toHaveLength(1);
    expect(container.querySelectorAll(".days-card .day-deadline-item")).toHaveLength(0);
    expect(container.querySelector(".days-card .scheduled-item .item-title")?.textContent).toBe("Prepare application");
  });

  it("keeps upcoming deadline appearances in the calendar when overview deadlines are hidden", () => {
    const container = document.createElement("div");
    const entry = makeEntry({ title: "Renew license", todo: "TODO", sourceLineNumber: 43 });
    const deadlineTimestamp = makeTimestamp("2026-04-22");
    const week = makeWeek([
      [],
      [],
      [
        makeItem({
          entry,
          date: new Date(2026, 3, 22),
          category: "deadline",
          sourceTimestamp: deadlineTimestamp,
        }),
      ],
      [],
      [],
      [],
      [],
    ]);
    const deadlines: DeadlineItem[] = [
      makeDeadlineItem({
        entry,
        dueDate: new Date(2026, 3, 22),
        daysUntil: 2,
        sourceTimestamp: deadlineTimestamp,
      }),
    ];

    renderAgenda(container, week, deadlines, [], [], new Date(2026, 3, 20, 9, 0), {
      hideDeadlines: true,
    });

    expect(container.querySelectorAll(".temporal-gravity-section .deadline-item")).toHaveLength(0);
    expect(container.querySelectorAll(".days-card .day-deadline-item")).toHaveLength(1);
  });

  it("keeps overdue deadline appearances in the calendar and overdue overview", () => {
    const container = document.createElement("div");
    const entry = makeEntry({ title: "Pay invoice", todo: "TODO", sourceLineNumber: 44 });
    const deadlineTimestamp = makeTimestamp("2026-04-18");
    const week = makeWeek([
      [
        makeItem({
          entry,
          date: new Date(2026, 3, 18),
          category: "deadline",
          sourceTimestamp: deadlineTimestamp,
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ], new Date(2026, 3, 18));
    const overdue: OverdueItem[] = [{
      entry,
      dueDate: new Date(2026, 3, 18),
      daysOverdue: 2,
      kind: "deadline",
      sourceTimestamp: deadlineTimestamp,
      baseDate: null,
      instanceNote: null,
    }];

    renderAgenda(container, week, [], overdue, [], new Date(2026, 3, 20, 9, 0));

    expect(container.querySelectorAll(".temporal-gravity-section .overdue-item.is-deadline")).toHaveLength(1);
    expect(container.querySelectorAll(".days-card .day-deadline-item")).toHaveLength(1);
  });

  it("hides agenda tag labels when requested", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [makeItem({ title: "Tagged event", date: new Date(2026, 3, 20, 14, 0), startTime: "14:00", tags: ["work"] })],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 12, 30), {
      activeTagFilters: ["work"],
      hideTags: true,
    });

    expect(container.querySelector(".timed-item .tag[data-tag='work']")).toBeNull();
    expect(container.querySelector(".active-tag-filters")).toBeNull();

    const toggle = container.querySelector<HTMLButtonElement>(".hide-tags-toggle");
    expect(toggle?.textContent).toBe("Show tags");
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    expect(toggle?.classList.contains("is-on")).toBe(true);
  });

  it("keeps an empty today available for capture only within the displayed range", () => {
    const container = document.createElement("div");

    renderAgenda(container, makeWeek([]), [], [], [], new Date(2026, 3, 20, 12, 30), {
      hideEmptyDays: true,
    });

    expect(container.querySelectorAll(".day-block")).toHaveLength(1);
    expect(container.querySelector(".is-today [data-action='add-on-date']")?.getAttribute("data-date")).toBe("2026-04-20");

    renderAgenda(container, makeWeek([]), [], [], [], new Date(2026, 3, 27), { hideEmptyDays: true });
    expect(container.querySelector(".days-card")).toBeNull();
    expect(container.querySelector(".day-block")).toBeNull();
  });

  it("renders override chips, notes, checkboxes, and edit metadata", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({
          title: "Yoga",
          date: new Date(2026, 3, 20, 18, 0),
          startTime: "18:00",
          endTime: "19:00",
          priority: "B",
          tags: ["music"],
          baseDate: "2026-04-19",
          override: { kind: "reschedule", detail: "from 2026-04-19 17:00-18:00" },
          instanceNote: "Bring water",
          checkboxItems: [
            { text: "Shoes", checked: true },
            { text: "Bottle", checked: false },
          ],
          sourceLineNumber: 42,
        }),
        makeItem({
          title: "Stretch",
          date: new Date(2026, 3, 20, 19, 30),
          startTime: "19:30",
          sourceLineNumber: 43,
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 9, 0));

    const title = container.querySelector(".item-title");
    expect(title?.getAttribute("data-action")).toBe("edit");
    expect(title?.getAttribute("data-line")).toBe("42");
    expect(title?.getAttribute("data-base-date")).toBe("2026-04-19");
    expect(title?.textContent).toContain("Yoga");

    const chip = container.querySelector(".item-override-chip") as HTMLElement | null;
    expect(chip?.textContent).toBe("→ Moved");
    expect(chip?.title).toBe("from 2026-04-19 17:00-18:00");
    const note = container.querySelector(".item-instance-note") as HTMLElement | null;
    expect(note?.textContent).toBe("Bring water");
    expect(note?.closest(".item-title-stack")).not.toBeNull();

    const checkboxes = Array.from(container.querySelectorAll(".checkbox-item"));
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0].classList.contains("checkbox-checked")).toBe(true);
    expect(checkboxes[0].getAttribute("data-action")).toBe("toggle-checkbox");
    expect(checkboxes[0].querySelector(".checkbox-label")?.getAttribute("data-action")).toBeNull();
    expect(container.querySelector(".timed-section .checkbox-list")).not.toBeNull();
    expect(container.querySelector(".tag")?.textContent).toContain("music");
    const timedRows = container.querySelectorAll<HTMLElement>(".timed-item");
    expect(timedRows[0]?.querySelector(".item-title .item-priority")?.textContent).toBe("!!");
    expect(timedRows[1]?.querySelector(".item-title .item-priority")).toBeNull();
  });

  it("renders skipped occurrences with marker and skipped class", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({
          title: "Yoga",
          date: new Date(2026, 3, 20, 18, 0),
          startTime: "18:00",
          baseDate: "2026-04-20",
          skipped: true,
          override: { kind: "cancelled", detail: "Skipped occurrence" },
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 9, 0));

    const row = container.querySelector(".timed-item") as HTMLElement | null;
    expect(row).not.toBeNull();
    expect(row?.classList.contains("item-skipped")).toBe(true);

    const mark = container.querySelector(".item-skipped-mark") as HTMLElement | null;
    expect(mark?.textContent).toBe("•");
    expect(mark?.title).toBe("Skipped occurrence");
  });

  it("renders occurrence notes for all-day items", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({
          title: "Holiday",
          date: new Date(2026, 3, 20),
          category: "all-day",
          instanceNote: "Pack sunscreen",
        }),
        makeItem({
          title: "Review",
          date: new Date(2026, 3, 20),
          category: "all-day",
          entry: makeEntry({ title: "Review", todo: "TODO" }),
          instanceNote: "Use printed notes",
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 9, 0));

    const notes = Array.from(container.querySelectorAll<HTMLElement>(".allday-section .item-instance-note"));
    expect(notes).toHaveLength(2);
    expect(notes.map(note => note.textContent)).toEqual(["Pack sunscreen", "Use printed notes"]);
    expect(notes.every(note => note.closest(".item-title-stack") !== null)).toBe(true);
  });

  it("renders in-calendar deadlines with a clickable todo badge before the title", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({
          title: "Due today",
          date: new Date(2026, 3, 20, 16, 0),
          startTime: "16:00",
          category: "deadline",
          entry: makeEntry({ title: "Due today", todo: "TODO", sourceLineNumber: 42 }),
          sourceLineNumber: 42,
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 9, 0));

    const row = container.querySelector(".day-deadline-item") as HTMLElement | null;
    expect(row).not.toBeNull();
    const state = row?.querySelector(".item-state") as HTMLElement | null;
    const title = row?.querySelector(".item-title") as HTMLElement | null;
    expect(state?.textContent).toBe("deadline 16:00");
    expect(state?.getAttribute("data-action")).toBe("toggle-done");
    expect(state?.getAttribute("data-line")).toBe("42");
    expect(row?.querySelector(".item-kind")).toBeNull();
    expect(title?.textContent).toContain("Due today");
    expect(state?.closest(".item-metadata")).not.toBeNull();
    expect(state?.classList.contains("item-state-text")).toBe(true);
    expect(state?.querySelector(".item-state-mark")).toBeNull();
    expect(row?.querySelector(".item-title-stack > .item-metadata")?.textContent).toBe("deadline 16:00");
  });

  it("renders todo badges as compact status marks with done items filled", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({
          title: "Open",
          date: new Date(2026, 3, 20, 9, 0),
          entry: makeEntry({
            title: "Open",
            todo: "TODO",
            sourceLineNumber: 41,
            checkboxItems: [{ text: "Subtask", checked: false }],
          }),
          sourceLineNumber: 41,
        }),
        makeItem({
          title: "Finished",
          category: "scheduled",
          date: new Date(2026, 3, 20, 10, 0),
          entry: makeEntry({ title: "Finished", todo: "DONE", sourceLineNumber: 42 }),
          sourceLineNumber: 42,
        }),
        makeItem({
          title: "Due",
          date: new Date(2026, 3, 20, 11, 0),
          category: "deadline",
          entry: makeEntry({ title: "Due", todo: "TODO", sourceLineNumber: 43 }),
          sourceLineNumber: 43,
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    const deadlines: DeadlineItem[] = [{
      entry: makeEntry({ title: "Upcoming", todo: "TODO", sourceLineNumber: 44 }),
      dueDate: new Date(2026, 3, 21),
      daysUntil: 1,
      startTime: null,
      endTime: null,
      sourceTimestamp: makeTimestamp("2026-04-21"),
      baseDate: null,
      instanceNote: null,
    }];

    const undated: UndatedTaskItem[] = [{
      section: "tasks",
      entry: makeEntry({ title: "Later", todo: "TODO", sourceLineNumber: 45 }),
    }];

    renderAgenda(container, week, deadlines, [], undated, new Date(2026, 3, 20, 8, 0));

    const states = Array.from(container.querySelectorAll<HTMLElement>(".item-state"));
    expect(states.map(state => state.textContent)).toEqual(["todo", "done", "deadline", "Todo"]);
    expect(states.map(state => state.dataset.state)).toEqual(["TODO", "DONE", "TODO", "TODO"]);
    const metadataStates = states.filter(state => state.classList.contains("item-state-text"));
    const markStates = states.filter(state => !state.classList.contains("item-state-text"));
    expect(metadataStates.every(state => state.querySelector(".item-state-mark") === null)).toBe(true);
    expect(markStates.every(state => state.querySelector(".item-state-mark") !== null)).toBe(true);
    expect(metadataStates.map(state => state.textContent)).toEqual(["todo", "done", "deadline"]);
    expect(states[1]?.closest(".item-done")).not.toBeNull();
    expect(container.querySelector<HTMLElement>(".item-title-stack > .checkbox-list")).not.toBeNull();
  });

  it("marks scheduled todo rows with priority as stateful", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [
        makeItem({
          title: "Pay bills",
          date: new Date(2026, 3, 20),
          category: "scheduled",
          entry: makeEntry({ title: "Pay bills", todo: "TODO", priority: "C", sourceLineNumber: 42 }),
          sourceLineNumber: 42,
        }),
      ],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 9, 0));

    const row = container.querySelector(".scheduled-item") as HTMLElement | null;
    expect(row).not.toBeNull();
    expect(row?.classList.contains("has-state")).toBe(true);
    expect(row?.querySelector(".item-state")?.textContent).toBe("scheduled");
    expect(row?.querySelector(".item-title .item-priority")?.textContent).toBe("!");
    expect(row?.querySelector(".item-title")?.textContent).toContain("Pay bills");
  });

  it("marks active filters on visible filter controls without rendering a header summary", () => {
    const container = document.createElement("div");
    const week = makeWeek([
      [makeItem({ title: "Tagged", date: new Date(2026, 3, 20, 9, 0), startTime: "09:00", tags: ["work"], priority: "B" })],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 8, 0), {
      activeTagFilters: ["work"],
      activePriorityFilter: "B",
      monthAhead: true,
    });

    const filterRow = container.querySelector(".active-tag-filters");
    expect(filterRow).toBeNull();
    expect(container.querySelector(".tag[data-tag='work']")?.classList.contains("is-selected")).toBe(true);
    expect(container.querySelector(".tag[data-tag='work']")?.textContent).toBe("#work");
    expect(container.querySelector(".item-priority[data-priority='B']")?.classList.contains("is-selected")).toBe(true);
    expect(container.querySelector(".item-priority[data-priority='B']")?.textContent).toBe("!!");
    expect(container.querySelector(".agenda-settings-menu .agenda-settings-summary")?.textContent).toBe("Settings");
    expect(container.querySelector(".agenda-settings-menu .month-ahead-toggle")?.textContent).toBe("Show fewer days");
    expect(container.querySelector(".agenda-settings-menu .month-ahead-toggle")?.classList.contains("is-on")).toBe(true);
    expect(container.querySelector(".agenda-settings-menu .notification-toggle.is-labeled")?.textContent).toBe("Enable notifications");
  });

  it.each(SUPPORTED_LOCALES)("accepts the quick capture examples in %s", locale => {
    setLocale(locale);
    const task = parseQuickCapture(t("helpTaskExample"));
    expect(task?.text).toMatch(/^\* /);
    expect(task?.text).toContain("SCHEDULED:");
    expect(task?.text).toContain("DEADLINE:");
    const event = parseQuickCapture(t("helpEventExample"));
    expect(event?.text).toMatch(/^\* /);
    expect(event?.text).toContain("12:00");
    expect(parseQuickCapture(t("helpWaitingExample"))?.text).toContain(":WAITING_FOR:");
  });

  it("opens localized shortcut and quick capture help from settings", () => {
    setLocale("nb");
    const container = document.createElement("div");
    document.body.append(container);
    renderAgenda(container, makeWeek([[], [], [], [], [], [], []]), [], [], [], new Date());
    const menu = container.querySelector("details.agenda-settings-menu") as HTMLDetailsElement;
    menu.open = true;
    const help = menu.querySelector<HTMLButtonElement>(".help-button")!;
    expect(help.textContent).toBe("Hjelp");
    help.click();
    expect(menu.open).toBe(false);
    const dialog = document.querySelector<HTMLDialogElement>(".agenda-help")!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("Hurtigtaster");
    expect(dialog.textContent).toContain("Hurtigregistrering");
    const idea = [...dialog.querySelectorAll("dt")].find(term => term.textContent === "SOMEDAY/MAYBE: / :m / SOMEDAY: / MAYBE:");
    expect(idea?.nextElementSibling?.textContent).toBe("Mulighet");
    expect(dialog.textContent).toContain('Svar :w Oslo kommune');
    expect(dialog.textContent).toContain("Lunsj :a +1 12:00");
    dialog.querySelector("button")!.click();
    expect(dialog.open).toBe(false);
  });

  it("labels the month-ahead toggle as more days when inactive", () => {
    const container = document.createElement("div");
    const week = makeWeek([[], [], [], [], [], [], []]);

    renderAgenda(container, week, [], [], [], new Date(2026, 3, 20, 8, 0));

    const toggle = container.querySelector(".agenda-settings-menu .month-ahead-toggle");
    expect(toggle?.textContent).toBe("Show more days");
    expect(toggle?.classList.contains("is-on")).toBe(false);
  });
});

describe("UI toggles", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    notificationsState.enabled = false;
    notificationFns.clearScheduled.mockClear();
    notificationFns.requestPermission.mockClear();
    notificationFns.setNotificationsEnabled.mockClear();
  });

  it("notification toggle enables notifications, then disables and clears timers", async () => {
    const wrapper = document.createElement("div");
    const events: string[] = [];
    wrapper.addEventListener("notification-toggled", () => events.push("toggled"));

    const toggle = createNotificationToggle();
    wrapper.appendChild(toggle);

    await toggle.click();
    expect(notificationFns.requestPermission).toHaveBeenCalledTimes(1);
    expect(notificationFns.setNotificationsEnabled).toHaveBeenCalledWith(true);
    expect(toggle.classList.contains("is-on")).toBe(true);
    expect(events).toEqual(["toggled"]);

    toggle.click();
    expect(notificationFns.clearScheduled).toHaveBeenCalledTimes(1);
    expect(notificationFns.setNotificationsEnabled).toHaveBeenCalledWith(false);
    expect(toggle.classList.contains("is-on")).toBe(false);
    expect(events).toEqual(["toggled", "toggled"]);
  });

  it("labeled notification toggle shows on/off text", async () => {
    const toggle = createNotificationToggle({ label: true });
    expect(toggle.textContent).toBe("Enable notifications");

    await toggle.click();
    expect(toggle.textContent).toBe("Disable notifications");
  });
});

function makeWeek(days: AgendaItem[][], startDate = new Date(2026, 3, 20)): AgendaWeek {
  const start = startDate;
  const makeDay = (index: number) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return { date, items: days[index] ?? [] };
  };

  return [
    makeDay(0),
    makeDay(1),
    makeDay(2),
    makeDay(3),
    makeDay(4),
    makeDay(5),
    makeDay(6),
  ];
}

function makeItem(overrides: Partial<AgendaItem> & {
  title?: string;
  date: Date;
  entry?: AgendaItem["entry"];
  priority?: AgendaItem["entry"]["priority"];
  tags?: string[];
  sourceLineNumber?: number;
  checkboxItems?: { text: string; checked: boolean }[];
}): AgendaItem {
  const entry = overrides.entry ?? makeEntry({
    title: overrides.title ?? "Item",
    priority: overrides.priority ?? null,
    tags: overrides.tags ?? [],
    sourceLineNumber: overrides.sourceLineNumber ?? 1,
    checkboxItems: overrides.checkboxItems ?? [],
  });

  return {
    entry,
    date: overrides.date,
    startTime: overrides.startTime ?? null,
    endTime: overrides.endTime ?? null,
    category: overrides.category ?? "timed",
    sourceTimestamp: overrides.sourceTimestamp ?? makeTimestamp(formatDate(overrides.date)),
    baseDate: overrides.baseDate ?? null,
    baseStartMinutes: overrides.baseStartMinutes ?? null,
    instanceNote: overrides.instanceNote ?? null,
    override: overrides.override ?? null,
    skipped: overrides.skipped ?? false,
  };
}

function makeDeadlineItem(overrides: Partial<DeadlineItem> & {
  entry: DeadlineItem["entry"];
  dueDate: Date;
  sourceTimestamp: DeadlineItem["sourceTimestamp"];
}): DeadlineItem {
  return {
    entry: overrides.entry,
    dueDate: overrides.dueDate,
    daysUntil: overrides.daysUntil ?? 0,
    startTime: overrides.startTime ?? overrides.sourceTimestamp.startTime,
    endTime: overrides.endTime ?? overrides.sourceTimestamp.endTime,
    sourceTimestamp: overrides.sourceTimestamp,
    baseDate: overrides.baseDate ?? null,
    instanceNote: overrides.instanceNote ?? null,
  };
}

function makeEntry(overrides: Partial<AgendaItem["entry"]> & { title: string; tags?: string[] }) {
  const {
    title,
    tags,
    checkboxItems,
    body,
    sourceLineNumber,
    seriesUntil,
    ...rest
  } = overrides;

  return {
    isProject: false,
    level: 2,
    todo: null,
    priority: null,
    title,
    localTags: tags ?? [],
    effectiveTags: tags ?? [],
    planning: [],
    timestamps: [],
    checkboxItems: checkboxItems ?? [],
    body: body ?? "",
    sourceLineNumber: sourceLineNumber ?? 1,
    sourceFile: "",
    exceptions: new Map(),
    seriesUntil: seriesUntil ?? null,
    ...rest,
  };
}

function makeTimestamp(date: string) {
  return {
    date,
    endDate: null,
    startTime: null,
    endTime: null,
    repeater: null,
    raw: `<${date}>`,
  };
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
