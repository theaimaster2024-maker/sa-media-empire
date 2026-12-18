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

## Daily brief, reminders and moving one day (15 Dec 2026)

- **Daily brief.** The first time someone opens the app each day, a dialog lists their day: meetings with times, tasks with
  the channel, and tasks not done from earlier in the week. The owner also sees one line per manager. It shows once a day
  per browser (`localStorage` key `sa-brief-<user id>`), and not on a day with nothing on it.
- **Reminders.** A toast appears about ten minutes before a meeting (checked every two minutes while the app is open).
  "Remind me on this computer" in the brief asks for the browser's notification permission; with it, meeting reminders,
  new notices and new chat messages also show as a desktop notification when the tab is in the background. The app has to
  be open in a tab: there is no push when it is closed.
- **Move just one day.** Open a task from a day and use "Only <day>: Move just this one". That day's occurrence shows on the
  new day with a "moved from" label; the weekly pattern is untouched. "Put it back" undoes it. The owner can move anything.
  A manager can move a task or upload that is theirs alone, not a meeting and not shared work. Stored in `sys_moves`.

## Calendar look (15 Dec 2026)

- **Week grid (owner) and week strip (everyone)** share one day header (short day name, large numeral, today in a teal
  circle) and one event card. The day off gets a slim column when nothing is on it.
- **Event card.** One icon, a short meta line (time or channel) and a one-line title. The icon comes from the kind
  (meeting, upload) and, for tasks, from words in the title (`SYS_ICONS` in `system.js`: post, poll, video, report…).
  A late task turns rose; a done task shows a check.
- **Details on press.** Pressing a card opens its details for everyone (day, time, repeat, who, status, note, link,
  "move just this one"). "Mark as done" is there for your own tasks; "Edit" is there for whoever may change the item.
  In the narrow week strip the tick lives in the details and in the Today list; the owner's grid keeps a one-press tick.
- The sideways scroll position is kept across redraws, and on first draw today is scrolled into view (phones).

## Laptop widths (15 Dec 2026)

- The chat stays beside the person page and the managers' Home down to 1101px wide (it was 1281px); its width shrinks
  with the window (`clamp(310px,27vw,410px)`). At 1100px and below it moves under the page.
- Between 641px and 1400px the week grid uses narrower columns so the whole week fits a 1280px laptop without sideways
  scrolling; other people's status circles and the meeting avatars are hidden there (the card icon still shows done or late).
- The signed-in owner's own row in the grid has a taller minimum height and an always-visible add button.
- The calendar now sizes itself with container queries (`.sy-scroll` is the container `cal`), so the whole week stays
  visible at any browser zoom from about 1200px of window width up: the grid tightens under 1100px of room, and the week
  strip turns fluid between 500 and 760px of room. Phones still scroll sideways, starting at today.

## Drag a card to another day (15 Dec 2026)

- A card can be dragged to another day in the same person's row (week grid) or column (week strip). It moves only that
  day's occurrence, the same as "Move just this one" (`sys_moves`); dropping it back on its usual day removes the move.
- Who can drag what follows `sysCanMove`: the owner anything, a manager only a task or upload that is theirs alone.
  Past days are not drop targets. Touch screens keep using "Move just this one" in the details.

## Channel logos (15 Dec 2026)

- A card for a channel shows the channel's small round logo beside its name (`upload_channels.photo_url`; a channel with
  no photo shows its first letter on its colour). The same tag is used in the Today list, the details, the day's brief
  and the running-work list. In the tight week strip only the logo is shown.

## Meetings can be marked as done (18 Dec 2026)

A meeting now has the same tick as a task: on the owner's grid, in the Today list, and as "Mark as done" in its details.
Each person ticks it for themselves. Meetings still do not count in the progress numbers and never show as "Not done".
