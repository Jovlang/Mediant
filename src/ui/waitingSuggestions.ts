import { t } from "../i18n.ts";

export function attachWaitingSuggestions(input: HTMLInputElement, names: () => string[], enabled: () => boolean = () => true) {
  const list = document.createElement("div");
  list.id = "quick-waiting-names";
  list.hidden = true;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", t("waitingFor"));
  input.after(list);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-expanded", "false");
  let active = -1;

  function close() {
    active = -1;
    list.hidden = true;
    list.replaceChildren();
    input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-expanded", "false");
  }

  function choose(name: string, start: number) {
    const value = /[\s"]/.test(name) ? JSON.stringify(name) : name;
    input.value = input.value.slice(0, start) + value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    close();
  }

  input.addEventListener("input", () => {
    close();
    if (!enabled()) return;
    const match = input.value.match(/(?:^|\s):w=("[^"]*|[^\s"]*)$/);
    if (!match || input.selectionStart !== input.value.length) return;
    const query = match[1].replace(/^"/, "").toLowerCase();
    const start = input.value.length - match[1].length;
    for (const name of names()) {
      if (!name.toLowerCase().includes(query)) continue;
      const option = document.createElement("div");
      option.id = list.id + "-" + list.childElementCount;
      option.setAttribute("role", "option");
      option.textContent = name;
      option.onmousedown = event => event.preventDefault();
      option.onclick = () => choose(name, start);
      list.append(option);
    }
    list.hidden = !list.childElementCount;
    input.setAttribute("aria-expanded", String(!list.hidden));
  });

  input.addEventListener("blur", close);
  input.addEventListener("click", close);
  input.addEventListener("keydown", event => {
    if (list.hidden || event.isComposing) return;
    const count = list.childElementCount;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      list.children[active]?.setAttribute("aria-selected", "false");
      active = event.key === "ArrowDown" ? (active + 1) % count : active <= 0 ? count - 1 : active - 1;
      const option = list.children[active];
      option.setAttribute("aria-selected", "true");
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      (list.children[active] as HTMLElement).click();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (["Enter", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      close();
    }
  });
  return close;
}
