# AGENTS.md

## Project overview

Mediant is a minimal Org-mode parser and agenda viewer. It parses a focused subset of Org syntax and renders a rolling agenda in HTML/CSS, with a 7-day default and optional 30-day month-ahead view. It runs in two modes: a **static mode** where users paste Org content into a textarea (localStorage-backed), and a **server mode** where a local Node CLI (`mediant [file.org | dir]`) serves the UI against an Org file (`Mediant.org` by default) or all top-level Org files in a directory and streams changes over `/api/source` + SSE. No framework dependencies.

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
| `src/org/timestamp.ts` | Timestamp parsing, Date conversion, recurrence expansion, per-occurrence exception application. Owns Org timestamp conversion and recurrence stepping. Exports `expandRecurrences()` for base slots and `expandOccurrences()` for occurrences with exceptions applied. |
| `src/org/parser.ts` | Line-by-line Org parser → `OrgEntry[]`. Uses `timestamp.ts` to parse timestamp values and records the source file and its line numbers. Reads `:EXCEPTION-<date>:`, `:EXCEPTION-NOTE-<date>:`, and `:SERIES-UNTIL:` keys inside `:PROPERTIES:` drawers; every other drawer and every other property key is skipped. |
| `src/org/model.ts` | Parser output types: `OrgEntry` (including `seriesUntil`), `OrgPlanning`, `TodoState`, `Priority`, `CheckboxItem`, `RecurrenceOverride`, `RecurrenceException`. |
| `src/org/description.ts` | Description block formatting helpers: `formatDescriptionLine()` indents lines by two spaces and comma-escapes `#+begin_src`/`#+end_src` markers and leading commas so body text round-trips safely as literal src-block content. |
| `src/org/drawer.ts` | Property-drawer text mutation helpers (`upsertProperty`, `removeProperty`). Operate on raw source strings; preserve key order and other drawer content; used by the edit panel to write exception properties. |
| `src/org/sourceEdit.ts` | Pure raw-source mutation helpers used by UI actions: replace an entry block while preserving body text, set a task status, toggle completion, advance repeating timestamps when marking done, and toggle checkbox completion. |
| `src/agenda/model.ts` | Agenda/render types: `AgendaItem`, `AgendaDay`, `AgendaWeek`, `DeadlineItem`, `OverdueItem`, `UndatedTaskItem`, `RenderCategory`, `AgendaItemOverride`. |
| `src/agenda/generate.ts` | Range generation from a start date, recurrence expansion with exceptions (bounded to requested range), classification, sorting, overdue and undated-task collection. |
| `src/dateLabels.ts` | Locale-aware day/month labels for agenda headers and date formatting. Picks the correct array for the active locale (`en`/`nb`/`it`/`de`). Keep display labels centralized here instead of duplicating arrays. |
| `src/ui/render.ts` | Renders calendar days, the deadline overview, and undated lists. Handles settings controls, occurrence chips and notes, and active filter states. |
| `src/ui/notifications.ts` | Stores notification preference, requests permission, and schedules reminders for eligible timed items today. |
| `src/i18n.ts` | English, Norwegian, Italian, and German UI strings, locale detection, and locale persistence (`mediant-locale`). |
| `src/ui/style.css` | Styles for the agenda, settings, quick capture, and side panel. |
| `src/main.ts` | Entry point. Probes `/api/source` on boot; if present, enters server mode (loads the served sources, tracks versions per file, subscribes to `/api/events`, and queues saves by filename). Otherwise shows the textarea input screen backed by localStorage. Owns keyboard shortcuts, filters, quick capture, checkbox actions, add/edit panels, and the "This occurrence" section that writes exception properties via the drawer helpers. |
| `server/cli.mjs` | Node CLI + HTTP server. `mediant [file.org \| dir] [--port N] [--daemon]`. With no target it uses `./Mediant.org`. Directory mode serves top-level regular `.org` files and captures to `Mediant.org`. Directory reads return `{ files, inbox }` and directory writes include the target filename. Version mismatch returns 409. `GET /api/events` SSE backed by `fs.watch` (debounced). Node built-ins only, no deps. |
| `elisp/mediant-org-agenda.el` | Optional Emacs Org agenda integration. Global minor mode that runs on `org-agenda-finalize-hook`, reads Mediant exception properties from source headings, filters cancelled/cutoff occurrences, inserts moved synthetic agenda lines, and renders exception notes. |
| `elisp/mediant-org-agenda-test.el` | ERT tests for the optional Org agenda integration. Uses temporary Org files and real `org-agenda-list` generation to verify exception display behavior. |
| `elisp/mediant-capture-templates.el` | Optional Org capture templates for Mediant.org. Defines `mediant--read-timestamp` (wraps `org-read-date`, formats an active timestamp string with optional repeater) and registers eight `org-capture` templates under `with-eval-after-load 'org-capture`. Task templates prompt for status with `t` (undated), `d` (deadline), `s` (scheduled), or `b` (both). Planned templates prompt for dates after status. Event keys are `e` (one-off event) and `w`/`m`/`y` (weekly/monthly/yearly recurring event). Templates append under `* Tasks` or `* Events` in `(expand-file-name "Mediant.org" org-directory)`, evaluated lazily at `org-capture` load time. |
| `elisp/mediant-capture-templates-test.el` | ERT tests for the capture templates. Covers `mediant--read-timestamp` output format (date-only, with time, repeater, end time, custom prompt) and template registration (all keys present, correct order, correct target headings, correct file path), plus all five task statuses in undated and planned templates. |

## Commands

```sh
npm test                                    # run all Vitest suites
npm run test:watch                          # run Vitest in watch mode
npx vite                                    # start the static-mode dev server
npm run build                               # build dist/
npm start                                   # build and serve ./Mediant.org
npm start -- ~/org/work.org                 # build and serve one file
npm start -- ~/org/ --port 4242             # build and serve a directory
npx tsc --noEmit                             # check TypeScript

emacs -Q --batch -L elisp -f batch-byte-compile elisp/mediant-org-agenda.el
emacs -Q --batch -L elisp \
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

- `server/cli.mjs` uses Node built-ins. The server binds to `127.0.0.1` and relies on the surrounding access layer for authentication.
- An explicit file or the default `./Mediant.org` uses the single-file API. GET returns `{ content, version }`, and PUT accepts the same fields. The version is `mtimeMs` as a string. The CLI creates a missing single-file target on startup.
- Directory mode scans top-level regular `.org` files. Symbolic links and nested directories are out of scope. GET returns `{ files: [{ path, content, version }], inbox }`. PUT accepts `{ path, content, version }` for one file. The path is a basename and the version is opaque and per-file.
- An existing entry is addressed by its filename and line number within that file. New captures go to the selected file in single-file mode or the directory’s `Mediant.org` inbox. A PUT with an empty version can create a missing inbox.
- Saves queue independently per file. The rendered agenda includes pending edits so row line numbers match the text used by the next edit. The browser refreshes the affected source after a conflict and discards its stale queued saves. A change to one file leaves the editor and queue for a different file active.
- The directory watcher compares versions after a 100 ms debounce. SSE emits `data: <changeToken>\n\n` after saves and external changes, additions, renames, or removals. The browser re-reads the snapshot and compares versions. PUT returns the saved version and current SSE token. A stale write returns HTTP 409 with the current file version.
- `--daemon` re-execs the CLI detached with `MEDIANT_CHILD=1` and prints its PID. Stop a daemon with `kill <pid>`.

## Design principles

- **Mediant.org is an Org-readable dialect, not just a subset.** The source should remain readable and editable as Org text, but Mediant's syntax choices serve Mediant's agenda model first.
- **Do not chase broad Org compatibility.** Reject Org features when they would create ambiguous editing, multiple plausible source locations, or DevTools-like UI. Do not add a feature merely because Org-mode supports it.
- **Add Mediant syntax only for agenda behavior.** A Mediant-specific extension is appropriate when it models real calendar/task behavior the app needs while preserving one clear source location and one clear UI meaning. Recurrence exceptions are the model: one repeating heading owns its per-occurrence changes in its property drawer.
- **Keep one canonical temporal source per item.** Every editable UI field must map to one obvious source location. Unknown Org should be preserved where possible, not interpreted.
- **Preservation and editing are different.** Mediant may preserve more Org than it understands, and may understand more Org than it edits. It should only edit canonical, simple fields.
- **Keep source selection and parsing separate.** Directory mode selects files. The parser reads each file independently. Org-roam, backlinks, inherited tags, and arbitrary timestamps in prose stay outside the agenda model.
- **Parser types stay close to Org semantics.** `OrgEntry` mirrors the source. No display logic leaks in.
- **Timestamps store strings, not Dates.** `date` is `"2026-04-07"`, times are `"15:15"`. Conversion happens via helpers in `timestamp.ts`.
- **Recurrence expansion is always bounded.** `expandRecurrences()` and `expandOccurrences()` only generate occurrences within a given date range. Never expand globally.
- **Exceptions are keyed by base date, not final date.** A rescheduled occurrence on Tue 12 May still lives under `:EXCEPTION-2026-05-11:` if the base series hit Mon 11 May. UI labels reflect final date/time; property writes round-trip through the unshifted base slot.
- **Exceptions on non-repeating entries are parsed but inert.** `entry.exceptions` is populated regardless of whether the entry has a repeater; expansion simply never runs. Do not "fix" this by applying the map to the single timestamp.
- **`:SERIES-UNTIL:` is exclusive and base-slot-based.** An occurrence whose base date equals `seriesUntil` is not generated; the successor heading (if any) may start *on* that date without overlap. Reschedules keyed at/after the end are ignored because the base slot no longer exists, but a valid base slot before `seriesUntil` may still be moved past the cutoff. Like exceptions, it is parsed-but-inert on non-repeating entries.
- **New property drawers must stay Org-compatible.** When creating a drawer, place it immediately after the heading and any planning lines, before body text or standalone active timestamp lines. The parser and optional Elisp integration still read legacy drawers later in an entry, but new writes should work with Org's property APIs.
- **Override is behaviour, note is metadata.** A single occurrence can carry both (e.g. `shift +45m` + a note, or `cancelled` + a note). A cancelled+note pair is intentionally allowed.
- **All dates use local time.** No timezone handling — Org files don't encode timezones.
- **Task status and dates are independent.** Recognize the five fixed heading keywords `NEXT`, `TODO`, `WAITING`, `SOMEDAY`, and `DONE`. Other keywords remain part of the title.
- **Readonly stage outputs.** Keep parser and agenda fields readonly across stage boundaries. Use local mutable state for parsing and UI updates.

## Org syntax scope

See `ORG-SYNTAX.md` for the full breakdown of supported, gracefully ignored, and unsupported syntax.

**Canonical entries.** The editor writes events as a plain heading with one standalone active timestamp. It writes tasks with `NEXT`, `TODO`, `WAITING`, `SOMEDAY`, or `DONE` and an optional planning line, placing `DEADLINE:` before `SCHEDULED:`. The parser can read either planning order, consecutive planning lines, and standalone timestamps on tasks.

**Supported fields.** Headings, fixed task statuses, priority cookies, heading tags, active dates and same-day time ranges, repeaters, descriptions, and checkbox lists. Progress cookies stay as literal title text. Multi-day timestamp ranges store the closing date as metadata and render from the opening timestamp.

**Mediant extensions.** `EXCEPTION-<date>` and `EXCEPTION-NOTE-<date>` apply to the unshifted base slot. `SERIES-UNTIL` is an exclusive cutoff on base slots. The optional Emacs integration applies these properties to Org agenda display.

**Raw source.** Prose, inactive timestamps, plain lists, and tables generally remain as raw lines. Only `#+begin_src description` is opaque to the parser. Generic block contents can contain lines that the parser recognizes as agenda syntax. See [source editing](ORG-SYNTAX.md#source-editing) for the rewrite boundary.

## UI structure

- **Deadline and overdue overview.** Open tasks with past planning dates appear most overdue first. Upcoming deadlines from today through 30 days ahead can appear in the overview or on their calendar days. An overview deadline suppresses its matching calendar occurrence only. Scheduled appearances for the same task keep their own dates. Overdue appearances can appear in both places. Click a due-day label to toggle completion.
- **Calendar.** Seven consecutive days by default, or 30 with **Show more days**. Navigation moves by the active range. Today has a tinted background and date label. Date headings open the event panel with the selected day. The date label includes the year when it differs from the current year.
- **Calendar items.** All-day items appear first, followed by untimed planning items and then timed items ordered by start time. Status and time appear in secondary metadata. Titles can include priority marks and recurrence chips. The timed and planning section shows descriptions below their items.
- **Undated lists.** Tasks groups `NEXT`, `TODO`, then `DONE`. Waiting shows `WAITING`, and Someday shows `SOMEDAY`. Each group follows filename order across files and source order within each file. Norwegian labels are **Når jeg har tid**, **Venter**, and **Når jeg har lyst**.
- **Completion.** The agenda control marks an open task done, advances a repeating task while preserving its state, or reopens a completed task as `TODO`. The edit-panel status control changes the heading keyword without advancing dates. Completed and skipped rows use muted styling.
- **Checklists.** Checklist rows display beneath items in the calendar, upcoming deadlines, and undated lists. Clicking a checkbox writes its marker to the original source file. The task editor can add, rename, remove, or toggle checklist items.
- **Occurrence editing.** Moved instances show an earlier/later chip. Skipped occurrences show a small mark and muted styling. Notes appear under the occurrence. The **This occurrence** section on a repeating entry autosaves skip, move, note, and stop-after changes. The title’s `data-base-date` uses the unshifted slot.
- **Filters.** Status, priority, and tags apply together across the agenda. Multiple selected tags require an item to have every tag. Selected visible tags and priority badges are highlighted. **Hide tags** preserves the selection. Press `x` to clear all filters. The **Done** status filter reveals completed tasks even when **Hide completed & skipped** is active.
- **Settings.** The menu holds status, tag visibility, empty-day visibility, completed and skipped visibility, deadline placement, range length, notifications, and language. Checked checklist rows are hidden with **Hide completed & skipped**. **Hide empty days** applies after filtering and removes the day container when all days are empty. See [Local storage](README.md#local-storage) for preference keys.
- **Notifications.** The UI requests browser permission from settings. Each render reschedules reminders for timed, non-skipped occurrences today within the tag- and priority-filtered date range. Reminders fire an hour before the start when that reminder time is still ahead.
- **Capture and edit.** `q` opens quick capture. `Enter` saves an undated task, clears the field on success, and keeps it focused. Quick capture accepts an optional status prefix, priority marks, and trailing tags. `a` or **Write** opens the add panel, which captures valid input when closed. Existing entries autosave valid edits as fields change. The editor keeps the original task/event type. New tasks and events append under `* Tasks` or `* Events` in the capture source.
- **Date fields.** See [Date input shorthand](README.md#date-input-shorthand) for supported date and time forms and locale tokens. Keep display labels centralized in `src/dateLabels.ts`.
- **Keyboard.** See [Keyboard shortcuts](README.md#keyboard-shortcuts) for global keys. Text inputs, textareas, selects, and other editable controls suspend them. The tag picker supports arrow keys and Enter to select a suggestion, plus Backspace in an empty tag field to remove the last selected tag.

## Testing

Vitest covers the parser, agenda, browser, and server. The CLI suite opens local loopback listeners. ERT covers the optional Emacs packages.

- `src/org/__tests__/timestamp.test.ts` — parsing, helpers, recurrence expansion edge cases (month boundaries, leap years), per-occurrence exception application (cancelled / shift / reschedule, including midnight rollover in both directions)
- `src/org/__tests__/parser.test.ts` — headings, states, tags, planning, timestamps, body text, drawers, checkbox items, `parseOverride` grammar, exception-key scanning inside PROPERTIES drawers, full integration
- `src/org/__tests__/description.test.ts` — `formatDescriptionLine` formatting: ordinary lines, src-block marker escaping, and leading-comma escaping
- `src/org/__tests__/drawer.test.ts` — `upsertProperty` / `removeProperty` round-trips (create drawer in correct position, append/update/remove keys, drop empty drawer, idempotent writes)
- `src/org/__tests__/sourceEdit.test.ts` — block edits, heading status changes, completion and repeater advancement, checkbox toggles, and quick capture
- `src/agenda/__tests__/generate.test.ts` — classification, recurrence, sorting, day-range structure, exception threading onto `AgendaItem`, full integration
- `src/ui/__tests__/render.test.ts` — DOM structure, agenda sections, badges, tags, checklists, recurrence chips and notes, filters, and settings
- `src/ui/__tests__/notifications.test.ts` — notification preference, permission handling, and scheduling behavior
- `src/__tests__/i18n.test.ts` — locale detection (en/nb/it/de), stored locale preference, string lookup, and fallback behavior
- `src/__tests__/main.test.ts` — browser-level integration for static mode, TODO toggles, series editing, occurrence exceptions, and persistence
- `src/__tests__/main-server.test.ts` — browser-level integration for server mode single-file and directory writes, captures, and per-file save queues during SSE reloads
- `server/cli.test.ts` — CLI/server behavior for static serving, default `Mediant.org` selection, source API shape, per-file writes and version conflicts, and SSE for edits and directory membership changes
- `elisp/mediant-org-agenda-test.el` — ERT coverage for the Org agenda integration using temporary Org files
- `elisp/mediant-capture-templates-test.el` — ERT coverage for capture keys, targets, timestamp formatting, and status prompts

Always run tests after changes to parser, timestamp, drawer, source-edit, agenda, rendering, notification, i18n, main integration, server logic, or the optional Elisp integration.

## Conventions

- Calendar ranges run from midnight on the first visible day through 23:59:59.999 on the last visible day, in local time. The deadline overview has its own horizon relative to today.
- `sourceLineNumber` is 1-based within `sourceFile`. The unnamed source is used for static and single-file mode.
- Description lines come from `#+begin_src description`. Parsing strips two leading spaces when present and removes one leading escape comma. Lines outside the block are raw source unless they match another recognised construct.
- Planning is scanned on consecutive `DEADLINE:`- or `SCHEDULED:`-led lines immediately below a heading. Active timestamp-only lines populate `entry.timestamps`.
- Full entry edits rebuild canonical fields and can move retained raw lines. Keep reusable raw-source edits in `src/org/sourceEdit.ts` or `src/org/drawer.ts` so they can be tested without DOM setup.

## Non-goals (v1)

- Full Org-mode syntax
- Heading hierarchy in the agenda
- Arbitrary property drawers beyond `:EXCEPTION-…:` / `:EXCEPTION-NOTE-…:` / `:SERIES-UNTIL:`; habits, clocking, `:STYLE:`, `:CATEGORY:`, effort estimates
- "This and future" split operations (tracked in TODO.md)
- Timezone handling
- Advanced state workflows / custom TODO sequences
- Export to other formats
