import { canSwapSiblings, swapSiblingSubtrees } from "../org/sourceEdit.ts";
import { linkDocuments } from "./documentLinks.ts";
import { attachDocumentSearch } from "./documentSearch.ts";
import { formatDayMonth, formatLocalDay } from "../dateLabels.ts";
import { prependPriority } from "./render.ts";
import { closingEndpoint, readTimestamp, toDate, type OrgTimestamp } from "../org/timestamp.ts";
import { getLocale, repeatLabel, t, taskStateLabel } from "../i18n.ts";
import { description, slice, type Heading, type OrgDocument } from "../org/document.ts";
import type { Reminder } from "../org/reminder.ts";
import { taskState, type OrgEntry } from "../org/model.ts";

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

function endpointLabel(ts: OrgTimestamp) {
  const date = toDate(ts);
  const time = [ts.startTime, ts.endTime].filter(Boolean).join("–");
  return [formatDayMonth(date), date.getFullYear(), time].filter(Boolean).join(" ");
}

function reminderLabel(rule: Reminder) {
  if (rule.target === "absolute") {
    return formatLocalDay(rule.date + (rule.time ? " " + rule.time : ""), true);
  }
  const unit = { m: "minute", h: "hour", d: "day" }[rule.unit];
  const amount = new Intl.NumberFormat(getLocale(), { style: "unit", unit, unitDisplay: "long" }).format(rule.amount);
  const before = { event: "beforeEvent", scheduled: "beforeScheduled", deadline: "beforeDeadline",
    earliest: "beforeEarliest" } as const;
  const target = t(before[rule.target]);
  return amount + " " + target[0].toLowerCase() + target.slice(1);
}

// A projected value can only replace its source line when the key is unambiguous.
function documentProperties(heading: Heading, entry: OrgEntry) {
  const waitingFor = entry.todo === "WAITING" && entry.waitingFor;
  const project = entry.isProject && !entry.projectConflict;
  if (!entry.earliest && !entry.reminders && !waitingFor && !project) return;
  // Null marks a property already displayed in the heading.
  const labels = new Map<number, string | null>();
  const properties = heading.drawers.flatMap(drawer => drawer.properties);
  function add(key: string, label: string | null) {
    const matches = properties.filter(prop => prop.key === key);
    if (matches.length === 1) labels.set(matches[0].line.number, label);
  }
  if (project) add("PROJECT", null);
  if (waitingFor) add("WAITING_FOR", t("waitingFor") + " " + waitingFor);
  if (entry.earliest) add("EARLIEST", t("earliest") + " " + formatLocalDay(entry.earliest, true));
  if (entry.reminders) add("REMIND", t("reminder") + " " + entry.reminders.map(reminderLabel).join(", "));
  return labels;
}

function stateChangeLabel(text: string) {
  const match = /^\s*- State\s+"([^"]+)"\s+from\s+"([^"]+)"\s+\[([^\]]+)\]\s*$/.exec(text);
  if (!match) return;
  const [, next, previous, time] = match;
  const timestamp = readTimestamp("<" + time + ">");
  if (!timestamp || timestamp.repeater || timestamp.endTime) return;
  function label(value: string) {
    const state = taskState(value);
    return state ? taskStateLabel(state) : value;
  }
  return label(previous) + " → " + label(next) + " · " + endpointLabel(timestamp);
}

// Only format lines fully accounted for by supported fields.
function standaloneDates(doc: OrgDocument, heading: Heading, entry: OrgEntry) {
  const labels = new Map<number, string>();
  const dates = [...entry.timestamps, ...entry.planning.map(p => p.timestamp)];
  const byOffset = new Map(dates.map(ts => [ts.offset, ts]));
  let cursor = 0;
  let parts: string[] = [];
  for (const stamp of heading.stamps) {
    const { line, field } = stamp;
    if (cursor <= line.start) {
      cursor = line.start;
      parts = [];
    }
    const ts = byOffset.get(stamp.start);
    if (!ts || doc.source.slice(cursor, field.start).trim()) continue;
    const end = closingEndpoint(ts);
    const prefix = stamp.context === "deadline" ? t("deadlineField") : stamp.context === "scheduled" ? t("scheduled") : "";
    const range = endpointLabel(ts) + (end ? " – " + endpointLabel(end) : "");
    const repeat = ts.repeater ? " · " + repeatLabel(ts.repeater) : "";
    parts.push((prefix ? prefix + " " : "") + range + repeat);
    cursor = field.end;
    if (!doc.source.slice(cursor, line.contentEnd).trim()) labels.set(line.number, parts.join(" · "));
  }
  return labels;
}

// Keep prose, lists and blank lines together. Only the parser can identify
// where a drawer or literal block ends, including heading-like text inside.
function renderSection(parent: HTMLElement, doc: OrgDocument, start: number, end: number, heading?: Heading, entry?: OrgEntry) {
  const dates = heading?.stamps.length && entry ? standaloneDates(doc, heading, entry) : undefined;
  const properties = heading && entry && documentProperties(heading, entry);
  const boxes = new Map(heading?.boxes.map((box, index) => [box.line, { box, index }]));
  let prose: (string | HTMLElement)[] = [];
  function flush() {
    while (prose.length && prose.at(-1) === "") prose.pop();
    if (!prose.length) return;
    const block = document.createElement("div");
    block.className = "document-prose";
    prose.forEach((part, index) => {
      if (index) block.append("\n");
      block.append(part);
    });
    parent.append(block);
    prose = [];
  }
  for (let i = start; i < end; i++) {
    const { kind, line, container } = doc.elements[i];
    const item = boxes.get(line);
    if (item && entry) {
      const { box, index } = item;
      const row = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.className = "checkbox-icon";
      input.dataset.action = "toggle-checkbox";
      input.dataset.line = String(entry.sourceLineNumber);
      input.dataset.sourceFile = entry.sourceFile;
      input.dataset.checkboxIndex = String(index);
      const marker = slice(doc.source, box.marker);
      input.checked = marker.toUpperCase() === "X";
      input.indeterminate = marker === "-";
      const prefix = doc.source.slice(line.start, box.marker.start - 1).replace(/^([ \t]*)[-+*][ \t]+/, "$1");
      row.append(prefix, input, " ", slice(doc.source, box.label));
      prose.push(row);
      continue;
    }
    const date = dates?.get(line.number) ?? (kind === "item" ? stateChangeLabel(line.text) : undefined);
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
      i = container.close.number - 1;
      let contents = doc.source.slice(line.end, container.close.start).trimEnd();
      if (properties?.size && container.kind === "drawer" && container.name === "properties") {
        const rows = doc.elements.slice(line.number, container.close.number - 1);
        const labels = rows.map(row => properties.get(row.line.number)).filter(Boolean);
        if (labels.length) textBlock(parent, "planning", labels.join(" · "));
        contents = rows.filter(row => !properties.has(row.line.number))
          .map(row => slice(doc.source, row.line)).join("").trimEnd();
        if (!contents) continue;
      }
      if (container.kind === "drawer") {
        const drawer = document.createElement("details");
        drawer.className = "document-drawer";
        const label = document.createElement("summary");
        label.textContent = container.name.toUpperCase();
        drawer.append(label);
        if (container.name === "logbook") {
          // Only the heading's own logbook gets a control in its action row.
          if (entry && heading?.logbook === container) {
            drawer.classList.add("document-logbook");
            label.title = t("documentHistory");
            label.setAttribute("aria-label", label.title + " · " + entry.title);
            label.innerHTML = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5v5h5M3.5 10a9 9 0 1 1 1 7M12 7v5l3 2"/></svg><span>LOGBOOK</span>';
          }
          for (const row of doc.elements.slice(line.number, container.close.number - 1)) {
            const change = row.container === container && row.kind === "item" && stateChangeLabel(row.line.text);
            textBlock(drawer, change ? "planning" : "literal", change || row.line.text);
          }
        } else textBlock(drawer, "literal", contents);
        parent.append(drawer);
      } else if (heading?.descriptions.includes(container)) {
        textBlock(parent, "prose", description(doc, container));
      } else if (container.name !== "comment") {
        textBlock(parent, ["quote", "verse", "center"].includes(container.name) ? "prose" : "literal", contents);
      }
    } else if (kind === "table" || kind === "fixed") {
      flush();
      const from = line.start;
      while (i + 1 < end && doc.elements[i + 1].kind === kind) i++;
      textBlock(parent, "literal", doc.source.slice(from, doc.elements[i].line.contentEnd));
    } else if (kind === "planning") {
      flush();
      textBlock(parent, "planning", line.text);
    } else if (prose.length || kind !== "blank") {
      prose.push(kind === "blank" ? "" : line.text);
    }
  }
  flush();
}

function editButton(entry: OrgEntry, edit: (entry: OrgEntry) => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "document-edit";
  button.title = t("editHeading");
  button.setAttribute("aria-label", button.title + " · " + entry.title);
  button.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4"/></svg>';
  button.onclick = () => edit(entry);
  return button;
}

function moveButton(direction: "up" | "down", entry: OrgEntry) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "document-move document-move-" + direction;
  button.title = t(direction === "up" ? "moveUp" : "moveDown");
  button.setAttribute("aria-label", button.title + " · " + entry.title);
  return button;
}

/** Fold preferences live only for this page. Ordinals survive title edits
 * and inserted body lines. All editor addresses come from the fresh entry. */
export function createDocumentReader(save: (file: string, original: string, updated: string) => void) {
  const selected = new Set<string>();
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
    singleName: string, edit: (entry: OrgEntry) => void, reveal?: OrgEntry) {
    if (reveal) selected.clear();
    const syncMoves: (() => void)[] = [];
    const files = new Map<string, HTMLDetailsElement>();
    const headings = new Map<HTMLDetailsElement, OrgEntry>();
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
      fileNode.id = "document-" + files.size;
      files.set(file || singleName, fileNode);
      list.append(fileNode);
      renderSection(fileNode, doc, 0, (doc.headings[0]?.line.number ?? doc.elements.length + 1) - 1);
      const parents = new Map<Heading, HTMLDetailsElement>();
      const byLine = new Map(entries.map(entry => [entry.sourceLineNumber, entry]));
      // Pair physical neighbors before filtering. A hidden row blocks both
      // directions across that boundary, even if another match is visible.
      const previous = new Map<Heading | undefined, number>();
      function connect(first: number, second: number) {
        const a = doc.headings[first];
        const b = doc.headings[second];
        if (!canSwapSiblings(a, b)) return;
        const left = parents.get(a)!.parentElement!;
        const right = parents.get(b)!.parentElement!;
        const down = moveButton("down", byLine.get(a.line.number)!);
        const up = moveButton("up", byLine.get(b.line.number)!);
        left.lastElementChild!.before(down);
        right.lastElementChild!.before(up);
        function blocked() {
          return left.hidden || right.hidden || !list.isConnected;
        }
        syncMoves.push(() => { down.disabled = up.disabled = blocked(); });
        function swap(direction: "up" | "down") {
          if (blocked()) return;
          const updated = swapSiblingSubtrees(doc, a, b);
          if (updated === doc.source) return;

          // Fold keys use heading ordinals, including hidden descendants.
          let end = second + 1;
          while (end < doc.headings.length && doc.headings[end].line.start < b.subtreeEnd) end++;
          const searching = list.classList.contains("is-searching");
          const states = doc.headings.slice(first, end).map((h, offset) => {
            const saved = folds.get(JSON.stringify([file, first + offset])) ?? true;
            return searching ? saved : parents.get(h)?.open ?? saved;
          });
          const split = second - first;
          const reordered = states.slice(split).concat(states.slice(0, split));
          reordered.forEach((open, i) => folds.set(JSON.stringify([file, first + i]), open));
          if (!searching) {
            folds.set(JSON.stringify([file]), fileNode.open);
            for (let parent = a.parent; parent; parent = parent.parent) {
              folds.set(JSON.stringify([file, doc.headings.indexOf(parent)]), true);
            }
          }
          save(file, doc.source, updated);

          // Saving renders the pending snapshot synchronously.
          const index = direction === "up" ? first : first + end - second;
          const moved = container.querySelector<HTMLElement>(`#${fileNode.id} [data-heading-index="${index}"]`);
          const target = moved?.querySelector<HTMLElement>(`:scope > .document-move-${direction}:enabled`)
            ?? moved?.querySelector("summary");
          target?.focus({ preventScroll: true });
          target?.scrollIntoView?.({ block: "nearest" });
        }
        down.onclick = () => swap("down");
        up.onclick = () => swap("up");
      }
      for (const [index, h] of doc.headings.entries()) {
        const entry = byLine.get(h.line.number);
        if (!entry) continue;
        const parent = h.parent ? parents.get(h.parent)! : fileNode;
        const section = document.createElement("section");
        section.className = "document-section";
        const node = fold(JSON.stringify([file, index]), entry.title || "…", true);
        headings.set(node, entry);
        const summary = node.querySelector("summary")!;
        prependPriority(summary, entry.priority);
        if (entry.isProject && !entry.projectConflict) {
          const project = document.createElement("span");
          project.className = "document-project";
          project.textContent = t("project");
          summary.prepend(project, " ");
        }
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
        section.append(editButton(entry, edit));
        parent.append(section);
        parents.set(h, node);
        section.dataset.headingIndex = String(index);
        const neighbor = previous.get(h.parent);
        if (neighbor !== undefined) connect(neighbor, index);
        previous.set(h.parent, index);
        if (entry === reveal) {
          for (let branch: HTMLDetailsElement | null = node; branch; branch = branch.parentElement?.closest("details") ?? null) {
            branch.open = true;
          }
          summary.focus();
          summary.scrollIntoView?.({ block: "center" });
        }
        const end = (doc.headings[index + 1]?.line.number ?? doc.elements.length + 1) - 1;
        renderSection(node, doc, h.line.number, end, h, entry);
      }
      if (fileNode.childElementCount === 1) textBlock(fileNode, "prose", t("emptyDocument"));
    }
    linkDocuments(list, files, () => clearFilters());
    const clearFilters = attachDocumentSearch(nav, header, list, headings, selected, () => syncMoves.forEach(sync => sync()));
  };
}
