'use strict';
/* Video Feed (owner + managers): a YouTube-like feed for topic research. One tab per niche (ca_niches);
   a tab only ever shows its own format from that niche's tracked channels (long videos, or Shorts for a Shorts tab
   — ca_niches.format), so scrolling never drifts off-topic.
   Data: rpc ca_niche_list, ca_feed (paged), ca_video (watch page). Videos play in an embedded player.
   fdCard() is shared with Competitor Radar. See docs/video-feed.md. */
const FD = { empty: 0, niches: null, niche: null, sort: 'for_you', q: '', chan: '', items: [], done: false, loading: false, seq: 0, obs: null, cursor: null, ids: new Set(), live: new Map() };
try { const s = JSON.parse(localStorage.getItem('fd_state') || '{}'); FD.niche = s.niche || null; FD.sort = s.sort || 'for_you'; } catch {}
const fdSave = () => { try { localStorage.setItem('fd_state', JSON.stringify({ niche: FD.niche, sort: FD.sort })); } catch {} };
const FD_SORTS = [['for_you', 'For you'], ['live', 'All YouTube'], ['latest', 'Latest'], ['popular', 'Most viewed'], ['outliers', 'Outliers'], ['rising', 'Rising this week'], ['new_finds', 'New finds']];

const fdN = (v) => { if (v == null) return '—'; v = Number(v); return v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + 'K' : String(Math.round(v)); };
const fdAgo = (iso) => { if (!iso) return ''; const d = (Date.now() - new Date(iso)) / 864e5; if (d < 1) return 'today'; if (d < 2) return '1 day ago'; if (d < 7) return Math.floor(d) + ' days ago'; if (d < 30) { const w = Math.floor(d / 7); return w + (w === 1 ? ' week' : ' weeks') + ' ago'; } if (d < 365) { const m = Math.floor(d / 30); return m + (m === 1 ? ' month' : ' months') + ' ago'; } const y = Math.floor(d / 365); return y + (y === 1 ? ' year' : ' years') + ' ago'; };
const fdDur = (s) => s == null ? '' : s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const fdX = (o) => o == null ? '' : (Number(o) >= 100 ? Math.round(o).toLocaleString('en-US') : Number(o).toFixed(1)) + 'x';
const fdImg = (u) => /^https:\/\//.test(u || '') ? String(u).replace('/mqdefault.jpg', '/hqdefault.jpg') : '';
/* vidIQ-style numbers. VPH uses the last 24 h when a daily snapshot exists, else the lifetime average. */
function fdStats(v) {
  const hours = Math.max(1, (Date.now() - new Date(v.published_at)) / 36e5), views = Number(v.views) || 0;
  const recent = v.gain_1d != null && Number(v.gain_1d) >= 0;
  return { hours, recent, vph: recent ? Number(v.gain_1d) / 24 : views / hours, avgVph: views / hours, perDay: views / (hours / 24), perMonth: views / (hours / 24) * 30,
    eng: views ? ((Number(v.likes) || 0) + (Number(v.comments) || 0)) / views * 100 : null, like: views ? (Number(v.likes) || 0) / views * 100 : null, cpk: views ? (Number(v.comments) || 0) / views * 1000 : null };
}
/* vidIQ-style colour tiers: red = strong, blue = good, plain = normal. */
const fdOutTier = (o) => o == null ? '' : Number(o) >= 10 ? 'red' : Number(o) >= 3 ? 'blue' : '';
const fdVphTier = (n) => n >= 100 ? 'red' : n >= 20 ? 'blue' : '';
const fdVph = (n) => n >= 100 ? fdN(n) : n >= 10 ? n.toFixed(0) : n.toFixed(1);
const fdAvatar = (v) => /^https:\/\//.test(v.channel_thumb || '') ? `<img class="fd-av" loading="lazy" alt="" src="${esc(v.channel_thumb)}">` : `<span class="fd-av">${esc((v.channel || '?')[0])}</span>`;
/* Channel links sit inside the card's <a>, so they are spans; one document handler opens the channel page. */
const fdChLink = (v, inner, cls = '') => v.channel_id && v.tracked !== false ? `<span class="fd-chl ${cls}" role="link" tabindex="0" data-ch="${esc(v.channel_id)}" title="Open channel">${inner}</span>` : inner;
/* Live suggestions from all of YouTube (edge function yt-live): only long, on-topic videos; AI checks new channels. */
async function fdLive(body) {
  const { data, error } = await sb.functions.invoke('yt-live', { body });
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
  for (const v of data.items || []) FD.live.set(v.id, v);
  return data;
}
const fdNew = (v) => v.unchecked ? '<span class="fd-new yt" title="AI check was busy; shown because the title says 3D. It will be checked on the next visit.">New · unchecked</span>' : v.tracked === false ? '<span class="fd-new yt" title="From all of YouTube; AI checked this channel fits the tab">New channel</span>' : v.discovered ? '<span class="fd-new" title="Found automatically by AI discovery">New find</span>' : '';
if (!window.fdChBound) {
  window.fdChBound = true;
  const go = (e) => { const el = e.target.closest?.('[data-ch]'); if (!el) return; e.preventDefault(); e.stopPropagation(); location.hash = '#/feed/channel=' + encodeURIComponent(el.dataset.ch); };
  document.addEventListener('click', go, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); }, true);
}

/* Shorts get YouTube's vertical thumbnail (oar2.jpg); if a Short has none, the normal one fills the tall frame. */
const fdTall = (v) => !!v.is_short;
const fdThumbImg = (v) => {
  const img = fdImg(v.thumb); if (!img) return '';
  if (!fdTall(v)) return `<img loading="lazy" alt="" src="${esc(img)}">`;
  return `<img loading="lazy" alt="" src="https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/oar2.jpg" onerror="this.onerror=null;this.src='${esc(img)}'">`;
};
/* One YouTube-style card. opts.rank: rank badge; opts.extra: HTML under the meta line (metric bars etc.). */
function fdCard(v, opts = {}) {
  const img = fdImg(v.thumb);
  const out = Number(v.outlier) >= 2 ? `<span class="fd-out ${fdOutTier(v.outlier)}">${fdX(v.outlier)}</span>` : '';
  return `<a class="fd-card${fdTall(v) ? ' short' : ''}" href="#/feed/watch=${encodeURIComponent(v.id)}">
    <span class="fd-thumb">${img ? fdThumbImg(v) : ''}${opts.rank ? `<span class="fd-rank">#${opts.rank}</span>` : ''}${out}<span class="fd-dur">${esc(fdDur(v.duration_s))}</span></span>
    <span class="fd-info">${fdChLink(v, fdAvatar(v))}<span class="fd-txt"><b class="fd-title">${esc(v.title)}</b><span class="fd-ch">${fdChLink(v, esc(v.channel || ''))}${fdNew(v)}</span>
      <span class="fd-meta">${fdN(v.views)} views · ${fdAgo(v.published_at)}${v.has_insight ? ' · <i class="ti ti-sparkles"></i>' : ''}</span>
      <span class="fd-kpis"><span class="${fdVphTier(fdStats(v).vph)}" title="Views per hour${fdStats(v).recent ? ', last 24 hours' : ', lifetime average'}"><i class="ti ti-bolt"></i>${fdVph(fdStats(v).vph)} VPH</span>${v.outlier != null ? `<span class="${fdOutTier(v.outlier)}" title="Views ÷ channel's typical views"><i class="ti ti-trending-up"></i>${fdX(v.outlier)}</span>` : ''}${v.gain_7d != null && Number(v.gain_7d) > 0 ? `<span title="New views in the last 7 days">+${fdN(v.gain_7d)} 7d</span>` : ''}</span>${opts.extra || ''}</span></span></a>`;
}

async function fdNiches(force) {
  if (FD.niches && !force) return FD.niches;
  const { data, error } = await sb.rpc('ca_niche_list');
  if (error) throw new Error(/Team only/.test(error.message) ? 'Only the owner and managers can open the Video Feed.' : error.message);
  FD.niches = data || [];
  if (!FD.niche || !FD.niches.some((n) => n.id === FD.niche)) FD.niche = FD.niches[0]?.id || null;
  return FD.niches;
}

async function renderFeed() {
  const v = $('#view');
  const arg = (location.hash.replace(/^#\/?/, '').split('/')[1]) || '';
  if (arg.startsWith('watch=')) return fdWatch(decodeURIComponent(arg.slice(6)));
  if (arg.startsWith('channel=')) return fdChannel(decodeURIComponent(arg.slice(8)));
  try { await fdNiches(); } catch (e) { v.innerHTML = errorBox(e.message); return; }
  if (arg && FD.niches.some((n) => n.id === arg) && arg !== FD.niche) { FD.niche = arg; FD.items = []; FD.done = false; }
  fdSave();
  const n = FD.niches.find((x) => x.id === FD.niche), short = n?.format === 'short';
  if (short && FD.sort === 'live') FD.sort = 'for_you'; // "All YouTube" finds long videos only
  v.innerHTML = head('Video Feed', 'Topic research, YouTube style — each tab only shows its own niche: long videos, or Shorts in a Shorts tab.',
    `<button class="btn btn-ghost" id="fd-addch"><i class="ti ti-plus"></i>Add channels</button><button class="btn btn-primary" id="fd-addtab"><i class="ti ti-layout-grid-add"></i>New tab</button>`) +
    `<div class="glass fd-tabs" role="tablist">${FD.niches.map((x) => `<a role="tab" href="#/feed/${esc(x.id)}" class="${x.id === FD.niche ? 'on' : ''}">${esc(x.name)}<small>${fdN(x.videos)}</small></a>`).join('')}</div>
    <div class="fd-bar">
      <div class="fd-chips">${FD_SORTS.filter(([k]) => !(short && k === 'live')).map(([k, l]) => `<button data-s="${k}" class="${FD.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select class="inp fd-sel" id="fd-chan" aria-label="Channel" ${FD.sort === 'live' ? 'hidden' : ''}><option value="">All channels${n ? ` (${n.channels})` : ''}</option></select>
      <label class="fd-search"><i class="ti ti-search"></i><input id="fd-q" type="search" placeholder="Search this tab" value="${esc(FD.q)}" aria-label="Search this tab"></label>
    </div>
    <p class="fd-disc fd-livenote" ${FD.sort === 'live' ? '' : 'hidden'}><i class="ti ti-world"></i><span><b>Live from all of YouTube.</b> Endless ${esc(n?.name || '')} videos from any channel — long videos only, and AI checks every new channel's thumbnails before it appears here. Channels that fit are added to tracking automatically.</span></p>
    ${n ? `<p class="fd-disc"><i class="ti ti-radar-2"></i><span><b>Auto-discovery is on.</b> Every day AI searches YouTube for new ${esc(n.name)} channels, checks their thumbnails and adds the ones that fit${n.discovered ? ` · <b>${n.discovered}</b> found so far` : ''}${n.pending ? ` · ${n.pending} waiting for a check` : ''}.</span></p>` : ''}
    <div class="fd-grid" id="fd-grid"></div>
    <div class="fd-more" id="fd-more"><div class="spin"></div></div>`;
  fdBindFeed();
  fdReelSource('#fd-grid', { list: () => FD.items, more: async () => { if (!FD.done && FD.sort !== 'live') await fdLoad(); } });
  if (FD.niche) sb.from('ca_channels').select('id,title').eq('niche_id', FD.niche).eq('active', true).order('subscribers', { ascending: false }).then(({ data }) => {
    const sel = $('#fd-chan'); if (!sel || !data) return;
    sel.insertAdjacentHTML('beforeend', data.map((c) => `<option value="${esc(c.id)}" ${FD.chan === c.id ? 'selected' : ''}>${esc(c.title || c.id)}</option>`).join(''));
  });
  if (!FD.niche || !n?.channels) { $('#fd-grid').innerHTML = `<div class="glass card empty fd-empty"><i class="ti ti-video-off"></i><b>No channels in this tab yet</b>Add a few competitor channels and their ${short ? 'Shorts' : 'long videos'} fill this feed after the next refresh.</div>`; $('#fd-more').innerHTML = ''; return; }
  if (FD.items.length) { $('#fd-grid').innerHTML = FD.items.map((x) => fdCard(x)).join(''); if (FD.done) $('#fd-more').innerHTML = '<p class="hint">You\'ve reached the end of this tab.</p>'; }
  fdObserve();
}
function fdReset() { FD.empty = 0; FD.items = []; FD.done = false; FD.cursor = null; FD.ids = new Set(); FD.seq++; const g = $('#fd-grid'); if (g) g.innerHTML = ''; const m = $('#fd-more'); if (m) m.innerHTML = '<div class="spin"></div>'; fdObserve(); }
function fdObserve() {
  FD.obs?.disconnect();
  const m = $('#fd-more'); if (!m) return;
  FD.obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) fdLoad(); }, { rootMargin: '900px' });
  FD.obs.observe(m);
}
async function fdLoad() {
  if (FD.loading || FD.done || !FD.niche) return;
  if (FD.sort === 'live') return fdLoadLive();
  FD.loading = true; const seq = FD.seq;
  const { data, error } = await sb.rpc('ca_feed', { p_niche: FD.niche, p_sort: FD.sort, p_q: FD.q || null, p_channel: FD.chan || null, p_offset: FD.items.length, p_limit: 24 });
  FD.loading = false;
  if (seq !== FD.seq || !$('#fd-grid')) return;
  if (error) { $('#fd-more').innerHTML = `<p class="hint">Could not load: ${esc(error.message)}</p>`; FD.done = true; return; }
  const list = data || [];
  FD.items.push(...list);
  $('#fd-grid').insertAdjacentHTML('beforeend', list.map((x) => fdCard(x)).join(''));
  if (list.length < 24) { FD.done = true; $('#fd-more').innerHTML = FD.items.length ? '<p class="hint">You\'ve reached the end of this tab.</p>' : '<p class="hint">No videos match.</p>'; }
  else { const m = $('#fd-more'); if (m && m.getBoundingClientRect().top < innerHeight + 900) fdLoad(); }
}
async function fdLoadLive() {
  FD.loading = true; const seq = FD.seq;
  let list = [], err = null;
  for (let i = 0; i < 2 && list.length < 6; i++) {
    try {
      const d = await fdLive({ action: 'feed', niche: FD.niche, cursor: FD.cursor, q: FD.q || undefined });
      if (seq !== FD.seq) { FD.loading = false; return; }
      FD.cursor = d.cursor;
      list.push(...(d.items || []).filter((v) => !FD.ids.has(v.id) && FD.ids.add(v.id)));
    } catch (e) { err = e; break; }
  }
  FD.loading = false;
  if (seq !== FD.seq || !$('#fd-grid')) return;
  if (!list.length && err) { $('#fd-more').innerHTML = `<p class="hint">Could not reach YouTube right now: ${esc(err.message)}. <a href="#" onclick="FD.done=false;fdLoad();return false">Try again</a></p>`; FD.done = true; return; }
  FD.items.push(...list);
  $('#fd-grid').insertAdjacentHTML('beforeend', list.map((x) => fdCard(x)).join(''));
  const m = $('#fd-more');
  FD.empty = list.length ? 0 : FD.empty + 1;
  if (FD.empty >= 3) { m.innerHTML = `<p class="hint">${FD.items.length ? 'No more new videos found right now.' : 'Nothing found right now.'} The AI check may be busy (free Gemini limit) — <a href="#" onclick="FD.empty=0;FD.done=false;this.closest('p').outerHTML='<div class=&quot;spin&quot;></div>';fdLoad();return false">search again</a> in a minute.</p>`; FD.done = true; return; }
  m.innerHTML = '<div class="spin"></div><p class="hint">Finding more on YouTube…</p>';
  if (m.getBoundingClientRect().top < innerHeight + 900) fdLoad();
}
function fdBindFeed() {
  document.querySelectorAll('.fd-chips button').forEach((b) => b.onclick = () => { FD.sort = b.dataset.s; fdSave(); document.querySelectorAll('.fd-chips button').forEach((y) => y.classList.toggle('on', y === b));
    $('#fd-chan').hidden = FD.sort === 'live'; $('.fd-livenote').hidden = FD.sort !== 'live'; fdReset(); });
  $('#fd-chan').onchange = (e) => { FD.chan = e.target.value; fdReset(); };
  let t; $('#fd-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { FD.q = e.target.value.trim(); fdReset(); }, 350); };
  $('#fd-addtab').onclick = () => dialog(`<form><h2>New feed tab</h2><p class="dlg-sub">A tab is one niche, for example "Male 3D Workout". Then add its competitor channels; the tab only ever shows the format you pick here.</p>
    <label class="fld"><span>Tab name</span><input class="inp" name="name" maxlength="60" placeholder="Male 3D Workout" required></label>
    <label class="fld"><span>Videos to track</span><select class="inp" name="format"><option value="long">Long videos</option><option value="short">Shorts</option></select></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Create tab</button></footer></form>`, (d) => {
    d.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); const name = e.target.name.value.trim(), format = e.target.format.value;
      const { error } = await sb.rpc('ca_team_action', { body: { action: 'add_niche', name, format } });
      if (error) { d.querySelector('.err').textContent = error.message; return; }
      d.close(); await fdNiches(true); const made = FD.niches.find((x) => x.name === name) || FD.niches[FD.niches.length - 1];
      toast('Tab created — now add its channels'); FD.items = []; FD.done = false; location.hash = '#/feed/' + made.id;
    };
  });
  $('#fd-addch').onclick = () => {
    const n = FD.niches.find((x) => x.id === FD.niche);
    dialog(`<form><h2>Add channels to “${esc(n?.name || '')}”</h2><p class="dlg-sub">One per line: a channel link, an @handle or a UC… id. ${n?.format === 'short' ? 'Shorts only' : 'Long videos only'}; they appear after the refresh (a few minutes).</p>
      <label class="fld"><span>Channels</span><textarea class="inp" name="list" rows="6" placeholder="https://www.youtube.com/@channelname&#10;@anotherchannel" required></textarea></label>
      <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Add channels</button></footer></form>`, (d) => {
      d.querySelector('form').onsubmit = async (e) => {
        e.preventDefault(); const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
        const list = e.target.list.value.split(/\n|,/).map((s) => s.trim()).filter(Boolean);
        const r1 = await sb.rpc('ca_team_action', { body: { action: 'add', channels: list, niche_id: FD.niche } });
        if (r1.error) { d.querySelector('.err').textContent = r1.error.message; btn.disabled = false; return; }
        setTimeout(() => sb.rpc('ca_team_action', { body: { action: 'sync', limit: 3 } }), 4000);
        d.close(); toast('Added — videos arrive in a few minutes'); FD.niches = null;
      };
    });
  };
}

function fdAnalytics(x) {
  const st = fdStats(x), pct = (n) => n == null ? '—' : n.toFixed(n >= 10 ? 0 : 1) + '%';
  const tile = (label, val, sub, cls = '') => `<div class="fd-kpi ${cls}"><span>${label}</span><b>${val}</b><small>${sub}</small></div>`;
  const days = Math.floor(st.hours / 24);
  const tiles = [
    tile('Views per hour', fdVph(st.vph), st.recent ? 'last 24 hours' : 'lifetime average (daily data started 7 Dec)', fdVphTier(st.vph)),
    tile('Outlier score', x.outlier != null ? fdX(x.outlier) : '—', `vs this channel's typical ${fdN(x.median)} views`, fdOutTier(x.outlier)),
    tile('Total views', fdN(x.views), `${fdN(x.likes)} likes · ${fdN(x.comments)} comments`),
    tile('Views per day', fdN(st.perDay), 'average since upload'),
    tile('Views per month', fdN(st.perMonth), 'average since upload'),
    tile('New views, 7 days', x.gain_7d != null ? '+' + fdN(x.gain_7d) : '—', x.gain_7d != null ? 'from daily snapshots' : 'needs a week of history'),
    tile('Engagement', pct(st.eng), `like rate ${pct(st.like)} · ${st.cpk == null ? '—' : st.cpk.toFixed(1)} comments / 1K views`),
    tile('Rank in channel', x.channel_rank ? '#' + x.channel_rank : '—', `of ${fdN(x.channel_videos)} ${x.is_short ? 'Shorts' : 'long videos'} by views`),
    tile('Age · length', days < 1 ? 'Today' : days + (days === 1 ? ' day' : ' days'), `${fdDur(x.duration_s)} long · ${new Date(x.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`)
  ].join('');
  const h = (x.history || []).map(([d, n]) => [d, Number(n)]);
  let chart = '<p class="hint">Daily view history starts with the first snapshot (7 Dec); the graph fills in day by day.</p>';
  if (h.length >= 2) {
    const W = 600, H = 120, min = Math.min(...h.map((p) => p[1])), max = Math.max(...h.map((p) => p[1])), span = Math.max(1, max - min);
    const pts = h.map((p, i) => [i / (h.length - 1) * W, H - 8 - (p[1] - min) / span * (H - 24)]);
    const line = pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
    chart = `<svg class="fd-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Views by day"><polyline points="0,${H} ${line} ${W},${H}" fill="rgba(14,124,116,.12)" stroke="none"/><polyline points="${line}" fill="none" stroke="#0E7C74" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>
      <div class="fd-chart-l"><span>${esc(h[0][0])} · ${fdN(h[0][1])}</span><span>${esc(h[h.length - 1][0])} · ${fdN(h[h.length - 1][1])}</span></div>`;
  }
  return `<section class="glass fd-an"><div class="fd-ins-h"><i class="ti ti-chart-bar"></i><b>Video analytics</b></div><div class="fd-kpis-g">${tiles}</div><h4 class="fd-an-h">Total views by day</h4>${chart}</section>`;
}
async function fdWatch(id) {
  const v = $('#view');
  v.innerHTML = '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  const { data: x, error } = await sb.rpc('ca_video', { p_id: id });
  if (error) { v.innerHTML = errorBox(error.message); return; }
  const niche = x?.niche_id || FD.niche;
  if (!x) return fdWatchLive(id, niche);
  document.title = (x.title || 'Video') + ' · SA Media Empire';
  const r = x.insight;
  const li = (t, a) => a?.length ? `<div><h4>${t}</h4><ul>${a.map((y) => `<li>${esc(y)}</li>`).join('')}</ul></div>` : '';
  const insight = r && !r.disabled ? `<section class="glass fd-ins"><div class="fd-ins-h"><i class="ti ti-sparkles"></i><b>What viewers say</b><span class="hint">AI summary of the top ${r.n || ''} comments</span></div>
      <p class="fd-lead">${esc(r.summary)}</p><div class="fd-ins-g">${li('What viewers want', r.wants)}${li('Repeated questions', r.questions)}${li('Complaints', r.complaints)}${li('What they loved', r.praise)}${li('Ideas for us', r.ideas)}</div></section>`
    : `<section class="glass fd-ins"><div class="fd-ins-h"><i class="ti ti-sparkles"></i><b>What viewers say</b></div><p class="hint">No AI comment summary for this video yet. New and hit videos are read every night.</p></section>`;
  v.innerHTML = fdWatchShell(x, fdAnalytics(x) + insight);
  window.scrollTo(0, 0);
  fdUpNext(x.id, niche, undefined, x.is_short); // Shorts: up next from the tab itself ("All YouTube" finds long videos only)
}
function fdWatchShell(x, body, extraBtn = '') {
  return `<div class="fd-watch">
    <div class="fd-main">
      <a class="fd-back" href="#/feed/${esc(x.niche_id || FD.niche || '')}" onclick="if(history.length>1){history.back();return false}"><i class="ti ti-arrow-left"></i>Back</a>
      <div class="fd-player${x.is_short || (x.duration_s != null && x.duration_s <= 180 && x.is_short !== false) ? ' short' : ''}"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(x.id)}?autoplay=1&rel=0&modestbranding=1" title="${esc(x.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>
      <h1 class="fd-h1">${esc(x.title)}</h1>
      <div class="fd-owner">${fdChLink(x, fdAvatar(x))}<div><b>${fdChLink(x, esc(x.channel))}</b><span class="hint">${x.subscribers != null ? fdN(x.subscribers) + ' subscribers' : esc(x.subscribers_text || '')}</span></div>
        ${extraBtn}<a class="btn btn-ghost btn-sm" href="https://www.youtube.com/watch?v=${encodeURIComponent(x.id)}" target="_blank" rel="noopener"><i class="ti ti-brand-youtube"></i>Open on YouTube</a></div>
      ${body}
    </div>
    <aside class="fd-side"><h3>Up next</h3><div id="fd-next"><div class="spin"></div></div><div id="fd-next-more"></div></aside>
  </div>`;
}
/* A video from all of YouTube that we don't track: live numbers only (no daily history yet). */
async function fdWatchLive(id, niche) {
  const v = $('#view');
  const seed = FD.live.get(id) || {};
  const draw = (x, info, loading) => {
    document.title = (x.title || 'Video') + ' · SA Media Empire';
    const st = x.published_at ? fdStats(x) : null, pct = (n) => n == null ? '—' : n.toFixed(n >= 10 ? 0 : 1) + '%';
    const tile = (label, val, sub, cls = '') => `<div class="fd-kpi ${cls}"><span>${label}</span><b>${val}</b><small>${sub}</small></div>`;
    const days = st ? Math.floor(st.hours / 24) : null;
    const tiles = [
      tile('Views per hour', st ? fdVph(st.avgVph) : '—', 'lifetime average', st ? fdVphTier(st.avgVph) : ''),
      tile('Total views', fdN(x.views), x.likes != null ? `${fdN(x.likes)} likes` : ''),
      tile('Views per day', st ? fdN(st.perDay) : '—', 'average since upload'),
      tile('Views per month', st ? fdN(st.perMonth) : '—', 'average since upload'),
      tile('Like rate', x.likes != null && x.views ? pct(x.likes / x.views * 100) : '—', 'likes ÷ views'),
      tile('Age · length', days == null ? (info.date_text || '—') : days < 1 ? 'Today' : days + (days === 1 ? ' day' : ' days'), `${fdDur(x.duration_s) || '—'} long${info.date_text ? ' · ' + esc(info.date_text) : ''}`)
    ].join('');
    const track = x.channel_id && !x.tracked ? `<button class="btn btn-primary btn-sm" id="fd-track"><i class="ti ti-radar-2"></i>Track this channel</button>` : '';
    const body = `<section class="glass fd-an"><div class="fd-ins-h"><i class="ti ti-chart-bar"></i><b>Video analytics</b><span class="hint">${loading ? 'Loading live numbers…' : 'Live from YouTube — outlier score, daily history and AI comment summary start once the channel is tracked.'}</span></div><div class="fd-kpis-g">${tiles}</div></section>
      ${info.description ? `<section class="glass fd-ins"><div class="fd-ins-h"><i class="ti ti-align-left"></i><b>Description</b></div><p class="fd-desc">${esc(info.description)}</p></section>` : ''}`;
    const main = v.querySelector('.fd-main');
    if (main && loading === false) { // keep the playing iframe; swap only the text parts
      const tmp = document.createElement('div'); tmp.innerHTML = fdWatchShell(x, body, track);
      for (const sel of ['.fd-h1', '.fd-owner']) main.querySelector(sel).replaceWith(tmp.querySelector(sel));
      main.querySelectorAll('.fd-an, .fd-ins').forEach((n) => n.remove());
      main.insertAdjacentHTML('beforeend', body);
    } else v.innerHTML = fdWatchShell(x, body, track);
    const tb = $('#fd-track');
    if (tb) tb.onclick = async () => {
      tb.disabled = true;
      const { error } = await sb.rpc('ca_team_action', { body: { action: 'add', channels: [x.channel_id], niche_id: niche } });
      if (error) { toast(error.message); tb.disabled = false; return; }
      setTimeout(() => sb.rpc('ca_team_action', { body: { action: 'sync', limit: 2 } }), 3000);
      tb.innerHTML = '<i class="ti ti-check"></i>Tracking'; toast('Channel added — its videos arrive in a few minutes'); FD.niches = null;
    };
  };
  if (seed.id) { draw({ ...seed, niche_id: niche }, {}, true); window.scrollTo(0, 0); }
  let d = null;
  try { d = await fdLive({ action: 'related', niche, video_id: id }); } catch (e) { if (!seed.id) { v.innerHTML = errorBox(e.message); return; } }
  if (!location.hash.includes(encodeURIComponent(id)) && !location.hash.includes(id)) return; // user moved on
  const info = d?.video || {};
  const x = { ...seed, ...Object.fromEntries(Object.entries(info).filter(([, val]) => val != null && val !== '')), id, niche_id: niche, tracked: seed.tracked ?? false };
  if (!x.published_at && info.date_text) { const t = Date.parse(info.date_text); if (!isNaN(t)) x.published_at = new Date(t).toISOString(); }
  draw(x, info, seed.id ? false : undefined);
  if (!seed.id) window.scrollTo(0, 0);
  fdUpNext(id, niche, d);
}
/* Up next: related videos from all of YouTube (on-topic only), endless; falls back to this tab's tracked videos. */
async function fdUpNext(id, niche, first, tabOnly) {
  const box = $('#fd-next'), more = $('#fd-next-more'); if (!box) return;
  const seen = new Set([id]);
  const row = (y) => `<a class="fd-next${fdTall(y) ? ' short' : ''}" href="#/feed/watch=${encodeURIComponent(y.id)}"><span class="fd-thumb">${fdImg(y.thumb) ? fdThumbImg(y) : ''}<span class="fd-dur">${esc(fdDur(y.duration_s))}</span></span>
    <span><b class="fd-title">${esc(y.title)}</b><span class="fd-ch">${fdChLink(y, esc(y.channel))}${y.tracked === false ? ' <span class="fd-new yt">New</span>' : ''}</span><span class="fd-meta">${fdN(y.views)} views · ${y.published_at ? fdAgo(y.published_at) : esc(y.age || '')}${Number(y.outlier) >= 2 ? ` · <em class="${fdOutTier(y.outlier)}">${fdX(y.outlier)}</em>` : ''}</span></span></a>`;
  const add = (list) => { const fresh = (list || []).filter((y) => !seen.has(y.id) && seen.add(y.id)); box.insertAdjacentHTML('beforeend', fresh.map(row).join('')); return fresh.length; };
  if (tabOnly) {
    const { data } = await sb.rpc('ca_feed', { p_niche: niche, p_sort: 'for_you', p_offset: Math.floor(Math.random() * 40), p_limit: 24, p_exclude: id });
    if (!$('#fd-next')) return;
    box.innerHTML = ''; add(data); more.innerHTML = '';
    if (!box.children.length) box.innerHTML = '<p class="hint">Nothing else here yet.</p>';
    return;
  }
  let cursor = null, busy = false, live = true, empty = 0;
  const loadLive = async () => {
    if (busy || !live) return; busy = true;
    try {
      const d = first || await fdLive({ action: 'related', niche, video_id: id, cursor });
      first = null; cursor = d.cursor;
      if (box.querySelector('.spin')) box.innerHTML = '';
      empty = add(d.items) ? 0 : empty + 1;
      if (!cursor || empty >= 3) live = false;
    } catch { live = false; }
    busy = false;
    if (!live) {
      const { data } = await sb.rpc('ca_feed', { p_niche: niche, p_sort: 'for_you', p_offset: Math.floor(Math.random() * 40), p_limit: 20, p_exclude: id });
      if (box.querySelector('.spin')) box.innerHTML = '';
      add(data);
      if (!box.children.length) box.innerHTML = '<p class="hint">Nothing else here yet.</p>';
      more.innerHTML = ''; obs.disconnect(); return;
    }
    more.innerHTML = '<div class="spin"></div>';
    if (more.getBoundingClientRect().top < innerHeight + 600) loadLive();
  };
  const obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) loadLive(); }, { rootMargin: '600px' });
  obs.observe(more);
  loadLive();
}

/* Channel page: header stats + that channel's long videos (same cards, sort chips, infinite scroll). */
const CH = { id: null, sort: 'latest', items: [], done: false, loading: false, seq: 0, obs: null, niche: null };
const CH_SORTS = [['latest', 'Latest'], ['popular', 'Most viewed'], ['outliers', 'Outliers'], ['rising', 'Rising this week']];
async function fdChannel(id) {
  const v = $('#view');
  v.innerHTML = '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  const { data: c, error } = await sb.rpc('ca_channel', { p_id: id });
  if (error || !c) { v.innerHTML = errorBox(error?.message || 'Channel not found'); return; }
  document.title = (c.title || 'Channel') + ' · SA Media Empire';
  if (CH.id !== id) { CH.id = id; CH.items = []; CH.done = false; CH.sort = 'latest'; }
  CH.niche = c.niche_id;
  const av = /^https:\/\//.test(c.thumb || '') ? `<img class="fd-chav" alt="" src="${esc(c.thumb.replace(/=s\d+-/, '=s240-'))}">` : `<span class="fd-chav">${esc((c.title || '?')[0])}</span>`;
  const stat = (label, val, cls = '') => `<div class="fd-kpi ${cls}"><span>${label}</span><b>${val}</b></div>`;
  const handle = c.handle ? (c.handle.startsWith('@') ? c.handle : '@' + c.handle) : '';
  v.innerHTML = `<a class="fd-back" href="#/feed/${esc(c.niche_id || '')}" onclick="if(history.length>1){history.back();return false}"><i class="ti ti-arrow-left"></i>Back</a>
    <section class="glass fd-chhead">${av}
      <div class="fd-chmeta"><h1>${esc(c.title || c.id)} ${c.discovered ? '<span class="fd-new">New find</span>' : ''}</h1>
        <p class="hint">${esc(handle)}${handle ? ' · ' : ''}${fdN(c.subscribers)} subscribers · ${fdN(c.video_count)} videos${c.country ? ' · ' + esc(c.country) : ''} · ${esc(c.niche || '')}</p>
        <div class="fd-chbtns"><a class="btn btn-ghost btn-sm" href="https://www.youtube.com/channel/${encodeURIComponent(c.id)}" target="_blank" rel="noopener"><i class="ti ti-brand-youtube"></i>Open on YouTube</a></div></div>
      <div class="fd-kpis-g fd-chstats">${stat('Typical views', fdN(c.median))}${stat('Uploads, 30 days', fdN(c.uploads_30d))}${stat('New views, 7 days', c.views_7d != null ? '+' + fdN(c.views_7d) : '—')}${stat('Best outlier', c.best != null ? fdX(c.best) : '—', fdOutTier(c.best))}${stat('3x+ hits, 90 days', fdN(c.hits_90d), Number(c.hits_90d) >= 3 ? 'blue' : '')}${stat('Last upload', c.last_upload ? fdAgo(c.last_upload) : '—')}</div>
    </section>
    <div class="fd-bar"><div class="fd-chips" id="ch-chips">${CH_SORTS.map(([k, l]) => `<button data-s="${k}" class="${CH.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="hint">${fdN(c.long_videos)} long videos tracked${c.discovered ? ' (newest 100)' : ''}</span></div>
    <div class="fd-grid" id="ch-grid"></div><div class="fd-more" id="ch-more"><div class="spin"></div></div>`;
  window.scrollTo(0, 0);
  document.querySelectorAll('#ch-chips button').forEach((b) => b.onclick = () => { CH.sort = b.dataset.s; document.querySelectorAll('#ch-chips button').forEach((y) => y.classList.toggle('on', y === b)); CH.items = []; CH.done = false; CH.seq++; $('#ch-grid').innerHTML = ''; $('#ch-more').innerHTML = '<div class="spin"></div>'; chObserve(); });
  if (!c.long_videos) { $('#ch-more').innerHTML = '<p class="hint">Videos arrive after the next refresh (a few minutes).</p>'; return; }
  if (CH.items.length) $('#ch-grid').innerHTML = CH.items.map((x) => fdCard(x)).join('');
  chObserve();
}
function chObserve() {
  CH.obs?.disconnect();
  const m = $('#ch-more'); if (!m) return;
  CH.obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) chLoad(); }, { rootMargin: '900px' });
  CH.obs.observe(m);
}
async function chLoad() {
  if (CH.loading || CH.done || !CH.id) return;
  CH.loading = true; const seq = CH.seq;
  const { data, error } = await sb.rpc('ca_feed', { p_niche: CH.niche, p_sort: CH.sort, p_channel: CH.id, p_offset: CH.items.length, p_limit: 24 });
  CH.loading = false;
  if (seq !== CH.seq || !$('#ch-grid')) return;
  if (error) { $('#ch-more').innerHTML = `<p class="hint">Could not load: ${esc(error.message)}</p>`; CH.done = true; return; }
  const list = data || [];
  CH.items.push(...list);
  $('#ch-grid').insertAdjacentHTML('beforeend', list.map((x) => fdCard(x)).join(''));
  if (list.length < 24) { CH.done = true; $('#ch-more').innerHTML = CH.items.length ? '<p class="hint">That\'s every tracked long video from this channel.</p>' : '<p class="hint">No videos yet.</p>'; }
  else { const m = $('#ch-more'); if (m && m.getBoundingClientRect().top < innerHeight + 900) chLoad(); }
}

/* Shorts player, like YouTube Shorts: one tall video at a time; scroll, swipe or arrow keys move through the list
   in its own order (the ranking from #1 down in the Radar, the feed order in a feed tab). Up next lists what follows.
   A page registers its list with fdReelSource(gridSelector, { list, more }); clicks on Short cards in it open here. */
const REEL = { src: null, i: 0, el: null, lock: 0, paused: false, sources: [] };
function fdReelSource(sel, src) { REEL.sources = REEL.sources.filter((s) => s.sel !== sel); REEL.sources.push({ sel, ...src }); }
function fdReelBind() {
  if (window.fdReelBound) return; window.fdReelBound = true;
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const card = e.target.closest?.('.fd-card.short'); if (!card || e.target.closest('[data-ch]')) return;
    const src = REEL.sources.find((s) => card.closest(s.sel)); if (!src) return;
    const grid = card.parentElement, i = [...grid.querySelectorAll(':scope > .fd-card')].indexOf(card);
    if (i < 0 || !src.list()[i]) return;
    e.preventDefault(); fdReelOpen(src, i);
  });
}
function fdReelOpen(src, i) {
  REEL.src = src; REEL.i = i;
  if (!REEL.el) {
    REEL.el = document.createElement('div'); REEL.el.className = 'reel'; REEL.el.setAttribute('role', 'dialog'); REEL.el.setAttribute('aria-modal', 'true'); REEL.el.setAttribute('aria-label', 'Shorts player');
    document.body.appendChild(REEL.el);
    REEL.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-reel]'); if (!b) return;
      const a = b.dataset.reel;
      if (a === 'close') fdReelClose(); else if (a === 'up') fdReelGo(-1); else if (a === 'down') fdReelGo(1);
      else if (a === 'pause') fdReelPause(); else if (a === 'full') { const id = fdReelCur().id; fdReelClose(true); location.hash = '#/feed/watch=' + encodeURIComponent(id); }
      else if (a.startsWith('to:')) fdReelGo(+a.slice(3) - REEL.i);
    });
    REEL.el.addEventListener('wheel', (e) => { if (e.target.closest('.reel-side')) return; e.preventDefault(); if (Math.abs(e.deltaY) > 18) fdReelGo(e.deltaY > 0 ? 1 : -1); }, { passive: false });
    let y0 = null;
    REEL.el.addEventListener('touchstart', (e) => { if (!e.target.closest('.reel-side')) y0 = e.touches[0].clientY; }, { passive: true });
    REEL.el.addEventListener('touchend', (e) => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; y0 = null; if (Math.abs(dy) > 50) fdReelGo(dy < 0 ? 1 : -1); }, { passive: true });
    document.addEventListener('keydown', (e) => {
      if (!REEL.el?.classList.contains('on')) return;
      if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); fdReelGo(1); }
      else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); fdReelGo(-1); }
      else if (e.key === 'Escape') fdReelClose();
      else if (e.key === ' ') { e.preventDefault(); fdReelPause(); }
    });
    addEventListener('popstate', () => { if (REEL.el?.classList.contains('on')) fdReelClose(true); });
    addEventListener('hashchange', () => { if (REEL.el?.classList.contains('on')) fdReelClose(true); });
  }
  if (!REEL.el.classList.contains('on')) { history.pushState({ reel: 1 }, ''); document.documentElement.classList.add('reel-open'); }
  REEL.el.classList.add('on');
  fdReelDraw();
}
const fdReelCur = () => REEL.src.list()[REEL.i];
function fdReelClose(fromNav) {
  if (!REEL.el?.classList.contains('on')) return;
  REEL.el.classList.remove('on'); REEL.el.innerHTML = ''; document.documentElement.classList.remove('reel-open');
  if (!fromNav && history.state?.reel) history.back();
}
async function fdReelGo(d) {
  const now = Date.now(); if (now - REEL.lock < 450) return; REEL.lock = now;
  let n = REEL.i + d, list = REEL.src.list();
  if (n >= list.length && REEL.src.more) { await REEL.src.more(); list = REEL.src.list(); }
  if (n < 0 || n >= list.length) { REEL.el.querySelector('.reel-stage')?.animate([{ transform: `translateY(${d > 0 ? -14 : 14}px)` }, { transform: 'none' }], 240); return; }
  REEL.i = n; fdReelDraw(d);
  if (list.length - n < 6 && REEL.src.more) REEL.src.more(); // fetch the next page early
}
function fdReelPause() {
  const f = REEL.el.querySelector('iframe'); if (!f) return;
  REEL.paused = !REEL.paused;
  f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: REEL.paused ? 'pauseVideo' : 'playVideo', args: [] }), '*');
  const t = REEL.el.querySelector('.reel-tap'); if (t) { t.classList.toggle('paused', REEL.paused); t.innerHTML = `<i class="ti ti-player-${REEL.paused ? 'play' : 'pause'}-filled"></i>`; }
}
function fdReelDraw(dir = 0) {
  const list = REEL.src.list(), x = list[REEL.i]; if (!x) return;
  REEL.paused = false;
  const st = fdStats(x), rank = REEL.i + 1, id = encodeURIComponent(x.id);
  const kpi = (l, v, cls = '') => `<div class="reel-k ${cls}"><span>${l}</span><b>${v}</b></div>`;
  const next = list.slice(REEL.i + 1, REEL.i + 16).map((y, k) => `<button class="reel-n" data-reel="to:${REEL.i + 1 + k}">
      <span class="reel-nt"><img loading="lazy" alt="" src="https://i.ytimg.com/vi/${encodeURIComponent(y.id)}/oar2.jpg" onerror="this.onerror=null;this.src='${esc(fdImg(y.thumb))}'"><em>#${REEL.i + 2 + k}</em></span>
      <span><b class="fd-title">${esc(y.title)}</b><span class="fd-ch">${esc(y.channel || '')}</span><span class="fd-meta">${fdN(y.views)} views${Number(y.outlier) >= 2 ? ` · <em class="${fdOutTier(y.outlier)}">${fdX(y.outlier)}</em>` : ''}</span></span></button>`).join('');
  REEL.el.innerHTML = `<button class="reel-x" data-reel="close" aria-label="Close"><i class="ti ti-x"></i></button>
    <div class="reel-main">
      <div class="reel-stage${dir ? (dir > 0 ? ' in-up' : ' in-down') : ''}">
        <iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&loop=1&playlist=${id}&rel=0&modestbranding=1&playsinline=1&enablejsapi=1" title="${esc(x.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        <button class="reel-tap" data-reel="pause" aria-label="Play or pause"><i class="ti ti-player-pause-filled"></i></button>
        <span class="reel-rank">#${rank}</span>
      </div>
      <div class="reel-info">
        <div class="reel-nav"><button data-reel="up" aria-label="Previous Short" ${REEL.i ? '' : 'disabled'}><i class="ti ti-chevron-up"></i></button><button data-reel="down" aria-label="Next Short"><i class="ti ti-chevron-down"></i></button></div>
        <h2>${esc(x.title)}</h2>
        <p class="reel-ch">${fdAvatar(x)}<b>${esc(x.channel || '')}</b>${x.style ? `<span class="reel-style">${esc({ '3d': '3D', '2d': '2D', real: 'Real footage', mixed: 'Mixed' }[x.style] || '')}</span>` : ''}</p>
        <div class="reel-ks">${kpi('Views', fdN(x.views))}${x.outlier != null ? kpi('Outlier', fdX(x.outlier), fdOutTier(x.outlier)) : ''}${kpi('Views / hour', fdVph(st.vph), fdVphTier(st.vph))}${x.gain_7d != null ? kpi('New 7 days', '+' + fdN(x.gain_7d)) : ''}${x.likes != null ? kpi('Likes', fdN(x.likes)) : ''}${kpi('Uploaded', fdAgo(x.published_at))}</div>
        <div class="reel-btns"><button class="btn btn-primary btn-sm" data-reel="full"><i class="ti ti-chart-bar"></i>Full analytics</button><a class="btn btn-ghost btn-sm" href="https://www.youtube.com/shorts/${id}" target="_blank" rel="noopener"><i class="ti ti-brand-youtube"></i>YouTube</a></div>
        <p class="hint reel-help">Scroll, swipe or press ↑ ↓ for the next Short · Esc closes</p>
      </div>
    </div>
    <aside class="reel-side"><h3>Up next</h3>${next || '<p class="hint">This is the last one in the list.</p>'}</aside>`;
}
fdReelBind();
