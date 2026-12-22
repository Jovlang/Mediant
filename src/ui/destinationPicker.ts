import { t } from "../i18n.ts";
import type { Destination } from "./inbox.ts";
import { searchTerms } from "./documentSearch.ts";

export interface Target extends Destination {
  project?: boolean;
  title: string;
  context: string;
  ancestor: number | null;
}

function match(text: string, word: string) {
  if (text === word) return 0;
  if (text.startsWith(word)) return 1;
  if (text.includes(word)) return 2;
  return Infinity;
}

function button(text: string, label: string, action: () => void) {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = text;
  node.setAttribute("aria-label", label);
  node.onclick = action;
  return node;
}

export function createDestinationPicker(onChange: () => void, projectTrigger: HTMLButtonElement) {
  const container = document.createElement("div");
  container.className = "add-field inbox-destination";
  const label = document.createElement("label");
  label.className = "add-label";
  label.textContent = t("moveTo");
  const trigger = button("", t("moveTo"), () => show(!!selected?.project));
  trigger.id = label.htmlFor = "inbox-destination";
  trigger.className = "add-input";
  trigger.setAttribute("aria-haspopup", "dialog");
  const dialog = document.createElement("dialog");
  dialog.className = "destination-picker";
  dialog.setAttribute("aria-label", t("moveTo"));
  const header = document.createElement("div");
  const input = document.createElement("input");
  input.type = "search";
  input.id = "add-destination-search";
  input.placeholder = t("searchLocations");
  input.setAttribute("aria-label", input.placeholder);
  input.className = "add-input";
  const back = button("‹", t("back"), () => browse(branch === null ? null : targets[branch].ancestor));
  header.append(back, input, button("×", t("close"), close));
  const announcement = document.createElement("span");
  announcement.setAttribute("role", "status");
  announcement.className = "destination-status";
  const list = document.createElement("div");
  list.className = "destination-results";
  dialog.append(header, list, announcement);
  container.append(label, trigger);

  let projectsOnly = false;
  let targets: Target[] = [];
  let preferred = "";
  let selected: Target | undefined;
  let branch: number | null = null;
  let recent: Target[] = [];
  let results: Target[] = [];
  let active = 0;
  const ids = new Map<Target, number>();
  const children = new Map<number | null, Target[]>();
  let index: { target: Target; title: string; context: string }[] = [];

  const projectContexts = new Map<Target, string>();
  function display(target?: Target) {
    selected = target;
    label.textContent = t(target?.project ? "belongsTo" : "moveTo");
    trigger.textContent = target
      ? [target.title, projectContexts.get(target) ?? target.context].filter(Boolean).join(" · ")
      : t("selectLocation");
    trigger.setAttribute("aria-label", label.textContent + " · " + trigger.textContent);
  }

  function open() {
    show(false);
  }

  function show(onlyProjects: boolean) {
    projectsOnly = onlyProjects;
    const prompt = t(projectsOnly ? "belongsTo" : "searchLocations");
    dialog.setAttribute("aria-label", projectsOnly ? prompt : t("moveTo"));
    input.placeholder = prompt;
    input.setAttribute("aria-label", prompt);
    children.clear();
    ids.clear();
    index = targets.map((target, id) => {
      ids.set(target, id);
      const group = children.get(target.ancestor) ?? [];
      group.push(target);
      children.set(target.ancestor, group);
      return { target, title: target.title.toLowerCase(), context: target.parent === null ? "" : target.context.toLowerCase() };
    });
    if (projectsOnly) index = index.filter(item => item.target.project);
    dialog.showModal();
    browse(null);
  }

  function close() {
    dialog.close();
    (container.style.display === "none" ? projectTrigger : trigger).focus();
  }

  function browse(id: number | null) {
    branch = id;
    input.value = "";
    update();
    input.focus();
  }

  function choose(target: Target) {
    recent = [target, ...recent.filter(r => r.file !== target.file || r.parent !== target.parent)].slice(0, 5);
    display(target);
    onChange();
    close();
  }

  function update() {
    const words = searchTerms(input.value);
    back.hidden = branch === null;
    if (words.length) {
      const hits = [];
      for (const { target, title, context } of index) {
        let score = 0;
        for (const word of words) {
          score += Math.min(match(title, word), 6 + match(context, word));
          if (!Number.isFinite(score)) break;
        }
        if (Number.isFinite(score)) hits.push({ target, score });
      }
      results = hits.sort((a, b) => a.score - b.score).map(hit => hit.target);
    } else if (projectsOnly) {
      results = index.map(item => item.target);
    } else if (branch !== null) {
      results = children.get(branch) ?? [];
    } else {
      const roots = children.get(null) ?? [];
      // A move can shift its own parent. Only suggest an unambiguous
      // path after a shift, and always select the current snapshot's row.
      const used = recent.flatMap(r => {
        const matches = targets.filter(target => target.file === r.file && target.label === r.label);
        return matches.length === 1 ? matches : matches.filter(target => target.parent === r.parent);
      });
      results = [...new Set([...used, ...roots.filter(r => r.file === preferred), ...roots])];
    }
    active = 0;
    list.replaceChildren();
    list.scrollTop = 0;
    if (!results.length) list.textContent = t("noMatches");
    announcement.textContent = list.textContent;
    appendBatch();
    highlight(0);
  }

  function appendBatch() {
    const start = list.childElementCount;
    for (const target of results.slice(start, start + 50)) {
      const row = document.createElement("div");
      const detail = projectsOnly ? projectContexts.get(target) : target.context;
      const pick = button(target.title, [target.title, detail].filter(Boolean).join(" · "), () => choose(target));
      pick.className = "destination-choice";
      const context = document.createElement("small");
      if (detail) {
        context.textContent = detail;
        pick.append(context);
      }
      row.append(pick);
      const id = ids.get(target)!;
      if (!projectsOnly && children.has(id)) row.append(button("›", t("browse") + " " + target.title, () => browse(id)));
      list.append(row);
    }
  }

  function highlight(next: number) {
    if (next < 0 || next >= results.length) return;
    list.children[active]?.classList.remove("active");
    active = next;
    if (active >= list.childElementCount) appendBatch();
    const row = list.children[active];
    row.classList.add("active");
    announcement.textContent = row.firstElementChild!.getAttribute("aria-label");
    row.scrollIntoView?.({ block: "nearest" });
  }

  list.onscroll = () => {
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 100) appendBatch();
  };
  input.oninput = e => { e.stopPropagation(); update(); };
  input.onchange = e => e.stopPropagation();
  dialog.onclick = e => { if (e.target === dialog) close(); };
  dialog.oncancel = e => { e.preventDefault(); close(); };
  dialog.onkeydown = e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === "Escape") close();
    else if (e.target !== input) return;
    else if (e.key === "ArrowDown") highlight(active + 1);
    else if (e.key === "ArrowUp") highlight(active - 1);
    else if (e.key === "Enter") {
      if (results[active]) choose(results[active]);
    } else return;
    e.preventDefault();
  };

  return {
    container, dialog, trigger, open, display, isProject: () => !!selected?.project, openProjects: () => show(true),
    selected(): Destination | undefined {
      if (!selected) return;
      const { file, parent, label } = selected;
      return { file, parent, label };
    },
    outlineIndex() {
      return targets.filter(t => t.file === selected?.file).findIndex(t => t === selected);
    },
    reset(items: Target[], file: string, saved?: Destination) {
      if (dialog.open) dialog.close();
      targets = items;
      projectContexts.clear();
      // Prefer a parent project name before showing document context.
      const parents: string[] = [];
      const count = new Map<string, number>();
      const names = new Map<string, number>();
      const paths = new Map<string, number>();
      for (const item of items) {
        const parent = item.ancestor;
        const owner = parent === null ? "" : items[parent].project ? items[parent].title : parents[parent];
        parents.push(owner);
        if (!item.project) continue;
        const pair = JSON.stringify([owner, item.title]);
        count.set(pair, (count.get(pair) ?? 0) + 1);
        names.set(item.title, (names.get(item.title) ?? 0) + 1);
        paths.set(item.label, (paths.get(item.label) ?? 0) + 1);
      }
      for (const [i, item] of items.entries()) {
        if (!item.project) continue;
        const owner = parents[i];
        const distinct = owner && count.get(JSON.stringify([owner, item.title])) === 1;
        let detail = names.get(item.title) === 1 ? "" : distinct ? owner : item.context;
        if (paths.get(item.label)! > 1) detail += " · " + item.parent;
        projectContexts.set(item, detail);
      }
      preferred = file;
      display(items.find(item => saved
        ? item.file === saved.file && item.parent === saved.parent && item.label === saved.label
        : item.file === file && item.parent === null));
    },
  };
}
