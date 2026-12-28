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

describe("main.ts integration", () => {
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
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("offline");
    }));
  });

  it("toggles time guides around visible timed rows and saves the preference", async () => {
    localStorage.setItem("mediant-locale", "nb");
    localStorage.setItem("mediant-org-source", [
      "* TODO Plan", "SCHEDULED: <2026-04-20 Mon>",
      "* Early", "<2026-04-20 Mon 07:30>",
      "* TODO Call", "SCHEDULED: <2026-04-20 Mon 10:00>",
      "* Lunch", "<2026-04-20 Mon 12:30>",
      "* Late", "<2026-04-20 Mon 21:00>",
      "* Holiday", "<2026-04-21 Tue>",
      "* TODO Read", "SCHEDULED: <2026-04-22 Wed>",
    ].join("\n"));
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    document.querySelector<HTMLButtonElement>(".input-load-btn")!.click();
    const toggle = () => document.querySelector<HTMLButtonElement>(".agenda-settings-panel .time-grid-toggle")!;
    expect(toggle().textContent).toBe("Vis timerutenett");
    expect(document.querySelector(".time-grid-line")).toBeNull();
    toggle().click();
    expect(localStorage.getItem("mediant-show-time-grid")).toBe("true");
    expect(toggle().textContent).toBe("Skjul timerutenett");
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelectorAll(".time-grid-line")).toHaveLength(7);
    expect(document.querySelectorAll(".now-line")).toHaveLength(1);
    const rows = document.querySelectorAll(".is-today .timed-section > *");
    expect(Array.from(rows, row => row.querySelector(".item-title")?.textContent ?? row.textContent))
      .toEqual(["Plan", "Early", "08:00", "Nå 10:00", "Call", "12:00", "Lunch", "14:00", "16:00", "18:00", "20:00", "Late"]);
    vi.advanceTimersByTime(60_000);
    const now = document.querySelector(".now-line")!;
    expect(now.textContent).toBe("Nå 10:01");
    expect(now.previousElementSibling?.textContent).toContain("Call");
    expect(now.nextElementSibling?.textContent).toBe("12:00");
    toggle().click();
    expect(localStorage.getItem("mediant-show-time-grid")).toBe("false");
    expect(document.querySelector(".time-grid-line")).toBeNull();
  });

  it("shows effective availability only today, outside the timeline, even when empty days are hidden", async () => {
    localStorage.setItem("mediant-locale", "nb");
    localStorage.setItem("mediant-hide-empty-days", "true");
    localStorage.setItem("mediant-org-source", [
      "* Trip", ":PROPERTIES:", ":PROJECT: t", ":EARLIEST: 2026-04-20 16:00", ":END:",
      "** TODO Pack", "** WAITING Tickets", "** DONE Book",
      "** NEXT Tomorrow", ":PROPERTIES:", ":EARLIEST: 2026-04-21", ":END:",
      "* TODO Shop", ":PROPERTIES:", ":EARLIEST: 2026-04-20", ":END:",
    ].join("\n"));
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    expect(document.querySelectorAll(".day-block")).toHaveLength(1);
    const section = document.querySelector(".is-today .earliest-section")!;
    expect(section.querySelector("h3")?.textContent).toBe("Tidligst");
    expect(Array.from(section.querySelectorAll(".item-title-text"), el => el.textContent)).toEqual(["Shop", "Pack"]);
    expect(section.textContent).toContain("16:00");
    expect(document.querySelector(".timed-section, .allday-section, .day-empty")).toBeNull();
  });

  it("restores deadline urgency at the inherited release minute without changing the due date", async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 10));
    localStorage.setItem("mediant-locale", "nb");
    const source = [
      "* Juleferie 2026", ":PROPERTIES:", ":PROJECT: t", ":EARLIEST: 2027-01-02 07:00", ":END:",
      "** TODO Hent pakker på Extra Moholt", "DEADLINE: <2027-01-06>",
      ":PROPERTIES:", ":EARLIEST: 2026-12-30", ":END:",
    ].join("\n");
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const row = () => document.querySelector(".deadline-item")!;
    expect(row().classList.contains("deadline-urgency-deferred")).toBe(true);
    expect(row().querySelector(".item-time")?.textContent).toBe("10d");
    expect(row().querySelector(".item-metadata")?.textContent).toBe("Juleferie 2026·tidligst 2. jan. 07:00");
    vi.setSystemTime(new Date(2027, 0, 2, 6, 58));
    vi.advanceTimersByTime(60_000);
    expect(row().classList.contains("deadline-urgency-deferred")).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(row().classList.contains("deadline-urgency-warning")).toBe(true);
    expect(row().querySelector(".item-time")?.textContent).toBe("4d");
    expect(row().querySelector(".item-metadata")?.textContent).toBe("Juleferie 2026");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("moves a task from Later to Tasks at 21:00 without writing the source", async () => {
    vi.setSystemTime(new Date(2027, 0, 5, 20, 59));
    const source = "* NEXT Vanne plantene\n:PROPERTIES:\n:EARLIEST: 2027-01-05 21:00\n:END:";
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    expect(document.querySelector(".later-section")?.textContent).toContain("21:00");
    expect(document.querySelector(".tasks-section")).toBeNull();
    expect(document.querySelector(".is-today .earliest-section")?.textContent).toContain("21:00");
    vi.advanceTimersByTime(60_000);
    expect(document.querySelector(".is-today .earliest-section")?.textContent).toContain("Vanne plantene");
    expect(document.querySelector(".later-section")).toBeNull();
    expect(document.querySelector(".tasks-section")?.textContent).toContain("Vanne plantene");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("keeps checklist folds and the edited title specific to the chosen appearance", async () => {
    localStorage.setItem("mediant-locale", "nb");
    localStorage.setItem("mediant-org-source", "* WAITING Review\nSCHEDULED: <2026-04-20 Mon 09:00>\n- [X] First\n- [ ] Second");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
    get(".input-load-btn").click();
    const toggle = ".waiting-section .checkbox-list button";
    expect(get(toggle).textContent).toBe("1 av 2 fullført");
    expect(get(toggle).getAttribute("aria-expanded")).toBe("false");
    expect(get(".waiting-section .checkbox-list-items").hidden).toBe(true);
    get(toggle).click();
    expect(document.querySelector(".add-panel[open]")).toBeNull();
    expect(get(".waiting-section .checkbox-list-items").hidden).toBe(false);
    expect(get(".days-card .checkbox-list-items").hidden).toBe(true);
    get(".waiting-section .undated-item").click();
    expect(get(".add-section-details .add-section-label").textContent).toBe("Rediger");
    const field = get("#add-title") as HTMLInputElement;
    field.value = "Weekly Review";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(get(toggle).getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelectorAll(".item-title.is-editing")).toHaveLength(1);
    expect(get(".waiting-section .item-title.is-editing").textContent).toContain("Weekly Review");
    get(".add-panel").click();
    expect(document.querySelector(".item-title.is-editing")).toBeNull();
    get(toggle).click();
    expect(get(".waiting-section .checkbox-list-items").hidden).toBe(true);
  });

  it("captures a reminder alone and resets the next capture", async () => {
    localStorage.setItem("mediant-org-source", "* Notes");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const field = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
    field(".input-load-btn").click();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true }));
    field("#add-title").value = "Mamma";
    field("#add-reminder").click();
    field(".reminder-row .datetime-text-input").value = "thu 12:00";
    field("#add-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* Mamma\n:PROPERTIES:\n:REMIND: 2026-04-23 12:00\n:END:");
    expect(document.querySelector(".reminder-row")).toBeNull();
  });

  it("removes a relative reminder without changing the event", async () => {
    localStorage.setItem("mediant-org-source", "* Visit\n:PROPERTIES:\n:REMIND: event -30m\n:END:\n<2026-04-20 12:00>");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    click(".timed-item");
    expect(document.querySelector<HTMLSelectElement>(".reminder-row select")!.value).toBe("event");
    click(".reminder-row .field-summon-btn");
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe("* Visit\n<2026-04-20 12:00>");
  });

  it("keeps the concert visible after completing a quick capture with all three dates", async () => {
    localStorage.setItem("mediant-org-source", "* Tasks\n");
    localStorage.setItem("mediant-hide-completed", "true");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true }));
    const input = document.querySelector<HTMLInputElement>("#add-title")!;
    input.value = "Concert :t :s 20/04/2026 :d 22/04/2026 :a 24/04/2026 19:00";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flush();
    click(".add-panel");
    expect(document.querySelectorAll(".item-title-text")).toHaveLength(3);
    click(".deadline-item .item-time");
    await flush();
    const saved = localStorage.getItem("mediant-inbox.org")!;
    expect(saved).toContain("* DONE Concert\nDEADLINE: <2026-04-22 Wed> SCHEDULED: <2026-04-20 Mon>");
    expect(saved).toContain("<2026-04-24 Fri 19:00>");
    expect(document.querySelectorAll(".item-title-text")).toHaveLength(1);
    expect(document.querySelector(".timed-item")?.textContent).toContain("19:00");
    click(".timed-item");
    expect(document.querySelector<HTMLSelectElement>("#add-task-state")?.value).toBe("DONE");
    expect(document.querySelector<HTMLInputElement>("#add-when")?.value).toBe("24/04/2026 19:00");
  });

  it("keeps finished waits and possibilities out of the open task list", async () => {
    localStorage.setItem("mediant-locale", "nb");
    localStorage.setItem("mediant-org-source", "* TODO Les\n* WAITING Svar\n* MAYBE Tur\n* CANCELLED Kurs");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    for (const section of ["waiting", "someday"]) {
      click("." + section + "-section .item-state");
      await flush();
    }
    const titles = (section: string) => Array.from(
      document.querySelectorAll("." + section + "-section .item-title-text"), node => node.textContent);
    expect(titles("tasks")).toEqual(["Les"]);
    expect(titles("done")).toEqual(["Svar", "Tur"]);
    expect(titles("cancelled")).toEqual(["Kurs"]);
    expect(document.querySelector(".done-section .date-label")?.textContent).toBe("Ferdig");
    expect(document.querySelector(".cancelled-section .date-label")?.textContent).toBe("Avlyst");
    click(".done-section .item-state");
    await flush();
    expect(titles("tasks")).toEqual(["Les", "Svar"]);
    expect(titles("done")).toEqual(["Tur"]);
  });

  it("edits a local waiting name and preserves unrelated properties", async () => {
    const source = "* WAITING Refund\n:PROPERTIES:\n:ID: keep\n:END:\n* DONE Old\n:PROPERTIES:\n:WAITING_FOR: Janus\n:END:";
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".waiting-section .item-title")!.click();
    const field = document.querySelector<HTMLInputElement>("#add-waiting-for")!;
    field.focus();
    expect(document.querySelector<HTMLOptionElement>("#waiting-names option")?.value).toBe("Janus");
    field.value = "Oslo kommune";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(source.replace("keep", "keep\n:WAITING_FOR: Oslo kommune"));
    expect(document.querySelector(".waiting-section .item-metadata")?.textContent).toContain("Oslo kommune");
    field.value = "";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("groups possibilities by effective tag without changing the source or Waiting view", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const source = [
      "* MAYBE Loose", "* Ideas :tur:", "** SOMEDAY Trip :bok:tur:", "** SOMEDAY/MAYBE Walk",
      "* MAYBE Book :bok:", "* WAITING Reply",
    ].join("\n");
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    const texts = (selector: string) => Array.from(document.querySelectorAll(selector), node => node.textContent);
    const rows = ".someday-section .item-title-text";
    click(".input-load-btn");
    expect(texts(rows)).toEqual(["Loose", "Trip", "Walk", "Book"]);
    expect(texts(".someday-group-toggle")).toEqual(["Grupper etter etikett"]);
    click(".someday-group-toggle");
    expect(localStorage.getItem("mediant-group-someday")).toBe("true");
    expect(document.querySelector(".someday-group-toggle")?.getAttribute("aria-pressed")).toBe("true");
    expect(texts(".someday-group")).toEqual(["#bok", "#tur", "Uten etiketter"]);
    expect(texts(rows)).toEqual(["Trip", "Book", "Trip", "Walk", "Loose"]);
    expect(texts(".someday-section .item-metadata")).toEqual(["#tur", "#bok"]);
    expect(texts(".waiting-group")).toEqual([]);
    click(".someday-section .tag[data-tag='tur']");
    expect(texts(".someday-group")).toEqual(["#bok", "#tur"]);
    expect(texts(rows)).toEqual(["Trip", "Trip", "Walk"]);
    click(".someday-section .tag[data-tag='tur']");
    click(".someday-group-toggle");
    expect(localStorage.getItem("mediant-group-someday")).toBe("false");
    expect(texts(".someday-section .tag")).toEqual(["#bok", "#tur", "#tur", "#bok"]);
    expect(texts(rows)).toEqual(["Loose", "Trip", "Walk", "Book"]);
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("folds individual possibility groups and temporarily opens matches during search", async () => {
    localStorage.setItem("mediant-group-someday", "true");
    localStorage.setItem("mediant-org-source", "* MAYBE Trip :tur:bok:\n* MAYBE Loose");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    const folds = () => Array.from(document.querySelectorAll<HTMLElement>(".someday-fold"));
    const hidden = () => Array.from(document.querySelectorAll<HTMLElement>(".someday-rows"), rows => rows.hidden);
    click(".input-load-btn");
    expect(hidden()).toEqual([false, false, false]);
    folds()[0].click();
    folds()[2].click();
    expect(folds()[0].getAttribute("aria-expanded")).toBe("false");
    expect(hidden()).toEqual([true, false, true]);
    expect(document.querySelector(".add-panel[open]")).toBeNull();
    click(".someday-group-toggle");
    click(".someday-group-toggle");
    expect(hidden()).toEqual([true, false, true]);
    click(".search-toggle");
    const input = document.querySelector<HTMLInputElement>("#agenda-search")!;
    input.value = "Trip";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(hidden()).toEqual([false, false]);
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(hidden()).toEqual([true, false, true]);
    folds()[0].click();
    expect(hidden()).toEqual([false, false, true]);
  });

  it.each(["tur", ""])("captures a possibility from the group with tag %j", async tag => {
    localStorage.setItem("mediant-group-someday", "true");
    const source = "* Ideas :tur:\n** MAYBE Trip :bok:\n* MAYBE Loose";
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    expect(document.querySelectorAll(".someday-group .someday-tag")).toHaveLength(3);
    document.querySelector<HTMLButtonElement>(`.someday-group button[data-tag="${tag}"]`)!.click();
    const title = document.querySelector<HTMLInputElement>("#add-title")!;
    expect(document.activeElement).toBe(title);
    expect(document.querySelector<HTMLSelectElement>("#add-task-state")!.value).toBe("MAYBE");
    expect(document.querySelectorAll(".tag-picker-pill")).toHaveLength(tag ? 1 : 0);
    if (tag) expect(document.querySelector(".tag-picker-pill")?.textContent).toContain(tag);
    title.value = "Walk";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")?.trim()).toBe(tag ? "* SOMEDAY/MAYBE Walk :tur:" : "* SOMEDAY/MAYBE Walk");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("groups waiting names and captures new waits from dated and undated tasks", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const name = (value: string) => "\n:PROPERTIES:\n:WAITING_FOR: " + value + "\n:END:";
    const source = [
      "* WAITING First" + name("Zoe"), "* WAITING Unknown", "* WAITING Second" + name("zoe"),
      "* WAITING Other" + name("Anna Smith"), "* TODO Inactive" + name("Zoe"),
      "* WAITING Due\nDEADLINE: <2026-04-21 Tue>" + name("Zoe"),
      "* WAITING Today\nSCHEDULED: <2026-04-20 Mon>" + name("Anna Smith"),
    ].join("\n");
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    const texts = (selector: string) => [...document.querySelectorAll(selector)].map(el => el.textContent);
    click(".input-load-btn");
    expect(texts(".waiting-section .day-header")).toEqual(["Venter · 6"]);
    expect(texts(".waiting-section .item-title")).toEqual(["First", "Unknown", "Second", "Other", "Due", "Today"]);
    const expectCapture = (name: string) => {
      expect(document.querySelector<HTMLDialogElement>(".add-panel")?.open).toBe(true);
      expect(document.querySelector<HTMLSelectElement>("#add-task-state")?.value).toBe("WAITING");
      expect(document.querySelector<HTMLInputElement>("#add-waiting-for")?.value).toBe(name);
      const title = document.querySelector<HTMLInputElement>("#add-title")!;
      expect(title.value).toBe("");
      expect(document.activeElement).toBe(title);
      expect(texts(".item-title")).toHaveLength(9);
      expect(localStorage.getItem("mediant-org-source")).toBe(source);
    };
    const cancel = () => document.querySelector(".add-panel")!.dispatchEvent(new Event("cancel"));
    click(".waiting-section .waiting-name");
    expectCapture("Zoe");
    cancel();
    click(".waiting-group-toggle");
    expect(texts(".waiting-group")).toEqual(["Anna Smith", "Zoe", "Ikke angitt"]);
    expect(localStorage.getItem("mediant-group-waiting")).toBe("true");
    click(".waiting-group .waiting-name");
    expectCapture("Anna Smith");
    cancel();
    click(".deadline-item .waiting-name");
    expectCapture("Zoe");
    cancel();
    click(".days-card .waiting-name");
    expectCapture("Anna Smith");
    const title = document.querySelector<HTMLInputElement>("#add-title")!;
    title.value = "New response";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await flush();
    expect(texts(".waiting-section .day-header")).toEqual(["Venter · 7"]);
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* WAITING New response\n:PROPERTIES:\n:WAITING_FOR: Anna Smith\n:END:");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
    const input = document.querySelector<HTMLInputElement>("#add-title")!;
    input.value = "Call :w=z";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(texts('#quick-waiting-names [role="option"]')).toEqual(["Zoe"]);
    const key = (key: string) => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    key("ArrowDown");
    expect(input.getAttribute("aria-activedescendant")).toBe("quick-waiting-names-0");
    key("Enter");
    expect(input.value).toBe("Call :w=Zoe");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
    input.value = "Call :w=";
    input.dispatchEvent(new Event("input"));
    key("Escape");
    expect(input.value).toBe("Call :w=");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    input.dispatchEvent(new Event("input"));
    click('#quick-waiting-names [role="option"]');
    expect(input.value).toBe('Call :w="Anna Smith"');
    input.value = "Call :w Anna S";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(texts('#quick-waiting-names [role="option"]')).toEqual(["Anna Smith"]);
    key("ArrowDown");
    key("Enter");
    expect(input.value).toBe("Call :w Anna Smith");
    expect(document.activeElement).toBe(input);
    expect(document.querySelector<HTMLInputElement>("#add-waiting-for")?.value).toBe("Anna Smith");
    input.value += " :d mon #work";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    key("Enter");
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain(
      "* WAITING Call :work:\nDEADLINE: <2026-04-27 man>\n:PROPERTIES:\n:WAITING_FOR: Anna Smith\n:END:");
  });

  it("opens the calendar on the typed date and keeps the time range, preview and existing repetition", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const source = () => localStorage.getItem("mediant-org-source")!;
    const original = "* TODO Les\nSCHEDULED: <2026-04-20 Mon 15:00-16:00 ++1w>";
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".item-title-text")!.click();
    const field = document.querySelector<HTMLInputElement>("#add-sched")!;
    const button = field.parentElement!.querySelector<HTMLButtonElement>("button")!;
    expect(button.getAttribute("aria-label")).toContain("Velg dato");
    field.value = "+2 15:00-16:00";
    button.click();
    const calendar = document.querySelector<HTMLElement>(".date-calendar")!;
    expect([...calendar.querySelectorAll(".date-calendar-week span")].map(day => day.textContent))
      .toEqual(["man", "tir", "ons", "tor", "fre", "lør", "søn"]);
    expect(calendar.querySelector<HTMLElement>('[aria-pressed="true"]')?.dataset.date).toBe("2026-04-22");
    expect(calendar.querySelector<HTMLElement>('[aria-current="date"]')?.dataset.date).toBe("2026-04-20");
    calendar.querySelector<HTMLButtonElement>('[aria-label="Neste måned"]')!.click();
    expect(calendar.querySelector<HTMLSelectElement>("select")?.selectedOptions[0].textContent).toBe("mai");
    expect(source()).toBe(original);
    calendar.querySelector<HTMLButtonElement>('[data-date="2026-05-01"]')!.click();
    expect(document.querySelector(".date-calendar")).toBeNull();
    await flush();
    expect(field.value).toBe("01/05/2026 15:00-16:00");
    expect(field.closest(".add-field")!.querySelector(".datetime-preview")!.textContent).toContain("15:00-16:00");
    expect(source()).toBe(original.replace("2026-04-20 Mon", "2026-05-01 Fri"));
    expect(document.querySelector("#add-dead + .date-picker-button")).not.toBeNull();
  });

  it("navigates leap days without saving and closes just the calendar on Escape", async () => {
    const original = "* Review\n<2026-04-20 Mon 15:00-16:00>";
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".item-title-text")!.click();
    const trigger = document.querySelector<HTMLButtonElement>("#add-when + button")!;
    trigger.click();
    const year = document.querySelector<HTMLInputElement>(".date-calendar input")!;
    year.value = "2028";
    year.dispatchEvent(new Event("change", { bubbles: true }));
    const month = document.querySelector<HTMLSelectElement>(".date-calendar select")!;
    month.selectedIndex = 1;
    month.dispatchEvent(new Event("change", { bubbles: true }));
    const leap = document.querySelector<HTMLButtonElement>('.date-calendar [data-date="2028-02-29"]')!;
    expect(leap.getAttribute("aria-label")).toBe("Tuesday 29 February 2028");
    leap.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(document.querySelector("dialog")!.open).toBe(true);
    expect(localStorage.getItem("mediant-org-source")).toBe(original);
    trigger.click();
    document.querySelector<HTMLElement>(".date-calendar > button")!.click();
    expect(document.querySelector(".date-calendar")).toBeNull();
    expect(document.querySelector<HTMLInputElement>("#add-when")!.value).toBe("20/04/2026 15:00-16:00");
  });

  it("lets a touch activate the native date input even when showPicker silently does nothing", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
    const original = "* Review\n<2026-04-20 Mon 15:00-16:00>";
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".item-title-text")!.click();
    const picker = document.querySelector<HTMLInputElement>("#add-when ~ .date-picker-direct")!;
    picker.showPicker = vi.fn();
    const tap = new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true, cancelable: true });
    expect(picker.dispatchEvent(tap)).toBe(true);
    expect(picker.value).toBe("2026-04-20");
    expect(picker.showPicker).not.toHaveBeenCalled();
    expect(localStorage.getItem("mediant-org-source")).toBe(original);
    picker.value = "2026-04-22";
    picker.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(original.replace("20 Mon", "22 Wed"));
  });

  it("preserves inline repeat markers without offering task completion on calendar events", async () => {
    localStorage.setItem("mediant-locale", "nb");
    const source = () => localStorage.getItem("mediant-org-source")!;
    const original = "* TODO Øv\nA <2026-04-20 9:00 ++3w -2d> og B <2026-04-21 .+1m>";
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".item-title-text")!.click();
    const select = (id: string) => document.querySelector<HTMLSelectElement>("#" + id)!;
    const change = (id: string, value: string) => {
      const field = select(id);
      field.value = value;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const frequency = select("add-repeat");
    expect(frequency.value).toBe("++3w");
    expect(select("add-repeat-completion")).toBeNull();
    expect(select("edit-when-2-repeat-completion")).toBeNull();
    await flush();
    expect(source()).toBe(original);
    change("add-repeat", "+2w");
    change("edit-when-2-repeat", "+1m");
    await flush();
    expect(source()).toBe(original.replace("++3w", "+2w").replace(".+1m", "+1m"));
    change("add-repeat", "");
    await flush();
    expect(source()).toContain("A <2026-04-20 9:00 -2d>");
    change("add-repeat", "+1y");
    await flush();
    expect(source()).toContain("A <2026-04-20 9:00 +1y -2d>");
  });

  it("edits an individual advanced series, its exceptions and its source representation", async () => {
    const original = "* Studio\n:PROPERTIES:\n:KEEP: x\n:RRULE: FREQ=WEEKLY;BYDAY=MO,WE,FR\n:END:\nProse <2026-04-20 Mon 15:00> stays.";
    const source = () => localStorage.getItem("mediant-org-source")!;
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const rows = document.querySelectorAll<HTMLElement>(".item-title-text");
    expect(rows).toHaveLength(3);
    rows[1].click();
    expect(document.querySelector("#add-repeat-completion")).toBeNull();
    const note = document.querySelector<HTMLTextAreaElement>(".occurrence-note")!;
    note.value = "Bring keys";
    note.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(source()).toContain(":EXCEPTION-NOTE-2026-04-22: Bring keys");
    const move = document.querySelector<HTMLInputElement>(".occurrence-input")!;
    move.value = "16:00";
    move.parentElement!.querySelector("button")!.click();
    expect(document.activeElement?.getAttribute("data-date")).toBe("2026-04-22");
    document.querySelector<HTMLButtonElement>('.date-calendar [data-date="2026-04-23"]')!.click();
    await flush();
    expect(source()).toContain(":EXCEPTION-2026-04-22: reschedule 2026-04-23 16:00");
    document.querySelector<HTMLButtonElement>(".occurrence-btn-secondary")!.click();
    await flush();
    expect(source()).not.toContain("reschedule");
    expect(source()).toContain(":EXCEPTION-NOTE-2026-04-22: Bring keys");
    const [skip, stop] = document.querySelectorAll<HTMLInputElement>(".occurrence-toggle-checkbox");
    skip.click();
    await flush();
    expect(source()).toContain(":EXCEPTION-2026-04-22: cancelled");
    skip.click();
    stop.click();
    await flush();
    expect(source()).not.toContain("cancelled");
    expect(source()).toContain(":SERIES-UNTIL: 2026-04-23");
    const select = document.querySelector<HTMLSelectElement>("#add-repeat")!;
    select.value = "dates";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const days = document.querySelectorAll<HTMLButtonElement>(".repeat-days button");
    days[0].click();
    days[14].click();
    days[19].click();
    await flush();
    expect(source()).toContain(":RRULE: FREQ=MONTHLY;BYMONTHDAY=1,15\n");
    select.value = "+1w";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(source()).not.toContain("RRULE");
    expect(source()).toContain("Prose <2026-04-20 Mon 15:00 +1w> stays.");
    expect(source()).toContain(":KEEP: x");
  });

  it("keeps identical inline series independent across repeated edits and a signature change", async () => {
    const source = () => localStorage.getItem("mediant-org-source")!;
    const stamp = "<2026-04-20 Mon 09:00>";
    const first = ":M1-TEXT_2026-04-20_0900___-RRULE: FREQ=WEEKLY;BYDAY=MO";
    const second = ":M2-TEXT_2026-04-20_0900___-RRULE: FREQ=WEEKLY;BYDAY=WE";
    const original = ["* Lesson", ":PROPERTIES:", first, second, ":END:", "A " + stamp + " and B " + stamp].join("\r\n");
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const rows = document.querySelectorAll<HTMLElement>(".item-title-text");
    expect(rows).toHaveLength(2);
    rows[1].click();
    const field = document.querySelector<HTMLInputElement>("#add-when")!;
    field.value = "20/04/2026 11:00";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    document.querySelector<HTMLButtonElement>('#add-repeat + .repeat-pattern [aria-label="Friday"]')!.click();
    await flush();
    expect(source()).toBe(original.replace(second, second.replace("M2", "M1").replace("0900", "1100") + ",FR")
      .replace("B " + stamp, "B <2026-04-20 Mon 11:00>"));
    const extra = document.querySelector<HTMLSelectElement>("#edit-when-2-repeat")!;
    extra.value = "+1w";
    extra.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(source()).not.toContain("0900");
    expect(source()).toContain("BYDAY=WE,FR");
    expect(source()).toContain("A <2026-04-20 Mon 09:00 +1w>");
  });

  it("resets a skipped plan in storage and the open editor, leaving event skips alone", async () => {
    localStorage.setItem("mediant-org-source", "* TODO Review [1/1]\nSCHEDULED: <2026-04-20 Mon 10:00 +1w>\n<2026-04-20 Mon 09:00 +1w>\n- [X] Mail");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    for (const index of [0, 1]) {
      document.querySelectorAll<HTMLElement>(".item-title-text")[index].click();
      document.querySelector<HTMLInputElement>(".occurrence-toggle-checkbox")!.click();
      await flush();
      const source = localStorage.getItem("mediant-org-source")!;
      expect(source).toContain("EXCEPTION-2026-04-20: cancelled");
      expect(source).toContain(index ? "Review [0/1]" : "Review [1/1]");
      expect(source).toContain(index ? "- [ ] Mail" : "- [X] Mail");
      expect(document.querySelector(".edit-checkbox-row .checkbox-icon")?.getAttribute("aria-checked")).toBe(String(!index));
      if (index) {
        const label = document.querySelector<HTMLInputElement>(".edit-checkbox-text")!;
        label.value = "Inbox";
        label.dispatchEvent(new Event("input", { bubbles: true }));
        await flush();
        expect(localStorage.getItem("mediant-org-source")).toContain("- [ ] Inbox");
      }
      document.querySelector<HTMLElement>(".add-panel")!.click();
      await flush();
    }
  });

  it("edits a planned task pattern, completion mode, exceptions and cutoff", async () => {
    const source = () => localStorage.getItem("mediant-org-source")!;
    localStorage.setItem("mediant-org-source", "* TODO Plants\nSCHEDULED: <2026-04-20 Mon 10:00 .+1w>\nBody");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const open = () => document.querySelector<HTMLElement>(".item-title-text")!.click();
    open();
    const select = document.querySelector<HTMLSelectElement>("#add-sched-repeat")!;
    const completion = document.querySelector<HTMLSelectElement>("#add-sched-repeat-completion")!;
    const change = (field: HTMLSelectElement, value: string) => {
      field.value = value;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    };
    change(select, "weekdays");
    expect(completion.value).toBe("+");
    expect(completion.options[2].disabled).toBe(true);
    select.parentElement!.querySelector<HTMLButtonElement>('button[aria-label="Thursday"]')!.click();
    change(completion, "++");
    await flush();
    expect(source()).toContain("SCHEDULED: <2026-04-20 Mon 10:00>\n:PROPERTIES:\n:RRULE: FREQ=WEEKLY;BYDAY=MO,TH\n:RRULE-MODE: skip\n:END:\nBody");
    document.querySelector<HTMLElement>(".add-panel")!.click();
    await flush();
    open();
    expect(select.value).toBe("weekdays");
    expect(completion.value).toBe("++");
    const [skip, stop] = document.querySelectorAll<HTMLInputElement>(".occurrence-toggle-checkbox");
    skip.click();
    await flush();
    expect(source()).toContain(":EXCEPTION-2026-04-20: cancelled");
    skip.click();
    await flush();
    expect(source()).not.toContain(":EXCEPTION-");
    stop.click();
    await flush();
    expect(source()).toContain(":SERIES-UNTIL: 2026-04-21");
    stop.click();
    change(select, "+1w");
    await flush();
    expect(source()).toBe("* TODO Plants\nSCHEDULED: <2026-04-20 Mon 10:00 ++1w>\nBody");
  });

  it("captures the last Friday with its time range from monthly weekday choices", async () => {
    localStorage.setItem("mediant-org-source", "* Events");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".date-label")!.click();
    document.querySelector<HTMLInputElement>("#add-title")!.value = "Review";
    document.querySelector<HTMLInputElement>("#add-when")!.value = "29/01/2027 15:00-16:00";
    const select = document.querySelector<HTMLSelectElement>("#add-repeat")!;
    select.value = "position";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const [, ordinal, day] = document.querySelectorAll<HTMLSelectElement>(".repeat-pattern select");
    expect(day.value).toBe("5");
    ordinal.value = "-1";
    ordinal.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector<HTMLElement>(".add-panel")!.click();
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain(
      "* Review\n:PROPERTIES:\n:RRULE: FREQ=MONTHLY;BYDAY=-1FR\n:END:\n<2027-01-29 Fri 15:00-16:00>");
  });

  it("shows years only for yearly events and edits the drawer without advancing the date", async () => {
    vi.setSystemTime(new Date(2027, 2, 29, 8));
    localStorage.setItem("mediant-locale", "nb");
    const original = "* Events\n** Mormor har bursdag 🎂 :bursdag:\n<1935-03-29 to. +1y>";
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const field = (id: string) => document.querySelector<HTMLInputElement>("#" + id)!;
    const title = () => document.querySelector<HTMLElement>(".item-title-text")!;
    expect(title().textContent).toBe("Mormor har bursdag 🎂");
    const morning = { category: "all-day", due: new Date(2027, 2, 29, 9).getTime(), id: expect.any(String), startTime: null };
    expect(notificationMocks.scheduleNotifications).toHaveBeenLastCalledWith([
      { ...morning, title: "Mormor har bursdag 🎂" },
    ]);
    title().click();
    expect(field("add-when").value).toBe("29/03/1935");
    const years = field("add-show-years");
    expect(years.parentElement!.style.display).toBe("");
    years.click();
    await flush();
    expect(title().textContent).toBe("Mormor har bursdag 🎂 (92 år)");
    expect(localStorage.getItem("mediant-org-source")).toBe(original.replace("<1935", ":PROPERTIES:\n:SHOW-YEARS: t\n:END:\n<1935"));
    expect(notificationMocks.scheduleNotifications).toHaveBeenLastCalledWith([
      { title: "Mormor har bursdag 🎂 (92 år)", ...morning },
    ]);
    years.click();
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(original);
    field("add-repeat").value = "+1m";
    field("add-repeat").dispatchEvent(new Event("change", { bubbles: true }));
    expect(years.parentElement!.style.display).toBe("none");
  });

  it("captures a yearly event with one title and an opt-in property", async () => {
    localStorage.setItem("mediant-org-source", "* Events");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".date-label")!.click();
    const field = (id: string) => document.querySelector<HTMLInputElement>("#" + id)!;
    const years = field("add-show-years");
    expect(years.parentElement!.style.display).toBe("none");
    field("add-title").value = "Birthday";
    field("add-when").value = "20/04/2000";
    field("add-repeat").value = "+1y";
    field("add-repeat").dispatchEvent(new Event("change", { bubbles: true }));
    years.click();
    document.querySelector<HTMLElement>(".add-panel")!.click();
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* Birthday\n:PROPERTIES:\n:SHOW-YEARS: t\n:END:\n<2000-04-20 Thu +1y>");
    expect(document.querySelector(".item-title-text")?.textContent).toBe("Birthday (26 years)");
  });

  it("deletes a dated parent independently of its timestamp and promotes all descendants", async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 10));
    localStorage.setItem("mediant-locale", "nb");
    const original = `* TODO Send inn skjemaet. :work:
DEADLINE: <2027-01-15 fr.>
:PROPERTIES:
:ID: parent
:END:
Bare forelderens tekst.
** TODO Lær en barokksang.
DEADLINE: <2027-01-03 sø.>
*** TODO Finn en innspilling.
** TODO Velg romantisk repertoar.
* TODO Kjøp vinterdyne.`;
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const open = (title: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(".deadline-item .item-title"))
        .find(el => el.textContent?.includes(title))!.click();
    open("Send inn skjemaet");
    const remove = document.querySelector<HTMLButtonElement>(".add-delete-btn")!;
    expect(remove.textContent).toBe("Slett");
    remove.click();
    expect(localStorage.getItem("mediant-org-source")).toBe(original);
    remove.click();
    const promoted = `* TODO Lær en barokksang.
DEADLINE: <2027-01-03 sø.>
** TODO Finn en innspilling.
* TODO Velg romantisk repertoar.
* TODO Kjøp vinterdyne.`;
    expect(localStorage.getItem("mediant-org-source")).toBe(promoted);

    open("Lær en barokksang");
    expect(remove.textContent).toBe("Slett");
    const deadline = document.querySelector<HTMLInputElement>("#add-dead")!;
    deadline.value = "";
    deadline.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(promoted.replace("DEADLINE: <2027-01-03 sø.>\n", ""));
  });

  it("edits equal title dates independently alongside a deadline and scheduled date", async () => {
    const date = "<2026-04-20 Mon 9:00 +1w -2d>";
    const source = `* TODO Ring  (${date})   tannlegen ${date} :work:\r\nSCHEDULED: <2026-04-21> DEADLINE: <2026-04-22>\r\n`;
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".deadline-item .item-title")!.click();
    const field = (id: string) => document.querySelector<HTMLInputElement>("#" + id)!;
    const edit = async (id: string, value: string) => {
      field(id).value = value;
      field(id).dispatchEvent(new Event("input", { bubbles: true }));
      await flush();
    };
    expect(field("add-title").value).toBe("Ring tannlegen");
    expect(field("add-dead").value).toBe("22/04/2026");
    expect(field("add-sched").value).toBe("21/04/2026");
    expect(field("add-when").value).toBe("20/04/2026 09:00");
    expect(field("edit-when-2").value).toBe("20/04/2026 09:00");
    expect(document.querySelector("#edit-timestamp")).toBeNull();
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
    await edit("add-title", "Kontakt tannlegen");
    await edit("edit-when-2", "20/04/2026 12:30");
    await edit("add-when", "20/04/2026 10:15");
    await edit("add-title", "Kontakt legen");
    expect(localStorage.getItem("mediant-org-source")).toBe(source.replace("Ring", "Kontakt")
      .replace("tannlegen", "legen").replace("9:00", "10:15").replace("9:00", "12:30"));
  });

  it("clears planning fields independently and keeps the undated task", async () => {
    const task = "* TODO Send form";
    const scheduled = "SCHEDULED: <2026-04-20 Mon>";
    localStorage.setItem("mediant-org-source", task + "\n" + scheduled + " DEADLINE: <2026-04-22 Wed>\n");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".deadline-item .item-title")!.click();
    const clear = async (selector: string) => {
      const input = document.querySelector<HTMLInputElement>(selector)!;
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await flush();
    };
    await clear("#add-dead");
    expect(localStorage.getItem("mediant-org-source")).toBe(task + "\n" + scheduled + "\n");
    await clear("#add-sched");
    expect(localStorage.getItem("mediant-org-source")).toBe(task + "\n");
    expect(document.querySelector(".add-delete-btn")?.textContent).toBe("Delete");
  });

  it("clears an embedded event date without deleting the surrounding text", async () => {
    localStorage.setItem("mediant-org-source", "* Concert\nMeet <2026-04-20 Mon> outside.\n");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    document.querySelector<HTMLElement>(".item-title")!.click();
    const when = document.querySelector<HTMLInputElement>("#add-when")!;
    when.value = "";
    when.dispatchEvent(new Event("input", { bubbles: true }));
    expect(localStorage.getItem("mediant-org-source")).toBe("* Concert\nMeet  outside.\n");
  });

  it("warns about unclosed drawers and opaque blocks even when headings are hidden", async () => {
    localStorage.setItem("mediant-org-source", "* One\n:PROPERTIES:\n* Two\n#+begin_src js\n* TODO Hidden");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLButtonElement>(".input-load-btn")!.click();
    const warning = document.querySelector(".source-warning")!;
    expect(warning.textContent).toContain("2 · :PROPERTIES:");
    expect(warning.textContent).toContain("4 · #+begin_src js");
    expect(document.querySelector("#agenda")!.textContent).not.toContain("Hidden");
  });

  it("excludes DONE and CANCELLED tasks from reminders while keeping open scheduled tasks", async () => {
    localStorage.setItem("mediant-org-source", [
      "* CANCELLED Meeting",
      "SCHEDULED: <2026-04-20 Mon 12:00>",
      "* DONE Filed",
      "SCHEDULED: <2026-04-20 Mon 13:00>",
      "* TODO Review",
      "SCHEDULED: <2026-04-20 Mon 14:00>",
      "* TODO Other :work:",
    ].join("\n"));

    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLButtonElement>(".input-load-btn")!.click();
    await waitFor(() => document.querySelector(".days-card") !== null);

    expect(notificationMocks.scheduleNotifications).toHaveBeenLastCalledWith([
      { title: "Review", category: "scheduled", due: new Date(2026, 3, 20, 13).getTime(), id: expect.any(String), startTime: "14:00" },
    ]);
    notificationMocks.scheduleNotifications.mockClear();
    document.querySelector<HTMLElement>(".tag[data-tag='work']")!.click();
    document.querySelector<HTMLElement>("[data-action='next']")!.click();
    expect(notificationMocks.scheduleNotifications).not.toHaveBeenCalled();
  });

  it("loads static mode, toggles DONE, edits the series, and saves a recurring occurrence exception", async () => {
    const originalAddEventListener = document.addEventListener.bind(document);
    let keydownHandler: ((e: KeyboardEvent) => void) | null = null;
    document.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean) => {
      if (type === "keydown" && typeof listener === "function") {
        keydownHandler = listener as (e: KeyboardEvent) => void;
      }
      return originalAddEventListener(type, listener, options);
    }) as typeof document.addEventListener;

    localStorage.setItem(
      "mediant-org-source",
      [
        "** TODO Inbox",
        "SCHEDULED: <2026-04-20 Mon>",
        "",
        "** TODO Rent",
        "DEADLINE: <2026-04-22 Wed +1w>",
        "",
        "** TODO [#B] Focus block :work:",
        "SCHEDULED: <2026-04-20 Mon 11:00>",
        "",
        "** TODO Yoga :work:health:",
        "SCHEDULED: <2026-04-21 Tue 17:00 .+1w>",
        "#+begin_src description",
        "  Body line.",
        "#+end_src",
        "- [X] Mat",
        "- [ ] Water",
        "",
      ].join("\n"),
    );

    await import("../main.ts");
    await flush();
    document.addEventListener = originalAddEventListener;

    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    const loadButton = document.querySelector<HTMLButtonElement>(".input-load-btn");
    expect(loadButton).not.toBeNull();
    loadButton!.click();
    await waitFor(() => document.querySelector(".days-card") !== null);

    expect(document.querySelectorAll(".day-block")).toHaveLength(7);
    expect(document.querySelector(".scheduled-item .tag[data-tag='work']")).not.toBeNull();
    const settingsMenu = document.querySelector<HTMLDetailsElement>(".agenda-settings-menu");
    expect(settingsMenu).not.toBeNull();
    settingsMenu!.open = true;
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(settingsMenu!.open).toBe(false);

    const hideTagsBtn = document.querySelector<HTMLButtonElement>(".hide-tags-toggle");
    expect(hideTagsBtn).not.toBeNull();
    hideTagsBtn!.click();
    await flush();
    expect(localStorage.getItem("mediant-hide-tags")).toBe("true");
    expect(document.querySelector(".hide-tags-toggle")?.classList.contains("is-on")).toBe(true);
    expect(document.querySelector(".scheduled-item .tag[data-tag='work']")).toBeNull();
    document.querySelector<HTMLButtonElement>(".hide-tags-toggle")!.click();
    await flush();
    expect(localStorage.getItem("mediant-hide-tags")).toBe("false");
    expect(document.querySelector(".scheduled-item .tag[data-tag='work']")).not.toBeNull();

    keydownHandler!(makeKeydownEvent("g", document.body));
    expect(document.querySelector(".time-grid-line")).not.toBeNull();
    expect(document.querySelector(".time-grid-toggle")?.getAttribute("aria-pressed")).toBe("true");
    keydownHandler!(makeKeydownEvent("g", document.querySelector("#add-title")!));
    expect(localStorage.getItem("mediant-show-time-grid")).toBe("true");
    keydownHandler!(makeKeydownEvent("g", document.body));
    expect(document.querySelector(".time-grid-line")).toBeNull();

    const hideEmptyDaysBtn = document.querySelector<HTMLButtonElement>(".hide-empty-days-toggle");
    expect(hideEmptyDaysBtn).not.toBeNull();
    hideEmptyDaysBtn!.click();
    await flush();
    expect(localStorage.getItem("mediant-hide-empty-days")).toBe("true");
    expect(document.querySelector(".hide-empty-days-toggle")?.classList.contains("is-on")).toBe(true);
    expect(document.querySelectorAll(".day-block").length).toBeLessThan(7);
    expect(document.querySelector(".day-empty")).toBeNull();
    keydownHandler!(makeKeydownEvent("h", document.body));
    await flush();
    expect(localStorage.getItem("mediant-hide-empty-days")).toBe("false");
    expect(document.querySelector(".hide-empty-days-toggle")?.classList.contains("is-on")).toBe(false);
    expect(document.querySelectorAll(".day-block")).toHaveLength(7);

    expect(document.querySelector(".temporal-gravity-section .item-time[data-action='toggle-done']")).not.toBeNull();

    keydownHandler!(makeKeydownEvent("q", document.body));
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);
    const quickInput = document.querySelector<HTMLInputElement>("#add-title");
    expect(quickInput).not.toBeNull();
    expect(quickInput?.placeholder).toBe("What’s on your mind?");
    expect(document.activeElement).toBe(quickInput);

    quickInput!.value = "TODO: Water plants";
    quickInput!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await flush();
    expect(quickInput!.value).toBe("");
    expect(document.activeElement).toBe(quickInput);
    expect(localStorage.getItem("mediant-inbox.org") ?? "").toContain(
      "* TODO Water plants\n",
    );
    expect(Array.from(document.querySelectorAll<HTMLElement>(".undated-item .item-title")).some(
      el => el.textContent?.includes("Water plants"),
    )).toBe(true);

    quickInput!.value = "TODO: Second task";
    quickInput!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await flush();
    expect(localStorage.getItem("mediant-inbox.org") ?? "").toContain(
      "* TODO Water plants\n" +
      "* TODO Second task\n",
    );
    document.querySelector<HTMLElement>(".add-panel")!.click();
    await flush();
    expect(document.querySelector(".add-panel.is-open")).toBeNull();

    keydownHandler!(makeKeydownEvent("q", document.body));
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flush();
    expect(document.querySelector(".add-panel.is-open")).toBeNull();

    const workTag = document.querySelector<HTMLElement>(".tag[data-tag='work']");
    expect(workTag).not.toBeNull();
    workTag!.click();
    await flush();
    expect(document.querySelector(".active-tag-filters")).toBeNull();
    expect(document.querySelector(".tag[data-tag='work']")?.classList.contains("is-selected")).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Inbox"))).toBe(false);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Yoga"))).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Focus block"))).toBe(true);

    const healthTag = Array.from(document.querySelectorAll<HTMLElement>(".tag[data-tag='health']"))
      .find(el => el.closest(".timed-item, .scheduled-item, .allday-item, .deadline-item, .overdue-item, .undated-item")) ?? null;
    expect(healthTag).not.toBeNull();
    healthTag!.click();
    await flush();
    expect(document.querySelector(".active-tag-filters")).toBeNull();
    expect(document.querySelector(".tag[data-tag='health']")?.classList.contains("is-selected")).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Yoga"))).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Focus block"))).toBe(false);

    keydownHandler!(makeKeydownEvent("x", document.body));
    await flush();
    expect(document.querySelector(".active-tag-filters")).toBeNull();
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Inbox"))).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Focus block"))).toBe(true);

    const focusPriority = Array.from(document.querySelectorAll<HTMLElement>(".item-priority[data-priority='B']"))
      .find(el => el.closest(".timed-item, .scheduled-item, .allday-item, .deadline-item, .overdue-item, .undated-item")) ?? null;
    expect(focusPriority?.textContent).toBe("!!");
    focusPriority!.click();
    await flush();
    expect(document.querySelector(".active-tag-filters")).toBeNull();
    expect(document.querySelector(".item-priority[data-priority='B']")?.classList.contains("is-selected")).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Focus block"))).toBe(true);
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Yoga"))).toBe(false);

    const priority = () => document.querySelector<HTMLSelectElement>(".agenda-filter-menu #agenda-priority")!;
    expect(priority().value).toBe("B");
    expect(document.querySelector<HTMLElement>(".filter-toggle.is-active")?.title).toContain("Priority B");
    const selectPriority = (value: string) => {
      const field = priority();
      field.value = value;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    };
    selectPriority("");
    expect(document.querySelector(".item-priority.is-selected")).toBeNull();
    expect(document.querySelector(".agenda-filter-menu[open]")).toBeTruthy();
    expect(document.activeElement).toBe(priority());
    selectPriority("B");
    expect(document.querySelector(".item-priority.is-selected")?.textContent).toBe("!!");
    expect(document.querySelector(".days-card")?.textContent).not.toContain("Yoga");

    const workTagAfterClear = document.querySelector<HTMLElement>(".tag[data-tag='work']");
    expect(workTagAfterClear).not.toBeNull();
    workTagAfterClear!.click();
    await flush();
    expect(document.querySelector(".active-tag-filters")).toBeNull();
    expect(document.querySelector(".tag[data-tag='work']")?.classList.contains("is-selected")).toBe(true);

    keydownHandler!(makeKeydownEvent("x", document.body));
    await flush();
    expect(Array.from(document.querySelectorAll<HTMLElement>(".item-title")).some(el => el.textContent?.includes("Inbox"))).toBe(true);

    expect(priority().value).toBe("");
    const inboxTitle = Array.from(document.querySelectorAll<HTMLElement>(".item-title"))
      .find(el => el.textContent?.includes("Inbox"));
    const toggle = inboxTitle?.closest("div")?.querySelector<HTMLElement>(".item-state.is-toggleable");
    expect(toggle?.textContent).toBe("scheduled");
    expect(toggle?.dataset.state).toBe("TODO");
    toggle!.click();
    await flush();
    const toggledSource = localStorage.getItem("mediant-org-source") ?? "";
    expect(toggledSource).toContain("** DONE Inbox");
    expect(toggledSource).toContain("** TODO Yoga");

    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20–26 Apr");
    expect(keydownHandler).not.toBeNull();

    keydownHandler!(makeKeydownEvent("n", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("27 Apr – 3 May");

    keydownHandler!(makeKeydownEvent("p", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20–26 Apr");

    keydownHandler!(makeKeydownEvent("n", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("27 Apr – 3 May");

    keydownHandler!(makeKeydownEvent("t", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20–26 Apr");

    keydownHandler!(makeKeydownEvent("m", document.body));
    await flush();
    expect(localStorage.getItem("mediant-month-ahead")).toBe("true");
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20 Apr – 19 May");
    expect(document.querySelectorAll(".day-block")).toHaveLength(30);

    keydownHandler!(makeKeydownEvent("n", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20 May – 18 Jun");

    keydownHandler!(makeKeydownEvent("m", document.body));
    await flush();
    expect(localStorage.getItem("mediant-month-ahead")).toBe("false");
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20–26 May");

    keydownHandler!(makeKeydownEvent("t", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20–26 Apr");

    keydownHandler!(makeKeydownEvent("a", document.body));
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);
    expect(document.querySelector(".add-panel .te-header")).toBeNull();
    const emptyTitle = document.querySelector<HTMLInputElement>("#add-title")!;
    expect(emptyTitle.value).toBe("");
    expect(emptyTitle.placeholder).toBe("What’s on your mind?");
    expect(document.querySelector(".inbox-file")?.textContent).toBe("Save");
    const location = document.querySelector<HTMLElement>(".inbox-destination")!;
    expect(location.style.display).toBe("none");
    const more = document.querySelector<HTMLDetailsElement>(".more-options")!;
    expect(more.open).toBe(false);
    const buttons = document.querySelectorAll<HTMLButtonElement>(".add-section-details .detail-buttons > button");
    expect(Array.from(buttons, b => b.textContent)).toEqual(["+ Project", "+ Tags", "+ Status"]);
    buttons[1].click();
    expect(document.activeElement).toBe(document.querySelector(".add-section-details #add-tags"));
    expect(document.querySelector<HTMLElement>(".add-section-metadata")!.style.display).toBe("none");
    expect(Array.from(more.querySelectorAll(":scope > .field-summon-row button:not([hidden])"), b => b.textContent)).toEqual([
      "+ Description", "+ Priority", "+ Checklist", "+ Location",
    ]);
    more.open = true;
    more.querySelector<HTMLButtonElement>(".summon-location")!.click();
    expect(location.style.display).toBe("");
    document.querySelector<HTMLButtonElement>(".summon-status")!.click();
    expect(document.activeElement).toBe(document.querySelector("#add-task-state"));
    expect(document.querySelector('label[for="add-task-state"]')?.textContent).toBe("Status");
    const fields = document.querySelectorAll(".add-section-details :is(#add-tags, #add-task-state)");
    expect(Array.from(fields, field => field.id)).toEqual(["add-tags", "add-task-state"]);
    expect(document.querySelector(".edit-checkboxes h2")).toBeNull();
    more.querySelector<HTMLButtonElement>(".summon-checklist")!.click();
    more.open = false;
    expect(more.contains(document.querySelector(".edit-checkbox-text"))).toBe(false);
    expect(document.querySelector(".edit-checkboxes h2")?.textContent).toBe("Checklist");
    expect(document.activeElement).toBe(document.querySelector(".edit-checkbox-text"));
    expect(document.querySelector("input[name='add-type']")).toBeNull();
    expect(document.querySelector<HTMLElement>(".priority-stepper-field")?.classList.contains("is-empty")).toBe(true);
    expect(document.querySelector<HTMLButtonElement>(".priority-stepper-dec")?.disabled).toBe(true);
    const priorityInc = document.querySelector<HTMLButtonElement>(".priority-stepper-inc");
    priorityInc!.click();
    expect(document.querySelector<HTMLElement>(".priority-stepper-field")?.classList.contains("is-empty")).toBe(false);
    expect(document.querySelector<HTMLElement>(".priority-stepper-value")?.textContent).toBe("!");
    priorityInc!.click();
    expect(document.querySelector<HTMLElement>(".priority-stepper-value")?.textContent).toBe("!!");
    priorityInc!.click();
    expect(document.querySelector<HTMLElement>(".priority-stepper-value")?.textContent).toBe("!!!");
    expect(priorityInc?.disabled).toBe(true);
    const priorityDec = document.querySelector<HTMLButtonElement>(".priority-stepper-dec");
    priorityDec!.click();
    expect(document.querySelector<HTMLElement>(".priority-stepper-value")?.textContent).toBe("!!");
    expect((document.querySelector<HTMLInputElement>("#add-when")?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("none");
    expect((document.querySelector<HTMLInputElement>("#add-sched")?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("none");
    expect((document.querySelector<HTMLElement>(".edit-checkboxes") as HTMLElement | null)?.style.display).toBe("");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flush();

    const wednesdayHeader = Array.from(document.querySelectorAll<HTMLElement>(".date-label"))
      .find(label => label.dataset.date === "2026-04-22") ?? null;
    expect(wednesdayHeader).not.toBeNull();
    wednesdayHeader!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);
    expect(document.querySelector(".add-panel .te-header")).toBeNull();
    expect(document.querySelector("input[name='add-type']")).toBeNull();
    const whenInput = document.querySelector<HTMLInputElement>("#add-when");
    expect(document.activeElement).toBe(document.querySelector("#add-title"));
    expect(document.querySelector<HTMLSelectElement>("#add-task-state")?.value).toBe("");
    expect(whenInput?.value).toBe("22/04/2026");
    expect(whenInput?.closest(".add-field")?.querySelector<HTMLElement>(".datetime-preview")?.textContent).toBe("Wed 22 Apr 2026");
    whenInput!.value = "søn";
    whenInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(whenInput?.closest(".add-field")?.querySelector<HTMLElement>(".datetime-preview")?.textContent).toBe("Sun 26 Apr 2026");
    whenInput!.value = "man";
    whenInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(whenInput?.closest(".add-field")?.querySelector<HTMLElement>(".datetime-preview")?.textContent).toBe("Mon 27 Apr 2026");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flush();

    keydownHandler!(makeKeydownEvent("n", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("27 Apr – 3 May");

    keydownHandler!(makeKeydownEvent("t", document.body));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20–26 Apr");

    const deadlineTitle = document.querySelector<HTMLElement>(".temporal-gravity-section .item-title[data-base-date='2026-04-22']");
    expect(deadlineTitle).not.toBeNull();
    deadlineTitle!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);
    expect(document.querySelector(".add-panel")?.classList.contains("has-occurrence")).toBe(true);
    expect(document.querySelector<HTMLElement>(".occurrence-meta")?.textContent).toContain("Wed 22 Apr 2026");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flush();

    const title = document.querySelector<HTMLElement>(".item-title[data-base-date='2026-04-21']");
    expect(title).not.toBeNull();
    title!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);

    const titleInput = document.querySelector<HTMLInputElement>("#add-title");
    const tagInput = document.querySelector<HTMLInputElement>("#add-tags");
    const schedInput = document.querySelector<HTMLInputElement>("#add-sched");
    const schedField = document.querySelector<HTMLInputElement>("#add-sched")?.closest(".add-field");
    const schedPreview = schedField?.querySelector<HTMLElement>(".datetime-preview");
    const schedRepeatSelect = document.querySelector<HTMLSelectElement>("#add-sched-repeat");
    const deadRepeatSelect = document.querySelector<HTMLSelectElement>("#add-dead-repeat");
    const deadInput = document.querySelector<HTMLInputElement>("#add-dead");
    const checkboxSection = document.querySelector<HTMLElement>(".edit-checkboxes");
    expect(document.querySelector(".add-panel .te-header")).toBeNull();
    expect(titleInput?.value).toBe("Yoga");
    expect(document.querySelector<HTMLDetailsElement>(".more-options")?.open).toBe(false);
    expect(checkboxSection?.closest("details")).toBeNull();
    expect(document.querySelector("input[name='add-type']")).toBeNull();
    expect(tagInput?.closest(".add-section-details")).toBeTruthy();
    expect(schedInput?.value).toBe("21/04/2026 17:00");
    expect(schedPreview?.textContent).toBe("Tue 21 Apr 2026, 17:00");
    expect(document.querySelector(".add-panel")?.classList.contains("is-editing")).toBe(true);
    const schedCompletion = document.querySelector<HTMLSelectElement>("#add-sched-repeat-completion")!;
    const deadCompletion = document.querySelector<HTMLSelectElement>("#add-dead-repeat-completion")!;
    expect(schedRepeatSelect?.value).toBe("+1w");
    expect(schedCompletion.value).toBe(".+");
    expect(Array.from(schedRepeatSelect!.options, o => o.value)).toEqual(["", "+1d", "+1w", "+2w", "+1m", "+1y", "weekdays", "position", "dates", "custom"]);
    expect(deadCompletion.parentElement!.style.display).toBe("none");
    expect(deadRepeatSelect?.value).toBe("");
    expect((schedRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("");
    expect((deadRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("none");
    expect(checkboxSection?.style.display).toBe("");

    const removeButtons = document.querySelectorAll<HTMLButtonElement>(".edit-checkbox-remove");
    expect(removeButtons).toHaveLength(2);
    removeButtons[0].click();
    await flush();
    const sourceAfterChecklistRemoval = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceAfterChecklistRemoval).not.toContain("- [X] Mat");
    expect(sourceAfterChecklistRemoval).toContain("- [ ] Water");
    expect(sourceAfterChecklistRemoval).toContain("Body line.");

    tagInput!.focus();
    tagInput!.value = "wo";
    tagInput!.dispatchEvent(new Event("input", { bubbles: true }));
    tagInput!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    tagInput!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await flush();

    const selectedPills = Array.from(document.querySelectorAll<HTMLElement>(".tag-picker-pill"));
    const selectedTags = selectedPills.flatMap(pill =>
      Array.from(pill.querySelectorAll<HTMLElement>("span")).map(el => el.textContent).filter((text): text is string => Boolean(text)),
    );
    const workPill = selectedPills.find(pill => pill.textContent?.includes("#work")) ?? null;
    expect(workPill?.style.background).toBe("");
    expect(selectedTags).toContain("#work");

    titleInput!.value = "Yoga deluxe";
    schedInput!.value = "2";
    schedInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(schedPreview?.textContent).toBe("Sat 2 May 2026");

    deadInput!.value = "5";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Tue 5 May 2026");
    expect(deadRepeatSelect?.closest(".add-field")).not.toBeNull();
    expect((deadRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("none");

    deadInput!.value = "5/3";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Fri 5 Mar 2027");

    deadInput!.value = "5/3/28";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Sun 5 Mar 2028");

    deadInput!.value = "8 jun";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Mon 8 Jun 2026");

    deadInput!.value = "8 jun 27";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Tue 8 Jun 2027");

    // Norwegian month abbreviations (dots stripped by normalizer)
    deadInput!.value = "15 mars 27";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Mon 15 Mar 2027");

    deadInput!.value = "1 des.";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Tue 1 Dec 2026");

    // Italian month abbreviations (gen = January)
    deadInput!.value = "10 gen 27";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Sun 10 Jan 2027");

    deadInput!.value = "20 giu";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Sat 20 Jun 2026");

    // German month abbreviations (Mär diacritic stripped to mar)
    deadInput!.value = "20 Mär 27";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Sat 20 Mar 2027");

    deadInput!.value = "3 Dez";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector<HTMLElement>("#add-dead")?.closest(".add-field")?.querySelector(".datetime-preview")?.textContent)
      .toBe("Thu 3 Dec 2026");

    schedInput!.value = "21/";
    schedInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(schedPreview?.textContent).toBe("");
    expect(schedPreview?.classList.contains("is-visible")).toBe(false);
    expect((schedRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("");

    schedInput!.value = "+341374344";
    schedInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(schedPreview?.textContent).toBe("");
    expect(schedPreview?.classList.contains("is-visible")).toBe(false);

    schedInput!.value = "21/04/2026 18:30";
    schedInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(schedPreview?.textContent).toBe("Tue 21 Apr 2026, 18:30");
    expect(schedPreview?.classList.contains("is-visible")).toBe(true);
    expect((schedRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("");

    schedInput!.value = "22/04/2026 19:15";
    schedInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(schedInput!.value).toBe("22/04/2026 19:15");
    expect(schedPreview?.textContent).toBe("Wed 22 Apr 2026, 19:15");
    schedRepeatSelect!.value = "+1w";
    schedRepeatSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    schedCompletion.value = "++";
    schedCompletion.dispatchEvent(new Event("change", { bubbles: true }));
    expect(checkboxSection?.style.display).toBe("");
    schedRepeatSelect!.value = "";
    schedRepeatSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    expect(checkboxSection?.style.display).toBe("");
    schedRepeatSelect!.value = "+1w";
    schedRepeatSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    schedCompletion.value = "++";
    schedCompletion.dispatchEvent(new Event("change", { bubbles: true }));
    deadInput!.value = "23/04/2026 08:00";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect((deadRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("none");
    deadRepeatSelect!.value = "+1m";
    deadRepeatSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    deadCompletion.value = ".+";
    deadCompletion.dispatchEvent(new Event("change", { bubbles: true }));
    deadInput!.value = "";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect((deadRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("none");
    deadInput!.value = "23/04/2026 08:00";
    deadInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect((deadRepeatSelect?.closest(".add-field") as HTMLElement | null)?.style.display).toBe("");
    deadRepeatSelect!.value = "+1m";
    deadRepeatSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    deadCompletion.value = ".+";
    deadCompletion.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    const editedSource = localStorage.getItem("mediant-org-source") ?? "";
    expect(editedSource).toContain("** TODO Yoga deluxe");
    expect(editedSource).toContain(":work:");
    expect(editedSource).toContain("DEADLINE: <2026-04-23 Thu 08:00 .+1m> SCHEDULED: <2026-04-22 Wed 19:15 ++1w>");
    expect(editedSource).toContain("Body line.");

    const updatedTitle = Array.from(document.querySelectorAll<HTMLElement>(".item-title[data-base-date='2026-04-22']"))
      .find(el => el.textContent?.includes("Yoga deluxe")) ?? null;
    expect(updatedTitle).not.toBeNull();
    updatedTitle!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);

    const invalidSchedInput = document.querySelector<HTMLInputElement>("#add-sched");
    const invalidSchedField = document.querySelector<HTMLInputElement>("#add-sched")?.closest(".add-field");
    const invalidSchedPreview = invalidSchedField?.querySelector<HTMLElement>(".datetime-preview");
    const invalidTitleInput = document.querySelector<HTMLInputElement>("#add-title");
    const sourceBeforeInvalidSave = localStorage.getItem("mediant-org-source") ?? "";
    expect(invalidSchedInput).not.toBeNull();
    expect(invalidSchedPreview).not.toBeNull();
    expect(invalidTitleInput).not.toBeNull();

    invalidTitleInput!.value = "Yoga should not save";
    invalidSchedInput!.value = "31/0";
    invalidSchedInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(invalidSchedPreview?.textContent).toBe("");
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    expect(document.querySelector(".add-panel.is-open")).toBeNull();
    document.querySelector<HTMLButtonElement>(".draft-open")!.click();
    expect(invalidTitleInput!.value).toBe("Yoga should not save");
    expect(invalidSchedInput!.value).toBe("31/0");
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    document.querySelector<HTMLButtonElement>(".draft-discard")!.click();
    expect(localStorage.getItem("mediant-org-source")).toBe(sourceBeforeInvalidSave);
    updatedTitle!.click();

    const occurrenceToggles = document.querySelectorAll<HTMLInputElement>(".occurrence-toggle-checkbox");
    const skipCheckbox = occurrenceToggles[0];
    const endSeriesCheckbox = occurrenceToggles[1];
    const occurrenceLabels = Array.from(document.querySelectorAll<HTMLElement>(".occurrence-toggle-label"))
      .map(label => label.textContent);
    const occurrenceInput = document.querySelector<HTMLInputElement>(".occurrence-input");
    const occurrencePreview = document.querySelector<HTMLElement>(".occurrence-preview");
    const occurrenceNote = document.querySelector<HTMLTextAreaElement>(".occurrence-note");
    const occurrenceButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".occurrence-btn"));
    const clearOverrideButton = occurrenceButtons.find(button => button.textContent === "Undo move");
    expect(skipCheckbox).not.toBeUndefined();
    expect(endSeriesCheckbox).not.toBeNull();
    expect(occurrenceInput).not.toBeNull();
    expect(occurrencePreview).not.toBeNull();
    expect(occurrenceNote).not.toBeNull();
    expect(clearOverrideButton).not.toBeUndefined();
    expect(occurrenceLabels).toContain("Stop repeating after this occurrence");
    expect(endSeriesCheckbox?.checked).toBe(false);

    occurrenceNote!.focus();
    occurrenceNote!.value = "Bring";
    occurrenceNote!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    occurrenceNote!.value += " ";
    occurrenceNote!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(occurrenceNote!.value).toBe("Bring ");
    occurrenceNote!.value += "water";
    occurrenceNote!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();

    const series = ":M1-SCHEDULED_2026-04-22_1915___++1W-";
    let sourceWithNote = localStorage.getItem("mediant-org-source") ?? "";
    expect(occurrenceNote!.value).toBe("Bring water");
    expect(sourceWithNote).toContain(series + "EXCEPTION-NOTE-2026-04-22: Bring water");

    occurrenceNote!.value = "";
    occurrenceNote!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    sourceWithNote = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithNote).not.toContain(series + "EXCEPTION-NOTE-2026-04-22:");

    const sourceBeforeInvalidOverride = localStorage.getItem("mediant-org-source") ?? "";
    occurrenceInput!.value = "+45m";
    occurrenceInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(occurrencePreview?.textContent).toBe("");
    await flush();

    expect(localStorage.getItem("mediant-org-source") ?? "").toBe(sourceBeforeInvalidOverride);

    occurrenceInput!.value = "29/04/2026 18:00";
    occurrenceInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(occurrencePreview?.textContent).toBe("Wed 29 Apr 2026, 18:00");
    await flush();

    expect(clearOverrideButton!.textContent).toBe("Undo move");
    let sourceWithMove = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithMove).toContain(series + "EXCEPTION-2026-04-22: reschedule 2026-04-29 18:00");

    clearOverrideButton!.click();
    await flush();

    sourceWithMove = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithMove).not.toContain(series + "EXCEPTION-2026-04-22: reschedule 2026-04-29 18:00");

    occurrenceInput!.value = "8 jun 18:00";
    occurrenceInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(occurrencePreview?.textContent).toBe("Mon 8 Jun 2026, 18:00");
    await flush();

    sourceWithMove = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithMove).toContain(series + "EXCEPTION-2026-04-22: reschedule 2026-06-08 18:00");

    clearOverrideButton!.click();
    await flush();

    occurrenceInput!.value = "18:30-21:15";
    occurrenceInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(occurrencePreview?.textContent).toBe("Wed 22 Apr 2026, 18:30-21:15");
    await flush();

    const sourceWithSameDayTimeRange = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithSameDayTimeRange).toContain(series + "EXCEPTION-2026-04-22: reschedule 2026-04-22 18:30-21:15");
    expect(document.querySelector<HTMLElement>(".occurrence-state")?.textContent).toBe("Moved to 18:30–21:15");

    clearOverrideButton!.click();
    await flush();

    endSeriesCheckbox!.checked = true;
    endSeriesCheckbox!.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    let sourceWithSeriesEnd = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithSeriesEnd).toContain(series + "SERIES-UNTIL: 2026-04-29");

    endSeriesCheckbox!.checked = false;
    endSeriesCheckbox!.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    sourceWithSeriesEnd = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithSeriesEnd).not.toContain(series + "SERIES-UNTIL:");

    expect(skipCheckbox.checked).toBe(false);
    skipCheckbox.checked = true;
    skipCheckbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    expect(clearOverrideButton!.textContent).toBe("Undo cancellation");
    let sourceWithSkip = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithSkip).toContain(series + "EXCEPTION-2026-04-22: cancelled");

    skipCheckbox.checked = false;
    skipCheckbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    sourceWithSkip = localStorage.getItem("mediant-org-source") ?? "";
    expect(sourceWithSkip).not.toContain(series + "EXCEPTION-2026-04-22: cancelled");

    skipCheckbox.checked = true;
    skipCheckbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    const finalSource = localStorage.getItem("mediant-org-source") ?? "";
    expect(finalSource).toContain(":PROPERTIES:\n" + series + "EXCEPTION-2026-04-22: cancelled\n:END:");
    const skippedTitle = Array.from(document.querySelectorAll<HTMLElement>(".item-title[data-base-date='2026-04-22']"))
      .find(el => el.textContent?.includes("Yoga deluxe")) ?? null;
    expect(skippedTitle).not.toBeNull();
    expect(skippedTitle?.textContent).toContain("Yoga deluxe");
    const skippedRow = skippedTitle?.closest(".item-skipped");
    expect(skippedRow).not.toBeNull();
    const skippedMark = skippedTitle?.querySelector<HTMLElement>(".item-skipped-mark");
    expect(skippedMark?.textContent).toBe("•");

    document.querySelector<HTMLButtonElement>(".add-item-btn")!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);

    const typingTitleInput = document.querySelector<HTMLInputElement>("#add-title");
    expect(typingTitleInput).not.toBeNull();
    typingTitleInput!.focus();
    keydownHandler!(makeKeydownEvent("n", typingTitleInput!));
    keydownHandler!(makeKeydownEvent("t", typingTitleInput!));
    keydownHandler!(makeKeydownEvent("a", typingTitleInput!));
    keydownHandler!(makeKeydownEvent("q", typingTitleInput!));
    keydownHandler!(makeKeydownEvent("m", typingTitleInput!));
    keydownHandler!(makeKeydownEvent("x", typingTitleInput!));
    await flush();
    expect(document.querySelector<HTMLElement>(".nav-week-date")?.textContent).toBe("20–26 Apr");
    expect(document.querySelector(".add-panel.is-open")).not.toBeNull();
    expect(document.activeElement).toBe(typingTitleInput);
  });

  it("shows the shared checklist in the event editor and preserves its source", async () => {
    const serverSource = [
      "* Workshop [1/2] :work:",
      "<2026-04-20 Mon 13:00>",
      "- [X] Slides",
      "- [ ] Notes",
      "",
    ].join("\n");
    const putCalls: string[] = [];
    class FakeEventSource {
      onmessage: ((event: { data: string }) => void) | null = null;
      constructor(readonly url: string) {}
      close(): void {}
    }

    vi.stubGlobal("EventSource", FakeEventSource as unknown as typeof EventSource);
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      if (input !== "/api/source") throw new Error(`unexpected fetch: ${input}`);
      const method = init?.method ?? "GET";
      if (method === "GET") return Promise.resolve(makeServerGetResponse(serverSource, "v1"));
      if (method === "PUT") {
        putCalls.push(String(init?.body ?? ""));
        return Promise.resolve(makePutResponse("v2"));
      }
      throw new Error(`unexpected method: ${method}`);
    }));

    await import("../main.ts");
    await flush();
    await waitFor(() => document.querySelector(".timed-item") !== null);

    const title = Array.from(document.querySelectorAll<HTMLElement>(".item-title"))
      .find(el => el.textContent?.includes("Workshop")) ?? null;
    expect(title).not.toBeNull();
    title!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);

    expect(document.querySelector(".add-panel .te-header")).toBeNull();
    expect(document.querySelector("input[name='add-type']")).toBeNull();
    expect((document.querySelector<HTMLElement>(".edit-checkboxes") as HTMLElement | null)?.style.display).toBe("");

    const titleInput = document.querySelector<HTMLInputElement>("#add-title");
    expect(titleInput).not.toBeNull();
    titleInput!.value = "Workshop updated";
    titleInput!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();

    expect(putCalls).toHaveLength(1);
    const updatedSource = JSON.parse(putCalls[0]).content as string;
    expect(updatedSource).toContain("* Workshop updated :work:");
    expect(updatedSource).toContain("<2026-04-20 Mon 13:00>");
    expect(updatedSource).not.toContain("[1/2]");
    expect(updatedSource).toContain("- [X] Slides");
    expect(updatedSource).toContain("- [ ] Notes");
  });

  it("drops queued edit saves after an authoritative server reload", async () => {
    let serverSource = [
      "** TODO Yoga",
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
    vi.stubGlobal("alert", vi.fn());
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      if (input !== "/api/source") throw new Error(`unexpected fetch: ${input}`);
      const method = init?.method ?? "GET";
      if (method === "GET") {
        return Promise.resolve(makeServerGetResponse(serverSource, serverVersion));
      }
      if (method !== "PUT") throw new Error(`unexpected method: ${method}`);

      const bodyText = String(init?.body ?? "");
      const bodyJson = JSON.parse(bodyText);
      putCalls.push({
        body: bodyText,
        version: bodyJson.version ?? null,
      });
      if (putCalls.length === 1) {
        return new Promise((resolve) => {
          resolveFirstPut = () => resolve(makePutResponse("v1a"));
        });
      }
      return Promise.resolve(makePutResponse(`v${putCalls.length + 1}`));
    }));

    await import("../main.ts");
    await waitFor(() => document.querySelector(".scheduled-item .item-title") !== null);
    expect(eventSources).toHaveLength(1);

    const title = document.querySelector<HTMLElement>(".scheduled-item .item-title");
    expect(title).not.toBeNull();
    title!.click();
    await waitFor(() => document.querySelector(".add-panel.is-open") !== null);

    const titleInput = document.querySelector<HTMLInputElement>("#add-title");
    expect(titleInput).not.toBeNull();

    titleInput!.value = "Yoga one";
    titleInput!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(putCalls).toHaveLength(1);
    expect(JSON.parse(putCalls[0].body).content).toContain("** TODO Yoga one");
    expect(putCalls[0].version).toBe("v1");

    titleInput!.value = "Yoga two";
    titleInput!.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(putCalls).toHaveLength(1);

    serverSource = [
      "** TODO External edit",
      "SCHEDULED: <2026-04-20 Mon 11:00>",
      "",
    ].join("\n");
    serverVersion = "v2";
    eventSources[0].emit("v2");
    await flush();

    expect(Array.from(document.querySelectorAll<HTMLElement>(".scheduled-item .item-title")).some(
      el => el.textContent?.includes("External edit"),
    )).toBe(true);

    expect(resolveFirstPut).not.toBeNull();
    resolveFirstPut!();
    await flush();

    expect(putCalls).toHaveLength(1);
    const titles = Array.from(document.querySelectorAll<HTMLElement>(".scheduled-item .item-title"))
      .map(el => el.textContent ?? "");
    expect(titles.some(text => text.includes("External edit"))).toBe(true);
    expect(titles.some(text => text.includes("Yoga one"))).toBe(false);
    expect(titles.some(text => text.includes("Yoga two"))).toBe(false);
  });

  it("counts distinct headings by effective tag and switches to untagged", async () => {
    localStorage.setItem("mediant-locale", "nb");
    localStorage.setItem("mediant-org-source", `* Parent :work:
** WAITING Permit :urgent:
DEADLINE: <2026-04-19 Sun>
** TODO Report
* TODO Home`);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    await waitFor(() => document.querySelector(".agenda-tag-menu input") !== null);
    const choice = (tag: string) => document.querySelector<HTMLInputElement>(`.agenda-tag-menu input[value="${tag}"]`)!;
    const filters = () => document.querySelector<HTMLDetailsElement>(".search-toggle + .agenda-filter-menu")!;
    expect(filters().querySelector("#agenda-task-state")).not.toBeNull();
    expect(document.querySelector(".agenda-settings-menu #agenda-task-state")).toBeNull();
    document.querySelector<HTMLButtonElement>(".search-toggle")!.click();
    filters().querySelector("summary")!.click();
    expect(filters().open).toBe(true);
    expect(choice("").parentElement?.textContent).toBe("Uten etiketter1");
    expect(choice("work").parentElement?.textContent).toBe("work2");
    expect(choice("urgent").parentElement?.textContent).toBe("urgent1");
    choice("work").click();
    expect(filters().open).toBe(true);
    expect(filters().querySelector(".filter-toggle.is-active")?.getAttribute("aria-label")).toBe("Filtre · work");
    choice("urgent").click();
    const titles = () => [...document.querySelectorAll(".item-title-text")].map(el => el.textContent);
    expect(titles()).toEqual(["Permit", "Permit"]);
    choice("").click();
    expect(titles()).toEqual(["Home"]);
    expect(choice("work").checked).toBe(false);
    choice("work").click();
    expect(choice("").checked).toBe(false);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(filters().open).toBe(false);
    expect(document.querySelector("#agenda-search")).not.toBeNull();
    expect(document.activeElement).toBe(filters().querySelector("summary"));
    expect(titles()).toContain("Report");
  });

  it("filters for any priority and lets a badge narrow the selection", async () => {
    localStorage.setItem("mediant-locale", "nb");
    localStorage.setItem("mediant-org-source", "* TODO [#A] One\n* TODO [#B] Two\n* TODO [#C] Three\n* TODO Four");
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const filter = () => document.querySelector<HTMLSelectElement>("#agenda-priority")!;
    const titles = () => [...document.querySelectorAll(".item-title-text")].map(el => el.textContent);
    filter().value = "any";
    filter().dispatchEvent(new Event("change", { bubbles: true }));
    expect(titles()).toEqual(["One", "Two", "Three"]);
    expect(document.querySelector(".filter-toggle.is-active")?.getAttribute("aria-label")).toBe("Filtre · Alle med prioritet");
    document.querySelector<HTMLElement>(".item-priority.priority-C")!.click();
    expect(filter().value).toBe("C");
    expect(titles()).toEqual(["Three"]);
    filter().value = "";
    filter().dispatchEvent(new Event("change", { bubbles: true }));
    expect(titles()).toContain("Four");
  });

  it("filters the current agenda by visible title and keeps tag filters on Escape", async () => {
    localStorage.setItem("mediant-locale", "nb");
    localStorage.setItem("mediant-collapse-waiting", "true");
    const source = `* TODO Blå rapport  :jobb:
DEADLINE: <2026-04-19 Sun>
* TODO Blå frist
DEADLINE: <2026-04-21 Tue>
* Blå (<2026-04-20 Mon>) rapport  :jobb:
* Blå rapport utenfor
<2026-05-20 Wed>
* NEXT Blå plan  :jobb:
* TODO Rapport blåbær
* WAITING Blå svar
* MAYBE Blå tur
* TODO Rød rapport  :jobb:`;
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLElement>(".input-load-btn")!.click();
    const toggle = () => document.querySelector<HTMLButtonElement>(".search-toggle")!;
    const pressS = (target: HTMLElement, ctrlKey = false) =>
      target.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey, bubbles: true, cancelable: true }));
    expect(pressS(document.body, true)).toBe(true);
    expect(document.querySelector("#agenda-search")).toBeNull();
    expect(pressS(document.body)).toBe(false);
    const input = document.querySelector<HTMLInputElement>("#agenda-search")!;
    expect(pressS(input)).toBe(true);
    const search = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const titles = () => [...document.querySelectorAll(".item-title-text")].map(el => el.textContent);
    expect(document.activeElement).toBe(input);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    search("BLÅ");
    toggle().focus();
    pressS(toggle());
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("BLÅ");
    expect(titles()).toEqual(["Blå rapport", "Blå frist", "Blå rapport", "Blå plan", "Rapport blåbær", "Blå svar", "Blå tur"]);
    expect(document.querySelectorAll(".day-block")).toHaveLength(1);
    expect(document.querySelector(".waiting-section button")?.getAttribute("aria-expanded")).toBe("true");
    search("  rapp   BLÅ  ");
    expect(titles()).toEqual(["Blå rapport", "Blå rapport", "Rapport blåbær"]);
    expect(document.querySelector(".waiting-section")).toBeNull();
    document.querySelector<HTMLElement>(".tag[data-tag=jobb]")!.click();
    expect(titles()).toEqual(["Blå rapport", "Blå rapport"]);
    expect(document.querySelector("#agenda-search")).toBe(input);
    search("jobb");
    expect(titles()).toEqual(["Blå rapport", "Blå rapport", "Blå plan", "Rød rapport"]);
    for (const query of ["2026", "TODO", ".*"]) {
      search(query);
      expect(titles()).toEqual([]);
      expect(document.querySelector(".days-card")?.textContent).toBe("I dag · 20. april");
      expect(document.querySelector(".search-status")?.textContent).toBe("Ingen treff");
    }
    document.querySelector<HTMLButtonElement>(".search-clear")!.click();
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(document.querySelectorAll(".day-block")).toHaveLength(7);
    search("plan");
    expect(titles()).toEqual(["Blå plan"]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(document.querySelector("#agenda-search")).toBeNull();
    expect(document.activeElement).toBe(toggle());
    expect(titles()).toEqual(["Blå rapport", "Blå rapport", "Blå plan", "Rød rapport"]);
    expect(localStorage.getItem("mediant-collapse-waiting")).toBe("true");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("filters by inherited tags and only edits local tags", async () => {
    const original = "#+FILETAGS: :team:\n* Project :work:\n** TODO Call :urgent:\n* TODO Other\n";
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLButtonElement>(".input-load-btn")!.click();
    await waitFor(() => document.querySelector(".days-card") !== null);

    document.querySelector<HTMLElement>(".tag[data-tag='work']")!.click();
    const titles = () => [...document.querySelectorAll(".item-title-text")].map(el => el.textContent);
    expect(titles()).toEqual(["Call"]);
    document.querySelector<HTMLElement>(".tag[data-tag='team']")!.click();
    expect(titles()).toEqual(["Call"]);
    document.querySelector<HTMLElement>(".item-title")!.click();
    expect([...document.querySelectorAll(".tag-picker-pill span")].map(el => el.textContent)).toEqual(["#urgent"]);
    document.querySelector<HTMLButtonElement>(".tag-picker-pill-x")!.click();
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(original.replace(" :urgent:", ""));
    expect(titles()).toEqual(["Call"]);
  });

  it.each([
    ["en", "Someday/Maybe", "Someday/Maybe"],
    ["nb", "Mulighet", "Muligheter"],
  ])("uses one status filter for all Someday/Maybe keywords in %s", async (locale, status, group) => {
    const source = "* SOMEDAY Travel\n* MAYBE Hike\n* SOMEDAY/MAYBE Sail\n* TODO Pack\n";
    localStorage.setItem("mediant-locale", locale);
    localStorage.setItem("mediant-org-source", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    const filter = document.querySelector<HTMLSelectElement>("#agenda-task-state")!;
    expect([...filter.options].filter(o => o.textContent === status)).toHaveLength(1);
    filter.value = "MAYBE";
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    expect(document.querySelector(".filter-toggle")?.getAttribute("aria-label")).toContain(status);
    expect(document.querySelector(".someday-section .day-header")?.textContent).toBe(group);
    expect([...document.querySelectorAll(".item-title-text")].map(e => e.textContent)).toEqual(["Travel", "Hike", "Sail"]);
    click(".someday-section .item-title");
    const editor = document.querySelector<HTMLSelectElement>("#add-task-state")!;
    expect(editor.selectedOptions[0].textContent).toBe(status);
    const title = document.querySelector<HTMLInputElement>("#add-title")!;
    title.value = "Visit Rome";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(source.replace("Travel", "Visit Rome"));
    click(".add-panel");
    click(".documents-link");
    expect([...document.querySelectorAll(".document-status")].slice(0, 3).map(e => e.textContent)).toEqual([status, status, status]);
  });

  it("captures, edits, and filters task statuses independently of dates", async () => {
    const original = [
      "** WAITING Permit :work:",
      "DEADLINE: <2026-04-21 Tue +3w>",
      "** TODO Call :work:",
      "** WAITING Feedback :home:",
      "** Appointment",
      "<2026-04-20 Mon>",
      "",
    ].join("\n");
    localStorage.setItem("mediant-org-source", original);
    await import("../main.ts");
    await waitFor(() => document.querySelector(".input-load-btn") !== null);
    document.querySelector<HTMLButtonElement>(".input-load-btn")!.click();
    await waitFor(() => document.querySelector(".days-card") !== null);

    const visibleTitles = () => [...document.querySelectorAll(".item-title-text")].map(el => el.textContent);
    const deadline = document.querySelector<HTMLElement>(".deadline-item .item-title")!;
    expect(deadline.textContent).toBe("Permit");
    expect(deadline.closest(".deadline-item")?.querySelector(".item-meta-text")?.textContent).toBe("waiting for");

    document.querySelector<HTMLElement>(".deadline-item .tag[data-tag='work']")!.click();
    const filter = document.querySelector<HTMLSelectElement>("#agenda-task-state")!;
    filter.value = "WAITING";
    expect(filter.selectedOptions[0].textContent).toBe("Waiting for");
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    expect(visibleTitles()).toEqual(["Permit", "Permit"]);
    expect(document.querySelector(".waiting-section .item-title-text")?.textContent).toBe("Permit");
    expect(document.querySelector(".waiting-section .day-header")?.textContent).toBe("Waiting for · 1");

    document.querySelector<HTMLElement>(".deadline-item .item-title")!.click();
    const editor = document.querySelector<HTMLSelectElement>("#add-task-state")!;
    expect(editor.value).toBe("WAITING");
    expect(editor.selectedOptions[0].textContent).toBe("Waiting for");
    editor.value = "MAYBE";
    editor.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe(original.replace("WAITING Permit", "SOMEDAY/MAYBE Permit"));
    expect(visibleTitles()).toEqual([]);
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    expect(visibleTitles()).toEqual(["Permit", "Appointment", "Call", "Feedback"]);
    expect(document.querySelector(".deadline-item .item-meta-text")?.textContent).toBe("Someday/Maybe");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true }));
    const capture = document.querySelector<HTMLInputElement>("#add-title")!;
    capture.value = "Submit application :n :d 31.02";
    capture.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flush();
    expect(capture.value).toBe("Submit application :n :d 31.02");
    expect(document.querySelector(".capture-error")?.textContent).toBeTruthy();
    expect(localStorage.getItem("mediant-org-source")).not.toContain("Submit application");
    capture.value = "SOMEDAY: !! Read Shakespeare #books";
    capture.dispatchEvent(new Event("input", { bubbles: true }));
    expect(editor.selectedOptions[0].textContent).toBe("Someday/Maybe");
    capture.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* SOMEDAY/MAYBE [#B] Read Shakespeare :books:");
    expect(document.querySelector(".someday-section .item-title-text")?.textContent).toBe("Read Shakespeare");
    capture.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    document.querySelector<HTMLButtonElement>(".add-item-fab")!.click();
    document.querySelector<HTMLInputElement>("#add-title")!.value = "Insurance";
    editor.value = "WAITING";
    document.querySelector("dialog")!.click();
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* WAITING Insurance\n");
    expect(document.querySelector(".waiting-section .item-title-text")?.textContent).toBe("Feedback");
    expect(document.querySelector(".waiting-section")?.textContent).toContain("Insurance");
    expect(document.querySelector(".tasks-section")?.textContent).not.toContain("Insurance");

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true }));
    capture.value = "NEXT: Send the invoice";
    capture.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* NEXT Send the invoice\n");
    expect([...document.querySelectorAll(".tasks-section .item-title-text")].map(el => el.textContent))
      .toEqual(["Send the invoice", "Call"]);
    const next = document.querySelector(".tasks-section [data-state='NEXT']")!;
    expect(next.querySelector(".item-state-mark")).not.toBeNull();
    expect(next.getAttribute("aria-description")).toBe("Next");
    expect(next.closest(".undated-item")?.querySelector(".item-metadata")).toBeNull();
  });

  it("uses the task editor to clarify a waiting item with a name, tags and children", async () => {
    const thought = "* Reply  :work:\n:PROPERTIES:\n:ID: original\n:END:\n** Details\n";
    localStorage.setItem("mediant-inbox.org", thought);
    localStorage.setItem("mediant-org-source", "* WAITING Old\n:PROPERTIES:\n:WAITING_FOR: Ada\n:END:\n");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    click(".documents-link");
    click('.document-edit[aria-label$="· Reply"]');
    expect(document.querySelector<HTMLInputElement>("#add-title")!.value).toBe("Reply");
    const status = document.querySelector<HTMLSelectElement>("#add-task-state")!;
    status.value = "WAITING";
    status.dispatchEvent(new Event("change", { bubbles: true }));
    const name = document.querySelector<HTMLInputElement>("#add-waiting-for")!;
    expect(name.parentElement!.style.display).not.toBe("none");
    name.focus();
    expect(document.querySelector<HTMLOptionElement>("#waiting-names option")?.value).toBe("Ada");
    name.value = "Ada Lovelace";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    click(".inbox-file");
    await waitFor(() => localStorage.getItem("mediant-inbox.org") === "");
    expect(localStorage.getItem("mediant-org-source")).toContain(
      "* WAITING Reply  :work:\n:PROPERTIES:\n:ID: original\n:WAITING_FOR: Ada Lovelace\n:END:\n** Details\n");
    expect(document.querySelector("dialog")!.open).toBe(false);
  });

  it("leaves a thought untouched on cancel and reuses the event date field on confirmation", async () => {
    const thought = "* Lunch\n** Guest\n";
    localStorage.setItem("mediant-inbox.org", thought);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    click(".inbox-link");
    click(".inbox-row");
    expect(document.querySelector("[name=add-type]")).toBeNull();
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toBe(thought);
    click(".inbox-row");
    click("#add-when-summon");
    const when = document.querySelector<HTMLInputElement>("#add-when")!;
    expect(document.activeElement).toBe(when);
    when.value = "31.02";
    when.dispatchEvent(new Event("input", { bubbles: true }));
    click(".inbox-file");
    expect(localStorage.getItem("mediant-inbox.org")).toBe(thought);
    expect(when.value).toBe("31.02");
    when.value = "tomorrow 12:30";
    when.dispatchEvent(new Event("input", { bubbles: true }));
    click(".inbox-file");
    await waitFor(() => localStorage.getItem("mediant-inbox.org") === "");
    expect(localStorage.getItem("mediant-org-source")).toBe("* Lunch\n<2026-04-21 Tue 12:30>\n** Guest\n");
  });

  it("keeps active dates and planning separate when filing a task", async () => {
    const source = "* TODO Travel\nDEADLINE: <2026-05-10 Sun>\nTickets <2026-05-09 Sat>\n";
    localStorage.setItem("mediant-inbox.org", source);
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    click(".documents-link");
    click(".document-edit");
    expect(document.querySelector<HTMLInputElement>("#add-when")!.value).toBeTruthy();
    expect(document.querySelector<HTMLInputElement>("#add-sched")!.value).toBe("");
    expect(localStorage.getItem("mediant-inbox.org")).toBe(source);
    click(".inbox-file");
    await waitFor(() => localStorage.getItem("mediant-inbox.org") === "");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("captures, edits and processes whole Inbox items independently of agenda state", async () => {
    localStorage.setItem("mediant-inbox.org", "* Past\n** TODO Nested\n");
    await import("../main.ts");
    await waitFor(() => !!document.querySelector(".input-load-btn"));
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    click(".input-load-btn");
    expect(document.querySelector(".inbox-link")?.textContent).toBe("Inbox · 1");
    expect(document.querySelector("#agenda")?.textContent).not.toContain("Past");
    click(".view-nav .inbox-capture");
    const quick = document.querySelector<HTMLInputElement>("#add-title")!;
    expect(document.activeElement).toBe(quick);
    click(".add-panel");
    click(".inbox-link");
    expect(document.querySelectorAll(".inbox-title")).toHaveLength(2);
    expect(document.querySelector("#agenda h1")).toBeNull();
    expect(document.querySelector(".inbox-clarify")).toBeNull();
    expect(document.querySelectorAll("button.inbox-row")).toHaveLength(2);
    click(".inbox-row:last-child");
    expect(document.querySelector("dialog.is-editing")?.hasAttribute("open")).toBe(true);
    expect(document.querySelector<HTMLInputElement>("#add-title")!.value).toBe("Nested");
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    click(".inbox-capture");
    expect(document.activeElement).toBe(quick);
    quick.value = "Maybe";
    quick.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* Maybe\n");
    click(".add-panel");
    click("article:last-child .inbox-title");
    const title = document.querySelector<HTMLInputElement>("#add-title")!;
    title.value = "Call";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    expect(localStorage.getItem("mediant-inbox.org")).toContain("* Call");
    click("article:last-child .inbox-title");
    expect(document.querySelector<HTMLSelectElement>("#add-task-state")!.value).toBe("");
    click(".inbox-file");
    await flush();
    expect(localStorage.getItem("mediant-org-source")).toBe("* Call\n");
    expect(localStorage.getItem("mediant-inbox.org")).toBe("* Past\n** TODO Nested\n");
    click(".inbox-title");
    click(".add-delete-btn");
    click(".add-delete-btn");
    await flush();
    expect(localStorage.getItem("mediant-inbox.org")).toBe("");
    expect(document.querySelector(".inbox-list")?.textContent).toContain("empty");
    click(".view-nav button");
    expect(document.querySelector("#agenda")?.textContent).not.toContain("Call");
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

function makeKeydownEvent(key: string, target: EventTarget): KeyboardEvent {
  const event = new Event("keydown", { bubbles: true, cancelable: true }) as KeyboardEvent;
  Object.defineProperty(event, "key", { value: key });
  Object.defineProperty(event, "code", { value: `Key${key.toUpperCase()}` });
  Object.defineProperty(event, "target", { value: target });
  Object.defineProperty(event, "preventDefault", { value: vi.fn() });
  return event;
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
  const body = JSON.stringify({ content: source, version });
  return makeMockResponse(200, body);
}

function makePutResponse(version: string) {
  return makeMockResponse(200, JSON.stringify({ version, combined: version }));
}

function make409Response(version: string) {
  return makeMockResponse(409, JSON.stringify({ version }));
}
