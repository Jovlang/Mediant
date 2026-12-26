import { parseReminders } from "./reminder.ts";
import { parseRule } from "./rrule.ts";
// Semantic projection of a structural snapshot. The agenda consumes only these views.
import { isOrgTag, headingDescription, parseDocument, slice, type Heading, type OrgDocument, type StampSyntax } from "./document.ts";
import { taskState } from "./model.ts";
import type { OrgEntry, OrgPlanning, Priority, RecurrenceException, RecurrenceOverride } from "./model.ts";
import { readTimestamp, validDate, validEarliest, validTime, type OrgTimestamp } from "./timestamp.ts";

export function parseOverride(raw: string): RecurrenceOverride | null {
  const text = raw.trim();
  if (text === "cancelled") return { kind: "cancelled" };
  const shift = /^shift\s+([+-]\d+)([mhd])$/.exec(text);
  if (shift) {
    const minutes = Number(shift[1]) * ({ m: 1, h: 60, d: 1440 }[shift[2]] ?? 1);
    return Number.isSafeInteger(minutes) && minutes !== 0 ? { kind: "shift", offsetMinutes: minutes } : null;
  }
  const move = /^reschedule\s+(\S+)(?:\s+(\d{2}:\d{2})(?:-(\d{2}:\d{2}))?)?$/.exec(text);
  if (!move || !validDate(move[1]) || (move[2] && !validTime(move[2]))
    || (move[3] && (!validTime(move[3]) || move[3] <= move[2]))) return null;
  return { kind: "reschedule", date: move[1], startTime: move[2] ?? null, endTime: move[3] ?? null };
}

function recurrenceProperties(pairs: ReadonlyMap<string, string>) {
  const exceptions = new Map<string, RecurrenceException>();
  let seriesUntil: string | null = null;
  for (const [key, value] of pairs) {
    if (key === "SERIES-UNTIL" && validDate(value)) seriesUntil = value;
    const m = /^EXCEPTION-(NOTE-)?(\d{4}-\d{2}-\d{2})$/.exec(key);
    if (!m || !validDate(m[2]) || !value) continue;
    const old = exceptions.get(m[2]) ?? { note: null, override: null };
    if (m[1]) exceptions.set(m[2], { ...old, note: value });
    else {
      const override = parseOverride(value);
      if (override) exceptions.set(m[2], { ...old, override });
    }
  }
  return { exceptions, seriesUntil };
}

export interface Stamp extends StampSyntax { readonly value: OrgTimestamp }
export interface Section extends Omit<Heading, "stamps"> { readonly stamps: readonly Stamp[] }

/** Only complete, supported active timestamps have editable temporal fields.
 * The document retains the original syntax even when validation fails. */
export function interpretSection(doc: OrgDocument, h: Heading): Section {
  const stamps: Stamp[] = [];
  for (const node of h.stamps) {
    const ts = readTimestamp(slice(doc.source, node));
    if (ts) stamps.push({ ...node, value: { ...ts, offset: node.start } });
  }
  return { ...h, stamps };
}

export function scopedProperty(key: string) {
  const match = /^(M\d+-.+?-)(EXCEPTION-(?:NOTE-)?\d{4}-\d{2}-\d{2}|SERIES-UNTIL|RRULE)$/.exec(key);
  return match && { prefix: match[1], name: match[2] };
}

export function projectHeading(doc: OrgDocument, h: Section, sourceFile = ""): OrgEntry {
  const text = (field: Parameters<typeof slice>[1]) => slice(doc.source, field);
  const readTags = (heading: Heading) => heading.tags ? text(heading.tags).split(":").filter(Boolean) : [];
  const localTags = readTags(h);
  const effectiveTags = new Set(localTags);
  for (let ancestor = h.parent; ancestor; ancestor = ancestor.parent) {
    for (const tag of readTags(ancestor)) effectiveTags.add(tag);
  }
  for (const tag of doc.fileTags) effectiveTags.add(tag);

  const pairs = new Map<string, string>();
  const duplicates = new Set<string>();
  for (const drawer of h.drawers) {
    if (drawer.close) for (const prop of drawer.properties) {
      if (pairs.has(prop.key)) duplicates.add(prop.key);
      pairs.set(prop.key, text(prop.value));
    }
  }
  const planning: OrgPlanning[] = [];
  const timestamps = [];
  const common = recurrenceProperties(pairs);
  const scopedPairs = new Map<string, Map<string, string>>();
  for (const [key, value] of pairs) {
    const scope = scopedProperty(key);
    if (!scope) continue;
    const properties = scopedPairs.get(scope.prefix) ?? new Map();
    properties.set(scope.name, value);
    scopedPairs.set(scope.prefix, properties);
  }
  const events = h.stamps.filter(s => s.context !== "scheduled" && s.context !== "deadline");
  const todo = h.status ? taskState(text(h.status)) ?? null : null;
  const planningCount = h.stamps.length - events.length;
  const counts = new Map<string, number>();
  for (const stamp of h.stamps) {
    const ts = stamp.value;
    // A semantic signature survives unrelated insertions and heading edits.
    // Equal signatures are distinguished by their order within the heading.
    const repeat = ts.repeater;
    const signature = [stamp.context, ts.date, ts.startTime, ts.endTime, ts.endDate,
      repeat && repeat.mark + repeat.value + repeat.unit].join("_").replaceAll(":", "").toUpperCase();
    const count = (counts.get(signature) ?? 0) + 1;
    counts.set(signature, count);
    const prefix = 'M' + count + '-' + signature + '-';
    const scoped = scopedPairs.get(prefix);
    const origin = { sourceFile, start: stamp.start, end: stamp.end, line: stamp.line.number, context: stamp.context };
    const settings = scoped ? recurrenceProperties(new Map([...pairs, ...scoped])) : common;
    // A bare key cannot be shared or chosen by source order. A scoped key
    // takes precedence even when malformed, so there is no partial fallback.
    const planned = stamp.context === "scheduled" || stamp.context === "deadline";
    // Planning owns the bare key in a mixed heading. An event may have its
    // own scoped rule, independently of whether the heading has a status.
    const eligible = !ts.endDate && (!h.status || !!todo) && (!planned || planningCount === 1);
    const key = planned ? "RRULE" : scoped?.has("RRULE") ? prefix + "RRULE" : !planningCount && events.length === 1 ? "RRULE" : undefined;
    const ruleKey = eligible && key && pairs.has(key) ? key : undefined;
    const rule = ruleKey && !duplicates.has(ruleKey) && !repeat ? parseRule(pairs.get(ruleKey)!) : null;
    const value = { ...ts, ...(ruleKey && { ruleKey }),
      ...(rule && (planned ? { taskRule: rule, skipMissed: pairs.get("RRULE-MODE")?.toLowerCase() === "skip" } : { rule })),
      origin, seriesKey: prefix, hasScopedProperties: !!scoped, ...settings };
    if (planned) planning.push({ kind: stamp.context, timestamp: value });
    else timestamps.push(value);
  }
  const area = pairs.get("AREA")?.trim();
  const project = pairs.get("PROJECT")?.trim().toLowerCase();
  const mode = pairs.get("PROJECT-MODE")?.trim().toLowerCase();
  const modeConflict = duplicates.has("PROJECT-MODE") ||
    (mode !== undefined && mode !== "parallel" && mode !== "sequential");
  const projectConflict = h.drawers.some(d => !d.close) ? "unclosed-drawer"
    : duplicates.has("PROJECT") ? "duplicate"
    : project !== undefined && project !== "t" && project !== "nil" ? "unknown-value"
    : undefined;
  return {
    ...(area !== undefined && (duplicates.has("AREA") || !isOrgTag(area)
      ? { areaConflict: true } : { areaTag: area })),
    isProject: project === "t" && !duplicates.has("PROJECT"),
    ...(projectConflict && { projectConflict }),
    ...(modeConflict ? { projectModeConflict: true } :
      mode === "parallel" || mode === "sequential" ? { projectMode: mode } : {}),
    earliest: validEarliest(pairs.get("EARLIEST") ?? "") ? pairs.get("EARLIEST") : undefined,
    reminders: pairs.has("REMIND") ? parseReminders(pairs.get("REMIND")!) : undefined,
    waitingFor: pairs.get("WAITING_FOR")?.trim() || undefined,
    showYears: pairs.get("SHOW-YEARS")?.toLowerCase() === "t",
    level: h.level, title: text(h.title), titleStart: h.title.start,
    todo, ...(h.status && !todo && { customStatus: text(h.status) }),
    priority: h.priority ? text(h.priority)[2] as Priority : null,
    localTags, effectiveTags: [...effectiveTags], planning, timestamps,
    checkboxItems: h.boxes.map(box => ({ text: text(box.label), checked: text(box.marker).toUpperCase() === "X" })),
    body: headingDescription(doc, h), sourceFile, sourceLineNumber: h.line.number, ...common,
  };
}

export function parseOrg(source: string, sourceFile = ""): OrgEntry[] {
  return projectEntries(parseDocument(source), sourceFile);
}

export function projectEntries(doc: OrgDocument, sourceFile = ""): OrgEntry[] {
  return doc.headings.filter(h => !h.commented).map(h => projectHeading(doc, interpretSection(doc, h), sourceFile));
}
