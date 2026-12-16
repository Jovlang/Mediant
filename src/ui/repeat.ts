import { DAY_ABBREVS, DAY_NAMES } from "../dateLabels.ts";
import { parseDateTime } from "../dateInput.ts";
import { repeatLabel, t } from "../i18n.ts";
import type { OrgRepeater } from "../org/timestamp.ts";
import { parseRule, weekdays, type Rule } from "../org/rrule.ts";

const week = [1, 2, 3, 4, 5, 6, 0];
const month = [...Array.from({ length: 31 }, (_, i) => i + 1), -1];
const positions = [1, 2, 3, 4, 5, -2, -1];

function pattern(rule: Rule) {
  if (!rule.months.length && rule.interval <= 12) {
    const { frequency, days, monthDays } = rule;
    if (frequency === "WEEKLY" && days.length && days.every(d => !d.ordinal)) return "weekdays";
    if (frequency === "MONTHLY") {
      if (!days.length && monthDays.length && monthDays.every(n => month.includes(n))) return "dates";
      if (!monthDays.length && days.length === 1 && positions.includes(days[0].ordinal)) return "position";
    }
  }
  return "custom";
}

function completionFor(select: HTMLSelectElement) {
  return select.parentElement?.querySelector<HTMLSelectElement>(".repeat-completion select");
}

export function syncCompletion(select: HTMLSelectElement) {
  const completion = completionFor(select);
  if (!completion) return;
  completion.parentElement!.style.display = select.value ? "" : "none";
  const advanced = !!select.selectedOptions[0]?.hasAttribute("data-pattern");
  const relative = completion.querySelector<HTMLOptionElement>('option[value=".+"]')!;
  relative.disabled = relative.hidden = advanced;
  if (!select.value || (advanced && completion.value === ".+")) completion.value = "+";
}

// Drafts and source editing continue to use the single combined repeater.
export function repeatValue(select: HTMLSelectElement) {
  const completion = completionFor(select);
  if (select.dataset.rule) return (completion?.value === "++" ? "++" : "") + select.dataset.rule;
  if (completion && select.value) return completion.value + select.value.slice(1);
  return select.value;
}

export function restoreRepeat(select: HTMLSelectElement, value: string) {
  const rule = parseRule(value.replace(/^\+\+/, ""));
  const completion = completionFor(select);
  const parts = /^(\.\+|\+\+?)(\d+)([dwmy])$/.exec(value);
  let frequency = rule ? pattern(rule) : value;
  if (completion) {
    completion.value = parts?.[1] ?? (value.startsWith("++") ? "++" : "+");
    if (!rule) frequency = parts ? "+" + parts[2] + parts[3] : "";
  }
  select.querySelector("option[data-source]")?.remove();
  if (parts && !Array.from(select.options).some(o => o.value === frequency)) {
    const option = document.createElement("option");
    option.dataset.source = "";
    option.value = frequency;
    option.textContent = repeatLabel({
      mark: completion ? "+" : parts[1] as OrgRepeater["mark"],
      value: Number(parts[2]), unit: parts[3] as OrgRepeater["unit"],
    });
    select.append(option);
  }
  select.value = frequency;
  syncCompletion(select);
  delete select.dataset.rule;
  if (rule) select.dataset.rule = rule.raw;
  select.dispatchEvent(new Event("restore-repeat"));
}

export function attachPatterns(select: HTMLSelectElement, input: HTMLInputElement, save: () => void) {
  for (const [value, label] of Object.entries({
    weekdays: t("weeklyOn"), position: t("monthlyOn"), dates: t("monthlyDates"), custom: t("customRepeat"),
  })) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    option.dataset.pattern = "";
    option.hidden = value === "custom";
    select.append(option);
  }
  const controls = document.createElement("div");
  controls.className = "repeat-pattern";
  select.after(controls);

  function render() {
    controls.replaceChildren();
    const mode = select.value;
    const custom = select.querySelector<HTMLOptionElement>('[value="custom"]')!;
    custom.hidden = mode !== "custom";
    controls.hidden = !["weekdays", "position", "dates"].includes(mode);
    if (controls.hidden) return;
    const rule = parseRule(select.dataset.rule ?? "");
    const date = parseDateTime(input.value.trim())?.date;
    const start = date ? new Date(date + "T12:00") : new Date();
    const weekly = mode === "weekdays";
    function choice(label: string, values: number[], labels: string[], selected: number) {
      const field = document.createElement("select");
      field.setAttribute("aria-label", label);
      field.className = "add-input add-select";
      values.forEach((n, i) => {
        const option = document.createElement("option");
        option.value = String(n);
        option.textContent = labels[i];
        field.append(option);
      });
      field.value = String(selected);
      controls.append(field);
      return field;
    }
    const steps = month.slice(0, 12);
    const interval = choice(t("repeat"), steps, steps.map(n =>
      repeatLabel({ mark: "+", unit: weekly ? "w" : "m", value: n })), rule?.interval ?? 1);
    const chosen = new Set(weekly ? rule?.days.map(d => d.weekday) ?? [start.getDay()]
      : rule?.monthDays ?? [start.getDate()]);
    let part: () => string;
    if (mode === "position") {
      const ordinal = choice(t("monthlyOn"), positions, t("positions").split("|"), rule?.days[0].ordinal ?? Math.ceil(start.getDate() / 7));
      const day = choice(t("weeklyOn"), week, week.map(d => DAY_NAMES[d]), rule?.days[0].weekday ?? start.getDay());
      part = () => "BYDAY=" + ordinal.value + weekdays[+day.value];
    } else {
      const values = weekly ? week : month;
      const grid = document.createElement("div");
      grid.className = "repeat-days";
      controls.append(grid);
      part = () => (weekly ? "BYDAY=" : "BYMONTHDAY=") +
        values.filter(n => chosen.has(n)).map(n => weekly ? weekdays[n] : n).join(",");
      for (const n of values) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = weekly ? DAY_ABBREVS[n] : n === -1 ? t("lastDay") : String(n);
        if (weekly) button.setAttribute("aria-label", DAY_NAMES[n]);
        if (n === -1) button.style.gridColumn = "span 4";
        button.setAttribute("aria-pressed", String(chosen.has(n)));
        button.onclick = () => {
          if (chosen.has(n) && chosen.size === 1) return;
          if (!chosen.delete(n)) chosen.add(n);
          button.setAttribute("aria-pressed", String(chosen.has(n)));
          change();
        };
        grid.append(button);
      }
    }
    function update() {
      select.dataset.rule = "FREQ=" + (weekly ? "WEEKLY" : "MONTHLY") +
        (interval.value === "1" ? "" : ";INTERVAL=" + interval.value) + ";" + part();
    }
    function change() { update(); save(); }
    controls.onchange = change;
    if (!rule) update();
  }
  select.addEventListener("restore-repeat", render);
  select.addEventListener("change", () => { delete select.dataset.rule; render(); });
  render();
}
