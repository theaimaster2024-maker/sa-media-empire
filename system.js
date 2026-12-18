'use strict';
/* Task board: who does what, on which day.
   Owner: #/system (the whole team's week) and #/system/<person id> (one person: their work, notices and chat).
   Managers: their own week and the owner's notices on Home (#sys-home). They can add tasks for themselves
   and turn a notice into a task.
   Tables: sys_items, sys_done, sys_notices, sys_notice_reads (see supabase/sql/system-board.sql). */
const SYS={week:null,items:[],done:[],moves:[],notices:[],reads:[],people:[],channels:[],members:[],personId:null};
const SYS_DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const SYS_UPLOAD_DAYS=[3,4,5,6]; // Wednesday to Saturday
const SYS_OFF_DAY=0;             // Sunday
const SYS_KIND={task:{t:'Task',i:'ti-checkbox'},meeting:{t:'Meeting',i:'ti-users'},upload:{t:'Upload',i:'ti-cloud-upload'}};
/* One badge in the menu for everything that waits for you: tasks, notices and chat messages. */
const NAVB={tasks:0,notices:0,chat:0};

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
function sysBaseOn(it,iso){return it.on_date?it.on_date===iso:sysWds(it).includes(sysDow(iso))&&(!it.starts_from||iso>=it.starts_from)&&(!it.ends_on||iso<=it.ends_on)}
/* One day's occurrence can be moved to another day (sys_moves) without changing the weekly pattern. */
function sysMovedTo(it,iso){return SYS.moves.find(m=>m.item_id===it.id&&m.to_date===iso)}
function sysOn(it,iso){return !!sysMovedTo(it,iso)||(sysBaseOn(it,iso)&&!SYS.moves.some(m=>m.item_id===it.id&&m.from_date===iso))}
function sysCanMove(it){return isOwner()||(it.kind!=='meeting'&&it.people.length===1&&it.people[0]===user.id)}
function sysNotify(text){try{if(window.Notification&&Notification.permission==='granted'&&document.hidden)new Notification('SA Media Empire',{body:text,icon:'apple-touch-icon.png'})}catch{}}
function sysEvery(it){const w=[...sysWds(it)].sort((a,b)=>((a+6)%7)-((b+6)%7));
  if(w.length===1)return 'Every '+SYS_DAYS[w[0]];
  if(w.length===6&&!w.includes(SYS_OFF_DAY))return 'Every day, Monday to Saturday';
  if(w.length===7)return 'Every day';
  return 'Every '+w.map(x=>SYS_DAYS[x].slice(0,3)).join(', ')}
/* Still running: a repeating item with no end date or one that has not passed, or a one-day item from today on. */
function sysRunning(it,today){return it.on_date?it.on_date>=today:!it.ends_on||it.ends_on>=today}
function sysIsDone(it,uid,iso){return SYS.done.some(d=>d.item_id===it.id&&d.user_id===uid&&d.on_date===iso)}
function sysSort(a,b){return String(a.start_time||'99').localeCompare(String(b.start_time||'99'))||(a.kind==='meeting'?0:1)-(b.kind==='meeting'?0:1)||a.title.localeCompare(b.title)}
function sysDayItems(uid,iso){return SYS.items.filter(it=>it.people.includes(uid)&&sysOn(it,iso)).sort(sysSort)}
function sysPerson(id){return SYS.people.find(x=>x.id===id)}
function sysName(id){const p=sysPerson(id);return p?(p.name||'').split(' ')[0]:''}
function sysChName(id){return SYS.channels.find(c=>c.id===id)?.name||''}
/* A channel's small round logo (its photo, or its first letter on its colour), and logo plus name. */
function sysChLogo(id){const c=SYS.channels.find(x=>x.id===id);if(!c)return '';
  return c.photo_url?`<img class="sy-chl" src="${esc(c.photo_url)}" alt="">`:`<span class="sy-chl" style="background:${esc(c.color||'#0E7C74')}">${esc((c.name||'?')[0])}</span>`}
function sysChTag(id){const n=sysChName(id);return n?`<span class="sy-ch">${sysChLogo(id)}<em>${esc(n)}</em></span>`:''}
function sysProgress(uid,days){let all=0,done=0;days.forEach(d=>sysDayItems(uid,d).forEach(it=>{if(it.kind==='meeting')return;all++;if(sysIsDone(it,uid,d))done++}));return {all,done}}
/* Left to do: today's unticked tasks, and unticked tasks from earlier days of this week (late). */
function sysLeft(uid,today){const mon=sysMonday(today);let now=0,late=0;
  sysWeekDays(mon).filter(d=>d<=today).forEach(d=>sysDayItems(uid,d).forEach(it=>{if(it.kind==='meeting'||sysIsDone(it,uid,d))return;d===today?now++:late++}));
  return {now,late}}
/* Photo or initial. Works for any object with name and photo_url. */
function sysAv(p,cls='tm-av'){return p?.photo_url?`<img class="${cls} ph" src="${esc(p.photo_url)}" alt="">`:`<span class="${cls}">${esc((p?.name||'?')[0])}</span>`}
/* A notice stays while the work it is about is running. Without linked work it stays until its end date, if it has one. */
function sysNoticeActive(nt,uid,today){
  if(nt.ends_on&&nt.ends_on<today)return false;
  if(!nt.item_ids?.length)return true;
  return nt.item_ids.some(id=>{const it=SYS.items.find(x=>x.id===id);return !!it&&(!uid||it.people.includes(uid))&&sysRunning(it,today)});
}
function sysRead(noticeId,uid){return SYS.reads.find(r=>r.notice_id===noticeId&&r.user_id===uid)}
async function sysLoad(mon){
  const [it,dn,nt,rd,pp,ch,mv]=await Promise.all([
    sb.from('sys_items').select('*'),
    sb.from('sys_done').select('item_id,user_id,on_date').gte('on_date',mon).lte('on_date',sysAdd(mon,6)),
    sb.from('sys_notices').select('*').order('pinned',{ascending:false}).order('created_at',{ascending:false}).limit(60),
    sb.from('sys_notice_reads').select('notice_id,user_id,read_at,hidden,task_id'),
    sb.from('profiles').select('id,name,role,photo_url').in('role',['owner','manager']),
    sb.from('upload_channels').select('id,name,color,photo_url').order('position'),
    sb.from('sys_moves').select('item_id,from_date,to_date,moved_by')
  ]);
  const bad=[it,dn,nt,rd].find(r=>r.error);if(bad)throw bad.error;
  SYS.items=it.data||[];SYS.done=dn.data||[];SYS.moves=mv.data||[];SYS.notices=nt.data||[];SYS.reads=rd.data||[];
  SYS.people=(pp.data||[]).sort((a,b)=>(a.role==='owner'?0:1)-(b.role==='owner'?0:1)||String(a.name).localeCompare(String(b.name)));
  SYS.channels=ch.data||[];
}
function sysRedraw(){
  if(document.getElementById('sys-person'))return renderPerson(SYS.personId);
  if(document.getElementById('sys-board'))return renderSystem();
  if(document.getElementById('sys-home'))return sysHome();
}

/* ── one item on a day ── */
/* An icon for an item: by kind, and for tasks by what the title is about. */
const SYS_ICONS=[[/পোল|poll/i,'ti-chart-bar'],[/কমিউনিটি|community|পোস্ট|post/i,'ti-message-circle'],[/থাম্বনেইল|thumbnail|টাইটেল|title|অনুমোদন|approv/i,'ti-rosette-discount-check'],
  [/রিপোর্ট|report/i,'ti-report-analytics'],[/বিশ্লেষণ|analy|হিট|ফ্লপ/i,'ti-chart-line'],[/টপিক|topic|আইডিয়া|idea|প্রস্তাব|propos/i,'ti-bulb'],[/সিস্টেম|system/i,'ti-settings-automation'],[/ভিডিও|video/i,'ti-movie']];
function sysIcon(it){
  if(it.kind==='meeting')return it.people.length>2?'ti-users-group':'ti-users';
  if(it.kind==='upload')return 'ti-cloud-upload';
  return (SYS_ICONS.find(([re])=>re.test(it.title||''))||[,'ti-checkbox'])[1];
}
function sysChip(it,uid,iso,{tick=false}={}){
  const meeting=it.kind==='meeting',done=sysIsDone(it,uid,iso);
  const others=meeting?it.people.filter(x=>x!==uid).map(sysPerson).filter(Boolean):[],chn=sysChName(it.channel_id);
  const late=!meeting&&!done&&iso<todayISO(),mv=sysMovedTo(it,iso),first=p=>esc((p.name||'').split(' ')[0]);
  const self=it.created_by&&sysPerson(it.created_by)?.role==='manager'&&isOwner()?`added by ${sysName(it.created_by)}`:'';
  const mark=meeting&&!tick?(done?'<span class="sy-mark" title="Done"><i class="ti ti-circle-check-filled"></i></span>':'')
    :tick?`<button class="sy-mark sy-tick" aria-pressed="${done}" aria-label="${done?'Mark as not done':'Mark as done'}: ${esc(it.title)}" onclick="sysToggle('${it.id}','${iso}',${done},this)"><i class="ti ${done?'ti-circle-check-filled':'ti-circle'}"></i></button>`
    :`<span class="sy-mark" title="${done?'Done':'Not done yet'}"><i class="ti ${done?'ti-circle-check-filled':'ti-circle'}"></i></span>`;
  const meta=`${it.start_time?`<b>${sysTime(it.start_time)}</b>`:''}${sysChTag(it.channel_id)}`||`<span>${SYS_KIND[it.kind]?.t||'Task'}</span>`;
  const mvTxt=mv?`moved from ${sysFmt(mv.from_date,{weekday:'short',day:'numeric',month:'short'})}`:'';
  const tip=[it.title,it.start_time?sysTime(it.start_time):'',chn,others.length?'with '+others.map(p=>(p.name||'').split(' ')[0]).join(', '):'',mvTxt,late?'Not done':done?'Done':''].filter(Boolean).join(', ');
  const more=[others.length?`<small>with ${others.map(first).join(', ')}</small>`:'',self?`<small>${esc(self)}</small>`:'',mvTxt?`<small><i class="ti ti-arrows-exchange"></i> ${mvTxt}</small>`:'',late?'<small class="sy-late">Not done</small>':''].join('');
  return `<div class="sy-chip ${it.kind}${done?' done':''}${late?' late':''}"${sysCanMove(it)?` draggable="true" data-id="${it.id}" data-iso="${iso}" data-uid="${uid}"`:''}>${mark}<button class="sy-chip-b" title="${esc(tip)}" onclick="sysOpen('${it.id}','${iso}','${uid}')"><span class="sy-top"><span class="sy-ic"><i class="ti ${done?'ti-check':late?'ti-alert-circle':sysIcon(it)}"></i></span><span class="sy-meta">${meta}</span>${mv?'<i class="ti ti-arrows-exchange sy-flag"></i>':''}${others.length?`<span class="sy-avs">${others.slice(0,2).map(p=>sysAv(p,'sy-av')).join('')}</span>`:''}</span><span class="sy-t">${esc(it.title)}</span>${more?`<span class="sy-more">${more}</span>`:''}</button></div>`;
}
/* Day header pieces shared by the week grid and the week strip. */
function sysDayHead(d){return `<span class="sy-dw">${SYS_DAYS[sysDow(d)].slice(0,3)}</span><b class="sy-dn">${Number(d.slice(8))}</b>`}
function sysDots(pr){if(!pr.all)return '';const lab=`${pr.done} of ${pr.all} done`;
  return pr.all<=6?`<span class="sy-dots" role="img" aria-label="${lab}">${'<i class="on"></i>'.repeat(pr.done)}${'<i></i>'.repeat(pr.all-pr.done)}</span>`:`<span class="sy-dots txt" aria-label="${lab}">${pr.done}/${pr.all}</span>`}
/* The day off gets a slim column when nobody has anything on it. */
function sysOffSlim(days,ids){const last=days[days.length-1];return sysDow(last)===SYS_OFF_DAY&&!ids.some(id=>sysDayItems(id,last).length)}
function sysStrip(uid,days,today,tick){
  const slim=sysOffSlim(days,[uid]);
  return `<div class="sy-scroll"><div class="sy-strip${slim?' off-slim':''}">${days.map(d=>{const off=sysDow(d)===SYS_OFF_DAY,list=sysDayItems(uid,d);
    return `<div class="sy-col${d===today?' today':''}${off?' off':''}" data-iso="${d}" data-uid="${uid}"${d===today?' aria-current="date"':''}><div class="sy-col-h">${sysDayHead(d)}${sysDots(sysProgress(uid,[d]))}</div>
      ${list.map(it=>sysChip(it,uid,d,{tick:tick&&d<=today})).join('')||(off?'<p class="sy-offnote">Day off</p>':'<p class="sy-none" aria-label="Nothing on this day"></p>')}</div>`}).join('')}</div></div><p class="hint sy-draghint under"><i class="ti ti-hand-move"></i>Drag a card to another day to move it for this week only${isOwner()?'':'. Meetings and shared work stay where they are.'}</p>`;
}
/* Keep the sideways scroll position across a redraw; on first draw bring today into view. */
function sysScrollGet(root){return root?[...root.querySelectorAll('.sy-scroll')].map(x=>x.scrollLeft):null}
function sysScrollFix(root,prev){if(!root)return;root.querySelectorAll('.sy-scroll').forEach((x,i)=>{
  if(prev&&prev[i]!=null){x.scrollLeft=prev[i];return}
  const t=x.querySelector('.today');if(t&&x.scrollWidth>x.clientWidth+4)x.scrollLeft=Math.max(0,t.offsetLeft-(x.querySelector('.sy-corner')?.offsetWidth||0)-10)})}
async function sysToggle(id,iso,done,btn){
  if(btn)btn.disabled=true;
  const r=done?await sb.from('sys_done').delete().eq('item_id',id).eq('user_id',user.id).eq('on_date',iso)
              :await sb.from('sys_done').insert({item_id:id,user_id:user.id,on_date:iso});
  if(r.error){toast(r.error.message);if(btn)btn.disabled=false;return}
  sysRedraw();sysBadge();
}
/* Who may change an item: the owner on the board or a person page; a manager only for tasks they added themselves. */
function sysCanEdit(it){return isOwner()?!!(document.getElementById('sys-board')||document.getElementById('sys-person')):it.created_by===user.id&&it.people.length===1&&it.people[0]===user.id}
/* Pressing an item shows its details first; changing it is one step further, for whoever may. */
function sysOpen(id,iso,uid){
  const it=SYS.items.find(x=>x.id===id);if(!it)return;
  const meeting=it.kind==='meeting',today=todayISO(),mv=iso?sysMovedTo(it,iso):null;
  const who=it.people.map(sysPerson).filter(Boolean),chn=sysChName(it.channel_id),by=it.created_by&&it.created_by!==it.people[0]?sysPerson(it.created_by):null;
  const done=uid&&iso?sysIsDone(it,uid,iso):false,late=!meeting&&uid&&iso&&!done&&iso<today;
  const canTick=iso&&uid===user.id&&it.people.includes(user.id)&&iso<=today;
  const dur=it.duration_min?(it.duration_min%60?`${it.duration_min} min`:`${it.duration_min/60} h`):'';
  const day=iso||it.on_date,row=(icon,label,val)=>val?`<div class="sd-row"><i class="ti ${icon}"></i><small>${label}</small><div>${val}</div></div>`:'';
  dialog(`<div class="dlg-body sy-dlg ${it.kind}${late?' late':''}">
    <div class="sd-head"><span class="sy-ic"><i class="ti ${sysIcon(it)}"></i></span><div><small>${SYS_KIND[it.kind].t}${chn?` for ${sysChTag(it.channel_id)}`:''}</small><h2>${esc(it.title)}</h2></div></div>
    <div class="sd-rows">
      ${row('ti-calendar-event','Day',day?`<b>${sysFmt(day,{weekday:'long',day:'numeric',month:'long'})}</b>${mv?`<span class="hint"> moved from ${sysFmt(mv.from_date,{weekday:'long',day:'numeric',month:'long'})}</span>`:''}`:'')}
      ${row('ti-clock','Time',it.start_time?`<b>${sysTime(it.start_time)}</b>${dur?`<span class="hint"> for ${dur}</span>`:''}`:'')}
      ${row('ti-repeat','Repeats',it.on_date?'':`<b>${esc(sysEvery(it))}</b>${it.ends_on?`<span class="hint"> until ${sysFmt(it.ends_on,{day:'numeric',month:'long'})}</span>`:''}`)}
      ${row('ti-users','Who',who.map(p=>`<span class="sd-who">${sysAv(p,'sy-av')}${esc((p.name||'').split(' ')[0])}</span>`).join(''))}
      ${row('ti-user-check','Added by',by?esc(by.name||''):'')}
      ${row('ti-circle-check','Status',!uid||!iso||(meeting&&!done)?'':`<span class="pill${done?'':late?' rose':' grey'}">${done?'Done':late?'Not done':'Not done yet'}</span>`)}
    </div>
    ${it.note?`<p class="sy-note">${esc(it.note)}</p>`:''}
    ${sysMoveBlock(it,iso)}
    <footer>${canTick?`<button class="btn ${done?'btn-ghost':'btn-primary'}" id="sd-tick" style="margin-right:auto"><i class="ti ${done?'ti-arrow-back-up':'ti-check'}"></i>${done?'Mark as not done':'Mark as done'}</button>`:''}
      ${it.link&&/^https?:\/\//i.test(it.link)?`<a class="btn btn-ghost" href="${esc(it.link)}" target="_blank" rel="noopener"><i class="ti ti-external-link"></i>Open link</a>`:''}
      ${sysCanEdit(it)?'<button class="btn btn-ghost" id="sd-edit"><i class="ti ti-pencil"></i>Edit</button>':''}<button class="btn btn-ghost" data-close autofocus>Close</button></footer></div>`,d=>{
    sysMoveBind(d,it,iso);
    const ed=d.querySelector('#sd-edit');if(ed)ed.onclick=()=>{d.close();sysOpenItem(id,{},iso)};
    const tk=d.querySelector('#sd-tick');if(tk)tk.onclick=async()=>{tk.disabled=true;await sysToggle(id,iso,done);d.close()};
  });
}

/* ── move just one day ── */
function sysMoveBlock(it,iso){
  if(!iso||!sysCanMove(it)||!sysOn(it,iso))return '';
  const mv=sysMovedTo(it,iso),day=sysFmt(iso,{weekday:'long',day:'numeric',month:'long'});
  return `<div class="sy-move"><b><i class="ti ti-arrows-exchange"></i> Only ${day}</b>
    <p>${mv?`This one was moved here from ${sysFmt(mv.from_date,{weekday:'long',day:'numeric',month:'long'})}.`:it.on_date?'Do it on another day instead.':'Do this one on another day. Every other week stays as it is.'}</p>
    <div class="sy-move-row"><input class="inp" type="date" id="sy-mv-date" min="${todayISO()}" aria-label="New day"><button type="button" class="btn btn-ghost btn-sm" id="sy-mv"><i class="ti ti-calendar-share"></i>Move just this one</button>${mv?'<button type="button" class="btn btn-ghost btn-sm" id="sy-mv-back">Put it back</button>':''}</div>
    <p class="err" id="sy-mv-err" role="alert"></p></div>`;
}
/* Move one day's occurrence. Returns {error} or {msg}. Dropping it back on its usual day removes the move. */
async function sysDoMove(it,iso,to){
  const mv=sysMovedTo(it,iso),origin=mv?mv.from_date:iso;
  if(!sysCanMove(it))return {error:it.kind==='meeting'?'Only the owner can move a meeting.':'Only the owner can move shared work.'};
  if(!to)return {error:'Pick the new day.'};
  if(to===iso)return {error:'That is the same day.'};
  if(to<todayISO())return {error:'Pick today or a later day.'};
  if(to!==origin&&sysOn(it,to))return {error:'It already falls on that day.'};
  const res=to===origin?await sb.from('sys_moves').delete().eq('item_id',it.id).eq('from_date',origin)
    :await sb.from('sys_moves').upsert({item_id:it.id,from_date:origin,to_date:to,moved_by:user.id},{onConflict:'item_id,from_date'});
  if(res.error)return {error:res.error.message};
  return {msg:to===origin?'Back on its usual day':`Moved to ${sysFmt(to,{weekday:'long',day:'numeric',month:'long'})}${it.on_date?'':', this week only'}`};
}
function sysMoveBind(d,it,iso){
  const go=d.querySelector('#sy-mv');if(!go)return;
  const err=d.querySelector('#sy-mv-err'),mv=sysMovedTo(it,iso),origin=mv?mv.from_date:iso;
  const finish=msg=>{d.close();toast(msg);sysRedraw();sysBadge()};
  go.onclick=async()=>{err.textContent='';go.disabled=true;
    const r=await sysDoMove(it,iso,d.querySelector('#sy-mv-date').value);
    if(r.error){err.textContent=r.error;go.disabled=false;return}
    finish(r.msg)};
  const back=d.querySelector('#sy-mv-back');
  if(back)back.onclick=async()=>{back.disabled=true;const {error}=await sb.from('sys_moves').delete().eq('item_id',it.id).eq('from_date',origin);
    if(error){err.textContent=error.message;back.disabled=false;return}finish('Back on its usual day')};
}

/* ── drag a card to another day: moves just that day's one ── */
let SYS_DRAG=null;
function sysDragEnd(){SYS_DRAG=null;document.querySelectorAll('.sy-drop,.sy-chip.dragging').forEach(x=>x.classList.remove('sy-drop','dragging'));document.body.classList.remove('sy-dragging')}
function sysDropEl(e){
  if(!SYS_DRAG||!e.target.closest)return null;const t=e.target.closest('.sy-cell,.sy-col');
  return t&&t.dataset.uid===SYS_DRAG.uid&&t.dataset.iso&&t.dataset.iso!==SYS_DRAG.iso&&t.dataset.iso>=todayISO()?t:null;
}
document.addEventListener('dragstart',e=>{const c=e.target.closest?.('.sy-chip[draggable="true"]');if(!c)return;
  SYS_DRAG={id:c.dataset.id,iso:c.dataset.iso,uid:c.dataset.uid};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',c.dataset.id);
  setTimeout(()=>{c.classList.add('dragging');document.body.classList.add('sy-dragging')},0)});
document.addEventListener('dragover',e=>{if(!SYS_DRAG)return;const t=sysDropEl(e);
  document.querySelectorAll('.sy-drop').forEach(x=>{if(x!==t)x.classList.remove('sy-drop')});
  if(!t)return;e.preventDefault();e.dataTransfer.dropEffect='move';t.classList.add('sy-drop')});
document.addEventListener('drop',async e=>{if(!SYS_DRAG)return;const t=sysDropEl(e),d=SYS_DRAG;sysDragEnd();if(!t)return;e.preventDefault();
  const it=SYS.items.find(x=>x.id===d.id);if(!it)return;
  const r=await sysDoMove(it,d.iso,t.dataset.iso);toast(r.error||r.msg);if(!r.error){sysRedraw();sysBadge()}});
document.addEventListener('dragend',sysDragEnd);

/* ── the day's brief: shown once a day, the first time the app is opened ── */
async function sysBrief(force){
  if(!user||!profile||!['owner','manager'].includes(profile.role))return;
  const today=todayISO(),key='sa-brief-'+user.id,me=user.id,w=sysDow(today);
  if(!force&&(localStorage.getItem(key)===today||document.querySelector('dialog[open]')))return;
  try{await sysLoad(sysMonday(today))}catch{return}
  if(SYS.week&&SYS.week!==sysMonday(today))sysRedraw();
  const list=sysDayItems(me,today),tasks=list.filter(it=>it.kind!=='meeting'),meets=list.filter(it=>it.kind==='meeting');
  const lateDays=sysWeekDays(sysMonday(today)).filter(d=>d<today);
  const late=lateDays.flatMap(d=>sysDayItems(me,d).filter(it=>it.kind!=='meeting'&&!sysIsDone(it,me,d)).map(it=>({it,d})));
  const team=isOwner()?SYS.people.filter(p=>p.id!==me).map(p=>({p,td:sysProgress(p.id,[today]),left:sysLeft(p.id,today)})):[];
  localStorage.setItem(key,today);
  if(!force&&!list.length&&!late.length&&!team.some(t=>t.td.all||t.left.late))return;
  const row=(it,d)=>`<div class="sb-row ${it.kind}"><span class="sy-mark"><i class="ti ${it.kind==='meeting'?'ti-users':it.kind==='upload'?'ti-cloud-upload':sysIsDone(it,me,d||today)?'ti-circle-check-filled':'ti-circle'}"></i></span>
    <span>${it.start_time?`<b>${sysTime(it.start_time)}</b> `:''}${sysChTag(it.channel_id)} ${esc(it.title)}${d?` <small>${sysFmt(d,{weekday:'long'})}</small>`:''}</span></div>`;
  const line=[tasks.length?`${tasks.length} task${tasks.length===1?'':'s'}`:'',meets.length?`${meets.length} meeting${meets.length===1?'':'s'}`:''].filter(Boolean).join(' and ');
  const canAsk=window.Notification&&Notification.permission==='default';
  dialog(`<div class="dlg-body sy-brief"><p class="hm-date">${sysFmt(today,{weekday:'long',day:'numeric',month:'long'})}</p>
    <h2>Your day, ${esc((profile.name||'').split(' ')[0])}</h2>
    <p class="dlg-sub">${w===SYS_OFF_DAY&&!list.length?'Day off today.':line?line+' today.':'Nothing on the board for today.'}${late.length?` ${late.length} task${late.length===1?' is':'s are'} not done from earlier this week.`:''}</p>
    ${list.length?`<div class="sb-list">${list.map(it=>row(it)).join('')}</div>`:''}
    ${late.length?`<h3>Not done from earlier</h3><div class="sb-list late">${late.map(x=>row(x.it,x.d)).join('')}</div>`:''}
    ${team.length?`<h3>The team today</h3><div class="sb-list">${team.map(t=>`<a class="sb-row" href="#/system/${t.p.id}" data-close>${sysAv(t.p)}<span><b>${esc((t.p.name||'').split(' ')[0])}</b> ${t.td.all?`${t.td.done} of ${t.td.all} done today`:'nothing to tick today'}${t.left.late?` <small class="sy-late">${t.left.late} not done from earlier</small>`:''}</span></a>`).join('')}</div>`:''}
    <footer>${canAsk?'<button class="btn btn-ghost" id="sb-notif" style="margin-right:auto"><i class="ti ti-bell"></i>Remind me on this computer</button>':''}<button class="btn btn-ghost" data-close>OK</button><a class="btn btn-primary" href="${isOwner()?'#/system/'+me:'#/home'}" data-close><i class="ti ti-calendar-week"></i>Open my day</a></footer></div>`,d=>{
    const nb=d.querySelector('#sb-notif');
    if(nb)nb.onclick=async()=>{const p=await Notification.requestPermission();nb.remove();toast(p==='granted'?'Reminders are on for this computer':'Reminders stay off. You can allow them in the browser later.')};
  });
}

/* ── owner: the whole team's week ── */
async function renderSystem(){
  const v=$('#view'),today=todayISO();SYS.week=SYS.week||sysMonday(today);
  const title=head('Task board','<i class="ti ti-lock"></i> Who does what, on which day, for which channel. Only you see this page.',
    `<a class="btn btn-ghost" href="#/chat"><i class="ti ti-messages"></i>Team chat<span class="nav-badge" data-ct-un="team" hidden></span></a><button class="btn btn-ghost" onclick="sysOpenNotice()"><i class="ti ti-speakerphone"></i>Post a notice</button><button class="btn btn-ghost" onclick="sysOpenItem(null,{kind:'meeting'})"><i class="ti ti-users"></i>Add meeting</button><button class="btn btn-primary" onclick="sysOpenItem()"><i class="ti ti-plus"></i>Add task</button>`);
  if(!document.getElementById('sys-board'))v.innerHTML=title+'<div class="glass card empty" id="sys-board"><div class="spin" style="margin:auto"></div></div>';
  try{await sysLoad(SYS.week)}catch(e){v.innerHTML=title+errorBox(e.message);return}
  if(location.hash.replace(/^#\/?/,'')!=='system')return;
  const days=sysWeekDays(SYS.week),thisWeek=SYS.week===sysMonday(today);

  const people=SYS.people.map(p=>{
    const wk=sysProgress(p.id,days),td=sysProgress(p.id,[today]);
    const nowT=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
    const next=thisWeek?sysDayItems(p.id,today).find(it=>it.kind==='meeting'&&it.start_time&&it.start_time.slice(0,5)>=nowT):null;
    return `<a class="glass sy-person" href="#/system/${p.id}" aria-label="Open ${esc(p.name||'')}">${sysAv(p)}
      <div class="sy-person-t"><b>${esc(p.name||'')}${p.id===user.id?' <span class="hint">(you)</span>':''}</b>
        <small>${thisWeek?(td.all?`Today: ${td.done} of ${td.all} done`:'Nothing to tick today'):`${wk.all} task${wk.all===1?'':'s'} this week`}${next?` · Next meeting ${sysTime(next.start_time)}`:''}</small></div>
      <span class="sy-person-go">${p.id===user.id?'':`<span class="nav-badge" data-ct-un="${p.id}" hidden></span>`}<i class="ti ti-chevron-right"></i></span>
      <div class="sy-bar-w" role="img" aria-label="${wk.done} of ${wk.all} tasks done this week"><span style="width:${wk.all?Math.round(wk.done/wk.all*100):0}%"></span></div>
      <em>${wk.done}/${wk.all} this week</em></a>`}).join('');

  const slim=sysOffSlim(days,SYS.people.map(p=>p.id));
  const headRow='<div class="sy-corner"></div>'+days.map(d=>{const w=sysDow(d);
    return `<div class="sy-day${d===today?' today':''}${w===SYS_OFF_DAY?' off':''}"${d===today?' aria-current="date"':''}>${sysDayHead(d)}${w===SYS_OFF_DAY?'<em>Day off</em>':SYS_UPLOAD_DAYS.includes(w)?'<em class="up"><i class="ti ti-cloud-upload"></i>Upload</em>':''}</div>`}).join('');
  const lanes=SYS.people.map(p=>{const wk=sysProgress(p.id,days),first=esc((p.name||'').split(' ')[0]);
    return `<a class="sy-who${p.id===user.id?' mine':''}" href="#/system/${p.id}"><span class="sy-who-ring" style="--p:${wk.all?Math.round(wk.done/wk.all*100):0}">${sysAv(p)}</span><b>${first}</b><small>${wk.all?`${wk.done} of ${wk.all} done`:'No tasks'}</small></a>`+
    days.map(d=>{const w=sysDow(d),list=sysDayItems(p.id,d);
      return `<div class="sy-cell${p.id===user.id?' mine':''}${d===today?' today':''}${w===SYS_OFF_DAY?' off':''}" data-iso="${d}" data-uid="${p.id}">${list.map(it=>sysChip(it,p.id,d,{tick:p.id===user.id})).join('')}
        <button class="sy-add" aria-label="Add something for ${first} on ${SYS_DAYS[w]}" onclick="sysOpenItem(null,{people:['${p.id}'],on_date:'${d}'})"><i class="ti ti-plus"></i></button></div>`}).join('')}).join('');
  const keep=document.querySelector('#sys-board .sy-grid')?sysScrollGet(v):null;

  v.innerHTML=title+`<div class="stack" id="sys-board">
    <div class="row r-3">${people}</div>
    <section class="glass sy-week">
      <div class="sy-nav"><h2>${sysRange(SYS.week)}</h2>
        <span class="hint sy-draghint"><i class="ti ti-hand-move"></i>Drag a card to another day to move it for this week only</span>
        <div class="legend sy-legend"><span class="meeting">Meeting</span><span class="upload">Upload</span><span class="task">Task</span></div>
        <button class="icon-btn" aria-label="Previous week" onclick="sysGo(-7)"><i class="ti ti-chevron-left"></i></button>
        <button class="btn btn-ghost btn-sm" onclick="sysGo(0)" ${thisWeek?'disabled':''}>This week</button>
        <button class="icon-btn" aria-label="Next week" onclick="sysGo(7)"><i class="ti ti-chevron-right"></i></button></div>
      <div class="sy-scroll"><div class="sy-grid${slim?' off-slim':''}">${headRow}${lanes}</div></div>
    </section>
    <section class="glass card"><div class="card-h"><h2>Notices to the team</h2><span class="sub">Each person sees only their own, at the top of their Home page.</span></div>
      ${sysNoticeRows(SYS.notices)||'<div class="empty"><i class="ti ti-speakerphone"></i><b>No notices yet</b>Post one when someone needs to know something.</div>'}</section>
  </div>`;
  sysScrollFix(v,keep);
  if(window.ctBadge)ctBadge();
}
function sysGo(d){SYS.week=d?sysAdd(SYS.week,d):sysMonday(todayISO());renderSystem()}
/* Owner's view of notices, with what each reader did with it. */
function sysNoticeRows(list){
  const today=todayISO(),managers=SYS.people.filter(p=>p.role!=='owner');
  return list.map(nt=>{
    const toIds=nt.to_ids.length?nt.to_ids:managers.map(p=>p.id);
    const live=toIds.some(id=>sysNoticeActive(nt,id,today));
    const reads=toIds.map(id=>{const r=sysRead(nt.id,id);
      const [cls,ic,txt]=r?.task_id?['','ti-checkbox','made it a task']:r?.hidden?[' grey','ti-eye-off','removed it']:r?['','ti-check','read it']:[' grey','ti-clock','has not read it'];
      return `<span class="pill${cls}"><i class="ti ${ic}"></i>${esc(sysName(id))} ${txt}</span>`}).join('');
    return `<div class="sy-nt${nt.pinned?' pinned':''}${live?'':' ended'}"><div class="sy-nt-body">${esc(nt.body)}</div>
      <div class="sy-nt-meta"><span class="hint">${nt.pinned?'<i class="ti ti-pin-filled"></i> Pinned · ':''}To ${esc(nt.to_ids.length?nt.to_ids.map(sysName).filter(Boolean).join(', '):'everyone')} · ${agoText(nt.created_at)}${live?(nt.item_ids?.length?' · stays while the task runs':nt.ends_on?` · until ${sysFmt(nt.ends_on,{day:'numeric',month:'short'})}`:''):' · ended, no longer shown'}</span>${reads}
        <span class="sy-nt-btns"><button class="btn btn-ghost btn-sm" onclick="sysPin('${nt.id}',${!nt.pinned})">${nt.pinned?'Unpin':'Pin'}</button><button class="btn btn-ghost btn-sm" style="color:var(--rose)" onclick="sysDeleteNotice('${nt.id}')">Delete</button></span></div></div>`}).join('');
}

/* ── owner: one person ── */
async function renderPerson(id){
  const v=$('#view'),today=todayISO(),mon=sysMonday(today);SYS.personId=id;
  const fresh=document.getElementById('sys-person')?.dataset.id!==id;
  if(fresh)v.innerHTML='<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  let mem;
  try{[,mem]=await Promise.all([sysLoad(mon),sb.from('upload_channel_members').select('channel_id,user_id').eq('user_id',id)])}catch(e){v.innerHTML=errorBox(e.message);return}
  if(location.hash.replace(/^#\/?/,'')!=='system/'+id)return;
  const p=sysPerson(id);
  if(!p){v.innerHTML=head('Task board','')+`<div class="glass card empty"><i class="ti ti-user-off"></i><b>This person is not on the team</b><a href="#/system">Back to the Task board</a></div>`;return}
  SYS.members=(mem.data||[]).map(m=>m.channel_id);
  const me=id===user.id,first=esc((p.name||'').split(' ')[0]);
  if(fresh){
    v.innerHTML=`<div id="sys-person" data-id="${id}"><div id="sp-main"></div>
      <section class="glass ct-thread sp-chat" id="ct-thread" aria-label="${me?'Team chat':'Chat with '+first}"></section></div>`;
    if(window.ctEmbed)ctEmbed(me?'team':id);
  }
  const days=sysWeekDays(mon),wk=sysProgress(id,days),left=sysLeft(id,today);
  const mine=SYS.items.filter(it=>it.people.includes(id));
  const running=mine.filter(it=>sysRunning(it,today));
  const tasks=running.filter(it=>it.kind!=='meeting'),meets=running.filter(it=>it.kind==='meeting');
  const chans=me?[]:SYS.channels.filter(c=>SYS.members.includes(c.id));
  const row=it=>`<button class="sp-row" onclick="sysOpenItem('${it.id}')"><span class="sy-ic ${it.kind}"><i class="ti ${sysIcon(it)}"></i></span>
      <span class="sp-row-t"><b>${sysChTag(it.channel_id)} ${esc(it.title)}</b>
      <small>${esc(it.on_date?sysFmt(it.on_date,{weekday:'long',day:'numeric',month:'long'}):sysEvery(it))}${it.start_time?', '+sysTime(it.start_time):''}${it.on_date?'':it.starts_from&&it.starts_from>today?` · starts ${sysFmt(it.starts_from,{day:'numeric',month:'short'})}`:''}${it.ends_on&&!it.on_date?` · until ${sysFmt(it.ends_on,{day:'numeric',month:'short'})}`:''}${it.kind==='meeting'?` · with ${esc(it.people.filter(x=>x!==id).map(sysName).filter(Boolean).join(', ')||'nobody else')}`:''}${it.created_by===id&&!me?` · added by ${first}`:''}</small></span>
      <i class="ti ti-pencil"></i></button>`;
  const notices=SYS.notices.filter(nt=>nt.to_ids.includes(id)||(!nt.to_ids.length&&!me));
  const spm=document.getElementById('sp-main'),keepP=spm.querySelector('.sy-strip')?sysScrollGet(spm):null;
  spm.innerHTML=`
    <div class="sp-top"><a class="btn btn-ghost btn-sm" href="#/system"><i class="ti ti-arrow-left"></i>Task board</a></div>
    <section class="glass sp-head">${sysAv(p,'sp-photo')}
      <div class="sp-head-t"><h1>${esc(p.name||'')}</h1>
        <p>${p.role==='owner'?'Owner':'Manager'}${chans.length?' · '+chans.map(c=>`<span class="pill">${esc(c.name)}</span>`).join(' '):''}</p></div>
      <div class="actions">${me?'':`<button class="btn btn-ghost" onclick="sysOpenNotice(['${id}'])"><i class="ti ti-speakerphone"></i>Send a notice</button>`}<button class="btn btn-ghost" onclick="sysOpenItem(null,{kind:'meeting',people:${me?`['${id}']`:`['${user.id}','${id}']`}})"><i class="ti ti-users"></i>Add meeting</button><button class="btn btn-primary" onclick="sysOpenItem(null,{people:['${id}']})"><i class="ti ti-plus"></i>Give a task</button></div>
    </section>
    <div class="row r-4">${kpi('ti-checkbox','Running tasks',tasks.length,'Repeating or still ahead')}${kpi('ti-circle-check','Done this week',`${wk.done}/${wk.all}`,sysRange(mon))}${kpi('ti-alert-triangle','Not done',left.late,'From earlier days this week',left.late?'rose':'')}${kpi('ti-users','Meetings',meets.length,'Repeating or still ahead')}</div>
    <section class="glass card"><div class="card-h"><h2>Running work</h2><span class="sub">Press one to change it or end it.</span></div>
      <div class="sp-list">${tasks.map(row).join('')||`<div class="empty"><b>No running tasks</b>Give ${me?'yourself':first} a task to start.</div>`}</div>
      ${meets.length?`<div class="card-h" style="margin-top:18px"><h2>Meetings</h2></div><div class="sp-list">${meets.map(row).join('')}</div>`:''}</section>
    <section class="glass card"><div class="card-h"><h2>This week</h2><span class="sub">${sysRange(mon)}</span></div>
      ${sysStrip(id,days,today,me)}</section>
    ${me?'':`<section class="glass card"><div class="card-h"><h2>Notices to ${first}</h2></div>${sysNoticeRows(notices)||`<div class="empty"><b>No notices</b>Send one when ${first} needs to know something.</div>`}</section>`}`;
  sysScrollFix(spm,keepP);
}

/* ── add or change an item. The owner can set everything; a manager adds tasks only for themselves. ── */
function sysOpenItem(id,preset={},iso=null){
  const r=id?SYS.items.find(x=>x.id===id):null;if(id&&!r){toast('That item is no longer there');return}
  const own=!isOwner(),fromNotice=preset.fromNotice||null;
  const v=Object.assign({kind:'task',people:[user.id],on_date:todayISO(),weekday:null},preset,r||{});
  if(own){v.kind=v.kind==='upload'?'upload':'task';v.people=[user.id]}
  const weekly=!v.on_date&&sysWds(v).length>0;
  const picked=weekly?sysWds(v):[sysDow(v.on_date||todayISO())];
  const wdOrder=[1,2,3,4,5,6,0],others=v.people.filter(x=>x!==user.id);
  dialog(`<form><h2>${r?'Edit':own?(fromNotice?'Make it my task':'Add my own task'):'Add to the board'}</h2><p class="dlg-sub">${r?'Changes show for everyone it belongs to.':own?'It goes on your own week. The owner sees it too.':'A task, a meeting or an upload slot, for one day or for every week.'}</p>
    ${own?'':`<div class="fld"><span>Type</span><div class="seg" id="sy-kind">${Object.entries(SYS_KIND).map(([k,x])=>`<button type="button" data-k="${k}" class="${v.kind===k?'on':''}"><i class="ti ${x.i}"></i> ${x.t}</button>`).join('')}</div></div>`}
    <label class="fld"><span>Title</span><input class="inp" name="title" maxlength="200" required value="${esc(v.title||'')}" placeholder="e.g. Post on the Community tab"></label>
    ${own?'':`<div class="fld"><span>Who</span><div class="sy-people">${SYS.people.map(p=>`<label class="sy-check"><input type="checkbox" name="people" value="${p.id}" ${v.people.includes(p.id)?'checked':''}>${esc((p.name||'').split(' ')[0])}</label>`).join('')}</div></div>`}
    <div class="grid2">
      <label class="fld"><span>How often</span><select class="inp" name="rep"><option value="once" ${weekly?'':'selected'}>One day only</option><option value="weekly" ${weekly?'selected':''}>Repeats every week</option></select></label>
      <label class="fld" id="sy-f-date"><span>Date</span><input class="inp" type="date" name="on_date" value="${esc(v.on_date||todayISO())}"></label>
      <label class="fld" id="sy-f-end"><span>Stop after (leave empty to keep going)</span><input class="inp" type="date" name="ends_on" value="${esc(v.ends_on||'')}"></label>
      <div class="fld full" id="sy-f-wd"><span>On which days</span><div class="sy-people">${wdOrder.map(w=>`<label class="sy-check"><input type="checkbox" name="wd" value="${w}" ${picked.includes(w)?'checked':''}>${SYS_DAYS[w].slice(0,3)}</label>`).join('')}</div>
        <div class="sy-quick"><button type="button" class="btn btn-ghost btn-sm" data-days="1,2,3,4,5,6">Every day, Mon to Sat</button><button type="button" class="btn btn-ghost btn-sm" data-days="${SYS_UPLOAD_DAYS.join(',')}">Upload days, Wed to Sat</button></div></div>
      <label class="fld"><span>Time</span><input class="inp" type="time" name="start_time" value="${esc((v.start_time||'').slice(0,5))}"></label>
      ${own?'':`<label class="fld"><span>Length (minutes)</span><input class="inp" type="number" name="duration_min" min="5" max="600" step="5" value="${esc(v.duration_min??'')}"></label>`}
      <label class="fld"><span>Channel</span><select class="inp" name="channel_id"><option value="">No channel</option>${SYS.channels.map(c=>`<option value="${c.id}" ${v.channel_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label>
      ${own?'':`<label class="fld full"><span>Link</span><input class="inp" type="url" name="link" maxlength="500" value="${esc(v.link||'')}" placeholder="Meeting or file link, if there is one"></label>`}
      <label class="fld full"><span>Note</span><textarea class="inp" name="note" rows="3" maxlength="2000">${esc(v.note||'')}</textarea></label>
    </div>
    ${!own&&!r?`<label class="sy-check" id="sy-f-tell" style="margin-bottom:12px"><input type="checkbox" name="tell" ${others.length?'checked':''}>Also tell them with a notice on their Home page</label>`:''}
    <p class="err" role="alert"></p>
    <footer>${r?'<button type="button" class="btn btn-ghost" style="margin-right:auto;color:var(--rose)" id="del">Delete</button>':''}<button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">${r?'Save changes':own?'Add to my week':'Add to the board'}</button></footer></form>`,d=>{
    const f=d.querySelector('form'),err=d.querySelector('form>p.err');let kind=v.kind;
    const sync=()=>{const wk=f.rep.value==='weekly';d.querySelector('#sy-f-date').hidden=wk;d.querySelector('#sy-f-wd').hidden=!wk;d.querySelector('#sy-f-end').hidden=!wk};
    f.rep.onchange=sync;sync();
    d.querySelectorAll('.sy-quick button').forEach(b=>b.onclick=()=>{const set=b.dataset.days.split(',');f.querySelectorAll('[name=wd]').forEach(x=>x.checked=set.includes(x.value))});
    d.querySelector('#sy-kind')?.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;kind=b.dataset.k;d.querySelectorAll('#sy-kind button').forEach(x=>x.classList.toggle('on',x===b))});
    d.querySelector('#del')?.addEventListener('click',async()=>{d.close();
      if(!await confirmDialog('Delete this item?',`“${esc(r.title)}” ${r.on_date?'goes away.':'goes away from every week, past and future. To keep the history, set “Stop after” instead.'} This can’t be undone.`,'Delete item'))return;
      const {error}=await sb.from('sys_items').delete().eq('id',r.id);if(error){toast(error.message);return}toast('Item deleted');sysRedraw();sysBadge()});
    f.onsubmit=async e=>{e.preventDefault();err.textContent='';
      const people=own?[user.id]:[...f.querySelectorAll('[name=people]:checked')].map(x=>x.value),wk=f.rep.value==='weekly';
      const wds=[...f.querySelectorAll('[name=wd]:checked')].map(x=>Number(x.value));
      if(!people.length){err.textContent='Pick at least one person.';return}
      if(!wk&&!f.on_date.value){err.textContent='Pick a date.';return}
      if(wk&&!wds.length){err.textContent='Pick at least one day of the week.';return}
      if(kind==='meeting'&&!f.start_time.value){err.textContent='A meeting needs a time.';return}
      const start=r?.starts_from||(SYS.week&&SYS.week>sysMonday(todayISO())?SYS.week:sysMonday(todayISO()));
      if(wk&&f.ends_on.value&&f.ends_on.value<start){err.textContent='“Stop after” is before the task starts.';return}
      const row={kind,title:f.title.value.trim(),people,on_date:wk?null:f.on_date.value,weekday:null,weekdays:wk?wds:null,
        starts_from:wk?start:null,ends_on:wk?(f.ends_on.value||null):null,
        start_time:f.start_time.value||null,channel_id:f.channel_id.value||null,note:f.note.value.trim()||null};
      if(!own){row.duration_min=f.duration_min.value?Number(f.duration_min.value):null;row.link=f.link.value.trim()||null}
      if(!r)row.created_by=user.id;
      const btn=f.querySelector('[type=submit]');btn.disabled=true;
      const res=r?await sb.from('sys_items').update(row).eq('id',r.id).select('id'):await sb.from('sys_items').insert(row).select('id');
      if(res.error){err.textContent=res.error.message;btn.disabled=false;return}
      const newId=res.data?.[0]?.id;
      /* One notice per person, so nobody reads about someone else's work. */
      if(!own&&!r&&newId&&f.tell?.checked){
        const when=wk?sysEvery({weekdays:wds}):sysFmt(row.on_date,{weekday:'long',day:'numeric',month:'long'});
        const ch=sysChName(row.channel_id);
        const rows=people.filter(x=>x!==user.id).map(pid=>({body:`New ${kind==='meeting'?'meeting':'task'}${ch?' for '+ch:''}: ${row.title}\n${when}${row.start_time?', '+sysTime(row.start_time):''}${row.note?'\n'+row.note:''}`,to_ids:[pid],item_ids:[newId]}));
        if(rows.length){const n=await sb.from('sys_notices').insert(rows);if(n.error)toast('Saved, but the notice was not sent: '+n.error.message)}
      }
      if(own&&fromNotice&&newId){const k=await sb.from('sys_notice_reads').upsert({notice_id:fromNotice,user_id:user.id,hidden:true,task_id:newId},{onConflict:'notice_id,user_id'});if(k.error)toast(k.error.message)}
      d.close();toast(r?'Changes saved':own?'Added to your week':'Added to the board');sysRedraw();sysBadge()};
  });
}

/* ── notices ── */
function sysOpenNotice(to){
  const managers=SYS.people.filter(p=>p.role!=='owner'),pre=to||managers.map(p=>p.id);
  dialog(`<form><h2>${to?.length===1?'Send a notice to '+esc(sysName(to[0])):'Post a notice'}</h2><p class="dlg-sub">Each person gets their own copy on their Home page. They can read it, turn it into a task, or remove it.</p>
    <label class="fld"><span>What should they know?</span><textarea class="inp" name="body" rows="5" maxlength="2000" required></textarea></label>
    <div class="fld"><span>Who is it for?</span><div class="sy-people">${managers.map(p=>`<label class="sy-check"><input type="checkbox" name="to" value="${p.id}" ${pre.includes(p.id)?'checked':''}>${esc((p.name||'').split(' ')[0])}</label>`).join('')}</div></div>
    <div class="grid2"><label class="fld"><span>Show until (leave empty to keep it)</span><input class="inp" type="date" name="ends_on" min="${todayISO()}"></label>
      <label class="sy-check" style="align-self:end;margin-bottom:14px"><input type="checkbox" name="pinned">Keep it pinned at the top</label></div>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Post notice</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target,err=d.querySelector('.err');
      const ids=[...f.querySelectorAll('[name=to]:checked')].map(x=>x.value);
      if(!ids.length){err.textContent='Pick at least one person.';return}
      const btn=f.querySelector('[type=submit]');btn.disabled=true;
      const {error}=await sb.from('sys_notices').insert(ids.map(pid=>({body:f.body.value.trim(),to_ids:[pid],pinned:f.pinned.checked,ends_on:f.ends_on.value||null})));
      if(error){err.textContent=error.message;btn.disabled=false;return}
      d.close();toast(ids.length===1?'Notice sent':'Notice sent to each person');sysRedraw()};
  });
}
async function sysPin(id,on){const {error}=await sb.from('sys_notices').update({pinned:on}).eq('id',id);if(error){toast(error.message);return}sysRedraw()}
async function sysDeleteNotice(id){
  if(!await confirmDialog('Delete this notice?','They will no longer see it. This can’t be undone.','Delete notice'))return;
  const {error}=await sb.from('sys_notices').delete().eq('id',id);if(error){toast(error.message);return}toast('Notice deleted');sysRedraw();
}
async function sysGotIt(id,btn){
  if(btn)btn.disabled=true;
  const {error}=await sb.from('sys_notice_reads').upsert({notice_id:id,user_id:user.id},{onConflict:'notice_id,user_id'});
  if(error){toast(error.message);if(btn)btn.disabled=false;return}
  sysHome();sysBadge();
}
async function sysHideNotice(id){
  if(!await confirmDialog('Remove this notice from your Home?','You will not see it again. The task it is about stays on your week.','Remove notice'))return;
  const {error}=await sb.from('sys_notice_reads').upsert({notice_id:id,user_id:user.id,hidden:true},{onConflict:'notice_id,user_id'});
  if(error){toast(error.message);return}sysHome();sysBadge();
}
function sysNoticeToTask(id){
  const nt=SYS.notices.find(x=>x.id===id);if(!nt)return;
  const firstLine=nt.body.split('\n')[0].trim();
  sysOpenItem(null,{fromNotice:id,title:firstLine.length>120?firstLine.slice(0,117)+'…':firstLine,note:nt.body,on_date:null,weekdays:[sysDow(todayISO())]});
}

/* ── Home block: my week and notices ── */
async function sysHome(){
  const box=document.getElementById('sys-home');if(!box)return;
  const today=todayISO(),mon=sysMonday(today);
  try{await sysLoad(mon)}catch(e){console.error(e);box.innerHTML='';return}
  if(!document.getElementById('sys-home'))return;
  const days=sysWeekDays(mon),me=user.id,w=sysDow(today);
  const boss=sysName(SYS.people.find(p=>p.role==='owner')?.id)||'the owner';
  /* Notices for me that are still about running work and that I have not removed. They stay after "Got it". */
  const shown=isOwner()?[]:SYS.notices.filter(nt=>(!nt.to_ids.length||nt.to_ids.includes(me))&&sysNoticeActive(nt,me,today)&&!sysRead(nt.id,me)?.hidden);
  const unread=shown.filter(nt=>!sysRead(nt.id,me));
  const noticeHtml=[...unread,...shown.filter(nt=>!unread.includes(nt))].map(nt=>{const isNew=unread.includes(nt);
    return `<div class="sy-nt${isNew?' new':''}"><div class="sy-nt-body">${esc(nt.body)}</div>
      <div class="sy-nt-meta"><span class="hint">${nt.pinned?'<i class="ti ti-pin-filled"></i> Pinned · ':''}From ${esc(boss)} · ${agoText(nt.created_at)}${isNew?'':' · <i class="ti ti-check"></i> Seen'}</span>
      <span class="sy-nt-btns">${isNew?`<button class="btn btn-primary btn-sm" onclick="sysGotIt('${nt.id}',this)"><i class="ti ti-check"></i>Got it</button>`:''}
        <button class="btn btn-ghost btn-sm" onclick="sysNoticeToTask('${nt.id}')"><i class="ti ti-checkbox"></i>Make it my task</button>
        <button class="btn btn-ghost btn-sm" onclick="sysHideNotice('${nt.id}')" aria-label="Remove this notice from my Home"><i class="ti ti-x"></i>Remove</button></span></div></div>`}).join('');
  const todayList=sysDayItems(me,today);sysBadge();
  const td=sysProgress(me,[today]),left=sysLeft(me,today),meets=todayList.filter(it=>it.kind==='meeting');
  const nowT=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
  const next=meets.find(it=>it.start_time&&it.start_time.slice(0,5)>=nowT);
  const sum=document.getElementById('hm-sum');
  if(sum)sum.innerHTML=[
    td.all?(left.now?`<span class="pill sun"><i class="ti ti-bell"></i>${left.now} to do today</span>`:'<span class="pill"><i class="ti ti-check"></i>All done for today</span>'):`<span class="pill grey"><i class="ti ti-coffee"></i>${w===SYS_OFF_DAY?'Day off':'No tasks today'}</span>`,
    left.late?`<span class="pill rose"><i class="ti ti-alert-triangle"></i>${left.late} not done from earlier</span>`:'',
    next?`<span class="pill"><i class="ti ti-users"></i>Meeting at ${sysTime(next.start_time)}</span>`:'',
    unread.length?`<span class="pill sun"><i class="ti ti-speakerphone"></i>${unread.length} new notice${unread.length===1?'':'s'}</span>`:''].join('');
  const hasAny=days.some(d=>sysDayItems(me,d).length);
  const bossP=SYS.people.find(p=>p.role==='owner');
  const keepH=box.querySelector('.sy-strip')?sysScrollGet(box):null;
  box.innerHTML=`<section class="glass sy-focus">
      <div class="sy-ring${td.all&&td.done===td.all?' full':''}" style="--p:${td.all?Math.round(td.done/td.all*100):0}" role="img" aria-label="${td.done} of ${td.all} tasks done today">${td.all?`<b>${td.done}/${td.all}</b><small>done today</small>`:`<i class="ti ${w===SYS_OFF_DAY?'ti-beach':'ti-coffee'}"></i><small>${w===SYS_OFF_DAY?'Day off':'No tasks'}</small>`}</div>
      <div class="sy-focus-main"><div class="card-h"><h2>Today, ${SYS_DAYS[w]}</h2><span class="sub">${sysFmt(today,{day:'numeric',month:'long'})}</span>
          ${isOwner()?'':`<button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="sysOpenItem()"><i class="ti ti-plus"></i>Add my own task</button>`}</div>
        <div class="sy-today">${todayList.length?todayList.map(it=>sysChip(it,me,today,{tick:true})).join(''):`<p class="hint">${w===SYS_OFF_DAY?'Day off. Rest well.':hasAny?'Nothing on the board for today.':`Nothing on the board for you yet. ${esc(boss)} gives you tasks and meetings here, and you can add your own.`}</p>`}</div></div>
    </section>
    ${shown.length?`<section class="glass card sy-notices"><div class="card-h"><h2>${sysAv(bossP)} From ${esc(boss)}</h2>${unread.length?`<span class="pill sun">${unread.length} new</span>`:''}</div>${noticeHtml}</section>`:''}
    <section class="glass card sy-home">
      <div class="card-h"><h2>This week</h2>${left.late?`<span class="pill rose"><i class="ti ti-alert-triangle"></i>${left.late} not done from earlier</span>`:''}<span class="sub" style="margin-left:auto">${sysRange(mon)}</span></div>
      ${sysStrip(me,days,today,true)}
    </section>`;
  sysScrollFix(box,keepH);
}

/* ── menu badge: tasks left, unread notices, unread chat messages ── */
function navBadge(){
  const a=document.querySelector(`#nav a[data-pg="${isOwner()?'system':'home'}"]`);if(!a)return;
  const total=NAVB.tasks+NAVB.notices+NAVB.chat;let b=a.querySelector('.nav-badge');
  if(!total){b?.remove();return}
  if(!b){b=document.createElement('span');b.className='nav-badge';a.append(b)}
  b.textContent=total;
  b.title=[NAVB.tasks?`${NAVB.tasks} task${NAVB.tasks===1?'':'s'} left to tick`:'',NAVB.notices?`${NAVB.notices} new notice${NAVB.notices===1?'':'s'}`:'',NAVB.chat?`${NAVB.chat} unread message${NAVB.chat===1?'':'s'}`:''].filter(Boolean).join(', ');
}
async function sysBadge(){
  if(!user||!profile)return;
  const today=todayISO(),mon=sysMonday(today),me=user.id,owner=isOwner();
  const [it,dn,nt,rd,mv]=await Promise.all([
    sb.from('sys_items').select('id,kind,title,start_time,people,on_date,weekday,weekdays,starts_from,ends_on').contains('people',[me]),
    sb.from('sys_done').select('item_id,on_date').eq('user_id',me).gte('on_date',mon).lte('on_date',today),
    owner?{data:[]}:sb.from('sys_notices').select('id,to_ids,item_ids,ends_on,created_at').order('created_at',{ascending:false}).limit(60),
    owner?{data:[]}:sb.from('sys_notice_reads').select('notice_id').eq('user_id',me),
    sb.from('sys_moves').select('item_id,from_date,to_date,moved_by')
  ]);
  if(it.error||dn.error)return;
  if(!mv.error)SYS.moves=mv.data||[];
  const items=it.data||[],done=new Set((dn.data||[]).map(d=>d.item_id+'|'+d.on_date));let left=0;
  sysWeekDays(mon).filter(d=>d<=today).forEach(d=>items.forEach(x=>{if(x.kind!=='meeting'&&sysOn(x,d)&&!done.has(x.id+'|'+d))left++}));
  const read=new Set((rd.data||[]).map(r=>r.notice_id));
  const live=x=>!(x.ends_on&&x.ends_on<today)&&(!x.item_ids?.length||x.item_ids.some(id=>{const i=items.find(y=>y.id===id);return i&&sysRunning(i,today)}));
  const unread=(nt.data||[]).filter(x=>(!x.to_ids.length||x.to_ids.includes(me))&&!read.has(x.id)&&live(x));
  NAVB.tasks=left;NAVB.notices=unread.length;navBadge();
  /* A meeting that starts within ten minutes: say so once. */
  const [hh,mi]=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()).split(':').map(Number);
  items.filter(x=>x.kind==='meeting'&&x.start_time&&sysOn(x,today)).forEach(x=>{const [h,m]=x.start_time.split(':').map(Number),diff=h*60+m-(hh*60+mi),k=`sa-meet-${x.id}-${today}`;
    if(diff>=0&&diff<=10&&!localStorage.getItem(k)){localStorage.setItem(k,'1');const msg=diff?`Meeting in ${diff} minute${diff===1?'':'s'}: ${x.title}`:`Meeting now: ${x.title}`;toast(msg);sysNotify(msg)}});
  sysBrief();
  if(!owner&&unread.length){const newest=new Date(unread[0].created_at).getTime(),seen=Number(localStorage.getItem('sa-sys-notice-seen')||0);
    if(newest>seen){localStorage.setItem('sa-sys-notice-seen',String(newest));const msg=unread.length===1?'You have a new notice on Home':`You have ${unread.length} new notices on Home`;toast(msg);sysNotify(msg)}}
}
