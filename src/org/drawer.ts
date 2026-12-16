import { parseDocument, type OrgDocument, type Heading } from "./document.ts";
import { type Edit, applyEdits, insertLines, removeLines } from "./edits.ts";
import type { OrgEntry } from "./model.ts";

function editProperty(source: string, entry: OrgEntry, key: string, value: string | null): string {
  const doc = parseDocument(source);
  const h = doc.headings.find(h => h.line.number === entry.sourceLineNumber);
  return h ? applyEdits(source, propertyEdits(doc, h, key, value)) : source;
}

export function propertyEdits(doc: OrgDocument, h: Heading, key: string, value: string | null): Edit[] {
  const source = doc.source;
  if (!/^[^:\s]+$/.test(key) || (value !== null && /[\r\n]/.test(value))) return [];
  if (h.drawers.some(d => !d.close)) return [];
  const matches = h.drawers.flatMap(drawer => drawer.properties.filter(p => p.key === key.toUpperCase()).map(prop => ({ prop, drawer })));
  const existing = matches.at(-1);
  if (existing) {
    if (value === null) {
      // Remove every definition to avoid resurrecting an earlier duplicate.
      const edits = h.drawers.flatMap(drawer => {
        const props = matches.filter(m => m.drawer === drawer);
        if (!props.length) return [];
        if (props.length === drawer.close!.number - drawer.open.number - 1)
          return [removeLines(doc, drawer.open, drawer.close!)];
        return props.map(({ prop }) => removeLines(doc, prop.line));
      });
      const distinct = edits.map((edit, i) => ({ ...edit, start: Math.max(edit.start, edits[i - 1]?.end ?? 0) }));
      return distinct;
    }
    const { prop } = existing;
    const needsSpace = source[prop.value.start - 1] === ":" && prop.value.start === prop.value.end;
    return [{ ...prop.value, text: (needsSpace ? " " : "") + value }];
  }
  if (value === null) return [];
  const drawer = h.drawers[0];
  const indent = drawer?.open.text.match(/^\s*/)?.[0] ?? "";
  const line = indent + ':' + key + ': ' + value;
  const edit = drawer
    ? insertLines(doc, drawer.close!.start, [line], drawer.open.eol)
    : insertLines(doc, h.planningEnd, [":PROPERTIES:", line, ":END:"], h.line.eol || doc.eol);
  return [edit];
}

export function upsertProperty(source: string, entry: OrgEntry, key: string, value: string): string {
  return editProperty(source, entry, key, value);
}

export function removeProperty(source: string, entry: OrgEntry, key: string): string {
  return editProperty(source, entry, key, null);
}
