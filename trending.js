'use strict';
/* Trending Niches (owner + managers): new faceless YouTube channels (opened or restarted in the last 12 months)
   that are doing well with a US audience. The niche-radar edge function searches YouTube and the US trending
   charts every day, Gemini checks each new channel's thumbnails (faceless or not, which niche), and the
   faceless ones are tracked daily. Data: rpc tn_dashboard (channels + scanner state), tn_feed (videos), tn_action. */
const TN = { data: null, at: 0, tab: 'channels', shown: 36,
  f: { q: '', cat: '', fmt: '', age: '365', sort: 'vpd', saved: false, hidden: false },
  feed: { fmt: 'all', days: 30, sort: 'trending', cat: '', ch: '', q: '', items: [], done: false, loading: false, seq: 0 } };
try { const s = JSON.parse(localStorage.getItem('tn_state') || '{}'); if (s.tab) TN.tab = s.tab; Object.assign(TN.f, s.f || {}); Object.assign(TN.feed, s.feed || {}, { items: [], done: false, loading: false, seq: 0, ch: '' }); } catch {}
const tnSave = () => { try { localStorage.setItem('tn_state', JSON.stringify({ tab: TN.tab, f: TN.f, feed: { fmt: TN.feed.fmt, days: TN.feed.days, sort: TN.feed.sort, cat: TN.feed.cat } })); } catch {} };

const tnN = (v) => { if (v == null) return '—'; v = Number(v); return v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + 'K' : String(Math.round(v)); };
const tnAgo = (iso) => { if (!iso) return ''; const d = (Date.now() - new Date(iso)) / 864e5; if (d < 1 / 24) return 'just now'; if (d < 1) return Math.round(d * 24) + ' h ago'; if (d < 2) return '1 day ago'; if (d < 30) return Math.floor(d) + ' days ago'; const m = Math.floor(d / 30.4); return m < 12 ? m + (m === 1 ? ' month ago' : ' months ago') : Math.floor(m / 12) + (m < 24 ? ' year ago' : ' years ago'); };
const tnAge = (days) => days < 31 ? days + ' days' : Math.round(days / 30.4) + (Math.round(days / 30.4) === 1 ? ' month' : ' months');
const tnDur = (s) => s == null ? '' : s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const tnImg = (u) => /^https:\/\//.test(u || '') ? u : '';
const tnStyle = { '2d': '2D animation', '3d': '3D animation', ai: 'AI visuals', stock: 'Stock footage', gameplay: 'Gameplay', text: 'Text & voiceover', real: 'Real footage', mixed: 'Mixed' };
const tnRestarted = (c) => c.started && c.yt_created && new Date(c.started) - new Date(c.yt_created) > 30 * 864e5;
const tnNewFind = (c) => c.tracked_at && Date.now() - new Date(c.tracked_at) < 7 * 864e5;
const TN_SORTS = [['vpd', 'Views per day'], ['gain', 'Views gained, 7 days'], ['new', 'Newest finds'], ['young', 'Youngest channel'], ['subs', 'Most subscribers'], ['views', 'Most views']];
const TN_AGES = [['365', 'Started in the last 12 months'], ['180', 'Last 6 months'], ['90', 'Last 3 months'], ['30', 'Last 30 days']];
const TN_FMTS = [['', 'Shorts and long'], ['short', 'Mostly Shorts'], ['long', 'Mostly long videos']];

async function tnLoad(force) {
  if (TN.data && !force && Date.now() - TN.at < 60e3) return TN.data;
  const { data, error } = await sb.rpc('tn_dashboard');
  if (error) throw new Error(/Team only/.test(error.message) ? 'Only the owner and managers can open Trending Niches.' : error.message);
  TN.data = data; TN.at = Date.now();
  tnBadge();
  return data;
}
/* Nav badge: channels found since you last opened the tab */
function tnBadge() {
  const a = document.querySelector('#nav a[data-pg="trending"]'); if (!a || !TN.data) return;
  const seen = Number(localStorage.getItem('tn_seen') || 0);
  const n = (TN.data.channels || []).filter((c) => !c.hidden && c.tracked_at && new Date(c.tracked_at).getTime() > seen).length;
  let b = a.querySelector('.nav-badge');
  if (!n || !seen) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; a.append(b); }
  b.textContent = n; b.title = `${n} new channel${n === 1 ? '' : 's'} found since you last looked`;
}
async function tnCall(body) {
  const { data, error } = await sb.functions.invoke('niche-radar', { body });
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
  return data;
}

async function renderTrending() {
  const v = $('#view');
  const arg = (location.hash.replace(/^#\/?/, '').split('/')[1]) || '';
  if (arg.startsWith('watch=')) return tnWatch(decodeURIComponent(arg.slice(6)));
  if (!TN.data) v.innerHTML = '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  let d; try { d = await tnLoad(); } catch (e) { v.innerHTML = errorBox(e.message); return; }
  const seenBefore = Number(localStorage.getItem('tn_seen') || 0);
  localStorage.setItem('tn_seen', String(Date.now())); setTimeout(tnBadge, 0);
  const ch = (d.channels || []).filter((c) => !c.hidden);
  const newWeek = ch.filter(tnNewFind).length, sinceVisit = seenBefore ? ch.filter((c) => c.tracked_at && new Date(c.tracked_at).getTime() > seenBefore).length : 0;
  const cats = new Set(ch.map((c) => c.category).filter(Boolean));
  const st = d.state || {}, last = [st.last_discover, st.last_check, st.last_sync].filter(Boolean).sort().pop();
  v.innerHTML = head('Trending Niches', 'New faceless channels, started in the last 12 months, that are doing well with a US audience. AI finds and checks them every day.',
    `<button class="btn btn-ghost" id="tn-add"><i class="ti ti-plus"></i>Add channel</button><button class="btn btn-primary" id="tn-scan"><i class="ti ti-radar-2"></i>Scan now</button>`) +
    `<div class="tn-sum glass">
      <div><small>Faceless channels tracked</small><b>${ch.length}</b></div>
      <div><small>New this week</small><b>${newWeek}</b>${sinceVisit ? `<span class="tn-pill">${sinceVisit} since your last visit</span>` : ''}</div>
      <div><small>Categories</small><b>${cats.size}</b></div>
      <div><small>Channels scanned</small><b>${tnN(d.counts?.scanned)}</b><span class="hint">${d.counts?.waiting ? d.counts.waiting + ' waiting · ' : ''}${tnN(d.counts?.not_faceless)} not faceless</span></div>
      <div class="tn-last"><small>Last update</small><b>${last ? tnAgo(last) : 'not yet'}</b><span class="hint">Runs every day at 8 AM</span></div>
    </div>
    <div class="glass fd-tabs" role="tablist">
      ${[['channels', 'Channels', ch.length], ['niches', 'Niches', cats.size], ['feed', 'Video feed', null]].map(([k, l, n]) => `<a role="tab" href="#/trending" data-tab="${k}" class="${TN.tab === k ? 'on' : ''}">${l}${n != null ? `<small>${n}</small>` : ''}</a>`).join('')}
    </div>
    <div id="tn-body"></div>`;
  v.querySelectorAll('[data-tab]').forEach((a) => a.onclick = (e) => { e.preventDefault(); TN.tab = a.dataset.tab; tnSave(); v.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === a)); tnBody(); });
  $('#tn-add').onclick = tnAddDialog;
  $('#tn-scan').onclick = tnScan;
  tnBody();
}
function tnBody() {
  if (TN.tab === 'niches') return tnNiches();
  if (TN.tab === 'feed') return tnFeed();
  return tnChannels();
}

/* ── Channels ─────────────────────────────────── */
function tnFiltered() {
  const f = TN.f, q = f.q.trim().toLowerCase();
  let rows = (TN.data.channels || []).filter((c) => f.hidden ? c.hidden : !c.hidden);
  if (f.saved) rows = rows.filter((c) => c.saved);
  if (f.cat) rows = rows.filter((c) => c.category === f.cat);
  if (f.fmt === 'short') rows = rows.filter((c) => (c.shorts_share ?? 0) >= 0.5);
  if (f.fmt === 'long') rows = rows.filter((c) => (c.shorts_share ?? 1) < 0.5);
  if (f.age && f.age !== '365') rows = rows.filter((c) => c.age_days <= Number(f.age));
  if (q) rows = rows.filter((c) => [c.title, c.handle, c.niche, c.category, c.why].some((s) => (s || '').toLowerCase().includes(q)));
  const by = { vpd: (c) => c.views_per_day, gain: (c) => c.views_7d ?? -1, new: (c) => new Date(c.tracked_at || c.first_seen).getTime(), young: (c) => -c.age_days, subs: (c) => c.subs ?? -1, views: (c) => c.views ?? -1 }[f.sort] || ((c) => c.views_per_day);
  return rows.sort((a, b) => (b.saved - a.saved) * 0 + (by(b) - by(a)));
}
function tnSelect(id, opts, val, label) { return `<select class="inp" id="${id}" aria-label="${label}">${opts.map(([k, l]) => `<option value="${esc(k)}"${String(val) === String(k) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`; }
function tnCatOpts(rows, all = 'All categories') {
  const n = {}; rows.forEach((c) => { if (c.category) n[c.category] = (n[c.category] || 0) + 1; });
  return [['', all], ...Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => [k, `${k} (${c})`])];
}
function tnChannels() {
  const box = $('#tn-body'), f = TN.f, all = (TN.data.channels || []).filter((c) => !c.hidden);
  const rows = tnFiltered();
  box.innerHTML = `<div class="filters tn-filters">
      <label class="lib-search"><i class="ti ti-search"></i><input class="inp" id="tn-q" type="search" placeholder="Search channels or niches" value="${esc(f.q)}"></label>
      ${tnSelect('tn-cat', tnCatOpts(all), f.cat, 'Category')}${tnSelect('tn-fmt', TN_FMTS, f.fmt, 'Format')}${tnSelect('tn-age', TN_AGES, f.age, 'Started')}${tnSelect('tn-sort', TN_SORTS.map(([k, l]) => [k, 'Sort: ' + l]), f.sort, 'Sort')}
      <button class="btn btn-ghost btn-sm${f.saved ? ' on' : ''}" id="tn-saved"><i class="ti ti-star${f.saved ? '-filled' : ''}"></i>Saved</button>
      <button class="btn btn-ghost btn-sm${f.hidden ? ' on' : ''}" id="tn-hidden"><i class="ti ti-eye-off"></i>Hidden${TN.data.counts?.hidden ? ` (${TN.data.counts.hidden})` : ''}</button>
    </div>
    ${rows.length ? `<div class="tn-grid">${rows.slice(0, TN.shown).map(tnCard).join('')}</div>${rows.length > TN.shown ? `<div class="tn-more"><button class="btn btn-ghost" id="tn-more">Show more (${rows.length - TN.shown})</button></div>` : ''}`
      : `<div class="glass card empty"><i class="ti ti-radar-2"></i><b>${all.length ? 'No channels match these filters' : 'No channels yet'}</b><span class="hint">${all.length ? 'Try another category or a longer time range.' : 'The first daily scan is running. New channels appear here as AI checks them.'}</span></div>`}`;
  const re = () => { TN.shown = 36; tnSave(); tnChannels(); };
  let t; $('#tn-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; const pos = e.target.selectionStart; re(); const i = $('#tn-q'); i.focus(); i.setSelectionRange(pos, pos); }, 250); };
  [['tn-cat', 'cat'], ['tn-fmt', 'fmt'], ['tn-age', 'age'], ['tn-sort', 'sort']].forEach(([id, k]) => $('#' + id).onchange = (e) => { f[k] = e.target.value; re(); });
  $('#tn-saved').onclick = () => { f.saved = !f.saved; re(); };
  $('#tn-hidden').onclick = () => { f.hidden = !f.hidden; re(); };
  $('#tn-more')?.addEventListener('click', () => { TN.shown += 36; tnChannels(); });
  box.querySelectorAll('[data-act]').forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); tnAct(b.dataset.act, b.dataset.id); });
  box.querySelectorAll('[data-videos]').forEach((b) => b.onclick = (e) => { e.preventDefault(); TN.feed.ch = b.dataset.videos; TN.feed.items = []; TN.feed.done = false; TN.tab = 'feed'; document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === 'feed')); tnFeed(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
}
function tnCard(c) {
  const yt = 'https://www.youtube.com/' + (c.handle ? c.handle.replace(/^@?/, '@') : 'channel/' + c.id);
  const b = c.best, shortsPct = c.shorts_share == null ? null : Math.round(c.shorts_share * 100);
  const badges = [tnNewFind(c) ? '<span class="tn-b new">New find</span>' : '', c.source === 'manual' ? '<span class="tn-b">Added by us</span>' : '',
    tnRestarted(c) ? `<span class="tn-b" title="The account was opened ${esc(fmtDate(c.yt_created))}, but its first video came out ${esc(fmtDate(c.started))}">Restarted channel</span>` : '',
    c.faceless === false ? '<span class="tn-b warn">Not faceless</span>' : ''].join('');
  return `<article class="glass tn-card">
    <header>
      <a href="${esc(yt)}" target="_blank" rel="noopener" class="tn-av">${tnImg(c.avatar) ? `<img src="${esc(c.avatar)}" alt="" loading="lazy">` : ''}</a>
      <div class="tn-name"><a href="${esc(yt)}" target="_blank" rel="noopener"><b>${esc(c.title || c.id)}</b></a><span>${esc(c.niche || 'Niche not set')}</span></div>
      <button class="tn-star${c.saved ? ' on' : ''}" data-act="${c.saved ? 'unsave' : 'save'}" data-id="${esc(c.id)}" title="${c.saved ? 'Saved' : 'Save'}"><i class="ti ti-star${c.saved ? '-filled' : ''}"></i></button>
    </header>
    <div class="tn-tags"><span class="tn-cat">${esc(c.category || 'Other')}</span>${c.style ? `<span>${esc(tnStyle[c.style] || c.style)}</span>` : ''}${shortsPct != null ? `<span>${shortsPct >= 50 ? 'Shorts' : 'Long videos'}${shortsPct > 0 && shortsPct < 100 ? ` · ${shortsPct}% Shorts` : ''}</span>` : ''}${badges}</div>
    <div class="tn-stats">
      <div><b>${tnN(c.views_per_day)}</b><small>views / day</small></div>
      <div><b>${tnN(c.subs)}</b><small>subscribers${c.subs_7d > 0 ? ` <em>+${tnN(c.subs_7d)}</em>` : ''}</small></div>
      <div><b>${tnN(c.views)}</b><small>total views${c.views_7d > 0 ? ` <em>+${tnN(c.views_7d)}</em>` : ''}</small></div>
      <div><b>${tnAge(c.age_days)}</b><small>since start · ${tnN(c.videos)} videos</small></div>
    </div>
    ${b ? `<a class="tn-best" href="#/trending/watch=${encodeURIComponent(b.id)}"><span class="tn-bimg${b.is_short ? ' short' : ''}">${tnImg(b.thumb) ? `<img src="${esc(b.thumb)}" alt="" loading="lazy">` : ''}</span><span><small>Top video</small><b>${esc(b.title || '')}</b><span class="hint">${tnN(b.views)} views</span></span></a>` : ''}
    ${c.why ? `<p class="tn-why"><i class="ti ti-sparkles"></i>${esc(c.why)}</p>` : ''}
    <footer>
      <span class="hint">${c.avg_views != null ? `Typical video ${tnN(c.avg_views)} views` : ''}${c.upload_gap_days ? ` · uploads every ${c.upload_gap_days < 1.5 ? 'day' : Math.round(c.upload_gap_days) + ' days'}` : ''}</span>
      <span class="tn-acts"><button class="btn btn-ghost btn-sm" data-videos="${esc(c.id)}"><i class="ti ti-player-play"></i>Videos</button>
      <button class="btn btn-ghost btn-sm" data-act="${c.hidden ? 'unhide' : 'hide'}" data-id="${esc(c.id)}" title="${c.hidden ? 'Show again' : 'Not useful: hide it'}"><i class="ti ti-eye${c.hidden ? '' : '-off'}"></i>${c.hidden ? 'Show' : 'Hide'}</button></span>
    </footer>
  </article>`;
}
async function tnAct(act, id) {
  const c = (TN.data.channels || []).find((x) => x.id === id);
  if (c) { if (act === 'save' || act === 'unsave') c.saved = act === 'save'; if (act === 'hide' || act === 'unhide') { c.hidden = act === 'hide'; TN.data.counts.hidden = (TN.data.counts.hidden || 0) + (act === 'hide' ? 1 : -1); } }
  tnChannels();
  const { error } = await sb.rpc('tn_action', { p_action: act, p_channel: id });
  if (error) { toast(error.message); tnLoad(true).then(tnChannels); return; }
  if (act === 'hide') toast('Hidden. Find it under "Hidden" to show it again.');
}

/* ── Niches ───────────────────────────────────── */
function tnNiches() {
  const box = $('#tn-body'), ch = (TN.data.channels || []).filter((c) => !c.hidden);
  const g = {};
  for (const c of ch) { const k = c.category || 'Other'; (g[k] = g[k] || { name: k, ch: [], vpd: 0, niches: {} }); g[k].ch.push(c); g[k].vpd += Number(c.views_per_day) || 0; const n = c.niche || 'Other'; (g[k].niches[n] = g[k].niches[n] || []).push(c); }
  const groups = Object.values(g).sort((a, b) => b.vpd - a.vpd);
  const maxV = Math.max(1, ...groups.map((x) => x.vpd));
  box.innerHTML = groups.length ? `<p class="tn-lead">Categories ranked by the daily views their new faceless channels get together. Each line under a category is a niche the AI named from the channels' videos.</p>
    <div class="tn-niches">${groups.map((x, i) => `<section class="glass tn-niche">
      <header><span class="tn-rank">#${i + 1}</span><div><h3>${esc(x.name)}</h3><span class="hint">${x.ch.length} channel${x.ch.length === 1 ? '' : 's'} · ${tnN(x.vpd)} views a day together</span></div>
        <button class="btn btn-ghost btn-sm" data-cat="${esc(x.name)}">Channels</button></header>
      <div class="ss-track"><i style="width:${Math.max(3, Math.round(x.vpd / maxV * 100))}%"></i></div>
      <ul>${Object.entries(x.niches).sort((a, b) => b[1].reduce((s, c) => s + Number(c.views_per_day || 0), 0) - a[1].reduce((s, c) => s + Number(c.views_per_day || 0), 0)).slice(0, 8).map(([n, cs]) =>
        `<li><span class="tn-avs">${cs.slice(0, 3).map((c) => tnImg(c.avatar) ? `<img src="${esc(c.avatar)}" alt="" title="${esc(c.title)}" loading="lazy">` : '').join('')}</span><span class="tn-nn">${esc(n)}</span><span class="hint">${cs.length > 1 ? cs.length + ' channels · ' : esc(cs[0].title) + ' · '}${tnN(cs.reduce((s, c) => s + Number(c.views_per_day || 0), 0))}/day</span></li>`).join('')}</ul>
    </section>`).join('')}</div>`
    : `<div class="glass card empty"><i class="ti ti-category"></i><b>No niches yet</b><span class="hint">They appear once the daily scan has found and checked some channels.</span></div>`;
  box.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { TN.f.cat = b.dataset.cat; TN.tab = 'channels'; tnSave(); document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === 'channels')); tnChannels(); });
}

/* ── Video feed ───────────────────────────────── */
const TN_FEED_SORTS = [['trending', 'Trending now'], ['views', 'Most viewed'], ['outlier', 'Beat their channel'], ['latest', 'Newest']];
function tnFeed() {
  const box = $('#tn-body'), F = TN.feed, all = (TN.data.channels || []).filter((c) => !c.hidden);
  const chName = F.ch ? (TN.data.channels || []).find((c) => c.id === F.ch)?.title : '';
  box.innerHTML = `<div class="fd-bar tn-fbar">
      <div class="fd-chips">${TN_FEED_SORTS.map(([k, l]) => `<button data-s="${k}" class="${F.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${tnSelect('tn-ffmt', [['all', 'Shorts and long'], ['short', 'Shorts only'], ['long', 'Long videos only']], F.fmt, 'Format')}
      ${tnSelect('tn-fdays', [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months']], F.days, 'Published')}
      ${tnSelect('tn-fcat', tnCatOpts(all), F.cat, 'Category')}
      <label class="fd-search"><i class="ti ti-search"></i><input id="tn-fq" type="search" placeholder="Search videos" value="${esc(F.q)}"></label>
    </div>
    ${chName ? `<p class="tn-chf"><i class="ti ti-filter"></i>Only <b>${esc(chName)}</b><button class="btn btn-ghost btn-sm" id="tn-fclear">Show all channels</button></p>` : ''}
    <div class="fd-grid" id="tn-fgrid"></div><div class="tn-more" id="tn-fmore"></div>`;
  const re = () => { F.items = []; F.done = false; tnSave(); tnFeed(); };
  box.querySelectorAll('.fd-chips [data-s]').forEach((b) => b.onclick = () => { F.sort = b.dataset.s; re(); });
  $('#tn-ffmt').onchange = (e) => { F.fmt = e.target.value; re(); };
  $('#tn-fdays').onchange = (e) => { F.days = Number(e.target.value); re(); };
  $('#tn-fcat').onchange = (e) => { F.cat = e.target.value; re(); };
  let t; $('#tn-fq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { F.q = e.target.value; F.items = []; F.done = false; tnFeedMore(true); }, 300); };
  $('#tn-fclear')?.addEventListener('click', () => { F.ch = ''; re(); });
  if (F.items.length) tnFeedPaint(); else tnFeedMore(true);
}
async function tnFeedMore(reset) {
  const F = TN.feed; if (F.loading && !reset) return;
  if (reset) { F.items = []; F.done = false; }
  const seq = ++F.seq; F.loading = true;
  const more = $('#tn-fmore'); if (more) more.innerHTML = '<div class="spin" style="margin:auto"></div>';
  const { data, error } = await sb.rpc('tn_feed', { p: { format: F.fmt, days: F.days, sort: F.sort, category: F.cat, channel: F.ch, q: F.q, offset: F.items.length, limit: 24 } });
  if (seq !== F.seq) return;
  F.loading = false;
  if (error) { if (more) more.innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
  F.items.push(...(data || [])); F.done = (data || []).length < 24;
  tnFeedPaint();
}
function tnVph(v) { return v >= 1000 ? (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + 'K' : v >= 10 ? Math.round(v) : Number(v).toFixed(1); }
function tnVCard(v) {
  const img = tnImg(v.thumb), tall = !!v.is_short;
  const out = Number(v.outlier) >= 2 ? `<span class="fd-out ${Number(v.outlier) >= 10 ? 'o3' : Number(v.outlier) >= 5 ? 'o2' : 'o1'}">${Number(v.outlier) >= 100 ? Math.round(v.outlier) : Number(v.outlier).toFixed(1)}x</span>` : '';
  const thumb = !img ? '' : tall ? `<img loading="lazy" alt="" src="https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/oar2.jpg" onerror="this.onerror=null;this.src='${esc(img)}'">` : `<img loading="lazy" alt="" src="${esc(img.replace('/mqdefault.jpg', '/hqdefault.jpg'))}">`;
  return `<a class="fd-card${tall ? ' short' : ''}" href="#/trending/watch=${encodeURIComponent(v.id)}">
    <span class="fd-thumb">${thumb}${out}<span class="fd-dur">${esc(tnDur(v.duration_s))}</span></span>
    <span class="fd-info"><span class="fd-av">${tnImg(v.avatar) ? `<img src="${esc(v.avatar)}" alt="" loading="lazy">` : ''}</span><span class="fd-txt"><b class="fd-title">${esc(v.title)}</b>
      <span class="fd-ch">${esc(v.channel || '')}</span>
      <span class="fd-meta">${tnN(v.views)} views · ${tnAgo(v.published_at)}</span>
      <span class="fd-kpis"><span title="Views per hour"><i class="ti ti-bolt"></i>${tnVph(v.vph)} VPH</span>${v.niche ? `<span class="tn-vn">${esc(v.niche)}</span>` : ''}</span></span></span>
  </a>`;
}
function tnFeedPaint() {
  const F = TN.feed, grid = $('#tn-fgrid'), more = $('#tn-fmore'); if (!grid) return;
  grid.innerHTML = F.items.length ? F.items.map(tnVCard).join('') : `<div class="glass card empty" style="grid-column:1/-1"><i class="ti ti-player-play"></i><b>No videos here yet</b><span class="hint">Try a longer time range or another category.</span></div>`;
  if (more) more.innerHTML = F.done || !F.items.length ? '' : '<button class="btn btn-ghost" id="tn-fload">Load more</button>';
  $('#tn-fload')?.addEventListener('click', () => tnFeedMore());
}

/* ── Watch page ───────────────────────────────── */
async function tnWatch(id) {
  const v = $('#view');
  v.innerHTML = '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  let d; try { d = await tnLoad(); } catch (e) { v.innerHTML = errorBox(e.message); return; }
  let x = TN.feed.items.find((i) => i.id === id);
  if (!x) { const { data } = await sb.rpc('tn_feed', { p: { days: 400, sort: 'views', limit: 60, q: null } }); x = (data || []).find((i) => i.id === id); }
  const c = x ? (d.channels || []).find((k) => k.id === x.channel_id) : (d.channels || []).find((k) => k.best?.id === id);
  if (!x && c?.best) x = { ...c.best, channel_id: c.id, channel: c.title, avatar: c.avatar, subscribers: c.subs };
  if (!x) x = { id, title: 'Video' };
  document.title = (x.title || 'Video') + ' · SA Media Empire';
  const tall = x.is_short || (x.duration_s != null && x.duration_s <= 180);
  v.innerHTML = `<div class="fd-watch">
    <div class="fd-main">
      <a class="fd-back" href="#/trending" onclick="if(history.length>1){history.back();return false}"><i class="ti ti-arrow-left"></i>Back</a>
      <div class="fd-player${tall ? ' short' : ''}"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="${esc(x.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>
      <h1 class="fd-h1">${esc(x.title)}</h1>
      <div class="fd-owner"><span class="fd-av">${tnImg(x.avatar || c?.avatar) ? `<img src="${esc(x.avatar || c?.avatar)}" alt="">` : ''}</span><div><b>${esc(x.channel || c?.title || '')}</b><span class="hint">${(x.subscribers ?? c?.subs) != null ? tnN(x.subscribers ?? c?.subs) + ' subscribers' : ''}</span></div>
        <a class="btn btn-ghost btn-sm" href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener"><i class="ti ti-brand-youtube"></i>Open on YouTube</a></div>
      <div class="tn-wstats">${x.views != null ? `<div><b>${tnN(x.views)}</b><small>views</small></div>` : ''}${x.vph != null ? `<div><b>${tnVph(x.vph)}</b><small>views per hour</small></div>` : ''}${x.likes != null ? `<div><b>${tnN(x.likes)}</b><small>likes</small></div>` : ''}${x.comments != null ? `<div><b>${tnN(x.comments)}</b><small>comments</small></div>` : ''}${x.published_at ? `<div><b>${tnAgo(x.published_at)}</b><small>published</small></div>` : ''}</div>
      ${c ? `<section class="glass fd-ins"><div class="fd-ins-h"><i class="ti ti-sparkles"></i><b>${esc(c.niche || 'This channel')}</b><span class="hint">${esc(c.category || '')}${c.style ? ' · ' + esc(tnStyle[c.style] || c.style) : ''}</span></div>
        ${c.why ? `<p class="fd-lead">${esc(c.why)}</p>` : ''}
        <p class="hint">Started ${esc(tnAge(c.age_days))} ago${tnRestarted(c) ? ' (restarted channel)' : ''} · ${tnN(c.subs)} subscribers · ${tnN(c.views)} views · ${tnN(c.views_per_day)} views a day · ${tnN(c.videos)} videos</p></section>` : ''}
    </div>
    <aside class="fd-side"><h3>More from trending channels</h3><div id="tn-next"><div class="spin"></div></div></aside>
  </div>`;
  window.scrollTo(0, 0);
  const { data: next } = await sb.rpc('tn_feed', { p: { format: tall ? 'short' : 'long', days: 30, sort: 'trending', limit: 16 } });
  const nx = $('#tn-next'); if (!nx) return;
  const list = (next || []).filter((i) => i.id !== id).slice(0, 14);
  nx.innerHTML = list.length ? list.map((i) => `<a class="fd-next" href="#/trending/watch=${encodeURIComponent(i.id)}"><span class="fd-thumb">${tnImg(i.thumb) ? `<img loading="lazy" alt="" src="${esc(i.thumb)}">` : ''}<span class="fd-dur">${esc(tnDur(i.duration_s))}</span></span><span class="fd-txt"><b class="fd-title">${esc(i.title)}</b><span class="fd-ch">${esc(i.channel || '')}</span><span class="fd-meta">${tnN(i.views)} views · ${tnAgo(i.published_at)}</span></span></a>`).join('') : '<p class="hint">Nothing else yet.</p>';
}

/* ── Add channel / scan now ───────────────────── */
function tnAddDialog() {
  dialog(`<form><h2>Add channels</h2><p class="dlg-sub">One per line: a channel link or an @handle. AI checks each one and puts it in the right niche. Channels you add are always shown, even older ones.</p>
    <label class="fld"><span>Channels</span><textarea class="inp" name="list" rows="5" placeholder="https://www.youtube.com/@channelname&#10;@anotherchannel" required></textarea></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Add channels</button></footer></form>`, (d) => {
    d.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); const btn = e.target.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Checking…';
      const list = e.target.list.value.split(/\n|,/).map((s) => s.trim()).filter(Boolean);
      try {
        const r = await tnCall({ action: 'add', channels: list });
        d.close();
        toast(`${r.added?.length || 0} channel${r.added?.length === 1 ? '' : 's'} added${r.errors?.length ? ` · ${r.errors.length} not found` : ''}`);
        await tnLoad(true); renderTrending();
      } catch (err) { e.target.querySelector('.err').textContent = err.message; btn.disabled = false; btn.textContent = 'Add channels'; }
    };
  });
}
async function tnScan() {
  const b = $('#tn-scan'); b.disabled = true; b.innerHTML = '<span class="spin sm"></span>Scanning… about a minute';
  try {
    const r = await tnCall({ action: 'refresh' });
    toast(`Scan done: ${r.check?.tracked || 0} new faceless channel${r.check?.tracked === 1 ? '' : 's'} found`);
    await tnLoad(true); TN.feed.items = []; renderTrending();
  } catch (e) { toast(e.message); b.disabled = false; b.innerHTML = '<i class="ti ti-radar-2"></i>Scan now'; }
}
/* show the badge on any page once the app has loaded */
setTimeout(() => { if (typeof profile !== 'undefined' && profile && (isOwner() || profile.role === 'manager')) tnLoad().catch(() => {}); }, 4000);
