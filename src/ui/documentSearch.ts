import { t } from "../i18n.ts";
import { createSearchToggle } from "./render.ts";

interface Branch {
  node: HTMLDetailsElement;
  parent?: Branch;
  open: boolean;
  text: Text[];
  content: string;
}

// Each piece of visible text belongs to its nearest fold. In particular,
// siblings cannot supply different words of the same multi-word match.
function indexBranches(list: HTMLElement) {
  const branches = new Map<HTMLDetailsElement, Branch>();
  for (const node of list.querySelectorAll("details")) {
    const parent = node.parentElement?.closest("details");
    branches.set(node, { node, parent: parent ? branches.get(parent) : undefined,
      open: node.open, text: [], content: "" });
  }
  const walker = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const owner = text.parentElement?.closest("details");
    if (owner) branches.get(owner)!.text.push(text as Text);
  }
  return [...branches.values()].map(branch => {
    branch.content = branch.text.map(text => text.data).join(" ").toLowerCase();
    return branch;
  });
}

function highlight(text: Text, pattern: RegExp, undo: (() => void)[]) {
  let wrapper: HTMLSpanElement | undefined;
  let from = 0;
  for (const match of text.data.matchAll(pattern)) {
    wrapper ??= document.createElement("span");
    const mark = document.createElement("mark");
    mark.textContent = match[0];
    wrapper.append(text.data.slice(from, match.index), mark);
    from = match.index! + match[0].length;
  }
  if (!wrapper) return;
  wrapper.append(text.data.slice(from));
  text.replaceWith(wrapper);
  undo.push(() => wrapper.replaceWith(text));
}

export function attachDocumentSearch(nav: HTMLElement, header: HTMLElement, list: HTMLElement) {
  let branches: Branch[] | undefined;
  const undo: (() => void)[] = [];
  function update() {
    const query = header.querySelector<HTMLInputElement>("input")?.value ?? "";
    const words = searchTerms(query);
    const searching = !!words.length;
    for (const restore of undo) restore();
    undo.length = 0;
    if (!searching && !branches) return;
    branches ??= indexBranches(list);
    list.classList.toggle("is-searching", searching);
    const visible = new Set<Branch>();
    const matches = new Set<Branch>();
    if (searching) {
      const pattern = new RegExp(words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "giu");
      for (const branch of branches) {
        if (!words.every(word => branch.content.includes(word))) continue;
        matches.add(branch);
        for (const text of branch.text) highlight(text, pattern, undo);
        for (let p: Branch | undefined = branch; p && !visible.has(p); p = p.parent) visible.add(p);
      }
    }
    for (const branch of branches) {
      const { node } = branch;
      const row = node.parentElement!.classList.contains("document-section") ? node.parentElement! : node;
      row.hidden = searching && !visible.has(branch);
      node.classList.toggle("search-path", visible.has(branch) && !matches.has(branch));
      node.open = searching ? visible.has(branch) : branch.open;
    }
    const empty = searching && !visible.size;
    list.hidden = empty;
    const status = header.querySelector(".search-status");
    if (status) status.textContent = empty ? t("noMatches") : "";
    if (!searching) branches = undefined;
  }

  const toggle = createSearchToggle(header, update, t("searchDocuments"));
  nav.insertBefore(toggle, nav.querySelector(".inbox-capture"));
  update();
}

export function searchTerms(query: string) {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}
