import { earliestLabel } from "./earliest.ts";
import { withDescription } from "./description.ts";
import type { Project, ProjectEvent, ProjectIndex, ProjectPlan, ProjectState } from "../agenda/model.ts";
import { projectActionRows, projectPlans } from "../agenda/projects.ts";
import { DAY_NAMES, formatDayMonth } from "../dateLabels.ts";
import { t, taskGroupLabel, type MessageKey } from "../i18n.ts";
import { isClosedTask, TASK_STATES, type OrgEntry } from "../org/model.ts";
import { formatYMD } from "../org/timestamp.ts";
import { visibleTitle } from "../org/title.ts";
import { attachViewFilters, isSameDate, prependPriority } from "./render.ts";

const groups: readonly [ProjectState, MessageKey][] = [
  ["active", "projectActive"], ["upcoming", "projectUpcoming"], ["waiting", "taskStateWaiting"],
  ["someday", "someday"], ["custom", "projectOther"], ["completed", "taskStateDone"],
  ["cancelled", "taskStateCancelled"],
];

export interface Controls {
  capture(parent?: OrgEntry): void;
  edit(entry: OrgEntry, occurrence?: Pick<ProjectEvent, "timestamp" | "baseDate">): void;
  toggle(entry: OrgEntry): void;
  document(entry: OrgEntry): void;
}

function setLabel(node: HTMLElement, value: string | OrgEntry) {
  if (typeof value === "string") node.textContent = value;
  else {
    node.textContent = name(value);
    prependPriority(node, value.priority);
  }
}

export function button(label: string | OrgEntry, className: string, click: (() => void) | null) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  setLabel(node, label);
  node.onclick = click;
  return node;
}

export function label(text: string | OrgEntry, className: string) {
  const node = document.createElement("span");
  node.className = className;
  setLabel(node, text);
  return node;
}

export function name(entry: OrgEntry) {
  return visibleTitle(entry) || "…";
}

function dateLabel(date: Date) {
  return formatDayMonth(date) + (date.getFullYear() === new Date().getFullYear() ? "" : " " + date.getFullYear());
}

function planLabel({ date, startTime, endTime }: ProjectPlan["slot"], omitDay = false) {
  const time = startTime && startTime + (endTime ? "–" + endTime : "");
  return [omitDay ? null : dateLabel(date), time].filter(Boolean).join(" ");
}

function dates(plans: readonly ProjectPlan[], laterDate: string | null, startsAfter?: Date) {
  const earliest = laterDate && earliestLabel(laterDate, plans);
  const labels = earliest ? [earliest.label] : [];
  for (const plan of plans) {
    const { kind, slot } = plan;
    if (earliest && plan === earliest.match) continue;
    if (kind === "scheduled" && startsAfter && slot.date <= startsAfter) continue;
    const sameDay = kind === "scheduled" && laterDate?.slice(0, 10) === formatYMD(slot.date);
    const field = t(kind === "scheduled" ? "scheduled" : "deadlineField");
    labels.push([field, planLabel(slot, sameDay)].filter(Boolean).join(" "));
  }
  return labels;
}

function reason(p: Project) {
  switch (p.review?.reason) {
    case "next": return p.nextCount === 1 ? t("oneNextAction") : t("nextActionCount", { n: p.nextCount });
    case "no-next": return t("noNext");
    case "empty": return t("noActions");
    case "later": // Action dates belong on the individual rows.
    case "events": return undefined;
    case "review-outcome": return t("reviewOutcome");
    case "subprojects": return t("subprojects") + " · " + p.subprojects.length;
    case "waiting": return p.waiting.some(a => a.waitingFor) ? undefined : t("taskStateWaiting");
  }
}

function possibilities(n: number) {
  return n === 1 ? t("onePossibility") : t("possibilityCount", { n });
}

function eventCount(p: Project) {
  return p.events.length === 1 ? t("oneEvent") : t("eventCount", { n: p.events.length });
}

function count(p: Project) {
  const n = p.openCount;
  if (!n && p.events.length) return p.somedayCount ? possibilities(p.somedayCount) : "";
  const actions = n === 1 ? t("oneAction") : t("actionCount", { n });
  if (!p.somedayCount) return actions;
  return actions + " · " + possibilities(p.somedayCount);
}

export function agendaProjectLink(index: ProjectIndex, entry: OrgEntry, title: HTMLElement,
  open: (project: OrgEntry, link: HTMLButtonElement) => void) {
  const project = entry.isProject ? entry : index.membership(entry.sourceFile, entry.sourceLineNumber)?.owner;
  if (!project) return;
  const summary = index.project(project.sourceFile, project.sourceLineNumber)!;
  const counts = count(summary) || eventCount(summary);
  const link = button(entry.isProject ? counts : name(project), "project-link", () => open(project, link));
  link.dataset.origin = JSON.stringify([entry.sourceFile, entry.sourceLineNumber, title.dataset.appearance, title.dataset.baseDate]);
  link.setAttribute("aria-label", [t("projects"), name(project), counts].join(" · "));
  return link;
}

export function menu(text: string, className: string, options: HTMLButtonElement[]) {
  const wrapper = document.createElement("span");
  const panel = document.createElement("span");
  panel.className = "project-menu";
  panel.append(...options);
  const trigger = button(text, className, null);
  wrapper.append(trigger, panel);
  attachPopover(trigger, panel);
  return wrapper;
}

export function attachPopover(trigger: HTMLButtonElement, panel: HTMLElement) {
  const native = typeof panel.showPopover === "function";
  trigger.onclick = event => {
    event.preventDefault();
    if (trigger.getAttribute("aria-expanded") === "true") return close();
    if (native) panel.showPopover();
    else panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    const rect = trigger.getBoundingClientRect();
    const left = Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8);
    const top = rect.bottom + panel.offsetHeight + 12 <= window.innerHeight
      ? rect.bottom + 4 : rect.top - panel.offsetHeight - 4;
    panel.style.left = Math.max(8, left) + "px";
    panel.style.top = Math.max(8, top) + "px";
    const first = Array.from(panel.querySelectorAll<HTMLElement>("button:enabled, select:enabled"))
      .find(item => !item.closest("[hidden]") && getComputedStyle(item).display !== "none");
    (first ?? panel).focus({ preventScroll: true });
  };
  trigger.setAttribute("aria-expanded", "false");
  function close() {
    if (native) panel.hidePopover();
    else panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }
  if (native) {
    panel.popover = "auto";
    trigger.popoverTargetElement = panel;
    panel.onbeforetoggle = event => {
      if (event.newState === "closed") trigger.setAttribute("aria-expanded", "false");
    };
  } else {
    panel.hidden = true;
    panel.addEventListener("focusout", event => {
      if (event.relatedTarget !== trigger && !panel.contains(event.relatedTarget as Node | null)) close();
    });
  }
  panel.addEventListener("click", event => {
    if ((event.target as Element).closest("button")) close();
  }, true);
  panel.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.focus();
    }
  };
  return close;
}

export function actionRow(entry: OrgEntry, controls: Controls, automatic: boolean, today: Date, scope: string, laterDate: string | null, plans = projectPlans(entry)) {
  const row = document.createElement("div");
  row.className = "project-action";
  const closed = isClosedTask(entry.todo);
  if (!closed && plans.some(({ kind, slot }) => kind === "scheduled" && isSameDate(slot.date, today))) {
    row.classList.add("is-today");
  }
  const toggle = button(closed ? "✓" : "", "project-toggle", () => controls.toggle(entry));
  if (automatic || entry.todo === "NEXT") toggle.dataset.state = "NEXT";
  toggle.setAttribute("aria-label", t(closed ? "markNotDone" : "markDone") + " · " + name(entry));
  const details = document.createElement("div");
  const info = [automatic && t("automaticNext"), entry.todo === "WAITING" && entry.waitingFor,
    ...dates(plans, laterDate)].filter(Boolean);
  details.append(withDescription(button(entry, "project-edit", () => controls.edit(entry)), entry, scope, "action"));
  if (info.length) details.append(label(info.join(" · "), "project-meta"));
  row.append(toggle, details);
  return row;
}

export function noteRow(entry: OrgEntry, controls: Controls, scope: string) {
  const row = button(entry, scope === "projects" ? "project-note" : "area-note", () => controls.edit(entry));
  return withDescription(row, entry, scope, "note");
}

function planRow({ entry, kind, timestamp, slot }: ProjectPlan, controls: Controls, today: Date) {
  const row = button(entry, "project-plan project-" + kind, () => controls.edit(entry, { timestamp, baseDate: slot.baseDate }));
  if (kind === "scheduled" && isSameDate(slot.date, today)) row.classList.add("is-today");
  row.append(label(planLabel(slot), "project-meta"));
  return withDescription(row, entry, kind, timestamp.offset, slot.baseDate);
}

export function eventRow(event: ProjectEvent, controls: Controls, today: Date, scope: string) {
  const row = button("", "project-event", () => controls.edit(event.entry, event));
  if (isSameDate(event.date, today)) row.classList.add("is-today");
  const icon = label("", "project-calendar");
  icon.setAttribute("aria-hidden", "true");
  const details = label(event.entry, "project-event-title");
  const day = DAY_NAMES[event.date.getDay()] + " " + dateLabel(event.date);
  details.append(label([day, event.startTime].filter(Boolean).join(" · "), "project-meta"));
  row.append(icon, details);
  return withDescription(row, event.entry, scope, "event", event.timestamp.offset, event.baseDate);
}

function key(entry: OrgEntry) {
  return JSON.stringify([entry.sourceFile, entry.sourceLineNumber]);
}

export function createProjectsView() {
  const changedFolds = new Set<string>();
  let previousIds = new Set<string>();
  const header = document.createElement("div");
  header.className = "document-search";
  let attention = false;
  const selected = new Set<string>();

  // A save or filter can replace the rows before the browser dispatches
  // the queued toggle event. Read the live state while the rows still exist.
  const folds = new Map<string, { node: HTMLDetailsElement; initial: boolean }>();
  function rememberFolds() {
    for (const [id, { node, initial }] of folds) {
      if (node.open === initial) changedFolds.delete(id);
      else changedFolds.add(id);
    }
    folds.clear();
  }

  function forget(id: string) {
    changedFolds.delete(id);
    changedFolds.delete("MAYBE" + id);
    changedFolds.delete("DONE" + id);
    changedFolds.delete("CANCELLED" + id);
  }

  function renderProjects(container: HTMLElement, nav: HTMLElement, index: ProjectIndex,
    controls: Controls, reveal?: OrgEntry) {
    rememberFolds();
    // State log lines shift later projects. Use outline order for folds only,
    // keeping all navigation and edits addressed by the latest source line.
    const positions = new Map<string, number>();
    const foldIds = new Map<OrgEntry, string>();
    const currentIds = new Set<string>();
    for (const { entry } of index.projects) {
      const position = positions.get(entry.sourceFile) ?? 0;
      positions.set(entry.sourceFile, position + 1);
      const id = JSON.stringify([entry.sourceFile, position, entry.title]);
      foldIds.set(entry, id);
      currentIds.add(id);
    }
    // A server refresh can update actions without changing their project.
    for (const id of previousIds) if (!currentIds.has(id)) forget(id);
    previousIds = currentIds;
    if (!header.isConnected) container.replaceChildren(header);
    container.querySelector(".view-nav")?.remove();
    container.querySelector(".projects")?.remove();
    const list = document.createElement("section");
    list.className = "projects";
    const filter = button(t("needsAttention") + " · " + index.needsAttention.length, "project-filter", () => {
      attention = !attention;
      update();
    });
    filter.classList.toggle("has-attention", index.needsAttention.length > 0);
    const rows = document.createElement("div");
    const toolbar = document.createElement("div");
    toolbar.className = "project-toolbar";
    toolbar.append(filter, button("+ " + t("newProject"), "project-new", () => controls.capture()));
    list.append(toolbar, rows);
    container.append(list);
    const filterTags = attachViewFilters(nav, header, t("searchProjects"), selected, update);

    function fold(id: string, initial: boolean) {
      const node = document.createElement("details");
      node.open = changedFolds.has(id) ? !initial : initial;
      folds.set(id, { node, initial });
      return node;
    }

    const now = new Date();
    const titleCounts = new Map<string, number>();
    for (const p of index.projects) titleCounts.set(name(p.entry), (titleCounts.get(name(p.entry)) ?? 0) + 1);

    function projectRow(p: Project) {
      const entry = p.entry;
      const id = foldIds.get(entry)!;
      const node = fold(id, false);
      node.className = "project-row";
      node.dataset.project = key(entry);
      const summary = document.createElement("summary");
      const title = label(entry, "project-title");
      const options = [
        button(t("editProject"), "project-edit-outcome", () => controls.edit(entry)),
        button(t("showDocument"), "project-document", () => controls.document(entry)),
      ];
      if (entry.todo) options.push(button(t(isClosedTask(entry.todo) ? "markNotDone" : "completeProject"),
        "project-complete", () => controls.toggle(entry)));
      const more = menu("···", "project-more", options);
      more.firstElementChild!.setAttribute("aria-label", t("moreOptions") + " · " + name(entry));
      const meta = label("", "project-summary-meta");
      const counts = count(p);
      if (counts) meta.append(label(counts, "project-count"));
      if (p.events.length) meta.append(label(eventCount(p), "project-event-count"));
      const status = reason(p);
      if (status) meta.append(label(status, p.review?.needsAttention ? "project-attention" : "project-meta"));
      summary.append(withDescription(title, entry, "project"), more, meta);
      summary.onclick = event => {
        if (event.target instanceof Element && event.target.closest("button")) {
          event.preventDefault();
          event.stopPropagation();
        }
      };
      const names = new Set([entry.todo === "WAITING" && entry.waitingFor,
        ...p.waiting.map(a => a.waitingFor)].filter(Boolean));
      const waiting = names.size ? t("waitingFor") + " " + [...names].join(", ") : null;
      const laterDate = index.laterDate(entry);
      const extra = [entry.customStatus, waiting, ...dates(projectPlans(entry), laterDate, now), p.owner && name(p.owner)];
      if (titleCounts.get(name(entry))! > 1) extra.push(entry.sourceFile || t("documentLabel"));
      if (p.blockedBy) {
        const blocker = index.project(p.blockedBy.sourceFile, p.blockedBy.sourceLineNumber)!;
        extra.push(name(p.blockedBy) + " · " + t(groups.find(([state]) => state === blocker.state)![1]));
      }
      if (extra.some(Boolean)) meta.append(label(extra.filter(Boolean).join(" · "), "project-meta"));
      node.append(summary);
      const content = document.createElement("div");
      content.className = "project-content";
      function section(title: string) {
        const section = document.createElement("section");
        const heading = document.createElement("h3");
        heading.textContent = title;
        section.append(heading);
        content.append(section);
        return section;
      }
      const history: HTMLDetailsElement[] = [];
      for (const state of [...TASK_STATES, "later"] as const) {
        const actions = p.actions.filter(action => {
          const status = index.effectiveState(action);
          return ((status === "NEXT" || status === "TODO") && index.laterDate(action) ? "later" : status) === state;
        });
        if (!actions.length) continue;
        const title = state === "later" ? t("later") : state === "NEXT" ? t("projectNextActions")
          : state === "TODO" ? t("projectOtherActions") : taskGroupLabel(state);
        let group: HTMLElement;
        if (state === "MAYBE" || (state !== "later" && isClosedTask(state))) {
          const list = fold(state + id, false);
          const heading = document.createElement("summary");
          heading.textContent = title + " · " + actions.length;
          list.append(heading);
          if (state === "MAYBE") content.append(list);
          else history.push(list);
          group = list;
        } else {
          group = section(title);
        }
        for (const { entry, plans } of projectActionRows(actions)) {
          group.append(actionRow(entry, controls, index.effectiveState(entry) !== entry.todo, now, "projects", index.laterDate(entry), plans));
        }
      }
      for (const [title, plans] of [[t("scheduled"), p.scheduled], [t("projectDeadlines"), p.deadlines]] as const) {
        if (!plans.length) continue;
        const group = section(title);
        for (const plan of plans) group.append(planRow(plan, controls, now));
      }
      if (p.events.length) {
        const group = section(t("upcomingEvents"));
        for (const event of p.events) group.append(eventRow(event, controls, now, "projects"));
      }
      if (p.notes.length) {
        const group = section(t("notes"));
        for (const note of p.notes) group.append(noteRow(note, controls, "projects"));
      }
      if (p.subprojects.length) {
        const group = section(t("subprojects"));
        for (const child of p.subprojects) group.append(button(child, "project-link", () => update(child)));
      }
      content.append(...history);
      content.append(button("+ " + t("projectAdd"), "project-add", () => controls.capture(entry)));
      node.append(content);
      return node;
    }

    function update(target?: OrgEntry) {
      if (target) {
        attention = false;
        selected.clear();
        const input = header.querySelector("input");
        if (input?.value) {
          input.value = "";
          header.querySelector<HTMLButtonElement>(".search-clear")!.hidden = true;
        }
      }
      filter.setAttribute("aria-pressed", String(attention));
      const words = header.querySelector("input")?.value.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
      const candidates = (attention ? index.needsAttention : index.projects)
        .filter(p => words.every(word => name(p.entry).toLowerCase().includes(word)));
      const tagged = filterTags(candidates.map(p => p.entry));
      const matches = candidates.filter(p => tagged.has(p.entry));
      rememberFolds();
      rows.replaceChildren();
      if (!matches.length) rows.textContent = t(index.projects.length ? "noMatches" : "noProjects");
      for (const [state, title] of groups) {
        const members = matches.filter(p => p.state === state);
        if (!members.length) continue;
        const group = fold(state, state !== "completed" && state !== "cancelled");
        group.className = "project-group";
        if (words.length || attention || selected.size) {
          group.open = true;
          folds.delete(state); // Temporary expansion while filtering.
        }
        const heading = document.createElement("summary");
        heading.textContent = t(title) + " · " + members.length;
        group.append(heading);
        rows.append(group);
        for (const project of members) {
          const row = projectRow(project);
          group.append(row);
          if (project.entry === target) {
            group.open = row.open = true;
            const summary = row.querySelector("summary")!;
            summary.focus();
            summary.scrollIntoView?.({ block: "center" });
          }
        }
      }
    }
    update(reveal);
  }
  return { render: renderProjects, rememberFolds };
}

export function offerPossibilities(project: Project, ideas: readonly OrgEntry[], move: (lines: number[]) => void) {
  const dialog = document.createElement("dialog");
  dialog.className = "agenda-help project-possibilities";
  dialog.setAttribute("aria-labelledby", "possibilities-title");
  const header = document.createElement("header");
  const title = document.createElement("h2");
  title.id = "possibilities-title";
  title.textContent = name(project.entry) + " · " + possibilities(project.somedayCount);
  header.append(title);
  const hint = document.createElement("p");
  hint.textContent = t("possibilityHint");
  dialog.append(header, hint);
  const keep = button(t("keepInProject"), "keep-ideas", () => dialog.close());
  const transfer = button(t("movePossibilities"), "move-ideas", () => {
    dialog.close();
    move(ideas.filter((_, i) => checks[i].checked).map(a => a.sourceLineNumber));
  });
  transfer.disabled = true;
  const checks = ideas.map(idea => {
    const row = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.onchange = () => { transfer.disabled = !checks.some(c => c.checked); };
    row.append(check, name(idea));
    dialog.append(row);
    return check;
  });
  const footer = document.createElement("footer");
  footer.append(keep, transfer);
  dialog.append(footer);
  dialog.onkeydown = event => event.stopPropagation();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
