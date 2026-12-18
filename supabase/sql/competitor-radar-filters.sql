-- Competitor Radar filters (18 Dec 2026). See docs/competitor-radar.md.
-- 1. Language columns, filled by the edge function competitor-lang.
-- 2. ca_radar(): one server-side filtered video list for the New hits / Old videos rising / All-time outliers tabs.
-- 3. ca_dashboard(): AI-found channels are included, and each channel carries country, language and source.

alter table public.ca_videos add column if not exists lang text;      -- ISO 639-1 code, 'und' = could not tell, null = not checked yet
alter table public.ca_channels add column if not exists lang text;    -- the most common language of the channel's long videos
create index if not exists ca_videos_lang_todo on public.ca_videos (published_at desc) where lang is null and not is_short;

create or replace function public.ca_set_langs(rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update ca_videos v set lang = r.lang
  from jsonb_to_recordset(rows) as r(id text, lang text)
  where v.id = r.id and r.lang is not null;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.ca_refresh_langs() returns void
language sql security definer set search_path = public as $$
  update ca_channels c set lang = s.lang
  from (select v.channel_id, mode() within group (order by v.lang) as lang
        from ca_videos v where not coalesce(v.is_short, false) and v.lang is not null and v.lang <> 'und' group by 1) s
  where s.channel_id = c.id and c.lang is distinct from s.lang;
$$;

revoke all on function public.ca_set_langs(jsonb) from public, anon, authenticated;
revoke all on function public.ca_refresh_langs() from public, anon, authenticated;
grant execute on function public.ca_set_langs(jsonb) to service_role;
grant execute on function public.ca_refresh_langs() to service_role;

-- p: {tab: hits|rising|outliers, days, q, channel, lang, country, source: all|manual|found, subs_min, subs_max,
--     dur_min, dur_max (seconds), min_views, min_outlier, sort: outlier|views|vph|gain7|latest, limit, offset}
create or replace function public.ca_radar(p_niche text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb;
  v_tab text := coalesce(nullif(p->>'tab', ''), 'hits');
  v_days integer := nullif(p->>'days', '')::integer;
  v_q text := nullif(trim(p->>'q'), '');
  v_chan text := nullif(p->>'channel', '');
  v_lang text := nullif(p->>'lang', '');
  v_country text := nullif(p->>'country', '');
  v_src text := coalesce(nullif(p->>'source', ''), 'all');
  v_smin bigint := nullif(p->>'subs_min', '')::bigint;
  v_smax bigint := nullif(p->>'subs_max', '')::bigint;
  v_dmin integer := nullif(p->>'dur_min', '')::integer;
  v_dmax integer := nullif(p->>'dur_max', '')::integer;
  v_vmin bigint := nullif(p->>'min_views', '')::bigint;
  v_omin numeric := nullif(p->>'min_outlier', '')::numeric;
  v_sort text := coalesce(nullif(p->>'sort', ''), case when coalesce(nullif(p->>'tab', ''), 'hits') = 'rising' then 'gain7' else 'outlier' end);
  v_limit integer := least(greatest(coalesce(nullif(p->>'limit', '')::integer, 40), 1), 200);
  v_offset integer := greatest(coalesce(nullif(p->>'offset', '')::integer, 0), 0);
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  with f as (
    select v.id, v.channel_id, v.title, v.thumb, v.published_at, v.duration_s, v.views, v.likes, v.comments, v.outlier, v.gain_1d, v.gain_7d,
           coalesce(nullif(v.lang, 'und'), c.lang) as lang,
           c.title as channel, c.thumb as channel_thumb, c.subscribers, c.median_long as median, c.country, coalesce(c.discovered, false) as discovered,
           exists (select 1 from ca_comment_reports r where r.video_id = v.id and not coalesce((r.report->>'disabled')::boolean, false)) as has_insight,
           case v_sort
             when 'views' then v.views::numeric
             when 'gain7' then v.gain_7d::numeric
             when 'latest' then extract(epoch from v.published_at)::numeric
             when 'vph' then (case when v.gain_1d >= 0 then v.gain_1d / 24.0
                                   else v.views / greatest(extract(epoch from now() - v.published_at) / 3600, 1) end)::numeric
             else v.outlier end as sk
    from ca_videos v join ca_channels c on c.id = v.channel_id
    where c.niche_id = p_niche and c.active and not coalesce(v.is_short, false) and coalesce(v.duration_s, 999) > 60
      and (v_tab <> 'rising' or (v.published_at < now() - interval '60 days' and v.gain_7d > 0))
      and (v_tab <> 'outliers' or v.views >= 1000)
      and (v_days is null or v.published_at > now() - make_interval(days => v_days))
      and (v_q is null or v.title ilike '%' || v_q || '%')
      and (v_chan is null or v.channel_id = v_chan)
      and (v_lang is null or coalesce(nullif(v.lang, 'und'), c.lang, 'und') = v_lang)
      and (v_country is null or coalesce(c.country, '??') = v_country)
      and (v_src = 'all' or (v_src = 'found') = coalesce(c.discovered, false))
      and (v_smin is null or c.subscribers >= v_smin)
      and (v_smax is null or c.subscribers < v_smax)
      and (v_dmin is null or v.duration_s >= v_dmin)
      and (v_dmax is null or v.duration_s < v_dmax)
      and (v_vmin is null or v.views >= v_vmin)
      and (v_omin is null or v.outlier >= v_omin)
  ), page as (
    select f.*, row_number() over (order by f.sk desc nulls last, f.id) as rn from f order by f.sk desc nulls last, f.id offset v_offset limit v_limit
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'channels', (select count(distinct channel_id) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'sk' - 'rn' order by page.rn) from page), '[]'::jsonb)
  ) into res;
  return res;
end $$;

revoke all on function public.ca_radar(text, jsonb) from public, anon;
grant execute on function public.ca_radar(text, jsonb) to authenticated, service_role;

-- ca_dashboard: count AI-found channels too, and give the page what it needs to filter the Channels tab.
do $$
declare d text;
begin
  select pg_get_functiondef('public.ca_dashboard(text)'::regprocedure) into d;
  if position('''discovered'', coalesce(ch.discovered' in d) = 0 then
    d := replace(d, 'c.niche_id = p_niche and c.active and not c.discovered', 'c.niche_id = p_niche and c.active');
    d := replace(d, '''last_synced_at'', ch.last_synced_at,', '''last_synced_at'', ch.last_synced_at, ''country'', ch.country, ''lang'', ch.lang, ''discovered'', coalesce(ch.discovered, false),');
    execute d;
  end if;
end $$;

-- Language check runs after the nightly sync (00:10 UTC = 06:10 Dhaka). ca_lang_call mirrors ca_call.
do $$
declare d text;
begin
  select pg_get_functiondef('public.ca_call(jsonb)'::regprocedure) into d;
  d := replace(d, 'FUNCTION public.ca_call(', 'FUNCTION public.ca_lang_call(');
  d := replace(d, '/functions/v1/competitor-sync', '/functions/v1/competitor-lang');
  execute d;
end $$;
revoke all on function public.ca_lang_call(jsonb) from public, anon, authenticated;
grant execute on function public.ca_lang_call(jsonb) to service_role;

select cron.schedule('competitor-lang-nightly', '10 0 * * *', $$select public.ca_lang_call('{"limit":2500}'::jsonb)$$);
-- The one-off backfill job from 7 Dec has done nothing since that day; it only filled the cron log every minute.
select cron.unschedule('competitor-backfill-now') where exists (select 1 from cron.job where jobname = 'competitor-backfill-now');
