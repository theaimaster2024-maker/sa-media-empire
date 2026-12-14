# Task board

Who does what, on which day.

## Owner: `#/system`
- One row per person, one column per day, Monday to Sunday. Sunday is the day off. Wednesday to Saturday are upload days.
- Three kinds of item: task, meeting, upload. Each is for one day or repeats every week on the days you pick (for example every day, Monday to Saturday).
- The owner adds, edits and deletes items, and can tick only their own.
- Notices: a short note to everyone or to chosen people. The board shows who has read it.

## Managers: Home
- "From <owner>": unread and pinned notices, with a "Got it" button.
- "Your week": today's items with tick boxes, then the seven days.
- Managers see only items and notices addressed to them, and cannot add or change items.

## Data
`sys_items`, `sys_done`, `sys_notices`, `sys_notice_reads`. Rules are in `supabase/sql/system-board.sql`.
A repeating item has `weekdays` (array, 0 = Sunday) and `starts_from`; a one-day item has `on_date`. The old single `weekday` column is still read for rows written before `weekdays` existed.

## Code
`system.js` (page, dialogs, Home block), styles at the end of `app.css` (`.sy-*`).

## Reminders
The menu shows a badge: for a manager on Home (tasks left to tick today and earlier this week, plus unread notices), for the owner on Task board. A task from an earlier day that is still unticked is marked "Not done".
