'use strict';
/* Trending Niches (owner + managers): two feeds, Long videos and Shorts, of the best videos from NEW faceless
   YouTube channels (started in the last 12 months, English, doing well with a US audience).
   Behind it: the niche-radar edge function searches YouTube and the US trending charts every day, Gemini checks
   each new channel's thumbnails (faceless? English? which niche?), and the faceless ones are tracked daily.
   The ranking lives in rpc tn_feed: views per hour × how far a video beats its channel × freshness,
   with each channel's extra videos pushed down so one channel cannot fill the feed. */
const TN = { fmt: 'long', items: [], done: false, loading: false, seq: 0, obs: null };
try { TN.fmt = localStorage.getItem('tn_fmt') === 'short' ? 'short' : 'long'; } catch {}

const tnN = (v) => { if (v == null) return '—'; v = Number(v); return v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + 'K' : String(Math.round(v)); };
const tnAgo = (iso) => { if (!iso) return ''; const d = (Date.now() - new Date(iso)) / 864e5; if (d < 1 / 24) return 'just now'; if (d < 1) return Math.round(d * 24) + ' hours ago'; if (d < 2) return '1 day ago'; if (d < 30) return Math.floor(d) + ' days ago'; const m = Math.floor(d / 30.4); return m + (m === 1 ? ' month ago' : ' months ago'); };
const tnDur = (s) => s == null ? '' : s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const tnImg = (u) => /^https:\/\//.test(u || '') ? u : '';
const tnVph = (v) => v >= 1000 ? (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + 'K' : v >= 10 ? String(Math.round(v)) : Number(v || 0).toFixed(1);
const tnChUrl = (v) => 'https://www.youtube.com/' + (v.handle ? v.handle.replace(/^@?/, '@') : 'channel/' + v.channel_id);
const tnThumb = (v) => {
  const img = tnImg(v.thumb); if (!img) return '';
  if (!v.is_short) return `<img loading="lazy" alt="" src="${esc(img.replace('/mqdefault.jpg', '/hqdefault.jpg'))}">`;
  return `<img loading="lazy" alt="" src="https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/oar2.jpg" onerror="this.onerror=null;this.src='${esc(img)}'">`;
};

async function tnPage(fmt, offset, limit) {
  const { data, error } = await sb.rpc('tn_feed', { p: { format: fmt, offset, limit } });
  if (error) throw new Error(/Team only/.test(error.message) ? 'Only the owner and managers can open Trending Niches.' : error.message);
  return data || [];
}

async function renderTrending() {
  const v = $('#view');
  const arg = (location.hash.replace(/^#\/?/, '').split('/')[1]) || '';
  if (arg.startsWith('watch=')) return tnWatch(decodeURIComponent(arg.slice(6)));
  v.innerHTML = head('Trending Niches', 'The best videos right now from new faceless channels (started in the last 12 months) that are growing fast with a US audience. Updated every day.') +
    `<div class="glass fd-tabs" role="tablist">${[['long', 'Long videos', 'ti-device-tv'], ['short', 'Shorts', 'ti-device-mobile']].map(([k, l, i]) =>
      `<a role="tab" href="#/trending" data-fmt="${k}" class="${TN.fmt === k ? 'on' : ''}"><i class="ti ${i}"></i>${l}</a>`).join('')}</div>
    <div class="fd-grid" id="tn-grid"></div><div id="tn-end" class="tn-end"></div>`;
  v.querySelectorAll('[data-fmt]').forEach((a) => a.onclick = (e) => {
    e.preventDefault(); if (TN.fmt === a.dataset.fmt) return;
    TN.fmt = a.dataset.fmt; try { localStorage.setItem('tn_fmt', TN.fmt); } catch {}
    v.querySelectorAll('[data-fmt]').forEach((x) => x.classList.toggle('on', x === a));
    TN.items = []; TN.done = false; TN.loading = false; TN.seq++; tnPaint(); tnMore();
  });
  if (TN.items.length && !!TN.items[0].is_short !== (TN.fmt === 'short')) { TN.items = []; TN.done = false; }
  tnPaint();
  if (!TN.items.length) tnMore();
  // endless scroll
  TN.obs?.disconnect();
  TN.obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && TN.items.length) tnMore(); }, { rootMargin: '900px' });
  TN.obs.observe($('#tn-end'));
}
async function tnMore() {
  if (TN.loading || TN.done) return;
  const seq = ++TN.seq, fmt = TN.fmt; TN.loading = true;
  const end = $('#tn-end'); if (end) end.innerHTML = '<div class="spin" style="margin:auto"></div>';
  let rows;
  try { rows = await tnPage(fmt, TN.items.length, 24); }
  catch (e) { if (seq === TN.seq) { TN.loading = false; if (end) end.innerHTML = `<p class="err">${esc(e.message)}</p>`; } return; }
  if (seq !== TN.seq || fmt !== TN.fmt) return;
  TN.items.push(...rows); TN.done = rows.length < 24; TN.loading = false;
  tnPaint();
}
function tnCard(v) {
  return `<a class="fd-card${v.is_short ? ' short' : ''}" href="#/trending/watch=${encodeURIComponent(v.id)}">
    <span class="fd-thumb">${tnThumb(v)}${v.is_short ? '' : `<span class="fd-dur">${esc(tnDur(v.duration_s))}</span>`}</span>
    <span class="fd-info">${v.is_short ? '' : `<span class="fd-av">${tnImg(v.avatar) ? `<img src="${esc(v.avatar)}" alt="" loading="lazy">` : ''}</span>`}<span class="fd-txt"><b class="fd-title">${esc(v.title)}</b>
      <span class="fd-ch">${esc(v.channel || '')}</span>
      <span class="fd-meta">${tnN(v.views)} views · ${tnAgo(v.published_at)}</span>
      <span class="fd-kpis"><span title="Views per hour"><i class="ti ti-bolt"></i>${tnVph(v.vph)}/hour</span></span></span></span>
  </a>`;
}
function tnPaint() {
  const grid = $('#tn-grid'), end = $('#tn-end'); if (!grid) return;
  grid.innerHTML = TN.items.map(tnCard).join('');
  if (end) end.innerHTML = TN.loading ? '<div class="spin" style="margin:auto"></div>' : !TN.items.length && TN.done
    ? `<div class="glass card empty"><i class="ti ti-flame"></i><b>No ${TN.fmt === 'short' ? 'Shorts' : 'long videos'} yet</b><span class="hint">New channels are found and checked every morning. Videos show up here as they are added.</span></div>`
    : TN.done ? '<p class="hint" style="text-align:center">That’s everything for now. More come in every day.</p>' : '';
}

/* ── Watch page: the player, a button to the channel, and up next ── */
async function tnWatch(id) {
  const v = $('#view');
  let x = TN.items.find((i) => i.id === id), next = x ? TN.items : [];
  if (!x) v.innerHTML = '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  try {
    if (!x) for (const f of ['long', 'short']) { const rows = await tnPage(f, 0, 60); x = rows.find((i) => i.id === id); if (x) { next = rows; break; } }
  } catch (e) { v.innerHTML = errorBox(e.message); return; }
  if (!x) x = { id, title: 'Video' };
  document.title = (x.title || 'Video') + ' · SA Media Empire';
  const tall = !!x.is_short, i = next.findIndex((n) => n.id === id);
  const upNext = [...next.slice(i + 1), ...next.slice(0, Math.max(0, i))].filter((n) => n.id !== id).slice(0, 16);
  const nextId = upNext[0]?.id;
  v.innerHTML = `<div class="fd-watch">
    <div class="fd-main">
      <a class="fd-back" href="#/trending"><i class="ti ti-arrow-left"></i>Back to the feed</a>
      <div class="fd-player${tall ? ' short' : ''}"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="${esc(x.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>
      <h1 class="fd-h1">${esc(x.title)}</h1>
      <div class="fd-owner"><span class="fd-av">${tnImg(x.avatar) ? `<img src="${esc(x.avatar)}" alt="">` : ''}</span><div><b>${esc(x.channel || '')}</b><span class="hint">${x.subscribers != null ? tnN(x.subscribers) + ' subscribers' : ''}${x.views != null ? ` · ${tnN(x.views)} views · ${tnAgo(x.published_at)}` : ''}</span></div>
        ${x.channel_id ? `<a class="btn btn-primary btn-sm" href="${esc(tnChUrl(x))}" target="_blank" rel="noopener"><i class="ti ti-user-circle"></i>Go to channel</a>` : ''}
        ${tall && nextId ? `<a class="btn btn-ghost btn-sm" href="#/trending/watch=${encodeURIComponent(nextId)}"><i class="ti ti-arrow-down"></i>Next Short</a>` : ''}</div>
    </div>
    <aside class="fd-side"><h3>Up next</h3><div>${upNext.map((n) => `<a class="fd-next" href="#/trending/watch=${encodeURIComponent(n.id)}"><span class="fd-thumb">${tnImg(n.thumb) ? `<img loading="lazy" alt="" src="${esc(n.thumb)}">` : ''}${n.is_short ? '' : `<span class="fd-dur">${esc(tnDur(n.duration_s))}</span>`}</span><span class="fd-txt"><b class="fd-title">${esc(n.title)}</b><span class="fd-ch">${esc(n.channel || '')}</span><span class="fd-meta">${tnN(n.views)} views · ${tnAgo(n.published_at)}</span></span></a>`).join('') || '<p class="hint">Nothing else yet.</p>'}</div></aside>
  </div>`;
  window.scrollTo(0, 0);
}
