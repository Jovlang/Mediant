# AGENTS.md

## Project overview

Mediant is an Org document parser and minimal agenda viewer. It projects calendar and task semantics and renders a rolling agenda in HTML/CSS, with a 7-day default and optional 30-day month-ahead view. It runs in two modes: a **static mode** where users paste Org content into a textarea (localStorage-backed), and a **server mode** where a local Node CLI (`mediant [file.org | dir]`) serves the UI against an Org file (`Mediant.org` by default) or all top-level Org files in a directory and streams changes over `/api/source` + SSE. No framework dependencies.

## Architecture

Three clearly separated stages — do not collapse them:

```text
Org sources → Parser (src/org/) → Agenda (src/agenda/) → UI (src/ui/)
              OrgEntry[]          AgendaDay[]           HTML/CSS
                                  DeadlineItem[]
                                  OverdueItem[]
                                  UndatedTaskItem[]
```

- **Parser output types** (`src/org/`) reflect Org source faithfully
- **Agenda types** (`src/agenda/`) reflect UI needs (render categories, day-range structure)
- Classification into display categories happens at the agenda stage, never during parsing

## Key source files

| File | Responsibility |
|---|---|
| `src/org/rrule.ts` | Strict recurrence rule parsing and local calendar matching. Keep the subset aligned with Emacs and the shared cases in `test/rrule.json`. |
| `src/ui/repeat.ts` | Shared event and task patterns and task completion fields. Combine frequency and completion behavior into one repeater for source edits and drafts. |
| `src/org/timestamp.ts` | Timestamp parsing, Date conversion, recurrence expansion, per-occurrence exception application. Owns Org timestamp conversion and recurrence stepping. Exports `expandRecurrences()` for base slots and `expandOccurrences()` for occurrences with exceptions applied. |
| `src/org/document.ts` | Source snapshot, heading and list ancestry, containers, inline objects and field spans. Owns structural boundaries. |
| `src/org/parser.ts` | Interprets structural nodes, validates supported dates, projects source-aware entries and resolves per-series properties. |
| `src/org/edits.ts` | Applies source splices and maps offsets to the updated snapshot. |
| `src/org/model.ts` | Parser output types: `OrgEntry` (including `seriesUntil`), `OrgPlanning`, `TodoState`, `Priority`, `CheckboxItem`, `RecurrenceOverride`, `RecurrenceException`. |
| `src/org/description.ts` | Description block formatting helpers: `formatDescriptionLine()` indents lines by two spaces and comma-escapes `#+begin_src`/`#+end_src` markers and leading commas so body text round-trips safely as literal src-block content. |
| `src/org/drawer.ts` | Property-drawer text mutation helpers (`upsertProperty`, `removeProperty`). Operate on raw source strings; preserve key order and other drawer content; used by the edit panel to write exception properties. |
| `src/org/sourceEdit.ts` | Pure raw-source mutation helpers used by UI actions: edit the changed fields at their structural spans, set a task status, toggle completion, advance repeating timestamps when marking done, and toggle checkbox completion. |
| `src/agenda/model.ts` | Agenda/render types: `AgendaItem`, `AgendaDay`, `AgendaWeek`, `DeadlineItem`, `OverdueItem`, `UndatedTaskItem`, `RenderCategory`, `AgendaItemOverride`. |
| `src/agenda/availability.ts` | Walks complete outlines to derive the nearest project and effective Earliest date for project review, task lists and reminders. |
| `src/agenda/projects.ts` | Derives project membership, direct action counts, suspension and weekly review from complete source outlines in file order. Shares outstanding planning dates with the calendar via `src/agenda/planning.ts`. |
| `src/agenda/generate.ts` | Range generation from a start date, recurrence expansion with exceptions (bounded to requested range), classification, sorting, overdue and undated-task collection. |
| `src/dateLabels.ts` | Locale-aware day/month labels for agenda headers and date formatting. Picks the correct array for the active locale (`en`/`nb`/`it`/`de`). Keep display labels centralized here instead of duplicating arrays. |
| `src/ui/navigation.ts`, `src/ui/documents.ts` | Shared view navigation and the foldable document reader. Reuse parser-owned headings and elements, project heading edit targets from the same snapshot, and render source text inertly except for links to loaded Org files and HTTP(S) pages in `src/ui/documentLinks.ts`. |
| `src/ui/projects.ts` | Compact project review, filters, action history, local folds and links back to source. Treat fold keys as presentation state only. |
| `src/ui/render.ts` | Renders calendar days, the deadline overview, and undated lists. Handles settings controls, occurrence chips and notes, and active filter states. |
| `src/reminders.ts` | Shared reminder selection from bounded agenda occurrences. Vite builds `src/server.ts` into `dist/server/server.js` for reminders and structural refiling. |
| `src/ui/push.ts`, `public/push-worker.js` | Device subscription management, background notification display and click handling. |
| `server/push.mjs` | Server-local scheduling, per-target VAPID keys, subscriptions, receipts and delivery via `web-push`. |
| `src/ui/drafts.ts` | IndexedDB storage for browser-local drafts, with bounded debounce, explicit flush and in-memory fallback. |
| `src/ui/dateTimeInput.ts` | Shared editor date and time fields, calendar controls and localized previews. |
| `src/ui/reminderFields.ts` | Reminder editor rows, validation, stored rules and raw draft snapshots. The panel supplies change and add callbacks. |
| `src/ui/notifications.ts` | Stores notification preference, requests permission, and schedules reminders for timed items and all-day events today and tomorrow. |
| `src/i18n.ts` | English, Norwegian, Italian, and German UI strings, locale detection, and locale persistence (`mediant-locale`). |
| `src/ui/style.css` | Styles for the agenda, settings, quick capture, and side panel. |
| `src/main.ts` | Entry point. Probes `/api/source` on boot; if present, enters server mode (loads the served sources, tracks versions per file, subscribes to `/api/events`, and queues saves by filename). Otherwise shows the textarea input screen backed by localStorage. Owns keyboard shortcuts, filters, quick capture, checkbox actions, add/edit panels, and the "This occurrence" section that writes exception properties via the drawer helpers. |
| `server/cli.mjs` | Node CLI + HTTP server. `mediant [file.org \| dir] [--port N] [--daemon]`. With no target it uses `./Mediant.org`. Directory mode serves top-level regular `.org` files and captures to `inbox.org`. Directory reads return `{ files, inbox }` and directory writes include the target filename. Version mismatch returns 409. `GET /api/events` SSE backed by `fs.watch` (debounced). Loads the optional Web Push scheduler when configured. |
| `elisp/mediant.el` | 7- or 30-day agenda and date browser. `mediant-view.el` owns rendering, filters, folds and display controls. `mediant-source.el` selects live sources and reads headings, timestamps, descriptions and checkbox targets. `mediant-agenda.el` derives local days, upcoming and overdue plans and task lists. Check placement against `test/agenda-lists.json`. Keep source positions aligned with the shared cases in `test/source-locations.json` and reject stale jumps. |
| `elisp/mediant-edit.el` | Standalone agenda task and checkbox edits. Validate source snapshots and file freshness, group changes for undo and automatically save edits to previously clean files. Leave pre-existing unsaved edits for manual review. Save refile destinations before sources. Status changes never advance plans. |
| `elisp/mediant-recurrence.el` | Bounded event occurrences, outstanding plans and source-preserving exception projection. Reuses the Org Agenda package’s rule and exception helpers without activating its global mode. |
| `elisp/mediant-org-agenda.el` | Optional Emacs Org agenda integration. Provides Mediant property commands for Org and agenda buffers and a global minor mode that advances RRULE tasks on DONE, collects RRULE events during Org timestamp collection, runs on `org-agenda-finalize-hook`, reads Mediant exception properties from source headings, filters cancelled/cutoff occurrences, inserts moved synthetic agenda lines, and renders exception notes. |
| `elisp/mediant-org-agenda-test.el` | ERT tests for the optional Org agenda integration. Uses temporary Org files and real `org-agenda-list` generation to verify exception display behavior. |
| `elisp/mediant-menu.el` | Plain inbox capture and shared Transient menu for live Org headings and capture entries. Keep custom capture templates intact. Test with real Org capture and refiling in `elisp/mediant-menu-test.el`. |
| `elisp/mediant-capture-templates.el` | Optional Org capture templates for inbox.org. Defines `mediant--read-timestamp` (wraps `org-read-date`, formats an active timestamp string with optional repeater) and registers eight `org-capture` templates under `with-eval-after-load 'org-capture`. Task templates prompt for status with `t` (undated), `d` (deadline), `s` (scheduled), or `b` (both). Planned templates prompt for dates after status. Event keys are `e` (one-off event) and `w`/`m`/`y` (weekly/monthly/yearly recurring event). Templates append top-level headings in `(expand-file-name "inbox.org" org-directory)`, evaluated lazily at `org-capture` load time. |
| `elisp/mediant-capture-templates-test.el` | ERT tests for the capture templates. Covers `mediant--read-timestamp` output format (date-only, with time, repeater, end time, custom prompt) and template registration (all keys present, correct order, top-level file targets, correct file path), plus all six task statuses in undated and planned templates. |

## Commands

```sh
npm test                                    # run all Vitest suites
npm run test:semantics                      # shared Org examples in Vitest and ERT
npm run test:watch                          # run Vitest in watch mode
npx vite                                    # start the static-mode dev server
npm run build                               # build dist/
npm start                                   # build and serve ./Mediant.org
npm start -- ~/org/work.org                 # build and serve one file
npm start -- ~/org/ --port 4242             # build and serve a directory
npx tsc --noEmit                             # check TypeScript

emacs -Q --batch -L elisp -f batch-byte-compile elisp/mediant-org-agenda.el
emacs -Q --batch -L elisp \
  -l elisp/mediant-test.el \
  -l elisp/mediant-menu-test.el \
  -l elisp/mediant-org-agenda-test.el \
  -l elisp/mediant-capture-templates-test.el \
  -f ert-run-tests-batch-and-exit
```

## Change workflow

- Update docs only for meaningful behavior, workflow, architecture, persistence, or data-model changes.
- Keep small spacing/styling polish out of high-level docs unless it changes an explicit documented UI contract.
- Mention minor visual polish in the commit message instead of README/AGENTS.
- Commit completed changes with a verbose commit message that explains the behavior change, persistence or data-model impact, and test coverage.

## Server mode

- The server binds to `127.0.0.1` and relies on the surrounding access layer for authentication.
- An explicit file or the default `./Mediant.org` uses the single-file API. GET returns `{ content, version }`, and PUT accepts the same fields. The CLI creates a missing single-file target on startup.
- Directory mode scans top-level regular `.org` files. Symbolic links and nested directories are out of scope. GET returns `{ files: [{ path, content, version }], inbox }`. PUT accepts `{ path, content, version }` for one file. The path is a basename.
- Both modes use lowercase hexadecimal SHA-256 of the exact file bytes for `version`. Hash the same buffer that supplies GET content, preserving BOM and line endings. The empty string denotes absence. An existing empty file has a real digest. Compare versions per filename.
- Check PUT against fresh disk bytes. Use filesystem identity and timestamps only to detect races during staging and recheck content if they change. Keep atomic replacement, exclusive creation, directory no-follow reads and explicit single-file symlink support. Metadata changes and byte-identical replacements leave queued edits and the editor intact.
- A heading is addressed by filename and heading line number within that file. A dated agenda item also identifies its timestamp by its source span in the current document snapshot. Recurring occurrences additionally carry the base slot. New headings default to the top level of `inbox.org`. Default filing destinations are the selected file in single-file mode or the directory’s `Mediant.org` (the legacy `inbox` response field). A PUT with an empty version can create either missing capture file in directory mode.
- Single-file GET exposes the percent-encoded basename in the `Mediant-Source-Name` header for the document reader and includes optional `inboxSource` for the sibling `inbox.org`. Its PUT specifies that basename. POST `/api/refile` accepts an optional source path (default `inbox.org`), source line, destination path, action and both versions. A move can target a project in `inbox.org`. In single-file mode the selected file uses the empty source path for a move to the Inbox. Recompute the structural move from fresh bytes. Keep the recovery record until both replacements succeed. See [Interrupted moves](docs/BROWSER.md#interrupted-moves).
- Saves queue independently per file. The rendered agenda includes pending edits so row line numbers match the text used by the next edit. The browser refreshes the affected source after a conflict and discards its stale queued saves. A change to one file leaves the editor and queue for a different file active.
- The watcher checks membership and compares content digests after a 100 ms debounce. Rehash notified paths or all paths for unnamed events. SSE emits `data: <changeToken>\n\n` only for content changes, additions, renames, or removals after the initial connection event. The browser re-reads the snapshot and compares versions. PUT returns the saved version and current SSE token. A stale write returns HTTP 409 with the current file version.
- `--daemon` re-execs the CLI detached with `MEDIANT_CHILD=1` and prints its PID. Stop a daemon with `kill <pid>`.

## Design principles

- **Org is the storage format, not the user interface.** Ordinary agenda operations should not require knowledge of Org syntax, document hierarchy, serialization or internal identifiers. Expose user intent rather than implementation mechanics. Preserve source fidelity behind the editing interface, and expose advanced capabilities only where they serve a concrete user need.
- **Org is the input language.** Use Emacs Org as the grammar reference. Extend structural coverage independently of the agenda and its six task states.
- **Preserve source.** Keep unknown text and formatting. Add editable fields only when their syntax elements can be addressed precisely.
- **Track individual dates.** A heading may own many distinct timestamps. Carry the source snapshot location and base slot through the agenda, renderer and edit panel.
- **Keep source selection and parsing separate.** Directory mode selects files and the parser reads each independently.
- **Parser types stay close to Org semantics.** `OrgEntry` mirrors the source. No display logic leaks in.
- **Timestamps store strings, not Dates.** `date` is `"2026-04-07"`, times are `"15:15"`. Conversion happens via helpers in `timestamp.ts`.
- **Recurrence expansion is always bounded.** `expandRecurrences()` and `expandOccurrences()` only generate occurrences within a given date range. Never expand globally.
- **Exceptions are keyed by base date, not final date.** A rescheduled occurrence on Tue 12 May still lives under `:EXCEPTION-2026-05-11:` if the base series hit Mon 11 May. UI labels reflect final date/time; property writes round-trip through the unshifted base slot.
- **Exceptions on non-repeating entries are parsed but inert.** `entry.exceptions` is populated regardless of whether the entry has a repeater; expansion simply never runs. Do not "fix" this by applying the map to the single timestamp.
- **`:SERIES-UNTIL:` is exclusive and base-slot-based.** An occurrence whose base date equals `seriesUntil` is not generated; the successor heading (if any) may start *on* that date without overlap. Reschedules keyed at/after the end are ignored because the base slot no longer exists, but a valid base slot before `seriesUntil` may still be moved past the cutoff. Like exceptions, it is parsed-but-inert on non-repeating entries.
- **New property drawers must stay Org-compatible.** When creating a drawer, place it immediately after the heading and any planning lines, before body text or standalone active timestamp lines. The parser and optional Elisp integration still read legacy drawers later in an entry, but new writes should work with Org's property APIs.
- **Override is behaviour, note is metadata.** A single occurrence can carry both (e.g. `shift +45m` + a note, or `cancelled` + a note). A cancelled+note pair is intentionally allowed.
- **All dates use local time.** No timezone handling — Org files don't encode timezones.
- **Task status and dates are independent.** Recognize six states. `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE` are equivalent Org keywords for one state, alongside `NEXT`, `TODO`, `WAITING`, `DONE` and `CANCELLED`. Preserve the source keyword whenever the status stays the same. Use `SOMEDAY/MAYBE` for new entries and transitions into this state. File-declared custom states remain source fields outside the task UI.
- **Readonly stage outputs.** Keep parser and agenda fields readonly across stage boundaries. Use local mutable state for parsing and UI updates.

## Org syntax scope

See `ORG-SYNTAX.md` for the full breakdown of supported, gracefully ignored, and unsupported syntax.

**Calendar semantics, not calendar programs.** Diary sexp evaluation (including individual diary functions) is outside scope. Preserve diary expressions without evaluating or silently converting them; do not introduce an Elisp runtime or diary evaluator. Keep standard Org repeaters for simple recurrence. Use the documented RRULE subset for events and singly planned tasks. A scoped event rule belongs to its timestamp. A bare event key requires one active timestamp and no planning. Scope the event key when adding a plan. An inline repeater takes precedence. Both inline planning repeaters and task rules advance the stored planning date only on completion. The web agenda shows just the outstanding plan plus preceding skipped slots. Project the first non-cancelled base slot with its move and note, and advance from that base slot. Preserve the active state and interval phase, respect SERIES-UNTIL and skip missed dates only with RRULE-MODE: skip. See `PHILOSOPHY.md`.

The capture form writes conventional new headings. Existing entries are edited at their original syntax locations. Active dates may appear in titles, planning, prose, tables and list items. Closed opaque blocks protect all their contents. Agenda and editor titles use the same visible text. Keep embedded dates in place when renaming an entry. The editor shows one field per date and a closing endpoint for each range. Legacy properties retain their heading-wide meaning. Scoped properties isolate edits to individual repeating timestamps.

## UI structure

- **Deadline and overdue overview.** Only NEXT, TODO and WAITING with past planning dates become overdue. Include informational and Someday/Maybe deadlines in the upcoming overview. Return open tasks to their lists after their last event or range ends if no planning dates remain relevant. Someday/Maybe planning dates can pass without becoming overdue. Upcoming deadlines from today through 30 days ahead can appear in the overview or on their calendar days. An overview deadline suppresses its matching calendar occurrence only. Scheduled appearances for the same task keep their own dates. Overdue appearances can appear in both places. Click a due-day label to toggle completion.
- **Calendar.** Seven consecutive days by default, or 30 with **Show more days**. Navigation moves by the active range. Today has a tinted background and date label. Use localized Today and Tomorrow labels with the date, then weekday names. Keep today’s heading whenever the displayed range includes today. Date headings open the shared panel with the selected day and no status. Show the year on the first visible date in a different year.
- **Annual events.** `:SHOW-YEARS: t` enables elapsed years for annual event timestamps on the heading. Subtract the original year from the unshifted slot year. Keep the original title and date. The first occurrence has no suffix. Year counts affect presentation only.
- **Calendar items.** All-day items appear first, followed by untimed planning items and then timed items ordered by start time. Status and time appear in secondary metadata. Titles can include priority marks and recurrence chips. Agenda, Projects and Areas share the inline description toggle in `src/ui/description.ts`. Show it only for nonempty descriptions and keep folds local to each appearance until reload.
- **Availability.** Store only the local `:EARLIEST:` date and optional HH:MM. Derive the latest date and time across the entry and all enclosing projects. Keep availability independent of scheduled dates, calendar visibility and filters. Later lists only deferred NEXT and TODO actions sorted by effective date. Release them at the specified local minute without writing Org. Date-only values release at midnight and use 09:00 for relative reminders. Keep the absolute value on repeating tasks. Quick capture accepts `:e` with a date and optional time. See [Earliest and Later](README.md#earliest-and-later).
- **Undated lists.** Tasks shows `NEXT` followed by `TODO`. Undated `DONE` and `CANCELLED` tasks have separate lists after Someday/Maybe. The **Waiting** list shows every `WAITING` heading once regardless of dates, including those also in the calendar, deadline or overdue overview, and the Someday/Maybe list includes `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE`. Optional Someday/Maybe grouping lists each task once per effective tag, alphabetically by tag with untagged tasks last. Each group follows filename order across files and source order within each file. Use **Next**, **Todo**, **Waiting**, **Someday/Maybe**, **Done** and **Cancelled** in English and **Neste**, **Oppgave**, **Venter**, **Mulighet**, **Ferdig** and **Avlyst** in Norwegian. Keep **Waiting for** and **Venter på** as prefixes for names. Norwegian group labels are **Når jeg har tid**, **Venter** and **Muligheter**, with **Mulighet** as the singular status.
- **Waiting.** Optional local `:WAITING_FOR:` names are active only for WAITING tasks. Preserve names across state changes. Suggest names from loaded sources and accept `:w` alone or `:w Full name` in quick capture. Only recognized markers at word boundaries, including tags and priorities, terminate values. Preserve legacy `:w=name` and `:w="Full name"`. Click a name in the agenda to capture a new Waiting task with the name prefilled. Match names case-insensitively when grouping. Optional grouping keeps source order within each group and unnamed tasks last.
- **Completion.** The agenda control marks an open task done, advances every repeating plan while preserving the active state and all event dates, or reopens a completed or cancelled task as `TODO`. The edit-panel status control changes the heading keyword without advancing dates. DONE closes planning appearances and leaves independent events visible. CANCELLED covers the entire heading. Closed and skipped appearances use muted styling.
- **Checklists.** Checklist rows display beneath items in the calendar, upcoming deadlines, and undated lists. Clicking a checkbox writes its marker to the original source file. The task editor can add, rename, remove, or toggle checklist items.
- **Occurrence editing.** Moved instances show an earlier/later chip. Skipped occurrences show a small mark and muted styling. Notes appear under the occurrence. The **This occurrence** section on a repeating entry autosaves skip, move, note, and stop-after changes. The title’s `data-base-date` uses the unshifted slot.
- **Filters.** Title, status, priority, and tags apply together across the current agenda. Match every whitespace-separated search term against the displayed title, effective tags or any enclosing project name in any order, ignoring case. Hide empty days except today and temporarily expand matching lists during search. An empty today heading does not count as a search result. Escape closes the search and keeps other filters. Display and filter by `effectiveTags` from the heading, its ancestors and the document’s `#+FILETAGS`. Edit only `localTags`. Multiple selected tags require an item to have every tag. Selected visible tags and priority badges are highlighted. **Hide tags** preserves the selection. Press `x` to clear all filters. The **Done** and **Cancelled** filters reveal their respective tasks even when **Hide completed & skipped** is active.
- **Settings.** The Filters button beside search holds status, priority and tags. Settings holds tag visibility, empty-day visibility, completed and skipped visibility, deadline placement, range length, notifications, and language. Checked checklist rows are hidden with **Hide completed & skipped**. **Hide empty days** applies after filtering and keeps today’s heading. Remove the day container when no headings remain. See [Local storage](docs/BROWSER.md#local-storage) for preference keys.
- **Notifications.** Reminders are independent of filters and navigation. Exclude skipped occurrences and CANCELLED headings. Done and Someday/Maybe suppress planning reminders but allow event reminders. Use the effective start after moves. Local `:REMIND:` rules replace the heading’s defaults. Fixed reminders need no agenda date. Project relative reminders over the target window and filter by delivery time. See [Custom reminders](README.md#custom-reminders). By default notify once per range, one hour before a timed start or at 09:00 on the first day of an all-day event. Exclude untimed planning. Check today and tomorrow in server local time for Web Push or browser local time for browser timers. See [Web Push notifications](README.md#web-push-notifications).
- **Areas.** A local `:AREA:` declares a tag. Use only effective tags for membership across files. Keep empty cards, flag conflicting declarations and omit the defining heading from its own notes. `src/agenda/areas.ts` consumes project state without affecting it. `src/ui/areas.ts` shares project rows and the standard editor. See [Areas](README.md#areas).
- **Projects.** Show direct commitments and Someday/Maybe items separately. Derive Next for local parallel and sequential PROJECT-MODE settings in the project index. Use effective state for review, grouping and filtering, and the source keyword for editing. Keep upcoming events separate from action counts. They defer empty and outcome review while present. Include future one-off starts and 30 local calendar days of repeating starts with exceptions applied. Project outcomes stay out of ordinary Tasks. Suspend undated descendants of inactive projects while retaining all waits, dated appearances and reminders. Link Agenda to the nearest project or the outcome itself. See [Projects](README.md#projects).
- **Documents.** Read all loaded sources in outline order, including undated notes. Keep fold state local to the page. Search headings and body text together per section. Temporarily expand matches and ancestors, restoring folds when the query clears. Open the standard editor for every visible heading by filename and source line. Reorder only adjacent, visible same-level siblings in the same file. Swap full subtrees and keep folds with the moved headings. Never skip filtered or commented siblings.
- **Inbox.** Show and count visible level-one headings in `inbox.org` without project or area designation, status, active timestamps or planning dates. Tags alone leave notes in Inbox, including notes shown in Areas. Include their descendants. Project every entry independently for the agenda and reminders. Preserve full subtrees on moves. Plain quick capture creates an ordinary root heading. A state or planning marker captures a task and a standalone active date captures an event.
- **Capture and edit.** `q`, `a` and **Write** open the same panel. Preview shorthand only in new titles and transfer it to the fields when focus moves to another control. Enter in the title queues a valid capture and immediately resets the open panel. Escape keeps a local draft without creating a heading. Clicking outside captures valid new input. Quick capture accepts status prefixes or inline states, priorities, tags, scheduled dates, deadlines and active timestamps. It shares `src/dateInput.ts` with the editor. Existing entries autosave valid edits as fields change. Use one editor with optional status, active dates, planning and checklists. Preserve custom keywords and keep existing headings in place. Start with the title focused and no preset or task status. Every editor offers a location. Explicit filing moves an existing subtree within or between documents. Default new headings to the root of `inbox.org` regardless of status and dates. Project actions and subprojects start under the selected project. Repeated action captures keep that parent. Use the shared Location picker for project assignment and verify the selected parent snapshot when recovering drafts.
- **Drafts.** Preserve raw forms and quick captures while typing, including invalid input. Flush on pagehide and hidden visibility. Reopening a draft is local. Require explicit submission, preserve newer input across save acknowledgements, and offer a separate copy on conflict. The CLI's `Mediant-Draft-Scope` header scopes IndexedDB to the target path and guards writes after a server target switch. See [Unsaved changes](docs/BROWSER.md#unsaved-changes).
- **Date fields.** See [Date input shorthand](docs/BROWSER.md#date-input-shorthand) for supported date and time forms and locale tokens. Keep display labels centralized in `src/dateLabels.ts`.
- **Keyboard.** See [Keyboard shortcuts](README.md#keyboard-shortcuts) for global keys. Text inputs, textareas, selects, and other editable controls suspend them. The tag picker supports arrow keys and Enter to select a suggestion, plus Backspace in an empty tag field to remove the last selected tag.

## Testing

For behavior shared by the web and standalone Emacs agendas, add input and expected output to `test/semantics.json`. Run `npm run test:semantics` to exercise both implementations. See [Development](README.md#development) for the example format.

Vitest covers the parser, agenda, browser, and server. The CLI suite opens local loopback listeners. ERT covers the optional Emacs packages.

- `src/org/__tests__/timestamp.test.ts` — parsing, helpers, recurrence expansion edge cases (month boundaries, leap years), per-occurrence exception application (cancelled / shift / reschedule, including midnight rollover in both directions)
- `src/org/__tests__/document.test.ts` and `emacs.test.ts` — lossless structure, mutation identity and batch Org differential tests
- `src/__tests__/timestamp-editor.test.ts` — browser edits to individual inline dates and range endpoints
- `src/org/__tests__/parser.test.ts` — headings, states, tags, planning, timestamps, body text, drawers, checkbox items, `parseOverride` grammar, exception-key scanning inside PROPERTIES drawers, full integration
- `src/org/__tests__/description.test.ts` — `formatDescriptionLine` formatting: ordinary lines, src-block marker escaping, and leading-comma escaping
- `src/org/__tests__/drawer.test.ts` — `upsertProperty` / `removeProperty` round-trips (create drawer in correct position, append/update/remove keys, drop empty drawer, idempotent writes)
- `src/org/__tests__/sourceEdit.test.ts` — block edits, heading status changes, completion and repeater advancement, checkbox toggles, and quick capture
- `src/org/__tests__/project.test.ts`, `src/agenda/__tests__/projects.test.ts` and `src/__tests__/projects.test.ts` — local designation, direct ownership, review, capture, navigation, completion and moves
- `src/agenda/__tests__/generate.test.ts` — classification, recurrence, sorting, day-range structure, exception threading onto `AgendaItem`, full integration
- `src/ui/__tests__/render.test.ts` — DOM structure, agenda sections, badges, tags, checklists, recurrence chips and notes, filters, and settings
- `src/ui/__tests__/notifications.test.ts` — notification preference, permission handling, and scheduling behavior
- `src/__tests__/i18n.test.ts` — locale detection (en/nb/it/de), stored locale preference, string lookup, and fallback behavior
- `src/__tests__/main.test.ts` — browser-level integration for static mode, TODO toggles, series editing, occurrence exceptions, and persistence
- `src/__tests__/drafts.test.ts` — IndexedDB recovery across restarts, target isolation, incomplete input, explicit retry, conflicts and discard
- `src/__tests__/main-server.test.ts` — browser-level integration for server mode single-file and directory writes, captures, and per-file save queues during SSE reloads
- `server/push.test.ts` — encrypted delivery, restart persistence, expiry, retries and occurrence selection
- `server/cli.test.ts` — CLI/server behavior for static serving, default `Mediant.org` selection, source API shape, per-file writes and version conflicts, and SSE for edits and directory membership changes
- `elisp/mediant-org-agenda-test.el` — ERT coverage for the Org agenda integration using temporary Org files
- `elisp/mediant-capture-templates-test.el` — ERT coverage for capture keys, targets, timestamp formatting, and status prompts

Always run tests after changes to parser, timestamp, drawer, source-edit, agenda, rendering, notification, i18n, main integration, server logic, or the optional Elisp integration.

## Conventions

- Calendar ranges run from midnight on the first visible day through 23:59:59.999 on the last visible day, in local time. The deadline overview has its own horizon relative to today.
- `sourceLineNumber` is 1-based within `sourceFile`. The unnamed source is used for static and single-file mode.
- Descriptions use the first contiguous run of direct prose and adjacent ordinary list items, including intervening blank lines and inline dates. Fall back to the first ordinary list when no direct prose exists. Exclude checkboxes, state logs and their continuations. The first direct `#+begin_src description` block takes precedence and remains editable in place. Use a literal block for input that would become separate Org elements.
- Planning is scanned on consecutive `DEADLINE:`- or `SCHEDULED:`-led lines immediately below a heading. Planning timestamps populate `entry.planning`. Other supported active timestamps populate `entry.timestamps`, whether they appear in heading titles, prose, tables, list items, or on their own lines.
- Make source changes with parser-owned ranges. Keep element mutations in `src/org/sourceEdit.ts` and property mutations in `src/org/drawer.ts`.

## Non-goals (v1)

- Rendering the document hierarchy in Agenda. Keep rows flat, with a link to the nearest project. Derive membership and subprojects in the agenda layer.
- Arbitrary property drawers beyond `:AREA:` / `:PROJECT:` / `:PROJECT-MODE:` / `:WAITING_FOR:` / `:EARLIEST:` / `:REMIND:` / `:RRULE:` / `:RRULE-MODE:` / `:SHOW-YEARS:` / `:EXCEPTION-…:` / `:EXCEPTION-NOTE-…:` / `:SERIES-UNTIL:`; habits, clocking, `:STYLE:`, `:CATEGORY:`, effort estimates
- "This and future" split operations (tracked in SOMEDAY.md)
- Timezone handling
- Advanced state workflows / custom TODO sequences
- Export to other formats
