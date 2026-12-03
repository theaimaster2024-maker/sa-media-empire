// Daily YouTube stats for the Channels page, from the official YouTube Data API v3.
// Needs the Supabase secret YOUTUBE_API_KEY (a free key from Google Cloud).
// Stores one snapshot per channel per day and works out the last 7 days from those snapshots.
// Called once a day by pg_cron, and by the owner's "Refresh now" button.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const API = 'https://www.googleapis.com/youtube/v3/channels';

function dhakaDay(offsetDays = 0) {
  return new Date(Date.now() + 6 * 3600e3 - offsetDays * 86400e3).toISOString().slice(0, 10);
}
function lookupFor(youtubeUrl: string): Record<string, string> {
  const p = new URL(youtubeUrl).pathname;
  const id = p.match(/^\/channel\/(UC[\w-]{22})/)?.[1];
  if (id) return { id };
  const handle = p.match(/^\/@([\w.%-]+)/)?.[1];
  if (handle) return { forHandle: '@' + decodeURIComponent(handle) };
  const user = p.match(/^\/user\/([\w.%-]+)/)?.[1];
  if (user) return { forUsername: user };
  throw new Error('Use a link like youtube.com/@handle or youtube.com/channel/UC…');
}
async function fetchStats(key: string, youtubeUrl: string, knownId: string | null) {
  const params = new URLSearchParams({ part: 'statistics', key, ...(knownId ? { id: knownId } : lookupFor(youtubeUrl)) });
  const r = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(12000) });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || `YouTube API answered ${r.status}`);
  const item = j.items?.[0];
  if (!item) throw new Error('Channel not found on YouTube');
  const s = item.statistics || {};
  return {
    channelId: item.id as string,
    subs: s.hiddenSubscriberCount ? null : Number(s.subscriberCount),
    views: s.viewCount != null ? Number(s.viewCount) : null,
    videos: s.videoCount != null ? Number(s.videoCount) : null,
  };
}

Deno.serve(async req => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const key = Deno.env.get('YOUTUBE_API_KEY');
  if (!key) return reply({ error: 'YOUTUBE_API_KEY is not set in Supabase secrets' }, 503);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // A signed-in owner can force a refresh. Other callers (the daily schedule) only refresh channels older than 20 hours.
  let force = false, onlyId: string | null = null;
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || '';
  const { data: auth } = await db.auth.getUser(token).catch(() => ({ data: { user: null } }));
  if (auth?.user) {
    const { data: p } = await db.from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
    if (p?.role !== 'owner') return reply({ error: 'Owner only' }, 403);
    force = true;
    const b = await req.json().catch(() => ({}));
    onlyId = typeof b?.channel_id === 'string' ? b.channel_id : null;
  }

  let q = db.from('finance_channels').select('id,name,youtube_url,youtube_channel_id,stats_updated_at').not('youtube_url', 'is', null);
  if (onlyId) q = q.eq('id', onlyId);
  const { data: channels, error } = await q;
  if (error) return reply({ error: error.message }, 500);

  const today = dhakaDay(), weekAgo = dhakaDay(7);
  const results: unknown[] = [];
  for (const c of channels || []) {
    const age = c.stats_updated_at ? Date.now() - new Date(c.stats_updated_at).getTime() : Infinity;
    if (age < (force ? 60e3 : 20 * 3600e3)) { results.push({ name: c.name, skipped: 'recently updated' }); continue; }
    try {
      const s = await fetchStats(key, c.youtube_url, c.youtube_channel_id);
      await db.from('channel_stats_daily').upsert({ channel_id: c.id, day: today, subscribers: s.subs, views: s.views, videos: s.videos, source: 'youtube_api', fetched_at: new Date().toISOString() });
      const { data: old } = await db.from('channel_stats_daily').select('subscribers,views').eq('channel_id', c.id).lte('day', weekAgo).order('day', { ascending: false }).limit(1).maybeSingle();
      const patch: Record<string, unknown> = {
        youtube_channel_id: s.channelId, video_count: s.videos, stats_updated_at: new Date().toISOString(), stats_error: null,
        views_7d: old && s.views !== null && old.views !== null ? Math.max(0, s.views - Number(old.views)) : null,
        subs_7d: old && s.subs !== null && old.subscribers !== null ? s.subs - old.subscribers : null,
      };
      if (s.subs !== null) patch.subscriber_count = s.subs;
      if (s.views !== null) patch.view_count = s.views;
      await db.from('finance_channels').update(patch).eq('id', c.id);
      results.push({ name: c.name, subs: s.subs, views: s.views, videos: s.videos, views_7d: patch.views_7d });
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 200);
      await db.from('finance_channels').update({ stats_error: msg }).eq('id', c.id);
      results.push({ name: c.name, error: msg });
    }
  }
  return reply({ day: today, results });
});
