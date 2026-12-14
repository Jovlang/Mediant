# Emacs capture templates

The bundled capture templates let you add entries to Mediant.org from anywhere in Emacs using the standard `org-capture` interface (`M-x org-capture`).

Set `org-directory` before loading [the templates](../elisp/mediant-capture-templates.el). They resolve `Mediant.org` under that directory when `org-capture` loads, or immediately if it is already loaded.

```elisp
(add-to-list 'load-path "/path/to/Mediant/elisp")
(load "mediant-capture-templates")
```

Choose a key, answer the prompts, then type the title at the cursor. Finish with `C-c C-c` or cancel with `C-c C-k`.

For Emacs Org to recognise the same task statuses, add `#+TODO: NEXT TODO WAITING SOMEDAY | DONE CANCELLED` near the top of each relevant Org file. This is an optional Org setting. Mediant recognises the six keywords automatically. In Emacs’s own global TODO list, putting `todo-state-up` first in the `todo` entry of `org-agenda-sorting-strategy` sorts open tasks by this keyword order.

The templates registered are:

| Key | Name                        | Target section | Planning |
| --- | --------------------------- | -------------- | -------- |
| `t` | Task                         | Tasks         | none |
| `d` | Task with deadline           | Tasks         | `DEADLINE:` |
| `s` | Scheduled task               | Tasks         | `SCHEDULED:` |
| `b` | Scheduled task with deadline | Tasks         | `DEADLINE: … SCHEDULED:` |
| `e` | Event                        | Events        | standalone active timestamp |
| `w` | Weekly event                 | Events        | repeating timestamp (`+1w`) |
| `m` | Monthly event                | Events        | repeating timestamp (`+1m`) |
| `y` | Yearly event                 | Events        | repeating timestamp (`+1y`) |

All task templates (`t`, `d`, `s`, and `b`) ask for a status first. Press Enter to accept `TODO`, or choose `NEXT`, `WAITING`, `SOMEDAY`, `DONE`, or `CANCELLED`. Each date prompt uses `org-read-date` to produce a timestamp in the format Mediant expects.

For `b`, enter the deadline first and the scheduled date second. Both planning fields share one line. Event templates skip the status prompt. Dates can include a start time and an optional end time. For example, a weekly event under `* Events` can look like this:

```org
** Rehearsal
<2026-12-15 Tue 18:00-20:00 +1w>
```
