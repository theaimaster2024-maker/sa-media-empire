'use strict';
/* Team chat: one room for the whole team and private chats between two people.
   It shows in three places, always inside an element with id "ct-thread":
   - the owner's page for one person (#/system/<id>), opened by ctEmbed()
   - a manager's Home, with small tabs to switch chats (ctHome())
   - the full page #/chat with the list of chats (renderChat())
   Messages can be text, an image (picked or pasted) or a voice note.
   Tables chat_messages (to_id null = team room) and chat_reads, files in the private bucket "chat-files"
   (see supabase/sql/team-chat.sql). New messages arrive live through Supabase Realtime, with a check every
   few seconds as a fallback. */
const CT={peer:localStorage.getItem('sa-chat-peer')||'team',people:[],recent:[],reads:{},msgs:[],hasMore:false,readAtOpen:0,maxSeen:0,started:false,ready:false,
  pend:{imgs:[],audio:null},rec:null,urls:{}};
const CT_COLS='id,sender_id,to_id,body,kind,file_path,created_at';
const CT_PAGE=60,CT_BUCKET='chat-files',CT_MAX=12*1024*1024;

function ctKey(m){return m.to_id===null?'team':m.sender_id===user.id?m.to_id:m.sender_id}
function ctPerson(id){return CT.people.find(p=>p.id===id)}
function ctFirst(id){return id===user.id?'You':(ctPerson(id)?.name||'Someone').split(' ')[0]}
function ctAv(p,cls='tm-av'){return p?.photo_url?`<img class="${cls} ph" src="${esc(p.photo_url)}" alt="">`:`<span class="${cls}">${esc((p?.name||'?')[0])}</span>`}
function ctDayKey(iso){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso))}
function ctDayLabel(key){const t=todayISO(),y=new Date(t+'T00:00:00Z');y.setUTCDate(y.getUTCDate()-1);
  if(key===t)return 'Today';if(key===y.toISOString().slice(0,10))return 'Yesterday';
  return new Date(key+'T00:00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})}
function ctTime(iso){return new Date(iso).toLocaleTimeString('en-GB',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Dhaka'}).toUpperCase()}
function ctWhen(iso){const k=ctDayKey(iso);return k===todayISO()?ctTime(iso):ctDayLabel(k)==='Yesterday'?'Yesterday':new Date(k+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}
/* Message text is escaped first; only http(s) links become clickable. */
function ctBody(t){return String(t).split(/(https?:\/\/[^\s<>"']+)/g).map((p,i)=>{if(i%2===0)return esc(p);const m=p.match(/^(.*?)([.,;:!?)\]]*)$/);return `<a href="${esc(m[1])}" target="_blank" rel="noopener">${esc(m[1])}</a>${esc(m[2])}`}).join('')}
function ctPreview(m){return m.kind==='image'?'Photo'+(m.body?': '+m.body:''):m.kind==='audio'?'Voice message':(m.body||'').replace(/\s+/g,' ')}
function ctOnPage(){return !!document.getElementById('ct-thread')}
function ctUnread(key){const last=CT.reads[key]||0;return CT.recent.filter(m=>ctKey(m)===key&&m.sender_id!==user.id&&m.id>last).length}
/* The owner has a private chat with each manager. A manager has one only with the owner. */
function ctPeers(){return isOwner()?CT.people:CT.people.filter(p=>p.role==='owner')}
function ctKeys(){return ['team',...ctPeers().map(p=>p.id)]}
function ctTotalUnread(){return ctKeys().reduce((s,k)=>s+ctUnread(k),0)}

/* ── data ── */
async function ctLoadOverview(){
  const [pp,rc,rd]=await Promise.all([
    sb.from('profiles').select('id,name,role,photo_url').in('role',['owner','manager']),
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

/* ── where the chat shows ── */
async function ctShow(key){
  const box=document.getElementById('ct-thread');if(!box)return;
  ctResetComposer();
  box.innerHTML='<div class="ct-empty"><div class="spin" style="margin:auto"></div></div>';
  try{if(!CT.ready)await ctLoadOverview();if(!ctKeys().includes(key))key='team';CT.peer=key;await ctLoadThread()}
  catch(e){box.innerHTML=`<div class="ct-empty"><i class="ti ti-alert-circle"></i><b>Chat did not load</b><span>${esc(e.message)}</span></div>`;return}
  if(!document.getElementById('ct-thread')||CT.peer!==key)return;
  CT.readAtOpen=ctUnread(key)?(CT.reads[key]||0):Infinity;
  ctDrawList();ctDrawThread();ctMarkRead();
}
/* Owner's page for one person: the chat with them (or the team room on the owner's own page). */
function ctEmbed(key){return ctShow(key)}
/* Full page with the list of chats. */
async function renderChat(){
  const v=$('#view');
  v.innerHTML=head('Chat','Talk with the team here. A private chat is seen only by the two people in it.',isOwner()?'<a class="btn btn-ghost" href="#/system"><i class="ti ti-arrow-left"></i>Task board</a>':'<a class="btn btn-ghost" href="#/home"><i class="ti ti-arrow-left"></i>Home</a>')+
    `<div class="ct" id="ct-root"><aside class="glass ct-list" id="ct-list" aria-label="Chats"></aside><section class="glass ct-thread" id="ct-thread"></section></div>`;
  await ctShow(localStorage.getItem('sa-chat-peer')||'team');
}
/* Manager's Home: a Messages card with a tab for each chat. */
async function ctHome(){
  const box=document.getElementById('ct-home');if(!box)return;
  box.innerHTML=`<section class="glass ct-side"><div class="ct-side-h"><b><i class="ti ti-messages"></i> Messages</b><div class="ct-tabs" id="ct-tabs" role="tablist"></div>${CT_MIN_BTN}</div>
    <section class="ct-thread" id="ct-thread"></section></section>`;
  if(!CT.ready){try{await ctLoadOverview()}catch(e){console.warn('chat',e.message)}}
  const boss=CT.people.find(p=>p.role==='owner'),saved=localStorage.getItem('sa-chat-peer');
  await ctShow(saved&&ctKeys().includes(saved)?saved:boss?boss.id:'team');
}
function ctDrawList(){
  const row=(key,name,sub,av)=>{const last=CT.recent.find(m=>ctKey(m)===key),un=ctUnread(key);
    return `<button class="ct-row${CT.peer===key?' on':''}${un?' unread':''}" onclick="ctOpen('${key}')" aria-current="${CT.peer===key}">
      ${av}<b>${esc(name)}</b>${last?`<time>${ctWhen(last.created_at)}</time>`:'<span></span>'}
      <small>${last?esc((key==='team'||last.sender_id===user.id?ctFirst(last.sender_id)+': ':'')+ctPreview(last).slice(0,80)):esc(sub)}</small>${un?`<span class="nav-badge" aria-label="${un} unread">${un}</span>`:''}</button>`};
  const list=document.getElementById('ct-list');
  if(list)list.innerHTML=row('team','Team','Everyone on the team','<span class="tm-av"><i class="ti ti-users"></i></span>')+
    ctPeers().map(p=>row(p.id,p.name||'',p.role==='owner'?'Owner':'Manager',ctAv(p))).join('');
  const tabs=document.getElementById('ct-tabs');
  if(tabs){const tab=(key,label)=>{const un=ctUnread(key);return `<button role="tab" aria-selected="${CT.peer===key}" class="${CT.peer===key?'on':''}" onclick="ctOpen('${key}')">${esc(label)}${un?`<span class="nav-badge">${un}</span>`:''}</button>`};
    tabs.innerHTML=ctPeers().map(p=>tab(p.id,(p.name||'').split(' ')[0])).join('')+tab('team','Team')}
}
function ctMsgsHtml(){
  let html='',prev=null,prevDay='',marked=false;
  if(CT.hasMore)html+='<button class="btn btn-ghost btn-sm ct-more" onclick="ctEarlier(this)">Show earlier messages</button>';
  CT.msgs.forEach(m=>{
    const mine=m.sender_id===user.id,day=ctDayKey(m.created_at),newDay=day!==prevDay;let cut=newDay;
    if(newDay)html+=`<div class="ct-day"><span>${ctDayLabel(day)}</span></div>`;
    if(!marked&&!mine&&m.id>CT.readAtOpen){html+='<div class="ct-new"><span>New</span></div>';marked=true;cut=true}
    const joined=!!prev&&!cut&&prev.sender_id===m.sender_id&&new Date(m.created_at)-new Date(prev.created_at)<5*60e3;
    const url=m.file_path?CT.urls[m.file_path]:'';
    const media=m.kind==='image'?`<button class="ct-pic" onclick="ctView('${esc(m.file_path)}')" aria-label="Open the photo"><img data-p="${esc(m.file_path)}" ${url?`src="${esc(url)}"`:''} alt="Photo" onload="ctPicLoaded()"></button>`
      :m.kind==='audio'?`<audio controls preload="metadata" data-p="${esc(m.file_path)}" ${url?`src="${esc(url)}"`:''}></audio>`:'';
    html+=`<div class="ct-msg${mine?' mine':''}${joined?' joined':''}${m.kind!=='text'?' media':''}">${mine?'':joined?'<span class="ct-av ghost"></span>':ctAv(ctPerson(m.sender_id),'ct-av')}
      <div class="ct-bub">${!mine&&!joined&&CT.peer==='team'?`<b class="ct-from">${esc(ctFirst(m.sender_id))}</b>`:''}${media}${m.body?`<div class="ct-text">${ctBody(m.body)}</div>`:''}<time>${ctTime(m.created_at)}</time></div>
      ${mine?`<button class="ct-del" aria-label="Delete this message" title="Delete" onclick="ctDelete(${m.id})"><i class="ti ti-trash"></i></button>`:''}</div>`;
    prev=m;prevDay=day;
  });
  return html||`<div class="ct-empty"><i class="ti ti-messages"></i><b>No messages yet</b><span>Say hello to start the chat.</span></div>`;
}
/* Fill in private file links for photos and voice notes that do not have one yet. */
async function ctFillFiles(){
  const need=[...new Set(CT.msgs.filter(m=>m.file_path&&!CT.urls[m.file_path]).map(m=>m.file_path))];
  if(!need.length)return;
  const {data}=await sb.storage.from(CT_BUCKET).createSignedUrls(need,6*3600);
  (data||[]).forEach(s=>{if(s.signedUrl)CT.urls[s.path]=s.signedUrl});
  document.querySelectorAll('#ct-scroll [data-p]').forEach(el=>{const u=CT.urls[el.dataset.p];if(u&&!el.getAttribute('src'))el.src=u});
}
function ctPicLoaded(){const sc=document.getElementById('ct-scroll');if(sc&&sc.dataset.stick==='1')sc.scrollTop=sc.scrollHeight}
function ctView(path){const u=CT.urls[path];if(!u)return;
  dialog(`<div class="dlg-body ct-view"><img src="${esc(u)}" alt="Photo"><footer><a class="btn btn-ghost" href="${esc(u)}" target="_blank" rel="noopener"><i class="ti ti-external-link"></i>Open in a new tab</a><button class="btn btn-primary" data-close>Close</button></footer></div>`).classList.add('wide')}
function ctDrawMsgs({keepScroll=false}={}){
  const sc=document.getElementById('ct-scroll');if(!sc)return;
  const fromBottom=sc.scrollHeight-sc.scrollTop;
  sc.innerHTML=ctMsgsHtml();
  sc.scrollTop=keepScroll?sc.scrollHeight-fromBottom:sc.scrollHeight;
  sc.dataset.stick=keepScroll?'0':'1';
  ctFillFiles();
}
/* ── minimize: the side panel folds into a small button, and the page takes the full width ── */
const CT_MIN_BTN='<button type="button" class="icon-btn ct-min" aria-label="Minimize messages" title="Minimize" onclick="ctSetMin(true)"><i class="ti ti-minus"></i></button>';
function ctMinHost(){return document.getElementById('sys-person')||document.querySelector('.hm2')}
function ctHidden(){return !!document.querySelector('.chat-min')}
function ctApplyMin(){
  const host=ctMinHost();if(!host)return;
  const min=localStorage.getItem('sa-chat-min')==='1';host.classList.toggle('chat-min',min);
  let fab=document.getElementById('ct-fab');
  if(!fab){fab=document.createElement('button');fab.type='button';fab.id='ct-fab';fab.className='ct-fab';fab.onclick=()=>ctSetMin(false);
    fab.innerHTML='<i class="ti ti-messages"></i><span>Messages</span><span class="nav-badge" data-ct-un="*" hidden></span>';host.append(fab)}
  fab.querySelector('[data-ct-un]').dataset.ctUn=host.id==='sys-person'?CT.peer:'*';
  fab.setAttribute('aria-label','Open messages');
  if(min)ctBadge();
}
function ctSetMin(min){
  try{localStorage.setItem('sa-chat-min',min?'1':'0')}catch{}
  ctApplyMin();
  if(min){document.getElementById('ct-fab')?.focus()}
  else{const sc=document.getElementById('ct-scroll');if(sc)sc.scrollTop=sc.scrollHeight;ctMarkRead();document.getElementById('ct-input')?.focus({preventScroll:true})}
  ctBadge();
}
function ctDrawThread(){
  const box=document.getElementById('ct-thread');if(!box)return;
  const p=CT.peer==='team'?null:ctPerson(CT.peer),inline=box.classList.contains('ct-inline');
  box.innerHTML=`${inline?'':`<header class="ct-head"><button class="icon-btn ct-back" aria-label="Back to all chats" onclick="ctBack()"><i class="ti ti-arrow-left"></i></button>
      ${p?ctAv(p):'<span class="tm-av"><i class="ti ti-users"></i></span>'}
      <div><b>${p?'Chat with '+esc((p.name||'').split(' ')[0]):'Team chat'}</b><small>${p?'Only the two of you see this':'Everyone on the team: '+esc(['You',...CT.people.map(x=>(x.name||'').split(' ')[0])].join(', '))}</small></div>${document.getElementById('sys-person')?CT_MIN_BTN:''}</header>`}
    <div class="ct-scroll" id="ct-scroll" tabindex="0" aria-live="polite"></div>
    <div class="ct-att" id="ct-att" hidden></div>
    <form class="ct-form" id="ct-form">
      <input type="file" id="ct-file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden>
      <button type="button" class="icon-btn" id="ct-img" aria-label="Add a photo" title="Add a photo"><i class="ti ti-photo"></i></button>
      <button type="button" class="icon-btn" id="ct-mic" aria-label="Record a voice message" title="Record a voice message"><i class="ti ti-microphone"></i></button>
      <textarea class="inp" id="ct-input" rows="1" maxlength="4000" placeholder="Write a message${p?' to '+esc((p.name||'').split(' ')[0]):' to the team'}" aria-label="Message"></textarea>
      <button class="btn btn-primary" id="ct-send" type="submit" aria-label="Send"><i class="ti ti-send-2"></i></button></form>
    <p class="ct-hint">Enter sends. Shift and Enter makes a new line. You can paste a copied image here.</p>`;
  ctDrawMsgs();
  const ta=document.getElementById('ct-input'),file=document.getElementById('ct-file');
  ta.oninput=()=>ctGrow(ta);
  ta.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();document.getElementById('ct-form').requestSubmit()}};
  ta.addEventListener('paste',e=>{const fs=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));if(fs.length){e.preventDefault();ctAddImgs(fs)}});
  document.getElementById('ct-img').onclick=()=>file.click();
  file.onchange=()=>{ctAddImgs([...file.files]);file.value=''};
  document.getElementById('ct-mic').onclick=ctMic;
  document.getElementById('ct-form').onsubmit=ctSend;
  ctDrawAtt();
  ctApplyMin();
}
function ctGrow(ta){ta.style.height='44px';ta.style.height=Math.min(160,ta.scrollHeight+2)+'px'}
async function ctOpen(key){
  localStorage.setItem('sa-chat-peer',key);
  document.getElementById('ct-root')?.classList.add('open');
  await ctShow(key);
  if(matchMedia('(min-width:861px)').matches&&document.getElementById('ct-root'))document.getElementById('ct-input')?.focus();
}
function ctBack(){document.getElementById('ct-root')?.classList.remove('open')}
async function ctEarlier(btn){
  if(!CT.msgs.length)return;btn.disabled=true;
  try{await ctLoadThread(CT.msgs[0].id)}catch(e){toast(e.message);btn.disabled=false;return}
  ctDrawMsgs({keepScroll:true});
}

/* ── photos and voice notes waiting to be sent ── */
function ctResetComposer(){
  ctStopRec(true);
  CT.pend.imgs.forEach(f=>URL.revokeObjectURL(f.url));if(CT.pend.audio)URL.revokeObjectURL(CT.pend.audio.url);
  CT.pend={imgs:[],audio:null};
}
function ctAddImgs(files){
  for(const f of files){
    if(!f.type.startsWith('image/'))continue;
    if(CT.pend.imgs.length>=6){toast('Up to 6 photos in one go');break}
    if(f.size>30*1024*1024){toast('That photo is too large');continue}
    CT.pend.imgs.push({file:f,url:URL.createObjectURL(f)});
  }
  ctDrawAtt();
}
function ctDrawAtt(){
  const box=document.getElementById('ct-att'),mic=document.getElementById('ct-mic');if(!box)return;
  const rec=CT.rec&&CT.rec.rec.state==='recording';
  box.innerHTML=CT.pend.imgs.map((f,i)=>`<span class="ct-chip"><img src="${f.url}" alt=""><button type="button" onclick="ctDropImg(${i})" aria-label="Remove this photo"><i class="ti ti-x"></i></button></span>`).join('')+
    (CT.pend.audio?`<span class="ct-chip aud"><audio controls src="${CT.pend.audio.url}"></audio><button type="button" onclick="ctDropAudio()" aria-label="Remove the voice message"><i class="ti ti-x"></i></button></span>`:'')+
    (rec?`<span class="ct-rec"><i></i><b id="ct-rec-t">Recording 0:00</b><button type="button" class="btn btn-primary btn-sm" onclick="ctStopRec()"><i class="ti ti-player-stop"></i>Stop</button><button type="button" class="btn btn-ghost btn-sm" onclick="ctStopRec(true)">Cancel</button></span>`:'');
  box.hidden=!box.innerHTML;
  if(mic){mic.classList.toggle('rec',!!rec);mic.setAttribute('aria-pressed',String(!!rec))}
}
function ctDropImg(i){URL.revokeObjectURL(CT.pend.imgs[i].url);CT.pend.imgs.splice(i,1);ctDrawAtt()}
function ctDropAudio(){URL.revokeObjectURL(CT.pend.audio.url);CT.pend.audio=null;ctDrawAtt()}
async function ctMic(){
  if(CT.rec&&CT.rec.rec.state==='recording'){ctStopRec();return}
  if(CT.pend.audio){toast('Send or remove the voice message you already recorded');return}
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){toast('This browser cannot record voice');return}
  let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch{toast('The microphone is blocked. Allow it in the browser, then try again.');return}
  const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(m=>MediaRecorder.isTypeSupported?.(m))||'';
  const chunks=[],rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined),st={rec,stream,t0:Date.now(),drop:false,timer:null};
  rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  rec.onstop=()=>{const type=rec.mimeType||mime||'audio/webm',blob=new Blob(chunks,{type});
    if(!st.drop&&blob.size){if(blob.size>CT_MAX)toast('That voice message is too long');else CT.pend.audio={blob,url:URL.createObjectURL(blob),type}}
    if(CT.rec===st)CT.rec=null;ctDrawAtt()};
  CT.rec=st;rec.start();ctDrawAtt();
  st.timer=setInterval(()=>{const sec=Math.floor((Date.now()-st.t0)/1000),el=document.getElementById('ct-rec-t');
    if(el)el.textContent=`Recording ${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`;if(sec>=300)ctStopRec()},500);
}
function ctStopRec(drop){
  const st=CT.rec;if(!st)return;
  clearInterval(st.timer);st.drop=!!drop;st.stream.getTracks().forEach(t=>t.stop());
  if(st.rec.state!=='inactive')st.rec.stop();else{CT.rec=null;ctDrawAtt()}
}
/* Large photos are made smaller before upload so they open fast on a phone. GIFs are sent as they are. */
function ctShrink(file){return new Promise(ok=>{
  if(file.type==='image/gif'||file.size<700*1024){ok(file);return}
  const img=new Image(),u=URL.createObjectURL(file);
  img.onload=()=>{const k=Math.min(1,1920/Math.max(img.width,img.height)),cv=document.createElement('canvas');cv.width=Math.round(img.width*k);cv.height=Math.round(img.height*k);
    cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);URL.revokeObjectURL(u);
    cv.toBlob(b=>ok(b&&b.size<file.size?new File([b],'photo.jpg',{type:'image/jpeg'}):file),'image/jpeg',.86)};
  img.onerror=()=>{URL.revokeObjectURL(u);ok(file)};img.src=u})}
async function ctUpload(blob,ext,type){
  const path=`${user.id}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;
  const r=await sb.storage.from(CT_BUCKET).upload(path,blob,{contentType:type});if(r.error)throw r.error;return path;
}
async function ctSend(e){
  e.preventDefault();
  if(CT.rec&&CT.rec.rec.state==='recording'){ctStopRec();await new Promise(r=>setTimeout(r,350))}
  const ta=document.getElementById('ct-input'),btn=document.getElementById('ct-send'),body=ta.value.trim();
  const imgs=CT.pend.imgs,audio=CT.pend.audio;
  if(!body&&!imgs.length&&!audio)return;
  btn.disabled=true;ta.value='';ctGrow(ta);
  const to_id=CT.peer==='team'?null:CT.peer;let text=body;
  const post=async row=>{const {data,error}=await sb.from('chat_messages').insert(Object.assign({sender_id:user.id,to_id},row)).select(CT_COLS).single();if(error)throw error;ctAdd(data)};
  try{
    if(imgs.length||audio)toast('Sending…');
    for(const f of imgs){const file=await ctShrink(f.file);if(file.size>CT_MAX)throw new Error('A photo is too large, even after making it smaller.');
      const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':file.type==='image/gif'?'gif':'jpg';
      const path=await ctUpload(file,ext,file.type);await post({kind:'image',file_path:path,body:text||null});text=''}
    if(audio){const type=audio.type.split(';')[0],path=await ctUpload(audio.blob,type.includes('mp4')?'m4a':'webm',type);await post({kind:'audio',file_path:path,body:text||null});text=''}
    if(text)await post({kind:'text',body:text});
    ctResetComposer();ctDrawAtt();
  }catch(err){
    const now=document.getElementById('ct-input');if(now&&!now.value&&text){now.value=text;ctGrow(now)}
    toast('Could not send: '+(err.message||err));
  }
  const send=document.getElementById('ct-send');if(send)send.disabled=false;
  document.getElementById('ct-input')?.focus();
}
async function ctDelete(id){
  if(!await confirmDialog('Delete this message?','It disappears for everyone in this chat. This can’t be undone.','Delete message'))return;
  const m=CT.msgs.find(x=>x.id===id)||CT.recent.find(x=>x.id===id);
  const {error}=await sb.from('chat_messages').delete().eq('id',id).eq('sender_id',user.id);
  if(error){toast(error.message);return}
  if(m?.file_path)sb.storage.from(CT_BUCKET).remove([m.file_path]).then(()=>{},()=>{});
  CT.msgs=CT.msgs.filter(x=>x.id!==id);CT.recent=CT.recent.filter(x=>x.id!==id);
  ctDrawList();ctDrawMsgs({keepScroll:true});
}

/* ── new messages, read marks, badges ── */
function ctAdd(m,announce){
  if(!m||CT.recent.some(x=>x.id===m.id))return;
  CT.recent.unshift(m);CT.recent.sort((a,b)=>b.id-a.id);CT.maxSeen=Math.max(CT.maxSeen,m.id);
  const key=ctKey(m),shown=ctOnPage()&&CT.peer===key&&!!document.getElementById('ct-scroll'),open=shown&&!ctHidden();
  if(shown){
    const sc=document.getElementById('ct-scroll'),nearEnd=sc.scrollHeight-sc.scrollTop-sc.clientHeight<140;
    CT.msgs.push(m);CT.msgs.sort((a,b)=>a.id-b.id);
    ctDrawMsgs({keepScroll:open&&!nearEnd&&m.sender_id!==user.id});if(open)ctMarkRead();
  }
  if(ctOnPage())ctDrawList();
  if(announce&&m.sender_id!==user.id&&(!open||document.hidden)){const msg=`${ctFirst(m.sender_id)}${key==='team'?' in Team':''}: ${ctPreview(m).slice(0,70)}`;toast(msg);if(typeof sysNotify==='function')sysNotify(msg)}
  ctBadge();
}
async function ctMarkRead(){
  if(!ctOnPage()||document.hidden||ctHidden()||!CT.msgs.length)return;
  const key=CT.peer,last=CT.msgs[CT.msgs.length-1].id;
  if(last<=(CT.reads[key]||0))return;
  CT.reads[key]=last;ctBadge();ctDrawList();
  const {error}=await sb.from('chat_reads').upsert({user_id:user.id,peer:key,last_read_id:last,updated_at:new Date().toISOString()},{onConflict:'user_id,peer'});
  if(error)console.warn('chat read mark',error.message);
}
/* Unread counts go to the one menu badge (system.js) and to any element marked data-ct-un="<chat>". */
function ctBadge(){
  if(!CT.ready)return;
  if(typeof NAVB!=='undefined'){NAVB.chat=ctTotalUnread();navBadge()}
  document.querySelectorAll('[data-ct-un]').forEach(el=>{const n=el.dataset.ctUn==='*'?ctTotalUnread():ctUnread(el.dataset.ctUn);el.hidden=!n;el.textContent=n||'';if(n)el.title=`${n} unread message${n===1?'':'s'}`});
}
async function ctPoll(){
  if(!user)return;
  if(CT.rec&&!ctOnPage())ctStopRec(true);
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
