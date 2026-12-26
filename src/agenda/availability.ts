import type { OrgEntry } from "../org/model.ts";

/** Walk complete source outlines. Only project headings pass on their date. */
export function* availability(entries: readonly OrgEntry[]) {
  const stack: { entry: OrgEntry; earliest: string | null }[] = [];
  for (const entry of entries) {
    let parent = stack.at(-1);
    while (parent && (parent.entry.sourceFile !== entry.sourceFile || parent.entry.level >= entry.level)) {
      stack.pop();
      parent = stack.at(-1);
    }
    const inherited = parent?.earliest ?? null;
    const earliest = entry.earliest && (!inherited || entry.earliest > inherited) ? entry.earliest : inherited;
    yield { entry, owner: parent?.entry ?? null, earliest };
    if (entry.isProject) stack.push({ entry, earliest });
  }
}
