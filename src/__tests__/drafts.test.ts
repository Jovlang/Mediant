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
  const location = el<HTMLSelectElement>("#inbox-destination");
  location.selectedIndex = 2;
  location.dispatchEvent(new Event("change", { bubbles: true }));
  type("#add-title", "Rehearsal");
  window.dispatchEvent(new Event("pagehide"));
  await vi.waitFor(async () => expect(await stored()).toHaveLength(1));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLSelectElement>("#inbox-destination").selectedIndex).toBe(2);
  expect(writes).toEqual([]);
  el(".draft-actions button").click();
  await vi.waitFor(() => expect(source).toBe("* Project\r\n** Rehearsal\r\n* TODO Other\r\n"));
});

it("persists incomplete capture during typing, flushes on pagehide and scopes it to the target", async () => {
  await boot();
  el(".add-item-btn").click();
  type("#add-title", "New task");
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
  type(".quick-capture-input", "NEXT Draft title");
  el(".quick-capture-overlay").click();
  await vi.waitFor(async () => expect((await stored())[0]?.quick).toBe("NEXT Draft title"));
  await boot();
  await vi.waitFor(() => expect(document.querySelector(".draft-open")).not.toBeNull());
  el(".draft-open").click();
  expect(el<HTMLInputElement>(".quick-capture-input").value).toBe("NEXT Draft title");
  expect(writes).toEqual([]);
  el(".quick-capture-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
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
  expect(source).toBe("* Tasks\n** TODO Revised\nDEADLINE: <2027-01-11 Mon>\n#+begin_src description\n  Notes\n#+end_src\n** TODO Other\n");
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
