// Absolute, half-open UTF-16 offsets into one immutable source snapshot.
import { TASK_KEYWORDS } from "./model.ts";
import { timestampCandidate } from "./timestamp.ts";

export interface Span { readonly start: number; readonly end: number }
export interface Line extends Span {
  readonly number: number;
  readonly contentEnd: number;
  readonly text: string;
  readonly eol: string;
}
export type StampContext = "title" | "text" | "item" | "table" | "scheduled" | "deadline";
export interface StampSyntax extends Span {
  readonly line: Line;
  readonly context: StampContext;
  readonly field: Span; // includes the planning keyword when present
}
export interface Box {
  readonly line: Line;
  readonly marker: Span;
  readonly label: Span;
}
export interface Property {
  readonly line: Line;
  readonly key: string;
  readonly keySpan: Span;
  readonly value: Span;
}
export interface Container {
  readonly kind: "block" | "drawer" | "latex";
  readonly name: string;
  readonly open: Line;
  readonly parent?: Container;
  readonly inDrawer: boolean;
  readonly close?: Line;
  readonly properties: readonly Property[];
}
export type LineKind = "heading" | "block" | "drawer" | "end" | "literal" | "property" | "planning"
  | "footnote" | "paragraph" | "item" | "table" | "comment" | "keyword" | "blank" | "fixed" | "clock" | "rule" | "latex";
export interface Element {
  readonly kind: LineKind;
  readonly line: Line;
  readonly container?: Container;
  readonly parentItem?: Line;
  readonly footnote?: Line;
}
export interface Heading {
  readonly line: Line;
  readonly level: number;
  readonly parent?: Heading;
  readonly commented: boolean;
  readonly title: Span;
  readonly status?: Span;
  readonly priority?: Span;
  readonly tags?: Span;
  readonly stamps: readonly StampSyntax[];
  readonly boxes: readonly Box[];
  readonly drawers: readonly Container[];
  readonly logbook?: Container;
  readonly prose?: { readonly first: Line; readonly last: Line };
  readonly descriptions: readonly Container[];
  readonly planningEnd: number;
  readonly sectionEnd: number;
  readonly subtreeEnd: number;
}
// Mutable builders are confined to parsing. Consumers receive read-only views.
type Builder<T> = { -readonly [K in keyof T]: T[K] extends readonly (infer V)[] ? V[] : T[K] };
type HeadingBuilder = Builder<Heading>;
type Frame = Builder<Container>;

export interface OrgObject extends Span {
  readonly kind: "active" | "inactive" | "link" | "code" | "verbatim" | "inline-src" | "export" | "macro" | "latex" | "target" | "diary";
  readonly line: Line;
}

export interface OrgDocument {
  readonly objects: readonly OrgObject[];
  readonly source: string;
  readonly elements: readonly Element[];
  readonly headings: readonly Heading[];
  readonly fileTags: readonly string[];
  readonly unclosed: readonly Container[];
  readonly eol: string;
}

export function slice(source: string, span: Span): string { return source.slice(span.start, span.end); }
function span(start: number, length: number): Span { return { start, end: start + length }; }

const headingPattern = /^(\*+)(?:[ \t]+|$)/;
export function isOrgTag(value: string): boolean {
  return /^[\p{L}\p{N}_@#%]+$/u.test(value);
}

const tagsPattern = /(?:^|[ \t]+)(:[\p{L}\p{N}_@#%:]+:)[ \t]*$/du;
function headline(line: Line, match: RegExpExecArray, parent: Heading | undefined, eof: number, states: ReadonlySet<string>): HeadingBuilder {
  let cursor = match[0].length;
  const first = /^([^ \t]+)(?:[ \t]+|$)/.exec(line.text.slice(cursor));
  const status = first && states.has(first[1]) ? span(line.start + cursor, first[1].length) : undefined;
  if (status) cursor += first![0].length;
  const cookie = /^(\[#[ABC]\])(?:[ \t]+|$)/.exec(line.text.slice(cursor));
  const priority = cookie ? span(line.start + cursor, cookie[1].length) : undefined;
  if (cookie) cursor += cookie[0].length;
  const rest = line.text.slice(cursor);
  const tags = tagsPattern.exec(rest);
  const title = rest.slice(0, tags?.index ?? rest.length).trimEnd();
  const start = line.start + cursor;
  return { line, level: match[1].length, parent, commented: !!parent?.commented || /^COMMENT(?:\s|$)/.test(title),
    status, priority, title: span(start, title.length),
    tags: tags && tags.indices ? span(start + tags.indices[1][0], tags[1].length) : undefined,
    stamps: [], boxes: [], drawers: [], descriptions: [], planningEnd: line.end, sectionEnd: eof, subtreeEnd: eof };
}

// Find openers first. Each successful delimiter search skips its body.
// Remember failed searches within the region so a line of unmatched opening
// brackets cannot repeatedly scan the rest of a large paragraph.
const delimited = [
  { kind: "link", open: /\[\[/, close: /\]\]/g },
  { kind: "code", open: /(?<![^\s({'"-])~(?=[^\s~])/, close: /(?<!\s)~(?=$|[\s.,:;!?')}"\[\\-])/g },
  { kind: "verbatim", open: /(?<![^\s({'"-])=(?=[^\s=])/, close: /(?<!\s)=(?=$|[\s.,:;!?')}"\[\\-])/g },
  { kind: "inline-src", open: /\bsrc_[\w+-]+(?:\[[^\]\r\n]*\])?\{/, close: /[{}]/g },
  { kind: "export", open: /@@[\w-]+:/, close: /@@/g },
  { kind: "macro", open: /\{\{\{/, close: /\}\}\}/g },
  { kind: "latex", open: /\\\(/, close: /\\\)/g },
  { kind: "latex", open: /\\\[/, close: /\\\]/g },
  { kind: "latex", open: /\$\$/, close: /\$\$/g },
  { kind: "latex", open: /(?<!\w)\$(?=[^\s$])/, close: /(?<!\s)\$(?=$|[\s.,:;!?')-])/g },
  { kind: "target", open: /<<</, close: />>>/g },
  { kind: "target", open: /<</, close: />>/g },
  { kind: "diary", open: /<%%\(/, close: /[()"\\]/g },
] as const;
const objectOpen = new RegExp([...delimited.map(rule => "(" + rule.open.source + ")"), timestampCandidate.source].join("|"), "g");

function objectEnd(rule: typeof delimited[number], text: string, start: number): number | undefined {
  const closer = rule.close;
  closer.lastIndex = start;
  let depth = 1;
  let quoted = false;
  let match;
  while ((match = closer.exec(text))) {
    if (rule.kind === "diary") {
      const token = match[0];
      if (token === "\\") closer.lastIndex++;
      else if (token === '"') quoted = !quoted;
      else if (!quoted) {
        depth += token === "(" ? 1 : -1;
        if (!depth) {
          const suffix = /^[ \t]*(?:\d{1,2}:\d{2}(?:-\d{1,2}:\d{2})?)?>/.exec(text.slice(closer.lastIndex));
          return suffix ? closer.lastIndex + suffix[0].length : undefined;
        }
      }
      continue;
    }
    if (rule.kind === "link" && text[match.index - 1] === "\\") {
      let pos = match.index - 1;
      while (pos >= 0 && text[pos] === "\\") pos--;
      if ((match.index - 1 - pos) % 2) { closer.lastIndex = match.index + 1; continue; }
    }
    if (rule.kind === "inline-src") {
      depth += match[0] === "{" ? 1 : -1;
      if (depth) continue;
    }
    return closer.lastIndex;
  }
}

interface ObjectRegion extends Span {
  line: Line;
  context: StampContext;
  owner?: HeadingBuilder;
  frame?: Container;
  item?: Line;
}

function scanRegion(source: string, lines: readonly Line[], region: ObjectRegion, objects: OrgObject[]) {
  const text = slice(source, region);
  let line = region.line;
  const missing = new Set<number>();
  let match;
  objectOpen.lastIndex = 0;
  while ((match = objectOpen.exec(text))) {
    const start = match.index;
    const rule = match.slice(1).findIndex(group => group !== undefined);
    if (rule >= 0) {
      if (missing.has(rule)) continue;
      const end = objectEnd(delimited[rule], text, objectOpen.lastIndex);
      if (end === undefined) {
        // An incomplete embedded source form has no safe editable interior.
        if (delimited[rule].kind === "inline-src") break;
        missing.add(rule);
        continue;
      }
      objectOpen.lastIndex = end;
    }
    const field = { start: region.start + start, end: region.start + objectOpen.lastIndex };
    while (line.end <= field.start) line = lines[line.number];
    const kind = rule >= 0 ? delimited[rule].kind : match[0][0] === "<" ? "active" : "inactive";
    objects.push({ ...field, line, kind });
    if (kind === "active" && region.owner)
      region.owner.stamps.push({ ...field, field, line, context: region.context });
  }
}

/** Scan a display fragment without interpreting it as a heading or list. */
export function inlineObjects(text: string): readonly OrgObject[] {
  const lines = sourceLines(text);
  const objects: OrgObject[] = [];
  if (lines.length) scanRegion(text, lines, { start: 0, end: text.length, line: lines[0], context: "text" }, objects);
  return objects;
}

function scanPlanning(line: Line, h: HeadingBuilder, objects: OrgObject[]): boolean {
  if (!/^\s*(?:DEADLINE|SCHEDULED|CLOSED):/.test(line.text)) return false;
  const pair = new RegExp("[ \t]*(SCHEDULED|DEADLINE|CLOSED):[ \t]*(" + timestampCandidate.source + ")", "y");
  let match;
  while ((match = pair.exec(line.text))) {
    const start = line.start + pair.lastIndex - match[2].length;
    const end = line.start + pair.lastIndex;
    objects.push({ start, end, line, kind: match[2][0] === "<" ? "active" : "inactive" });
    if (match[2][0] !== "<" || match[1] === "CLOSED") continue;
    h.stamps.push({ start, end, line, field: { start: line.start + match.index + match[0].indexOf(match[1]), end },
      context: match[1] === "SCHEDULED" ? "scheduled" : "deadline" });
  }
  h.planningEnd = line.end;
  return true;
}

function sourceLines(source: string): Line[] {
  const lines: Line[] = [];
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  if (source.startsWith("\uFEFF")) pattern.lastIndex = 1;
  for (const match of source.matchAll(pattern)) {
    if (!match[0]) break;
    const start = match.index!;
    lines.push({ start, contentEnd: start + match[1].length, end: start + match[0].length,
      text: match[1], eol: match[2], number: lines.length + 1 });
  }
  return lines;
}

function indexLines(source: string, lines: readonly Line[], states: ReadonlySet<string>): OrgDocument {
  const headings: HeadingBuilder[] = [];
  const fileTags = new Set<string>();
  const elements: Element[] = [];
  const objects: OrgObject[] = [];
  const regions: ObjectRegion[] = [];
  const outline: HeadingBuilder[] = [];
  const frames: Frame[] = [];
  const unclosed: Container[] = [];
  const items: { indent: number; line: Line }[] = [];
  let h: HeadingBuilder | undefined;
  let footnote: Line | undefined;
  let blanks = 0;
  for (const line of lines) {
    const text = line.text;
    const trimmed = text.trim();
    const frame = frames.at(-1);
    const region = (context: StampContext, field: Span = line, owner: HeadingBuilder | null | undefined = h) => {
      const item = items.at(-1)?.line;
      const previous = regions.at(-1);
      const range = { start: field.start, end: Math.min(field.end, line.contentEnd) };
      if (context === "text" && (previous?.context === "text" || previous?.context === "item") && previous.item === item
        && previous.frame === frame && previous.owner === owner && previous.end + (lines[line.number - 2]?.eol.length ?? 0) === line.start) {
        regions[regions.length - 1] = { ...previous, end: range.end };
      } else regions.push({ ...range, context, owner: owner ?? undefined, line, item, frame });
    };
    const record = (kind: LineKind, container = frame) => elements.push({ kind, line, container, parentItem: items.at(-1)?.line, footnote });
    if (frame) {
      const closer = frame.kind === "drawer" ? ":end:" : frame.kind === "latex" ? '\\end{' + frame.name + '}'
        : frame.name === ":" ? "#+end:" : "#+end_" + frame.name;
      if (trimmed.toLowerCase() === closer) {
        frame.close = line;
        frames.pop();
        record("end");
        continue;
      }
      if (frame.kind === "latex" || (frame.kind === "block" && ["src", "example", "comment", "export"].includes(frame.name))) {
        record("literal");
        continue;
      }
      if (frame.kind === "drawer" && frame.name === "properties") {
        const m = /^\s*:([^\s:]+):([ \t]*)(.*?)[ \t]*$/d.exec(text);
        if (m) {
          frame.properties.push({ line, key: m[1].toUpperCase(), keySpan: span(line.start + m.indices![1][0], m[1].length), value: span(line.start + m.indices![3][0], m[3].length) });
          record("property");
          continue;
        }
        if (!headingPattern.test(text)) { record("literal"); continue; }
      }
      if (frame.kind === "block" && frame.name === "verse") {
        record("paragraph");
        region("text", line, frame.inDrawer ? null : h);
        continue;
      }
    }
    const hm = headingPattern.exec(text);
    if (hm) {
      for (const open of frames) unclosed.push(open);
      frames.length = items.length = 0;
      footnote = undefined;
      if (h) h.sectionEnd = line.start;
      while (outline.length && outline.at(-1)!.level >= hm[1].length) outline.pop()!.subtreeEnd = line.start;
      h = headline(line, hm, outline.at(-1), source.length, states);
      outline.push(h);
      headings.push(h);
      elements.push({ kind: "heading", line });
      region("title", h.title);
      continue;
    }
    if (!trimmed) {
      if (++blanks >= 2) { items.length = 0; footnote = undefined; }
      record("blank");
      continue;
    }
    blanks = 0;
    const indent = text.match(/^[ \t]*/)![0].replace(/\t/g, "        ").length;
    while (items.length && items.at(-1)!.indent >= indent) items.pop();
    const block = /^#\+begin(?:_([^\s]+)|(:))(?:\s+(.*))?$/i.exec(trimmed);
    const drawer = /^:([\w-]+):$/i.exec(trimmed);
    const latex = /^\\begin\{([\w*]+)\}/.exec(trimmed);
    if (block || latex || (drawer && drawer[1].toLowerCase() !== "end" && frame?.kind !== "drawer")) {
      const name = (block?.[1] ?? block?.[2] ?? drawer?.[1] ?? latex![1]).toLowerCase();
      const kind = block ? "block" : latex ? "latex" : "drawer";
      const container: Frame = { kind, name, open: line, parent: frame, inDrawer: kind === "drawer" || !!frame?.inDrawer, properties: [] };
      frames.push(container);
      record(kind, container);
      if (h && !frame && !items.length && !footnote) {
        if (kind === "drawer" && name === "properties") h.drawers.push(container);
        if (kind === "drawer" && name === "logbook") h.logbook ??= container;
        if (name === "src" && /^description(?:\s|$)/i.test(block?.[3] ?? "")) h.descriptions.push(container);
      }
      continue;
    }
    if (h && !frame && h.planningEnd === line.start && scanPlanning(line, h, objects)) { record("planning"); continue; }
    if (/^\[fn:[\p{L}\p{N}_-]+\](?:\s|$)/iu.test(text)) {
      footnote = line;
      record("footnote");
      region("text", line, frame?.inDrawer ? null : h);
      continue;
    }
    const excluded = /^#(?:\s|$)/.test(trimmed) ? "comment" : trimmed.startsWith("#+") ? "keyword"
      : /^:(?:\s|$)/.test(trimmed) ? "fixed" : /^CLOCK:\s/.test(trimmed) ? "clock"
      : /^-{5,}$/.test(trimmed) ? "rule" : null;
    if (excluded === "keyword" && !frame && !items.length && !footnote && !h?.commented) {
      const declaration = /^#\+FILETAGS:\s*(.*)$/i.exec(trimmed);
      if (declaration) {
        for (const tag of declaration[1].split(/[:\s]+/)) {
          if (isOrgTag(tag)) fileTags.add(tag);
        }
      }
    }
    if (excluded) { record(excluded); continue; }

    // Non-property drawers contain structured Org, but their data is outside
    // the agenda (e.g. LOGBOOK dates). Respect this throughout nested blocks.
    let owner = h;
    if (frame?.inDrawer) owner = undefined;
    const item = /^(\s*)([-+*]|\d+[.)])([ \t]+)(?:\[@\w+\][ \t]+)?(?:\[([ Xx-])\](?:[ \t]+|$))?(.*?)[ \t]*$/d.exec(text);
    const kind = item ? "item" : trimmed.startsWith("|") ? "table" : "paragraph";
    record(kind);
    if (item) {
      items.push({ indent, line });
      if (item[4] && owner) owner.boxes.push({ line, marker: span(line.start + item.indices![4][0], 1),
        label: span(line.start + item.indices![5][0], item[5].length) });
    }
    if (kind === "table") {
      for (const cell of text.matchAll(/\|([^|]*)/g)) region("table", span(line.start + cell.index! + 1, cell[1].length), owner ?? null);
    } else region(item ? "item" : "text", line, owner ?? null);
  }
  for (const region of regions) scanRegion(source, lines, region, objects);
  for (const heading of headings) heading.stamps.sort((a, b) => a.start - b.start);
  objects.sort((a, b) => a.start - b.start);
  // Standalone dates delimit prose. Inline dates remain part of the text.
  const dates = new Map<Line, OrgObject[]>();
  for (const obj of objects) {
    if (!["active", "inactive", "diary"].includes(obj.kind)) continue;
    const row = dates.get(obj.line) ?? [];
    row.push(obj);
    dates.set(obj.line, row);
  }
  for (const heading of headings) {
    if (heading.descriptions.length) continue;
    // Prefer the first run with direct prose as before. A plain list can
    // extend that run or supply the description when there is no prose.
    const boxes = new Set(heading.boxes.map(box => box.line));
    let run: Heading["prose"];
    let firstList: Heading["prose"];
    for (let i = heading.line.number; i < elements.length; i++) {
      const { kind, line, container, parentItem, footnote } = elements[i];
      if (line.start >= heading.sectionEnd) break;
      if (kind === "blank") continue;
      const row = dates.get(line);
      const standalone = row && row.every((date, j) =>
        !source.slice(row[j - 1]?.end ?? line.start, date.start).trim()) &&
        !source.slice(row.at(-1)!.end, line.contentEnd).trim();
      const plainItem = kind === "item" && !boxes.has(line) && !/^\s*- State\s+"/.test(line.text);
      // Never claim a continuation or nested item of an excluded list item.
      const outsideRun = parentItem && (!run || parentItem.start < run.first.start);
      if ((!plainItem && kind !== "paragraph") || container || outsideRun || footnote || standalone) {
        if (heading.prose) break;
        firstList ??= run;
        run = undefined;
        continue;
      }
      run = { first: run?.first ?? line, last: line };
      if (heading.prose || (kind === "paragraph" && !parentItem)) heading.prose = run;
    }
    heading.prose ??= firstList ?? run;
  }
  return { source, elements, headings, fileTags: [...fileTags], objects, unclosed: unclosed.concat(frames), eol: lines.find(line => line.eol)?.eol || "\n" };
}

export function parseDocument(source: string): OrgDocument {
  const lines = sourceLines(source);
  const states = new Set<string>(TASK_KEYWORDS);
  const doc = indexLines(source, lines, states);
  for (const element of doc.elements) {
    if (element.kind !== "keyword" || element.container) continue;
    const declaration = /^\s*#\+(?:TODO|SEQ_TODO|TYP_TODO):\s*(.*)$/i.exec(element.line.text);
    if (!declaration) continue;
    for (const token of declaration[1].split(/\s+/)) {
      const keyword = token.split("(")[0];
      if (keyword && keyword !== "|") states.add(keyword);
    }
  }
  return states.size === TASK_KEYWORDS.length ? doc : indexLines(source, lines, states);
}

export function serializeDocument(doc: OrgDocument): string {
  const prefix = doc.source.slice(0, doc.elements[0]?.line.start);
  return prefix + doc.elements.map(({ line }) => slice(doc.source, line)).join("");
}

export function description(doc: OrgDocument, container?: Container): string {
  if (!container) return "";
  return doc.source.slice(container.open.end, container.close?.start ?? doc.source.length)
    .replace(/(?:\r\n|[\r\n])$/, "").split(/\r\n|[\r\n]/)
    .map(line => line.replace(/^  /, "").replace(/^,/, "")).join("\n");
}

export function headingDescription(doc: OrgDocument, h: Heading): string {
  if (!h.prose) return description(doc, h.descriptions[0]);
  return doc.source.slice(h.prose.first.start, h.prose.last.contentEnd).replace(/\r\n?/g, "\n");
}
