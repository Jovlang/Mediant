# Browser reference

## Agenda dates

**Today** and **Tomorrow** appear beside their dates. Other days show the weekday. The first visible date in a different year includes the year. When today falls within the displayed range, its heading stays visible during search and with **Hide empty days** enabled. Select the heading to add an entry for today.

## Unsaved changes

Mediant keeps local drafts while you type in the editor. Press Escape to leave a new entry as a draft, including any unfinished shorthand. You can close an incomplete form and reopen it from **Unsaved draft** above the agenda. In static mode, load the agenda first. **Discard draft** removes the local copy. Changes already saved to the document stay in place.

If saving fails while editing, keep writing and choose **Retry** when ready. Reopening a draft or reconnecting sends nothing. Use **Save** in a recovered panel or press Enter in the title of a new entry. If the original file has changed, **Save a copy** appends a separate entry in `inbox.org`. The copy includes the edited section without descendants or the original ID and CUSTOM_ID. Check the agenda before resubmitting a capture if a response was lost.

A new entry draft remembers its project designation and selected parent. If Mediant cannot verify the parent against the saved document version, choose the destination again before saving. In static mode or while a server save is pending, a draft with a parent can include the full destination text to verify that selection.

Drafts live in IndexedDB on this browser and device. They can include private text, incomplete fields, and the original and edited section. Server drafts are scoped to the served target and filename. Static mode uses the browser's local source for version comparison. Successful saves clear the corresponding draft unless newer input remains. Clearing website data removes local drafts.

Mediant writes after a short pause, during sustained typing and when a page is hidden. An abrupt shutdown can interrupt the last write. If browser storage fails, a warning appears and drafts remain available only while the page stays open.

## Someday/Maybe

Choose **Someday/Maybe** in **Write**, the editor or the status filter. The same group in Agenda, Projects and Areas includes `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE` headings. In Norwegian, the status is **Mulighet** and the group is **Muligheter**. Editing a title, date or tag keeps the existing keyword. New entries with this status use `SOMEDAY/MAYBE`.

## Project review

Press `2` to open Projects. Click a project title to expand or collapse it. Choose **··· → Edit project** to edit it. Use Tab to reach a project and Enter to expand it. Open actions appear in **Next actions**, **Other actions**, **Later**, **Waiting for** and **Someday/Maybe** groups. Empty groups stay hidden. The **Someday/Maybe** group starts collapsed. Select its heading to show or hide those ideas. Expand **Done** and **Cancelled** separately to inspect closed actions. Press `s` to search project titles and Escape to close search. **Needs attention** filters the overview independently of Agenda. Filtering and expanding rows change only the current page.

The count includes **Next**, **Commitment** and **Waiting for** actions, even when dated. It excludes checkboxes and actions owned by subprojects. **Someday/Maybe** items have a separate count. Review uses the full outline and the current local date and time, regardless of the calendar range or active agenda filters. A future **Earliest** date or time on the action or any enclosing project postpones availability. Scheduled dates and deadlines have no effect on availability. Waiting and future work stay visible even when another action determines the review summary.

In **Execution**, choose **Explicit** for manual control, **Parallel** for all available Commitments or **Sequential** for the first open commitment in document order. In a sequence, a wait or future **Earliest** date holds later Commitments back. A repeating step keeps its place while open, even when its next scheduled date is in the future. Marking another action Next makes it independently available once its Earliest time arrives. Each subproject follows its own setting.

The agenda status filter and project groups use the same effective state. The action editor shows the saved status with a hint when the project supplies Next automatically. Changing the mode leaves the original statuses, dates and history intact.

Within each status group, the earliest scheduled start or deadline sets the action’s position. Moves and skips apply before sorting. Untimed dates precede times on the same day. Equal dates and times keep document order, as do actions without planning dates at the end of the group. Event dates have their own list.

Each deadline on a heading without a status appears under **Deadlines** in the nearest project. Select a row to edit that date, even if the heading has several deadlines. These rows have no completion control and do not affect review. Deadlines on actions stay with their actions. Each project’s own deadlines stay in its summary.

Use the project name beside an agenda item to open its project directly. Return with `1` to resume the previous agenda search and range. **··· → Show in document** opens the project’s source heading. Returning with `3` restores the project overview. External edits can invalidate these return positions.

**+ Add** opens the shared editor under the selected project with no preset status or date. Enter a title for a note, choose a status for an action, or select **+ Takes place** to enter an event date and optional time. Select the parent name and **Make a project** for a subproject. Upcoming events include one-off starts from today onward and recurring starts in the next 30 calendar days including today. The list uses effective dates after moves, omits skipped occurrences and counts a range once on its opening day. A task with an independent event can appear in both sections. Only its task status contributes to the action count.

Mediant asks for confirmation before closing a project with outstanding commitments. Actions and subprojects marked **Someday/Maybe** are excluded. An active project with only these ideas still needs attention because it lacks a next action. Reopening a completed project restores Commitment. Both operations preserve the child headings and their states. Repeating plans follow the usual completion rules.

After marking a project Done, choose **Move selected to Someday/Maybe** to move ideas out of the project. Each selected idea becomes an independent heading in the same document, including its entire subtree. Inherited tags and project membership may change. Dismiss the offer to keep all ideas in the completed project.

## Interrupted moves

Mediant checks both documents before refiling. It saves the destination before removing the original. No filesystem operation can replace two independent files atomically. A lost reply can also leave a successful move unacknowledged. Reload and check both documents before retrying.

If the server reports an interrupted move, stop writes and compare the two files. A private `.mediant-refile` file in the source directory records both paths, the destination’s before and after digests, the expected remaining source digest and a base64 backup of the original source bytes. Older records without a source path refer to `inbox.org`. Keep a backup, reconcile any duplicate or missing subtree, then remove the recovery file and reload. Further moves are blocked while the record exists.

In static mode, the browser checks both stored texts and serializes writes across tabs where Web Locks are available. Avoid simultaneous edits in browsers without Web Locks. If a move leaves a warning after reload, compare the two Org texts in local storage and reconcile them before clearing only the `mediant-refile` marker and reloading.

## Date input shorthand

In the add and edit panels, use the calendar button at the right of a date field to pick a day. The picker opens on the date in the field and keeps the time or time range when you choose another day.

On desktop the calendar starts on Monday and follows the agenda language. Select a month or type a year to jump directly. The arrow keys move by day or week, Page Up and Page Down move by month, Enter selects the focused date, and Escape closes the calendar without changing the field. Touch devices use their native date picker.

Title shorthand and the date fields accept a few shorthand forms:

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
| `mediant-group-someday` | Group Someday/Maybe by effective tag. Defaults to source order. |
| `mediant-group-waiting` | Group undated waiting tasks by name. Defaults to source order. |
| `mediant-show-time-grid` | Show guides every two hours from 08:00 through 20:00 on days with visible timed entries. Entries starting exactly on a guide replace it. Today’s grid also shows a current-time arrow that moves every minute. Off by default. |
| `mediant-hide-empty-days` | Hide days with no visible items after filtering, except today. |
| `mediant-collapse-tasks` | Keep the Tasks list collapsed. |
| `mediant-collapse-later` | Keep the Later list collapsed. Defaults to collapsed. |
| `mediant-collapse-waiting` | Keep the Waiting for list collapsed. |
| `mediant-collapse-someday` | Keep the **Someday/Maybe** list collapsed. |
| `mediant-collapse-done` | Keep the Done list collapsed. |
| `mediant-collapse-cancelled` | Keep the Cancelled list collapsed. |
| `mediant-hide-completed` | Hide completed and cancelled tasks, skipped occurrences and checked checklist rows. The Done and Cancelled filters reveal their respective tasks. |
| `mediant-hide-deadlines` | Show upcoming deadlines on calendar days instead of in the overview. |
| `mediant-month-ahead` | Show 30 days. The default is 7. |
| `mediant-push-key` | Public VAPID key for the enabled server subscription on this device. |
| `mediant-notifications` | Browser timers only. `"on"` or `"off"`, off by default. Reminders also require browser permission. |
| `mediant-locale` | `en`, `nb`, `it` or `de`. Without a saved choice, use browser language detection with English fallback. |
| `mediant-inbox.org` | Raw Inbox Org text in static mode, shared by agendas on this origin. |
| `mediant-refile` | Temporary marker while moving between the two static documents. |
| `mediant-org-source` | Raw Org text in static mode, initially empty. Server mode reads and saves files on disk. |

Preferences apply in both modes. Changing the host or port changes the origin. Copy your static Org text before clearing site data, which removes both the document and preferences.
