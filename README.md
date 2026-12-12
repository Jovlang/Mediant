# Mediant

A calm, focused agenda backed by plain-text Org files.

> Not every future thing is the same kind of thing.

![Earlier Mediant agenda showing the deadline overview, calendar, and undated tasks](Mediant.png)

*Earlier agenda preview.*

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

The overview collects overdue scheduled dates and deadlines for open tasks. By default it also shows upcoming deadlines from today through 30 days ahead. Use the deadline placement setting to show upcoming deadlines on their calendar days.

This section answers questions like:

* What is becoming urgent?
* What am I at risk of forgetting?
* What is pulling on my attention?
* What needs action even if it is not scheduled for a specific day?

Deadlines have gravity.

### Calendar

The calendar starts today and shows seven consecutive days by default. **Show more days** expands the range to 30 days. The navigation arrows move by the active range, and activating a day heading opens the event editor with that date filled in.

A task with both `SCHEDULED:` and `DEADLINE:` has separate appearances for each date. When the overview displays an upcoming deadline, the calendar suppresses only that matching deadline appearance. Overdue planning entries can appear in both places when their dates fall within the visible range.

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
* optional browser notifications for timed items in today’s agenda
* English, Norwegian, Italian, and German UI strings

The interface tries to stay quiet. Features are available, but they should not make the default view feel like a dashboard, a team workspace, or a database admin panel.

Mediant is for "my stuff".

---

## Working with Org documents

Open an existing Org file or directory, or paste Org text in static mode. Mediant reads the outline and grammatical context of each date. A heading can contribute several calendar rows. Clicking a row edits the date that produced it, wherever it appears in the section. See the [Org syntax and editing reference](ORG-SYNTAX.md).

## The basic model

Mediant has three layers:

```text
Org sources → parser → agenda → UI
```

In server mode, the Org files on disk are the source of truth.

The parser indexes each source document and derives the entries consumed by the agenda.

The agenda generator decides what should appear in the deadline overview, calendar, or an undated task list for the current view.

The UI renders that agenda and writes edits back to each item’s original source.

---

## Two ways to use it

Mediant can run in two modes. They share the same parser and UI, but they store the Org source differently.

### Static mode

Paste Org content into the browser.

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

See [Running the server](#running-the-server) for configuration and remote access.

## Example file

The bundled [Mediant.org](Mediant.org) shows scheduled tasks, deadlines, time ranges, repeaters, checklists, descriptions, and recurrence exceptions. Load it directly in server mode or paste its contents into the static editor and choose **Load agenda**. To see the dated examples in context, navigate to May 2026.

---

## Getting started

The locked development tools require Node.js 20.19+ within the Node 20 series, or Node.js 22.12+. Install dependencies and start Vite.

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

## Running the server

Build the browser bundle before launching the CLI directly.

```sh
npm run build
```

Pass an Org file or directory to the CLI. With no argument, the default source is `./Mediant.org`.

```sh
node server/cli.mjs                       # ./Mediant.org
node server/cli.mjs ~/org/Mediant.org     # explicit file
node server/cli.mjs ~/org/                # every top-level .org file
```

To build and launch in one command, run `npm start -- ~/org/ --port 7000`. While the server is running, directory mode follows edits, additions, renames, and deletions of top-level Org files.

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

The server tracks each file by its exact contents and pushes changes via Server-Sent Events. Touching a file, changing its permissions, or replacing it with identical bytes leaves the editor and queued saves intact. If an external editor changes a file before a browser save reaches the server, the server rejects that save with `409` and the UI reloads from disk. Pending saves to other files can continue.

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

Press `a` or choose **Write** to open the add-item panel. It opens in Task mode with `TODO` selected. Activating a calendar day heading opens it in Event mode with that date filled in.

Enter a title and close the panel to capture the item. Events also require a valid date. Tasks are appended under `* Tasks` and events under `* Events` in the capture source. In directory mode that source is `Mediant.org`.

### Edit an existing item

Click an item to open the edit panel.

Valid edits autosave as fields change. The type chosen at creation determines which fields the edit panel offers.

Check the button label before deleting. Click once, then click again to confirm.

- **Delete** removes the heading and its own section from the source file. Child headings are preserved.
- **Delete timestamp** removes only the selected timestamp and keeps the heading. This option appears when the heading has multiple timestamps or child headings, or when the selected date is embedded in a title, prose, table, or list item.

The editor updates changed fields in place in the original source. Changing **Task status** updates only the heading keyword, including for a recurring task. See [source editing](ORG-SYNTAX.md#source-editing) for how the editor handles other Org content.

The completion control on an agenda row marks an open task `DONE` or reopens a completed task as `TODO`. Completing a row with a repeater advances only that timestamp and keeps the task open. Completing a one-off row marks the whole task `DONE` and leaves all dates unchanged, even if another date repeats.

### Filter by task status

Use **Task status** in settings to show one status across the overview, calendar, and undated lists. The filter combines with tags and priority. Selecting **Done** shows completed tasks even while **Hide completed & skipped** is enabled. Press `x` to clear all three filters.

### Work with tags

Click a tag to filter the agenda.

Multiple selected tags use AND semantics: an item must contain every selected tag to remain visible.

Select a highlighted tag again to remove that filter. **Hide tags** hides tag labels while keeping the active filters. Press `x` to clear them even when the labels are hidden.

### Work with priorities

Mediant displays Org priority cookies such as

```org
** TODO [#A] Pay invoice
```

Priority can be added through quick capture with leading exclamation marks:

| Input prefix | Org priority |
| ------------ | ------------ |
| `!`          | `[#C]`       |
| `!!`         | `[#B]`       |
| `!!!`        | `[#A]`       |

Click a priority badge to filter the agenda to that priority. The priority, task status, and selected tags all apply together.

### Work with recurring items

Open a repeating occurrence to edit its **This occurrence** controls. You can skip it, move it to a date or time, add a note, or stop repeating after that occurrence. **Clear override** clears a skip or move and keeps any note. To clear a note, empty its field.

These controls autosave to the property drawer of the original heading. Relative shifts such as `shift +45m` can be entered in that drawer directly. See [recurrence exceptions](ORG-SYNTAX.md#recurrence-exceptions) for the property syntax.

### Browser notifications

Enable notifications in settings and grant browser permission. Mediant rebuilds reminders on render for timed, non-skipped occurrences today in the current date range after tag and priority filtering. Each reminder is scheduled for one hour before its start if that reminder time is still ahead.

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
| `D mon YY` / `D mon YYYY` | Day, month name, and year |
| `+N`         | N days from today                |
| `mon`..`sun` | Next matching weekday, English   |
| `man`..`søn` | Next matching weekday, Norwegian |
| `lun`..`dom` | Next matching weekday, Italian   |
| `mo`..`so`   | Next matching weekday, German    |

Days and numeric months may be one or two digits. A day-only input checks the current month and then the next month. A day and month without a year checks this year and then next year. Both can resolve to today. A weekday name always moves forward, so entering today’s weekday selects next week. Two-digit years map to 2000–2099.

Append a time or time range as `HH:MM` or `HH:MM-HH:MM`. A time by itself uses today in regular date fields and the original occurrence date in the move field.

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

Month abbreviations accept an optional trailing dot. German `mär` and `mar` both match March after diacritic stripping.

---

## Mediant.org syntax

A heading can have active dates in its title, paragraphs, planning, lists and tables. The calendar follows each supported timestamp independently. When an entry has several dates, its panel includes a timestamp selector. A range also exposes its closing endpoint.

New event captures use this form.

```org
** Public holiday :holiday:
<2026-04-05 Sun>
```

New task captures can include planning.

```org
** TODO Pay tax balance :finance:
DEADLINE: <2026-05-31 Sun +1y>
```

Either planning order is accepted. New captures put the deadline first.

Only `#+begin_src description` blocks supply the description shown in the edit panel. Inline dates in prose retain their original positions. See the [Org syntax reference](ORG-SYNTAX.md) for what Mediant reads, what it rewrites, and the limits of round-tripping.

| Feature          | Example                                     |
| ---------------- | ------------------------------------------- |
| Headings         | `* Top level` / `** Second level`           |
| Task status      | `** WAITING Permit reply` / `** SOMEDAY Read Shakespeare` |
| Priority cookies | `** TODO [#A] Urgent task`                  |
| Tags             | `** Heading :tag1:tag2:`                    |
| Active timestamp | `<2026-04-07 Tue 15:15-16:00>` |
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

For Emacs Org to recognise the same task statuses, add `#+TODO: NEXT TODO WAITING SOMEDAY | DONE` near the top of each relevant Org file. This is an optional Org setting. Mediant recognises the five keywords automatically. In Emacs’s own global TODO list, putting `todo-state-up` first in the `todo` entry of `org-agenda-sorting-strategy` sorts open tasks by this keyword order.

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

In directory mode, `path` is the top-level filename and `inbox` is `"Mediant.org"`. A client can create a missing inbox with an empty version. In both modes, `version` is the lowercase hexadecimal SHA-256 digest of the file’s exact bytes, including any UTF-8 BOM and original line endings. An empty file has the SHA-256 digest of zero bytes. The empty string denotes a missing file. Send back the version from the last GET or successful PUT for that filename.

The server checks the current bytes on disk before saving. It stages changes beside the destination and atomically replaces the file, preserving its permission bits. This requires write access to the containing directory. An explicitly selected symlink keeps pointing to its target. Directory mode skips symlinks. Saving unchanged content leaves the file in place.

SSE messages carry a monotonic `data: <changeToken>` hint for the current server process. Clients re-read `/api/source` and compare file versions. A successful PUT returns `{ version, combined }` with the saved file version and the current SSE token. A stale write returns HTTP `409` with the current file version, and the UI reloads the sources from disk.

---

## Architecture

Mediant is split into three main stages:

```text
Org files → Parser (src/org/) → Agenda (src/agenda/) → UI (src/ui/)
               OrgEntry[]          Agenda model          HTML/CSS
```

### Parser layer

Each file has a lossless document snapshot containing line spans, outline ancestry, container boundaries and inline objects. Semantic interpretation validates timestamps, reads task metadata and resolves recurrence properties. Each dated agenda row retains its filename, originating timestamp extent and syntax context. Source mutations use the same snapshot model. See the [architecture decisions and verification record](ORG-IMPLEMENTATION.md).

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
    document.ts         — Source spans, outline, element and object recognition
    parser.ts           — Semantic interpretation and agenda input projection
    edits.ts            — Non-overlapping source splices and offset mapping
    description.ts      — Description block formatting helpers (indent + escape for #+begin_src description)
    drawer.ts           — Property-drawer mutation helpers
    sourceEdit.ts       — Field, timestamp, checklist and capture edits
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

The test suite covers parsing, recurrence and agenda generation, source editing, browser behavior, and both server target modes. The server tests start HTTP listeners on loopback.

Run both optional Emacs suites with the following command.

```sh
emacs -Q --batch -L elisp \
  -l elisp/mediant-org-agenda-test.el \
  -l elisp/mediant-capture-templates-test.el \
  -f ert-run-tests-batch-and-exit
```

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

* heading hierarchy in the agenda view
* arbitrary property drawer semantics
* habits
* clocking
* timezone handling beyond local time
* custom TODO keyword workflows
* advanced state machines
* tag inheritance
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
