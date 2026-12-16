# Browser reference

## Unsaved changes

If a date or required field prevents saving, closing the panel prompts you to discard the unsaved changes. Cancel to keep editing. Correcting the field resumes autosave for an existing entry.

If a save fails or an external edit interrupts your changes, expand **Unsaved draft** to copy the latest local Org source. Invalid form values that never reached the save queue appear as a separate JSON snapshot. Copy the parts you need into the current entry and verify the result before choosing **Discard draft**. Mediant never merges or retries a rejected draft automatically.

Drafts stay in memory only. Reloading or closing the tab removes them. The browser may warn before you leave, but mobile browsers can close a tab without warning.

## Date input shorthand

Quick capture and the add and edit fields accept a few shorthand forms:

| Input        | Meaning                          |
| ------------ | -------------------------------- |
| `D` / `DD`   | Day of current or next month     |
| `D/M` or `D.M` | Day and month                    |
| `D/M/YY`     | Day, month, two-digit year       |
| `D/M/YYYY`   | Full date                        |
| `D mon`      | Day and month name, e.g. `8 jun` |
| `D mon YY` / `D mon YYYY` | Day, month name, and year |
| `tomorrow` | Next calendar day |
| `+N`         | N days from today                |
| Weekday | Next matching day, using the abbreviations below |

| Language | Monday through Sunday |
| --- | --- |
| English | `mon tue wed thu fri sat sun` |
| Norwegian | `man tir ons tor fre lør søn` |
| Italian | `lun mar mer gio ven sab dom` |
| German | `mo di mi do fr sa so` |

Weekdays and months are case-insensitive across all interface languages. Use weekdays without a period. For example, `mar` selects Tuesday and `8 mar` selects 8 March.

Days and numeric months may be one or two digits. A day-only input checks the current month and then the next month. A day and month without a year checks this year and then next year. Both can resolve to today. A weekday name always moves forward, so entering today’s weekday selects next week. Two-digit years map to 2000–2099.

Dates use local time. An explicit year allows past dates. Invalid dates such as `31/4` are rejected. The search stops after the next month or year, respectively. Use `+0` for today.

Append a time or time range as `HH:MM` or `HH:MM-HH:MM`. Use a space before the time, two digits per component and a 24-hour clock, for example `15 des 09:00-10:30`. A time by itself uses today in regular date fields and the original occurrence date in the move field.

Month name tokens are recognised in all four languages regardless of the active locale:

| Month     | English | Norwegian | Italian | German |
| --------- | ------- | --------- | ------- | ------ |
| January   | `jan`   | `jan.`    | `gen`   | `jan`  |
| February  | `feb`   | `feb.`    | `feb`   | `feb`  |
| March     | `mar`   | `mars`    | `mar`   | `mär`  |
| April     | `apr`   | `apr.`    | `apr`   | `apr`  |
| May       | `may`   | `mai`     | `mag`   | `mai`  |
| June      | `jun`   | `juni`    | `giu`   | `jun`  |
| July      | `jul`   | `juli`    | `lug`   | `jul`  |
| August    | `aug`   | `aug.`    | `ago`   | `aug`  |
| September | `sep`   | `sep.`    | `set`   | `sep`  |
| October   | `oct`   | `okt.`    | `ott`   | `okt`  |
| November  | `nov`   | `nov.`    | `nov`   | `nov`  |
| December  | `dec`   | `des.`    | `dic`   | `dez`  |

Month abbreviations accept an optional trailing dot. German `mär` and `mar` both match March after diacritic stripping.

## Local storage

Values are strings scoped to the browser origin. The five display preferences accept `"true"` or `"false"` and default to false. The table describes the enabled state.

| Key | Value or effect |
| --- | --- |
| `mediant-hide-tags` | Hide tag labels while retaining active filters. |
| `mediant-hide-empty-days` | Hide days with no visible items after filtering. |
| `mediant-collapse-tasks` | Keep the Tasks list collapsed. |
| `mediant-collapse-waiting` | Keep the Waiting list collapsed. |
| `mediant-collapse-someday` | Keep the Someday list collapsed. |
| `mediant-hide-completed` | Hide completed and cancelled tasks, skipped occurrences and checked checklist rows. The Done and Cancelled filters reveal their respective tasks. |
| `mediant-hide-deadlines` | Show upcoming deadlines on calendar days instead of in the overview. |
| `mediant-month-ahead` | Show 30 days. The default is 7. |
| `mediant-push-key` | Public VAPID key for the enabled server subscription on this device. |
| `mediant-notifications` | Browser timers only. `"on"` or `"off"`, off by default. Reminders also require browser permission. |
| `mediant-locale` | `en`, `nb`, `it` or `de`. Without a saved choice, use browser language detection with English fallback. |
| `mediant-org-source` | Raw Org text in static mode, initially empty. Server mode reads and saves files on disk. |

Preferences apply in both modes. Changing the host or port changes the origin. Copy your static Org text before clearing site data, which removes both the document and preferences.
