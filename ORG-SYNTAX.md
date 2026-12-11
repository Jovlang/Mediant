# Org Syntax Reference

Mediant reads and writes Mediant.org: a deliberate Org-readable dialect designed for Mediant's agenda model. It is not merely a reduced subset of Org-mode.

The dialect is intentionally narrow where broad Org compatibility would create ambiguous editing rules, overloaded source locations, or a DevTools-like UI. Features are not added just because Org-mode supports them. Mediant-specific syntax is acceptable when it models real calendar or task behavior that the agenda needs, while preserving one clear source location and one clear UI meaning.

The parser and editor cover different parts of the dialect. See [source editing](#source-editing) for the fields the editor owns and the cases where editing can change the original representation.

In short: Mediant.org is an Org-readable agenda language. It borrows Org syntax where useful, preserves Org text where possible, and adds small Mediant-specific semantics only when they make real-world agenda editing better.

## Dialect rules

- Mediant may extend Org where the extension strengthens Mediant's agenda model.
- Mediant should not chase Org features for compatibility alone.
- One item should have one canonical temporal source.
- Every editable UI field must map to one obvious source location.
- Unknown Org should be preserved where possible, not interpreted.
- Mediant may preserve more Org than it understands.
- Mediant may understand more Org than it edits.
- Mediant should only edit canonical, simple fields.

## Deliberate simplifications

These are conscious design decisions, not gaps to be filled later:

- **Two canonical entry types.** Mediant's first-class entries are events and tasks. An event is a plain heading followed by an active timestamp on its own line. A task is a `NEXT`, `TODO`, `WAITING`, `SOMEDAY`, or `DONE` heading, optionally followed immediately by one planning line containing `DEADLINE:`, `SCHEDULED:`, or both; when both are present, `DEADLINE:` comes first.
- **No tag inheritance.** Tags are only recognised on the heading line they appear on. A parent heading's tags do not propagate to its children.
- **Standalone timestamps only.** An active timestamp generates an agenda item only when it is the sole content of a line (possibly with surrounding whitespace). Timestamps embedded in a heading title are preserved as plain text in the title and are not interpreted by the agenda. Timestamps embedded in body prose are preserved verbatim in the source but do not generate agenda items.
- **Five task statuses.** Mediant recognises `NEXT`, `TODO`, `WAITING`, `SOMEDAY`, and `DONE`. Other keywords form part of the heading title.
- **Single-file recurrence.** Repeating timestamps are expanded from the base date in the same heading. There is no cross-file dependency or "ARCHIVE" awareness.

Ordinary prose, inactive timestamps, links, tables, and plain lists generally remain in the raw source. The description field reads only the dedicated description block. See [ignored syntax](#gracefully-ignored) for handling of drawers and other blocks.

---

## Canonical entry shapes

Mediant creates and edits two canonical kinds of entry. Other Org content may be preserved or partially parsed, but these are the shapes the UI treats as first-class.

### Event

An event is a heading without a TODO state followed by an active timestamp on a line by itself:

```org
** Team check-in :work:
<2026-04-07 Tue 15:15-16:00>
```

The standalone timestamp places the event in the agenda. It can be date-only, timed, use a same-day time range, or repeat.

### Task

A task starts with `NEXT`, `TODO`, `WAITING`, `SOMEDAY`, or `DONE` in its heading. The edit panel writes an optional planning line directly below the heading and places `DEADLINE:` before `SCHEDULED:` when both are set. The parser also accepts either order, consecutive planning lines, and standalone active timestamps on tasks.

```org
** TODO Pay invoice
DEADLINE: <2026-04-10 Fri> SCHEDULED: <2026-04-07 Tue>
```

Planning dates place the task in the calendar when their dates fall within the active range. For open tasks, past scheduled dates and deadlines also feed the overdue overview. When an upcoming deadline appears in the overview, only its matching calendar appearance is suppressed. The scheduled appearance for the same task keeps its own date.

---

## Categories

1. **Supported** covers the standard Org fields Mediant reads, including some parser-only metadata.
2. **Mediant-specific extensions** covers property keys for recurrence exceptions and series cutoffs.
3. **Gracefully ignored** covers syntax that normally stays as raw source or literal text.
4. **Unsupported** covers Org features outside the agenda model.

---

## Supported

### Headings

```org
* Top-level heading
** Second-level heading
*** Third-level (any depth)
```

- Stars at line start followed by a space.
- Heading level is preserved as `level` on the entry.
- Content after the stars is the title (minus tags and TODO state).

### Task status

```org
** NEXT Send the invoice
** TODO Buy groceries
** WAITING Permit reply
** SOMEDAY Read Shakespeare
** DONE Finished task
```

- The status keyword appears immediately after the heading stars and space. Other keywords such as `CANCELLED` are part of the title.
- Status and dates are independent. A dated `WAITING` or `SOMEDAY` task keeps its calendar and deadline placement. Undated `WAITING` tasks appear under Waiting and undated `SOMEDAY` tasks appear under Someday. Undated `NEXT`, `TODO`, and `DONE` tasks appear under Tasks in that order.
- `DONE` tasks are parsed fully and appear dimmed when displayed.

### Priority cookies

```org
** TODO [#A] Important task
** [#B] Plain heading without TODO
```

- `[#A]`, `[#B]`, `[#C]` immediately after the task status, or at the start of the heading text for an event.
- Parsed into `priority` on the entry (`"A" | "B" | "C" | null`) and stripped from the title.
- Rendered in the agenda as a colored badge (A = red !!!, B = amber !!, C = blue !) prefixed to the item title.
- Only the letters `A`, `B`, and `C` are recognized. Other letters (e.g. `[#D]`) are treated as part of the title.

### Tags

```org
** Heading text :tag1:
** Heading text :tag1:tag2:tag3:
```

- Colon-delimited at end of heading line.
- Parsed into a string array: `["tag1", "tag2", "tag3"]`.
- Tag inheritance (parent heading tags propagating to children) is **not** supported.

### Active timestamps

```org
<2026-04-07 Tue>
<2026-04-07 Tue 15:15>
<2026-04-07 Tue 15:15-16:00>
<2026-04-07 Sat 12:00>
```

- Angle-bracket delimited.
- Date in `YYYY-MM-DD` format (required).
- A weekday token after the date is required. Mediant uses the numeric date for placement and accepts weekday tokens in any language.
- Optional start time in `HH:MM` format.
- Optional end time as `-HH:MM` (time range on the same day).
- An active timestamp contributes a date when it is in an immediate `SCHEDULED:` or `DEADLINE:` planning line, or on a line containing only active timestamps and whitespace. A heading title or prose sentence keeps its inline date as literal text.

### Timestamp ranges spanning days

```org
<2026-04-07 Tue>--<2026-04-09 Thu>
```

The parser stores the opening timestamp and records the closing date as `endDate` on the same timestamp. The calendar uses the opening date. End-date editing and rendering each spanned day are tracked in [TODO.md](TODO.md#multi-day-timestamps---). Edit the raw Org file to retain or change both endpoints.

### Repeaters

```org
<2026-04-07 Tue 15:15-16:00 +1w>
<2026-04-06 Mon .+1d>
<2026-04-08 Wed ++1w>
```

- Appended inside the timestamp before the closing `>`.
- Format: `<mark>Nunit` where the mark is `+`, `.+`, or `++`, N is a positive integer, and unit is one of:
  - `d` — daily
  - `w` — weekly
  - `m` — monthly
  - `y` — yearly
- All three marks generate the same forward-from-base series for agenda display. They differ only when completing a repeating task with its agenda-row completion control:
  - `+` advances one interval from the original timestamp.
  - `.+` advances one interval from the current local date for date-only tasks, or from the current local date and time for timed tasks.
  - `++` advances at least one interval from the original timestamp and repeats until the result is strictly after today for date-only tasks or after the current time for timed tasks.

### SCHEDULED

```org
SCHEDULED: <2026-04-14 Tue 12:00>
```

- In the canonical task shape, appears on the planning line immediately following a task heading.
- For compatibility, the parser also accepts consecutive planning lines immediately after the heading.
- The keyword `SCHEDULED:` followed by a space and an active timestamp.
- Produces a planning entry with `kind: "scheduled"`.

### DEADLINE

```org
DEADLINE: <2026-05-05 Tue>
```

- Same rules as SCHEDULED.
- The editor writes `DEADLINE:` before `SCHEDULED:` when both share a line. The parser accepts both orders.
- Produces a planning entry with `kind: "deadline"`.

### Checkbox lists

```org
** TODO Grocery list [2/3]
- [X] Milk
- [X] Bread
- [ ] Eggs
```

- Lines matching `- [ ] text` or `- [X] text` inside an entry are parsed as checkbox items.
- Parsed into `checkboxItems` on the entry (array of `{ text, checked }`), not included in body text.
- Indented checkbox items are supported.
- Checklists are visible beneath task rows in the calendar, upcoming-deadline overview, and undated lists. Clicking a checkbox toggles its source marker. **Hide completed & skipped** also hides checked rows.
- The task editor supports adding, removing, renaming, and toggling checkboxes across all task statuses, including recurring tasks.

### Description block

```org
** TODO Task
#+begin_src description
  Free-form description text here.
  * this line is NOT an Org heading
  SCHEDULED: <2026-05-18> this is plain text
#+end_src
```

- Content of a `#+begin_src description` block is read as the entry's body text.
- Written by the edit panel when an item has a description. The block is chosen over a plain `:DESCRIPTION:` drawer because Emacs treats `#+begin_src` content as fully opaque — no Org syntax (headings, planning keywords, timestamps, drawer markers) is parsed inside it.
- Content lines are indented two spaces by the edit panel. The parser strips exactly two leading spaces when reading back. This means `* foo` (which would be an Org heading at column 0) is stored as `  * foo` and round-trips safely.
- Lines starting with `#+end_src` or `#+begin_src` inside the block are comma-escaped (prefixed with `,`) before the two-space indent, following Org's own src-block literal convention. The parser strips the leading comma on read-back.
- Block markers start at column zero and are case-insensitive. Leading blank lines are omitted when the parser builds the description, and the editor trims the text before writing its block.
- A `#+begin_src description` block without a matching `#+end_src` absorbs content until end of file; Mediant can still parse the body, but the file is malformed Org.

### Progress cookies

```org
** TODO Task [2/3]
** TODO Task [66%]
```

- `[N/M]` and `[N%]` remain literal text in the heading title. Checkbox toggles update the checkbox marker only.

### Body text

```org
** Outdoor activity :outdoors:
<2026-04-12 Sun 14:00>
#+begin_src description
  Meet at the main entrance.
#+end_src
```

Use a `#+begin_src description` block for text that should appear in the edit panel. The calendar also shows that description beneath items in its timed and planning section. Raw prose outside the block stays in the source and is excluded from `entry.body`.

### Source editing

A full panel save rewrites the heading and description. For an event, it edits the first standalone timestamp and preserves additional timestamp lines. For a task, it rewrites the checklist and the planning fields, with one optional deadline and one optional scheduled timestamp. Standalone task timestamp lines remain in the raw source. Use the raw Org file to edit additional planning dates or both endpoints of a multi-day range.

Other retained lines, such as raw prose and drawer contents, can move after the rewritten fields. Lines that resemble editable Org fields are subject to the editor’s rewrite rules. Use description blocks for literal planning or checkbox examples, and use an Org editor for generic blocks whose contents must stay opaque.

The task status selector updates the heading keyword independently. Recurrence exceptions edit the affected property keys of the source heading.

---

## Mediant-specific extensions

Mediant stores recurrence exceptions and series end dates as ordinary Org properties. Emacs preserves those properties and shows the base series by default. The optional `elisp/mediant-org-agenda.el` integration applies them to Org agenda display.

When Mediant creates a new `:PROPERTIES:` drawer, it writes it in the Org-compatible property position: immediately after the heading and any planning lines, before body text or standalone active timestamp lines. The parser still reads Mediant extension keys from any `:PROPERTIES:` drawer inside an entry so older files continue to work, but new writes should preserve compatibility with Org's property APIs.

### Recurrence exceptions

Standard Org repeaters (`+1w`, `+1m`, etc.) produce an unbroken series — every occurrence is identical except for the date. Mediant adds two property-drawer key families that let an entry with a repeating timestamp deviate from the base series on a single occurrence (skip it, shift it, move it, or pin a one-off note to it) without giving up the repeater.

This is the model for Mediant.org dialect design: the feature is not present because Org-mode has a broad property system; it is present because real calendar series need local changes, and those changes have one clear source location (the repeating heading's property drawer) and one clear UI meaning (this occurrence is different from the base series).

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

- All other property keys inside the drawer are still gracefully ignored — only `EXCEPTION-…`, `EXCEPTION-NOTE-…`, and `SERIES-UNTIL` keys are read. Exception properties inside other drawers (e.g. `:LOGBOOK:`) are not parsed.
- Exceptions on a non-repeating timestamp are parsed but **inert**: expansion never runs, so they never apply. Don't rely on this as a way to rewrite a one-off; edit the timestamp instead.
- Each `:EXCEPTION-<date>:` value is validated against the grammar above on parse. An unrecognized value is silently dropped (the occurrence renders as normal); a matching `:EXCEPTION-NOTE-<date>:` on the same date is still honoured.
- Use real base dates from the repeater when writing keys. For the visible agenda, relative shifts are evaluated from base occurrences inside the range plus a seven-day buffer on either side. Explicit reschedules can pull occurrences into view from farther away.
- The edit panel's "This occurrence" controls are the UI surface for these properties and always write the unshifted base date, so property values round-trip cleanly. The skip and stop-repeat toggles, move date/time field, note field, and Clear override action persist immediately; there is no separate Move or Save note step.

**Interop with Emacs:** the file remains valid Org. Plain Emacs treats `:EXCEPTION-2026-05-04:` as just another property and gives the entry its normal repeating-timestamp agenda behaviour. That means Mediant can skip, shift, or reschedule an occurrence that plain Emacs Org agenda still shows at its base slot. To make Org agenda interpret these properties, load `elisp/mediant-org-agenda.el` and enable `mediant-org-agenda-mode`. The integration is display-only: it hides cancelled occurrences, moves shifted/rescheduled occurrences, and renders notes (and applies `SERIES-UNTIL` - see below), but does not provide Emacs commands for editing exception properties.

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

- Exclusive by design. An occurrence keyed exactly to `:SERIES-UNTIL:` is *not* rendered. This matches the "split into two headings" model (see TODO.md): a successor heading may start *on* the same date without overlap.
- A reschedule keyed to a base date at or after `:SERIES-UNTIL:` is filtered out — the base slot doesn't exist, so there is nothing to move. Reschedules keyed *before* the end still apply, even if they push the occurrence to a date after `:SERIES-UNTIL:`.
- On a heading with no repeater, `:SERIES-UNTIL:` is **parsed but inert**, mirroring the exceptions invariant.
- A malformed value (anything other than `YYYY-MM-DD`) is silently dropped.
- Only one `:SERIES-UNTIL:` per heading. Multiple active timestamps on the same heading share the single end date — one heading is one series.

**Interop with Emacs:** plain Emacs ignores `:SERIES-UNTIL:` and will keep generating occurrences past the date in its own agenda. The optional `elisp/mediant-org-agenda.el` integration applies the same exclusive, base-slot cutoff during Org agenda finalization.

---

## Gracefully ignored

These constructs generally remain as raw source. For the fields the editor rewrites and the treatment of generic blocks, see [source editing](#source-editing).

### File-level keywords

```org
#+title: Org Inbox
#+startup: show2levels
#+author: Name
#+options: toc:nil
```

- File keywords such as `#+title:` and `#+startup:` are skipped. Description delimiters have dedicated handling inside entries.

### Inactive timestamps

```org
[2026-04-07 Tue 15:15-16:00]
```

- Square-bracket timestamps. Not parsed into the agenda model — they do not generate agenda items or populate `entry.timestamps`.
- Preserved verbatim in the source file when Mediant writes back an entry, whether they appear on their own line or embedded in prose.

### Inline timestamps in prose or heading titles

```org
** Meeting <2026-05-18 Mon 14:00>
Meet at <2026-05-18 Mon 14:00> sharp.
```

The heading keeps its inline timestamp in `entry.title`. Prose with an inline timestamp remains raw source. Use a standalone timestamp or immediate planning line to supply an agenda date.

### Property drawers

```org
:PROPERTIES:
:CATEGORY: work
:END:
```

- Everything between `:PROPERTIES:` and `:END:` is skipped **except** `:EXCEPTION-…:`, `:EXCEPTION-NOTE-…:`, and `:SERIES-UNTIL:` keys. See *Mediant-specific extensions* above.
- Newly-created drawers are written immediately after the heading and planning lines, before body text or standalone active timestamp lines, so Org's property APIs recognize them.

### Logbook drawers

```org
:LOGBOOK:
CLOCK: [2026-04-07 Tue 10:00]--[2026-04-07 Tue 11:30] =>  1:30
:END:
```

- Everything between `:LOGBOOK:` and `:END:` is skipped.

### Generic drawers

```org
:DRAWERNAME:
...
:END:
```

- Drawer boundary lines use uppercase letters or underscores in the name. Mediant skips the contents up to the closing `:END:`.

### CLOSED planning

```org
CLOSED: [2026-04-07 Tue 14:00]
```

- A line beginning with `CLOSED:` is skipped and ends the consecutive planning-line scan. Put supported planning keywords on their own immediate planning line.

### Org links

```org
[[https://example.com][Example]]
[[file:other.org]]
```

- If they appear in body text, the raw text is preserved. No special link handling.

### Inline markup

```org
*bold* /italic/ ~code~ =verbatim= +strikethrough+
```

- Rendered literally when present in a title or a description block. Other occurrences remain raw source.

### Lists (plain)

```org
- Item one
- Item two
  - Nested item
1. Ordered item
```

- Plain lists remain as raw source. Inside a description block they appear as literal description text.
- Checkbox list items (`- [ ]` / `- [X]`) are **supported** — see the Checkbox lists section above.

### Tables

```org
| Col1 | Col2 |
|------+------|
| a    | b    |
```

- Tables remain as raw source. Inside a description block they appear as literal description text.

### Comments

```org
# This is a comment
#+begin_comment
Block comment
#+end_comment
```

- Lines starting with `# ` are ignored.
- The parser skips the `#+begin_comment` and `#+end_comment` marker lines. The lines inside can still be read as headings, checkboxes, or timestamps.

### Source/example blocks

```org
#+begin_src python
print("hello")
#+end_src
```

- The parser skips generic block marker lines. Their contents can still be read as agenda syntax, while `#+begin_src description` gives its contents literal treatment.

---

## Unsupported (may cause unexpected behavior)

The agenda implements the documented dialect. Other Org syntax can still contain substrings that match its heading, planning, or timestamp rules.

### Diary sexp timestamps

```org
<%%(diary-float t 1 2)>
```

- A diary sexp stays in the raw source and supplies no date to the agenda.

### Custom TODO keyword sequences

```org
#+TODO: TODO NEXT WAITING | DONE CANCELLED
** CANCELLED Some task
** WAITING Blocked task
```

- `#+TODO:` keyword definitions are ignored.
- In the example, Mediant recognises `WAITING` as a status and keeps `CANCELLED` in the title. To configure Emacs Org with the same statuses, use `#+TODO: NEXT TODO WAITING SOMEDAY | DONE`.
- State transition logging, timestamps on state changes, and workflow logic are not supported.

### Tag inheritance

```org
* Project :work:
** Task one
```

- `Task one` does **not** inherit the `:work:` tag from its parent. Only tags explicitly on the heading line are parsed. This is a deliberate simplification — see *Deliberate simplifications* above.

### Column view / custom agenda commands

- Not applicable — this is a standalone viewer, not an Emacs extension.

### Babel / tangling

- Not applicable.

### Archiving (`ARCHIVE` tag, archive files)

- The `ARCHIVE` tag is parsed like any other tag but has no special behavior.
- Archive files (`.org_archive`) are not loaded.

### Effort estimates

```org
:Effort: 1:30
```

- Part of property drawers, which are ignored.

### Habits

```org
:STYLE: habit
```

- Not supported. The property drawer is ignored.
