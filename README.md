# Mediant

A calm, focused agenda backed by plain-text Org files.

> Not every future thing is the same kind of thing.

![Mediant](Mediant.png)

Mediant is not an enterprise productivity platform for collaborative stakeholder alignment workflows.

It's your agenda.

Mediant groups the agenda by how you use it:

* **Deadlines** — things that exert pressure
* **Calendar** — things that have a place in time
* **Tasks** — undated work you have committed to
* **Waiting** — undated tasks that depend on a reply or other prerequisite
* **Someday** — undated possibilities you have set aside

```org
** TODO Pay tax balance :finance:
DEADLINE: <2026-05-31 Sun +1y>

** Public holiday :holiday:
<2026-04-05 Sun>

** SOMEDAY Read Shakespeare :books:
```

---

## The shape of the agenda

### Deadline / Overdue Overview

Deadlines are things that exert pressure.

Overdue items and approaching deadlines appear together in one combined overview at the top. Overdue rows are always part of this section. Upcoming deadlines within the next 30 days can be shown either here or in the calendar.

This section answers questions like:

* What is becoming urgent?
* What am I at risk of forgetting?
* What is pulling on my attention?
* What needs action even if it is not scheduled for a specific day?

Deadlines have gravity.

### Calendar

The calendar shows scheduled tasks and events within the active date range.

If one task has both `SCHEDULED:` and `DEADLINE:`, the scheduled appearance always stays in the calendar. The upcoming deadline appearance is shown either at the top or in the calendar, according to setting; overdue deadlines are visible in both places.

This section answers questions like:

* What does today look like?
* What happens tomorrow?
* When do I actually need to be somewhere?
* What have I committed to on specific days?

### Tasks, Waiting, and Someday

Task status records your relationship to the work:

| Status | Meaning |
| --- | --- |
| `NEXT` | An action you intend to tackle next |
| `TODO` | A task you've committed to |
| `WAITING` | A task that depends on a reply, decision, or other prerequisite |
| `SOMEDAY` | A task you're keeping as a possibility |
| `DONE` | A completed task |

Dates control time-based placement. Any task status can have a scheduled date, a deadline, or a standalone timestamp. For example, `WAITING` with a deadline still appears in the deadline overview. The overview includes open tasks and the calendar can also show completed tasks.

Under **Tasks** (**Når jeg har tid** in Norwegian), undated `NEXT` entries appear first, followed by `TODO` and any visible `DONE` entries. Each group follows filename order across files and source order within each file. Undated `WAITING` entries appear under **Waiting** (**Venter** in Norwegian), and undated `SOMEDAY` entries appear under **Someday** (**Når jeg har lyst** in Norwegian). Existing headings that start with the `NEXT` keyword are recognised as tasks.

---

## What Mediant feels like

Mediant is designed for fast visual scanning.

It gives you:

* overdue items at the top
* upcoming deadlines grouped by temporal urgency or shown on their calendar day
* scheduled tasks and events in the calendar
* recurring tasks and events with per-occurrence exceptions
* Tasks, Waiting, and Someday sections for undated work
* quick capture with keybindings
* add and edit panels
* autosaving field edits
* status, tag, and priority filtering
* optional browser notifications for scheduled tasks and events
* English, Norwegian, Italian, and German UI strings

The interface tries to stay quiet. Features are available, but they should not make the default view feel like a dashboard, a team workspace, or a database admin panel.

Mediant is for "my stuff".

---

## The Mediant dialect of Org

Mediant intentionally supports only a minimal subset of Emacs Org-mode.

Org-mode is enormous, and trying to parse all of it would turn Mediant into a second Org implementation. That is not the goal.

For predictable results, add items to `Mediant.org` through Mediant itself or through the included Org capture templates. You can still edit the file by hand, but Mediant only promises to understand the subset it documents.

## The basic model

Mediant has three layers:

```text
Org sources → parser → agenda → UI
```

In server mode, the Org files on disk are the source of truth.

The parser reads the Mediant.org dialect into structured entries.

The agenda generator decides what should appear in the deadline overview, calendar, or an undated task list for the current view.

The UI renders that agenda and writes edits back to each item’s original source.

Parsing is about the source dialect. Agenda classification is about what the interface needs to show.

---

## Two ways to use it

Mediant can run in two modes. They share the same parser and UI, but they store the Org source differently.

### Static mode

Paste Mediant.org dialect content into the browser.

Everything stays in `localStorage`.

There is no server, no account, no database, and no install step beyond hosting the static files. The browser stores the pasted source in `localStorage` and does not write to a disk file.

This is useful for:

* trying Mediant
* temporary Mediant.org agendas
* simple personal lists
* static hosting
* browser-only use

### Server mode

Run Mediant against a file or a directory. With no target, Mediant uses `./Mediant.org`.

```sh
mediant                      # ./Mediant.org
mediant ~/org/Mediant.org    # explicit file
mediant ~/org/               # every top-level .org file
```

A directory target combines every top-level regular `.org` file into one agenda. The scan skips nested directories and symbolic links. Existing entries are edited in their original files. New tasks and events go to `Mediant.org` in that directory, which Mediant creates on the first capture if needed.

Mediant starts a tiny Node server bound to `127.0.0.1`. The browser loads the sources from disk and receives live updates as files change, appear, or disappear.

That means you can edit the Org files from Emacs and see the browser UI update automatically.

This is useful for:

* using Mediant.org as the real storage format
* combining Emacs editing with a browser agenda
* local desktop use
* mobile access through Tailscale, SSH tunnels, or a reverse proxy
* syncing Org files with Dropbox, Syncthing, git, Nextcloud, or anything else

Mediant does not include authentication. If you expose it beyond localhost, put it behind something you trust.

## Example file

The repository includes a `Mediant.org` that exercises every canonical construct. You can load it directly in server mode or paste its contents into the textarea in static mode.

It covers:

- Tasks under `* Tasks`: `TODO` and `DONE` headings; `[#A]`/`[#B]`/`[#C]` priority cookies; `DEADLINE:`, `SCHEDULED:`, and both on one planning line; checkbox lists with `[X]`/`[ ]` items; `#+begin_src description` blocks (including a line that would be misread as a planning keyword outside the block); `DONE` with a preserved `:LOGBOOK:` drawer; a recurring scheduled task with `:SERIES-UNTIL:`
- Events under `* Events`: timed events with and without description blocks; all-day events; events with `[#A]`/`[#C]` priority cookies; repeating events using all three repeater marks (`+`, `.+`, `++`); `:SERIES-UNTIL:` on a repeating series; all four exception override forms (`cancelled`, `shift`, `reschedule YYYY-MM-DD HH:MM-HH:MM`, and `reschedule YYYY-MM-DD HH:MM`); `:EXCEPTION-NOTE-…:` standalone and combined with an override
- Gracefully ignored constructs: a plain `:PROPERTIES:` drawer with a non-Mediant key; a `:LOGBOOK:` drawer; `# comments`; an Org table; plain list items; an inactive timestamp

---

## Getting started

Install dependencies and start the development server:

```sh
npm install
npx vite
```

The dev server runs at:

```text
http://localhost:5173
```

In this mode, Mediant uses the textarea/static workflow.

Run tests:

```sh
npm test
```

Build the browser bundle:

```sh
npm run build
```

`npm install` only pulls development tooling:

* TypeScript
* Vite
* Vitest
* happy-dom

The shipped runtime uses no npm packages. The browser bundle is static, and the optional server uses only Node built-ins.

---

## Server mode

Build once:

```sh
npm run build
```

Pass an Org file or directory to the CLI. With no argument, the default source is `./Mediant.org`.

```sh
node server/cli.mjs                       # ./Mediant.org
node server/cli.mjs ~/org/Mediant.org     # explicit file
node server/cli.mjs ~/org/                # every top-level .org file
```

With a directory target, the agenda follows edits, additions, renames, and deletions of top-level Org files while the server is running.

By default, the server listens on:

```text
http://localhost:4242
```

Use another port:

```sh
node server/cli.mjs --port 7000
```

Run in the background:

```sh
node server/cli.mjs --daemon
```

After installing globally or linking the package:

```sh
npm install -g .
# or
npm link
```

You can run:

```sh
mediant
mediant --port 7000
mediant --daemon
```

A daemon prints its PID when it starts. Stop it with:

```sh
kill <pid>
```

### Server behavior

In single-file mode, the chosen file receives both edits and captures. If the file is missing on startup, Mediant creates it. In directory mode, each existing item keeps its own source file and new captures go to `Mediant.org`.

The server tracks versions per file and pushes change notifications via Server-Sent Events. If an external editor changes a file before a browser save reaches the server, the server rejects that save with `409` and the UI reloads from disk. Pending saves to other files can continue.

### Security

The server binds to `127.0.0.1` and has no built-in authentication.

For remote access, use something like:

* Tailscale
* an SSH tunnel
* a trusted reverse proxy
* another private network layer

Do not expose the server directly to the public internet unless you have added your own protection in front of it.

---

## Daily workflow

Mediant is designed around a few common actions.

### Capture something quickly

Press `q` to open quick capture.

Type a task and press `Enter` to append it under `* Tasks` as an undated `TODO`. Start the line with `NEXT:`, `WAITING:`, `SOMEDAY:`, `DONE:`, or `TODO:` followed by a space to choose a status. For example, `WAITING: !! Permit reply #work` captures a waiting task with priority B and the work tag.

The field stays focused so you can enter several tasks quickly.

Put `!`, `!!`, or `!!!` before the title, after any status prefix, to set priority C, B, or A. Trailing `#word` tokens become Org tags on the heading.

### Add a task or event

Press `a` to open the add-item panel.

The task panel offers all five statuses and defaults to `TODO`. New tasks are appended under:

```org
* Tasks
```

New events are appended under:

```org
* Events
```

### Edit an existing item

Click an item to open the edit panel.

Edits autosave as fields change. There is no separate Save button.

The editor preserves source text it does not own and updates the relevant canonical fields in the entry’s source file. Changing **Task status** edits only the keyword on the heading, including for a recurring task.

The completion control on an agenda row marks an open task `DONE` or reopens a completed task as `TODO`. Completing a recurring task through that control advances its repeating dates and keeps its open status.

### Filter by task status

Use **Task status** in settings to show one status across the overview, calendar, and undated lists. The filter combines with tags and priority. Selecting **Done** shows completed tasks even while **Hide completed & skipped** is enabled. Press `x` to clear all three filters.

### Work with tags

Click a tag to filter the agenda.

Multiple selected tags use AND semantics: an item must contain every selected tag to remain visible.

Active filters can be cleared by clicking a selected tag again.

### Work with priorities

Mediant understands Org priority cookies in the Mediant.org dialect, such as:

```org
** TODO [#A] Pay invoice
```

Priority can be added through quick capture with leading exclamation marks:

| Input prefix | Org priority |
| ------------ | ------------ |
| `!`          | `[#C]`       |
| `!!`         | `[#B]`       |
| `!!!`        | `[#A]`       |

Priorities can also be used as filters in the interface.

### Work with recurring items

Repeating timestamps render as multiple agenda occurrences.

When editing a recurring occurrence, Mediant can apply a one-off change to that occurrence without changing the whole series.

Supported per-occurrence changes include:

* skip this occurrence
* shift this occurrence by minutes, hours, or days
* reschedule this occurrence to another date or time
* attach a one-off note
* stop the series before a given base occurrence

These changes are stored as ordinary Org properties, so the file remains valid Org.

---

## Keyboard shortcuts

| Key | Action                            |
| --- | --------------------------------- |
| `n` | Next range                        |
| `p` | Previous range                    |
| `t` | Jump to today                     |
| `a` | Open add-item panel               |
| `q` | Open quick capture                |
| `h` | Toggle hide empty days            |
| `d` | Toggle hide completed and skipped |
| `u` | Toggle deadline placement         |
| `m` | Toggle month-ahead view           |
| `x` | Clear status, tag, and priority filters          |

Shortcuts are disabled while typing in form fields.

---

## Date input shorthand

Add and edit fields accept a few shorthand forms:

| Input        | Meaning                          |
| ------------ | -------------------------------- |
| `D` / `DD`   | Day of current or next month     |
| `D/M`        | Day and month                    |
| `D/M/YY`     | Day, month, two-digit year       |
| `D/M/YYYY`   | Full date                        |
| `D mon`      | Day and month name, e.g. `8 jun` |
| `D mon YY`   | Day, month name, two-digit year  |
| `+N`         | N days from today                |
| `mon`..`sun` | Next matching weekday, English   |
| `man`..`søn` | Next matching weekday, Norwegian |
| `lun`..`dom` | Next matching weekday, Italian   |
| `mo`..`so`   | Next matching weekday, German    |

Days and numeric months may be one or two digits. Ambiguous date forms without a year resolve to the next future occurrence. Two-digit years are interpreted in the current century.

Month name tokens are recognised in all four languages regardless of the active locale:

| Month     | English | Norwegian | Italian | German |
| --------- | ------- | --------- | ------- | ------ |
| January   | `jan`   | `jan.`    | `gen`   | `jan`  |
| February  | `feb`   | `feb.`    | `feb`   | `feb`  |
| March     | `mar`   | `mars`    | `mar`   | `mär`  |
| April     | `apr`   | `apr.`    | `apr`   | `apr`  |
| May       | `may`   | `mai`     | `mag`   | `mai`  |
| June      | `jun`   | `juni`    | `giu`   | `jun`  |
| July      | `jul`   | `juli`    | `lug`   | `jul`  |
| August    | `aug`   | `aug.`    | `ago`   | `aug`  |
| September | `sep`   | `sep.`    | `set`   | `sep`  |
| October   | `oct`   | `okt.`    | `ott`   | `okt`  |
| November  | `nov`   | `nov.`    | `nov`   | `nov`  |
| December  | `dec`   | `des.`    | `dic`   | `dez`  |

Norwegian trailing dots are optional. German `mär` and `märz` are matched after diacritic stripping.

---

## Mediant.org syntax

Mediant reads and writes a small Org-readable dialect. Its model is intentionally narrow:

- **Events** — plain headings with a standalone active timestamp as the first semantic body line.
- **Tasks** — `NEXT`, `TODO`, `WAITING`, `SOMEDAY`, or `DONE` headings with an optional planning line containing `DEADLINE:`, `SCHEDULED:`, or both.
- **Standalone timestamps only** — active timestamps are only recognised when they are the sole content of a line. Timestamps embedded in heading titles or body prose are not extracted into the agenda.
- **No tag inheritance** — tags are only read from the heading they appear on; parent tags do not propagate to children.
- **Fixed task statuses** — the five built-in keywords are recognised immediately after the heading stars. Other keywords are part of the title.

Every editable field maps to one obvious location in the source file. Tag inheritance and inline timestamps fall outside that editing model.

Canonical event:

```org
** Public holiday :holiday:
<2026-04-05 Sun>
```

Canonical task:

```org
** TODO Pay tax balance :finance:
DEADLINE: <2026-05-31 Sun +1y>
```

When a task has both deadline and scheduled planning, `DEADLINE:` must come before `SCHEDULED:`.

Raw prose outside a description block is preserved on write but not parsed as body content. Inline timestamps in prose are preserved as text and do not generate agenda items. Description blocks (`#+begin_src description`) are parsed as body content and shown in the edit panel.

Everything Mediant does not recognise is preserved verbatim where possible. For the full breakdown see [`ORG-SYNTAX.md`](ORG-SYNTAX.md).

| Feature          | Example                                     |
| ---------------- | ------------------------------------------- |
| Headings         | `* Top level` / `** Second level`           |
| Task status      | `** WAITING Permit reply` / `** SOMEDAY Read Shakespeare` |
| Priority cookies | `** TODO [#A] Urgent task`                  |
| Tags             | `** Heading :tag1:tag2:`                    |
| Active timestamp | `<2026-04-07 Tue 15:15-16:00>` (standalone line only) |
| Repeater         | `<2026-04-07 Tue 15:15-16:00 +1w>`          |
| SCHEDULED        | `SCHEDULED: <2026-04-14 Tue 12:00>`         |
| DEADLINE         | `DEADLINE: <2026-05-05 Tue>`                |
| Checkbox lists   | `- [ ] Pending` / `- [X] Done`              |
| Body text        | `#+begin_src description` block             |

---

## Mediant-specific syntax extensions

Mediant adds two small extensions to the Org format:

* recurrence exceptions
* series truncation

These represent per-occurrence changes to repeating entries. Because they use standard property drawer syntax, the file stays valid Org — Emacs opens, edits, and saves it normally. Emacs agenda ignores these keys unless the optional Elisp integration below is enabled.

### Recurrence exceptions

A repeating Org entry may have one-off changes keyed by the unshifted base occurrence date.

Example:

```org
** TODO Yoga :health:
SCHEDULED: <2026-04-27 Mon 17:00-18:00 +1w>
:PROPERTIES:
:EXCEPTION-2026-05-04: shift +45m
:EXCEPTION-NOTE-2026-05-04: Bring mat and water
:EXCEPTION-2026-05-11: reschedule 2026-05-12 18:00
:EXCEPTION-2026-05-18: cancelled
:SERIES-UNTIL: 2026-06-01
:END:
```

Supported exception values:

| Value                               | Meaning                                             |
| ----------------------------------- | --------------------------------------------------- |
| `cancelled`                         | Hide or de-emphasize this occurrence                |
| `shift +45m`                        | Move this occurrence by a relative offset           |
| `shift -1h`                         | Move this occurrence earlier by one hour            |
| `shift +1d`                         | Move this occurrence forward by one day             |
| `reschedule YYYY-MM-DD`             | Move this occurrence to another date                |
| `reschedule YYYY-MM-DD HH:MM`       | Move this occurrence to another date and time       |
| `reschedule YYYY-MM-DD HH:MM-HH:MM` | Move this occurrence to another date and time range |

A note can be attached with:

```org
:EXCEPTION-NOTE-YYYY-MM-DD: Note text
```

The date in the property key is always the original base date of the occurrence, not the final rendered date after a shift or reschedule.

This keeps the exception stable even if the occurrence moves.

### Series truncation

A repeating series can be cut off with:

```org
:SERIES-UNTIL: YYYY-MM-DD
```

`SERIES-UNTIL` is an exclusive end date.

It is evaluated against the repeater's unshifted base slots, not the final rendered dates after exception handling.

That means:

* a base occurrence dated exactly `2026-06-01` is excluded
* an exception keyed to `2026-06-01` or later is ignored because that base slot no longer exists
* an earlier valid base slot may still be rescheduled past `2026-06-01`

This makes split-series handoff work cleanly: one heading can end on a base date while a successor heading starts on that same date without overlapping base occurrences.

See [`ORG-SYNTAX.md`](ORG-SYNTAX.md#mediant-specific-extensions) for the full grammar, edge cases, and interop notes.

---

## Optional Emacs Org agenda integration

Out of the box, Emacs treats Mediant's exception properties as ordinary properties — they round-trip safely, and Org agenda shows every base occurrence normally.

The bundled Elisp integration teaches Org agenda to honor Mediant recurrence exceptions when displaying the agenda.

It can:

* hide cancelled occurrences
* move shifted and rescheduled occurrences to their target day/time
* show `EXCEPTION-NOTE` text as a sub-line under the occurrence
* apply `SERIES-UNTIL` as an exclusive series cutoff

Enable it with:

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(require 'mediant-org-agenda)
(mediant-org-agenda-mode 1)
```

The integration is display-only. It does not add Emacs commands for creating or editing exception properties.

To write those properties, use Mediant's edit panel or edit the property drawer by hand.

### Org capture templates

The bundled capture templates let you add entries to Mediant.org from anywhere in Emacs using the standard `org-capture` interface (`C-c c`).

Enable them with:

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(load "mediant-capture-templates")
```

`org-directory` must be set before loading so the file path to `Mediant.org` can be resolved.

For Emacs Org to recognise the same task statuses, add `#+TODO: NEXT TODO WAITING SOMEDAY | DONE` near the top of Mediant.org. This is an optional Org setting. Mediant recognises the five keywords automatically. In Emacs’s own global TODO list, putting `todo-state-up` first in the `todo` entry of `org-agenda-sorting-strategy` sorts open tasks by this keyword order.

The templates registered are:

| Key | Name                        | Target section | Planning |
| --- | --------------------------- | -------------- | -------- |
| `t` | Task                         | Tasks         | none |
| `d` | Task with deadline           | Tasks         | `DEADLINE:` |
| `s` | Scheduled task               | Tasks         | `SCHEDULED:` |
| `b` | Scheduled task with deadline | Tasks         | `DEADLINE: … SCHEDULED:` |
| `e` | Event                        | Events        | standalone active timestamp |
| `w` | Weekly event                 | Events        | repeating timestamp (`+1w`) |
| `m` | Monthly event                | Events        | repeating timestamp (`+1m`) |
| `y` | Yearly event                 | Events        | repeating timestamp (`+1y`) |

All task templates (`t`, `d`, `s`, and `b`) ask for a status first. Press Enter to accept `TODO`, or choose `NEXT`, `WAITING`, `SOMEDAY`, or `DONE`. Each date prompt uses `org-read-date` to produce a timestamp in the format Mediant expects.

---

## API

In server mode, Mediant exposes three endpoints on top of the static UI.

| Method | Path | Single-file target | Directory target |
| ------ | ---- | ------------------ | ---------------- |
| `GET` | `/api/source` | Returns `{ content, version }` | Returns `{ files: [{ path, content, version }], inbox }` |
| `PUT` | `/api/source` | Saves `{ content, version }` | Saves one file using `{ path, content, version }` |
| `GET` | `/api/events` | Streams source changes | Streams changes to files and directory membership |

In directory mode, `path` is the top-level filename and `inbox` is `"Mediant.org"`. A client can create a missing inbox with an empty version. Each version token applies to one file.

SSE messages carry a monotonic `data: <changeToken>` hint for the current server process. Clients re-read `/api/source` and compare file versions. A stale write returns `409`, and the UI reloads the current files from disk.

---

## Architecture

Mediant is split into three main stages:

```text
Org files → Parser (src/org/) → Agenda (src/agenda/) → UI (src/ui/)
               OrgEntry[]          Agenda model          HTML/CSS
```

### Parser layer

The parser reads each Org source separately and records its filename and line numbers alongside the parsed content:

* headings
* TODO state
* priority cookies
* tags
* planning lines
* timestamps
* checkbox items
* progress cookies (treated as text)
* body text (from `#+begin_src description` blocks; raw prose lines are preserved but not parsed as body, and inline timestamps in prose are ignored as agenda semantics)
* selected property drawer values

Parser types should describe Mediant.org source faithfully. They should not decide how an entry appears in the agenda.

### Agenda layer

The agenda generator turns parsed Mediant.org entries into display-oriented structures:

* deadline items
* agenda days
* timed items
* all-day items
* undated task items
* recurring occurrences

Classification happens here, not in the parser.

This is where Mediant creates calendar items, the combined deadline/overdue overview, and undated task items. These are display classifications with different sorting and filtering rules, not parser concepts.

### UI layer

The UI renders the agenda and wires interaction:

* combined deadline/overdue overview
* calendar
* Tasks, Waiting, and Someday lists
* filters
* settings
* quick capture
* add/edit panels
* notifications
* source mutation helpers

The UI writes back to the original Mediant.org source rather than maintaining a separate database.

---

## Project structure

```text
src/
  org/
    model.ts            — Parser output types
    timestamp.ts        — Timestamp parsing, Date conversion, recurrence expansion, exception handling
    parser.ts           — Line-by-line Mediant.org parser
    description.ts      — Description block formatting helpers (indent + escape for #+begin_src description)
    drawer.ts           — Property-drawer mutation helpers
    sourceEdit.ts       — Raw Mediant.org source mutation helpers for UI writes
    __tests__/          — Timestamp, parser, description, drawer, and source-edit tests

  agenda/
    model.ts            — Render-oriented agenda types
    generate.ts         — Range generation, classification, sorting, deadline collection
    __tests__/          — Agenda generation tests

  ui/
    render.ts           — DOM rendering
    notifications.ts    — Browser notification preference and timer scheduling
    style.css           — Styles

  i18n.ts               — English/Norwegian/Italian/German UI strings and locale persistence
  main.ts               — Entry point: hydrate, parse, generate, render

server/
  cli.mjs               — Node CLI and HTTP server using built-in modules only

elisp/
  mediant-org-agenda.el          — Optional Org agenda display integration
  mediant-capture-templates.el   — Optional Org capture templates for Mediant.org entries

index.html              — Minimal browser shell
```

---

## Tech stack

* **TypeScript** — parser, data model, agenda generation, rendering
* **HTML/CSS** — agenda UI
* **Vite** — development server and bundling
* **Vitest** — test runner
* **happy-dom** — DOM environment for tests
* **Node built-ins** — optional local server and CLI

Mediant has no runtime npm dependencies in the shipped browser bundle or server.

---

## Tests

Run the full test suite:

```sh
npm test
```

The test suite covers parser behavior, timestamp handling, recurrence expansion, source editing, agenda generation, UI rendering, notifications, i18n, main entry behavior, and server behavior.

---

## Local storage

Mediant uses browser `localStorage` for UI preferences and, in static mode, the pasted Mediant.org source.

| Key                       | Purpose                                                    |
| ------------------------- | ---------------------------------------------------------- |
| `mediant-org-source`      | Pasted Mediant.org content in static mode. Ignored in server mode. |
| `mediant-hide-tags`       | Whether agenda tag labels are hidden.                      |
| `mediant-hide-empty-days` | Whether empty days are hidden.                             |
| `mediant-hide-completed`  | Whether DONE entries and skipped occurrences are hidden.   |
| `mediant-hide-deadlines`  | Deadline placement preference: top overview or calendar.  |
| `mediant-month-ahead`     | Whether the agenda shows 30 days instead of 7.             |
| `mediant-notifications`   | Whether browser reminders are enabled.                     |
| `mediant-locale`          | Selected UI locale: `en`, `nb`, `it`, or `de`.             |

In static mode, the Mediant.org source lives in the browser.

In server mode, source content lives on disk in the selected file or the top-level Org files of the selected directory. UI preferences stay in the browser.

---

## Non-goals

* full or arbitrary Org-mode syntax
* heading hierarchy in the agenda view
* arbitrary property drawer semantics
* habits
* clocking
* timezone handling beyond local time
* custom TODO keyword workflows
* advanced state machines
* tag inheritance
* inline timestamps
* export
* collaborative editing
* built-in authentication
* a database backend
* accounts or cloud sync

For unsupported syntax, the preferred behavior is graceful ignoring and preservation where possible rather than failure.

---

## Data ownership

Mediant is designed so the important data remains outside Mediant.

Your Org files can be edited with other tools, synced with whatever you prefer, backed up normally, and read without this project.

The files remain usable independently of Mediant.

---

## License

[GPLv3](LICENSE)
