import { t, taskStateLabel } from "../i18n.ts";
import { TASK_STATES, type OrgEntry } from "../org/model.ts";
import { visibleTitle } from "../org/title.ts";
import type { RefileAction } from "../org/sourceEdit.ts";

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

export function inboxNavigation(count: number, active: boolean, navigate: (active: boolean) => void) {
  const nav = document.createElement("nav");
  nav.className = "view-nav";
  const agenda = button(t("agendaView"), () => navigate(false));
  const inbox = button(t("inbox") + " · " + count, () => navigate(true));
  inbox.className = "inbox-link";
  (active ? inbox : agenda).setAttribute("aria-current", "page");
  nav.append(agenda, inbox);
  return nav;
}

interface Actions {
  capture(): void;
  edit(line: number): void;
  destinations(): Destination[];
  datePicker(input: HTMLInputElement, label: string): HTMLElement;
  timestamp(raw: string): string | null;
  move(line: number, file: string, action: RefileAction): void;
  captureFile: string;
}

export function renderInbox(container: HTMLElement, items: readonly (readonly OrgEntry[])[], actions: Actions) {
  const header = document.createElement("header");
  header.className = "agenda-header";
  const title = document.createElement("h1");
  title.textContent = t("inbox");
  header.append(title, button("+ " + t("quickTaskCapture"), actions.capture));
  const list = document.createElement("section");
  list.className = "inbox-list";
  container.replaceChildren(header, list);
  if (!items.length) list.textContent = t("emptyInbox");
  for (const group of items) {
    const row = document.createElement("article");
    const root = group[0];
    for (const entry of group) {
      const line = document.createElement("div");
      line.style.marginInlineStart = Math.min(5, entry.level - root.level) + "rem";
      const edit = button(visibleTitle(entry) || entry.title || "…", () => actions.edit(entry.sourceLineNumber));
      edit.className = "inbox-title";
      line.append(edit);
      const meta = [entry.todo && taskStateLabel(entry.todo), entry.priority && "[#" + entry.priority + "]",
        ...entry.planning.map(p => p.timestamp.date), ...entry.timestamps.map(ts => [ts.date, ts.startTime].filter(Boolean).join(" ")),
        ...entry.effectiveTags.map(tag => "#" + tag)].filter(Boolean);
      if (meta.length) {
        const info = document.createElement("small");
        info.textContent = meta.join(" · ");
        line.append(info);
      }
      if (entry.body) {
        const body = document.createElement("p");
        body.textContent = entry.body;
        line.append(body);
      }
      row.append(line);
    }
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = t("clarify");
    details.append(summary);
    details.ontoggle = () => {
      if (details.open && !details.querySelector("form")) details.append(clarification(root, actions));
    };
    row.append(details);
    list.append(row);
  }
}

function clarification(entry: OrgEntry, actions: Actions) {
  const form = document.createElement("form");
  const kind = document.createElement("select");
  kind.setAttribute("aria-label", t("clarify"));
  function option(select: HTMLSelectElement, label: string, value: string) {
    const el = document.createElement("option");
    el.textContent = label;
    el.value = value;
    select.append(el);
  }
  for (const state of TASK_STATES) option(kind, taskStateLabel(state), state);
  option(kind, t("typeEvent"), "event");
  option(kind, t("moveTo"), "move");
  kind.value = entry.todo || (entry.timestamps.length ? "event" : "TODO");
  const target = document.createElement("select");
  target.setAttribute("aria-label", t("moveTo"));
  let destinations: Destination[] = [];
  const date = document.createElement("input");
  date.placeholder = t("chooseDate");
  date.setAttribute("aria-label", date.placeholder);
  date.oninput = () => date.setCustomValidity("");
  const picker = actions.datePicker(date, date.placeholder);
  const sync = () => {
    target.hidden = kind.value !== "move";
    if (!target.hidden && !destinations.length) {
      destinations = actions.destinations();
      destinations.forEach(({ label }, i) => option(target, label, String(i)));
    }
    picker.hidden = kind.value !== "event" || !!entry.timestamps.length;
    date.required = !picker.hidden;
    date.disabled = picker.hidden;
  };
  kind.onchange = sync;
  sync();
  const submit = document.createElement("button");
  submit.textContent = t("fileItem");
  form.append(kind, target, picker, submit);
  form.onsubmit = e => {
    e.preventDefault();
    const line = entry.sourceLineNumber;
    const state = TASK_STATES.find(s => s === kind.value);
    if (state) actions.move(line, actions.captureFile, { kind: "task", state });
    else if (kind.value === "move") {
      const { file, parent } = destinations[Number(target.value)];
      actions.move(line, file, { kind: "move", parent });
    } else {
      const timestamp = picker.hidden ? undefined : actions.timestamp(date.value);
      if (timestamp === null) {
        date.setCustomValidity(t("invalidCapture"));
        date.reportValidity();
        return;
      }
      actions.move(line, actions.captureFile, { kind: "event", timestamp });
    }
  };
  return form;
}
