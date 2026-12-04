'use strict';
/* Channel assets: logos, banners, character images and any other files for one upload channel.
   Files are in the private "channel-assets" bucket at <channel id>/<file>; only the owner and the
   channel's assigned staff can see them. */
const CA={byChannel:{},urls:{},kind:'all',selecting:false,picked:new Set()};
const CA_KINDS=[['logo','Logo'],['banner','Banner'],['character','Character'],['thumbnail','Thumbnail'],['other','Other']];
const CA_BUCKET='channel-assets';

async function caLoad(channelId,force){
  if(CA.byChannel[channelId]&&!force)return CA.byChannel[channelId];
  const {data,error}=await sb.from('channel_assets').select('*').eq('channel_id',channelId).order('created_at',{ascending:false});
  if(error){toast(error.message);return []}
  CA.byChannel[channelId]=data||[];
  const need=(data||[]).map(a=>a.file_path).filter(p=>!CA.urls[p]||CA.urls[p].exp<Date.now());
  if(need.length){
    const {data:signed}=await sb.storage.from(CA_BUCKET).createSignedUrls(need,3600);
    (signed||[]).forEach(s=>{if(s.signedUrl)CA.urls[s.path]={url:s.signedUrl,exp:Date.now()+50*60e3}});
  }
  return CA.byChannel[channelId];
}
function caCount(channelId){return CA.byChannel[channelId]?.length}
function caIsImage(a){return /^image\//.test(a.mime||'')||/\.(png|jpe?g|webp|gif|svg)$/i.test(a.file_path)}
function caSize(n){if(!n)return '';const u=['B','KB','MB','GB'];let i=0;while(n>=1024&&i<3){n/=1024;i++}return `${n<10&&i?n.toFixed(1):Math.round(n)} ${u[i]}`}

/* Body of the Assets tab on the upload board. */
function caBody(c){
  const list=CA.byChannel[c.id];
  if(!list){caLoad(c.id).then(()=>{if(UP.view==='assets'&&upChannel()?.id===c.id)drawUploads()});return '<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>'}
  const counts=k=>list.filter(a=>a.kind===k).length;
  const shown=CA.kind==='all'?list:list.filter(a=>a.kind===CA.kind);
  const chips=[['all',`All (${list.length})`],...CA_KINDS.map(([k,l])=>[k,`${l} (${counts(k)})`])].map(([k,l])=>`<button class="ca-chip ${CA.kind===k?'on':''}" onclick="CA.kind='${k}';drawUploads()">${l}</button>`).join('');
  const sel=CA.selecting,np=CA.picked.size;
  const actions=sel?`<span class="hint">${np} selected</span><button class="btn btn-ghost btn-sm" onclick="caSelectAll('${c.id}')">Select all</button><button class="btn btn-danger btn-sm" ${np?'':'disabled'} onclick="caDeletePicked('${c.id}')"><i class="ti ti-trash"></i>Delete${np?` (${np})`:''}</button><button class="btn btn-ghost btn-sm" onclick="caSelect(false)">Cancel</button>`
    :`${list.length?`<button class="btn btn-ghost btn-sm" onclick="caSelect(true)"><i class="ti ti-checkbox"></i>Select</button>`:''}<button class="btn btn-primary btn-sm" onclick="caAdd('${c.id}')"><i class="ti ti-upload"></i>Add files</button>`;
  return `<div class="ca-head"><div class="ca-chips">${chips}</div><div class="ca-tools">${actions}</div></div>
  ${shown.length?`<div class="ca-grid">${shown.map(caTile).join('')}</div>`:`<div class="glass card empty"><i class="ti ti-photo"></i><b>${list.length?'Nothing in this group':`No assets for ${esc(c.name)} yet`}</b>Keep the channel's logo, banner, character images and any other files here, so the whole team uses the same ones.<div style="margin-top:14px"><button class="btn btn-primary" onclick="caAdd('${c.id}')"><i class="ti ti-upload"></i>Add files</button></div></div>`}`;
}
function caTile(a){
  const u=CA.urls[a.file_path]?.url,kind=(CA_KINDS.find(k=>k[0]===a.kind)||[,'Other'])[1];
  const on=CA.picked.has(a.id);
  return `<article class="glass ca-tile ${CA.selecting?'selecting':''} ${on?'picked':''}" ${CA.selecting?`onclick="caPick('${a.id}')"`:''}>
    ${CA.selecting?`<span class="ca-check">${on?'<i class="ti ti-check"></i>':''}</span>`:''}
    <a class="ca-prev" ${u&&!CA.selecting?`href="${esc(u)}" target="_blank" rel="noopener"`:''} title="Open ${esc(a.name)}">${u&&caIsImage(a)?`<img src="${esc(u)}" alt="${esc(a.name)}" loading="lazy">`:`<i class="ti ti-file"></i>`}</a>
    <div class="ca-body"><b title="${esc(a.name)}">${esc(a.name)}</b><small><span class="pill">${kind}</span>${caSize(a.size_bytes)}</small>
      <div class="ca-actions">${u?`<a class="btn btn-ghost btn-sm" href="${esc(u)}&download=${encodeURIComponent(a.name)}" title="Download"><i class="ti ti-download"></i></a>`:''}
        <button class="btn btn-ghost btn-sm" onclick="caRename('${a.id}','${a.channel_id}')" title="Rename or change group"><i class="ti ti-pencil"></i></button>
        <button class="btn btn-ghost btn-sm ca-del" onclick="caDelete('${a.id}','${a.channel_id}')" title="Delete"><i class="ti ti-trash"></i>Delete</button></div></div></article>`;
}
function caAdd(channelId){
  const c=UP.channels.find(x=>x.id===channelId);if(!c)return;
  dialog(`<form><h2>Add files to ${esc(c.name)}</h2><p class="dlg-sub">Images or any other files, up to 50 MB each. Only you and the people on this channel can see them.</p>
    <label class="fld"><span>Group</span><select class="inp" name="kind">${CA_KINDS.map(([k,l])=>`<option value="${k}" ${CA.kind===k?'selected':''}>${l}</option>`).join('')}</select></label>
    <label class="fld"><span>Files</span><input class="inp" type="file" name="files" multiple required></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit"><i class="ti ti-upload"></i>Upload</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target,err=d.querySelector('.err'),btn=f.querySelector('[type=submit]');
      const files=[...f.files.files];if(!files.length){err.textContent='Choose at least one file.';return}
      const big=files.find(x=>x.size>50*1024*1024);if(big){err.textContent=`${big.name} is over 50 MB.`;return}
      btn.disabled=true;let done=0;
      for(const file of files){
        err.textContent=`Uploading ${done+1} of ${files.length}…`;
        const path=`${channelId}/${Date.now()}-${Math.random().toString(36).slice(2,7)}-${file.name.replace(/[^\w.-]+/g,'_').slice(-80)}`;
        const up=await sb.storage.from(CA_BUCKET).upload(path,file,{contentType:file.type||'application/octet-stream',upsert:false});
        if(up.error){err.textContent=`${file.name}: ${up.error.message}`;btn.disabled=false;return}
        const r=await sb.from('channel_assets').insert({channel_id:channelId,kind:f.kind.value,name:file.name.slice(0,120),file_path:path,mime:file.type||null,size_bytes:file.size,created_by:user.id});
        if(r.error){await sb.storage.from(CA_BUCKET).remove([path]);err.textContent=`${file.name}: ${r.error.message}`;btn.disabled=false;return}
        done++;
      }
      d.close();toast(done===1?'File added':`${done} files added`);await caLoad(channelId,true);drawUploads()};
  });
}
function caRename(id,channelId){
  const a=(CA.byChannel[channelId]||[]).find(x=>x.id===id);if(!a)return;
  dialog(`<form><h2>Edit file</h2>
    <label class="fld"><span>Name</span><input class="inp" name="name" maxlength="120" required value="${esc(a.name)}"></label>
    <label class="fld"><span>Group</span><select class="inp" name="kind">${CA_KINDS.map(([k,l])=>`<option value="${k}" ${a.kind===k?'selected':''}>${l}</option>`).join('')}</select></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(e.target));
      const r=await sb.from('channel_assets').update({name:fd.name.trim(),kind:fd.kind}).eq('id',id);
      if(r.error){d.querySelector('.err').textContent=r.error.message;return}
      d.close();toast('Saved');await caLoad(channelId,true);drawUploads()};
  });
}
async function caDelete(id,channelId){
  const a=(CA.byChannel[channelId]||[]).find(x=>x.id===id);if(!a)return;
  if(!await confirmDialog(`Delete ${esc(a.name)}?`,'The file is removed for everyone on this channel. This can’t be undone.','Delete'))return;
  const r=await sb.from('channel_assets').delete().eq('id',id);if(r.error){toast(r.error.message);return}
  await sb.storage.from(CA_BUCKET).remove([a.file_path]);
  toast('File deleted');await caLoad(channelId,true);drawUploads();
}

/* Select several files and delete them together. */
function caSelect(on){CA.selecting=on;CA.picked=new Set();drawUploads()}
function caPick(id){CA.picked.has(id)?CA.picked.delete(id):CA.picked.add(id);drawUploads()}
function caSelectAll(channelId){const list=CA.byChannel[channelId]||[];(CA.kind==='all'?list:list.filter(a=>a.kind===CA.kind)).forEach(a=>CA.picked.add(a.id));drawUploads()}
async function caDeletePicked(channelId){
  const items=(CA.byChannel[channelId]||[]).filter(a=>CA.picked.has(a.id));if(!items.length)return;
  if(!await confirmDialog(`Delete ${items.length} file${items.length>1?'s':''}?`,'They are removed for everyone on this channel. This can’t be undone.','Delete'))return;
  const r=await sb.from('channel_assets').delete().in('id',items.map(a=>a.id));if(r.error){toast(r.error.message);return}
  await sb.storage.from(CA_BUCKET).remove(items.map(a=>a.file_path));
  CA.selecting=false;CA.picked=new Set();toast(`${items.length} file${items.length>1?'s':''} deleted`);await caLoad(channelId,true);drawUploads();
}
