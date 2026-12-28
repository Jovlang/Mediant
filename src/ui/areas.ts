import { earliestLabel } from "./earliest.ts";
import { projectPlans } from "../agenda/projects.ts";
import { withDescription } from "./description.ts";
import { buildAreas } from "../agenda/areas.ts";
import type { ProjectIndex } from "../agenda/model.ts";
import { t, taskGroupLabel } from "../i18n.ts";
import type { OrgEntry } from "../org/model.ts";
import { actionRow, button, eventRow, label, menu, name, noteRow, type Controls } from "./projects.ts";

const expanded = new Set<string>();
const folds = new Map<string, HTMLDetailsElement>();

// A completion can replace the list before the browser dispatches toggle.
export function rememberAreaFolds() {
  for (const [id, node] of folds) {
    if (node.open) expanded.add(id);
    else expanded.delete(id);
  }
  folds.clear();
}

function fold(tag: string, group?: string) {
  const id = JSON.stringify([tag, group]);
  const node = document.createElement("details");
  node.open = expanded.has(id);
  folds.set(id, node);
  return node;
}

export function renderAreas(container: HTMLElement, entries: readonly OrgEntry[], index: ProjectIndex,
  today: Date, controls: Controls, actions: {
    project(entry: OrgEntry): void;
    add(tag: string): void;
    declare(): void;
    remove(entry: OrgEntry): void;
  }) {
  rememberAreaFolds();
  const { areas, conflicts } = buildAreas(entries, index, today);
  const list = document.createElement("section");
  list.className = "projects areas";
  const toolbar = document.createElement("header");
  toolbar.className = "project-toolbar";
  const heading = document.createElement("h1");
  heading.textContent = t("areas");
  toolbar.append(heading, button(t("newArea"), "area-new", actions.declare));
  list.append(toolbar);
  if (conflicts.length) {
    list.append(label(t("areaConflict"), "project-attention"));
    for (const entry of conflicts) {
      const text = [entry.areaTag, name(entry), entry.sourceFile, entry.sourceLineNumber].filter(Boolean).join(" · ");
      list.append(button(text, "project-link", () => controls.edit(entry)));
    }
  }

  for (const { entry, tag, groups, projects, events } of areas) {
    const scope = "area:" + tag;
    const card = fold(tag);
    card.className = "project-row";
    const summary = document.createElement("summary");
    const active = projects.filter(p => p.state === "active" && !p.blockedBy);
    const next = groups.get("NEXT")?.length ?? 0;
    const todo = groups.get("TODO")?.length ?? 0;
    const ideas = groups.get("MAYBE")?.length ?? 0;
    const counts = [active.length && t("activeProjects") + " · " + active.length,
      next && (next === 1 ? t("oneNextAction") : t("nextActionCount", { n: next })),
      todo && (todo === 1 ? t("oneTodo") : t("todoCount", { n: todo })),
      events.length && (events.length === 1 ? t("oneEvent") : t("eventCount", { n: events.length })),
      ideas && (ideas === 1 ? t("onePossibility") : t("possibilityCount", { n: ideas }))];
    const more = menu("···", "project-more", [
      button(t("editHeading"), "area-edit", () => controls.edit(entry)),
      button(t("showDocument"), "project-document", () => controls.document(entry)),
      button(t("removeArea"), "area-remove", () => actions.remove(entry)),
    ]);
    more.firstElementChild!.setAttribute("aria-label", t("moreOptions") + " · " + name(entry));
    summary.append(withDescription(label(entry, "project-title"), entry, scope), more);
    summary.onclick = event => {
      if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
    };
    const meta = counts.filter(Boolean).join(" · ");
    if (meta) summary.append(label(meta, "project-summary-meta"));
    const content = document.createElement("div");
    content.className = "project-content";
    function section(title: string, rows: HTMLElement[], foldKey?: string) {
      if (!rows.length) return;
      const group = foldKey ? fold(tag, foldKey) : document.createElement("section");
      const heading = document.createElement(foldKey ? "summary" : "h3");
      heading.textContent = title + " · " + rows.length;
      group.append(heading, ...rows);
      content.append(group);
    }
    section(t("activeProjects"), active.map(p => button(p.entry, "project-link", () => actions.project(p.entry))));
    for (const key of ["NEXT", "TODO", "WAITING", "later", "MAYBE", "notes", "DONE", "CANCELLED"] as const) {
      if (key === "later") section(t("upcomingEvents"), events.map(e => eventRow(e, controls, today, scope)));
      const title = key === "notes" ? t("notes") : key === "later" ? t("areaLater") : taskGroupLabel(key);
      section(title, (groups.get(key) ?? []).map(item => {
        if (key === "notes") return noteRow(item, controls, scope);
        const row = actionRow(item, controls, index.effectiveState(item) !== item.todo, today, scope, index.laterDate(item));
        const owner = index.membership(item.sourceFile, item.sourceLineNumber)?.owner;
        if (owner) row.lastElementChild!.append(button(name(owner), "project-link", () => actions.project(owner)));
        return row;
      }), key !== "NEXT" && key !== "TODO" && key !== "WAITING" ? key : undefined);
    }
    section(t("otherProjects"), projects.filter(p => p.state !== "active" || p.blockedBy)
      .map(p => {
        const link = button(p.entry, "project-link", () => actions.project(p.entry));
        const date = index.laterDate(p.entry);
        if (date) link.append(" · " + earliestLabel(date, projectPlans(p.entry, "scheduled")).label);
        return link;
      }), "otherProjects");
    content.append(button("+ " + t("projectAdd"), "project-add", () => actions.add(tag)));
    card.append(summary, content);
    list.append(card);
  }
  for (const id of expanded) if (!folds.has(id)) expanded.delete(id);
  container.replaceChildren(list);
}
