# Team chat

There is no Chat entry in the menu. The chat shows where the work is:
- Owner: on each person's page (`#/system/<person id>`), and the Team room on his own page or through "Team chat" on the Task board.
- Managers: the "Messages" panel beside Home, with a tab for the owner and one for the Team room.
- `#/chat` still opens the full page with the list of chats.

## What a message can be
- Text. Enter sends, Shift and Enter makes a new line. Links become clickable.
- Photos: pick them with the photo button or paste a copied image into the message box. Large photos are made smaller before upload. Text typed with a photo becomes its caption.
- A voice message: press the microphone, press Stop, then send. Five minutes at most.
- You can delete your own messages; a deleted photo or voice message is also removed from storage.

## Who reads what
- Team room: the owner and managers.
- Private chat: only between the owner and one manager, and only those two read it. Managers do not have private chats with each other; they talk in the Team room.
- Files are in the private bucket `chat-files`, readable only by people who can read the message.

## Data
`chat_messages` (`to_id` null = team room; `kind` text, image or audio; `file_path`) and `chat_reads` (last seen message id per chat). Rules in `supabase/sql/team-chat.sql`.

## Code
`chat.js`, styles at the end of `app.css` (`.ct-*`). The chat always draws into the element with id `ct-thread`. New messages come through Supabase Realtime, with a check every 12 seconds as a fallback. `ctStart()` is called once after sign-in from `app.js`.

## Minimize (15 Dec 2026)

The side chat on a person page and on the managers' Home has a minimize button. Minimized, the panel folds into a
"Messages" button at the bottom right with the unread count, and the page takes the full width. The choice is kept per
browser (`localStorage` key `sa-chat-min`). While minimized, new messages are not marked as read.
