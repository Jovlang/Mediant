import type { Project, ProjectIndex, ProjectState } from "../agenda/model.ts";
import { outstandingPlan } from "../agenda/planning.ts";
import { formatDayMonth } from "../dateLabels.ts";
import { t, taskStateLabel, type MessageKey } from "../i18n.ts";
import { isClosedTask, type OrgEntry } from "../org/model.ts";
import { visibleTitle } from "../org/title.ts";
import { createSearchToggle } from "./render.ts";

const groups: readonly [ProjectState, MessageKey][] = [
  ["active", "projectActive"], ["upcoming", "projectUpcoming"], ["waiting", "taskStateWaiting"],
  ["someday", "someday"], ["custom", "projectOther"], ["completed", "taskStateDone"],
  ["cancelled", "taskStateCancelled"],
];

interface Controls {
  capture(project: boolean, parent?: OrgEntry): void;
  edit(entry: OrgEntry): void;
  toggle(entry: OrgEntry): void;
  makeNext(entry: OrgEntry): void;
  document(entry: OrgEntry): void;
}

function button(label: string, className: string, click: () => void) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = label;
  node.onclick = click;
  return node;
}

function label(text: string, className: string) {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
}

function name(entry: OrgEntry) {
  return visibleTitle(entry) || "…";
}

function dateLabel(date: Date) {
  return formatDayMonth(date) + (date.getFullYear() === new Date().getFullYear() ? "" : " " + date.getFullYear());
}

function dates(entry: OrgEntry) {
  return entry.planning.flatMap(plan => {
    const slot = outstandingPlan(entry, plan.timestamp);
    if (!slot) return [];
    return [t(plan.kind === "scheduled" ? "scheduled" : "deadlineField") + " " + dateLabel(slot.date)];
  });
}

function reason(p: Project) {
  switch (p.review?.reason) {
    case "next": return t("taskStateNext") + " · " + p.nextCount;
    case "no-next": return t("noNext");
    case "empty": return t("noActions");
    case "review-outcome": return t("reviewOutcome");
    case "subprojects": return t("subprojects") + " · " + p.subprojects.length;
    case "scheduled": return t("scheduled") + " " + dateLabel(new Date(p.earliestStart + "T00:00:00"));
    case "waiting": return t("taskStateWaiting");
  }
}

function count(p: Project) {
  return p.openCount === 1 ? t("oneAction") : t("actionCount", { n: p.openCount });
}

export function agendaProjectLink(index: ProjectIndex, entry: OrgEntry, title: HTMLElement,
  open: (project: OrgEntry, link: HTMLButtonElement) => void) {
  const project = entry.isProject ? entry : index.membership(entry.sourceFile, entry.sourceLineNumber)?.owner;
  if (!project) return;
  const summary = index.project(project.sourceFile, project.sourceLineNumber)!;
  const link = button(entry.isProject ? count(summary) : name(project), "project-link", () => open(project, link));
  link.dataset.origin = JSON.stringify([entry.sourceFile, entry.sourceLineNumber, title.dataset.appearance, title.dataset.baseDate]);
  link.setAttribute("aria-label", [t("projects"), name(project), count(summary)].join(" · "));
  return link;
}

function actionRow(entry: OrgEntry, controls: Controls) {
  const row = document.createElement("div");
  row.className = "project-action";
  const toggle = button(taskStateLabel(entry.todo!), "project-toggle", () => controls.toggle(entry));
  toggle.setAttribute("aria-label", t(isClosedTask(entry.todo) ? "markNotDone" : "markDone") + " · " + name(entry));
  row.append(toggle, button(name(entry), "project-edit", () => controls.edit(entry)));
  const info = [entry.todo === "WAITING" && entry.waitingFor, ...dates(entry)].filter(Boolean);
  if (info.length) row.append(label(info.join(" · "), "project-meta"));
  if (entry.todo === "TODO") row.append(button(t("makeNext"), "project-next", () => controls.makeNext(entry)));
  return row;
}

function key(entry: OrgEntry) {
  return JSON.stringify([entry.sourceFile, entry.sourceLineNumber]);
}

export function createProjectsView() {
  const changedFolds = new Set<string>();
  let lastIndex: ProjectIndex | undefined;
  const header = document.createElement("div");
  header.className = "document-search";
  let attention = false;

  function invalidate(file: string) {
    for (const { entry } of lastIndex?.projects ?? []) {
      if (entry.sourceFile !== file) continue;
      changedFolds.delete(key(entry));
      changedFolds.delete("history" + key(entry));
    }
  }

  function renderProjects(container: HTMLElement, nav: HTMLElement, index: ProjectIndex,
    controls: Controls, reveal?: OrgEntry) {
    if (lastIndex && lastIndex !== index) {
      for (const { entry } of lastIndex.projects) {
        const current = index.project(entry.sourceFile, entry.sourceLineNumber);
        if (!current || current.entry.title !== entry.title) {
          changedFolds.delete(key(entry));
          changedFolds.delete("history" + key(entry));
        }
      }
    }
    lastIndex = index;
    if (!header.isConnected) container.replaceChildren(header);
    container.querySelector(".view-nav")?.remove();
    container.querySelector(".projects")?.remove();
    const list = document.createElement("section");
    list.className = "projects";
    const filter = button(t("needsAttention") + " · " + index.needsAttention.length, "project-filter", () => {
      attention = !attention;
      update();
    });
    const rows = document.createElement("div");
    const search = createSearchToggle(header, () => update());
    const toolbar = document.createElement("div");
    toolbar.className = "project-toolbar";
    toolbar.append(filter, button("+ " + t("newProject"), "project-new", () => controls.capture(true)));
    list.append(toolbar, rows);
    container.append(list);
    nav.insertBefore(search, nav.querySelector(".inbox-capture"));

    function fold(id: string, initial: boolean) {
      const node = document.createElement("details");
      node.open = changedFolds.has(id) ? !initial : initial;
      node.ontoggle = () => {
        if (!node.isConnected) return;
        if (node.open === initial) changedFolds.delete(id);
        else changedFolds.add(id);
      };
      return node;
    }

    const titleCounts = new Map<string, number>();
    for (const p of index.projects) titleCounts.set(name(p.entry), (titleCounts.get(name(p.entry)) ?? 0) + 1);

    function projectRow(p: Project) {
      const entry = p.entry;
      const node = fold(key(entry), false);
      node.className = "project-row";
      node.dataset.project = key(entry);
      const summary = document.createElement("summary");
      summary.append(label(name(entry), "project-title"), label(count(p), "project-count"));
      const status = reason(p);
      if (status) summary.append(label(status, p.review?.needsAttention ? "project-attention" : "project-meta"));
      const names = p.waiting.map(a => a.waitingFor).filter(Boolean);
      const extra = [entry.customStatus, entry.todo === "WAITING" && entry.waitingFor,
        ...new Set(names), ...dates(entry), p.owner && name(p.owner)];
      if (titleCounts.get(name(entry))! > 1) extra.push(entry.sourceFile || t("documentLabel"));
      if (p.blockedBy) {
        const blocker = index.project(p.blockedBy.sourceFile, p.blockedBy.sourceLineNumber)!;
        extra.push(name(p.blockedBy) + " · " + t(groups.find(([state]) => state === blocker.state)![1]));
      }
      if (extra.some(Boolean)) summary.append(label(extra.filter(Boolean).join(" · "), "project-meta"));
      node.append(summary);
      const content = document.createElement("div");
      content.className = "project-content";
      if (entry.body) content.append(label(entry.body, "project-description"));
      const history = fold("history" + key(entry), false);
      const heading = document.createElement("summary");
      history.append(heading);
      for (const action of p.actions) {
        (isClosedTask(action.todo) ? history : content).append(actionRow(action, controls));
      }
      for (const child of p.subprojects) {
        content.append(button(name(child), "project-link", () => update(child)));
      }
      if (history.childElementCount > 1) {
        heading.textContent = t("taskStateDone") + " · " + (history.childElementCount - 1);
        content.append(history);
      }
      const tools = document.createElement("div");
      tools.className = "project-tools";
      tools.append(button(t("addAction"), "project-add-action", () => controls.capture(false, entry)),
        button(t("newSubproject"), "project-add-child", () => controls.capture(true, entry)),
        button(t("editProject"), "project-edit", () => controls.edit(entry)),
        button(t("documents"), "project-document", () => controls.document(entry)));
      if (entry.todo) tools.append(button(t(isClosedTask(entry.todo) ? "markNotDone" : "completeProject"),
        "project-complete", () => controls.toggle(entry)));
      content.append(tools);
      node.append(content);
      return node;
    }

    function update(target?: OrgEntry) {
      if (target) {
        attention = false;
        const input = header.querySelector("input");
        if (input?.value) {
          input.value = "";
          header.querySelector<HTMLButtonElement>(".search-clear")!.hidden = true;
        }
      }
      filter.setAttribute("aria-pressed", String(attention));
      const words = header.querySelector("input")?.value.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
      const matches = (attention ? index.needsAttention : index.projects)
        .filter(p => words.every(word => name(p.entry).toLowerCase().includes(word)));
      rows.replaceChildren();
      if (!matches.length) rows.textContent = t(index.projects.length ? "noMatches" : "noProjects");
      for (const [state, title] of groups) {
        const members = matches.filter(p => p.state === state);
        if (!members.length) continue;
        const group = fold(state, state !== "completed" && state !== "cancelled");
        group.className = "project-group";
        if (words.length || attention) group.open = true;
        const heading = document.createElement("summary");
        heading.textContent = t(title) + " · " + members.length;
        group.append(heading);
        rows.append(group);
        for (const project of members) {
          const row = projectRow(project);
          group.append(row);
          if (project.entry === target) {
            group.open = row.open = true;
            changedFolds.add(key(target));
            const summary = row.querySelector("summary")!;
            summary.focus();
            summary.scrollIntoView?.({ block: "center" });
          }
        }
      }
    }
    update(reveal);
  }
  return { render: renderProjects, invalidate };
}
