import { inlineObjects, slice } from "../org/document.ts";

function webLink(target: string, label = target) {
  if (!/^https?:\/\//i.test(target) || !URL.canParse(target)) return;
  const link = document.createElement("a");
  link.href = target;
  link.textContent = label;
  link.title = target;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function appendPlain(fragment: DocumentFragment, text: string) {
  let from = 0;
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'\[\]]+/gi)) {
    let url = match[0].replace(/[.,;:!?]+$/, "");
    if (url.endsWith(")") && !url.includes("(")) url = url.slice(0, -1);
    const link = webLink(url);
    if (!link) continue;
    fragment.append(text.slice(from, match.index), link);
    from = match.index! + url.length;
  }
  fragment.append(text.slice(from));
}

export function linkedText(text: string, documents?: {
  files: ReadonlyMap<string, HTMLDetailsElement>;
  clearFilters: () => void;
}) {
  function orgLink(raw: string) {
    const match = /^\[\[([^\]]+)\](?:\[([^\]]*)\])?\]$/.exec(raw);
    if (!match) return raw;
    const [, target, label] = match;
    const file = /^(?:file:|file:\.\/|\.\/)([^/\\]+\.org)$/i.exec(target)?.[1];
    if (!file) return webLink(target, label || target) ?? raw;
    if (!documents) return raw;
    const node = documents.files.get(file);
    if (!node) return raw;
    const link = document.createElement("a");
    link.href = "#" + node.id;
    link.title = file;
    link.textContent = label || file;
    link.onclick = event => {
      event.preventDefault();
      documents.clearFilters();
      node.open = true;
      const summary = node.querySelector("summary")!;
      summary.focus();
      summary.scrollIntoView?.({ block: "start" });
    };
    return link;
  }

  const fragment = document.createDocumentFragment();
  let from = 0;
  for (const object of inlineObjects(text)) {
    appendPlain(fragment, text.slice(from, object.start));
    const raw = slice(text, object);
    fragment.append(object.kind === "link" ? orgLink(raw) : raw);
    from = object.end;
  }
  appendPlain(fragment, text.slice(from));
  return fragment;
}

export function linkDocuments(list: HTMLElement, files: ReadonlyMap<string, HTMLDetailsElement>, clearFilters: () => void) {
  // Work on displayed text before search indexes it. Skip file names, drawers
  // and literal blocks, and only recognize bare URLs outside Org objects.
  const walker = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (/\[\[|https?:\/\//i.test(node.textContent!) &&
        node.parentElement?.closest(".document-section > details > summary, .document-prose, .document-title")) {
      nodes.push(node as Text);
    }
  }
  for (const node of nodes) node.replaceWith(linkedText(node.data, { files, clearFilters }));
}
