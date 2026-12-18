'use strict';
/* Topic Notebook (owner + managers): the written memory of the weekly topic meeting, one channel at a time.
   Each channel has one brief (standing facts) and one entry per weekly session: what was discussed, what was
   decided, which videos were chosen and why, and later how they did. Claude reads it before a session and
   writes the new entry after it. Data: rpc ca_notebook_list / ca_notebook_save / ca_notebook_delete.
   See docs/topic-notebook.md. */
const NB = { data: null, channel: null };
try { NB.channel = localStorage.getItem('nb_channel') || null; } catch {}

const nbDate = (d) => d ? new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const nbList = (a) => (a || []).length ? '<ul>' + a.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
const nbSec = (icon, label, a) => (a || []).length ? `<section class="nb-sec"><h4><i class="ti ${icon}"></i>${label}</h4>${nbList(a)}</section>` : '';

async function nbLoad() {
  const { data, error } = await sb.rpc('ca_notebook_list', { p_channel: NB.channel });
  if (error) throw new Error(/Team only/.test(error.message) ? 'Only the owner and managers can open the Topic Notebook.' : error.message);
  NB.data = data; NB.channel = data.channel;
  try { if (NB.channel) localStorage.setItem('nb_channel', NB.channel); } catch {}
}

function nbPick(p, i) {
  const done = p.result != null && String(p.result).trim() !== '';
  return `<article class="nb-pick"><span class="nb-num">${i + 1}</span><div>
    <h4>${esc(p.title)}</h4>
    <p class="hint">${p.day ? esc(p.day) + ' · ' : ''}<span class="pill ${done ? '' : 'grey'}">${done ? 'Result in' : 'Waiting for result'}</span></p>
    ${p.why ? `<p><b>Why:</b> ${esc(p.why)}</p>` : ''}
    ${p.measure ? `<p><b>How we judge it:</b> ${esc(p.measure)}</p>` : ''}
    ${done ? `<p class="nb-result"><b>Result:</b> ${esc(p.result)}</p>` : ''}</div></article>`;
}
function nbEntry(e) {
  if (e.kind === 'note') return `<article class="glass nb-entry nb-note"><header><div><small>Note · ${nbDate(e.created_at)}</small><h3>${esc(e.title || 'Note')}</h3></div>
    <button class="btn btn-ghost btn-sm" data-nb-del="${e.id}"><i class="ti ti-trash"></i>Delete</button></header><p class="nb-text">${esc(e.summary || '')}</p></article>`;
  return `<article class="glass nb-entry"><header><div><small>Week of ${nbDate(e.week_of)}${e.source === 'claude' ? ' · written by Claude' : ''}</small><h3>${esc(e.title || 'Weekly session')}</h3></div></header>
    ${e.summary ? `<p class="nb-lead">${esc(e.summary)}</p>` : ''}
    ${(e.picks || []).length ? `<section class="nb-sec"><h4><i class="ti ti-video"></i>Videos we chose</h4><div class="nb-picks">${e.picks.map(nbPick).join('')}</div></section>` : ''}
    ${nbSec('ti-gavel', 'What we decided', e.decisions)}${nbSec('ti-bulb', 'What we learned', e.learnings)}
    ${nbSec('ti-messages', 'What we looked at and discussed', e.discussed)}${nbSec('ti-help-circle', 'Still open', e.open_questions)}</article>`;
}

async function renderNotebook() {
  const v = $('#view');
  if (!NB.data) v.innerHTML = head('Topic Notebook', 'Loading…') + '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  try { await nbLoad(); } catch (e) { v.innerHTML = errorBox(e.message); return; }
  const d = NB.data, b = d.brief, chans = d.channels || [];
  const name = chans.find((c) => c.id === d.channel)?.name || '';
  v.innerHTML = head('Topic Notebook', 'What we discussed, decided and chose in each weekly topic session. Claude reads this before the next session, so nothing is forgotten.',
    d.channel ? `<button class="btn btn-primary" id="nb-add"><i class="ti ti-plus"></i>Add a note</button>` : '') +
    (chans.length > 1 ? `<div class="cr-niches">${chans.map((c) => `<button class="cr-nichebtn${c.id === d.channel ? ' on' : ''}" data-nb-ch="${esc(c.id)}">${esc(c.name || c.id)}<small>${c.entries ?? 0}</small></button>`).join('')}</div>` : '') +
    (!d.channel ? '<div class="glass card empty"><i class="ti ti-notebook"></i><b>No notebook yet</b>The first entry appears after the first topic session with Claude.</div>' : '') +
    (b ? `<section class="cr-hero nb-brief"><small>Channel brief · updated ${nbDate(b.updated_at)}</small><h2>${esc(name || b.title || '')}</h2><p>${esc(b.summary || '')}</p>
      <div class="nb-brief-g">${(b.discussed || []).length ? `<div><h4>Standing facts</h4>${nbList(b.discussed)}</div>` : ''}${(b.decisions || []).length ? `<div><h4>Rules we follow</h4>${nbList(b.decisions)}</div>` : ''}${(b.learnings || []).length ? `<div><h4>What we know so far</h4>${nbList(b.learnings)}</div>` : ''}</div></section>` : '') +
    (d.channel ? `<h3 class="cr-sec">Sessions and notes, newest first</h3><div class="nb-list">${(d.entries || []).map(nbEntry).join('') || '<div class="glass card empty">No sessions written down yet.</div>'}</div>` : '');
  document.querySelectorAll('[data-nb-ch]').forEach((x) => { x.onclick = () => { if (x.dataset.nbCh === NB.channel) return; NB.channel = x.dataset.nbCh; NB.data = null; renderNotebook(); }; });
  document.querySelectorAll('[data-nb-del]').forEach((x) => { x.onclick = async () => {
    if (!await confirmDialog('Delete this note?', 'Weekly sessions stay; only this note is removed.', 'Delete note')) return;
    const { error } = await sb.rpc('ca_notebook_delete', { p_id: Number(x.dataset.nbDel) });
    if (error) { toast('Could not delete: ' + error.message); return; }
    toast('Note deleted'); renderNotebook();
  }; });
  const add = $('#nb-add');
  if (add) add.onclick = () => dialog(`<form><h2>Add a note for ${esc(name || 'this channel')}</h2><p class="dlg-sub">Anything Claude should know before the next session: an idea, a result you noticed, a change of plan.</p>
    <label class="fld"><span>Title</span><input class="inp" name="title" maxlength="120" placeholder="Idea for January" required></label>
    <label class="fld"><span>Note</span><textarea class="inp" name="text" rows="6" required></textarea></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save note</button></footer></form>`, (dl) => {
    dl.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
      const { error } = await sb.rpc('ca_notebook_save', { body: { channel_id: NB.channel, kind: 'note', title: e.target.title.value.trim(), summary: e.target.text.value.trim() } });
      if (error) { dl.querySelector('.err').textContent = error.message; btn.disabled = false; return; }
      dl.close(); toast('Note saved'); renderNotebook();
    };
  });
}
