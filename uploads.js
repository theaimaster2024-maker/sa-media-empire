'use strict';
/* Video upload board — one tab per channel, a queue of ready videos, and a history.
   The owner sees every channel; managers see only the channels assigned to them. */
const UP={channels:[],videos:[],cc:{},review:{},members:[],staff:[],tab:localStorage.getItem('sa-upload-tab')||null,view:'queue',drag:null};

/* ── link helpers ── */
function upHttps(v){try{const u=new URL(String(v||'').trim());return u.protocol==='https:'?u.href:null}catch{return null}}
function driveInfo(v){
  const url=upHttps(v);if(!url)return null;
  let host;try{host=new URL(url).hostname}catch{return null}
  if(!/(^|\.)google\.com$/.test(host))return {url,drive:false};
  const folder=url.match(/\/folders\/([\w-]{10,})/);if(folder)return {url,drive:true,folder:true,id:folder[1]};
  const m=url.match(/\/d\/([\w-]{10,})/)||url.match(/[?&]id=([\w-]{10,})/);
  return m?{url,drive:true,folder:false,id:m[1]}:{url,drive:false};
}
function drivePreview(d){return d?.drive?(d.folder?`https://drive.google.com/embeddedfolderview?id=${d.id}#grid`:`https://drive.google.com/file/d/${d.id}/preview`):null}
function driveDownload(d){return d?.drive&&!d.folder?`https://drive.google.com/uc?export=download&id=${d.id}`:d?.url||null}
function thumbSrc(v){const d=driveInfo(v);if(!d)return null;return d.drive&&!d.folder?`https://drive.google.com/thumbnail?id=${d.id}&sz=w1280`:d.drive?null:d.url}
function thumbDownload(v,name){const d=driveInfo(v);if(!d)return null;if(d.drive)return driveDownload(d);return d.url.includes('/storage/v1/object/public/')?`${d.url}?download=${encodeURIComponent(name||'thumbnail')}`:d.url}
function ytLink(v){const u=upHttps(v);if(!u)return null;const h=new URL(u).hostname;return ['youtube.com','www.youtube.com','m.youtube.com','youtu.be','studio.youtube.com'].includes(h)?u:null}
function upCanManage(){return ['owner','manager'].includes(profile?.role)}
function upChannel(){return UP.channels.find(c=>c.id===UP.tab)||UP.channels[0]||null}
function upList(status){const c=upChannel();if(!c)return [];const rows=UP.videos.filter(v=>v.channel_id===c.id&&v.status===status);if(status==='ready'||status==='draft')return rows.sort((a,b)=>a.position-b.position||String(a.created_at).localeCompare(String(b.created_at)));
  if(status==='not_approved')return rows.sort((a,b)=>String(b.reviewed_at).localeCompare(String(a.reviewed_at)));
  return rows.sort((a,b)=>String(b.uploaded_at).localeCompare(String(a.uploaded_at)))}
function upIsShort(c){return c?.format==='short'}
/* Items on the board: videos, community posts and polls. */
const UP_KINDS={video:{n:'Video',i:'ti-movie'},post:{n:'Post',i:'ti-message-2'},poll:{n:'Poll',i:'ti-chart-bar'}};
function upKind(x){return UP_KINDS[x?.kind]?x.kind:'video'}
function upNoun(x){return UP_KINDS[upKind(x)].n.toLowerCase()}
function upImages(x){return (x.image_urls&&x.image_urls.length?x.image_urls:(x.thumbnail_url&&upKind(x)!=='video'?[x.thumbnail_url]:[])).filter(Boolean)}
function upPosterBox(x,c,badges=''){
  const k=upKind(x);
  if(k==='video'){const p=upPoster(x,c);return `<div class="up-poster">${p?`<img src="${esc(p)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:''}<i class="ti ti-player-play-filled up-poster-ic"></i>${badges}</div>`}
  const imgs=upImages(x),img=thumbSrc(imgs[0]);
  const po=x.poll_options||[],inner=k==='poll'?`<b class="up-txt-q">${esc(x.title)}</b><ul class="up-poll">${po.slice(0,2).map(o=>`<li>${esc(o)}</li>`).join('')}${po.length>2?`<li class="more">+${po.length-2} more</li>`:''}</ul>`:`<p class="up-txt-p">${esc(x.description||x.title)}</p>`;
  return `<div class="up-poster txt ${img?'has-img':''}">${img?`<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:''}<div class="up-txt">${inner}</div><span class="up-kind"><i class="ti ${UP_KINDS[k].i}"></i>${UP_KINDS[k].n}</span>${imgs.length>1?`<span class="up-imgs"><i class="ti ti-photo"></i>${imgs.length}</span>`:''}${badges}</div>`;
}
async function upCopy(id,field){const v=UP.videos.find(x=>x.id===id);const text=v?.[field]||'';if(!text){toast('Nothing to copy');return}
  try{await navigator.clipboard.writeText(text)}catch{const t=document.createElement('textarea');t.value=text;document.body.append(t);t.select();document.execCommand('copy');t.remove()}
  toast(field==='title'?'Title copied':'Description copied')}

/* ── load + page ── */
async function renderUploads(){
  const v=$('#view');
  if(!UP.channels.length)v.innerHTML=head('Video upload','Finished videos for each channel, in the order they go up.')+'<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  const [ch,vid,cm,mem,st]=await Promise.all([sb.from('upload_channels').select('*').order('position'),sb.from('upload_videos').select('*').order('position'),sb.from('upload_video_comments').select('video_id,kind,body,audio_path,image_paths,created_at').order('created_at'),
    isOwner()?sb.from('upload_channel_members').select('channel_id,user_id'):Promise.resolve({data:[]}),isOwner()?sb.from('profiles').select('id,name,role').neq('role','owner').order('name'):Promise.resolve({data:[]})]);
  UP.members=mem.data||[];UP.staff=st.data||[];
  const err=[ch,vid].find(r=>r.error);if(err){v.innerHTML=head('Video upload')+errorBox(err.error.message);return}
  UP.channels=ch.data||[];UP.videos=vid.data||[];UP.cc={};UP.review={};(cm.data||[]).forEach(r=>{UP.cc[r.video_id]=(UP.cc[r.video_id]||0)+1;if(r.kind==='review')UP.review[r.video_id]=r});
  if(!UP.channels.some(c=>c.id===UP.tab))UP.tab=UP.channels[0]?.id||null;
  drawUploads();
  if(UP.openAfterLoad){const id=UP.openAfterLoad;UP.openAfterLoad=null;if(UP.videos.some(x=>x.id===id))upDetail(id)}
  apBadge();
}
function drawUploads(){
  const c=upChannel(),v=$('#view');
  const count=(id,s)=>UP.videos.filter(x=>x.channel_id===id&&x.status===s).length;
  const tabs=UP.channels.map(ch=>`<button class="up-tab ${ch.id===c?.id?'on':''}" onclick="upSelect('${ch.id}')">${ch.photo_url?`<img src="${esc(ch.photo_url)}" alt="">`:`<span class="up-dot" style="background:${esc(ch.color||'#0E7C74')}">${esc(ch.name[0]||'?')}</span>`}<span>${esc(ch.name)}</span><b>${count(ch.id,'ready')}</b>${count(ch.id,'draft')?`<b class="up-draftcount" title="Waiting for approval">${count(ch.id,'draft')}</b>`:''}</button>`).join('');
  if(!c){v.innerHTML=head('Video upload','Finished videos for each channel, in the order they go up.')+(isOwner()?`<div class="glass card empty"><i class="ti ti-brand-youtube"></i><b>No channels yet</b>Add a channel to start lining up videos.<div style="margin-top:14px"><button class="btn btn-primary" onclick="upEditChannel()"><i class="ti ti-plus"></i>Add channel</button></div></div>`:`<div class="glass card empty"><i class="ti ti-lock"></i><b>No channels assigned to you yet</b>Ask the owner to add you to the channels you work on.</div>`);return}
  const ready=upList('ready'),done=upList('uploaded'),drafts=upList('draft'),rejected=upList('not_approved'),short=upIsShort(c);
  v.innerHTML=head('Video upload','Finished videos for each channel, in the order they go up.',`<button class="btn btn-ghost" onclick="renderUploads()"><i class="ti ti-refresh"></i>Refresh</button><button class="btn btn-ghost" onclick="upEditPost(null,'post')"><i class="ti ti-message-2"></i>Add post</button><button class="btn btn-ghost" onclick="upEditPost(null,'poll')"><i class="ti ti-chart-bar"></i>Add poll</button><button class="btn btn-primary" onclick="upEditVideo()"><i class="ti ti-plus"></i>Add video</button>`)+
  `<div class="up-tabs">${tabs}${isOwner()?`<button class="up-tab add" onclick="upEditChannel()" title="Add channel"><i class="ti ti-plus"></i><span>Add channel</span></button>`:''}</div>
  <div class="up-bar">
    <div class="seg">${[['draft',`Draft (${drafts.length})`],['queue',`To upload (${ready.length})`],['history',`Uploaded (${done.length})`],['rejected',`Not approved (${rejected.length})`],['assets',`Assets${caCount(c.id)!=null?` (${caCount(c.id)})`:''}`]].map(([k,l])=>`<button class="${UP.view===k?'on':''}" onclick="UP.view='${k}';drawUploads()">${l}</button>`).join('')}</div>
    <div class="up-chan">${isOwner()?upTeamLabel(c):''}<span class="pill ${c.format==='short'?'sun':''}">${c.format==='short'?'Shorts channel':'Long videos'}</span>${ytLink(c.youtube_url)?`<a class="btn btn-ghost btn-sm" href="${esc(ytLink(c.youtube_url))}" target="_blank" rel="noopener noreferrer"><i class="ti ti-external-link"></i>Open channel</a>`:''}
      <details class="menu"><summary class="icon-btn" aria-label="Channel options"><i class="ti ti-dots"></i></summary><div class="menu-pop"><button onclick="upEditChannel('${c.id}')">Edit channel</button>${isOwner()?`<button class="danger" onclick="upDeleteChannel('${c.id}')">Delete channel</button>`:''}</div></details></div>
  </div>
  ${upBody(c,{ready,done,drafts,rejected})}`;
  if(UP.view==='queue')upBindDrag();
}

function upBody(c,{ready,done,drafts,rejected}){
  if(UP.view==='assets')return caBody(c);
  const cls=`up-grid ${upIsShort(c)?'short':''}`;
  if(UP.view==='draft')return drafts.length?`<div class="up-note-bar"><i class="ti ti-info-circle"></i>${upCanApprove()?`${upIsShort(c)?'Review each short.':'Check each video and its thumbnail.'} Approve sends it to <b>To upload</b>; Not approve moves it to <b>Not approved</b>.`:'These are waiting for the owner. Once approved they move to <b>To upload</b>, and you can upload them.'}</div><div class="${cls}">${drafts.map(x=>upDraftCard(x,c)).join('')}</div>`:`<div class="glass card empty"><i class="ti ti-file-check"></i><b>No drafts waiting for ${esc(c.name)}</b>New ${upIsShort(c)?'shorts':'videos'} show up here first, so they can be approved before upload.</div>`;
  if(UP.view==='rejected')return rejected.length?`<div class="up-note-bar bad"><i class="ti ti-info-circle"></i>${upCanApprove()?'Videos you did not approve. The manager can fix them and send them for review again.':'These were not approved. Read the note, fix the video (Edit, or delete it and add a new one), then press <b>Send for review again</b>.'}</div><div class="${cls}">${rejected.map(x=>upRejectedCard(x,c)).join('')}</div>`:`<div class="glass card empty"><i class="ti ti-circle-x"></i><b>Nothing here</b>${upIsShort(c)?'Shorts':'Videos'} that are not approved are kept here, so nothing is lost.</div>`;
  if(UP.view==='queue')return ready.length?`<div id="up-list" class="${cls}">${ready.map((x,i)=>upCard(x,i,c)).join('')}</div>`:upEmpty(c);
  return done.length?`<div class="${cls}">${done.map(x=>upHistoryRow(x,c)).join('')}</div>`:'<div class="glass card empty"><i class="ti ti-history"></i><b>Nothing uploaded yet</b>Videos you mark as uploaded show up here.</div>';
}
function upDraftCard(x,c){
  const short=upIsShort(c),noThumb=upKind(x)==='video'&&!short&&!thumbSrc(x.thumbnail_url);
  return `<article class="glass up-tile up-k-${upKind(x)} ${short?'short':''}" tabindex="0" role="button" aria-label="Open ${esc(x.title)}" onclick="upDetail('${x.id}')" onkeydown="if(event.key==='Enter')upDetail('${x.id}')">
    ${upPosterBox(x,c,`<span class="up-flag">Needs approval</span>${noThumb?'<span class="up-warn">No thumbnail yet</span>':''}`)}
    <div class="up-tile-body"><h3>${esc(x.title)}</h3>${upCC(x)}
      <div class="up-tile-foot" onclick="event.stopPropagation()">
        ${upCanApprove()?`<button class="btn btn-primary btn-sm" onclick="upApprove('${x.id}')"><i class="ti ti-check"></i>Approve</button>
        <button class="btn btn-ghost btn-sm" onclick="upReject('${x.id}')"><i class="ti ti-x"></i>Not approve</button>`:`<span class="up-waiting"><i class="ti ti-clock"></i>Waiting for approval</span>`}
        <details class="menu"><summary class="icon-btn" aria-label="Options"><i class="ti ti-dots"></i></summary><div class="menu-pop"><button onclick="upDetail('${x.id}')">Open details</button><button onclick="upEditVideo('${x.id}')">Edit</button><button class="danger" onclick="upDeleteVideo('${x.id}')">Delete</button></div></details></div></div></article>`;
}
function upReviewNote(id){
  const r=UP.review[id];if(!r)return '';
  const extra=[r.audio_path?'voice note':'',r.image_paths?.length?`${r.image_paths.length} image${r.image_paths.length>1?'s':''}`:''].filter(Boolean).join(', ');
  return `<div class="up-review-note"><i class="ti ti-message-exclamation"></i><span>${r.body?esc(r.body.length>140?r.body.slice(0,140)+'…':r.body):''}${extra?`<em>${r.body?' + ':''}${extra}, open to see</em>`:''}</span></div>`;
}
function upRejectedCard(x,c){
  return `<article class="glass up-tile up-k-${upKind(x)} ${upIsShort(c)?'short':''} done" tabindex="0" role="button" aria-label="Open ${esc(x.title)}" onclick="upDetail('${x.id}')" onkeydown="if(event.key==='Enter')upDetail('${x.id}')">
    ${upPosterBox(x,c,'<span class="up-warn">Not approved</span>')}
    <div class="up-tile-body"><h3>${esc(x.title)}</h3>${upCC(x)}${x.reviewed_at?`<small>Not approved ${new Date(x.reviewed_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}</small>`:''}
      ${upReviewNote(x.id)}
      <div class="up-tile-foot" onclick="event.stopPropagation()">
        <button class="btn btn-primary btn-sm" onclick="upBackToDraft('${x.id}')"><i class="ti ti-send"></i>Send for review again</button>
        <button class="btn btn-ghost btn-sm" onclick="upDeleteVideo('${x.id}')" title="Delete"><i class="ti ti-trash"></i></button>
        <details class="menu"><summary class="icon-btn" aria-label="Options"><i class="ti ti-dots"></i></summary><div class="menu-pop"><button onclick="upDetail('${x.id}')">Open details</button><button onclick="upEditVideo('${x.id}')">Edit</button><button class="danger" onclick="upDeleteVideo('${x.id}')">Delete for good</button></div></details></div></div></article>`;
}
async function upSetStatus(id,patch,msg,view){
  const r=await sb.from('upload_videos').update(patch).eq('id',id).select('id');
  if(r.error){toast(r.error.message);return}
  upCloseDialogs();toast(msg);if(view)UP.view=view;renderUploads();
}
async function upApprove(id){
  if(!upCanApprove())return toast('Only the owner can approve videos');
  const v=UP.videos.find(x=>x.id===id),ch=UP.channels.find(k=>k.id===v?.channel_id);
  if(v&&ch&&upKind(v)==='video'&&!upIsShort(ch)&&!thumbSrc(v.thumbnail_url)&&!await confirmDialog('Approve without a thumbnail?','This video has no thumbnail yet. You can add it later from Edit.','Approve anyway',false))return;
  const max=Math.max(0,...UP.videos.filter(v=>v.status==='ready'&&v.channel_id===UP.videos.find(x=>x.id===id)?.channel_id).map(v=>v.position));
  return upSetStatus(id,{status:'ready',position:max+1,reviewed_by:user.id,reviewed_at:new Date().toISOString()},`Approved — the ${upNoun(v)} moved to To upload`);
}


/* ── review comments: text, voice note, images ── */
const UPC_BUCKET='upload-comments';
function upCC(x){const n=UP.cc[x.id]||0;return n?`<small class="up-cc" title="Comments"><i class="ti ti-message-2"></i>${n}</small>`:''}
function upTime(t){return new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}
function upComposer(root,{placeholder='Write a note… you can also paste a screenshot here'}={}){
  const st={imgs:[],audio:null,rec:null,stream:null,timer:null,t0:0};
  root.innerHTML=`<div class="up-cmp"><textarea class="inp" rows="3" placeholder="${esc(placeholder)}"></textarea><div class="up-cmp-att"></div>
    <div class="up-cmp-bar"><label class="btn btn-ghost btn-sm"><i class="ti ti-photo"></i>Add image<input type="file" accept="image/*" multiple hidden></label>
    <button type="button" class="btn btn-ghost btn-sm up-mic"><i class="ti ti-microphone"></i><span>Record voice</span></button></div></div>`;
  const ta=root.querySelector('textarea'),att=root.querySelector('.up-cmp-att'),mic=root.querySelector('.up-mic'),inp=root.querySelector('input[type=file]');
  const draw=()=>{att.innerHTML=st.imgs.map((f,i)=>`<span class="up-chip img"><img src="${f.url}" alt=""><button type="button" data-i="${i}" aria-label="Remove image"><i class="ti ti-x"></i></button></span>`).join('')+(st.audio?`<span class="up-chip aud"><audio controls src="${st.audio.url}"></audio><button type="button" data-a="1" aria-label="Remove voice note"><i class="ti ti-x"></i></button></span>`:'');
    att.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>{URL.revokeObjectURL(st.imgs[b.dataset.i].url);st.imgs.splice(b.dataset.i,1);draw()});
    att.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{URL.revokeObjectURL(st.audio.url);st.audio=null;draw()})};
  const addImgs=files=>{for(const f of files){if(!f.type.startsWith('image/'))continue;if(f.size>8*1024*1024){toast('Each image must be under 8 MB');continue}
    if(st.imgs.length>=6){toast('Up to 6 images per comment');break}st.imgs.push({file:f,url:URL.createObjectURL(f)})}draw()};
  inp.onchange=()=>{addImgs([...inp.files]);inp.value=''};
  ta.addEventListener('paste',e=>{const fs=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));if(fs.length){e.preventDefault();addImgs(fs)}});
  const stopRec=()=>{clearInterval(st.timer);st.stream?.getTracks().forEach(t=>t.stop());st.stream=null;if(st.rec&&st.rec.state!=='inactive')st.rec.stop();mic.classList.remove('rec');mic.querySelector('span').textContent='Record voice'};
  mic.onclick=async()=>{
    if(st.rec&&st.rec.state==='recording'){stopRec();return}
    if(st.audio){toast('Remove the current voice note to record a new one');return}
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){toast('This browser cannot record voice');return}
    try{st.stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch{toast('Microphone is blocked — allow it in the browser');return}
    const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(m=>MediaRecorder.isTypeSupported?.(m))||'';
    const chunks=[];st.rec=new MediaRecorder(st.stream,mime?{mimeType:mime}:undefined);
    st.rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    st.rec.onstop=()=>{const type=st.rec.mimeType||mime||'audio/webm',blob=new Blob(chunks,{type});if(blob.size>15*1024*1024){toast('Voice note is too long');return}if(blob.size)st.audio={blob,url:URL.createObjectURL(blob),type};draw()};
    st.rec.start();st.t0=Date.now();mic.classList.add('rec');
    st.timer=setInterval(()=>{const sec=Math.floor((Date.now()-st.t0)/1000);mic.querySelector('span').textContent=`Stop · ${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`;if(sec>=300)stopRec()},500);
  };
  return {
    has:()=>!!(ta.value.trim()||st.imgs.length||st.audio||st.rec?.state==='recording'),
    stop:stopRec,
    async save(videoId,kind){
      if(st.rec?.state==='recording'){stopRec();await new Promise(r=>setTimeout(r,300))}
      const body=ta.value.trim();if(!body&&!st.imgs.length&&!st.audio)return null;
      const stamp=Date.now(),paths=[];let audio_path=null;
      for(const [i,f] of st.imgs.entries()){const path=`${videoId}/${stamp}-${i}-${f.file.name.replace(/[^\w.-]+/g,'_').slice(-50)||'image.png'}`;
        const r=await sb.storage.from(UPC_BUCKET).upload(path,f.file,{contentType:f.file.type});if(r.error)throw r.error;paths.push(path)}
      if(st.audio){const ext=st.audio.type.includes('mp4')?'m4a':'webm';audio_path=`${videoId}/${stamp}-voice.${ext}`;
        const r=await sb.storage.from(UPC_BUCKET).upload(audio_path,st.audio.blob,{contentType:st.audio.type.split(';')[0]});if(r.error)throw r.error}
      const ins=await sb.from('upload_video_comments').insert({video_id:videoId,author_id:user.id,author_name:profile?.name||'Team',kind,body:body||null,audio_path,image_paths:paths}).select('id');
      if(ins.error)throw ins.error;UP.cc[videoId]=(UP.cc[videoId]||0)+1;return true},
    reset(){ta.value='';st.imgs.forEach(f=>URL.revokeObjectURL(f.url));if(st.audio)URL.revokeObjectURL(st.audio.url);st.imgs=[];st.audio=null;draw()}
  };
}
async function upLoadComments(dl,videoId){
  const box=dl.querySelector('#up-cmt-list');if(!box)return;
  const r=await sb.from('upload_video_comments').select('*').eq('video_id',videoId).order('created_at');
  if(r.error){box.innerHTML=`<p class="err">${esc(r.error.message)}</p>`;return}
  const rows=r.data||[];UP.cc[videoId]=rows.length;
  const allPaths=rows.flatMap(c=>[...(c.image_paths||[]),...(c.audio_path?[c.audio_path]:[])]);
  const urls={};if(allPaths.length){const s=await sb.storage.from(UPC_BUCKET).createSignedUrls(allPaths,3600);(s.data||[]).forEach(o=>{if(o.signedUrl)urls[o.path]=o.signedUrl})}
  const head=dl.querySelector('#up-cmt-count');if(head)head.textContent=rows.length?`(${rows.length})`:'';
  box.innerHTML=rows.length?rows.map(c=>`<article class="up-cmt"><header><b>${esc(c.author_name||'Team')}</b>${c.kind==='review'?'<span class="pill sun">Not approved note</span>':''}<span>${upTime(c.created_at)}</span>${(c.author_id===user.id||profile?.role==='owner')?`<button class="icon-btn" data-del="${c.id}" aria-label="Delete comment"><i class="ti ti-trash"></i></button>`:''}</header>
    ${c.body?`<p>${esc(c.body)}</p>`:''}${c.audio_path&&urls[c.audio_path]?`<audio controls preload="none" src="${esc(urls[c.audio_path])}"></audio>`:''}
    ${(c.image_paths||[]).length?`<div class="up-cmt-imgs">${c.image_paths.map(pa=>urls[pa]?`<a href="${esc(urls[pa])}" target="_blank" rel="noopener noreferrer"><img src="${esc(urls[pa])}" alt="Attached image" loading="lazy"></a>`:'').join('')}</div>`:''}</article>`).join(''):'<p class="up-cmt-empty">No comments yet.</p>';
  box.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
    if(!await confirmDialog('Delete this comment?','The text, voice note and images in it are removed.','Delete'))return;
    const c=rows.find(x=>x.id===b.dataset.del);const d=await sb.from('upload_video_comments').delete().eq('id',b.dataset.del);
    if(d.error){toast(d.error.message);return}
    const files=[...(c.image_paths||[]),...(c.audio_path?[c.audio_path]:[])];if(files.length)sb.storage.from(UPC_BUCKET).remove(files);
    upLoadComments(dl,videoId);drawUploads()});
}
function upInitComments(dl,videoId){
  const host=dl.querySelector('#up-cmt-compose');if(!host)return;
  const comp=upComposer(host,{placeholder:'Add a comment for the team…'});
  dl.addEventListener('close',()=>comp.stop());
  const btn=dl.querySelector('#up-cmt-send'),err=dl.querySelector('#up-cmt-err');
  btn.onclick=async()=>{err.textContent='';if(!comp.has()){err.textContent='Write something, record a voice note or add an image first.';return}
    btn.disabled=true;try{await comp.save(videoId,'comment');comp.reset();toast('Comment posted');await upLoadComments(dl,videoId);drawUploads()}catch(e){err.textContent=e.message||'Could not post the comment'}btn.disabled=false};
  upLoadComments(dl,videoId);
}
function upReject(id){
  if(!upCanApprove())return toast('Only the owner can approve or reject videos');
  const x=UP.videos.find(v=>v.id===id);if(!x)return;
  dialog(`<form><h2>Not approve this video</h2><p class="dlg-sub">${esc(x.title)}</p>
    <div class="fld"><span>Why? (optional)</span><div id="rj-cmp"></div><span class="hint">Your manager will see this note on the video. Type it, record your voice, or add screenshots.</span></div>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger" type="submit"><i class="ti ti-x"></i>Not approve</button></footer></form>`,d=>{
    const comp=upComposer(d.querySelector('#rj-cmp'),{placeholder:'What should be fixed? (you can leave this empty)'});
    d.addEventListener('close',()=>comp.stop());
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const err=d.querySelector('.err'),btn=d.querySelector('[type=submit]');btn.disabled=true;err.textContent='';
      const r=await sb.from('upload_videos').update({status:'not_approved',reviewed_by:user.id,reviewed_at:new Date().toISOString()}).eq('id',id).select('id');
      if(r.error){err.textContent=r.error.message;btn.disabled=false;return}
      let note='Moved to Not approved';
      try{await comp.save(id,'review')}catch(ex){note='Moved to Not approved, but the note was not saved — add it from the video details'}
      upCloseDialogs();toast(note);UP.view='rejected';renderUploads()};
  });
}
function upBackToDraft(id){return upSetStatus(id,{status:'draft',reviewed_by:null,reviewed_at:null},'Sent for review again','draft')}
function upEmpty(c){return `<div class="glass card empty"><i class="ti ti-cloud-upload"></i><b>Nothing waiting for ${esc(c.name)}</b>Add a finished video, a community post or a poll. It goes to Draft for approval first.<div style="margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn btn-primary" onclick="upEditVideo()"><i class="ti ti-plus"></i>Add video</button><button class="btn btn-ghost" onclick="upEditPost(null,'post')"><i class="ti ti-message-2"></i>Add post</button><button class="btn btn-ghost" onclick="upEditPost(null,'poll')"><i class="ti ti-chart-bar"></i>Add poll</button></div></div>`}
function upSelect(id){UP.tab=id;localStorage.setItem('sa-upload-tab',id);const c=UP.channels.find(k=>k.id===id);UP.view=c&&UP.videos.some(v=>v.channel_id===id&&v.status==='draft')?'draft':'queue';drawUploads()}

/* ── tiles (small cards) + detail view ── */
function upPoster(x,c){
  // The thumbnail if there is one; otherwise Google Drive's own preview frame of the video.
  const t=c.format==='short'?null:thumbSrc(x.thumbnail_url);if(t)return t;
  const d=driveInfo(x.drive_url);return d?.drive&&!d.folder?`https://drive.google.com/thumbnail?id=${d.id}&sz=w640`:null;
}
function upCard(x,i,c){
  const first=i===0,short=c.format==='short',noThumb=upKind(x)==='video'&&!short&&!thumbSrc(x.thumbnail_url),vid=upKind(x)==='video';
  return `<article class="glass up-tile up-k-${upKind(x)} ${first?'first':''} ${short?'short':''}" data-id="${x.id}" tabindex="0" role="button" aria-label="Open ${esc(x.title)}" onclick="upDetail('${x.id}')" onkeydown="if(event.key==='Enter')upDetail('${x.id}')">
    ${upPosterBox(x,c,`<span class="up-badge">${i+1}</span>${first?`<span class="up-flag">Next ${vid?'to upload':'to post'}</span>`:''}${noThumb?'<span class="up-warn">No thumbnail yet</span>':''}`)}
    <div class="up-tile-body"><h3>${esc(x.title)}</h3>${upCC(x)}
      <div class="up-tile-foot" onclick="event.stopPropagation()"><span class="up-grip" title="Drag to change the order"><i class="ti ti-grip-vertical"></i></span>
        <button class="btn btn-primary btn-sm" onclick="upMarkUploaded('${x.id}')"><i class="ti ti-check"></i>${vid?'Mark uploaded':'Mark posted'}</button>
        <details class="menu"><summary class="icon-btn" aria-label="Options"><i class="ti ti-dots"></i></summary><div class="menu-pop"><button onclick="upDetail('${x.id}')">Open details</button><button onclick="upEditVideo('${x.id}')">Edit</button><button onclick="upMove('${x.id}',-1)">Move earlier</button><button onclick="upMove('${x.id}',1)">Move later</button><button class="danger" onclick="upDeleteVideo('${x.id}')">Delete</button></div></details></div></div></article>`;
}
function upHistoryRow(x,c){
  const yt=ytLink(x.youtube_url),vid=upKind(x)==='video';
  return `<article class="glass up-tile up-k-${upKind(x)} done ${c.format==='short'?'short':''}" tabindex="0" role="button" aria-label="Open ${esc(x.title)}" onclick="upDetail('${x.id}')" onkeydown="if(event.key==='Enter')upDetail('${x.id}')">
    ${upPosterBox(x,c,'<span class="up-badge ok"><i class="ti ti-check"></i></span>')}
    <div class="up-tile-body"><h3>${esc(x.title)}</h3>${upCC(x)}<small>${vid?'Uploaded':'Posted'} ${x.uploaded_at?new Date(x.uploaded_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):''}</small>
      <div class="up-tile-foot" onclick="event.stopPropagation()">${yt?`<a class="btn btn-ghost btn-sm" href="${esc(yt)}" target="_blank" rel="noopener noreferrer"><i class="ti ti-brand-youtube"></i>${vid?'Watch':'Open'}</a>`:'<span></span>'}
        <details class="menu"><summary class="icon-btn" aria-label="Options"><i class="ti ti-dots"></i></summary><div class="menu-pop"><button onclick="upDetail('${x.id}')">Open details</button><button onclick="upEditVideo('${x.id}')">Edit</button><button onclick="upBackToQueue('${x.id}')">Put back in queue</button><button class="danger" onclick="upDeleteVideo('${x.id}')">Delete</button></div></details></div></div></article>`;
}
function upDetail(id){
  const x=UP.videos.find(v=>v.id===id);if(!x)return;
  if(upKind(x)!=='video')return upPostDetail(x);
  const c=UP.channels.find(k=>k.id===x.channel_id)||upChannel(),short=c.format==='short',ready=x.status==='ready',draft=x.status==='draft',rej=x.status==='not_approved';
  const d=driveInfo(x.drive_url),pv=drivePreview(d),ts=short?null:thumbSrc(x.thumbnail_url),yt=ytLink(x.youtube_url);
  const pos=ready?upList('ready').findIndex(v=>v.id===id)+1:0;
  const video=`<div class="up-block"><div class="up-label"><span>Video</span>${d?`<a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">Open in Drive</a>`:''}${d?.drive&&!d.folder?`<a href="${esc(driveDownload(d))}" target="_blank" rel="noopener noreferrer">Download</a>`:''}</div>
    <div class="up-frame ${short?'tall':''}">${pv?`<iframe src="${esc(pv)}" allow="autoplay; fullscreen" allowfullscreen referrerpolicy="no-referrer"></iframe>`:d?`<a class="up-play" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer"><i class="ti ti-external-link"></i><span>Open video link</span></a>`:'<div class="up-missing">No video link yet</div>'}</div></div>`;
  const thumb=short?'':`<div class="up-block"><div class="up-label"><span>Thumbnail</span>${x.thumbnail_url&&upHttps(x.thumbnail_url)?`<a href="${esc(thumbDownload(x.thumbnail_url,x.title+'.png'))}" target="_blank" rel="noopener noreferrer">Download</a>`:''}</div>
    <div class="up-frame">${ts?`<img src="${esc(ts)}" alt="Thumbnail for ${esc(x.title)}" referrerpolicy="no-referrer">`:x.thumbnail_url&&upHttps(x.thumbnail_url)?`<a class="up-play" href="${esc(upHttps(x.thumbnail_url))}" target="_blank" rel="noopener noreferrer"><i class="ti ti-photo"></i><span>Open thumbnail</span></a>`:'<div class="up-missing">No thumbnail yet</div>'}</div></div>`;
  dialog(`<div class="dlg-body up-detail">
    <header class="up-detail-head"><div><div class="up-detail-meta">${esc(c.name)}${draft?' — waiting for approval':rej?' — not approved':ready?` — number ${pos} in the queue`:` — uploaded ${x.uploaded_at?new Date(x.uploaded_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):''}`}</div><h2>${esc(x.title)}</h2></div><button class="icon-btn" data-close aria-label="Close"><i class="ti ti-x"></i></button></header>
    <div class="up-body ${short?'short':''}">
      <div class="up-media">${video}${thumb}</div>
      <div class="up-text">
        <div class="up-col">
          <div class="up-block"><div class="up-label"><span>Title</span><button onclick="upCopy('${x.id}','title')"><i class="ti ti-copy"></i>Copy</button></div><div class="up-copybox">${esc(x.title)}<small>${[...x.title].length} characters</small></div></div>
          ${x.notes?`<div class="up-block"><div class="up-label"><span>Notes</span></div><div class="up-note">${esc(x.notes)}</div></div>`:''}
        </div>
        <div class="up-block"><div class="up-label"><span>Description</span><button onclick="upCopy('${x.id}','description')"><i class="ti ti-copy"></i>Copy</button></div><div class="up-copybox desc">${x.description?esc(x.description):'<em>No description yet</em>'}</div></div>
      </div>
    </div>
    <section class="up-cmts"><h3>Comments <small id="up-cmt-count"></small></h3><div id="up-cmt-list"><div class="spin" style="margin:12px auto"></div></div><div id="up-cmt-compose"></div><p class="err" id="up-cmt-err" role="alert"></p><button type="button" class="btn btn-primary btn-sm" id="up-cmt-send"><i class="ti ti-send"></i>Post comment</button></section>
    <footer>${yt?`<a class="btn btn-ghost" href="${esc(yt)}" target="_blank" rel="noopener noreferrer" style="margin-right:auto"><i class="ti ti-brand-youtube"></i>Watch on YouTube</a>`:''}<button class="btn btn-ghost" onclick="upEditVideo('${x.id}')"><i class="ti ti-pencil"></i>Edit</button>${draft?(upCanApprove()?`<button class="btn btn-ghost" onclick="upReject('${x.id}')"><i class="ti ti-x"></i>Not approve</button><button class="btn btn-primary" onclick="upApprove('${x.id}')"><i class="ti ti-check"></i>Approve</button>`:`<span class="up-waiting"><i class="ti ti-clock"></i>Waiting for the owner's approval</span>`):rej?`<button class="btn btn-ghost" onclick="upDeleteVideo('${x.id}')"><i class="ti ti-trash"></i>Delete</button><button class="btn btn-primary" onclick="upBackToDraft('${x.id}')"><i class="ti ti-send"></i>Send for review again</button>`:ready?`<button class="btn btn-primary" onclick="upMarkUploaded('${x.id}')"><i class="ti ti-check"></i>Mark uploaded</button>`:`<button class="btn btn-ghost" onclick="upBackToQueue('${x.id}')">Put back in queue</button>`}</footer></div>`,dl=>{
    dl.classList.add('wide');dl.addEventListener('click',e=>{if(e.target===dl)dl.close()});upInitComments(dl,x.id);
  });
}
function upCloseDialogs(){document.querySelectorAll('dialog[open]').forEach(d=>d.close())}

/* ── ordering ── */
async function upSaveOrder(ids){
  ids.forEach((id,i)=>{const v=UP.videos.find(x=>x.id===id);if(v)v.position=i+1});drawUploads();
  const res=await Promise.all(ids.map((id,i)=>sb.from('upload_videos').update({position:i+1}).eq('id',id)));
  const err=res.find(r=>r.error);if(err){toast(err.error.message);renderUploads()}
}
function upMove(id,dir){const ids=upList('ready').map(x=>x.id),i=ids.indexOf(id),j=i+dir;if(i<0||j<0||j>=ids.length)return;[ids[i],ids[j]]=[ids[j],ids[i]];upSaveOrder(ids)}
function upBindDrag(){
  const list=$('#up-list');if(!list)return;
  list.querySelectorAll('.up-tile[data-id]').forEach(el=>{
    const grip=el.querySelector('.up-grip');
    if(grip){grip.addEventListener('mousedown',()=>{el.draggable=true});grip.addEventListener('click',e=>e.stopPropagation())}
    el.addEventListener('dragstart',e=>{UP.drag=el.dataset.id;el.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',el.dataset.id)});
    el.addEventListener('dragend',()=>{UP.drag=null;el.draggable=false;list.querySelectorAll('.dragging,.drop').forEach(n=>n.classList.remove('dragging','drop'))});
    el.addEventListener('dragover',e=>{if(!UP.drag||UP.drag===el.dataset.id)return;e.preventDefault();list.querySelectorAll('.drop').forEach(n=>n.classList.remove('drop'));el.classList.add('drop')});
    el.addEventListener('drop',e=>{e.preventDefault();const from=UP.drag,to=el.dataset.id;if(!from||from===to)return;const ids=upList('ready').map(x=>x.id);const fi=ids.indexOf(from),ti=ids.indexOf(to);ids.splice(fi,1);ids.splice(ti,0,from);upSaveOrder(ids)});
  });
}

/* ── video actions ── */
function upMarkUploaded(id){
  const x=UP.videos.find(v=>v.id===id);if(!x)return;
  const vid=upKind(x)==='video';
  dialog(`<form><h2>${vid?'Mark as uploaded':'Mark as posted'}</h2><p class="dlg-sub">${esc(x.title)}</p>
    <label class="fld"><span>YouTube link (optional)</span><input class="inp" name="yt" type="url" placeholder="${vid?'https://youtu.be/…':'https://www.youtube.com/post/…'}" value="${esc(x.youtube_url||'')}"><span class="hint">Paste the published ${vid?'video':upNoun(x)} link so it’s easy to find later.</span></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit"><i class="ti ti-check"></i>${vid?'Mark uploaded':'Mark posted'}</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const raw=d.querySelector('[name=yt]').value.trim(),yt=raw?ytLink(raw):null,err=d.querySelector('.err');
      if(raw&&!yt){err.textContent='That doesn’t look like a YouTube link.';return}
      const r=await sb.from('upload_videos').update({status:'uploaded',uploaded_at:new Date().toISOString(),uploaded_by:user.id,youtube_url:yt}).eq('id',id).select('id');
      if(r.error){err.textContent=r.error.message;return}upCloseDialogs();toast('Moved to history');renderUploads()};
  });
}
async function upBackToQueue(id){
  const max=Math.max(0,...upList('ready').map(x=>x.position));
  const r=await sb.from('upload_videos').update({status:'ready',uploaded_at:null,uploaded_by:null,position:max+1}).eq('id',id);
  if(r.error){toast(r.error.message);return}upCloseDialogs();toast('Back in the queue');UP.view='queue';renderUploads();
}
async function upDeleteVideo(id){
  const x=UP.videos.find(v=>v.id===id);if(!x)return;
  if(!await confirmDialog(`Delete this ${upNoun(x)}?`,`“${esc(x.title)}” is removed from the board.${upKind(x)==='video'?' The file in Google Drive is not touched.':''}`,'Delete'))return;
  const r=await sb.from('upload_videos').delete().eq('id',id);if(r.error){toast(r.error.message);return}upCloseDialogs();toast('Entry deleted');renderUploads();
}
function upEditVideo(id){
  const c=upChannel();if(!c){toast('Add a channel first');return}
  const x=id?UP.videos.find(v=>v.id===id):{};if(id&&!x)return;
  if(id&&upKind(x)!=='video')return upEditPost(id,upKind(x));
  const ch=id?UP.channels.find(k=>k.id===x.channel_id)||c:c,short=ch.format==='short';
  let thumbUrl=x.thumbnail_url||'';
  dialog(`<form><h2>${id?'Edit video':'Add video'}</h2><p class="dlg-sub">${esc(ch.name)} — ${short?'Shorts need a video, title and description.':'video, thumbnail, title and description.'}</p>
    <label class="fld"><span>Title</span><input class="inp" name="title" required maxlength="200" value="${esc(x.title||'')}"><span class="hint" id="t-count"></span></label>
    <label class="fld"><span>Google Drive link to the video</span><input class="inp" name="drive_url" type="url" placeholder="https://drive.google.com/file/d/…" value="${esc(x.drive_url||'')}"><span class="hint">Share the file as “Anyone with the link” so the preview plays for the whole team.</span></label>
    ${short?'':`<div class="fld"><span>Thumbnail</span><div class="up-thumb-pick"><div class="up-thumb-prev" id="th-prev">${thumbSrc(thumbUrl)?`<img src="${esc(thumbSrc(thumbUrl))}" alt="" referrerpolicy="no-referrer">`:'<i class="ti ti-photo"></i>'}</div><div style="flex:1;min-width:0"><label class="btn btn-ghost btn-sm">Upload image<input type="file" accept="image/png,image/jpeg,image/webp" hidden id="th-file"></label><input class="inp" name="thumbnail_url" type="url" placeholder="or paste an image / Drive link" value="${esc(thumbUrl)}" style="margin-top:8px"></div></div></div>`}
    <label class="fld"><span>Description</span><textarea class="inp" name="description" rows="7">${esc(x.description||'')}</textarea></label>
    <label class="fld"><span>Notes (optional)</span><input class="inp" name="notes" value="${esc(x.notes||'')}" placeholder="Tags, pinned comment, anything the uploader should know"></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">${id?'Save changes':'Add video'}</button></footer></form>`,d=>{
    const f=d.querySelector('form'),err=d.querySelector('.err'),tc=d.querySelector('#t-count');
    const cnt=()=>{const n=[...f.title.value].length;tc.textContent=`${n} characters${n>100?' — YouTube allows 100':''}`};f.title.oninput=cnt;cnt();
    const file=d.querySelector('#th-file');
    if(file)file.onchange=async()=>{const img=file.files[0];if(!img)return;if(img.size>5*1024*1024){err.textContent='Thumbnail must be under 5 MB.';return}
      err.textContent='Uploading thumbnail…';const path=`${ch.id}/${Date.now()}-${img.name.replace(/[^\w.-]+/g,'_').slice(-60)}`;
      const up=await sb.storage.from('upload-thumbnails').upload(path,img,{contentType:img.type,upsert:false});
      if(up.error){err.textContent=up.error.message;return}
      thumbUrl=sb.storage.from('upload-thumbnails').getPublicUrl(path).data.publicUrl;f.thumbnail_url.value=thumbUrl;d.querySelector('#th-prev').innerHTML=`<img src="${esc(thumbUrl)}" alt="">`;err.textContent=''};
    f.onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(f));
      const drive=fd.drive_url.trim(),th=(fd.thumbnail_url||'').trim();
      if(drive&&!upHttps(drive)){err.textContent='The video link must start with https://';return}
      if(th&&!upHttps(th)){err.textContent='The thumbnail link must start with https://';return}
      const row={title:fd.title.trim(),description:fd.description.trim()||null,drive_url:drive||null,thumbnail_url:short?null:(th||null),notes:fd.notes.trim()||null};
      let r;if(id)r=await sb.from('upload_videos').update(row).eq('id',id).select('id');
      else{const st='draft';const max=Math.max(0,...UP.videos.filter(v=>v.channel_id===ch.id&&v.status===st).map(v=>v.position));r=await sb.from('upload_videos').insert({...row,status:st,channel_id:ch.id,position:max+1,created_by:user.id}).select('id')}
      if(r.error){err.textContent=r.error.message;return}upCloseDialogs();toast(id?'Changes saved':'Added to Draft — waiting for approval');UP.view=id?UP.view:'draft';renderUploads()};
  });
}

/* ── community posts and polls ── */
function upPostDetail(x){
  const c=UP.channels.find(k=>k.id===x.channel_id)||upChannel(),k=upKind(x),poll=k==='poll';
  const ready=x.status==='ready',draft=x.status==='draft',rej=x.status==='not_approved',yt=ytLink(x.youtube_url);
  const pos=ready?upList('ready').findIndex(v=>v.id===x.id)+1:0,imgs=upImages(x),img=imgs.length?thumbSrc(imgs[0]):null;
  const state=draft?' — waiting for approval':rej?' — not approved':ready?` — number ${pos} in the queue`:` — posted ${x.uploaded_at?new Date(x.uploaded_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):''}`;
  const opts=poll?`<div class="up-block"><div class="up-label"><span>Options</span></div><ol class="up-poll-opts">${(x.poll_options||[]).map((o,i)=>`<li><span>${esc(o)}</span><button type="button" title="Copy" onclick="upCopyText(UP.videos.find(v=>v.id==='${x.id}').poll_options[${i}],'Option ${i+1} copied')"><i class="ti ti-copy"></i></button></li>`).join('')}</ol></div>`:'';
  dialog(`<div class="dlg-body up-detail">
    <header class="up-detail-head"><div><div class="up-detail-meta"><i class="ti ${UP_KINDS[k].i}"></i> ${UP_KINDS[k].n} · ${esc(c.name)}${state}</div><h2>${esc(x.title)}</h2></div><button class="icon-btn" data-close aria-label="Close"><i class="ti ti-x"></i></button></header>
    <div class="up-body ${img?'':'noimg'}">
      ${img?`<div class="up-media"><div class="up-block"><div class="up-label"><span>${imgs.length>1?`Images (${imgs.length})`:'Image'}</span></div>
        <div class="up-gallery ${imgs.length>1?'multi':''}">${imgs.map((u,i)=>`<figure><img src="${esc(thumbSrc(u)||u)}" alt="Image ${i+1}" referrerpolicy="no-referrer" loading="lazy"><figcaption>${imgs.length>1?`<b>${i+1}</b>`:''}<a href="${esc(thumbDownload(u,`${x.title} ${i+1}.png`))}" target="_blank" rel="noopener noreferrer"><i class="ti ti-download"></i>Download</a></figcaption></figure>`).join('')}</div></div></div>`:''}
      <div class="up-text">
        ${poll?`<div class="up-block"><div class="up-label"><span>Question</span><button onclick="upCopy('${x.id}','title')"><i class="ti ti-copy"></i>Copy</button></div><div class="up-copybox">${esc(x.title)}</div></div>${opts}`:''}
        ${x.description||!poll?`<div class="up-block"><div class="up-label"><span>${poll?'Extra text':'Post text'}</span><button onclick="upCopy('${x.id}','description')"><i class="ti ti-copy"></i>Copy</button></div><div class="up-copybox desc">${x.description?esc(x.description):'<em>No text yet</em>'}</div></div>`:''}
        ${x.notes?`<div class="up-block"><div class="up-label"><span>Notes</span></div><div class="up-note">${esc(x.notes)}</div></div>`:''}
      </div>
    </div>
    <section class="up-cmts"><h3>Comments <small id="up-cmt-count"></small></h3><div id="up-cmt-list"><div class="spin" style="margin:12px auto"></div></div><div id="up-cmt-compose"></div><p class="err" id="up-cmt-err" role="alert"></p><button type="button" class="btn btn-primary btn-sm" id="up-cmt-send"><i class="ti ti-send"></i>Post comment</button></section>
    <footer>${yt?`<a class="btn btn-ghost" href="${esc(yt)}" target="_blank" rel="noopener noreferrer" style="margin-right:auto"><i class="ti ti-brand-youtube"></i>Open on YouTube</a>`:''}<button class="btn btn-ghost" onclick="upEditPost('${x.id}','${k}')"><i class="ti ti-pencil"></i>Edit</button>${draft?(upCanApprove()?`<button class="btn btn-ghost" onclick="upReject('${x.id}')"><i class="ti ti-x"></i>Not approve</button><button class="btn btn-primary" onclick="upApprove('${x.id}')"><i class="ti ti-check"></i>Approve</button>`:`<span class="up-waiting"><i class="ti ti-clock"></i>Waiting for the owner's approval</span>`):rej?`<button class="btn btn-ghost" onclick="upDeleteVideo('${x.id}')"><i class="ti ti-trash"></i>Delete</button><button class="btn btn-primary" onclick="upBackToDraft('${x.id}')"><i class="ti ti-send"></i>Send for review again</button>`:ready?`<button class="btn btn-primary" onclick="upMarkUploaded('${x.id}')"><i class="ti ti-check"></i>Mark posted</button>`:`<button class="btn btn-ghost" onclick="upBackToQueue('${x.id}')">Put back in queue</button>`}</footer></div>`,dl=>{
    dl.classList.add('wide');dl.addEventListener('click',e=>{if(e.target===dl)dl.close()});upInitComments(dl,x.id);
  });
}
async function upCopyText(text,msg){try{await navigator.clipboard.writeText(text)}catch{const t=document.createElement('textarea');t.value=text;document.body.append(t);t.select();document.execCommand('copy');t.remove()}toast(msg||'Copied')}
function upEditPost(id,kind){
  const c=upChannel();if(!c){toast('Add a channel first');return}
  const x=id?UP.videos.find(v=>v.id===id):{};if(id&&!x)return;
  const ch=id?UP.channels.find(k=>k.id===x.channel_id)||c:c,poll=kind==='poll';
  let img=x.thumbnail_url||'',imgs=poll?[]:upImages(x).slice(0,10);
  const opts=(x.poll_options&&x.poll_options.length?x.poll_options:['','']).slice(0,4);
  const optRow=(v,i)=>`<div class="up-opt"><input class="inp" name="opt" maxlength="65" placeholder="Option ${i+1}" value="${esc(v)}"><button type="button" class="icon-btn" aria-label="Remove option" onclick="upOptRemove(this)"><i class="ti ti-x"></i></button></div>`;
  dialog(`<form><h2>${id?'Edit':'New'} ${poll?'poll':'community post'}</h2><p class="dlg-sub">${esc(ch.name)} — it goes to Draft first and is published after the owner approves it.</p>
    ${poll?`<label class="fld"><span>Question</span><input class="inp" name="question" required maxlength="200" value="${esc(x.title||'')}"></label>
    <div class="fld"><span>Options (2 to 4, up to 65 characters each)</span><div class="up-opts" id="up-opts">${opts.map(optRow).join('')}</div><button type="button" class="btn btn-ghost btn-sm" id="up-opt-add" style="justify-self:start"><i class="ti ti-plus"></i>Add option</button></div>
    <label class="fld"><span>Extra text (optional)</span><textarea class="inp" name="text" rows="3">${esc(x.description||'')}</textarea></label>`
    :`<label class="fld"><span>Post text</span><textarea class="inp" name="text" rows="8" required>${esc(x.description||'')}</textarea><span class="hint" id="p-count"></span></label>`}
    ${poll?'':`<div class="fld"><span>Images (optional, up to 10)</span><div class="up-imgpick" id="pi-list"></div>
      <div class="up-imgpick-add"><label class="btn btn-ghost btn-sm"><i class="ti ti-upload"></i>Upload images<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden id="pi-files"></label><input class="inp" id="pi-link" type="url" placeholder="or paste an image / Drive link"><button type="button" class="btn btn-ghost btn-sm" id="pi-addlink">Add</button></div>
      <span class="hint">JPG, PNG, GIF or WEBP, up to 16 MB each. Square (1:1) looks best on YouTube.</span></div>`}
    ${poll?`<div class="fld"><span>Image (optional)</span><div class="up-thumb-pick"><div class="up-thumb-prev" id="pi-prev">${thumbSrc(img)?`<img src="${esc(thumbSrc(img))}" alt="" referrerpolicy="no-referrer">`:'<i class="ti ti-photo"></i>'}</div><div style="flex:1;min-width:0"><label class="btn btn-ghost btn-sm">Upload image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden id="pi-file"></label><input class="inp" name="image_url" type="url" placeholder="or paste an image / Drive link" value="${esc(img)}" style="margin-top:8px"></div></div></div>`:''}
    <label class="fld"><span>Notes (optional)</span><input class="inp" name="notes" value="${esc(x.notes||'')}" placeholder="When to post it, anything the poster should know"></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">${id?'Save changes':'Add to Draft'}</button></footer></form>`,d=>{
    const f=d.querySelector('form'),err=d.querySelector('.err');
    if(!poll){const pc=d.querySelector('#p-count');const cnt=()=>{pc.textContent=`${[...f.text.value].length} characters`};f.text.oninput=cnt;cnt()}
    const add=d.querySelector('#up-opt-add');
    if(add){const box=d.querySelector('#up-opts');const sync=()=>{add.hidden=box.children.length>=4;box.querySelectorAll('.up-opt button').forEach(b=>b.disabled=box.children.length<=2)};sync();
      add.onclick=()=>{if(box.children.length>=4)return;box.insertAdjacentHTML('beforeend',optRow('',box.children.length));sync();box.lastElementChild.querySelector('input').focus()};
      box.addEventListener('upopt',sync)}
    const upImg=async im=>{const path=`${ch.id}/${Date.now()}-${Math.random().toString(36).slice(2,6)}-${im.name.replace(/[^\w.-]+/g,'_').slice(-60)}`;
      const up=await sb.storage.from('upload-thumbnails').upload(path,im,{contentType:im.type,upsert:false});
      if(up.error)throw up.error;return sb.storage.from('upload-thumbnails').getPublicUrl(path).data.publicUrl};
    const list=d.querySelector('#pi-list');
    const drawImgs=()=>{if(!list)return;list.innerHTML=imgs.map((u,i)=>`<figure><img src="${esc(thumbSrc(u)||u)}" alt="" referrerpolicy="no-referrer"><b>${i+1}</b><button type="button" aria-label="Remove image ${i+1}" data-i="${i}"><i class="ti ti-x"></i></button></figure>`).join('')||'<span class="hint">No images yet</span>';
      list.querySelectorAll('button[data-i]').forEach(b=>b.onclick=()=>{imgs.splice(Number(b.dataset.i),1);drawImgs()})};
    drawImgs();
    const many=d.querySelector('#pi-files');
    if(many)many.onchange=async()=>{const files=[...many.files];many.value='';if(!files.length)return;
      if(imgs.length+files.length>10){err.textContent=`A post can have up to 10 images. You can add ${10-imgs.length} more.`;return}
      const bad=files.find(f=>f.size>16*1024*1024);if(bad){err.textContent=`${bad.name} is over 16 MB.`;return}
      for(const [i,f] of files.entries()){err.textContent=`Uploading image ${i+1} of ${files.length}…`;try{imgs.push(await upImg(f));drawImgs()}catch(e2){err.textContent=e2.message;return}}
      err.textContent=''};
    const addLink=d.querySelector('#pi-addlink');
    if(addLink)addLink.onclick=()=>{const v=d.querySelector('#pi-link').value.trim();if(!v)return;if(!upHttps(v)){err.textContent='The image link must start with https://';return}if(imgs.length>=10){err.textContent='A post can have up to 10 images.';return}imgs.push(v);d.querySelector('#pi-link').value='';err.textContent='';drawImgs()};
    const file=d.querySelector('#pi-file');
    if(file)file.onchange=async()=>{const im=file.files[0];if(!im)return;if(im.size>5*1024*1024){err.textContent='The image must be under 5 MB.';return}
      err.textContent='Uploading image…';const path=`${ch.id}/${Date.now()}-${im.name.replace(/[^\w.-]+/g,'_').slice(-60)}`;
      const up=await sb.storage.from('upload-thumbnails').upload(path,im,{contentType:im.type,upsert:false});
      if(up.error){err.textContent=up.error.message;return}
      img=sb.storage.from('upload-thumbnails').getPublicUrl(path).data.publicUrl;f.image_url.value=img;d.querySelector('#pi-prev').innerHTML=`<img src="${esc(img)}" alt="">`;err.textContent=''};
    f.onsubmit=async e=>{e.preventDefault();
      const text=(f.text?.value||'').trim(),image=(f.image_url?.value||'').trim(),notes=f.notes.value.trim();
      if(image&&!upHttps(image)){err.textContent='The image link must start with https://';return}
      let row;
      if(poll){const q=f.question.value.trim(),o=[...f.querySelectorAll('input[name=opt]')].map(i=>i.value.trim()).filter(Boolean);
        if(!q){err.textContent='Write the question.';return}if(o.length<2){err.textContent='A poll needs at least 2 options.';return}
        if(new Set(o.map(v=>v.toLowerCase())).size!==o.length){err.textContent='Two options are the same.';return}
        row={kind:'poll',title:q,poll_options:o.slice(0,4),description:text||null,thumbnail_url:image||null,image_urls:null,notes:notes||null,drive_url:null}}
      else{if(!text){err.textContent='Write the post text.';return}
        const first=text.split('\n').find(l=>l.trim())||text;row={kind:'post',title:[...first.trim()].slice(0,90).join('')+([...first.trim()].length>90?'…':''),description:text,image_urls:imgs.length?imgs.slice(0,10):null,thumbnail_url:imgs[0]||null,notes:notes||null,poll_options:null,drive_url:null}}
      let r;if(id)r=await sb.from('upload_videos').update(row).eq('id',id).select('id');
      else{const max=Math.max(0,...UP.videos.filter(v=>v.channel_id===ch.id&&v.status==='draft').map(v=>v.position));r=await sb.from('upload_videos').insert({...row,status:'draft',channel_id:ch.id,position:max+1,created_by:user.id}).select('id')}
      if(r.error){err.textContent=r.error.message;return}upCloseDialogs();toast(id?'Changes saved':`${poll?'Poll':'Post'} added to Draft — waiting for approval`);UP.view=id?UP.view:'draft';renderUploads()};
  });
}
function upOptRemove(btn){const box=btn.closest('.up-opts');if(box.children.length<=2)return;btn.closest('.up-opt').remove();box.querySelectorAll('input[name=opt]').forEach((i,n)=>i.placeholder=`Option ${n+1}`);box.dispatchEvent(new Event('upopt'))}

/* ── channel tabs ── */
function upTeamLabel(c){
  const ids=UP.members.filter(m=>m.channel_id===c.id).map(m=>m.user_id);
  const names=UP.staff.filter(p=>ids.includes(p.id)).map(p=>esc(p.name.split(' ')[0]));
  return `<span class="up-team" title="Who can see this channel besides you"><i class="ti ti-users"></i>${names.length?names.join(', '):'Only you'}</span>`;
}
async function upSaveMembers(channelId,picked){
  const now=UP.members.filter(m=>m.channel_id===channelId).map(m=>m.user_id);
  const add=picked.filter(id=>!now.includes(id)),drop=now.filter(id=>!picked.includes(id));
  if(add.length){const r=await sb.from('upload_channel_members').insert(add.map(user_id=>({channel_id:channelId,user_id})));if(r.error)return r.error.message}
  if(drop.length){const r=await sb.from('upload_channel_members').delete().eq('channel_id',channelId).in('user_id',drop);if(r.error)return r.error.message}
  return null;
}
function upEditChannel(id){
  const c=id?UP.channels.find(x=>x.id===id):{};let photo=c.photo_url||null;
  dialog(`<form><h2>${id?'Edit channel':'Add channel'}</h2><p class="dlg-sub">Each channel gets its own tab and its own queue.</p>
    <div class="photo-pick"><span id="ph">${photo?`<img class="avatar" src="${esc(photo)}" style="width:56px;height:56px">`:`<div class="avatar" style="width:56px;height:56px;background:${esc(c.color||'#0E7C74')}">${esc(c.name?.[0]||'?')}</div>`}</span><label class="btn btn-ghost btn-sm">Choose logo<input type="file" accept="image/*" hidden id="ph-in"></label></div>
    <label class="fld"><span>Channel name</span><input class="inp" name="name" required maxlength="60" value="${esc(c.name||'')}"></label>
    <label class="fld"><span>Type of videos</span><select class="inp" name="format"><option value="long">Long videos (video, thumbnail, title, description)</option><option value="short" ${c.format==='short'?'selected':''}>Shorts (video, title, description)</option></select></label>
    <label class="fld"><span>YouTube channel link (optional)</span><input class="inp" name="youtube_url" type="url" value="${esc(c.youtube_url||'')}" placeholder="https://www.youtube.com/@…"></label>
    ${isOwner()?`<div class="fld"><span>Who can see this channel</span><div class="up-members">${UP.staff.length?UP.staff.map(p=>`<label class="chk"><input type="checkbox" name="member" value="${p.id}" ${id&&UP.members.some(m=>m.channel_id===id&&m.user_id===p.id)?'checked':''}><span>${esc(p.name)}</span><small>${esc(p.role)}</small></label>`).join(''):'<small class="hint">No managers yet.</small>'}</div><small class="hint">You always see every channel. Managers see only the channels ticked for them.</small></div>`:''}
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">${id?'Save channel':'Add channel'}</button></footer></form>`,d=>{
    d.querySelector('#ph-in').onchange=async e=>{const file=e.target.files[0];if(!file)return;const url=await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(file)});photo=await resizeImage(url,128);d.querySelector('#ph').innerHTML=`<img class="avatar" src="${photo}" style="width:56px;height:56px">`};
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(e.target)),err=d.querySelector('.err');
      const yt=fd.youtube_url.trim();if(yt&&!ytLink(yt)){err.textContent='That doesn’t look like a YouTube link.';return}
      const row={name:fd.name.trim(),format:fd.format,youtube_url:yt||null,photo_url:photo};
      let r;if(id)r=await sb.from('upload_channels').update(row).eq('id',id).select('id');
      else r=await sb.from('upload_channels').insert({...row,position:Math.max(0,...UP.channels.map(x=>x.position))+1,created_by:user.id}).select('id');
      if(r.error){err.textContent=r.error.message;return}if(!id&&r.data?.[0]){UP.tab=r.data[0].id;localStorage.setItem('sa-upload-tab',UP.tab)}
      if(isOwner()){const cid=id||r.data?.[0]?.id;const picked=[...e.target.querySelectorAll('input[name=member]:checked')].map(x=>x.value);const m=cid&&await upSaveMembers(cid,picked);if(m){err.textContent='Channel saved, but team access was not: '+m;return}}
      d.close();toast(id?'Channel saved':'Channel added');renderUploads()};
  });
}
async function upDeleteChannel(id){
  const c=UP.channels.find(x=>x.id===id);if(!c||!isOwner())return;
  const n=UP.videos.filter(v=>v.channel_id===id).length;
  if(!await confirmDialog(`Delete the ${esc(c.name)} tab?`,`${n?`Its ${n} video entr${n===1?'y':'ies'} (queue and history) will be deleted too. `:''}Files in Google Drive are not touched. This can’t be undone.`,'Delete channel'))return;
  const r=await sb.from('upload_channels').delete().eq('id',id);if(r.error){toast(r.error.message);return}
  UP.tab=null;localStorage.removeItem('sa-upload-tab');toast('Channel deleted');renderUploads();
}
