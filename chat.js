'use strict';
/* Team chat (#/chat): one room for the whole team and private chats between two people.
   Tables chat_messages (to_id null = team room) and chat_reads (see supabase/sql/team-chat.sql).
   New messages arrive live through Supabase Realtime, with a check every few seconds as a fallback. */
const CT={peer:localStorage.getItem('sa-chat-peer')||'team',people:[],recent:[],reads:{},msgs:[],hasMore:false,readAtOpen:0,maxSeen:0,started:false,ready:false};
const CT_COLS='id,sender_id,to_id,body,created_at';
const CT_PAGE=60;

function ctKey(m){return m.to_id===null?'team':m.sender_id===user.id?m.to_id:m.sender_id}
function ctPerson(id){return CT.people.find(p=>p.id===id)}
function ctFirst(id){return id===user.id?'You':(ctPerson(id)?.name||'Someone').split(' ')[0]}
function ctDayKey(iso){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso))}
function ctDayLabel(key){const t=todayISO(),y=new Date(t+'T00:00:00Z');y.setUTCDate(y.getUTCDate()-1);
  if(key===t)return 'Today';if(key===y.toISOString().slice(0,10))return 'Yesterday';
  return new Date(key+'T00:00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})}
function ctTime(iso){return new Date(iso).toLocaleTimeString('en-GB',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Dhaka'}).toUpperCase()}
function ctWhen(iso){const k=ctDayKey(iso);return k===todayISO()?ctTime(iso):ctDayLabel(k)==='Yesterday'?'Yesterday':new Date(k+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}
/* Message text is escaped first; only http(s) links become clickable. */
function ctBody(t){return String(t).split(/(https?:\/\/[^\s<>"']+)/g).map((p,i)=>{if(i%2===0)return esc(p);const m=p.match(/^(.*?)([.,;:!?)\]]*)$/);return `<a href="${esc(m[1])}" target="_blank" rel="noopener">${esc(m[1])}</a>${esc(m[2])}`}).join('')}
function ctOnPage(){return !!document.getElementById('ct-root')}
function ctUnread(key){const last=CT.reads[key]||0;return CT.recent.filter(m=>ctKey(m)===key&&m.sender_id!==user.id&&m.id>last).length}
function ctTotalUnread(){return ['team',...CT.people.map(p=>p.id)].reduce((s,k)=>s+ctUnread(k),0)}

/* ── data ── */
async function ctLoadOverview(){
  const [pp,rc,rd]=await Promise.all([
    sb.from('profiles').select('id,name,role').in('role',['owner','manager']),
    sb.from('chat_messages').select(CT_COLS).order('id',{ascending:false}).limit(300),
    sb.from('chat_reads').select('peer,last_read_id').eq('user_id',user.id)
  ]);
  const bad=[rc,rd].find(r=>r.error);if(bad)throw bad.error;
  CT.people=(pp.data||[]).filter(p=>p.id!==user.id).sort((a,b)=>(a.role==='owner'?0:1)-(b.role==='owner'?0:1)||String(a.name).localeCompare(String(b.name)));
  CT.recent=rc.data||[];
  CT.reads=Object.fromEntries((rd.data||[]).map(r=>[r.peer,r.last_read_id]));
  CT.maxSeen=Math.max(CT.maxSeen,0,...CT.recent.map(m=>m.id));CT.ready=true;
}
async function ctLoadThread(before){
  let q=sb.from('chat_messages').select(CT_COLS).order('id',{ascending:false}).limit(CT_PAGE);
  q=CT.peer==='team'?q.is('to_id',null):q.or(`and(sender_id.eq.${user.id},to_id.eq.${CT.peer}),and(sender_id.eq.${CT.peer},to_id.eq.${user.id})`);
  if(before)q=q.lt('id',before);
  const {data,error}=await q;if(error)throw error;
  const rows=(data||[]).reverse();CT.hasMore=rows.length===CT_PAGE;
  CT.msgs=before?[...rows,...CT.msgs]:rows;
}

/* ── page ── */
async function renderChat(){
  const v=$('#view'),top=head('Chat','Talk with the team here. A private chat is seen only by the two people in it.');
  v.innerHTML=top+'<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  try{await ctLoadOverview();if(CT.peer!=='team'&&!ctPerson(CT.peer))CT.peer='team';await ctLoadThread()}
  catch(e){v.innerHTML=top+errorBox(e.message);return}
  if(!location.hash.startsWith('#/chat'))return;
  CT.readAtOpen=ctUnread(CT.peer)?(CT.reads[CT.peer]||0):Infinity;
  v.innerHTML=top+`<div class="ct" id="ct-root"><aside class="glass ct-list" id="ct-list" aria-label="Chats"></aside><section class="glass ct-thread" id="ct-thread"></section></div>`;
  ctDrawList();ctDrawThread();ctMarkRead();
}
function ctDrawList(){
  const box=document.getElementById('ct-list');if(!box)return;
  const row=(key,name,sub,av)=>{const last=CT.recent.find(m=>ctKey(m)===key),un=ctUnread(key);
    return `<button class="ct-row${CT.peer===key?' on':''}${un?' unread':''}" onclick="ctOpen('${key}')" aria-current="${CT.peer===key}">
      <span class="tm-av">${av}</span><b>${esc(name)}</b>${last?`<time>${ctWhen(last.created_at)}</time>`:'<span></span>'}
      <small>${last?esc((key==='team'||last.sender_id===user.id?ctFirst(last.sender_id)+': ':'')+last.body.replace(/\s+/g,' ').slice(0,80)):esc(sub)}</small>${un?`<span class="nav-badge" aria-label="${un} unread">${un}</span>`:''}</button>`};
  box.innerHTML=row('team','Team','Everyone on the team','<i class="ti ti-users"></i>')+
    CT.people.map(p=>row(p.id,p.name||'',p.role==='owner'?'Owner':'Manager',esc((p.name||'?')[0]))).join('');
}
function ctMsgsHtml(){
  let html='',prev=null,prevDay='',marked=false;
  if(CT.hasMore)html+='<button class="btn btn-ghost btn-sm ct-more" onclick="ctEarlier(this)">Show earlier messages</button>';
  CT.msgs.forEach(m=>{
    const mine=m.sender_id===user.id,day=ctDayKey(m.created_at),newDay=day!==prevDay;
    if(newDay)html+=`<div class="ct-day"><span>${ctDayLabel(day)}</span></div>`;
    if(!marked&&!mine&&m.id>CT.readAtOpen){html+='<div class="ct-new"><span>New</span></div>';marked=true}
    const joined=!!prev&&!newDay&&prev.sender_id===m.sender_id&&new Date(m.created_at)-new Date(prev.created_at)<5*60e3&&!(html.endsWith('New</span></div>'));
    html+=`<div class="ct-msg${mine?' mine':''}${joined?' joined':''}">${mine?'':`<span class="ct-av${joined?' ghost':''}">${joined?'':esc((ctPerson(m.sender_id)?.name||'?')[0])}</span>`}
      <div class="ct-bub">${!mine&&!joined&&CT.peer==='team'?`<b class="ct-from">${esc(ctFirst(m.sender_id))}</b>`:''}<div class="ct-text">${ctBody(m.body)}</div><time>${ctTime(m.created_at)}</time></div>
      ${mine?`<button class="ct-del" aria-label="Delete this message" title="Delete" onclick="ctDelete(${m.id})"><i class="ti ti-trash"></i></button>`:''}</div>`;
    prev=m;prevDay=day;
  });
  return html||`<div class="ct-empty"><i class="ti ti-messages"></i><b>No messages yet</b><span>Say hello to start the chat.</span></div>`;
}
function ctDrawThread({keepScroll=false}={}){
  const box=document.getElementById('ct-thread');if(!box)return;
  const p=CT.peer==='team'?null:ctPerson(CT.peer);
  const old=document.getElementById('ct-scroll'),fromBottom=old?old.scrollHeight-old.scrollTop:0,draft=document.getElementById('ct-input')?.value||'';
  box.innerHTML=`<header class="ct-head"><button class="icon-btn ct-back" aria-label="Back to all chats" onclick="ctBack()"><i class="ti ti-arrow-left"></i></button>
      <span class="tm-av">${p?esc((p.name||'?')[0]):'<i class="ti ti-users"></i>'}</span>
      <div><b>${p?esc(p.name||''):'Team'}</b><small>${p?(p.role==='owner'?'Owner':'Manager')+' · private chat':'Everyone on the team: '+esc(['You',...CT.people.map(x=>(x.name||'').split(' ')[0])].join(', '))}</small></div></header>
    <div class="ct-scroll" id="ct-scroll" tabindex="0" aria-live="polite">${ctMsgsHtml()}</div>
    <form class="ct-form" id="ct-form"><textarea class="inp" id="ct-input" rows="1" maxlength="4000" placeholder="Write a message${p?' to '+esc((p.name||'').split(' ')[0]):' to the team'}" aria-label="Message"></textarea>
      <button class="btn btn-primary" id="ct-send" type="submit" aria-label="Send message"><i class="ti ti-send-2"></i></button></form>
    <p class="ct-hint">Enter sends. Shift and Enter makes a new line.</p>`;
  const sc=document.getElementById('ct-scroll'),ta=document.getElementById('ct-input');
  sc.scrollTop=keepScroll?sc.scrollHeight-fromBottom:sc.scrollHeight;
  ta.value=draft;ctGrow(ta);
  ta.oninput=()=>ctGrow(ta);
  ta.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();document.getElementById('ct-form').requestSubmit()}};
  document.getElementById('ct-form').onsubmit=ctSend;
}
function ctGrow(ta){ta.style.height='44px';ta.style.height=Math.min(160,ta.scrollHeight+2)+'px'}
async function ctOpen(key){
  CT.peer=key;localStorage.setItem('sa-chat-peer',key);
  document.getElementById('ct-root')?.classList.add('open');
  CT.readAtOpen=ctUnread(key)?(CT.reads[key]||0):Infinity;
  try{await ctLoadThread()}catch(e){toast(e.message);return}
  ctDrawList();ctDrawThread();ctMarkRead();
  if(matchMedia('(min-width:861px)').matches)document.getElementById('ct-input')?.focus();
}
function ctBack(){document.getElementById('ct-root')?.classList.remove('open')}
async function ctEarlier(btn){
  if(!CT.msgs.length)return;btn.disabled=true;
  try{await ctLoadThread(CT.msgs[0].id)}catch(e){toast(e.message);btn.disabled=false;return}
  ctDrawThread({keepScroll:true});
}
async function ctSend(e){
  e.preventDefault();const ta=document.getElementById('ct-input'),btn=document.getElementById('ct-send'),body=ta.value.trim();
  if(!body)return;btn.disabled=true;ta.value='';ctGrow(ta);
  const {data,error}=await sb.from('chat_messages').insert({sender_id:user.id,to_id:CT.peer==='team'?null:CT.peer,body}).select(CT_COLS).single();
  const now=document.getElementById('ct-input'),send=document.getElementById('ct-send');if(send)send.disabled=false;
  if(error){if(now&&!now.value){now.value=body;ctGrow(now)}toast('Could not send: '+error.message);return}
  ctAdd(data);document.getElementById('ct-input')?.focus();
}
async function ctDelete(id){
  if(!await confirmDialog('Delete this message?','It disappears for everyone in this chat. This can’t be undone.','Delete message'))return;
  const {error}=await sb.from('chat_messages').delete().eq('id',id).eq('sender_id',user.id);
  if(error){toast(error.message);return}
  CT.msgs=CT.msgs.filter(m=>m.id!==id);CT.recent=CT.recent.filter(m=>m.id!==id);
  ctDrawList();ctDrawThread({keepScroll:true});
}

/* ── new messages, read marks, badge ── */
function ctAdd(m,announce){
  if(!m||CT.recent.some(x=>x.id===m.id))return;
  CT.recent.unshift(m);CT.recent.sort((a,b)=>b.id-a.id);CT.maxSeen=Math.max(CT.maxSeen,m.id);
  const key=ctKey(m),open=ctOnPage()&&CT.peer===key;
  if(open){
    const sc=document.getElementById('ct-scroll'),nearEnd=!sc||sc.scrollHeight-sc.scrollTop-sc.clientHeight<140;
    CT.msgs.push(m);CT.msgs.sort((a,b)=>a.id-b.id);
    ctDrawThread({keepScroll:!nearEnd&&m.sender_id!==user.id});ctMarkRead();
  }
  if(ctOnPage())ctDrawList();
  if(announce&&m.sender_id!==user.id&&(!open||document.hidden))toast(`${ctFirst(m.sender_id)}${key==='team'?' in Team':''}: ${m.body.replace(/\s+/g,' ').slice(0,70)}`);
  ctBadge();
}
async function ctMarkRead(){
  if(!ctOnPage()||document.hidden||!CT.msgs.length)return;
  const key=CT.peer,last=CT.msgs[CT.msgs.length-1].id;
  if(last<=(CT.reads[key]||0))return;
  CT.reads[key]=last;ctBadge();if(ctOnPage())ctDrawList();
  const {error}=await sb.from('chat_reads').upsert({user_id:user.id,peer:key,last_read_id:last,updated_at:new Date().toISOString()},{onConflict:'user_id,peer'});
  if(error)console.warn('chat read mark',error.message);
}
function ctBadge(){
  const a=document.querySelector('#nav a[data-pg="chat"]');if(!a||!CT.ready)return;
  const nUn=ctTotalUnread();let b=a.querySelector('.nav-badge');
  if(!nUn){b?.remove();return}
  if(!b){b=document.createElement('span');b.className='nav-badge';a.append(b)}
  b.textContent=nUn;b.title=`${nUn} unread message${nUn===1?'':'s'}`;
}
async function ctPoll(){
  if(!user)return;
  if(!CT.ready){try{await ctLoadOverview()}catch(e){console.warn('chat',e.message);return}ctBadge();return}
  const {data,error}=await sb.from('chat_messages').select(CT_COLS).gt('id',CT.maxSeen).order('id').limit(100);
  if(error)return;(data||[]).forEach(m=>ctAdd(m,true));
}
/* Called once after sign-in (app.js). */
function ctStart(){
  if(CT.started||!profile||!['owner','manager'].includes(profile.role))return;CT.started=true;
  try{sb.channel('team-chat').on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages'},p=>{if(CT.ready)ctAdd(p.new,true)}).subscribe()}catch(e){console.warn('chat live',e)}
  ctPoll();setInterval(()=>{if(!document.hidden)ctPoll()},12000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){ctPoll();ctMarkRead()}});
}
