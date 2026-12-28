// UI operations resolve against the latest source snapshot, including queued edits.
import { formatReminders } from "./reminder.ts";
import { parseDateTime } from "../dateInput.ts";
import { DAY_ABBREVS_EN, STATE_LOG_DAYS, sourceWeekday } from "../weekdays.ts";
import { isOrgTag, description, headingDescription, parseDocument, slice, type Heading, type OrgDocument, type Span } from "./document.ts";
import { applyEdits, insertLines, mapOffset, needsLineBreakBefore, removeLines, type Edit } from "./edits.ts";
import { propertyEdits } from "./drawer.ts";
import { titleParts } from "./title.ts";
import { formatDescriptionLine } from "./description.ts";
import { isClosedTask, taskState, TASK_KEYWORDS, TASK_STATES, type CheckboxItem, type ProjectMode, type TaskState } from "./model.ts";
import { interpretSection, parseOrg, projectHeading, scopedProperty, type Section, type Stamp } from "./parser.ts";
import { currentTaskOccurrence, nextTaskDate, closingEndpoint, formatHHMM, formatYMD, hhmmToMinutes, readEndpoint, readTimestamp, stepDate, toDate, validEarliest, type OrgTimestamp } from "./timestamp.ts";

const QUICK_CAPTURE_STATE_RE = new RegExp(`^(${TASK_KEYWORDS.join("|")}):?(?:\\s|$)`);
function atLine(doc: OrgDocument, number: number) {
  const h = doc.headings.find(h => h.line.number === number);
  return h && interpretSection(doc, h);
}
function replace(span: Span, text: string): Edit { return { ...span, text }; }
function insert(at: number, text: string): Edit { return { start: at, end: at, text }; }
function repeatText(ts: OrgTimestamp) {
  const r = ts.repeater;
  return r ? r.mark + r.value + r.unit : "";
}

function timestampEdits(stamp: Stamp, next: OrgTimestamp): Edit[] {
  const prev = stamp.value;
  const endpoint = readEndpoint(prev.raw.slice(0, prev.raw.indexOf(">") + 1))!;
  const edits: Edit[] = [];
  const field = (key: string, value: string, insertion: number) => {
    const offsets = endpoint.spans[key];
    if (!offsets) { if (value) edits.push(insert(stamp.start + insertion, " " + value)); return; }
    // A removed token owns a single preceding separator.
    const start = offsets[0] - (value ? 0 : 1);
    edits.push({ start: stamp.start + start, end: stamp.start + offsets[1], text: value });
  };
  if (prev.date !== next.date) {
    field("date", next.date, 0);
    if (endpoint.fields.weekday) field("weekday", sourceWeekday(toDate(next), endpoint.fields.weekday), 0);
  }
  if (prev.startTime !== next.startTime || prev.endTime !== next.endTime)
    field("time", [next.startTime, next.endTime].filter(Boolean).join("-"), (endpoint.spans.weekday ?? endpoint.spans.date)[1]);
  if (repeatText(prev) !== repeatText(next))
    field("repeat", repeatText(next), (endpoint.spans.time ?? endpoint.spans.weekday ?? endpoint.spans.date)[1]);
  return edits;
}

function removeStamp(doc: OrgDocument, stamp: Stamp): Edit {
  const { field, line } = stamp;
  if (!doc.source.slice(line.start, field.start).trim() && !doc.source.slice(field.end, line.contentEnd).trim())
    return removeLines(doc, line);
  if (stamp.context === "scheduled" || stamp.context === "deadline") {
    if (/[ \t]/.test(doc.source[field.end] ?? "")) return { start: field.start, end: field.end + 1, text: "" };
    if (/[ \t]/.test(doc.source[field.start - 1] ?? "")) return { start: field.start - 1, end: field.end, text: "" };
  }
  return replace(field, "");
}

// Keep timestamp-scoped properties attached across coordinate changes. A stamp
// removed with its containing text also loses its own scoped properties.
function commitHeading(doc: OrgDocument, h: Section, edits: Edit[], onMap?: PanelTarget["onMap"]): string {
  if (!edits.length) return doc.source;
  // Adjacent line removals can share a final newline at EOF.
  edits.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Edit[] = [];
  for (const e of edits) {
    const last = merged.at(-1);
    if (last && !last.text && !e.text && e.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, e.end), text: "" };
    } else if (last && e.start < last.end) return doc.source;
    else merged.push(e);
  }
  const updated = applyEdits(doc.source, merged);
  const props = h.drawers.flatMap(d => d.properties).filter(p => scopedProperty(p.key));
  if (!props.length) {
    onMap?.(pos => mapOffset(pos, merged));
    return updated;
  }
  const entry = projectHeading(doc, h);
  const next = parseDocument(updated);
  const after = atLine(next, h.line.number);
  if (!after) return updated;
  const projected = projectHeading(next, after);
  const values = [...projected.timestamps, ...projected.planning.map(p => p.timestamp)];
  const migrations: Edit[] = [];
  const translate = (pos: number) => pos + merged.filter(e => e.end <= pos).reduce((sum, e) => sum + e.text.length - (e.end - e.start), 0);
  for (const ts of [...entry.timestamps, ...entry.planning.map(p => p.timestamp)]) {
    const owned = props.filter(p => p.key.startsWith(ts.seriesKey!));
    if (!owned.length) continue;
    const target = values.find(v => v.offset === mapOffset(ts.offset!, merged));
    for (const p of owned) {
      if (target?.seriesKey === ts.seriesKey) continue;
      if (!target) {
        migrations.push({ start: translate(p.line.start), end: translate(p.line.end), text: "" });
      } else {
        const keyStart = translate(p.keySpan.start);
        migrations.push({ start: keyStart, end: keyStart + ts.seriesKey!.length, text: target.seriesKey! });
      }
    }
  }
  onMap?.(pos => {
    const mapped = mapOffset(pos, merged);
    return mapped === undefined ? undefined : mapOffset(mapped, migrations);
  });
  return applyEdits(updated, migrations);
}

export interface EntryFields {
  readonly rule?: string | null;
  readonly eventRule?: string | null;
  readonly skipMissed?: boolean;
  readonly earliest?: string | null;
  readonly reminders?: readonly import("./reminder.ts").Reminder[];
  readonly waitingFor?: string;
  readonly showYears?: boolean;
  readonly areaTag?: string | null;
  readonly isProject?: boolean;
  readonly projectMode?: ProjectMode | null;
  readonly status: string;
  readonly priority: string;
  readonly title: string;
  readonly tags: string;
  readonly body: string;
  readonly boxes: readonly CheckboxItem[];
  readonly when: string;
  readonly scheduled: string;
  readonly deadline: string;
}

function taskKeyword(state: string): string {
  return taskState(state) === "MAYBE" ? "SOMEDAY/MAYBE" : state;
}

// A literal COMMENT keyword would hide the heading and its entire subtree.
function escapeTitle(title: string): string {
  return title.replace(/^COMMENT(?=\s|$)/, ",COMMENT");
}

/** Choose a conventional layout only when creating new source. */
export function formatCapture(fields: EntryFields, level: number): string {
  const lines = [[ "*".repeat(level), taskKeyword(fields.status), fields.priority, escapeTitle(fields.title), fields.tags ].filter(Boolean).join(" ")];
  const planning = [];
  if (fields.deadline) planning.push("DEADLINE: " + fields.deadline);
  if (fields.scheduled) planning.push("SCHEDULED: " + fields.scheduled);
  if (planning.length) lines.push(planning.join(" "));
  const waitingFor = fields.status === "WAITING" && fields.waitingFor?.trim();
  if (fields.earliest && !validEarliest(fields.earliest)) throw new Error("Invalid earliest date");
  if (fields.areaTag && !isOrgTag(fields.areaTag)) throw new Error("Invalid area tag");
  if (fields.areaTag || fields.isProject || fields.showYears || fields.rule || fields.eventRule || waitingFor || fields.earliest || fields.reminders?.length) {
    lines.push(":PROPERTIES:");
    if (fields.areaTag) lines.push(":AREA: " + fields.areaTag);
    if (fields.isProject) lines.push(":PROJECT: t");
    if (fields.isProject && fields.projectMode) lines.push(":PROJECT-MODE: " + fields.projectMode);
    if (fields.earliest) lines.push(":EARLIEST: " + fields.earliest);
    if (fields.reminders?.length) lines.push(":REMIND: " + formatReminders(fields.reminders));
    if (waitingFor) lines.push(":WAITING_FOR: " + waitingFor);
    if (fields.showYears) lines.push(":SHOW-YEARS: t");
    if (fields.eventRule && fields.when) {
      const ts = parseOrg("* Event\n" + fields.when)[0].timestamps[0];
      if (ts) lines.push(":" + (planning.length ? ts.seriesKey : "") + "RRULE: " + fields.eventRule);
    }
    if (fields.rule) lines.push(":RRULE: " + fields.rule);
    if (fields.rule && fields.skipMissed) lines.push(":RRULE-MODE: skip");
    lines.push(":END:");
  }
  if (fields.when) lines.push(fields.when);
  if (fields.body) lines.push(...descriptionLines(fields.body));
  for (const box of fields.boxes) lines.push("- [" + (box.checked ? "X" : " ") + "] " + box.text);
  return lines.join("\n");
}

// Keep literal input that would create other Org elements safe and editable.
function descriptionLines(body: string): string[] {
  body = body.replace(/^\n+|\n+$/g, "");
  const lines = body.split("\n");
  const probe = parseDocument("* Entry\n" + body);
  if (probe.headings[0].prose && headingDescription(probe, probe.headings[0]) === body) return lines;
  return ["#+begin_src description", ...lines.map(formatDescriptionLine), "#+end_src"];
}

export interface PanelTarget {
  readonly preserveOmittedProse?: boolean;
  readonly locale?: keyof typeof STATE_LOG_DAYS;
  readonly visibleTitle?: boolean;
  readonly when?: number;
  readonly scheduled?: number;
  readonly deadline?: number;
  /** Index of each retained checkbox in the current source snapshot. */
  readonly boxes?: readonly (number | undefined)[];
  readonly dates?: readonly { offset: number; start?: string; end?: string; rule?: string | null }[];
  readonly onMap?: (map: (offset: number) => number | undefined) => void;
}

function firstSlot(heading: Section, key: "when" | "scheduled" | "deadline") {
  return heading.stamps.find(s => key === "when"
    ? s.context === "text" || s.context === "table" : s.context === key);
}

function sourceFields(doc: OrgDocument, h: Section): EntryFields {
  const field = (s?: Span) => s ? slice(doc.source, s) : "";
  return {
    title: field(h.title), status: taskState(field(h.status)) ?? field(h.status), priority: field(h.priority), tags: field(h.tags),
    when: firstSlot(h, "when")?.value.raw ?? "", scheduled: firstSlot(h, "scheduled")?.value.raw ?? "",
    deadline: firstSlot(h, "deadline")?.value.raw ?? "", body: headingDescription(doc, h),
    boxes: h.boxes.map(b => ({ text: field(b.label), checked: field(b.marker).toUpperCase() === "X" })),
  };
}

// Keep the string-draft entry point for callers that already supply Org.
export function replaceOrgBlockInSource(source: string, number: number, draft: string): string {
  const form = parseDocument(draft);
  if (form.headings.length !== 1) return source;
  const fields = sourceFields(form, interpretSection(form, form.headings[0]));
  return editEntryFields(source, number, fields, undefined, { preserveOmittedProse: true });
}

// Restrict a text edit to the changed substring. Embedded timestamp offsets
// survive renaming surrounding prose, including edits to a checklist label.
function textChange(source: string, field: Span, next: string): Edit {
  const old = slice(source, field);
  let left = 0;
  let right = 0;
  while (left < Math.min(old.length, next.length) && old[left] === next[left]) left++;
  while (right < Math.min(old.length, next.length) - left && old.at(-right - 1) === next.at(-right - 1)) right++;
  return { start: field.start + left, end: field.end - right, text: next.slice(left, next.length - right) };
}

// Keep a local rename on its original side of each date. When a replacement
// crosses a hidden date, keep the new phrase together before the affected
// dates. Never replace the dates themselves: their offsets also anchor edits.
function renameTitle(doc: OrgDocument, h: Section, next: string): Edit[] {
  const parts = titleParts(projectHeading(doc, h));
  if (!parts.length) return [insert(h.title.start, next + " ")];
  const old = parts.map(p => p.separator + p.text).join("");
  const change = textChange(old, { start: 0, end: old.length }, next);
  let cursor = 0;
  const spans = parts.map(part => {
    const from = cursor + part.separator.length;
    cursor = from + part.text.length;
    return { ...part, from, to: cursor };
  });
  const first = spans.findIndex(p => p.to >= change.start);
  let last = first;
  while (spans[last].to < change.end) last++;
  const left = spans[first];
  const right = spans[last];
  const replacement = next.slice(left.from, right.to + next.length - old.length);
  const edits = [textChange(doc.source, left, replacement)];
  for (let i = first + 1; i <= last; i++) {
    const part = spans[i];
    // Remove the old words and their leading space. Preserve parentheses,
    // date spelling, range endpoints and separators before later dates.
    const gap = doc.source.slice(spans[i - 1].end, part.start);
    if (!/^\s/.test(gap)) edits.push(insert(spans[i - 1].end, " "));
    edits.push({ start: part.start - (gap.length - gap.trimEnd().length), end: part.end, text: "" });
  }
  return edits;
}

export function editEntryFields(source: string, number: number, next: EntryFields, previous?: EntryFields, target: PanelTarget = {}): string {
  const doc = parseDocument(source);
  const h = atLine(doc, number);
  if (!h) return source;
  const before = previous ?? sourceFields(doc, h);
  const edits: Edit[] = [];
  const eol = h.line.eol || doc.eol;
  const bodyEnd = doc.unclosed.find(c => c.open.start >= h.line.end && c.open.start < h.sectionEnd)?.open.start ?? h.sectionEnd;
  const value = (doc: OrgDocument, field?: Span) => field ? slice(doc.source, field) : "";
  for (const key of ["status", "priority", "title", "tags"] as const) {
    let wanted = key === "title" ? escapeTitle(next.title) : next[key];
    const original = h[key];
    if (wanted === before[key] || wanted === value(doc, original)) continue;
    if (key === "status") wanted = taskKeyword(wanted);
    if (key === "status" && target.locale && original && isClosedTask(wanted)) {
      edits.push(stateLog(doc, h, wanted, target.locale));
    }
    if (key === "title" && target.visibleTitle && h.stamps.some(s => s.context === "title")) {
      edits.push(...renameTitle(doc, h, wanted));
      continue;
    }
    if (original) {
      const cut = !wanted && key !== "title";
      const start = cut && key === "tags" ? original.start - 1 : original.start;
      const end = cut && key !== "tags" && /[ \t]/.test(source[original.end] ?? "") ? original.end + 1 : original.end;
      if (key === "title" && original.start === original.end && wanted) {
        const left = /[ \t]/.test(source[start - 1]) ? "" : " ";
        const right = h.tags?.start === end ? " " : "";
        edits.push(insert(start, left + wanted + right));
      } else edits.push(key === "title" ? textChange(source, original, wanted) : { start, end, text: wanted });
    } else if (wanted) {
      if (key === "tags") edits.push(insert(h.title.end, " " + wanted));
      else edits.push(insert(key === "status" ? (h.priority ?? h.title).start : h.title.start, wanted + " "));
    }
  }

  const isPlanning = (s: Stamp) => s.context === "scheduled" || s.context === "deadline";
  const changes = new Map((target.dates ?? []).map(change => [change.offset, change]));
  const newPlanning: string[] = [];
  for (const key of ["deadline", "scheduled", "when"] as const) {
    // Legacy task block drafts do not own dates embedded in prose.
    if (!previous && key === "when") {
      const stamp = firstSlot(h, key);
      if (stamp && h.prose && stamp.start >= h.prose.first.start && stamp.end <= h.prose.last.contentEnd) continue;
      if (h.status && next.status && !next.when) continue;
    }
    if (before[key] === next[key]) continue;
    const offset = target[key];
    const original = !previous && offset === undefined ? firstSlot(h, key) : h.stamps.find(s => s.start === offset);
    if (original) {
      changes.set(original.start, { ...changes.get(original.start), offset: original.start, start: next[key] });
    } else if (next[key]) {
      const desired = readTimestamp(next[key]);
      if (!desired) return source;
      if (key === "when") {
        const at = h.drawers.find(d => d.open.start === h.planningEnd)?.close?.end ?? h.planningEnd;
        edits.push(insertLines(doc, at, [desired.raw], eol));
      } else newPlanning.push(key.toUpperCase() + ": " + desired.raw);
    }
  }
  for (const { offset, start, end } of changes.values()) {
    const original = h.stamps.find(s => s.start === offset);
    if (!original) return source;
    if (start === "") {
      edits.push(removeStamp(doc, original));
      continue;
    }
    const opening = start === undefined ? original.value : readTimestamp(start);
    const closing = closingEndpoint(original.value);
    const wantedEnd = end === undefined ? closing : readTimestamp(end);
    if (!opening || (wantedEnd && opening.date > wantedEnd.date)) return source;
    if (start !== undefined) edits.push(...timestampEdits(original, opening));
    if (end !== undefined) {
      if (!closing || !wantedEnd) return source;
      edits.push(...timestampEdits({ ...original, start: original.end - closing.raw.length, value: closing }, wantedEnd));
    }
  }
  if (newPlanning.length) {
    // Reuse the position of a removed planning line (also at an unterminated EOF).
    const removed = edits.findIndex(e => !e.text && e.start <= h.line.end && e.end >= h.planningEnd);
    if (removed >= 0 && h.planningEnd > h.line.end) {
      edits[removed] = { ...edits[removed], text: (edits[removed].start < h.line.end ? eol : "") +
        newPlanning.join(" ") + (doc.source.slice(0, edits[removed].end).endsWith(eol) ? eol : "") };
    } else {
      const existing = h.stamps.find(s => isPlanning(s));
      if (!existing) edits.push(insertLines(doc, h.line.end, [newPlanning.join(" ")], eol));
      else if (newPlanning[0].startsWith("DEADLINE:")) edits.push(insert(existing.field.start, newPlanning.join(" ") + " "));
      else edits.push(insert(existing.field.end, " " + newPlanning.join(" ")));
    }
  }

  const desc = h.descriptions[0];
  // Older string drafts omit handwritten notes even when renaming a heading.
  const omitted = target.preserveOmittedProse && h.prose && !next.body;
  if (!omitted && next.body !== before.body && (!desc || desc.close)) {
    if (desc && next.body) {
      const lines = next.body.split("\n").map(formatDescriptionLine);
      const separator = desc.open.eol || eol;
      const body = { start: desc.open.end, end: desc.close!.start };
      // Leave unedited description lines in their original spelling.
      const original = doc.elements.slice(desc.open.number, desc.close!.number - 1);
      const oldLines = description(doc, desc).split("\n");
      const newLines = next.body.split("\n");
      let prefix = 0;
      let suffix = 0;
      while (prefix < Math.min(original.length, newLines.length) && oldLines[prefix] === newLines[prefix]) prefix++;
      while (suffix < Math.min(original.length, newLines.length) - prefix && oldLines.at(-suffix - 1) === newLines.at(-suffix - 1)) suffix++;
      const replacement = lines.slice(prefix, lines.length - suffix).map((formatted, i) => {
        const index = prefix + i;
        const old = index < original.length - suffix ? original[index].line : undefined;
        if (!old) return formatted + separator;
        if (oldLines[index] === newLines[index]) return slice(source, old);
        const indent = old.text.startsWith("  ") || /^(?:  |\*+\s)/.test(newLines[index]);
        return (indent ? formatted : formatted.slice(2)) + old.eol;
      });
      edits.push({ start: original[prefix]?.line.start ?? body.end,
        end: original[original.length - suffix]?.line.start ?? body.end, text: replacement.join("") });
    } else if (desc) edits.push(removeLines(doc, desc.open, desc.close!));
    else if (h.prose) {
      const { first, last } = h.prose;
      if (!next.body) edits.push(removeLines(doc, first, last));
      else edits.push(textChange(source, { start: first.start, end: last.contentEnd },
        descriptionLines(next.body).join(first.eol || eol)));
    } else if (next.body) {
      const at = h.drawers.find(d => d.open.start === h.planningEnd)?.close?.end ?? h.planningEnd;
      const date = h.stamps.find(s => s.line.start === at && s.context === "text");
      const position = date ? date.line.end : at;
      edits.push(insertLines(doc, position, descriptionLines(next.body), eol));
    }
  }

  if (next.status || !previous) {
    const used = new Set<number>();
    for (const [i, newBox] of next.boxes.entries()) {
      const index = target.boxes ? target.boxes[i] : i;
      const old = index === undefined ? undefined : h.boxes[index];
      if (old && index !== undefined) {
        used.add(index);
        const checked = newBox.checked;
        if (checked !== (value(doc, old.marker).toUpperCase() === "X")) edits.push(replace(old.marker, checked ? "X" : " "));
        if (value(doc, old.label) !== newBox.text) edits.push(textChange(source, old.label, newBox.text));
      } else {
        const following = target.boxes?.slice(i + 1).find(v => v !== undefined);
        const at = following !== undefined ? h.boxes[following].line.start : h.boxes.at(-1)?.line.end ?? bodyEnd;
        edits.push(insertLines(doc, at, ["- [" + (newBox.checked ? "X" : " ") + "] " + newBox.text], eol));
      }
    }
    h.boxes.forEach((box, i) => { if (!used.has(i)) edits.push(removeLines(doc, box.line)); });
  }
  // Resolve property ownership *after* moving timestamps and migrating keys.
  // Apply drawer changes sequentially so two new keys share a single drawer.
  const rules = (target.dates ?? []).filter(d => d.rule !== undefined);
  const properties = new Map<string, string | null>();
  const entry = projectHeading(doc, h);
  if (next.areaTag !== undefined) {
    if (entry.areaConflict || (next.areaTag !== null && !isOrgTag(next.areaTag))) throw new Error("Invalid area tag");
    if (next.areaTag !== (entry.areaTag ?? null)) properties.set("AREA", next.areaTag);
  }
  if (next.isProject !== undefined) {
    if (next.isProject !== entry.isProject) {
      if (entry.projectConflict) throw new Error("Cannot change PROJECT: " + entry.projectConflict);
      properties.set("PROJECT", next.isProject ? "t" : null);
    }
    if (next.isProject && next.projectMode !== undefined && next.projectMode !== (entry.projectMode ?? null)) {
      if (entry.projectModeConflict || entry.projectConflict) throw new Error("Cannot change PROJECT-MODE");
      properties.set("PROJECT-MODE", next.projectMode);
    }
  }
  if (next.showYears !== undefined && next.showYears !== !!before.showYears) {
    properties.set("SHOW-YEARS", next.showYears ? "t" : null);
  }
  if (next.eventRule !== undefined && next.eventRule !== before.eventRule) {
    rules.push({ offset: target.when ?? firstSlot(h, "when")?.start ?? -1, rule: next.eventRule });
  }
  // Adding planning must not transfer an existing event pattern to the plan.
  if (newPlanning.length) {
    const bare = entry.timestamps.find(ts => ts.rule && ts.ruleKey === "RRULE");
    if (bare && !rules.some(r => r.offset === bare.offset)) {
      rules.push({ offset: bare.offset!, rule: bare.rule!.raw });
    }
  }
  if (next.earliest !== undefined && next.earliest !== (entry.earliest ?? null)) {
    if (next.earliest !== null && !validEarliest(next.earliest)) return source;
    properties.set("EARLIEST", next.earliest);
  }
  if (next.reminders) {
    const value = formatReminders(next.reminders);
    if (value !== formatReminders(entry.reminders ?? [])) {
      properties.set("REMIND", value || null);
    }
  }
  if (next.status === "WAITING" && next.waitingFor !== undefined &&
      next.waitingFor.trim() !== (entry.waitingFor ?? "")) {
    properties.set("WAITING_FOR", next.waitingFor.trim() || null);
  }
  if (next.rule !== undefined && (next.rule !== before.rule || next.skipMissed !== before.skipMissed)) {
    const prior = entry.planning.find(p => p.timestamp.taskRule)?.timestamp;
    if ((prior || next.rule) && prior?.taskRule?.raw !== next.rule)
      properties.set("RRULE", next.rule);
    if (!!prior?.skipMissed !== !!next.skipMissed)
      properties.set("RRULE-MODE", next.skipMissed ? "skip" : null);
  }
  if (!rules.length && !properties.size) return commitHeading(doc, h, edits, target.onMap);
  let translate: (pos: number) => number | undefined = pos => pos;
  let updated = commitHeading(doc, h, edits, map => { translate = map; });
  const old = rules.length ? entry.timestamps : [];
  for (const change of rules) {
    const prior = old.find(ts => ts.offset === change.offset);
    if (prior?.ruleKey && !prior.rule) continue;
    const snapshot = parseDocument(updated);
    const section = atLine(snapshot, number);
    if (!section) break;
    const { timestamps: stamps, planning } = projectHeading(snapshot, section);
    const current = stamps.find(ts => ts.offset === translate(change.offset)) ??
      (!prior && stamps.length === 1 ? stamps[0] : undefined);
    // commitHeading already drops scoped keys when their owner disappears.
    if (!current && prior?.ruleKey !== "RRULE") continue;
    if (!prior?.rule && !change.rule) continue;
    const scoped = planning.length > 0 || stamps.length > 1 || prior?.hasScopedProperties;
    if (prior?.ruleKey === "RRULE" && (!current || scoped) && !next.rule) properties.set("RRULE", null);
    if (current) properties.set(scoped ? current.seriesKey + "RRULE" : "RRULE", change.rule ?? null);
  }
  for (const [key, value] of properties) {
    const snapshot = parseDocument(updated);
    const section = atLine(snapshot, number);
    if (!section) break;
    const props = propertyEdits(snapshot, section, key, value);
    updated = applyEdits(updated, props);
    const previousMap = translate;
    translate = pos => {
      const mapped = previousMap(pos);
      return mapped === undefined ? undefined : mapOffset(mapped, props);
    };
  }
  target.onMap?.(translate);
  return updated;
}

function stateLog(doc: OrgDocument, h: Section, state: string, locale: keyof typeof STATE_LOG_DAYS): Edit {
  const previous = slice(doc.source, h.status!);
  const now = new Date();
  const day = STATE_LOG_DAYS[locale][now.getDay()];
  const time = `[${formatYMD(now)} ${day} ${formatHHMM(now)}]`;
  const column = (value: string) => `"${value}"`.padEnd(12);
  const log = `- State ${column(state)} from ${column(previous)} ${time}`;
  const at = h.drawers.find(d => d.open.start === h.planningEnd)?.close?.end ?? h.planningEnd;
  const eol = h.line.eol || doc.eol;
  if (h.logbook?.close) {
    const { open } = h.logbook;
    const indent = open.text.match(/^[ \t]*/)![0];
    return insertLines(doc, open.end, [indent + log], open.eol || eol);
  }
  return insertLines(doc, at, [":LOGBOOK:", log, ":END:"], eol);
}

function changeTaskState(doc: OrgDocument, h: Section, state: TaskState, locale: keyof typeof STATE_LOG_DAYS): string {
  if (!h.status) return doc.source;
  const previous = taskState(slice(doc.source, h.status));
  if (!previous || previous === state) return doc.source;
  const edits = [replace(h.status, taskKeyword(state))];
  if (isClosedTask(state)) edits.push(stateLog(doc, h, state, locale));
  return applyEdits(doc.source, edits);
}

export function setTaskStateInSource(source: string, number: number, state: TaskState, locale: keyof typeof STATE_LOG_DAYS = "en"): string {
  const doc = parseDocument(source);
  const h = atLine(doc, number);
  return h ? changeTaskState(doc, h, state, locale) : source;
}

export function toggleCheckboxInSource(source: string, number: number, index: number): string {
  const box = atLine(parseDocument(source), number)?.boxes[index];
  return box ? applyEdits(source, [replace(box.marker, slice(source, box.marker).toUpperCase() === "X" ? " " : "X")]) : source;
}

function checklistReset(doc: OrgDocument, h: Section): Edit[] {
  const edits: Edit[] = [];
  if (!h.boxes.length) return edits;
  const totals = new Map<number, number>();
  for (const { marker, line } of h.boxes) {
    if (slice(doc.source, marker) !== " ") edits.push(replace(marker, " "));
    const parent = doc.elements[line.number - 1].parentItem ?? h.line;
    totals.set(parent.number, (totals.get(parent.number) ?? 0) + 1);
  }
  // Statistics belong to the heading or the list item containing the sublist.
  for (const [number, count] of totals) {
    const line = doc.elements[number - 1].line;
    const field = number === h.line.number ? h.title : line;
    for (const match of slice(doc.source, field).matchAll(/\[(?:\d*\/\d*|\d*%)\]/g)) {
      const start = field.start + match.index;
      if (doc.objects.some(o => o.start <= start && start < o.end)) continue;
      edits.push({ start, end: start + match[0].length, text: match[0].includes("%") ? "[0%]" : `[0/${count}]` });
    }
  }
  return edits;
}

export function resetTaskChecklist(source: string, number: number): string {
  const doc = parseDocument(source);
  const h = atLine(doc, number);
  return h ? commitHeading(doc, h, checklistReset(doc, h)) : source;
}

export function toggleDoneInSource(source: string, number: number, offset?: number, locale: keyof typeof STATE_LOG_DAYS = "en"): string {
  const doc = parseDocument(source);
  const h = atLine(doc, number);
  if (!h?.status || !taskState(slice(source, h.status))) return source;
  const selected = offset === undefined ? undefined : h.stamps.find(s => s.start === offset);
  if (offset !== undefined && !selected) return source;
  if (isClosedTask(slice(source, h.status))) return applyEdits(source, [replace(h.status, "TODO")]);
  const plans = projectHeading(doc, h).planning;
  const advance = (edits: Edit[]) => commitHeading(doc, h, [
    ...edits, ...checklistReset(doc, h), stateLog(doc, h, "DONE", locale),
  ]);
  const plan = plans.find(p => p.timestamp.taskRule)?.timestamp;
  if (plan?.taskRule) {
    const stamp = h.stamps.find(s => s.start === plan.offset)!;
    const current = currentTaskOccurrence(plan);
    const candidate = current && nextTaskDate(plan.taskRule, current.baseDate, plan.startTime, {
      skipThrough: plan.skipMissed ? new Date() : undefined, until: plan.seriesUntil,
    });
    const date = candidate && currentTaskOccurrence({ ...plan, date: candidate })?.baseDate;
    return date ? advance(timestampEdits(stamp, { ...plan, date }))
      : changeTaskState(doc, h, "DONE", locale);
  }
  // The clicked row validates the snapshot. Completion belongs to the
  // heading, and only its planning dates can advance.
  const repeaters = plans.map(p => p.timestamp).filter(ts => ts.repeater);
  if (!repeaters.length) return changeTaskState(doc, h, "DONE", locale);
  const edits = [];
  const now = new Date();
  for (const ts of repeaters) {
    const stamp = h.stamps.find(s => s.start === ts.offset)!;
    const current = currentTaskOccurrence(ts);
    if (!current) continue;
    const { mark, value, unit } = ts.repeater!;
    const next = nextRepeaterDate(toDate({ ...ts, date: current.baseDate }), ts.startTime, mark, value, unit, now);
    if (!Number.isFinite(next.getTime()) || next.getFullYear() > 9999) return source;
    const date = currentTaskOccurrence({ ...ts, date: formatYMD(next) })?.baseDate;
    if (!date) continue;
    edits.push(...timestampEdits(stamp, { ...ts, date, startTime: ts.startTime && formatHHMM(next),
      endTime: ts.endTime && shiftEndTime(next, ts.startTime!, ts.endTime) }));
    if (ts.endDate) {
      const end = closingEndpoint(ts)!;
      const shifted = toDate(end);
      const days = (Date.parse(date) - Date.parse(ts.date)) / 86400000;
      shifted.setDate(shifted.getDate() + days);
      edits.push(...timestampEdits({ ...stamp, start: stamp.end - end.raw.length, value: end }, { ...end, date: formatYMD(shifted) }));
    }
  }
  return edits.length ? advance(edits) : changeTaskState(doc, h, "DONE", locale);
}
function nextRepeaterDate(
  base: Date,
  startTime: string | null,
  mark: ".+" | "++" | "+",
  value: number,
  unit: "d" | "w" | "m" | "y",
  now: Date,
): Date {
  if (mark === "+") return stepDate(base, value, unit);

  if (mark === ".+") {
    const anchor = startTime === null
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
      : new Date(now);
    return stepDate(anchor, value, unit);
  }

  const compare = startTime === null
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
    : new Date(now);
  let candidate = stepDate(base, value, unit);
  while (candidate <= compare) {
    candidate = stepDate(candidate, value, unit);
  }
  return candidate;
}

function shiftEndTime(start: Date, baseStartTime: string, baseEndTime: string): string {
  let durationMin = hhmmToMinutes(baseEndTime) - hhmmToMinutes(baseStartTime);
  if (durationMin < 0) durationMin += 1440;
  const shiftedEnd = new Date(start.getTime() + durationMin * 60_000);
  return formatHHMM(shiftedEnd);
}

// A recovered edit owns just its heading and section. Only replace it if
// the caller verified the file revision and the exact original still fits.
export function restoreSection(source: string, line: number, original: string, replacement: string): string | null {
  const h = parseDocument(source).headings.find(h => h.line.number === line);
  if (!h || source.slice(h.line.start, h.sectionEnd) !== original) return null;
  return applyEdits(source, [{ start: h.line.start, end: h.sectionEnd, text: replacement }]);
}

export function deleteOrgBlockInSource(source: string, number: number): string {
  const doc = parseDocument(source);
  const h = atLine(doc, number);
  if (!h) return source;
  const edits: Edit[] = [{ start: h.line.start, end: h.sectionEnd, text: "" }];
  for (const { line } of doc.headings) {
    if (line.start >= h.subtreeEnd) break;
    if (line.start >= h.sectionEnd) {
      edits.push({ start: line.start, end: line.start + 1, text: "" });
    }
  }
  return applyEdits(source, edits);
}

function appendAt(doc: OrgDocument, at: number, text: string): string {
  const eol = doc.elements.find(el => el.line.start === at)?.line.eol || doc.eol;
  const prefix = needsLineBreakBefore(doc, at) ? eol : "";
  const block = text.trimEnd().replace(/\r\n|[\r\n]/g, eol);
  return applyEdits(doc.source, [insert(at, prefix + block + eol)]);
}
export function appendOrgTextToSource(source: string, orgText: string): string {
  return appendAt(parseDocument(source), source.length, orgText);
}
export function appendAgendaItemToSource(source: string, orgText: string, parentLine: number | null = null): string {
  const entry = parseDocument(orgText).headings[0];
  if (!entry) return source;
  const doc = parseDocument(source);
  const heading = orgText.slice(entry.line.start + entry.level);
  if (parentLine !== null) {
    const parent = atLine(doc, parentLine);
    if (!parent || parent.commented || doc.unclosed.length) throw new Error("Invalid capture destination");
    return appendAt(doc, parent.subtreeEnd, "*".repeat(parent.level + 1) + heading);
  }
  // A trailing unclosed block would swallow a new heading at EOF.
  const tail = doc.unclosed.find(c => c.open.start >= (doc.headings.at(-1)?.line.start ?? 0));
  const at = tail ? doc.headings.filter(h => h.level === 1).at(-1)?.line.start ?? tail.open.start : source.length;
  return appendAt(doc, at, "*" + heading);
}
export function appendQuickCapture(source: string, capture: NonNullable<ReturnType<typeof parseQuickCapture>>) {
  return appendAgendaItemToSource(source, capture.text);
}

const CAPTURE_STATES = new Map([[":n", "NEXT"], [":t", "TODO"], [":m", "MAYBE"]]);

function captureMarker(word: string) {
  if (CAPTURE_STATES.has(word)) return "state";
  if (word.startsWith(":w=")) return "legacyWaiting";
  if (word === ":w" || /^:[sdae]$/.test(word)) return "property";
  if (/^!{1,3}$/.test(word)) return "priority";
  if (/^#[\p{L}0-9_@]+$/u.test(word)) return "tag";
  return null;
}

function captureWords(text: string) {
  // A quoted legacy name is one token, even if it contains markers.
  return Array.from(text.matchAll(/:w="(?:[^"\\]|\\.)*"(?=\s|$)|\S+/g),
    match => ({ word: match[0], start: match.index, marker: captureMarker(match[0]) }));
}

export function waitingCompletion(text: string) {
  const legacy = text.match(/(?:^|\s):w=("[^"]*|[^\s"]*)$/);
  if (legacy) return { start: text.length - legacy[1].length - 3, query: legacy[1].replace(/^"/, ""), legacy: true };
  const last = captureWords(text).reverse().find(token => token.marker);
  if (last?.word !== ":w" || last.start + 2 === text.length) return null;
  return { start: last.start, query: text.slice(last.start + 2).trimStart(), legacy: false };
}

export function waitingExpression(name: string, legacy: boolean) {
  if (!legacy && !captureWords(name).some(token => token.marker)) return ":w " + name;
  return ":w=" + (/[\s"]/.test(name) ? JSON.stringify(name) : name);
}

export function captureFields(rawText: string) {
  const text = rawText.trim();
  const statusPrefix = text.match(QUICK_CAPTURE_STATE_RE);
  let status: string = taskState(statusPrefix?.[1] ?? "") ?? "";
  let priority: "A" | "B" | "C" | null = null;
  const tags: string[] = [];
  const title: string[] = [];
  const dates = new Map<string, { date: string; time: string }>();
  let incomplete = false;
  let waitingFor: string | undefined;
  const rest = text.slice(statusPrefix?.[0].length ?? 0);
  const words = captureWords(rest);
  let inlineState = false;

  for (let i = 0; i < words.length; i++) {
    const { word, start, marker } = words[i];
    if (marker === "state" || marker === "legacyWaiting" || word === ":w") {
      if (inlineState) incomplete = true;
      inlineState = true;
    }
    if (marker === "legacyWaiting") {
      const name = word.slice(3);
      try {
        waitingFor = (name.startsWith('"') ? JSON.parse(name) as string : name).trim();
      } catch {
        incomplete = true;
      }
      if (!waitingFor) incomplete = true;
      status = "WAITING";
    } else if (marker === "state") {
      status = CAPTURE_STATES.get(word)!;
    } else if (marker === "priority") {
      if (priority) incomplete = true;
      priority = word === "!" ? "C" : word === "!!" ? "B" : "A";
    } else if (marker === "tag") {
      tags.push(word.slice(1));
    } else if (marker === "property") {
      while (words[i + 1]?.marker === null) i++;
      const value = rest.slice(start + word.length, words[i + 1]?.start).trim();
      if (word === ":w") {
        status = "WAITING";
        waitingFor = value || undefined;
      } else {
        const parsed = parseDateTime(value);
        if (!parsed?.date || dates.has(word) || (word === ":e" && parsed.time.includes("-"))) incomplete = true;
        else dates.set(word, parsed);
      }
    } else {
      title.push(word);
    }
  }
  const shorthand = !!statusPrefix || words.length !== title.length;
  const heading = shorthand ? sanitizeQuickCaptureHeading(title.join(" ")) : text;
  return {
    heading, shorthand, status, priority, tags, waitingFor, dates,
    valid: !!heading && !incomplete && !/[\r\n]/.test(waitingFor ?? ""),
  };
}

export function parseQuickCapture(rawText: string) {
  const fields = captureFields(rawText);
  if (!fields.valid) return null;
  const { status, priority, tags, waitingFor } = fields;
  const heading = escapeTitle(fields.shorthand ? fields.heading : sanitizeQuickCaptureHeading(fields.heading));
  const dates = new Map<string, string>();
  for (const [key, parsed] of fields.dates) {
    const day = DAY_ABBREVS_EN[new Date(parsed.date + "T00:00:00").getDay()];
    dates.set(key, `<${parsed.date} ${day}${parsed.time ? " " + parsed.time : ""}>`);
  }
  const priorityStr = priority ? `[#${priority}] ` : "";
  const tagsStr = tags.length ? `  :${tags.join(":")}:` : "";
  const start = fields.dates.get(":e");
  const earliest = start && [start.date, start.time].filter(Boolean).join(" ");
  const task = status || earliest || dates.has(":s") || dates.has(":d");
  const prefix = task ? "* " + taskKeyword(status || "TODO") + " " : "* ";
  const lines = [`${prefix}${priorityStr}${heading}${tagsStr}`];
  const planning = [];
  if (dates.has(":s")) planning.push(`SCHEDULED: ${dates.get(":s")}`);
  if (dates.has(":d")) planning.push(`DEADLINE: ${dates.get(":d")}`);
  if (planning.length) lines.push(planning.join(" "));
  if (waitingFor && status !== "WAITING") return null;
  if (waitingFor || earliest) {
    lines.push(":PROPERTIES:");
    if (earliest) lines.push(":EARLIEST: " + earliest);
    if (waitingFor) lines.push(":WAITING_FOR: " + waitingFor);
    lines.push(":END:");
  }
  if (dates.has(":a")) lines.push(dates.get(":a")!);
  return { text: lines.join("\n") } as const;
}

function sanitizeQuickCaptureHeading(rawText: string): string {
  return rawText
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(\[#([A-C])\]\s*)/, "#$2 ")
    .replace(/\[(\d+)\/(\d+)\]/g, "($1/$2)")
    .replace(/\[(\d+)%\]/g, "($1%)")
    .replace(/<([^>]*)>/g, "($1)")
    .replace(/\s+(:[\p{L}a-zA-Z0-9_@]+(?::[\p{L}a-zA-Z0-9_@]+)*:)\s*$/u, (_, tags: string) => ` ${tags.replace(/:/g, ";")}`);
}

export type RefileAction =
  | { kind: "move"; parent: number | null }
  | { kind: "task"; state: TaskState }
  | { kind: "event"; timestamp?: string };

export function deleteSubtree(source: string, number: number) {
  const h = atLine(parseDocument(source), number);
  return h ? applyEdits(source, [{ start: h.line.start, end: h.subtreeEnd, text: "" }]) : source;
}

// Different star counts can turn a sibling into a child when reversed.
export function canSwapSiblings(first: Heading, second: Heading): boolean {
  return first.parent === second.parent && first.level === second.level &&
    !first.commented && !second.commented && first.subtreeEnd === second.line.start;
}

export function swapSiblingSubtrees(doc: OrgDocument, first: Heading, second: Heading): string {
  const { source, headings } = doc;
  if (!headings.includes(first) || !headings.includes(second) || !canSwapSiblings(first, second)) return source;
  const start = first.line.start;
  const end = second.subtreeEnd;
  let left = source.slice(start, first.subtreeEnd);
  let right = source.slice(second.line.start, end);
  // At an unterminated EOF, transfer the separator between the two blocks.
  if (!/[\r\n]$/.test(right)) {
    const separator = doc.elements[second.line.number - 2].line.eol;
    left = left.slice(0, -separator.length);
    right += separator;
  }
  const updated = applyEdits(source, [{ start, end, text: right + left }]);
  const result = parseDocument(updated);
  if (result.headings.length !== headings.length || result.unclosed.length !== doc.unclosed.length) return source;
  return updated;
}

export function moveWithinSource(source: string, number: number, action: RefileAction) {
  return planMoveWithinSource(source, number, action).destination;
}

/** Return the destination parent's new line after removing the moving subtree. */
export function planMoveWithinSource(source: string, number: number, action: RefileAction) {
  if (action.kind !== "move") throw new Error("Expected move");
  const doc = parseDocument(source);
  const root = atLine(doc, number);
  if (!root) throw new Error("Invalid heading");
  const remaining = applyEdits(source, [{ start: root.line.start, end: root.subtreeEnd, text: "" }]);
  let parent = action.parent;
  if (parent !== null) {
    const target = atLine(doc, parent);
    if (!target || target.commented) throw new Error("Invalid parent");
    const offset = target.line.start;
    if (offset >= root.line.start && offset < root.subtreeEnd) throw new Error("Cyclic move");
    const start = offset < root.line.start ? offset : offset - (root.subtreeEnd - root.line.start);
    const mapped = parseDocument(remaining).headings.find(h => h.line.start === start);
    if (!mapped) throw new Error("Parent changed");
    parent = mapped.line.number;
  }
  const { destination } = refileSubtree(source, number, remaining, { kind: "move", parent });
  return { destination, parent };
}

/** Move disjoint subtrees in outline order, using line numbers from one snapshot. */
export function moveSubtreesToRoot(doc: OrgDocument, lines: readonly number[]): string {
  const selected = new Set(lines);
  let result = doc.source;
  let removed = 0;
  let end = 0;
  const lineAt = new Map(doc.headings.map(h => [h.line.start, h.line.number]));
  for (const h of doc.headings) {
    if (!selected.delete(h.line.number)) continue;
    if (h.line.start < end) throw new Error("Overlapping subtrees");
    end = h.subtreeEnd;
    result = planMoveWithinSource(result, h.line.number - removed, { kind: "move", parent: null }).destination;
    // Each move appends at EOF, shifting later source headings up.
    const next = lineAt.get(end);
    if (next) removed += next - h.line.number;
  }
  if (selected.size) throw new Error("Missing heading");
  return result;
}

/** Both outputs are calculated against the same pair of immutable snapshots. */
export function refileSubtree(source: string, number: number, destination: string, action: RefileAction) {
  // The CLI also calls this operation with JSON from the browser.
  if (action.kind === "task") {
    if (!TASK_STATES.includes(action.state)) throw new Error("Unknown state");
  } else if (action.kind === "event") {
    const ts = action.timestamp;
    if (ts !== undefined && (typeof ts !== "string" || !/^<[^<>\r\n]+>$/.test(ts) || !readTimestamp(ts))) {
      throw new Error("Invalid event timestamp");
    }
  } else if (action.kind !== "move") throw new Error("Invalid refile action");
  const doc = parseDocument(source);
  const dest = parseDocument(destination);
  const root = atLine(doc, number);
  if (!root || doc.unclosed.length || dest.unclosed.length) throw new Error("Invalid Org structure");
  const group = action.kind === "move" ? null : action.kind === "task" ? "Tasks" : "Events";
  const parent = action.kind === "move"
    ? dest.headings.find(h => h.line.number === action.parent)
    : dest.headings.find(h => h.level === 1 && !h.status && slice(destination, h.title) === group);
  if (parent?.commented || (action.kind === "move" && action.parent !== null && !parent)) {
    throw new Error("Invalid destination");
  }
  const at = parent?.subtreeEnd ?? destination.length;
  const level = parent ? parent.level + 1 : group ? 2 : 1;
  const start = root.line.start;
  const end = root.subtreeEnd;
  // Only replace stars belonging to real headings. Literal block contents
  // and all line endings within the subtree remain byte-for-byte intact.
  const edits: Edit[] = [];
  const delta = level - root.level;
  for (const h of doc.headings) {
    if (h.line.start < start || h.line.start >= end) continue;
    const offset = h.line.start - start;
    edits.push({ start: offset, end: offset + h.level, text: "*".repeat(h.level + delta) });
  }
  const headingCount = edits.length;
  if (action.kind !== "move") {
    const state = action.kind === "task" ? action.state : "";
    if (root.status && taskState(slice(source, root.status)) !== state) {
      const after = root.status.end;
      edits.push({ start: root.status.start - start, end: after - start + (!state && /[ \t]/.test(source[after] ?? "") ? 1 : 0), text: taskKeyword(state) });
    } else if (!root.status && state) {
      edits.push(insert(root.level, " " + taskKeyword(state)));
    }
  }
  let block = applyEdits(source.slice(start, end), edits);
  if (action.kind === "event" && action.timestamp) {
    const pos = parseDocument(block).headings[0].sectionEnd;
    const eol = root.line.eol || doc.eol;
    block = block.slice(0, pos) + (/[\r\n]/.test(block[pos - 1]) ? "" : eol)
      + action.timestamp + eol + block.slice(pos);
  }
  const prefix = (needsLineBreakBefore(dest, at) ? dest.eol : "")
    + (group && !parent ? "* " + group + dest.eol : "");
  const suffix = at < destination.length && !/[\r\n]$/.test(block) ? dest.eol : "";
  const updated = applyEdits(destination, [insert(at, prefix + block + suffix)]);
  const result = parseDocument(updated);
  const moved = result.headings.find(h => h.line.start === at + prefix.length);
  if (!moved || moved.commented || result.unclosed.length ||
      result.headings.length !== dest.headings.length + headingCount + Number(!!group && !parent)) {
    throw new Error("Cannot safely insert subtree");
  }
  const entry = projectHeading(result, interpretSection(result, moved));
  if ((action.kind === "event" && (entry.todo || !entry.timestamps.length)) ||
      (action.kind === "task" && entry.todo !== action.state)) throw new Error("Invalid conversion");
  return { inbox: applyEdits(source, [{ start, end, text: "" }]), destination: updated };
}
