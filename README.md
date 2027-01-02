# Mediant

**Peace of mind, not productivity points.**

Mediant is a project for bringing richer calendar semantics and a calm, accessible agenda to plain-text Org documents.

The following components work independently:

| Component | Purpose |
| --- | --- |
| **mediant.el** | A 7- or 30-day agenda with task and checklist editing in live Org buffers. |
| **mediant-org-agenda.el** | An extension to Emacs Org Agenda providing advanced recurrence rules, individual occurrence exceptions, series cutoffs and anniversary counts. |
| **Mediant Web** | A self-hosted, document-centric web agenda for viewing and managing Org documents across devices. |

The Emacs package does not require the web app or a Node.js server. The web app does not require Emacs.

Both understand the same calendar extensions and operate on ordinary Org files.

- [Getting started with Emacs](#emacs)
- [Getting started with the web app](#mediant-web)

## Calendar semantics

Org provides an excellent foundation for organizing tasks and events. Mediant extends its calendar model using ordinary Org properties.

### Recurrence exceptions

Suppose you have a weekly choir rehearsal. Next week it starts an hour later, the following week it is cancelled, and rehearsals end in June.

```org
* Choir rehearsal
  :PROPERTIES:
  :EXCEPTION-2027-01-18: shift +1h
  :EXCEPTION-NOTE-2027-01-18: Bring scores
  :EXCEPTION-2027-01-25: cancelled
  :SERIES-UNTIL: 2027-06-01
  :END:
  <2027-01-11 Mon 18:00-21:00 +1w>
```

Individual occurrences can be moved, cancelled or annotated independently of the underlying series.

The repeating timestamp remains intact. Exceptions are associated with their original occurrence dates. `SERIES-UNTIL` specifies the first excluded date.

This works for recurring tasks as well as events.

### Advanced recurrence

Ordinary Org repeaters handle simple intervals. For more elaborate calendar patterns, Mediant supports a subset of the standard iCalendar RRULE format.

```org
* TODO Submit monthly report
  DEADLINE: <2027-01-29 Fri>
  :PROPERTIES:
  :RRULE: FREQ=MONTHLY;BYDAY=-1FR
  :END:
```

The report is due on the last Friday of every month.

Other supported patterns include:

- Every Monday and Thursday
- Every third week on selected weekdays
- The first Monday of every month
- The first and fifteenth of every month
- The last day of every month

RRULE tasks retain ordinary deadline and scheduling semantics. A missed deadline remains overdue until handled. Completing the task advances it to its next occurrence.

You can choose whether to work through missed occurrences individually or skip to the next future date.

Completion-relative recurrence remains available through ordinary Org repeaters.

Advanced task rules currently support tasks with one scheduled date or one deadline.

### Birthdays and anniversaries

```org
* Grandma's birthday 🎂
  :PROPERTIES:
  :SHOW-YEARS: t
  :END:
  <1935-03-29 Fri +1y>
```

On March 29, 2027, the agenda displays:

**Grandma's birthday 🎂 (92 years)**

The original date remains unchanged. Individual anniversaries can be moved, cancelled or annotated like any other recurring event.

### A declarative model

Mediant's extensions use the existing Org property mechanism rather than introducing a new document grammar, a separate database or executable expressions.

| Property | Purpose |
| --- | --- |
| `RRULE` | Advanced recurrence pattern |
| `RRULE-MODE` | Handling missed task occurrences |
| `EXCEPTION-YYYY-MM-DD` | Move or cancel an occurrence |
| `EXCEPTION-NOTE-YYYY-MM-DD` | Annotate an occurrence |
| `SERIES-UNTIL` | End a recurring series |
| `SHOW-YEARS` | Display elapsed years for an annual event |

Emacs provides interactive commands for all these properties. Mediant Web’s visual editor covers common recurrence patterns, exceptions, notes, cutoffs and anniversary counts. Both agendas also understand RRULE combinations beyond the visual editor’s presets. Edit those rules directly in the Org file or use `C-u M-x mediant-set-rrule` in Emacs.

See [ORG-SYNTAX.md](ORG-SYNTAX.md) for the supported recurrence grammar, examples and limitations.

## Emacs

The `mediant-org-agenda.el` package extends the existing Org Agenda. It is not a replacement agenda interface.

### Preview the standalone Emacs agenda

Add the repository’s `elisp` directory to your load path and load the preview.

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(require 'mediant)
```

Run `M-x mediant` in an Org buffer for seven days starting today. Run it again from any buffer to resume the same view, including after `q`. Press `L` to switch between Norwegian Bokmål (default), English, Italian and German for the session. The agenda and entry menu share the language setting. Org keywords stay unchanged. The first visible date in a different year includes the year. Use `C-u M-x mediant` to choose a file or directory. A file includes a sibling `inbox.org` if present. A directory includes regular top-level Org files and skips symbolic links. To use the same sources every time, set one of these defaults.

```elisp
;; Optional language default for future sessions: nb, en, it or de
(setq mediant-language 'en)
(setq mediant-sources "~/org/")
;; Alternatively, select exactly these files
(setq mediant-sources '("~/org/work.org" "~/org/home.org"))
```

| Key | Action |
| --- | --- |
| `I` | Open Inbox or return to the agenda |
| `a`, `C-u a` | Write in inbox.org, choose from your own Org capture templates |
| `n`, `p` | Next line, previous line |
| `N`, `P`, `t` | Next period, previous period, today |
| `m` | Switch between 7 and 30 days without changing the start date |
| `TAB` | Fold or unfold the day, list or group at point |
| `W`, `M` | Toggle grouping of Waiting by name and Someday/Maybe by tag. Both start grouped. |
| `b`, `c` | Expand or collapse a description or checklist for this appearance |
| `/`, `f`, `x` | Search, filter by status, priority or tags, clear all filters |
| `h`, `D` | Toggle empty days, toggle closed and skipped items |
| `u`, `i`, `#` | Toggle deadline placement, time guides and tag visibility |
| `L` | Change language for this Emacs session |
| `v`, `?` | Switch to or from stored dates in source order, show help |
| `d` | Check or uncheck the selected box, complete a task or reopen it as TODO. Point stays on the same agenda line |
| `s` | Change a task’s status without advancing dates |
| `e`, `C-c m` | Edit the selected entry from the agenda without displaying the Org buffer |
| `C-c C-s` | Offer to save each modified source edited in this agenda |
| `w` | Show the source of the current row without leaving the agenda |
| `RET` | Visit the exact timestamp, task heading or checkbox marker |
| `g`, `q` | Refresh sources and directory membership, quit |

Search matches every word across the title, enclosing project names and effective tags. Press `/` and submit an empty query to restore folded sections while keeping the other filters. After `f`, choose `s`, `p` or `t`. Separate tags with commas to require all of them, or enter `-` for untagged items. Filters, folds and display settings stay local to the current agenda and survive refreshes and period navigation. The stored-date browser shows the full source list.

The agenda reads entire buffers, including unsaved edits. Hover over a title or press `w` to see its source. A trailing `*` marks a modified buffer. Widen a narrowed source before visiting dates outside the restriction. Refresh after editing to update source positions.

The [preview](docs/EMACS-PLAN.md) shows overdue plans and deadlines from today through 30 days ahead, even when browsing another week. A deadline in the overview leaves its calendar slot free. Other dates on the same heading stay visible.

Today’s **Tidligst** (Earliest) group keeps actions visible throughout their release day, separate from the timeline. A future Earliest date appears beside the project name in the deadline overview. Countdown colours remain neutral until release unless the deadline comes first. A deadline without a time allows the whole day.

Press `b` to toggle the description (`▸`) and `c` to toggle the checklist (`▸ 0/10`). Each appearance opens independently. Press `D` to hide completed checkboxes while keeping the total. Press `d` on a checklist row to change that marker alone.

The standalone agenda uses the same [project modes](#projects) as the web app. Automatic Next affects task order, markers and filters. Editing a status or recording a completion uses the keyword in the Org file.

On a task, `d` advances each repeating scheduled date or deadline once, preserves the active keyword and resets the task’s checklist when a plan advances. Independent events and child headings stay in place. When no repetition remains, the task becomes Done. Choosing Done with `s` closes the task without advancing its plans. Closing or cancelling a task adds an Org state log in a foldable `:LOGBOOK:` drawer. Mediant uses Org’s log placement, including custom drawer names in `org-log-into-drawer` and inherited `LOG_INTO_DRAWER` overrides. It defaults to `:LOGBOOK:` without changing your global Org settings. Each completion that advances a repeating task also logs one transition to DONE from the active keyword, even when both dates advance.

Mediant automatically saves agenda and Inbox edits when all affected files had no unsaved changes. This includes task status, completion, checkboxes and edits made with `e`. Use normal Emacs undo in the Org buffer and save there to reverse a change. Set `(setq mediant-auto-save nil)` for manual saving.

If a buffer already had unsaved changes or has no file, Mediant leaves the edit pending. Save in Org or press `C-c C-s` in Mediant to review each buffer. Each confirmation saves the entire buffer, including other edits. If the source changed on disk, compare it with the buffer before continuing.

Below the calendar, Tasks lists Next actions first. Later uses the latest Earliest value from the action and its enclosing projects. Waiting includes dated waits once each. Someday/Maybe, Done and Cancelled have separate lists. The calendar expands ordinary repeaters and supported RRULEs. Repeating plans show their preceding skips and the first outstanding date. Moved events, skipped dates, occurrence notes, series cutoffs and anniversary counts use the original occurrence as their reference. Press `RET` to visit the underlying timestamp or `v` for the unchanged stored dates.

The visible agenda updates each minute and after edits in open source buffers. Press `g` to check disk changes and directory membership. The standalone view uses helpers from `mediant-org-agenda.el` without enabling its global mode.

### Capture first, then choose fields

Press `I` to review unprocessed notes in `inbox.org` in file order. The count includes each top-level heading once, with its children indented below it. Tags, priorities and checklists keep a note in Inbox. Use `e` to assign a status, add an active date, designate a project or refile the note. These changes remove it from Inbox, as does an area declaration. Children still appear independently in the agenda. Press `I` again to return to your previous date range and filters.

An agenda opened from a file buffer also includes its sibling `inbox.org`. For a buffer without a file, `I` looks in `org-directory`. Explicit file lists must include the inbox.

Press `a` in Mediant and start typing. This opens a plain heading in Org capture without assigning a status. The destination is `inbox.org` in the selected directory or beside the selected file. For an explicit file list, include your inbox in the list. Otherwise capture uses the first file’s directory. A buffer without a file uses `org-directory`.

Press `e` on an agenda row or `C-c m` while writing to open the Mediant menu. Use `RET` outside the menu to visit the source. It also works in your own `org-capture` entry templates and on existing Org headings. Use `M-x mediant-menu` if the key already has a local binding. The menu requires Transient. Install `transient` if your Emacs does not include it.

| Key | Action |
| --- | --- |
| `s` | Choose or clear a status |
| `w` | Set or clear the waiting contact. Only visible for Waiting tasks. Changing status preserves the name. |
| `j` | Make this heading a project, choose its execution mode or remove the designation. The status stays unchanged. |
| `e`, `E` | Set Earliest with an optional time, clear Earliest |
| `p`, `P` | Set or remove a scheduled date |
| `f`, `F` | Set or remove a deadline |
| `a` | Edit the selected event date and time or add an event below the heading metadata |
| `A` | Insert a timestamp at point in Org or capture |
| `t`, `!` | Edit tags, set priority |
| `r`, `R` | Choose or remove a Mediant recurrence pattern |
| `u`, `U` | Set or clear the last day to include. Org stores the following day as the exclusive cutoff. |
| `m` | Toggle skipping missed dates for a task with a repeating Mediant plan |
| `y` | Toggle anniversary counts for an annual event |
| `n`, `x` | Add an occurrence note, edit an exception |
| `q`, `RET` | Close the menu and return to the agenda or continue writing |
| `g`, `C-c C-w` | Refile the whole subtree to a file or heading. During capture this finishes the entry before moving it. |
| `l` | Choose a project and move the subtree. During capture this finishes the entry before moving it. |

Use `e g` from the agenda or Inbox, or `C-c m g` in Org or capture. Mediant uses your `org-refile-targets` when configured. Otherwise it offers file roots and headings from the current sources. The selected heading and its descendants cannot be their own destination. Use `l` for the shorter list of projects.

Fields update the current Org buffer immediately. Place point on the relevant timestamp to select a series. Finish capture with `C-c C-c` or abort with `C-c C-k`. In a regular Org buffer, use ordinary save and undo. Both move commands use Org refile. Automatic saving writes the destination first, then the source. If the second save fails, the entry may appear in both files until you save the pending source. If either buffer already had unsaved changes, review both with `C-c C-s`. Ordinary capture follows its template’s save settings. The inbox shortcut leaves a previously modified inbox unsaved.

### Installation

Clone this repository and add the following to your Emacs configuration:

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(require 'mediant-org-agenda)
(mediant-org-agenda-mode 1)
```

Org Agenda now interprets Mediant's calendar extensions, including advanced task and event recurrence, individual exceptions, occurrence notes, series cutoffs and anniversary counts.

Completing an RRULE task advances its planning date and restores its active state when another occurrence exists. With the mode enabled, marking a task done leaves ordinary event repeaters in place. Emacs still uses Org’s own calendar projection and interval arithmetic for ordinary planning repeaters. Its agenda can show future planning dates that Mediant Web waits to show until completion.

When completion advances a scheduled date or deadline, the mode clears the task’s checkboxes and updates progress counters. Choosing **Skip** in `mediant-set-exception` for the current task occurrence does the same. Nested lists reset with their parent task. Child headings keep their progress. Skipping a calendar event or a future task occurrence leaves the current checklist intact.

Changes are made in the source buffer. Save your Org file as usual.

### Interactive commands

The following commands are available through `M-x` in Org and agenda buffers.

| Command | Purpose |
| --- | --- |
| `mediant-set-rrule` | Define or remove an advanced recurrence rule |
| `mediant-toggle-skip-missed` | Toggle handling of missed task occurrences |
| `mediant-set-series-until` | Define or remove a series cutoff |
| `mediant-toggle-show-years` | Toggle anniversary year counts |
| `mediant-set-exception` | Skip, shift, reschedule or restore an occurrence |
| `mediant-set-occurrence-note` | Add, edit or remove an occurrence note |

Run `M-x mediant-set-rrule` to define a recurrence pattern through guided minibuffer prompts with completion.

For example:

```text
Repeat: Monthly by weekday
Every how many months? 1
Which occurrence? Last
Weekday: Friday
```

This generates and validates:

```org
:RRULE: FREQ=MONTHLY;BYDAY=-1FR
```

You do not need to learn RRULE syntax to use the command. If you prefer direct text editing, use `C-u M-x mediant-set-rrule`.

Existing rules supply defaults. Press `C-g` to cancel without modifying the source.

For headings with multiple timestamp series, place point on the timestamp you want to edit. When editing an occurrence from the agenda, its original occurrence date is used as the default.

Press `g` to refresh the agenda after making changes.

### Lisp API

The interactive commands are also callable from Lisp. Dedicated property accessors are available for further customization.

```elisp
(mediant-set-exception "2027-01-29" "shift +45m")

(mediant-set-occurrence-note
 "2027-01-29" "Bring keys")

(mediant-property-get
 "EXCEPTION-NOTE-2027-01-29")

(mediant-property-set
 "EXCEPTION-2027-01-29" nil)
```

An optional source marker can be supplied to the property accessors.

### Optional capture templates

Mediant also provides Org capture templates:

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(load "mediant-capture-templates")
```

The templates use `org-directory` and target `inbox.org`.

See [capture template documentation](docs/EMACS-CAPTURE.md).

To let Emacs recognise all the task keywords Mediant supports, add this line near the top of your Org file.

```org
#+TODO: NEXT TODO WAITING SOMEDAY/MAYBE MAYBE SOMEDAY | DONE CANCELLED
```

Mediant recognises these keywords without a declaration. It treats `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE` as the same status.

## Mediant Web

A calm, self-hosted, document-centric agenda backed by plain-text Org files.

![Mediant agenda](Mediant.png)

Mediant is an orientation tool first. Open it to see what needs attention, what is happening today and what lies ahead. Then get on with your life.

> Not every future thing is the same kind of thing.

- **Deadlines** — things that exert pressure
- **Calendar** — things that have a place in time
- **Tasks** — undated work you have committed to
- **Waiting** — things that depend on something else
- **Someday/Maybe** — ideas you have set aside

A single, curated view brings these different kinds of information together, using placement, typography and colour to communicate relevance rather than requiring you to navigate between separate lists.

### Features

- Rolling seven-day or thirty-day agenda
- Independent deadline and overdue overview
- Advanced recurrence for tasks and events
- Individual occurrence cancellations, rescheduling and notes
- Birthdays and anniversaries with optional year counts
- Quick capture and keyboard navigation
- Visual date and recurrence editors
- Autosaving and local draft recovery
- Checklists, tags, priorities and descriptions
- Combined text, status, tag and priority filters
- Browser and Web Push reminders
- Live updates from external file changes
- Single-file and directory-based agendas
- English, Norwegian, Italian and German interfaces

### Your documents, your data

Mediant reads and edits ordinary Org files.

```org
* TODO Pay tax balance :finance:
  DEADLINE: <2027-05-31 Mon +1y>

* Public holiday :holiday:
  <2027-05-17 Mon>

* SOMEDAY/MAYBE Read Shakespeare :books:
```

There is no proprietary document format, agenda database, account or built-in cloud service.

Use Mediant on its own or alongside Emacs. Synchronize your documents with Dropbox, Syncthing or Nextcloud, and back them up however you prefer.

Your documents remain yours, and remain usable without Mediant.

### Getting started

The development tools require Node.js 20.19+ within the Node 20 series, or Node.js 22.12+.

```sh
git clone https://github.com/Jovlang/Mediant.git
cd Mediant
npm install
npm run build
```

Run the server against an Org file or directory:

```sh
node server/cli.mjs ~/org/
```

Open `http://localhost:4242`.

Directory mode combines top-level regular Org files into one agenda, including `inbox.org`. New headings default to the top level of `inbox.org`. Existing entries are edited in their original files.

Single-file mode also reads and watches the sibling `inbox.org`. Files served from the same directory share this Inbox. Selecting `inbox.org` itself uses its sibling `Mediant.org` as the default filing destination. Mediant creates the Inbox on first capture.

Save all served Org files as UTF-8. If any file contains invalid UTF-8, Mediant names the file and stops loading the agenda. It refuses to overwrite that file. Open it in an editor using its original encoding, verify the text, save as UTF-8 and reload the page.

To build and launch in one command:

```sh
npm start -- ~/org/
```

You can also install the CLI globally:

```sh
npm install -g .

mediant ~/org/
mediant ~/org/ --port 7000
mediant ~/org/ --daemon
```

Without a source argument, Mediant uses `./Mediant.org`.

### Remote access

Mediant binds to `127.0.0.1` by default and has no built-in authentication.

For access from your phone or other devices, use Tailscale, an SSH tunnel or an appropriately secured reverse proxy.

Do not expose the unauthenticated server directly to the public internet.

When using a proxy or tunnel, configure additional accepted hosts with `MEDIANT_ALLOWED_HOSTS`:

```sh
MEDIANT_ALLOWED_HOSTS=agenda.example,localhost:8888
```

Preserve the public Host header at the proxy.

### Static mode

You can also try the browser interface without a persistent server:

```sh
npx vite
```

Paste an Org document into the input screen. The source and preferences are stored in the browser's `localStorage`.

The bundled [Mediant.org](Mediant.org) contains examples of supported syntax.

### Custom reminders

Enable notifications in Settings, then choose **+ Reminder** in the editor. Use the usual date shorthand, such as `thu 12:00`, or choose how many minutes, hours or days before an event, earliest date, scheduled date or deadline to receive a reminder. Add another row for each additional reminder. These rows replace the heading’s automatic reminders. Removing the last row restores the defaults.

A reminder can stand alone. This note stays undated and has no task status or calendar appearance.

```org
* Mamma
:PROPERTIES:
:REMIND: 2027-01-07 12:00
:END:
```

This application has a fixed reminder on January 5 at noon and another three days before the deadline at 09:00.

```org
* TODO Submit application
SCHEDULED: <2027-01-08 Fri> DEADLINE: <2027-01-15 Fri>
:PROPERTIES:
:REMIND: 2027-01-05 12:00, deadline -3d
:END:
```

Fixed reminders fire once. Relative reminders follow each matching occurrence, including moves. A missing target produces no reminder. Untimed dates use 09:00 local time. Days preserve the local clock time across daylight saving changes. Hours and minutes count elapsed time. Simultaneous reminders on the same heading are combined. Completing a task silences its fixed and planning reminders. Cancellation silences all reminders.

### Web Push notifications

To receive reminders with the agenda closed, run Mediant continuously and configure Web Push:

```sh
MEDIANT_VAPID_SUBJECT=mailto:you@example.org \
TZ=Europe/Oslo \
npm start -- ~/org/
```

1. Serve Mediant through an authenticated HTTPS origin.
2. Open Mediant on your device. On iOS and iPadOS, add it to the Home Screen and launch it from there.
3. Enable notifications in Mediant's settings.
4. Send a test notification to verify delivery.

By default, Mediant sends a reminder one hour before each timed occurrence, including starts just after midnight. All-day events get a reminder at 09:00 local time on the event day. Multi-day events get one reminder based on the first day. Scheduled dates and deadlines without a time do not trigger reminders.

Reminders follow moved occurrences to their new date and time. `SHOW-YEARS` only changes the displayed title. It has no effect on which reminders are sent or when.

Skipped occurrences and cancelled headings are silent. **Done** and **Someday/Maybe** suppress planning reminders. Their calendar events still receive reminders, as do timed dates on headings without a task status. Notifications follow the server's local time, independently of agenda filters.

Anyone with access to the server can subscribe to reminders for its entire document source. Notification titles may appear on device lock screens.

Push keys and subscriptions are stored under `~/.mediant/push/`. Keep this directory private and persistent. Its location can be overridden with `MEDIANT_PUSH_DIR`.

Keep the source and push endpoints behind the same access controls. Run one notification scheduler per target.

Without `MEDIANT_VAPID_SUBJECT`, reminders use the browser’s local time while the page is active.

## Daily workflow

### Task states

Task status describes your relationship to the work.

| Org keyword | English | Norwegian | Meaning |
| --- | --- | --- | --- |
| `NEXT` | Next | Neste | An action you intend to tackle next |
| `TODO` | Todo | Oppgave | Work you have committed to |
| `WAITING` | Waiting | Venter | Work that depends on something else (optional `WAITING_FOR` property) |
| `SOMEDAY/MAYBE`, `SOMEDAY` or `MAYBE` | Someday/Maybe | Mulighet | An idea you might pursue |
| `DONE` | Done | Ferdig | Completed work |
| `CANCELLED` | Cancelled | Avlyst | Work you no longer intend to do |

Use `SOMEDAY/MAYBE`, `SOMEDAY` or `MAYBE`, even in the same file. All three appear under **Someday/Maybe** and match the same status filter. Mediant preserves each heading’s keyword when you edit it without changing its status. When you choose **Someday/Maybe** for a new entry or switch an existing task to that status, Mediant writes `SOMEDAY/MAYBE`.

Scheduled dates and deadlines have independent meanings. A task can have both.

### Inbox

Press `q` in any view, type a thought and press Enter. Mediant saves a top-level heading in `inbox.org` and leaves the field ready for another thought. Static mode keeps the same Org text in [browser storage](docs/BROWSER.md#local-storage).

**Inbox** shows top-level headings in `inbox.org` that have no project or area designation, task status, active timestamp, scheduled date or deadline. Each counts once and includes its children. Tags, priority and checklists leave the heading in Inbox. For example, capture `Try an Emacs backend #mediant` to keep the idea in Inbox while also showing it in the area linked to `mediant`.

- Add a status or date to the root and it leaves the view. Clear them all and the note returns. These edits save in place.
- Every heading in the file follows the usual agenda and reminder rules. For example, a dated child can appear in the calendar while its parent remains in Inbox.
- To organise a subtree, open **More options** → **+ Location**, choose a destination and click **Move**. The default destination is `Mediant.org` or the selected file in single-file mode. A heading filed elsewhere stays out of Inbox even if you clear its status and dates.
- Confirming deletion in the Inbox view removes the selected heading and all its children.

Mediant moves the entire subtree, including drawers, prose, descriptions, dates and descendants. Heading levels adjust to the new parent. Inherited tags follow the destination. If another editor changes either file, check the refreshed contents before retrying. See [Interrupted moves](docs/BROWSER.md#interrupted-moves).

### Areas

Open **Areas** with **3**. Select **New area**, enter a name and save. Mediant suggests a lowercase tag from the name, joining words with underscores. Use **More options** to choose a different tag or filing location. The new heading goes in the default filing document unless you choose another location. Existing entries stay where they are.

```org
* Mediant :mediant:
:PROPERTIES:
:AREA: mediant
:END:
My personal planning system.

** NEXT Try a different typeface
```

The property creates the card. The ordinary tag on the heading lets children inherit membership. You can omit that tag and still have a permanent card. Entries anywhere in the loaded files can belong to several areas through local, inherited or file tags.

Expand a card to see projects, actions, waits, upcoming events, **Someday/Maybe** items, notes and history. Select a note to edit it directly in Areas. **+ Add** opens Write with the tag selected. Project rules still determine automatic Next and suspension. Future and suspended actions appear separately. An empty area needs no review.

Use the **···** menu to edit the name or description, show the heading in Documents or remove the area. The area editor shows the name, linked tag, description and location. Expand **More options** to edit task status, project settings, dates, local tags, priority or a checklist. Removing an area keeps the heading, tags and members. If multiple headings declare the same tag, Areas lists the conflicts and withholds that card until only one declaration remains.

### Projects

Open **Projects** with **2**. Choose **Needs attention** to find active projects that need a next action or a decision about the outcome. Expand several rows to review them together. The action count includes waits and scheduled work. **Someday/Maybe** items have a separate count. Subprojects have their own counters. Expand **Done** or **Cancelled** to see closed actions.

New projects and subprojects start with no status selected. Set **Earliest**, **Scheduled** and **Deadline** independently. Choose **+ Add** inside a project to open a blank editor with that project selected. A title alone creates a note. Choose a status for an action, **+ Takes place** for an event, or the parent name and **Make a project** for a subproject. Enter in the title keeps the project selected for the next entry. Global **Write** keeps its usual Inbox default.

In the shared editor, open **+ Project** beside **+ Tags**. Choose **Make a project** to turn the heading into a project in place. The heading keeps its current status or stays without one. Its children stay in place. Open **Is a project** to change execution mode or **Remove project status**.

When projects are available, choose **Belongs to project…** to search by name. The parent’s name replaces **+ Project**. Select it to change the assignment or manage a subproject’s settings. Confirm with **Move** for an existing heading. To leave a project, use **More options** → **+ Location** and move outside it.

Choose **Execution** in the project editor to control which actions appear under **Next**.

- **Explicit** (default) leaves the choice to you.
- **Parallel** makes every available Todo task a next action.
- **Sequential** follows document order. A wait or a future **Earliest** date holds the sequence. Actions and subprojects marked **Someday/Maybe** are skipped. You can still mark a later action Next yourself.

Automatic next actions retain Todo in the editor and `TODO` in Org. Switching back to Explicit restores manual grouping immediately.

You can also create a project directly in Org. Each action belongs to its nearest enclosing project.

```org
* TODO Kitchen ready for use
:PROPERTIES:
:PROJECT: t
:END:
** NEXT Measure the alcove
** TODO Choose cabinets
```

In Agenda, press `s` to search item titles, tags and enclosing project names, including parent projects. For example, `Juleferie` finds the trip’s actions and events, while `Juleferie tog` narrows the results to matching train entries. The current date range and filters still apply.

In **Projects** and **Documents**, open **Filters** beside Search to filter by tag. Counts reflect the current search and **Needs attention** selection before tag filtering. Each project or document heading counts once per tag. Select multiple tags to require all of them, or **Untagged** to find items without local, inherited or file tags. Each view keeps its own selection until you reload the page.

Select the project name beside an agenda item to open its project. In Projects, click the title or chevron to expand or collapse the card. Choose **··· → Edit project** to edit the outcome. The menu also offers **Show in document** and **Complete project**.

Project summaries show future availability, scheduled dates and deadlines. Expand a project to see actions grouped by status. Within each group, actions appear in order of their earliest scheduled start or deadline. Ties keep document order. Actions without either date come last. **Sequential** still follows document order.

Headings without a status, active timestamp or planning date appear under **Notes** in their nearest project, in document order. Expand a description with the arrow or select the title to edit the note. Notes leave action counts and review unchanged.

Scheduled dates and deadlines on headings without a task status appear under **Scheduled** and **Deadlines** in date order. Select a row to edit the corresponding date. These rows have no completion button and leave action counts and review unchanged.

Use the circle beside an action to complete or reopen it. Select the action title to edit its status. Select **Someday/Maybe** to show or hide the project’s ideas. After the last action closes, upcoming events defer outcome review. The project shows its event count and omits the zero action count. Upcoming events have a calendar symbol and their own count. An event alone never supplies a next action.

During review, look at the reason beside the count. Two projects with zero actions can call for different decisions.

| Project | What you see | What to do |
|---|---|---|
| Waiting for a response, with no actions | Waiting for the named contact, or Waiting if unnamed | Follow up from the Waiting list when appropriate. |
| Active, with no recorded work | No actions | Define a first action. |
| Active, with only closed work | Review outcome | Complete the project or add the next step. |

**No next action** means there is work to consider. In Explicit mode, an outstanding Todo task alongside a wait still warrants review. Select **Next** in the action editor when it is ready. [Project review in the browser](docs/BROWSER.md#project-review) explains how dates and filters affect the overview.

A future [Earliest](#earliest-and-later) date defers the project and its actions until that day. **Waiting**, **Someday/Maybe**, completed and cancelled projects also suspend ordinary undated actions. Waiting entries, calendar items, deadlines and reminders remain visible under their usual rules. The project's own dates and waiting status work like those of other tasks. A project in `inbox.org` is already organised.

### Documents

Choose **Go to source** beside **Delete** in the editor to open the heading in **Documents** with its ancestors expanded.

Open **Documents** to read the loaded Org files in their original order within each file. Earliest dates and reminders appear alongside planning dates. Other properties stay in a collapsible drawer. Notes appear here even when they have no task status or date. After moving an Inbox item, open its destination file and follow the headings to find it again.

In **Documents**, use ↑ or ↓ beside a heading to swap it with the adjacent sibling at the same level in the same file. The whole subtree moves, including notes and children. An arrow is disabled if search or tag filters hide that neighbor. Clear the filters to see what you would move past. Reordering actions can change which action becomes **Next** in a sequential project.

In **Documents**, follow `[[file:AI.org][Research]]` or `[[./AI.org]]` to open a loaded Org file. Following a file link clears the document search and tag filters so the destination is visible. Links to unavailable files stay as text. Web links such as `[[https://example.org][Website]]` and plain HTTP or HTTPS addresses open in a new tab.

In Agenda, Projects and Areas, click the arrow beside a title to read its description inline. Plain HTTP(S) addresses and Org web links in descriptions open in a new tab. Each appearance starts collapsed and remembers its own state until you reload the page.

Agenda checklists start collapsed. Click the completion count to expand or collapse a checklist. The count includes hidden completed items. Folds last until you reload the page.

Click a checkbox or its label in **Documents** to check or uncheck an item. The change saves to the original file and appears in the agenda.

Press `s` or tap the magnifying glass to search headings and body text across all loaded documents. Search ignores case. All words must appear in the same section, in any order. Matching branches open automatically and the matching text is highlighted. Clear the search and any tag filters to restore your previous folds.

Tap a filename or heading to fold or unfold it. The page remembers folds while you switch views. Tables and code blocks scroll horizontally on narrow screens. Mediant never executes code in a document.

### Earliest and Later

Choose **+ Earliest** to set when an action or project becomes available. Enter a date and optionally a time. **Scheduled** records when you intend to do the work. For example, this action is available at 21:00 on Monday even though you plan to do it on Friday.

```org
* NEXT Submit application
SCHEDULED: <2027-01-15 Fri> DEADLINE: <2027-01-20 Wed>
:PROPERTIES:
:EARLIEST: 2027-01-11 21:00
:END:
```

**Later** in Agenda lists deferred Next actions and Todo tasks by availability time. The action leaves Later at the specified local time, or at midnight when you enter only a date. Normal display rules apply, so a scheduled action can count as Next in project review while appearing only on its scheduled day in Agenda. Waiting and Someday/Maybe keep their usual lists.

The latest date and time across the heading and all enclosing projects applies. Editing changes only the local date. Moving an action or changing a project date updates availability without copying dates into child headings. A repeating task keeps the same absolute Earliest value when completed.

Today’s **Earliest** section shows actions that become available today, including dates inherited from projects. It lists date-only actions first, then actions in time order. They stay there for the rest of the day while open, even after leaving Later.

The deadline overview keeps actions in due-date order. Until an action becomes available, its countdown is neutral and the effective Earliest date appears beside the project name. A deadline before Earliest keeps its usual urgency colour. A deadline without a time allows the whole day.

Earliest alone creates no calendar item, overdue item or notification. Events, plans, deadlines and reminders remain visible or fire as usual before then. To request a reminder explicitly, choose **Before earliest date**. It counts back from the effective time, using 09:00 when the date has no time.

**Existing files.** A future `SCHEDULED` date no longer postpones project review or automatic next actions. If you previously used it to make work unavailable, set **Earliest**. Existing Org files are unchanged.

### Dates and task lists

Upcoming deadlines appear in the overview even if you are just considering an opportunity or have recorded a deadline without a task. Only **Next**, **Todo** and **Waiting** can become overdue, and only from a scheduled date or deadline. A past event alone never makes a task overdue. Every **Waiting** task stays in the Waiting list, including when it also appears in the calendar, upcoming deadlines or overdue items. When the last event or range passes, other open tasks without planning dates return to their task list. A **Someday/Maybe** task also returns to its list after its planning dates pass.

In **Someday/Maybe**, choose **Group by tag** to list each task under every tag it carries, including inherited and file tags. Groups appear alphabetically with **Untagged** last. Within each group, tasks keep their source order. Use the arrow beside each heading to fold that group until you reload the page. Search temporarily expands matching groups. Click a tag heading to start a new **Someday/Maybe** task with that tag. Click **Untagged** to start one without tags. Turn grouping off to see each task once.

Undated tasks move to separate **Done** and **Cancelled** lists below **Someday/Maybe** when closed. Reopening a task returns it to **Tasks** as a commitment.

Completing a task hides its planning dates when **Hide completed & skipped** is on. Its events remain visible. For example, finishing the preparations for a concert leaves the performance on the calendar. **Cancelled** applies to the whole heading, including its events.

### Editing headings

Tap the pencil beside any heading in **Documents**. The agenda opens the same editor. Choose a task status to turn a note or event into a task, or choose **No status** to remove the task keyword. Changes save in place. The heading keeps its dates, checklist, properties and children. Custom task keywords declared in the file are displayed but cannot be changed in the panel.

Use **+ Takes place**, **+ Scheduled** and **+ Deadline** independently. For example, a concert can have a performance time, a date to start rehearsing and a deadline for submitting the programme. Removing the task status leaves all three dates in the document. Changing status leaves the recurrence rules in place.

Press `a` or tap **Write** to start with an empty title field. Use **+ Status** to make it a task. Open **More options** to add a description, tags, priority or a checklist. Existing fields stay visible when you collapse the options. Opening the panel from a calendar day fills in that date. You can clear it or choose another day. Click **Save** or click outside the panel to save a valid new entry. A title alone is enough.

New headings go at the top level of `inbox.org` by default. Use **More options** → **+ Location** before saving to save under a parent or in another loaded document.

The location picker shows recent choices from this session, then the current document and other available documents. Use **›** to browse a document or heading. Each search term matches a continuous part of a filename, ancestor or heading, ignoring case. Terms can appear in any order. For example, `musikk reper` can find **Repertoar** under **Musikk.org**. Use ↑ and ↓ to highlight a result, Enter to choose it or Escape to return without changing the location.

For an existing heading in Agenda, Projects, Documents or Inbox, open **More options** → **+ Location**, choose a destination and click **Move** to move it with its children. Closing the panel without clicking **Move** leaves an existing heading in place. You can move within the same document or between documents. The heading and its descendants are excluded from the list of possible parents.

### Quick capture

Press `q` or `a` in any view to open the same **Write** panel. Type ordinary text or use shorthand in the title. The fields below update as you type. When you move to another control, recognized shorthand moves out of the title and into the fields. Editing an existing heading leaves its title literal.

Press **Enter** in the title to save and start another entry immediately. Each new entry defaults to the top level of `inbox.org`. Press **Escape** to cancel a new entry and keep your input as a local draft. Escape closes an existing entry with its autosaved edits intact.

For **Someday/Maybe**, type `SOMEDAY/MAYBE: Learn Italian`, `SOMEDAY: Learn Italian`, `MAYBE: Learn Italian` or `Learn Italian :m`. All four save `* SOMEDAY/MAYBE Learn Italian`.

Use an explicit task state such as `TODO: Buy groceries` or `Buy groceries :t`. Earliest (`:e`), scheduling (`:s`) and deadlines (`:d`) imply a task. Use a date with an optional time, for example `Water plants :e thu 21:00`. An active date (`:a`) on its own creates an event. Include a state to give a task an active date.

Use `!` for priority C, `!!` for B and `!!!` for A.

**Title first, properties afterwards.** Each property extends to the next recognised marker or the end of the input.

Markers must be separate words. Tags and priorities also end a value. For example, in `Permit reply :w Oslo kommune :d mon #work`, the name is `Oslo kommune`, the deadline is Monday and the tag is `work`.

```text
Buy groceries #home
Prepare rehearsal :n #music
Permit reply :w Posten #work
Refund :w
Permit reply :w Oslo kommune :d mon #work
Learn Italian :m
Submit application :n :e 01.01 :s 08.01 :d 15.01
Piano rehearsal :a tomorrow 14:00
Send report ! :s mon :d fri #work
Concert :t :s 01/02/2027 :d 10/02/2027 :a 12/02/2027 19:00
```

Use `:w` alone for **Waiting** or follow it with a name, including spaces. Click a suggestion or use the arrow keys and Enter to insert it. The older forms `:w=Posten` and `:w="Oslo kommune"` still work. Use the quoted form if a name contains a marker such as `#42`. Suggestions come from local `WAITING_FOR` properties across loaded files, including closed tasks. Changing status preserves the name. Clear the **Waiting for** field to remove the property.

Click a name in the agenda to open Write with the Waiting status and that name already filled in. Enter a title to capture a new task. In the Waiting list, **Group by name** sorts names alphabetically, combines spelling variants that differ only in case and puts unnamed tasks last. Tasks within each group retain source order.

Ordinary text is enough. The shorthand is a convenience, not a requirement.

### Repeating tasks

A repeating event appears on every matching calendar date. Completing the associated task leaves those dates alone. To make the work itself repeat, put the interval on **Scheduled** or **Deadline**.

When you complete a task and its plan advances, or skip the current task occurrence, Mediant clears checked and partially checked boxes in the same save. It resets nested lists and updates progress counters, leaving child headings alone. Changing a status or date manually, completing a one-off task, or skipping a calendar event keeps your checkmarks.

For example, this heading records weekly preparation on Sunday and a rehearsal every Monday.

```org
* TODO Choir
SCHEDULED: <2027-01-31 Sun +1w>
<2027-02-01 Mon 19:00 +1w>
```

Completing the task from either row moves the preparation to the following Sunday. The rehearsal stays on Monday. Mediant Web shows the outstanding planning date until you complete or skip it. A heading without task status can also carry a planning date, but has no completion button.

Each completion records one timestamped Org state log entry for DONE, even when the task stays active. Mediant Web puts new entries at the top of the task’s `:LOGBOOK:` drawer. In Documents, use the **History** icon beside the heading to expand the logbook. Existing logs in the body stay in place.

If both planning dates repeat, completion advances each according to its own rule. A fixed date stays in place. Changing the status in the editor never advances a date.

Choose how a repeating planning date advances on completion.

- **Keep the rhythm** — advance to the next occurrence, even if it is in the past.
- **Skip missed dates** — advance to the next future occurrence.
- **Count from completion** — calculate the next date from when the task was completed. Available for simple intervals.

Use **Occurrence controls** to move, skip or annotate individual dates without disrupting the series.

### Filtering

Use the magnifying glass to search titles, projects and tags. Both `work` and `#work` match the work tag, including inherited and file tags, even when tags are hidden. Combine this with existing tag, status and priority filters.

Open **Filters** beside Search to choose a status or priority. Choose **With priority** to see A, B and C together. Selecting a single priority here has the same effect as clicking its mark on an agenda item. Look under **Tags** to see how many distinct headings have each tag in the current agenda. Counts reflect your search and other filters before tag selection. Select multiple tags to require all of them, or choose **Untagged** for headings without local, inherited or file tags. Press `x` to clear all filters.

### Keyboard shortcuts

Open **… → Help** in the agenda for keyboard shortcuts and quick capture examples.

| Key | Action |
| --- | --- |
| `1` / `2` / `3` / `4` / `5` | Agenda / Projects / Areas / Inbox / Documents |
| `q` / `a` | Write with optional shorthand |
| `s` | Open or focus search in Agenda, Projects or Documents |
| `t` | Today |
| `n` / `p` | Next / previous period |
| `m` | Toggle 30-day view |
| `g` | Toggle the time grid |
| `h` | Toggle empty days |
| `d` | Toggle completed and skipped items |
| `u` | Toggle deadline placement |
| `x` | Clear filters |

See [browser documentation](docs/BROWSER.md) for date shorthand, local storage and draft recovery.

## Org compatibility

Mediant Web is a source-preserving Org document editor and agenda, not an importer.

Active timestamps can appear in headings, planning fields, paragraphs, lists and tables. A single heading can generate multiple calendar appearances.

```org
* Conference <2027-12-15 Wed>
  DEADLINE: <2027-12-13 Mon>
  Registration opens <2027-12-14 Tue 09:00>.
  Dinner <2027-12-15 Wed 19:00>.
```

The editor exposes dates independently of surrounding text.

Edits preserve unrelated prose, whitespace, line endings and document structure. Unsupported constructs remain in the source rather than being discarded.

Mediant Web supports a deliberate subset of Org semantics. It is not intended to reproduce every feature of Emacs or evaluate arbitrary Elisp.

Babel source blocks, diary sexps, deadline warning cookies and scheduling delay cookies are [preserved but ignored](ORG-SYNTAX.md#preserved-but-ignored). Mediant Web keeps them in the Org file without executing code, evaluating expressions or applying cookie offsets to the agenda or notifications.

Mediant instead provides a declarative recurrence model that both the web editor and the Emacs package can interpret and manipulate.

Simple recurrences retain ordinary Org timestamp syntax. Advanced patterns, exceptions and additional calendar semantics use Org properties.

See [ORG-SYNTAX.md](ORG-SYNTAX.md) for supported constructs and deliberate differences from Emacs.

## Philosophy

Mediant is not an enterprise productivity platform for collaborative stakeholder alignment workflows. Nor is it a system that rewards you for spending more time in it.

You will never be greeted with *“You've completed 2 of your 5 daily tasks! Keep your Karma streak going! 🥰”*.

A good day is not measured by how many boxes you tick.

It's your agenda.

- **Orientation, not engagement.** A successful session can last a few seconds. The goal is to know what matters, not to spend time managing it.
- **Peace of mind, not productivity points.** No streaks, completion targets or pressure to turn every possibility into a commitment.
- **GTD-native, not a workflow to configure.** Getting Things Done is an underlying grammar, not an administrative procedure.
- **Documents before task objects.** Tasks and events can arise naturally alongside project notes, reflections and plans.
- **Semantic richness, interaction simplicity.** Software should absorb complexity rather than make users maintain private conventions.
- **Data independence.** Your documents are useful in their own right, whether or not you use Mediant.
- **Org is the foundation, not the ceiling.** Declarative extensions are welcome when they provide concrete practical value.

Once set up, Mediant Web should be usable by someone who has never heard of Org or Emacs, while retaining the freedom to edit the same documents in either environment.

See [PHILOSOPHY.md](PHILOSOPHY.md) for the design principles behind Mediant.

## Architecture

```text
Org source
    ↓
Source-preserving document model
    ↓
Semantic interpretation
    ↓
Agenda projection
    ↓
User interface
```

Mediant Web is written in TypeScript, HTML and CSS, with a small optional Node.js server.

The document model retains the original source and indexes structural elements, inline objects and editable fields. Agenda occurrences retain their originating source positions.

Edits operate on source intervals rather than reconstructing entire documents.

Content-based SHA-256 versions detect concurrent modifications. Server writes are atomic, and Server-Sent Events notify clients of external changes.

The Emacs package operates directly on Org buffers and the existing Org Agenda.

The TypeScript and Elisp suites run the same [Org examples](test/semantics.json) for availability, automatic next actions, recurring dates, exceptions and source edits.

See [ORG-IMPLEMENTATION.md](ORG-IMPLEMENTATION.md) for implementation decisions and verification.

## Development

Run `npm run test:semantics` to check both implementations against [the shared examples](test/semantics.json). This requires Emacs on your path. Each implementation also runs its examples in its regular suite.

Add a case with a name and Org source lines. Both runners use the same local clock and add a final newline. For outlines, specify the ordered tasks (title, effective status, nearest project), deferred tasks (title, effective release, nearest project) and waiting titles. For calendars, specify the window in days and each row’s date, title, base date, start time, skipped flag and note. For edits, supply the action (`complete` or a status keyword) and the exact expected document after editing the first heading. Use English weekdays and the default logbook settings for reproducible history.

Web application:

```sh
npm test
npx tsc --noEmit
npm run build
```

Emacs packages:

```sh
emacs -Q --batch -L elisp \
  -l elisp/mediant-test.el \
  -l elisp/mediant-menu-test.el \
  -l elisp/mediant-org-agenda-test.el \
  -l elisp/mediant-capture-templates-test.el \
  -f ert-run-tests-batch-and-exit
```

The test suites cover document parsing, source preservation, agenda semantics, recurrence, browser interactions, server persistence and Emacs integration.

## Further documentation

- [PHILOSOPHY.md](PHILOSOPHY.md) — design principles
- [ORG-SYNTAX.md](ORG-SYNTAX.md) — syntax, compatibility and calendar extensions
- [ORG-IMPLEMENTATION.md](ORG-IMPLEMENTATION.md) — architecture and implementation decisions
- [Browser documentation](docs/BROWSER.md)
- [Server API](docs/API.md)
- [Emacs capture templates](docs/EMACS-CAPTURE.md)
- [Implementation plan for a complete Mediant in Emacs](docs/EMACS-PLAN.md)
- [AGENTS.md](AGENTS.md) — development conventions
- [SOMEDAY.md](SOMEDAY.md) — possible future work

## License

[GPLv3](LICENSE)

