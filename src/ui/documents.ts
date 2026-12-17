import { attachDocumentSearch } from "./documentSearch.ts";
import { formatDayMonth } from "../dateLabels.ts";
import { toDate } from "../org/timestamp.ts";
import { t, taskStateLabel } from "../i18n.ts";
import { description, slice, type Heading, type OrgDocument } from "../org/document.ts";
import type { OrgEntry } from "../org/model.ts";

export interface DocumentSource {
  readonly doc: OrgDocument;
  readonly entries: readonly OrgEntry[];
}

function textBlock(parent: HTMLElement, kind: string, text: string) {
  const block = document.createElement(kind === "literal" ? "pre" : "div");
  block.className = "document-" + kind;
  block.textContent = text;
  parent.append(block);
}

// Only replace a whole, standalone date. Keep compound planning lines,
// ranges, inline prose and recurrence syntax readable in their original form.
function standaloneDates(doc: OrgDocument, heading: Heading, entry: OrgEntry) {
  const labels = new Map<number, string>();
  const dates = [...entry.timestamps, ...entry.planning.map(p => p.timestamp)];
  const byOffset = new Map(dates.map(ts => [ts.offset, ts]));
  for (const stamp of heading.stamps) {
    const ts = byOffset.get(stamp.start);
    if (!ts || ts.repeater || ts.endDate || stamp.line.text.trim() !== slice(doc.source, stamp.field)) continue;
    const date = toDate(ts);
    const prefix = stamp.context === "deadline" ? t("deadlineField") : stamp.context === "scheduled" ? t("scheduled") : "";
    const time = [ts.startTime, ts.endTime].filter(Boolean).join("–");
    labels.set(stamp.line.number, [prefix, formatDayMonth(date), date.getFullYear(), time].filter(Boolean).join(" "));
  }
  return labels;
}

// Keep prose, lists and blank lines together. Only the parser can identify
// where a drawer or literal block ends, including heading-like text inside.
function renderSection(parent: HTMLElement, doc: OrgDocument, start: number, end: number, heading?: Heading, entry?: OrgEntry) {
  const dates = heading?.stamps.length && entry ? standaloneDates(doc, heading, entry) : undefined;
  let prose: string[] = [];
  function flush() {
    while (prose.length && !prose.at(-1)!.trim()) prose.pop();
    if (prose.length) textBlock(parent, "prose", prose.join("\n"));
    prose = [];
  }
  for (let i = start; i < end; i++) {
    const { kind, line, container } = doc.elements[i];
    const date = dates?.get(line.number);
    if (date) {
      flush();
      textBlock(parent, "planning", date);
      continue;
    }
    if (kind === "comment") continue;
    if (kind === "keyword") {
      const title = /^\s*#\+title:\s*(.+)/i.exec(line.text);
      if (title) {
        flush();
        textBlock(parent, "title", title[1]);
      }
      continue;
    }
    if (container?.open === line && container.close) {
      flush();
      const contents = doc.source.slice(line.end, container.close.start).trimEnd();
      if (container.kind === "drawer") {
        const drawer = document.createElement("details");
        drawer.className = "document-drawer";
        const label = document.createElement("summary");
        label.textContent = container.name.toUpperCase();
        drawer.append(label);
        textBlock(drawer, "literal", contents);
        parent.append(drawer);
      } else if (heading?.descriptions.includes(container)) {
        textBlock(parent, "prose", description(doc, container));
      } else if (container.name !== "comment") {
        textBlock(parent, ["quote", "verse", "center"].includes(container.name) ? "prose" : "literal", contents);
      }
      i = container.close.number - 1;
    } else if (kind === "table" || kind === "fixed") {
      flush();
      const from = line.start;
      while (i + 1 < end && doc.elements[i + 1].kind === kind) i++;
      textBlock(parent, "literal", doc.source.slice(from, doc.elements[i].line.contentEnd));
    } else if (kind === "planning") {
      flush();
      textBlock(parent, "planning", line.text);
    } else if (prose.length || kind !== "blank") {
      prose.push(line.text);
    }
  }
  flush();
}

function editButton(entry: OrgEntry, edit: (entry: OrgEntry) => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "document-edit";
  button.title = t(entry.todo ? "editTask" : "editEvent");
  button.setAttribute("aria-label", button.title + " · " + entry.title);
  button.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4"/></svg>';
  button.onclick = () => edit(entry);
  return button;
}

/** Fold preferences live only for this page. Ordinals survive title edits
 * and inserted body lines. All editor addresses come from the fresh entry. */
export function createDocumentReader() {
  const folds = new Map<string, boolean>();
  function fold(key: string, label: string, expanded: boolean) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = label;
    details.append(summary);
    details.open = folds.get(key) ?? expanded;
    details.ontoggle = () => {
      if (details.isConnected && !details.closest(".is-searching")) folds.set(key, details.open);
    };
    return details;
  }

  return function renderDocuments(container: HTMLElement, nav: HTMLElement, documents: ReadonlyMap<string, DocumentSource>,
    singleName: string, edit: (entry: OrgEntry) => void) {
    const list = document.createElement("section");
    list.className = "documents";
    // Retain the search input and its focus across saves and external edits.
    const header = container.querySelector<HTMLElement>(".document-search") ?? document.createElement("div");
    header.className = "document-search";
    if (!header.isConnected) container.append(header);
    container.querySelector(".view-nav")?.remove();
    container.querySelector(".documents")?.remove();
    container.append(list);
    if (!documents.size) list.textContent = t("noDocuments");
    for (const [file, { doc, entries }] of documents) {
      const fileNode = fold(JSON.stringify([file]), file || singleName || t("documentLabel"), documents.size === 1);
      fileNode.className = "document-file";
      list.append(fileNode);
      renderSection(fileNode, doc, 0, (doc.headings[0]?.line.number ?? doc.elements.length + 1) - 1);
      const parents = new Map<Heading, HTMLElement>();
      const byLine = new Map(entries.map(entry => [entry.sourceLineNumber, entry]));
      for (const [index, h] of doc.headings.entries()) {
        const entry = byLine.get(h.line.number);
        if (!entry) continue;
        const parent = h.parent ? parents.get(h.parent)! : fileNode;
        const section = document.createElement("section");
        section.className = "document-section";
        const label = [h.priority && slice(doc.source, h.priority), entry.title].filter(Boolean).join(" ");
        const node = fold(JSON.stringify([file, index]), label || "…", true);
        const summary = node.querySelector("summary")!;
        if (h.status) {
          const status = document.createElement("span");
          status.className = "document-status";
          status.textContent = entry.todo ? taskStateLabel(entry.todo) : slice(doc.source, h.status);
          summary.prepend(status, " ");
        }
        if (entry.localTags.length) {
          const tags = document.createElement("small");
          tags.textContent = entry.localTags.map(tag => "#" + tag).join(" ");
          summary.append(tags);
        }
        section.append(node);
        if (entry.todo || entry.timestamps.length || entry.planning.length) {
          section.append(editButton(entry, edit));
        }
        parent.append(section);
        parents.set(h, node);
        const end = (doc.headings[index + 1]?.line.number ?? doc.elements.length + 1) - 1;
        renderSection(node, doc, h.line.number, end, h, entry);
      }
      if (fileNode.childElementCount === 1) textBlock(fileNode, "prose", t("emptyDocument"));
    }
    attachDocumentSearch(nav, header, list);
  };
}
