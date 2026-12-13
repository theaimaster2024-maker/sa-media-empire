/* Blog comments from samediaempire.com: owner reads, approves, replies or deletes. */
const BC={rows:[],tab:'pending'};
const BC_POSTS={'is-ytescrow-legit':'Is YTEscrow legit?','how-to-check-a-youtube-channel-before-buying':'How to check a channel before buying','how-to-sell-a-youtube-channel-safely':'How to sell a channel safely','what-happens-to-monetization-when-you-buy-a-youtube-channel':'Monetization when you buy a channel'};
async function renderBlogComments(){
  $('#view').innerHTML=head('Blog comments','Comments from samediaempire.com. Nothing shows on the site until you approve it.',`<a class="btn btn-ghost" href="https://samediaempire.com/blog.html" target="_blank" rel="noopener"><i class="ti ti-external-link"></i>Open blog</a>`)+'<div class="glass card"><div class="empty">Loading…</div></div>';
  const {data,error}=await sb.from('blog_comments').select('*').order('created_at',{ascending:false}).limit(500);
  if(error){$('#view').innerHTML=errorBox(error.message);return}
  BC.rows=data||[];drawBlogComments();bcBadge();
}
function drawBlogComments(){
  const by=s=>BC.rows.filter(r=>r.status===s);
  const tabs=[['pending','Waiting'],['approved','Shown on site'],['rejected','Hidden']];
  const rows=by(BC.tab);
  $('#view').innerHTML=head('Blog comments','Comments from samediaempire.com. Nothing shows on the site until you approve it.',`<a class="btn btn-ghost" href="https://samediaempire.com/blog.html" target="_blank" rel="noopener"><i class="ti ti-external-link"></i>Open blog</a>`)+
  `<div class="seg" style="margin-bottom:16px">${tabs.map(([k,l])=>`<button data-k="${k}" class="${BC.tab===k?'on':''}">${l} (${by(k).length})</button>`).join('')}</div>
  <section class="glass card"><div class="list">${rows.map(bcRow).join('')||`<div class="empty"><i class="ti ti-message-circle"></i><b>${BC.tab==='pending'?'No new comments':'Nothing here'}</b></div>`}</div></section>`;
  $('#view').querySelectorAll('.seg button').forEach(b=>b.onclick=()=>{BC.tab=b.dataset.k;drawBlogComments()});
}
function bcRow(c){
  const when=new Date(c.created_at).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  return `<div class="bc-item"><div class="bc-head"><b>${esc(c.name)}</b><span class="hint">${when} · ${esc(BC_POSTS[c.post_slug]||c.post_slug)}</span></div>
  <p class="bc-body">${esc(c.body)}</p>
  ${c.reply?`<div class="bc-reply"><b>Your reply</b><p>${esc(c.reply)}</p></div>`:''}
  <div class="bc-actions">
   ${c.status!=='approved'?`<button class="btn btn-primary btn-sm" onclick="bcSet('${c.id}','approved')"><i class="ti ti-check"></i>Show on site</button>`:`<button class="btn btn-ghost btn-sm" onclick="bcSet('${c.id}','rejected')"><i class="ti ti-eye-off"></i>Hide</button>`}
   ${c.status==='pending'?`<button class="btn btn-ghost btn-sm" onclick="bcSet('${c.id}','rejected')"><i class="ti ti-x"></i>Don't show</button>`:''}
   <button class="btn btn-ghost btn-sm" onclick="bcReply('${c.id}')"><i class="ti ti-message-reply"></i>${c.reply?'Edit reply':'Reply'}</button>
   <a class="btn btn-ghost btn-sm" href="https://samediaempire.com/blog/${encodeURIComponent(c.post_slug)}.html#comments" target="_blank" rel="noopener"><i class="ti ti-external-link"></i>Post</a>
   <button class="btn btn-ghost btn-sm" onclick="bcDelete('${c.id}')"><i class="ti ti-trash"></i>Delete</button>
  </div></div>`;
}
async function bcSet(id,status){
  const {error}=await sb.from('blog_comments').update({status,reviewed_at:new Date().toISOString()}).eq('id',id);
  if(error)return toast(error.message);
  const r=BC.rows.find(x=>x.id===id);if(r)r.status=status;
  toast(status==='approved'?'Shown on the blog':'Hidden from the blog');drawBlogComments();bcBadge();
}
function bcReply(id){
  const c=BC.rows.find(x=>x.id===id);if(!c)return;
  const d=dialog(`<form><h2>Reply to ${esc(c.name)}</h2><p class="dlg-sub">Your reply shows under the comment as “SA Media Empire” once the comment is shown on the site.</p>
   <label class="fld full"><span>Reply</span><textarea class="inp" name="reply" rows="5" maxlength="2000">${esc(c.reply||'')}</textarea></label><p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save reply</button></footer></form>`);
  d.querySelector('form').onsubmit=async e=>{e.preventDefault();const reply=new FormData(e.target).get('reply').trim()||null;
    const {error}=await sb.from('blog_comments').update({reply}).eq('id',id);if(error){d.querySelector('.err').textContent=error.message;return}
    c.reply=reply;d.close();toast(reply?'Reply saved':'Reply removed');drawBlogComments()};
}
async function bcDelete(id){
  if(!await confirmDialog('Delete this comment?','It will be removed for good, from the site and from this list.','Delete'))return;
  const {error}=await sb.from('blog_comments').delete().eq('id',id);if(error)return toast(error.message);
  BC.rows=BC.rows.filter(x=>x.id!==id);toast('Comment deleted');drawBlogComments();bcBadge();
}
/* Small count of waiting comments next to the menu item. */
async function bcBadge(){
  if(typeof isOwner!=='function'||!isOwner())return;
  const {count}=await sb.from('blog_comments').select('id',{count:'exact',head:true}).eq('status','pending');
  const a=document.querySelector('#nav a[data-pg="comments"]');if(!a)return;
  let b=a.querySelector('.nav-badge');if(!count){b?.remove();return}
  if(!b){b=document.createElement('span');b.className='nav-badge';a.append(b)}b.textContent=count;
}
