import { t, taskStateLabel } from "../i18n.ts";
import type { OrgEntry } from "../org/model.ts";
import { visibleTitle } from "../org/title.ts";

export interface Destination {
  file: string;
  parent: number | null;
  label: string;
}

function button(label: string, click: () => void) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = label;
  el.onclick = click;
  return el;
}

export function renderInbox(container: HTMLElement, items: readonly (readonly OrgEntry[])[], open: (line: number) => void) {
  const list = document.createElement("section");
  list.className = "inbox-list";
  container.replaceChildren(list);
  if (!items.length) list.textContent = t("emptyInbox");
  for (const group of items) {
    const row = document.createElement("article");
    const root = group[0];
    for (const entry of group) {
      const line = button("", () => open(entry.sourceLineNumber));
      line.className = "inbox-row";
      line.style.setProperty("--indent", Math.min(5, entry.level - root.level) + "rem");
      const title = document.createElement("span");
      title.className = "inbox-title";
      title.textContent = visibleTitle(entry) || entry.title || "…";
      line.append(title);
      const meta = [entry.todo && taskStateLabel(entry.todo), entry.priority && "[#" + entry.priority + "]",
        ...entry.planning.map(p => p.timestamp.date), ...entry.timestamps.map(ts => [ts.date, ts.startTime].filter(Boolean).join(" ")),
        ...entry.effectiveTags.map(tag => "#" + tag)].filter(Boolean);
      if (meta.length) {
        const info = document.createElement("small");
        info.textContent = meta.join(" · ");
        line.append(info);
      }
      if (entry.body) {
        const body = document.createElement("span");
        body.className = "inbox-description";
        body.textContent = entry.body;
        line.append(body);
      }
      row.append(line);
    }
    list.append(row);
  }
}
