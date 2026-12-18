-- Competitor Radar: Shorts tabs (added 18 Dec 2026).
-- A tab (ca_niches row) is now either 'long' (the workout tabs: long videos only, as before) or 'short'
-- (Shorts only). Every list, number and median follows the tab's format. 'brief' tells the AI what the tab is about.

alter table public.ca_niches add column if not exists format text not null default 'long';
alter table public.ca_niches add column if not exists brief text;
do $$ begin
  alter table public.ca_niches add constraint ca_niches_format_chk check (format in ('long', 'short'));
exception when duplicate_object then null; end $$;

create or replace function public.ca_niche_short(p_niche text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select format = 'short' from ca_niches where id = p_niche), false);
$$;

-- ------------------------------------------------------------------ ca_radar
CREATE OR REPLACE FUNCTION public.ca_radar(p_niche text, p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  res jsonb;
  s boolean := public.ca_niche_short(p_niche);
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
           coalesce(v.is_short, false) as is_short,
           coalesce(nullif(v.lang, 'und'), c.lang) as lang,
           c.title as channel, c.thumb as channel_thumb, c.subscribers, case when s then c.median_short else c.median_long end as median, c.country, coalesce(c.discovered, false) as discovered,
           exists (select 1 from ca_comment_reports r where r.video_id = v.id and not coalesce((r.report->>'disabled')::boolean, false)) as has_insight,
           case v_sort
             when 'views' then v.views::numeric
             when 'gain7' then v.gain_7d::numeric
             when 'latest' then extract(epoch from v.published_at)::numeric
             when 'vph' then (case when v.gain_1d >= 0 then v.gain_1d / 24.0
                                   else v.views / greatest(extract(epoch from now() - v.published_at) / 3600, 1) end)::numeric
             else v.outlier end as sk
    from ca_videos v join ca_channels c on c.id = v.channel_id
    where c.niche_id = p_niche and c.active and coalesce(v.is_short, false) = s and (s or coalesce(v.duration_s, 999) > 60)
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
end $function$;

-- ------------------------------------------------------------------ ca_feed
CREATE OR REPLACE FUNCTION public.ca_feed(p_niche text, p_sort text DEFAULT 'for_you'::text, p_q text DEFAULT NULL::text, p_channel text DEFAULT NULL::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 24, p_exclude text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare res jsonb; s boolean := public.ca_niche_short(p_niche);
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into res from (
    select v.id, v.title, v.thumb, v.published_at, v.duration_s, v.views, v.likes, v.comments, v.outlier, v.gain_7d, v.gain_1d,
           case when s then c.median_short else c.median_long end as median, coalesce(v.is_short, false) as is_short,
           c.id as channel_id, c.discovered, c.title as channel, c.thumb as channel_thumb, c.subscribers,
           exists (select 1 from ca_comment_reports r where r.video_id = v.id and not coalesce((r.report->>'disabled')::boolean, false)) as has_insight
    from ca_videos v join ca_channels c on c.id = v.channel_id
    where c.niche_id = p_niche and c.active and coalesce(v.is_short, false) = s and (s or coalesce(v.duration_s, 999) > 60)
      and (p_q is null or p_q = '' or v.title ilike '%' || p_q || '%')
      and (p_channel is null or p_channel = '' or v.channel_id = p_channel)
      and (p_exclude is null or v.id <> p_exclude)
    order by
      case when p_sort = 'latest' then extract(epoch from v.published_at) end desc nulls last,
      case when p_sort = 'popular' then v.views end desc nulls last,
      case when p_sort = 'outliers' then v.outlier end desc nulls last,
      case when p_sort = 'rising' then v.gain_7d end desc nulls last,
      case when p_sort = 'new_finds' then (case when c.discovered then 1 else 0 end) end desc nulls last,
      case when p_sort = 'new_finds' then extract(epoch from v.published_at) end desc nulls last,
      case when p_sort not in ('latest','popular','outliers','rising','new_finds') then
        ln(1 + least(coalesce(v.outlier, 0.5), 50)) * exp(-greatest(extract(epoch from now() - v.published_at) / 86400, 0) / 240)
        * (0.85 + 0.3 * abs(hashtext(v.id || current_date::text)) / 2147483647.0) end desc nulls last,
      v.id
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 60)
  ) x;
  return res;
end $function$;

-- ------------------------------------------------------------------ ca_dashboard
CREATE OR REPLACE FUNCTION public.ca_dashboard(p_niche text DEFAULT 'female-3d-workout'::text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare res jsonb; s boolean := public.ca_niche_short(p_niche);
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then
    raise exception 'Team only';
  end if;
  with ch as (
    select c.* from ca_channels c where c.niche_id = p_niche and c.active
  ), v as (
    select v.id, v.channel_id, v.title, v.thumb, v.published_at, v.duration_s, v.is_short, v.views, v.likes, v.comments,
           v.outlier, v.gain_1d, v.gain_7d, v.gain_days
    from ca_videos v join ch on ch.id = v.channel_id where coalesce(v.is_short, false) = s
  ), recent as (
    select * from v where published_at > now() - interval '30 days' order by outlier desc nulls last limit 120
  ), rising as (
    select * from v where published_at < now() - interval '60 days' and gain_7d > 0 order by gain_7d desc limit 60
  ), alltime as (
    select * from v where views >= 1000 order by outlier desc nulls last limit 100
  ), picked as (
    select id from recent union select id from rising union select id from alltime
  )
  select jsonb_build_object(
    'niche', (select jsonb_build_object('id', id, 'name', name, 'format', format, 'brief', brief) from ca_niches where id = p_niche),
    'generated_at', now(),
    'last_sync', (select max(last_synced_at) from ch),
    'snapshot_days', (select count(distinct day) from ca_video_stats s join v on v.id = s.video_id),
    'totals', jsonb_build_object(
       'channels', (select count(*) from ch),
       'videos', (select count(*) from v),
       'uploads_7d', (select count(*) from v where published_at > now() - interval '7 days'),
       'uploads_30d', (select count(*) from v where published_at > now() - interval '30 days'),
       'views_7d', (select sum(gain_7d) from v)),
    'channels', coalesce((select jsonb_agg(jsonb_build_object(
       'id', ch.id, 'title', ch.title, 'handle', ch.handle, 'thumb', ch.thumb, 'subs', ch.subscribers, 'views', ch.views,
       'videos', ch.video_count, 'median_long', ch.median_long, 'median_short', ch.median_short,
       'median', case when s then ch.median_short else ch.median_long end,
       'uploads_30d', (select count(*) from v where v.channel_id = ch.id and v.published_at > now() - interval '30 days'),
       'uploads_7d', (select count(*) from v where v.channel_id = ch.id and v.published_at > now() - interval '7 days'),
       'views_7d', (select sum(gain_7d) from v where v.channel_id = ch.id),
       'best_30d', (select max(outlier) from v where v.channel_id = ch.id and v.published_at > now() - interval '30 days'),
       'last_synced_at', ch.last_synced_at, 'country', ch.country, 'lang', ch.lang, 'discovered', coalesce(ch.discovered, false), 'sync_error', ch.sync_error) order by ch.subscribers desc nulls last) from ch), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(to_jsonb(recent) order by outlier desc nulls last) from recent), '[]'::jsonb),
    'rising', coalesce((select jsonb_agg(to_jsonb(rising) order by gain_7d desc) from rising), '[]'::jsonb),
    'alltime', coalesce((select jsonb_agg(to_jsonb(alltime) order by outlier desc nulls last) from alltime), '[]'::jsonb),
    'comments', coalesce((select jsonb_object_agg(r.video_id, r.report || jsonb_build_object('n', r.sample_size, 'at', r.created_at))
                  from ca_comment_reports r where r.video_id in (select id from picked)
                     or r.video_id in (select r2.video_id from ca_comment_reports r2 join v on v.id = r2.video_id order by r2.created_at desc limit 40)), '{}'::jsonb),
    'comment_videos', coalesce((select jsonb_agg(to_jsonb(x)) from (
         select v.* from v join ca_comment_reports r on r.video_id = v.id
         where v.id not in (select id from picked) order by r.created_at desc limit 40) x), '[]'::jsonb),
    'topic', (select jsonb_build_object('report', report, 'at', created_at, 'model', model) from ca_topic_reports where niche_id = p_niche order by created_at desc limit 1)
  ) into res;
  return res;
end $function$;

-- ------------------------------------------------------------------ ca_channel
CREATE OR REPLACE FUNCTION public.ca_channel(p_id text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare res jsonb; s boolean;
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  select public.ca_niche_short(niche_id) into s from ca_channels where id = p_id;
  s := coalesce(s, false);
  select jsonb_build_object('id', c.id, 'title', c.title, 'handle', c.handle, 'thumb', c.thumb, 'country', c.country,
    'subscribers', c.subscribers, 'views', c.views, 'video_count', c.video_count, 'median', case when s then c.median_short else c.median_long end, 'uploads_30d', c.uploads_30d,
    'niche_id', c.niche_id, 'niche', n.name, 'format', n.format, 'active', c.active, 'discovered', coalesce(c.discovered,false), 'last_synced_at', c.last_synced_at,
    'long_videos', (select count(*) from ca_videos v where v.channel_id = c.id and coalesce(v.is_short,false) = s),
    'uploads_7d', (select count(*) from ca_videos v where v.channel_id = c.id and coalesce(v.is_short,false) = s and v.published_at > now() - interval '7 days'),
    'views_7d', (select sum(gain_7d) from ca_videos v where v.channel_id = c.id and coalesce(v.is_short,false) = s),
    'best', (select max(outlier) from ca_videos v where v.channel_id = c.id and coalesce(v.is_short,false) = s),
    'hits_90d', (select count(*) from ca_videos v where v.channel_id = c.id and coalesce(v.is_short,false) = s and v.outlier >= 3 and v.published_at > now() - interval '90 days'),
    'last_upload', (select max(published_at) from ca_videos v where v.channel_id = c.id and coalesce(v.is_short,false) = s))
  into res from ca_channels c join ca_niches n on n.id = c.niche_id where c.id = p_id;
  return res;
end $function$;

-- ------------------------------------------------------------------ ca_video
CREATE OR REPLACE FUNCTION public.ca_video(p_id text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare res jsonb;
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  select jsonb_build_object(
    'id', v.id, 'title', v.title, 'thumb', v.thumb, 'published_at', v.published_at, 'duration_s', v.duration_s, 'is_short', coalesce(v.is_short, false),
    'views', v.views, 'likes', v.likes, 'comments', v.comments, 'outlier', v.outlier, 'gain_7d', v.gain_7d, 'gain_1d', v.gain_1d,
    'channel_id', c.id, 'channel', c.title, 'channel_thumb', c.thumb, 'subscribers', c.subscribers,
    'median', case when coalesce(v.is_short, false) then c.median_short else c.median_long end, 'niche_id', c.niche_id,
    'channel_rank', (select count(*) + 1 from ca_videos o where o.channel_id = c.id and coalesce(o.is_short,false) = coalesce(v.is_short,false) and o.views > v.views),
    'channel_videos', (select count(*) from ca_videos o where o.channel_id = c.id and coalesce(o.is_short,false) = coalesce(v.is_short,false)),
    'history', coalesce((select jsonb_agg(jsonb_build_array(s.day, s.views) order by s.day) from ca_video_stats s where s.video_id = v.id), '[]'::jsonb),
    'insight', (select r.report || jsonb_build_object('n', r.sample_size) from ca_comment_reports r where r.video_id = v.id))
  into res from ca_videos v join ca_channels c on c.id = v.channel_id where v.id = p_id;
  return res;
end $function$;

-- ------------------------------------------------------------------ ca_niche_list
CREATE OR REPLACE FUNCTION public.ca_niche_list()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'rule', n.rule, 'format', n.format, 'brief', n.brief,
    'queries', coalesce(to_jsonb(n.queries), '[]'::jsonb),
    'last_search_at', n.last_search_at,
    'channels', (select count(*) from ca_channels c where c.niche_id = n.id and c.active),
    'discovered', (select count(*) from ca_channels c where c.niche_id = n.id and c.active and c.discovered),
    'pending', (select count(*) from ca_discovery d where d.niche_id = n.id and d.status = 'pending'),
    'videos', (select count(*) from ca_videos v join ca_channels c on c.id = v.channel_id where c.niche_id = n.id and c.active and coalesce(v.is_short,false) = (n.format = 'short')))
    order by n.created_at), '[]'::jsonb) from ca_niches n);
end $function$;

-- ------------------------------------------------------------------ ca_refresh_langs
CREATE OR REPLACE FUNCTION public.ca_refresh_langs()
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $function$
  update ca_channels c set lang = s.lang
  from (select v.channel_id, mode() within group (order by v.lang) as lang
        from ca_videos v join ca_channels cc on cc.id = v.channel_id
        where coalesce(v.is_short, false) = public.ca_niche_short(cc.niche_id) and v.lang is not null and v.lang <> 'und' group by 1) s
  where s.channel_id = c.id and c.lang is distinct from s.lang;
$function$;

-- ------------------------------------------------------------------ ca_team_action: add_niche / set_queries take format and brief
CREATE OR REPLACE FUNCTION public.ca_team_action(body jsonb)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare nid text;
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  if body->>'action' = 'add_niche' then
    if coalesce(trim(body->>'name'), '') = '' then raise exception 'Give the tab a name'; end if;
    nid := trim(both '-' from regexp_replace(lower(trim(body->>'name')), '[^a-z0-9]+', '-', 'g'));
    if nid = '' then nid := 'tab-' || substr(md5(body->>'name'), 1, 6); end if;
    insert into ca_niches (id, name, queries, rule, format, brief) values (nid, left(trim(body->>'name'), 60),
      coalesce((select array_agg(left(trim(q), 80)) from jsonb_array_elements_text(coalesce(body->'queries', '[]'::jsonb)) q where trim(q) <> ''), array[lower(trim(body->>'name'))]),
      nullif(body->>'rule', ''), case when body->>'format' = 'short' then 'short' else 'long' end, nullif(trim(body->>'brief'), '')) on conflict (id) do nothing;
    return 0;
  end if;
  if body->>'action' = 'set_queries' then
    update ca_niches set queries = coalesce((select array_agg(left(trim(q), 80)) from jsonb_array_elements_text(coalesce(body->'queries', '[]'::jsonb)) q where trim(q) <> ''), '{}'),
      rule = coalesce(nullif(body->>'rule', ''), rule), brief = coalesce(nullif(trim(body->>'brief'), ''), brief) where id = body->>'niche_id';
    return 0;
  end if;
  if body->>'action' not in ('add','remove','sync','comments','topics','explore') then raise exception 'Unknown action'; end if;
  return public.ca_call(body);
end $function$;
