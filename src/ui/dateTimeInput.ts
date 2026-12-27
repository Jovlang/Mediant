import { parseDateTime } from "../dateInput.ts";
import { DAY_ABBREVS, MONTH_ABBREVS, formatDayNumber } from "../dateLabels.ts";
import { t } from "../i18n.ts";
import { attachCalendar } from "./datePicker.ts";

export interface DateTimeInput {
  container: HTMLElement;
  input: HTMLInputElement;
  preview: HTMLElement;
}

export function withDatePicker(input: HTMLInputElement, label: string, fallback?: () => { date: string; time: string }) {
  const wrap = document.createElement("div");
  wrap.className = "datetime-input-wrap";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "date-picker-button";
  button.title = t("chooseDate");
  button.setAttribute("aria-label", t("chooseDate") + " – " + label);
  button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17"
    fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
    <rect x="3" y="5" width="18" height="16" rx="3"/>
    <path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2M8 17h2"/>
  </svg>`;

  wrap.append(input, button);
  function readDate() {
    const base = fallback?.();
    return parseDateTime(input.value, base?.date)?.date || base?.date || "";
  }
  function chooseDate(iso: string) {
    const date = isoToDisplayDate(iso);
    if (!date) return;
    // Keep a valid trailing time even if the date being replaced is incomplete.
    const last = input.value.trim().split(/\s+/).at(-1) ?? "";
    const time = last ? parseDateTime(last)?.time : fallback?.().time;
    input.value = time ? date + " " + time : date;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  if (window.matchMedia("(pointer: coarse)").matches) {
    // Let iOS receive the actual tap over the icon.
    const picker = document.createElement("input");
    picker.type = "date";
    picker.className = "date-picker-direct";
    picker.tabIndex = -1;
    picker.setAttribute("aria-label", label);
    picker.min = "0100-01-01";
    picker.max = "9999-12-31";
    picker.addEventListener("pointerdown", () => { picker.value = readDate(); });
    picker.addEventListener("change", () => chooseDate(picker.value));
    button.addEventListener("click", () => {
      picker.value = readDate();
      picker.focus();
    });
    wrap.append(picker);
  } else {
    attachCalendar(button, readDate, chooseDate);
  }
  return wrap;
}

export function makeDateTimeInput(
  label: string,
  id: string,
  options: { onChange?: () => void } = {},
): DateTimeInput {
  const container = document.createElement("div");
  container.className = "add-field";

  const lbl = document.createElement("label");
  lbl.className = "add-label";
  lbl.htmlFor = id;
  lbl.textContent = label;

  const input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.className = "add-input datetime-text-input";

  const preview = document.createElement("div");
  preview.className = "datetime-preview";

  input.addEventListener("input", () => {
    updateDateTimePreview(input, preview);
    options.onChange?.();
  });

  container.append(lbl, withDatePicker(input, label), preview);
  return { container, input, preview };
}

function formatPreviewDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const dt = new Date(year, month - 1, day);
  if (!Number.isFinite(dt.getTime())) return "";
  const dayName = DAY_ABBREVS[dt.getDay()];
  const monthName = MONTH_ABBREVS[dt.getMonth()];
  return `${dayName} ${formatDayNumber(day)} ${monthName} ${year}`;
}

function formatDateTimePreview(raw: string, fallbackDate?: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const parsed = parseDateTime(trimmed, fallbackDate);
  if (!parsed?.date) return "";

  const dateText = formatPreviewDate(parsed.date);
  if (!dateText) return "";
  return parsed.time ? `${dateText}, ${parsed.time}` : dateText;
}

export function updateDateTimePreview(input: HTMLInputElement, preview: HTMLElement, fallbackDate?: string): void {
  const text = formatDateTimePreview(input.value, fallbackDate);
  preview.textContent = text;
  preview.classList.toggle("is-visible", text !== "");
}

export function refreshDateTimeInput(field: DateTimeInput): void {
  updateDateTimePreview(field.input, field.preview);
}

export function isoToDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}
