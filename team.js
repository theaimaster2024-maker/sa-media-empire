'use strict';
/* Team page (owner only): see managers, which channels they work on, set a new password, add a manager.
   Passwords are typed by the owner and sent straight to the team-admin function. */
async function renderTeam(){
  const v=$('#view');
  v.innerHTML=head('Team','Your managers, their channels and their sign-in.')+'<div class="glass card empty"><div class="spin" style="margin:auto"></div></div>';
  const [p,m,c]=await Promise.all([
    sb.from('profiles').select('id,name,email,role').order('role',{ascending:false}).order('name'),
    sb.from('upload_channel_members').select('channel_id,user_id'),
    sb.from('upload_channels').select('id,name')
  ]);
  if(p.error){v.innerHTML=errorBox(p.error.message);return}
  const chan=Object.fromEntries((c.data||[]).map(x=>[x.id,x.name]));
  const rows=(p.data||[]).map(x=>{
    const chs=(m.data||[]).filter(r=>r.user_id===x.id).map(r=>chan[r.channel_id]).filter(Boolean);
    const owner=x.role==='owner';
    return `<div class="tm-row"><span class="tm-av">${esc((x.name||'?')[0])}</span>
      <div class="tm-txt"><b>${esc(x.name||'')}</b><small>${esc(x.email||'')}</small></div>
      <span class="pill">${owner?'Owner':'Manager'}</span>
      <div class="tm-ch">${owner?'<span class="hint">All channels</span>':chs.length?chs.map(n=>`<span class="pill">${esc(n)}</span>`).join(''):'<span class="hint">No channels yet</span>'}</div>
      <div class="tm-btns">${owner?'':`<button class="btn btn-ghost btn-sm" onclick="tmPassword('${x.id}','${esc(x.name||'')}')"><i class="ti ti-key"></i>New password</button>`}</div></div>`}).join('');
  v.innerHTML=head('Team','Your managers, their channels and their sign-in.',`<button class="btn btn-primary" onclick="tmAdd()"><i class="ti ti-user-plus"></i>Add manager</button>`)+
   `<section class="glass card"><div class="tm-list">${rows}</div></section>
    <p class="hint" style="margin-top:12px">Choose which channels a manager sees from Video upload → channel menu → Edit channel. Managers never see Finance, Hisab or Private notes.</p>`;
}
function tmPassword(id,name){
  dialog(`<form><h2>New password for ${esc(name)}</h2><p class="dlg-sub">Type a new password, then give it to ${esc(name.split(' ')[0])}. Their old password stops working right away.</p>
    <label class="fld"><span>New password</span><input class="inp" name="password" type="text" minlength="8" maxlength="72" autocomplete="new-password" required></label>
    <p class="hint">At least 8 characters. Mix letters, numbers and a symbol.</p>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save password</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('[type=submit]');btn.disabled=true;
      const r=await tmCall({action:'set_password',user_id:id,password:e.target.password.value});
      if(r.error){d.querySelector('.err').textContent=r.error;btn.disabled=false;return}
      d.close();toast(`New password saved for ${name}`)};
  });
}
function tmAdd(){
  dialog(`<form><h2>Add a manager</h2><p class="dlg-sub">They can sign in right away with this email and password. Then pick their channels in Edit channel.</p>
    <label class="fld"><span>Full name</span><input class="inp" name="name" maxlength="80" required></label>
    <label class="fld"><span>Email</span><input class="inp" name="email" type="email" required></label>
    <label class="fld"><span>Password</span><input class="inp" name="password" type="text" minlength="8" maxlength="72" autocomplete="new-password" required></label>
    <p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Add manager</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target,btn=f.querySelector('[type=submit]');btn.disabled=true;
      const r=await tmCall({action:'create_manager',name:f.name.value,email:f.email.value,password:f.password.value});
      if(r.error){d.querySelector('.err').textContent=r.error;btn.disabled=false;return}
      d.close();toast('Manager added');renderTeam()};
  });
}
async function tmCall(body){
  const {data,error}=await sb.functions.invoke('team-admin',{body});
  if(error){try{return {error:(await error.context.json()).error||error.message}}catch{return {error:error.message}}}
  return data||{};
}
