# Emacs capture templates

The bundled capture templates let you add entries to inbox.org from anywhere in Emacs using the standard `org-capture` interface (`M-x org-capture`).

Set `org-directory` before loading [the templates](../elisp/mediant-capture-templates.el). They resolve `inbox.org` under that directory when `org-capture` loads, or immediately if it is already loaded.

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(load "mediant-capture-templates")
```

Choose a key, answer the prompts, then type the title at the cursor. Finish with `C-c C-c` or cancel with `C-c C-k`.

To register all three **Someday/Maybe** keywords in Emacs, add `#+TODO: NEXT TODO WAITING SOMEDAY/MAYBE MAYBE SOMEDAY | DONE CANCELLED` near the top of each relevant Org file. Mediant recognises `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE` automatically and treats them identically. You can mix them freely. In Emacs’s own global TODO list, putting `todo-state-up` first in the `todo` entry of `org-agenda-sorting-strategy` sorts open tasks by this keyword order.

All templates append top-level headings to `inbox.org`.

| Key | Name                        | Planning |
| --- | --------------------------- | -------- |
| `t` | Task                         | none |
| `d` | Task with deadline           | `DEADLINE:` |
| `s` | Scheduled task               | `SCHEDULED:` |
| `b` | Scheduled task with deadline | `DEADLINE: … SCHEDULED:` |
| `e` | Event                        | standalone active timestamp |
| `w` | Weekly event                 | repeating timestamp (`+1w`) |
| `m` | Monthly event                | repeating timestamp (`+1m`) |
| `y` | Yearly event                 | repeating timestamp (`+1y`) |

All task templates (`t`, `d`, `s`, and `b`) ask for a status first. Press Enter to accept `TODO`, or choose `NEXT`, `WAITING`, `SOMEDAY/MAYBE`, `DONE`, or `CANCELLED`. The completion list labels `SOMEDAY/MAYBE` as **Someday/Maybe**. Choosing it writes `SOMEDAY/MAYBE` in the new heading. Each date prompt uses `org-read-date` to produce a timestamp in the format Mediant expects.

For `b`, enter the deadline first and the scheduled date second. Both planning fields share one line. Event templates skip the status prompt. Dates can include a start time and an optional end time. This example shows a weekly event.

```org
* Rehearsal
<2026-12-15 Tue 18:00-20:00 +1w>
```
