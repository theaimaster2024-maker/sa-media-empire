'use strict';
/* Approvals: managers put videos in Draft, only the owner approves.
   The owner sees what is waiting on the Dashboard and as a count next to Video upload in the menu. */
const AP={rows:[],names:{},chans:{},seen:Number(localStorage.getItem('sa-ap-seen')||0)};
function upCanApprove(){return isOwner()}

async function apLoad(){
  const [v,c,p]=await Promise.all([
    sb.from('upload_videos').select('id,channel_id,kind,title,thumbnail_url,drive_url,created_by,created_at').eq('status','draft').order('created_at',{ascending:false}),
    sb.from('upload_channels').select('id,name,format,photo_url,color'),
    sb.from('profiles').select('id,name')
  ]);
  AP.rows=v.data||[];AP.chans={};(c.data||[]).forEach(x=>AP.chans[x.id]=x);AP.names={};(p.data||[]).forEach(x=>AP.names[x.id]=x.name);
  return AP.rows;
}
function apAgo(t){const m=Math.round((Date.now()-new Date(t))/60000);if(m<2)return 'just now';if(m<60)return m+' min ago';const h=Math.round(m/60);if(h<24)return h+' h ago';const d=Math.round(h/24);return d+' day'+(d>1?'s':'')+' ago'}

/* Count next to "Video upload" in the menu, plus a one-time toast when new drafts arrive. */
async function apBadge(){
  if(!isOwner())return apManagerBadge();
  const {count}=await sb.from('upload_videos').select('id',{count:'exact',head:true}).eq('status','draft');
  const a=document.querySelector('#nav a[data-pg="uploads"]');
  if(a){let b=a.querySelector('.nav-badge');if(!count){b?.remove()}else{if(!b){b=document.createElement('span');b.className='nav-badge';a.append(b)}b.textContent=count;b.title=`${count} waiting for your approval`}}
  const {data:newest}=await sb.from('upload_videos').select('created_at').eq('status','draft').order('created_at',{ascending:false}).limit(1);
  const t=newest?.[0]?new Date(newest[0].created_at).getTime():0;
  if(t>AP.seen){if(AP.seen)toast(`${count} video${count>1?'s are':' is'} waiting for your approval`);AP.seen=t;localStorage.setItem('sa-ap-seen',String(t))}
}

/* "Waiting for your approval" box at the top of the owner's Dashboard. */
async function apInbox(){
  if(!isOwner())return;
  const rows=await apLoad();
  const pg=location.hash.replace(/^#\/?/,'').split('/')[0];if(pg&&pg!=='dashboard')return;const anchor=$('#view .page-head');if(!anchor)return;
  $('#ap-inbox')?.remove();
  if(!rows.length)return;
  const box=document.createElement('section');box.id='ap-inbox';box.className='glass ap-inbox';
  box.innerHTML=`<div class="ap-head"><span class="ap-bell"><i class="ti ti-bell-ringing"></i><b>${rows.length}</b></span><div><h2>Waiting for your approval</h2><p>Your managers added ${rows.length} item${rows.length>1?'s':''} to Draft. Approve to send ${rows.length>1?'them':'it'} to the upload queue.</p></div><a class="btn btn-ghost btn-sm" href="#/uploads">Open Video upload</a></div>
  <div class="ap-list">${rows.slice(0,8).map(x=>{const c=AP.chans[x.channel_id]||{},kind=x.kind||'video',short=kind==='video'&&c.format==='short';
    const t=((!short||kind!=='video')&&typeof thumbSrc==='function'&&thumbSrc(x.thumbnail_url))||(typeof driveInfo==='function'&&(d=>d?.drive&&!d.folder?`https://drive.google.com/thumbnail?id=${d.id}&sz=w400`:null)(driveInfo(x.drive_url)));
    return `<div class="ap-row" data-id="${x.id}">
      <div class="ap-thumb ${short?'short':''}">${t?`<img src="${esc(t)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:''}<i class="ti ${kind==='poll'?'ti-chart-bar':kind==='post'?'ti-message-2':'ti-player-play-filled'}"></i></div>
      <div class="ap-txt"><b>${kind!=='video'?`<span class="pill">${kind==='poll'?'Poll':'Post'}</span> `:''}${esc(x.title)}</b><small>${esc(c.name||'Channel')} · added by ${esc((AP.names[x.created_by]||'someone').split(' ')[0])} · ${apAgo(x.created_at)}${kind==='video'&&!short&&!x.thumbnail_url?' · <em>no thumbnail yet</em>':''}</small></div>
      <div class="ap-btns"><button class="btn btn-ghost btn-sm" onclick="apReview('${x.id}')"><i class="ti ti-eye"></i>Review</button><button class="btn btn-primary btn-sm" onclick="apApprove('${x.id}',this)"><i class="ti ti-check"></i>Approve</button></div>
    </div>`}).join('')}${rows.length>8?`<a class="ap-more" href="#/uploads">and ${rows.length-8} more on the Video upload board</a>`:''}</div>`;
  anchor.after(box);
}
function apReview(id){
  const x=AP.rows.find(r=>r.id===id);if(!x)return;
  UP.tab=x.channel_id;localStorage.setItem('sa-upload-tab',x.channel_id);UP.view='draft';UP.openAfterLoad=id;
  location.hash='#/uploads';
}
async function apApprove(id,btn){
  const x=AP.rows.find(r=>r.id===id);if(!x)return;
  const c=AP.chans[x.channel_id]||{};
  if((x.kind||'video')==='video'&&c.format!=='short'&&!x.thumbnail_url&&!await confirmDialog('Approve without a thumbnail?','This video has no thumbnail yet. It can be added later from Edit.','Approve anyway',false))return;
  if(btn)btn.disabled=true;
  const {data:last}=await sb.from('upload_videos').select('position').eq('channel_id',x.channel_id).eq('status','ready').order('position',{ascending:false}).limit(1);
  const r=await sb.from('upload_videos').update({status:'ready',position:(last?.[0]?.position||0)+1,reviewed_by:user.id,reviewed_at:new Date().toISOString()}).eq('id',id);
  if(r.error){toast(r.error.message);if(btn)btn.disabled=false;return}
  toast(`Approved: ${x.title}`);apInbox();apBadge();
}

/* Managers: count of their videos that were not approved, and a message when a new one comes back. */
async function apManagerBadge(){
  if(!profile||isOwner())return;
  const {data}=await sb.from('upload_videos').select('id,title,reviewed_at').eq('status','not_approved').order('reviewed_at',{ascending:false});
  const rows=data||[],a=document.querySelector('#nav a[data-pg="uploads"]');
  if(a){let b=a.querySelector('.nav-badge');if(!rows.length){b?.remove()}else{if(!b){b=document.createElement('span');b.className='nav-badge';a.append(b)}b.textContent=rows.length;b.title=`${rows.length} not approved, needs your changes`}}
  const key='sa-rej-seen-'+user.id,seen=Number(localStorage.getItem(key)||0);
  const fresh=rows.filter(r=>r.reviewed_at&&new Date(r.reviewed_at).getTime()>seen);
  if(fresh.length){toast(fresh.length===1?`Not approved: ${fresh[0].title}. Open Video upload to see the note.`:`${fresh.length} videos were not approved. Open Video upload to see the notes.`);localStorage.setItem(key,String(new Date(fresh[0].reviewed_at).getTime()))}
}
