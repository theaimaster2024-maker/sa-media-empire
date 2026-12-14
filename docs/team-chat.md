# Team chat

There is no Chat entry in the menu. The chat shows where the work is:
- Owner: on each person's page (`#/system/<person id>`), and the Team room on his own page or through "Team chat" on the Task board.
- Managers: the "Messages" card on Home, with a tab for the owner, the Team room and the other managers.
- `#/chat` still opens the full page with the list of chats.

## What a message can be
- Text. Enter sends, Shift and Enter makes a new line. Links become clickable.
- Photos: pick them with the photo button or paste a copied image into the message box. Large photos are made smaller before upload. Text typed with a photo becomes its caption.
- A voice message: press the microphone, press Stop, then send. Five minutes at most.
- You can delete your own messages; a deleted photo or voice message is also removed from storage.

## Who reads what
- Team room: the owner and managers.
- Private chat: only its two people. The owner cannot read a private chat between two managers.
- Files are in the private bucket `chat-files`, readable only by people who can read the message.

## Data
`chat_messages` (`to_id` null = team room; `kind` text, image or audio; `file_path`) and `chat_reads` (last seen message id per chat). Rules in `supabase/sql/team-chat.sql`.

## Code
`chat.js`, styles at the end of `app.css` (`.ct-*`). The chat always draws into the element with id `ct-thread`. New messages come through Supabase Realtime, with a check every 12 seconds as a fallback. `ctStart()` is called once after sign-in from `app.js`.
