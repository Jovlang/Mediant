// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";

const notificationMocks = vi.hoisted(() => ({
  scheduleNotifications: vi.fn(),
  clearScheduled: vi.fn(),
  requestPermission: vi.fn(async () => true),
  setNotificationsEnabled: vi.fn(),
}));

vi.mock("../ui/notifications.ts", () => ({
  notificationsEnabled: () => false,
  setNotificationsEnabled: notificationMocks.setNotificationsEnabled,
  requestPermission: notificationMocks.requestPermission,
  clearScheduled: notificationMocks.clearScheduled,
  scheduleNotifications: notificationMocks.scheduleNotifications,
}));

describe("main.ts server mode", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    vi.useFakeTimers();
    vi.clearAllTimers();
    vi.setSystemTime(new Date(2026, 3, 20, 10, 0, 0));
    document.body.innerHTML = '<div id="agenda"></div>';
    localStorage.clear();
    notificationMocks.scheduleNotifications.mockClear();
    notificationMocks.clearScheduled.mockClear();
    notificationMocks.requestPermission.mockClear();
    notificationMocks.setNotificationsEnabled.mockClear();
  });

  it("enables, tests and removes server subscriptions without starting local timers", async () => {
    const key = "A".repeat(87);
    const subscription = {
      toJSON: () => ({ endpoint: "https://web.push.apple.com/example" }),
      options: {}, unsubscribe: vi.fn(async () => true),
    };
    const pushManager = {
      getSubscription: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(subscription),
      subscribe: vi.fn(async () => subscription),
    };
    const register = vi.fn(async () => ({ pushManager }));
    vi.stubGlobal("navigator", { language: "en", serviceWorker: { register, ready: Promise.resolve({ pushManager }) } });
    vi.stubGlobal("EventSource", class { close() {} });
    const methods: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/push" || url === "/api/push/test") {
        methods.push(init!.method!);
        return { status: 204 };
      }
      return {
        headers: new Headers({ "Mediant-Push-Key": key }), ok: true,
        json: async () => ({ content: "* Event\n<2026-04-20 Mon 13:00>", version: "1" }),
      };
    }));
    await import("../main.ts");
    const toggle = () => document.querySelector<HTMLButtonElement>(".notification-toggle");
    await vi.advanceTimersByTimeAsync(0);
    const menu = () => document.querySelector<HTMLDetailsElement>(".agenda-settings-menu")!;
    menu().open = true;
    const testButton = () => document.querySelector<HTMLButtonElement>(".push-test");
    expect(testButton()).toBeNull();
    toggle()!.click();
    expect(toggle()?.textContent).toBe("Updating notifications…");
    expect(menu().open).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(menu().open).toBe(true);
    expect(toggle()?.classList.contains("is-on")).toBe(true);
    expect(register).toHaveBeenCalledWith("/push-worker.js");
    expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array(65) });
    expect(localStorage.getItem("mediant-push-key")).toBe(key);
    expect(testButton()?.textContent).toBe("Send test notification");
    testButton()!.click();
    expect(testButton()!.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledWith("/api/push/test", expect.objectContaining({
      method: "POST", body: JSON.stringify(subscription.toJSON()),
    }));
    toggle()!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(localStorage.getItem("mediant-push-key")).toBeNull();
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
    expect(methods).toEqual(["PUT", "POST", "DELETE"]);
    expect(testButton()).toBeNull();
    expect(notificationMocks.scheduleNotifications).not.toHaveBeenCalled();
  });

  it("identifies a stalled subscription and permits a retry without reloading", async () => {
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const pushManager = {
      getSubscription: async () => null,
      subscribe: vi.fn().mockReturnValueOnce(new Promise(() => {}))
        .mockResolvedValue({ toJSON: () => ({ endpoint: "https://fcm.googleapis.com/example" }) }),
    };
    vi.stubGlobal("navigator", { language: "en", serviceWorker: {
      register: async () => ({}), ready: Promise.resolve({ pushManager }),
    } });
    vi.stubGlobal("EventSource", class { close() {} });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/push" ? { status: 204 } : {
      headers: new Headers({ "Mediant-Push-Key": "A".repeat(87) }), ok: true,
      json: async () => ({ content: "* Event", version: "1" }),
    }));
    await import("../main.ts");
    await vi.advanceTimersByTimeAsync(0);
    const toggle = () => document.querySelector<HTMLButtonElement>(".notification-toggle")!;
    toggle().click();
    await vi.advanceTimersByTimeAsync(30000);
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("PushManager.subscribe (TimeoutError)"));
    expect(toggle().disabled).toBe(false);
    expect(localStorage.getItem("mediant-push-key")).toBeNull();
    toggle().click();
    await vi.advanceTimersByTimeAsync(0);
    expect(toggle().classList.contains("is-on")).toBe(true);
    alert.mockRestore();
  });

  it("names an invalid UTF-8 source without opening the static editor", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(
      { error: "invalid-utf8", path: "kjøp.org" }, { status: 422 },
    )));
    await import("../main.ts");
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('[role="alert"]')?.textContent).toMatch(/kjøp.org.*UTF-8/);
    expect(document.querySelector(".input-screen")).toBeNull();
  });

  it("keeps the last readable agenda until a valid UTF-8 refresh clears the warning", async () => {
    let events!: { onmessage?: (event: { data: string }) => void };
    vi.stubGlobal("EventSource", class {
      onmessage?: (event: { data: string }) => void;
      constructor() { events = this; }
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ content: "* TODO Før\n", version: "1" }))
      .mockResolvedValueOnce(Response.json({ error: "invalid-utf8", path: "work.org" }, { status: 422 }))
      .mockResolvedValueOnce(Response.json({ content: "* TODO Etter\n", version: "2" })));
    await import("../main.ts");
    await vi.advanceTimersByTimeAsync(0);
    events.onmessage!({ data: "1" });
    await vi.advanceTimersByTimeAsync(0);
    expect(document.getElementById("source-encoding-error")?.textContent).toContain("work.org");
    expect(document.querySelector(".item-title")?.textContent).toContain("Før");
    events.onmessage!({ data: "2" });
    await vi.advanceTimersByTimeAsync(0);
    expect(document.getElementById("source-encoding-error")).toBeNull();
    expect(document.querySelector(".item-title")?.textContent).toContain("Etter");
  });

  it("edits the selected file and captures in the sibling Inbox", async () => {
    let serverSource = [
      "** TODO Work task",
      "SCHEDULED: <2026-04-20 Mon 11:00>",
      "- [ ] Check result",
      "",
      "* Tasks",
      "** TODO Inbox task",
      "",
    ].join("\n");
    let serverVersion = "v1";
    let versionCounter = 1;
    const putCalls: Array<{ content: string; version: string; path?: string }> = [];

    class FakeEventSource {
      onmessage: ((event: { data: string }) => void) | null = null;
      constructor(readonly url: string) {}
      close(): void {}
    }

    vi.stubGlobal("EventSource", FakeEventSource as unknown as typeof EventSource);
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      if (input !== "/api/source") throw new Error(`unexpected fetch: ${input}`);
      const method = init?.method ?? "GET";
      if (method === "GET") return Promise.resolve(makeServerGetResponse(serverSource, serverVersion));
      if (method === "PUT") {
        const bodyJson = JSON.parse(String(init?.body ?? "{}"));
        putCalls.push(bodyJson);
        serverSource = bodyJson.content;
        serverVersion = `v${++versionCounter}`;
        return Promise.resolve(makePutResponse(serverVersion));
      }
      throw new Error(`unexpected method: ${method}`);
    }));

    await import("../main.ts");
    await waitFor(() => Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(
      el => el.textContent?.includes("Work task"),
    ));

    const workTitle = Array.from(document.querySelectorAll<HTMLElement>(".item-title"))
      .find(el => el.textContent?.includes("Work task")) ?? null;
    expect(workTitle).not.toBeNull();
    const workState = workTitle!.closest(".scheduled-item")?.querySelector<HTMLElement>(".item-state.is-toggleable");
    expect(workState).not.toBeNull();
    workState!.click();
    await waitFor(() => putCalls.length >= 1);

    expect(putCalls[0].path).toBeUndefined();
    expect(putCalls[0].version).toBe("v1");
    expect(putCalls[0].content).toContain("** DONE Work task");
    expect(putCalls[0].content).toContain("** TODO Inbox task");

    const checkbox = document.querySelector<HTMLElement>(".checkbox-item");
    expect(checkbox).not.toBeNull();
    checkbox!.click();
    await waitFor(() => putCalls.length >= 2);

    expect(putCalls[1].path).toBeUndefined();
    expect(putCalls[1].content).toContain("- [X] Check result");

    document.querySelector<HTMLButtonElement>(".add-item-btn")!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);
    const titleInput = document.querySelector<HTMLInputElement>("#add-title");
    expect(titleInput).not.toBeNull();
    titleInput!.value = "Inbox new";
    const panel = document.querySelector<HTMLDialogElement>(".add-panel");
    expect(panel).not.toBeNull();
    panel!.click();
    await waitFor(() => putCalls.length >= 3);

    expect(putCalls[2]).toEqual({ path: "inbox.org", version: "", content: "* Inbox new\n" });
  });

  it("reloads duplicate SSE data without dropping queued edit saves", async () => {
    let serverSource = [
      "** TODO Work",
      "SCHEDULED: <2026-04-20 Mon 11:00>",
      "",
    ].join("\n");
    let serverVersion = "v1";
    const putCalls: Array<{ body: string; version: string | null }> = [];
    let resolveFirstPut: (() => void) | null = null;
    const eventSources: Array<{ emit: (data: string) => void }> = [];

    class FakeEventSource {
      onmessage: ((event: { data: string }) => void) | null = null;

      constructor(readonly url: string) {
        eventSources.push(this);
      }

      emit(data: string): void {
        this.onmessage?.({ data });
      }

      close(): void {}
    }

    vi.stubGlobal("EventSource", FakeEventSource as unknown as typeof EventSource);
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      if (input !== "/api/source") throw new Error(`unexpected fetch: ${input}`);
      const method = init?.method ?? "GET";
      if (method === "GET") return Promise.resolve(makeServerGetResponse(serverSource, serverVersion));
      if (method !== "PUT") throw new Error(`unexpected method: ${method}`);

      const bodyText = String(init?.body ?? "");
      const bodyJson = JSON.parse(bodyText);
      putCalls.push({
        body: bodyText,
        version: bodyJson.version ?? null,
      });

      if (putCalls.length === 1) {
        return new Promise((resolve) => {
          // The CLI broadcasts the new bytes before the PUT response arrives.
          serverSource = bodyJson.content;
          serverVersion = "v1a";
          resolveFirstPut = () => resolve(makePutResponse("v1a"));
        });
      }

      serverSource = bodyJson.content;
      serverVersion = "v2";
      return Promise.resolve(makePutResponse("v2"));
    }));

    await import("../main.ts");
    await waitFor(() => document.querySelector(".scheduled-item .item-title") !== null);
    expect(eventSources).toHaveLength(1);

    eventSources[0].emit("stable");
    await flush();

    const workTitle = Array.from(document.querySelectorAll<HTMLElement>(".scheduled-item .item-title"))
      .find(el => el.textContent?.includes("Work")) ?? null;
    expect(workTitle).not.toBeNull();
    workTitle!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);

    const titleInput = document.querySelector<HTMLInputElement>("#add-title");
    expect(titleInput).not.toBeNull();

    titleInput!.value = "Work one";
    titleInput!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(putCalls).toHaveLength(1);
    expect(putCalls[0].version).toBe("v1");

    titleInput!.value = "Work two";
    titleInput!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(putCalls).toHaveLength(1);

    eventSources[0].emit("stable");
    await flush();
    expect(putCalls).toHaveLength(1);

    eventSources[0].emit("stable");
    await flush();
    expect(document.querySelector(".add-panel.is-open")).not.toBeNull();
    expect(titleInput!.value).toBe("Work two");
    expect(resolveFirstPut).not.toBeNull();
    resolveFirstPut!();
    await waitFor(() => putCalls.length === 2);

    expect(putCalls[1].version).toBe("v1a");
    expect(JSON.parse(putCalls[1].body).content).toContain("** TODO Work two");
    await flush();

    // A watcher can report a new version after the PUT has settled.
    serverVersion = "v3";
    eventSources[0].emit("version-only");
    await flush();
    expect(document.querySelector(".add-panel.is-open")).not.toBeNull();

    titleInput!.value = "Work three";
    titleInput!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(putCalls[2].version).toBe("v3");
    expect(serverSource).toContain("** TODO Work three");

    const sched = document.querySelector<HTMLInputElement>("#add-sched")!;
    sched.value = "31/0";
    sched.dispatchEvent(new Event("input", { bubbles: true }));
    const body = document.querySelector<HTMLTextAreaElement>("#add-description")!;
    body.value = "Unqueued notes";
    body.dispatchEvent(new Event("input", { bubbles: true }));
    serverSource = "** TODO Changed externally\n";
    serverVersion = "v4";
    eventSources[0].emit("external");
    await flush();
    expect(document.querySelector(".add-panel.is-open")).toBeNull();
    document.querySelector<HTMLButtonElement>(".draft-open")!.click();
    expect(sched.value).toBe("31/0");
    expect(body.value).toBe("Unqueued notes");
    expect(document.querySelector(".draft-actions button")?.textContent).toBe("Save a copy");
    expect(putCalls).toHaveLength(3);
  });

  it("preserves the latest queued draft separately on conflict and reopens the latest disk source", async () => {
    let source = "** TODO Work\n";
    const puts: string[] = [];
    let conflict!: () => void;
    vi.stubGlobal("alert", vi.fn());
    vi.stubGlobal("EventSource", class {});
    vi.stubGlobal("fetch", vi.fn((_input: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return Promise.resolve(makeServerGetResponse(source, puts.length ? "disk" : "base"));
      puts.push(JSON.parse(String(init.body)).version);
      if (puts.length > 1) return Promise.resolve(makePutResponse("saved"));
      return new Promise(resolve => {
        conflict = () => {
          source = "** TODO External\n";
          resolve(makeMockResponse(409, JSON.stringify({ version: "disk" })));
        };
      });
    }));
    await import("../main.ts");
    const title = () => document.querySelector<HTMLElement>(".item-title");
    await waitFor(() => !!title());
    title()!.click();
    const input = document.querySelector<HTMLInputElement>("#add-title")!;
    const edit = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    edit("First");
    edit("Pending");
    conflict();
    await waitFor(() => title()?.textContent === "External");
    await flush();
    expect(puts).toEqual(["base"]);
    expect(document.querySelector(".drafts textarea")).toBeNull();
    document.querySelector<HTMLButtonElement>(".draft-open")!.click();
    expect(input.value).toBe("Pending");
    expect(document.querySelector(".draft-actions button")?.textContent).toBe("Save a copy");
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    expect(puts).toEqual(["base"]);
    document.querySelector<HTMLButtonElement>(".draft-discard")!.click();
    expect(document.querySelector(".drafts")).toBeNull();
    expect(document.querySelector(".add-panel.is-open")).toBeNull();
    title()!.click();
    expect(input.value).toBe("External");
    edit("Recovered");
    expect(puts).toEqual(["base", "disk"]);
  });

  it("keeps a failed save available after the editor has closed", async () => {
    vi.stubGlobal("alert", vi.fn());
    vi.stubGlobal("EventSource", class {});
    vi.stubGlobal("fetch", vi.fn(async (_input: string, init?: RequestInit) => {
      if (init?.method === "PUT") throw new Error("Offline");
      return makeServerGetResponse("** TODO Original\n", "base");
    }));
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".item-title"));
    document.querySelector<HTMLElement>(".item-title")!.click();
    const body = document.querySelector<HTMLTextAreaElement>("#add-description")!;
    body.value = "My notes";
    body.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    await flush();
    document.querySelector<HTMLButtonElement>(".draft-open")!.click();
    expect(body.value).toBe("My notes");
    expect(document.querySelector(".draft-actions button")?.textContent).toBe("Retry");
    expect(localStorage.getItem("mediant-org-source")).toBeNull();
  });

  it("requires a fresh project selection when SSE replaces a parent at the same line", async () => {
    let events!: { onmessage?: (event: { data: string }) => void };
    vi.stubGlobal("EventSource", class {
      onmessage?: (event: { data: string }) => void;
      constructor() { events = this; }
    });
    vi.stubGlobal("alert", vi.fn());
    const project = "* TODO Launch\n:PROPERTIES:\n:PROJECT: t\n:END:\n";
    let content = project;
    const writes: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return makeServerGetResponse(content, content === project ? "a" : "b");
      writes.push(JSON.parse(String(init.body)).content);
      return makePutResponse("c");
    }));
    await import("../main.ts");
    const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
    await waitFor(() => !!find(".projects-link"));
    find(".projects-link").click();
    find(".project-row > summary").click();
    find(".project-add-action").click();
    const title = find("#add-title") as HTMLInputElement;
    title.value = "Send";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    content = project + "** NEXT Replacement\n";
    events.onmessage!({ data: "change" });
    await waitFor(() => find(".project-count").textContent === "1 action");
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(writes).toEqual([]);
    expect(find(".destination-picker[open]")).toBeTruthy();
    const search = find("#add-destination-search") as HTMLInputElement;
    search.value = "Launch";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    find(".destination-choice").click();
    find(".inbox-file").click();
    await waitFor(() => writes.length === 1);
    expect(writes[0]).toBe(content + "** TODO Send\n");
  });

  it("keeps Someday/Maybe open when the server refreshes the project after completion", async () => {
    let content = "* Trip\n:PROPERTIES:\n:PROJECT: t\n:END:\n** MAYBE Visit\n** MAYBE Hike";
    let version = "1";
    let event!: { onmessage?: (event: { data: string }) => void };
    vi.stubGlobal("EventSource", class {
      onmessage?: (event: { data: string }) => void;
      constructor() { event = this; }
    });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        content = JSON.parse(String(init.body)).content;
        version = "2";
        return makePutResponse(version);
      }
      return makeMockResponse(200, JSON.stringify({ content, version }));
    }));
    await import("../main.ts");
    const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
    await waitFor(() => !!find(".projects-link"));
    find(".projects-link").click();
    find(".project-row > summary").click();
    find(".project-content details > summary").click();
    find(".project-content details .project-toggle").click();
    await flush();
    expect(content).toContain("** DONE Visit");
    content = content.replace("Hike", "Hike north");
    version = "3";
    event.onmessage!({ data: "refresh" });
    await waitFor(() => find(".project-content").textContent!.includes("Hike north"));
    expect(find(".project-row[open] details[open] .project-edit")?.textContent).toBe("Hike north");
  });

  it("combines pending project actions with external changes in another file", async () => {
    const project = "* TODO Release\n:PROPERTIES:\n:PROJECT: t\n:END:\n";
    let event!: { onmessage?: (event: { data: string }) => void };
    vi.stubGlobal("EventSource", class {
      onmessage?: (event: { data: string }) => void;
      constructor() { event = this; }
    });
    let finish!: () => void;
    let other = "";
    vi.stubGlobal("fetch", vi.fn((_input: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        expect(body.path).toBe("a.org");
        expect(body.content).toContain("** NEXT Ship");
        return new Promise(resolve => { finish = () => resolve(makePutResponse("a2")); });
      }
      return Promise.resolve(makeMockResponse(200, JSON.stringify({ inbox: "Mediant.org", files: [
        { path: "a.org", content: project + "** TODO Ship", version: "a1" },
        { path: "b.org", content: other, version: other ? "b2" : "b1" },
      ] })));
    }));
    await import("../main.ts");
    const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
    await waitFor(() => !!find(".projects-link"));
    find(".projects-link").click();
    find(".project-row > summary").click();
    find(".project-edit").click();
    const status = find("#add-task-state") as HTMLSelectElement;
    status.value = "NEXT";
    status.dispatchEvent(new Event("change", { bubbles: true }));
    expect(find(".project-filter").textContent).toContain("0");
    other = project;
    event.onmessage!({ data: "refresh" });
    await waitFor(() => document.querySelectorAll(".project-row").length === 2);
    expect(find(".project-filter").textContent).toContain("1");
    expect(find(".project-row").textContent).toContain("Next");
    finish();
    await flush();
  });

  it("routes edits by file and keeps queued saves when another file changes", async () => {
    const files = new Map([
      ["personal.org", { content: "** TODO Personal\nSCHEDULED: <2026-04-20 Mon 11:00>\n- [ ] Call\n", version: "p1" }],
      ["work.org", { content: "** TODO Work\nSCHEDULED: <2026-04-20 Mon 12:00 +1w>\n- [ ] Send\n", version: "w1" }],
    ]);
    const eventSources: FakeEventSource[] = [];
    const puts: { path: string; content: string; version: string }[] = [];
    let releaseWorkSave: (() => void) | undefined;

    class FakeEventSource {
      onmessage: ((event: { data: string }) => void) | null = null;
      constructor(_url: string) {
        eventSources.push(this);
      }
    }

    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      expect(input).toBe("/api/source");
      if (init?.method !== "PUT") {
        return Promise.resolve(makeMockResponse(200, JSON.stringify({
          inbox: "Mediant.org",
          files: [...files].map(([path, source]) => ({ path, ...source })),
        })));
      }

      const body = JSON.parse(String(init.body));
      puts.push(body);
      const previousVersion = files.get(body.path)?.version ?? "";
      expect(body.version).toBe(previousVersion);
      const version = `v${puts.length}`;
      const commit = () => {
        files.set(body.path, { content: body.content, version });
        return makePutResponse(version);
      };
      if (body.path === "work.org" && body.version === "w1") {
        return new Promise(resolve => {
          releaseWorkSave = () => resolve(commit());
        });
      }
      return Promise.resolve(commit());
    }));

    await import("../main.ts");
    await waitFor(() => document.querySelector(".item-title[data-source-file='work.org']") !== null);

    const personalCheckbox = document.querySelector<HTMLElement>(".checkbox-item[data-source-file='personal.org']")!;
    const workTitle = document.querySelector<HTMLElement>(".item-title[data-source-file='work.org']")!;
    expect(personalCheckbox.dataset.line).toBe(workTitle.dataset.line);
    personalCheckbox.click();
    await flush();
    expect(puts[0]).toMatchObject({ path: "personal.org", version: "p1", content: expect.stringContaining("- [X] Call") });
    expect(files.get("work.org")?.content).toContain("- [ ] Send");

    document.querySelector<HTMLElement>(".item-title[data-source-file='work.org']")!.click();
    const titleInput = document.querySelector<HTMLInputElement>("#add-title")!;
    expect(titleInput.value).toBe("Work");
    titleInput.value = "Work in progress";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(puts[1]).toMatchObject({ path: "work.org", version: "w1" });

    files.set("personal.org", { content: "** TODO Personal from disk\n", version: "p2" });
    files.set("new.org", { content: "** NEXT New file\n", version: "n1" });
    eventSources[0].onmessage?.({ data: "changed" });
    await waitFor(() => document.querySelector(".item-title[data-source-file='new.org']") !== null);
    expect(document.querySelector(".add-panel.is-open")).not.toBeNull();
    expect(document.querySelector(".item-title[data-source-file='personal.org']")?.textContent).toBe("Personal from disk");

    titleInput.value = "Work final";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(puts).toHaveLength(2);
    expect(releaseWorkSave).toBeDefined();
    releaseWorkSave!();
    await waitFor(() => files.get("work.org")?.content.includes("Work final") === true);
    expect(puts[2]).toMatchObject({ path: "work.org", version: "v2", content: expect.stringContaining("** TODO Work final") });
    expect(files.get("personal.org")?.content).toBe("** TODO Personal from disk\n");

    // Occurrence writes still use the same source file and unshifted slot.
    const skip = document.querySelector<HTMLInputElement>(".occurrence-toggle-checkbox")!;
    skip.checked = true;
    skip.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => files.get("work.org")?.content.includes(":EXCEPTION-2026-04-20: cancelled") === true);

    const panel = document.querySelector<HTMLDialogElement>(".add-panel")!;
    panel.dispatchEvent(new Event("cancel", { cancelable: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true }));
    const capture = document.querySelector<HTMLInputElement>("#add-title")!;
    capture.value = "Quick capture";
    capture.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await waitFor(() => files.get("inbox.org")?.content.includes("* Quick capture") === true);
    expect(puts.at(-1)).toMatchObject({ path: "inbox.org", version: "" });

    capture.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.querySelector<HTMLButtonElement>(".add-item-btn")!.click();
    titleInput.value = "Panel capture";
    panel.click();
    await waitFor(() => files.get("inbox.org")?.content.includes("* Panel capture\n") === true);
    expect(files.get("inbox.org")?.content).toBe("* Quick capture\n* Panel capture\n");

    files.delete("new.org");
    eventSources[0].onmessage?.({ data: "removed" });
    await waitFor(() => document.querySelector(".item-title[data-source-file='new.org']") === null);
  });

  it("refiles by heading and refreshes both snapshots after a conflict without retrying", async () => {
    const inbox = { path: "inbox.org", version: "i1", content: "* Thought\n** Notes\n" };
    const work = { path: "work.org", version: "w1", content: "* Project\n" };
    const posts: unknown[] = [];
    vi.stubGlobal("alert", vi.fn());
    vi.stubGlobal("EventSource", class { close() {} });
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      if (url === "/api/refile") {
        posts.push(JSON.parse(init.body));
        if (posts.length === 1) {
          work.content = "* Other\n* Project\n";
          work.version = "w2";
          return makeMockResponse(409);
        }
        work.content += "** Thought\n*** Notes\n";
        work.version = "w3";
        inbox.content = "";
        inbox.version = "i2";
        return makeMockResponse(200, JSON.stringify({ version: "w3", inboxVersion: "i2", inbox: "", destination: work.content }));
      }
      return makeMockResponse(200, JSON.stringify({ files: [inbox, work], inbox: "Mediant.org" }));
    }));
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".inbox-link"));
    document.querySelector<HTMLElement>(".inbox-link")!.click();
    function move() {
      document.querySelector<HTMLElement>(".inbox-title")!.click();
      document.querySelector<HTMLElement>(".summon-location")!.click();
      const search = document.querySelector<HTMLInputElement>("#add-destination-search")!;
      search.value = "work project";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector<HTMLElement>(".destination-choice")!.click();
      document.querySelector<HTMLElement>(".inbox-file")!.click();
    }
    move();
    await waitFor(() => posts.length === 1 && !document.body.inert);
    expect(alert).toHaveBeenCalledOnce();
    expect(posts).toEqual([{ sourcePath: "inbox.org", path: "work.org", line: 1, version: "w1", sourceVersion: "i1", action: { kind: "move", parent: 1 } }]);
    expect(document.querySelector(".inbox-title")?.textContent).toBe("Thought");
    move();
    await waitFor(() => document.querySelector(".inbox-title") === null);
    expect(posts[1]).toMatchObject({ path: "work.org", version: "w2", action: { kind: "move", parent: 2 } });
    expect(document.querySelector(".inbox-link")?.textContent).toBe("Inbox · 0");
  });

});

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if (predicate()) return;
    await flush();
  }
  throw new Error("condition not met");
}

async function flush(): Promise<void> {
  await Promise.resolve();
  vi.runOnlyPendingTimers();
  await Promise.resolve();
}

function makeMockResponse(status: number, body = "") {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: {
      get(_name: string): string | null { return null; },
    },
    text: async (): Promise<string> => body,
    json: async () => JSON.parse(body || "null"),
  };
}

function makeServerGetResponse(source: string, version: string) {
  return makeMockResponse(200, JSON.stringify({ content: source, version }));
}

function makePutResponse(version: string) {
  return makeMockResponse(200, JSON.stringify({ version, combined: version }));
}
