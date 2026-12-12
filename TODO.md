# TODO

## General
- [ ] ICS import/export
- [ ] Subscribe to ICS URLs
- [ ] Serve ICS endpoint
- [ ] Time-grid view
- [ ] Event locations

## This and future operations

Support deleting or editing a repeating item from the selected occurrence onward, while keeping earlier occurrences intact. The current stop-after control sets an exclusive cutoff. This work would add an explicit forward delete and a successor series for forward edits.

### Implementation

- [ ] Persistence helper: add `splitSeries(source, entry, baseDate, { mode: "truncate" | "fork"; patch? })`
- [ ] Edit panel: add a "This and future" section with Delete + Change actions
- [ ] Tests: truncation boundary, fork behavior, exception handling after split, parser round-trip

### Edge cases to lock down

- [ ] Decide semantics when splitting at the very first occurrence
- [ ] Decide whether future exceptions are dropped or migrated when a series is split

## Multi-day timestamps (`--`)

The calendar shows each day of an Org `<DATE …>--<DATE …>` range, including both endpoints. Each row opens the same source timestamp. Only the opening time can trigger a reminder. See [the syntax reference](ORG-SYNTAX.md#timestamp-ranges-spanning-days).

### Data model

- [x] Extend `OrgTimestamp` with `endDate: string | null` (parallel to `endTime`); single-day timestamps keep `endDate: null`
- [x] Leave the entire range as raw source if `endDate < date`

### Parser

- [x] Recognize `<DATE …>--<DATE …>` as one source object and emit a single `OrgTimestamp` with `endDate` set
- [x] Carry the repeater from the opening endpoint
- [x] Reject the entire range if the closing endpoint has a repeater, even if it matches the opening repeater

### Agenda generation

- [x] Treat a multi-day occurrence as one entry that occupies every day in `[date, endDate]` clamped to the visible window
- [x] Carry `range.day` and `range.total` onto each generated `AgendaItem` so the renderer can tag continuation days

### Render

- [x] All-day multi-day spans render on each day in the all-day band, title shown on every day
- [x] Timed multi-day spans show start time on the first day and end time on the last day; middle days show no time
- [x] Show the position on every day, including clipped views (e.g. `(2/5)`)

### Exceptions

- [x] Mark every day of a cancelled occurrence as skipped
- [ ] Decide whether cancelled ranges should always be hidden or follow **Hide completed & skipped** as they do now
- [ ] `shift ±N{m,h,d}` should shift both endpoints equally. The closing clock time currently stays fixed.
- [x] `reschedule YYYY-MM-DD [HH:MM[-HH:MM]]` moves the start; preserve span length; explicit times apply to the first day only
- [ ] `EXCEPTION-NOTE` should appear only on the first day. Each row currently inherits the note.

### Source edit / edit panel

- [x] Show **Range end** for existing ranges and edit either endpoint in place while preserving the other
- [ ] Allow adding an end date to a single timestamp to create a range
- [ ] Convert a range to a single timestamp when the end date is cleared
- [x] DONE-toggle advances both endpoints together using the existing repeater semantics

### Tests

- [x] Parser: timed and untimed ranges, opening repeater, and rejection of reversed dates
- [ ] Parser: reject closing repeaters with no opening repeater, a matching repeater, or a different repeater
- [x] Agenda coverage for inclusive endpoints and day numbers in clipped views
- [x] Rescheduled weekly range retains its base slot and closing time across a daylight saving change
- [ ] Recurrence: weekly multi-day event expands one occurrence per spanned day across the visible window
- [ ] Exceptions: shift and cancel applied to a multi-day occurrence preserve span semantics
- [x] Browser coverage for the continuation position, closing time and editing from a middle day
- [ ] Verify the opening time appears only on the first day and middle days show neither time
- [x] Source edit: round-trip edits to existing ranges and preserve surrounding text
- [ ] Source edit: verify that DONE advances both endpoints of a repeating range

### Open questions

- [ ] Should overdue and upcoming deadlines keep using the opening date, use the closing date, or consider both?
- [ ] Multi-day SCHEDULED vs DEADLINE: does either need different display treatment?
- [ ] Optional Elisp integration: any extra work beyond what plain Org agenda already does for `--` ranges?
