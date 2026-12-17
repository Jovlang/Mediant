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
    expect(el(".document-edit")).toBeNull();
    expect(el(".documents").textContent).not.toContain("Hidden");
    expect(localStorage.getItem("mediant-org-source")).toBe(source);
  });

  it("finds a refiled note with its descendants, keeps folds and edits tasks at their source spans", async () => {
    localStorage.setItem("mediant-inbox.org", "* Decision\nKeep the old bridge\n** Survey\nSite notes\n");
    await loadStatic("* Project\n** TODO Call\n* Archive\nOld notes\n");
    click(".inbox-link");
    click(".inbox-row");
    click("#add-type-move");
    el<HTMLSelectElement>("#inbox-destination").selectedIndex = 1;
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
    expect(el(".document-status").textContent).toBe("Må gjøres");
    click(".document-edit");
    expect(el<HTMLInputElement>("#add-type-event").checked).toBe(true);
    expect(el<HTMLInputElement>("#add-title").value).toBe("Conference");
    el("dialog").dispatchEvent(new Event("cancel"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("provides a readable empty state without creating an Inbox file", async () => {
    await loadStatic("");
    click(".documents-link");
    expect(all(".document-file")).toHaveLength(1);
    expect(el(".document-prose").textContent).toBe("Empty document");
    expect(localStorage.getItem("mediant-inbox.org")).toBeNull();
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
