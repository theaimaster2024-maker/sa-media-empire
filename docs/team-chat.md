# Team chat

`#/chat`, for the owner and managers.

- **Team** room: everyone on the team reads and writes.
- **Private chats**: one per pair of people. Only those two can read it; the owner cannot read a private chat between two managers.
- Enter sends, Shift and Enter makes a new line. Links become clickable. You can delete your own messages.
- Unread counts show per chat and as a badge on Chat in the menu. A toast announces a new message when you are on another page or in another chat.

## Data
`chat_messages` (`to_id` null = team room) and `chat_reads` (last seen message id per chat). Rules in `supabase/sql/team-chat.sql`.

## Code
`chat.js`, styles at the end of `app.css` (`.ct-*`). New messages come through Supabase Realtime, with a check every 12 seconds as a fallback. `ctStart()` is called once after sign-in from `app.js`.
