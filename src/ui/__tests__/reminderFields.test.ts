// @vitest-environment happy-dom

import { expect, it, vi } from "vitest";
import { makeReminderFields } from "../reminderFields.ts";

it("round-trips stored reminders and raw incomplete drafts without triggering saves", () => {
  const onChange = vi.fn();
  const onAdd = vi.fn();
  const fields = makeReminderFields({ onChange, onAdd });
  const rules = [
    { target: "absolute", date: "2027-01-14", time: "09:30" },
    { target: "earliest", amount: 2, unit: "h" },
  ] as const;
  fields.load(rules);
  expect(fields.read(false)).toEqual(rules);
  const draft = fields.snapshot();
  draft[0].date = "14/";
  fields.reset();
  expect(fields.read(false)).toEqual([]);
  fields.reset(draft);
  expect(fields.snapshot()).toEqual(draft);
  expect(fields.read(false)).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  expect(onAdd).not.toHaveBeenCalled();
});

it("records a blank row as a draft and reports edits and removal separately", () => {
  const onChange = vi.fn();
  const onAdd = vi.fn();
  const fields = makeReminderFields({ onChange, onAdd });
  fields.button.click();
  expect(onAdd).toHaveBeenCalledOnce();
  expect(onChange).not.toHaveBeenCalled();
  const target = fields.container.querySelector("select")!;
  target.value = "deadline";
  target.dispatchEvent(new Event("change"));
  expect(fields.read(false)).toEqual([{ target: "deadline", amount: 1, unit: "d" }]);
  expect(onChange).toHaveBeenCalledOnce();
  fields.container.querySelector<HTMLButtonElement>(".field-summon-btn")!.click();
  expect(fields.snapshot()).toEqual([]);
  expect(onChange).toHaveBeenCalledTimes(2);
});
