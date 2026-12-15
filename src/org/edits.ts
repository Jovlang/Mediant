// One transaction, with all coordinates measured in the same snapshot.
import type { Line, OrgDocument, Span } from "./document.ts";

export interface Edit extends Span { readonly text: string }
export function applyEdits(source: string, edits: readonly Edit[]): string {
  const parts: string[] = [];
  let cursor = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (edit.start < cursor || edit.end < edit.start || edit.end > source.length) throw new RangeError("Overlapping or invalid Org edit");
    parts.push(source.slice(cursor, edit.start), edit.text);
    cursor = edit.end;
  }
  parts.push(source.slice(cursor));
  return parts.join("");
}

/** Map an original character to the new snapshot; removed text has no address. */
export function mapOffset(offset: number, edits: readonly Edit[]): number | undefined {
  let result = offset;
  for (const edit of edits) {
    if (edit.start <= offset && edit.end > offset) return undefined;
    if (edit.end <= offset) result += edit.text.length - (edit.end - edit.start);
  }
  return result;
}

export function needsLineBreakBefore(doc: OrgDocument, at: number): boolean {
  const contentStart = doc.source.startsWith("\uFEFF") ? 1 : 0;
  return at > contentStart && !/[\r\n]/.test(doc.source[at - 1]);
}

export function insertLines(doc: OrgDocument, at: number, lines: readonly string[], eol = doc.eol): Edit {
  const needsPrefix = needsLineBreakBefore(doc, at);
  const needsSuffix = at < doc.source.length || !needsPrefix;
  return { start: at, end: at, text: (needsPrefix ? eol : "") + lines.join(eol) + (needsSuffix ? eol : "") };
}

export function removeLines(doc: OrgDocument, first: Line, last = first): Edit {
  // The separator before a final, unterminated line belongs to the deletion.
  const preceding = !last.eol && first.number > 1 ? doc.elements[first.number - 2].line.eol.length : 0;
  return { start: first.start - preceding, end: last.end, text: "" };
}
