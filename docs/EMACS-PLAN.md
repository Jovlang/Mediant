# A complete Mediant in Emacs

**Proposed implementation plan.** The 7- and 30-day views, source browser and basic task edits are available. The remaining milestones are proposed. Command names, bindings and module boundaries below are proposals.

The goal is to let someone use Mediant entirely from Emacs, switch to the web app on the same saved files and find the same commitments, dates and project decisions. Emacs must work offline without Node, a running server or a browser. Ordinary use should require no knowledge of property drawers, recurrence keys or Org syntax.

## Current package

- [mediant.el](../elisp/mediant.el) implements the [first source navigation step](../README.md#preview-the-standalone-emacs-agenda). ERT and Vitest read the same [source locations](../test/source-locations.json). The view combines multiple files into 7 or 30 local calendar days with overdue plans, upcoming deadlines and basic task lists. Search, filters, section folds and display controls operate on the combined agenda. The view shows today’s releases and availability-aware countdowns. Descriptions and checklists expand independently per appearance. Checkbox rows jump to source. Both suites also check [list placement and inherited availability](../test/agenda-lists.json). The week expands recurring events and outstanding plans with exceptions. A visible view refreshes on minute changes and live buffer edits. File selection and disk refresh still use `g`.
- [mediant-edit.el](../elisp/mediant-edit.el) handles task completion, explicit status changes, individual checkboxes and saving edited buffers. Each operation validates the source and groups changes for normal Emacs undo. The full field editor remains open.
- [mediant-menu.el](../elisp/mediant-menu.el) opens a plain Org capture from the agenda. The shared Transient menu edits the current entry during capture or in a regular Org buffer, including project designation, availability, recurrence and filing.
- [mediant-org-agenda.el](../elisp/mediant-org-agenda.el) extends the standard Org agenda. It supplies property commands, RRULE handling, occurrence changes and notes, series cutoffs and anniversary counts. Its optional global mode advises Org collection and completion and uses the agenda finalization hook. Org still controls ordinary planning repeaters in that view.
- [mediant-capture-templates.el](../elisp/mediant-capture-templates.el) provides eight optional capture templates. Keep their keys and existing configuration working.
- The [ERT suites](../elisp/) and [shared recurrence cases](../test/rrule.json) provide a starting point. The [web workflow](../README.md#daily-workflow) defines the intended behavior. Track intentional differences explicitly.

## What using it should feel like

Open `M-x mediant`. One buffer shows overdue work, upcoming deadlines, today, the next six days and foldable task lists. Move to an item, inspect its description, complete it, edit just this occurrence or jump to its original text. Return to the same place with filters and folds intact.

| Proposed local keys | Operation |
| --- | --- |
| `1` through `5` | Agenda, Projects, Areas, Inbox, Documents |
| `w`, `e`, `RET` | Write, edit the selected item, visit its source |
| `TAB`, `d` | Fold or unfold at point, toggle the task or checkbox at point |
| `n`, `p` | Next line, previous line |
| `t`, `N`, `P`, `m` | Today, next period, previous period, switch between 7 and 30 days |
| `/`, `f`, `x` | Search, choose filters, clear filters |
| `g`, `?`, `q` | Refresh, show contextual help, leave the view |

Use a read-only mode derived from `special-mode`, buffer-local maps, buttons, named faces and text properties. Keep ordinary Org keys in source buffers. Offer every operation by named command, including less frequent ones such as moving a subtree. Use completion for destinations, names and tags. Make urgency, selection and skipped states legible on a monochrome terminal. Provide English, Norwegian, Italian and German labels, date input and help.

## Architecture and boundaries

Build a dedicated view over Org buffers. Standard Org agenda lines can lose the distinction between identical timestamps and include future repetitions of a still-open plan. The new view needs precise source locations and its own placement rules. Keep the existing integration independently loadable. The [Elisp backend experiment](../ELISP-BACKEND.md) concerns the web server and can remain on hold.

| Proposed Elisp modules | Responsibility |
| --- | --- |
| `mediant-source`, `mediant-org` | Select sources, widen temporarily, walk Org structure and return immutable snapshots of headings, ancestry, properties, local and inherited tags, planning, inline dates, ranges, descriptions and checklist spans. Preserve custom keywords and opaque content. |
| `mediant-recurrence` | Extract reusable pure calendar and property functions from the current package behind its existing public API. Use local civil dates and bounded expansion. |
| `mediant-agenda`, `mediant-projects`, `mediant-areas` | Derive occurrences, availability, effective states, review, membership, ordered sections and counts from complete outlines. Apply presentation filters after deriving relationships. |
| `mediant`, `mediant-view` and view modules | Render the projections. Own navigation, point, folds, filters and display preferences. Never recover identity from visible text. |
| `mediant-edit`, `mediant-write` | Validate edit targets, change source spans, group undo, manage capture and recovery. Reproject changed sources after a successful edit. |
| `mediant-reminders` | Select deliveries from the same occurrence and availability data, independently of view state. |

A source reference includes the file or live buffer, modification tick, heading position, timestamp kind and span, range endpoint and unshifted base slot when relevant. Keep markers for live navigation. A separate appearance key distinguishes copies in different lists. Reparse and verify after edits. If two candidates remain, ask the user to reselect. Never edit the first title match. Compare Emacs character positions and TypeScript UTF-16 offsets through a common fixture convention.

Treat modified buffers as authoritative. Default to normal Emacs save and undo. Indicate unsaved files and offer a command to save touched buffers. The web app sees changes after save. Check disk changes before writing, refresh clean buffers and offer compare, reload or save a copy for conflicts. Preserve coding, line endings and unrelated text. No persistent index or new Org IDs are required.

## Delivery sequence

Each milestone should ship a usable increment with ERT coverage and a short manual walkthrough. Complete the source identity checks before enabling writes.

### 1. Establish the contract and open a read-only agenda

- Add shared cases under `test/` with fixed local time, source text, expected sections and source targets. Run them in Vitest and batch ERT. Start with two identical timestamps after Unicode text, a scheduled date and deadline together, and an inherited Earliest.
- Support a live Org buffer, a named file with sibling inbox and a directory of top-level regular Org files. Allow an explicit file list for an existing Org setup. Deduplicate sources and configure the capture destination. Include unsaved changes without creating missing files on read.
- Implement the initial seven-day view, deadlines, basic lists, refresh and jump to source. Reuse the existing exception reader. Keep reading inert, including diary expressions and source blocks.

**Exit check.** Open a temporary directory with two files. Visit each of two identical timestamps on one heading and land on the correct occurrence in each case. Unsaved edits appear after refresh. Opening and quitting leave files, narrowing and global Org settings unchanged.

### 2. Complete the daily agenda

- Add 30-day navigation, the separate 30-day deadline horizon, overdue rules, deadline placement, day ordering, ranges, time grid, empty-day visibility, description folds, tags, priorities, checklists and project links.
- Cover all six task states and source aliases. Include Tasks, Later, Waiting with filtered count and optional name grouping, Someday/Maybe with tag grouping, Done and Cancelled. Combine title, project, tag, priority and status filters. Restore folds after search.
- Derive effective Earliest from the latest local or enclosing project value. Release at the local minute or midnight. Keep today's Earliest group separate from events and plans. Preserve deadline order, mute deferred countdowns and show availability until release. Keep ordinary urgency for conflicts.
- Expand events only inside the requested window, including moves into it. Show outstanding task plans and preceding skips. Cover scoped rules, notes, anniversary counts, cancellations and exclusive base-slot cutoffs.
- Refresh at minute boundaries, midnight, return from sleep and source changes. Cache per buffer tick and invalidate dependent views. Remove timers and hooks when the last view closes.

**Exit check.** Freeze time on 27 December 2026. A package due 6 January with inherited availability 2 January at 07:00 shows a neutral 10d. At 06:59 on 2 January it appears in Later and today's Earliest. At 07:00 it leaves Later, keeps today's row and shows normal 4d urgency. A deadline at 06:59 keeps its warning throughout. No source changes occur.

### 3. Write, edit and complete safely

- Build a shared editor with a one-line capture path, live shorthand preview, optional fields, date and time input, repetition, location and checklist editing. Support all documented markers, including named waits and Earliest. Start with a plain heading in `inbox.org`. Enter submits and keeps the chosen parent for repeated capture. Preserve incomplete forms as recoverable, source-scoped drafts with explicit restore, submit and discard.
- Edit title, description, local tags, priority, state, dates and range endpoints in place. Keep embedded dates, drawers, lists and unknown text. Separate setting a status from completing an action. Completion advances repeating plans once, retains event dates and resets applicable checklists and counters. Test with the legacy minor mode both enabled and disabled.
- Offer occurrence commands for skip, restore, move, note and stop after. Keep the original base slot and scope edits to the chosen series. Apply single-buffer edits as one undoable change.

**Exit check.** Change the second of two identical dates, undo to the original text, then complete a recurring task with a separate repeating event. Verify one advancement and unchanged event text. Recover an invalid draft after restart without silently submitting it.

### 4. Organise the Inbox and review projects

- Show eligible Inbox roots with descendants. Support clarification in place and filing to a file, project or Inbox. Making a project preserves the chosen status, including no status.
- Add project outcomes, nested projects, direct actions, notes, upcoming events, history, weekly review, suspension, completion and reopening. Derive Next for parallel and sequential projects without rewriting statuses. Keep waits and possibilities distinct. Show a shared Earliest and Scheduled day once.
- Validate both ends of a move, reject cycles, preserve the entire subtree and adjust heading levels structurally. Use coordinated change groups for live buffers. For cross-file saves, keep a private recovery record until both files are confirmed saved. Detect stale destinations and recover interrupted saves without silently overwriting either file.

**Exit check.** Convert an Inbox note with children into a statusless project. Capture two actions under it, defer the first in sequential mode, release it, complete it and verify the second becomes Next. Simulate a failed second save and recover without loss or duplication.

### 5. Connect Areas and Documents

- Build Areas from local declarations and effective tags across files. Include empty areas, conflicting definitions, projects, actions and notes. Reuse project rows and editing commands.
- Offer a foldable document outline across sources, section search, contextual expansion, source visits, safe links, editing and adjacent sibling reordering. Keep hidden and commented siblings as boundaries. Use native Org buffers for unrestricted editing.

**Exit check.** Follow one action from an Area to its project, agenda appearance and source. Edit it once and verify all views agree. Clear a document search and recover the previous folds. Reorder a subtree without losing its children.

### 6. Deliver reminders and prepare a release

- Support default and custom fixed and relative reminders, including inherited availability, moved occurrences, date-only defaults and exclusions. Recompute on edits, wake and day changes. Deduplicate deliveries across refreshes and restarts. Provide desktop notification and terminal fallback with a jump to source.
- Document the runtime boundary. Local timers need a running Emacs or daemon. Existing server Web Push remains available for phone delivery when Emacs is closed. Make delivery choices explicit to avoid duplicate alerts.
- Package autoloads, customization, installation, upgrade and coexistence instructions. Test supported Emacs and Org versions, terminal and graphical sessions, four locales, large multi-file outlines and concurrent web edits. Measure cold open and single-file refresh before choosing further caching.

**Exit check.** Run a full workday scenario offline, save and reopen in Mediant Web, then edit in the browser and refresh Emacs. Compare resulting sources, view membership, reminder times and occurrence targets. Document every remaining difference before calling the package complete.

## Verification and first pull request

Keep the [existing Emacs test command](../README.md#development) green throughout. Add an ERT suite for each new module to the batch runner and byte-compile the package in a clean environment. Use fixed expected results as the authority for shared cases. Compare normalized view data and exact source changes, including BOM, CRLF, non-BMP characters, daylight-saving boundaries and month ends. Test stale markers, read-only buffers and conflicting disk edits before releasing any write command.

The first increment covers the shared source-location fixtures, both test readers and a read-only command that jumps from a dated row to its exact source. Use the two-identical-timestamps case from the [backend experiment](../ELISP-BACKEND.md#start-with-the-hardest-case). This gives the rest of the work a verifiable foundation before adding the full interface.
