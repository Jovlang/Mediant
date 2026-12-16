import { DAY_ABBREVS, DAY_NAMES, MONTH_NAMES, formatDayMonth } from "../dateLabels.ts";
import { t } from "../i18n.ts";
import { formatYMD, stepDate, validDate } from "../org/timestamp.ts";

let dismiss: (() => void) | undefined;

export function closeCalendar() {
  dismiss?.();
}

function button(label: string, text: string, action: () => void) {
  const control = document.createElement("button");
  control.type = "button";
  control.setAttribute("aria-label", label);
  control.textContent = text;
  control.onclick = action;
  return control;
}

/** Keep the calendar inside the scrolling panel, even for its last field. */
export function attachCalendar(trigger: HTMLButtonElement, read: () => string, select: (iso: string) => void) {
  trigger.setAttribute("aria-expanded", "false");
  trigger.onclick = () => {
    const wasOpen = trigger.getAttribute("aria-expanded") === "true";
    closeCalendar();
    if (wasOpen) return;

    const selected = read();
    const today = formatYMD(new Date());
    let cursor = new Date((validDate(selected) ? selected : today) + "T12:00");
    const panel = document.createElement("div");
    panel.className = "date-calendar";
    panel.setAttribute("role", "group");
    // Browsing months and years is local until a day is chosen.
    panel.oninput = panel.onchange = event => event.stopPropagation();
    panel.setAttribute("aria-label", trigger.getAttribute("aria-label")!);
    const outside = (event: Event) => {
      if (!event.composedPath().includes(panel) && !event.composedPath().includes(trigger)) closeCalendar();
    };
    dismiss = () => {
      document.removeEventListener("click", outside, true);
      panel.remove();
      trigger.setAttribute("aria-expanded", "false");
      dismiss = undefined;
    };
    function finish(iso?: string) {
      closeCalendar();
      trigger.focus({ preventScroll: true });
      if (iso) select(iso);
    }

    const header = document.createElement("div");
    header.className = "date-calendar-header";
    const prev = button(t("prevMonth"), "‹", () => show(stepDate(cursor, -1, "m")));
    const next = button(t("nextMonth"), "›", () => show(stepDate(cursor, 1, "m")));
    const month = document.createElement("select");
    month.setAttribute("aria-label", t("month"));
    for (let i = 0; i < 12; i++) {
      const option = document.createElement("option");
      option.textContent = MONTH_NAMES[i];
      month.append(option);
    }
    month.onchange = () => show(stepDate(cursor, month.selectedIndex - cursor.getMonth(), "m"));
    const year = document.createElement("input");
    year.type = "number";
    year.min = "100";
    year.max = "9999";
    year.setAttribute("aria-label", t("year"));
    year.onchange = () => {
      const y = Number(year.value);
      if (Number.isInteger(y) && y >= 100 && y <= 9999) show(stepDate(cursor, (y - cursor.getFullYear()) * 12, "m"));
      else year.value = String(cursor.getFullYear());
    };
    header.append(prev, month, year, next);

    const week = document.createElement("div");
    week.className = "date-calendar-week";
    for (const day of [1, 2, 3, 4, 5, 6, 0]) {
      const name = document.createElement("span");
      name.textContent = DAY_ABBREVS[day];
      week.append(name);
    }
    const days = document.createElement("div");
    days.className = "date-calendar-days";
    const now = button(t("today"), t("today"), () => finish(today));
    panel.append(header, week, days, now);

    function show(date: Date, focus = false) {
      const y = date.getFullYear(), m = date.getMonth();
      if (y < 100 || y > 9999) return;
      cursor = date;
      year.value = String(y);
      month.selectedIndex = m;
      prev.disabled = y === 100 && m === 0;
      next.disabled = y === 9999 && m === 11;
      const first = new Date(y, m, 1, 12);
      const offset = (first.getDay() + 6) % 7;
      const monday = stepDate(first, -offset, "d");
      const weeks = Math.ceil((offset + new Date(y, m + 1, 0).getDate()) / 7);
      const focusDate = formatYMD(cursor);
      days.replaceChildren();
      for (let i = 0; i < weeks * 7; i++) {
        const d = stepDate(monday, i, "d");
        const iso = formatYMD(d);
        const label = DAY_NAMES[d.getDay()] + " " + formatDayMonth(d) + " " + d.getFullYear();
        const cell = button(label, String(d.getDate()), () => finish(iso));
        cell.dataset.date = iso;
        cell.disabled = !validDate(iso);
        cell.tabIndex = iso === focusDate ? 0 : -1;
        cell.classList.toggle("outside-month", d.getMonth() !== m);
        cell.setAttribute("aria-pressed", String(iso === selected));
        if (iso === today) cell.setAttribute("aria-current", "date");
        days.append(cell);
      }
      if (focus) days.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    }

    panel.onkeydown = event => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        finish();
      } else if (event.target === year && event.key === "Enter") {
        year.blur();
        show(cursor, true);
      } else if (days.contains(event.target as Node)) {
        const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, PageUp: -1, PageDown: 1 };
        if (!delta[event.key]) return;
        event.preventDefault();
        show(stepDate(cursor, delta[event.key], event.key.startsWith("Page") ? "m" : "d"), true);
      }
    };
    trigger.setAttribute("aria-expanded", "true");
    trigger.parentElement!.after(panel);
    document.addEventListener("click", outside, true);
    show(cursor, true);
    panel.scrollIntoView({ block: "nearest" });
  };
}
