# Mediant

A calm, self-hostable, document-centric agenda backed by plain-text Org files.

**Peace of mind, not productivity points.**

> Not every future thing is the same kind of thing.

![Mediant agenda](Mediant.png)

Mediant is an orientation tool first. Open it to see what needs attention, what is happening today and what lies ahead. Then get on with your life.

Mediant is not an enterprise productivity platform for collaborative stakeholder alignment workflows. Nor is it a system that rewards you for spending more time in it. You will never be greeted with *“You've completed 2 of your 5 daily tasks! Keep your Karma streak going! 🥰”*. A good day is not measured by how many boxes you tick.

It's your agenda.

- **Deadlines** — things that exert pressure
- **Calendar** — things that have a place in time
- **Tasks** — undated work you have committed to
- **Waiting** — things that depend on something else
- **Someday** — possibilities you have set aside

The interface stays quiet. A single, curated view brings these different kinds of information together, using placement, typography and colour to communicate relevance rather than requiring you to navigate between separate lists.

## The philosophy

- **Orientation, not engagement.** A successful session can last a few seconds. The goal is to know what matters, not to spend time managing it.
- **Peace of mind, not productivity points.** No streaks, completion targets or pressure to turn every possibility into a commitment.
- **GTD-native, not a workflow to configure.** Task states, scheduled dates and deadlines have distinct meanings. Getting Things Done is an underlying grammar, not an administrative procedure.
- **Documents before task objects.** Tasks and events can arise naturally alongside project notes, reflections and plans. Not everything in an agenda needs to be checked off.
- **Semantic richness, interaction simplicity.** The software should absorb complexity rather than make users maintain private conventions.
- **Data independence.** Your documents are useful in their own right, whether or not you use Mediant.

Once set up, Mediant should be usable by someone who has never heard of Org or Emacs. You can use the visual interface without knowing the storage syntax, while retaining the freedom to edit the same documents with other tools.

See [PHILOSOPHY.md](PHILOSOPHY.md) for the design principles behind Mediant.

## Your documents, your data

Mediant reads and edits ordinary Org files. There is no proprietary storage format, database, account or built-in cloud service.

```org
* TODO Pay tax balance :finance:
  DEADLINE: <2026-05-31 Sun +1y>

* Public holiday :holiday:
  <2026-04-05 Sun>

* SOMEDAY Read Shakespeare :books:
```

Use Mediant on its own or alongside Emacs. Edit your files with other tools, synchronize them with Dropbox, Syncthing or Nextcloud, and back them up however you prefer.

Your documents remain usable without Mediant.

## The shape of the agenda

### Deadlines

Deadlines have gravity.

The overview brings overdue tasks and approaching deadlines to your attention, independently of the calendar. Upcoming deadlines are shown up to 30 days ahead by default.

An open task with only non-repeating plain timestamps appears once in the overdue overview after its last date has passed. A range counts through its closing day.

### Calendar

A rolling seven-day agenda shows scheduled tasks, events, recurring occurrences and multi-day periods. Expand it to 30 days whenever you need a broader perspective.

A task can have both a scheduled date and a deadline. These represent different things and retain their independent appearances.

### Tasks, Waiting and Someday

Click the Tasks, Waiting or Someday heading to collapse or expand its list. Your browser remembers each choice across page reloads.

Task status describes your relationship to the work.

| Status | Meaning |
| --- | --- |
| `NEXT` | An action you intend to tackle next |
| `TODO` | Work you have committed to |
| `WAITING` | Work that depends on something else |
| `SOMEDAY` | A possibility |
| `DONE` | Completed work |
| `CANCELLED` | Work you no longer intend to do |

Changing an existing task to `DONE` or `CANCELLED` adds an Org state log below planning and properties, newest first. It records the previous state and local time using the selected language for the weekday. Reopening keeps the history. Advancing a repeater leaves its status unchanged and adds no log.

Dates and task states are independent. Both `DONE` and `CANCELLED` close a task and stop its reminders. Closed tasks stay out of the deadline and overdue overview. Toggle either state in the agenda to reopen the task as `TODO` without advancing repeating dates. To skip just one occurrence, use **This occurrence**.

## Features

- Rolling agenda with deadline and overdue overview
- Multi-day events and recurring tasks
- Per-occurrence cancellations, rescheduling, notes and series cutoffs
- Birthdays and anniversaries with optional year counts
- Quick capture and keyboard navigation
- Autosaving field edits and local draft recovery
- Checklists, tags, priorities and descriptions
- Combined title, task status, tag and priority filters
- Optional browser and Web Push reminders
- English, Norwegian, Italian and German interfaces
- Live updates from external file changes
- Single-file and directory-based agendas

## Getting started

Clone the repository, install the development tools and build:

```sh
npm install
npm run build
```

The development tools require Node.js 20.19+ within the Node 20 series, or Node.js 22.12+.

### Server mode

Run Mediant against a file or directory:

```sh
node server/cli.mjs
node server/cli.mjs ~/org/Mediant.org
node server/cli.mjs ~/org/
```

Open `http://localhost:4242`.

With no argument, Mediant uses `./Mediant.org`. Directory mode combines all top-level regular Org files into one agenda. Existing entries are edited in their original files; new captures go to `Mediant.org`.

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

See the [server API](docs/API.md) for reading, saving and watching files.

The CLI prints the daemon PID once the server is listening and exits with a failure status if startup fails. Stop it with `kill <pid>`.

The server binds to `127.0.0.1` and has no built-in authentication. Use Tailscale, an SSH tunnel or an appropriately secured reverse proxy for remote access.

By default the CLI accepts `localhost` and `127.0.0.1` on the listening port. For a proxy or tunnel, set `MEDIANT_ALLOWED_HOSTS=agenda.example,localhost:8888` to add exact public hosts including any non-default ports. Preserve the public Host header at the proxy.

### Web Push reminders

To receive reminders with the agenda closed, run the server continuously. Replace the example address with your contact email and set the time zone used by your Org files.

```sh
MEDIANT_VAPID_SUBJECT=mailto:you@example.org TZ=Europe/Oslo npm start -- ~/org/
```

1. Serve Mediant through an authenticated HTTPS origin. Keep the source and push endpoints behind the same access controls. Anyone with access can subscribe to reminders for the entire target.
2. Open Mediant on each device. On [iOS or iPadOS 16.4 and later](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), add it to the Home Screen and launch it there.
3. Choose **Enable notifications** in settings and grant permission. Choose **Disable notifications** on that device to unsubscribe.
4. Reopen settings and choose **Send test notification**. This sends a Web Push to just this device, even with an empty agenda. **Test sent** confirms that the push provider accepted the message. Check the device for the Mediant notification to confirm delivery.

The server checks Org files on changes and every 15 seconds while subscriptions exist. It sends reminders one hour before timed occurrences, including events shortly after midnight. All-day anniversaries with year counts have reminders at 09:00 local time. Times follow the server’s local clock. Filters and navigation have no effect. Skipped occurrences and closed tasks are excluded. Titles may appear on the lock screen.

The server needs outbound HTTPS to the browser’s push provider. The device needs network access to receive a push. After a restart, the server sends missed reminders less than two minutes old and discards older ones. Test messages expire after one minute.

The server stores VAPID keys, subscriptions and recent delivery receipts per absolute source path under `~/.mediant/push/`. Override this with `MEDIANT_PUSH_DIR`. Keep this directory private, persistent and outside the served files. Run one scheduler per target. Changing the target path or losing the keys requires enabling notifications again.

Without `MEDIANT_VAPID_SUBJECT`, the server uses the same browser timers as static mode. These cover today’s events while the page gets runtime. When switching to Web Push, enable notifications again on each device.

### Static mode

The browser interface also works without the server.

```sh
npx vite
```

Paste an Org document into the input screen and load the agenda. The source and preferences are stored in the browser's [`localStorage`](docs/BROWSER.md#local-storage).

The bundled [Mediant.org](Mediant.org) contains examples of supported syntax.

## Daily workflow

Press `q` to capture a task. Press `a` to create a task or event using the editor.

Quick capture defaults to TODO. Use standalone markers anywhere in the task for NEXT (`:n`), WAITING (`:w`), SOMEDAY (`:m`), priority A (`!`), priority B (`!!`) and tags (`#work`). Full status prefixes like `NEXT:` and the older `!!!` for A still work.

After the title, use `:s` for scheduled dates, `:d` for deadlines and `:a` for active timestamps. Each accepts [date shorthand](docs/BROWSER.md#date-input-shorthand) and an optional time. Use each date marker once. Invalid dates leave the input open for correction.

```text
Buy groceries #home
Prepare rehearsal :n #music
Permit reply :w Posten #work
Implement Elisp backend :m
Submit application :n :d 15.01
Piano rehearsal :a tomorrow 14:00
Send report ! :s mon :d fri #work
```

In the WAITING example, `Posten` remains part of the title. Quick capture and the editor prefix a leading `COMMENT` keyword with a visible comma so Org keeps the heading and its children visible.

Click a calendar day to create an event on that date. Click an existing item to edit it. Valid changes save automatically.

Mediant keeps [local drafts](docs/BROWSER.md#unsaved-changes) while you type. Choose **Unsaved draft** above the agenda to resume an interrupted edit or capture. Recovered drafts wait for you to save them.

Use the magnifying glass to filter the current agenda by visible title. Every word must appear somewhere in the title, in any order and regardless of case. Matching sections expand temporarily. Clear the field with × or press Escape to close it and keep your other filters.

Click tags or priority indicators to filter the agenda. Use the settings menu to filter by task status.

### Birthdays and anniversaries

Choose **Event**, enter one title and the original date (for example, **29/03/1935**), then choose **Repeat → Every year** and tick **Show number of years**. On March 29, 2027, “Grandma’s birthday 🎂” appears as **Grandma’s birthday 🎂 (92 years)**. You can enable this on an existing annual event. Its title and date stay intact.

With reminders enabled, all-day anniversaries send a reminder at 09:00 local time. Timed events keep their usual one-hour lead. The count uses the year of the original calendar slot even when you move one occurrence into another year.

The setting uses [an ordinary Org property](ORG-SYNTAX.md#annual-events). Emacs shows the yearly event on its own. The optional Mediant agenda package adds the count.

### Date input

Date fields accept convenient shorthand:

| Input | Meaning |
| --- | --- |
| `15` | Next 15th |
| `15/12` | 15 December |
| `15/12/2026` | Explicit date |
| `15 dec` | Date with month name |
| `+3` | Three days from today |
| `mon` | Next Monday |
| `15 dec 14:30` | Date and time |

See the [date input rules](docs/BROWSER.md#date-input-shorthand) for time ranges, date defaults and supported abbreviations in all four languages.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `q` | Quick capture |
| `a` | Add task or event |
| `t` | Today |
| `n` / `p` | Next / previous period |
| `m` | Toggle 30-day view |
| `h` | Toggle empty days |
| `d` | Toggle completed and skipped items |
| `u` | Toggle deadline placement |
| `x` | Clear filters |

Shortcuts are disabled while editing form fields.

## Working with Org

Mediant is a source-preserving Org document editor and agenda, not an importer.

Active timestamps can appear in headings, planning fields, paragraphs, lists and tables. A single heading can generate multiple calendar appearances.

```org
* Conference <2026-12-15 Tue>
  DEADLINE: <2026-12-13 Sun>
  Registration opens <2026-12-14 Mon 09:00>.
  Dinner <2026-12-15 Tue 19:00>.
```

The editor shows dates in their own fields, including dates embedded in the title. When several dates have the same role, the one you clicked appears first in that group. Each date keeps its own repeat setting and range end.

New captures use conventional Org syntax, keeping simple documents simple.

Edits preserve unrelated prose, whitespace, line endings and document structure. Unsupported syntax remains in the source rather than being discarded.

Org is the foundation, not the ceiling. Mediant implements a useful subset of Org's semantics and extends its calendar model where a small, declarative addition provides practical value. It is not intended to reproduce every feature of Emacs or evaluate arbitrary Elisp. See [Org syntax and compatibility](ORG-SYNTAX.md) for supported constructs, limitations and deliberate differences from Emacs.

### Repeating tasks

Choose **How often** for each repeating task date. **On completion** appears once you select a frequency. A scheduled date and a deadline can use different settings.

- **Keep the rhythm** advances one interval from the previous date, even if the next date is still in the past.
- **Skip missed dates** follows the same rhythm until the next date in the future.
- **Count from completion** starts the interval when you complete the task.

For a task with one scheduled date or one deadline, **How often** also offers the same patterns as events. Select Monday and Thursday for watering plants, the last Friday of the month for sending a report, or the 1st and 15th for checking the accounts. The first matching day on or after the date you enter becomes the task date.

With these patterns, one occurrence is open at a time. Only that occurrence triggers reminders. A missed deadline stays overdue until you complete it. **Keep the rhythm** works through missed dates one at a time. **Skip missed dates** advances directly to the next future match. Both keep the original interval. **Count from completion** is available for simple intervals only.

Use **This occurrence** to skip a date, move it, add a note or end the series. Skipping makes the next date available without marking the task done. Moving a date changes its reminder and overdue age while the series keeps its rhythm. Completing the final occurrence marks the task done. See [task rule storage](ORG-SYNTAX.md#advanced-task-recurrence) for Emacs behavior.

### Repeating events

Open **Repeat** on an event. Choose a simple interval or pick a pattern.

- **Weekly on selected days** lets you select Monday, Wednesday and Friday together.
- **Monthly by weekday** lets you choose the last Friday or the first Monday every three months.
- **Monthly on selected dates** lets you choose the 1st and 15th together, or the last day of the month.

The start date anchors the interval. Only matching dates appear. Use **This occurrence** to make an exception. The editor keeps ordinary repeaters for simple schedules and stores advanced patterns in an [RRULE property](ORG-SYNTAX.md#advanced-event-recurrence). The pattern controls offer intervals from 1 to 12. Other supported patterns appear as **Custom schedule** and stay intact until you select a replacement.

### Recurrence exceptions

Mediant extends Org's repeaters with optional properties for individual occurrences:

```org
* TODO Yoga :health:
  SCHEDULED: <2026-04-27 Mon 17:00-18:00 +1w>
  :PROPERTIES:
  :EXCEPTION-2026-05-04: shift +45m
  :EXCEPTION-NOTE-2026-05-04: Bring mat and water
  :EXCEPTION-2026-05-18: cancelled
  :SERIES-UNTIL: 2026-06-01
  :END:
```

These are ordinary Org properties. The original repeating timestamp remains intact.

Use the **This occurrence** controls to skip, move or annotate an individual occurrence, or stop the series.

### Annual events

The same approach works for birthdays and anniversaries:

```org
* National day :holiday:
  :PROPERTIES:
  :SHOW-YEARS: t
  :END:
  <1814-05-17 Tue +1y>
```

On May 17, 2027, the agenda shows **National day (213 years)**. This is still an ordinary yearly event, so individual occurrences can be moved, cancelled or annotated through the same controls as other recurring events.

These extensions use the existing Org property mechanism rather than a separate database or a new document format. Plain Org displays the original timestamp and any ordinary Org repeater; the optional Emacs integration interprets the additional semantics. The properties themselves do not require any new syntax in the document grammar.

See the [extension specification](ORG-SYNTAX.md#mediant-specific-extensions) for the property grammar.

## Emacs integration

Mediant can coexist with Emacs without additional configuration.

Two optional Elisp packages provide closer integration.

### Extended calendar semantics in Org agenda

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(require 'mediant-org-agenda)
(mediant-org-agenda-mode 1)
```

With the mode enabled, marking a task with a supported planning rule `DONE` in Org or its agenda advances the date in the source buffer and restores the active state if another occurrence exists. Save the buffer as usual. Press `g` to refresh the agenda after the date changes. The mode also makes Org agenda interpret Mediant's advanced event schedules, recurrence exceptions, occurrence notes, series cutoffs and anniversary year counts.

Cancelling a scheduled or deadline occurrence of an RRULE task moves its calendar appearance to the next eligible date. The global TODO list still shows the open task. Its default prefix is the Org category, often the filename without `.org`, so a daily file can look like a scheduled date there.

### Editing Mediant properties in Emacs

Load `mediant-org-agenda` as above. Run these commands with `M-x` from an Org entry or an agenda item. If a heading contains several series, put point on the timestamp you want to edit. The commands edit the source buffer. Save it as usual and press `g` in the agenda to refresh.

| Command | Action |
| --- | --- |
| `mediant-set-rrule` | Choose a recurrence pattern for an event or a task with one planning date. Select **Remove rule** to clear the rule and its skip setting. |
| `mediant-toggle-skip-missed` | Switch an RRULE task between advancing one occurrence and skipping missed dates. |
| `mediant-set-series-until` | Select the first date to exclude. Use `C-u` before the command to remove the cutoff. |
| `mediant-toggle-show-years` | Toggle elapsed years for annual events on the heading. |
| `mediant-set-exception` | Skip, shift, reschedule or restore an occurrence. |
| `mediant-set-occurrence-note` | Edit a one-line note. Empty input removes only the note. |

Run `M-x mediant-set-rrule` and press `TAB` to see the choices. Enter the interval, then answer the prompts for that pattern. For example, choose **Monthly by weekday**, accept **1** month, then select **Last** and **Friday**. For several weekdays or dates, separate the choices with commas, as in `Monday,Thursday` or `1,15`. Weekday names follow Emacs Calendar. Press `C-g` to cancel without changing the source.

The command shows the resulting rule in the echo area. Existing patterns supply defaults. For [rules outside the guided choices](ORG-SYNTAX.md#advanced-event-recurrence), the default is **Keep current rule**. Use `C-u M-x mediant-set-rrule` to edit rule text directly. Invalid text stays available for correction. Empty text removes the rule.

For notes and exceptions, choose the **original** occurrence date. A moved agenda item supplies its original date as the default. For a task rule, the prompt defaults to the outstanding occurrence. Choose **Skip** to expose the next date, **Shift** for a relative change or **Reschedule** for a new date and optional time. To undo a skip, run `mediant-set-exception` from the source heading, enter the skipped date and choose **Restore**. Save the buffer and refresh the agenda with `g`.

Lisp callers can use the commands directly or call `mediant-property-get` and `mediant-property-set` with an optional final source marker. Use property names without colons or timestamp prefixes. Passing `nil` clears a setting. For example, on a repeating event:

```elisp
(mediant-set-exception "2027-01-29" "shift +45m")
(mediant-set-occurrence-note "2027-01-29" "Bring keys")
(mediant-property-get "EXCEPTION-NOTE-2027-01-29")
(mediant-property-set "EXCEPTION-2027-01-29" nil) ; Keep the note.
```

### Capture templates

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(load "mediant-capture-templates")
```

The templates use `org-directory` and target `Mediant.org`. See the [capture template keys and prompts](docs/EMACS-CAPTURE.md) for tasks and events.

To use the same task states in Emacs, add:

```org
#+TODO: NEXT TODO WAITING SOMEDAY | DONE CANCELLED
```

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

The document model retains the original source and indexes structural elements, inline objects and editable fields. Agenda occurrences retain their originating source positions.

Edits operate directly on these source intervals rather than reconstructing the document.

In server mode, content-based SHA-256 versions detect concurrent modifications. Writes are atomic, and Server-Sent Events notify clients of source changes. Metadata-only changes do not constitute document conflicts.

Mediant is written in TypeScript, HTML and CSS, with a small optional Node server. The server uses the [web-push](https://github.com/web-push-libs/web-push) package for optional Web Push delivery.

See [ORG-IMPLEMENTATION.md](ORG-IMPLEMENTATION.md) for the architecture decisions, upstream research and verification record.

## Development

```sh
npm test
npx tsc --noEmit
npm run build
```

The test suite covers document parsing, source preservation, agenda semantics, recurrence, browser interactions and server persistence.

Run the optional Emacs tests:

```sh
emacs -Q --batch -L elisp \
  -l elisp/mediant-org-agenda-test.el \
  -l elisp/mediant-capture-templates-test.el \
  -f ert-run-tests-batch-and-exit
```

## Design boundaries

Mediant is a personal agenda, not a collaborative workspace or a complete replacement for Emacs.

It deliberately avoids proprietary document storage, accounts, database backends and application-specific cloud synchronization. Additional expressiveness should solve a concrete problem or offer a meaningful compatibility benefit, rather than pursue theoretical completeness. Unsupported Org constructs are preserved where possible and documented.

## Further documentation

- [PHILOSOPHY.md](PHILOSOPHY.md) — product philosophy and design principles
- [ORG-SYNTAX.md](ORG-SYNTAX.md) — syntax, compatibility and extensions
- [ORG-IMPLEMENTATION.md](ORG-IMPLEMENTATION.md) — architecture and implementation decisions
- [AGENTS.md](AGENTS.md) — development conventions and project structure
- [SOMEDAY.md](SOMEDAY.md) — future work

## License

[GPLv3](LICENSE)
