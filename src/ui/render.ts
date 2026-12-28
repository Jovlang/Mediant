import { earliestLabel } from "./earliest.ts";
import { projectPlans } from "../agenda/projects.ts";
import { withDescription } from "./description.ts";
import { views } from "./navigation.ts";
import { groupTasks, waitingName } from "../agenda/taskGroups.ts";
import { formatHHMM } from "../org/timestamp.ts";
import { visibleTitle } from "../org/title.ts";
/**
 * DOM rendering: AgendaDay[] + DeadlineItem[] → HTML.
 *
 * Reads from the agenda data model, writes to the DOM.
 * No parsing or date logic here — that belongs to earlier stages.
 */

import { isClosedAppearance } from "../agenda/model.ts";
import type { AgendaDay, AgendaItem, DeadlineItem, EarliestItem, OverdueItem, ProjectIndex, UndatedTaskItem } from "../agenda/model.ts";
import { isClosedTask, TASK_STATES } from "../org/model.ts";
import type { OrgEntry, TaskState } from "../org/model.ts";
import { PushError, pushStep, pushConfigured, pushEnabled, sendTestPush, setPushEnabled } from "./push.ts";
import { notificationsEnabled, setNotificationsEnabled, requestPermission, clearScheduled } from "./notifications.ts";
import { MONTH_ABBREVS, formatAgendaDay, formatDayMonth, formatDayNumber } from "../dateLabels.ts";
import { withYears, t, taskStateLabel, type Locale, getLocale, setLocale, SUPPORTED_LOCALES } from "../i18n.ts";

export type PriorityFilter = OrgEntry["priority"] | "any";

export interface RenderAgendaOptions {
  readonly projects?: ProjectIndex;
  readonly earliestToday?: readonly EarliestItem[];
  readonly projectLink?: (entry: OrgEntry, title: HTMLElement) => HTMLElement | undefined;
  readonly expandedChecklists?: Set<string>;
  readonly foldedSomedayTags?: Set<string>;
  readonly unclosedLocations?: readonly string[];
  readonly activeTaskState?: TaskState | null;
  readonly groupByWaiting?: boolean;
  readonly groupSomedayByTag?: boolean;
  readonly activeTagFilters?: readonly string[];
  readonly activePriorityFilter?: PriorityFilter;
  readonly hideTags?: boolean;
  readonly hideEmptyDays?: boolean;
  readonly showTimeGrid?: boolean;
  readonly hideCompletedAndSkipped?: boolean;
  readonly monthAhead?: boolean;
  readonly hideDeadlines?: boolean;
}

interface ToggleButtonOptions {
  readonly label?: boolean;
}

let updatingPush = false;

export function createNotificationToggle(options: ToggleButtonOptions = {}): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = options.label ? "notification-toggle is-labeled" : "notification-toggle";
  const bellOutline = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;
  const bellFilled = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;
  const update = () => {
    const on = pushConfigured() ? pushEnabled() : notificationsEnabled();
    btn.disabled = updatingPush;
    const nextNotificationLabel = updatingPush ? t("pushPending") : on ? t("disableNotifications") : t("enableNotifications");
    if (options.label) {
      btn.textContent = nextNotificationLabel;
    } else {
      btn.innerHTML = on ? bellFilled : bellOutline;
    }
    btn.setAttribute("aria-label", options.label ? nextNotificationLabel : t("toggleNotifications"));
    btn.classList.toggle("is-on", on);
  };
  btn.setAttribute("aria-live", "polite");
  update();
  btn.addEventListener("click", async () => {
    if (pushConfigured()) {
      updatingPush = true;
      update();
      try {
        const enable = !pushEnabled();
        if (enable && !await pushStep("Notification.requestPermission", requestPermission)) {
          window.alert(t("pushPermission"));
          return;
        }
        await setPushEnabled(enable);
      } catch (error) {
        const detail = error instanceof PushError ? "\n" + error.message : "";
        window.alert(t("pushError") + detail);
      } finally {
        updatingPush = false;
        update();
        document.dispatchEvent(new CustomEvent("notification-toggled"));
      }
      return;
    } else if (notificationsEnabled()) {
      setNotificationsEnabled(false);
      clearScheduled();
    } else {
      const granted = await requestPermission();
      if (!granted) { window.alert(t("pushPermission")); return; }
      setNotificationsEnabled(true);
    }
    update();
    btn.dispatchEvent(new CustomEvent("notification-toggled", { bubbles: true }));
  });
  return btn;
}

// ── Public API ───────────────────────────────────────────────────────

export function renderAgenda(
  container: HTMLElement,
  week: readonly AgendaDay[],
  deadlines: DeadlineItem[],
  overdue: OverdueItem[],
  undated: UndatedTaskItem[],
  today: Date,
  options: RenderAgendaOptions = {},
): void {
  if (!week.length) {
    container.replaceChildren();
    return;
  }

  // Keep the input connected across clock ticks and source updates.
  const header = container.querySelector<HTMLElement>(".agenda-header") ?? el("header", "agenda-header");
  for (const child of Array.from(container.children)) {
    if (child !== header) child.remove();
  }
  if (!header.parentElement) container.append(header);
  renderHeader(header, week[0].date, week[week.length - 1].date, options, updateResults);

  if (options.unclosedLocations?.length) {
    const warning = el("aside", "source-warning");
    warning.setAttribute("role", "status");
    warning.textContent = t("unclosedSource");
    for (const location of options.unclosedLocations) {
      const line = el("div");
      line.textContent = location;
      warning.append(line);
    }
    container.append(warning);
  }

  function updateResults() {
    container.querySelectorAll(":scope > section").forEach(section => section.remove());
    const query = header.querySelector<HTMLInputElement>("#agenda-search")?.value ?? "";
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const results = document.createDocumentFragment();
    currentRenderOptions = options;
    const counts = new Map<string, number>();
    const hasMatches = renderSections(results, week, deadlines, overdue, undated, today, options, words, counts);
    updateTagMenu(header, counts, options.activeTagFilters ?? []);
    currentRenderOptions = {};
    const status = header.querySelector<HTMLElement>(".search-status");
    const message = words.length && !hasMatches ? t("noMatches") : "";
    if (status && status.textContent !== message) status.textContent = message;
    container.append(results);
  }

  updateResults();
}

function renderSections(
  container: DocumentFragment,
  week: readonly AgendaDay[],
  deadlines: DeadlineItem[],
  overdue: OverdueItem[],
  undated: UndatedTaskItem[],
  today: Date,
  options: RenderAgendaOptions,
  words: string[],
  counts: Map<string, number>,
): boolean {
  const hideSkipped = options.hideCompletedAndSkipped ?? false;
  const hideCompleted = hideSkipped && !isClosedTask(options.activeTaskState);
  function matches({ entry, elapsedYears }: { entry: OrgEntry; elapsedYears?: number }) {
    if (options.activeTaskState && effectiveState(entry) !== options.activeTaskState) return false;
    if (!words.length) return true;
    const fields = [displayTitle(entry, elapsedYears).toLowerCase()];
    for (const tag of entry.effectiveTags) fields.push(`#${tag.toLowerCase()}`);
    let owner = options.projects?.membership(entry.sourceFile, entry.sourceLineNumber)?.owner;
    while (owner) {
      fields.push(visibleTitle(owner).toLowerCase());
      owner = options.projects?.membership(owner.sourceFile, owner.sourceLineNumber)?.owner;
    }
    return words.every(word => fields.some(field => field.includes(word)));
  }
  // Count each heading once across occurrences and sections, before applying tags.
  const seen = new Set<string>();
  function include(item: { entry: OrgEntry; elapsedYears?: number }) {
    const { entry } = item;
    const priority = options.activePriorityFilter;
    if (priority === "any" ? !entry.priority : priority && entry.priority !== priority) return false;
    if (!matches(item)) return false;
    const tags = entry.effectiveTags.length ? entry.effectiveTags : [""];
    const key = JSON.stringify([entry.sourceFile, entry.sourceLineNumber]);
    if (!seen.has(key)) {
      seen.add(key);
      for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return options.activeTagFilters?.every(tag => tags.includes(tag)) ?? true;
  }
  const visibleDeadlines = options.hideDeadlines ? [] : deadlines.filter(include);
  const visibleOverdue = overdue.filter(include);
  if (visibleOverdue.length > 0 || visibleDeadlines.length > 0) {
    container.appendChild(renderTemporalGravity(visibleOverdue, visibleDeadlines));
  }

  const daysCard = el("section", "days-card");
  const calendarWeek = removeCalendarDeadlineDuplicates(week, visibleDeadlines);
  const visibleDays = calendarWeek.map(day => ({
    date: day.date,
    earliest: isSameDate(day.date, today) ? options.earliestToday?.filter(include) : undefined,
    items: day.items.filter(item => (!hideCompleted || !isClosedAppearance(item))
      && (!hideSkipped || !item.skipped) && include(item)),
  })).filter(day => isSameDate(day.date, today) || day.items.length > 0 || day.earliest?.length
    || (!words.length && !options.hideEmptyDays));
  if (visibleDays.length > 0) {
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    let previousYear = today.getFullYear();
    for (const day of visibleDays) {
      const year = day.date.getFullYear();
      const relative = isSameDate(day.date, today) ? "today" : isSameDate(day.date, tomorrow) ? "tomorrow" : undefined;
      const heading = formatAgendaDay(day.date, year !== previousYear, relative);
      daysCard.appendChild(renderDay(day, today, heading, options.showTimeGrid, day.earliest));
      previousYear = year;
    }
    container.appendChild(daysCard);
  }

  const visibleUndated = undated.filter(item => (!hideCompleted || !isClosedTask(item.entry.todo)) && include(item));
  for (const section of ["tasks", "later", "waiting", "someday", "done", "cancelled"] as const) {
    const items = visibleUndated.filter(item => item.section === section);
    if (items.length > 0) container.appendChild(renderUndatedTaskSection(section, items, words.length > 0));
  }
  // An empty today heading anchors the calendar even when the search has no hits.
  return visibleDeadlines.length > 0 || visibleOverdue.length > 0 || visibleUndated.length > 0
    || visibleDays.some(day => day.items.length > 0 || day.earliest?.length);
}

function removeCalendarDeadlineDuplicates(
  week: readonly AgendaDay[],
  deadlines: readonly DeadlineItem[],
): readonly AgendaDay[] {
  if (deadlines.length === 0) return week;

  return week.map(day => {
    const items = day.items.filter(item => !isDeadlineShownInOverview(item, deadlines));
    return items.length === day.items.length ? day : { date: day.date, items };
  });
}

function isDeadlineShownInOverview(
  item: AgendaItem,
  deadlines: readonly DeadlineItem[],
): boolean {
  if (item.category !== "deadline") return false;

  return deadlines.some(deadline =>
    deadline.daysUntil >= 0
    && deadline.entry === item.entry
    && deadline.sourceTimestamp === item.sourceTimestamp
    && deadline.baseDate === item.baseDate
    && deadline.dueDate.getTime() === item.date.getTime()
  );
}

// ── Header ───────────────────────────────────────────────────────────

function renderHeader(
  header: HTMLElement,
  startDate: Date,
  endDate: Date,
  options: RenderAgendaOptions,
  updateResults: () => void,
): void {
  header.querySelectorAll(".agenda-nav, .agenda-nav-today, .agenda-actions").forEach(control => control.remove());

  const nav = el("nav", "agenda-nav");

  const prevBtn = el("button", "nav-arrow");
  prevBtn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7"/></svg>';
  prevBtn.setAttribute("aria-label", options.monthAhead ? t("prev30Days") : t("prev7Days"));
  prevBtn.dataset.action = "prev";

  const title = el("span", "nav-title");
  const weekDate = el("span", "nav-week-date");
  weekDate.append(...formatDateRange(startDate, endDate));
  title.append(weekDate);

  const nextBtn = el("button", "nav-arrow");
  nextBtn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>';
  nextBtn.setAttribute("aria-label", options.monthAhead ? t("next30Days") : t("next7Days"));
  nextBtn.dataset.action = "next";

  const todayBtn = el("button", "agenda-nav-today");
  todayBtn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 3v4m10-4v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/></svg>';
  todayBtn.append(t("today"));
  todayBtn.dataset.action = "today";
  todayBtn.setAttribute("aria-label", t("todayAria"));

  nav.append(prevBtn, title, nextBtn);

  const actions = el("div", "agenda-actions");

  actions.append(
    createSearchToggle(header, updateResults, t("searchAgenda")),
    renderFilterMenu(options),
    renderSettingsMenu(options),
  );
  header.prepend(nav, todayBtn, actions);

  if (!document.querySelector(".add-item-fab")) {
    const addBtn = el("button", "add-item-fab add-item-btn");
    addBtn.textContent = t("addLabel");
    addBtn.dataset.action = "add";
    document.body.appendChild(addBtn);
  }
}

export function createSearchToggle(header: HTMLElement, updateResults: () => void, label: string): HTMLButtonElement {
  const toggle = el("button", "search-toggle");
  toggle.innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>`;

  const row = header.querySelector<HTMLElement>(".agenda-search") ?? el("div", "agenda-search");
  const input = row.querySelector("input") ?? el("input");
  const clear = row.querySelector("button") ?? el("button", "search-clear");
  if (!row.parentElement) {
    input.id = "agenda-search";
    input.type = "search";
    input.autocomplete = "off";
    input.spellcheck = false;
    clear.textContent = "×";
    const status = el("div", "search-status");
    status.setAttribute("role", "status");
    row.append(input, clear, status);
  }
  input.placeholder = label;
  input.setAttribute("aria-label", input.placeholder);
  clear.setAttribute("aria-label", t("clearSearch"));

  function syncControls() {
    const open = !!row.parentElement;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.title = open ? t("closeSearch") : label;
    toggle.setAttribute("aria-label", toggle.title);
    clear.hidden = !input.value;
  }

  input.oninput = () => {
    clear.hidden = !input.value;
    updateResults();
  };
  clear.onclick = () => {
    input.value = "";
    input.focus();
    syncControls();
    updateResults();
  };
  toggle.onclick = () => {
    if (row.parentElement) {
      input.value = "";
      row.remove();
      toggle.focus();
    } else {
      header.append(row);
      input.focus();
    }
    syncControls();
    updateResults();
  };
  syncControls();
  return toggle;
}

function createTimeGridToggle({ showTimeGrid = false }: RenderAgendaOptions): HTMLButtonElement {
  const button = el("button", "time-grid-toggle");
  button.textContent = t(showTimeGrid ? "hideTimeGrid" : "showTimeGrid");
  button.dataset.action = "toggle-time-grid";
  button.setAttribute("aria-pressed", String(showTimeGrid));
  button.classList.toggle("is-on", showTimeGrid);
  return button;
}

function createHideEmptyDaysToggle(options: RenderAgendaOptions): HTMLButtonElement {
  const hideEmptyDaysBtn = el("button", "hide-empty-days-toggle");
  const label = options.hideEmptyDays ? t("showEmptyDays") : t("hideEmptyDays");
  hideEmptyDaysBtn.textContent = label;
  hideEmptyDaysBtn.dataset.action = "toggle-hide-empty-days";
  hideEmptyDaysBtn.setAttribute("aria-label", label);
  hideEmptyDaysBtn.setAttribute("aria-pressed", options.hideEmptyDays ? "true" : "false");
  if (options.hideEmptyDays) hideEmptyDaysBtn.classList.add("is-on");
  return hideEmptyDaysBtn;
}

function createHideTagsToggle(options: RenderAgendaOptions): HTMLButtonElement {
  const btn = el("button", "hide-tags-toggle");
  const label = options.hideTags ? t("showTags") : t("hideTags");
  btn.textContent = label;
  btn.dataset.action = "toggle-hide-tags";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", options.hideTags ? "true" : "false");
  if (options.hideTags) btn.classList.add("is-on");
  return btn;
}

function createHideCompletedToggle(options: RenderAgendaOptions): HTMLButtonElement {
  const btn = el("button", "hide-completed-toggle");
  const label = options.hideCompletedAndSkipped ? t("showCompletedAndSkipped") : t("hideCompletedAndSkipped");
  btn.textContent = label;
  btn.dataset.action = "toggle-hide-completed";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", options.hideCompletedAndSkipped ? "true" : "false");
  if (options.hideCompletedAndSkipped) btn.classList.add("is-on");
  return btn;
}

function createHideDeadlinesToggle(options: RenderAgendaOptions): HTMLButtonElement {
  const btn = el("button", "hide-deadlines-toggle");
  const label = options.hideDeadlines ? t("showDeadlines") : t("hideDeadlines");
  btn.textContent = label;
  btn.dataset.action = "toggle-hide-deadlines";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", options.hideDeadlines ? "true" : "false");
  if (options.hideDeadlines) btn.classList.add("is-on");
  return btn;
}

function createMonthAheadToggle(options: RenderAgendaOptions): HTMLButtonElement {
  const btn = el("button", "month-ahead-toggle");
  const label = options.monthAhead ? t("showFewerDays") : t("showMoreDays");
  btn.textContent = label;
  btn.dataset.action = "toggle-month-ahead";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", options.monthAhead ? "true" : "false");
  if (options.monthAhead) btn.classList.add("is-on");
  return btn;
}

function createLanguageButtons(): [HTMLHRElement, HTMLDivElement] {
  const divider = document.createElement("hr");
  divider.className = "settings-divider";

  const group = el("div", "language-btn-group") as HTMLDivElement;
  const current = getLocale();
  const labelKeys = { en: "languageEnglish", nb: "languageNorwegian", it: "languageItalian", de: "languageGerman" } as const;

  for (const locale of SUPPORTED_LOCALES) {
    const btn = el("button", "language-btn");
    if (locale === current) btn.classList.add("language-btn--active");
    const label = t(labelKeys[locale]);
    btn.textContent = label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", String(locale === current));
    btn.addEventListener("click", () => {
      setLocale(locale);
      if (typeof location !== "undefined") location.reload();
    });
    group.appendChild(btn);
  }

  return [divider, group];
}

function createFilterSelect<T extends string>(id: string, title: string, all: string,
  choices: readonly T[], describe: (value: T) => string, selected?: T | null): HTMLElement {
  const field = el("div", "add-field");
  const label = el("label", "add-label");
  label.htmlFor = id;
  label.textContent = title;

  const filter = el("select", "add-input add-select");
  filter.id = label.htmlFor;
  for (const value of ["", ...choices] as const) {
    const option = el("option");
    option.value = value;
    option.textContent = value ? describe(value) : all;
    filter.appendChild(option);
  }
  filter.value = selected ?? "";
  field.append(label, filter);
  return field;
}

function createPushTestButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "push-test";
  button.textContent = t("pushTest");
  button.setAttribute("aria-live", "polite");
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      if (!await sendTestPush()) {
        document.dispatchEvent(new CustomEvent("notification-toggled"));
        window.alert(t("pushExpired"));
        return;
      }
      button.textContent = t("pushTestSent");
      window.setTimeout(() => { button.textContent = t("pushTest"); }, 2500);
    } catch {
      window.alert(t("pushTestFailed"));
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function openHelp(trigger: HTMLElement): void {
  const dialog = el("dialog", "agenda-help");
  dialog.setAttribute("aria-labelledby", "help-title");
  const header = el("header");
  const title = el("h2");
  title.id = "help-title";
  title.textContent = t("help");
  const close = el("button");
  close.textContent = t("close");
  close.addEventListener("click", () => dialog.close());
  header.append(title, close);
  dialog.append(header);

  function section(name: string, rows: string[][], tag: "kbd" | "code", intro?: string) {
    const heading = el("h3");
    heading.textContent = name;
    dialog.append(heading);
    if (intro) {
      const text = el("p");
      text.textContent = intro;
      dialog.append(text);
    }
    const list = el("dl");
    for (const [keys, label] of rows) {
      const term = el("dt");
      const key = el(tag);
      key.textContent = keys;
      term.append(key);
      const description = el("dd");
      description.textContent = label;
      list.append(term, description);
    }
    dialog.append(list);
  }

  section(t("shortcuts"), [
    [views.map((_, i) => i + 1).join(" / "), views.map(([, label]) => t(label)).join(" / ")],
    ["q / a", t("addLabel")], ["s", t("helpSearch")],
    ["t", t("today")], ["p / n", t("helpPeriod")], ["m", t("helpRange")],
    ["g", t("showTimeGrid")],
    ["h", t("hideEmptyDays")], ["d", t("hideCompletedAndSkipped")],
    ["u", t("hideDeadlines")], ["x", t("helpClear")],
  ], "kbd");

  section(t("quickTaskCapture"), [
    ["TODO: / :t", taskStateLabel("TODO")], ["NEXT: / :n", taskStateLabel("NEXT")],
    ["WAITING: / :w", taskStateLabel("WAITING")], [":w Anna Berg", t("waitingFor")],
    ["SOMEDAY/MAYBE: / :m / SOMEDAY: / MAYBE:", taskStateLabel("MAYBE")],
    ["DONE:", taskStateLabel("DONE")], ["CANCELLED:", taskStateLabel("CANCELLED")],
    [":e", t("earliest")], [":s", t("scheduled")],
    [":d", t("deadline")], [":a", t("typeEvent")],
    ["!", t("priority") + " C"], ["!!", t("priority") + " B"],
    ["!!!", t("priority") + " A"], ["#tag", t("tags")],
  ], "code", t("helpCapture"));
  const dates = el("p");
  dates.textContent = t("helpDates");
  dialog.append(dates);
  for (const example of [t("helpTaskExample"), t("helpEventExample"), t("helpWaitingExample")]) {
    const line = el("code");
    line.textContent = example;
    dialog.append(line);
  }

  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", () => {
    dialog.remove();
    trigger.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
}

function updateTagMenu(header: HTMLElement, counts: Map<string, number>, selected: readonly string[], name = "agenda-tag") {
  const menu = header.querySelector<HTMLElement>(".agenda-tag-menu")!;
  const heading = el("legend", "add-label");
  heading.textContent = t("tags");
  menu.replaceChildren(heading);
  const tags = [...new Set([...counts.keys(), ...selected])].filter(Boolean).sort((a, b) => a.localeCompare(b));
  for (const tag of ["", ...tags]) {
    const label = el("label");
    const input = el("input");
    input.type = "checkbox";
    input.name = name;
    input.value = tag;
    input.checked = selected.includes(tag);
    const count = el("span");
    count.textContent = String(counts.get(tag) ?? 0);
    label.append(input, tag || t("untagged"), count);
    menu.append(label);
  }
}

export function toggleTag(selected: Set<string>, tag: string) {
  if (selected.has(tag)) selected.delete(tag);
  else {
    if (!tag) selected.clear();
    else selected.delete("");
    selected.add(tag);
  }
}

export function attachViewFilters(nav: HTMLElement, header: HTMLElement, searchLabel: string,
  selected: Set<string>, update: () => void) {
  const actions = el("div", "agenda-actions");
  const menu = renderFilterMenu();
  actions.append(createSearchToggle(header, update, searchLabel), menu);
  nav.insertBefore(actions, nav.querySelector(".inbox-capture"));
  menu.onchange = event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    toggleTag(selected, input.value);
    update();
    Array.from(menu.querySelectorAll("input")).find(item => item.value === input.value)?.focus();
  };

  // Count distinct headings after text and view filters, before applying tags.
  return (entries: Iterable<OrgEntry>) => {
    const counts = new Map<string, number>();
    const matches = new Set<OrgEntry>();
    const active = [...selected];
    for (const entry of new Set(entries)) {
      const tags = entry.effectiveTags.length ? entry.effectiveTags : [""];
      for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      if (active.every(tag => tags.includes(tag))) matches.add(entry);
    }
    labelFilter(menu.querySelector("summary")!, active.map(tag => tag || t("untagged")));
    updateTagMenu(menu, counts, active, "view-tag");
    return matches;
  };
}

function labelFilter(summary: HTMLElement, active: string[]) {
  summary.classList.toggle("is-active", active.length > 0);
  summary.title = [t("filters"), ...active].join(" · ");
  summary.setAttribute("aria-label", summary.title);
}

function renderFilterMenu(options?: RenderAgendaOptions): HTMLElement {
  const menu = el("details", "agenda-filter-menu");
  const summary = el("summary", "filter-toggle");
  summary.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 4h18l-7 8v6l-4 2v-8Z"/></svg>';
  const panel = el("div", "agenda-filter-panel");
  if (options) {
    const active = (options.activeTagFilters ?? []).map(tag => tag || t("untagged"));
    const priority = options.activePriorityFilter;
    if (priority) active.unshift(priority === "any" ? t("withPriority") : t("priority") + " " + priority);
    if (options.activeTaskState) active.unshift(taskStateLabel(options.activeTaskState));
    labelFilter(summary, active);
    panel.append(
      createFilterSelect("agenda-task-state", t("taskStatus"), t("allTaskStatuses"),
        TASK_STATES, taskStateLabel, options.activeTaskState),
      createFilterSelect("agenda-priority", t("priority"), t("noPriorityFilter"),
        ["any", "A", "B", "C"] as const,
        value => value === "any" ? t("withPriority") : value + " · " + priorityMarks(value), priority),
    );
  }
  panel.append(el("fieldset", "agenda-tag-menu"));
  menu.append(summary, panel);
  return menu;
}

function renderSettingsMenu(options: RenderAgendaOptions): HTMLElement {
  const menu = el("details", "agenda-settings-menu");
  const summary = el("summary", "agenda-settings-summary");
  summary.textContent = t("settings");
  summary.setAttribute("aria-label", t("settings"));
  menu.appendChild(summary);

  const help = el("button", "help-button");
  help.textContent = t("help");
  help.setAttribute("aria-haspopup", "dialog");
  help.addEventListener("click", () => openHelp(summary));

  const panel = el("div", "agenda-settings-panel");
  panel.append(
    createHideTagsToggle(options),
    createHideEmptyDaysToggle(options),
    createHideCompletedToggle(options),
    createHideDeadlinesToggle(options),
    createMonthAheadToggle(options),
    createTimeGridToggle(options),
    el("hr"),
    createNotificationToggle({ label: true }),
    ...(pushEnabled() && !updatingPush ? [createPushTestButton()] : []),
    ...createLanguageButtons(),
    help,
  );
  menu.appendChild(panel);

  panel.querySelectorAll("button:not(.push-test)").forEach((button) => {
    if (pushConfigured() && button.classList.contains("notification-toggle")) return;
    button.addEventListener("click", () => {
      menu.open = false;
    });
  });

  return menu;
}

// ── Deadlines ────────────────────────────────────────────────────────

// ── Temporal gravity (overdue past + upcoming deadlines) ─────────────

function renderTemporalGravity(overdue: OverdueItem[], deadlines: DeadlineItem[]): HTMLElement {
  const section = el("section", "temporal-gravity-section");

  for (const item of overdue) {
    const row = el("div", "overdue-item agenda-row");
    if (item.kind === "deadline") row.classList.add("is-deadline");
    const time = el("span", "item-time");
    time.textContent = `-${item.daysOverdue}d`;
    if (item.entry.todo) {
      time.classList.add("is-toggleable");
      time.dataset.action = "toggle-done";
      time.dataset.line = String(item.entry.sourceLineNumber);
      time.dataset.sourceFile = item.entry.sourceFile;
      time.setAttribute("role", "button");
      time.setAttribute("tabindex", "0");
      time.setAttribute("aria-label", isClosedTask(item.entry.todo) ? t("markNotDone") : t("markDone"));
    }
    const title = renderTitle(item.entry, "overdue");
    if (item.sourceTimestamp.offset !== undefined) row.dataset.timestamp = String(item.sourceTimestamp.offset);
    if (item.baseDate) title.dataset.baseDate = item.baseDate;
    row.append(time, renderTitleWithTags(row, title, item.entry, item.instanceNote, null, extraTaskStateMetadata(item.entry)));
    section.appendChild(row);
  }

  for (const dl of deadlines) {
    const row = el("div", "deadline-item agenda-row");
    row.classList.add(dl.availability && !dl.availability.conflict
      ? "deadline-urgency-deferred" : getDeadlineUrgencyClass(dl.daysUntil));
    if (isClosedTask(dl.entry.todo)) row.classList.add("item-done");
    const time = el("span", "item-time");
    time.textContent = formatDeadlineDueText(dl.daysUntil);
    if (dl.entry.todo) {
      time.classList.add("is-toggleable");
      time.dataset.action = "toggle-done";
      time.dataset.line = String(dl.entry.sourceLineNumber);
      time.dataset.sourceFile = dl.entry.sourceFile;
      time.setAttribute("role", "button");
      time.setAttribute("tabindex", "0");
      time.setAttribute("aria-label", isClosedTask(dl.entry.todo) ? t("markNotDone") : t("markDone"));
    }
    const title = renderTitle(dl.entry, "deadline");
    if (dl.sourceTimestamp.offset !== undefined) row.dataset.timestamp = String(dl.sourceTimestamp.offset);
    if (dl.baseDate) title.dataset.baseDate = dl.baseDate;
    const checklist = dl.entry.checkboxItems.length > 0
      ? renderCheckboxItems(dl.entry, title, row)
      : null;
    const metadata = extraTaskStateMetadata(dl.entry);
    if (dl.availability) {
      const [day, time] = dl.availability.earliest.split(" ");
      const date = formatDayMonth(new Date(day + "T00:00"), MONTH_ABBREVS);
      metadata.push([t("earliest").toLowerCase(), date, time].filter(Boolean).join(" "));
    }
    if (dl.startTime) metadata.unshift(formatTimeRange(dl.startTime, dl.endTime));
    row.append(time, renderTitleWithTags(row, title, dl.entry, dl.instanceNote, checklist, metadata));
    section.appendChild(row);
  }

  return section;
}

// ── Undated tasks ─────────────────────────────────────────────────────────

function renderUndatedTaskSection(
  kind: UndatedTaskItem["section"],
  items: UndatedTaskItem[],
  searching: boolean,
): HTMLElement {
  const section = el("section", `undated-section ${kind}-section`);

  const header = el("button", "day-header");
  header.type = "button";
  const key = `mediant-collapse-${kind}`;
  header.setAttribute("aria-expanded", String(searching || (localStorage.getItem(key) ?? String(kind === "later")) !== "true"));
  header.onclick = () => {
    const collapse = header.getAttribute("aria-expanded") === "true";
    if (!searching) localStorage.setItem(key, String(collapse));
    header.setAttribute("aria-expanded", String(!collapse));
  };
  const label = el("span", "date-label");
  const labels = {
    tasks: "undatedTasks", later: "later", waiting: "taskStateWaiting", someday: "someday",
    done: "taskStateDone", cancelled: "taskStateCancelled",
  } as const;
  label.textContent = t(labels[kind]) + (kind === "later" || kind === "waiting" ? " · " + items.length : "");
  header.appendChild(label);
  section.appendChild(header);

  const grouping = kind === "waiting" && currentRenderOptions.groupByWaiting ? "name"
    : kind === "someday" && currentRenderOptions.groupSomedayByTag ? "tag" : null;
  if (kind === "waiting" || kind === "someday") {
    const toggle = el("button", `${kind}-group-toggle group-toggle`);
    toggle.dataset.action = "group-" + kind;
    toggle.setAttribute("aria-pressed", String(!!grouping));
    toggle.textContent = t(kind === "waiting" ? "groupWaiting" : "groupSomeday");
    section.append(toggle);
  }
  const groups = grouping ? groupTasks(items, grouping, getLocale()) : [{ name: "", items }];
  for (const group of groups) {
    let rows = section;
    if (grouping) {
      const heading = el("h3", `${kind}-group task-group`);
      section.append(heading);
      if (grouping === "tag") {
        rows = el("div", "someday-rows");
        const capture = somedayButton(group.name);
        const fold = el("button", "someday-fold");
        fold.type = "button";
        fold.setAttribute("aria-label", capture.textContent!);
        const folded = searching ? undefined : currentRenderOptions.foldedSomedayTags;
        const setCollapsed = (collapsed: boolean) => {
          rows.hidden = collapsed;
          fold.setAttribute("aria-expanded", String(!collapsed));
        };
        setCollapsed(folded?.has(group.name) ?? false);
        fold.onclick = () => {
          setCollapsed(!rows.hidden);
          if (rows.hidden) folded?.add(group.name);
          else folded?.delete(group.name);
        };
        heading.append(fold, capture);
        section.append(rows);
      } else heading.append(group.name ? waitingButton(group.name) : t("waitingUnknown"));
    }
    for (const item of group.items) rows.append(taskRow(item, grouping === "tag" ? group.name : undefined));
  }
  return section;

  function taskRow(item: UndatedTaskItem, groupTag?: string) {
    // Keep edits and checklist folds specific to the clicked copy of a multi-tag task.
    const appearance = groupTag !== undefined ? "someday:" + groupTag : "list";
    const metadata: MetadataPart[] = item.entry.todo === "CANCELLED" ? [t("taskCancelledMeta")] : [];
    if (item.laterDate) metadata.push(earliestLabel(item.laterDate, projectPlans(item.entry, "scheduled")).label);
    const name = waitingName(item.entry);
    if (!grouping && name) metadata.push(waitingButton(name));
    return renderTaskRow(item.entry, appearance, metadata, groupTag);
  }
}

function renderTaskRow(entry: OrgEntry, appearance: string, metadata: MetadataPart[], groupTag?: string) {
  const row = el("div", "undated-item agenda-row");
  if (isClosedTask(entry.todo)) row.classList.add("item-done");
  const state = renderStateBadge(entry, "TODO");
  const title = renderTitle(entry, appearance);
  const checklist = entry.checkboxItems.length > 0
    ? renderCheckboxItems(entry, title, row)
    : null;

  if (effectiveState(entry) === "NEXT") {
    state.title = entry.todo === "NEXT" ? taskStateLabel("NEXT") : t("automaticNext");
    state.setAttribute("aria-description", state.title);
  }
  row.append(state, renderTitleWithTags(row, title, entry, null, checklist, metadata, groupTag));
  return row;
}

// ── Day card ─────────────────────────────────────────────────────────

const GRID_TIMES = ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00"];

function renderTimeGridLine(time: string, now: string | null): HTMLElement {
  const line = el("div", "time-grid-line");
  if (time === now) {
    line.classList.add("now-line");
    line.textContent = t("now") + " " + time;
  } else {
    line.textContent = time;
    line.setAttribute("aria-hidden", "true");
  }
  return line;
}

function renderDay(day: AgendaDay, today: Date, heading: string, showTimeGrid = false, earliest: readonly EarliestItem[] = []): HTMLElement {
  const card = el("article", "day-block");

  const isToday = isSameDate(day.date, today);
  if (isToday) card.classList.add("is-today");

  // Header
  const header = el("header", "day-header");
  const label = el("span", "date-label");
  label.textContent = heading;
  label.dataset.action = "add-on-date";
  label.dataset.date = formatDateKey(day.date);
  label.tabIndex = 0;
  label.setAttribute("role", "button");
  const fullDate = formatAgendaDay(day.date, day.date.getFullYear() !== today.getFullYear());
  label.setAttribute("aria-label", t("addEventOn", { date: fullDate }));
  header.appendChild(label);

  card.appendChild(header);

  // Separate items by category
  const allDay = day.items.filter((i) => i.category === "all-day");
  const rest = day.items.filter((i) => i.category !== "all-day");

  // All-day section
  if (allDay.length > 0) {
    const section = el("div", "allday-section");
    for (const item of allDay) {
      section.appendChild(renderItemForCategory(item));
    }
    card.appendChild(section);
  }

  // Timed / scheduled section
  if (rest.length > 0) {
    const section = el("div", "timed-section");

    const starts = showTimeGrid && rest.some(item => item.startTime)
      ? new Set(rest.map(item => item.startTime)) : null;
    // A timed entry replaces its guide, but the now arrow always stays visible.
    const grid = starts ? GRID_TIMES.filter(time => !starts.has(time)) : [];
    const now = starts && isToday ? formatHHMM(today) : null;
    if (now && !grid.includes(now)) {
      grid.push(now);
      grid.sort();
    }

    let next = 0;
    for (const item of rest) {
      while (item.startTime && next < grid.length && grid[next] <= item.startTime) {
        section.appendChild(renderTimeGridLine(grid[next++], now));
      }
      section.appendChild(renderItemForCategory(item));
    }

    while (next < grid.length) {
      section.appendChild(renderTimeGridLine(grid[next++], now));
    }
    card.appendChild(section);
  }

  if (earliest.length) {
    const section = el("section", "earliest-section");
    const heading = el("h3", "task-group");
    heading.textContent = t("earliest");
    section.append(heading);
    for (const action of earliest) {
      const time = action.earliest.split(" ")[1];
      section.append(renderTaskRow(action.entry, "earliest", time ? [time] : []));
    }
    card.append(section);
  } else if (!isToday && !day.items.length) {
    const empty = el("div", "day-empty");
    empty.textContent = "—";
    card.appendChild(empty);
  }

  return card;
}

// ── Item renderers ───────────────────────────────────────────────────

function renderItem(
  item: AgendaItem,
  className: string,
  badge?: HTMLElement | HTMLElement[],
  showTime?: "always" | "optional",
): HTMLElement {
  const row = el("div", className + " agenda-row");
  if (isClosedAppearance(item)) row.classList.add("item-done");
  if (item.skipped) row.classList.add("item-skipped");

  const badges = badge ? (Array.isArray(badge) ? badge : [badge]) : [];
  const hasTime = showTime === "always" || (showTime === "optional" && item.startTime !== null);
  const stateBadge = item.entry.todo === "DONE" && !isClosedAppearance(item) ? null : badges.find((el) => el.classList.contains("item-state"))
    ?? (item.entry.todo ? renderStateTextBadge(item.entry) : null);

  if (item.skipped && stateBadge) {
    stateBadge.classList.remove("is-toggleable");
    for (const attr of ["data-action", "role", "tabindex", "aria-label"]) stateBadge.removeAttribute(attr);
  }
  if (hasTime) row.classList.add("has-time");
  if (stateBadge) {
    row.classList.add("has-state");
  }

  const title = renderTitle(item.entry, formatDateKey(item.date), item.elapsedYears);
  if (item.sourceTimestamp.offset !== undefined) row.dataset.timestamp = String(item.sourceTimestamp.offset);
    if (item.baseDate) title.dataset.baseDate = item.baseDate;
  if (item.override) {
    title.insertBefore(document.createTextNode(" "), title.firstChild);
    title.insertBefore(renderOverrideChip(item.override, moveDirection(item)), title.firstChild);
  }
  const checklist = item.entry.checkboxItems.length > 0
    ? renderCheckboxItems(item.entry, title, row)
    : null;
  const metadata = metadataForItem(item, hasTime, stateBadge);
  row.append(renderTitleWithTags(row, title, item.entry, item.instanceNote, checklist, metadata));
  return row;
}

type MetadataPart = string | HTMLElement;

function metadataForItem(item: AgendaItem, hasTime: boolean, stateBadge: HTMLElement | null): MetadataPart[] {
  const parts: MetadataPart[] = [];
  if (stateBadge) {
    stateBadge.textContent = taskStateMetadataLabel(item);
    if (hasTime) {
      const timeStr = formatTimeRange(item.startTime, item.endTime);
      if (timeStr) stateBadge.appendChild(document.createTextNode(" " + timeStr));
    }
    parts.push(stateBadge);
  }
  if (item.category === "deadline" || item.category === "scheduled") {
    parts.push(...extraTaskStateMetadata(item.entry));
  } else {
    const name = waitingName(item.entry);
    if (name) parts.push(waitingButton(name));
  }
  if (hasTime && !stateBadge) parts.push(formatTimeRange(item.startTime, item.endTime));
  if (item.range?.closingTime) parts.push(`–${item.range.closingTime}`);
  else if (item.category === "all-day") parts.push(t("allDay"));
  if (item.range) parts.push(`(${item.range.day}/${item.range.total})`);
  return parts;
}

function somedayButton(tag: string) {
  const button = el("button", "someday-tag");
  button.type = "button";
  button.dataset.action = "add-someday";
  button.dataset.tag = tag;
  button.textContent = tag ? "#" + tag : t("untagged");
  button.title = t("addLabel") + " · " + taskStateLabel("MAYBE") + " " + button.textContent;
  button.setAttribute("aria-label", button.title);
  return button;
}

function waitingButton(name: string, prefix = false) {
  const button = el("button", "waiting-name");
  button.dataset.action = "add-waiting-for";
  button.dataset.name = name;
  button.title = t("addLabel") + " · " + t("waitingFor") + " " + name;
  button.textContent = prefix ? t("waitingFor") + " " + name : name;
  return button;
}

function extraTaskStateMetadata(entry: OrgEntry): MetadataPart[] {
  const name = waitingName(entry);
  if (name) return [waitingButton(name, true)];
  const label = taskStatusText(entry);
  return label ? [label] : [];
}

function taskStatusText(entry: OrgEntry): string | undefined {
  if (effectiveState(entry) === "NEXT") return t("taskNextMeta");
  if (entry.todo === "WAITING") return t("taskWaitingMeta");
  if (entry.todo === "MAYBE") return t("taskSomedayMeta");
}

function taskStateMetadataLabel(item: AgendaItem): string {
  if (item.entry.todo === "CANCELLED") return t("taskCancelledMeta");
  if (item.entry.todo === "DONE") return t("taskDoneMeta");
  if (item.category === "deadline") return t("taskDeadlineMeta");
  if (item.category === "scheduled") return t("taskScheduledMeta");
  return taskStatusText(item.entry) ?? t("taskOpenMeta");
}

function renderOverrideChip(
  override: { kind: "cancelled" | "shift" | "reschedule"; detail: string },
  direction: "earlier" | "later",
): HTMLElement {
  if (override.kind === "cancelled") {
    const mark = el("span", "item-skipped-mark");
    mark.textContent = "•";
    mark.title = override.detail;
    mark.setAttribute("aria-label", t("skippedDetail", { detail: override.detail }));
    return mark;
  }
  const chip = el("span", "item-override-chip");
  chip.textContent = direction === "earlier" ? t("movedEarlier") : t("movedLater");
  chip.title = override.detail;
  chip.setAttribute("aria-label", `${chip.textContent} (${override.detail})`);
  return chip;
}

function moveDirection(item: AgendaItem): "earlier" | "later" {
  if (!item.baseDate) return "later";
  const parts = item.baseDate.split("-").map(Number);
  const baseInstantMs =
    new Date(parts[0], parts[1] - 1, parts[2]).getTime() +
    (item.baseStartMinutes ?? 0) * 60_000;
  return (item.range?.opening ?? item.date).getTime() < baseInstantMs ? "earlier" : "later";
}

function renderItemForCategory(item: AgendaItem): HTMLElement {
  if (item.category === "all-day") {
    return renderItem(item, "allday-item");
  }
  if (item.category === "timed") return renderItem(item, "timed-item", undefined, "always");
  if (item.category === "scheduled") {
    return renderItem(item, "scheduled-item", renderStateTextBadge(item.entry, "TODO"), "optional");
  }

  return renderItem(item, "day-deadline-item", renderStateTextBadge(item.entry, "TODO"), "optional");
}

// ── State badge ─────────────────────────────────────────────────────

function effectiveState(entry: OrgEntry) {
  return currentRenderOptions.projects?.effectiveState(entry) ?? entry.todo;
}

function renderStateBadge(
  entry: OrgEntry,
  fallback?: string,
): HTMLElement {
  const state = el("span", "item-state");
  const status = effectiveState(entry) ?? fallback ?? "";
  if (status === "MAYBE" || status === "WAITING") {
    state.textContent = taskStateLabel(status);
    state.title = state.textContent;
    state.setAttribute("aria-description", state.textContent);
  } else {
    state.textContent = status;
  }
  if (entry.todo) {
    state.classList.add("is-toggleable");
    state.dataset.action = "toggle-done";
    state.dataset.line = String(entry.sourceLineNumber);
    state.dataset.sourceFile = entry.sourceFile;
    state.setAttribute("role", "button");
    state.setAttribute("tabindex", "0");
    state.setAttribute("aria-label", isClosedTask(entry.todo) ? t("markNotDone") : t("markDone"));
  }
  if (status) {
    state.dataset.state = status;
    const mark = el("span", "item-state-mark");
    mark.setAttribute("aria-hidden", "true");
    state.prepend(mark);
  }
  return state;
}

function renderStateTextBadge(
  entry: OrgEntry,
  fallback?: string,
): HTMLElement {
  const state = renderStateBadge(entry, fallback);
  state.classList.add("item-state-text");
  const mark = state.querySelector(".item-state-mark");
  mark?.remove();
  return state;
}

// ── Now line ─────────────────────────────────────────────────────────

// ── Helpers ──────────────────────────────────────────────────────────

function displayTitle(entry: OrgEntry, years?: number): string {
  return withYears(visibleTitle(entry), years);
}

function renderTitle(entry: OrgEntry, appearance: string, years?: number): HTMLElement {
  const title = el("span", "item-title");
  title.dataset.action = "edit";
  title.dataset.appearance = appearance;
  title.dataset.line = String(entry.sourceLineNumber);
  title.dataset.sourceFile = entry.sourceFile;
  title.setAttribute("role", "button");
  title.setAttribute("tabindex", "0");
  if (entry.priority) {
    title.appendChild(renderPriorityBadge(entry.priority, {
      selected: (currentRenderOptions.activePriorityFilter ?? null) === entry.priority,
    }));
    title.appendChild(document.createTextNode(" "));
  }
  const titleText = el("span", "item-title-text");
  titleText.textContent = displayTitle(entry, years);
  if (!titleText.textContent) title.setAttribute("aria-label", t(entry.todo ? "editTask" : "editEvent"));
  title.appendChild(titleText);
  return title;
}

export function priorityMarks(priority: "A" | "B" | "C"): string {
  if (priority === "A") return "!!!";
  if (priority === "B") return "!!";
  return "!";
}

function renderCheckboxItems(entry: OrgEntry, title: HTMLElement, parent: HTMLElement): HTMLElement {
  const { checkboxItems: items, sourceLineNumber: parentSourceLine, sourceFile: parentSourceFile } = entry;
  const list = el("div", "checkbox-list");
  const hideCompleted = currentRenderOptions.hideCompletedAndSkipped === true;
  const rows = el("div", "checkbox-list-items");
  rows.dataset.line = String(parentSourceLine);
  rows.dataset.sourceFile = parentSourceFile;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (hideCompleted && item.checked) continue;
    const row = el("div", "checkbox-item");
    if (item.checked) row.classList.add("checkbox-checked");
    row.dataset.line = String(parentSourceLine);
    row.dataset.sourceFile = parentSourceFile;
    row.dataset.checkboxIndex = String(i);
    row.dataset.action = "toggle-checkbox";
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-label", item.checked ? t("markNotDone") : t("markDone"));
    const icon = el("span", "checkbox-icon");
    icon.setAttribute("aria-hidden", "true");
    const label = el("span", "checkbox-label");
    label.textContent = item.text;
    row.append(icon, label);
    rows.appendChild(row);
  }
  const progress = t("checklistProgress", {
    done: items.filter(item => item.checked).length, total: items.length,
  });
  if (!rows.childElementCount) {
    list.textContent = progress;
    return list;
  }

  const key = JSON.stringify([parentSourceFile, parentSourceLine, title.dataset.appearance, parent.dataset.timestamp, title.dataset.baseDate]);
  const expandedLists = currentRenderOptions.expandedChecklists;
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.textContent = progress;
  function setExpanded(expanded: boolean) {
    toggle.setAttribute("aria-expanded", String(expanded));
    rows.hidden = !expanded;
  }
  setExpanded(expandedLists?.has(key) ?? false);
  toggle.addEventListener("click", () => {
    if (rows.hidden) expandedLists?.add(key);
    else expandedLists?.delete(key);
    setExpanded(rows.hidden);
  });
  list.append(toggle, rows);
  return list;
}

let currentRenderOptions: Pick<RenderAgendaOptions, "projects" | "projectLink" | "expandedChecklists" | "foldedSomedayTags" | "groupByWaiting" | "groupSomedayByTag" | "activeTagFilters" | "activePriorityFilter" | "hideTags" | "hideCompletedAndSkipped"> = {};

function renderTitleWithTags(
  row: HTMLElement,
  title: HTMLElement,
  entry: OrgEntry,
  instanceNote: string | null = null,
  checklist: HTMLElement | null = null,
  metadata: readonly MetadataPart[] = [],
  groupTag?: string,
): HTMLElement {
  const tags = groupTag ? entry.effectiveTags.filter(tag => tag !== groupTag) : entry.effectiveTags;
  const link = currentRenderOptions.projectLink?.(entry, title);
  if (link) metadata = [link, ...metadata];
  const hasMetadata = metadata.length > 0 || (!currentRenderOptions.hideTags && tags.length > 0);
  if (!entry.body && !hasMetadata && !instanceNote && !checklist) return title;

  const stack = el("span", "item-title-stack");
  stack.append(withDescription(title, entry, "agenda", title.dataset.appearance, row.dataset.timestamp, title.dataset.baseDate));
  if (hasMetadata) {
    stack.appendChild(renderMetadata(metadata, tags));
  }
  if (instanceNote) {
    const note = el("span", "item-instance-note");
    note.textContent = instanceNote;
    stack.appendChild(note);
  }
  if (checklist) stack.appendChild(checklist);
  return stack;
}

function renderMetadata(metadata: readonly MetadataPart[], tags: readonly string[]): HTMLElement {
  const row = el("span", "item-metadata");
  for (const part of metadata) {
    appendMetadataSeparator(row);
    if (typeof part === "string") {
      const item = el("span", "item-meta-text");
      item.textContent = part;
      row.appendChild(item);
    } else {
      if (!part.classList.contains("project-link")) part.classList.add("item-meta-state");
      row.appendChild(part);
    }
  }
  if (!currentRenderOptions.hideTags) {
    if (tags.length > 0) {
      appendMetadataSeparator(row);
      const tagGroup = el("span", "item-meta-tags");
      for (const tag of tags) {
        tagGroup.appendChild(renderTag(tag, {
          selected: (currentRenderOptions.activeTagFilters ?? []).includes(tag),
        }));
      }
      row.appendChild(tagGroup);
    }
  }
  return row;
}

function appendMetadataSeparator(row: HTMLElement): void {
  if (!row.hasChildNodes()) return;
  const separator = el("span", "item-meta-separator");
  separator.textContent = "·";
  separator.setAttribute("aria-hidden", "true");
  row.appendChild(separator);
}

function renderTag(
  tag: string,
  options: { selected?: boolean } = {},
): HTMLElement {
  const span = el("span", "tag");
  span.dataset.tag = tag;
  span.dataset.action = "toggle-tag-filter";
  span.textContent = `#${tag}`;
  span.setAttribute("role", "button");
  span.setAttribute("tabindex", "0");
  span.setAttribute("aria-pressed", options.selected ? "true" : "false");
  span.setAttribute(
    "aria-label",
    options.selected
      ? t("removeTagFilter", { tag })
      : t("filterByTag", { tag }),
  );
  if (options.selected) span.classList.add("is-selected");
  return span;
}

export function prependPriority(node: HTMLElement, priority: OrgEntry["priority"]) {
  if (!priority) return;
  const badge = el("span", `item-priority priority-${priority}`);
  badge.title = t("priority") + " " + priority;
  badge.textContent = priorityMarks(priority);
  node.prepend(badge, " ");
}

function renderPriorityBadge(
  priority: "A" | "B" | "C",
  options: { selected?: boolean } = {},
): HTMLElement {
  const badge = el("span", `item-priority priority-${priority}`);
  const marks = priorityMarks(priority);
  badge.dataset.priority = priority;
  badge.dataset.action = "toggle-priority-filter";
  badge.textContent = marks;
  badge.setAttribute("role", "button");
  badge.setAttribute("tabindex", "0");
  badge.setAttribute("aria-pressed", options.selected ? "true" : "false");
  badge.setAttribute(
    "aria-label",
    options.selected
      ? t("removePriorityFilter", { priority: marks })
      : t("filterByPriority", { priority: marks }),
  );
  if (options.selected) badge.classList.add("is-selected");
  return badge;
}

function formatTimeRange(start: string | null, end: string | null): string {
  if (!start) return "";
  if (!end) return start;
  return `${start}–${end}`;
}

function formatDeadlineDueText(daysUntil: number): string {
  if (daysUntil === 0) return "Today";
  return `${daysUntil}d`;
}

function getDeadlineUrgencyClass(daysUntil: number): string {
  if (daysUntil <= 3) return "deadline-urgency-critical";
  if (daysUntil <= 7) return "deadline-urgency-warning";
  if (daysUntil <= 14) return "deadline-urgency-caution";
  return "deadline-urgency-calm";
}

export function isSameDate(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

function formatDateRange(start: Date, end: Date): (string | HTMLElement)[] {
  function year(date: Date) {
    const label = el("span", "nav-year");
    label.textContent = ` ${date.getFullYear()}`;
    return label;
  }

  const sameYear = start.getFullYear() === end.getFullYear();
  const first = formatDayMonth(start, MONTH_ABBREVS);
  const last = formatDayMonth(end, MONTH_ABBREVS);
  if (!sameYear) return [first, year(start), " – ", last, year(end)];

  const range = start.getMonth() === end.getMonth()
    ? `${formatDayNumber(start.getDate())}–${formatDayNumber(end.getDate())} ${MONTH_ABBREVS[start.getMonth()]}`
    : `${first} – ${last}`;
  return start.getFullYear() === new Date().getFullYear() ? [range] : [range, year(start)];
}

function formatDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K];
function el(tag: string, className?: string): HTMLElement;
function el(tag: string, className?: string): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}
