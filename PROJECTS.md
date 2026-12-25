# Projects in Mediant

Phases 1–6 complete

[Outcomes outlive their actions](PHILOSOPHY.md#13-outcomes-outlive-their-actions) is the central invariant. Completing the last action brings the outcome back for review. Only the user can decide that the project is done.

## Can I see which projects need my attention?

Use Everdo as the primary reference for project semantics, information density and workflow. Preserve Mediant's existing visual language and document-first architecture.

A project should be as easy to create, inspect, organise and review as it is in Everdo. Its underlying representation should remain an ordinary, independently editable Org subtree.

The user should never have to navigate the document hierarchy to perform routine project management.

## Decisions and scope

- A project is a task representing an outcome. A local `:PROJECT: t` property distinguishes it from an action. It has its own status, scheduled start, deadline, waiting information and completion control.
- Outline ancestry determines membership. A project can live anywhere in any loaded file. Moving a subtree changes membership. No identifiers or backlinks need maintaining.
- Explicit `NEXT` and `TODO` are the default. Each project can opt into sequential or parallel availability. [Everdo's projects](https://everdo.net/docs/features/projects/) provide the reference for combining action lists across projects.
- Plan and review in Projects. Work from the existing flat Agenda. Read the complete source context in Documents.

Phase 6 extends the original explicit workflow with opt-in availability rules.

## A worked example

```org
* TODO Kitchen ready for use
SCHEDULED: <2027-01-11 Mon> DEADLINE: <2027-03-01 Mon>
:PROPERTIES:
:PROJECT: t
:END:
The new layout must leave room for the dining table.

** Measurements
*** NEXT Measure the alcove
*** TODO Choose cabinets
** WAITING Receive estimate
:PROPERTIES:
:WAITING_FOR: Ada
:END:
** TODO Wiring inspected
:PROPERTIES:
:PROJECT: t
:END:
*** NEXT Book electrician
** Reference
Supplier visit <2027-01-19 Tue 14:00>
```

On 12 January the kitchen has three direct actions, including the two under Measurements. Wiring is a subproject with one action of its own. The supplier visit is an event with kitchen context. The kitchen start and deadline belong to the outcome. Neither date is copied to the actions.

After measuring, the kitchen still has a decision to make about cabinets. Show **No next action** alongside the wait for Ada. Booking the electrician affects Wiring alone. Once its last action closes, show **Review outcome** for Wiring. Marking Wiring done leaves the kitchen open.

## Source and lifecycle

Write new projects as `TODO` with a local property in a closed PROPERTIES drawer immediately after planning. Reuse the six task states. `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE` are equivalent. Preserve the keyword when the state is unchanged and use `SOMEDAY/MAYBE` when assigning **Someday/Maybe**. Keep project designation independent of status, dates and location.

| Source on the project | Projects view | Behaviour |
|---|---|---|
| `TODO` | Active | Default for new projects |
| `NEXT` | Active | Preserve the keyword. The outcome does not count as its own next action |
| `WAITING` | Waiting for | Show the existing waiting-for name and include the outcome once in Waiting for |
| `SOMEDAY/MAYBE`, `SOMEDAY` or `MAYBE` | Someday/Maybe | Include the outcome under the usual Someday/Maybe list rules |
| `DONE` | Completed | Close the outcome explicitly |
| `CANCELLED` | Cancelled | Retain the outline and allow reopening |
| No keyword | Active | Accept a property-only heading. Offer a status without rewriting on read |
| File-defined keyword | Separate status label | Preserve the keyword and show the project for manual review. Infer no custom workflow |

A future outstanding SCHEDULED date defers an active project until that local calendar day. Show **Starts [date]** and group it under Upcoming. When several outstanding starts exist on a heading, use the earliest effective local date. A deadline alone never defers availability. A past start follows the existing overdue rules. Waiting for, Someday/Maybe and closed states take precedence over Upcoming. Use the current day even when viewing a different agenda range.

- Completing or reopening the outcome uses existing task completion semantics, including advancing a repeating plan and reopening as TODO. A direct status edit changes only the keyword. Never reset children for a new cycle.
- Show the number of outstanding actions and open subprojects before closing an outcome with remaining work. Allow the user to proceed. Preserve every descendant's keyword, date and text. Reopening restores eligibility from the current outline.
- Removing the designation leaves an ordinary heading with its existing status, dates, drawer content and children. Descendants acquire the next enclosing project, if any. Removing the final qualifying field from a plain Inbox root restores Inbox eligibility.
- A project date uses the same calendar, deadline overview, overdue, recurrence, exception and reminder rules as an ordinary heading with that source status. A property-only heading retains ordinary statusless date behaviour. Never manufacture a date or a task keyword during parsing.

## Membership and visibility

Build the project index from all visible parsed entries before filtering, date expansion or pagination. Walk each file in source order. Pop project ancestors whose level is greater than or equal to the current level. Record the nearest remaining project as owner, then push the current heading if it is a project. Reset at file boundaries. This handles skipped levels, intervening notes and duplicate titles.

- Each project appears once in the overview. Show its parent path for context. In detail link to immediate subprojects separately. Count a child's actions only in that child. An ordinary task can itself have task descendants. Each counts independently.
- Keep notes, checklists and statusless events accessible as supporting material. Only non-project headings with recognised task keywords count as actions. A checkbox never supplies a next action.
- Apart from Waiting for items, an action is available for ordinary undated lists only when all enclosing projects are active and started. Apply existing list rules after that check. Keep suspended work visible inside Projects and Documents. Show the enclosing reason on affected subprojects and omit them from active review. Treat unknown custom states conservatively by leaving descendant availability unchanged.
- Keep project outcomes out of the general Tasks groups, including NEXT and TODO. Preserve the dedicated Waiting for and Someday/Maybe appearances described above for eligible outcomes. Show every WAITING heading once in Waiting for, even under a suspended project. Keep the ancestor check for Someday/Maybe.
- Continue projecting each descendant's calendar events, planning dates, overdue items, deadlines and reminders independently, even under a closed project. Show project context so users can resolve remaining commitments. Never silence a reminder through an agenda filter.
- Exclude a designated level-one project in inbox.org from Inbox and its count. Preserve the complete subtree of an otherwise eligible Inbox root, including any nested project.
- Tags, priority and waiting names follow existing rules. Only tags already inherited through Org flow down the outline.

## What the action count means

Show the number of open actions beside each project, including zero. Count NEXT, TODO and WAITING headings owned by that project, including scheduled work. Count **Someday/Maybe** actions separately. Exclude actions and subprojects with that status from the completion warning. After a transition to DONE, offer to move selected ideas with their subtrees to the same document’s root. Leave all others in place. Count each heading once regardless of calendar occurrences. Exclude the outcome itself, subprojects, their actions, checkboxes and closed work. Use the same count wherever the project appears. Keep the number of available next actions separate.

Two projects with **0 actions** illustrate why the review reason matters.

```org
* WAITING Foretak
:PROPERTIES:
:PROJECT: t
:WAITING_FOR: Brønnøysundregisteret
:END:

* TODO Partitura
:PROPERTIES:
:PROJECT: t
:END:
** DONE Audio-synced page turns
```

- **Foretak** appears under Waiting for in Projects and alongside ordinary waits in Agenda. Show Brønnøysundregisteret and support the same name-based capture and grouping as any other wait. Adding a start or deadline gives the outcome its own dated appearance. Zero actions alone gives no reason to flag this wait.
- **Partitura** remains active. Show **Review outcome** in the collapsed row and include it in **Needs attention**. Expanding the row reveals a Done section with the completed action, even when Agenda hides completed items. Offer **Add action** and **Complete project** here. Opening the row changes nothing in the document.

### Elapsed waiting time

The example records who owes a response. It contains no evidence of when the wait began. Leave the duration blank in that case. Never infer it from a scheduled date, deadline, file modification time or first browser visit.

Consider an optional local `:WAITING_SINCE: YYYY-MM-DD` for both actions and projects in a separate persistence decision. With a known start yesterday, show one day using local calendar days. Before enabling writes, specify how entering, leaving and re-entering the Waiting for state affects the date, including changes made in Emacs. Phase 1 introduces only PROJECT.

## Weekly review

Compute review information from the complete index using local today. Search, agenda filters, hidden completed items and the length of the visible calendar must never change the diagnosis. Use outstanding planning dates after moves and skips. Reuse bounded recurrence helpers. A future deadline or an event in the text does not by itself postpone a next action.

For each active, started project with active ancestors, classify its own open actions. Separate WAITING, Someday/Maybe and future-scheduled NEXT/TODO first. Then count available NEXT and remaining TODO. Keep the counts and earliest future start available even when a different summary wins.

| First matching condition | Summary | Needs attention |
|---|---|---|
| At least one available NEXT | Number of next actions | No |
| Sequential first step waiting or scheduled | Wait or start of that step | No |
| At least one remaining TODO | No next action | Yes |
| Outstanding waits | Waiting for, with names where available | No |
| Future starts | Earliest start | No |
| Open committed subprojects | In progress through subprojects | No, review each child separately |
| Only possible work remains | No next action | Yes |
| No recorded actions or subprojects | No actions | Yes |
| All recorded work closed or cancelled | Review outcome | Yes |

Treat active, upcoming and waiting subprojects as committed. Treat **Someday/Maybe** subprojects as ideas. If only a subproject with a custom keyword remains, show **No next action** on the parent and leave the child for manual review. Surface children needing attention in their own rows even when the parent has a NEXT. Keep Waiting for and Upcoming groups directly accessible for review. No automatic completion, review timestamps, progress percentages or persisted review flags.

## Interaction design

1. **Find projects.** Add Projects between Inbox and Documents. Retain shortcuts 1–3 and assign 4 to Projects. Use shared navigation, keyboard focus, mobile layout and translated labels. Show Active first, followed by Upcoming, Waiting for, Someday/Maybe, Completed and Cancelled. Show custom states in a separate group. Collapse closed groups initially. Keep filename and outline order within groups.
2. **Review.** Put **Needs attention** and its count above compact rows. Show title, open action count, review reason, relevant dates and waiting name without expansion. Keep several projects open together. Use existing list typography and spacing. Avoid large cards and progress charts. Offer Needs attention and title search, with a clear empty state. Expand a row in place. Show the description, actions grouped by status, subproject links and a link to the heading in Documents. Allow completed work to be revealed. Preserve search, scroll and focus on return.
   - Sort each action group by the earliest effective scheduled start or deadline, with undated actions last and outline order for ties. Keep sequential execution in outline order.
   - List deadlines on directly owned headings without a status under **Deadlines**. Open the selected date for editing without offering completion.
3. **Act.** Use existing completion and edit controls for actions. Keep outcome completion separate and clearly labelled. Open the action editor to change a TODO to NEXT. Reserve the circle for completion and reopening. Updating an action refreshes the summary immediately.
   - Use the chevron to expand a project and the title to edit it. Put **Show in document** and outcome completion in **···**.
   - Show open actions and upcoming events in separate sections. Hide empty sections. Use calendar icons for events and count them separately. Project one-off starts from today and recurring starts in the next 30 days, including today. Preserve the occurrence’s base date and timestamp offset for editing.
4. **Capture.** Offer action, event and subproject under **+ Add**. Events default to today without a task status. New project opens the shared editor with Project enabled and TODO selected. Keep the normal Inbox root destination unless changed. Add action from a project presets its location and offers NEXT or TODO, defaulting to TODO. Keep global Write unchanged. Preserve the selected project for repeated captures from its detail view. Reset to global defaults when leaving that flow.
5. **Clarify.** Enable Project on an existing heading in place. Preserve an existing state, including custom keywords. Offer TODO for a heading without a state and make the proposed change visible. Disable Project to remove only the property. Keep checklist conversion outside this release.
6. **File.** Offer a searchable **Belongs to project** field by name backed by the existing Location picker and move operation. Show parent project names for duplicate titles and source context only when still ambiguous. Keep Location available for precise placement. Selecting a destination for an existing heading still requires **Move**. Exclude self and descendants. Moving to a location outside the project removes membership. Preserve intermediate structure unless the user explicitly moves it.
7. **Work in Agenda.** Show a compact, accessible link to the nearest project on action and event rows, including Waiting for, deadlines and overdue. A project outcome links to its own detail. Keep the title's existing edit behaviour. Defer a separate agenda project filter until the core workflow is tested.

### One editor, independent choices

Switching on Project adapts the shared panel in place. Preserve unsaved values and keep title, description and tags editable. Label the scheduled date **Start** and keep **Deadline** independent. Show the waiting-for field when Waiting for is selected. Derive Upcoming from the start date so a waiting project can also have a start and a deadline. Use a separate execution choice for explicit, parallel or sequential actions. Changing execution must leave dates and lifecycle intact.

## Implementation sequence and acceptance tests

### 1. Read and write the designation

- Add a readonly local boolean to OrgEntry in `src/org/model.ts`. Read PROJECT in `src/org/parser.ts` alongside SHOW-YEARS. Accept trimmed t case-insensitively. Missing, nil, unknown or duplicate values do not activate a project. Preserve ambiguous source and explain conflicts before attempting a toggle.
- Use `propertyEdits` in `src/org/drawer.ts` and the structural edits in `src/org/sourceEdit.ts`. Compose simultaneous changes to planning, status and properties against valid spans. Avoid creating competing drawers when WAITING_FOR and PROJECT are added together.
- Test local scope, commented headings, opaque blocks, legacy drawers, duplicate keys, add/remove round trips, CRLF, unrelated properties, simultaneous edits and idempotence. Confirm ordinary files parse and save as before.

### 2. Derive projects and review information

- Define readonly project, membership and review types in `src/agenda/model.ts`. Add a pure projection in `src/agenda/projects.ts` taking entries and a reference date. Keep source references as filename and one-based line within the current snapshot. Use the unnamed source key where applicable.
- Build ownership and ancestor availability in one forward pass. Aggregate summaries from direct members. Share outstanding-plan logic with `src/agenda/generate.ts`. Avoid rescanning all entries per project.
- Test the worked example, duplicate names across files, skipped levels, empty projects, nested projects, mixed waits and TODOs, all review rows, moved starts, local midnight and a last action that repeats. Assert the projection never modifies source.

### 3. Integrate Agenda, Inbox and Projects

- Wire the index into `src/main.ts` from the same pending source snapshot as the agenda. Rebuild after local edits, moves, external reloads and day rollover. Keep the date collectors and reminder selection independent of project list visibility.
- Update Inbox and undated collection in `src/agenda/generate.ts`. Add `src/ui/projects.ts`, extend `src/ui/navigation.ts` and `src/ui/render.ts`, and add styles and strings in `src/ui/style.css` and `src/i18n.ts`. Reuse date labels and locale support for English, Norwegian, Italian and German.
- Test counts, group ordering, keyboard navigation, accessible controls, inert source text, project links, search and filter independence. Check that suspended children retain calendar and reminder behaviour and that a project deadline appears only where configured.
- Test Foretak and Partitura together. With both collapsed, verify zero actions on both rows and exactly one project needing attention. Reopen the completed action as TODO and verify the count becomes one and the reason becomes **No next action**. Make it NEXT and verify the attention count drops to zero.
- Test the link from **Pakk alt** to **Juleferie**. One activation reveals and focuses the correct expanded project even if a previous search hid it. Returning restores the agenda range, filters, scroll and focus. Exercise duplicate project names in different files.

### 4. Edit, capture and move safely

- Extend the shared form, new-heading writer and `src/ui/drafts.ts` draft data. Older drafts default to ordinary capture. Preserve project intent and destination across recovery. If the destination cannot be verified after a source change, require reselection. Never silently file under another heading at the same line.
- Reuse `src/ui/destinationPicker.ts`, existing structural refiling and per-file queues. Resolve selection against the updated snapshot after a move. Clear stale detail targets on ambiguous external changes. Keep fold and selection state local to the page.
- Test creation, conversion, removal, repeated capture, cancellation, closing with open work, explicit reopening and same-file and cross-file moves. Cover static storage, single-file plus Inbox and directory mode, pending edits, SSE reload, version conflicts and draft recovery. No new endpoint, source format migration or project database is expected.
- Exercise assignment, reassignment, creation of a subproject and editing a waiting project's dates without opening Documents or browsing a file tree. Verify the same edits in the underlying Org subtree.

### 5. Verify and document the first release

Verified the worked example in Chrome at 390 and 1280 pixels using keyboard navigation and a local date of 12 January 2027. Both runs used a temporary CLI directory. The wide run also replaced the Inbox text externally while it was open. Each run preserved unrelated text, including CRLF and trailing spaces. Review produced no source writes.

Emacs 30.2 with Org 9.7.11 read the saved project designations and both kitchen planning dates through `org-entry-get`. Regression tests cover immediate filter changes and later subprojects shifting when a state log is inserted.

Repeat these checks before release.

- Run `npm test`, `npx tsc --noEmit` and `npm run build`. Exercise the worked example on narrow and wide screens and with keyboard alone. Open the saved file in Emacs and verify property placement and intact planning lines.
- Walk through Inbox clarification → project → first action → completion → review → explicit outcome completion → reopen. Repeat with an externally edited source. Compare saved bytes around unrelated headings and confirm that no review operation writes to disk.
- Update README, ORG-SYNTAX.md, docs/BROWSER.md, AGENTS.md and the Inbox example in PHILOSOPHY.md when the behaviour ships. Document the change to the arbitrary-property and agenda-hierarchy scope. Keep the agenda flat. Optional Emacs commands and capture templates can follow separately.

### 6. Add opt-in automatic availability

Keep explicit behaviour for absent or unrecognised modes. Evaluate a local `:PROJECT-MODE: sequential` or `:PROJECT-MODE: parallel` property on the project only. Derive availability in the agenda layer without rewriting TODO keywords. Share the result across review, action lists, filters and project detail. Preserve source status in the editor.

#### Availability rules

- **Explicit** is the default. Only a stored NEXT supplies a next action. Choosing Explicit removes a recognised mode property. Preserve unknown and duplicate values and disable the conflicting control until corrected.
- **Parallel** promotes every started TODO of an active, unblocked project for display. A deadline does not delay availability.
- **Sequential** considers the first directly owned commitment in outline order. Skip notes, events, Someday/Maybe, DONE, CANCELLED and subprojects. A WAITING or future-scheduled first commitment holds the place. Review reports that wait or start even if later TODOs exist. A repeating action remains first while open, including after advancing to its next start. Closing, cancelling, deferring to Someday/Maybe or moving it releases the next step.
- **Explicit NEXT** remains available once started even later in a sequence. For TODO Pack, TODO Print tickets, NEXT Call Ada, show Pack and Call Ada as next. After Pack is done, show Print tickets and Call Ada. Each subproject has its own execution mode, subject to existing ancestor availability.
- **Editing** shows the stored keyword and explains automatic availability. The agenda and project view group and filter each action once by effective state. Derivation never writes a keyword, changes dates or creates history. Completion uses the original source. Returning to explicit mode immediately restores manual grouping.
