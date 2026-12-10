// Private YouTube Studio numbers from the YouTube Analytics API (read-only), for the owner's channel pages
// and for Claude's channel briefs (public.studio_brief).
// Secret: GOOGLE_OAUTH_CLIENT_SECRET. The client ID is public and set below.
// Actions (POST JSON body):
//   link      owner only: returns the connect link to open where the channel is signed in
//   start     {k}: checks the link key, returns the Google "Allow" address
//   callback  {code, state}: stores the channel's refresh token and fetches its numbers once
//   sync      daily by pg_cron (channels older than 20 h) or by the owner (all, or {yt_channel_id})
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';

const CLIENT_ID = '32421817555-3nbj9q8eeq35hivvl5otqpppa1u87uj8.apps.googleusercontent.com';
const CONNECT_PAGE = 'https://app.samediaempire.com/studio-connect.html';
const SCOPES = 'https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.readonly';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

type Db = ReturnType<typeof createClient>;

function ptDay(offsetDays: number) {
  // YouTube Analytics days follow Pacific time
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date(Date.now() + offsetDays * 86400e3));
}
async function getJson(url: string, token: string) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `Google answered ${r.status}`);
  return j;
}
async function tokenCall(body: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body), signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error === 'invalid_grant' ? 'Access was removed or expired. Connect the channel again.' : (j?.error_description || j?.error || `Token error ${r.status}`));
  return j;
}
function report(token: string, p: Record<string, string | number>) {
  const q = new URLSearchParams({ ids: 'channel==MINE', ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])) });
  return getJson(`https://youtubeanalytics.googleapis.com/v2/reports?${q}`, token);
}

async function syncChannel(db: Db, ytId: string, secret: string) {
  const { data: t } = await db.from('studio_tokens').select('refresh_token').eq('yt_channel_id', ytId).maybeSingle();
  if (!t) throw new Error('Not connected');
  const { access_token } = await tokenCall({ client_id: CLIENT_ID, client_secret: secret, refresh_token: t.refresh_token, grant_type: 'refresh_token' });
  const end = ptDay(-1), start90 = ptDay(-90), start28 = ptDay(-28);

  // 1. Daily numbers, last 90 days
  const daily = await report(access_token, {
    startDate: start90, endDate: end, dimensions: 'day', sort: 'day',
    metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares',
  });
  const dRows = (daily.rows || []).map((r: any[]) => ({
    yt_channel_id: ytId, day: r[0], views: r[1], watch_minutes: r[2], avg_view_sec: r[3], avg_view_pct: r[4],
    subs_gained: r[5], subs_lost: r[6], likes: r[7], comments: r[8], shares: r[9],
  }));
  if (dRows.length) { const { error } = await db.from('studio_daily').upsert(dRows); if (error) throw error; }

  // 2. Top 50 videos, last 28 days, with titles, impressions and CTR
  const vids = await report(access_token, {
    startDate: start28, endDate: end, dimensions: 'video', sort: '-views', maxResults: 50,
    metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes,comments',
  });
  const vRows: any[] = vids.rows || [];
  const meta: Record<string, any> = {};
  if (vRows.length) {
    const v = await getJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${vRows.map(r => r[0]).join(',')}`, access_token);
    for (const it of v.items || []) meta[it.id] = it;
  }
  const imp: Record<string, [number, number]> = {};
  try {
    const ir = await report(access_token, {
      startDate: start28, endDate: end, dimensions: 'video', sort: '-videoThumbnailImpressions', maxResults: 50,
      metrics: 'videoThumbnailImpressions,videoThumbnailImpressionsClickRate',
    });
    for (const r of ir.rows || []) imp[r[0]] = [r[1], r[2]];
  } catch { /* impressions are optional */ }
  await db.from('studio_videos').delete().eq('yt_channel_id', ytId);
  if (vRows.length) {
    const { error } = await db.from('studio_videos').insert(vRows.map(r => ({
      yt_channel_id: ytId, video_id: r[0],
      title: meta[r[0]]?.snippet?.title ?? null,
      published: meta[r[0]]?.snippet?.publishedAt?.slice(0, 10) ?? null,
      duration: meta[r[0]]?.contentDetails?.duration ?? null,
      views: r[1], watch_minutes: r[2], avg_view_sec: r[3], avg_view_pct: r[4], subs_gained: r[5], likes: r[6], comments: r[7],
      impressions: imp[r[0]]?.[0] ?? null, ctr: imp[r[0]]?.[1] ?? null, period_end: end,
    })));
    if (error) throw error;
  }

  // 3. Traffic sources and YouTube search terms, last 28 days
  const traffic = await report(access_token, { startDate: start28, endDate: end, dimensions: 'insightTrafficSourceType', sort: '-views', metrics: 'views,estimatedMinutesWatched' });
  const search = await report(access_token, {
    startDate: start28, endDate: end, dimensions: 'insightTrafficSourceDetail', filters: 'insightTrafficSourceType==YT_SEARCH',
    sort: '-views', maxResults: 25, metrics: 'views,estimatedMinutesWatched',
  });
  await db.from('studio_breakdown').delete().eq('yt_channel_id', ytId);
  const bRows = [
    ...(traffic.rows || []).map((r: any[]) => ({ yt_channel_id: ytId, kind: 'traffic', label: String(r[0]), views: r[1], watch_minutes: r[2], period_end: end })),
    ...(search.rows || []).map((r: any[]) => ({ yt_channel_id: ytId, kind: 'search', label: String(r[0]), views: r[1], watch_minutes: r[2], period_end: end })),
  ];
  if (bRows.length) { const { error } = await db.from('studio_breakdown').insert(bRows); if (error) throw error; }

  // 4. Audience: countries, age and gender, devices (last 28 days)
  const aud: any[] = [];
  const safe = async (p: Record<string, string | number>) => { try { return await report(access_token, p); } catch { return { rows: [] }; } };
  const countries = await safe({ startDate: start28, endDate: end, dimensions: 'country', sort: '-views', maxResults: 15, metrics: 'views,estimatedMinutesWatched' });
  for (const r of countries.rows || []) aud.push({ kind: 'country', label: String(r[0]), value: r[1], extra: r[2] });
  const demo = await safe({ startDate: start28, endDate: end, dimensions: 'ageGroup,gender', metrics: 'viewerPercentage' });
  for (const r of demo.rows || []) aud.push({ kind: 'age_gender', label: `${r[0]}|${r[1]}`, value: r[2], extra: null });
  const devices = await safe({ startDate: start28, endDate: end, dimensions: 'deviceType', sort: '-views', metrics: 'views,estimatedMinutesWatched' });
  for (const r of devices.rows || []) aud.push({ kind: 'device', label: String(r[0]), value: r[1], extra: r[2] });
  await db.from('studio_audience').delete().eq('yt_channel_id', ytId);
  if (aud.length) { const { error } = await db.from('studio_audience').insert(aud.map(a => ({ yt_channel_id: ytId, period_end: end, ...a }))); if (error) throw error; }

  // 5. Retention curve (where viewers leave) for the top 10 videos, lifetime
  await db.from('studio_retention').delete().eq('yt_channel_id', ytId);
  for (const r of vRows.slice(0, 10)) {
    const pub = meta[r[0]]?.snippet?.publishedAt?.slice(0, 10) || start90;
    const ret = await safe({
      startDate: pub, endDate: end, dimensions: 'elapsedVideoTimeRatio', filters: `video==${r[0]}`,
      metrics: 'audienceWatchRatio,relativeRetentionPerformance',
    });
    const rows = (ret.rows || []).map((x: any[]) => ({ yt_channel_id: ytId, video_id: r[0], ratio: x[0], watch_ratio: x[1], relative_perf: x[2] }));
    if (rows.length) { const { error } = await db.from('studio_retention').insert(rows); if (error) throw error; }
  }

  await db.from('studio_channels').update({ last_run_at: new Date().toISOString(), last_error: null }).eq('yt_channel_id', ytId);
  return { views28: dRows.slice(-28).reduce((s: number, r: any) => s + Number(r.views || 0), 0), videos: vRows.length };
}

async function linkKey(db: Db) {
  const { data } = await db.from('studio_link_key').select('key').eq('id', 1).maybeSingle();
  if (data?.key) return data.key as string;
  const key = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  await db.from('studio_link_key').upsert({ id: 1, key });
  return key;
}

Deno.serve(async req => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const secret = Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!CLIENT_ID || !secret) return reply({ error: 'GOOGLE_OAUTH_CLIENT_SECRET is not set in Supabase secrets' }, 503);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || 'sync');

  // Is the caller the signed-in owner?
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || '';
  const { data: auth } = await db.auth.getUser(jwt).catch(() => ({ data: { user: null } }));
  let owner = false;
  if (auth?.user) {
    const { data: p } = await db.from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
    owner = p?.role === 'owner';
  }

  try {
    if (action === 'link') {
      if (!owner) return reply({ error: 'Owner only' }, 403);
      return reply({ url: `${CONNECT_PAGE}?connect=${await linkKey(db)}` });
    }

    if (action === 'start') {
      if (!body.k || body.k !== await linkKey(db)) return reply({ error: 'This connect link is not valid.' }, 403);
      const state = crypto.randomUUID();
      await db.from('studio_oauth_states').delete().lt('created_at', new Date(Date.now() - 3600e3).toISOString());
      await db.from('studio_oauth_states').insert({ state });
      const q = new URLSearchParams({
        client_id: CLIENT_ID, redirect_uri: CONNECT_PAGE, response_type: 'code', scope: SCOPES,
        access_type: 'offline', prompt: 'consent select_account', state,
      });
      return reply({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }

    if (action === 'callback') {
      const { data: st } = await db.from('studio_oauth_states').select('created_at').eq('state', String(body.state || '')).maybeSingle();
      if (!st || Date.now() - new Date(st.created_at).getTime() > 3600e3) return reply({ error: 'This link has expired. Open the connect link again.' }, 400);
      await db.from('studio_oauth_states').delete().eq('state', String(body.state));
      const tok = await tokenCall({ code: String(body.code || ''), client_id: CLIENT_ID, client_secret: secret, redirect_uri: CONNECT_PAGE, grant_type: 'authorization_code' });
      if (!tok.refresh_token) return reply({ error: 'Google did not send a refresh token. Open the connect link again and press Allow.' }, 400);
      const info = await getJson('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', tok.access_token);
      const ch = info.items?.[0];
      if (!ch) return reply({ error: 'No YouTube channel on the account you chose. Open the link again and pick the channel.' }, 400);
      const { error: e1 } = await db.from('studio_channels').upsert({ yt_channel_id: ch.id, title: ch.snippet.title, connected_at: new Date().toISOString(), last_error: null });
      if (e1) throw e1;
      const { error: e2 } = await db.from('studio_tokens').upsert({ yt_channel_id: ch.id, refresh_token: tok.refresh_token, updated_at: new Date().toISOString() });
      if (e2) throw e2;
      let firstSync = 'ok';
      try { await syncChannel(db, ch.id, secret); } catch (e) {
        firstSync = (e as Error).message;
        await db.from('studio_channels').update({ last_error: firstSync, last_run_at: new Date().toISOString() }).eq('yt_channel_id', ch.id);
      }
      return reply({ ok: true, title: ch.snippet.title, firstSync });
    }

    if (action === 'sync') {
      let q = db.from('studio_channels').select('yt_channel_id,title,last_run_at');
      if (owner && body.yt_channel_id) q = q.eq('yt_channel_id', String(body.yt_channel_id));
      const { data: chs, error } = await q;
      if (error) throw error;
      const due = (chs || []).filter(c => owner || !c.last_run_at || Date.now() - new Date(c.last_run_at).getTime() > 20 * 3600e3);
      const results = [];
      for (const c of due) {
        try { results.push({ title: c.title, ...(await syncChannel(db, c.yt_channel_id, secret)) }); }
        catch (e) {
          const msg = (e as Error).message;
          await db.from('studio_channels').update({ last_error: msg, last_run_at: new Date().toISOString() }).eq('yt_channel_id', c.yt_channel_id);
          results.push({ title: c.title, error: msg });
        }
      }
      return reply({ results });
    }

    return reply({ error: 'Unknown action' }, 400);
  } catch (e) {
    return reply({ error: (e as Error).message || String(e) }, 500);
  }
});
