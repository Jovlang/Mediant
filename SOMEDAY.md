# SOMEDAY

## Calendar interoperability

- [ ] ICS import/export
- [ ] Subscribe to ICS URLs
- [ ] Serve ICS endpoint

## Agenda and editing

- [ ] Time-grid view
- [ ] Event locations

## Notifications

Use server-scheduled Web Push for both desktop and mobile in server mode. Static mode only has browser-local Org content. Its timers depend on the page getting runtime.

- [ ] Derive reminders from the authoritative Org files using the shared parser and bounded agenda expansion. Schedule one hour before each timed occurrence, including across midnight. Respect moves, skips, series cutoffs and closed states.
- [ ] Rebuild the schedule on startup and source changes, even without connected browsers. Define the server time zone for local Org dates. Test edits, deletions, restarts and duplicate prevention for multiple timestamps and recurring slots.
- [ ] Register a service worker for push delivery. Request permission on user action over HTTPS. Test on desktop and with a suspended iOS 16.4+ Home Screen app.
- [ ] Store per-device subscriptions and persistent VAPID keys outside Org files. Protect subscription management through the existing access layer. Send to each subscription endpoint, remove expired subscriptions and expire stale reminders.
- [ ] Verify that changing filters, navigating away from today or closing the page leaves delivery intact. Avoid duplicate browser timers on subscribed devices. Document network and server availability requirements.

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
