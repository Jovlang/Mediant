# SOMEDAY

## Calendar interoperability

- [ ] ICS import/export
- [ ] Subscribe to ICS URLs
- [ ] Serve ICS endpoint

## Agenda and editing

- [ ] Time-grid view
- [ ] Event locations

## Notifications

- [ ] Select today’s reminders independently of the visible date range and agenda filters. Test that navigating away from today or changing filters preserves scheduled reminders.
- [ ] Share reminder eligibility rules between browser notifications and any future Web Push implementation.

## Recurring items

- [x] Stop a series from the selected occurrence onward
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
- [ ] Support a documented subset of diary expressions without arbitrary Elisp evaluation

## Emacs integration

- [ ] Interactive commands for cancelling, rescheduling and annotating individual recurring occurrences directly from Org agenda
- [ ] Interactive controls for recurring series end dates

See [ORG-SYNTAX.md](ORG-SYNTAX.md) for current compatibility and [ORG-IMPLEMENTATION.md](ORG-IMPLEMENTATION.md) for architectural decisions.
