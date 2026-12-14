-- Team chat (applied 2026-12-15, migration team_chat).
-- chat_messages: to_id null = the team room; otherwise a private chat between sender_id and to_id.
--   The team room is read by every owner or manager. A private chat is read only by its two people
--   (the owner cannot read a private chat between two managers). People delete only their own messages.
-- chat_reads: per person, the id of the last message they have seen in each chat (peer = 'team' or a profile id).
-- chat_messages is in the supabase_realtime publication so new messages arrive live.

create or replace function public.is_team_member()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.profiles where id = (select auth.uid()) and role in ('owner','manager')) $$;
revoke all on function public.is_team_member() from public, anon;
grant execute on function public.is_team_member() to authenticated;

create table public.chat_messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  to_id uuid references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  check (to_id is null or to_id <> sender_id)
);
create index chat_messages_to on public.chat_messages (to_id, id);
create index chat_messages_sender on public.chat_messages (sender_id, id);

create table public.chat_reads (
  user_id uuid not null references public.profiles(id) on delete cascade,
  peer text not null check (char_length(peer) between 1 and 40),
  last_read_id bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, peer)
);

alter table public.chat_messages enable row level security;
alter table public.chat_reads enable row level security;

create policy chat_messages_read on public.chat_messages for select to authenticated
  using ((select public.is_team_member()) and (to_id is null or sender_id = (select auth.uid()) or to_id = (select auth.uid())));
create policy chat_messages_send on public.chat_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and (select public.is_team_member())
    and (to_id is null or exists (select 1 from public.profiles p where p.id = to_id and p.role in ('owner','manager'))));
create policy chat_messages_delete_own on public.chat_messages for delete to authenticated
  using (sender_id = (select auth.uid()));

create policy chat_reads_own_select on public.chat_reads for select to authenticated using (user_id = (select auth.uid()));
create policy chat_reads_own_insert on public.chat_reads for insert to authenticated with check (user_id = (select auth.uid()));
create policy chat_reads_own_update on public.chat_reads for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.chat_messages, public.chat_reads from anon;
alter publication supabase_realtime add table public.chat_messages;

-- 2026-12-15 (migration people_pages_and_chat_files), the chat part: photos and voice notes.
-- A message is text, or an image or audio file in the private bucket "chat-files" under the sender's own folder.
-- A file can be read by its uploader and by anyone who can read a message that points to it.
alter table public.chat_messages add column kind text not null default 'text' check (kind in ('text','image','audio')),
  add column file_path text;
alter table public.chat_messages alter column body drop not null;
alter table public.chat_messages drop constraint chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_content check (
  (body is null or char_length(body) between 1 and 4000)
  and ((kind = 'text' and body is not null and file_path is null)
    or (kind in ('image','audio') and file_path is not null and char_length(file_path) <= 300
        and file_path like sender_id::text || '/%')));
create index chat_messages_file on public.chat_messages (file_path) where file_path is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files', 'chat-files', false, 15728640,
  array['image/png','image/jpeg','image/webp','image/gif','audio/webm','audio/mp4','audio/ogg','audio/mpeg'])
on conflict (id) do nothing;
create policy chat_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and (select public.is_team_member())
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy chat_files_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.chat_messages m where m.file_path = name)));
create policy chat_files_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 2026-12-15 (migration chat_private_only_with_owner): private chats are only between the owner and one manager.
drop policy chat_messages_send on public.chat_messages;
create policy chat_messages_send on public.chat_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and (select public.is_team_member())
    and (to_id is null
      or ((select public.is_owner()) and exists (select 1 from public.profiles p where p.id = to_id and p.role = 'manager'))
      or exists (select 1 from public.profiles p where p.id = to_id and p.role = 'owner')));
