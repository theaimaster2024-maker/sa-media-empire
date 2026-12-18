-- Topic Notebook (18 Dec 2026). See docs/topic-notebook.md.
-- The written memory of the weekly topic meeting, one channel at a time. Claude does not remember earlier
-- chats, so every session starts by reading this notebook and ends by writing to it.
--   kind 'brief' : one per channel, the standing facts (target audience, schedule, how success is measured)
--   kind 'week'  : one per weekly meeting (what was discussed, decided, chosen, learned)
--   kind 'note'  : a short note anyone on the team adds from the page

create table if not exists public.ca_notebook (
  id bigint generated always as identity primary key,
  channel_id text not null,                 -- YouTube channel id (UC...)
  channel_name text,
  kind text not null default 'week' check (kind in ('brief', 'week', 'note')),
  week_of date not null,                    -- Monday of the week the entry belongs to
  title text,
  summary text,
  discussed jsonb not null default '[]'::jsonb,       -- ["..."]
  decisions jsonb not null default '[]'::jsonb,       -- ["..."]
  picks jsonb not null default '[]'::jsonb,           -- [{title, day, why, measure, result}]
  learnings jsonb not null default '[]'::jsonb,       -- ["..."]
  open_questions jsonb not null default '[]'::jsonb,  -- ["..."]
  source text not null default 'team',      -- 'claude' or 'team'
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ca_notebook_channel_week on public.ca_notebook (channel_id, week_of desc, id desc);
create unique index if not exists ca_notebook_one_brief on public.ca_notebook (channel_id) where kind = 'brief';
alter table public.ca_notebook enable row level security;
drop policy if exists "team reads" on public.ca_notebook;
create policy "team reads" on public.ca_notebook for select using (public.ca_is_team());

create or replace function public.ca_notebook_list(p_channel text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cid text := nullif(p_channel, '');
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  if cid is null then select channel_id into cid from ca_notebook group by channel_id order by max(updated_at) desc limit 1; end if;
  return jsonb_build_object(
    'channel', cid,
    'channels', coalesce((select jsonb_agg(jsonb_build_object('id', x.channel_id, 'name', x.name, 'entries', x.n) order by x.name)
      from (select channel_id, max(channel_name) as name, count(*) filter (where kind <> 'brief') as n from ca_notebook group by channel_id) x), '[]'::jsonb),
    'brief', (select to_jsonb(b) from ca_notebook b where b.channel_id = cid and b.kind = 'brief'),
    'entries', coalesce((select jsonb_agg(to_jsonb(e) order by e.week_of desc, e.id desc) from ca_notebook e where e.channel_id = cid and e.kind <> 'brief'), '[]'::jsonb));
end $$;

-- Insert (no id) or update (id). On update only the keys present in body change.
create or replace function public.ca_notebook_save(body jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare rid bigint := nullif(body->>'id', '')::bigint;
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  if rid is not null then
    update ca_notebook set
      title = case when body ? 'title' then body->>'title' else title end,
      summary = case when body ? 'summary' then body->>'summary' else summary end,
      discussed = coalesce(body->'discussed', discussed), decisions = coalesce(body->'decisions', decisions),
      picks = coalesce(body->'picks', picks), learnings = coalesce(body->'learnings', learnings),
      open_questions = coalesce(body->'open_questions', open_questions), updated_at = now()
    where id = rid;
    if not found then raise exception 'Entry not found'; end if;
    return rid;
  end if;
  if coalesce(body->>'channel_id', '') = '' then raise exception 'channel_id is required'; end if;
  insert into ca_notebook (channel_id, channel_name, kind, week_of, title, summary, discussed, decisions, picks, learnings, open_questions, source, created_by)
  values (body->>'channel_id',
    coalesce(nullif(body->>'channel_name', ''), (select max(channel_name) from ca_notebook where channel_id = body->>'channel_id')),
    coalesce(nullif(body->>'kind', ''), 'week'),
    coalesce(nullif(body->>'week_of', '')::date, date_trunc('week', now() at time zone 'Asia/Dhaka')::date),
    body->>'title', body->>'summary',
    coalesce(body->'discussed', '[]'::jsonb), coalesce(body->'decisions', '[]'::jsonb), coalesce(body->'picks', '[]'::jsonb),
    coalesce(body->'learnings', '[]'::jsonb), coalesce(body->'open_questions', '[]'::jsonb),
    coalesce(nullif(body->>'source', ''), 'team'), auth.uid())
  on conflict (channel_id) where kind = 'brief' do update set
    title = excluded.title, summary = excluded.summary, discussed = excluded.discussed, decisions = excluded.decisions,
    picks = excluded.picks, learnings = excluded.learnings, open_questions = excluded.open_questions, updated_at = now()
  returning id into rid;
  return rid;
end $$;

-- Only notes added from the page can be deleted there; weekly entries and the brief stay as the record.
create or replace function public.ca_notebook_delete(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  delete from ca_notebook where id = p_id and kind = 'note';
  if not found then raise exception 'Only notes can be deleted'; end if;
end $$;

revoke all on function public.ca_notebook_list(text) from public, anon;
revoke all on function public.ca_notebook_save(jsonb) from public, anon;
revoke all on function public.ca_notebook_delete(bigint) from public, anon;
grant execute on function public.ca_notebook_list(text) to authenticated, service_role;
grant execute on function public.ca_notebook_save(jsonb) to authenticated, service_role;
grant execute on function public.ca_notebook_delete(bigint) to authenticated, service_role;

-- Compact read for Claude (added the same day). See the migration topic_notebook_compact_read:
--   ca_notebook.digest text  : two or three short lines per week
--   ca_notebook_read(p_channel, p_full default 2) : brief + lessons, newest p_full weeks in full, older weeks as
--   digest + picks and results only, team notes from the last 45 days. ca_notebook_save also stores digest.
