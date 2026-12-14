# Task board

Who does what, on which day.

## Owner
- `#/system`: one row per person, one column per day, Monday to Sunday. Sunday is the day off. Wednesday to Saturday are upload days. Each person's card shows their photo and opens their page.
- `#/system/<person id>`: one person. Their channels, running tasks and meetings, this week, the notices sent to them, and the chat with them. "Give a task", "Add meeting" and "Send a notice" are preset to that person. The owner's own page shows the Team chat.
- Three kinds of item: task, meeting, upload. Each is for one day or repeats every week on the days you pick, with an optional "Stop after" date.
- Adding a task for someone can also send them a notice. Each person gets their own notice, so nobody reads about someone else's work.

## Managers: Home
- "From <owner>": notices for them. A notice stays after "Got it" while the task it is linked to is running, then goes away by itself. They can remove it, or press "Make it my task" to turn it into a task on their own week (the notice then goes away).
- "Your week": today's items with tick boxes, then the seven days. "Add my own task" adds a task only for themselves; they can change or delete only tasks they added.
- The page opens with their photo and a line of what waits today. "Today" comes first, with a ring showing how many tasks are ticked.
- "Messages" sits beside the page: the chat with the owner and the Team room.
- Managers see only items and notices addressed to them.

## Reminders
One badge in the menu: on Home for a manager, on Task board for the owner. It counts tasks left to tick (today and earlier this week), unread notices and unread chat messages. An unticked task from an earlier day is marked "Not done", on the owner's board too.

## Data
`sys_items`, `sys_done`, `sys_notices`, `sys_notice_reads`, and `profiles.photo_url` (photos are in `img/team/`). Rules are in `supabase/sql/system-board.sql`.
A repeating item has `weekdays` (array, 0 = Sunday), `starts_from` and optional `ends_on`; a one-day item has `on_date`. `sys_notices.item_ids` links a notice to tasks; `sys_notice_reads.hidden` and `.task_id` record what the reader did with it.

## Code
`system.js` (board, person page, dialogs, Home block, the menu badge), styles at the end of `app.css` (`.sy-*`, `.sp-*`).
