# Org compatibility

Mediant works directly with ordinary Org files. You don't need to convert
your documents or adopt a Mediant-specific file structure.

## Supported

- Nested headings and sections
- Scheduled tasks and deadlines
- Active timestamps in headings, paragraphs, lists and tables
- Multiple independently editable timestamps per heading
- Recurring events and multi-day events
- Local and inherited heading tags, priorities and checklists
- Comments, drawers and block boundaries
- Source-preserving editing

A local `:AREA: mediant` in a closed PROPERTIES drawer declares one case-sensitive Org tag as a focus area. The heading title supplies its display name. Only ordinary tags supply membership. Invalid values and duplicate keys give a conflict. Separate declarations of the same tag across loaded headings also produce a conflict. The area heading supplies the description and is omitted from its own notes. See [Areas](README.md#areas).

Tags are inherited from parent headings and then from `#+FILETAGS: :work:project:` in the same file. The agenda shows each tag once. The editor changes only local tags.

## How Mediant Web reads your Org setup

**Task states.** If you declare a keyword such as `REVIEW` in `#+TODO`,
Mediant recognizes it as a keyword and keeps it separate from the heading
title. Only built-in states determine how Mediant groups tasks in its lists.

**Recurrence.** Hourly repeaters such as `+2h` and habit intervals such as
`.+2d/4d` stay in the file. Mediant does not generate agenda entries from
these timestamps. Other supported dates on the same heading still appear.

**Agenda views.** Mediant builds its agenda from the Org files you open.
Custom agenda commands, filters and tag inheritance settings in your Emacs
configuration apply only in Emacs.

## Deliberately outside scope

### Preserved but ignored

Mediant Web keeps these constructs in the Org source when editing a heading.

| Construct | Behavior in Mediant Web |
| --- | --- |
| Babel source blocks | Mediant does not execute the code or create agenda entries from dates inside the block. |
| Diary sexps | Mediant does not evaluate the expressions or generate occurrences from them. |
| Warning cookies on `DEADLINE` (e.g. `-7d`) | The cookie has no effect on how far in advance the agenda shows the deadline. |
| Delay cookies on `SCHEDULED` (e.g. `-3d` or `--3d`) | The agenda uses the planned date without applying the delay. |

Neither type of cookie changes notification timing.

Ordinary Org repeaters remain the preferred representation for simple
recurrence. Events and [planned tasks](#advanced-task-recurrence) can also use a documented [RRULE subset](#advanced-event-recurrence).

See [PHILOSOPHY.md](PHILOSOPHY.md#10-calendar-semantics-not-calendar-programs)
for the rationale.

## Mediant extensions

Mediant extends Org's recurrence model with:

- Elapsed years on annual events
- Individual occurrence cancellations
- Individual occurrence rescheduling
- Occurrence-specific notes
- Recurring series end dates

These extensions are stored as ordinary Org properties. An optional
Elisp package makes them available in Emacs' `org-agenda` as well.

## What happens to unsupported syntax?

It remains in your Org file. Mediant edits specific source regions
rather than reconstructing the document. Unsupported constructs,
unrelated prose, whitespace and formatting are preserved.

You can continue editing your documents in Emacs alongside Mediant.

---

Detailed syntax, parsing behavior and compatibility notes follow below.

# Org syntax and source editing

Mediant opens ordinary Org documents. Its agenda projects selected task and calendar information from the document. You can keep your outline, prose, planning order, code examples and existing formatting. The capture form provides a convenient starting shape for *new* entries.

Emacs Org is the reference for the document grammar. The parser indexes structural elements and editable objects, including objects the agenda leaves out. Coverage and deliberate differences are described below. [Org syntax specification](https://orgmode.org/worg/org-syntax.html)

## Document structure

| Source | Structural and agenda behavior |
| --- | --- |
| Headings and sections | A leading UTF-8 BOM is preserved outside the first line’s syntax. Stars at column zero establish outline ancestry. Each heading has its own section and a separate subtree extent. The preamble remains part of the document. A `COMMENT` heading and its descendants stay out of the agenda. |
| Heading fields | The six built-in states use `NEXT`, `TODO`, `WAITING`, `SOMEDAY/MAYBE`, `SOMEDAY` or `MAYBE`, `DONE` and `CANCELLED`. `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE` mean **Someday/Maybe** and behave identically. Edits preserve the existing keyword while the status stays the same. Captures and transitions into this state use `SOMEDAY/MAYBE`. The agenda also uses priorities A–C and local and inherited tags. A declared custom TODO keyword is a separate source field. Progress cookies stay in the title. |
| Planning | Immediate `SCHEDULED:`, `DEADLINE:` and `CLOSED:` fields can share a line. Consecutive planning lines are accepted for existing files. Each supported active scheduled or deadline timestamp generates its own appearances. Closing logs remain in the source. |
| Paragraphs, lists and tables | Active dates can occur in heading titles, prose, list items and Org table cells. Indentation identifies nested items. Unordered and numeric ordered bullets can carry checkbox markers. |
| Drawers | Named drawers have explicit boundaries. Their contents stay outside the agenda. Direct `PROPERTIES` drawers supply selected recurrence properties. Older drawers after body text are still readable. New property drawers go directly after the heading and planning. |
| Blocks | Source, example, export and comment blocks are opaque through the matching case-insensitive end marker. Greater blocks such as quote, center and special blocks can contain further elements. Verse contains inline objects. Dynamic blocks use `#+begin:` and `#+end:`. |
| Other syntax | Comments, fixed-width lines, keywords, clocks and LaTeX environments have separate contexts. The scanner protects inline literal forms including code, verbatim, links, inline source, macros and export snippets. Footnote definitions retain their line ownership. |

### Active timestamps

Every supported active timestamp is an independent date source. For example, this task produces three separately addressable dates:

```org
** TODO Prepare workshop :work:
DEADLINE: <2026-04-24 Fri>
Meet <2026-04-21 9:00 +1w> and review <2026-04-23 Thu 14:30>.
```

The numeric date is authoritative. Weekday names are optional. Times may use a one- or two-digit hour. Mediant validates calendar dates, clock values and the whole repeater before projecting a row. A malformed repeater cannot turn a repeating appointment into a one-off. Warnings such as `-2d` remain in the source. Browser reminder timing follows the notification setting.

The supported recurrence units are days, weeks, months and years. Active timestamps outside planning expand across the calendar for all three marks, regardless of task status. Mediant Web projects just the outstanding slot of a repeating planning date plus any skipped slots leading up to it. An overdue slot stays outstanding until completion or an explicit skip. On completion of a repeating plan, `+` advances one interval, `++` advances to the next future slot, and `.+` starts from the current local date or time. Monthly stepping clamps to the target month's last day and continues from that day. A yearly step from February 29 into a common year lands on March 1.

### Timestamp ranges spanning days

`<2026-04-21 09:00>--<2026-04-24 16:00>` is one range. The calendar shows every day through the closing date, with a position such as (2/4) even when the opening falls outside the view. The range gets one reminder, an hour before the opening time or at 09:00 on the first day for an all-day event. The last row shows the closing time when present. The edit panel exposes **Range end** for an existing range. Editing a field preserves the other endpoint and its formatting. Completing a repeating planning range advances both endpoints together. Event ranges stay in place.

### Descriptions and checklists

Mediant reads and edits the first run of ordinary prose in a heading’s own section. The description includes adjacent bullet and numbered lists, their nested items and continuations, and blank lines between paragraphs. If there is no direct prose, the first ordinary list supplies the description. Standalone timestamps, checklist items, state logs, tables, drawers, comments and other structured elements separate runs. Later prose and child sections stay in place. Active timestamps embedded in prose still appear in the agenda.

New descriptions use ordinary prose. If the input would become another Org element (for example, a heading or checklist), Mediant wraps it in a literal description block. The first direct `#+begin_src description` block takes precedence over prose and is edited in place. Mediant's two-space indentation and single comma escape allow literal block-marker lines and leading commas to round-trip. Additional blocks remain in place.

Checklist edits address the original item and its marker or label. The binary agenda control displays a partial checkbox as unchecked and changes it only on an explicit toggle.

### Source editing

Agenda and editor titles omit recognized active timestamps, including ranges and repeaters. Local title edits keep dates in place. When a rewrite spans an embedded date, the replacement text stays together before the affected dates in the same heading. The dates retain their order and spelling. Dates in code, verbatim text and other protected contexts stay visible.

Click a calendar, deadline or overdue title to open the timestamp that produced that row. The editor shows each date in its own field, including dates outside the visible week. The clicked date appears first among dates of its kind. The title, status, tags, priority, description and checklist belong to the heading. Each date has its own time, repeat setting and optional range end. Occurrence controls apply to the clicked occurrence. The status selector changes the heading keyword. Completion from any row advances all repeating planning dates on the heading. If no planning series has a successor, completion sets DONE.

An unchanged document serializes to the original string, including indentation, mixed line endings, trailing spaces and the presence or absence of the final newline. Edits splice the current source at parser-owned UTF-16 ranges. An existing date stays inside its original sentence, list item or planning field. An edit to one series preserves neighboring timestamps even if their text is identical.

Clear a date field in an existing entry to remove that date alone. A task without dates remains in the undated lists. An event without dates stays in the source and disappears from the agenda. **Delete** removes the heading and its own section, including planning, drawers and body text. Every descendant moves up one level, preserving relative nesting and source order. Tags and properties inherited from the removed heading are not copied to descendants. New headings default to level one. Choosing a parent places the new heading one level below it, independently of status and dates.

## Compatibility limits

- The document model is source preserving and extensible. It does not implement every Org object grammar, exporter, Babel language, external setup file, Emacs variable or agenda customization. Link interiors, rich emphasis, citations, table formulas and inline tasks have limited structural detail. Unknown text remains in the source.
- Preamble dates, inactive dates, drawer timestamps, custom TODO workflows, hourly and habit-style repeaters, diary expressions and closing-endpoint repeaters have no independent calendar behavior. Unsupported timestamp forms stay intact. Mediant skips balanced diary expressions without evaluating Lisp. It ignores dates inside quoted strings even after a `>` comparison, where Org 9.7.11 can expose them as active timestamps.
- Mediant treats heading-like text inside a closed opaque block as literal, even at column zero. Emacs can split the outline at an unescaped heading there. Comma escaping is portable. An unterminated opaque block conservatively absorbs the remaining text. The agenda lists the opening lines of unclosed blocks and drawers, including filenames in directory mode. Repair their closing delimiters in the Org source to restore parsing and reminders.
- The file carries no timezone. Date projection uses local civil time. An externally changed file invalidates the active editor for that file. Source offsets are meaningful within a single snapshot.

## Mediant-specific extensions

Mediant stores recurrence exceptions and series end dates as ordinary Org properties. Emacs preserves those properties and shows the base series by default. The optional `elisp/mediant-org-agenda.el` integration applies them to Org agenda display.

When Mediant creates a new `:PROPERTIES:` drawer, it writes it in the Org-compatible property position: immediately after the heading and any planning lines, before body text or standalone active timestamp lines. The parser still reads Mediant extension keys from any `:PROPERTIES:` drawer inside an entry so older files continue to work, but new writes should preserve compatibility with Org's property APIs.

### Projects

A single `:PROJECT: t` in a closed PROPERTIES drawer marks the heading as an outcome. Mediant ignores case and surrounding whitespace. A missing key or `nil` leaves the heading unmarked. Duplicate keys and unknown values also leave it unmarked. Resolve conflicting values or an unfinished drawer before toggling the property. Other properties and unrelated text stay in place.

An optional local `:PROJECT-MODE: parallel` or `:PROJECT-MODE: sequential` enables automatic next actions for that project. Matching ignores case and surrounding whitespace. Missing, duplicate or unknown values keep explicit behaviour. The editor preserves ambiguous values. Selecting Explicit removes a recognised mode. Removing PROJECT alone leaves the mode dormant. Descendants retain their own keywords and nested projects never inherit the mode.

```org
* TODO Kitchen ready for use
SCHEDULED: <2027-01-11 Mon> DEADLINE: <2027-03-01 Mon>
:PROPERTIES:
:PROJECT: t
:END:
** Measurements
*** NEXT Measure the alcove
```

The designation is local. Each action belongs to the nearest project above it, including through ordinary sections such as Measurements. A nested project owns its own actions. Moving a subtree in Emacs changes membership on reload. No project IDs, action counts or review flags are stored. A tag named `:project:` has ordinary tag semantics.

The heading keeps its own keyword and dates. A project without a keyword appears as active. An explicit `NEXT` on the project does not supply a next action for it. See [Projects](README.md#projects) for the review workflow.

### Advanced task recurrence

```org
* NEXT Water the plants
SCHEDULED: <2026-04-20 Mon 09:00>
:PROPERTIES:
:RRULE: FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH
:RRULE-MODE: skip
:SERIES-UNTIL: 2026-05-18
:END:
```

When planning is present, the bare `RRULE` belongs to the plan, regardless of status. It requires exactly one `SCHEDULED` or `DEADLINE` timestamp. It uses the [event rule grammar](#advanced-event-recurrence). A second planning date or a two-endpoint planning range prevents the rule from applying. A calendar event on the same heading may repeat independently. An inline repeater takes precedence. Plain task timestamps and scoped event rules never start task recurrence.

The stored planning date is the first uncompleted base slot, even if edited by hand to a different weekday. The visual editor aligns new patterns to the first match on or after the entered date.

Use the same [exception and note properties](#recurrence-exceptions) as for events. A cancellation reveals the next non-cancelled slot. The stored planning date stays in place so the skip can be undone. Only the outstanding slot contributes an active calendar row, deadline or reminder. Its effective date and time include any shift or reschedule. Later exceptions take effect when their slots become current. A move can cross the cutoff. If every remaining slot is skipped, there is no active occurrence.

Completion advances from the outstanding **base date**, ignoring the moved date and stepping over cancelled successors. For example, skipping Monday and moving Thursday to Friday leaves the following Monday in place. Previously completed dates never reappear when an exception is cleared. Plain Org shows the stored planning date. The Emacs integration projects changes through Org's scheduling and deadline collectors.

- By default, completion takes one step, from April 20 to April 23 in this example, even if overdue.
- Optional `RRULE-MODE: skip` also requires a start strictly after completion. A later time today qualifies. An untimed date must be after today. Completing on April 28 therefore advances to May 4. Completion-relative intervals use ordinary `.+` repeaters.
- Each matching date is in the same interval phase and preserves any implicit weekday, month or day. Replacing the date with that match preserves the schedule without storing a separate anchor. Times and warning offsets stay in place.
- `SERIES-UNTIL` excludes successors on or after its date. If no successor exists, completion leaves the last date in place and marks the task `DONE`. Otherwise the active keyword stays unchanged. The editor's status field changes the keyword directly.

Plain Org displays the current planning date and completes the task normally. Enable `mediant-org-agenda-mode` to advance it on `DONE` in Emacs. Configure the task keywords you use in Org.

### Advanced event recurrence

```org
* Monthly review
:PROPERTIES:
:RRULE: FREQ=MONTHLY;BYDAY=-1FR
:END:
<2027-01-29 Fri 15:00-16:00>
```

The timestamp supplies the local start and optional time range. This event occurs on the last Friday of each month. Plain Org displays the original timestamp. Enable `mediant-org-agenda-mode` to see the series in Emacs.

**Event ownership.** A bare event `RRULE` requires a single active timestamp and no planning dates. If you add planning to such an event in Mediant Web, the editor gives the event rule a timestamp prefix so it keeps its original meaning. In existing mixed headings, an unprefixed rule is interpreted as a planning rule. With multiple timestamps, use the [same per-timestamp prefix as exceptions](#recurrence-exceptions). The final repeater component is empty. A scoped rule takes precedence over the bare key, including when invalid. For example, two identical timestamps can have different schedules.

```org
* Lessons
:PROPERTIES:
:M1-TEXT_2027-01-01_0900___-RRULE: FREQ=WEEKLY;BYDAY=MO,WE,FR
:M2-TEXT_2027-01-01_0900___-RRULE: FREQ=MONTHLY;BYDAY=2TU
:END:
Studio <2027-01-01 Fri 09:00> and library <2027-01-01 Fri 09:00>
```

An inline Org repeater remains authoritative if both are present. Event rules apply to active timestamps on tasks as well as ordinary headings. Planning dates and two-endpoint ranges cannot be expanded by event rules. See [task completion](#advanced-task-recurrence) for planning dates. Duplicate definitions of the selected rule key, unsupported components, invalid values and repeated components invalidate the entire rule. The underlying Org timestamp retains its ordinary behavior. The editor preserves the property and disables repeat changes on a timestamp with an invalid or conflicting rule. Opening a document never converts its recurrence syntax.

**Supported subset of [RFC 5545 §3.3.10](https://datatracker.ietf.org/doc/html/rfc5545#section-3.3.10).** Components are case insensitive and semicolon separated, in any order. Every rule requires one `FREQ`. Optional `INTERVAL` is a decimal integer from 1 to 2147483647, default 1. Each BY component accepts a nonempty comma-separated list. Values within a list are alternatives. Different lists must all match.

| FREQ | BYMONTH | BYMONTHDAY | BYDAY | Defaults |
| --- | --- | --- | --- | --- |
| DAILY | Yes | Yes | Plain weekdays | Every eligible day |
| WEEKLY | Yes | No | Plain weekdays | Start weekday, weeks begin Monday |
| MONTHLY | Yes | Yes | Plain or ordinal, within the month | Start day of month if both day lists are absent |
| YEARLY | Yes | Yes | Plain or ordinal, within each selected month when BYMONTH is present, otherwise within the year | With neither day list, use start day of month and the selected months or start month. With a day list and no BYMONTH, consider the entire year. |

- `BYMONTH` accepts 1–12. `BYMONTHDAY` accepts ±1–31. Negative values count back from month end. Use `FREQ=MONTHLY;BYMONTHDAY=1,15` or `FREQ=MONTHLY;BYMONTHDAY=-1`.
- `BYDAY` takes MO, TU, WE, TH, FR, SA, SU. Ordinals are ±1–53, with an optional plus sign for positive numbers. For example, `FREQ=MONTHLY;INTERVAL=3;BYDAY=1MO` selects the first Monday every three months starting in the timestamp's month.
- All other components, including COUNT, UNTIL, WKST and BYSETPOS, are unsupported. Use the separate exclusive `SERIES-UNTIL` property to end a series.

Intervals count calendar periods from the original timestamp. RFC 5545 leaves a mismatched start undefined. Mediant treats it as the inclusive lower bound and interval anchor, and includes it only if it matches. Invalid dates and missing local start times are skipped. A monthly series starting January 31 skips February and returns March 31. A yearly February 29 series skips common years.

The usual cancellation, move, note and cutoff properties use the matching **base date**. A move can cross the displayed range or cutoff. Shifts use local clock minutes, retaining the time range's duration. Stopping after a selected occurrence writes the following civil day as the exclusive cutoff. `SHOW-YEARS` applies to YEARLY with interval 1. Reminder selection uses the same projected occurrences as the calendar.

**Implementation.** Both runtimes test real calendar dates in the requested window and validate individual moved slots separately. This bounds work independently of the age of a series. We considered [rrule.js](https://github.com/jkbrzt/rrule). Its wider grammar and floating/UTC date conventions would still require strict validation, local clock conversion and a separate Emacs implementation. The small date predicate avoids a browser and server dependency. The cost is maintaining two implementations, checked against shared vectors in `test/rrule.json`.

### Annual events

```org
** Mormor har bursdag 🎂 :bursdag:
:PROPERTIES:
:SHOW-YEARS: t
:END:
<1935-03-29 to. +1y>
```

`SHOW-YEARS` is local to the heading. With value `t`, each yearly event timestamp uses its own starting year. The first occurrence keeps the plain title. Later occurrences append the difference between the unshifted slot year and the starting year, localized for the agenda. Regular Org recurrence and leap-day rules still apply. Tasks and other intervals ignore the property. Switching the checkbox off removes the property. The count affects only the displayed title and never controls reminder selection or timing. No computed number is saved to Org. Diary expressions remain unsupported and are never evaluated.

### Recurrence exceptions

Standard Org repeaters (`+1w`, `+1m`, etc.) produce an unbroken series — every occurrence is identical except for the date. Mediant adds two property-drawer key families that let an entry with a repeating timestamp deviate from the base series on a single occurrence (skip it, shift it, move it, or pin a one-off note to it) without giving up the repeater.

Both key families are keyed by the *unshifted* base occurrence date (`YYYY-MM-DD`) so the mapping stays stable even after a reschedule moves the occurrence to a different day.

```org
** TODO Yoga :health:
SCHEDULED: <2026-04-27 Mon 17:00-18:00 +1w>
:PROPERTIES:
:EXCEPTION-2026-04-27: cancelled
:EXCEPTION-2026-05-04: shift +45m
:EXCEPTION-NOTE-2026-05-04: Bring mat and water
:EXCEPTION-2026-05-11: reschedule 2026-05-12 18:00
:EXCEPTION-NOTE-2026-05-18: Long session today
:END:
```

A note-only exception is also valid when the occurrence still happens at its base time but needs one-off context:

```org
** Weekly dance class :music:social:fitness:
<2026-04-08 Wed 18:00-21:00 +1w>
:PROPERTIES:
:SERIES-UNTIL: 2026-04-29
:EXCEPTION-NOTE-2026-04-22: Last class of the semester
:END:
```

**`:EXCEPTION-YYYY-MM-DD: <override>`** — the behaviour override for a single occurrence. At most one per date. Override grammar (exact match; anything else is dropped silently):

- `cancelled` marks the occurrence as skipped. The web agenda dims it by default and hides it when **Hide completed & skipped** is enabled. Deadline and overdue lookups skip cancelled occurrences.
- `shift <[+-]N><m|h|d>` — shift the whole interval by a signed duration (`shift +45m`, `shift -1h`, `shift +1d`). If the shift crosses midnight, the occurrence's final calendar day moves with it; `:EXCEPTION-<date>:` still keys off the unshifted slot.
- `reschedule YYYY-MM-DD` — move to a new date, preserving base start/end.
- `reschedule YYYY-MM-DD HH:MM` — new date + new start; base duration preserved when base has an end time; otherwise no end time.
- `reschedule YYYY-MM-DD HH:MM-HH:MM` — new date + explicit range.

**`:EXCEPTION-NOTE-YYYY-MM-DD: <text>`** — a one-off note attached to the occurrence with the matching base date. Empty text is treated as no note. Independent of any override on the same date, so you can combine e.g. a shift with a note, or cancel an occurrence while still leaving a note explaining why.

**Rules and edge cases:**

- `:EARLIEST:` accepts a local `YYYY-MM-DD` date with an optional `HH:MM` time, for example `2027-01-05 21:00`. Ranges are invalid. Ignore invalid values and preserve them on unrelated edits. The agenda derives [availability](README.md#earliest-and-later) from the latest date and time across the entry and its enclosing projects.
- `:REMIND:` holds a comma-separated list of local dates (`YYYY-MM-DD` with optional `HH:MM`) or relative offsets such as `event -30m`, `earliest -1d`, `scheduled -1d` and `deadline -3d`. Use positive whole minutes, hours or days up to 365 days. Invalid lists leave automatic reminders in effect. See [Custom reminders](README.md#custom-reminders).
- All other property keys inside the drawer are still gracefully ignored — the recurrence keys above and `EARLIEST`, `REMIND`, `PROJECT`, `PROJECT-MODE`, `WAITING_FOR`, `SHOW-YEARS`, `RRULE` and `RRULE-MODE` are recognized. Exception properties inside other drawers (e.g. `:LOGBOOK:`) are not parsed.
- Exceptions on a non-repeating timestamp are parsed but **inert**: expansion never runs, so they never apply. Don't rely on this as a way to rewrite a one-off; edit the timestamp instead.
- Each `:EXCEPTION-<date>:` value is validated against the grammar above on parse. An unrecognized value is silently dropped (the occurrence renders as normal); a matching `:EXCEPTION-NOTE-<date>:` on the same date is still honoured.
- Use real base dates from the repeater when writing keys. Shifts and reschedules can bring a real base slot into view from outside the visible range. An exception for a date the repeater never visits stays inert.
- The edit panel's "This occurrence" controls are the UI surface for these properties and always write the unshifted base date, so property values round-trip cleanly. Skipping, moving, adding a note and ending a series save immediately. **Undo move** and **Undo cancellation** preserve the occurrence note.

**Headings with several series.** Existing unprefixed properties retain their heading-wide meaning. When there are several repeaters, edits in **This occurrence** use a scoped property. Its prefix records the ordinal among equal signatures, followed by the timestamp context, date, start time, end time, closing date and repeater. Empty components are retained. Times omit the colon so the resulting key is an ordinary Org property name.

For example, this note belongs to the second identical weekly timestamp in paragraph text:

```org
* Office hours
:PROPERTIES:
:M2-TEXT_2026-04-21_0900___+1W-EXCEPTION-NOTE-2026-04-28: Bring the guest list
:END:
First room <2026-04-21 Tue 09:00 +1w>
Second room <2026-04-21 Tue 09:00 +1w>
```

A scoped value takes precedence over the corresponding heading-wide value. An empty scoped value clears an inherited setting for that series. Mediant updates these keys when its editor moves or changes the referenced timestamp. When editing the raw file, keep the key in step with deliberate changes to the series signature. Reordering exactly identical timestamps changes their ordinal.

**Interop with Emacs:** the file remains valid Org. Plain Emacs treats `:EXCEPTION-2026-05-04:` as just another property and gives the entry its normal repeating-timestamp agenda behaviour. That means Mediant can skip, shift, or reschedule an occurrence that plain Emacs Org agenda still shows at its base slot. To make Org agenda interpret these properties, load `elisp/mediant-org-agenda.el` and enable `mediant-org-agenda-mode`. Agenda generation hides cancelled occurrences, moves shifted or rescheduled occurrences, renders notes and applies `SERIES-UNTIL`. Use the [Emacs property commands](README.md#editing-mediant-properties-in-emacs) to edit the source from an Org buffer or agenda item.

### Series end date

A repeating timestamp in standard Org runs forever. Mediant adds a `:SERIES-UNTIL:` property that lets a heading declare an explicit, exclusive end date for the series.

```org
** Yoga :health:
SCHEDULED: <2026-04-27 Mon 17:00-18:00 +1w>
:PROPERTIES:
:SERIES-UNTIL: 2026-07-01
:END:
```

**`:SERIES-UNTIL: YYYY-MM-DD`** — exclusive end of the series. Occurrences whose base date is at or after this date are not generated; upcoming-deadline and overdue searches likewise stop there.

**Rules and edge cases:**

- Exclusive by design. An occurrence keyed exactly to `:SERIES-UNTIL:` is *not* rendered. This matches the "split into two headings" model (see SOMEDAY.md): a successor heading may start *on* the same date without overlap.
- A reschedule keyed to a base date at or after `:SERIES-UNTIL:` is filtered out — the base slot doesn't exist, so there is nothing to move. Reschedules keyed *before* the end still apply, even if they push the occurrence to a date after `:SERIES-UNTIL:`.
- On a heading with no repeater, `:SERIES-UNTIL:` is **parsed but inert**, mirroring the exceptions invariant.
- A malformed value (anything other than `YYYY-MM-DD`) is silently dropped.
- The unprefixed cutoff applies throughout the heading. A scoped cutoff controls an individual timestamp.

**Interop with Emacs:** plain Emacs ignores `:SERIES-UNTIL:` and will keep generating occurrences past the date in its own agenda. The optional `elisp/mediant-org-agenda.el` integration applies the same exclusive, base-slot cutoff during Org agenda finalization.
