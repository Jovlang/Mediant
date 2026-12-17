# SOMEDAY

## Calendar interoperability

- [ ] ICS import/export
  - [ ] When the start date [doesn't match the rule](ORG-SYNTAX.md#advanced-event-recurrence), export the first matching base occurrence as `DTSTART`. Compute it from the original interval anchor and verify that subsequent slots stay aligned. For example, starting Tuesday 2027-01-05 with `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO` gives January 18 and February 1. January 11 falls in an off week.
- [ ] Subscribe to ICS URLs
- [ ] Serve ICS endpoint

## Agenda and editing

- [ ] Time-grid view
- [ ] Event locations

## Notifications

- [x] Schedule [Web Push reminders](README.md#web-push-reminders) from Org files independently of browser filters, navigation and running tabs.
- [x] Verify end-to-end delivery through live push providers on desktop and a suspended iOS Home Screen app.

## Recurring items

- [x] Support RRULE completion for tasks with a single planning date
- [ ] Edit this and future occurrences by splitting the series
- [ ] Define how future exceptions are handled when splitting a series

Preserve earlier occurrences, unrelated timestamps and surrounding source content.

## Multi-day timestamps

- [ ] Create a range by adding an end date to an existing timestamp
- [ ] Convert a range back to a single timestamp
- [ ] Complete exception semantics for multi-day occurrences, including shifts across midnight, duration preservation and occurrence notes
- [ ] Clarify deadline and overdue semantics for date ranges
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
- [x] Consider an optional `:WAITING_FOR:` property for WAITING items, including filtering or grouping by whom the user is waiting for.

Keep these properties independent of TODO state, tags, scheduling and deadlines. Do not require estimates or contact information during capture. Preserve unknown or unsupported property values and Org round-trip compatibility. Unestimated tasks should remain valid and visible by default.

The goal is situational relevance, not productivity measurement: no points, streaks, mandatory estimation or additional review rituals.

## Emacs integration

- [x] Interactive commands for cancelling, rescheduling and annotating individual recurring occurrences directly from Org agenda
- [x] Interactive controls for recurring series end dates

See [ORG-SYNTAX.md](ORG-SYNTAX.md) for current compatibility and [ORG-IMPLEMENTATION.md](ORG-IMPLEMENTATION.md) for architectural decisions.
