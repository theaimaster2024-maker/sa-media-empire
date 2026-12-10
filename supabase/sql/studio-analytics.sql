-- Private YouTube Studio data (YouTube Analytics API), owner only (applied 2026-12-10).
-- A channel is connected once through app.samediaempire.com/studio-connect.html (Google "Allow", read-only).
-- The studio-analytics edge function keeps the refresh token in studio_tokens (service role only)
-- and refreshes the numbers once a day.

create table if not exists public.studio_channels(
  yt_channel_id text primary key,
  title text,
  connected_at timestamptz not null default now(),
  last_run_at timestamptz,
  last_error text
);
create table if not exists public.studio_tokens(
  yt_channel_id text primary key references public.studio_channels(yt_channel_id) on delete cascade,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.studio_oauth_states(
  state text primary key,
  created_at timestamptz not null default now()
);
create table if not exists public.studio_link_key(
  id integer primary key default 1 check (id = 1),
  key text not null
);
create table if not exists public.studio_daily(
  yt_channel_id text not null references public.studio_channels(yt_channel_id) on delete cascade,
  day date not null,
  views bigint, watch_minutes bigint, avg_view_sec numeric, avg_view_pct numeric,
  subs_gained integer, subs_lost integer, likes integer, comments integer, shares integer,
  primary key(yt_channel_id, day)
);
create table if not exists public.studio_videos(
  yt_channel_id text not null references public.studio_channels(yt_channel_id) on delete cascade,
  video_id text not null,
  title text, published date, duration text,
  views bigint, watch_minutes bigint, avg_view_sec numeric, avg_view_pct numeric,
  subs_gained integer, likes integer, comments integer,
  impressions bigint, ctr numeric,
  period_end date,
  primary key(yt_channel_id, video_id)
);
create table if not exists public.studio_breakdown(
  yt_channel_id text not null references public.studio_channels(yt_channel_id) on delete cascade,
  kind text not null check (kind in ('traffic','search')),
  label text not null,
  views bigint, watch_minutes bigint,
  period_end date,
  primary key(yt_channel_id, kind, label)
);

create table if not exists public.studio_audience(
  yt_channel_id text not null references public.studio_channels(yt_channel_id) on delete cascade,
  kind text not null check (kind in ('country','age_gender','device')),
  label text not null,
  value numeric, extra numeric,
  period_end date,
  primary key(yt_channel_id, kind, label)
);
create table if not exists public.studio_retention(
  yt_channel_id text not null references public.studio_channels(yt_channel_id) on delete cascade,
  video_id text not null,
  ratio numeric not null,
  watch_ratio numeric, relative_perf numeric,
  primary key(yt_channel_id, video_id, ratio)
);

alter table public.studio_channels enable row level security;
alter table public.studio_audience enable row level security;
alter table public.studio_retention enable row level security;
alter table public.studio_tokens enable row level security;
alter table public.studio_oauth_states enable row level security;
alter table public.studio_link_key enable row level security;
alter table public.studio_daily enable row level security;
alter table public.studio_videos enable row level security;
alter table public.studio_breakdown enable row level security;

-- Tokens and OAuth states: no policies, so only the service role (edge function) can touch them.
create policy studio_channels_owner_read on public.studio_channels for select to authenticated
  using (exists(select 1 from public.profiles where id=(select auth.uid()) and role='owner'));
create policy studio_daily_owner_read on public.studio_daily for select to authenticated
  using (exists(select 1 from public.profiles where id=(select auth.uid()) and role='owner'));
create policy studio_videos_owner_read on public.studio_videos for select to authenticated
  using (exists(select 1 from public.profiles where id=(select auth.uid()) and role='owner'));
create policy studio_breakdown_owner_read on public.studio_breakdown for select to authenticated
  using (exists(select 1 from public.profiles where id=(select auth.uid()) and role='owner'));

create policy studio_audience_owner_read on public.studio_audience for select to authenticated
  using (exists(select 1 from public.profiles where id=(select auth.uid()) and role='owner'));
create policy studio_retention_owner_read on public.studio_retention for select to authenticated
  using (exists(select 1 from public.profiles where id=(select auth.uid()) and role='owner'));

-- One compact JSON brief per channel, so Claude can read a channel's whole picture in one small query:
--   select public.studio_brief('UC...');
-- Not callable from the app (service role / SQL editor only).
create or replace function public.studio_brief(p_channel text)
returns jsonb language sql stable security invoker set search_path = public as $$
with d as (select * from studio_daily where yt_channel_id = p_channel),
last28 as (select * from d where day > (select max(day) from d) - 28),
prev28 as (select * from d where day <= (select max(day) from d) - 28 and day > (select max(day) from d) - 56)
select jsonb_build_object(
  'channel', (select jsonb_build_object('id', yt_channel_id, 'title', title, 'updated', last_run_at, 'error', last_error) from studio_channels where yt_channel_id = p_channel),
  'last_28_days', (select jsonb_build_object('views', sum(views), 'watch_hours', round(sum(watch_minutes)/60.0), 'subs_net', sum(subs_gained) - sum(subs_lost),
      'avg_view_pct', round(sum(avg_view_pct*views)/nullif(sum(views),0), 1), 'avg_view_sec', round(sum(avg_view_sec*views)/nullif(sum(views),0))) from last28),
  'previous_28_days', (select jsonb_build_object('views', sum(views), 'watch_hours', round(sum(watch_minutes)/60.0), 'subs_net', sum(subs_gained) - sum(subs_lost)) from prev28),
  'weekly_views', (select jsonb_agg(w order by w->>'week') from (select jsonb_build_object('week', date_trunc('week', day)::date, 'views', sum(views), 'subs_net', sum(subs_gained)-sum(subs_lost)) w from d group by date_trunc('week', day)) x),
  'top_videos_28d', (select jsonb_agg(jsonb_build_object('id', video_id, 'title', title, 'published', published, 'duration', duration, 'views', views,
      'avg_view_pct', round(avg_view_pct, 1), 'avg_view_sec', round(avg_view_sec), 'ctr', round(ctr, 2), 'impressions', impressions, 'subs', subs_gained, 'likes', likes, 'comments', comments) order by views desc)
      from studio_videos where yt_channel_id = p_channel),
  'retention_top10', (select jsonb_object_agg(video_id, pts) from (select video_id, jsonb_agg(jsonb_build_array(round(ratio*100), round(watch_ratio*100), round(relative_perf, 2)) order by ratio) pts
      from studio_retention where yt_channel_id = p_channel and (round(ratio*100)::int % 5 = 0) group by video_id) r),
  'traffic_sources', (select jsonb_object_agg(label, views) from studio_breakdown where yt_channel_id = p_channel and kind = 'traffic'),
  'search_terms', (select jsonb_agg(jsonb_build_array(label, views) order by views desc) from studio_breakdown where yt_channel_id = p_channel and kind = 'search'),
  'countries', (select jsonb_object_agg(label, value) from studio_audience where yt_channel_id = p_channel and kind = 'country'),
  'age_gender_pct', (select jsonb_object_agg(label, round(value, 1)) from studio_audience where yt_channel_id = p_channel and kind = 'age_gender'),
  'devices', (select jsonb_object_agg(label, value) from studio_audience where yt_channel_id = p_channel and kind = 'device')
);
$$;
revoke all on function public.studio_brief(text) from public, anon, authenticated;

-- Schedule: every day 10:20 Dhaka (04:20 UTC), after channel-stats.
-- select cron.schedule('studio-analytics-daily','20 4 * * *', $$ select net.http_post(url:='https://<ref>.supabase.co/functions/v1/studio-analytics', headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer <anon key>'), body:='{"action":"sync"}'::jsonb, timeout_milliseconds:=120000) $$);
