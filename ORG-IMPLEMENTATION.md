# Org document migration

Mediant treats Org documents as data rather than executable
programs. Arbitrary Emacs Lisp evaluation is intentionally
outside the scope of the project.

Full Org compatibility is neither a requirement nor a goal.
Compatibility is driven by practical agenda and editing needs,
source preservation, interoperability and security.

## Plan and progress

1. **Complete — baseline and research.** All 384 Vitest tests passed before changes. Traced static/server saves through the rendered heading line, canonical panel draft, block replacement and drawer functions. Repeater completion and checkbox counting each scan different text. Agenda items already retain a semantic timestamp, but the DOM drops its identity.
2. **Complete — structural document.** Create an immutable source snapshot with half-open JavaScript string offsets (UTF-16), original line endings, outline ancestry, bounded container bodies and field spans. Classify inline objects only in eligible contexts. Project agenda semantics separately.
3. **Complete — mutations.** Splice only changed fields, validate timestamp components and retain unedited range endpoints, warning cookies and trivia. Resolve edits against the current queued source. Preserve unchecked/unsupported syntax.
4. **Complete — UI integration.** Follow the originating timestamp through calendar and overview rows, including repeated identical strings. Keep existing simple forms. Isolate per-occurrence changes on multi-series headings.
5. **Complete — tests and documentation.** Ran adversarial span and mutation tests, browser integration in both storage modes, a live Emacs differential corpus, Vitest, TypeScript, production build and ERT. Updated the compatibility reference, README and maintenance instructions. Verification results appear below.

## Research and design record

- Emacs dispatches elements with a parse mode and an upper buffer limit. The source-block recognizer looks for the matching closer within that limit. Missing terminators can fall back to paragraph interpretation. The element tree distinguishes a heading's own section from child headings and stores content positions separately from the containing element. Reviewed the installed Emacs 30.2 implementation and upstream drawer, planning and source-block ERT cases. [Implementation](https://github.com/emacs-mirror/emacs/blob/master/lisp/org/org-element.el) · [Tests](https://github.com/bzg/org-mode/blob/main/testing/lisp/test-org-element.el) · [Org syntax](https://orgmode.org/worg/org-syntax.html) · [Element API](https://orgmode.org/worg/dev/org-element-api.html)
- Uniorg narrows its reader to element content and applies context-specific object restrictions. Its tests distinguish planning before/after a drawer and exercise incomplete and lowercase drawers. This motivates separate line/element and inline/object recognition. [Parser](https://github.com/rasendubi/uniorg/blob/main/packages/uniorg-parse/src/parser.ts) · [Tests](https://github.com/rasendubi/uniorg/blob/main/packages/uniorg-parse/src/parser.spec.ts)
- Orgize 0.9 represents named block variants with borrowed content and explicit blank-line counts. Its parse tests exercise heading sections and nested lists via HTML. An export-oriented AST could drive projection, but reconstructing text from such a model would make editing depend on how much grammar the renderer implements. [Elements](https://docs.rs/crate/orgize/0.9.0/source/src/elements/block.rs) · [Tests](https://docs.rs/crate/orgize/0.9.0/source/tests/parse.rs)
- Orgcst separates lossless source tokens, typed accessors and semantic configuration. Its block grammar distinguishes opaque, object-only (verse), and recursive element bodies. Its tests compare parse/edit fingerprints. Mediant can retain source and ranges directly without shipping Rowan or implementing a formatter. [Grammar](https://docs.rs/crate/orgcst/0.3.0/source/src/parser/grammar/forms/block.rs) · [Tests](https://docs.rs/crate/orgcst/0.3.0/source/tests/determinism.rs)
- Tree-sitter Org describes sections and list items in its grammar and tracks indentation and heading boundaries in an external scanner. Its corpus explicitly tests drawer/paragraph precedence and malformed delimiters. A generated incremental parser would suit continuous syntax highlighting. Mediant edits whole file snapshots and has no runtime dependency budget. [Grammar](https://github.com/nvim-orgmode/tree-sitter-org/blob/main/grammar.js) · [Scanner](https://github.com/nvim-orgmode/tree-sitter-org/blob/main/src/scanner.c) · [Corpus](https://github.com/nvim-orgmode/tree-sitter-org/blob/main/test/corpus/basic.tst)

The implementation is original. Upstream code, generated parsers and fixtures are research references only. A complete green tree and incremental edit engine would introduce machinery without a current consumer. A heading-level semantic AST loses both context and formatting. Store the source once, index elements and editable fields, and copy intervening text directly on edits.

### Implementation checkpoint

The new document scanner and semantic projection replaced parser.ts. Entry, checkbox, capture, completion and drawer edits now use structural locations. Calendar and overview DOM rows retain their timestamp offset. The edit panel can select a timestamp and display an existing custom repeater. At this checkpoint selection rebasing, scoped exception keys, structural object coverage, oracle comparisons and legacy rewrite expectations still needed verification. The initial migration test run passed 375/384 before UI changes. The baseline included tests requiring removal of unrelated blank lines, loss of event checklists or placement of properties after a description. Those expectations conflict with source preservation and Org property lookup.

### Integration checkpoint

The first pass is in commit `e81005b`. Browser and source tests cover independent edits to identical inline timestamps, custom repeaters, range endpoints, per-series properties and checkbox identity. Emacs 30.2 / Org 9.7.11 agreed on the UTF-16-adjusted positions of the shared corpus and read the generated property drawer with `org-entry-get`. ERT exercised a scoped scheduled cancellation beside a deadline on the same line. Closed opaque blocks deliberately retain unescaped heading-like content. The first pass passed 401 Vitest tests and 28 ERT tests. The final pass addressed unterminated containers, inline delimiter scanning on large malformed inputs, deletion labels and documentation.

### Final verification and handoff

The integration is complete. The research used Emacs 30.2 with Org 9.7.11, Uniorg at `4cc3cb0`, tree-sitter-org at `219c0b2`, Orgize 0.9.0 and Orgcst 0.3.0. No upstream implementation or runtime dependency was added.

| Check | Result |
| --- | --- |
| `TZ=Europe/Oslo npm test` | 408 tests in 15 files passed, including the live Emacs differential corpus, static browser edits, directory saves and CLI behavior. |
| `TZ=America/New_York npx vitest run src/org src/agenda` | 362 tests in 8 files passed under a second local-time regime. |
| Emacs batch ERT | All 28 tests passed. Both optional Elisp modules also byte-compiled. |
| `npx tsc --noEmit` and `npm run build` | Type check and production build passed. |
| Production Chrome directory edit | With four calendar rows across two files, editing the second identical inline timestamp changed only its source span in the selected file. Exact CRLF endings survived the save. |
| Production Chrome visual comparison | The seven-day agenda and open editor for a simple recurring task with a tag and checkbox each produced a byte-identical PNG against the pre-migration build at `0b99b0a`. This comparison covered these two views on the same browser and viewport. |

For future changes, start in `src/org/document.ts` for structural ownership, `parser.ts` and `timestamp.ts` for interpretation, `src/agenda/generate.ts` for occurrences, and `sourceEdit.ts` or `drawer.ts` for mutations. Add an oracle or preservation fixture alongside changes to the grammar. No migration of existing Org files or browser storage is required.

The model indexes each full source snapshot. Rich inline markup, diary expressions, external Emacs configuration and the behavior of third-party Org extensions have partial or no coverage. A missing opaque-block terminator can hide the rest of the document until repaired. Scoped exception keys survive edits through Mediant. External changes to a series signature or reordering identical timestamps may require updating those keys. The [compatibility reference](ORG-SYNTAX.md) describes the exact behavior and the intentional difference for unescaped headings inside literal blocks.
