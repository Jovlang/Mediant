# Experiment — Can Org simplify Mediant’s agenda engine?

**Status — Someday/Maybe.** This is a proposal for a standalone, read-only experiment. No migration decision has been made.

Mediant implements a subset of Org semantics in TypeScript. Letting Org generate the agenda could free up maintenance time for the parts of Mediant that users interact with directly, including agenda curation, mobile layout, editing and accessibility.

Two questions determine whether that would simplify Mediant overall.

1. Can we trace each occurrence in a real Org agenda back to the exact timestamp that Mediant would edit?
2. Which parts of Mediant’s TypeScript implementation could we actually delete, given the needs of static mode, editing and reminders?

## When to start

Leave this on Someday/Maybe until a specific user need is blocked by Mediant’s interpretation of Org or the same semantic issue repeatedly costs maintenance time. For example, a recurring event might keep appearing on the wrong day despite earlier fixes.

Before starting, link to a concrete example or the relevant fix history. Explain who is affected, what the problem costs and why investigating Org now deserves priority over a targeted TypeScript fix or other work. If a local fix is sufficient, make it and leave the experiment on Someday/Maybe.

## Start with the hardest case

Consider a heading with two identical active timestamps in different places.

```org
* Workshop
First session <2026-12-16 Wed 10:00>
Second session <2026-12-16 Wed 10:00>
```

A heading marker, date and time identify both candidates. Does Org emit two agenda entries? If so, can we tell which one refers to the second timestamp without guessing from display order? If Org combines them, record what information was lost and whether Org’s structural parser can recover it.

Mediant already tracks individual source spans. A plausible-looking agenda can still leave the editor pointing at the wrong date.

## Run the experiment

1. Use small, temporary Org files and a fixed seven-day window. Hold the local date, task keywords and relevant agenda settings constant. Record the Emacs and Org versions.
2. Run `org-agenda-list` in batch Emacs with `emacs -Q --batch`. Follow the real agenda generation examples in [the existing ERT tests](elisp/mediant-org-agenda-test.el).
3. Inspect each agenda line’s text properties, especially `org-marker`, `org-hd-marker`, `date` and `type`. Follow the markers into the source buffer. Record when resolving the timestamp also requires `org-element` or Mediant-specific logic.
4. Write the observations as JSON to standard output. Include the file, heading line, timestamp kind and span, range endpoint where applicable, original recurrence slot and displayed date and time. Mark missing or ambiguous matches explicitly.
5. Run [Mediant’s agenda generator](src/agenda/generate.ts) on the same files and dates. Normalize source positions to a common convention before comparing them. Check both outputs against the expected source locations in the fixtures.

Keep the prototype independent of the running application. No HTTP endpoint, browser changes, source writes or persistent Emacs process are required.

### Cases to compare

| Fixture | What to verify |
|---|---|
| Identical timestamps under one heading | Count occurrences and distinguish their exact source spans. |
| Scheduled date and deadline on the same day | Identify the planning field behind each appearance, including warning lines. |
| Timestamps in a title, prose, table or list | Locate the original timestamp even with Unicode text before it. |
| Multi-day range | Trace each displayed day back to the range and distinguish its endpoints. |
| Two repeating timestamps under one heading | Identify both the series and the original occurrence date. |
| Moved, skipped and cutoff occurrences | Recover the base slot, including moves into the window from outside it. Check the exclusive cutoff against that slot. |

For exception cases, compare native Org output with the output after enabling [Mediant’s Emacs integration](elisp/mediant-org-agenda.el). The integration removes skipped occurrences that the browser can optionally show. Record where that information is still available.

## Assess the maintenance cost

For each difference, explain whether it comes from Org semantics, a TypeScript limitation, a deliberate Mediant display rule or information lost during extraction. Include a minimal reproducing example for every unresolved ambiguity.

List the responsibilities that could be removed from [the parser](src/org/) and [the agenda engine](src/agenda/). For each one, identify remaining callers and any new Elisp, serialization or compatibility work required.

**Static mode is central to this assessment.** It runs in the browser without Emacs. If it retains full functionality, the TypeScript engine may still need every semantic fix and regression test. Count the cost of keeping two engines consistent. Also check whether [source editing](src/org/sourceEdit.ts) and [reminder selection](src/reminders.ts) still depend on the same code.

## One possible long-term architecture

If the results justify integration, Node could remain the permanent server.

```text
Emacs / Org       Agenda generation and source interpretation
      │ JSON
      ▼
Node.js           HTTP API, SSE, file watching, version checks,
      │           atomic writes and Web Push
      ▼
Mediant           Agenda views, mobile UI, filters and editing controls
```

The experiment leaves deployment, source editing and the future of static mode open. Moving HTTP, file watching or Web Push to Elisp would need its own justification.

## Decision after the experiment

Produce a short report with the fixture results, unresolved source mappings and a concrete list of code that could be retired. Recommend integration only if source identity is reliable and the reduction in maintenance outweighs the new work across both modes.

If Org is useful mainly for catching semantic differences, keep the fixtures as differential tests alongside [the existing Emacs comparisons](src/org/__tests__/emacs.test.ts). If neither use justifies the cost, stop here.
