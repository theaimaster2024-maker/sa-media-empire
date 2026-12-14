'use strict';
/* Task board: who does what, on which day.
   Owner page (#/system): the whole team's week, meetings and notices. Only the owner adds or changes items.
   Home (managers): their own week and the owner's notices, drawn into #sys-home.
   Tables: sys_items, sys_done, sys_notices, sys_notice_reads (see supabase/sql/system-board.sql). */
const SYS={week:null,items:[],done:[],notices:[],reads:[],people:[],channels:[]};
const SYS_DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const SYS_UPLOAD_DAYS=[3,4,5,6]; // Wednesday to Saturday
const SYS_OFF_DAY=0;             // Sunday
const SYS_KIND={task:{t:'Task',i:'ti-checkbox'},meeting:{t:'Meeting',i:'ti-users'},upload:{t:'Upload',i:'ti-cloud-upload'}};

/* ── dates (all plain YYYY-MM-DD, Dhaka calendar) ── */
function sysAdd(iso,d){const t=new Date(iso+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+d);return t.toISOString().slice(0,10)}
function sysDow(iso){return new Date(iso+'T00:00:00Z').getUTCDay()}
function sysMonday(iso){return sysAdd(iso,-((sysDow(iso)+6)%7))}
function sysWeekDays(mon){return Array.from({length:7},(_,i)=>sysAdd(mon,i))}
function sysFmt(iso,o){return new Date(iso+'T00:00:00Z').toLocaleDateString('en-GB',Object.assign({timeZone:'UTC'},o))}
function sysRange(mon){const end=sysAdd(mon,6);return mon.slice(0,7)===end.slice(0,7)?`${Number(mon.slice(8))} – ${sysFmt(end,{day:'numeric',month:'long',year:'numeric'})}`:`${sysFmt(mon,{day:'numeric',month:'short'})} – ${sysFmt(end,{day:'numeric',month:'short',year:'numeric'})}`}
function sysTime(t){if(!t)return'';const [h,m]=t.split(':').map(Number);return `${h%12||12}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`}

/* ── data ── */
function sysWds(it){return it.weekdays?.length?it.weekdays:it.weekday!=null?[it.weekday]:[]}
function sysOn(it,iso){return it.on_date?it.on_date===iso:sysWds(it).includes(sysDow(iso))&&(!it.starts_from||iso>=it.starts_from)&&(!it.ends_on||iso<=it.ends_on)}
function sysEvery(it){const w=[...sysWds(it)].sort((a,b)=>((a+6)%7)-((b+6)%7));
  if(w.length===1)return 'Every '+SYS_DAYS[w[0]];
  if(w.length===6&&!w.includes(SYS_OFF_DAY))return 'Every day, Monday to Saturday';
  if(w.length===7)return 'Every day';
  return 'Every '+w.map(x=>SYS_DAYS[x].slice(0,3)).join(', ')}
/* Left to do: today's unticked tasks, and unticked tasks from earlier days of this week (late). */
function sysLeft(uid,today){const mon=sysMonday(today);let now=0,late=0;
  sysWeekDays(mon).filter(d=>d<=today).forEach(d=>sysDayItems(uid,d).forEach(it=>{if(it.kind==='meeting'||sysIsDone(it,uid,d))return;d===today?now++:late++}));
  return {now,late}}
function sysIsDone(it,uid,iso){return SYS.done.some(d=>d.item_id===it.id&&d.user_id===uid&&d.on_date===iso)}
function sysSort(a,b){return String(a.start_time||'99').localeCompare(String(b.start_time||'99'))||(a.kind==='meeting'?0:1)-(b.kind==='meeting'?0:1)||a.title.localeCompare(b.title)}
function sysDayItems(uid,iso){return SYS.items.filter(it=>it.people.includes(uid)&&sysOn(it,iso)).sort(sysSort)}
function sysName(id){const p=SYS.people.find(x=>x.id===id);return p?(p.name||'').split(' ')[0]:''}
function sysChName(id){return SYS.channels.find(c=>c.id===id)?.name||''}
function sysProgress(uid,days){let all=0,done=0;days.forEach(d=>sysDayItems(uid,d).forEach(it=>{if(it.kind==='meeting')return;all++;if(sysIsDone(it,uid,d))done++}));return {all,done}}
async function sysLoad(mon){
  const [it,dn,nt,rd,pp,ch]=await Promise.all([
    sb.from('sys_items').select('*'),
    sb.from('sys_done').select('item_id,user_id,on_date').gte('on_date',mon).lte('on_date',sysAdd(mon,6)),
    sb.from('sys_notices').select('*').order('pinned',{ascending:false}).order('created_at',{ascending:false}).limit(30),
    sb.from('sys_notice_reads').select('notice_id,user_id,read_at'),
    sb.from('profiles').select('id,name,role'),
    sb.from('upload_channels').select('id,name').order('position')
  ]);
  const bad=[it,dn,nt,rd].find(r=>r.error);if(bad)throw bad.error;
  SYS.items=it.data||[];SYS.done=dn.data||[];SYS.notices=nt.data||[];SYS.reads=rd.data||[];
  SYS.people=(pp.data||[]).sort((a,b)=>(a.role==='owner'?0:1)-(b.role==='owner'?0:1)||String(a.name).localeCompare(String(b.name)));
  SYS.channels=ch.data||[];
}
function sysRedraw(){if(document.getElementById('sys-board'))renderSystem();else if(document.getElementById('sys-home'))sysHome()}

/* ── one item on a day ── */
function sysChip(it,uid,iso,{tick=false}={}){
  const meeting=it.kind==='meeting',done=!meeting&&sysIsDone(it,uid,iso);
  const withWho=it.people.filter(x=>x!==uid).map(sysName).filter(Boolean);
  const extra=meeting&&withWho.length?'with '+withWho.join(', '):'',chn=sysChName(it.channel_id);
  const late=!meeting&&!done&&iso<todayISO();
  const mark=meeting?`<span class="sy-mark"><i class="ti ti-users"></i></span>`
    :tick?`<button class="sy-mark sy-tick" aria-pressed="${done}" aria-label="${done?'Mark as not done':'Mark as done'}: ${esc(it.title)}" onclick="sysToggle('${it.id}','${iso}',${done},this)"><i class="ti ${done?'ti-circle-check-filled':'ti-circle'}"></i></button>`
    :`<span class="sy-mark" title="${done?'Done':'Not done yet'}"><i class="ti ${done?'ti-circle-check-filled':it.kind==='upload'?'ti-cloud-upload':'ti-circle'}"></i></span>`;
  return `<div class="sy-chip ${it.kind}${done?' done':''}${late?' late':''}">${mark}<button class="sy-chip-b" onclick="sysOpen('${it.id}','${iso}')">${chn?`<em>${esc(chn)}</em>`:''}${it.start_time?`<b>${sysTime(it.start_time)}</b>`:''}<span>${esc(it.title)}</span>${extra?`<small>${esc(extra)}</small>`:''}${late?'<small class="sy-late">Not done</small>':''}</button></div>`;
}
async function sysToggle(id,iso,done,btn){
  if(btn)btn.disabled=true;
  const r=done?await sb.from('sys_done').delete().eq('item_id',id).eq('user_id',user.id).eq('on_date',iso)
              :await sb.from('sys_done').insert({item_id:id,user_id:user.id,on_date:iso});
  if(r.error){toast(r.error.message);if(btn)btn.disabled=false;return}
  sysRedraw();sysBadge();
}
function sysOpen(id,iso){
  if(isOwner()&&document.getElementById('sys-board'))return sysOpenItem(id);
  const it=SYS.items.find(x=>x.id===id);if(!it)return;
  const who=it.people.map(sysName).filter(Boolean).join(', ');
  const when=(it.on_date?sysFmt(it.on_date,{weekday:'long',day:'numeric',month:'long'}):sysEvery(it))+(it.start_time?', '+sysTime(it.start_time):'')+(it.duration_min?` (${it.duration_min} min)`:'');
  dialog(`<div class="dlg-body"><span class="pill${it.kind==='meeting'?'':it.kind==='upload'?' sun':' grey'}"><i class="ti ${SYS_KIND[it.kind].i}"></i>${SYS_KIND[it.kind].t}</span>
    <h2 style="margin-top:10px">${esc(it.title)}</h2><p class="dlg-sub">${esc(when)}</p>
    <div class="sy-detail">${who?`<div><small>Who</small><b>${esc(who)}</b></div>`:''}${it.channel_id&&sysChName(it.channel_id)?`<div><small>Channel</small><b>${esc(sysChName(it.channel_id))}</b></div>`:''}</div>
    ${it.note?`<p class="sy-note">${esc(it.note)}</p>`:''}
    <footer>${it.link&&/^https?:\/\//i.test(it.link)?`<a class="btn btn-primary" href="${esc(it.link)}" target="_blank" rel="noopener"><i class="ti ti-external-link"></i>Open link</a>`:''}<button class="btn btn-ghost" data-close>Close</button></footer></div>`);
}

/* ── owner page ── */
async function renderSystem(){
  const v=$('#view'),today=todayISO();SYS.week=SYS.week||sysMonday(today);
  const title=head('Task board','<i class="ti ti-lock"></i> Who does what, on which day, for which channel. Only you see this page.',
    `<button class="btn btn-ghost" onclick="sysOpenNotice()"><i class="ti ti-speakerphone"></i>Post a notice</button><button class="btn btn-ghost" onclick="sysOpenItem(null,{kind:'meeting'})"><i class="ti ti-users"></i>Add meeting</button><button class="btn btn-primary" onclick="sysOpenItem()"><i class="ti ti-plus"></i>Add task</button>`);
  if(!document.getElementById('sys-board'))v.innerHTML=title+'<div class="glass card empty" id="sys-board"><div class="spin" style="margin:auto"></div></div>';
  try{await sysLoad(SYS.week)}catch(e){v.innerHTML=title+errorBox(e.message);return}
  if(!location.hash.startsWith('#/system'))return;
  const days=sysWeekDays(SYS.week),thisWeek=SYS.week===sysMonday(today);

  const people=SYS.people.map(p=>{
    const wk=sysProgress(p.id,days),td=sysProgress(p.id,[today]);
    const nowT=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
    const next=thisWeek?sysDayItems(p.id,today).find(it=>it.kind==='meeting'&&it.start_time&&it.start_time.slice(0,5)>=nowT):null;
    return `<div class="glass sy-person"><span class="tm-av">${esc((p.name||'?')[0])}</span>
      <div class="sy-person-t"><b>${esc(p.name||'')}${p.id===user.id?' <span class="hint">(you)</span>':''}</b>
        <small>${thisWeek?(td.all?`Today: ${td.done} of ${td.all} done`:'Nothing to tick today'):`${wk.all} task${wk.all===1?'':'s'} this week`}${next?` · Next meeting ${sysTime(next.start_time)}`:''}</small></div>
      <div class="sy-bar-w" role="img" aria-label="${wk.done} of ${wk.all} tasks done this week"><span style="width:${wk.all?Math.round(wk.done/wk.all*100):0}%"></span></div>
      <em>${wk.done}/${wk.all} this week</em></div>`}).join('');

  const headRow='<div class="sy-corner"></div>'+days.map(d=>{const w=sysDow(d);
    return `<div class="sy-day${d===today?' today':''}${w===SYS_OFF_DAY?' off':''}"><b>${SYS_DAYS[w]}</b><span>${sysFmt(d,{day:'numeric',month:'short'})}</span>${w===SYS_OFF_DAY?'<em>Day off</em>':SYS_UPLOAD_DAYS.includes(w)?'<em class="up"><i class="ti ti-cloud-upload"></i>Upload day</em>':''}</div>`}).join('');
  const lanes=SYS.people.map(p=>`<div class="sy-who"><span class="tm-av">${esc((p.name||'?')[0])}</span><b>${esc((p.name||'').split(' ')[0])}</b></div>`+
    days.map(d=>{const w=sysDow(d),list=sysDayItems(p.id,d);
      return `<div class="sy-cell${d===today?' today':''}${w===SYS_OFF_DAY?' off':''}">${list.map(it=>sysChip(it,p.id,d,{tick:p.id===user.id})).join('')}
        <button class="sy-add" aria-label="Add something for ${esc((p.name||'').split(' ')[0])} on ${SYS_DAYS[w]}" onclick="sysOpenItem(null,{people:['${p.id}'],on_date:'${d}'})"><i class="ti ti-plus"></i></button></div>`}).join('')).join('');

  const managers=SYS.people.filter(p=>p.role!=='owner');
  const notices=SYS.notices.map(nt=>{
    const to=nt.to_ids.length?nt.to_ids.map(sysName).filter(Boolean):managers.map(p=>(p.name||'').split(' ')[0]);
    const toIds=nt.to_ids.length?nt.to_ids:managers.map(p=>p.id);
    const reads=toIds.map(id=>{const seen=SYS.reads.some(r=>r.notice_id===nt.id&&r.user_id===id);return `<span class="pill${seen?'':' grey'}"><i class="ti ${seen?'ti-check':'ti-clock'}"></i>${esc(sysName(id))}${seen?' read it':' has not read it'}</span>`}).join('');
    return `<div class="sy-nt${nt.pinned?' pinned':''}"><div class="sy-nt-body">${esc(nt.body)}</div>
      <div class="sy-nt-meta"><span class="hint">${nt.pinned?'<i class="ti ti-pin-filled"></i> Pinned · ':''}To ${esc(nt.to_ids.length?to.join(', '):'everyone')} · ${agoText(nt.created_at)}</span>${reads}
        <span class="sy-nt-btns"><button class="btn btn-ghost btn-sm" onclick="sysPin('${nt.id}',${!nt.pinned})">${nt.pinned?'Unpin':'Pin'}</button><button class="btn btn-ghost btn-sm" style="color:var(--rose)" onclick="sysDeleteNotice('${nt.id}')">Delete</button></span></div></div>`}).join('');

  v.innerHTML=title+`<div class="stack" id="sys-board">
    <div class="row r-3">${people}</div>
    <section class="glass sy-week">
      <div class="sy-nav"><h2>${sysRange(SYS.week)}</h2>
        <div class="legend sy-legend"><span class="meeting">Meeting</span><span class="upload">Upload</span><span class="task">Task</span></div>
        <button class="icon-btn" aria-label="Previous week" onclick="sysGo(-7)"><i class="ti ti-chevron-left"></i></button>
        <button class="btn btn-ghost btn-sm" onclick="sysGo(0)" ${thisWeek?'disabled':''}>This week</button>
        <button class="icon-btn" aria-label="Next week" onclick="sysGo(7)"><i class="ti ti-chevron-right"></i></button></div>
      <div class="sy-scroll"><div class="sy-grid">${headRow}${lanes}</div></div>
    </section>
    <section class="glass card"><div class="card-h"><h2>Notices to the team</h2><span class="sub">They see these at the top of their Home page.</span></div>
      ${notices||'<div class="empty"><i class="ti ti-speakerphone"></i><b>No notices yet</b>Post one when the team needs to know something.</div>'}</section>
  </div>`;
}
function sysGo(d){SYS.week=d?sysAdd(SYS.week,d):sysMonday(todayISO());renderSystem()}

function sysOpenItem(id,preset={}){
  const r=id?SYS.items.find(x=>x.id===id):null;if(id&&!r){toast('That item is no longer there');return}
  const v=Object.assign({kind:'task',people:[user.id],on_date:todayISO(),weekday:null},preset,r||{});
  const weekly=!v.on_date&&sysWds(v).length>0;
  const picked=weekly?sysWds(v):[sysDow(v.on_date||todayISO())];
  const wdOrder=[1,2,3,4,5,6,0];
  dialog(`<form><h2>${r?'Edit':'Add to the board'}</h2><p class="dlg-sub">${r?'Changes show for everyone it belongs to.':'A task, a meeting or an upload slot, for one day or for every week.'}</p>
    <div class="fld"><span>Type</span><div class="seg" id="sy-kind">${Object.entries(SYS_KIND).map(([k,x])=>`<button type="button" data-k="${k}" class="${v.kind===k?'on':''}"><i class="ti ${x.i}"></i> ${x.t}</button>`).join('')}</div></div>
    <label class="fld"><span>Title</span><input class="inp" name="title" maxlength="200" required value="${esc(v.title||'')}" placeholder="e.g. Approve this week’s topics"></label>
    <div class="fld"><span>Who</span><div class="sy-people">${SYS.people.map(p=>`<label class="sy-check"><input type="checkbox" name="people" value="${p.id}" ${v.people.includes(p.id)?'checked':''}>${esc((p.name||'').split(' ')[0])}</label>`).join('')}</div></div>
    <div class="grid2">
      <label class="fld"><span>How often</span><select class="inp" name="rep"><option value="once" ${weekly?'':'selected'}>One day only</option><option value="weekly" ${weekly?'selected':''}>Repeats every week</option></select></label>
      <label class="fld" id="sy-f-date"><span>Date</span><input class="inp" type="date" name="on_date" value="${esc(v.on_date||todayISO())}"></label>
      <div class="fld full" id="sy-f-wd"><span>On which days</span><div class="sy-people">${wdOrder.map(w=>`<label class="sy-check"><input type="checkbox" name="wd" value="${w}" ${picked.includes(w)?'checked':''}>${SYS_DAYS[w].slice(0,3)}</label>`).join('')}</div>
        <div class="sy-quick"><button type="button" class="btn btn-ghost btn-sm" data-days="1,2,3,4,5,6">Every day, Mon to Sat</button><button type="button" class="btn btn-ghost btn-sm" data-days="${SYS_UPLOAD_DAYS.join(',')}">Upload days, Wed to Sat</button></div></div>
      <label class="fld"><span>Time</span><input class="inp" type="time" name="start_time" value="${esc((v.start_time||'').slice(0,5))}"></label>
      <label class="fld"><span>Length (minutes)</span><input class="inp" type="number" name="duration_min" min="5" max="600" step="5" value="${esc(v.duration_min??'')}"></label>
      <label class="fld"><span>Channel</span><select class="inp" name="channel_id"><option value="">No channel</option>${SYS.channels.map(c=>`<option value="${c.id}" ${v.channel_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="fld full"><span>Link</span><input class="inp" type="url" name="link" maxlength="500" value="${esc(v.link||'')}" placeholder="Meeting or file link, if there is one"></label>
      <label class="fld full"><span>Note</span><textarea class="inp" name="note" rows="3" maxlength="2000">${esc(v.note||'')}</textarea></label>
    </div><p class="err" role="alert"></p>
    <footer>${r?'<button type="button" class="btn btn-ghost" style="margin-right:auto;color:var(--rose)" id="del">Delete</button>':''}<button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">${r?'Save changes':'Add to the board'}</button></footer></form>`,d=>{
    const f=d.querySelector('form'),err=d.querySelector('.err');let kind=v.kind;
    const sync=()=>{const wk=f.rep.value==='weekly';d.querySelector('#sy-f-date').hidden=wk;d.querySelector('#sy-f-wd').hidden=!wk};
    f.rep.onchange=sync;sync();
    d.querySelectorAll('.sy-quick button').forEach(b=>b.onclick=()=>{const set=b.dataset.days.split(',');f.querySelectorAll('[name=wd]').forEach(x=>x.checked=set.includes(x.value))});
    d.querySelector('#sy-kind').onclick=e=>{const b=e.target.closest('button');if(!b)return;kind=b.dataset.k;d.querySelectorAll('#sy-kind button').forEach(x=>x.classList.toggle('on',x===b))};
    d.querySelector('#del')?.addEventListener('click',async()=>{d.close();
      if(!await confirmDialog('Delete this item?',`“${esc(r.title)}” ${r.on_date?'goes away.':'goes away from every week, past and future.'} This can’t be undone.`,'Delete item'))return;
      const {error}=await sb.from('sys_items').delete().eq('id',r.id);if(error){toast(error.message);return}toast('Item deleted');renderSystem()});
    f.onsubmit=async e=>{e.preventDefault();err.textContent='';
      const people=[...f.querySelectorAll('[name=people]:checked')].map(x=>x.value),wk=f.rep.value==='weekly';
      const wds=[...f.querySelectorAll('[name=wd]:checked')].map(x=>Number(x.value));
      if(wk&&!wds.length){err.textContent='Pick at least one day of the week.';return}
      if(!people.length){err.textContent='Pick at least one person.';return}
      if(!wk&&!f.on_date.value){err.textContent='Pick a date.';return}
      if(kind==='meeting'&&!f.start_time.value){err.textContent='A meeting needs a time.';return}
      const row={kind,title:f.title.value.trim(),people,on_date:wk?null:f.on_date.value,weekday:null,weekdays:wk?wds:null,
        starts_from:wk?(r?.starts_from||(SYS.week&&SYS.week>sysMonday(todayISO())?SYS.week:sysMonday(todayISO()))):null,ends_on:wk?(r?.ends_on||null):null,
        start_time:f.start_time.value||null,duration_min:f.duration_min.value?Number(f.duration_min.value):null,
        channel_id:f.channel_id.value||null,link:f.link.value.trim()||null,note:f.note.value.trim()||null};
      const btn=f.querySelector('[type=submit]');btn.disabled=true;
      const res=r?await sb.from('sys_items').update(row).eq('id',r.id):await sb.from('sys_items').insert(row);
      if(res.error){err.textContent=res.error.message;btn.disabled=false;return}
      d.close();toast(r?'Changes saved':'Added to the board');renderSystem();sysBadge()};
  });
}

/* ── notices ── */
function sysOpenNotice(){
  const managers=SYS.people.filter(p=>p.role!=='owner');
  dialog(`<form><h2>Post a notice</h2><p class="dlg-sub">It shows at the top of their Home page until they press “Got it”.</p>
    <label class="fld"><span>What should they know?</span><textarea class="inp" name="body" rows="5" maxlength="2000" required></textarea></label>
    <div class="fld"><span>Who is it for?</span><div class="sy-people">${managers.map(p=>`<label class="sy-check"><input type="checkbox" name="to" value="${p.id}" checked>${esc((p.name||'').split(' ')[0])}</label>`).join('')}</div></div>
    <label class="sy-check" style="margin-bottom:14px"><input type="checkbox" name="pinned">Keep it pinned at the top</label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Post notice</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target,err=d.querySelector('.err');
      const to=[...f.querySelectorAll('[name=to]:checked')].map(x=>x.value);
      if(!to.length){err.textContent='Pick at least one person.';return}
      const btn=f.querySelector('[type=submit]');btn.disabled=true;
      const {error}=await sb.from('sys_notices').insert({body:f.body.value.trim(),to_ids:to.length===managers.length?[]:to,pinned:f.pinned.checked});
      if(error){err.textContent=error.message;btn.disabled=false;return}
      d.close();toast('Notice posted');renderSystem()};
  });
}
async function sysPin(id,on){const {error}=await sb.from('sys_notices').update({pinned:on}).eq('id',id);if(error){toast(error.message);return}renderSystem()}
async function sysDeleteNotice(id){
  if(!await confirmDialog('Delete this notice?','The team will no longer see it. This can’t be undone.','Delete notice'))return;
  const {error}=await sb.from('sys_notices').delete().eq('id',id);if(error){toast(error.message);return}toast('Notice deleted');renderSystem();
}
async function sysGotIt(id,btn){
  if(btn)btn.disabled=true;
  const {error}=await sb.from('sys_notice_reads').insert({notice_id:id,user_id:user.id});
  if(error&&error.code!=='23505'){toast(error.message);if(btn)btn.disabled=false;return}
  sysHome();sysBadge();
}

/* ── Home block: my week and notices ── */
async function sysHome(){
  const box=document.getElementById('sys-home');if(!box)return;
  const today=todayISO(),mon=sysMonday(today);
  try{await sysLoad(mon)}catch(e){console.error(e);box.innerHTML='';return}
  if(!document.getElementById('sys-home'))return;
  const days=sysWeekDays(mon),me=user.id,w=sysDow(today);
  const boss=sysName(SYS.people.find(p=>p.role==='owner')?.id)||'the owner';
  const mineNotices=SYS.notices.filter(nt=>isOwner()?false:(!nt.to_ids.length||nt.to_ids.includes(me)));
  const unread=mineNotices.filter(nt=>!SYS.reads.some(r=>r.notice_id===nt.id&&r.user_id===me));
  const shown=[...unread,...mineNotices.filter(nt=>nt.pinned&&!unread.includes(nt))];
  const noticeHtml=shown.map(nt=>{const isNew=unread.includes(nt);
    return `<div class="sy-nt${isNew?' new':''}"><div class="sy-nt-body">${esc(nt.body)}</div>
      <div class="sy-nt-meta"><span class="hint">${nt.pinned?'<i class="ti ti-pin-filled"></i> Pinned · ':''}From ${esc(boss)} · ${agoText(nt.created_at)}</span>
      ${isNew?`<span class="sy-nt-btns"><button class="btn btn-primary btn-sm" onclick="sysGotIt('${nt.id}',this)"><i class="ti ti-check"></i>Got it</button></span>`:''}</div></div>`}).join('');
  const todayList=sysDayItems(me,today);sysBadge();
  const hasAny=days.some(d=>sysDayItems(me,d).length);
  box.innerHTML=`${shown.length?`<section class="glass card sy-notices"><div class="card-h"><h2><i class="ti ti-speakerphone"></i> From ${esc(boss)}</h2>${unread.length?`<span class="pill sun">${unread.length} new</span>`:''}</div>${noticeHtml}</section>`:''}
    <section class="glass card sy-home">
      <div class="card-h"><h2>Your week</h2>${(()=>{const l=sysLeft(me,today);return l.now||l.late?`<span class="pill sun"><i class="ti ti-bell"></i>${l.now?`${l.now} to do today`:''}${l.now&&l.late?', ':''}${l.late?`${l.late} not done from earlier`:''}</span>`:todayList.some(it=>it.kind!=='meeting')?'<span class="pill"><i class="ti ti-check"></i>All done for today</span>':''})()}<span class="sub" style="margin-left:auto">${sysRange(mon)}</span></div>
      <div class="sy-today"><h3>Today, ${SYS_DAYS[w]}</h3>
        ${todayList.length?todayList.map(it=>sysChip(it,me,today,{tick:true})).join(''):`<p class="hint">${w===SYS_OFF_DAY?'Day off. Rest well.':hasAny?'Nothing on the board for today.':'Nothing on the board for you yet. ${esc(boss)} adds your tasks and meetings here.'}</p>`}</div>
      <div class="sy-scroll"><div class="sy-strip">${days.map(d=>{const dw=sysDow(d),list=sysDayItems(me,d);
        return `<div class="sy-col${d===today?' today':''}${dw===SYS_OFF_DAY?' off':''}"><div class="sy-col-h"><b>${SYS_DAYS[dw].slice(0,3)}</b><span>${Number(d.slice(8))}</span></div>
          ${list.map(it=>sysChip(it,me,d,{tick:d<=today})).join('')||`<p class="hint">${dw===SYS_OFF_DAY?'Day off':'—'}</p>`}</div>`}).join('')}</div></div>
    </section>`;
}

/* ── menu badge: what is left today (and unread notices for managers) ── */
async function sysBadge(){
  if(!user||!profile)return;
  const today=todayISO(),mon=sysMonday(today),me=user.id,owner=isOwner();
  const [it,dn,nt,rd]=await Promise.all([
    sb.from('sys_items').select('id,kind,people,on_date,weekday,weekdays,starts_from,ends_on').contains('people',[me]),
    sb.from('sys_done').select('item_id,on_date').eq('user_id',me).gte('on_date',mon).lte('on_date',today),
    owner?{data:[]}:sb.from('sys_notices').select('id,to_ids,created_at').order('created_at',{ascending:false}).limit(30),
    owner?{data:[]}:sb.from('sys_notice_reads').select('notice_id').eq('user_id',me)
  ]);
  if(it.error||dn.error)return;
  const done=new Set((dn.data||[]).map(d=>d.item_id+'|'+d.on_date));let left=0;
  sysWeekDays(mon).filter(d=>d<=today).forEach(d=>(it.data||[]).forEach(x=>{if(x.kind!=='meeting'&&sysOn(x,d)&&!done.has(x.id+'|'+d))left++}));
  const read=new Set((rd.data||[]).map(r=>r.notice_id));
  const unread=(nt.data||[]).filter(x=>(!x.to_ids.length||x.to_ids.includes(me))&&!read.has(x.id));
  const total=left+unread.length;
  const a=document.querySelector(`#nav a[data-pg="${owner?'system':'home'}"]`);
  if(a){let b=a.querySelector('.nav-badge');if(!total){b?.remove()}else{if(!b){b=document.createElement('span');b.className='nav-badge';a.append(b)}b.textContent=total;
    b.title=[left?`${left} task${left===1?'':'s'} left to tick`:'',unread.length?`${unread.length} new notice${unread.length===1?'':'s'}`:''].filter(Boolean).join(', ')}}
  if(!owner&&unread.length){const newest=new Date(unread[0].created_at).getTime(),seen=Number(localStorage.getItem('sa-sys-notice-seen')||0);
    if(newest>seen){localStorage.setItem('sa-sys-notice-seen',String(newest));toast(unread.length===1?'You have a new notice on Home':`You have ${unread.length} new notices on Home`)}}
}
