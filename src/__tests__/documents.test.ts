// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const el = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const click = (selector: string) => el(selector).click();
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

async function loadStatic(source: string) {
  localStorage.setItem("mediant-org-source", source);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 404 })));
  await import("../main.ts");
  await vi.waitFor(() => expect(el(".input-load-btn")).toBeTruthy());
  click(".input-load-btn");
}

describe("Documents", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    localStorage.clear();
    document.body.innerHTML = '<div id="agenda"></div>';
  });

  function change(id: string, value: string) {
    const field = el<HTMLInputElement | HTMLSelectElement>("#add-" + id);
    field.value = value;
    field.dispatchEvent(new Event(id === "task-state" ? "change" : "input", { bubbles: true }));
  }

  it("opens long descriptions at the top and keeps trailing blank lines when editing", async () => {
    const lines = ["  First", "", "  * Example", ...Array(12).fill("  More"), "  ", "", "  "];
    const source = ["* SOMEDAY Idea", "#+begin_src description", ...lines, "#+end_src", "", "* Next"].join("\n");
    await loadStatic(source);
    click(".documents-link");
    click(".document-edit");
    const field = el<HTMLTextAreaElement>("#add-description");
    expect(field.value).toBe(lines.map(line => line.slice(2)).join("\n"));
    field.setSelectionRange(field.value.length, field.value.length);
    field.scrollTop = 100;
    el("dialog").dispatchEvent(new Event("cancel"));
    click(".document-edit");
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(0);
    expect(field.scrollTop).toBe(0);
    expect(field.getAttribute("rows")).toBe("10");
    change("description", field.value.replace("First", "Edited"));
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(source.replace("First", "Edited")));
  });

  it("opens a list-only description and saves it in place without changing other sections", async () => {
    const body = "- Jakke :: Velg **større**\n- Sko :: Velg en halv størrelse opp";
    const source = ["* Størrelser", ":PROPERTIES:", ":ID: test", ":END:", ...body.split("\n"),
      "** Neste", "- Behold"].join("\r\n");
    await loadStatic(source);
    click(".documents-link");
    click(".document-file > .document-section > .document-edit");
    const field = el<HTMLTextAreaElement>("#add-description");
    expect(field.value).toBe(body);
    change("description", body.replace("Jakke", "Frakk"));
    const updated = source.replace("Jakke", "Frakk");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(updated));
    el("dialog").dispatchEvent(new Event("cancel"));
    click(".document-file > .document-section > .document-edit");
    expect(el<HTMLTextAreaElement>("#add-description").value).toBe(body.replace("Jakke", "Frakk"));
  });

  it("moves whole siblings, keeps folds with their subtrees and edits the new address", async () => {
    const first = "** First\nBody\n*** Child\n";
    const second = "** Second\n";
    await loadStatic("* Parent\n" + first + second + "* Last\n");
    click(".documents-link");
    const row = (name: string) => el(`.document-edit[aria-label$="· ${name}"]`).parentElement!;
    const move = (name: string, direction: string) => row(name).querySelector<HTMLButtonElement>(`:scope > .document-move-${direction}`);
    expect(move("First", "up")).toBeNull();
    expect(move("Child", "down")).toBeNull();
    expect(move("Second", "down")).toBeNull();
    row("First").querySelector("details")!.open = false;
    move("First", "down")!.click();
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("* Parent\n" + second + first + "* Last\n"));
    expect(row("First").querySelector("details")!.open).toBe(false);
    expect(row("Second").querySelector("details")!.open).toBe(true);
    move("First", "up")!.click();
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("* Parent\n" + first + second + "* Last\n"));
    click('.document-edit[aria-label$="· Second"]');
    expect(el<HTMLInputElement>("#add-title").value).toBe("Second");
  });

  it("never crosses a hidden sibling during tag filtering or search", async () => {
    const source = "* Pick A :work:\n* Hidden\n* Pick B :work:\n* Pick C :work:\n";
    await loadStatic(source);
    click(".documents-link");
    const arrow = (direction: string, name: string) => el<HTMLButtonElement>(`.document-move-${direction}[aria-label$="· Pick ${name}"]`);
    const checkGap = () => {
      expect(arrow("down", "A").disabled).toBe(true);
      expect(arrow("up", "B").disabled).toBe(true);
      expect(arrow("down", "B").disabled).toBe(false);
      arrow("down", "A").click();
      expect(localStorage.getItem("mediant-org-source")).toBe(source);
    };
    click('.agenda-tag-menu input[value="work"]');
    checkGap();
    click('.agenda-tag-menu input[value="work"]');
    expect(arrow("down", "A").disabled).toBe(false);
    click(".search-toggle");
    const input = el<HTMLInputElement>("#agenda-search");
    input.value = "Pick";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    checkGap();
    arrow("down", "B").click();
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("* Pick A :work:\n* Hidden\n* Pick C :work:\n* Pick B :work:\n"));
    expect(el<HTMLInputElement>("#agenda-search").value).toBe("Pick");
    expect(arrow("up", "C").disabled).toBe(true);
    click(".search-toggle");
    expect(arrow("up", "C").disabled).toBe(false);
  });

  it("opens the edited source under its parent from the panel footer", async () => {
    await loadStatic("* Parent\n** TODO Original\n");
    click(".item-title");
    change("title", "Updated");
    click(".add-delete-btn + .add-source-btn");
    expect(el(".add-panel[open]")).toBeNull();
    expect(document.activeElement?.textContent).toContain("Updated");
    expect(document.activeElement?.matches(".document-file[open] details[open] details[open] > summary")).toBe(true);
    click(".document-section .document-section .document-edit");
    click(".add-source-btn");
    expect(document.activeElement?.textContent).toContain("Updated");
  });

  it("promotes and demotes a plain heading in place, keeping all three date roles", async () => {
    const tail = ":PROPERTIES:\n:ID: keep\n:END:\n";
    const body = "Prose\n- [ ] Music\n** Child\n";
    await loadStatic("* Concert :music:\n" + tail + body);
    click(".documents-link");
    click(".document-file > .document-section > .document-edit");
    expect(el<HTMLSelectElement>("#add-task-state").value).toBe("");
    change("task-state", "TODO");
    click("#add-when-summon");
    expect(el("#add-when").closest<HTMLElement>(".add-field")!.style.display).toBe("");
    change("when", "12/02/2027 19:00");
    change("sched", "01/02/2027");
    change("dead", "10/02/2027");
    const text = "Concert :music:\nDEADLINE: <2027-02-10 Wed> SCHEDULED: <2027-02-01 Mon>\n" +
      tail + "<2027-02-12 Fri 19:00>\n" + body;
    const saved = () => localStorage.getItem("mediant-org-source");
    await vi.waitFor(() => expect(saved()).toBe("* TODO " + text));
    change("task-state", "");
    await vi.waitFor(() => expect(saved()).toBe("* " + text));
    el("dialog").dispatchEvent(new Event("cancel"));
    click(".document-file > .document-section > .document-edit");
    expect(el<HTMLInputElement>("#add-sched").value).toBe("01/02/2027");
    expect(el<HTMLInputElement>("#add-dead").value).toBe("10/02/2027");
    expect(el<HTMLInputElement>("#add-when").value).toBe("12/02/2027 19:00");
    change("task-state", "NEXT");
    change("title", "Recital");
    await vi.waitFor(() => expect(saved()).toBe("* NEXT " + text.replace("Concert", "Recital")));
  });

  it.each([
    ["", "TODO", "Prose <2027-02-01 Mon 19:00> stays."],
    ["TODO", "", "SCHEDULED: <2027-02-01 Mon>"],
  ])("preserves rule source when changing status from '%s' to '%s'", async (from, to, date) => {
    const drawer = ":PROPERTIES:\n:RRULE: FREQ=WEEKLY;BYDAY=MO,TH\n:END:\n";
    const content = (state: string) => "* " + (state ? state + " " : "") + "Practice\n" +
      (from ? date + "\n" + drawer : drawer + date);
    await loadStatic(content(from));
    click(".documents-link");
    click(".document-edit");
    change("task-state", to);
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(content(to)));
    change("task-state", from);
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(content(from)));
  });

  it("keeps a concert rule on its event when adding status and a rehearsal date", async () => {
    const rule = "FREQ=WEEKLY;BYDAY=MO,TH";
    await loadStatic("* Concert\n:PROPERTIES:\n:RRULE: " + rule + "\n:END:\n<2027-02-01 Mon 19:00>");
    click(".documents-link");
    click(".document-edit");
    change("task-state", "TODO");
    change("sched", "30/01/2027");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(
      "* TODO Concert\nSCHEDULED: <2027-01-30 Sat>\n:PROPERTIES:\n:M1-TEXT_2027-02-01_1900___-RRULE: " + rule + "\n:END:\n<2027-02-01 Mon 19:00>"));
  });

  it("can remove both status and a date from a task without losing the note", async () => {
    await loadStatic("* TODO Practice\nProse <2027-02-01 Mon> stays.\n");
    click(".documents-link");
    click(".document-edit");
    change("task-state", "");
    change("when", "");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("* Practice\nProse  stays.\n"));
  });

  it("keeps the agenda editor open after demotion and logs the next status change to DONE", async () => {
    await loadStatic("* TODO Practice\n");
    click(".item-title");
    change("task-state", "");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("* Practice\n"));
    expect(el<HTMLDialogElement>("dialog").open).toBe(true);
    change("task-state", "NEXT");
    change("task-state", "DONE");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toMatch(
      /^\* DONE Practice\n:LOGBOOK:\n- State "DONE" +from "NEXT" +\[/));
  });

  it("keeps custom status keywords while editing ordinary fields", async () => {
    await loadStatic("#+TODO: OPEN | FILED\n* OPEN Note\n");
    click(".documents-link");
    click(".document-edit");
    expect(el<HTMLSelectElement>("#add-task-state").disabled).toBe(true);
    change("title", "Memo");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("#+TODO: OPEN | FILED\n* OPEN Memo\n"));
  });

  it("starts with the title and only adds dates or status on request", async () => {
    await loadStatic("* Notes\n");
    const add = () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    add();
    expect(document.activeElement).toBe(el("#add-title"));
    expect(el("#add-type-event")).toBeNull();
    expect(el<HTMLSelectElement>("#add-task-state").value).toBe("");
    click("#add-when-summon");
    change("title", "Concert");
    change("when", "12/02/2027 19:00");
    change("task-state", "TODO");
    change("dead", "10/02/2027");
    click("dialog");
    const captured = "* TODO Concert\nDEADLINE: <2027-02-10 Wed>\n<2027-02-12 Fri 19:00>\n";
    await vi.waitFor(() => expect(localStorage.getItem("mediant-inbox.org")).toBe(captured));
    add();
    expect(el<HTMLSelectElement>("#add-task-state").value).toBe("");
    expect(el<HTMLInputElement>("#add-when").value).toBe("");
    change("title", "Journal");
    click("dialog");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-inbox.org")).toBe(captured + "* Journal\n"));
  });

  it("keeps tagged captures in both Inbox and their area until filed", async () => {
    await loadStatic("* Music\n:PROPERTIES:\n:AREA: music\n:END:\n");
    click(".inbox-capture");
    change("title", "Concert #music");
    el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(localStorage.getItem("mediant-inbox.org")).toContain("* Concert :music:"));
    click(".add-panel");
    click(".inbox-link");
    expect(el(".inbox-link").textContent).toBe("Inbox · 1");
    expect(el(".inbox-title").textContent).toBe("Concert");
    click(".areas-link");
    expect(el(".area-note").textContent).toBe("Concert");
    click(".inbox-link");
    click(".inbox-row");
    click(".inbox-file");
    await vi.waitFor(() => expect(el(".inbox-link").textContent).toBe("Inbox · 0"));
    expect(localStorage.getItem("mediant-org-source")).toContain("* Concert :music:");
    click(".areas-link");
    expect(el(".area-note").textContent).toBe("Concert");
    click(".documents-link");
    expect(el(".documents").textContent).toContain("Concert");
  });

  it("clarifies a capture in place and returns it to Inbox until filed", async () => {
    await loadStatic("* Archive\n");
    click(".inbox-capture");
    const quick = el<HTMLInputElement>("#add-title");
    quick.value = "Concert #music";
    quick.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(el(".inbox-link").textContent).toBe("Inbox · 1"));
    click(".add-panel");
    click(".inbox-link");
    click(".inbox-row");
    change("task-state", "TODO");
    expect(el(".inbox-link").textContent).toBe("Inbox · 0");
    expect(el<HTMLDialogElement>("dialog").open).toBe(true);
    change("when", "12/02/2027");
    change("task-state", "");
    expect(el(".inbox-link").textContent).toBe("Inbox · 0");
    el("dialog").dispatchEvent(new Event("cancel"));
    await vi.waitFor(() => expect(localStorage.getItem("mediant-inbox.org")).toContain("<2027-02-12 Fri>"));
    click(".documents-link");
    click('.document-edit[aria-label$="· Concert"]');
    change("when", "");
    el("dialog").dispatchEvent(new Event("cancel"));
    click(".inbox-link");
    expect(el(".inbox-link").textContent).toBe("Inbox · 1");
    click(".inbox-row");
    click(".inbox-file");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-inbox.org")).toBe(""));
    expect(localStorage.getItem("mediant-org-source")).toContain("* Concert :music:");
    expect(el(".inbox-link").textContent).toBe("Inbox · 0");
  });

  it("searches across branches and chooses duplicate titles without submitting the editor", async () => {
    const source = "* TODO Move me\n* Choir\n** North\n*** Repertoire\n** South\n*** Repertoire\n";
    await loadStatic(source);
    click(".item-title");
    click(".summon-location");
    const search = el<HTMLInputElement>("#add-destination-search");
    const key = (key: string) => search.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    change("destination-search", "rptr");
    expect(all(".destination-choice")).toHaveLength(0);
    change("destination-search", "eper CHOIR iant.org");
    expect(all(".destination-choice small").map(n => n.textContent)).toEqual([
      "Mediant.org › Choir › North", "Mediant.org › Choir › South",
    ]);
    key("ArrowDown");
    key("ArrowUp");
    expect(el(".destination-results .active").textContent).toContain("North");
    key("ArrowDown");
    key("Enter");
    expect(document.activeElement).toBe(el("#inbox-destination"));
    expect(el("#inbox-destination").textContent).toContain("South");
    click("#inbox-destination");
    expect(el(".destination-choice").textContent).toContain("South");
    change("destination-search", "North");
    key("Escape");
    expect(el("#inbox-destination").textContent).toContain("South");
    expect(el<HTMLDialogElement>(".add-panel").open).toBe(true);
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
    click(".inbox-file");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(
      source.slice(source.indexOf("* Choir")) + "**** TODO Move me\n"));
  });

  it("keeps large outlines collapsed and pages broad matches without losing deep results", async () => {
    await loadStatic(Array.from({ length: 2000 }, (_, i) => "* Project " + i + "\n").join(""));
    click(".add-item-btn");
    click(".summon-location");
    expect(all(".destination-choice")).toHaveLength(2);
    change("destination-search", "project");
    expect(all(".destination-choice")).toHaveLength(50);
    change("destination-search", "project 1999");
    expect(el(".destination-choice").firstChild?.textContent).toBe("Project 1999");
  });

  it("files from the agenda after a planning edit shifts the destination", async () => {
    await loadStatic("* TODO Concert\n** Programme\n* Archive\n");
    click(".item-title");
    click(".summon-location");
    expect(document.activeElement).toBe(el("#add-destination-search"));
    expect(all(".destination-choice")).toHaveLength(1);
    click(".destination-results button:last-child");
    expect(all(".destination-choice").map(b => b.firstChild?.textContent)).toEqual(["Archive"]);
    click(".destination-choice");
    expect(localStorage.getItem("mediant-org-source")).toContain("* TODO Concert");
    change("dead", "10/02/2027");
    click(".inbox-file");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(
      "* Archive\n** TODO Concert\nDEADLINE: <2027-02-10 Wed>\n*** Programme\n"));
  });

  it("chooses a parent on creation and files the note back at the root from Documents", async () => {
    await loadStatic("* Project\n* Other\n");
    click(".add-item-btn");
    change("title", "Notes");
    click(".summon-location");
    change("destination-search", "roje");
    click(".destination-choice");
    click("dialog");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("* Project\n** Notes\n* Other\n"));
    click(".documents-link");
    click('.document-edit[aria-label$="· Notes"]');
    click(".inbox-file");
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe("* Project\n* Other\n* Notes\n"));
  });

  it("switches views with 1–5 in tab order without intercepting typing or browser shortcuts", async () => {
    await loadStatic("* TODO Plan");
    const press = (key: string, target = document.body, ctrlKey = false) =>
      target.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey, bubbles: true, cancelable: true }));
    const active = () => el(".view-nav [aria-current]").className;
    expect(press("2")).toBe(false);
    expect(active()).toBe("projects-link");
    press("3");
    expect(active()).toBe("areas-link");
    press("4");
    expect(active()).toBe("inbox-link");
    press("5");
    expect(active()).toBe("documents-link");
    expect(press("1", document.body, true)).toBe(true);
    click(".search-toggle");
    expect(press("2", el("#agenda-search"))).toBe(true);
    expect(active()).toBe("documents-link");
    click(".search-toggle");
    click(".document-edit");
    expect(press("1", el("#add-title"))).toBe(true);
    expect(press("2", el("dialog"))).toBe(true);
    expect(active()).toBe("documents-link");
    el("dialog").dispatchEvent(new Event("cancel"));
    press("1");
    expect(active()).toBe("agenda-link");
  });

  it("follows a file link from a highlighted heading to a folded, filtered document", async () => {
    vi.stubGlobal("EventSource", class {});
    const files = [
      { path: "A.org", version: "1", content: "* Read [[file:AI.org][Research]]!\n[[./AI.org]]" },
      { path: "AI.org", version: "2", content: "* Notes" },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ files, inbox: "Mediant.org" })));
    await import("../main.ts");
    await vi.waitFor(() => expect(el(".documents-link")).toBeTruthy());
    click(".documents-link");
    expect(el(".document-section summary").textContent).toBe("Read Research!");
    expect(el(".document-prose a").textContent).toBe("AI.org");
    click(".search-toggle");
    const input = el<HTMLInputElement>(".document-search input");
    input.value = "research";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const target = all(".document-file")[1] as HTMLDetailsElement;
    expect(target.hidden).toBe(true);
    click(".document-section summary a mark");
    expect(target.hidden).toBe(false);
    expect(target.open).toBe(true);
    expect(document.activeElement).toBe(target.querySelector("summary"));
  });

  it("links web addresses and Org labels while keeping unsafe, literal and missing targets inert", async () => {
    await loadStatic([
      "* See [[https://example.org/path?q=1&x=2][Site]]",
      "Visit (http://example.org).",
      "- [ ] [[https://example.org/help]]",
      "[[javascript:alert(1)][Bad]] [[file:Missing.org][Missing]] [[file:../AI.org]]",
      "~https://example.org/code~ =[[https://example.org/raw]]= ",
      "#+begin_src text", "https://example.org/source", "#+end_src",
    ].join("\n"));
    click(".documents-link");
    const links = all(".documents a") as HTMLAnchorElement[];
    expect(links.map(a => a.textContent)).toEqual(["Site", "http://example.org", "https://example.org/help"]);
    expect(links[0].href).toBe("https://example.org/path?q=1&x=2");
    expect(links.every(a => a.target === "_blank" && a.rel === "noopener noreferrer")).toBe(true);
    expect(el(".document-prose").textContent).toContain("Visit (http://example.org).");
    expect(el(".documents").textContent).toContain("[[file:Missing.org][Missing]]");
  });

  it("reads notes in source order and keeps code, tables and drawers inert", async () => {
    const source = [
      "#+TITLE: Journal", "Opening notes", "* Project :notes:", "First paragraph", "",
      "- Bring maps", "*** Research", ":PROPERTIES:", ":ID: retain", ":END:",
      "#+begin_src description", "  ,#+end_src", "  Second line", "#+end_src",
      "| Name | Count |", "| Oslo | 2 |", "#+begin_src html", "* Literal",
      '<img onerror="alert(1)">', "#+end_src", "** Decision", "Choose Oslo",
      "* COMMENT Private", "** Hidden", "* Next project", "Closing notes",
    ].join("\r\n");
    localStorage.setItem("mediant-locale", "nb");
    await loadStatic(source);
    expect(el(".documents-link").textContent).toBe("Dokumenter");
    click(".documents-link");
    expect(el(".documents-link").getAttribute("aria-current")).toBe("page");
    expect(el(".document-file > .document-title").textContent).toBe("Journal");
    expect(el(".document-file > .document-prose").textContent).toBe("Opening notes");
    const roots = all(".document-file > .document-section");
    expect(roots).toHaveLength(2);
    expect(roots[0].querySelector("summary")?.textContent).toContain("Project");
    expect(roots[0].querySelector("small")?.textContent).toBe("#notes");
    expect(all(".document-section .document-section > details > summary").map(n => n.textContent))
      .toEqual(["Research", "Decision"]);
    expect(roots[0].textContent).toContain("First paragraph\n\n- Bring maps");
    expect(roots[0].textContent).toContain("#+end_src\nSecond line");
    expect(el<HTMLDetailsElement>(".document-drawer").open).toBe(false);
    expect(el(".document-drawer").textContent).toContain("retain");
    expect(all("pre").some(n => n.textContent?.includes("| Oslo | 2 |"))).toBe(true);
    expect(roots[0].textContent).toContain('* Literal\r\n<img onerror="alert(1)">');
    expect(el(".documents img")).toBeNull();
    expect(all(".document-edit")).toHaveLength(4);
    expect(el(".documents").textContent).not.toContain("Hidden");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("folds status history and preserves clock lines inside the logbook", async () => {
    const source = '* DONE Reply\n:LOGBOOK:\n- State "DONE" from "WAITING" [2026-12-18 Fri 16:24]\nCLOCK: [2026-12-18 Fri 15:00]\n:END:';
    await loadStatic(source);
    click(".documents-link");
    const drawer = el<HTMLDetailsElement>(".document-drawer");
    expect(drawer.open).toBe(false);
    expect(drawer.querySelector(".document-planning")?.textContent).toBe("Waiting → Done · 18 December 2026 16:24");
    expect(drawer.textContent).toContain("CLOCK: [2026-12-18 Fri 15:00]");
    const control = el(".document-logbook > summary");
    expect(control.getAttribute("aria-label")).toBe("History · Reply");
    control.click();
    expect(drawer.open).toBe(true);
    control.click();
    expect(drawer.open).toBe(false);
    click(".search-toggle");
    const input = el<HTMLInputElement>("#agenda-search");
    input.value = "Waiting";
    input.dispatchEvent(new Event("input"));
    expect(drawer.open).toBe(true);
    expect(drawer.querySelector("mark")?.textContent).toBe("Waiting");
    input.value = "";
    input.dispatchEvent(new Event("input"));
    expect(drawer.open).toBe(false);
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("labels projects in headings and preserves unrelated and ambiguous drawer fields", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const source = ["* Sangopptak 2027", ":PROPERTIES:", ":PROJECT: t", ":END:",
      "** TODO Opptak", "* NEXT Utgivelse", ":PROPERTIES:", ":PROJECT: t", ":ID: keep", ":END:",
      "* Annet", ":PROPERTIES:", ":PROJECT: t", ":PROJECT: nil", ":END:"].join("\n");
    await loadStatic(source);
    click(".documents-link");
    expect(all(".document-project").map(badge => badge.parentElement?.textContent)).toEqual([
      "Prosjekt Sangopptak 2027", "Neste Prosjekt Utgivelse",
    ]);
    expect(all(".document-drawer pre").map(row => row.textContent)).toEqual([":ID: keep", ":PROJECT: t\n:PROJECT: nil"]);
    expect(el(".document-planning")).toBeNull();
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("shows who a Waiting task is waiting for and leaves inactive names in the drawer", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const source = ["* WAITING Rapporterte en feil", ":PROPERTIES:", ":WAITING_FOR: Obsidian devs", ":END:",
      "* WAITING Svar", ":PROPERTIES:", ":WAITING_FOR: Ada", ":ID: keep", ":END:",
      "* DONE Ferdig", ":PROPERTIES:", ":WAITING_FOR: Ola", ":END:"].join("\n");
    await loadStatic(source);
    click(".documents-link");
    expect(all(".document-planning").map(row => row.textContent)).toEqual(["Venter på Obsidian devs", "Venter på Ada"]);
    expect(all(".document-drawer pre").map(row => row.textContent)).toEqual([":ID: keep", ":WAITING_FOR: Ola"]);
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("shows Waiting in document headings and status history", async () => {
    const source = '* WAITING Reply\n- State "WAITING" from "TODO" [2026-12-18 Fri 16:24]';
    await loadStatic(source);
    click(".documents-link");
    expect(el(".document-status").textContent).toBe("Waiting");
    expect(el(".document-planning").textContent).toBe("Todo → Waiting · 18 December 2026 16:24");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("finds a refiled note with its descendants, keeps folds and edits tasks at their source spans", async () => {
    localStorage.setItem("mediant-inbox.org", "* Decision\nKeep the old bridge\n** Survey\nSite notes\n");
    await loadStatic("* Project\n** TODO Call\n* Archive\nOld notes\n");
    click(".inbox-link");
    click(".inbox-row");
    click(".summon-location");
    change("destination-search", "roje");
    click(".destination-choice");
    click(".inbox-file");
    await vi.waitFor(() => expect(document.body.inert).toBe(false));
    click(".documents-link");
    const project = el(".document-section");
    expect(project.textContent).toContain("Keep the old bridge");
    expect(project.querySelector(".document-section .document-section .document-section")?.textContent).toContain("Site notes");
    const archive = el<HTMLDetailsElement>(".document-file > .document-section:last-child > details");
    archive.open = false;
    archive.dispatchEvent(new Event("toggle"));
    click(".agenda-link");
    click(".documents-link");
    expect(el<HTMLDetailsElement>(".document-file > .document-section:last-child > details").open).toBe(false);
    click(".document-edit");
    const title = el<HTMLInputElement>("#add-title");
    expect(title.value).toBe("Call");
    title.value = "Call Ada";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(
      "* Project\n** TODO Call Ada\n** Decision\nKeep the old bridge\n*** Survey\nSite notes\n* Archive\nOld notes\n"));
    el("dialog").dispatchEvent(new Event("cancel"));
    expect(el(".documents").textContent).toContain("Call Ada");
    expect(el<HTMLDetailsElement>(".document-file > .document-section:last-child > details").open).toBe(false);
    click(".agenda-link");
    expect(el(".item-title").textContent).toContain("Call Ada");
  });

  it("formats recurring plans, events, priorities and checklists", async () => {
    const source = [
      "* TODO [#C] Pack", "SCHEDULED: <2026-12-20 Sun +1w>",
      "- [X] Wool", "  - [ ] Lamp", "- [-] Gifts", "* Christmas", "<2026-12-24 Thu +1y>",
      "* Trip", "<2026-12-25 Fri>--<2026-12-27 Sun>",
    ].join("\n");
    await loadStatic(source);
    click(".documents-link");
    expect(all(".document-planning").map(n => n.textContent)).toEqual([
      "Scheduled 20 December 2026 · Every week", "24 December 2026 · Every year",
      "25 December 2026 – 27 December 2026",
    ]);
    expect(el(".documents .document-status").textContent).toBe("Todo");
    expect(el(".documents .priority-C").textContent).toBe("!");
    const boxes = all(".document-prose input.checkbox-icon") as HTMLInputElement[];
    expect(boxes.map(b => b.checked)).toEqual([true, false, false]);
    expect(boxes[2].indeterminate).toBe(true);
    expect(el(".document-prose").textContent).toContain("Lamp");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("toggles nested checklist labels in Documents and shares edits with the agenda", async () => {
    const source = "* Project\n** TODO Pack\n- [X] Wool\n  - [ ] Lamp\n";
    await loadStatic(source);
    click(".documents-link");
    all(".document-prose label")[1].click();
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(source.replace("[ ]", "[X]")));
    click(".agenda-link");
    expect(all(".checkbox-checked")).toHaveLength(2);
    click(".documents-link");
    all(".document-prose input")[1].click();
    await vi.waitFor(() => expect(localStorage.getItem("mediant-org-source")).toBe(source));
  });

  it("shows earliest and reminder dates beside the plans without an empty property drawer", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const source = ["* TODO Hent pakker", "DEADLINE: <2027-01-06> SCHEDULED: <2027-01-02 12:00>",
      "  :PROPERTIES:", "  :EARLIEST: 2027-01-02 07:00", "  :REMIND: 2027-01-02", "  :END:", "Ta med legitimasjon"].join("\r\n");
    await loadStatic(source);
    click(".documents-link");
    expect(all(".document-planning").map(row => row.textContent)).toEqual([
      "Frist 6. januar 2027 · Planlagt 2. januar 2027 12:00",
      "Tidligst 2. januar 2027 07:00 · Påminnelse 2. januar 2027",
    ]);
    expect(el(".document-drawer")).toBeNull();
    expect(el(".document-prose").textContent).toBe("Ta med legitimasjon");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("formats multiple reminders and leaves unrelated, invalid and duplicate properties intact", async () => {
    const source = ["* TODO Pack", ":PROPERTIES:", ":ID: abc",
      ":REMIND: 2027-01-01 08:15, deadline -2d, earliest -1h, scheduled -30m, event -1d",
      ":EARLIEST: 2027-01-02", ":KEEP: original", ":END:",
      "** TODO Child", ":PROPERTIES:", ":EARLIEST: 2027-02-30", ":REMIND: bad", ":END:",
      "* Duplicate", ":PROPERTIES:", ":EARLIEST: 2027-03-01", ":EARLIEST: 2027-03-02", ":END:"].join("\n");
    await loadStatic(source);
    click(".documents-link");
    expect(all(".document-planning").map(row => row.textContent)).toEqual([
      "Reminder 1 January 2027 08:15, 2 days before deadline, 1 hour before earliest date, 30 minutes before scheduled date, 1 day before event · Earliest 2 January 2027",
    ]);
    expect(all(".document-drawer pre").map(row => row.textContent)).toEqual([
      ":ID: abc\n:KEEP: original", ":EARLIEST: 2027-02-30\n:REMIND: bad",
      ":EARLIEST: 2027-03-01\n:EARLIEST: 2027-03-02",
    ]);
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("localizes combined planning and state history without consuming notes", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const source = [
      "* DONE Ekstra ladekabler", "DEADLINE: <2026-12-20 søn> SCHEDULED: <2026-12-18 fre>",
      '- State "DONE"       from "TODO"       [2026-12-18 fr. 16:24]', "", "Hentes i Loholt allé",
      "* Other", "SCHEDULED: <2026-12-18 fre> keep this",
    ].join("\n");
    await loadStatic(source);
    click(".documents-link");
    expect(all(".document-planning").map(n => n.textContent)).toEqual([
      "Frist 20. desember 2026 · Planlagt 18. desember 2026",
      "Oppgave → Ferdig · 18. desember 2026 16:24",
      "SCHEDULED: <2026-12-18 fre> keep this",
    ]);
    expect(el(".document-prose").textContent).toBe("Hentes i Loholt allé");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it.each([
    ["en", "Someday/Maybe", "Todo", "18 December 2026"],
    ["nb", "Mulighet", "Oppgave", "18. desember 2026"],
  ])("localizes all Someday/Maybe keywords in document status history in %s", async (locale, label, todoLabel, date) => {
    localStorage.setItem("mediant-locale", locale);
    const source = ["* SOMEDAY/MAYBE Travel",
      '- State "MAYBE" from "TODO" [2026-12-18 Fri 16:24]',
      '- State "TODO" from "SOMEDAY" [2026-12-18 Fri 16:25]',
      '- State "SOMEDAY/MAYBE" from "TODO" [2026-12-18 Fri 16:26]',
    ].join("\n");
    await loadStatic(source);
    click(".documents-link");
    expect(el(".document-status").textContent).toBe(label);
    expect(all(".document-planning").map(n => n.textContent)).toEqual([
      `${todoLabel} → ${label} · ${date} 16:24`,
      `${label} → ${todoLabel} · ${date} 16:25`,
      `${todoLabel} → ${label} · ${date} 16:26`,
    ]);
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("shows the single-file basename and opens the existing event editor for an off-agenda date", async () => {
    const source = "* Conference\n<2035-12-22 Sat 12:00-13:00>\n* TODO Travel\nDEADLINE: <2035-12-21 Fri>";
    localStorage.setItem("mediant-locale", "nb");
    vi.stubGlobal("EventSource", class {});
    const fetchMock = vi.fn(async () => Response.json({ content: source, version: "one" }, {
      headers: { "Mediant-Source-Name": encodeURIComponent("Møter og reiser.org") },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await import("../main.ts");
    await vi.waitFor(() => expect(el(".documents-link")).toBeTruthy());
    click(".documents-link");
    expect(el(".document-file > summary").textContent).toBe("Møter og reiser.org");
    expect(all(".document-planning").map(n => n.textContent)).toEqual([
      "22. desember 2035 12:00–13:00", "Frist 21. desember 2035",
    ]);
    expect(el(".document-status").textContent).toBe("Oppgave");
    click(".document-edit");
    expect(el<HTMLSelectElement>("#add-task-state").value).toBe("");
    expect(el<HTMLInputElement>("#add-title").value).toBe("Conference");
    el("dialog").dispatchEvent(new Event("cancel"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("counts headings once and keeps ancestor paths while filtering documents by tag", async () => {
    await loadStatic(["* Root", "** Trip :work:", ":PROPERTIES:", ":ID: map", ":END:",
      "*** Map", "** Other", "Map"].join("\n"));
    click(".documents-link");
    const sections = all(".document-section");
    const root = el<HTMLDetailsElement>(".document-section details");
    root.open = false;
    click(".filter-toggle");
    const labels = () => all(".agenda-tag-menu label").map(label => label.textContent);
    expect(labels()).toEqual(["Untagged2", "work2"]);
    click('.agenda-tag-menu input[value="work"]');
    expect(root.open).toBe(true);
    expect(root.classList.contains("search-path")).toBe(true);
    expect(sections.map(row => row.hidden)).toEqual([false, false, false, true]);
    expect(el<HTMLDetailsElement>(".document-drawer").open).toBe(false);
    click(".search-toggle");
    const input = el<HTMLInputElement>("#agenda-search");
    input.value = "map";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(labels()).toEqual(["Untagged1", "work2"]);
    expect(all(".documents mark")).toHaveLength(2);
    click('.agenda-tag-menu input[value=""]');
    expect(sections.map(row => row.hidden)).toEqual([false, true, true, false]);
    click(".search-toggle");
    expect(sections[1].hidden).toBe(true);
    click('.agenda-tag-menu input[value=""]');
    expect(root.open).toBe(false);
    expect(sections.every(row => !row.hidden)).toBe(true);
  });

  it("searches headings and body together, revealing only matching paths and restoring prior folds", async () => {
    const source = [
      "* Trips", "** Fjord", "*** Blå plan", "#+begin_src description", "  Take [maps] to Oslo", "#+end_src",
      "*** Other", "Oslo", "* Archive", "Blå", "* COMMENT Hidden", "Secret",
    ].join("\n");
    await loadStatic(source);
    click(".documents-link");
    const folds = all(".documents details") as HTMLDetailsElement[];
    folds[0].open = folds[1].open = folds[3].open = false;
    const original = folds.map(node => node.open);
    const key = (target: HTMLElement, key: string) =>
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    expect(key(document.body, "s")).toBe(false);
    const input = el<HTMLInputElement>(".document-search input");
    expect(document.activeElement).toBe(input);
    expect(key(input, "s")).toBe(true);
    const search = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    search("FJORD");
    expect(folds.slice(0, 3).every(n => n.open)).toBe(true);
    expect(el("summary mark").textContent).toBe("Fjord");
    search(" [maps]  BLÅ ");
    expect(all(".documents mark").map(n => n.textContent)).toEqual(["Blå", "[maps]"]);
    expect(folds.slice(0, 4).every(n => n.open)).toBe(true);
    expect(folds[4].parentElement!.hidden).toBe(true);
    expect(folds[5].parentElement!.hidden).toBe(true);
    search("Secret");
    expect(el(".search-status").textContent).toBe("No matches");
    search(".*");
    expect(el(".documents").hidden).toBe(true);
    click(".search-clear");
    expect(folds.map(node => node.open)).toEqual(original);
    expect(el(".documents").hidden).toBe(false);
    expect(el(".documents mark")).toBeNull();
    search("oslo");
    expect(all(".documents mark")).toHaveLength(2);
    el(".search-toggle").focus();
    key(document.body, "s");
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("oslo");
    key(input, "Escape");
    expect(el(".document-search input")).toBeNull();
    expect(folds.map(node => node.open)).toEqual(original);
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("finds text across files, updates results after external edits and keeps search local to Documents", async () => {
    let refresh: () => void;
    vi.stubGlobal("EventSource", class {
      onmessage?: (event: { data: string }) => void;
      constructor() { refresh = () => this.onmessage?.({ data: "changed" }); }
    });
    const files = [
      { path: "one.org", version: "1", content: "Map index\n* Road\n** Plan\n| Map |" },
      { path: "two.org", version: "2", content: "* Map\n* Notes\n<em>text</em>" },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ files, inbox: "Mediant.org" })));
    await import("../main.ts");
    await vi.waitFor(() => expect(el(".documents-link")).toBeTruthy());
    click(".documents-link");
    click(".search-toggle");
    const input = el<HTMLInputElement>(".document-search input");
    input.value = "map";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(all(".document-file[open]")).toHaveLength(2);
    expect(all(".documents mark")).toHaveLength(3);
    files[0] = { path: "one.org", version: "3", content: "* Other\n" };
    refresh!();
    await vi.waitFor(() => expect(all(".documents mark")).toHaveLength(1));
    expect(document.activeElement).toBe(input);
    expect(all(".document-file[open]")).toHaveLength(1);
    click(".agenda-link");
    expect(el("#agenda-search")).toBeNull();
    click(".documents-link");
    expect(el(".documents mark")).toBeNull();
    expect(all(".document-file[open]")).toHaveLength(0);
  });

  it("provides a readable empty state without creating an Inbox file", async () => {
    await loadStatic("");
    click(".documents-link");
    expect(all(".document-file")).toHaveLength(1);
    expect(el(".document-prose").textContent).toBe("Empty document");
    expect(localStorage.getItem("mediant-inbox.org")).toBeNull();
  });

  it("writes a reordered outline only to its own file and version", async () => {
    vi.stubGlobal("EventSource", class {});
    const files = [
      { path: "a.org", version: "a", content: "* Alone\n" },
      { path: "b.org", version: "b", content: "* One\n* Two\n" },
    ];
    const writes: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        writes.push(JSON.parse(String(init.body)));
        return Response.json({ version: "saved" });
      }
      return Response.json({ files, inbox: "Mediant.org" });
    }));
    await import("../main.ts");
    await vi.waitFor(() => expect(el(".documents-link")).toBeTruthy());
    click(".documents-link");
    expect(el(".document-file:first-child .document-move")).toBeNull();
    el<HTMLDetailsElement>(".document-file:nth-child(2)").open = true;
    click(".document-move-up");
    expect(writes).toEqual([{ path: "b.org", version: "b", content: "* Two\n* One\n" }]);
    expect(el<HTMLDetailsElement>(".document-file:nth-child(2)").open).toBe(true);
  });

  it("uses the current filename and line after an external edit and shows newly added files", async () => {
    let refresh: () => void;
    vi.stubGlobal("EventSource", class {
      onmessage?: (event: { data: string }) => void;
      constructor() { refresh = () => this.onmessage?.({ data: "changed" }); }
    });
    const files = [
      { path: "a.org", version: "a", content: "* TODO Same\n" },
      { path: "b.org", version: "b", content: "* TODO Same\n" },
    ];
    const writes: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        writes.push(JSON.parse(String(init.body)));
        return Response.json({ version: "saved" });
      }
      return Response.json({ files, inbox: "Mediant.org" });
    }));
    await import("../main.ts");
    await vi.waitFor(() => expect(el(".documents-link")).toBeTruthy());
    click(".documents-link");
    files[1] = { ...files[1], version: "b2", content: "* Notes\nMemo\n** TODO Same\n" };
    files.push({ path: "c.org", version: "c", content: "No heading needed" });
    refresh!();
    await vi.waitFor(() => expect(all(".document-file > summary").map(s => s.textContent)).toEqual(["a.org", "b.org", "c.org"]));
    expect(el(".documents").textContent).toContain("No heading needed");
    expect(writes).toEqual([]);
    el<HTMLDetailsElement>(".document-file:nth-child(2)").open = true;
    click(".document-file:nth-child(2) .document-edit");
    const title = el<HTMLInputElement>("#add-title");
    title.value = "Changed";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    expect(writes).toEqual([{ path: "b.org", version: "b2", content: "* Notes\nMemo\n** TODO Changed\n" }]);
  });
});
