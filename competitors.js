'use strict';
/* Competitor Radar (owner + managers): competitor YouTube channels tracked daily by the competitor-sync
   edge function. Reads everything with one call to public.ca_dashboard(); team actions go through
   public.ca_team_action() (add / remove channels, refresh, AI report). Comment and topic summaries are
   written by Gemini overnight. See docs/competitor-radar.md. */
const CR = { data: null, at: 0, niches: null, niche: 'female-3d-workout', tab: 'hits', period: 30, chan: '', q: '', open: new Set(), shown: 40,
  f: { len: '', size: '', lang: '', country: '', out: '', views: '', src: '', style: '', sort: '' }, list: { key: '', rows: null, total: 0, channels: 0, seq: 0 } };
try { const s = JSON.parse(localStorage.getItem('cr_filters') || '{}'); Object.assign(CR, { ...s, f: { ...CR.f, ...(s.f || {}) } }); CR.open = new Set(); CR.shown = 40; } catch {}
const crSave = () => { try { localStorage.setItem('cr_filters', JSON.stringify({ niche: CR.niche, tab: CR.tab, period: CR.period, chan: CR.chan, f: CR.f })); } catch {} };
/* Filters. Video lists (New hits, Old videos rising, All-time outliers) are filtered in the database by rpc ca_radar,
   so a narrow filter still searches every tracked video, not only the top of a list. Ranges are "min-max". */
const CR_VIDEO_TABS = ['hits', 'rising', 'outliers'];
const CR_PERIODS = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']];
const CR_OPTS = {
  len: [['', 'Any length'], ['0-300', 'Under 5 min'], ['300-600', '5–10 min'], ['600-1200', '10–20 min'], ['1200-1800', '20–30 min'], ['1800-', '30+ min']],
  size: [['', 'Any channel size'], ['0-10000', 'Under 10K subs'], ['10000-50000', '10K–50K subs'], ['50000-200000', '50K–200K subs'], ['200000-1000000', '200K–1M subs'], ['1000000-', '1M+ subs']],
  out: [['', 'Any outlier score'], ['2', 'Outlier 2x+'], ['3', 'Outlier 3x+'], ['5', 'Outlier 5x+'], ['10', 'Outlier 10x+']],
  views: [['', 'Any views'], ['1000', '1K+ views'], ['10000', '10K+ views'], ['100000', '100K+ views'], ['1000000', '1M+ views']],
  src: [['', 'Any source'], ['manual', 'Added by us'], ['found', 'Found by AI']],
  style: [['', 'Any style'], ['3d', '3D animation'], ['2d', '2D animation'], ['real', 'Real footage'], ['mixed', 'Mixed style'], ['unknown', 'Style not set']],
  sort: [['', 'Sort: default'], ['outlier', 'Sort: outlier score'], ['views', 'Sort: most viewed'], ['vph', 'Sort: views per hour'], ['gain7', 'Sort: 7-day gain'], ['latest', 'Sort: newest']]
};
const CR_CH_FILTERS = ['size', 'lang', 'country', 'src', 'style']; // the ones that also narrow the Channels tab
/* Shorts tabs (ca_niches.format = 'short') track Shorts only, so lengths are in seconds. */
const CR_LEN_SHORT = [['', 'Any length'], ['0-15', 'Under 15 s'], ['15-30', '15–30 s'], ['30-60', '30–60 s'], ['60-', '1–3 min']];
const crShort = () => CR.data?.niche?.format === 'short';
const crOpts = (k) => k === 'len' && crShort() ? CR_LEN_SHORT : (CR_OPTS[k] || crFacet(k));
const crRange = (s) => { const [a, b] = String(s || '').split('-'); return [a || null, b || null]; };
const crName = (type, code) => { if (!code || code === '??' || code === 'und') return type === 'region' ? 'Country not set' : 'Language not known'; try { return new Intl.DisplayNames(['en'], { type }).of(type === 'region' ? code.toUpperCase() : code) || code; } catch { return code; } };
/* Language and country choices come from this tab's own channels, most common first. */
function crFacet(key) {
  const n = {};
  for (const c of CR.data?.channels || []) { const k = key === 'country' ? (c.country || '??') : (c.lang || 'und'); n[k] = (n[k] || 0) + 1; }
  if (CR.f[key] && !n[CR.f[key]]) n[CR.f[key]] = 0;
  return [['', key === 'country' ? 'Any country' : 'Any language'], ...Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${crName(key === 'country' ? 'region' : 'language', k)} (${v})`])];
}
const crActive = () => Object.entries(CR.f).filter(([k, v]) => v && (CR_VIDEO_TABS.includes(CR.tab) ? true : CR.tab === 'channels' && CR_CH_FILTERS.includes(k))).length;
function crChanOk(c) {
  const [smin, smax] = crRange(CR.f.size), subs = Number(c.subs);
  return (!CR.f.size || (c.subs != null && (!smin || subs >= +smin) && (!smax || subs < +smax))) && (!CR.f.lang || (c.lang || 'und') === CR.f.lang)
    && (!CR.f.country || (c.country || '??') === CR.f.country) && (!CR.f.src || (CR.f.src === 'found') === !!c.discovered) && (!CR.f.style || (c.style || 'unknown') === CR.f.style);
}
function crParams() {
  const [dmin, dmax] = crRange(CR.f.len), [smin, smax] = crRange(CR.f.size);
  return { tab: CR.tab, days: CR.tab === 'hits' ? CR.period : null, q: CR.q.trim() || null, channel: CR.chan || null, lang: CR.f.lang || null, country: CR.f.country || null,
    source: CR.f.src || null, style: CR.f.style || null, subs_min: smin, subs_max: smax, dur_min: dmin, dur_max: dmax, min_views: CR.f.views || null, min_outlier: CR.f.out || null, sort: CR.f.sort || null };
}
const crN = (v) => { if (v == null || v === '') return '—'; v = Number(v); return Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + 'K' : String(Math.round(v)); };
const crX = (o) => o == null ? '—' : (Number(o) >= 100 ? Math.round(o).toLocaleString('en-US') : Number(o).toFixed(1)) + 'x';
const crAgo = (iso) => { if (!iso) return ''; const d = (Date.now() - new Date(iso)) / 864e5; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? Math.floor(d) + ' days ago' : d < 730 ? Math.floor(d / 30) + ' months ago' : Math.floor(d / 365) + ' years ago'; };
const crDur = (s) => s == null ? '' : s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const crYt = (id) => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
/* How a channel makes its videos (Shorts tabs): 3D animation is what we make, so it is marked first. */
const CR_STYLE = { '3d': ['3D', 'teal'], '2d': ['2D', 'sun'], real: ['Real', 'grey'], mixed: ['Mixed', 'grey'] };
const crStyle = (st) => CR_STYLE[st] ? ` <span class="pill ${CR_STYLE[st][1]}" title="How this channel makes its videos">${CR_STYLE[st][0]}</span>` : '';
const crCh = (id) => (CR.data?.channels || []).find((c) => c.id === id)?.title || '';

async function crLoad(force) {
  if (!force && CR.data && Date.now() - CR.at < 5 * 60e3) return;
  if (!CR.niches) { const r = await sb.rpc('ca_niche_list'); if (!r.error) CR.niches = r.data || []; }
  if (CR.niches?.length && !CR.niches.some((n) => n.id === CR.niche)) CR.niche = CR.niches[0].id;
  const { data, error } = await sb.rpc('ca_dashboard', { p_niche: CR.niche });
  if (error) throw new Error(/Team only/.test(error.message) ? 'Only the owner and managers can open Competitor Radar.' : error.message);
  CR.data = data; CR.at = Date.now(); CR.list.key = '';
  if (CR.f.len && !crOpts('len').some(([v]) => v === CR.f.len)) { CR.f.len = ''; crSave(); } // a length range from the other format
  if (CR.f.style && !crShort()) { CR.f.style = ''; crSave(); } // style is a Shorts-tab filter
  const rv = await sb.rpc('ca_discovery_list', { p_niche: CR.niche }); CR.review = rv.error ? [] : (rv.data || []);
}
async function crAction(body) { const { data, error } = await sb.rpc('ca_team_action', { body }); if (error) throw error; return data; }

async function renderCompetitors() {
  const v = $('#view');
  if (!CR.data) v.innerHTML = head('Competitor Radar', 'Loading competitor data…') + '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  try { await crLoad(); } catch (e) { v.innerHTML = errorBox(e.message); return; }
  const d = CR.data, t = d.totals || {}, days = d.snapshot_days || 0;
  const sync = d.last_sync ? new Date(d.last_sync).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet';
  const tabs = [['hits', 'New hits'], ['rising', 'Old videos rising'], ['outliers', 'All-time outliers'], ['channels', 'Channels'], ['review', 'Waiting list'], ['comments', 'Comment insights'], ['topics', 'AI topic report']];
  v.innerHTML = head(`Competitor Radar <span class="cr-niche">· ${esc(d.niche?.name || 'Female 3D Workout')}</span>`, `Updated ${esc(sync)} (Dhaka) · ${days} ${days === 1 ? 'day' : 'days'} of history · refreshes every night`,
    `<button class="btn btn-ghost" id="cr-sync"><i class="ti ti-refresh"></i>Refresh</button><button class="btn btn-primary" id="cr-add"><i class="ti ti-plus"></i>Add channels</button>`) +
    ((CR.niches || []).length > 1 ? `<div class="cr-niches">${CR.niches.map((n) => `<button class="cr-nichebtn${n.id === CR.niche ? ' on' : ''}" data-cr-niche="${esc(n.id)}">${esc(n.name)}<small>${n.channels ?? 0}</small></button>`).join('')}</div>` : '') +
    `<div class="cr-kpis">
      <div class="glass cr-kpi"><b>${t.channels ?? 0}</b><span>Channels tracked</span></div>
      <div class="glass cr-kpi"><b>${crN(t.videos)}</b><span>Videos tracked</span></div>
      <div class="glass cr-kpi"><b>${t.uploads_7d ?? 0}</b><span>Uploads this week</span></div>
      <div class="glass cr-kpi"><b class="teal">${days >= 2 ? crN(t.views_7d) : '—'}</b><span>New views, last 7 days</span></div>
    </div>` +
    (d.topic?.report?.headline ? `<div class="cr-signal"><em>This week's signal</em>${esc(d.topic.report.headline)}</div>` : '') +
    `<div class="glass cr-rail" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${CR.tab === k ? 'on' : ''}">${l}${k === 'review' && (CR.review || []).length ? `<small class="cr-count">${CR.review.length}</small>` : ''}</button>`).join('')}</div>
    <div class="cr-bar">
      <div class="seg" id="cr-period">${CR_PERIODS.map(([k, l]) => `<button data-v="${k}" class="${CR.period === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select class="inp cr-sel" id="cr-chan" aria-label="Channel"><option value="">All channels (${(d.channels || []).length})</option>${(d.channels || []).map((c) => `<option value="${esc(c.id)}" ${CR.chan === c.id ? 'selected' : ''}>${esc(c.title || c.id)}</option>`).join('')}</select>
      <input class="inp cr-q" id="cr-q" type="search" placeholder="${crShort() ? 'Search titles — what if, swallow, dragon…' : 'Search titles — belly, wall pilates, chair…'}" value="${esc(CR.q)}" aria-label="Search titles">
    </div>
    <div class="cr-filters" id="cr-filters">${['len', 'size', 'lang', 'country', 'out', 'views', 'src', ...(crShort() ? ['style'] : []), 'sort'].map((k) => `<select class="inp cr-sel cr-f${CR.f[k] ? ' on' : ''}" data-f="${k}" aria-label="${k}">${crOpts(k).map(([v, l]) => `<option value="${esc(v)}" ${CR.f[k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`).join('')}<button class="btn btn-ghost btn-sm" id="cr-reset" hidden><i class="ti ti-filter-off"></i>Clear filters</button></div>
    <p class="hint cr-note" id="cr-note"></p>
    <div id="cr-body"></div>`;
  crBind();
  crBody();
}

function crFilt(list) {
  const q = CR.q.trim().toLowerCase();
  return list.filter((x) => !!x.is_short === crShort() && (!CR.chan || x.channel_id === CR.chan) && (!q || (x.title || '').toLowerCase().includes(q)));
}
function crInsight(id, extra = '') {
  const r = CR.data.comments?.[id];
  if (!r) return `<div class="cr-ins"><div class="cr-lead">No AI comment summary for this video yet. New videos and big outliers are read every night.</div>${extra}</div>`;
  const sec = (t, a) => a?.length ? `<div><h4>${t}</h4><ul>${a.map((y) => `<li>${esc(y)}</li>`).join('')}</ul></div>` : '';
  return `<div class="cr-ins"><div class="cr-lead">${esc(r.summary)}</div>${sec('What viewers want', r.wants)}${sec('Repeated questions', r.questions)}${sec('Complaints', r.complaints)}${sec('What they loved', r.praise)}${sec('Ideas for us', r.ideas)}${extra}</div>`;
}
/* A radar row with its channel's name, avatar and typical views filled in (for cards and the Shorts player). */
function crEnrich(x, chs) {
  const D2 = CR.data; chs ||= Object.fromEntries((D2.channels || []).map((c) => [c.id, c]));
  const c = chs[x.channel_id] || {};
  return { ...x, channel: x.channel ?? c.title, channel_thumb: x.channel_thumb ?? c.thumb, median: x.median ?? c.median ?? (crShort() ? c.median_short : c.median_long), has_insight: x.has_insight ?? !!D2.comments?.[x.id], style: x.style ?? c.style };
}
function crRows(list, kind, total = list.length, shown = CR.shown) {
  if (!list.length) return `<div class="glass card empty">No videos match these filters.${crActive() ? ' Try removing one, or press Clear filters.' : ''}</div>`;
  const D2 = CR.data, chs = Object.fromEntries((D2.channels || []).map((c) => [c.id, c]));
  const val = (x) => kind === 'rising' ? (x.gain_7d || 0) : Math.log10(1 + (Number(x.outlier) || 0));
  const max = Math.max(...list.map(val), 0.0001);
  const cards = list.slice(0, shown).map((x, i) => {
    const v = crEnrich(x, chs);
    const w = Math.max(3, val(x) / max * 100).toFixed(1);
    const bar = kind === 'rising' ? `<span class="cr-ob sun"><span><i style="width:${w}%"></i></span><b>+${crN(x.gain_7d)}</b></span>` : `<span class="cr-ob"><span><i style="width:${w}%"></i></span><b>${crX(x.outlier)}</b></span>`;
    return fdCard(v, { rank: i + 1, extra: kind === 'rising' ? bar : '' });
  }).join('');
  const left = total - Math.min(list.length, shown);
  return `<div class="fd-grid cr-grid">${cards}</div>${left > 0 ? `<div class="cr-pager"><button class="btn btn-ghost" id="cr-more">Show more (${left.toLocaleString('en-US')})</button></div>` : '<div style="height:30px"></div>'}`;
}
function crChannels() {
  const d = CR.data, ch = (d.channels || []).filter((c) => (!CR.chan || c.id === CR.chan) && crChanOk(c));
  if (!ch.length) return '<div class="glass card empty">No channels match these filters.</div>';
  return `<div class="glass cr-sheet cr-scroll"><table class="cr-tbl"><thead><tr><th>Channel</th><th>Country</th><th>Language</th><th>Subs</th><th>Uploads 7d</th><th>Uploads 30d</th><th>New views 7d</th><th>Typical views</th><th>Best 30d</th><th>Updated</th><th></th></tr></thead><tbody>${ch.map((c) => `<tr>
    <td><a href="https://www.youtube.com/channel/${esc(c.id)}" target="_blank" rel="noopener"><b>${esc(c.title || c.id)}</b></a>${crStyle(c.style)}${c.discovered ? ' <span class="fd-new" title="Found automatically by AI discovery">Found by AI</span>' : ''}${c.sync_error ? `<div class="cr-err">${esc(c.sync_error)}</div>` : ''}</td>
    <td>${c.country ? esc(crName('region', c.country)) : '—'}</td><td>${c.lang ? esc(crName('language', c.lang)) : '—'}</td><td>${crN(c.subs)}</td><td>${c.uploads_7d ?? 0}</td><td>${c.uploads_30d ?? 0}</td><td>${d.snapshot_days >= 2 ? crN(c.views_7d) : '—'}</td><td>${crN(c.median ?? (crShort() ? c.median_short : c.median_long))}</td>
    <td class="${Number(c.best_30d) >= 5 ? 'cr-hot' : ''}">${crX(c.best_30d)}</td><td>${c.last_synced_at ? crAgo(c.last_synced_at) : 'waiting'}</td>
    <td><button class="btn btn-ghost btn-sm" data-rm="${esc(c.id)}">Remove</button></td></tr>`).join('')}</tbody></table></div>`;
}
function crComments() {
  const d = CR.data, all = [...(d.recent || []), ...(d.rising || []), ...(d.alltime || []), ...(d.comment_videos || [])];
  const seen = new Set(), list = crFilt(all).filter((x) => d.comments?.[x.id] && !d.comments[x.id].disabled && !seen.has(x.id) && seen.add(x.id));
  list.sort((a, b) => new Date(d.comments[b.id].at) - new Date(d.comments[a.id].at));
  if (!list.length) return '<div class="glass card empty">No comment insights yet. New and hit videos are read every night.</div>';
  const mood = { positive: '', mixed: 'sun', negative: 'rose' };
  return '<div class="cr-cards">' + list.slice(0, CR.shown).map((x) => { const r = d.comments[x.id]; return `<article class="glass cr-card"><h3>${esc(x.title)}</h3><p class="hint">${esc(crCh(x.channel_id))} · ${crN(x.views)} views · ${crX(x.outlier)} <span class="pill ${mood[r.mood] ?? 'grey'}">${esc(r.mood || '')}</span></p>${crInsight(x.id, `<div class="cr-foot"><a href="${crYt(x.id)}" target="_blank" rel="noopener">Watch on YouTube <i class="ti ti-external-link"></i></a></div>`)}</article>`; }).join('') + '</div>';
}
/* Waiting list: channels AI discovery found and approved. Nothing here is tracked until a person presses Track. */
function crReview() {
  const list = CR.review || [];
  if (!list.length) return '<div class="glass card empty"><i class="ti ti-checks"></i><b>The waiting list is empty</b>When AI finds a new channel for this tab, it waits here for your yes before it is tracked.</div>';
  return '<div class="cr-cards">' + list.map((c) => `<article class="glass cr-card" data-rv="${esc(c.id)}"><h3>${esc(c.title || c.id)}</h3>
    <p class="hint">${c.subscribers != null ? crN(c.subscribers) + ' subscribers · ' : ''}found ${crAgo(c.found_at)}</p>
    <p><b>Best recent video:</b> ${esc(c.sample || '—')} · ${crN(c.best_views)} views</p>
    ${c.note ? `<p class="hint">AI check: ${esc(c.note)}${c.confidence != null ? ` (${Math.round(Number(c.confidence) * 100)}% sure)` : ''}</p>` : ''}
    <div class="cr-rv"><a class="btn btn-ghost btn-sm" href="https://www.youtube.com/channel/${encodeURIComponent(c.id)}/videos" target="_blank" rel="noopener"><i class="ti ti-brand-youtube"></i>Open on YouTube</a>
      <button class="btn btn-primary btn-sm" data-rv-ok="${esc(c.id)}"><i class="ti ti-radar-2"></i>Track</button><button class="btn btn-ghost btn-sm" data-rv-no="${esc(c.id)}">Not a competitor</button></div></article>`).join('') + '</div>';
}
function crTopics() {
  const d = CR.data, t = d.topic;
  const btn = `<div class="cr-bar"><button class="btn btn-primary" id="cr-gen"><i class="ti ti-sparkles"></i>Generate a new report</button><span class="hint">A new report also arrives every Monday morning.</span></div>`;
  if (!t) return btn + '<div class="glass card empty">No report yet.</div>';
  const r = t.report || {}, vid = new Map([...(d.recent || []), ...(d.rising || []), ...(d.alltime || [])].map((x) => [x.id, x]));
  const ev = (ids) => (ids || []).filter((id) => vid.has(id)).slice(0, 4).map((id) => `<a href="${crYt(id)}" target="_blank" rel="noopener">${esc((vid.get(id).title || '').slice(0, 42))}… · ${crX(vid.get(id).outlier)}</a>`).join('');
  const ul = (a) => (a || []).length ? '<ul>' + a.map((y) => `<li>${esc(y)}</li>`).join('') + '</ul>' : '<p class="hint">—</p>';
  const card = (title, f, body, e) => `<div class="glass cr-card"><h3>${esc(title)}</h3><p>${esc(body)}</p>${ev(e) ? `<div class="cr-ev">${ev(e)}</div>` : ''}</div>`;
  return btn + `<div class="cr-hero"><small>Report from ${new Date(t.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · ${esc(t.model || '')}</small><h2>${esc(r.headline)}</h2></div>
    <h3 class="cr-sec">Topics winning right now</h3><div class="cr-cards">${(r.winning_topics || []).map((w) => card(w.topic, w.format, w.why, w.evidence)).join('')}</div>
    <h3 class="cr-sec">Videos we could make</h3><div class="cr-cards">${(r.content_ideas || []).map((c) => card(c.title, c.format, c.why, c.evidence)).join('')}</div>
    <div class="cr-cards" style="margin-top:22px"><div class="glass cr-card"><h3>Title patterns</h3>${ul(r.title_patterns)}</div><div class="glass cr-card"><h3>Formats that work</h3>${ul(r.formats)}</div><div class="glass cr-card"><h3>What viewers ask for</h3>${ul(r.audience_wants)}</div><div class="glass cr-card"><h3>What isn't working</h3>${ul(r.avoid)}</div></div>`;
}
function crBody() {
  const d = CR.data, tab = CR.tab, note = $('#cr-note');
  const video = CR_VIDEO_TABS.includes(tab);
  $('#cr-period').hidden = tab !== 'hits'; $('#cr-q').hidden = tab === 'channels' || tab === 'topics' || tab === 'review'; $('#cr-chan').hidden = tab === 'topics' || tab === 'review';
  $('#cr-filters').hidden = !video && tab !== 'channels';
  document.querySelectorAll('#cr-filters .cr-f').forEach((s) => { s.hidden = !video && !CR_CH_FILTERS.includes(s.dataset.f); s.classList.toggle('on', !!CR.f[s.dataset.f]); });
  $('#cr-reset').hidden = !crActive();
  note.classList.remove('cr-warn'); note.textContent = '';
  if (video) return crList();
  let html;
  if (tab === 'channels') { html = crChannels(); note.textContent = crShort() ? 'Typical views = the median of each channel\'s last 50 Shorts. Outlier scores are measured against it. This is a Shorts tab: long videos are not tracked here.' : 'Typical views = the median of each channel\'s last 30 long videos. Outlier scores are measured against it. Shorts are not tracked.'; }
  else if (tab === 'review') { html = crReview(); note.textContent = 'Channels that AI discovery found for this tab. A channel is only tracked after you press Track; "Not a competitor" removes it from the list for good.'; }
  else if (tab === 'comments') html = crComments();
  else html = crTopics();
  $('#cr-body').innerHTML = html;
}
/* New hits / Old videos rising / All-time outliers: one filtered, paged list from the database. */
async function crList(more) {
  const p = crParams(), key = CR.niche + JSON.stringify(p), L = CR.list;
  if (!more && L.key === key && L.rows) return crDraw();
  const seq = ++L.seq;
  if (!more) { L.key = key; L.rows = null; $('#cr-body').innerHTML = '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>'; }
  const { data, error } = await sb.rpc('ca_radar', { p_niche: CR.niche, p: { ...p, limit: 40, offset: more ? (L.rows || []).length : 0 } });
  if (seq !== L.seq || !$('#cr-body')) return;
  if (error) { L.key = ''; $('#cr-body').innerHTML = errorBox(error.message); return; }
  L.rows = more ? (L.rows || []).concat(data.rows || []) : (data.rows || []); L.total = data.total || 0; L.channels = data.channels || 0;
  crDraw();
}
function crDraw() {
  const d = CR.data, tab = CR.tab, L = CR.list, note = $('#cr-note');
  if (!CR_VIDEO_TABS.includes(tab) || !L.rows) return;
  $('#cr-body').innerHTML = crRows(L.rows, tab === 'rising' ? 'rising' : tab, L.total, L.rows.length);
  // Shorts tabs: a click on a ranked Short opens the swipe player, #1 down; more pages load as you swipe
  if (typeof fdReelSource === 'function') fdReelSource('#cr-body .cr-grid', { list: () => { const chs = Object.fromEntries((CR.data.channels || []).map((c) => [c.id, c])); return (CR.list.rows || []).map((x) => crEnrich(x, chs)); },
    more: async () => { if ((CR.list.rows || []).length < CR.list.total) await crList(true); } });
  const found = `${L.total.toLocaleString('en-US')} ${L.total === 1 ? 'video' : 'videos'} from ${L.channels} ${L.channels === 1 ? 'channel' : 'channels'}${crActive() || CR.q.trim() || CR.chan ? ' match your filters' : ''}. `;
  note.classList.remove('cr-warn');
  if (tab === 'hits') note.textContent = found + `${crShort() ? 'Shorts' : 'Long videos'} uploaded in the last ${CR.period === 365 ? 'year' : CR.period + ' days'}, ranked by outlier score: a video's views ÷ its channel's typical (median) views. Click a video to watch it with full analytics.`;
  else if (tab === 'rising') {
    if ((d.snapshot_days || 0) < 2) { note.classList.add('cr-warn'); note.textContent = 'This needs day-by-day view history, which started on 7 Dec. It fills in from the next day; the full 7-day picture arrives a week later.'; }
    else note.textContent = found + `Videos older than 2 months that gained the most views in the last ${Math.min(7, d.snapshot_days - 1)} days — a sign of evergreen topics.`;
  } else note.textContent = found + `The biggest ${crShort() ? 'Shorts' : 'long-video'} outliers of all time (1,000+ views).`;
}
function crBind() {
  document.querySelectorAll('.cr-rail button').forEach((b) => b.onclick = () => { CR.tab = b.dataset.tab; CR.shown = 40; crSave(); document.querySelectorAll('.cr-rail button').forEach((y) => y.classList.toggle('on', y === b)); crBody(); });
  for (const [id, key] of [['#cr-period', 'period']]) $(id).onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    CR[key] = key === 'period' ? +b.dataset.v : b.dataset.v; CR.shown = 40; crSave();
    $(id).querySelectorAll('button').forEach((y) => y.classList.toggle('on', y === b)); crBody();
  };
  $('#cr-chan').onchange = (e) => { CR.chan = e.target.value; CR.shown = 40; crSave(); crBody(); };
  let qt; $('#cr-q').oninput = (e) => { CR.q = e.target.value; CR.shown = 40; clearTimeout(qt); qt = setTimeout(crBody, CR_VIDEO_TABS.includes(CR.tab) ? 300 : 0); };
  $('#cr-filters').onchange = (e) => { const s = e.target.closest('.cr-f'); if (!s) return; CR.f[s.dataset.f] = s.value; CR.shown = 40; crSave(); crBody(); };
  $('#cr-reset').onclick = () => { for (const k of Object.keys(CR.f)) CR.f[k] = ''; document.querySelectorAll('#cr-filters .cr-f').forEach((s) => { s.value = ''; }); CR.shown = 40; crSave(); crBody(); };
  $('#cr-body').onclick = async (e) => {
    const more = e.target.closest('#cr-more');
    if (more) { if (CR_VIDEO_TABS.includes(CR.tab)) { more.disabled = true; more.textContent = 'Loading…'; crList(true); } else { CR.shown += 40; crBody(); } return; }
    const rv = e.target.closest('[data-rv-ok],[data-rv-no]');
    if (rv) {
      const track = rv.dataset.rvOk != null, id = track ? rv.dataset.rvOk : rv.dataset.rvNo;
      rv.closest('.cr-rv').querySelectorAll('button').forEach((b) => { b.disabled = true; });
      const { error } = await sb.rpc('ca_discovery_decide', { p_channel: id, p_track: track });
      if (error) { toast('Could not save: ' + error.message); rv.closest('.cr-rv').querySelectorAll('button').forEach((b) => { b.disabled = false; }); return; }
      CR.review = (CR.review || []).filter((c) => c.id !== id);
      toast(track ? 'Tracking — its videos arrive in a few minutes' : 'Removed from the waiting list');
      if (track) { CR.at = 0; if (CR.niches) CR.niches = null; }
      renderCompetitors();
      return;
    }
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      if (!await confirmDialog('Stop tracking this channel?', 'Its videos leave the lists. You can add it again later.', 'Remove channel')) return;
      try { await crAction({ action: 'remove', channel_id: rm.dataset.rm }); toast('Channel removed'); await crLoad(true); renderCompetitors(); } catch (y) { toast('Could not remove: ' + y.message); }
      return;
    }
    const gen = e.target.closest('#cr-gen');
    if (gen) {
      gen.disabled = true; gen.innerHTML = '<i class="ti ti-loader-2"></i>AI is writing the report… (about a minute)';
      try { await crAction({ action: 'topics', force: true, niche_id: CR.niche }); setTimeout(async () => { await crLoad(true).catch(() => {}); if (location.hash.startsWith('#/competitors')) renderCompetitors(); }, 70000); }
      catch (y) { toast('Could not start: ' + y.message); gen.disabled = false; }
    }
  };
  document.querySelectorAll('[data-cr-niche]').forEach((b) => { b.onclick = () => {
    if (b.dataset.crNiche === CR.niche) return;
    CR.niche = b.dataset.crNiche; CR.data = null; CR.chan = ''; CR.q = ''; CR.f.lang = ''; CR.f.country = ''; CR.list.key = ''; CR.open = new Set(); CR.shown = 40; crSave(); renderCompetitors();
  }; });
  $('#cr-sync').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { await crAction({ action: 'sync', limit: 3 }); toast('Refreshing 3 channels now; the rest update tonight'); setTimeout(async () => { await crLoad(true).catch(() => {}); if (location.hash.startsWith('#/competitors')) renderCompetitors(); }, 60000); }
    catch (y) { toast('Could not refresh: ' + y.message); b.disabled = false; }
  };
  $('#cr-add').onclick = () => dialog(`<form><h2>Add competitor channels</h2><p class="dlg-sub">One per line: a channel link, an @handle or a UC… id. Their older videos load with the next refresh.</p>
    <label class="fld"><span>Channels</span><textarea class="inp" name="list" rows="6" placeholder="https://www.youtube.com/@channelname&#10;@anotherchannel" required></textarea></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Add channels</button></footer></form>`, (dl) => {
    dl.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
      const list = e.target.list.value.split(/\n|,/).map((s) => s.trim()).filter(Boolean);
      try { await crAction({ action: 'add', channels: list, niche_id: CR.niche }); dl.close(); toast('Added — their videos arrive with the next refresh'); setTimeout(async () => { await crLoad(true).catch(() => {}); if (location.hash.startsWith('#/competitors')) renderCompetitors(); }, 4000); }
      catch (y) { dl.querySelector('.err').textContent = y.message; btn.disabled = false; }
    };
  });
}
