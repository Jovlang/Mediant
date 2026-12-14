# SOMEDAY

## Calendar interoperability

- [ ] ICS import/export
- [ ] Subscribe to ICS URLs
- [ ] Serve ICS endpoint

## Agenda and editing

- [ ] Time-grid view
- [ ] Event locations

## Notifications

- [x] Schedule [Web Push reminders](README.md#web-push-reminders) from Org files independently of browser filters, navigation and running tabs.
- [ ] Verify end-to-end delivery through live push providers on desktop and a suspended iOS Home Screen app.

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
