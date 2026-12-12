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

Render Org's `<DATE …>--<DATE …>` timestamps across every covered day. The parser records both endpoints and the edit panel can change them independently. The agenda uses the opening timestamp. See [the syntax reference](ORG-SYNTAX.md#timestamp-ranges-spanning-days).

### Data model

- [x] Extend `OrgTimestamp` with `endDate: string | null` (parallel to `endTime`); single-day timestamps keep `endDate: null`
- [x] Leave the entire range as raw source if `endDate < date`

### Parser

- [x] Recognize `<DATE …>--<DATE …>` as one source object and emit a single `OrgTimestamp` with `endDate` set
- [x] Carry the repeater from the opening endpoint
- [x] Reject the entire range if the closing endpoint has a repeater, even if it matches the opening repeater

### Agenda generation

- [ ] Treat a multi-day occurrence as one entry that occupies every day in `[date, endDate]` clamped to the visible window
- [ ] Carry `dayIndex` / `dayCount` onto each generated `AgendaItem` so the renderer can tag continuation days

### Render

- [ ] All-day multi-day spans render on each day in the all-day band, title shown on every day
- [ ] Timed multi-day spans show start time on the first day and end time on the last day; middle days show title only
- [ ] Small `n/N` badge on continuation days (e.g. `2/5`)

### Exceptions

- [ ] `cancelled` suppresses the whole span on that base occurrence
- [ ] `shift ±N{m,h,d}` shifts both endpoints by the same delta; duration preserved
- [ ] `reschedule YYYY-MM-DD [HH:MM[-HH:MM]]` moves the start; preserve span length; explicit times apply to the first day only
- [ ] `EXCEPTION-NOTE` renders once on the first day of the span

### Source edit / edit panel

- [x] Show **Range end** for existing ranges and edit either endpoint in place while preserving the other
- [ ] Allow adding an end date to a single timestamp to create a range
- [ ] Convert a range to a single timestamp when the end date is cleared
- [x] DONE-toggle advances both endpoints together using the existing repeater semantics

### Tests

- [x] Parser: timed and untimed ranges, opening repeater, and rejection of reversed dates
- [ ] Parser: reject closing repeaters with no opening repeater, a matching repeater, or a different repeater
- [ ] Recurrence: weekly multi-day event expands one occurrence per spanned day across the visible window
- [ ] Exceptions: shift / reschedule / cancel applied to a multi-day occurrence preserve span semantics
- [ ] Render: continuation-day badge, time only on first and last days
- [x] Source edit: round-trip edits to existing ranges and preserve surrounding text
- [ ] Source edit: verify that DONE advances both endpoints of a repeating range

### Open questions

- [ ] Should overdue / upcoming-deadline use the start date, end date, or both?
- [ ] Multi-day SCHEDULED vs DEADLINE: does either need different display treatment?
- [ ] Optional Elisp integration: any extra work beyond what plain Org agenda already does for `--` ranges?
