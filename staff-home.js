'use strict';
/* Home for managers: a welcome, their channels as large cards, and their tools.
   The owner can open it at #/home to see what the team sees. */
async function renderHome(){
  const v=$('#view');
  v.innerHTML='<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  const [ch,vid,art]=await Promise.all([
    sb.from('upload_channels').select('*').order('position'),
    sb.from('upload_videos').select('id,channel_id,title,status,uploaded_at,reviewed_at').order('reviewed_at',{ascending:false}),
    sb.from('channel_assets').select('channel_id,kind,file_path,created_at').in('kind',['banner','logo']).order('created_at',{ascending:false})
  ]);
  if(ch.error){v.innerHTML=errorBox(ch.error.message);return}
  const channels=ch.data||[],videos=vid.data||[],arts=art.data||[];
  const banner={};arts.forEach(a=>{if(a.kind==='banner'&&!banner[a.channel_id])banner[a.channel_id]=a.file_path});
  const paths=Object.values(banner);let signed={};
  if(paths.length){const {data}=await sb.storage.from('channel-assets').createSignedUrls(paths,3600);(data||[]).forEach(s=>{if(s.signedUrl)signed[s.path]=s.signedUrl})}

  const now=new Date(Date.now()+6*3600e3),h=now.getUTCHours();
  const hello=h<5?'Good night':h<12?'Good morning':h<17?'Good afternoon':'Good evening';
  const first=esc((profile?.name||'there').split(' ')[0]);
  const today=new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Dhaka'});
  const weekAgo=Date.now()-7*86400e3;
  const rej=videos.filter(x=>x.status==='not_approved');let notes={};
  if(rej.length){const {data}=await sb.from('upload_video_comments').select('video_id,body,audio_path,image_paths,created_at').eq('kind','review').in('video_id',rej.map(x=>x.id)).order('created_at');(data||[]).forEach(r=>notes[r.video_id]=r)}
  const chName=id=>channels.find(c=>c.id===id)?.name||'';
  const n=(cid,s)=>videos.filter(x=>x.channel_id===cid&&x.status===s).length;
  const mine=new Set(channels.map(c=>c.id));
  const tot=s=>videos.filter(x=>mine.has(x.channel_id)&&x.status===s).length;
  const week=videos.filter(x=>mine.has(x.channel_id)&&x.status==='uploaded'&&x.uploaded_at&&new Date(x.uploaded_at)>weekAgo).length;

  const cards=channels.map(c=>{
    const bg=signed[banner[c.id]];
    const d=n(c.id,'draft'),r=n(c.id,'ready'),u=n(c.id,'uploaded');
    return `<button class="hm-ch" onclick="hmOpen('${c.id}',${d>0})" aria-label="Open ${esc(c.name)}">
      <div class="hm-ch-art" style="${bg?`background-image:url('${esc(bg)}')`:`--c:${esc(c.color||'#0E7C74')}`}">${bg?'':`<span class="hm-ch-big">${esc(c.name)}</span>`}
        ${d?`<span class="hm-ch-flag"><i class="ti ti-clock"></i>${d} waiting for approval</span>`:''}</div>
      <div class="hm-ch-body">
        ${c.photo_url?`<img class="hm-ch-logo" src="${esc(c.photo_url)}" alt="">`:`<span class="hm-ch-logo" style="background:${esc(c.color||'#0E7C74')}">${esc(c.name[0]||'?')}</span>`}
        <div class="hm-ch-txt"><b>${esc(c.name)}</b><small>${c.format==='short'?'Shorts channel':'Long videos'}</small></div>
        <span class="hm-ch-go">Open <i class="ti ti-arrow-right"></i></span>
      </div>
      <div class="hm-ch-stats"><span><b>${d}</b>Draft</span><span><b>${r}</b>To upload</span><span><b>${u}</b>Uploaded</span></div>
    </button>`}).join('');

  v.innerHTML=`<section class="hm-hero glass">
      <img class="hm-logo" src="logo.svg" alt="" width="64" height="64">
      <div><p class="hm-date">${today}</p><h1>${hello}, ${first}</h1>
      <p class="hm-sub">Welcome to the SA Media Empire workspace. Your channels are below. Open one to add videos, review drafts, keep its files and mark uploads.</p></div>
    </section>
    <div id="sys-home"></div>
    <div id="ct-home"></div>
    <div class="hm-stats">
      <div class="glass hm-stat"><i class="ti ti-file-check"></i><b>${tot('draft')}</b><span>Waiting for approval</span></div>
      <div class="glass hm-stat"><i class="ti ti-cloud-upload"></i><b>${tot('ready')}</b><span>Ready to upload</span></div>
      <div class="glass hm-stat"><i class="ti ti-circle-check"></i><b>${week}</b><span>Uploaded in the last 7 days</span></div>
    </div>
    ${rej.length?`<section class="glass hm-rej"><div class="hm-rej-head"><i class="ti ti-alert-triangle"></i><div><h2>Not approved, needs your changes</h2><p>Read the note, fix the video, then send it for review again. You can also delete it and add a new one.</p></div></div>
      ${rej.map(x=>{const r=notes[x.id];const extra=r?[r.audio_path?'voice note':'',r.image_paths?.length?'images':''].filter(Boolean).join(' and '):'';
        return `<div class="hm-rej-row"><div class="hm-rej-txt"><b>${esc(x.title)}</b><small>${esc(chName(x.channel_id))}${x.reviewed_at?' · '+new Date(x.reviewed_at).toLocaleDateString('en-GB',{day:'numeric',month:'short'}):''}</small>
          ${r?.body?`<p>“${esc(r.body.length>220?r.body.slice(0,220)+'…':r.body)}”</p>`:''}${extra?`<p class="hint">Includes a ${extra}. Open the video to see it.</p>`:''}${!r?'<p class="hint">No note was left.</p>':''}</div>
          <div class="hm-rej-btns"><button class="btn btn-ghost btn-sm" onclick="hmOpenVideo('${x.channel_id}','${x.id}')"><i class="ti ti-eye"></i>Open</button><button class="btn btn-primary btn-sm" onclick="hmResend('${x.id}',this)"><i class="ti ti-send"></i>Send for review again</button></div></div>`}).join('')}
    </section>`:''}
    <div class="hm-h"><h2>Your channels</h2><span class="hint">${channels.length} channel${channels.length===1?'':'s'}</span></div>
    ${channels.length?`<div class="hm-chs">${cards}</div>`:`<div class="glass card empty"><i class="ti ti-lock"></i><b>No channels assigned to you yet</b>Ask the owner to add you to the channels you work on.</div>`}
    <div class="hm-h"><h2>Your tools</h2></div>
    <div class="hm-tools">
      <a class="glass hm-tool" href="#/uploads"><i class="ti ti-cloud-upload"></i><div><b>Video upload</b><small>Drafts, upload queue, history and assets for your channels</small></div></a>
      <a class="glass hm-tool" href="#/voice"><i class="ti ti-microphone-2"></i><div><b>Voice &amp; Audio</b><small>Make voiceovers, music and sound effects</small></div></a>
      <a class="glass hm-tool" href="#/library"><i class="ti ti-books"></i><div><b>Library</b><small>Approved animation clips and shared assets</small></div></a>
    </div>
    <section class="glass hm-how"><h2>How a video moves</h2><ol>
      <li><b>Add video</b><span>Drive link, title, description, and a thumbnail for long videos.</span></li>
      <li><b>Draft</b><span>It waits there until it is checked.</span></li>
      <li><b>Approve</b><span>Approved videos move to To upload, in order.</span></li>
      <li><b>Upload</b><span>Publish it on YouTube, then press Mark uploaded.</span></li>
    </ol></section>`;
  if(typeof sysHome==='function')sysHome();
  if(typeof ctHome==='function')ctHome();
}
function hmOpen(id,hasDraft){
  UP.tab=id;localStorage.setItem('sa-upload-tab',id);UP.view=hasDraft?'draft':'queue';
  if(location.hash==='#/uploads')renderUploads();else location.hash='#/uploads';
}

function hmOpenVideo(channelId,videoId){
  UP.tab=channelId;localStorage.setItem('sa-upload-tab',channelId);UP.view='rejected';UP.openAfterLoad=videoId;
  if(location.hash==='#/uploads')renderUploads();else location.hash='#/uploads';
}
async function hmResend(id,btn){
  if(btn)btn.disabled=true;
  const r=await sb.from('upload_videos').update({status:'draft',reviewed_by:null,reviewed_at:null}).eq('id',id);
  if(r.error){toast(r.error.message);if(btn)btn.disabled=false;return}
  toast('Sent for review again');renderHome();if(typeof apBadge==='function')apBadge();
}
