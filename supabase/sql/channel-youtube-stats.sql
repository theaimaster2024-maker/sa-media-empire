-- Daily YouTube stats for the Channels page (applied 2026-12-03).
alter table public.finance_channels
  add column if not exists youtube_url text,
  add column if not exists youtube_channel_id text,
  add column if not exists view_count bigint,
  add column if not exists video_count integer,
  add column if not exists views_7d bigint,
  add column if not exists subs_7d integer,
  add column if not exists stats_updated_at timestamptz,
  add column if not exists stats_error text;
alter table public.finance_channels add constraint finance_channels_youtube_url_https check (youtube_url is null or youtube_url ~* '^https://(www\.|m\.)?youtube\.com/');

create table if not exists public.channel_stats_daily(
  channel_id uuid not null references public.finance_channels(id) on delete cascade,
  day date not null,
  subscribers integer, views bigint, videos integer,
  source text not null default 'youtube',
  fetched_at timestamptz not null default now(),
  primary key(channel_id, day)
);
alter table public.channel_stats_daily enable row level security;
create policy channel_stats_daily_owner_read on public.channel_stats_daily for select to authenticated
  using (exists(select 1 from public.profiles where id=(select auth.uid()) and role='owner'));

-- Schedule: every day 02:15 Dhaka (20:15 UTC), pg_cron + pg_net call the channel-stats edge function
-- with the public anon key. The function needs the secret YOUTUBE_API_KEY (YouTube Data API v3).
-- select cron.schedule('channel-stats-daily','15 20 * * *', $$ select net.http_post(url:='https://<ref>.supabase.co/functions/v1/channel-stats', headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer <anon key>'), body:='{}'::jsonb, timeout_milliseconds:=60000) $$);
