import { buildAreas } from "../agenda/areas.ts";
import type { ProjectIndex } from "../agenda/model.ts";
import { t, taskStateLabel } from "../i18n.ts";
import { isOrgTag } from "../org/document.ts";
import type { OrgEntry } from "../org/model.ts";
import { actionRow, button, eventRow, label, name, type Controls } from "./projects.ts";

const expanded = new Set<string>();

export function renderAreas(container: HTMLElement, entries: readonly OrgEntry[], index: ProjectIndex,
  today: Date, controls: Controls, actions: {
    project(entry: OrgEntry): void;
    add(tag: string): void;
    declare(tag: string): void;
  }) {
  const { areas, conflicts } = buildAreas(entries, index, today);
  const list = document.createElement("section");
  list.className = "projects areas";
  const toolbar = document.createElement("form");
  toolbar.className = "project-toolbar";
  const tags = new Set(entries.flatMap(e => e.effectiveTags));
  const defined = new Set(entries.map(e => e.areaTag));
  const options = document.createElement("datalist");
  options.id = "area-tags";
  for (const tag of [...tags].sort()) {
    if (defined.has(tag)) continue;
    const option = document.createElement("option");
    option.value = tag;
    options.append(option);
  }
  const input = document.createElement("input");
  input.setAttribute("list", options.id);
  input.placeholder = t("areaPrompt");
  input.setAttribute("aria-label", input.placeholder);
  input.required = true;
  const create = document.createElement("button");
  create.textContent = t("makeArea");
  create.className = "project-new";
  input.oninput = () => input.setCustomValidity("");
  toolbar.onsubmit = event => {
    event.preventDefault();
    const tag = input.value.trim();
    if (!isOrgTag(tag) || defined.has(tag)) {
      input.setCustomValidity(t(defined.has(tag) ? "areaConflict" : "areaPrompt"));
      input.reportValidity();
      return;
    }
    actions.declare(tag);
  };
  toolbar.append(input, options, create);
  list.append(toolbar);
  if (conflicts.length) {
    list.append(label(t("areaConflict"), "project-attention"));
    for (const entry of conflicts) {
      const text = [entry.areaTag, name(entry), entry.sourceFile, entry.sourceLineNumber].filter(Boolean).join(" · ");
      list.append(button(text, "project-link", () => controls.edit(entry)));
    }
  }

  for (const { entry, tag, groups, projects, events } of areas) {
    const card = document.createElement("details");
    card.className = "project-row";
    card.open = expanded.has(tag);
    card.ontoggle = () => {
      if (!card.isConnected) return;
      if (card.open) expanded.add(tag);
      else expanded.delete(tag);
    };
    const summary = document.createElement("summary");
    const active = projects.filter(p => p.state === "active" && !p.blockedBy);
    const next = groups.get("NEXT")?.length ?? 0;
    const ideas = groups.get("SOMEDAY")?.length ?? 0;
    const counts = ["#" + tag, active.length && t("activeProjects") + " · " + active.length,
      next && (next === 1 ? t("oneNextAction") : t("nextActionCount", { n: next })),
      events.length && (events.length === 1 ? t("oneEvent") : t("eventCount", { n: events.length })),
      ideas && (ideas === 1 ? t("onePossibility") : t("possibilityCount", { n: ideas }))];
    summary.append(button(name(entry), "project-title", () => controls.edit(entry)),
      button(t("showDocument"), "project-link", () => controls.document(entry)),
      label(counts.filter(Boolean).join(" · "), "project-summary-meta"));
    const content = document.createElement("div");
    content.className = "project-content";
    if (entry.body) content.append(label(entry.body, "project-description"));
    function section(title: string, rows: HTMLElement[], folded = false) {
      if (!rows.length) return;
      const group = document.createElement(folded ? "details" : "section");
      const heading = document.createElement(folded ? "summary" : "h3");
      heading.textContent = title + " · " + rows.length;
      group.append(heading, ...rows);
      content.append(group);
    }
    section(t("activeProjects"), active.map(p => button(name(p.entry), "project-link", () => actions.project(p.entry))));
    for (const key of ["NEXT", "TODO", "WAITING", "later", "SOMEDAY", "notes", "DONE", "CANCELLED"] as const) {
      if (key === "later") section(t("upcomingEvents"), events.map(e => eventRow(e, controls)));
      const title = key === "notes" ? t("areaNotes") : key === "later" ? t("areaLater") : taskStateLabel(key);
      section(title, (groups.get(key) ?? []).map(item => {
        if (key === "notes") return button(name(item), "project-link", () => controls.document(item));
        const row = actionRow(item, controls, index.effectiveState(item) !== item.todo);
        const owner = index.membership(item.sourceFile, item.sourceLineNumber)?.owner;
        if (owner) row.lastElementChild!.append(button(name(owner), "project-link", () => actions.project(owner)));
        return row;
      }), key !== "NEXT" && key !== "TODO" && key !== "WAITING");
    }
    section(t("otherProjects"), projects.filter(p => p.state !== "active" || p.blockedBy)
      .map(p => button(name(p.entry), "project-link", () => actions.project(p.entry))), true);
    content.append(button("+ " + t("projectAdd"), "project-add", () => actions.add(tag)));
    card.append(summary, content);
    list.append(card);
  }
  container.replaceChildren(list);
}
