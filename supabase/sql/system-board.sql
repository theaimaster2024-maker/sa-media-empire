-- System board (applied 2026-12-15, migration system_board).
-- sys_items: one task, meeting or upload slot. Either a single day (on_date) or every week (weekday, 0 = Sunday).
--   people = the profile ids it belongs to. Only the owner adds, changes or deletes items.
-- sys_done: a person ticking an item for one date. Each person ticks only for themselves.
-- sys_notices: short notes from the owner. to_ids empty = the whole team.
-- sys_notice_reads: who has pressed "Got it".
-- Owner sees everything. A manager sees only items and notices addressed to them.

create table public.sys_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'task' check (kind in ('task','meeting','upload')),
  title text not null check (char_length(title) between 1 and 200),
  note text check (note is null or char_length(note) <= 2000),
  people uuid[] not null check (cardinality(people) between 1 and 20),
  on_date date,
  weekday smallint check (weekday between 0 and 6),
  starts_from date,
  ends_on date,
  start_time time,
  duration_min smallint check (duration_min between 5 and 600),
  channel_id uuid references public.upload_channels(id) on delete set null,
  link text check (link is null or char_length(link) <= 500),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint sys_items_one_day_or_weekly check ((on_date is not null) <> (weekday is not null))
);
create index sys_items_people on public.sys_items using gin (people);
create index sys_items_on_date on public.sys_items (on_date);

create table public.sys_done (
  item_id uuid not null references public.sys_items(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  on_date date not null,
  done_at timestamptz not null default now(),
  primary key (item_id, user_id, on_date)
);
create index sys_done_on_date on public.sys_done (on_date);

create table public.sys_notices (
  id uuid primary key default gen_random_uuid(),
  body text not null check (char_length(body) between 1 and 2000),
  to_ids uuid[] not null default '{}',
  pinned boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.sys_notice_reads (
  notice_id uuid not null references public.sys_notices(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notice_id, user_id)
);

alter table public.sys_items enable row level security;
alter table public.sys_done enable row level security;
alter table public.sys_notices enable row level security;
alter table public.sys_notice_reads enable row level security;

create policy sys_items_read on public.sys_items for select to authenticated
  using ((select public.is_owner()) or (select auth.uid()) = any (people));
create policy sys_items_owner_insert on public.sys_items for insert to authenticated
  with check ((select public.is_owner()));
create policy sys_items_owner_update on public.sys_items for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy sys_items_owner_delete on public.sys_items for delete to authenticated
  using ((select public.is_owner()));

create policy sys_done_read on public.sys_done for select to authenticated
  using ((select public.is_owner()) or user_id = (select auth.uid()));
create policy sys_done_tick_own on public.sys_done for insert to authenticated
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.sys_items i where i.id = item_id and (select auth.uid()) = any (i.people)));
create policy sys_done_untick_own on public.sys_done for delete to authenticated
  using (user_id = (select auth.uid()));

create policy sys_notices_read on public.sys_notices for select to authenticated
  using ((select public.is_owner()) or cardinality(to_ids) = 0 or (select auth.uid()) = any (to_ids));
create policy sys_notices_owner_insert on public.sys_notices for insert to authenticated
  with check ((select public.is_owner()));
create policy sys_notices_owner_update on public.sys_notices for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy sys_notices_owner_delete on public.sys_notices for delete to authenticated
  using ((select public.is_owner()));

create policy sys_notice_reads_read on public.sys_notice_reads for select to authenticated
  using ((select public.is_owner()) or user_id = (select auth.uid()));
create policy sys_notice_reads_mark_own on public.sys_notice_reads for insert to authenticated
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.sys_notices n where n.id = notice_id));

revoke all on public.sys_items, public.sys_done, public.sys_notices, public.sys_notice_reads from anon;

-- 2026-12-15 (migration task_board_weekdays): a repeating item can fall on several days of the week.
alter table public.sys_items add column weekdays smallint[]
  check (weekdays is null or (cardinality(weekdays) between 1 and 7 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]));
update public.sys_items set weekdays = array[weekday] where weekday is not null;
alter table public.sys_items drop constraint sys_items_one_day_or_weekly;
alter table public.sys_items add constraint sys_items_one_day_or_weekly
  check ((on_date is not null) <> (weekday is not null or weekdays is not null));

-- 2026-12-15 (migration people_pages_and_chat_files), the Task board part:
-- photos on profiles; managers add, change and delete tasks they made for themselves;
-- a notice stays while the work it is linked to runs, and a reader can hide it or turn it into a task.
alter table public.profiles add column if not exists photo_url text check (photo_url is null or char_length(photo_url) <= 500);

create policy sys_items_self_insert on public.sys_items for insert to authenticated
  with check ((select public.is_team_member()) and created_by = (select auth.uid())
    and people = array[(select auth.uid())] and kind in ('task','upload'));
create policy sys_items_self_update on public.sys_items for update to authenticated
  using (created_by = (select auth.uid()) and people = array[(select auth.uid())])
  with check (created_by = (select auth.uid()) and people = array[(select auth.uid())] and kind in ('task','upload'));
create policy sys_items_self_delete on public.sys_items for delete to authenticated
  using (created_by = (select auth.uid()) and people = array[(select auth.uid())]);

alter table public.sys_notices add column ends_on date, add column item_ids uuid[] not null default '{}';
alter table public.sys_notice_reads add column hidden boolean not null default false,
  add column task_id uuid references public.sys_items(id) on delete set null;
create policy sys_notice_reads_update_own on public.sys_notice_reads for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 2026-12-15 (migration task_board_move_one_day): move one day's occurrence to another day.
-- sys_moves(item_id, from_date -> to_date): that day's occurrence shows on to_date instead. The weekly pattern
-- does not change. The owner moves anything; a manager moves only a task or upload that is theirs alone.
create table public.sys_moves (
  item_id uuid not null references public.sys_items(id) on delete cascade,
  from_date date not null,
  to_date date not null,
  moved_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (item_id, from_date),
  check (to_date <> from_date)
);
create index sys_moves_to on public.sys_moves (to_date);
alter table public.sys_moves enable row level security;
create or replace function public.sys_can_move(p_item uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'owner')
      or exists (select 1 from public.sys_items i where i.id = p_item and i.kind <> 'meeting'
                 and i.people = array[(select auth.uid())])
$$;
revoke all on function public.sys_can_move(uuid) from public, anon;
grant execute on function public.sys_can_move(uuid) to authenticated;
create policy sys_moves_read on public.sys_moves for select to authenticated
  using ((select public.is_owner()) or exists (select 1 from public.sys_items i where i.id = item_id and (select auth.uid()) = any (i.people)));
create policy sys_moves_insert on public.sys_moves for insert to authenticated with check (public.sys_can_move(item_id));
create policy sys_moves_update on public.sys_moves for update to authenticated using (public.sys_can_move(item_id)) with check (public.sys_can_move(item_id));
create policy sys_moves_delete on public.sys_moves for delete to authenticated using (public.sys_can_move(item_id));
revoke all on public.sys_moves from anon;
