import { t } from "../i18n.ts";
import type { OrgEntry } from "../org/model.ts";
import { attachViewFilters } from "./render.ts";

interface Branch {
  node: HTMLDetailsElement;
  parent?: Branch;
  entry?: OrgEntry;
  open: boolean;
  text: Text[];
  content: string;
}

// Each piece of visible text belongs to its nearest fold. In particular,
// siblings cannot supply different words of the same multi-word match.
function indexBranches(list: HTMLElement, headings: ReadonlyMap<HTMLDetailsElement, OrgEntry>) {
  const branches = new Map<HTMLDetailsElement, Branch>();
  for (const node of list.querySelectorAll("details")) {
    const ancestor = node.parentElement?.closest("details");
    const parent = ancestor ? branches.get(ancestor) : undefined;
    branches.set(node, { node, parent, entry: headings.get(node) ?? parent?.entry,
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

export function attachDocumentSearch(nav: HTMLElement, header: HTMLElement, list: HTMLElement,
  headings: ReadonlyMap<HTMLDetailsElement, OrgEntry>, selected: Set<string>, syncMoves: () => void) {
  let branches: Branch[] | undefined;
  const undo: (() => void)[] = [];
  function update() {
    const query = header.querySelector<HTMLInputElement>("input")?.value ?? "";
    const words = searchTerms(query);
    const searching = !!words.length || !!selected.size;
    for (const restore of undo) restore();
    undo.length = 0;
    if (!searching) {
      filterTags(headings.values());
      if (!branches) return;
    }
    branches ??= indexBranches(list, headings);
    list.classList.toggle("is-searching", searching);
    const visible = new Set<Branch>();
    const matches = new Set<Branch>();
    if (searching) {
      const candidates = branches.filter(branch => words.every(word => branch.content.includes(word)));
      const tagged = filterTags(candidates.flatMap(branch => branch.entry ? [branch.entry] : []));
      const pattern = words.length && new RegExp(words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "giu");
      for (const branch of candidates) {
        if (selected.size && (!branch.entry || !tagged.has(branch.entry))) continue;
        matches.add(branch);
        if (pattern) for (const text of branch.text) highlight(text, pattern, undo);
        for (let p: Branch | undefined = branch; p && !visible.has(p); p = p.parent) visible.add(p);
      }
    }
    for (const branch of branches) {
      const { node } = branch;
      const row = node.parentElement!.classList.contains("document-section") ? node.parentElement! : node;
      row.hidden = searching && !visible.has(branch);
      node.classList.toggle("search-path", visible.has(branch) && !matches.has(branch));
      const expand = searching && (words.length || !node.classList.contains("document-drawer"));
      node.open = expand ? visible.has(branch) : branch.open;
    }
    syncMoves();
    const empty = searching && !visible.size;
    const status = header.querySelector(".search-status") ?? fallback;
    list.hidden = empty && status !== fallback;
    fallback.hidden = status !== fallback || !empty;
    status.textContent = empty ? t("noMatches") : "";
    if (!searching) branches = undefined;
  }

  const filterTags = attachViewFilters(nav, header, t("searchDocuments"), selected, update);
  const fallback = document.createElement("p");
  fallback.hidden = true;
  fallback.setAttribute("role", "status");
  list.append(fallback);
  update();
  return () => {
    if (!list.classList.contains("is-searching")) return;
    selected.clear();
    const input = header.querySelector<HTMLInputElement>("input");
    if (input) {
      input.value = "";
      input.dispatchEvent(new Event("input"));
    } else update();
  };
}

export function searchTerms(query: string) {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}
