import { linkedText } from "./documentLinks.ts";
import { t } from "../i18n.ts";
import type { OrgEntry } from "../org/model.ts";
import { visibleTitle } from "../org/title.ts";

// Page-local, like checklist folds. Repeated appearances open independently.
const expanded = new Set<string>();

export function withDescription(title: HTMLElement, entry: OrgEntry, ...appearance: (string | number | undefined)[]) {
  if (!entry.body?.trim()) return title;
  const key = JSON.stringify([entry.sourceFile, entry.sourceLineNumber, ...appearance]);
  const wrapper = document.createElement("span");
  wrapper.className = "described-title";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "description-toggle";
  toggle.title = t("description");
  toggle.setAttribute("aria-label", toggle.title + " · " + visibleTitle(entry));
  const body = document.createElement("span");
  body.className = "item-body";
  function show(open: boolean) {
    toggle.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
    if (open) body.replaceChildren(linkedText(entry.body));
    else body.replaceChildren();
  }
  show(expanded.has(key));
  toggle.onclick = () => {
    if (body.hidden) expanded.add(key);
    else expanded.delete(key);
    show(body.hidden);
  };
  // Reading or selecting text must not edit the row or fold its summary.
  body.onclick = event => {
    if (!(event.target instanceof HTMLAnchorElement)) event.preventDefault();
    event.stopPropagation();
  };
  const line = document.createElement("span");
  line.className = "description-heading";
  line.append(title, toggle);
  wrapper.append(line, body);
  return wrapper;
}
