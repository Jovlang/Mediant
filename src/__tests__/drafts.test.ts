// @vitest-environment happy-dom
import { DraftStore } from "../ui/drafts.ts";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";

const el = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const node = document.querySelector<T>(selector);
  expect(node, selector).not.toBeNull();
  return node!;
};
function type(selector: string, value: string) {
  const field = el<HTMLInputElement>(selector);
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
async function boot() {
  vi.resetModules();
  document.body.innerHTML = '<div id="agenda"></div>';
  await import("../main.ts");
  await vi.waitFor(() => expect(document.querySelector(".item-title")).not.toBeNull());
}
async function stored(): Promise<Array<{ form: { title: string; deadline: string; description: string }; quick?: string }>> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("mediant-drafts");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const read = db.transaction("drafts").objectStore("drafts").getAll();
      read.onsuccess = () => { db.close(); resolve(read.result); };
      read.onerror = () => reject(read.error);
    };
  });
}
let source: string;
let inbox: string;
let target: string;
let writes: string[];
let save: (content: string) => Promise<Response>;
beforeEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("EventSource", class {});
  localStorage.clear();
  source = "* Tasks\n** TODO Original\n** TODO Other\n";
  inbox = "";
  target = "a";
  writes = [];
  save = async content => {
    source = content;
    return Response.json({ version: "saved" });
  };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, opts?: RequestInit) => {
    if (opts?.method === "PUT") {
      const { content, path } = JSON.parse(String(opts.body));
      writes.push(content);
      if (path === "inbox.org") {
        inbox = content;
        return Response.json({ version: "inbox-saved" });
      }
      return save(content);
    }
    return Response.json({ content: source, version: "base" }, { headers: { "Mediant-Draft-Scope": target } });
  }));
});

it("recovers a pending demotion with an incomplete active date and keeps planning independent", async () => {
  source = "* TODO Concert\nSCHEDULED: <2027-02-01 Mon>\n<2027-02-12 Fri>\n* TODO Other\n";
  await boot();
  el(".documents-link").click();
  el(".document-edit").click();
  type("#add-when", "12/");
  const status = el<HTMLSelectElement>("#add-task-state");
  status.value = "";
  status.dispatchEvent(new Event("change", { bubbles: true }));
  window.dispatchEvent(new Event("pagehide"));
  await vi.waitFor(async () => expect(await stored()).toHaveLength(1));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLSelectElement>("#add-task-state").value).toBe("");
  expect(el<HTMLInputElement>("#add-when").value).toBe("12/");
  expect(el<HTMLInputElement>("#add-sched").value).toBe("01/02/2027");
  type("#add-when", "12/02/2027 19:00");
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(writes).toEqual([
    "* Concert\nSCHEDULED: <2027-02-01 Mon>\n<2027-02-12 Fri 19:00>\n* TODO Other\n",
  ]));
});

it("restores the chosen parent and uses its document line endings", async () => {
  source = "* Project\r\n* TODO Other\r\n";
  await boot();
  el(".add-item-btn").click();
  el(".summon-location").click();
  type("#add-destination-search", "Project");
  el(".destination-choice").click();
  type("#add-title", "Rehearsal");
  window.dispatchEvent(new Event("pagehide"));
  await vi.waitFor(async () => expect(await stored()).toHaveLength(1));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el("#inbox-destination").textContent).toContain("Project");
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(source).toBe("* Project\r\n** Rehearsal\r\n* TODO Other\r\n"));
});

it("persists incomplete capture during typing, flushes on pagehide and scopes it to the target", async () => {
  await boot();
  el(".add-item-btn").click();
  type("#add-title", "New task");
  type("#add-earliest", "14/0");
  const state = el<HTMLSelectElement>("#add-task-state");
  state.value = "TODO";
  state.dispatchEvent(new Event("change", { bubbles: true }));
  type("#add-dead", "31/0");
  await vi.waitFor(async () => expect((await stored())[0]?.form.deadline).toBe("31/0"));
  type("#add-description", "unfinished ");
  window.dispatchEvent(new Event("pagehide"));
  expect((await stored())[0].form.description).toBe("unfinished ");
  target = "b";
  await boot();
  expect(document.querySelector(".draft-open")).toBeNull();
  inbox = "";
  target = "a";
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLInputElement>("#add-title").value).toBe("New task");
  expect(el<HTMLInputElement>("#add-earliest").value).toBe("14/0");
  type("#add-earliest", "14/01/2027");
  expect(el<HTMLInputElement>("#add-dead").value).toBe("31/0");
  expect(el<HTMLTextAreaElement>("#add-description").value).toBe("unfinished ");
  el(".draft-actions button").click();
  expect(writes).toEqual([]);
  type("#add-dead", "31/01/2027");
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(async () => expect(await stored()).toEqual([]));
  expect(writes).toHaveLength(1);
  expect(inbox).toContain("* TODO New task");
  expect(inbox).toContain(":EARLIEST: 2027-01-14");
});

it("keeps the editor on a network failure and retries only on request", async () => {
  const success = save;
  save = async () => { throw new Error("Offline"); };
  await boot();
  el(".item-title").click();
  type("#add-title", "Offline title");
  await vi.waitFor(() => expect(el(".draft-actions button").textContent).toBe("Retry"));
  expect(el<HTMLDialogElement>("dialog").open).toBe(true);
  save = success;
  type("#add-description", "More notes");
  window.dispatchEvent(new Event("online"));
  expect(writes).toHaveLength(1);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(el<HTMLDialogElement>("dialog").open).toBe(false));
  expect(source).toContain("Offline title");
  expect(source).toContain("More notes");
  expect(source).toContain("** TODO Other");
  expect(await stored()).toEqual([]);
});

it("retains newer incomplete fields after an older successful save and persists discard", async () => {
  let resolve!: (response: Response) => void;
  save = () => new Promise(done => { resolve = done; });
  await boot();
  el(".item-title").click();
  type("#add-title", "Saved");
  type("#add-dead", "12/");
  el("dialog").dispatchEvent(new Event("cancel"));
  resolve(Response.json({ version: "saved" }));
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  expect((await stored())[0].form.deadline).toBe("12/");
  el(".draft-discard").click();
  expect(await stored()).toEqual([]);
  await boot();
  expect(document.querySelector(".draft-open")).toBeNull();
});

it("restores the edited section after restart without exposing or replacing another entry", async () => {
  source = "* Tasks\n** TODO Original\n:PROPERTIES:\n:ID: existing\n:END:\n*** TODO Child\n** TODO Other\n";
  await boot();
  el(".item-title").click();
  type("#add-dead", "30/");
  type("#add-description", "Keep me");
  type("#add-title", "My version");
  window.dispatchEvent(new Event("pagehide"));
  const [draft] = await stored();
  expect(JSON.stringify(draft)).not.toMatch(/Child|Other/);
  source = source.replace("Original", "External");
  const disk = source;
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLInputElement>("#add-title").value).toBe("My version");
  expect(el<HTMLInputElement>("#add-dead").value).toBe("30/");
  expect(el(".draft-actions button").textContent).toBe("Save a copy");
  type("#add-dead", "30/04/2027");
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(el<HTMLDialogElement>("dialog").open).toBe(false));
  expect(source).toBe(disk);
  expect(inbox).toContain("* TODO My version");
  expect(inbox).toContain("Keep me");
  expect(source.match(/:ID: existing/g)).toHaveLength(1);
  expect(source.match(/TODO Child/g)).toHaveLength(1);
  expect(await stored()).toEqual([]);
});

it("keeps a recovered quick capture local until Enter", async () => {
  await boot();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "q" }));
  type("#add-title", "NEXT Draft title");
  el(".add-panel").dispatchEvent(new Event("cancel"));
  await vi.waitFor(async () => expect((await stored())[0]?.form.title).toBe("NEXT Draft title"));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLInputElement>("#add-title").value).toBe("NEXT Draft title");
  expect(writes).toEqual([]);
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  await vi.waitFor(async () => expect(await stored()).toEqual([]));
  expect(writes).toHaveLength(1);
});

it("restores a partial edit and saves only the corrected section on explicit confirmation", async () => {
  await boot();
  el(".item-title").click();
  type("#add-dead", "11/");
  type("#add-title", "Revised");
  type("#add-description", "Notes");
  window.dispatchEvent(new Event("pagehide"));
  expect((await stored())[0].form.title).toBe("Revised");
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  type("#add-dead", "11/01/2027");
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(el<HTMLDialogElement>("dialog").open).toBe(false));
  expect(source).toBe("* Tasks\n** TODO Revised\nDEADLINE: <2027-01-11 Mon>\nNotes\n** TODO Other\n");
  expect(await stored()).toEqual([]);
});

it("reports unavailable durable storage and keeps an in-memory draft", async () => {
  vi.stubGlobal("indexedDB", undefined);
  await boot();
  el(".add-item-btn").click();
  type("#add-title", "Incomplete");
  type("#add-sched", "11/");
  expect(el(".draft-actions").textContent).toContain("Local storage unavailable");
  el("dialog").dispatchEvent(new Event("cancel"));
  el(".draft-open").click();
  expect(el<HTMLInputElement>("#add-sched").value).toBe("11/");
  expect(writes).toEqual([]);
});

it("restores a legacy event without applying its hidden task default", async () => {
  const draft = {
    id: "legacy", scope: "server:a", file: "", line: null, updated: Date.now(),
    form: { type: "event", status: "TODO", title: "Dentist", when: "12/02/2027 12:00",
      scheduled: "", deadline: "", priority: null, description: "", tags: [], tagQuery: "",
      checklist: [], repeat: ["", "", ""], dates: [] },
  };
  const store = new DraftStore<typeof draft>(() => {});
  store.open(draft.scope);
  store.put(draft, true);
  await vi.waitFor(() => expect(store.unsettled).toBe(false));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLSelectElement>("#add-task-state").value).toBe("");
  expect(el<HTMLInputElement>("#add-when").value).toBe(draft.form.when);
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(inbox).toContain("* Dentist\n<2027-02-12 Fri 12:00>"));
});

it("restores selected event weekdays and waits for explicit submission", async () => {
  await boot();
  el(".date-label").click();
  type("#add-title", "Studio");
  type("#add-when", "04/01/2027 15:00");
  const select = el<HTMLSelectElement>("#add-repeat");
  select.value = "weekdays";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  el('button[aria-label="Wednesday"]').click();
  el('button[aria-label="Friday"]').click();
  window.dispatchEvent(new Event("pagehide"));
  await vi.waitFor(async () => expect((await stored())[0]?.form.title).toBe("Studio"));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(document.querySelectorAll('.repeat-days [aria-pressed="true"]')).toHaveLength(3);
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(inbox).toContain(":RRULE: FREQ=WEEKLY;BYDAY=MO,WE,FR"));
  expect(inbox).toContain("<2027-01-04 Mon 15:00>");
});

it("restores both repeat choices from a task draft without changing its storage format", async () => {
  await boot();
  el(".add-item-btn").click();
  type("#add-title", "Review");
  type("#add-dead", "20/04/2027");
  for (const [id, value] of [["#add-dead-repeat", "+2w"], ["#add-dead-repeat-completion", "++"]]) {
    const field = el<HTMLSelectElement>(id);
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }
  window.dispatchEvent(new Event("pagehide"));
  await vi.waitFor(async () => expect((await stored())[0]?.form).toMatchObject({ repeat: ["", "", "++2w"] }));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLSelectElement>("#add-dead-repeat").value).toBe("+2w");
  expect(el<HTMLSelectElement>("#add-dead-repeat-completion").value).toBe("++");
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(inbox).toContain("DEADLINE: <2027-04-20 Tue ++2w>"));
});

it("restores a monthly deadline pattern and writes its first matching day", async () => {
  await boot();
  el(".add-item-btn").click();
  type("#add-title", "Send report");
  type("#add-dead", "03/01/2027 15:00");
  for (const [id, value] of [["#add-dead-repeat", "position"], ['.repeat-pattern select[aria-label="Monthly by weekday"]', "-1"],
    ['.repeat-pattern select[aria-label="Weekly on selected days"]', "5"], ["#add-dead-repeat-completion", "++"]]) {
    const field = el<HTMLSelectElement>(id);
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }
  window.dispatchEvent(new Event("pagehide"));
  await vi.waitFor(async () => expect((await stored())[0]?.form.title).toBe("Send report"));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLSelectElement>("#add-dead-repeat").value).toBe("position");
  expect(el<HTMLSelectElement>("#add-dead-repeat-completion").value).toBe("++");
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(inbox).toContain("DEADLINE: <2027-01-29 Fri 15:00>\n:PROPERTIES:\n:RRULE: FREQ=MONTHLY;BYDAY=-1FR\n:RRULE-MODE: skip"));
});

it("queues ten captures without waiting for the first PUT or reopening the panel", async () => {
  await boot();
  let release!: (response: Response) => void;
  const put = vi.fn()
    .mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; }))
    .mockImplementation(() => Promise.resolve(Response.json({ version: "second" })));
  vi.stubGlobal("fetch", put);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "q" }));
  const title = el<HTMLInputElement>("#add-title");
  const dialog = el<HTMLDialogElement>("dialog");
  const close = vi.spyOn(dialog, "close");
  let expected = "";
  for (let i = 1; i <= 10; i++) {
    type("#add-title", "Thought " + i);
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expected += "* Thought " + i + "\n";
    expect(title.value).toBe("");
    expect(document.activeElement).toBe(title);
    expect(dialog.open).toBe(true);
  }
  expect(close).not.toHaveBeenCalled();
  expect(put).toHaveBeenCalledTimes(1);
  type("#add-title", "Still typing");
  release(Response.json({ version: "first" }));
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  expect(JSON.parse(put.mock.calls[1][1].body)).toEqual({ path: "inbox.org", content: expected, version: "first" });
  expect(title.value).toBe("Still typing");
  title.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  expect(dialog.open).toBe(false);
  await vi.waitFor(async () => expect((await stored()).map(d => d.form.title)).toEqual(["Still typing"]));
});

it("offers only the unacknowledged capture when the next queued save fails", async () => {
  await boot();
  const put = vi.fn().mockResolvedValueOnce(Response.json({ version: "first" }))
    .mockResolvedValueOnce(new Response(null, { status: 500 }));
  vi.stubGlobal("fetch", put);
  el(".add-item-btn").click();
  for (const title of ["First", "Second"]) {
    type("#add-title", title);
    el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  }
  await vi.waitFor(() => expect(el(".draft-open").textContent).toContain("Second"));
  await vi.waitFor(async () => expect((await stored()).map(d => d.form.title)).toEqual(["Second"]));
});

it("previews shorthand below the focused title, then hands off to editable fields", async () => {
  await boot();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  const title = el<HTMLInputElement>("#add-title");
  const raw = "Concert !! :s 02/02/2027 :d 05/02/2027 :a 06/02/2027 18:00 #music";
  type("#add-title", raw);
  expect(document.activeElement).toBe(title);
  expect(title.value).toBe(raw);
  expect(el<HTMLSelectElement>("#add-task-state").value).toBe("TODO");
  expect(el<HTMLInputElement>("#add-when").value).toBe("06/02/2027 18:00");
  expect(el<HTMLInputElement>("#add-sched").value).toBe("02/02/2027");
  expect(el<HTMLInputElement>("#add-dead").value).toBe("05/02/2027");
  type("#add-title", "Concert");
  expect(el<HTMLInputElement>("#add-sched").value).toBe("");
  expect(el<HTMLSelectElement>("#add-task-state").value).toBe("");
  type("#add-title", raw);
  el("#add-dead").focus();
  expect(title.value).toBe("Concert");
  type("#add-dead", "04/02/2027");
  title.focus();
  title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(writes).toEqual(["* TODO [#B] Concert :music:\nDEADLINE: <2027-02-04 Thu> SCHEDULED: <2027-02-02 Tue>\n<2027-02-06 Sat 18:00>\n"]);
});

it("keeps shorthand literal when editing an existing heading", async () => {
  await boot();
  el(".item-title").click();
  type("#add-title", "Literal :n #tag :d 31.02");
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(el<HTMLDialogElement>("dialog").open).toBe(true);
  el("dialog").dispatchEvent(new Event("cancel"));
  expect(writes).toEqual(["* Tasks\n** TODO Literal :n #tag :d 31.02\n** TODO Other\n"]);
});

it("recovers incomplete shorthand and retains fields added before correcting it", async () => {
  await boot();
  el(".add-item-btn").click();
  type("#add-title", "Send :n :d 31.02");
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(el(".capture-error").textContent).toBeTruthy();
  el("#add-when").focus();
  type("#add-when", "01/02/2027");
  el("dialog").dispatchEvent(new Event("cancel"));
  expect(writes).toEqual([]);
  el(".draft-open").click();
  expect(el<HTMLInputElement>("#add-title").value).toBe("Send :n :d 31.02");
  type("#add-title", "Send :n :d 28/02/2027");
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(writes).toEqual(["* NEXT Send\nDEADLINE: <2027-02-28 Sun>\n<2027-02-01 Mon>\n"]);
});

it("opens drafts from the old quick input in the shared panel without submitting", async () => {
  const draft = { id: "old-quick", scope: "server:a", file: "inbox.org", line: null,
    updated: Date.now(), quick: 'Reply :w="Anna Smith" #work' };
  const store = new DraftStore<typeof draft>(() => {});
  store.open(draft.scope);
  store.put(draft, true);
  await vi.waitFor(() => expect(store.unsettled).toBe(false));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLInputElement>("#add-title").value).toBe(draft.quick);
  expect(el<HTMLInputElement>("#add-waiting-for").value).toBe("Anna Smith");
  expect(writes).toEqual([]);
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(writes).toEqual(["* WAITING Reply :work:\n:PROPERTIES:\n:WAITING_FOR: Anna Smith\n:END:\n"]);
  await vi.waitFor(async () => expect(await stored()).toEqual([]));
});

it("keeps a waiting name and incomplete deadline verbatim until corrected", async () => {
  await boot();
  el(".add-item-btn").click();
  const raw = "Reply :w Oslo kommune :d";
  type("#add-title", raw);
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(el<HTMLInputElement>("#add-title").value).toBe(raw);
  el("dialog").click();
  expect(writes).toEqual([]);
  el(".draft-open").click();
  expect(el<HTMLInputElement>("#add-title").value).toBe(raw);
  type("#add-title", raw + " 01/02/2027 #work");
  el("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(writes).toEqual(["* WAITING Reply :work:\nDEADLINE: <2027-02-01 Mon>\n:PROPERTIES:\n:WAITING_FOR: Oslo kommune\n:END:\n"]);
});

it.each([false, true])("restores subproject intent and verifies the destination snapshot (changed=%s)", async changed => {
  source = "* TODO Kitchen\n:PROPERTIES:\n:PROJECT: t\n:END:\n** NEXT Measure\n";
  await boot();
  el(".projects-link").click();
  el(".project-row > summary").click();
  el(".project-add").click();
  el(".project-trigger").click();
  el("#add-project").click();
  el<HTMLSelectElement>("#add-project-mode").value = "parallel";
  el("#add-project-mode").dispatchEvent(new Event("change", { bubbles: true }));
  type("#add-title", "Wiring");
  el(".add-panel").dispatchEvent(new Event("cancel", { cancelable: true }));
  await vi.waitFor(async () => expect((await stored())[0]?.form.title).toBe("Wiring"));
  if (changed) {
    source = source.replace("Measure", "Other");
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        writes.push(JSON.parse(String(init.body)).content);
        return save(writes.at(-1)!);
      }
      return Response.json({ content: source, version: "external" }, { headers: { "Mediant-Draft-Scope": target } });
    }));
  }
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el("#add-project").textContent).toBe("Remove project status");
  expect(el<HTMLSelectElement>("#add-project-mode").value).toBe("parallel");
  expect(writes).toHaveLength(0);
  if (changed) {
    vi.stubGlobal("alert", vi.fn());
    el(".draft-actions button").click();
    expect(writes).toHaveLength(0);
    expect(el<HTMLDialogElement>(".destination-picker").open).toBe(true);
    type("#add-destination-search", "Kitchen");
    el(".destination-choice").click();
  }
  expect(el(".project-trigger").textContent).toContain("Kitchen");
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(source).toContain("** Wiring\n:PROPERTIES:\n:PROJECT: t\n:PROJECT-MODE: parallel"));
  expect(writes).toHaveLength(1);
});

it("restores an empty focus area and its filing destination before explicit submission", async () => {
  await boot();
  el(".areas-link").click();
  el(".area-new").click();
  type("#add-title", "Kaninkunst");
  el(".add-panel").dispatchEvent(new Event("cancel", { cancelable: true }));
  await vi.waitFor(async () => expect((await stored())[0]?.form.title).toBe("Kaninkunst"));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el(".add-panel.new-area")).toBeTruthy();
  expect(writes).toHaveLength(0);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(source).toContain("* Kaninkunst\n:PROPERTIES:\n:AREA: kaninkunst\n:END:"));
  expect(inbox).toBe("");
});
