/* ── Library: shared assets (character animation clips etc.) ─────────────
   Tables: public.library_collections, public.library_assets (supabase/sql/library-assets.sql).
   Everyone signed in can browse. Owner and manager can add, edit and delete.
   Video files live in Google Drive; we keep the link and show Drive's own thumbnail + player. */
const LIB={collections:[],assets:[],loaded:false,tab:'assets',cat:'All',q:''};
const LIB_TABS=[['assets','Assets','ti-box']];
const LIB_CAT_ORDER=['Abs & Core','Cardio','Chest','Biceps','Triceps','Shoulders & Back','Legs','Hips & Glutes','Mobility'];
function libCanManage(){return ['owner','manager'].includes(profile?.role)}
function libDriveId(url){const d=typeof driveInfo==='function'?driveInfo(url):null;return d?.drive&&!d.folder?d.id:null}
function libThumb(url,w=640){const id=libDriveId(url);return id?`https://drive.google.com/thumbnail?id=${id}&sz=w${w}`:null}
function libCats(colId){
  const cats=[...new Set(LIB.assets.filter(a=>a.collection_id===colId).map(a=>a.category))];
  return cats.sort((a,b)=>{const ia=LIB_CAT_ORDER.indexOf(a),ib=LIB_CAT_ORDER.indexOf(b);return (ia<0?99:ia)-(ib<0?99:ib)||a.localeCompare(b)});
}
function libColAssets(colId){return LIB.assets.filter(a=>a.collection_id===colId).sort((a,b)=>a.position-b.position||a.name.localeCompare(b.name))}

async function renderLibrary(){
  const v=$('#view');
  if(!LIB.loaded)v.innerHTML=head('Library','Shared assets for every channel.')+'<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  const [c,a]=await Promise.all([sb.from('library_collections').select('*').order('position'),sb.from('library_assets').select('*').order('position')]);
  const err=[c,a].find(r=>r.error);if(err){v.innerHTML=head('Library')+errorBox(err.error.message);return}
  LIB.collections=c.data||[];LIB.assets=a.data||[];LIB.loaded=true;
  drawLibrary();
}
function libArg(){const [pg,arg]=(location.hash.replace(/^#\/?/,'')||'').split('/');return pg==='library'?arg||null:null}
function drawLibrary(){
  const id=libArg(),col=id&&LIB.collections.find(c=>c.id===id);
  if(col)return drawLibCollection(col);
  const v=$('#view'),cols=LIB.collections.filter(c=>c.tab===LIB.tab);
  v.innerHTML=head('Library','Shared assets for every channel. Click a card to open it.',`<button class="btn btn-ghost" onclick="renderLibrary()"><i class="ti ti-refresh"></i>Refresh</button>${libCanManage()?`<button class="btn btn-primary" onclick="libEditCollection()"><i class="ti ti-plus"></i>New collection</button>`:''}`)+
  `<div class="up-tabs">${LIB_TABS.map(([k,l,i])=>`<button class="up-tab lib-tab ${LIB.tab===k?'on':''}" onclick="LIB.tab='${k}';drawLibrary()"><i class="ti ${i}"></i><span>${l}</span><b>${LIB.collections.filter(c=>c.tab===k).length}</b></button>`).join('')}</div>`+
  (cols.length?`<div class="lib-cols">${cols.map(libColCard).join('')}</div>`:`<div class="glass card empty"><i class="ti ti-box"></i><b>No collections yet</b>${libCanManage()?'Add the first one with “New collection”.':'Nothing has been added here yet.'}</div>`);
}
function libColCard(c){
  const list=libColAssets(c.id),cats=libCats(c.id),cover=libThumb(c.cover_drive_url||list[0]?.drive_url,1280);
  const strip=list.filter((x,i)=>i%Math.max(1,Math.floor(list.length/4))===0).slice(0,4);
  return `<a class="glass lib-col" href="#/library/${c.id}">
    <div class="lib-col-cover">${cover?`<img src="${esc(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:''}<i class="ti ti-user-square-rounded lib-col-ic"></i>
      ${c.channel?`<span class="lib-chip">${esc(c.channel)}</span>`:''}<span class="lib-count"><i class="ti ti-movie"></i>${list.length} clips</span></div>
    <div class="lib-col-body"><h3>${esc(c.name)}</h3>${c.subtitle?`<p>${esc(c.subtitle)}</p>`:''}
      <div class="lib-col-cats">${cats.slice(0,6).map(k=>`<span>${esc(k)}</span>`).join('')}${cats.length>6?`<span>+${cats.length-6}</span>`:''}</div>
      ${strip.length>1?`<div class="lib-strip">${strip.map(x=>`<img src="${esc(libThumb(x.drive_url,320))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">`).join('')}</div>`:''}
    </div></a>`;
}

function drawLibCollection(col){
  const v=$('#view'),list=libColAssets(col.id),cats=libCats(col.id);
  if(LIB.cat!=='All'&&!cats.includes(LIB.cat))LIB.cat='All';
  v.innerHTML=`<div class="page-head"><div><a class="lib-back" href="#/library"><i class="ti ti-arrow-left"></i>Library · Assets</a><h1>${esc(col.name)}</h1><p>${col.subtitle?esc(col.subtitle)+' ':''}${list.length} clips in ${cats.length} categories.</p></div>
    <div class="actions">${col.drive_folder_url?`<a class="btn btn-ghost" href="${esc(col.drive_folder_url)}" target="_blank" rel="noopener noreferrer"><i class="ti ti-brand-google-drive"></i>Open Drive folder</a>`:''}
    ${libCanManage()?`<details class="menu"><summary class="btn btn-ghost" aria-label="Collection options"><i class="ti ti-dots"></i></summary><div class="menu-pop"><button onclick="libEditCollection('${col.id}')">Edit collection</button><button class="danger" onclick="libDeleteCollection('${col.id}')">Delete collection</button></div></details><button class="btn btn-primary" onclick="libEditAsset(null,'${col.id}')"><i class="ti ti-plus"></i>Add clip</button>`:''}</div></div>
  <div class="lib-bar"><div class="lib-cats">${['All',...cats].map(k=>{const n=k==='All'?list.length:list.filter(a=>a.category===k).length;return `<button class="${LIB.cat===k?'on':''}" onclick="LIB.cat=${esc(JSON.stringify(k))};drawLibCollection(LIB.collections.find(c=>c.id==='${col.id}'))">${esc(k)}<b>${n}</b></button>`}).join('')}</div>
    <label class="lib-search"><i class="ti ti-search"></i><input class="inp" id="lib-q" type="search" placeholder="Search clips" value="${esc(LIB.q)}" aria-label="Search clips"></label></div>
  <div id="lib-grid"></div>`;
  const q=$('#lib-q');q.oninput=()=>{LIB.q=q.value;libDrawGrid(col)};
  libDrawGrid(col);
}
function libDrawGrid(col){
  const box=$('#lib-grid');if(!box)return;
  const q=LIB.q.trim().toLowerCase();
  const list=libColAssets(col.id).filter(a=>(LIB.cat==='All'||a.category===LIB.cat)&&(!q||a.name.toLowerCase().includes(q)||(a.file_name||'').toLowerCase().includes(q)||a.category.toLowerCase().includes(q)));
  if(!list.length){box.innerHTML=`<div class="glass card empty"><i class="ti ti-search"></i><b>No clips match</b>Try another word or category.</div>`;return}
  const groups=LIB.cat==='All'?libCats(col.id).map(k=>[k,list.filter(a=>a.category===k)]).filter(([,l])=>l.length):[[LIB.cat,list]];
  box.innerHTML=groups.map(([k,l])=>`<section class="lib-group">${LIB.cat==='All'?`<h2>${esc(k)} <small>${l.length}</small></h2>`:''}<div class="up-grid lib-grid">${l.map(libTile).join('')}</div></section>`).join('');
}
function libTile(a){
  const t=libThumb(a.drive_url);
  return `<article class="glass up-tile lib-tile" tabindex="0" role="button" aria-label="Play ${esc(a.name)}" onclick="libOpen('${a.id}')" onkeydown="if(event.key==='Enter')libOpen('${a.id}')">
    <div class="up-poster">${t?`<img src="${esc(t)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:''}<i class="ti ti-player-play-filled up-poster-ic"></i><span class="lib-play"><i class="ti ti-player-play-filled"></i></span><span class="lib-chip">${esc(a.category)}</span></div>
    <div class="up-tile-body"><h3>${esc(a.name)}</h3>
      <div class="up-tile-foot" onclick="event.stopPropagation()">
        <a class="btn btn-ghost btn-sm" href="${esc(a.drive_url)}" target="_blank" rel="noopener noreferrer"><i class="ti ti-brand-google-drive"></i>Drive</a>
        <button class="btn btn-ghost btn-sm" onclick="libCopy('${a.id}')"><i class="ti ti-link"></i>Copy link</button></div></div></article>`;
}
async function libCopy(id){
  const a=LIB.assets.find(x=>x.id===id);if(!a)return;
  try{await navigator.clipboard.writeText(a.drive_url)}catch{const t=document.createElement('textarea');t.value=a.drive_url;document.body.append(t);t.select();document.execCommand('copy');t.remove()}
  toast('Drive link copied');
}
function libOpen(id){
  const a=LIB.assets.find(x=>x.id===id);if(!a)return;
  const did=libDriveId(a.drive_url),pv=did?`https://drive.google.com/file/d/${did}/preview`:null;
  dialog(`<div class="up-detail"><div class="up-detail-head"><div><div class="up-detail-meta">${esc(a.category)}${a.file_name?` · ${esc(a.file_name)}`:''}</div><h2>${esc(a.name)}</h2></div><button class="icon-btn" data-close aria-label="Close"><i class="ti ti-x"></i></button></div>
    <div class="up-frame lib-frame">${pv?`<iframe src="${esc(pv)}" allow="autoplay; fullscreen" allowfullscreen referrerpolicy="no-referrer"></iframe>`:`<a class="up-play" href="${esc(a.drive_url)}" target="_blank" rel="noopener noreferrer"><i class="ti ti-external-link"></i><span>Open link</span></a>`}</div>
    ${a.notes?`<p class="lib-notes">${esc(a.notes)}</p>`:''}
    <footer><a class="btn btn-ghost" href="${esc(a.drive_url)}" target="_blank" rel="noopener noreferrer"><i class="ti ti-brand-google-drive"></i>Open in Drive</a>
      ${did?`<a class="btn btn-ghost" href="https://drive.google.com/uc?export=download&id=${did}" target="_blank" rel="noopener noreferrer"><i class="ti ti-download"></i>Download</a>`:''}
      <button class="btn btn-ghost" onclick="libCopy('${a.id}')"><i class="ti ti-link"></i>Copy link</button>
      ${libCanManage()?`<button class="btn btn-ghost" onclick="libEditAsset('${a.id}')"><i class="ti ti-pencil"></i>Edit</button><button class="btn btn-danger" onclick="libDeleteAsset('${a.id}')"><i class="ti ti-trash"></i>Delete</button>`:''}</footer></div>`).classList.add('wide');
}
function libClose(){document.querySelectorAll('dialog[open]').forEach(d=>d.close())}

/* ── manage (owner / manager) ── */
function libEditAsset(id,colId){
  const a=id?LIB.assets.find(x=>x.id===id):{collection_id:colId,category:LIB.cat!=='All'?LIB.cat:''};if(!a)return;
  const cats=[...new Set([...LIB_CAT_ORDER,...libCats(a.collection_id)])];
  libClose();
  const d=dialog(`<form class="dlg-body"><h2>${id?'Edit clip':'Add clip'}</h2><p class="dlg-sub">Share the Drive file as “Anyone with the link” so the preview plays for the whole team.</p>
    <label class="fld"><span>Name</span><input class="inp" name="name" required maxlength="120" value="${esc(a.name||'')}"></label>
    <label class="fld"><span>Category</span><input class="inp" name="category" required list="lib-cat-list" maxlength="60" value="${esc(a.category||'')}"><datalist id="lib-cat-list">${cats.map(k=>`<option value="${esc(k)}">`).join('')}</datalist></label>
    <label class="fld"><span>Google Drive link to the video</span><input class="inp" name="drive_url" type="url" required placeholder="https://drive.google.com/file/d/…" value="${esc(a.drive_url||'')}"></label>
    <label class="fld"><span>Notes (optional)</span><textarea class="inp" name="notes" rows="2">${esc(a.notes||'')}</textarea></label>
    <div class="err" role="alert"></div>
    <footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">${id?'Save':'Add clip'}</button></footer></form>`);
  const f=d.querySelector('form'),err=d.querySelector('.err');
  f.onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(f));
    const url=fd.drive_url.trim();if(!/^https:\/\//i.test(url)){err.textContent='The link must start with https://';return}
    const row={name:fd.name.trim(),category:fd.category.trim(),drive_url:url,notes:fd.notes.trim()||null};
    let r;
    if(id)r=await sb.from('library_assets').update(row).eq('id',id).select('id');
    else{const max=Math.max(0,...libColAssets(a.collection_id).map(x=>x.position));r=await sb.from('library_assets').insert({...row,collection_id:a.collection_id,file_name:null,position:max+1}).select('id')}
    if(r.error){err.textContent=r.error.message;return}
    d.close();toast(id?'Clip saved':'Clip added');renderLibrary()};
}
async function libDeleteAsset(id){
  const a=LIB.assets.find(x=>x.id===id);if(!a)return;libClose();
  if(!await confirmDialog('Delete this clip?',`“${esc(a.name)}” is removed from the Library. The file stays in Google Drive.`,'Delete clip'))return;
  const r=await sb.from('library_assets').delete().eq('id',id);if(r.error){toast(r.error.message);return}
  toast('Clip deleted');renderLibrary();
}
function libEditCollection(id){
  const c=id?LIB.collections.find(x=>x.id===id):{tab:LIB.tab};if(!c)return;
  const d=dialog(`<form class="dlg-body"><h2>${id?'Edit collection':'New collection'}</h2><p class="dlg-sub">A collection is one card in Library, for example a character and all its animations.</p>
    <label class="fld"><span>Name</span><input class="inp" name="name" required maxlength="80" value="${esc(c.name||'')}"></label>
    <label class="fld"><span>Short description</span><input class="inp" name="subtitle" maxlength="200" value="${esc(c.subtitle||'')}"></label>
    <label class="fld"><span>Channel</span><input class="inp" name="channel" maxlength="40" value="${esc(c.channel||'')}"></label>
    <label class="fld"><span>Cover video or image (Drive link)</span><input class="inp" name="cover_drive_url" type="url" value="${esc(c.cover_drive_url||'')}"></label>
    <label class="fld"><span>Drive folder link</span><input class="inp" name="drive_folder_url" type="url" value="${esc(c.drive_folder_url||'')}"></label>
    <div class="err" role="alert"></div>
    <footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">${id?'Save':'Create'}</button></footer></form>`);
  const f=d.querySelector('form'),err=d.querySelector('.err');
  f.onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(f));
    for(const k of ['cover_drive_url','drive_folder_url'])if(fd[k].trim()&&!/^https:\/\//i.test(fd[k].trim())){err.textContent='Links must start with https://';return}
    const row={name:fd.name.trim(),subtitle:fd.subtitle.trim()||null,channel:fd.channel.trim()||null,cover_drive_url:fd.cover_drive_url.trim()||null,drive_folder_url:fd.drive_folder_url.trim()||null};
    const r=id?await sb.from('library_collections').update(row).eq('id',id).select('id'):await sb.from('library_collections').insert({...row,tab:c.tab,position:Math.max(0,...LIB.collections.map(x=>x.position))+1}).select('id');
    if(r.error){err.textContent=r.error.message;return}
    d.close();toast(id?'Collection saved':'Collection created');if(!id&&r.data?.[0])location.hash='#/library/'+r.data[0].id;else renderLibrary()};
}
async function libDeleteCollection(id){
  const c=LIB.collections.find(x=>x.id===id);if(!c)return;
  const n=libColAssets(id).length;
  if(!await confirmDialog('Delete this collection?',`“${esc(c.name)}” and its ${n} clip links are removed from the Library. The files stay in Google Drive.`,'Delete collection'))return;
  const r=await sb.from('library_collections').delete().eq('id',id);if(r.error){toast(r.error.message);return}
  toast('Collection deleted');location.hash='#/library';
}
