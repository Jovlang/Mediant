// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { parseOrg } from "../org/parser.ts";

it("edits the clicked inline timestamp, rebinds after saves and deletes only the selected date", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 20, 8));
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  document.body.innerHTML = '<div id="agenda"></div>';
  const stamp = "<2026-04-20 9:00 +3w -2d>";
  const range = "<2026-04-20 Mon 10:00>--<2026-04-24 Fri 14:00>";
  const initial = "* TODO 🐟 " + stamp + "\r\n  + [ ] Slot " + stamp + " text.\r\nLater " + range + "\r\n";
  const storage = "mediant-org-source";
  localStorage.setItem(storage, initial);
  const el = <T extends HTMLElement>(selector: string) => {
    const node = document.querySelector<T>(selector);
    expect(node, selector).not.toBeNull();
    return node!;
  };
  const input = (selector: string, text: string) => {
    const field = el<HTMLInputElement>(selector);
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  try {
    await import("../main.ts");
    await vi.waitFor(() => expect(document.querySelector(".input-load-btn")).not.toBeNull());
    el(".input-load-btn").click();
    await vi.waitFor(() => expect(document.querySelectorAll("[data-timestamp]")).toHaveLength(7));
    for (const title of document.querySelectorAll(".item-title-text")) {
      expect(title.textContent).toBe("🐟");
    }
    const rows = document.querySelectorAll('[data-timestamp="' + initial.indexOf(range) + '"]');
    expect(rows).toHaveLength(5);
    expect(rows[2].textContent).toContain("(3/5)");
    expect(rows[4].textContent).toContain("–14:00");
    rows[2].querySelector<HTMLElement>(".item-title")!.click();
    expect(el<HTMLInputElement>("#add-title").value).toBe("🐟");
    expect(localStorage.getItem(storage)).toBe(initial);
    expect(el<HTMLInputElement>("#add-when").value).toBe("20/04/2026 10:00");
    expect(el<HTMLInputElement>("#edit-range-end").value).toBe("24/04/2026 14:00");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const offset = initial.lastIndexOf(stamp);
    el('[data-timestamp="' + offset + '"] .item-title').click();
    expect(el<HTMLSelectElement>("#add-repeat").value).toBe("+3w");
    expect(el<HTMLInputElement>("#add-when").value).toBe("20/04/2026 09:00");
    input("#add-when", "21/04/2026 11:30");
    const changed = initial.slice(0, offset) + initial.slice(offset).replace(stamp, "<2026-04-21 11:30 +3w -2d>");
    expect(localStorage.getItem(storage)).toBe(changed);
    expect(el<HTMLInputElement>(".edit-checkbox-text").value).toContain("<2026-04-21 11:30 +3w -2d>");
    const title = el<HTMLTextAreaElement>("textarea#add-title");
    const enter = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    title.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    input("#add-title", "Revised\n🐟");
    expect(title.value).toBe("Revised 🐟");
    await vi.waitFor(() => expect(localStorage.getItem(storage)).toBe(changed.replace("TODO 🐟", "TODO Revised 🐟")));

    expect(document.querySelector("#edit-timestamp")).toBeNull();
    expect(el<HTMLSelectElement>("#add-repeat").selectedOptions[0].textContent).toBe("Every 3 weeks");
    expect(el<HTMLInputElement>("#edit-range-end").value).toBe("24/04/2026 14:00");
    el("#edit-range-end + .date-picker-button").click();
    expect(document.activeElement?.getAttribute("data-date")).toBe("2026-04-24");
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement?.getAttribute("data-date")).toBe("2026-04-25");
    el('.date-calendar [data-date="2026-04-25"]').click();
    await vi.waitFor(() => expect(localStorage.getItem(storage)).toContain("<2026-04-25 Sat 14:00>"));
    input("#edit-range-end", "25/04/2026 16:00");
    await vi.waitFor(() => expect(localStorage.getItem(storage)).toContain("Later <2026-04-20 Mon 10:00>--<2026-04-25 Sat 16:00>\r\n"));
    expect(el<HTMLTextAreaElement>("#add-description").value).toBe("Later <2026-04-20 Mon 10:00>--<2026-04-25 Sat 16:00>");
    expect(el<HTMLInputElement>("#edit-when-3").value).toBe("20/04/2026 10:00");
    expect(el(".add-delete-btn").textContent).toBe("Delete");
    input("#edit-when-3", "");
    await vi.waitFor(() => expect(parseOrg(localStorage.getItem(storage)!)[0].timestamps).toHaveLength(2));
    expect(localStorage.getItem(storage)).toBe(changed.replace("TODO 🐟", "TODO Revised 🐟").replace(range, ""));
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
