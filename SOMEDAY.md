# SOMEDAY

Reviewed on 2026-12-17. Checked items are complete. Unchecked items describe remaining work or ideas under consideration.

## Calendar interoperability

- [ ] ICS import/export
  - [ ] When the start date [doesn't match the rule](ORG-SYNTAX.md#advanced-event-recurrence), export the first matching base occurrence as `DTSTART`. Compute it from the original interval anchor and verify that subsequent slots stay aligned. For example, starting Tuesday 2027-01-05 with `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO` gives January 18 and February 1. January 11 falls in an off week.
- [ ] Subscribe to ICS URLs
- [ ] Serve ICS endpoint

## Agenda and editing

- [ ] Warn or block a move if the destination’s TODO keywords would hide a subtree. For example, moving `** BESØK COMMENT museum` into a file with `#+TODO: BESØK | FERDIG` turns `COMMENT` into a comment marker and hides its children, including `*** TODO Bestill billetter`.

- [ ] Time-grid view
- [ ] Event locations

## Notifications

- [ ] Keep reminder IDs stable when tasks in one file share a scheduled time. Completing Ring can give Tog the ID previously assigned to Ring. Check whether a stored Web Push receipt can suppress Tog’s reminder in an end-to-end test.

- [x] Schedule [Web Push reminders](README.md#web-push-notifications) from Org files independently of browser filters, navigation and running tabs.
- [x] Verify end-to-end delivery through live push providers on desktop and a suspended iOS Home Screen app.

## Recurring items

- [x] Support RRULE completion for tasks with a single planning date
- [ ] Edit this and future occurrences by splitting the series
- [ ] Define how future exceptions are handled when splitting a series

Preserve earlier occurrences, unrelated timestamps and surrounding source content.

## Multi-day timestamps

- [x] Display [existing ranges](ORG-SYNTAX.md#timestamp-ranges-spanning-days) through the closing date, edit either endpoint and send one reminder per range.
- [x] Show open tasks with only non-repeating plain dates as overdue once the last date or range has ended.
- [ ] Create a range by adding an end date to an existing timestamp
- [ ] Convert a range back to a single timestamp
- [ ] Complete exception semantics for multi-day occurrences, including shifts across midnight, duration preservation and occurrence notes
- [ ] Define which endpoint determines due and overdue dates for `DEADLINE` and `SCHEDULED` ranges
- [ ] Verify compatibility with the optional Emacs agenda integration

## Org compatibility

- [ ] Deadline warning cookies
- [ ] Scheduled delay cookies
- [ ] Habit-style repeaters and habit history

Diary sexp evaluation is deliberately outside scope, not a deferred compatibility task. See [Calendar semantics, not calendar programs](PHILOSOPHY.md#10-calendar-semantics-not-calendar-programs).

## Optional GTD metadata

Inspired by Everdo's native GTD model and context-aware action filtering.

- [ ] Support Org's standard `:EFFORT:` property for estimated task duration and filtering by available time.
- [ ] Consider an optional `:ENERGY:` property (low, medium, high) for filtering actions by required energy.
- [x] Support optional `:WAITING_FOR:` names on WAITING tasks, with [quick capture, filtering and grouping by name](README.md#quick-capture).

Preserve names across status changes and use them only while the task is WAITING. Keep effort and energy independent of task status, tags, scheduling and deadlines. Do not require estimates or contact information during capture. Preserve unknown or unsupported property values and Org round-trip compatibility. Unestimated tasks should remain valid and visible by default.

The goal is situational relevance, not productivity measurement: no points, streaks, mandatory estimation or additional review rituals.

## Emacs integration

- [x] Interactive commands for cancelling, rescheduling and annotating individual recurring occurrences directly from Org agenda
- [x] Interactive controls for recurring series end dates

See [ORG-SYNTAX.md](ORG-SYNTAX.md) for current compatibility and [ORG-IMPLEMENTATION.md](ORG-IMPLEMENTATION.md) for architectural decisions.
