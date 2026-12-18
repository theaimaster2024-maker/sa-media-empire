// Trending Niches radar for the SA Media app.
// Finds NEW faceless YouTube channels (opened in the last 12 months) that are doing well with a US audience,
// checks each one with Gemini (latest thumbnails + titles: faceless or not, which niche), then tracks the
// faceless ones daily (stats + latest videos) so the app can show trending channels, niches and videos.
//
// YouTube Data API v3 (secret YOUTUBE_API_KEY, shared with Competitor Radar — keep the daily budget small):
//   discover  ≈ 4 searches (400 units) per run, 3 runs a day, plus the US "most popular" charts once a day (≈ 40 units)
//   sync      ≈ 3 units per tracked channel per day
// Gemini keys come from public.hisab_secrets (service role only), like competitor-sync.
//
// Actions (POST JSON {action, ...}). Cron calls carry the internal admin token; the app calls with the user's JWT (team only).
//   discover – next slice of search phrases (+ charts once a day) → new candidate channels
//   check    – Gemini checks waiting candidates; faceless ones become tracked
//   sync     – daily stats and latest videos of tracked channels
//   add      – team: add channels by link / @handle (always tracked)
//   refresh  – team: one quick round of discover + check + sync
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const YT = 'https://www.googleapis.com/youtube/v3/';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEY = Deno.env.get('YOUTUBE_API_KEY') || '';

const NEW_DAYS = 365;          // "new channel" = opened in the last 12 months
const MIN_CHANNEL_VIEWS = 200_000;
const MIN_VIDEO_VIEWS = 100_000;
const SHORT_MAX = 180;
const CATEGORIES = ['Animation & stories', 'Facts & education', 'History & mystery', 'True crime', 'Science & space', 'Animals & nature', 'Kids', 'Gaming', 'Comedy & memes', 'Reddit & text stories', 'Motivation & self-help', 'Money & business', 'Health & fitness', 'Music & relaxing', 'Satisfying & ASMR', 'Tech & AI', 'Sports', 'Food', 'Cars', 'Religion', 'Other'];
// Search phrases, rotated: each run takes the next 4, so every phrase comes round every few days.
const QUERIES = ['animated story', 'stickman animation', '2d animation story', '3d animation short', 'ai animation story', 'what if', 'explained in minutes',
  'facts you didn\'t know', 'history explained', 'unsolved mystery', 'true crime documentary', 'reddit stories', 'scary stories animated', 'bedtime story',
  'kids cartoon', 'nursery rhymes', 'minecraft animation', 'roblox story', 'gameplay compilation', 'oddly satisfying', 'asmr', 'relaxing music', 'lofi',
  'motivational speech', 'stoicism', 'psychology facts', 'money explained', 'luxury lifestyle', 'animal facts', 'wildlife documentary', 'space documentary',
  'science animation', 'geography facts', 'top 10', 'countryballs', 'funny cartoon', 'meme compilation', 'bible story animated', 'survival story animated',
  'car facts', 'food facts', 'human body animation', 'how it\'s made', 'size comparison', 'timeline evolution', 'cartoon prank', 'sigma story',
  'ancient history documentary', 'mythology explained', 'ai video', 'skibidi', 'zombie animation', 'sad animation story', 'love story animation'];
const CHART_CATEGORIES = ['1', '15', '17', '20', '22', '23', '24', '26', '27', '28'];

const dhakaDay = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const thumb = (t: any) => t?.medium?.url || t?.high?.url || t?.default?.url || null;
let units = 0;

async function yt(path: string, params: Record<string, string | number>, cost = 1) {
  units += cost;
  const q = new URLSearchParams({ key: KEY, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const r = await fetch(YT + path + '?' + q, { signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j?.error?.message || `YouTube ${r.status}`); (e as any).status = r.status; throw e; }
  return j;
}
function seconds(iso?: string) {
  const m = (iso || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return null;
  return (+(m[1] || 0)) * 86400 + (+(m[2] || 0)) * 3600 + (+(m[3] || 0)) * 60 + (+(m[4] || 0));
}
async function logRun(entry: Record<string, unknown>) {
  const { data } = await db.from('tn_state').select('log').eq('id', 1).maybeSingle();
  const log = [{ at: new Date().toISOString(), units, ...entry }, ...((data?.log as any[]) || [])].slice(0, 40);
  const col = entry.action === 'discover' ? 'last_discover' : entry.action === 'check' ? 'last_check' : entry.action === 'sync' ? 'last_sync' : null;
  await db.from('tn_state').update({ log, ...(col ? { [col]: new Date().toISOString() } : {}) }).eq('id', 1);
}

// ------------------------------------------------------------------ channel facts
async function channelInfo(ids: string[]) {
  const out: any[] = [];
  for (const part of chunk([...new Set(ids)], 50)) {
    const j = await yt('channels', { part: 'snippet,statistics', id: part.join(','), maxResults: 50 });
    out.push(...(j.items || []));
  }
  return out;
}
const channelRow = (c: any) => ({
  id: c.id, title: c.snippet?.title, handle: c.snippet?.customUrl || null, avatar: thumb(c.snippet?.thumbnails),
  description: (c.snippet?.description || '').slice(0, 600), country: c.snippet?.country || null, yt_created: c.snippet?.publishedAt || null,
  subs: c.statistics?.hiddenSubscriberCount ? null : num(c.statistics?.subscriberCount), views: num(c.statistics?.viewCount), videos: num(c.statistics?.videoCount),
});
const isNew = (created?: string | null) => !!created && Date.now() - new Date(created).getTime() <= NEW_DAYS * 864e5;
// An old channel with few videos may have been restarted (old account, new content): the date of its first upload counts then.
async function firstUpload(id: string, videos: number | null) {
  if (videos == null || videos > 50 || videos < 1) return null;
  const j = await yt('playlistItems', { part: 'contentDetails', playlistId: 'UU' + id.slice(2), maxResults: 50 }).catch(() => null);
  const d = (j?.items || []).map((i: any) => i.contentDetails?.videoPublishedAt).filter(Boolean).sort();
  return d[0] || null;
}

// ------------------------------------------------------------------ discover
async function discover(opts: { queries?: number; charts?: boolean }) {
  const { data: st } = await db.from('tn_state').select('*').eq('id', 1).single();
  const per = Math.min(opts.queries ?? 4, 8);
  const cursor = st.query_cursor || 0;
  const picked = Array.from({ length: per }, (_, i) => QUERIES[(cursor + i) % QUERIES.length]);
  const after = new Date(Date.now() - 14 * 864e5).toISOString();
  const found = new Map<string, { video: string; query: string }>(); // video id -> where it came from
  const errors: string[] = [];
  for (const [i, q] of picked.entries()) {
    try {
      const j = await yt('search', { part: 'snippet', type: 'video', q, order: 'viewCount', publishedAfter: after, regionCode: 'US', relevanceLanguage: 'en',
        maxResults: 50, videoDuration: ['medium', 'short', 'long'][(cursor + i) % 3] }, 100);
      for (const it of j.items || []) if (it.id?.videoId) found.set(it.id.videoId, { video: it.id.videoId, query: q });
    } catch (e) { errors.push(q + ': ' + (e as Error).message); if ((e as any).status === 403) break; }
  }
  const today = dhakaDay();
  if (opts.charts !== false && st.chart_day !== today) {
    for (const cat of CHART_CATEGORIES) {
      try {
        let page = '';
        for (let p = 0; p < 4; p++) {
          const j = await yt('videos', { part: 'id', chart: 'mostPopular', regionCode: 'US', videoCategoryId: cat, maxResults: 50, ...(page ? { pageToken: page } : {}) });
          for (const it of j.items || []) if (!found.has(it.id)) found.set(it.id, { video: it.id, query: 'US trending chart' });
          page = j.nextPageToken; if (!page) break;
        }
      } catch (e) { if (!/not found|invalid/i.test((e as Error).message)) errors.push('chart ' + cat + ': ' + (e as Error).message); }
    }
    await db.from('tn_state').update({ chart_day: today }).eq('id', 1);
  }
  // views + channel of every found video
  const vids: any[] = [];
  for (const part of chunk([...found.keys()], 50)) {
    const j = await yt('videos', { part: 'snippet,statistics', id: part.join(','), maxResults: 50 });
    vids.push(...(j.items || []));
  }
  const best = new Map<string, any>(); // channel -> its most viewed found video
  for (const v of vids) {
    const cid = v.snippet?.channelId; if (!cid) continue;
    const views = num(v.statistics?.viewCount) || 0;
    if (!best.has(cid) || views > best.get(cid).views) best.set(cid, { id: v.id, title: v.snippet?.title, views, query: found.get(v.id)?.query });
  }
  // skip channels we already decided about recently
  const ids = [...best.keys()];
  const known = new Map<string, any>();
  for (const part of chunk(ids, 300)) {
    const { data } = await db.from('tn_channels').select('id,status,last_found,source').in('id', part);
    for (const r of data || []) known.set(r.id, r);
  }
  const recheck = ids.filter((id) => { const k = known.get(id); return !k || (k.status === 'small' && Date.now() - new Date(k.last_found).getTime() > 7 * 864e5); });
  const infos = recheck.length ? await channelInfo(recheck) : [];
  let added = 0, old = 0, small = 0;
  const rows: any[] = [];
  for (const c of infos) {
    const row: any = channelRow(c), b = best.get(c.id);
    row.found_video = b?.id; row.found_title = b?.title; row.found_views = b?.views; row.found_query = b?.query; row.last_found = new Date().toISOString();
    if (!isNew(row.yt_created)) row.first_upload = await firstUpload(c.id, row.videos);
    rows.push(row);
    if (!isNew(row.yt_created) && !isNew(row.first_upload)) { row.status = 'too_old'; old++; }
    else if ((row.views || 0) < MIN_CHANNEL_VIEWS && (b?.views || 0) < MIN_VIDEO_VIEWS) { row.status = 'small'; small++; }
    else { row.status = 'candidate'; added++; }
  }
  // already-known channels that were seen again: just note it
  const seenAgain = ids.filter((id) => known.has(id) && !recheck.includes(id));
  if (seenAgain.length) await db.from('tn_channels').update({ last_found: new Date().toISOString() }).in('id', seenAgain);
  for (const part of chunk(rows, 200)) { const { error } = await db.from('tn_channels').upsert(part, { onConflict: 'id' }); if (error) errors.push(error.message); }
  await db.from('tn_state').update({ query_cursor: (cursor + per) % QUERIES.length }).eq('id', 1);
  const res = { action: 'discover', queries: picked, videos: vids.length, channels: ids.length, new_candidates: added, too_old: old, too_small: small, errors };
  await logRun(res);
  return res;
}

// ------------------------------------------------------------------ Gemini check
async function geminiImages(prompt: string, images: string[]) {
  const { data: rows } = await db.from('hisab_secrets').select('gemini_keys');
  const keys = (rows || []).flatMap((r: any) => r.gemini_keys || []);
  if (!keys.length) throw new Error('No Gemini key saved (Hisab secrets)');
  const parts: any[] = [{ text: prompt }];
  for (const url of images) {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!r?.ok) continue;
    parts.push({ inline_data: { mime_type: 'image/jpeg', data: encodeBase64(new Uint8Array(await r.arrayBuffer())) } });
  }
  const body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { maxOutputTokens: 1024, temperature: 0, responseMimeType: 'application/json' } });
  const errors: string[] = [];
  for (const key of keys) for (const m of ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview']) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(35000) }).catch(() => null);
    if (!r || !r.ok) { errors.push(m + ' ' + (r?.status ?? 'timeout')); continue; }
    const g = await r.json();
    const txt = (g.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
    try { return JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)); } catch { errors.push(m + ' bad json'); }
  }
  throw new Error('Gemini failed: ' + errors.slice(0, 6).join(', '));
}
async function judge(c: any) {
  const j = await yt('playlistItems', { part: 'snippet', playlistId: 'UU' + c.id.slice(2), maxResults: 8 });
  const items = (j.items || []).map((i: any) => ({ t: i.snippet.title, img: i.snippet.thumbnails?.medium?.url || i.snippet.thumbnails?.default?.url })).filter((i: any) => i.img);
  if (!items.length) return { faceless: false, why: 'No uploads to check', confidence: 0 };
  return await geminiImages(`You help a team that builds faceless YouTube channels for a US audience. Attached are the latest video thumbnails of one channel.
Channel name: ${c.title}. Description: ${(c.description || '').slice(0, 300).replace(/\s+/g, ' ')}
Latest titles: ${items.map((i: any) => i.t).join(' | ')}
Answer ONLY JSON:
{"faceless": true if the videos are made without the creator showing their own face on camera (animation, AI images or video, stock footage, gameplay, screen recordings, text with voiceover, hands only, clip compilations). false if a real host or creator regularly appears on camera (vlogs, talking head, real-people challenges, podcasts with visible hosts, a real family or kids on camera),
 "niche": "2-5 word specific niche name, for example Stickman survival stories or Animated what-if science",
 "category": one of ${JSON.stringify(CATEGORIES)},
 "style": "2d" | "3d" | "ai" | "stock" | "gameplay" | "text" | "real" | "mixed",
 "english": true if the titles and videos are in English or have no spoken words (music, sounds only), false for any other language,
 "audience": "kids" | "teens" | "adults" | "all",
 "why": "one short plain sentence on why these videos get views",
 "confidence": 0-1}`, items.slice(0, 5).map((i: any) => i.img));
}
async function checkOne(c: any) {
  try {
    const v: any = await Promise.race([judge(c), new Promise((_, rej) => setTimeout(() => rej(new Error('AI check took too long')), 75_000))]);
    const manual = c.source === 'manual';
    const faceless = !!v?.faceless, english = v?.english !== false;
    const upd: any = { faceless, english, niche: v?.niche || null, category: CATEGORIES.includes(v?.category) ? v.category : 'Other', style: v?.style || null, audience: v?.audience || null,
      why: v?.why || null, confidence: num(v?.confidence), checked_at: new Date().toISOString(), check_error: null,
      status: (faceless && english) || manual ? 'tracked' : 'not_faceless' };
    if (upd.status === 'tracked' && !c.tracked_at) upd.tracked_at = new Date().toISOString();
    await db.from('tn_channels').update(upd).eq('id', c.id);
    return { id: c.id, title: c.title, faceless, tracked: upd.status === 'tracked', niche: upd.niche };
  } catch (e) {
    // after 3 failed tries a channel stops waiting
    const tries = (c.check_error?.match(/^\[(\d)\]/)?.[1] ? Number(c.check_error.match(/^\[(\d)\]/)[1]) : 0) + 1;
    await db.from('tn_channels').update({ check_error: `[${tries}] ` + (e as Error).message.slice(0, 280), checked_at: new Date().toISOString(), ...(tries >= 3 ? { status: 'error' } : {}) }).eq('id', c.id);
    return { id: c.id, title: c.title, error: (e as Error).message };
  }
}
async function check(opts: { limit?: number; ids?: string[] }) {
  let q = db.from('tn_channels').select('*');
  q = opts.ids?.length ? q.in('id', opts.ids) : q.eq('status', 'candidate').order('found_views', { ascending: false, nullsFirst: false }).limit(Math.min(opts.limit ?? 8, 12));
  const { data: list } = await q;
  const done: any[] = [];
  // up to 8 channels at once, so a slow AI answer does not hold up the rest
  for (const part of chunk(list || [], 8)) {
    done.push(...await Promise.all(part.map(checkOne)));
    if (done.some((d) => /Gemini failed: .*429/.test(d.error || ''))) break;
  }
  const tracked = done.filter((d) => d.tracked).map((d) => d.id);
  if (tracked.length) await syncChannels(tracked).catch(() => null);
  const res = { action: 'check', checked: done.length, tracked: tracked.length, done };
  if (!opts.ids) await logRun(res);
  return res;
}

// ------------------------------------------------------------------ sync
async function playlist(id: string, n: number) {
  const j = await yt('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: n }).catch(() => null);
  return (j?.items || []).map((i: any) => i.contentDetails?.videoId).filter(Boolean) as string[];
}
async function syncChannels(ids: string[]) {
  const today = dhakaDay(), now = new Date().toISOString();
  const infos = await channelInfo(ids);
  const { data: fv } = await db.from('tn_channels').select('id,found_video').in('id', ids);
  const foundVideo = new Map((fv || []).map((r: any) => [r.id, r.found_video]));
  for (const c of infos) {
    const row = channelRow(c);
    // latest 30 uploads, plus the video that made us find the channel (it may be older)
    const latest = [...new Set([...(await playlist('UU' + c.id.slice(2), 30)), foundVideo.get(c.id)].filter(Boolean))].slice(0, 50) as string[];
    const shorts = new Set(await playlist('UUSH' + c.id.slice(2), 30));
    const vids: any[] = [];
    if (latest.length) { const j = await yt('videos', { part: 'snippet,statistics,contentDetails', id: latest.join(','), maxResults: 50 }); vids.push(...(j.items || [])); }
    const vrows = vids.map((v) => {
      const s = seconds(v.contentDetails?.duration);
      return { id: v.id, channel_id: c.id, title: v.snippet?.title, thumb: thumb(v.snippet?.thumbnails), published_at: v.snippet?.publishedAt, seconds: s,
        is_short: shorts.size ? shorts.has(v.id) : (s != null && s <= SHORT_MAX), views: num(v.statistics?.viewCount), likes: num(v.statistics?.likeCount), comments: num(v.statistics?.commentCount), synced_at: now };
    });
    if (vrows.length) {
      await db.from('tn_videos').upsert(vrows, { onConflict: 'id' });
      await db.from('tn_video_days').upsert(vrows.map((v) => ({ video_id: v.id, day: today, views: v.views })), { onConflict: 'video_id,day' });
    }
    const viewsList = vrows.map((v) => v.views || 0).sort((a, b) => a - b);
    const median = viewsList.length ? viewsList[Math.floor(viewsList.length / 2)] : null;
    const dates = vrows.map((v) => new Date(v.published_at).getTime()).sort((a, b) => b - a);
    const gap = dates.length > 1 ? (dates[0] - dates[dates.length - 1]) / 864e5 / (dates.length - 1) : null;
    const first = !isNew(row.yt_created) ? await firstUpload(c.id, row.videos) : null;
    await db.from('tn_channels').update({ ...row, ...(first ? { first_upload: first } : {}), synced_at: now, avg_views: median, shorts_share: vrows.length ? vrows.filter((v) => v.is_short).length / vrows.length : null,
      upload_gap_days: gap == null ? null : Math.round(gap * 10) / 10 }).eq('id', c.id);
    await db.from('tn_channel_days').upsert({ channel_id: c.id, day: today, subs: row.subs, views: row.views, videos: row.videos }, { onConflict: 'channel_id,day' });
  }
  return infos.length;
}
async function sync(opts: { limit?: number; force?: boolean }) {
  const cutoff = new Date(Date.now() - (opts.force ? 0 : 20) * 3600e3).toISOString();
  const { data } = await db.from('tn_channels').select('id').eq('status', 'tracked').or(`synced_at.is.null,synced_at.lt.${cutoff}`).order('synced_at', { ascending: true, nullsFirst: true }).limit(Math.min(opts.limit ?? 25, 50));
  const ids = (data || []).map((r: any) => r.id);
  const n = ids.length ? await syncChannels(ids) : 0;
  // keep the tables small: video snapshots older than 120 days
  await db.from('tn_video_days').delete().lt('day', new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10));
  const res = { action: 'sync', synced: n };
  if (n) await logRun(res);
  return res;
}

// ------------------------------------------------------------------ add by hand
async function resolveChannel(s: string) {
  s = s.trim();
  let id = s.match(/(UC[\w-]{22})/)?.[1];
  if (id) return id;
  const handle = s.match(/@([\w.\-%]+)/)?.[1] || (/^[\w.\-]+$/.test(s) ? s : null);
  if (!handle) throw new Error('Not a channel link: ' + s);
  const j = await yt('channels', { part: 'id', forHandle: '@' + decodeURIComponent(handle) });
  id = j.items?.[0]?.id;
  if (!id) throw new Error('Channel not found: ' + s);
  return id;
}
async function add(opts: { channels: string[] }) {
  const ids: string[] = [], errors: string[] = [];
  for (const s of (opts.channels || []).slice(0, 20)) { try { ids.push(await resolveChannel(s)); } catch (e) { errors.push((e as Error).message); } }
  const infos = ids.length ? await channelInfo(ids) : [];
  const rows: any[] = [];
  for (const c of infos) {
    const row: any = { ...channelRow(c), status: 'candidate', source: 'manual', found_query: 'Added by us', last_found: new Date().toISOString() };
    if (!isNew(row.yt_created)) row.first_upload = await firstUpload(c.id, row.videos);
    rows.push(row);
  }
  if (rows.length) {
    // a channel found earlier by search keeps its search facts; only the source and status change
    await db.from('tn_channels').upsert(rows, { onConflict: 'id' });
  }
  const res = rows.length ? await check({ ids: rows.map((r) => r.id) }) : { done: [] };
  return { added: rows.map((r) => ({ id: r.id, title: r.title })), checked: res.done, errors };
}

// ------------------------------------------------------------------ auth
async function isTeam(req: Request, body: any) {
  if (body?.admin_token) {
    const { data } = await db.from('ca_admin').select('token').eq('id', 1).maybeSingle();
    if (data?.token && data.token === body.admin_token) return 'cron';
  }
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || '';
  if (!token) return null;
  const { data } = await db.auth.getUser(token).catch(() => ({ data: { user: null } }));
  if (!data?.user) return null;
  const { data: p } = await db.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
  return p?.role === 'owner' || p?.role === 'manager' ? 'team' : null;
}

Deno.serve(async (req) => {
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  if (!KEY) return reply({ error: 'YOUTUBE_API_KEY is not set in Supabase secrets' }, 503);
  units = 0;
  try {
    const body = await req.json().catch(() => ({}));
    const who = await isTeam(req, body);
    if (!who) return reply({ error: 'Team only' }, 403);
    switch (body.action) {
      case 'discover': return reply(await discover({ queries: body.queries, charts: body.charts }));
      case 'check': return reply(await check({ limit: body.limit }));
      case 'sync': return reply(await sync({ limit: body.limit, force: body.force }));
      case 'add': return reply(await add(body));
      case 'refresh': {
        const d = await discover({ queries: 2 });
        const c = await check({ limit: 4 });
        const s = await sync({ limit: 10 });
        return reply({ discover: d, check: c, sync: s, units });
      }
      default: return reply({ error: 'Unknown action' }, 400);
    }
  } catch (e) {
    console.error(e);
    return reply({ error: (e as Error).message || 'Something went wrong' }, 500);
  }
});
