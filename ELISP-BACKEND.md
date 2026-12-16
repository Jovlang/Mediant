# Implementation plan — Mediant with an Elisp backend

## 1. Objective

Make Emacs Org the authoritative engine for Mediant’s server-mode agenda while retaining Mediant’s browser interface, visual design and editing experience.

Let **Org generate the agenda itself**, then translate the resulting agenda buffer into structured data for the browser. This reduces the need to independently implement and maintain Org semantics in TypeScript for server mode.

Static mode remains available without Emacs.

## 2. Proposed architecture

### Current architecture

```text
Org files
    │
    ▼
Node.js server
    │
    ▼
Browser
    ├── TypeScript Org parser
    ├── TypeScript agenda generator
    └── HTML/CSS renderer
```

### Proposed architecture

```text
Org files
    │
    ▼
Emacs
    ├── Org parser
    ├── Org agenda
    ├── Mediant recurrence extensions
    ├── Agenda serialization
    ├── Source editing
    └── HTTP server
           │
           ▼
        JSON / SSE
           │
           ▼
Browser
    ├── Agenda presentation
    ├── Filters and preferences
    ├── Capture and editing forms
    └── HTML/CSS renderer
```

### Division of responsibilities

| Responsibility | Implementation |
|---|---|
| Org document and timestamp interpretation | Emacs Org |
| Recurrence expansion, scheduling and deadlines | Org agenda |
| Tag inheritance | Emacs Org |
| Recurrence exceptions | Mediant Elisp |
| Agenda generation | Org agenda |
| Agenda serialization | Mediant Elisp |
| File management and source mutations | Mediant Elisp |
| HTTP and live updates | Mediant Elisp |
| Visual presentation | Existing TypeScript and CSS |
| Filters and preferences | Existing TypeScript |
| Static mode | Existing TypeScript implementation |

## 3. Use Org’s actual agenda renderer

Generate a real agenda buffer with `org-agenda-list`. Extract entries through the text properties and source markers that Org attaches to agenda lines.

The following sketch illustrates the approach. Establish the exact bindings and buffer lifecycle during the prototype.

```elisp
(let ((org-agenda-files mediant-files)
      (org-agenda-start-on-weekday nil)
      (org-agenda-use-time-grid nil)
      (org-agenda-window-setup 'current-window))
  (org-agenda-list nil start-date day-count)
  (mediant-agenda-serialize-buffer))
```

Investigate the availability and meaning of `org-marker`, `org-hd-marker`, `date`, `type`, `time-of-day`, `duration`, `todo-state`, `tags` and `priority` for each kind of agenda line. Combine these properties with information read from the originating Org heading.

### Why use the agenda buffer?

| Approach | Advantages | Disadvantages |
|---|---|---|
| Parse files with `org-element` and implement agenda generation in Elisp | Complete control | Requires maintaining a separate agenda engine |
| Convert Org agenda output directly to HTML | Simple initial implementation | Difficult to preserve Mediant’s interactive interface and editing |
| Serialize a real Org agenda buffer into JSON | Native agenda semantics and existing browser experience | Requires careful extraction of agenda metadata |

**Recommendation — serialize the agenda buffer into JSON.** Org determines which occurrences belong in the agenda. Mediant controls how they look in the browser. Avoid parsing human-readable agenda strings wherever structured properties or source markers are available.

## 4. Proposed Elisp package structure

| Module under `elisp/` | Responsibility |
|---|---|
| `mediant.el` | Public commands, startup and shutdown |
| `mediant-config.el` | Configuration and customization |
| `mediant-server.el` | HTTP routing, JSON responses, static assets and SSE |
| `mediant-source.el` | File selection, snapshots, versions and buffer management |
| `mediant-agenda.el` | Native Org agenda generation |
| `mediant-serialize.el` | Conversion of agenda buffers into API responses |
| `mediant-exceptions.el` | Shared recurrence exception semantics |
| `mediant-edit.el` | Source-aware editing operations |
| `mediant-capture.el` | Creation of tasks and events |
| `mediant-watch.el` | File and buffer change detection |
| `mediant-reminders.el` | Selection and scheduling of reminders |

Keep the existing optional `mediant-org-agenda.el` and `mediant-capture-templates.el` packages. Add ERT suites under `elisp/tests/` for the server, sources, agenda, serialization, editing and end-to-end integration.

## 5. Running Mediant

### A. Standalone Emacs process

Use a dedicated, clean Emacs process as the default deployment model. Preserve the existing CLI conventions.

```sh
mediant
mediant file.org
mediant ~/org/
mediant ~/org/ --port 4242
mediant ~/org/ --daemon
```

The proposed launcher would start Emacs along these lines, passing the selected target and options to the backend.

```sh
emacs -Q --batch \
  -L /path/to/mediant/elisp \
  -l mediant.el \
  --eval '(mediant-serve-batch)'
```

The batch entry point would maintain an event loop for network requests, timers and file notifications. This gives headless servers a predictable Org configuration independent of the user’s init file and interactive Emacs session.

### B. Inside an existing Emacs session

Provide an optional interactive entry point.

```elisp
(require 'mediant)

(setq mediant-directory "~/org/"
      mediant-port 4242)

(mediant-start)
```

Expose `M-x mediant-start`, `M-x mediant-stop`, `M-x mediant-restart` and `M-x mediant-open`.

Defer synchronization with unsaved Emacs buffers until disk-backed operation is reliable. Define buffer ownership, saving and conflict resolution before adding it.

## 6. Agenda generation

### Calendar

Generate the calendar with `org-agenda-list` using the requested starting date and span. Preserve the seven-day rolling agenda, thirty-day expanded agenda, arbitrary starting dates, timed and all-day events, scheduled tasks, deadlines, repeating entries and timestamp ranges.

Disable unnecessary textual decorations such as time grids and decorative separators where possible.

### Deadline overview

Generate a separate deadline projection from today through 30 days ahead, independently of the visible calendar. Use Org’s deadline interpretation and agenda machinery with explicit settings for warning and overdue behavior.

### Overdue tasks

Collect overdue entries using Org’s planning information and agenda facilities. Keep Mediant’s rules for tasks with ordinary active timestamps in a small, documented projection layer.

### Undated tasks

Use Org’s task traversal and heading APIs, such as `org-map-entries`, to collect tasks without applicable dates. Preserve the Tasks, Waiting and Someday groups, including filename and source ordering within each status group.

### Compatibility decisions

| Behavior | Proposed authority |
|---|---|
| Timestamp syntax, repeaters and planning | Org |
| Tag inheritance | Org with explicit configuration |
| Heading structure | Org |
| Deadline overview horizon and placement | Mediant |
| Rolling calendar range | Mediant |
| Six supported task states | Mediant default configuration |
| Occurrence exceptions | Mediant |
| Visual sorting and grouping | Mediant |
| Completed and skipped visibility | Mediant |

Review deadline warnings, repeated overdue reminders and other appearances where an ordinary Emacs agenda differs from Mediant. Document deliberate differences and test them.

## 7. JSON API

Introduce an agenda API alongside the existing source API during migration.

### Retrieve the agenda

```http
GET /api/agenda?start=2026-12-16&days=7
```

The following illustrative response shows only the first day.

```json
{
  "revision": "42",
  "today": "2026-12-16",
  "start": "2026-12-16",
  "days": [
    {
      "date": "2026-12-16",
      "items": [
        {
          "id": "item-1",
          "title": "Team meeting",
          "category": "timed",
          "startTime": "10:00",
          "endTime": "11:00",
          "todo": null,
          "priority": null,
          "tags": ["work"],
          "source": {
            "file": "work.org",
            "headingLine": 42,
            "timestampId": "stamp-1",
            "version": "sha256-digest"
          },
          "recurrence": {
            "repeater": "+1w",
            "baseDate": "2026-12-16"
          }
        }
      ]
    }
  ],
  "deadlines": [],
  "overdue": [],
  "undated": {
    "tasks": [],
    "waiting": [],
    "someday": []
  }
}
```

Keep the contract close to the existing types in `src/agenda/model.ts`, with a serialization boundary for dates and source identities.

### Proposed endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/agenda` | Retrieve a generated agenda |
| GET | `/api/entry` | Retrieve editable heading details |
| POST | `/api/capture` | Create a task or event |
| PATCH | `/api/entry` | Update heading fields |
| POST | `/api/toggle` | Toggle completion |
| POST | `/api/checkbox` | Toggle a checkbox |
| PATCH | `/api/occurrence` | Change a recurring occurrence |
| GET | `/api/events` | Stream change notifications |
| GET | `/api/config` | Retrieve backend capabilities |
| GET, PUT | `/api/source` | Preserve compatibility during migration |

Eventually, normal browser operations should no longer require downloading or rewriting entire Org files.

## 8. Entry identity and source preservation

Each occurrence must identify its source filename, version, heading location, originating timestamp, timestamp kind, original recurrence slot and closing endpoint where applicable.

```json
{
  "file": "work.org",
  "version": "sha256-digest",
  "headingLine": 42,
  "timestampId": "stamp-3",
  "kind": "scheduled",
  "baseDate": "2026-12-16"
}
```

Use backend-issued, snapshot-scoped identifiers for individual timestamps. Keep Emacs markers internal to the backend. This avoids exposing buffer positions directly to JavaScript, where character offsets can differ for Unicode text.

Support persistent Org `ID` properties when present, but keep them optional. Opening a file in Mediant should never require modifying it.

## 9. Editing through Org

Move editing operations into Elisp once agenda generation is stable.

| Operation | Candidate Org APIs |
|---|---|
| Change task state | `org-todo` |
| Change priority | `org-priority` |
| Change tags | `org-set-tags` |
| Change heading title | `org-edit-headline` |
| Schedule task | `org-schedule` |
| Set deadline | `org-deadline` |
| Set property | `org-entry-put` |
| Remove property | `org-entry-delete` |
| Toggle checkbox | `org-toggle-checkbox` |
| Navigate heading | `org-back-to-heading` |
| Capture entry | Org capture or heading insertion APIs |

Test these APIs for side effects such as logging, updating statistics, advancing repeaters and invoking hooks.

Preserve the distinction between **Mark complete**, which may advance a repeating task, and **Change status**, which changes the heading keyword without advancing dates.

For individual inline timestamps and other fields where interactive commands would rewrite unrelated content, use narrowly targeted edits at Org-derived structural positions.

### Write guarantees

- Check the source version against fresh disk bytes before writing.
- Reject stale edits with HTTP 409.
- Preserve unrelated source text, line endings and encoding.
- Perform atomic replacements.
- Keep independent save queues per file.
- Avoid overwriting externally modified files or unsaved Emacs buffers.

Verify these guarantees independently of Org’s normal buffer-saving behavior.

## 10. Recurrence exceptions

The existing `elisp/mediant-org-agenda.el` implements cancellations, shifts, rescheduling, occurrence notes, series cutoffs, scoped planning exceptions and synthetic moved agenda lines. Its ERT tests exercise real Org agenda generation.

Extract shared exception interpretation into `mediant-exceptions.el`.

```text
mediant-exceptions.el
    │
    ├── mediant-org-agenda.el
    │       Interactive Emacs presentation
    │
    └── mediant-agenda.el
            Browser agenda serialization
```

Maintain the existing property format.

```org
* Weekly meeting
:PROPERTIES:
:EXCEPTION-2026-12-16: shift +30m
:EXCEPTION-NOTE-2026-12-16: Bring documents
:SERIES-UNTIL: 2027-03-01
:END:
<2026-12-16 Wed 10:00 +1w>
```

Address two cases before final display filtering.

- **Skipped occurrences.** The current Emacs integration removes cancelled occurrences from the agenda. Retain them as structured, optionally visible entries for the browser.
- **Occurrences moved into the visible range.** Discover and validate exceptions whose original date lies outside the requested range. Keep recurrence expansion bounded and apply the exclusive series cutoff to the original base slot.

## 11. HTTP server and live updates

Evaluate Emacs’s built-in `make-network-process` with a small HTTP scope and consider an established Elisp HTTP library. Serve the built frontend, handle JSON requests and responses, support long-lived SSE connections and return structured errors.

### Change detection

Use `file-notify-add-watch` where supported, with periodic verification as a fallback.

```text
File or buffer changes
        │
        ▼
Debounce
        │
        ▼
Compare content digests
        │
        ▼
Invalidate affected agenda data
        │
        ▼
Send SSE notification
        │
        ▼
Browser requests updated agenda
```

Preserve the existing behavior where metadata changes and byte-identical replacements leave editing uninterrupted.

### Security

Use an isolated Emacs environment with controlled Org configuration for the standalone backend.

- Bind to `127.0.0.1` and enforce request-size limits.
- Disable evaluation of file-local Lisp and Babel during agenda generation.
- Exclude executable diary expressions by default.
- Avoid executing arbitrary user-defined hooks.
- Restrict requests to configured files.
- Validate write requests and browser origins.

## 12. Frontend changes

Introduce a backend abstraction between `src/main.ts` and the agenda data.

```text
                 AgendaProvider
                       │
            ┌──────────┴──────────┐
            │                     │
    LocalAgendaProvider    EmacsAgendaProvider
            │                     │
    Existing TypeScript       HTTP API
    parser and generator
```

An illustrative interface follows.

```ts
interface AgendaProvider {
  getAgenda(start: string, days: number): Promise<AgendaSnapshot>;
  getEntry(ref: EntryRef): Promise<EditableEntry>;
  capture(input: CaptureInput): Promise<void>;
  update(ref: EntryRef, changes: EntryChanges): Promise<void>;
  toggle(ref: EntryRef): Promise<void>;
  toggleCheckbox(ref: CheckboxRef): Promise<void>;
  updateOccurrence(
    ref: OccurrenceRef,
    changes: OccurrenceChanges
  ): Promise<void>;
}
```

Keep rendering, CSS, keyboard shortcuts, language selection, date input shorthand, filters, settings, quick capture, the edit panel, notification permissions and local preferences in the browser.

Separate the renderer’s dependencies on parser-owned entry objects from the presentation model in `src/ui/render.ts`.

## 13. Notifications and Web Push

Initially, let Emacs select eligible reminder occurrences and pass normalized reminder data to a small delivery process using the existing Node `web-push` implementation.

Later, evaluate implementing or adopting Web Push delivery in Elisp. Keep cryptography, subscription management and delivery independent of the core agenda migration.

## 14. Performance strategy

Keep Emacs running between requests. Maintain loaded Org buffers, per-file content versions, cached agenda snapshots, a serialized agenda-generation queue and change notifications.

Cache agenda results by source revisions, start date, day count, today’s date and relevant Org configuration. Keep filtering local so changing a tag or priority filter does not regenerate the Org agenda.

Measure cold startup, warm agenda generation, file-change refreshes and memory usage against representative Org directories.

## 15. Implementation phases

### Phase 1 — Prove native agenda extraction

Generate rolling agendas in batch Emacs, inspect text properties, resolve source markers and serialize entries to JSON. Exercise multiple timestamps on one heading, repeaters, ranges, scheduled and deadline appearances, moved occurrences and skipped occurrences.

The proposed prototype should produce a JSON agenda from a fixture directory.

```sh
emacs -Q --batch \
  -L elisp \
  -l mediant-agenda-prototype.el \
  -f mediant-export-agenda
```

**Exit criterion.** Every displayed occurrence can be traced reliably to its source heading, originating timestamp and recurrence base slot where applicable. This is the main feasibility gate.

### Phase 2 — Establish agenda compatibility

Define the JSON contract, implement deadline, overdue and undated projections, integrate recurrence exceptions, compare output with the existing TypeScript engine and document deliberate semantic differences.

**Exit criterion.** Elisp generates complete agenda snapshots for the existing feature set.

### Phase 3 — Connect the browser

Retain the Node HTTP server temporarily and connect it to a persistent Emacs process through a structured request protocol. Introduce the frontend provider abstraction, add the agenda endpoint, deserialize snapshots and preserve navigation, filters and static mode.

**Exit criterion.** Mediant displays and navigates an agenda generated entirely by Org.

### Phase 4 — Move editing into Elisp

Implement editing incrementally in the following order.

1. Task completion and reopening.
2. Checkbox toggling.
3. Quick capture.
4. Heading fields and tags.
5. Planning dates.
6. Individual timestamps and ranges.
7. Recurrence exceptions.
8. Description and checklist editing.

**Exit criterion.** All browser editing workflows operate through Elisp with source-preservation and conflict tests.

### Phase 5 — Replace the Node HTTP server

Implement HTTP routing, static asset serving, SSE, file watching, startup and shutdown. Preserve CLI conventions and support standalone and interactive operation.

**Exit criterion.** Core agenda and editing functionality runs without Node at runtime.

### Phase 6 — Notifications and stabilization

Integrate reminder selection with Org-generated occurrences, resolve Web Push deployment, benchmark larger directories, test supported Emacs and Org versions, document installation and configuration, and decide whether to retain the legacy Node backend.

## 16. Testing strategy

Keep the existing Vitest suites and expand ERT coverage. Follow the approach in `elisp/mediant-org-agenda-test.el`, which creates temporary Org files and generates real agendas.

### Shared compatibility fixtures

```text
fixtures/
└── agenda/
    ├── basic.org
    ├── planning.org
    ├── recurrence.org
    ├── exceptions.org
    ├── multiple-timestamps.org
    ├── inherited-tags.org
    ├── ranges.org
    ├── overdue.org
    └── checklists.org
```

Run the same fixtures through both engines during migration.

```text
                 Org fixture
                      │
           ┌──────────┴──────────┐
           │                     │
     TypeScript engine      Emacs Org
           │                     │
           ▼                     ▼
     Normalized JSON       Normalized JSON
           │                     │
           └──────────┬──────────┘
                      ▼
              Compatibility diff
```

Classify differences as implementation regressions, existing TypeScript limitations, intentional Mediant behavior or native Org behavior to adopt.

Cover external writes, stale versions, Unicode, BOMs, CRLF files, concurrent requests, file disappearance and unsaved Emacs buffers.

## 17. Main risks

| Risk | Severity | Mitigation |
|---|---|---|
| Agenda lines lack precise timestamp identity | High | Resolve in Phase 1 using markers and Org structural parsing |
| Native agenda behavior differs from Mediant | High | Shared fixtures and explicit compatibility decisions |
| Org commands modify unrelated source content | High | Targeted edits and byte-preservation tests |
| Recurrence exceptions lose base-slot identity | High | Shared exception layer and explicit occurrence metadata |
| Agenda generation blocks interactive Emacs | Medium | Dedicated process by default, caching and serialized requests |
| Org text properties change between versions | Medium | Isolate extraction in one module and test supported versions |
| External changes conflict with loaded buffers | High | Version checks and explicit buffer ownership |
| HTTP implementation becomes complex | Medium | Retain Node transport during development |
| Web Push complicates removal of Node | Medium | Isolate delivery behind a separate interface |
| Static and server modes diverge | Medium | Shared contracts and compatibility fixtures |

## 18. Estimated effort

These preliminary engineering estimates depend on Phase 1 results.

| Phase | Effort |
|---|---:|
| Native agenda prototype | 2–4 days |
| Agenda compatibility and serialization | 4–7 days |
| Browser integration | 3–5 days |
| Source editing | 6–10 days |
| HTTP server and file watching | 4–7 days |
| Notifications, testing and stabilization | 4–8 days |
| **Total** | **23–41 working days** |

A read-only version could be available at the end of Phase 3.

## 19. Long-term possibilities

Once Emacs owns agenda generation, consider adding features incrementally while preserving Mediant’s minimal interface.

- Custom TODO workflows, Org habits and effort estimates.
- Categories, clocking information, priorities and inheritance settings.
- Custom agenda commands and user-defined views configured in Elisp.
- More complete repeater semantics.
- Direct navigation from Mediant to the corresponding Emacs heading.
- Live synchronization with interactive Emacs buffers.

## Recommendation

Proceed with an Emacs-native agenda engine, a structured JSON interface and the existing Mediant frontend. Keep TypeScript for standalone static mode. Retain the Node server during migration and replace it once the Elisp agenda and editing layers are proven.

**First milestone.** Generate a real seven-day Org agenda in batch Emacs, serialize it to JSON and demonstrate that every occurrence maps back to its precise source timestamp. Resolve that uncertainty before investing in HTTP infrastructure, editing or deployment.
