// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { collectInboxItems, collectUndatedTasks, generateAgenda } from "../agenda/generate.ts";
import { parseOrg } from "../org/parser.ts";
import { reminders } from "../reminders.ts";
import { formatYMD } from "../org/timestamp.ts";

const el = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const click = (selector: string) => el(selector).click();
const marker = ":PROPERTIES:\n:PROJECT: t\n:END:";
const key = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

async function load(source: string) {
  localStorage.setItem("mediant-org-source", source);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 404 })));
  await import("../main.ts");
  await vi.waitFor(() => expect(el(".input-load-btn")).toBeTruthy());
  click(".input-load-btn");
}

function editProject() {
  click(".project-more");
  click(".project-edit-outcome");
}

function search(query: string) {
  click(".search-toggle");
  const input = el("#agenda-search") as HTMLInputElement;
  input.value = query;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
  localStorage.clear();
  localStorage.setItem("mediant-locale", "en");
  document.body.innerHTML = '<div id="agenda"></div>';
});

it("keeps a waiting outcome visible and reviews Partitura independently of its history", async () => {
  await load(["* WAITING Foretak", ":PROPERTIES:", ":PROJECT: t", ":WAITING_FOR: Brønnøysundregisteret", ":END:",
    "* TODO Partitura", marker, "** DONE Audio-synced page turns"].join("\n"));
  expect(all(".item-title-text").map(e => e.textContent)).toContain("Foretak");
  expect(el('.project-link[aria-label*="Foretak"]').textContent).toBe("0 actions");
  key("2");
  expect(el(".projects-link").getAttribute("aria-current")).toBe("page");
  expect(all(".project-row[open]")).toHaveLength(0);
  expect(all(".project-count").map(e => e.textContent)).toEqual(["0 actions", "0 actions"]);
  expect(all(".project-title").map(e => e.textContent)).toEqual(["Partitura", "Foretak"]);
  expect(el(".projects").textContent).toContain("Waiting for Brønnøysundregisteret");
  expect(el(".project-filter").textContent).toContain("1");
  click(".project-filter");
  expect(all(".project-row")).toHaveLength(1);
  expect(el(".project-attention").textContent).toBe("Review outcome");
  click(".project-row > summary");
  click(".project-content details summary");
  click(".project-toggle");
  expect(el(".project-count").textContent).toBe("1 action");
  expect(el(".project-attention").textContent).toBe("No next action");
  click(".project-action .project-edit");
  field("task-state", "NEXT");
  cancel();
  expect(el(".project-filter").textContent).toContain("0");
  expect(all(".project-row")).toHaveLength(0);
  await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toContain("** NEXT Audio-synced"));
});

it("reveals the exact project across files, then restores agenda search and focus", async () => {
  localStorage.setItem("mediant-inbox.org", ["* Juleferie", marker, "** NEXT Different"].join("\n"));
  await load(["* Juleferie", marker, "** NEXT Pakk alt", "* TODO <img src=x>", marker, "<script>bad()</script>"].join("\n"));
  click(".projects-link");
  expect(el(".projects img, .projects script")).toBeNull();
  search("missing");
  expect(all(".project-row")).toHaveLength(0);
  click(".agenda-link");
  search("alt pakk");
  expect(el(".project-link").textContent).toBe("Juleferie");
  click(".project-link");
  expect(el(".project-row[open]").textContent).toContain("Pakk alt");
  expect(document.activeElement).toBe(el(".project-row[open] > summary"));
  click(".agenda-link");
  expect((el("#agenda-search") as HTMLInputElement).value).toBe("alt pakk");
  expect(document.activeElement).toBe(el(".project-link"));
  click(".project-link");
  click(".project-row[open] .project-more");
  expect(el(".project-row[open] .project-more").getAttribute("aria-expanded")).toBe("true");
  click(".project-row[open] .project-document");
  expect(document.activeElement?.textContent).toContain("Juleferie");
});

it("retains dated commitments, reminders and waits under a suspended project", () => {
  const day = new Date(2027, 0, 12);
  const entries = parseOrg(["* SOMEDAY Later", marker, "** NEXT Hidden", "** WAITING Reply",
    "** TODO Visit", "SCHEDULED: <2027-01-12 Tue 13:00>", "* TODO Active", marker,
    "* Plain", "** Nested", marker, "* Designated", marker].join("\n"), "inbox.org");
  expect(collectInboxItems(entries).map(group => group.map(e => e.title))).toEqual([["Plain", "Nested"]]);
  expect(collectUndatedTasks(entries, day).map(i => i.entry.title)).toEqual(["Later", "Reply"]);
  expect(generateAgenda(entries, day, 1)[0].items.map(i => i.entry.title)).toEqual(["Visit"]);
  expect(reminders(entries, day, 1).map(i => i.title)).toEqual(["Visit"]);
});

it("shows an outcome deadline once in either placement and keeps its title editable", async () => {
  await load(["* TODO Due", "DEADLINE: <" + formatYMD(new Date()) + ">", marker].join("\n"));
  expect(all(".project-link")).toHaveLength(1);
  expect(el(".item-title").dataset.appearance).toBe("deadline");
  click('[data-action="toggle-hide-deadlines"]');
  expect(all(".project-link")).toHaveLength(1);
  expect(el(".item-title").dataset.appearance).not.toBe("deadline");
  click(".item-title");
  expect((el("#add-title") as HTMLInputElement).value).toBe("Due");
});

it("orders actions by time and keeps only the project deadline in the summary", async () => {
  await load(["* Launch", "DEADLINE: <2099-12-23 16:45>", marker,
    "** TODO Later", "SCHEDULED: <2099-12-20 14:00>",
    "** TODO First", "SCHEDULED: <2099-12-20 09:15-10:30>",
    "** TODO Untimed", "SCHEDULED: <2099-12-21>"].join("\n"));
  key("2");
  const summary = el(".project-row > summary").textContent;
  expect(summary).not.toContain("09:15–10:30");
  expect(summary).not.toContain("14:00");
  expect(summary).toContain("16:45");
  const rows = all(".project-action .project-meta").map(row => row.textContent);
  expect(rows[0]).toContain("09:15–10:30");
  expect(rows[1]).toContain("14:00");
  expect(rows[2]).not.toContain("00:00");
});

it("orders each action group by its earliest effective plan and leaves ties and undated work in outline order", async () => {
  const source = ["* Trip", marker,
    "** TODO Unplanned", "** TODO Evening", "SCHEDULED: <2099-02-20 18:00>",
    "** TODO Morning", "DEADLINE: <2099-02-23> SCHEDULED: <2099-02-20 09:00>",
    "** TODO Same time", "DEADLINE: <2099-02-20 09:00>",
    "** TODO Untimed", "SCHEDULED: <2099-02-22> DEADLINE: <2099-02-20>",
    "** TODO Event only", "<2099-02-01>", "** NEXT Later", "** NEXT Earlier", "DEADLINE: <2099-03-01>",
    "** WAITING Reply", "** WAITING Call", "SCHEDULED: <2099-02-28>",
    "** MAYBE Explore", "** MAYBE Apply", "DEADLINE: <2099-03-02>"].join("\n");
  await load(source);
  click(".projects-link");
  click(".project-title");
  const titles = () => all(".project-action .project-edit").map(e => e.textContent);
  expect(titles()).toEqual(["Earlier", "Later", "Untimed", "Morning", "Same time", "Evening", "Unplanned",
    "Event only", "Call", "Reply", "Apply", "Explore"]);
  expect(main()).toBe(source);
  all(".project-action .project-edit")[4].click();
  field("dead", "19/02/2099 09:00");
  cancel();
  expect(titles().slice(2, 6)).toEqual(["Same time", "Untimed", "Morning", "Evening"]);
  await vi.waitFor(() => expect(main()).toContain("** TODO Same time\nDEADLINE: <2099-02-19"));
});

it("keeps sequential availability in outline order when an explicit Next sorts first", async () => {
  const source = ["* Trip", marker.replace(":END:", ":PROJECT-MODE: sequential\n:END:"),
    "** TODO Pack", "DEADLINE: <2099-03-14>", "** TODO Print", "DEADLINE: <2099-03-01>",
    "** NEXT Call", "DEADLINE: <2099-03-03>"].join("\n");
  await load(source);
  click(".projects-link");
  click(".project-title");
  expect(all(".project-action .project-edit").map(e => e.textContent)).toEqual(["Call", "Pack", "Print"]);
  expect(all(".project-action .project-meta")[1].textContent).toContain("Next automatically");
  expect(main()).toBe(source);
});

it("expands and edits a project note without giving it a task status", async () => {
  localStorage.setItem("mediant-locale", "nb");
  const source = ["* Tur", marker, "** Pakkeliste", "Husk pass", "** Reiserute"].join("\n");
  await load(source);
  click(".projects-link");
  click(".project-title");
  expect(el(".project-content h3").textContent).toBe("Notater");
  expect(all(".project-note").map(row => row.textContent)).toEqual(["Pakkeliste", "Reiserute"]);
  expect(el(".project-toggle, .project-action")).toBeNull();
  click(".project-note + .description-toggle");
  expect(el(".project-content .item-body").textContent).toBe("Husk pass");
  click(".project-note");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("");
  field("title", "Bagasje");
  await vi.waitFor(() => expect(main()).toBe(source.replace("Pakkeliste", "Bagasje")));
  expect(el(".project-note").textContent).toBe("Bagasje");
});

it("shows statusless scheduled dates in Planlagt and edits them without creating tasks", async () => {
  localStorage.setItem("mediant-locale", "nb");
  const today = formatYMD(new Date());
  const source = ["* Tur", marker, "** Reise", "SCHEDULED: <2099-02-14 09:00> DEADLINE: <2099-02-20>",
    "** Pakking", `SCHEDULED: <${today}>`].join("\n");
  await load(source);
  click(".projects-link");
  click(".project-title");
  expect(all(".project-content h3").map(e => e.textContent)).toEqual(["Planlagt", "Frister"]);
  expect(el(".project-toggle, .project-action, .project-event")).toBeNull();
  const rows = all(".project-scheduled");
  expect(rows).toHaveLength(2);
  expect(rows[0].matches(".is-today")).toBe(true);
  expect(rows[0].textContent).toContain("Pakking");
  expect(rows[1].matches(".is-today")).toBe(false);
  rows[1].click();
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("");
  expect((el("#add-sched") as HTMLInputElement).value).toBe("14/02/2099 09:00");
  field("sched", "15/02/2099 09:00");
  cancel();
  await vi.waitFor(() => expect(main()).toBe(source.replace("2099-02-14", "2099-02-15")));
});

it("shows statusless deadlines in Frister and opens the selected planning date without a completion control", async () => {
  localStorage.setItem("mediant-locale", "nb");
  const source = ["* Tur", marker, "** [#B] Påmelding", "DEADLINE: <2099-03-02> DEADLINE: <2099-02-14 09:00-10:30>",
    "** Svarfrist", "DEADLINE: <2099-02-10 12:00 +1w>", ":PROPERTIES:",
    ":EXCEPTION-2099-02-10: reschedule 2099-02-17 08:30", ":END:", "<2099-02-25>"].join("\n");
  await load(source);
  click(".projects-link");
  click(".project-title");
  expect(all(".project-content h3").map(e => e.textContent)).toEqual(["Frister", "Kommende hendelser"]);
  expect(el(".project-toggle, .project-action")).toBeNull();
  expect(all(".project-event")).toHaveLength(1);
  const deadlines = all(".project-deadline");
  expect(deadlines.map(e => e.querySelector(".project-meta")?.textContent)).toEqual([
    "14. februar 2099 09:00–10:30", "17. februar 2099 08:30", "2. mars 2099",
  ]);
  expect(deadlines[0].querySelector(".priority-B")?.textContent).toBe("!!");
  deadlines[1].click();
  expect((el("#add-title") as HTMLInputElement).value).toBe("Svarfrist");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("");
  expect(el(".add-panel.has-occurrence")).toBeTruthy();
  expect((el("#add-dead") as HTMLInputElement).value).toBe("10/02/2099 12:00");
  cancel();
  expect(main()).toBe(source);
  click(".project-deadline");
  expect((el("#add-dead") as HTMLInputElement).value).toBe("14/02/2099 09:00-10:30");
  field("dead", "18/02/2099 09:00-10:30");
  cancel();
  await vi.waitFor(() => expect(main()).toBe(source.replace("2099-02-14", "2099-02-18")));
  expect(el(".project-deadline").textContent).toContain("Svarfrist");
});

it("moves a deadline between the project deadline list and its action when the status changes", async () => {
  const source = ["* Trip", marker, "** Apply", "DEADLINE: <2099-03-02>"].join("\n");
  await load(source);
  click(".projects-link");
  click(".project-title");
  expect(el(".project-content h3").textContent).toBe("Deadlines");
  expect(el(".project-count").textContent).toBe("0 actions");
  click(".project-deadline");
  field("task-state", "TODO");
  cancel();
  expect(all(".project-content h3").map(h => h.textContent)).toEqual(["Other actions"]);
  expect(el(".project-action .project-meta").textContent).toBe("Deadline 2 March 2099");
  expect(el(".project-count").textContent).toBe("1 action");
  click(".project-edit");
  field("task-state", "");
  cancel();
  expect(all(".project-content h3").map(h => h.textContent)).toEqual(["Deadlines"]);
  expect(el(".project-toggle")).toBeNull();
  await vi.waitFor(() => expect(main()).toBe(source));
});

it("summarizes a started project with counts and keeps future project starts visible", async () => {
  await load(["* Holiday", "SCHEDULED: <2020-12-21>", marker,
    "** TODO Return", "SCHEDULED: <2099-01-01 21:00>",
    "** Train", "<2099-01-01 13:00>",
    "* Later", "SCHEDULED: <2099-02-01 12:30>", marker].join("\n"));
  click(".projects-link");
  const [holiday, later] = all(".project-summary-meta");
  expect([...holiday.children].map(node => node.textContent)).toEqual(["1 action", "1 event", "No next action"]);
  expect(later.textContent).toContain("12:30");
  click(".project-title");
  expect(el(".project-action .project-meta").textContent).toContain("21:00");
});

it("refreshes project availability at local midnight independently of the agenda range", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(2027, 0, 11, 23, 59));
    await load(["* TODO Launch", marker.replace(":END:", ":EARLIEST: 2027-01-12\n:END:"), "** NEXT Act"].join("\n"));
    key("n");
    key("2");
    expect(el(".project-group > summary").textContent).toContain("Upcoming");
    vi.setSystemTime(new Date(2027, 0, 12));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(el(".project-group > summary").textContent).toContain("Active");
    expect(el(".project-row > summary").textContent).toContain("1 next action");
  } finally {
    vi.useRealTimers();
  }
});

it("counts project tags independently of actions and combines them with name search", async () => {
  await load(["* Group :work:", "** Alpha :urgent:", marker, "*** TODO Task :other:", "** Beta", marker,
    "* Gamma", marker].join("\n"));
  click(".projects-link");
  click(".filter-toggle");
  const labels = () => all(".agenda-tag-menu label").map(label => label.textContent);
  expect(labels()).toEqual(["Untagged1", "urgent1", "work2"]);
  click('input[value="work"]');
  expect(all(".project-row")).toHaveLength(2);
  click('input[value="urgent"]');
  expect(el(".projects").textContent).toContain("Alpha");
  expect(all(".project-row")).toHaveLength(1);
  click('.agenda-tag-menu input[value=""]');
  expect(el(".projects").textContent).toContain("Gamma");
  expect(all(".agenda-tag-menu input:checked")).toHaveLength(1);
  search("Beta");
  expect(labels()).toEqual(["Untagged0", "work1"]);
  expect(all(".project-row")).toHaveLength(0);
  click('.agenda-tag-menu input[value=""]');
  expect(el(".projects").textContent).toContain("Beta");
});

it("keeps project review independent of agenda tag selection and supports several open rows", async () => {
  await load(["* TODO Alpha", marker, "** NEXT One :work:", "* TODO Beta", marker, "** TODO Two :home:"].join("\n"));
  click('[data-action="toggle-tag-filter"][data-tag="work"]');
  expect(all(".item-title-text").map(n => n.textContent)).toEqual(["One"]);
  click(".projects-link");
  expect(el(".project-filter").textContent).toContain("1");
  for (const summary of all(".project-row > summary")) summary.click();
  expect(all(".project-row[open]")).toHaveLength(2);
  key("s");
  expect(document.activeElement).toBe(el("#agenda-search"));
  expect(el("#agenda-search").getAttribute("placeholder")).toBe("Search project names");
  key("Escape");
  expect(el("#agenda-search")).toBeNull();
  click(".agenda-link");
  expect(all(".item-title-text").map(n => n.textContent)).toEqual(["One"]);
});

it("confirms closing a project separately and preserves its children's states", async () => {
  await load(["* TODO Parent", marker, "** NEXT Work", "** TODO Child", marker].join("\n"));
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    click(".projects-link");
    click(".project-row > summary");
    click(".project-more");
    click(".project-complete");
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Open actions · 1. Open subprojects · 1"));
    expect(el(".project-title").textContent).toBe("Parent");
    click(".project-more");
    click(".project-complete");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toContain("* DONE Parent"));
    expect(localStorage.getItem("mediant-org-source")).toContain("** NEXT Work\n** TODO Child");
    click(".agenda-link");
    expect(el(".item-title")).toBeNull();
  } finally {
    confirm.mockRestore();
  }
});

function field(id: string, value: string) {
  const node = el("#add-" + id) as HTMLInputElement;
  node.value = value;
  node.dispatchEvent(new Event(node.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
}
function enter(title: string) {
  field("title", title);
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
}
function cancel() {
  el(".add-panel").dispatchEvent(new Event("cancel", { cancelable: true }));
}
const inbox = () => localStorage.getItem("mediant-inbox.org");
const main = () => localStorage.getItem("mediant-org-source");

it("creates projects, repeats actions under the same Inbox project and resets global Write", async () => {
  await load("");
  click(".projects-link");
  click(".project-new");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("");
  expect(el(".detail-buttons .project-trigger").textContent).toBe("Is a project");
  enter("Kitchen");
  cancel();
  await vi.waitFor(() => expect(inbox()).toContain("* Kitchen\n" + marker));
  click(".project-row > summary");
  click(".project-add");
  expect(el(".project-add").hasAttribute("aria-haspopup")).toBe(false);
  expect(el(".detail-buttons .project-trigger").textContent).toContain("Kitchen");
  enter("NEXT Measure");
  enter("TODO Paint");
  enter("Supplies");
  cancel();
  await vi.waitFor(() => expect(inbox()).toContain("** NEXT Measure\n** TODO Paint\n** Supplies"));
  click(".project-add");
  click(".project-trigger");
  click("#add-project");
  expect(el(".detail-buttons .project-trigger").textContent).toContain("Kitchen");
  click(".project-trigger");
  expect(el(".project-relations small").hidden).toBe(false);
  expect(el(".project-relations small").textContent).toBe("Is a project");
  click(".project-trigger");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("");
  enter("Wiring");
  cancel();
  await vi.waitFor(() => expect(inbox()).toContain("** Wiring\n" + marker));
  expect(all(".project-title").map(e => e.textContent)).toEqual(["Kitchen", "Wiring"]);
  click(".inbox-capture");
  enter("Loose note");
  cancel();
  await vi.waitFor(() => expect(inbox()).toContain("\n* Loose note"));
});

it("converts in place and preserves the wait, dates and descendants on removal", async () => {
  await load("* WAITING Foretak\n:PROPERTIES:\n:WAITING_FOR: Ada\n:ID: keep\n:END:\n** Notes\n");
  click(".item-title");
  const more = el(".more-options") as HTMLDetailsElement;
  expect(more.open).toBe(false);
  const trigger = el(".detail-buttons .project-trigger");
  expect(trigger.textContent).toBe("+ Project");
  trigger.click();
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  el("#add-project").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
  expect((el(".add-panel") as HTMLDialogElement).open).toBe(true);
  trigger.click();
  expect(el(".summon-project").hidden).toBe(true);
  expect(el("#add-project").textContent).toBe("Make a project");
  click("#add-project");
  expect(el(".detail-buttons .project-trigger").textContent).toBe("Is a project");
  expect(more.open).toBe(false);
  expect(el("#add-project").textContent).toBe("Remove project status");
  field("sched", "11/01/2027");
  field("dead", "15/01/2027");
  await vi.waitFor(() => expect(main()).toContain(":ID: keep\n:PROJECT: t"));
  expect(el('label[for="add-sched"]').textContent).toBe("Scheduled");
  click(".project-trigger");
  click("#add-project");
  cancel();
  await vi.waitFor(() => expect(main()).not.toContain(":PROJECT:"));
  expect(main()).toContain("* WAITING Foretak");
  expect(main()).toContain("SCHEDULED: <2027-01-11 Mon>");
  expect(main()).toContain("DEADLINE: <2027-01-15 Fri>");
  expect(main()).toContain(":WAITING_FOR: Ada\n:ID: keep\n:END:\n** Notes\n");
});

it("requires Move, excludes the edited subtree and reassigns with children across files", async () => {
  localStorage.setItem("mediant-inbox.org", "* TODO Other\n" + marker + "\n");
  await load(["* TODO Work", "** TODO Nested", marker, "* TODO Kitchen", marker, ""].join("\n"));
  const select = (name: string, owner?: string) => {
    click(".item-title");
    expect(el(".project-trigger").textContent).toBe(owner ?? "+ Project");
    click(".project-trigger");
    expect(all(".project-relations button").map(button => button.textContent))
      .toEqual(["Belongs to project…", "Make a project"]);
    click(".summon-project");
    expect(all(".destination-choice").map(e => e.firstChild?.textContent)).not.toContain("Nested");
    field("destination-search", name);
    click(".destination-choice");
  };
  select("Kitchen");
  cancel();
  expect(main()).toMatch(/^\* TODO Work/);
  select("Kitchen");
  click(".inbox-file");
  await vi.waitFor(() => expect(main()).toContain("** TODO Work\n*** TODO Nested"));
  await vi.waitFor(() => expect(document.body.inert).toBe(false));
  select("Other", "Kitchen");
  click(".inbox-file");
  await vi.waitFor(() => expect(inbox()).toContain("** TODO Work\n*** TODO Nested"));
  expect(main()).not.toContain("Work");
});

it("protects conflicting project values and allows ordinary title edits", async () => {
  await load("* TODO First\n:PROPERTIES:\n:PROJECT: maybe\n:END:\n");
  click(".item-title");
  expect((el("#add-project") as HTMLButtonElement).disabled).toBe(true);
  field("title", "Second");
  await vi.waitFor(() => expect(main()).toContain("* TODO Second\n:PROPERTIES:\n:PROJECT: maybe"));
});

it("reveals the new parent after a same-file move shifts its line", async () => {
  await load(["* TODO First", marker, "** NEXT Reassign", "*** Note", "* TODO Second", marker].join("\n"));
  click(".projects-link");
  click(".project-row > summary");
  click(".project-action .project-edit");
  expect(el(".project-trigger").textContent).toBe("First");
  click(".project-trigger");
  click(".summon-project");
  field("destination-search", "Second");
  click(".destination-choice");
  expect(el(".detail-buttons .project-trigger").textContent).toContain("Second");
  click(".inbox-file");
  await vi.waitFor(() => expect(document.body.inert).toBe(false));
  expect(main()).toContain("* TODO Second\n" + marker + "\n** NEXT Reassign\n*** Note");
  expect(document.activeElement?.textContent).toContain("Second");
});

it.each(["", "NEXT"])("preserves the chosen status %j when making a project from Write", async status => {
  await load("");
  click(".inbox-capture");
  if (status) field("task-state", status);
  click(".project-trigger");
  click("#add-project");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe(status);
  enter("Launch");
  cancel();
  await vi.waitFor(() => expect(inbox()?.trim()).toBe((status ? "* NEXT Launch" : "* Launch") + "\n" + marker));
});

it("keeps a plain Inbox heading and its descendants in place when converted", async () => {
  localStorage.setItem("mediant-inbox.org", "* Launch\nNotes\n** NEXT Invite\n");
  await load("");
  click(".inbox-link");
  click(".inbox-row");
  click(".project-trigger");
  click("#add-project");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("");
  expect(el(".inbox-link").textContent).toBe("Inbox · 0");
  cancel();
  await vi.waitFor(() => expect(inbox()).toBe("* Launch\n" + marker + "\nNotes\n** NEXT Invite\n"));
  click(".projects-link");
  expect(el(".project-count").textContent).toBe("1 action");
});

it("disambiguates nested projects by parent and excludes ordinary headings in project search", async () => {
  await load(["* North", marker, "** Setup", marker, "* South", marker, "** Setup", marker, "* Setup", ""].join("\n"));
  click(".inbox-capture");
  click(".project-trigger");
  click(".summon-project");
  field("destination-search", "Setup");
  expect(all(".destination-choice small").map(n => n.textContent)).toEqual(["North", "South"]);
  all(".destination-choice")[1].click();
  expect(el(".project-trigger").textContent).toBe("Setup · South");
  enter("TODO Book");
  cancel();
  await vi.waitFor(() => expect(main()).toContain("* South\n" + marker + "\n** Setup\n" + marker + "\n*** TODO Book\n* Setup"));
});

it("retains open rows across immediate review changes and restores temporarily expanded groups", async () => {
  await load(["* TODO Launch", marker, "** TODO Send", "* WAITING Reply", marker].join("\n"));
  click(".projects-link");
  const group = el(".project-group") as HTMLDetailsElement;
  const row = el(".project-row") as HTMLDetailsElement;
  row.open = true;
  group.open = false;
  click(".project-filter");
  expect(el(".project-group[open] .project-row[open]")).toBeTruthy();
  click(".project-filter");
  expect(el(".project-group").hasAttribute("open")).toBe(false);
  expect(el(".project-row").hasAttribute("open")).toBe(true);
});

it("keeps remaining Someday/Maybe actions open after completing one in Projects", async () => {
  await load(["* Trip", marker, "** SOMEDAY/MAYBE Visit", "** MAYBE Hike", "** SOMEDAY Swim"].join("\n"));
  click(".projects-link");
  click(".project-row > summary");
  click(".project-content > details > summary");
  const open = ".project-row[open] .project-content > details[open]";
  for (const title of ["Visit", "Hike"]) {
    click(open + " .project-toggle");
    await vi.waitFor(() => expect(main()).toContain("** DONE " + title));
    expect(el(open + " > summary")?.textContent).toContain("Someday/Maybe");
  }
  expect(el(open + " .project-edit").textContent).toBe("Swim");
});

it("keeps later subprojects open when an earlier action inserts a state log", async () => {
  await load(["* TODO Kitchen", marker, "** NEXT Measure", "** TODO Wiring", marker, "*** NEXT Book"].join("\n"));
  click(".projects-link");
  for (const summary of all(".project-row > summary")) summary.click();
  click(".project-toggle");
  await vi.waitFor(() => expect(main()).toContain("** DONE Measure"));
  expect(all(".project-row[open]")).toHaveLength(2);
  all(".project-toggle").at(-1)!.click();
  await vi.waitFor(() => expect(main()).toContain("*** DONE Book"));
});

it("separates events from actions, hides empty sections and edits the selected timestamp", async () => {
  await load(["* TODO Holiday", marker, "** Train", "<2099-12-21 Mon 13:02>", "<2099-12-22 Tue 17:15>"].join("\n"));
  click(".projects-link");
  expect(el(".project-filter").classList.contains("has-attention")).toBe(false);
  expect(el(".project-count")).toBeNull();
  expect(el(".project-summary-meta").textContent).toBe("2 events");
  click(".project-row > summary");
  expect(all(".project-content h3").map(h => h.textContent)).toEqual(["Upcoming events"]);
  expect(el(".project-event").textContent).toContain("13:02");
  expect(el(".project-toggle, .project-status, .project-event input")).toBeNull();
  all(".project-event")[1].click();
  expect((el("#add-when") as HTMLInputElement).value).toContain("17:15");
  cancel();
  editProject();
  expect((el("#add-title") as HTMLInputElement).value).toBe("Holiday");
});

it("captures a dated event under the project without turning it into an action", async () => {
  await load(["* TODO Holiday", marker, "** NEXT Pack"].join("\n"));
  click(".projects-link");
  expect(el(".project-filter").classList.contains("has-attention")).toBe(false);
  click(".project-row > summary");
  expect(el(".project-event-count")).toBeNull();
  expect(all(".project-content h3").map(h => h.textContent)).toEqual(["Next actions"]);
  click(".project-add");
  expect((el("#add-when") as HTMLInputElement).value).toBe("");
  click("#add-when-summon");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("");
  field("when", "21/12/2099 13:02");
  enter("Train");
  cancel();
  await vi.waitFor(() => expect(main()).toContain("** Train\n<2099-12-21 Mon 13:02>"));
  expect(el(".project-count").textContent).toBe("1 action");
  expect(el(".project-event-count").textContent).toBe("1 event");
  expect(all(".project-content h3").map(h => h.textContent)).toEqual(["Next actions", "Upcoming events"]);
});

it("groups project actions by status without reordering the source", async () => {
  const source = ["* Trip", marker, "** SOMEDAY Visit", "** CANCELLED Fly", "** TODO Pack",
    "** WAITING Reply", ":PROPERTIES:", ":WAITING_FOR: Ada", ":END:",
    "** NEXT Book", "** DONE Plan", "** MAYBE Hike"].join("\n");
  await load(source);
  click(".projects-link");
  click(".project-row > summary");
  const headings = () => all(".project-content h3").map(e => e.textContent);
  const titles = () => all(".project-content section .project-edit").map(e => e.textContent);
  const summary = () => el(".project-summary-meta").textContent;
  expect(summary()).toContain("1 next action");
  expect(summary()).toContain("Waiting for Ada");
  expect(headings()).toEqual(["Next actions", "Other actions", "Waiting"]);
  expect(titles()).toEqual(["Book", "Pack", "Reply"]);
  expect(el(".project-action .project-meta").textContent).toBe("Ada");
  expect(all(".project-content > details > summary").map(e => e.textContent))
    .toEqual(["Someday/Maybe · 2", "Done · 1", "Cancelled · 1"]);
  expect(all(".project-content > details[open]")).toHaveLength(0);
  click(".project-content > details > summary");
  expect(all(".project-content > details[open] .project-edit").map(e => e.textContent)).toEqual(["Visit", "Hike"]);
  expect(el(".project-action select")).toBeNull();
  all(".project-action .project-edit")[1].click();
  field("task-state", "NEXT");
  cancel();
  expect(headings()).toEqual(["Next actions", "Waiting"]);
  expect(titles()).toEqual(["Pack", "Book", "Reply"]);
  expect(all(".project-content > details[open] .project-edit")).toHaveLength(2);
  click(".project-content > details > summary");
  expect(all(".project-content > details[open]")).toHaveLength(0);
  expect(el(".project-count").textContent).toBe("3 actions · 2 Someday/Maybe items");
  expect(summary()).toContain("2 next actions");
  await vi.waitFor(() => expect(main()).toBe(source.replace("TODO Pack", "NEXT Pack")));
});

it("groups Someday/Maybe projects and area items under the same label", async () => {
  await load(["* Outdoors", ":PROPERTIES:", ":AREA: outdoors", ":END:",
    "* SOMEDAY Trip", marker, "* MAYBE Hike", marker, "* SOMEDAY Ski :outdoors:"].join("\n"));
  click(".projects-link");
  expect(el(".project-group > summary").textContent).toBe("Someday/Maybe · 2");
  click(".areas-link");
  expect(el(".areas .project-summary-meta").textContent).toBe("1 Someday/Maybe item");
  expect(el(".areas .project-content details > summary").textContent).toBe("Someday/Maybe · 1");
});

it("reviews a project with only Someday/Maybe items and lets selected ideas outlive it", async () => {
  const source = ["* TODO Trip", marker, "** SOMEDAY Ski", "*** Routes", "Details",
    "** SOMEDAY Visit", "** SOMEDAY Hike", "** SOMEDAY Later", marker, "* End"].join("\n");
  await load(source);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    click(".projects-link");
    click(".project-filter");
    expect(el(".project-count").textContent).toBe("0 actions · 3 Someday/Maybe items");
    expect(el(".project-attention").textContent).toBe("No next action");
    click(".project-more");
    click(".project-complete");
    expect(confirm).not.toHaveBeenCalled();
    expect(el(".project-possibilities p").textContent).toContain("keep in Someday/Maybe");
    expect(el(".move-ideas").textContent).toBe("Move selected to Someday/Maybe");
    expect(el(".move-ideas").hasAttribute("disabled")).toBe(true);
    const checks = all(".project-possibilities input");
    checks[0].click();
    checks[2].click();
    click(".move-ideas");
    await vi.waitFor(() => expect(main()?.trimEnd()).toContain(["** SOMEDAY Visit",
      "** SOMEDAY Later", marker, "* End", "* SOMEDAY Ski", "** Routes", "Details", "* SOMEDAY Hike"].join("\n")));
  } finally {
    confirm.mockRestore();
  }
});

it("offers ideas after editor completion and leaves them untouched by default", async () => {
  const source = ["* TODO Trip", marker, "** TODO Pack", "** SOMEDAY Visit"].join("\n");
  await load(source);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  try {
    click(".projects-link");
    editProject();
    const state = el("#add-task-state") as HTMLSelectElement;
    state.value = "DONE";
    state.dispatchEvent(new Event("change", { bubbles: true }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Open actions · 1."));
    click(".keep-ideas");
    await vi.waitFor(() => expect(main()).toMatch(/^\* DONE Trip[\s\S]*\n\*\* TODO Pack\n\*\* SOMEDAY Visit$/));
  } finally {
    confirm.mockRestore();
  }
});

it("folds with the project title and edits from More without changing the fold", async () => {
  await load(["* TODO Trip", marker].join("\n"));
  click(".projects-link");
  const row = el(".project-row") as HTMLDetailsElement;
  click(".project-title");
  expect(row.open).toBe(true);
  expect(el(".add-panel[open]")).toBeNull();
  click(".project-title");
  expect(row.open).toBe(false);
  editProject();
  expect(row.open).toBe(false);
  expect((el(".add-panel[open] #add-title") as HTMLInputElement).value).toBe("Trip");
});

it("shares automatic Next across filters and project groups while editing the real status", async () => {
  const source = ["* TODO Trip", "DEADLINE: <2099-12-20 Sun>", marker, "** TODO Pack", "** TODO Print", "** NEXT Call"].join("\n");
  await load(source);
  click(".projects-link");
  editProject();
  field("project-mode", "sequential");
  cancel();
  await vi.waitFor(() => expect(main()).toBe(source.replace(":END:", ":PROJECT-MODE: sequential\n:END:")));
  click(".project-row > summary");
  expect(el(".project-summary-meta").textContent).toContain("2 next actions");
  expect(all(".project-action .project-edit").map(n => n.textContent)).toEqual(["Pack", "Call", "Print"]);
  expect(el(".project-action .project-meta").textContent).toBe("Next automatically");
  expect(el(".project-action select")).toBeNull();
  click(".agenda-link");
  const filter = (state: string) => {
    const select = el("#agenda-task-state") as HTMLSelectElement;
    select.value = state;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return all(".undated-item .item-title-text").map(e => e.textContent);
  };
  expect(filter("TODO")).toEqual(["Print"]);
  expect(filter("NEXT")).toEqual(["Pack", "Call"]);
  click(".undated-item .item-title");
  expect((el("#add-task-state") as HTMLSelectElement).value).toBe("TODO");
  expect(el(".automatic-next").hidden).toBe(false);
  cancel();
  click(".projects-link");
  editProject();
  field("project-mode", "parallel");
  expect(el(".project-summary-meta").textContent).toContain("3 next actions");
  field("project-mode", "");
  expect(el(".project-summary-meta").textContent).toContain("1 next action");
  await vi.waitFor(() => expect(main()).toBe(source));
});

it("preserves unsupported execution properties on unrelated edits", async () => {
  const source = ["* TODO Trip", marker.replace(":END:", ":PROJECT-MODE: custom\n:END:"), "** TODO Pack"].join("\n");
  await load(source);
  click(".projects-link");
  expect(el(".project-attention").textContent).toBe("No next action");
  editProject();
  expect((el("#add-project-mode") as HTMLSelectElement).disabled).toBe(true);
  field("title", "Tour");
  await vi.waitFor(() => expect(main()).toBe(source.replace("Trip", "Tour")));
});

it("filters dated parallel actions by availability without duplicating rows", async () => {
  const today = formatYMD(new Date());
  const source = ["* Trip", marker.replace(":END:", ":PROJECT-MODE: parallel\n:END:"),
    "** TODO Today", "SCHEDULED: <" + today + ">", "** TODO Later", "SCHEDULED: <2099-12-20 Sun>",
    "** TODO Open", "** SOMEDAY Idea"].join("\n");
  await load(source);
  const select = el("#agenda-task-state") as HTMLSelectElement;
  select.value = "NEXT";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  expect(all(".item-title-text").map(e => e.textContent)).toEqual(["Today", "Open"]);
  expect(main()).toBe(source);
  click(".projects-link");
  expect(el(".project-summary-meta").textContent).toContain("3 next actions");
});

it("searches agenda titles, tags and enclosing projects together across lists and dates", async () => {
  const today = formatYMD(new Date());
  await load(["#+FILETAGS: :privat:", "* Juleferie :vinter:", marker, "** TODO Pakk alt", "** WAITING Svar", "** SOMEDAY Skitur",
    "** Reise", marker, "*** Tog til Oslo :billetter:", "<" + today + " 13:02>", "*** TODO Betal",
    "DEADLINE: <" + today + ">", "* Jobb", marker, "** TODO Tog til Bergen",
    "* Juleferie notes", "** TODO Unrelated"].join("\n"));
  const titles = () => all(".item-title-text").map(e => e.textContent).sort();
  search("jULEferie");
  expect(titles()).toEqual(["Betal", "Pakk alt", "Skitur", "Svar", "Tog til Oslo"]);
  const input = el("#agenda-search") as HTMLInputElement;
  input.value = "BILLETT";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  expect(titles()).toEqual(["Tog til Oslo"]);
  input.value = "tog juleferie reise #VINTER privat";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  expect(titles()).toEqual(["Tog til Oslo"]);
  expect(el(".project-link").textContent).toBe("Reise");
  const filter = el("#agenda-task-state") as HTMLSelectElement;
  filter.value = "TODO";
  filter.dispatchEvent(new Event("change", { bubbles: true }));
  expect(titles()).toEqual([]);
});

it("promotes an existing tag, adds tagged members and removes only the declaration", async () => {
  const original = "* NEXT Test :mediant:\n";
  await load(original);
  key("3");
  expect(el(".areas input")).toBeNull();
  click(".area-new");
  expect(el(".new-area .add-section-details .add-section-label").textContent).toBe("New area");
  const input = el("#area-tag") as HTMLInputElement;
  input.value = "mediant";
  enter("Personal tool");
  expect(el(".add-panel[open]")).toBeNull();
  await vi.waitFor(() => expect(main()).toContain("* Personal tool\n:PROPERTIES:\n:AREA: mediant\n:END:"));
  expect(main()?.startsWith(original)).toBe(true);
  expect(el(".areas .project-edit").textContent).toBe("Test");
  click(".areas .project-add");
  enter("NEXT Research");
  cancel();
  await vi.waitFor(() => expect(inbox()).toMatch(/NEXT Research\s+:mediant:/));
  expect(all(".areas .project-edit")).toHaveLength(2);
  click(".areas .project-more");
  click(".area-edit");
  expect((el("#add-area") as HTMLInputElement).value).toBe("mediant");
  field("title", "My tool");
  expect(el(".areas .project-title").textContent).toBe("My tool");
  cancel();
  vi.stubGlobal("confirm", vi.fn().mockReturnValueOnce(false).mockReturnValue(true));
  click(".areas .project-more");
  click(".area-remove");
  expect(el(".areas .project-title")).toBeTruthy();
  click(".areas .project-more");
  click(".area-remove");
  await vi.waitFor(() => expect(main()).not.toContain(":AREA:"));
  expect(main()).toContain("* My tool");
  expect(main()).toContain(original);
  expect(all(".areas .project-row")).toHaveLength(0);
});

it("opens web links in expanded descriptions without editing the task", async () => {
  const url = "https://www.komplett.no/product/1339879/anker-lader-140w-4-porter-pd-31";
  const source = ["* TODO Lader", url, "Se [[https://example.org][alternativ]].",
    "[[javascript:alert(1)][unsafe]] ~https://example.org/code~"].join("\n");
  await load(source);
  click(".tasks-section .description-toggle");
  const links = all(".item-body a");
  expect(links.map(link => link.textContent)).toEqual([url, "alternativ"]);
  expect(links[0].getAttribute("href")).toBe(url);
  expect(links[0].getAttribute("target")).toBe("_blank");
  expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  links[0].removeAttribute("href"); // Exercise click handling without navigating in happy-dom.
  links[0].dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(el(".add-panel[open]")).toBeNull();
  expect(main()).toBe(source);
});

it("folds descriptions independently across agenda appearances without editing the entry", async () => {
  const source = [
    "* WAITING Review", `SCHEDULED: <${formatYMD(new Date())} 10:00>`,
    "First line", "<em>Second line</em>", "- [ ] Read", "* TODO Plain",
  ].join("\n");
  await load(source);
  const toggle = ".waiting-section .description-toggle";
  expect(el(".tasks-section .description-toggle")).toBeNull();
  expect(el(toggle).getAttribute("aria-expanded")).toBe("false");
  expect(el(".waiting-section .item-body").hidden).toBe(true);
  click(toggle);
  expect(el(".waiting-section .item-body").textContent).toBe("First line\n<em>Second line</em>");
  expect(el(".item-body em")).toBeNull();
  expect(el(".scheduled-item .item-body").hidden).toBe(true);
  expect(el(".waiting-section .checkbox-list-items").hidden).toBe(true);
  click(".waiting-section .item-body");
  expect(el(".add-panel[open]")).toBeNull();
  click(".projects-link");
  click(".agenda-link");
  expect(el(toggle).getAttribute("aria-expanded")).toBe("true");
  click(toggle);
  expect(el(".waiting-section .item-body").hidden).toBe(true);
  expect(main()).toBe(source);
  click(".waiting-section .item-title");
  expect(el(".add-panel[open]")).not.toBeNull();
});

it("keeps description controls separate from project and area folds, actions and events", async () => {
  await load(["* Art", ":PROPERTIES:", ":AREA: art", ":END:", "Area notes",
    "* TODO Exhibit :art:", marker, "Project notes", "** NEXT Paint", "Use oils",
    "** Opening", "<2099-01-01>", "#+begin_src description", "  Bring tickets", "#+end_src"].join("\n"));
  for (const link of [".projects-link", ".areas-link"]) {
    click(link);
    const summary = ".project-row > summary";
    click(summary + " .description-toggle");
    expect(el(summary + " .item-body").textContent).toBe(link === ".areas-link" ? "Area notes" : "Project notes");
    expect(el(".project-row[open]")).toBeNull();
    click(summary);
    const action = ".project-action .description-toggle";
    expect(el(action).getAttribute("aria-expanded")).toBe("false");
    click(action);
    expect(el(".project-action .item-body").textContent).toBe("Use oils");
    click(".project-event + .description-toggle");
    expect(el(".project-event").closest(".described-title")?.querySelector(".item-body")?.textContent).toBe("Bring tickets");
    expect(el(".add-panel[open]")).toBeNull();
  }
  click(".project-edit");
  expect((el("#add-title") as HTMLInputElement).value).toBe("Paint");
});

it("marks explicit and automatic Next rings in Projects and Areas", async () => {
  await load(["* Art", ":PROPERTIES:", ":AREA: art", ":END:",
    "* Exhibit :art:", marker.replace(":END:", ":PROJECT-MODE: sequential\n:END:"),
    "** TODO Sketch", "** TODO Frame", "** NEXT Paint"].join("\n"));
  for (const link of [".projects-link", ".areas-link"]) {
    click(link);
    expect(all('.project-toggle[data-state="NEXT"] + div .project-edit').map(row => row.textContent))
      .toEqual(["Sketch", "Paint"]);
  }
});

it("tints open actions scheduled today in Projects and Areas independently of deadlines", async () => {
  const today = formatYMD(new Date());
  await load(["* Art", ":PROPERTIES:", ":AREA: art", ":END:", "* TODO Exhibit :art:", marker,
    "** NEXT Paint", `SCHEDULED: <${today}>`,
    "** TODO Frame", `SCHEDULED: <${today} 16:30> DEADLINE: <2099-12-21>`,
    "** TODO Pack", `DEADLINE: <${today}> SCHEDULED: <2099-12-21>`,
    "** DONE Sketch", `SCHEDULED: <${today}>`].join("\n"));
  for (const link of [".projects-link", ".areas-link"]) {
    click(link);
    expect(all(".project-action.is-today .project-edit").map(row => row.textContent)).toEqual(["Paint", "Frame"]);
    expect(el(".project-deadline.is-today")).toBeNull();
  }
});

it("highlights only today's upcoming events in Projects and Areas", async () => {
  const today = formatYMD(new Date());
  await load(["* Art", ":PROPERTIES:", ":AREA: art", ":END:",
    "* TODO Exhibit :art:", marker, "** Setup", `<${today}>`,
    "** Opening", `<${today} 19:30>`, "** Closing", "<2099-12-21>"].join("\n"));
  for (const link of [".projects-link", ".areas-link"]) {
    click(link);
    expect(all(".project-event").map(row => row.classList.contains("is-today"))).toEqual([true, true, false]);
  }
});

it("shows agenda priority marks on titles in Projects and Areas without adding filter controls", async () => {
  await load(["* Art", ":PROPERTIES:", ":AREA: art", ":END:",
    "* TODO [#A] Exhibit :art:", marker, "** NEXT [#B] Paint", "** [#C] Opening", "<2099-01-01>"].join("\n"));
  for (const [link, project] of [[".projects-link", ".project-title"], [".areas-link", ".project-link"]]) {
    click(link);
    expect(el(project + " .priority-A").textContent).toBe("!!!");
    expect(el(".project-edit .priority-B").textContent).toBe("!!");
    expect(el(".project-event-title .priority-C").textContent).toBe("!");
    expect(el(".item-priority[data-action]")).toBeNull();
  }
});

it("counts available todos separately in Norwegian area summaries", async () => {
  localStorage.setItem("mediant-locale", "nb");
  await load(["* Kunst :art:", ":PROPERTIES:", ":AREA: art", ":END:",
    "** NEXT Tegne", "** TODO Male", "** TODO Ramme inn", "** MAYBE Stille ut",
    "** TODO Vente", ":PROPERTIES:", ":EARLIEST: 2099-01-01", ":END:"].join("\n"));
  click(".areas-link");
  const summary = () => el(".areas .project-summary-meta").textContent;
  expect(summary()).toBe("1 neste · 2 oppgaver · 1 mulighet");
  click(".areas .project-row > summary");
  all(".areas .project-toggle")[1].click();
  await vi.waitFor(() => expect(summary()).toBe("1 neste · 1 oppgave · 1 mulighet"));
});

it("keeps Someday/Maybe open in Areas across consecutive completions", async () => {
  await load(["* Art :art:", ":PROPERTIES:", ":AREA: art", ":END:",
    "** MAYBE Sketch", "** SOMEDAY Paint", "** SOMEDAY/MAYBE Draw"].join("\n"));
  click(".areas-link");
  click(".areas .project-row > summary");
  click(".areas .project-content details > summary");
  const open = ".areas .project-row[open] .project-content > details[open]";
  for (const title of ["Sketch", "Paint"]) {
    click(open + " .project-toggle");
    await vi.waitFor(() => expect(main()).toContain("** DONE " + title));
    expect(all(open + " > summary").map(node => node.textContent)).toEqual([
      "Someday/Maybe · " + (title === "Sketch" ? 2 : 1),
    ]);
  }
  expect(el(open + " .project-edit").textContent).toBe("Draw");
});

it("edits a note directly from its area without leaving the view", async () => {
  const area = "* Art :art:\n:PROPERTIES:\n:AREA: art\n:END:\n";
  await load(area + "** Sketchbook\n");
  click(".areas-link");
  click(".areas .project-row > summary");
  click(".areas .area-note");
  expect((el(".add-panel[open] #add-title") as HTMLInputElement).value).toBe("Sketchbook");
  field("title", "Studies");
  await vi.waitFor(() => expect(main()).toBe(area + "** Studies\n"));
  expect(el(".areas .area-note").textContent).toBe("Studies");
});

it("shows empty areas without review and exposes every conflicting declaration", async () => {
  const area = ":PROPERTIES:\n:AREA: art\n:END:";
  localStorage.setItem("mediant-inbox.org", "* Other\n" + area);
  await load("* Art\n" + area + "\n* Music :music:\n:PROPERTIES:\n:AREA: music\n:END:");
  click(".areas-link");
  expect(all(".areas > .project-link")).toHaveLength(2);
  expect(all(".areas .project-title").map(e => e.textContent)).toEqual(["Music"]);
  expect(el(".areas .project-summary-meta")).toBeNull();
  expect(el(".areas .project-row").textContent).not.toContain("#music");
  expect(el(".areas .project-menu .project-document")).toBeTruthy();
  expect(all(".areas .project-content details")).toHaveLength(0);
  expect(el(".inbox-link").textContent).toContain("0");
  click(".areas > .project-link");
  click("#add-area");
  cancel();
  expect(all(".areas .project-title")).toHaveLength(2);
});

it("suggests a tag from the area name and lets the user resolve duplicates before saving", async () => {
  await load("* Art\n:PROPERTIES:\n:AREA: rabbit_art\n:END:");
  click(".areas-link");
  click(".area-new");
  enter("Rabbit Art");
  expect(el(".new-area[open] .more-options[open]")).toBeTruthy();
  expect(el(".capture-error").textContent).toContain("conflict");
  expect((el("#area-tag") as HTMLInputElement).placeholder).toBe("rabbit_art");
  field("title", "Rabbit Music");
  click(".new-area .inbox-file");
  await vi.waitFor(() => expect(main()).toContain("* Rabbit Music\n:PROPERTIES:\n:AREA: rabbit_music"));
  expect(all(".areas .project-row")).toHaveLength(2);
  click(".inbox-capture");
  expect(el(".add-panel.new-area")).toBeNull();
  enter("NEXT Other");
  await vi.waitFor(() => expect(inbox()?.trim()).toBe("* NEXT Other"));
});

it("keeps an area's existing task fields behind More options and restores ordinary editing", async () => {
  const source = [
    "* Personal", "** TODO [#A] Music :music:", "DEADLINE: <2099-01-01 Thu>",
    ":PROPERTIES:", ":AREA: music", ":END:", "- [ ] Listen", "* TODO Other",
  ].join("\n");
  await load(source);
  click(".areas-link");
  click(".area-edit");
  const more = el(".editing-area .more-options") as HTMLDetailsElement;
  expect(more.open).toBe(false);
  expect(el(".add-delete-btn").parentElement).toBe(el(".add-form").lastElementChild);
  expect(more.contains(el(".add-delete-btn"))).toBe(false);
  expect(all('.editing-area [role="switch"]').map(node => node.id)).toEqual(["add-area"]);
  expect(el(".area-location").textContent).toContain("Mediant.org › Personal");
  expect(el("#add-description").closest(".more-options")).toBeNull();
  expect(el("#add-description").parentElement!.style.display).not.toBe("none");
  expect(el(".more-options summary").textContent).toContain("Deadline");
  for (const field of ["#add-task-state", "#add-project", "#add-dead", ".priority-stepper-field", ".edit-checkboxes"]) {
    expect(more.contains(el(field))).toBe(true);
  }
  field("title", "Songs");
  await vi.waitFor(() => expect(main()).toContain(source.replace("Music", "Songs")));
  click(".more-options summary");
  field("task-state", "NEXT");
  await vi.waitFor(() => expect(main()).toContain("** NEXT [#A] Songs"));
  click("#add-area");
  expect(el(".editing-area")).toBeNull();
  expect(more.contains(el("#add-task-state"))).toBe(false);
  click("#add-area");
  expect(more.contains(el("#add-task-state"))).toBe(true);
  cancel();
  click(".inbox-capture");
  expect(el("#add-task-state").closest(".more-options")).toBeNull();
  expect(el("#add-dead").closest(".more-options")).toBeNull();
  expect(el(".area-location").hidden).toBe(true);
});

it("folds Later by default, edits only the local date and restores inherited availability", async () => {
  const source = ["* Trip", marker.replace(":END:", ":EARLIEST: 2099-01-10\n:END:"),
    "** TODO Pack", ":PROPERTIES:", ":ID: keep", ":END:"].join("\n");
  await load(source);
  const header = ".later-section .day-header";
  expect(el(header).getAttribute("aria-expanded")).toBe("false");
  click(header);
  expect(el(".later-section .undated-item").textContent).toContain("Earliest 10 January 2099");
  click(".later-section .item-title-text");
  expect((el("#add-earliest") as HTMLInputElement).value).toBe("");
  expect(el(".inherited-earliest").textContent).toContain("10 January 2099");
  click("#add-earliest-summon");
  field("earliest", "15/01/2099 10:00-11:00");
  expect(main()).toBe(source);
  field("earliest", "15/01/2099 21:00");
  await vi.waitFor(() => expect(main()).toBe(source.replace(":ID: keep", ":ID: keep\n:EARLIEST: 2099-01-15 21:00")));
  expect(el(".later-section .undated-item").textContent).toContain("15 January 2099 21:00");
  cancel();
  click(".later-section .item-title-text");
  expect((el("#add-earliest") as HTMLInputElement).value).toBe("15/01/2099 21:00");
  field("earliest", "");
  await vi.waitFor(() => expect(main()).toBe(source));
  expect(el(".later-section .undated-item").textContent).toContain("10 January 2099");
});

it("captures Earliest independently of a plan and resets the next capture", async () => {
  await load("* Notes");
  key("q");
  enter("Pack :e 10/01/2099 21:00 :s 15/01/2099");
  await vi.waitFor(() => expect(inbox()).toContain("* TODO Pack\nSCHEDULED: <2099-01-15 Thu>\n:PROPERTIES:\n:EARLIEST: 2099-01-10 21:00\n:END:"));
  expect((el("#add-earliest") as HTMLInputElement).value).toBe("");
  expect(all(".later-section .undated-item")).toHaveLength(1);
});

it("combines matching availability and scheduled labels across views while retaining distinct plans", async () => {
  localStorage.setItem("mediant-locale", "nb");
  const source = ["* Hjem", ":PROPERTIES:", ":AREA: hjem", ":END:",
    "* Hage :hjem:", "SCHEDULED: <2099-01-01 21:00>", marker.replace(":END:", ":EARLIEST: 2099-01-01 21:00\n:END:"),
    "** TODO Vanne", "SCHEDULED: <2099-01-01 21:00> DEADLINE: <2099-01-01 21:00>",
    "** TODO Plante", "SCHEDULED: <2099-01-01 21:30>",
    "** TODO Hente", "SCHEDULED: <2099-01-02 12:00>", ":PROPERTIES:", ":EARLIEST: 2099-01-02 07:00", ":END:",
    "** TODO Så", "SCHEDULED: <2099-01-02 12:00>",
    "** TODO Luke", "SCHEDULED: <2099-01-01 21:00-22:00>"].join("\n");
  await load(source);
  const shared = "Tidligst og planlagt 1. januar 2099 21:00";
  expect(el(".later-section .undated-item").textContent).toContain(shared);
  click(".projects-link");
  expect(el(".project-summary-meta").textContent).toContain(shared);
  for (const view of [".projects", ".areas"]) {
    if (view === ".areas") click(".areas-link");
    const meta = (title: string) => all(view + " .project-action")
      .find(row => row.querySelector(".project-edit")?.textContent === title)?.querySelector(".project-meta")?.textContent;
    expect(meta("Vanne")).toBe(shared + " · Frist 1. januar 2099 21:00");
    expect(meta("Plante")).toBe("Tidligst 1. januar 2099 21:00 · Planlagt 21:30");
    expect(meta("Hente")).toBe("Tidligst 2. januar 2099 07:00 · Planlagt 12:00");
    expect(meta("Så")).toBe("Tidligst 1. januar 2099 21:00 · Planlagt 2. januar 2099 12:00");
    expect(meta("Luke")).toBe("Tidligst 1. januar 2099 21:00 · Planlagt 21:00–22:00");
  }
  expect(main()).toBe(source);
});
