import { parseDateTime } from "../dateInput.ts";
import { t } from "../i18n.ts";
import { parseReminders, type Reminder } from "../org/reminder.ts";
import { isoToDisplayDate, makeDateTimeInput, refreshDateTimeInput } from "./dateTimeInput.ts";
import { notificationsEnabled } from "./notifications.ts";
import { pushConfigured, pushEnabled } from "./push.ts";

export function makeReminderFields({ onChange, onAdd }: {
  onChange: () => void;
  onAdd: () => void;
}) {
  const container = document.createElement("div");
  container.className = "reminder-fields";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "field-summon-btn";
  button.id = "add-reminder";
  button.textContent = "+ " + t("reminder");
  type Raw = { target: string; date: string; amount: string; unit: string };
  const hint = document.createElement("small");
  const rows = new Map<HTMLElement, () => Raw>();
  let serial = 0;

  function select(options: Record<string, string>, value: string) {
    const field = document.createElement("select");
    field.className = "add-input";
    for (const [key, label] of Object.entries(options)) {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = label;
      field.append(option);
    }
    field.value = value;
    return field;
  }

  function add(raw: Raw) {
    const row = document.createElement("div");
    row.className = "reminder-row";
    const target = select({ absolute: t("onDate"), event: t("beforeEvent"), earliest: t("beforeEarliest"),
      scheduled: t("beforeScheduled"), deadline: t("beforeDeadline") }, raw.target);
    target.setAttribute("aria-label", t("reminder"));
    const date = makeDateTimeInput(t("reminder"), "reminder-date-" + serial++, { onChange });
    date.input.value = raw.date;
    refreshDateTimeInput(date);
    const amount = document.createElement("input");
    amount.className = "add-input";
    amount.type = "text";
    amount.inputMode = "numeric";
    amount.value = raw.amount;
    amount.setAttribute("aria-label", t("leadTime"));
    const unit = select({ m: t("leadMinutes"), h: t("leadHours"), d: t("leadDays") }, raw.unit);
    unit.setAttribute("aria-label", t("leadTime"));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "field-summon-btn";
    remove.textContent = "×";
    remove.setAttribute("aria-label", t("removeReminder"));
    remove.onclick = () => {
      rows.delete(row);
      if (!rows.size) hint.remove();
      row.remove();
      onChange();
    };
    function sync() {
      const absolute = target.value === "absolute";
      date.container.style.display = absolute ? "" : "none";
      amount.style.display = unit.style.display = absolute ? "none" : "";
    }
    target.onchange = () => { sync(); onChange(); };
    amount.oninput = unit.onchange = onChange;
    rows.set(row, () => ({ target: target.value, date: date.input.value, amount: amount.value, unit: unit.value }));
    row.append(target, amount, unit, remove, date.container);
    if (rows.size === 1) {
      hint.textContent = (pushConfigured() ? pushEnabled() : notificationsEnabled())
        ? t("customReminders") : t("customReminders") + " · " + t("settings") + " → " + t("enableNotifications");
      container.append(hint);
    }
    container.append(row);
    sync();
    return date.input;
  }

  button.onclick = () => {
    add({ target: "absolute", date: "", amount: "1", unit: "d" }).focus();
    onAdd();
  };
  function reset(values: readonly Raw[] = []) {
    rows.clear();
    container.replaceChildren();
    values.forEach(add);
  }

  return {
    container, button, reset,
    snapshot: () => Array.from(rows.values(), read => read()),
    load(rules: readonly Reminder[] = []) {
      reset(rules.map(rule => rule.target === "absolute"
        ? { target: rule.target, date: isoToDisplayDate(rule.date) + (rule.time ? " " + rule.time : ""), amount: "1", unit: "d" }
        : { target: rule.target, date: "", amount: String(rule.amount), unit: rule.unit }));
    },
    read(focus: boolean) {
      const rules: Reminder[] = [];
      for (const [row, read] of rows) {
        const { target, date, amount, unit } = read();
        const parsed = parseDateTime(date);
        const value = target === "absolute" ? (parsed ? parsed.date + " " + parsed.time : "")
          : target + " -" + amount + unit;
        const rule = parseReminders(value);
        if (!rule || rule.length !== 1) {
          if (focus) row.querySelector<HTMLInputElement>(target === "absolute" ? ".datetime-text-input" : "input")?.focus();
          return null;
        }
        rules.push(rule[0]);
      }
      return rules;
    },
  };
}
