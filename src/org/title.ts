import type { OrgEntry } from "./model.ts";

// The visible pieces retain source coordinates so a rename can leave dates,
// their surrounding whitespace and date-only parentheses in place.
export function titleParts({ title, titleStart = 0, timestamps }: OrgEntry) {
  const parts: { start: number; end: number; text: string; separator: string }[] = [];
  let cursor = 0;
  function append(end: number) {
    const raw = title.slice(cursor, end);
    const text = raw.trim();
    if (!text) return;
    const start = cursor + raw.indexOf(text);
    const last = parts.at(-1);
    const spaced = last && (/\s/.test(title[last.end - titleStart]) || /\s/.test(title[start - 1]));
    const separator = spaced && !last.text.endsWith("(") && !/^[.,;:!?)…]/.test(text) ? " " : "";
    parts.push({ start: titleStart + start, end: titleStart + start + text.length, text, separator });
  }
  for (const { origin } of timestamps) {
    if (origin?.context !== "title") continue;
    let start = origin.start - titleStart;
    let end = origin.end - titleStart;
    const left = title.slice(cursor, start).trimEnd();
    const right = title.slice(end).trimStart();
    if (left.endsWith("(") && right.startsWith(")")) {
      start = cursor + left.length - 1;
      end = title.length - right.length + 1;
    }
    append(start);
    cursor = end;
  }
  append(title.length);
  return parts;
}

export function visibleTitle(entry: OrgEntry): string {
  return titleParts(entry).map(part => part.separator + part.text).join("");
}
