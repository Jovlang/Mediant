import { parseReminders, type Reminder } from "./org/reminder.ts";
import { createDestinationPicker, type Target } from "./ui/destinationPicker.ts";
import { attachWaitingSuggestions } from "./ui/waitingSuggestions.ts";
import { attachCalendar, closeCalendar } from "./ui/datePicker.ts";
import { attachPatterns, repeatValue, restoreRepeat, syncCompletion } from "./ui/repeat.ts";
import { parseRule } from "./org/rrule.ts";
import { DraftStore, type DraftRecord, type DestinationSnapshot } from "./ui/drafts.ts";
import { parseDateTime } from "./dateInput.ts";
import { visibleTitle } from "./org/title.ts";
import { isOrgTag, parseDocument } from "./org/document.ts";
import { projectEntries } from "./org/parser.ts";
import { upsertProperty, removeProperty } from "./org/drawer.ts";
import { reminders } from "./reminders.ts";
import { configurePush, pushConfigured, pushEnabled } from "./ui/push.ts";
import { isClosedTask, taskState as parseTaskState, TASK_STATES } from "./org/model.ts";
import type { OrgEntry, ProjectMode, RecurrenceException, RecurrenceOverride, TaskState } from "./org/model.ts";
import {
  appendAgendaItemToSource,
  captureFields, deleteSubtree, moveSubtreesToRoot, planMoveWithinSource, refileSubtree, type RefileAction,
  deleteOrgBlockInSource,
  editEntryFields,
  formatCapture,
  restoreSection,
  type EntryFields,
  toggleCheckboxInSource,
  resetTaskChecklist, toggleDoneInSource,
} from "./org/sourceEdit.ts";
import { currentTaskOccurrence, type OrgRepeater, nextTaskDate, closingEndpoint, formatYMD, occurrenceForSlot, stepDate } from "./org/timestamp.ts";
import { INBOX, collectEarliestToday, collectInboxItems, generateAgenda, collectDeadlines, collectOverdueItems, collectUndatedTasks } from "./agenda/generate.ts";
import { buildProjectIndex } from "./agenda/projects.ts";
import { rememberAreaFolds, renderAreas } from "./ui/areas.ts";
import { type Controls as ProjectControls, agendaProjectLink, attachPopover, createProjectsView, offerPossibilities } from "./ui/projects.ts";
import { viewNavigation, views, type View } from "./ui/navigation.ts";
import { createDocumentReader, type DocumentSource } from "./ui/documents.ts";
import { renderInbox, type Destination } from "./ui/inbox.ts";
import { toggleTag, renderAgenda, type PriorityFilter } from "./ui/render.ts";
import { notificationsEnabled, scheduleNotifications } from "./ui/notifications.ts";
import { DAY_ABBREVS, MONTH_ABBREVS, formatLocalDay, formatDayNumber } from "./dateLabels.ts";
import { withYears, getLocale, repeatLabel, t, taskStateLabel } from "./i18n.ts";

// ── Constants ───────────────────────────────────────────────────────

const MAX_INPUT_BYTES = 4 * 1024 * 1024; // 4 MB
const MONTH_AHEAD_DAYS = 30;

// ── State ────────────────────────────────────────────────────────────

let entries: OrgEntry[] = [];
const sections = new Map<string, Map<number, { start: number; end: number }>>();
let unclosedLocations: string[] = [];
let currentStart = todayMidnight();
// Static and single-file server mode both use the unnamed source.
let sources = new Map<string, SourceData>([["", {
  content: localStorage.getItem("mediant-org-source") ?? "",
  version: "",
}]]);
const localKey = (file: string) => file === INBOX ? "mediant-inbox.org" : "mediant-org-source";
sources.set(INBOX, { content: localStorage.getItem(localKey(INBOX)) ?? "", version: "" });
let inboxItems: ReturnType<typeof collectInboxItems> = [];
let activeView: View = "agenda";
let singleName = "";
const documents = new Map<string, DocumentSource>();
const renderDocuments = createDocumentReader((file, original, updated) => {
  if (refiling || addPanelEl?.open || sourceContent(file) !== original) return;
  void queueSourceSave(file, updated);
});
const projectView = createProjectsView();
let projectDay = "";
let projects = buildProjectIndex([], new Date());
let documentReturn: { file: string; project: string; scroll: number } | undefined;
let agendaReturn: { file: string; header: HTMLElement; origin: string; scroll: number } | undefined;
let refiling = false;
let recoveryRequired = false;
let archiveFile = "";
let serverMode = false;
let agendaLoaded = false;
let groupSomedayByTag = localStorage.getItem("mediant-group-someday") === "true";
let groupByWaiting = localStorage.getItem("mediant-group-waiting") === "true";
let activeTagFilters = new Set<string>();
let activeTaskState: TaskState | null = null;
let activePriorityFilter: PriorityFilter = null;
let hideTags = localStorage.getItem("mediant-hide-tags") === "true";
let showTimeGrid = localStorage.getItem("mediant-show-time-grid") === "true";
let hideEmptyDays = localStorage.getItem("mediant-hide-empty-days") === "true";
let hideCompletedAndSkipped = localStorage.getItem("mediant-hide-completed") === "true";
let monthAhead = localStorage.getItem("mediant-month-ahead") === "true";
let hideDeadlines = localStorage.getItem("mediant-hide-deadlines") === "true";


function waitingNames(): string[] {
  const names = new Map<string, string>();
  for (const { waitingFor } of entries) {
    if (waitingFor) names.set(waitingFor.toLowerCase(), waitingFor);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, getLocale()));
}

/** Collect every unique tag from the current parsed entries. */
function collectAllTags(): string[] {
  const tags = new Set<string>();
  for (const entry of entries) {
    if (entry.areaTag) tags.add(entry.areaTag);
    for (const tag of entry.effectiveTags) tags.add(tag);
  }
  return [...tags].sort();
}

// ── Add-item panel ─────────────────────────────────────────────────

let addPanelEl: HTMLDialogElement | null = null;
let addPanelDeleteBtnEl: HTMLButtonElement | null = null;
let deleteArmedTimer: number | null = null;
let editingLine: number | null = null;

let editingSourceFile = "";
let editingBaseDate: string | null = null;
let editingPriority: "A" | "B" | "C" | null = null;
type DateSlot = "when" | "scheduled" | "deadline";
let editingSlot: DateSlot | null = null;
let bindings: Partial<Record<DateSlot, string>> = {};
let previousDraft: EntryFields | null = null;
let editingCheckboxItems: { text: string; checked: boolean; sourceIndex?: number }[] = [];

interface TagPicker {
  input: HTMLInputElement;
  container: HTMLElement;
  getTags: () => string[];
  setTags: (tags: string[]) => void;
  onChange: (callback: (() => void) | null) => void;
  focus: () => void;
}

interface DateTimeInput {
  container: HTMLElement;
  input: HTMLInputElement;
  preview: HTMLElement;
}

interface AddPanelRefs {
  populateDestinations: (saved?: Destination | null) => void;
  destinationSnapshot: () => DestinationSnapshot | undefined;
  selectedDestination: () => Destination | undefined;
  captureDestination: () => Destination | undefined;
  priorityGroup: HTMLElement;
  captureError: HTMLElement;
  titleInput: HTMLTextAreaElement;
  setTitle: (value: string) => void;
  area: HTMLInputElement;
  areaChoice: HTMLInputElement;
  reminderFields: ReturnType<typeof makeReminderFields>;
  waitingFor: HTMLInputElement;
  taskState: HTMLSelectElement;
  earliest: DateTimeInput;
  when: DateTimeInput;
  sched: DateTimeInput;
  dead: DateTimeInput;
  tagPicker: TagPicker;
  project: { active: boolean; disabled: boolean };
  projectMode: HTMLSelectElement;
  projectWarning: HTMLElement;
  showYears: HTMLInputElement;
  repeatSelect: HTMLSelectElement;
  schedRepeatSelect: HTMLSelectElement;
  deadRepeatSelect: HTMLSelectElement;
  checkboxSection: HTMLElement;
  syncVisibility: () => void;
  syncProjectHints: () => void;
  occurrenceSection: HTMLElement;
  occurrenceMeta: HTMLElement;
  occurrenceState: HTMLElement;
  skipCheckboxRow: HTMLElement;
  skipCheckbox: HTMLInputElement;
  endSeriesCheckboxRow: HTMLElement;
  endSeriesCheckbox: HTMLInputElement;
  occurrenceInput: HTMLInputElement;
  occurrencePreview: HTMLElement;
  noteTextarea: HTMLInputElement;
  bodyTextarea: HTMLTextAreaElement;
  clearOverrideBtn: HTMLButtonElement;
  datesSummonRow: HTMLElement;
  moreOptions: HTMLDetailsElement;
  repeatSummonRow: HTMLElement;
  schedRepeatSummonRow: HTMLElement;
  deadRepeatSummonRow: HTMLElement;
  occCancelSummonBtn: HTMLButtonElement;
  occMoveSummonBtn: HTMLButtonElement;
  occNoteSummonBtn: HTMLButtonElement;
  occMoveFieldsWrapper: HTMLElement;
  occNoteFieldsWrapper: HTMLElement;
  occSummonRow: HTMLElement;
}
let addPanelRefs: AddPanelRefs | null = null;

let revealedWhen = false;
let revealedEarliest = false;
let revealedSched = false;
let revealedDead = false;
let revealedStatus = false;
let revealedTags = false;
let revealedPriority = false;
let revealedRepeat = false;
let revealedSchedRepeat = false;
let revealedDeadRepeat = false;
let revealedOccCancel = false;
let revealedOccMove = false;
let revealedOccNote = false;
let revealedDescription = false;
interface SourceSave {
  drafts: Set<Draft>;
  pending: string | null;
  inFlight: string | null;
  promise: Promise<boolean> | null;
}

const sourceSaves = new Map<string, SourceSave>();
let reloadPromise: Promise<void> | null = null;
let reloadRequested = false;

let closeWaitingSuggestions: () => void;

function makeRepeatField(id: string, task: boolean) {
  const options = [{ value: "", label: t("repeatNone") }];
  for (const unit of ["d", "w", "m", "y"] as const) {
    for (const value of unit === "w" ? [1, 2] : [1]) {
      const rule = { mark: "+" as const, unit, value };
      options.push({ value: formatRepeaterValue(rule), label: repeatLabel(rule) });
    }
  }
  const field = makeSelect(t("repeat"), id, options);
  field.select.addEventListener("change", () => syncCompletion(field.select));
  if (task) configureCompletion(field.select);
  return field;
}

// Only planning dates advance on completion.
function configureCompletion(select: HTMLSelectElement) {
  const container = select.parentElement!;
  container.querySelector("label")!.textContent = t("howOften");
  const completion = makeSelect(t("onCompletion"), select.id + "-completion", [
    { value: "+", label: t("keepRhythm") },
    { value: "++", label: t("skipDates") },
    { value: ".+", label: t("fromCompletion") },
  ]);
  completion.container.classList.add("repeat-completion");
  completion.select.addEventListener("change", scheduleEditAutosave);
  container.append(completion.container);
  syncCompletion(select);
}

function hasParsedDate(input: HTMLInputElement): boolean {
  return Boolean(parseDateTime(input.value.trim())?.date);
}

function makePanelSection(title: string, icon: "occurrence" | "details" | "dates"): HTMLElement {
  const section = document.createElement("section");
  section.className = `add-section add-section-${icon}`;

  const heading = document.createElement("h2");
  heading.className = "add-section-title";

  const mark = document.createElement("span");
  mark.className = "add-section-icon";
  mark.setAttribute("aria-hidden", "true");

  const text = document.createElement("span");
  text.className = "add-section-label";
  text.textContent = title;

  heading.append(mark, text);
  section.appendChild(heading);
  return section;
}

function makeRepeatSummonRow(label: string, onClick: () => void): HTMLElement {
  const row = document.createElement("div");
  row.className = "field-summon-row";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "field-summon-btn";
  btn.textContent = label;
  btn.addEventListener("click", onClick);
  row.appendChild(btn);
  return row;
}

function syncDetailsSection(detailsSection: HTMLElement, isTodo: boolean): void {
  detailsSection.dataset.detailKind = isTodo ? "task" : "event";
  const label = detailsSection.querySelector<HTMLElement>(".add-section-label");
  if (!label) return;
  if (editingLine !== null && activeView === "inbox") label.textContent = t("inbox");
  else if (editingLine !== null) label.textContent = t("editHeading");
  else label.textContent = t("addLabel");
}

function buildAddPanel(): void {
  addPanelEl = document.createElement("dialog");
  addPanelEl.className = "add-panel";

  // Absorbs showModal()'s auto-focus so no visible field is focused on open
  const focusSentinel = document.createElement("span");
  focusSentinel.tabIndex = 0;
  focusSentinel.setAttribute("aria-hidden", "true");
  focusSentinel.className = "focus-sentinel";
  addPanelEl.appendChild(focusSentinel);

  // Form
  const form = document.createElement("div");
  form.className = "add-form";

  // Occurrence section (per-occurrence exceptions on a repeating entry)
  const occurrenceSection = makePanelSection(t("sectionOccurrence"), "occurrence");
  occurrenceSection.classList.add("occurrence-section");
  const actions = document.createElement("div");
  actions.className = "draft-actions";
  actions.hidden = true;
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  const saveDraft = document.createElement("button");
  saveDraft.type = "button";
  saveDraft.onclick = () => void saveRecovered();
  actions.append(message, saveDraft);
  form.append(occurrenceSection);
  form.addEventListener("input", () => rememberPanel());
  form.addEventListener("change", () => rememberPanel());

  const detailsSection = makePanelSection(t("addLabel"), "details");
  form.append(detailsSection, actions);

  const datesSection = makePanelSection(t("sectionDates"), "dates");
  form.appendChild(datesSection);

  const metadataSection = document.createElement("div");
  metadataSection.className = "add-section add-section-metadata";
  form.appendChild(metadataSection);
  const moreOptions = document.createElement("details");
  moreOptions.className = "more-options";
  const summary = document.createElement("summary");
  summary.textContent = t("moreOptions");
  const optionButtons = document.createElement("div");
  optionButtons.className = "field-summon-row";
  moreOptions.append(summary, optionButtons);

  // Filing never changes the heading fields.
  const projectSummary = document.createElement("button");
  projectSummary.type = "button";
  projectSummary.className = "field-summon-btn project-trigger";
  const destination = createDestinationPicker(() => {
    showLocation(true);
    areaLocation.hidden = true;
    syncProjectHints();
    rememberPanel();
  }, projectSummary);
  const projectPicker = document.createElement("button");
  projectPicker.type = "button";
  projectPicker.className = "field-summon-btn summon-project";
  projectPicker.textContent = t("assignProject");
  projectPicker.onclick = destination.openProjects;
  const locationButton = document.createElement("button");
  locationButton.type = "button";
  locationButton.className = "field-summon-btn summon-location";
  locationButton.textContent = "+ " + t("moveTo");
  let ownerName = "";
  let projectName = "";
  function showLocation(visible: boolean) {
    const assigned = visible && destination.isProject();
    projectName = assigned ? destination.trigger.textContent ?? "" : ownerName;
    updateProjectLabel();
    locationButton.hidden = visible && !assigned;
    destination.container.style.display = visible && !assigned ? "" : "none";
    fileButton.hidden = editingLine !== null && !visible;
  }
  locationButton.onclick = () => {
    showLocation(true);
    destination.open();
  };
  const targetSources = new Map<string, string>();
  // Undefined uses the normal default. Null requires a fresh explicit selection.
  function populateDestinations(saved?: Destination | null) {
    fileButton.textContent = editingLine === null ? t("save") : t("fileItem");
    const targets = refileDestinations();
    projectPicker.hidden = !targets.some(target => target.project);
    const owner = editingLine === null ? null : projects.membership(editingSourceFile, editingLine)?.owner;
    ownerName = owner ? visibleTitle(owner) : "";
    closeProjectMenu();
    targetSources.clear();
    for (const { file } of targets) {
      if (!targetSources.has(file)) targetSources.set(file, sourceContent(file));
    }
    const preferred = editingLine === null ? INBOX : editingSourceFile === INBOX ? archiveFile : editingSourceFile;
    destination.reset(targets, preferred, saved ?? undefined);
    if (saved === null) destination.display();
    showLocation(saved === null || (!!saved && (saved.file !== INBOX || saved.parent !== null)));
  }

  function selectedDestination() {
    return destination.selected();
  }

  function destinationSnapshot(): DestinationSnapshot | undefined {
    const selected = selectedDestination();
    if (selected?.parent == null) return;
    const content = targetSources.get(selected.file)!;
    const source = sources.get(selected.file);
    return serverMode && source?.content === content && source.version
      ? { version: source.version } : { content };
  }

  function captureDestination() {
    const selected = selectedDestination();
    if (selected && ((selected.file === INBOX && selected.parent === null) ||
        targetSources.get(selected.file) === sourceContent(selected.file))) return selected;
    populateDestinations(null);
    alert(t("selectLocation"));
    destination.open();
    return undefined;
  }

  // Title
  const titleInput = document.createElement("textarea");
  titleInput.id = "add-title";
  titleInput.className = "add-input";
  titleInput.rows = 1;
  titleInput.enterKeyHint = "done";
  titleInput.addEventListener("input", () => {
    // Visual wrapping must never introduce a new Org line.
    if (!titleInput.value.includes("\n")) return;
    const { selectionStart, selectionEnd } = titleInput;
    titleInput.value = titleInput.value.replaceAll("\n", " ");
    titleInput.setSelectionRange(selectionStart, selectionEnd);
  });
  let fitTitle: (() => void) | undefined;
  if (typeof ResizeObserver !== "undefined" && !CSS.supports("field-sizing", "content")) {
    fitTitle = () => {
      titleInput.style.height = "auto";
      titleInput.style.height = (titleInput.scrollHeight + 2) + "px";
    };
    titleInput.addEventListener("input", fitTitle);
    let width = 0;
    new ResizeObserver(([entry]) => {
      if (width === entry.contentRect.width) return;
      width = entry.contentRect.width;
      if (width) fitTitle?.();
    }).observe(titleInput);
  }
  titleInput.placeholder = t("titlePlaceholder");
  titleInput.setAttribute("aria-label", t("title"));
  detailsSection.appendChild(titleInput);
  const captureError = document.createElement("div");
  captureError.className = "capture-error";
  captureError.setAttribute("role", "alert");
  detailsSection.append(captureError);
  closeWaitingSuggestions = attachWaitingSuggestions(titleInput, waitingNames, () => editingLine === null);
  titleInput.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.key !== "Enter") return;
    event.preventDefault();
    if (editingLine === null && !event.repeat) submitCapture();
  });
  // Some browsers do not focus buttons when clicked.
  function transferTitle(event: Event) {
    if (editingLine === null && event.target !== titleInput) commitShorthand();
  }
  form.addEventListener("focusin", transferTitle);
  form.addEventListener("click", event => {
    if ((event.target as Element).closest("button, summary")) transferTitle(event);
  }, true);

  const taskState = makeSelect(t("taskStatus"), "add-task-state",
    [{ value: "", label: t("noStatus") }, ...TASK_STATES.map(value => ({ value, label: taskStateLabel(value) }))]);
  const waitingFor = makeTextInput(t("waitingFor"), "add-waiting-for");
  const names = document.createElement("datalist");
  names.id = "waiting-names";
  waitingFor.input.setAttribute("list", names.id);
  waitingFor.container.append(names);
  waitingFor.input.addEventListener("focus", () => {
    names.replaceChildren(...waitingNames().map(name => Object.assign(document.createElement("option"), { value: name })));
  });
  waitingFor.input.addEventListener("input", scheduleEditAutosave);
  const statusButton = document.createElement("button");
  statusButton.type = "button";
  statusButton.className = "field-summon-btn summon-status";
  statusButton.textContent = t("summonStatus");
  function showStatus(visible: boolean) {
    statusButton.hidden = visible;
    taskState.container.style.display = visible ? "" : "none";
  }
  statusButton.onclick = () => {
    revealedStatus = true;
    syncVisibility();
    taskState.select.focus();
  };
  taskState.select.addEventListener("change", () => {
    if (editingLine !== null && !recovering && isClosedTask(taskState.select.value)
        && !confirmProjectClosure(editingSourceFile, editingLine)) {
      taskState.select.value = findEditingEntry()?.todo ?? "";
    }
    revealedStatus = false;
    syncVisibility();
    if (!taskState.select.value) statusButton.focus();
    scheduleEditAutosave();
  });

  function propertySwitch(id: string, text: string) {
    const label = document.createElement("label");
    label.className = "property-switch";
    const caption = document.createElement("span");
    caption.textContent = text;
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = id;
    input.setAttribute("role", "switch");
    label.append(caption, input);
    return { label, caption, input };
  }

  const { input: area, label: areaOption, caption: areaCaption } = propertySwitch("add-area", t("area"));
  area.onchange = () => {
    syncVisibility();
    scheduleEditAutosave();
  };
  detailsSection.append(areaOption);
  const areaChoice = makeTextInput(t("areaPrompt"), "area-tag");
  const areaTags = document.createElement("datalist");
  areaTags.id = "area-tags";
  areaChoice.input.setAttribute("list", areaTags.id);
  areaChoice.container.append(areaTags);
  areaChoice.input.oninput = () => { captureError.textContent = ""; };
  moreOptions.append(areaChoice.container);
  const project = { active: false, disabled: false };
  const projectActions = document.createElement("div");
  projectActions.className = "project-menu project-relations";
  projectActions.id = "project-actions";
  projectActions.tabIndex = -1;
  projectSummary.setAttribute("aria-controls", projectActions.id);
  const projectStatus = document.createElement("small");
  projectStatus.textContent = t("isProject");
  function updateProjectLabel() {
    const label = projectName || (project.active ? t("isProject") : "+ " + t("project"));
    projectSummary.textContent = label;
    projectSummary.classList.toggle("assigned", !!projectName || project.active);
    projectSummary.setAttribute("aria-label", projectName ? t("belongsTo") + " · " + projectName : label);
    projectStatus.hidden = !project.active || !projectName;
  }
  const changeProject = document.createElement("button");
  changeProject.id = "add-project";
  changeProject.type = "button";
  changeProject.className = "field-summon-btn";
  const projectWarning = document.createElement("small");
  projectWarning.textContent = t("projectConflict");
  projectWarning.hidden = true;
  changeProject.onclick = () => {
    project.active = !project.active;
    if (project.active && !(editingLine === null && addingToProject) && !taskState.select.disabled && !taskState.select.value) taskState.select.value = "TODO";
    syncVisibility();
    projectSummary.focus();
    scheduleEditAutosave();
  };
  const mode = makeSelect(t("projectMode"), "add-project-mode", [
    { value: "", label: t("modeExplicit") },
    { value: "parallel", label: t("modeParallel") },
    { value: "sequential", label: t("modeSequential") },
  ]);
  mode.select.onchange = scheduleEditAutosave;
  const conflict = document.createElement("small");
  conflict.textContent = t("modeConflict");
  mode.container.append(conflict);
  const automatic = document.createElement("small");
  automatic.className = "automatic-next";
  automatic.textContent = t("automaticNext");
  taskState.container.append(automatic);
  function syncProjectHints() {
    const current = editingLine === null ? undefined : findEditingEntry();
    const target = selectedDestination();
    const parent = editingLine !== null ? projects.membership(editingSourceFile, editingLine)?.owner
      : target?.parent != null ? projects.project(target.file, target.parent)?.entry ??
        projects.membership(target.file, target.parent)?.owner : null;
    const inherited = parent && projects.laterDate(parent);
    inheritedHint.hidden = !inherited;
    inheritedHint.textContent = inherited ? t("project") + " · " + t("earliest") + " " + formatLocalDay(inherited) : "";
    conflict.hidden = !current?.projectModeConflict;
    automatic.hidden = project.active || taskState.select.value !== "TODO" || current?.todo !== "TODO" ||
      projects.effectiveState(current) !== "NEXT";
  }
  projectActions.append(projectStatus, projectPicker, mode.container, changeProject, projectWarning);
  const closeProjectMenu = attachPopover(projectSummary, projectActions);
  const detailButtons = document.createElement("div");
  detailButtons.className = "field-summon-row detail-buttons";
  const tagPicker = makeTagPicker(t("tags"), "add-tags");
  detailsSection.append(detailButtons, tagPicker.container, taskState.container, waitingFor.container);

  // Active date, independent of planning and status.
  const whenInput = makeDateTimeInput(t("when"), "add-when", {
    onChange: () => scheduleEditAutosave(),
  });
  datesSection.appendChild(whenInput.container);

  const earliestInput = makeDateTimeInput(t("earliest"), "add-earliest", { onChange: scheduleEditAutosave });
  const inheritedHint = document.createElement("small");
  inheritedHint.className = "inherited-earliest";
  datesSection.append(earliestInput.container, inheritedHint);
  const earliestButton = document.createElement("button");
  earliestButton.type = "button";
  earliestButton.id = "add-earliest-summon";
  earliestButton.className = "field-summon-btn";
  earliestButton.textContent = "+ " + t("earliest");
  earliestButton.onclick = () => {
    revealedEarliest = true;
    syncVisibility();
    earliestInput.input.focus();
  };

  // Scheduled / deadline (combined date+time)
  const schedInput = makeDateTimeInput(t("scheduled"), "add-sched", {
    onChange: () => {
      syncVisibility();
      scheduleEditAutosave();
    },
  });
  datesSection.appendChild(schedInput.container);

  const schedSummonBtn = document.createElement("button");
  schedSummonBtn.type = "button";
  schedSummonBtn.className = "field-summon-btn";
  schedSummonBtn.textContent = t("summonScheduled");
  schedSummonBtn.addEventListener("click", () => {
    revealedSched = true;
    syncVisibility();
    schedInput.input.focus();
  });

  const deadInput = makeDateTimeInput(t("deadlineField"), "add-dead", {
    onChange: () => {
      syncVisibility();
      scheduleEditAutosave();
    },
  });
  datesSection.appendChild(deadInput.container);

  const deadSummonBtn = document.createElement("button");
  deadSummonBtn.type = "button";
  deadSummonBtn.className = "field-summon-btn";
  deadSummonBtn.textContent = t("summonDeadline");
  deadSummonBtn.addEventListener("click", () => {
    revealedDead = true;
    syncVisibility();
    deadInput.input.focus();
  });

  // Keep each repeat control beside its date.
  const repeatSelect = makeRepeatField("add-repeat", false);
  attachPatterns(repeatSelect.select, whenInput.input, scheduleEditAutosave);
  const repeatSummonRow = makeRepeatSummonRow(t("summonRepeat"), () => { revealedRepeat = true; syncVisibility(); repeatSelect.select.focus(); });
  const yearsLabel = document.createElement("label");
  yearsLabel.className = "show-years";
  const showYears = document.createElement("input");
  showYears.type = "checkbox";
  showYears.id = "add-show-years";
  yearsLabel.append(showYears, t("showYears"));
  showYears.addEventListener("change", scheduleEditAutosave);
  whenInput.container.after(repeatSelect.container, repeatSummonRow, yearsLabel);

  const schedRepeatSelect = makeRepeatField("add-sched-repeat", true);
  attachPatterns(schedRepeatSelect.select, schedInput.input, scheduleEditAutosave);
  schedInput.container.after(schedRepeatSelect.container);
  const schedRepeatSummonRow = document.createElement("button");
  schedRepeatSummonRow.type = "button";
  schedRepeatSummonRow.className = "field-summon-btn";
  schedRepeatSummonRow.textContent = t("summonSchedRepeat");
  schedRepeatSummonRow.addEventListener("click", () => { revealedSchedRepeat = true; syncVisibility(); schedRepeatSelect.select.focus(); });

  const deadRepeatSelect = makeRepeatField("add-dead-repeat", true);
  attachPatterns(deadRepeatSelect.select, deadInput.input, scheduleEditAutosave);
  deadInput.container.after(deadRepeatSelect.container);
  const deadRepeatSummonRow = document.createElement("button");
  deadRepeatSummonRow.type = "button";
  deadRepeatSummonRow.className = "field-summon-btn";
  deadRepeatSummonRow.textContent = t("summonDeadRepeat");
  deadRepeatSummonRow.addEventListener("click", () => { revealedDeadRepeat = true; syncVisibility(); deadRepeatSelect.select.focus(); });

  const datesSummonRow = document.createElement("div");
  datesSummonRow.className = "field-summon-row";
  const whenSummonBtn = document.createElement("button");
  whenSummonBtn.id = "add-when-summon";
  whenSummonBtn.type = "button";
  whenSummonBtn.className = "field-summon-btn";
  whenSummonBtn.textContent = t("summonWhen");
  whenSummonBtn.onclick = () => {
    revealedWhen = true;
    syncVisibility();
    whenInput.input.focus();
  };
  datesSummonRow.append(whenSummonBtn, earliestButton, schedSummonBtn, deadSummonBtn, schedRepeatSummonRow, deadRepeatSummonRow);
  const reminderFields = makeReminderFields();
  datesSummonRow.append(reminderFields.button);
  datesSection.append(reminderFields.container, datesSummonRow);

  // Priority (summoned on demand)
  const priorityGroup = makePriorityStepper();
  metadataSection.appendChild(priorityGroup.container);

  // Description (body text)
  const descriptionWrapper = document.createElement("div");
  descriptionWrapper.className = "add-field";
  const descriptionLabel = document.createElement("label");
  descriptionLabel.className = "add-label";
  descriptionLabel.htmlFor = "add-description";
  descriptionLabel.textContent = t("description");
  const bodyTextarea = document.createElement("textarea");
  bodyTextarea.id = "add-description";
  bodyTextarea.className = "description-textarea";
  bodyTextarea.rows = 2;
  bodyTextarea.addEventListener("input", scheduleEditAutosave);
  descriptionWrapper.append(descriptionLabel, bodyTextarea);
  metadataSection.appendChild(descriptionWrapper);

  const descriptionSummonBtn = document.createElement("button");
  descriptionSummonBtn.type = "button";
  descriptionSummonBtn.className = "field-summon-btn";
  descriptionSummonBtn.textContent = t("summonDescription");
  descriptionSummonBtn.addEventListener("click", () => {
    revealedDescription = true;
    syncVisibility();
    bodyTextarea.focus();
  });

  const etiketterSummonBtn = document.createElement("button");
  etiketterSummonBtn.type = "button";
  etiketterSummonBtn.className = "field-summon-btn";
  etiketterSummonBtn.textContent = t("summonTags");
  etiketterSummonBtn.addEventListener("click", () => {
    revealedTags = true;
    syncVisibility();
    tagPicker.focus();
  });

  const prioritySummonBtn = document.createElement("button");
  prioritySummonBtn.type = "button";
  prioritySummonBtn.className = "field-summon-btn";
  prioritySummonBtn.textContent = t("summonPriority");
  prioritySummonBtn.addEventListener("click", () => {
    revealedPriority = true;
    syncVisibility();
  });

  const checkboxSection = document.createElement("div");
  checkboxSection.className = "add-field edit-checkboxes";
  const checklistButton = document.createElement("button");
  checklistButton.type = "button";
  checklistButton.className = "field-summon-btn summon-checklist";
  checklistButton.textContent = "+ " + t("sectionChecklist");
  checklistButton.onclick = () => addChecklistItem(checkboxSection);
  detailButtons.append(projectSummary, projectActions, etiketterSummonBtn, statusButton);
  optionButtons.append(descriptionSummonBtn, prioritySummonBtn, checklistButton, locationButton);
  form.append(checkboxSection, destination.container, destination.dialog, moreOptions);

  // Reuse the live controls so dates, checklist edits and draft bindings survive
  // switching between an area and an ordinary heading.
  const advanced = document.createElement("div");
  advanced.className = "area-advanced add-section";
  const areaLocation = document.createElement("button");
  areaLocation.type = "button";
  areaLocation.className = "field-summon-btn area-location";
  areaLocation.onclick = () => destination.open();
  destination.container.before(areaLocation);
  const homes = new Map<HTMLElement, Comment>();
  function areaLayout(enabled: boolean) {
    addPanelEl!.classList.toggle("editing-area", enabled);
    areaLocation.hidden = !enabled || destination.container.style.display !== "none";
    if (enabled) {
      const source = documents.get(editingSourceFile);
      const parent = source?.doc.headings.find(h => h.line.number === editingLine)?.parent;
      const owner = parent && source?.entries.find(e => e.sourceLineNumber === parent.line.number);
      const file = editingSourceFile || singleName || "Mediant.org";
      areaLocation.textContent = t("moveTo") + " · " + file + (owner ? " › " + visibleTitle(owner) : "");
    }
    if (enabled && !homes.size) {
      moreOptions.insertBefore(advanced, optionButtons);
      for (const field of [detailButtons, tagPicker.container, taskState.container, waitingFor.container,
        datesSection, priorityGroup.container,
        checkboxSection]) {
        const home = document.createComment("editor field");
        field.before(home);
        homes.set(field, home);
        advanced.append(field);
      }
    } else if (!enabled && homes.size) {
      for (const [field, home] of homes) home.replaceWith(field);
      homes.clear();
      advanced.remove();
    }
  }

  function updateOptionsSummary() {
    const fields = area.checked ? [
      taskState.select.value && taskState.select.selectedOptions[0]?.textContent,
      whenInput.input.value && t("when"),
      earliestInput.input.value && t("earliest"),
      schedInput.input.value && t("scheduled"),
      deadInput.input.value && t("deadlineField"),
    ].filter(Boolean) : [];
    summary.textContent = [t("moreOptions"), ...fields].join(" · ");
  }
  form.addEventListener("input", updateOptionsSummary);

  const syncVisibility = (): void => {
    const isTodo = !!taskState.select.value;
    showStatus(isTodo || taskState.select.disabled || revealedStatus);
    const hasSchedDate = hasParsedDate(schedInput.input);
    const hasDeadDate = hasParsedDate(deadInput.input);
    const scheduledPattern = hasSchedDate && !!schedRepeatSelect.select.dataset.rule;
    const deadlinePattern = hasDeadDate && !!deadRepeatSelect.select.dataset.rule;
    for (const [field, simpleOnly] of [
      [repeatSelect.select, false], [schedRepeatSelect.select, hasDeadDate],
      [deadRepeatSelect.select, hasSchedDate],
    ] as const) {
      for (const option of field.querySelectorAll<HTMLOptionElement>("option[data-pattern]")) {
        option.disabled = option.hidden = simpleOnly || field.dataset.simple === "true" ||
          (option.value === "custom" && !option.selected);
      }
    }
    const hasRepeat = repeatSelect.select.value !== "";
    const hasSchedRepeat = schedRepeatSelect.select.value !== "";
    const hasDeadRepeat = deadRepeatSelect.select.value !== "";
    const showSched = !deadlinePattern && (hasSchedDate || revealedSched);
    const showDead = !scheduledPattern && (hasDeadDate || revealedDead);
    const showWhen = revealedWhen || !!bindings.when || !!whenInput.input.value;
    const showRepeat = showWhen && (hasRepeat || revealedRepeat);
    const showSchedRepeat = showSched && (hasSchedRepeat || revealedSchedRepeat);
    const showDeadRepeat = showDead && (hasDeadRepeat || revealedDeadRepeat);
    const creatingArea = addPanelEl!.classList.contains("new-area");
    areaChoice.container.style.display = creatingArea ? "" : "none";
    optionButtons.style.display = creatingArea ? "none" : "";
    const editingArea = editingLine !== null && area.checked;
    areaLayout(editingArea);
    updateOptionsSummary();
    areaOption.hidden = creatingArea || !area.value;
    titleInput.placeholder = t(creatingArea ? "areaName" : "titlePlaceholder");
    titleInput.setAttribute("aria-label", t(creatingArea ? "areaName" : "title"));
    if (creatingArea && destination.container.parentElement !== moreOptions) {
      moreOptions.append(destination.container);
      const defined = new Set(entries.map(e => e.areaTag));
      areaTags.replaceChildren();
      for (const tag of collectAllTags()) {
        if (defined.has(tag)) continue;
        const option = document.createElement("option");
        option.value = tag;
        areaTags.append(option);
      }
    }
    if (!creatingArea && destination.container.parentElement === moreOptions) {
      form.insertBefore(destination.container, destination.dialog);
    }
    areaCaption.textContent = t("area") + " · #" + area.value;
    syncDetailsSection(detailsSection, isTodo);
    if (creatingArea) detailsSection.querySelector(".add-section-label")!.textContent = t("newArea");
    updateProjectLabel();
    changeProject.textContent = t(project.active ? "removeProjectStatus" : "makeProject");
    changeProject.disabled = project.disabled;
    mode.container.hidden = !project.active;
    syncProjectHints();
    if (editingArea) {
      detailsSection.querySelector(".add-section-label")!.textContent = t("area");
      titleInput.placeholder = t("areaName");
      titleInput.setAttribute("aria-label", t("areaName"));
    } else if (project.active) detailsSection.querySelector(".add-section-label")!.textContent = t(editingLine === null ? "newProject" : "editProject");
    const showEarliest = revealedEarliest || !!earliestInput.input.value;
    earliestInput.container.style.display = showEarliest ? "" : "none";
    earliestButton.style.display = showEarliest ? "none" : "";
    waitingFor.container.style.display = isTodo && taskState.select.value === "WAITING" ? "" : "none";
    whenSummonBtn.style.display = showWhen ? "none" : "";
    whenInput.container.style.display = showWhen ? "" : "none";
    yearsLabel.style.display = !isTodo && isAnnual(repeatValue(repeatSelect.select)) ? "" : "none";
    repeatSelect.container.style.display = showRepeat ? "" : "none";
    repeatSummonRow.style.display = showWhen && !showRepeat ? "" : "none";
    schedInput.container.style.display = showSched ? "" : "none";
    schedSummonBtn.style.display = !deadlinePattern && !showSched ? "" : "none";
    schedRepeatSelect.container.style.display = showSchedRepeat ? "" : "none";
    schedRepeatSummonRow.style.display = showSched && !showSchedRepeat ? "" : "none";
    deadInput.container.style.display = showDead ? "" : "none";
    deadSummonBtn.style.display = !scheduledPattern && !showDead ? "" : "none";
    deadRepeatSelect.container.style.display = showDeadRepeat ? "" : "none";
    deadRepeatSummonRow.style.display = showDead && !showDeadRepeat ? "" : "none";
    const hasTags = tagPicker.getTags().length > 0;
    const showTags = hasTags || revealedTags;
    const showPriority = editingPriority !== null || revealedPriority;
    const showDescription = creatingArea || editingArea || bodyTextarea.value.length > 0 || revealedDescription;
    tagPicker.container.style.display = showTags ? "" : "none";
    priorityGroup.container.style.display = showPriority ? "" : "none";
    descriptionWrapper.style.display = showDescription ? "" : "none";
    descriptionSummonBtn.hidden = showDescription;
    etiketterSummonBtn.hidden = showTags;
    prioritySummonBtn.hidden = showPriority;
    metadataSection.style.display = showDescription || showPriority ? "" : "none";
    refreshDateTimeInput(earliestInput);
    updateDateTimePreview(whenInput.input, whenInput.preview);
    updateDateTimePreview(schedInput.input, schedInput.preview);
    updateDateTimePreview(deadInput.input, deadInput.preview);
  };
  titleInput.addEventListener("input", () => {
    if (editingLine !== null) return scheduleEditAutosave();
    captureError.textContent = "";
    previewShorthand();
  });
  repeatSelect.select.addEventListener("change", () => {
    syncVisibility();
    scheduleEditAutosave();
  });
  schedRepeatSelect.select.addEventListener("change", () => {
    syncVisibility();
    scheduleEditAutosave();
  });
  deadRepeatSelect.select.addEventListener("change", () => {
    syncVisibility();
    scheduleEditAutosave();
  });
  tagPicker.onChange(scheduleEditAutosave);

  syncVisibility();

  const occurrenceMeta = document.createElement("div");
  occurrenceMeta.className = "occurrence-meta";
  occurrenceSection.appendChild(occurrenceMeta);

  const occurrenceState = document.createElement("div");
  occurrenceState.className = "occurrence-state";
  occurrenceSection.appendChild(occurrenceState);

  const occActions = document.createElement("div");
  occActions.className = "occurrence-actions";

  const skipCheckboxRow = document.createElement("label");
  skipCheckboxRow.className = "occurrence-toggle-row";
  const skipCheckbox = document.createElement("input");
  skipCheckbox.type = "checkbox";
  skipCheckbox.className = "occurrence-toggle-checkbox";
  const skipCheckboxText = document.createElement("span");
  skipCheckboxText.className = "occurrence-toggle-label";
  skipCheckboxText.textContent = t("skipThisOccurrence");
  skipCheckbox.addEventListener("change", () => void toggleOccurrenceSkipped());
  skipCheckboxRow.append(skipCheckbox, skipCheckboxText);

  const endSeriesCheckboxRow = document.createElement("label");
  endSeriesCheckboxRow.className = "occurrence-toggle-row";
  const endSeriesCheckbox = document.createElement("input");
  endSeriesCheckbox.type = "checkbox";
  endSeriesCheckbox.className = "occurrence-toggle-checkbox";
  const endSeriesCheckboxText = document.createElement("span");
  endSeriesCheckboxText.className = "occurrence-toggle-label";
  endSeriesCheckboxText.textContent = t("stopRepeatingAfter");
  endSeriesCheckbox.addEventListener("change", () => void toggleOccurrenceIsLast());
  endSeriesCheckboxRow.append(endSeriesCheckbox, endSeriesCheckboxText);

  const occMoveFieldsWrapper = document.createElement("div");
  occMoveFieldsWrapper.className = "occ-optional-fields";

  const occurrenceInputLabel = document.createElement("label");
  occurrenceInputLabel.className = "add-label";
  occurrenceInputLabel.htmlFor = "occurrence-move-input";
  occurrenceInputLabel.textContent = t("moveToDateTime");
  const occurrenceInput = document.createElement("input");
  occurrenceInput.type = "text";
  occurrenceInput.id = "occurrence-move-input";
  occurrenceInput.className = "add-input occurrence-input";
  const occurrencePreview = document.createElement("div");
  occurrencePreview.className = "datetime-preview occurrence-preview";
  occurrenceInput.addEventListener("input", () => {
    updateDateTimePreview(occurrenceInput, occurrencePreview, editingBaseDate ?? undefined);
    const value = parseOccurrenceOverrideInput(occurrenceInput.value, editingBaseDate);
    if (value) void applyOverride(value, { resetInput: false });
  });
  const overrideRow = withDatePicker(occurrenceInput, t("moveToDateTime"), () => {
    const entry = findEditingEntry();
    const ts = entry && selectedTimestamp(entry);
    if (!ts || !editingBaseDate) return { date: "", time: "" };
    const slot = occurrenceForSlot(ts, editingBaseDate);
    // A date-only move inherits the series time. Keep an explicit time
    // only when the occurrence had already been moved to another time.
    const time = slot.override?.kind === "shift" ? tsToTimeDisplay(slot)
      : slot.override?.kind === "reschedule" ? tsToTimeDisplay(slot.override) : "";
    return { date: formatYMD(slot.date), time };
  });

  const clearOverrideBtn = document.createElement("button");
  clearOverrideBtn.type = "button";
  clearOverrideBtn.className = "occurrence-btn occurrence-btn-secondary";
  clearOverrideBtn.textContent = t("undoMove");
  clearOverrideBtn.addEventListener("click", () => clearException("override"));

  occMoveFieldsWrapper.append(occurrenceInputLabel, overrideRow, occurrencePreview, clearOverrideBtn);
  occActions.append(skipCheckboxRow, endSeriesCheckboxRow);
  occurrenceSection.appendChild(occActions);

  const occNoteFieldsWrapper = document.createElement("div");
  occNoteFieldsWrapper.className = "occ-optional-fields";

  const noteLabel = document.createElement("label");
  noteLabel.className = "add-label";
  noteLabel.textContent = t("noteForOccurrence");

  const noteTextarea = document.createElement("input");
  noteTextarea.type = "text";
  noteTextarea.className = "occurrence-note";
  noteTextarea.addEventListener("input", () => {
    const text = noteTextarea.value.trim();
    if (text) void applyNote(text);
    else void clearException("note");
  });

  occNoteFieldsWrapper.append(noteLabel, noteTextarea);
  occurrenceSection.appendChild(occNoteFieldsWrapper);
  occurrenceSection.appendChild(occMoveFieldsWrapper);

  const occSummonRow = document.createElement("div");
  occSummonRow.className = "field-summon-row";

  const occCancelSummonBtn = document.createElement("button");
  occCancelSummonBtn.type = "button";
  occCancelSummonBtn.className = "field-summon-btn";
  occCancelSummonBtn.textContent = t("summonCancel");
  occCancelSummonBtn.addEventListener("click", () => {
    revealedOccCancel = true;
    refreshOccurrenceSection();
  });

  const occMoveSummonBtn = document.createElement("button");
  occMoveSummonBtn.type = "button";
  occMoveSummonBtn.className = "field-summon-btn";
  occMoveSummonBtn.textContent = t("summonMove");
  occMoveSummonBtn.addEventListener("click", () => {
    revealedOccMove = true;
    refreshOccurrenceSection();
    occurrenceInput.focus();
  });

  const occNoteSummonBtn = document.createElement("button");
  occNoteSummonBtn.type = "button";
  occNoteSummonBtn.className = "field-summon-btn";
  occNoteSummonBtn.textContent = t("summonNote");
  occNoteSummonBtn.addEventListener("click", () => {
    revealedOccNote = true;
    refreshOccurrenceSection();
    noteTextarea.focus();
  });

  occSummonRow.append(occNoteSummonBtn, occMoveSummonBtn, occCancelSummonBtn);
  occurrenceSection.appendChild(occSummonRow);

  const deleteBtn = document.createElement("button");
  deleteBtn.className = "add-delete-btn";
  deleteBtn.textContent = t("delete");
  deleteBtn.type = "button";
  deleteBtn.addEventListener("click", () => {
    if (editingLine === null) return;
    if (!deleteBtn.classList.contains("is-armed")) {
      armDeleteBtn();
      return;
    }
    disarmDeleteBtn();
    if (!findEditingEntry() || !canLeavePanel()) return;
    const source = editingContent();
    if (panelDraft) drafts.remove(panelDraft.id);
    void queueSourceSave(editingSourceFile, activeView === "inbox" ? deleteSubtree(source, editingLine) : deleteOrgBlockInSource(source, editingLine));
    closeInvalidatedEditPanel();
  });
  addPanelDeleteBtnEl = deleteBtn;

  const sourceBtn = document.createElement("button");
  sourceBtn.type = "button";
  sourceBtn.className = "add-source-btn";
  sourceBtn.textContent = t("goToSource");
  sourceBtn.onclick = () => {
    if (editingLine === null || recovering) return;
    const entry = findEditingEntry();
    if (!entry) return;
    closeAddPanel();
    if (activeView === "documents") {
      closeSearch();
      render(entry);
    } else {
      navigateView("documents", entry);
    }
  };

  const btnRow = document.createElement("div");
  btnRow.className = "add-btn-row";
  const fileButton = document.createElement("button");
  fileButton.type = "button";
  fileButton.className = "inbox-file";
  fileButton.onclick = () => {
    if (recovering) return;
    if (tagPicker.input.value.trim()) return tagPicker.focus();
    if (!panelOptions({ focusInvalid: true }) || hasInvalidDraft()) return;
    if (editingLine === null) return closeAddPanel();
    if (recoveryRequired) return alert(t("moveError"));
    applyPanelEdits();
    if (recovering || !findEditingEntry()) return;
    const line = editingLine;
    const origin = editingSourceFile;
    const selected = selectedDestination();
    if (!selected) return;
    const file = selected.file;
    // Our own edits can shift later headings. Match the same outline
    // position in the refreshed file, never a stale line number.
    const index = destination.outlineIndex();
    const target = refileDestinations().filter(t => t.file === file)[index];
    if (!target || target.label !== selected.label ||
        (file !== origin && targetSources.get(file) !== sourceContent(file))) {
      populateDestinations(null);
      alert(t("selectLocation"));
      return;
    }
    closeInvalidatedEditPanel();
    void moveHeading(origin, line, file, { kind: "move", parent: target.parent });
  };
  const closeArea = document.createElement("button");
  closeArea.type = "button";
  closeArea.className = "area-close field-summon-btn";
  closeArea.textContent = t("close");
  closeArea.onclick = cancelPanel;
  btnRow.append(deleteBtn, sourceBtn, closeArea, fileButton);
  form.appendChild(btnRow);

  addPanelEl.appendChild(form);
  addPanelEl.addEventListener("cancel", cancelPanel);
  addPanelEl.addEventListener("click", e => {
    if (e.target !== addPanelEl) return;
    if (addPanelEl?.classList.contains("new-area")) cancelPanel(e);
    else closeAddPanel();
  });
  document.body.append(addPanelEl);

  addPanelRefs = {
    populateDestinations, selectedDestination, captureDestination, destinationSnapshot,
    priorityGroup: priorityGroup.container,
    captureError,
    titleInput,
    setTitle(value) {
      titleInput.value = value;
      fitTitle?.();
    },
    reminderFields, area, areaChoice: areaChoice.input, waitingFor: waitingFor.input,
    taskState: taskState.select,
    earliest: earliestInput, when: whenInput,
    sched: schedInput,
    dead: deadInput,
    tagPicker,
    project, projectMode: mode.select, projectWarning, showYears, repeatSelect: repeatSelect.select,
    schedRepeatSelect: schedRepeatSelect.select,
    deadRepeatSelect: deadRepeatSelect.select,
    checkboxSection,
    syncVisibility, syncProjectHints,
    occurrenceSection,
    occurrenceMeta,
    occurrenceState,
    skipCheckboxRow,
    skipCheckbox,
    endSeriesCheckboxRow,
    endSeriesCheckbox,
    occurrenceInput,
    occurrencePreview,
    noteTextarea,
    bodyTextarea,
    clearOverrideBtn,
    datesSummonRow,
    moreOptions,
    repeatSummonRow,
    schedRepeatSummonRow,
    deadRepeatSummonRow,
    occCancelSummonBtn,
    occMoveSummonBtn,
    occNoteSummonBtn,
    occMoveFieldsWrapper,
    occNoteFieldsWrapper,
    occSummonRow,
  };
}

/**
 * Rebuild the checkbox editor UI inside the given container from
 * editingCheckboxItems. Each item gets a checkbox, editable text, and
 * a remove button. An "Add subtask" button at the bottom appends new items.
 */
function addChecklistItem(container: HTMLElement): void {
  editingCheckboxItems.push({ text: "", checked: false });
  rebuildCheckboxUI(container);
  container.querySelector<HTMLInputElement>(".edit-checkbox-row:last-of-type .edit-checkbox-text")?.focus();
}

function rebuildCheckboxUI(container: HTMLElement): void {
  container.innerHTML = "";

  if (!editingCheckboxItems.length) return;
  const heading = document.createElement("h2");
  heading.className = "add-section-title";
  heading.textContent = t("sectionChecklist");
  container.appendChild(heading);

  for (let ci = 0; ci < editingCheckboxItems.length; ci++) {
    const item = editingCheckboxItems[ci];
    const row = document.createElement("div");
    row.className = "edit-checkbox-row";
    if (item.checked) row.classList.add("checkbox-checked");

    const icon = document.createElement("div");
    icon.className = "checkbox-icon";
    icon.setAttribute("role", "checkbox");
    icon.setAttribute("aria-checked", String(item.checked));
    icon.addEventListener("click", () => {
      editingCheckboxItems[ci].checked = !editingCheckboxItems[ci].checked;
      row.classList.toggle("checkbox-checked", editingCheckboxItems[ci].checked);
      icon.setAttribute("aria-checked", String(editingCheckboxItems[ci].checked));
      text.classList.toggle("edit-checkbox-done", editingCheckboxItems[ci].checked);
      scheduleEditAutosave();
    });

    const text = document.createElement("input");
    text.type = "text";
    text.className = "edit-checkbox-text";
    text.value = item.text;
    if (item.checked) text.classList.add("edit-checkbox-done");
    text.addEventListener("input", () => {
      editingCheckboxItems[ci].text = text.value;
      scheduleEditAutosave();
    });
    text.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        editingCheckboxItems.splice(ci + 1, 0, { text: "", checked: false });
        rebuildCheckboxUI(container);
        const rows = container.querySelectorAll<HTMLElement>(".edit-checkbox-text");
        (rows[ci + 1] as HTMLInputElement | undefined)?.focus();
      } else if (e.key === "Backspace" && text.value === "") {
        e.preventDefault();
        editingCheckboxItems.splice(ci, 1);
        rebuildCheckboxUI(container);
        scheduleEditAutosave();
        const rows = container.querySelectorAll<HTMLElement>(".edit-checkbox-text");
        const target = ci > 0 ? rows[ci - 1] : rows[0];
        (target as HTMLInputElement | undefined)?.focus();
      }
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "edit-checkbox-remove";
    removeBtn.textContent = "\u00d7";
    removeBtn.title = "Remove item";
    removeBtn.setAttribute("aria-label", "Remove item");
    removeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      editingCheckboxItems.splice(ci, 1);
      rebuildCheckboxUI(container);
      scheduleEditAutosave();
    });

    row.append(icon, text, removeBtn);
    container.appendChild(row);
  }

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "edit-checkbox-add";
  addBtn.textContent = t("addSubtask");
  addBtn.onclick = () => addChecklistItem(container);
  container.appendChild(addBtn);

}

function makeSelect(label: string, id: string, options: { value: string; label: string }[]): { container: HTMLElement; select: HTMLSelectElement } {
  const container = document.createElement("div");
  container.className = "add-field";

  const lbl = document.createElement("label");
  lbl.className = "add-label";
  lbl.htmlFor = id;
  lbl.textContent = label;

  const select = document.createElement("select");
  select.id = id;
  select.className = "add-input add-select";
  for (const opt of options) {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    select.appendChild(o);
  }

  container.append(lbl, select);
  return { container, select };
}

function makeTagPicker(label: string, id: string): TagPicker {
  const container = document.createElement("div");
  container.className = "add-field";

  const lbl = document.createElement("label");
  lbl.className = "add-label";
  lbl.htmlFor = id;
  lbl.textContent = label;

  const wrapper = document.createElement("div");
  wrapper.className = "tag-picker";

  const pillsEl = document.createElement("div");
  pillsEl.className = "tag-picker-pills";

  const input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.className = "tag-picker-input";
  input.autocomplete = "off";

  const dropdown = document.createElement("div");
  dropdown.className = "tag-picker-dropdown";

  wrapper.append(pillsEl, input, dropdown);
  wrapper.addEventListener("click", () => input.focus());
  container.append(lbl, wrapper);

  let selected: string[] = [];
  let activeOptionIndex = -1;
  let selectActiveOption: (() => void) | null = null;
  let onChange: (() => void) | null = null;

  const notifyChange = (): void => {
    onChange?.();
  };

  function updateActiveOption(nextIndex: number): void {
    const options = Array.from(dropdown.querySelectorAll<HTMLElement>(".tag-picker-option"));
    if (options.length === 0) {
      activeOptionIndex = -1;
      selectActiveOption = null;
      return;
    }
    activeOptionIndex = ((nextIndex % options.length) + options.length) % options.length;
    options.forEach((opt, idx) => {
      const isActive = idx === activeOptionIndex;
      opt.classList.toggle("is-active", isActive);
      opt.setAttribute("aria-selected", isActive ? "true" : "false");
    });
    selectActiveOption = options[activeOptionIndex].dataset.selectIndex
      ? optionActions[Number(options[activeOptionIndex].dataset.selectIndex)] ?? null
      : null;
  }

  let optionActions: Array<() => void> = [];

  function renderPills(): void {
    pillsEl.innerHTML = "";
    for (const tag of selected) {
      const pill = document.createElement("span");
      pill.className = "tag-picker-pill";

      const text = document.createElement("span");
      text.textContent = `#${tag}`;

      const remove = document.createElement("button");
      remove.className = "tag-picker-pill-x";
      remove.textContent = "×";
      remove.type = "button";
      remove.addEventListener("click", () => {
        selected = selected.filter(t => t !== tag);
        renderPills();
        showDropdown();
        notifyChange();
      });

      pill.append(text, remove);
      pillsEl.appendChild(pill);
    }
  }

  function showDropdown(): void {
    const query = input.value.trim().toLowerCase();
    const allTags = collectAllTags().filter(t => !selected.includes(t));
    let matches: string[];
    if (query) {
      const prefix = allTags.filter(t => t.toLowerCase().startsWith(query));
      const contains = allTags.filter(t => !t.toLowerCase().startsWith(query) && t.toLowerCase().includes(query));
      matches = [...prefix, ...contains];
    } else {
      matches = allTags;
    }

    dropdown.innerHTML = "";
    optionActions = [];
    for (const tag of matches) {
      const opt = document.createElement("div");
      opt.className = "tag-picker-option";
      opt.textContent = `#${tag}`;
      const select = (): void => {
        selected.push(tag);
        input.value = "";
        renderPills();
        showDropdown();
        notifyChange();
      };
      opt.dataset.selectIndex = String(optionActions.push(select) - 1);
      opt.addEventListener("mousedown", (e) => {
        e.preventDefault(); // keep focus on input
        select();
      });
      dropdown.appendChild(opt);
    }

    // Show "add new" option if query doesn't match existing and isn't already selected
    if (query && !collectAllTags().some(t => t.toLowerCase() === query) && !selected.some(t => t.toLowerCase() === query)) {
      const addOpt = document.createElement("div");
      addOpt.className = "tag-picker-option tag-picker-option-new";
      addOpt.textContent = t("addTagOption", { tag: input.value.trim() });
      const select = (): void => {
        selected.push(input.value.trim());
        input.value = "";
        renderPills();
        showDropdown();
        notifyChange();
      };
      addOpt.dataset.selectIndex = String(optionActions.push(select) - 1);
      addOpt.addEventListener("mousedown", (e) => {
        e.preventDefault();
        select();
      });
      dropdown.appendChild(addOpt);
    }

    const hasOptions = dropdown.children.length > 0;
    dropdown.style.display = hasOptions ? "block" : "none";
    if (!hasOptions) {
      activeOptionIndex = -1;
      selectActiveOption = null;
      return;
    }
    updateActiveOption(activeOptionIndex >= 0 ? activeOptionIndex : 0);
  }

  input.addEventListener("focus", showDropdown);
  input.addEventListener("input", showDropdown);
  input.addEventListener("blur", () => {
    dropdown.style.display = "none";
    activeOptionIndex = -1;
    selectActiveOption = null;
  });

  // Backspace on empty input removes last pill
  input.addEventListener("keydown", (e) => {
    if (e.key === "Backspace" && !input.value && selected.length > 0) {
      selected.pop();
      renderPills();
      showDropdown();
      notifyChange();
      return;
    }
    if (e.key === "ArrowDown") {
      if (dropdown.children.length > 0) {
        e.preventDefault();
        updateActiveOption(activeOptionIndex + 1);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      if (dropdown.children.length > 0) {
        e.preventDefault();
        updateActiveOption(activeOptionIndex - 1);
      }
      return;
    }
    // Enter commits typed text as new tag
    if (e.key === "Enter") {
      if (selectActiveOption) {
        e.preventDefault();
        selectActiveOption();
        return;
      }
      const val = input.value.trim();
      if (val && !selected.some(t => t.toLowerCase() === val.toLowerCase())) {
        e.preventDefault();
        selected.push(val);
        input.value = "";
        renderPills();
        showDropdown();
        notifyChange();
      }
    }
  });

  return {
    container,
    input,
    getTags: () => [...selected],
    setTags: (tags: string[]) => {
      selected = [...tags];
      input.value = "";
      renderPills();
      dropdown.style.display = "none";
    },
    onChange: (callback: (() => void) | null) => {
      onChange = callback;
    },
    focus: () => { input.focus(); },
  };
}

function priorityToLevel(priority: "A" | "B" | "C" | null): number {
  if (priority === "A") return 3;
  if (priority === "B") return 2;
  if (priority === "C") return 1;
  return 0;
}

function levelToPriority(level: number): "A" | "B" | "C" | null {
  if (level >= 3) return "A";
  if (level === 2) return "B";
  if (level === 1) return "C";
  return null;
}

function priorityDisplay(priority: "A" | "B" | "C" | null): string {
  const level = priorityToLevel(priority);
  return level === 0 ? t("priorityNone") : "!".repeat(level);
}

function syncPriorityStepper(container: HTMLElement): void {
  const value = container.querySelector<HTMLElement>(".priority-stepper-value");
  const dec = container.querySelector<HTMLButtonElement>(".priority-stepper-dec");
  const inc = container.querySelector<HTMLButtonElement>(".priority-stepper-inc");
  const level = priorityToLevel(editingPriority);
  if (value) {
    value.textContent = priorityDisplay(editingPriority);
    value.dataset.priority = editingPriority ?? "";
  }
  if (dec) dec.disabled = level === 0;
  if (inc) inc.disabled = level === 3;
  if (dec) dec.setAttribute("aria-disabled", level === 0 ? "true" : "false");
  if (inc) inc.setAttribute("aria-disabled", level === 3 ? "true" : "false");
  container.classList.toggle("is-empty", level === 0);
}

function makePriorityStepper(): { container: HTMLElement } {
  const container = document.createElement("div");
  container.className = "add-field priority-stepper-field";

  const lbl = document.createElement("label");
  lbl.className = "add-label";
  lbl.textContent = t("priority");

  const controls = document.createElement("div");
  controls.className = "priority-stepper";

  const dec = document.createElement("button");
  dec.type = "button";
  dec.className = "priority-stepper-btn priority-stepper-dec";
  dec.textContent = "-";
  dec.setAttribute("aria-label", t("decreasePriority"));

  const value = document.createElement("span");
  value.className = "priority-stepper-value";
  value.setAttribute("aria-live", "polite");

  const inc = document.createElement("button");
  inc.type = "button";
  inc.className = "priority-stepper-btn priority-stepper-inc";
  inc.textContent = "+";
  inc.setAttribute("aria-label", t("increasePriority"));

  const changePriority = (delta: number): void => {
    const next = Math.max(0, Math.min(3, priorityToLevel(editingPriority) + delta));
    editingPriority = levelToPriority(next);
    syncPriorityStepper(container);
    scheduleEditAutosave();
  };
  dec.addEventListener("click", () => changePriority(-1));
  inc.addEventListener("click", () => changePriority(1));

  controls.append(dec, value, inc);
  container.append(lbl, controls);
  syncPriorityStepper(container);
  return { container };
}

function makeTextInput(label: string, id: string): { container: HTMLElement; input: HTMLInputElement } {
  const container = document.createElement("div");
  container.className = "add-field";

  const lbl = document.createElement("label");
  lbl.className = "add-label";
  lbl.htmlFor = id;
  lbl.textContent = label;

  const input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.className = "add-input";

  container.append(lbl, input);
  return { container, input };
}

function withDatePicker(input: HTMLInputElement, label: string, fallback?: () => { date: string; time: string }) {
  const wrap = document.createElement("div");
  wrap.className = "datetime-input-wrap";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "date-picker-button";
  button.title = t("chooseDate");
  button.setAttribute("aria-label", t("chooseDate") + " – " + label);
  button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17"
    fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
    <rect x="3" y="5" width="18" height="16" rx="3"/>
    <path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2M8 17h2"/>
  </svg>`;

  wrap.append(input, button);
  function readDate() {
    const base = fallback?.();
    return parseDateTime(input.value, base?.date)?.date || base?.date || "";
  }
  function chooseDate(iso: string) {
    const date = isoToDisplayDate(iso);
    if (!date) return;
    // Keep a valid trailing time even if the date being replaced is incomplete.
    const last = input.value.trim().split(/\s+/).at(-1) ?? "";
    const time = last ? parseDateTime(last)?.time : fallback?.().time;
    input.value = time ? date + " " + time : date;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  if (window.matchMedia("(pointer: coarse)").matches) {
    // Let iOS receive the actual tap over the icon.
    const picker = document.createElement("input");
    picker.type = "date";
    picker.className = "date-picker-direct";
    picker.tabIndex = -1;
    picker.setAttribute("aria-label", label);
    picker.min = "0100-01-01";
    picker.max = "9999-12-31";
    picker.addEventListener("pointerdown", () => { picker.value = readDate(); });
    picker.addEventListener("change", () => chooseDate(picker.value));
    button.addEventListener("click", () => {
      picker.value = readDate();
      picker.focus();
    });
    wrap.append(picker);
  } else {
    attachCalendar(button, readDate, chooseDate);
  }
  return wrap;
}

function makeReminderFields() {
  const container = document.createElement("div");
  container.className = "reminder-fields";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "field-summon-btn";
  button.id = "add-reminder";
  button.textContent = "+ " + t("reminder");
  type Raw = { target: string; date: string; amount: string; unit: string };
  const hint = document.createElement("small");
  const rows = new Map<HTMLElement, () => Raw>();
  let serial = 0;

  function select(options: Record<string, string>, value: string) {
    const field = document.createElement("select");
    field.className = "add-input";
    for (const [key, label] of Object.entries(options)) {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = label;
      field.append(option);
    }
    field.value = value;
    return field;
  }

  function add(raw: Raw) {
    const row = document.createElement("div");
    row.className = "reminder-row";
    const target = select({ absolute: t("onDate"), event: t("beforeEvent"), earliest: t("beforeEarliest"),
      scheduled: t("beforeScheduled"), deadline: t("beforeDeadline") }, raw.target);
    target.setAttribute("aria-label", t("reminder"));
    const date = makeDateTimeInput(t("reminder"), "reminder-date-" + serial++, { onChange: scheduleEditAutosave });
    date.input.value = raw.date;
    refreshDateTimeInput(date);
    const amount = document.createElement("input");
    amount.className = "add-input";
    amount.type = "text";
    amount.inputMode = "numeric";
    amount.value = raw.amount;
    amount.setAttribute("aria-label", t("leadTime"));
    const unit = select({ m: t("leadMinutes"), h: t("leadHours"), d: t("leadDays") }, raw.unit);
    unit.setAttribute("aria-label", t("leadTime"));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "field-summon-btn";
    remove.textContent = "×";
    remove.setAttribute("aria-label", t("removeReminder"));
    remove.onclick = () => {
      rows.delete(row);
      if (!rows.size) hint.remove();
      row.remove();
      scheduleEditAutosave();
    };
    function sync() {
      const absolute = target.value === "absolute";
      date.container.style.display = absolute ? "" : "none";
      amount.style.display = unit.style.display = absolute ? "none" : "";
    }
    target.onchange = () => { sync(); scheduleEditAutosave(); };
    amount.oninput = unit.onchange = scheduleEditAutosave;
    rows.set(row, () => ({ target: target.value, date: date.input.value, amount: amount.value, unit: unit.value }));
    row.append(target, amount, unit, remove, date.container);
    if (rows.size === 1) {
      hint.textContent = (pushConfigured() ? pushEnabled() : notificationsEnabled())
        ? t("customReminders") : t("customReminders") + " · " + t("settings") + " → " + t("enableNotifications");
      container.append(hint);
    }
    container.append(row);
    sync();
    return date.input;
  }

  button.onclick = () => {
    add({ target: "absolute", date: "", amount: "1", unit: "d" }).focus();
    rememberPanel();
  };
  return {
    container, button,
    snapshot: () => Array.from(rows.values(), read => read()),
    reset(values: Raw[] = []) {
      rows.clear();
      container.replaceChildren();
      values.forEach(add);
    },
    read(focus: boolean) {
      const rules: Reminder[] = [];
      for (const [row, read] of rows) {
        const { target, date, amount, unit } = read();
        const parsed = parseDateTime(date);
        const value = target === "absolute" ? (parsed ? parsed.date + " " + parsed.time : "")
          : target + " -" + amount + unit;
        const rule = parseReminders(value);
        if (!rule || rule.length !== 1) {
          if (focus) row.querySelector<HTMLInputElement>(target === "absolute" ? ".datetime-text-input" : "input")?.focus();
          return null;
        }
        rules.push(rule[0]);
      }
      return rules;
    },
  };
}

function makeDateTimeInput(
  label: string,
  id: string,
  options: { onChange?: () => void } = {},
): DateTimeInput {
  const container = document.createElement("div");
  container.className = "add-field";

  const lbl = document.createElement("label");
  lbl.className = "add-label";
  lbl.htmlFor = id;
  lbl.textContent = label;

  const input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.className = "add-input datetime-text-input";

  const preview = document.createElement("div");
  preview.className = "datetime-preview";

  input.addEventListener("input", () => {
    updateDateTimePreview(input, preview);
    options.onChange?.();
  });

  container.append(lbl, withDatePicker(input, label), preview);
  return { container, input, preview };
}

function formatPreviewDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const dt = new Date(year, month - 1, day);
  if (!Number.isFinite(dt.getTime())) return "";
  const dayName = DAY_ABBREVS[dt.getDay()];
  const monthName = MONTH_ABBREVS[dt.getMonth()];
  return `${dayName} ${formatDayNumber(day)} ${monthName} ${year}`;
}

function formatDateTimePreview(raw: string, fallbackDate?: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const parsed = parseDateTime(trimmed, fallbackDate);
  if (!parsed?.date) return "";

  const dateText = formatPreviewDate(parsed.date);
  if (!dateText) return "";
  return parsed.time ? `${dateText}, ${parsed.time}` : dateText;
}

function updateDateTimePreview(input: HTMLInputElement, preview: HTMLElement, fallbackDate?: string): void {
  const text = formatDateTimePreview(input.value, fallbackDate);
  preview.textContent = text;
  preview.classList.toggle("is-visible", text !== "");
}

function refreshDateTimeInput(field: DateTimeInput): void {
  updateDateTimePreview(field.input, field.preview);
}

function parseOccurrenceOverrideInput(raw: string, baseDate: string | null): string | null {
  const trimmed = raw.trim();
  const parsed = parseDateTime(trimmed, baseDate ?? undefined);
  if (!parsed || !parsed.date) return null;
  const timePart = parsed.time ? ` ${parsed.time}` : "";
  return `reschedule ${parsed.date}${timePart}`;
}

function isAnnual(repeat: string): boolean {
  const rule = parseRule(repeat);
  if (rule) return rule.frequency === "YEARLY" && rule.interval === 1;
  return ["+1y", "++1y", ".+1y"].includes(repeat);
}

interface BuildOrgOpts {
  areaTag?: string | null;
  isProject?: boolean;
  projectMode?: ProjectMode | null;
  showYears?: boolean;
  heading: string;
  tags: string;
  earliest?: string | null;
  reminders?: readonly Reminder[];
  waitingFor?: string;
  todoState?: TaskState;
  priority?: "A" | "B" | "C" | null;
  rule?: string | null;
  eventRule?: string | null;
  skipMissed?: boolean;
  date?: string;
  time?: string;
  repeater?: string | null;
  schedDate?: string;
  schedTime?: string;
  schedRepeater?: string | null;
  deadDate?: string;
  deadTime?: string;
  deadRepeater?: string | null;
  checkboxItems?: { text: string; checked: boolean }[];
  body?: string;
}

// Keep explicitly authored rules intact. A new weekly choice matching
// the start weekday needs only an ordinary Org repeater.
function eventRepeat(value: string, date: string, original?: string) {
  const rule = parseRule(value);
  if (!rule) return { repeater: value, rule: null };
  if (value !== original && rule.frequency === "WEEKLY" && !rule.months.length &&
    rule.days.length === 1 && rule.days[0].weekday === new Date(date + "T12:00").getDay()) {
    return { repeater: "+" + rule.interval + "w", rule: null };
  }
  return { repeater: null, rule: value };
}

function makeTs(date: string, time: string | undefined, repeater: string | null | undefined): string {
  const d = new Date(date + "T00:00:00");
  const dayAbbrev = DAY_ABBREVS[d.getDay()];
  const timeStr = time ? ` ${time}` : "";
  const repStr = repeater ? ` ${repeater}` : "";
  return `<${date} ${dayAbbrev}${timeStr}${repStr}>`;
}

function panelFields(opts: BuildOrgOpts): EntryFields {
  const tags = opts.tags.split(",").map(t => t.trim()).filter(Boolean);
  return { status: opts.todoState ?? "",
    title: opts.heading, priority: opts.priority ? "[#" + opts.priority + "]" : "",
    tags: tags.length ? ":" + tags.join(":") + ":" : "", body: opts.body ?? "", boxes: opts.checkboxItems ?? [],
    rule: opts.rule, eventRule: opts.eventRule, skipMissed: opts.skipMissed,
    areaTag: opts.areaTag, earliest: opts.earliest, reminders: opts.reminders, waitingFor: opts.waitingFor,
    isProject: opts.isProject, projectMode: opts.projectMode,
    showYears: opts.showYears,
    when: opts.date ? makeTs(opts.date, opts.time, opts.repeater) : "",
    scheduled: opts.schedDate ? makeTs(opts.schedDate, opts.schedTime, opts.schedRepeater) : "",
    deadline: opts.deadDate ? makeTs(opts.deadDate, opts.deadTime, opts.deadRepeater) : "" };
}

function panelOptions(opts: { focusInvalid: boolean }): BuildOrgOpts | null {
  if (!addPanelRefs) return null;
  const refs = addPanelRefs;
  const todoState = TASK_STATES.find(state => state === refs.taskState.value);
  const heading = editingLine === null && shorthand ? shorthand.heading : refs.titleInput.value.trim();
  if (editingLine === null && shorthand && !shorthand.valid) {
    if (opts.focusInvalid) {
      refs.captureError.textContent = t("invalidCapture");
      refs.titleInput.focus();
    }
    return null;
  }
  const entry = editingLine === null ? null : findEditingEntry();
  if (!heading && (!entry || visibleTitle(entry))) {
    if (opts.focusInvalid) refs.titleInput.focus();
    return null;
  }
  let areaTag = refs.area.value ? (refs.area.checked ? refs.area.value : null) : undefined;
  if (addPanelEl?.classList.contains("new-area")) {
    areaTag = refs.areaChoice.value.trim() || suggestedAreaTag(heading);
    const duplicate = entries.some(entry => entry.areaTag === areaTag);
    if (!isOrgTag(areaTag) || duplicate) {
      if (opts.focusInvalid) {
        refs.captureError.textContent = t(duplicate ? "areaConflict" : "areaPrompt");
        refs.moreOptions.open = true;
        refs.areaChoice.focus();
      }
      return null;
    }
  }
  const tagsVal = refs.tagPicker.getTags().join(", ");
  const body = (editingLine === null ? refs.bodyTextarea.value.trim() : refs.bodyTextarea.value) || undefined;

  const readDateTime = (input: HTMLInputElement): { date: string; time: string } | null => {
    const raw = input.value.trim();
    if (!raw) return { date: "", time: "" };
    const parsed = parseDateTime(raw);
    if (!parsed) {
      if (opts.focusInvalid) input.focus();
      return null;
    }
    return parsed;
  };

  const checkboxItems = editingCheckboxItems.filter(ci => ci.sourceIndex !== undefined || ci.text.trim() !== "");
  const earliest = readDateTime(refs.earliest.input);
  if (!earliest || earliest.time.includes("-")) {
    refs.earliest.preview.textContent = t("earliestHint");
    refs.earliest.preview.classList.add("is-visible");
    if (opts.focusInvalid) refs.earliest.input.focus();
    return null;
  }
  const active = readDateTime(refs.when.input);
  const scheduled = readDateTime(refs.sched.input);
  const deadline = readDateTime(refs.dead.input);
  const rules = refs.reminderFields.read(opts.focusInvalid);
  if (!rules || !active || !scheduled || !deadline) return null;
  const repeat = repeatValue(refs.repeatSelect);
  const event = eventRepeat(repeat, active.date, entry ? dateForSlot(entry, "when")?.rule?.raw : undefined);
  const sched = scheduled.date ? repeatValue(refs.schedRepeatSelect) : "";
  const dead = deadline.date ? repeatValue(refs.deadRepeatSelect) : "";
  const pattern = sched || dead;
  const rule = parseRule(pattern.replace(/^\+\+/, ""));
  if (rule) {
    if (scheduled.date && deadline.date) return null;
    const plan = scheduled.date ? scheduled : deadline;
    const old = entry?.planning[0]?.timestamp;
    if (old?.taskRule?.raw !== rule.raw || old.date !== plan.date) {
      const first = nextTaskDate(rule, plan.date, plan.time?.split("-")[0] || null, { inclusive: true });
      if (!first) return null;
      plan.date = first;
    }
  }
  return {
    heading,
    tags: tagsVal,
    areaTag,
    earliest: [earliest.date, earliest.time].filter(Boolean).join(" ") || null,
    reminders: rules,
    waitingFor: refs.taskState.value === "WAITING" ? refs.waitingFor.value.trim() : undefined,
    todoState,
    priority: editingPriority,
    date: active.date, time: active.time, repeater: event.repeater,
    isProject: refs.project.disabled ? undefined : refs.project.active,
    projectMode: refs.projectMode.disabled ? undefined : (refs.projectMode.value || null) as ProjectMode | null,
    showYears: !todoState && isAnnual(repeat) ? refs.showYears.checked : entry?.showYears,
    rule: rule?.raw ?? null,
    eventRule: active.date ? event.rule : null,
    skipMissed: !!rule && pattern.startsWith("++"),
    schedDate: scheduled.date,
    schedTime: scheduled.time,
    schedRepeater: rule ? null : sched,
    deadDate: deadline.date,
    deadTime: deadline.time,
    deadRepeater: rule ? null : dead,
    checkboxItems,
    body,
  };
}

function readPanelFields() {
  const opts = panelOptions({ focusInvalid: false });
  if (!opts) return null;
  const fields = panelFields(opts);
  const dates = [];
  for (const row of extraDates) {
    const start = row.field.input.value.trim();
    const parsed = start ? parseDateTime(start) : null;
    if (start && !parsed) return null;
    const end = row.end && start ? parseDateTime(row.end.input.value.trim()) : null;
    if (row.end && parsed && (!end || end.date < parsed.date)) return null;
    let opening: string | undefined;
    let rule: string | null | undefined;
    if (row.repeat && (start !== row.initial || repeatValue(row.repeat) !== row.initialRepeat)) {
      const repeat = eventRepeat(repeatValue(row.repeat), parsed?.date ?? "", row.initialRepeat);
      opening = parsed ? makeTs(parsed.date, parsed.time, repeat.repeater) : "";
      rule = parsed ? repeat.rule : null;
    }
    const closing = end && row.end!.input.value !== row.initialEnd ? makeTs(end.date, end.time, null) : undefined;
    if (opening !== undefined || closing !== undefined) dates.push({ key: row.key, start: opening, end: closing, rule });
  }
  return { ...fields, dates };
}

function sourceContent(file: string): string {
  const save = sourceSaves.get(file);
  return save?.pending ?? save?.inFlight ?? sources.get(file)?.content ?? "";
}

function restoreFocusAfterPanelClose(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && addPanelEl?.contains(active)) {
    active.blur();
  }
}

function pendingDraft(draft: Draft) {
  return [...sourceSaves.values()].some(save => save.drafts.has(draft));
}

function savePanelSource(updated: string): Promise<boolean> {
  if (recovering && panelDraft) {
    panelDraft.working = updated;
    drafts.put(panelDraft);
    rememberPanel();
    return Promise.resolve(true);
  }
  const saving = queueSourceSave(editingSourceFile, updated, panelDraft);
  if (panelDraft && pendingDraft(panelDraft) && !drafts.items.has(panelDraft.id)) rememberPanel();
  return saving;
}

function queueSourceSave(file: string, updated: string, draft?: Draft): Promise<boolean> {
  const existing = sourceSaves.get(file);
  if (updated === sourceContent(file)) return existing?.promise ?? Promise.resolve(true);
  if (exceedsLimit(updated)) {
    if (draft) {
      draft.failed = true;
      if (draft === panelDraft && draft.line !== null && !recovering) {
        const h = parseDocument(updated).headings.find(h => h.line.number === draft.line);
        if (h) {
          draft.working = updated.slice(h.line.start, h.sectionEnd);
          editingLine = 1;
          recovering = true;
        }
      }
      rememberPanel(true);
    }
    alert("Source exceeds the 4 MB limit.");
    return Promise.resolve(false);
  }

  const save: SourceSave = existing ?? { pending: null, inFlight: null, promise: null, drafts: new Set() };
  if (draft) save.drafts.add(draft);
  save.pending = updated;
  sourceSaves.set(file, save);
  save.promise ??= drainSourceSaves(file, save);
  renderSourceAgenda();
  return save.promise;
}

async function drainSourceSaves(file: string, save: SourceSave): Promise<boolean> {
  try {
    while (sourceSaves.get(file) === save && save.pending !== null) {
      const updated = save.pending;
      save.pending = null;
      save.inFlight = updated;
      // A capture has its own draft per Enter. Later captures may be queued
      // while this write is in flight, and must survive if the next PUT fails.
      const captures = [...save.drafts].filter(draft => draft.line === null);
      if (!await persistSource(file, updated, save)) {
        if (sourceSaves.get(file) === save) {
          invalidateSourceSave(file, false);
          renderSourceAgenda();
        }
        return false;
      }
      if (sourceSaves.get(file) !== save) return false;
      save.inFlight = null;
      for (const capture of captures) {
        if (capture.submitted && capture.submitted !== JSON.stringify(capture.form)) continue;
        save.drafts.delete(capture);
        drafts.remove(capture.id);
      }
      // A newer queued version includes the earlier edits. Only acknowledge
      // the final version, and never clear an incomplete form on a late PUT.
      const earlier = save.pending !== null ? parseDocument(updated) : null;
      for (const draft of save.drafts) {
        if (draft.line === null) continue;
        if (draft.file === file && !draft.copying) {
          const h = earlier?.headings.find(h => h.line.number === draft.line);
          const section = earlier ? h && { start: h.line.start, end: h.sectionEnd }
            : sections.get(file)?.get(draft.line);
          if (section) {
            draft.original = updated.slice(section.start, section.end);
            draft.version = revision(file);
          }
        }
        if (save.pending !== null || draft.incomplete || (draft.submitted && draft.submitted !== JSON.stringify(draft.form))) {
          if (drafts.items.has(draft.id)) drafts.put(draft);
          continue;
        }
        if (draft === panelDraft && draft.form) initialCapture = JSON.stringify(draft.form);
        drafts.remove(draft.id);
      }
    }
    return sourceSaves.get(file) === save;
  } finally {
    if (sourceSaves.get(file) === save) {
      sourceSaves.delete(file);
      renderDrafts();
    }
  }
}

function invalidateSourceSave(file: string, external = true): void {
  if (documentReturn?.file === file) documentReturn = undefined;
  if (agendaReturn?.file === file) agendaReturn = undefined;
  const save = sourceSaves.get(file);
  const editing = editingLine !== null && editingSourceFile === file;
  if (editing) rememberPanel(true);
  for (const draft of save?.drafts ?? []) {
    draft.failed = true;
    drafts.put(draft, true);
  }
  sourceSaves.delete(file);
  if (editing && !recovering) {
    if (external) closeInvalidatedEditPanel();
    else if (panelDraft?.working) {
      editingLine = 1;
      recovering = true;
      updateDraftActions();
    }
  }
  renderDrafts();
}

function scheduleEditAutosave(): void {
  applyPanelEdits();
  rememberPanel();
}

function applyPanelEdits(): void {
  if (editingLine === null) return;
  if (!addPanelEl?.classList.contains("is-editing")) return;
  const fields = readPanelFields();
  if (!fields) return;
  const source = editingContent();
  const entry = findEditingEntry();
  if (!entry || !previousDraft) return;
  const selected = selectedTimestamp(entry);
  const oldChoices = entryDates(entry);
  const dates = [];
  for (const { key, start, end, rule } of fields.dates) {
    const offset = oldChoices.find(c => c.ts.seriesKey === key)?.ts.offset;
    if (offset === undefined) return;
    dates.push({ offset, start, end, rule });
  }
  const boxes = editingCheckboxItems.filter(ci => ci.sourceIndex !== undefined || ci.text.trim() !== "");
  let mapOffset: (offset: number) => number | undefined = offset => offset;
  const updated = editEntryFields(source, editingLine, fields, previousDraft, {
    visibleTitle: true, locale: getLocale(),
    dates,
    when: dateForSlot(entry, "when")?.offset,
    scheduled: dateForSlot(entry, "scheduled")?.offset, deadline: dateForSlot(entry, "deadline")?.offset,
    boxes: boxes.map(b => b.sourceIndex), onMap: map => { mapOffset = map; },
  });
  if (updated === source) return;
  void savePanelSource(updated);
  if (!recovering) offerCompletedIdeas(entry, updated);
  const after = findEditingEntry();
  if (!after) return;
  const choices = entryDates(after);
  const retained = new Set(oldChoices.map(c => mapOffset(c.ts.offset!)));
  for (const slot of ["when", "scheduled", "deadline"] as const) {
    const old = dateForSlot(entry, slot);
    const mapped = old && mapOffset(old.offset!);
    const retainedChoice = choices.find(c => c.ts.offset === mapped);
    const added = choices.find(c => c.slot === slot && !retained.has(c.ts.offset));
    bindings[slot] = retainedChoice?.ts.seriesKey ?? added?.ts.seriesKey;
  }
  const current = selectedTimestamp(after);
  extraDates = extraDates.filter(row => {
    const old = oldChoices.find(c => c.ts.seriesKey === row.key);
    const mapped = old && mapOffset(old.ts.offset!);
    const kept = choices.find(c => c.ts.offset === mapped);
    if (!kept) {
      row.elements.forEach(el => el.remove());
      return false;
    }
    row.key = kept.ts.seriesKey!;
    if (row.repeat && kept.ts.raw !== old?.ts.raw && row.field.input.value === row.initial) {
      row.field.input.value = tsToDateTimeDisplay(kept.ts);
      refreshDateTimeInput(row.field);
    }
    row.initial = row.field.input.value;
    row.initialRepeat = row.repeat ? repeatValue(row.repeat) : undefined;
    row.initialEnd = row.end?.input.value;
    return true;
  });
  if (editingBaseDate && (selected?.seriesKey !== current?.seriesKey || selected?.rule?.raw !== current?.rule?.raw
    || selected?.taskRule?.raw !== current?.taskRule?.raw)) {
    editingBaseDate = null;
    addPanelEl.classList.remove("has-occurrence");
  }
  if (dateForSlot(entry, "when") && !bindings.when) addPanelRefs!.syncVisibility();
  const when = dateForSlot(after, "when");
  if (when && dateForSlot(entry, "when")?.raw !== when.raw) {
    const input = addPanelRefs!.when.input;
    if (fields.when === previousDraft.when) input.value = tsToDateTimeDisplay(when);
  }
  // Date controls can change the text of an inline timestamp.
  if (fields.body === previousDraft.body && entry.body !== after.body) {
    addPanelRefs!.bodyTextarea.value = after.body;
  }
  const title = visibleTitle(after);
  if (addPanelRefs!.titleInput.value.trim() !== title) addPanelRefs!.setTitle(title);
  boxes.forEach((b, i) => {
    b.sourceIndex = i;
    if (after.checkboxItems[i] && b.text.trimEnd() !== after.checkboxItems[i].text) {
      b.text = after.checkboxItems[i].text;
      const fields = addPanelRefs!.checkboxSection.querySelectorAll<HTMLInputElement>(".edit-checkbox-text");
      const field = fields[editingCheckboxItems.indexOf(b)];
      if (field) field.value = b.text;
    }
  });
  disarmDeleteBtn();
  previousDraft = readPanelFields();
}

function formatRepeaterValue(repeater?: OrgRepeater | null): string {
  return repeater ? `${repeater.mark}${repeater.value}${repeater.unit}` : "";
}

/** Return the entry currently open in the edit panel. */
function findEditingEntry() {
  if (recovering && panelDraft?.working !== undefined) {
    return projectEntries(parseDocument(panelDraft.working), editingSourceFile).find(e => e.sourceLineNumber === editingLine);
  }
  return entries.find(e => e.sourceFile === editingSourceFile && e.sourceLineNumber === editingLine);
}

function confirmProjectClosure(sourceFile: string, sourceLine: number): boolean {
  const project = projects.project(sourceFile, sourceLine);
  if (!project || isClosedTask(project.entry.todo)) return true;
  const children = project.subprojects.filter(child => child.todo !== "MAYBE" && !isClosedTask(child.todo)).length;
  return !(project.openCount || children) || window.confirm(t("closeProjectWarning", { n: project.openCount, m: children }));
}

async function toggleDone(sourceLine: number, sourceFile: string, offset?: number): Promise<void> {
  if (!confirmProjectClosure(sourceFile, sourceLine)) return;
  const before = projects.project(sourceFile, sourceLine)?.entry;
  const updated = toggleDoneInSource(sourceContent(sourceFile), sourceLine, offset, getLocale());
  const saving = queueSourceSave(sourceFile, updated);
  if (before) offerCompletedIdeas(before, updated);
  await saving;
}

// Only offer a move after an actual transition to DONE. Repeating plans may
// advance instead. Use the refreshed snapshot because editing can shift lines.
function offerCompletedIdeas(before: OrgEntry, updated: string) {
  if (!before.isProject || isClosedTask(before.todo)) return;
  const file = before.sourceFile;
  const project = projects.project(file, before.sourceLineNumber);
  if (project?.entry.todo !== "DONE" || !project.somedayCount || sourceContent(file) !== updated) return;
  const doc = documents.get(file)!.doc;
  const headings = new Map(doc.headings.map(h => [h.line.number, h]));
  let end = 0;
  const ideas = project.actions.filter(a => {
    if (a.todo !== "MAYBE") return false;
    const h = headings.get(a.sourceLineNumber)!;
    if (h.line.start < end) return false; // included in the enclosing idea
    end = h.subtreeEnd;
    return true;
  });
  offerPossibilities(project, ideas, lines => {
    if (sourceContent(file) !== updated) return alert(t("possibilityMoveError"));
    let result: string;
    try {
      result = moveSubtreesToRoot(doc, lines);
    } catch {
      return alert(t("possibilityMoveError"));
    }
    void queueSourceSave(file, result);
  });
}

async function toggleCheckbox(parentSourceLine: number, index: number, sourceFile: string): Promise<void> {
  await queueSourceSave(sourceFile, toggleCheckboxInSource(sourceContent(sourceFile), parentSourceLine, index));
}

// Only the fields controlled by shorthand need a baseline. Removing a marker
// restores the date picked in the calendar or a value entered by hand.
function captureBaseline() {
  const r = addPanelRefs!;
  return {
    status: r.taskState.value, waitingFor: r.waitingFor.value, priority: editingPriority,
    tags: r.tagPicker.getTags(), when: r.when.input.value,
    earliest: r.earliest.input.value, sched: r.sched.input.value, dead: r.dead.input.value,
  };
}
let previewedTitle = "";
let shorthandBase: ReturnType<typeof captureBaseline> | undefined;
let shorthand: ReturnType<typeof captureFields> | undefined;

function resetShorthand() {
  previewedTitle = addPanelRefs!.titleInput.value;
  shorthandBase = undefined;
  shorthand = undefined;
  closeWaitingSuggestions();
  addPanelRefs!.captureError.textContent = "";
}

function suggestedAreaTag(name: string) {
  return name.trim().toLowerCase().replace(/[^\p{L}\p{N}_@#%]+/gu, "_").replace(/^_+|_+$/g, "");
}

function previewShorthand() {
  const r = addPanelRefs!;
  previewedTitle = r.titleInput.value;
  if (addPanelEl?.classList.contains("new-area")) {
    r.areaChoice.placeholder = suggestedAreaTag(previewedTitle);
    return;
  }
  const fields = captureFields(previewedTitle);
  if (!fields.shorthand && !shorthandBase) return;
  const base = shorthandBase ?? captureBaseline();
  shorthandBase = fields.shorthand ? base : undefined;
  shorthand = fields.shorthand ? fields : undefined;
  const planned = fields.dates.has(":e") || fields.dates.has(":s") || fields.dates.has(":d");
  r.taskState.value = fields.status || base.status || (planned ? "TODO" : "");
  r.waitingFor.value = fields.waitingFor ?? base.waitingFor;
  const priority = fields.priority ?? base.priority;
  if (priority !== editingPriority) {
    editingPriority = priority;
    syncPriorityStepper(r.priorityGroup);
  }
  const tags = [...new Set([...base.tags, ...fields.tags])];
  if (tags.join(",") !== r.tagPicker.getTags().join(",")) {
    const query = r.tagPicker.input.value;
    r.tagPicker.setTags(tags);
    r.tagPicker.input.value = query;
  }
  for (const [slot, marker] of [["when", ":a"], ["earliest", ":e"], ["sched", ":s"], ["dead", ":d"]] as const) {
    const date = fields.dates.get(marker);
    r[slot].input.value = date ? [isoToDisplayDate(date.date), date.time].filter(Boolean).join(" ") : base[slot] ?? "";
  }
  r.syncVisibility();
}

function commitShorthand() {
  if (!shorthand?.valid) return;
  addPanelRefs!.setTitle(shorthand.heading);
  resetShorthand();
  rememberPanel();
}

function submitCapture() {
  const r = addPanelRefs!;
  if (!r.titleInput.value.trim() || (panelDraft && pendingDraft(panelDraft))) return;
  if (r.titleInput.value !== previewedTitle) previewShorthand();
  const opts = panelOptions({ focusInvalid: true });
  if (!opts || hasInvalidDraft()) return;
  if (r.tagPicker.input.value.trim()) return r.tagPicker.focus();
  rememberPanel(true);
  if (!queueCapture(opts)) return;
  if (opts.areaTag) return closeInvalidatedEditPanel();
  // The queue owns the submitted draft. Start a fresh one without closing
  // the dialog or waiting for disk/network acknowledgement.
  const parent = addingToProject ? r.selectedDestination() : undefined;
  openAddPanel(null, parent?.parent != null ? { kind: "child", parent } : undefined);
}

let addingToProject = false;
type CapturePreset = { parent?: Destination } & (
  { kind: "project" | "child" | "area" } | { kind: "member" | "someday"; tag: string } | { kind: "waiting"; name: string }
);

function loadDescription(field: HTMLTextAreaElement, value: string): void {
  field.value = value;
  field.rows = Math.max(2, value.split("\n", 10).length);
  // A caret at the end can leave only trailing blank lines visible on mobile.
  field.setSelectionRange(0, 0);
  field.scrollTop = 0;
}

function openAddPanel(prefillDate: string | null = null, preset?: CapturePreset): void {
  if (!addPanelEl || !addPanelRefs) return;
  disarmDeleteBtn();

  revealedWhen = !!prefillDate;
  revealedEarliest = false;
  revealedSched = false;
  revealedDead = false;
  revealedStatus = false;
  revealedTags = false;
  revealedPriority = false;
  revealedRepeat = false;
  revealedSchedRepeat = false;
  revealedDeadRepeat = false;
  revealedOccCancel = false;
  revealedOccMove = false;
  revealedOccNote = false;
  revealedDescription = false;
  editingLine = null;
  editingBaseDate = null;
  editingPriority = null;
  editingSlot = null;
  bindings = {};
  previousDraft = null;
  clearExtraDates();
  editingCheckboxItems = [];
  addPanelEl.classList.remove("is-editing");
  addPanelEl.classList.remove("has-occurrence");

  const refs = addPanelRefs;
  refs.moreOptions.open = false;
  addingToProject = preset?.kind === "child";
  refs.populateDestinations(preset?.parent);
  addPanelEl.classList.toggle("new-area", preset?.kind === "area");
  addPanelEl.setAttribute("aria-label", t(preset?.kind === "area" ? "newArea" : "addLabel"));
  refs.areaChoice.value = refs.areaChoice.placeholder = "";
  refs.area.value = "";
  refs.area.checked = !!refs.area.value;
  refs.projectMode.disabled = false;
  refs.projectMode.value = "";
  refs.project.disabled = false;
  refs.projectWarning.hidden = true;
  refs.project.active = preset?.kind === "project";
  refs.showYears.checked = false;
  refs.setTitle("");
  resetShorthand();
  refs.reminderFields.reset();
  refs.waitingFor.value = preset?.kind === "waiting" ? preset.name : "";
  refs.taskState.disabled = false;
  refs.taskState.options[0].hidden = false;
  refs.taskState.options[0].textContent = t("noStatus");
  refs.taskState.value = preset?.kind === "waiting" ? "WAITING"
    : preset?.kind === "someday" ? "MAYBE" : "";
  loadDescription(refs.bodyTextarea, "");
  refs.earliest.input.value = "";
  refs.when.input.value = isoToDisplayDate(prefillDate ?? "");
  refs.sched.input.value = "";
  refs.dead.input.value = "";
  refreshDateTimeInput(refs.earliest);
  refreshDateTimeInput(refs.when);
  refreshDateTimeInput(refs.sched);
  refreshDateTimeInput(refs.dead);
  refs.tagPicker.setTags(preset && "tag" in preset && preset.tag ? [preset.tag] : []);
  resetRepeatFields(refs);
  rebuildCheckboxUI(refs.checkboxSection);
  syncPriorityStepper(refs.priorityGroup);
  refs.syncVisibility();

  panelDraft = newDraft(INBOX, null);
  recovering = false;
  updateDraftActions();
  initialCapture = JSON.stringify(panelSnapshot());
  if (!addPanelEl.open) addPanelEl.showModal();
  addPanelEl.classList.add("is-open");
  refs.titleInput.focus();
  refs.titleInput.closest(".add-form")!.scrollTop = 0;
}

function tsToTimeDisplay(ts: { startTime: string | null; endTime: string | null }): string {
  if (!ts.startTime) return "";
  return ts.endTime ? `${ts.startTime}-${ts.endTime}` : ts.startTime;
}

function tsToDateTimeDisplay(ts: { date: string; startTime: string | null; endTime: string | null }): string {
  const d = isoToDisplayDate(ts.date);
  const t = tsToTimeDisplay(ts);
  return t ? `${d} ${t}` : d;
}

function openEditPanel(sourceLine: number, sourceFile: string, {
  baseDate = null, offset, draft, appearance,
}: { baseDate?: string | null; offset?: number; draft?: Draft; appearance?: string } = {}): void {
  if (!addPanelEl || !addPanelRefs) return;
  disarmDeleteBtn();

  revealedWhen = false;
  revealedEarliest = false;
  revealedSched = false;
  revealedDead = false;
  revealedStatus = false;
  revealedTags = false;
  revealedPriority = false;
  revealedRepeat = false;
  revealedSchedRepeat = false;
  revealedDeadRepeat = false;
  revealedOccCancel = false;
  revealedOccMove = false;
  revealedOccNote = false;
  revealedDescription = false;

  const entry = draft?.working !== undefined
    ? projectEntries(parseDocument(draft.working), sourceFile).find(e => e.sourceLineNumber === sourceLine)
    : entries.find(e => e.sourceFile === sourceFile && e.sourceLineNumber === sourceLine);
  if (!entry) return;

  recovering = !!draft;
  const section = sections.get(sourceFile)?.get(sourceLine);
  panelDraft = draft ?? { ...newDraft(sourceFile, sourceLine), version: revision(sourceFile),
    original: section && sourceContent(sourceFile).slice(section.start, section.end) };
  editingAppearance = appearance;
  editingLine = sourceLine;
  editingSourceFile = sourceFile;
  previousDraft = null;
  const choices = entryDates(entry);
  const clicked = choices.find(c => c.ts.offset === offset) ?? choices[0];
  editingSlot = clicked?.slot ?? null;
  bindings = {};
  for (const choice of choices) bindings[choice.slot] ??= choice.ts.seriesKey;
  if (clicked) bindings[clicked.slot] = clicked.ts.seriesKey;
  editingBaseDate = baseDate;
  editingPriority = entry.priority;
  addPanelEl.classList.add("is-editing");
  addPanelEl.classList.toggle("has-occurrence", baseDate !== null && !!(clicked?.ts.repeater || clicked?.ts.rule || clicked?.ts.taskRule));
  refreshOccurrenceSection({ resetOccurrenceInput: true });

  const refs = addPanelRefs;

  refs.moreOptions.open = false;
  refs.populateDestinations();

  addPanelEl.classList.remove("new-area");
  addPanelEl.setAttribute("aria-label", t("editHeading"));
  refs.area.value = entry.areaTag ?? "";
  refs.area.checked = !!entry.areaTag;
  refs.project.disabled = !!entry.projectConflict;
  refs.projectWarning.hidden = !entry.projectConflict;
  refs.project.active = entry.isProject;
  refs.projectMode.disabled = !!(entry.projectConflict || entry.projectModeConflict);
  refs.projectMode.value = entry.projectMode ?? "";
  refs.showYears.checked = !!entry.showYears;
  refs.setTitle(visibleTitle(entry));
  resetShorthand();
  refs.reminderFields.reset(entry.reminders?.map(rule => rule.target === "absolute"
    ? { target: rule.target, date: isoToDisplayDate(rule.date) + (rule.time ? " " + rule.time : ""), amount: "1", unit: "d" }
    : { target: rule.target, date: "", amount: String(rule.amount), unit: rule.unit }));
  const [earliestDay, earliestTime] = (entry.earliest ?? "").split(" ");
  refs.earliest.input.value = [isoToDisplayDate(earliestDay), earliestTime].filter(Boolean).join(" ");
  refs.waitingFor.value = entry.waitingFor ?? "";
  refs.taskState.disabled = !!entry.customStatus;
  refs.taskState.options[0].textContent = entry.customStatus ?? t("noStatus");
  refs.taskState.value = entry.todo ?? "";
  refs.tagPicker.setTags([...entry.localTags]);

  syncPriorityStepper(refs.priorityGroup);

  refs.when.input.value = "";
  refs.sched.input.value = "";
  refs.dead.input.value = "";
  resetRepeatFields(refs);
  clearExtraDates();
  disarmDeleteBtn();
  loadRepeatFields(entry, refs);
  const when = dateForSlot(entry, "when");
  const sched = dateForSlot(entry, "scheduled");
  const dead = dateForSlot(entry, "deadline");
  if (when) refs.when.input.value = tsToDateTimeDisplay(when);
  if (sched) refs.sched.input.value = tsToDateTimeDisplay(sched);
  if (dead) refs.dead.input.value = tsToDateTimeDisplay(dead);
  revealedSched = !!sched;
  revealedDead = !!dead;

  refreshDateTimeInput(refs.earliest);
  refreshDateTimeInput(refs.when);
  refreshDateTimeInput(refs.sched);
  refreshDateTimeInput(refs.dead);

  buildExtraDates(entry);

  // Populate checkbox items
  editingCheckboxItems = entry.checkboxItems.map((ci, sourceIndex) => ({ ...ci, sourceIndex }));
  rebuildCheckboxUI(refs.checkboxSection);

  // Populate description (body text)
  loadDescription(refs.bodyTextarea, entry.body);
  revealedDescription = entry.body.length > 0;

  previousDraft = readPanelFields();
  refs.syncVisibility();
  initialCapture = JSON.stringify(panelSnapshot());
  updateDraftActions();

  if (!addPanelEl.open) addPanelEl.showModal();
  addPanelEl.classList.add("is-open");
  highlightEditedTitle();
}

function isoToDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

// ── Occurrence exceptions ───────────────────────────────────────────

function entryDates(entry: OrgEntry) {
  return [...entry.timestamps.map(ts => ({ slot: "when" as const, ts })),
    ...entry.planning.map(p => ({ slot: p.kind, ts: p.timestamp }))]
    .sort((a, b) => (a.ts.offset ?? 0) - (b.ts.offset ?? 0));
}

function dateForSlot(entry: OrgEntry, slot: DateSlot) {
  return entryDates(entry).find(c => c.ts.seriesKey === bindings[slot])?.ts;
}

function selectedTimestamp(entry: OrgEntry) {
  return editingSlot && dateForSlot(entry, editingSlot);
}

// Primary fields stay in the capture form. Only duplicates and range ends
// need additional controls, each bound to its own source date across saves.
interface ExtraDate {
  key: string;
  field: DateTimeInput;
  repeat?: HTMLSelectElement;
  end?: DateTimeInput;
  initial: string;
  initialRepeat?: string;
  initialEnd?: string;
  elements: HTMLElement[];
}
let extraDates: ExtraDate[] = [];

function clearExtraDates() {
  for (const row of extraDates) row.elements.forEach(el => el.remove());
  extraDates = [];
}

function buildExtraDates(entry: OrgEntry) {
  const refs = addPanelRefs!;
  const primary = { when: refs.when, scheduled: refs.sched, deadline: refs.dead };
  const labels = { when: t("when"), scheduled: t("scheduled"), deadline: t("deadlineField") };
  const repeatAnchors = { when: refs.repeatSummonRow, scheduled: refs.schedRepeatSelect.parentElement!,
    deadline: refs.deadRepeatSelect.parentElement! };
  const all = entryDates(entry);
  let rangeCount = 0;
  for (const slot of ["when", "scheduled", "deadline"] as const) {
    const choices = all.filter(c => c.slot === slot);
    if (choices.length > 1 && slot === "scheduled") revealedSchedRepeat = true;
    if (choices.length > 1 && slot === "deadline") revealedDeadRepeat = true;
    choices.sort((a, b) => Number(b.ts.seriesKey === bindings[slot]) - Number(a.ts.seriesKey === bindings[slot]));
    let anchor = primary[slot].container;
    for (const [index, { ts }] of choices.entries()) {
      const closing = closingEndpoint(ts);
      if (!index && !closing) continue;
      const elements: HTMLElement[] = [];
      if (index === 1) anchor = repeatAnchors[slot];
      const id = "edit-" + slot + "-" + (index + 1);
      const field = index ? makeDateTimeInput(labels[slot], id, { onChange: scheduleEditAutosave }) : primary[slot];
      if (index) {
        field.input.value = tsToDateTimeDisplay(ts);
        refreshDateTimeInput(field);
        elements.push(field.container);
      }
      let end: DateTimeInput | undefined;
      if (closing) {
        end = makeDateTimeInput(t("rangeEnd"), rangeCount++ ? id + "-end" : "edit-range-end", { onChange: scheduleEditAutosave });
        end.input.value = tsToDateTimeDisplay(closing);
        refreshDateTimeInput(end);
        elements.push(end.container);
      }
      let repeat: HTMLSelectElement | undefined;
      if (index) {
        const control = makeRepeatField(id + "-repeat", slot !== "when");
        repeat = control.select;
        if (!closing && entry.timestamps.includes(ts)) attachPatterns(repeat, field.input, scheduleEditAutosave);
        setRepeatValue(repeat, ts);
        repeat.addEventListener("change", scheduleEditAutosave);
        const summon = makeRepeatSummonRow(t("summonRepeat"), () => {
          control.container.style.display = "";
          summon.style.display = "none";
          control.select.focus();
        });
        control.container.style.display = ts.repeater || ts.rule ? "" : "none";
        summon.style.display = ts.repeater || ts.rule ? "none" : "";
        elements.push(control.container, summon);
      }
      anchor.after(...elements);
      anchor = elements.at(-1)!;
      extraDates.push({ key: ts.seriesKey!, field, repeat, end, elements,
        initial: field.input.value, initialRepeat: repeat ? repeatValue(repeat) : undefined, initialEnd: end?.input.value });
    }
  }
}

function loadRepeatFields(entry: OrgEntry, refs: AddPanelRefs) {
  const simple = entry.planning.length > 1;
  refs.schedRepeatSelect.dataset.simple = refs.deadRepeatSelect.dataset.simple = String(simple);
  for (const [slot, select] of [["when", refs.repeatSelect], ["scheduled", refs.schedRepeatSelect],
    ["deadline", refs.deadRepeatSelect]] as const) {
    const ts = dateForSlot(entry, slot);
    if (ts) setRepeatValue(select, ts);
  }
}

function resetRepeatFields(refs: AddPanelRefs) {
  for (const field of [refs.repeatSelect, refs.schedRepeatSelect, refs.deadRepeatSelect]) {
    field.disabled = false;
    field.dataset.simple = "false";
    restoreRepeat(field, "");
  }
}

function setRepeatValue(select: HTMLSelectElement, ts: OrgEntry["timestamps"][number]) {
  // An unsupported or conflicting rule must survive unrelated edits.
  select.disabled = !!ts.ruleKey && !ts.rule && !ts.taskRule;
  if (ts.endDate) select.dataset.simple = "true";
  if (ts.taskRule) return restoreRepeat(select, (ts.skipMissed ? "++" : "") + ts.taskRule.raw);
  restoreRepeat(select, ts.rule?.raw ?? formatRepeaterValue(ts.repeater));
}

function nextOccurrenceBoundary(
  ts: OrgEntry["timestamps"][number] | OrgEntry["planning"][number]["timestamp"] | null,
  baseDate: string,
): string | null {
  if (ts?.rule || ts?.taskRule) {
    // The first excluded civil day suffices even for sparse patterns.
    return formatDateKey(stepDate(new Date(baseDate + "T12:00"), 1, "d"));
  }
  if (!ts?.repeater) return null;
  const [year, month, day] = baseDate.split("-").map(Number);
  const next = stepDate(new Date(year, month - 1, day, 0, 0, 0, 0), ts.repeater.value, ts.repeater.unit);
  return formatDateKey(next);
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatOccurrenceHeader(baseDate: string, base: { startTime: string | null; endTime: string | null } | null): string {
  const [y, m, d] = baseDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const dayName = DAY_ABBREVS[dt.getDay()];
  const monthName = MONTH_ABBREVS[dt.getMonth()];
  let out = `${dayName} ${formatDayNumber(dt.getDate())} ${monthName} ${y}`;
  if (base?.startTime) {
    out += base.endTime ? `, ${base.startTime}–${base.endTime}` : `, ${base.startTime}`;
  }
  return out;
}

function describeOverride(override: RecurrenceOverride, baseDate: string | null = null): string {
  if (override.kind === "cancelled") return "Skipped";
  if (override.kind === "shift") {
    const m = override.offsetMinutes;
    const sign = m >= 0 ? "+" : "-";
    const abs = Math.abs(m);
    if (abs % 1440 === 0) return `Moved ${sign}${abs / 1440}d`;
    if (abs % 60 === 0) return `Moved ${sign}${abs / 60}h`;
    return `Moved ${sign}${abs}m`;
  }
  // reschedule
  const sameDate = baseDate !== null && override.date === baseDate;
  let out = "Moved to";
  if (!sameDate) {
  const [y, mo, d] = override.date.split("-").map(Number);
    const dt = new Date(y, mo - 1, d);
    const dayName = DAY_ABBREVS[dt.getDay()];
    const monthName = MONTH_ABBREVS[dt.getMonth()];
    out += ` ${dayName} ${formatDayNumber(dt.getDate())} ${monthName}`;
  }
  if (override.startTime) {
    out += sameDate
      ? ` ${override.endTime ? `${override.startTime}–${override.endTime}` : override.startTime}`
      : override.endTime
        ? `, ${override.startTime}–${override.endTime}`
        : `, ${override.startTime}`;
  }
  return out;
}

function refreshOccurrenceSection(opts: { resetOccurrenceInput?: boolean } = {}): void {
  if (!addPanelRefs) return;
  const refs = addPanelRefs;
  if (editingLine === null || editingBaseDate === null) return;
  const entry = findEditingEntry();
  if (!entry) return;

  const base = selectedTimestamp(entry) ?? null;
  refs.occurrenceMeta.textContent = formatOccurrenceHeader(editingBaseDate, base);

  const ex: RecurrenceException | undefined = (base?.exceptions ?? entry.exceptions).get(editingBaseDate);
  const override = ex?.override ?? null;
  const note = ex?.note ?? null;
  const isSkipped = override?.kind === "cancelled";

  refs.occurrenceState.textContent = override
    ? describeOverride(override, editingBaseDate)
    : t("onSchedule");
  refs.occurrenceState.classList.toggle("is-modified", override !== null);

  refs.skipCheckbox.checked = isSkipped;
  const nextBaseKey = nextOccurrenceBoundary(base, editingBaseDate);
  const isSeriesLast = nextBaseKey !== null && base?.seriesUntil === nextBaseKey;
  refs.endSeriesCheckbox.checked = isSeriesLast;
  refs.endSeriesCheckbox.disabled = nextBaseKey === null;
  refs.clearOverrideBtn.textContent = t(isSkipped ? "undoCancellation" : "undoMove");
  refs.clearOverrideBtn.style.display = override ? "" : "none";

  const showCancel = revealedOccCancel || isSkipped || isSeriesLast;
  const showMove = revealedOccMove || override !== null;
  const showNote = revealedOccNote || note !== null;
  refs.skipCheckboxRow.style.display = showCancel ? "" : "none";
  refs.endSeriesCheckboxRow.style.display = showCancel && nextBaseKey !== null ? "" : "none";
  refs.occMoveFieldsWrapper.style.display = showMove ? "" : "none";
  refs.occNoteFieldsWrapper.style.display = showNote ? "" : "none";
  refs.occCancelSummonBtn.style.display = showCancel ? "none" : "";
  refs.occMoveSummonBtn.style.display = showMove ? "none" : "";
  refs.occNoteSummonBtn.style.display = showNote ? "none" : "";
  refs.occSummonRow.style.display = showCancel && showMove && showNote ? "none" : "";

  // Autosave stores parsed notes trimmed, so avoid normalizing a focused
  // textarea while the user is typing a space before the next word.
  if (document.activeElement !== refs.noteTextarea && refs.noteTextarea.value !== (note ?? "")) {
    refs.noteTextarea.value = note ?? "";
  }
  if (opts.resetOccurrenceInput) {
    refs.occurrenceInput.value = "";
    refs.occurrencePreview.textContent = "";
    refs.occurrencePreview.classList.remove("is-visible");
  }
}

function writeOccurrenceProperty(source: string, entry: OrgEntry, key: string, value: string | null) {
  const ts = selectedTimestamp(entry);
  if (!ts?.repeater && !ts?.rule && !ts?.taskRule) return source;
  const scoped = ts.hasScopedProperties || entryDates(entry).filter(c => c.ts.repeater || c.ts.rule || c.ts.taskRule).length > 1;
  const property = (scoped ? ts.seriesKey : "") + key;
  if (value !== null) return upsertProperty(source, entry, property, value);
  // A scoped empty value masks a legacy heading-wide setting for this series.
  const inherited = key === "SERIES-UNTIL" ? entry.seriesUntil :
    key.startsWith("EXCEPTION-NOTE-") ? entry.exceptions.get(key.slice(15))?.note : entry.exceptions.get(key.slice(10))?.override;
  return scoped && inherited ? upsertProperty(source, entry, property, "") : removeProperty(source, entry, property);
}

async function toggleOccurrenceSkipped(): Promise<void> {
  if (editingLine === null || editingBaseDate === null || !addPanelRefs) return;
  const entry = findEditingEntry();
  if (!entry) return;
  const baseSource = editingContent();
  const skip = addPanelRefs.skipCheckbox.checked;
  let updated = writeOccurrenceProperty(baseSource, entry, `EXCEPTION-${editingBaseDate}`, skip ? "cancelled" : null);
  const ts = selectedTimestamp(entry);
  const reset = skip && updated !== baseSource && entry.checkboxItems.length > 0 && entry.todo && !isClosedTask(entry.todo)
    && ts && entry.planning.some(p => p.timestamp === ts)
    && currentTaskOccurrence(ts)?.baseDate === editingBaseDate;
  if (reset) updated = resetTaskChecklist(updated, editingLine);
  const saving = savePanelSource(updated);
  if (reset && addPanelRefs) {
    const after = findEditingEntry();
    if (after) {
      if (addPanelRefs.titleInput.value === visibleTitle(entry)) addPanelRefs.setTitle(visibleTitle(after));
      for (const box of editingCheckboxItems) {
        if (box.sourceIndex === undefined) continue;
        const item = after.checkboxItems[box.sourceIndex];
        if (!item) continue;
        box.checked = item.checked;
        if (box.text === entry.checkboxItems[box.sourceIndex].text) box.text = item.text;
      }
      rebuildCheckboxUI(addPanelRefs.checkboxSection);
      if (previousDraft) previousDraft = { ...previousDraft, title: visibleTitle(after), boxes: after.checkboxItems };
      rememberPanel();
    }
  }
  await saving;
  refreshOccurrenceSection({ resetOccurrenceInput: true });
}

async function toggleOccurrenceIsLast(): Promise<void> {
  if (editingLine === null || editingBaseDate === null || !addPanelRefs) return;
  const entry = findEditingEntry();
  if (!entry) return;
  const nextBaseKey = nextOccurrenceBoundary(selectedTimestamp(entry) ?? null, editingBaseDate);
  if (nextBaseKey === null) return;
  const baseSource = editingContent();
  const updated = addPanelRefs.endSeriesCheckbox.checked
    ? writeOccurrenceProperty(baseSource, entry, "SERIES-UNTIL", nextBaseKey)
    : writeOccurrenceProperty(baseSource, entry, "SERIES-UNTIL", null);
  await savePanelSource(updated);
  refreshOccurrenceSection({ resetOccurrenceInput: true });
}

async function applyOverride(value: string, opts: { resetInput?: boolean } = {}): Promise<void> {
  if (editingLine === null || editingBaseDate === null) return;
  const entry = findEditingEntry();
  if (!entry) return;
  const updated = writeOccurrenceProperty(editingContent(), entry, `EXCEPTION-${editingBaseDate}`, value);
  await savePanelSource(updated);
  refreshOccurrenceSection({ resetOccurrenceInput: opts.resetInput ?? true });
}

async function applyNote(text: string): Promise<void> {
  if (editingLine === null || editingBaseDate === null) return;
  const entry = findEditingEntry();
  if (!entry) return;
  const updated = writeOccurrenceProperty(editingContent(), entry, `EXCEPTION-NOTE-${editingBaseDate}`, text);
  await savePanelSource(updated);
  refreshOccurrenceSection();
}

async function clearException(which: "override" | "note"): Promise<void> {
  if (editingLine === null || editingBaseDate === null) return;
  const entry = findEditingEntry();
  if (!entry) return;
  const key = which === "override"
    ? `EXCEPTION-${editingBaseDate}`
    : `EXCEPTION-NOTE-${editingBaseDate}`;
  const updated = writeOccurrenceProperty(editingContent(), entry, key, null);
  await savePanelSource(updated);
  refreshOccurrenceSection({ resetOccurrenceInput: which === "override" });
}

// Raw input survives validation failures. The working source is kept private
// so reopening an edit never replaces the live agenda or sends a request.
function panelSnapshot() {
  const r = addPanelRefs!;
  return {
    ...(editingLine === null && { destination: r.selectedDestination() ?? null, shorthandBase: shorthandBase && { ...shorthandBase } }),
    independentDates: true,
    earliest: r.earliest.input.value, reminders: r.reminderFields.snapshot(),
    waitingFor: r.waitingFor.value,
    status: r.taskState.value, title: r.titleInput.value, description: r.bodyTextarea.value,
    when: r.when.input.value, scheduled: r.sched.input.value, deadline: r.dead.input.value,
    dates: extraDates.map(row => ({ key: row.key, start: row.field.input.value,
      end: row.end?.input.value, repeat: row.repeat ? repeatValue(row.repeat) : undefined })),
    ...(addPanelEl?.classList.contains("new-area") && { areaChoice: r.areaChoice.value }),
    ...(r.area.value && { areaTag: r.area.value, declareArea: r.area.checked }),
    isProject: r.project.active, projectMode: r.projectMode.value,
    showYears: r.showYears.checked,
    repeat: [repeatValue(r.repeatSelect), repeatValue(r.schedRepeatSelect), repeatValue(r.deadRepeatSelect)],
    priority: editingPriority, tags: r.tagPicker.getTags(), tagQuery: r.tagPicker.input.value,
    checklist: editingCheckboxItems.map(item => ({ ...item })),
    ...(editingBaseDate && {
      base: editingBaseDate, move: r.occurrenceInput.value, note: r.noteTextarea.value,
      skipped: r.skipCheckbox.checked, last: r.endSeriesCheckbox.checked,
    }),
  };
}

// Only older drafts store a capture preset.
type PanelSnapshot = ReturnType<typeof panelSnapshot> & { type?: "todo" | "event" | "heading" };
interface Draft extends DraftRecord {
  file: string;
  line: number | null;
  form?: PanelSnapshot;
  destinationSnapshot?: DestinationSnapshot;
  quick?: string;
  // Only this heading and its own section are needed for offline editing.
  version?: string;
  original?: string;
  working?: string;
  offset?: number;
  failed?: boolean;
  incomplete?: boolean;
  copying?: boolean;
  submitted?: string;
}
let scope = "static";
const drafts = new DraftStore<Draft>(renderDrafts);
let panelDraft: Draft | undefined;
let recovering = false;
let initialCapture = "";

function newDraft(file: string, line: number | null): Draft {
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  return { id, updated: Date.now(), scope, file, line };
}

function revision(file: string) {
  const data = sources.get(file);
  return serverMode ? data?.version : data?.content;
}

function editingContent() {
  return recovering ? panelDraft!.working! : sourceContent(editingSourceFile);
}

function rememberPanel(immediate = false) {
  if (!addPanelEl?.open || !panelDraft || !addPanelEl.isConnected) return;
  // An unfinished marker keeps the raw title editable. Preserve fields the
  // user filled in elsewhere while that marker could not yet be transferred.
  if (shorthandBase && shorthand && !shorthand.valid) {
    const current = captureBaseline();
    if (!shorthand.status && !shorthand.dates.has(":e") && !shorthand.dates.has(":s") && !shorthand.dates.has(":d")) shorthandBase.status = current.status;
    if (!shorthand.waitingFor) shorthandBase.waitingFor = current.waitingFor;
    if (!shorthand.priority) shorthandBase.priority = current.priority;
    if (!shorthand.tags.length) shorthandBase.tags = current.tags;
    if (!shorthand.dates.has(":a")) shorthandBase.when = current.when;
    if (!shorthand.dates.has(":e")) shorthandBase.earliest = current.earliest;
    if (!shorthand.dates.has(":s")) shorthandBase.sched = current.sched;
    if (!shorthand.dates.has(":d")) shorthandBase.dead = current.dead;
  }
  const form = panelSnapshot();
  const draft = panelDraft;
  const serialized = JSON.stringify(form);
  if (!recovering && !pendingDraft(draft) && serialized === initialCapture) {
    drafts.remove(draft.id);
    return;
  }
  if (drafts.items.has(draft.id) && !pendingDraft(draft) && serialized === JSON.stringify(draft.form)) {
    if (immediate) drafts.flush();
    return;
  }
  if (editingLine !== null) {
    const section = recovering ? undefined : sections.get(draft.file)?.get(editingLine);
    if (section) draft.working = editingContent().slice(section.start, section.end);
    const entry = findEditingEntry();
    const offset = entry && selectedTimestamp(entry)?.offset;
    draft.offset = offset === undefined ? undefined : offset - (section?.start ?? 0);
  }
  if (editingLine === null) draft.destinationSnapshot = addPanelRefs!.destinationSnapshot();
  draft.form = form;
  draft.incomplete = hasInvalidDraft() || !!form.tagQuery;
  draft.updated = Date.now();
  drafts.put(draft, immediate);
  updateDraftActions();
}

function hasInvalidDraft(): boolean {
  const move = addPanelRefs!.occurrenceInput.value;
  if (editingBaseDate && move.trim() && !parseOccurrenceOverrideInput(move, editingBaseDate)) return true;
  return !readPanelFields() && (editingLine !== null || JSON.stringify(panelSnapshot()) !== initialCapture);
}

function canLeavePanel(): boolean {
  return !hasInvalidDraft() || window.confirm(t("discardInvalid"));
}

function restoreForm(form: PanelSnapshot) {
  const r = addPanelRefs!;
  if (editingLine === null && form.destination !== undefined) {
    const target = form.destination;
    const snapshot = panelDraft?.destinationSnapshot;
    const verified = target?.parent == null || (snapshot && ("content" in snapshot
      ? snapshot.content === sourceContent(target.file)
      : snapshot.version === sources.get(target.file)?.version && !sourceSaves.has(target.file)));
    r.populateDestinations(verified ? target : null);
  }
  if (form.areaChoice !== undefined) {
    r.areaChoice.value = form.areaChoice;
    r.areaChoice.placeholder = suggestedAreaTag(form.title);
  }
  if (form.areaTag) {
    r.area.value = form.areaTag;
    r.area.checked = !!form.declareArea;
  }
  r.project.active = form.isProject ?? r.project.active;
  r.projectMode.value = form.projectMode ?? r.projectMode.value;
  r.showYears.checked = form.showYears ?? false;
  r.setTitle(form.title);
  previewedTitle = form.title;
  if (form.reminders) r.reminderFields.reset(form.reminders);
  r.waitingFor.value = form.waitingFor ?? "";
  // Earlier event drafts carried a hidden default TODO and mapped planning to When.
  const legacyEvent = !form.independentDates && form.type === "event";
  r.taskState.value = legacyEvent ? "" : parseTaskState(form.status) ?? form.status;
  loadDescription(r.bodyTextarea, form.description);
  r.earliest.input.value = form.earliest ?? r.earliest.input.value;
  refreshDateTimeInput(r.earliest);
  r.when.input.value = form.when;
  r.sched.input.value = form.scheduled;
  r.dead.input.value = form.deadline;
  restoreRepeat(r.repeatSelect, form.repeat[0]);
  restoreRepeat(r.schedRepeatSelect, form.repeat[1]);
  restoreRepeat(r.deadRepeatSelect, form.repeat[2]);
  if (legacyEvent && !bindings.when && (bindings.scheduled || bindings.deadline)) {
    const slot = bindings.scheduled ? "sched" : "dead";
    r[slot].input.value = form.when;
    r.when.input.value = "";
    restoreRepeat(slot === "sched" ? r.schedRepeatSelect : r.deadRepeatSelect, form.repeat[0]);
    restoreRepeat(r.repeatSelect, "");
  }
  revealedWhen ||= !!r.when.input.value;
  for (const row of extraDates) {
    const saved = form.dates.find(date => date.key === row.key);
    if (!saved) continue;
    row.field.input.value = saved.start;
    refreshDateTimeInput(row.field);
    if (row.repeat) restoreRepeat(row.repeat, saved.repeat ?? "");
    if (row.end) {
      row.end.input.value = saved.end ?? "";
      refreshDateTimeInput(row.end);
    }
  }
  editingPriority = form.priority;
  syncPriorityStepper(r.priorityGroup);
  r.tagPicker.setTags(form.tags);
  r.tagPicker.input.value = form.tagQuery;
  editingCheckboxItems = form.checklist.map(item => ({ ...item }));
  rebuildCheckboxUI(r.checkboxSection);
  revealedTags ||= !!form.tagQuery;
  revealedSched ||= !!r.sched.input.value;
  revealedDead ||= !!r.dead.input.value;
  if (form.base) {
    revealedOccMove = !!form.move;
    revealedOccNote = !!form.note;
    r.occurrenceInput.value = form.move ?? "";
    updateDateTimePreview(r.occurrenceInput, r.occurrencePreview, form.base);
    refreshOccurrenceSection();
    r.noteTextarea.value = form.note ?? "";
  }
  r.syncVisibility();
}

function openDraft(draft: Draft) {
  if (addPanelEl?.open) return;
  if (draft.quick !== undefined) {
    openAddPanel();
    panelDraft = draft;
    recovering = true;
    addPanelRefs!.setTitle(draft.quick);
    delete draft.quick;
    previewShorthand();
    rememberPanel(true);
  } else if (draft.form) {
    if (draft.line === null) openAddPanel(null, draft.form.areaChoice !== undefined ? { kind: "area" } : undefined);
    else openEditPanel(1, draft.file, { baseDate: draft.form.base, offset: draft.offset, draft });
    panelDraft = draft;
    recovering = true;
    restoreForm(draft.form);
    if (draft.form.shorthandBase) {
      shorthandBase = draft.form.shorthandBase;
      previewShorthand();
    }
    updateDraftActions();
  }
  renderDrafts();
}

function needsCopy(draft: Draft) {
  if (draft.line === null) return false;
  const section = sections.get(draft.file)?.get(draft.line);
  return !section || draft.version !== revision(draft.file) ||
    draft.original !== sourceContent(draft.file).slice(section.start, section.end);
}

function updateDraftActions() {
  const area = addPanelEl?.querySelector<HTMLElement>(".draft-actions");
  if (!area) return;
  const draft = panelDraft;
  const warning = drafts.volatile && draft && drafts.items.has(draft.id);
  area.hidden = !recovering && !warning;
  addPanelDeleteBtnEl!.hidden = recovering;
  addPanelEl!.classList.toggle("is-recovering", recovering);
  if (!draft || area.hidden) return;
  const copy = needsCopy(draft);
  area.querySelector("span")!.textContent = [
    warning ? t("draftVolatile") : "",
    recovering ? t(copy ? "draftConflict" : draft.failed ? "draftFailed" : "unsavedDraft") : "",
  ].filter(Boolean).join(" ");
  const save = area.querySelector("button")!;
  const file = draft.line === null ? addPanelRefs!.selectedDestination()?.file
    : copy ? INBOX : draft.file;
  save.disabled = file !== undefined && sourceSaves.has(file);
  save.hidden = !recovering;
  save.textContent = t(copy ? "saveCopy" : draft.failed ? "retryDraft" : "save");
}

async function saveRecovered() {
  if (!recovering || !panelDraft || !addPanelEl) return;
  const draft = panelDraft;
  const area = addPanelEl.querySelector<HTMLElement>(".draft-actions")!;
  const opts = panelOptions({ focusInvalid: true });
  if (addPanelRefs!.tagPicker.input.value.trim()) {
    addPanelRefs!.tagPicker.focus();
    area.querySelector("span")!.textContent = t("draftTag");
    return;
  }
  if (!opts || hasInvalidDraft()) {
    area.querySelector("span")!.textContent = t("draftInvalid");
    return;
  }
  const copy = needsCopy(draft);
  const destination = draft.line === null ? addPanelRefs!.captureDestination() : undefined;
  const file = destination?.file ?? (copy ? INBOX : draft.file);
  if (sourceSaves.has(file)) return;
  let updated: string;
  if (draft.line === null) {
    if (!destination) return;
    const capture = captureAt(destination, opts);
    if (capture === null) return;
    updated = capture;
  } else {
    scheduleEditAutosave();
    if (!draft.working || !draft.original) return;
    if (copy) {
      const entry = findEditingEntry();
      if (!entry) return;
      // A new heading must not claim the original's identifiers.
      const section = removeProperty(removeProperty(draft.working, entry, "ID"), entry, "CUSTOM_ID");
      updated = appendAgendaItemToSource(sourceContent(file), section);
    } else {
      const restored = restoreSection(sourceContent(file), draft.line, draft.original, draft.working);
      if (restored === null) return;
      updated = restored;
    }
  }
  rememberPanel(true);
  const button = area.querySelector("button")!;
  button.disabled = true;
  draft.copying = copy;
  const snapshot = JSON.stringify(draft.form);
  draft.submitted = snapshot;
  const ok = await queueSourceSave(file, updated, draft);
  delete draft.submitted;
  button.disabled = false;
  if (panelDraft !== draft) return;
  if (ok && snapshot === JSON.stringify(panelSnapshot())) {
    drafts.remove(draft.id);
    closeInvalidatedEditPanel();
  } else updateDraftActions();
}

function renderDrafts() {
  updateDraftActions();
  document.querySelector(".drafts")?.remove();
  if (!agendaLoaded) return;
  const tray = document.createElement("aside");
  tray.className = "drafts";
  const items = [...drafts.items.values()].sort((a, b) => b.updated - a.updated);
  for (const draft of items) {
    if (draft === panelDraft || pendingDraft(draft)) continue;
    const row = document.createElement("div");
    const open = document.createElement("button");
    open.className = "draft-open";
    const title = draft.form?.title || draft.quick || draft.file || t("unsavedChanges");
    open.textContent = t("unsavedDraft") + " · " + title;
    open.title = t("resumeDraft");
    open.onclick = () => openDraft(draft);
    const discard = document.createElement("button");
    discard.className = "draft-discard";
    discard.textContent = t("discardDraft");
    discard.onclick = () => drafts.remove(draft.id);
    row.append(open, discard);
    tray.append(row);
  }
  if (!tray.childElementCount) return;
  if (drafts.volatile) tray.append(t("draftVolatile"));
  document.querySelector("#agenda")?.firstElementChild?.after(tray);
}

function flushDrafts() {
  rememberPanel();
  drafts.flush();
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushDrafts();
});
window.addEventListener("pagehide", flushDrafts);
window.addEventListener("beforeunload", event => {
  flushDrafts();
  if (sourceSaves.size || drafts.unsettled || (drafts.volatile && drafts.items.size)) {
    event.preventDefault();
    event.returnValue = true;
  }
});

function captureAt(target: Destination, opts: BuildOrgOpts): string | null {
  const source = sourceContent(target.file);
  const heading = formatCapture(panelFields(opts), 1);
  try {
    return appendAgendaItemToSource(source, heading, target.parent);
  } catch {
    alert(t("selectLocation"));
    return null;
  }
}

function queueCapture(opts: BuildOrgOpts): boolean {
  const target = addPanelRefs!.captureDestination();
  if (!target) return false;
  const updated = captureAt(target, opts);
  if (updated === null) return false;
  void queueSourceSave(target.file, updated, panelDraft);
  return true;
}

function cancelPanel(event: Event) {
  event.preventDefault();
  rememberPanel(true);
  closeInvalidatedEditPanel();
}

function closeAddPanel(): void {
  if (!addPanelEl) return;
  rememberPanel(true);
  if (editingLine === null && !recovering) {
    const opts = panelOptions({ focusInvalid: false });
    if (opts && !addPanelRefs!.tagPicker.input.value.trim() && !queueCapture(opts)) return;
  }
  closeInvalidatedEditPanel();
}

function closeInvalidatedEditPanel(): void {
  closeCalendar();
  if (!addPanelEl) return;
  disarmDeleteBtn();
  editingLine = null;
  editingBaseDate = null;
  highlightEditedTitle();
  addPanelEl.classList.remove("is-open");
  addPanelEl.classList.remove("is-editing");
  addPanelEl.classList.remove("has-occurrence");
  addPanelEl.querySelector<HTMLDialogElement>(".destination-picker[open]")?.close();
  if (addPanelEl.open) addPanelEl.close();
  panelDraft = undefined;
  recovering = false;
  renderDrafts();
  restoreFocusAfterPanelClose();
}


function armDeleteBtn(): void {
  if (!addPanelDeleteBtnEl) return;
  addPanelDeleteBtnEl.classList.add("is-armed");
  addPanelDeleteBtnEl.textContent = t(activeView === "inbox" ? "deleteSubtree" : "tapAgainToDelete");
  if (deleteArmedTimer !== null) clearTimeout(deleteArmedTimer);
  deleteArmedTimer = window.setTimeout(disarmDeleteBtn, 3000);
}

function disarmDeleteBtn(): void {
  if (deleteArmedTimer !== null) {
    clearTimeout(deleteArmedTimer);
    deleteArmedTimer = null;
  }
  if (!addPanelDeleteBtnEl) return;
  addPanelDeleteBtnEl.classList.remove("is-armed");
  addPanelDeleteBtnEl.textContent = t("delete");
}

function navigateWeek(direction: "prev" | "next" | "today"): void {
  const step = monthAhead ? MONTH_AHEAD_DAYS : 7;
  if (direction === "prev") {
    currentStart.setDate(currentStart.getDate() - step);
  } else if (direction === "next") {
    currentStart.setDate(currentStart.getDate() + step);
  } else {
    currentStart = todayMidnight();
  }
  render();
}

function toggleTagFilter(tag: string): void {
  toggleTag(activeTagFilters, tag);
  render();
}

function closeSearch(): void {
  document.querySelector<HTMLButtonElement>('.search-toggle[aria-expanded="true"]')?.click();
}

function clearFilters(): void {
  closeSearch();
  if (activeTagFilters.size === 0 && activePriorityFilter === null && activeTaskState === null) return;
  activeTaskState = null;
  activeTagFilters.clear();
  activePriorityFilter = null;
  render();
}

function togglePriorityFilter(priority: "A" | "B" | "C"): void {
  activePriorityFilter = activePriorityFilter === priority ? null : priority;
  render();
}

function toggleHideTags(): void {
  hideTags = !hideTags;
  localStorage.setItem("mediant-hide-tags", hideTags ? "true" : "false");
  render();
}

function toggleTimeGrid(): void {
  showTimeGrid = !showTimeGrid;
  localStorage.setItem("mediant-show-time-grid", String(showTimeGrid));
  render();
}

function toggleHideEmptyDays(): void {
  hideEmptyDays = !hideEmptyDays;
  localStorage.setItem("mediant-hide-empty-days", hideEmptyDays ? "true" : "false");
  render();
}

function toggleHideCompletedAndSkipped(): void {
  hideCompletedAndSkipped = !hideCompletedAndSkipped;
  localStorage.setItem("mediant-hide-completed", hideCompletedAndSkipped ? "true" : "false");
  render();
}

function toggleMonthAhead(): void {
  monthAhead = !monthAhead;
  localStorage.setItem("mediant-month-ahead", monthAhead ? "true" : "false");
  render();
}

function toggleHideDeadlines(): void {
  hideDeadlines = !hideDeadlines;
  localStorage.setItem("mediant-hide-deadlines", hideDeadlines ? "true" : "false");
  render();
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  return Boolean(el.closest("input, textarea, select, [contenteditable='true']"));
}

type ShortcutAction = View | "next" | "prev" | "today" | "add" | "search" | "time-grid" | "hide-empty-days" | "hide-completed" | "hide-deadlines" | "month-ahead" | "clear-filters";

const SHORTCUT_ACTIONS: Record<string, ShortcutAction> = {
  ...Object.fromEntries(views.map(([view], index) => [index + 1, view])),
  n: "next",
  p: "prev",
  t: "today",
  a: "add",
  q: "add",
  s: "search",
  g: "time-grid",
  h: "hide-empty-days",
  d: "hide-completed",
  u: "hide-deadlines",
  m: "month-ahead",
  x: "clear-filters",
};

function getShortcutAction(e: KeyboardEvent): ShortcutAction | null {
  return SHORTCUT_ACTIONS[e.key.toLowerCase()] ?? null;
}

// ── Bootstrap ────────────────────────────────────────────────────────

async function init(): Promise<void> {
  const mode = await probeServer();
  if (mode === "invalid-utf8") return;

  buildAddPanel();
  setupNavigation();
  startClockTicker();

  document.addEventListener("keydown", (e) => {
    if (refiling || !addPanelEl?.isConnected) return;
    if (e.key === "Escape") {
      if (e.defaultPrevented || e.isComposing) return;
      if (addPanelEl?.open) return cancelPanel(e);
      const menu = document.querySelector<HTMLDetailsElement>(".agenda-actions > details[open]");
      if (menu) {
        e.preventDefault();
        menu.open = false;
        menu.querySelector("summary")?.focus();
        return;
      }
      if (document.getElementById("agenda-search")) {
        e.preventDefault();
        closeSearch();
      }
      return;
    }
    const actionEl = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("[data-action]") : null;
    if (actionEl && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      actionEl.click();
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || isTypingTarget(e.target)) return;
    const action = getShortcutAction(e);
    if (action === "agenda" || action === "inbox" || action === "projects" || action === "areas" || action === "documents") {
      if (!agendaLoaded || addPanelEl.open || e.isComposing || e.defaultPrevented) return;
      e.preventDefault();
      navigateView(action);
      return;
    }
    const canSearch = action === "search" && activeView !== "inbox";
    if (activeView !== "agenda" && !canSearch && action !== "add") return;
    if (action === "next") {
      e.preventDefault();
      navigateWeek("next");
    } else if (action === "prev") {
      e.preventDefault();
      navigateWeek("prev");
    } else if (action === "today") {
      e.preventDefault();
      navigateWeek("today");
    } else if (action === "add" && agendaLoaded && !addPanelEl.open) {
      e.preventDefault();
      openAddPanel();
    } else if (canSearch && agendaLoaded && !addPanelEl?.open) {
      e.preventDefault();
      const input = document.getElementById("agenda-search");
      if (input) input.focus();
      else document.querySelector<HTMLButtonElement>(".search-toggle")?.click();
    } else if (action === "time-grid") {
      e.preventDefault();
      toggleTimeGrid();
    } else if (action === "hide-empty-days") {
      e.preventDefault();
      toggleHideEmptyDays();
    } else if (action === "hide-completed") {
      e.preventDefault();
      toggleHideCompletedAndSkipped();
    } else if (action === "hide-deadlines") {
      e.preventDefault();
      toggleHideDeadlines();
    } else if (action === "month-ahead") {
      e.preventDefault();
      toggleMonthAhead();
    } else if (action === "clear-filters") {
      e.preventDefault();
      clearFilters();
    }
  });

  document.addEventListener("notification-toggled", () => {
    if (!agendaLoaded) return;
    if (pushConfigured()) render();
    else refreshLocalReminders();
  });

  if (mode === "static") scope = "static";
  drafts.open(scope);
  if (mode === "server") {
    currentStart = todayMidnight();
    render();
    subscribeToServerChanges();
  } else {
    recoveryRequired = !!localStorage.getItem("mediant-refile");
    showInput();
  }
}

/**
 * Re-render once per minute so the now-line and "today" indication stay
 * current without requiring a page reload. Aligns to the next minute
 * boundary so updates land close to :00 seconds.
 */
function startClockTicker(): void {
  const tick = (): void => {
    if (!agendaLoaded || document.visibilityState !== "visible") return;
    if (reminderDay !== new Date().toDateString()) refreshLocalReminders();
    if (activeView === "agenda" || ((activeView === "projects" || activeView === "areas" || addPanelEl?.open)
      && projectIndexExpired(new Date()))) render();
  };
  const msToNextMinute = 60_000 - (Date.now() % 60_000);
  setTimeout(() => {
    tick();
    setInterval(tick, 60_000);
  }, msToNextMinute);
  // Also refresh immediately when the tab becomes visible again.
  document.addEventListener("visibilitychange", tick);
}

function showInput(): void {
  const container = document.getElementById("agenda")!;
  container.innerHTML = "";

  const wrapper = document.createElement("div");
  wrapper.className = "input-screen";

  const title = document.createElement("h1");
  title.textContent = t("appTitle");
  title.className = "input-title";

  const textarea = document.createElement("textarea");
  textarea.className = "input-textarea";
  textarea.spellcheck = false;
  const stored = localStorage.getItem("mediant-org-source") ?? "";
  textarea.value = stored;
  const initialText = textarea.value;

  const btn = document.createElement("button");
  btn.className = "input-load-btn";
  btn.textContent = t("loadAgenda");
  btn.addEventListener("click", () => loadFromTextarea(textarea.value === initialText ? stored : textarea.value));

  const ghLink = document.createElement("a");
  ghLink.className = "github-link";
  ghLink.href = "https://github.com/Jovlang/Mediant";
  ghLink.target = "_blank";
  ghLink.rel = "noopener noreferrer";
  ghLink.setAttribute("aria-label", t("viewOnGitHub"));
  ghLink.innerHTML = `<svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`;

  const headerRight = document.createElement("div");
  headerRight.className = "input-header-right";
  headerRight.append(ghLink);

  const header = document.createElement("div");
  header.className = "input-header";
  header.append(title, headerRight);

  wrapper.append(header, textarea, btn);
  container.appendChild(wrapper);
  textarea.focus();
}

function exceedsLimit(source: string): boolean {
  return new Blob([source]).size > MAX_INPUT_BYTES;
}

// ── Source persistence ─────────────────────────────────────────────

interface SourceData {
  readonly content: string;
  readonly version: string;
}

type ServerSourceData = (SourceData & { inboxSource?: SourceData }) | { files: Array<SourceData & { path: string }>; inbox: string };

async function readServerSources(): Promise<{ files: Map<string, SourceData>; inbox: string } | "invalid-utf8" | null> {
  const response = await fetch("/api/source");
  if (response.status === 422) {
    const data = await response.json();
    if (data.error !== "invalid-utf8") return null;
    const warning = document.getElementById("source-encoding-error") ?? document.createElement("p");
    warning.id = "source-encoding-error";
    warning.setAttribute("role", "alert");
    warning.textContent = data.path + " — " + t("invalidUtf8");
    document.getElementById("agenda")!.before(warning);
    return "invalid-utf8";
  }
  if (!response.ok) return null;
  const data = await response.json() as ServerSourceData;
  const key = response.headers?.get?.("Mediant-Push-Key");
  const target = "server:" + (response.headers?.get?.("Mediant-Draft-Scope") ?? ("files" in data ? "directory" : "file"));
  if (serverMode && scope !== target) return null;
  document.getElementById("source-encoding-error")?.remove();
  scope = target;
  recoveryRequired = response.headers?.get?.("Mediant-Refile-Recovery") === "required";
  if (!serverMode && key) {
    void configurePush(key).then(() => {
      if (agendaLoaded) render();
    }).catch(() => console.warn("Could not refresh push subscription"));
  }
  if ("files" in data) {
    return { files: new Map(data.files.map(file => [file.path, file])), inbox: data.inbox };
  }
  if (typeof data.content !== "string" || typeof data.version !== "string") return null;
  singleName = decodeURIComponent(response.headers?.get?.("Mediant-Source-Name") ?? "");
  const files = new Map<string, SourceData>([["", data]]);
  if (data.inboxSource) files.set(INBOX, data.inboxSource);
  return { files, inbox: "" };
}

async function probeServer(): Promise<"server" | "static" | "invalid-utf8"> {
  try {
    const snapshot = await readServerSources();
    if (snapshot === "invalid-utf8") return snapshot;
    if (!snapshot) return "static";
    sources = snapshot.files;
    archiveFile = snapshot.inbox;
    serverMode = true;
    refreshEntries();
    return "server";
  } catch {
    return "static";
  }
}

function sourceHeaders() {
  return {
    "Content-Type": "application/json; charset=utf-8",
    ...(/^server:[a-f0-9]{64}$/.test(scope) ? { "Mediant-Draft-Scope": scope.slice(7) } : {}),
  };
}

function refileDestinations(line = editingLine): Target[] {
  const targets: Target[] = [];
  const byFile = new Map<string, OrgEntry[]>();
  for (const entry of entries) {
    const group = byFile.get(entry.sourceFile);
    if (group) group.push(entry);
    else byFile.set(entry.sourceFile, [entry]);
  }
  for (const file of new Set([INBOX, archiveFile, ...sources.keys(), ...byFile.keys()])) {
    if (file === INBOX && line !== null && !byFile.get(file)?.some(e => e.isProject)) continue;
    const label = file === INBOX ? t("inbox") : file || singleName || "Mediant.org";
    const root = targets.length;
    targets.push({ file, parent: null, ancestor: null, title: label, context: t("topLevel"), label: label + " › " + t("topLevel") });
    let excludedLevel = 0;
    const parents: { level: number; index: number }[] = [];
    for (const entry of byFile.get(file) ?? []) {
      if (file === editingSourceFile && entry.sourceLineNumber === line) {
        excludedLevel = entry.level;
        continue;
      }
      if (excludedLevel && entry.level > excludedLevel) continue;
      excludedLevel = 0;
      if (file === INBOX && !entry.isProject) continue;
      while (parents.length && parents.at(-1)!.level >= entry.level) parents.pop();
      const ancestor = parents.at(-1)?.index ?? root;
      const context = ancestor === root ? label : targets[ancestor].label;
      const title = visibleTitle(entry) || entry.title || "…";
      parents.push({ level: entry.level, index: targets.length });
      targets.push({ file, project: entry.isProject, parent: entry.sourceLineNumber, ancestor, title, context, label: context + " › " + title });
    }
  }
  return targets;
}

async function moveHeading(origin: string, line: number, file: string, action: RefileAction) {
  if (refiling) return;
  if (recoveryRequired) return alert(t("moveError"));
  const source = sourceContent(origin);
  const target = sourceContent(file);
  let committedTarget: { destination: string; parent: number | null } | undefined;
  refiling = true;
  document.body.inert = true;
  try {
    // The rendered line numbers may include optimistic edits. Wait for both
    // queues and only use the acknowledged versions of these exact bytes.
    const saved = await Promise.all([origin, file].map(f => sourceSaves.get(f)?.promise));
    if (saved.includes(false) || sources.get(origin)?.content !== source || (sources.get(file)?.content ?? "") !== target) {
      throw new Error("Source changed");
    }
    if (origin === file) {
      const move = planMoveWithinSource(source, line, action);
      if (!await queueSourceSave(file, move.destination)) throw new Error("Move failed");
      committedTarget = move;
      return;
    }
    let version = "", inboxVersion = "";
    let result: ReturnType<typeof refileSubtree>;
    if (serverMode) {
      const response = await fetch("/api/refile", {
        method: "POST", headers: sourceHeaders(),
        body: JSON.stringify({ path: file, version: sources.get(file)?.version ?? "",
          sourcePath: origin, sourceVersion: sources.get(origin)!.version, line, action }),
      });
      if (!response.ok) throw new Error("Refile failed");
      const committed = await response.json();
      ({ version, inboxVersion } = committed);
      if (!version || !inboxVersion || typeof committed.destination !== "string" || typeof committed.inbox !== "string") {
        throw new Error("Missing save acknowledgement");
      }
      result = committed;
    } else {
      result = refileSubtree(source, line, target, action);
      if (exceedsLimit(result.destination)) throw new Error("Source exceeds the 4 MB limit.");
      await localWrite(() => {
        checkLocalSource(file, target);
        checkLocalSource(origin, source);
        if (localStorage.getItem("mediant-refile")) throw new Error("Unresolved move");
        localStorage.setItem("mediant-refile", "pending");
        try {
          localStorage.setItem(localKey(file), result.destination);
        } catch (error) {
          localStorage.removeItem("mediant-refile");
          throw error;
        }
        localStorage.setItem(localKey(origin), result.inbox);
        localStorage.removeItem("mediant-refile");
      });
    }
    sources.set(file, { content: result.destination, version });
    sources.set(origin, { content: result.inbox, version: inboxVersion });
    if (action.kind === "move") committedTarget = { destination: result.destination, parent: action.parent };
  } catch {
    alert(t("moveError"));
    if (!serverMode) recoveryRequired = !!localStorage.getItem("mediant-refile");
  } finally {
    if (serverMode) await reloadFromServer();
    refiling = false;
    document.body.inert = false;
    refreshEntries();
    const reveal = activeView === "projects" && committedTarget?.parent && sourceContent(file) === committedTarget.destination
      ? entries.find(e => e.sourceFile === file && e.sourceLineNumber === committedTarget?.parent && e.isProject)
      : undefined;
    render(reveal);
  }
}

function checkLocalSource(file: string, expected: string) {
  if ((localStorage.getItem(localKey(file)) ?? "") !== expected) {
    throw new Error("Source changed in another tab. Reload before saving.");
  }
}

function localWrite(write: () => void) {
  if (navigator.locks?.request) return navigator.locks.request("mediant-org-source", write);
  write();
}

async function persistSource(file: string, content: string, save: SourceSave): Promise<boolean> {
  try {
    if (!serverMode) {
      const expected = sources.get(file)?.content ?? "";
      await localWrite(() => {
        checkLocalSource(file, expected);
        localStorage.setItem(localKey(file), content);
      });
      sources.set(file, { content, version: "" });
      return true;
    }

    const version = sources.get(file)?.version ?? "";
    const response = await fetch("/api/source", {
      method: "PUT", headers: sourceHeaders(),
      body: JSON.stringify({ content, version, ...(file ? { path: file } : {}) }),
    });
    if (response.status === 409) {
      if (!save.drafts.size) alert("File was modified externally; reloading from disk.");
      await reloadFromServer();
      return false;
    }
    if (!response.ok) {
      if (!save.drafts.size) alert(`Failed to save: ${response.status} ${response.statusText}`);
      return false;
    }
    const result = await response.json() as { version: string };
    if (sourceSaves.get(file) !== save) {
      await reloadFromServer();
      return false;
    }
    sources.set(file, { content, version: result.version });
    return true;
  } catch (e) {
    if (!save.drafts.size) alert(`Save failed: ${(e as Error).message}`);
    return false;
  }
}

function reloadFromServer(): Promise<void> {
  reloadRequested = true;
  reloadPromise ??= refreshServerSources();
  return reloadPromise;
}

async function refreshServerSources(): Promise<void> {
  try {
    while (reloadRequested) {
      reloadRequested = false;
      const before = new Map(sources);
      const snapshot = await readServerSources();
      if (!snapshot || snapshot === "invalid-utf8") return;
      archiveFile = snapshot.inbox;

      let changed = false;
      for (const file of new Set([...before.keys(), ...snapshot.files.keys()])) {
        const current = sources.get(file);
        // A PUT completed after this GET started. Recheck instead of applying
        // a snapshot that may predate the save.
        if (current !== before.get(file)) {
          reloadRequested = true;
          continue;
        }
        const incoming = snapshot.files.get(file);
        if (current?.version === incoming?.version) continue;
        // A version-only refresh leaves the editor's source spans intact.
        if (incoming && incoming.content === current?.content) {
          sources.set(file, incoming);
          continue;
        }
        if (!incoming || sourceSaves.get(file)?.inFlight !== incoming.content) {
          invalidateSourceSave(file);
        }
        if (incoming) sources.set(file, incoming);
        else sources.delete(file);
        changed = true;
      }
      if (changed) renderSourceAgenda();
    }
  } catch {
    // The next SSE event or focus change will retry.
  } finally {
    reloadPromise = null;
  }
}

function subscribeToServerChanges(): void {
  const es = new EventSource("/api/events");
  es.onmessage = (ev) => {
    if (ev.data) void reloadFromServer();
  };
  // On transient disconnect EventSource auto-reconnects; nothing to do.

  // Re-fetch when the window regains focus — catches edits made while the
  // tab was in the background (e.g. editing the .org file in Emacs).
  window.addEventListener("focus", () => void reloadFromServer());
}

async function loadFromTextarea(source: string): Promise<void> {
  currentStart = todayMidnight();
  if (source === sourceContent("")) renderSourceAgenda();
  else await queueSourceSave("", source);
}

let reminderDay = "";

function refreshLocalReminders(): void {
  const today = new Date();
  reminderDay = today.toDateString();
  if (pushConfigured()) return;
  scheduleNotifications(reminders(entries, today, 2).map(({ title, category, due, id, startTime, elapsedYears }) =>
    ({ title: withYears(title, elapsedYears), category, due, id, startTime })));
}

function refreshEntries(): void {
  const files = [...new Set([...sources.keys(), ...sourceSaves.keys()])].sort();
  unclosedLocations = [];
  sections.clear();
  const previous = new Map(documents);
  documents.clear();
  entries = files.flatMap(file => {
    const content = sourceContent(file);
    const cached = previous.get(file);
    const doc = cached?.doc.source === content ? cached.doc : parseDocument(content);
    sections.set(file, new Map(doc.headings.map(h => [h.line.number, { start: h.line.start, end: h.sectionEnd }])));
    for (const { open } of doc.unclosed) {
      unclosedLocations.push(`${file ? file + ":" : ""}${open.number} · ${open.text.trim().slice(0, 80)}`);
    }
    const projected = cached?.doc === doc ? cached.entries : projectEntries(doc, file);
    if (serverMode || file !== INBOX || doc.source) documents.set(file, { doc, entries: projected });
    return projected;
  });
  projectDay = "";
  inboxItems = collectInboxItems(entries);
  refreshLocalReminders();
}

function renderSourceAgenda(): void {
  refreshEntries();
  render();
}

// ── Render ───────────────────────────────────────────────────────────

function navigateView(view: View, reveal?: OrgEntry): void {
  if (activeView === view) return;
  const previous = activeView;
  if (previous === "projects") projectView.rememberFolds();
  if (previous === "areas") rememberAreaFolds();
  activeView = view;
  const container = document.getElementById("agenda")!;
  container.replaceChildren();
  const restore = view === "agenda" && agendaReturn;
  if (previous === "projects" && view === "documents" && reveal) {
    documentReturn = { file: reveal.sourceFile, project: JSON.stringify([reveal.sourceFile, reveal.sourceLineNumber]), scroll: window.scrollY };
  }
  if (restore) container.append(restore.header);
  render(reveal);
  if (previous === "documents" && documentReturn) {
    if (view === "projects") {
      const { project, scroll } = documentReturn;
      const row = [...container.querySelectorAll<HTMLElement>(".project-row")].find(el => el.dataset.project === project);
      row?.querySelector<HTMLElement>(".project-more")?.focus({ preventScroll: true });
      window.scrollTo(0, scroll);
    }
    documentReturn = undefined;
  }
  if (restore) {
    agendaReturn = undefined;
    const link = [...container.querySelectorAll<HTMLElement>(".project-link")].find(el => el.dataset.origin === restore.origin);
    link?.focus({ preventScroll: true });
    window.scrollTo(0, restore.scroll);
  }
}

function openProject(entry: OrgEntry, link: HTMLButtonElement) {
  agendaReturn = { file: entry.sourceFile, header: document.querySelector<HTMLElement>(".agenda-header")!,
    origin: link.dataset.origin!, scroll: window.scrollY };
  navigateView("projects", entry);
}

const expandedChecklists = new Set<string>();
const foldedSomedayTags = new Set<string>();
let editingAppearance: string | undefined;

function highlightEditedTitle(): void {
  document.querySelector(".item-title.is-editing")?.classList.remove("is-editing");
  if (editingLine === null || recovering || activeView !== "agenda") return;
  const entry = findEditingEntry();
  if (!entry) return;
  const offset = selectedTimestamp(entry)?.offset;
  for (const title of document.querySelectorAll<HTMLElement>("#agenda .item-title")) {
    if (title.dataset.appearance !== editingAppearance || title.dataset.sourceFile !== editingSourceFile || Number(title.dataset.line) !== editingLine
      || (title.dataset.baseDate ?? null) !== editingBaseDate) continue;
    const timestamp = title.closest<HTMLElement>("[data-timestamp]")?.dataset.timestamp;
    if (timestamp !== undefined && Number(timestamp) !== offset) continue;
    title.classList.add("is-editing");
    break;
  }
}

function projectIndexExpired(now: Date): boolean {
  return projectDay !== now.toDateString() || now.getTime() >= projects.nextAvailability;
}

function render(reveal?: OrgEntry): void {
  const container = document.getElementById("agenda");
  if (!container) return;

  agendaLoaded = true;
  const today = new Date();
  if (projectIndexExpired(today)) {
    projects = buildProjectIndex(entries, today);
    if (addPanelEl?.open) addPanelRefs?.syncProjectHints();
    projectDay = today.toDateString();
  }
  const nav = viewNavigation(inboxItems.length, activeView, navigateView, () => openAddPanel());
  if (recoveryRequired) nav.append(t("moveError") + (serverMode ? " (.mediant-refile)" : " (mediant-refile)"));
  if (activeView !== "agenda") {
    if (activeView === "documents") {
      renderDocuments(container, nav, documents, singleName, entry => openEditPanel(entry.sourceLineNumber, entry.sourceFile), reveal);
    } else if (activeView === "projects" || activeView === "areas") {
      const controls: ProjectControls = {
        capture: parent => {
          if (!parent) return openAddPanel(null, { kind: "project" });
          const destination = refileDestinations(null).find(t => t.file === parent.sourceFile && t.parent === parent.sourceLineNumber);
          if (!destination) return alert(t("selectLocation"));
          openAddPanel(null, { kind: "child", parent: destination });
        },
        edit: (entry, occurrence) => openEditPanel(entry.sourceLineNumber, entry.sourceFile, {
          baseDate: occurrence?.baseDate, offset: occurrence?.timestamp.offset,
        }),
        document: entry => navigateView("documents", entry),
        toggle: entry => void toggleDone(entry.sourceLineNumber, entry.sourceFile),
      };
      if (activeView === "projects") projectView.render(container, nav, projects, controls, reveal);
      else renderAreas(container, entries, projects, today, controls, {
        project: entry => navigateView("projects", entry),
        add: tag => openAddPanel(null, { kind: "member", tag }),
        remove: entry => {
          if (!window.confirm(t("confirmRemoveArea"))) return;
          const source = sourceContent(entry.sourceFile);
          void queueSourceSave(entry.sourceFile, removeProperty(source, entry, "AREA"));
        },
        declare: () => openAddPanel(null, { kind: "area",
          parent: refileDestinations(null).find(target => target.file === archiveFile && target.parent === null) }),
      });
    } else {
      renderInbox(container, inboxItems, line => openEditPanel(line, INBOX));
    }
    container.prepend(nav);
    renderDrafts();
    return;
  }
  const dayCount = monthAhead ? MONTH_AHEAD_DAYS : 7;
  const week = generateAgenda(entries, currentStart, dayCount);
  const deadlines = collectDeadlines(entries, today, projects).filter(d => d.daysUntil <= MONTH_AHEAD_DAYS);
  const overdue = collectOverdueItems(entries, today);
  const undated = collectUndatedTasks(entries, today, projects);

  const keepSettings = pushConfigured() && container.querySelector(".agenda-settings-menu[open]");
  renderAgenda(container, week, deadlines, overdue, undated, today, {
    projects,
    earliestToday: collectEarliestToday(entries, today, projects),
    projectLink: (entry, title) => agendaProjectLink(projects, entry, title, openProject),
    expandedChecklists,
    foldedSomedayTags,
    unclosedLocations,
    activeTaskState,
    groupByWaiting,
    groupSomedayByTag,
    activeTagFilters: [...activeTagFilters].sort(),
    activePriorityFilter,
    hideTags,
    hideEmptyDays,
    showTimeGrid,
    hideCompletedAndSkipped,
    monthAhead,
    hideDeadlines,
  });
  container.prepend(nav);
  highlightEditedTitle();
  renderDrafts();
  if (keepSettings) container.querySelector(".agenda-settings-menu")?.setAttribute("open", "");
}

// ── Navigation ───────────────────────────────────────────────────────

function closeAgendaMenusForClick(target: EventTarget | null): void {
  const targetEl = target instanceof Element ? target : null;
  document.querySelectorAll<HTMLDetailsElement>(".agenda-actions > details[open]").forEach((menu) => {
    if (!targetEl || !menu.contains(targetEl)) menu.open = false;
  });
}

function setupNavigation(): void {
  document.addEventListener("change", (e) => {
    if (!addPanelEl?.isConnected) return;
    if (e.target instanceof HTMLInputElement && e.target.name === "agenda-tag") {
      const tag = e.target.value;
      toggleTagFilter(tag);
      const menu = document.querySelector<HTMLDetailsElement>(".agenda-filter-menu")!;
      menu.open = true;
      Array.from(menu.querySelectorAll("input")).find(input => input.value === tag)?.focus();
      return;
    }
    if (!(e.target instanceof HTMLSelectElement)) return;
    const { id, value } = e.target;
    if (id === "agenda-task-state") {
      activeTaskState = TASK_STATES.find(state => state === value) ?? null;
    } else if (id === "agenda-priority") {
      activePriorityFilter = value === "any" || value === "A" || value === "B" || value === "C" ? value : null;
    } else return;
    render();
    const filter = document.querySelector<HTMLSelectElement>("#" + id);
    const menu = filter?.closest("details");
    if (menu) menu.open = true;
    filter?.focus();
  });

  document.addEventListener("click", () => {
    const active = document.activeElement;
    if (active?.closest(".agenda-help, .date-calendar, .date-picker-button, .search-toggle, .project-link, .project-menu, .project-trigger, .projects, .documents summary")) return;
    if (active instanceof HTMLElement && !(active instanceof HTMLInputElement) && !(active instanceof HTMLTextAreaElement) && !(active instanceof HTMLSelectElement)) {
      active.blur();
    }
  });

  document.addEventListener("click", (e) => {
    if (!addPanelEl?.isConnected || refiling) return;
    closeAgendaMenusForClick(e.target);

    const targetEl = e.target instanceof HTMLElement ? e.target : null;
    const btn = targetEl?.closest<HTMLElement>("[data-action]")
      ?? (!targetEl?.closest("button, a, input, select, textarea")
        ? targetEl?.closest(".agenda-row")?.querySelector<HTMLElement>(".item-title")
        : null);
    if (!btn) return;
    const action = btn.dataset.action;
    if (!action) return;

    if (action === "prev" || action === "next" || action === "today") {
      navigateWeek(action);
    } else if (action === "add" && agendaLoaded && !addPanelEl.open) {
      openAddPanel();
    } else if (action === "add-on-date") {
      openAddPanel(btn.dataset.date ?? null);
    } else if (action === "toggle-hide-tags") {
      toggleHideTags();
    } else if (action === "toggle-hide-empty-days") {
      toggleHideEmptyDays();
    } else if (action === "toggle-time-grid") {
      toggleTimeGrid();
    } else if (action === "toggle-hide-completed") {
      toggleHideCompletedAndSkipped();
    } else if (action === "toggle-month-ahead") {
      toggleMonthAhead();
    } else if (action === "toggle-hide-deadlines") {
      toggleHideDeadlines();
    } else if (action === "add-someday") {
      const tag = btn.dataset.tag;
      if (tag !== undefined && !addPanelEl.open) openAddPanel(null, { kind: "someday", tag });
    } else if (action === "add-waiting-for") {
      const name = btn.dataset.name;
      if (name && !addPanelEl.open) openAddPanel(null, { kind: "waiting", name });
    } else if (action === "group-someday") {
      groupSomedayByTag = !groupSomedayByTag;
      localStorage.setItem("mediant-group-someday", String(groupSomedayByTag));
      render();
    } else if (action === "group-waiting") {
      groupByWaiting = !groupByWaiting;
      localStorage.setItem("mediant-group-waiting", String(groupByWaiting));
      render();
    } else if (action === "toggle-tag-filter") {
      const tag = btn.dataset.tag;
      if (tag) toggleTagFilter(tag);
    } else if (action === "toggle-priority-filter") {
      const priority = btn.dataset.priority;
      if (priority === "A" || priority === "B" || priority === "C") togglePriorityFilter(priority);
    } else if (action === "clear-tag-filters") {
      clearFilters();
    } else if (action === "edit") {
      const line = Number(btn.dataset.line);
      const sourceFile = btn.dataset.sourceFile ?? "";
      const baseDate = btn.dataset.baseDate ?? null;
      if (line) openEditPanel(line, sourceFile, { baseDate, appearance: btn.dataset.appearance, offset: Number(btn.closest<HTMLElement>("[data-timestamp]")?.dataset.timestamp) });
    } else if (action === "toggle-done") {
      e.stopPropagation();
      const line = Number(btn.dataset.line);
      const sourceFile = btn.dataset.sourceFile ?? "";
      const timestamp = btn.closest<HTMLElement>("[data-timestamp]")?.dataset.timestamp;
      if (line) void toggleDone(line, sourceFile, timestamp === undefined ? undefined : Number(timestamp));
    } else if (action === "toggle-checkbox") {
      e.stopPropagation();
      const line = Number(btn.dataset.line);
      const sourceFile = btn.dataset.sourceFile ?? "";
      const index = Number(btn.dataset.checkboxIndex);
      if (line && Number.isInteger(index) && index >= 0) void toggleCheckbox(line, index, sourceFile);
    }
  });
}

// ── Helpers ─────────────────────────────────────────────────────────

function todayMidnight(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

// ── Go ───────────────────────────────────────────────────────────────

void init();
