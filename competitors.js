'use strict';
/* Competitor Radar (owner + managers): competitor YouTube channels tracked daily by the competitor-sync
   edge function. Reads everything with one call to public.ca_dashboard(); team actions go through
   public.ca_team_action() (add / remove channels, refresh, AI report). Comment and topic summaries are
   written by Gemini overnight. See docs/competitor-radar.md. */
const CR = { data: null, at: 0, niche: 'female-3d-workout', tab: 'hits', fmt: 'all', period: 30, chan: '', q: '', open: new Set(), shown: 40 };
try { Object.assign(CR, JSON.parse(localStorage.getItem('cr_filters') || '{}')); CR.open = new Set(); CR.shown = 40; } catch {}
const crSave = () => { try { localStorage.setItem('cr_filters', JSON.stringify({ tab: CR.tab, fmt: CR.fmt, period: CR.period, chan: CR.chan })); } catch {} };
const crN = (v) => { if (v == null || v === '') return '—'; v = Number(v); return Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + 'K' : String(Math.round(v)); };
const crX = (o) => o == null ? '—' : (Number(o) >= 100 ? Math.round(o).toLocaleString('en-US') : Number(o).toFixed(1)) + 'x';
const crAgo = (iso) => { if (!iso) return ''; const d = (Date.now() - new Date(iso)) / 864e5; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? Math.floor(d) + ' days ago' : d < 730 ? Math.floor(d / 30) + ' months ago' : Math.floor(d / 365) + ' years ago'; };
const crDur = (s) => s == null ? '' : s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const crYt = (id) => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
const crCh = (id) => (CR.data?.channels || []).find((c) => c.id === id)?.title || '';

async function crLoad(force) {
  if (!force && CR.data && Date.now() - CR.at < 5 * 60e3) return;
  const { data, error } = await sb.rpc('ca_dashboard', { p_niche: CR.niche });
  if (error) throw new Error(/Team only/.test(error.message) ? 'Only the owner and managers can open Competitor Radar.' : error.message);
  CR.data = data; CR.at = Date.now();
}
async function crAction(body) { const { data, error } = await sb.rpc('ca_team_action', { body }); if (error) throw error; return data; }

async function renderCompetitors() {
  const v = $('#view');
  if (!CR.data) v.innerHTML = head('Competitor Radar', 'Loading competitor data…') + '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  try { await crLoad(); } catch (e) { v.innerHTML = errorBox(e.message); return; }
  const d = CR.data, t = d.totals || {}, days = d.snapshot_days || 0;
  const sync = d.last_sync ? new Date(d.last_sync).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet';
  const tabs = [['hits', 'New hits'], ['rising', 'Old videos rising'], ['outliers', 'All-time outliers'], ['channels', 'Channels'], ['comments', 'Comment insights'], ['topics', 'AI topic report']];
  v.innerHTML = head('Competitor Radar <span class="cr-niche">· Female 3D Workout</span>', `Updated ${esc(sync)} (Dhaka) · ${days} ${days === 1 ? 'day' : 'days'} of history · refreshes every night`,
    `<button class="btn btn-ghost" id="cr-sync"><i class="ti ti-refresh"></i>Refresh</button><button class="btn btn-primary" id="cr-add"><i class="ti ti-plus"></i>Add channels</button>`) +
    `<div class="cr-kpis">
      <div class="glass cr-kpi"><b>${t.channels ?? 0}</b><span>Channels tracked</span></div>
      <div class="glass cr-kpi"><b>${crN(t.videos)}</b><span>Videos tracked</span></div>
      <div class="glass cr-kpi"><b>${t.uploads_7d ?? 0}</b><span>Uploads this week</span></div>
      <div class="glass cr-kpi"><b class="teal">${days >= 2 ? crN(t.views_7d) : '—'}</b><span>New views, last 7 days</span></div>
    </div>` +
    (d.topic?.report?.headline ? `<div class="cr-signal"><em>This week's signal</em>${esc(d.topic.report.headline)}</div>` : '') +
    `<div class="glass cr-rail" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${CR.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="cr-bar">
      <div class="seg" id="cr-fmt">${[['all', 'All'], ['long', 'Long'], ['short', 'Shorts']].map(([k, l]) => `<button data-v="${k}" class="${CR.fmt === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg" id="cr-period">${[[7, '7 days'], [30, '30 days']].map(([k, l]) => `<button data-v="${k}" class="${CR.period === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select class="inp cr-sel" id="cr-chan" aria-label="Channel"><option value="">All channels (${(d.channels || []).length})</option>${(d.channels || []).map((c) => `<option value="${esc(c.id)}" ${CR.chan === c.id ? 'selected' : ''}>${esc(c.title || c.id)}</option>`).join('')}</select>
      <input class="inp cr-q" id="cr-q" type="search" placeholder="Search titles — belly, wall pilates, chair…" value="${esc(CR.q)}" aria-label="Search titles">
    </div>
    <p class="hint cr-note" id="cr-note"></p>
    <div id="cr-body"></div>`;
  crBind();
  crBody();
}

function crFilt(list) {
  const q = CR.q.trim().toLowerCase();
  return list.filter((x) => (CR.fmt === 'all' || (CR.fmt === 'short') === !!x.is_short) && (!CR.chan || x.channel_id === CR.chan) && (!q || (x.title || '').toLowerCase().includes(q)));
}
// "All" alternates long and Short by rank, so huge Shorts multiples don't bury long videos.
function crMix(list) {
  if (CR.fmt !== 'all') return list;
  const L = list.filter((x) => !x.is_short), S = list.filter((x) => x.is_short), out = [];
  for (let i = 0; i < Math.max(L.length, S.length); i++) { if (L[i]) out.push(L[i]); if (S[i]) out.push(S[i]); }
  return out;
}
function crInsight(id, extra = '') {
  const r = CR.data.comments?.[id];
  if (!r) return `<div class="cr-ins"><div class="cr-lead">No AI comment summary for this video yet. New videos and big outliers are read every night.</div>${extra}</div>`;
  const sec = (t, a) => a?.length ? `<div><h4>${t}</h4><ul>${a.map((y) => `<li>${esc(y)}</li>`).join('')}</ul></div>` : '';
  return `<div class="cr-ins"><div class="cr-lead">${esc(r.summary)}</div>${sec('What viewers want', r.wants)}${sec('Repeated questions', r.questions)}${sec('Complaints', r.complaints)}${sec('What they loved', r.praise)}${sec('Ideas for us', r.ideas)}${extra}</div>`;
}
function crRows(list, kind) {
  if (!list.length) return '<div class="glass card empty">No videos match these filters.</div>';
  const val = (x) => kind === 'rising' ? (x.gain_7d || 0) : Math.log10(1 + (Number(x.outlier) || 0));
  const max = Math.max(...list.map(val), 0.0001), D2 = CR.data;
  const rows = list.slice(0, CR.shown).map((x, i) => {
    const w = Math.max(3, val(x) / max * 100).toFixed(1);
    const img = /^https:\/\//.test(x.thumb || '') ? `<img class="cr-th" loading="lazy" alt="" src="${esc(x.thumb)}">` : `<span class="cr-th">${x.is_short ? 'Short' : esc(crDur(x.duration_s))}</span>`;
    const big = kind === 'rising' ? `<div class="cr-ob sun"><span><i style="width:${w}%"></i></span><b>+${crN(x.gain_7d)}</b></div>` : `<div class="cr-ob"><span><i style="width:${w}%"></i></span><b>${crX(x.outlier)}</b></div>`;
    const sm = kind === 'rising' ? `<span>outlier <b>${crX(x.outlier)}</b></span>` : (x.gain_7d != null && D2.snapshot_days >= 2 ? `<span>7 days <b>+${crN(x.gain_7d)}</b></span>` : '');
    const foot = `<div class="cr-foot"><a href="${crYt(x.id)}" target="_blank" rel="noopener">Watch on YouTube <i class="ti ti-external-link"></i></a> · ${crN(x.likes)} likes · ${crN(x.comments)} comments${D2.comments?.[x.id] ? ' · read from the top ' + (D2.comments[x.id].n || 0) + ' comments' : ''}</div>`;
    return `<li class="cr-it${CR.open.has(x.id) ? ' open' : ''}" data-id="${esc(x.id)}"><button class="cr-row" aria-expanded="${CR.open.has(x.id)}">
      <span class="cr-rk">${i + 1}</span>${img}
      <span class="cr-t"><b>${esc(x.title)}</b><small><span class="pill ${x.is_short ? 'sun' : ''}">${x.is_short ? 'Short' : 'Long'}</span>${D2.comments?.[x.id] ? '<span class="pill cr-ai">AI insight</span>' : ''}${esc(crCh(x.channel_id))} · ${crAgo(x.published_at)}</small></span>
      <span class="cr-mx">${big}<span class="cr-mn"><span><b>${crN(x.views)}</b> views</span>${sm}</span></span>
    </button><div class="cr-more">${crInsight(x.id, foot)}</div></li>`;
  }).join('');
  return `<div class="glass cr-sheet"><ol class="cr-list">${rows}</ol>${list.length > CR.shown ? `<div class="cr-pager"><button class="btn btn-ghost" id="cr-more">Show more (${list.length - CR.shown})</button></div>` : ''}</div>`;
}
function crChannels() {
  const d = CR.data, ch = (d.channels || []).filter((c) => !CR.chan || c.id === CR.chan);
  return `<div class="glass cr-sheet cr-scroll"><table class="cr-tbl"><thead><tr><th>Channel</th><th>Subs</th><th>Uploads 7d</th><th>Uploads 30d</th><th>New views 7d</th><th>Typical views · Long</th><th>Typical views · Short</th><th>Best 30d</th><th>Shorts share</th><th>Updated</th><th></th></tr></thead><tbody>${ch.map((c) => `<tr>
    <td><a href="https://www.youtube.com/channel/${esc(c.id)}" target="_blank" rel="noopener"><b>${esc(c.title || c.id)}</b></a>${c.sync_error ? `<div class="cr-err">${esc(c.sync_error)}</div>` : ''}</td>
    <td>${crN(c.subs)}</td><td>${c.uploads_7d ?? 0}</td><td>${c.uploads_30d ?? 0}</td><td>${d.snapshot_days >= 2 ? crN(c.views_7d) : '—'}</td><td>${crN(c.median_long)}</td><td>${crN(c.median_short)}</td>
    <td class="${Number(c.best_30d) >= 5 ? 'cr-hot' : ''}">${crX(c.best_30d)}</td><td>${c.shorts_share != null ? Math.round(c.shorts_share * 100) + '%' : '—'}</td><td>${c.last_synced_at ? crAgo(c.last_synced_at) : 'waiting'}</td>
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
function crTopics() {
  const d = CR.data, t = d.topic;
  const btn = `<div class="cr-bar"><button class="btn btn-primary" id="cr-gen"><i class="ti ti-sparkles"></i>Generate a new report</button><span class="hint">A new report also arrives every Monday morning.</span></div>`;
  if (!t) return btn + '<div class="glass card empty">No report yet.</div>';
  const r = t.report || {}, vid = new Map([...(d.recent || []), ...(d.rising || []), ...(d.alltime || [])].map((x) => [x.id, x]));
  const ev = (ids) => (ids || []).filter((id) => vid.has(id)).slice(0, 4).map((id) => `<a href="${crYt(id)}" target="_blank" rel="noopener">${esc((vid.get(id).title || '').slice(0, 42))}… · ${crX(vid.get(id).outlier)}</a>`).join('');
  const ul = (a) => (a || []).length ? '<ul>' + a.map((y) => `<li>${esc(y)}</li>`).join('') + '</ul>' : '<p class="hint">—</p>';
  const card = (title, f, body, e) => `<div class="glass cr-card"><h3>${esc(title)}</h3><p><span class="pill ${f === 'short' ? 'sun' : ''}">${esc(f || '')}</span></p><p>${esc(body)}</p>${ev(e) ? `<div class="cr-ev">${ev(e)}</div>` : ''}</div>`;
  return btn + `<div class="cr-hero"><small>Report from ${new Date(t.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · ${esc(t.model || '')}</small><h2>${esc(r.headline)}</h2></div>
    <h3 class="cr-sec">Topics winning right now</h3><div class="cr-cards">${(r.winning_topics || []).map((w) => card(w.topic, w.format, w.why, w.evidence)).join('')}</div>
    <h3 class="cr-sec">Videos we could make</h3><div class="cr-cards">${(r.content_ideas || []).map((c) => card(c.title, c.format, c.why, c.evidence)).join('')}</div>
    <div class="cr-cards" style="margin-top:22px"><div class="glass cr-card"><h3>Title patterns</h3>${ul(r.title_patterns)}</div><div class="glass cr-card"><h3>Formats that work</h3>${ul(r.formats)}</div><div class="glass cr-card"><h3>What viewers ask for</h3>${ul(r.audience_wants)}</div><div class="glass cr-card"><h3>What isn't working</h3>${ul(r.avoid)}</div></div>`;
}
function crBody() {
  const d = CR.data, tab = CR.tab, note = $('#cr-note');
  $('#cr-period').hidden = tab !== 'hits'; $('#cr-fmt').hidden = tab === 'channels' || tab === 'topics'; $('#cr-q').hidden = tab === 'channels' || tab === 'topics'; $('#cr-chan').hidden = tab === 'topics';
  note.classList.remove('cr-warn'); note.textContent = '';
  let html;
  if (tab === 'hits') {
    const cut = Date.now() - CR.period * 864e5;
    html = crRows(crMix(crFilt((d.recent || []).filter((x) => new Date(x.published_at) > cut))), 'hits');
    note.textContent = `Uploaded in the last ${CR.period} days, ranked by outlier score: a video's views ÷ its channel's typical (median) views. "All" alternates one long video and one Short.`;
  } else if (tab === 'rising') {
    html = crRows(crFilt(d.rising || []), 'rising');
    if ((d.snapshot_days || 0) < 2) { note.classList.add('cr-warn'); note.textContent = 'This needs day-by-day view history, which started on 7 Dec. It fills in from the next day; the full 7-day picture arrives a week later.'; }
    else note.textContent = `Videos older than 2 months that gained the most views in the last ${Math.min(7, d.snapshot_days - 1)} days — a sign of evergreen topics.`;
  } else if (tab === 'outliers') { html = crRows(crMix(crFilt(d.alltime || [])), 'outliers'); note.textContent = 'The biggest outliers of all time (1,000+ views).'; }
  else if (tab === 'channels') { html = crChannels(); note.textContent = 'Typical views = the median of the last 30 long videos / 50 Shorts. Outlier scores are measured against it.'; }
  else if (tab === 'comments') html = crComments();
  else html = crTopics();
  $('#cr-body').innerHTML = html;
}
function crBind() {
  document.querySelectorAll('.cr-rail button').forEach((b) => b.onclick = () => { CR.tab = b.dataset.tab; CR.shown = 40; crSave(); document.querySelectorAll('.cr-rail button').forEach((y) => y.classList.toggle('on', y === b)); crBody(); });
  for (const [id, key] of [['#cr-fmt', 'fmt'], ['#cr-period', 'period']]) $(id).onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    CR[key] = key === 'period' ? +b.dataset.v : b.dataset.v; CR.shown = 40; crSave();
    $(id).querySelectorAll('button').forEach((y) => y.classList.toggle('on', y === b)); crBody();
  };
  $('#cr-chan').onchange = (e) => { CR.chan = e.target.value; CR.shown = 40; crSave(); crBody(); };
  $('#cr-q').oninput = (e) => { CR.q = e.target.value; CR.shown = 40; crBody(); };
  $('#cr-body').onclick = async (e) => {
    const row = e.target.closest('.cr-row');
    if (row) { const li = row.parentElement, id = li.dataset.id; CR.open.has(id) ? CR.open.delete(id) : CR.open.add(id); li.classList.toggle('open'); row.setAttribute('aria-expanded', li.classList.contains('open')); return; }
    if (e.target.closest('#cr-more')) { CR.shown += 40; crBody(); return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      if (!await confirmDialog('Stop tracking this channel?', 'Its videos leave the lists. You can add it again later.', 'Remove channel')) return;
      try { await crAction({ action: 'remove', channel_id: rm.dataset.rm }); toast('Channel removed'); await crLoad(true); renderCompetitors(); } catch (y) { toast('Could not remove: ' + y.message); }
      return;
    }
    const gen = e.target.closest('#cr-gen');
    if (gen) {
      gen.disabled = true; gen.innerHTML = '<i class="ti ti-loader-2"></i>AI is writing the report… (about a minute)';
      try { await crAction({ action: 'topics', force: true }); setTimeout(async () => { await crLoad(true).catch(() => {}); if (location.hash.startsWith('#/competitors')) renderCompetitors(); }, 70000); }
      catch (y) { toast('Could not start: ' + y.message); gen.disabled = false; }
    }
  };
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
