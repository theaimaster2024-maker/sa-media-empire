'use strict';
/* Hisab AI rich replies: **bold**, • bullets and ```chart {json}``` blocks drawn as animated SVG charts. */
function hcEsc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function hcNum(v,unit){const a=Math.abs(+v||0);let s=a>=10000000?(a/10000000).toFixed(1).replace(/\.0$/,'')+' কোটি':a>=100000?(a/100000).toFixed(1).replace(/\.0$/,'')+' লাখ':a>=1000?(a/1000).toFixed(a>=10000?0:1).replace(/\.0$/,'')+'k':String(Math.round(a));return (v<0?'−':'')+(unit==null?'৳':unit)+s}
const HC_COL=['var(--hc1)','var(--hc2)','var(--hc3)','var(--hc4)','var(--hc5)','var(--hc6)'];
function hcChart(sp){
  try{
    const labels=(sp.labels||[]).map(String),series=(sp.series||[]).filter(s=>Array.isArray(s.data)).slice(0,4),unit=sp.unit;
    if(!labels.length||!series.length)return '';
    const type=['bar','line','pie'].includes(sp.type)?sp.type:'bar';
    const W=320,H=180,P={l:38,r:8,t:10,b:30};
    let svg='',legend='';
    if(series.length>1||type==='pie')legend=`<div class="hc-leg">${(type==='pie'?labels:series.map(s=>s.name||'')).map((n,i)=>`<span><i style="background:${HC_COL[i%6]}"></i>${hcEsc(n)}</span>`).join('')}</div>`;
    if(type==='pie'){
      const d=series[0].data.map(v=>Math.max(0,+v||0)),tot=d.reduce((a,b)=>a+b,0)||1;let acc=0;const R=62,C=2*Math.PI*R;
      svg=`<svg viewBox="0 0 ${W} ${H}" class="hc-svg"><g transform="translate(${W/2},${H/2}) rotate(-90)">${d.map((v,i)=>{const f=v/tot,s=acc;acc+=f;return `<circle r="${R}" fill="none" stroke="${HC_COL[i%6]}" stroke-width="30" stroke-dasharray="${Math.max(0,C*f-2)} ${C}" stroke-dashoffset="${-C*s}" class="hc-pie" style="animation-delay:${i*90}ms"/>`}).join('')}</g>
        <text x="${W/2}" y="${H/2+5}" text-anchor="middle" class="hc-tot">${hcEsc(hcNum(tot,unit))}</text></svg>`;
      legend=`<div class="hc-leg">${labels.map((n,i)=>`<span><i style="background:${HC_COL[i%6]}"></i>${hcEsc(n)} <b>${Math.round((+series[0].data[i]||0)/tot*100)}%</b></span>`).join('')}</div>`;
    }else{
      const all=series.flatMap(s=>s.data.map(v=>+v||0)),max=Math.max(1,...all),min=Math.min(0,...all),span=max-min||1;
      const iw=W-P.l-P.r,ih=H-P.t-P.b,y=v=>P.t+ih-(v-min)/span*ih,step=iw/labels.length;
      const grid=[0,.5,1].map(f=>{const v=min+span*f;return `<line x1="${P.l}" x2="${W-P.r}" y1="${y(v)}" y2="${y(v)}" class="hc-grid"/><text x="${P.l-5}" y="${y(v)+3}" text-anchor="end" class="hc-ax">${hcEsc(hcNum(v,unit))}</text>`}).join('');
      const xl=labels.map((l,i)=>(labels.length<=8||i%Math.ceil(labels.length/8)===0)?`<text x="${P.l+step*i+step/2}" y="${H-10}" text-anchor="middle" class="hc-ax">${hcEsc(l.length>7?l.slice(0,7):l)}</text>`:'').join('');
      let body='';
      if(type==='bar'){
        const bw=Math.min(28,step*.7/series.length);
        series.forEach((s,k)=>labels.forEach((l,i)=>{const v=+s.data[i]||0,x=P.l+step*i+step/2-bw*series.length/2+bw*k,y0=y(0),y1=y(v);
          body+=`<rect x="${x+1}" y="${Math.min(y0,y1)}" width="${Math.max(2,bw-2)}" height="${Math.max(1,Math.abs(y0-y1))}" rx="4" fill="${HC_COL[k%6]}" class="hc-bar" style="animation-delay:${i*60+k*30}ms;transform-origin:center ${y0}px"><title>${hcEsc(l)}: ${hcEsc(hcNum(v,unit))}</title></rect>`;
          if(series.length===1&&labels.length<=7)body+=`<text x="${x+bw/2}" y="${Math.min(y0,y1)-4}" text-anchor="middle" class="hc-val" style="animation-delay:${i*60+300}ms">${hcEsc(hcNum(v,unit))}</text>`;}));
      }else{
        series.forEach((s,k)=>{const pts=labels.map((l,i)=>[P.l+step*i+step/2,y(+s.data[i]||0)]);const d=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
          body+=`<path d="${d} L${pts[pts.length-1][0]} ${y(min)} L${pts[0][0]} ${y(min)} Z" fill="${HC_COL[k%6]}" class="hc-area"/><path d="${d}" fill="none" stroke="${HC_COL[k%6]}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="hc-line"/>`+
            pts.map((p,i)=>`<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="${HC_COL[k%6]}" class="hc-dot" style="animation-delay:${400+i*50}ms"><title>${hcEsc(labels[i])}: ${hcEsc(hcNum(s.data[i],unit))}</title></circle>`).join('');});
      }
      svg=`<svg viewBox="0 0 ${W} ${H}" class="hc-svg">${grid}${body}${xl}</svg>`;
    }
    return `<div class="hc">${sp.title?`<div class="hc-t">${hcEsc(sp.title)}</div>`:''}${svg}${legend}</div>`;
  }catch(e){return ''}
}
function hcRich(text){
  const parts=String(text||'').split(/```chart\s*([\s\S]*?)```/);
  return parts.map((p,i)=>{
    if(i%2){try{return hcChart(JSON.parse(p))}catch(e){return ''}}
    return hcEsc(p).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/^\s*[-•]\s+(.*)$/gm,'<span class="hc-li">• $1</span>').replace(/\n{2,}/g,'<br>').replace(/\n/g,'<br>').replace(/(<\/span>)<br>/g,'$1');
  }).join('');
}

/* Hisab — the owner's phone money tracker, inside SA Media (owner-only).
   Data: hisab_accounts / hisab_txns / hisab_debts, synced by the Hisab Android app.
   Business rows from the phone arrive in finance_income / finance_expenses as pending (origin='hisab') and wait for approval. */
const H={max:false,tab:localStorage.getItem('hisab-tab')||'personal',acc:[],tx:[],debts:[],shares:[],marks:[],chat:[],loaded:false,f:'all',q:'',hide:localStorage.getItem('hisab-hide')==='1',busy:false,img:null,min:localStorage.getItem('hisab-min')!=='0',per:(()=>{try{return JSON.parse(localStorage.getItem('hisab-per'))||{k:'30'}}catch{return {k:'30'}}})()};
const OWNER_MONEY={owner_salary:'Owner salary',partner_share:'Partner share',owner_loan:'Loan to owner',owner_withdrawal:'Owner withdrawal',owner_invest:'Owner put money in',loan_repay:'Owner paid loan back'};
const DEBT_SIGN={lent:1,repaid:1,got_back:-1,borrowed:-1};

/* The owner's own-channel money profile. Its key and its name are kept in app_settings (owner only), not in this file. */
const HO={k:'own',l:'Own channel'};
async function loadHisab(){
  const since=new Date(Date.now()-400*864e5).toISOString();
  const [a,t,d,c,sh,mk,own]=await Promise.all([
    sb.from('hisab_accounts').select('*').eq('deleted',false).order('name'),
    sb.from('hisab_txns').select('*').eq('deleted',false).gte('ts',since).order('ts',{ascending:false}).limit(4000),
    sb.from('hisab_debts').select('*').eq('deleted',false).order('ts'),
    sb.from('hisab_chat').select('role,text,created_at').order('id',{ascending:false}).limit(30),
    sb.from('hisab_account_shares').select('*'),
    sb.from('hisab_earmarks').select('*').order('created_at'),
    sb.from('app_settings').select('value').eq('key','hisab_own_profile').maybeSingle()
  ]);
  const err=[a,t,d,c].find(r=>r.error);if(err)throw err.error;
  H.acc=a.data||[];H.tx=t.data||[];H.debts=d.data||[];H.chat=(c.data||[]).reverse();H.shares=sh.data||[];H.marks=mk.data||[];
  /* Own-channel profile: from the setting; if that is missing, from the rows themselves, so nothing is ever saved under a wrong key. */
  let cfg=null;try{cfg=JSON.parse(own?.data?.value||'null')}catch{}
  const seen=[...H.acc,...H.tx,...H.marks,...H.shares].map(x=>x.profile).find(v=>v&&v!=='personal'&&v!=='business');
  HO.k=cfg?.k||seen||HO.k;HO.l=cfg?.l||(seen?seen[0].toUpperCase()+seen.slice(1):HO.l);
  H_NAME[HO.k]=HO.l;H.loaded=true;H.at=Date.now();
}
const hk=v=>H.hide?'৳ •••••':taka(v);
const dhakaMonth=iso=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit'}).format(new Date(iso));
const txTime=iso=>new Date(iso).toLocaleString('en-GB',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false});
const DEBT_CATS=['lent','debt_repay','debt_back','borrowed'];
function hPeople(){const p={};H.debts.forEach(d=>p[d.person]=(p[d.person]||0)+(DEBT_SIGN[d.type]||0)*n(d.amount));return p}
function hMonth(profile,mk){
  let out=0,inc=0;
  H.tx.filter(t=>t.profile===profile&&!['ignored'].includes(t.status)&&dhakaMonth(t.ts)===mk&&!DEBT_CATS.includes(t.category)).forEach(t=>{
    if(t.dir==='out')out+=n(t.amount)+n(t.fee);else if(t.dir==='self')out+=n(t.fee);else if(t.dir==='in')inc+=n(t.amount)+n(t.incentive)});
  return {out,inc};
}
/* ── Period: 7 / 30 / 90 days, 1 year, one month, custom dates, or everything (Dhaka days) ── */
const dhakaDay=iso=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));
const H_PER=[['7','7 days'],['30','30 days'],['90','90 days'],['365','1 year'],['month','Month'],['custom','Custom'],['all','All']];
function hRange(){
  const today=dhakaDay(new Date().toISOString()),p=H.per||{k:'30'},back=d=>dhakaDay(new Date(Date.now()-(d-1)*864e5).toISOString());
  if(p.k==='all')return {from:'0000-01-01',to:'9999-12-31',label:'All time'};
  if(p.k==='month'){const m=/^\d{4}-\d{2}$/.test(p.m||'')?p.m:today.slice(0,7),[y,mo]=m.split('-').map(Number);return {from:m+'-01',to:m+'-'+String(new Date(y,mo,0).getDate()).padStart(2,'0'),label:monthLabel(m,true)}}
  if(p.k==='custom'){let a=p.from||today,b=p.to||today;if(a>b)[a,b]=[b,a];return {from:a,to:b,label:a===b?fmtDate(a):fmtDate(a)+' – '+fmtDate(b)}}
  const d=+p.k||30;return {from:back(d),to:today,label:d===365?'Last 1 year':'Last '+d+' days'};
}
const inRange=(day,r)=>day>=r.from&&day<=r.to;
function hPeriod(profile,r){
  let out=0,inc=0;const cats={};
  H.tx.filter(t=>t.profile===profile&&t.status!=='ignored'&&!DEBT_CATS.includes(t.category)&&inRange(dhakaDay(t.ts),r)).forEach(t=>{
    const o=t.dir==='out'?n(t.amount)+n(t.fee):t.dir==='self'?n(t.fee):0;
    if(o){out+=o;const k=t.dir==='self'?'fees':(t.category||'other');cats[k]=(cats[k]||0)+o}
    if(t.dir==='in')inc+=n(t.amount)+n(t.incentive)});
  return {out,inc,cats};
}
function hBars(rows,total){
  return rows.map(([l,v,sub])=>`<div class="li" style="grid-template-columns:minmax(0,1fr) auto;row-gap:5px"><div class="li-t">${esc(l)}${sub?` <span class="hint">${sub}</span>`:''}</div><span class="amt">${hk(v)} <small class="hint">${total?Math.round(v/total*100):0}%</small></span>
    <div style="grid-column:1/-1;height:6px;border-radius:99px;background:rgba(21,48,46,.08);overflow:hidden"><div style="height:100%;width:${total?Math.max(2,Math.round(v/total*100)):0}%;background:var(--c,var(--teal));border-radius:99px"></div></div></div>`).join('');
}
function hCatCard(profile,r){
  const m=hPeriod(profile,r),rows=Object.entries(m.cats).sort((a,b)=>b[1]-a[1]);
  return `<section class="glass card"><div class="card-h"><h2>Where the money went</h2><span class="sub">${esc(r.label)} — ${hk(m.out)} spent</span></div><div class="list">${hBars(rows,m.out)||'<div class="empty">No spending in this period.</div>'}</div></section>`;
}
/* Who owns how much, whatever bank the money sits in. */
/* One colour per owner, the same everywhere: Personal teal, SA Media amber, own channel violet. */
const hCol=p=>p==='personal'?'var(--pc-personal);--c2:var(--pc-personal-2)':p==='business'?'var(--pc-business);--c2:var(--pc-business-2)':p==='all'?'var(--ink-2);--c2:var(--ink-3)':'var(--pc-own);--c2:var(--pc-own-2)';
const hPct=(v,t)=>t>0?(v/t*100<1&&v>0?'<1':Math.round(v/t*100))+'%':'0%';
function hOverview(){
  const ks=['personal','business',HO.k],v=ks.map(hProfileTotal),sum=v.reduce((s,x)=>s+x,0),ic=['ti-user','ti-building','ti-brand-youtube'],nm=['Personal','SA Media',HO.l];
  const pos=v.filter(x=>x>0).reduce((s,x)=>s+x,0);
  return `<div class="glass hz-sum" id="h-sum" role="tablist">${ks.map((k,i)=>`<button class="hz-cell ${H.tab===k?'on':''}" data-k="${k}" role="tab" aria-selected="${H.tab===k}" style="--c:${hCol(k)}"><small><i class="ti ${ic[i]}"></i>${esc(nm[i])}</small><b>${hk(v[i])}</b></button>`).join('')}<button class="hz-cell tot ${H.tab==='all'?'on':''}" data-k="all" role="tab" aria-selected="${H.tab==='all'}" style="--c:var(--ink-2)" title="See how much is in each bank account right now"><small><i class="ti ti-building-bank"></i>All accounts</small><b>${hk(sum)}</b></button>
   <div class="hz-share" aria-hidden="true">${v.map((x,i)=>x>0?`<i style="width:${(x/pos*100).toFixed(2)}%;--c:${hCol(ks[i])}"></i>`:'').join('')}</div>
   <div class="hz-legend">${ks.map((k,i)=>`<span style="--c:${hCol(k)}"><i></i>${esc(nm[i])} <b>${v[i]>0?hPct(v[i],pos):'ধারে আছে'}</b></span>`).join('')}<span class="hint">of all the money in your accounts</span></div></div>`;
}
/* The SA Media book (same number as the Dashboard) against what the accounts say. USDT is held apart: its cost was booked when it was bought. */
function hBookLine(){
  const isU=a=>/binance|usdt/i.test((a.name||'')+' '+(a.provider||''));
  const usdt=H.acc.filter(a=>a.profile==='business'&&!a.archived&&isU(a)).reduce((s,a)=>s+n(a.balance),0)+hShareRows('business').filter(x=>isU(x.acc)).reduce((s,x)=>s+n(x.share.amount),0);
  const share=hProfileTotal('business'),book=balance(),gap=Math.round(book-(share-usdt));
  return `<p class="hint" style="margin-top:10px;position:relative;z-index:1">Book ${hk(book)} + Binance USDT ${hk(usdt)} = SA Media share ${hk(book+usdt)}. The book is the same number as on the Dashboard.${Math.abs(gap)>=1?` <b style="color:var(--rose)">The accounts hold ${hk(Math.abs(gap))} ${gap>0?'less':'more'} than the book says — something is not recorded.</b>`:' <b style="color:var(--teal-deep)">Book and accounts match.</b>'}</p>`;
}
function hChips(profile,empty){
  const all=H.acc.filter(a=>a.profile===profile&&!a.archived),own=all.filter(a=>!(a.mixed&&Math.abs(n(a.balance))<0.5)),sh=hShareRows(profile);
  return own.map(accChip).join('')+sh.map(({share,acc})=>`<div class="h-acc"><small>${esc(acc.name)} <span class="pill grey"><i class="hz-dot" style="--c:${hCol(profile)}"></i>${esc(H_NAME[profile]||profile)} share</span></small><b>${hk(share.amount)}</b>${acc.bank_balance!=null?`<small class="hint">Bank balance ${hk(acc.bank_balance)}</small>`:''}</div>`).join('')||(all.length?'':`<span class="hint">${empty}</span>`);
}
/* SA Media cost per channel: this period and since the start. No channel = whole business. */
function hChannelCard(r){
  const rows={},get=id=>rows[id||'-']||(rows[id||'-']={name:id?(chName(id)||'Channel'):'Whole business',per:0,life:0,inc:0});
  D.expenses.filter(e=>e.approval_status==='paid').forEach(e=>{const o=get(e.channel_id),d=String(e.payment_date||e.date||'').slice(0,10);o.life+=n(e.amount);if(inRange(d,r))o.per+=n(e.amount)});
  D.income.filter(i=>(i.status||'received')==='received').forEach(i=>{get(i.channel_id).inc+=n(i.amount)});
  const list=Object.values(rows).sort((a,b)=>b.life-a.life),tp=list.reduce((s,o)=>s+o.per,0),tl=list.reduce((s,o)=>s+o.life,0),ti=list.reduce((s,o)=>s+o.inc,0);
  const cats={};D.expenses.filter(e=>e.approval_status==='paid'&&inRange(String(e.payment_date||e.date||'').slice(0,10),r)).forEach(e=>cats[e.category||'Other']=(cats[e.category||'Other']||0)+n(e.amount));
  const g='grid-template-columns:minmax(0,1.4fr) repeat(3,minmax(0,1fr));gap:10px;align-items:center',num='text-align:right;font-variant-numeric:tabular-nums';
  return `<div class="hz-cols hz-wide"><div class="stack"><section class="glass card"><div class="card-h"><h2>Cost by channel</h2><span class="sub">Paid expenses. No channel named = whole business.</span></div>
   <div class="list"><div class="li" style="${g}"><small class="hint">Channel</small><small class="hint" style="${num}">${esc(r.label)}</small><small class="hint" style="${num}">Lifetime cost</small><small class="hint" style="${num}">Lifetime income</small></div>
   ${list.map(o=>`<div class="li" style="${g}"><div class="li-t">${esc(o.name)}</div><span style="${num}">${hk(o.per)}</span><b style="${num}">${hk(o.life)}</b><span class="amt in" style="${num}">${o.inc?hk(o.inc):'—'}</span></div>`).join('')}
   <div class="li" style="${g}"><b>Total</b><b style="${num}">${hk(tp)}</b><b style="${num}">${hk(tl)}</b><b style="${num}">${hk(ti)}</b></div></div></section></div>
  <div class="stack"><section class="glass card"><div class="card-h"><h2>What SA Media paid for</h2><span class="sub">${esc(r.label)} — ${hk(tp)}</span></div><div class="list">${hBars(Object.entries(cats).sort((a,b)=>b[1]-a[1]),tp)||'<div class="empty">No paid expenses in this period.</div>'}</div></section></div></div>`;
}
const ASKING=['asking','pending'];
function askCard(profile){
  const qs=H.tx.filter(t=>t.profile===profile&&ASKING.includes(t.status)&&!t.deleted);
  if(!qs.length)return '';
  return `<section class="glass card h-askcard"><div class="card-h"><h2><i class="ti ti-help-circle" style="color:var(--sun)"></i> উত্তর দিন — ${qs.length}টা প্রশ্ন</h2><span class="sub">Unanswered on the phone. Answer here and the phone updates too.</span></div>
   <div class="list">${qs.slice(0,12).map(t=>{let o=[];try{o=JSON.parse(t.options||'[]')}catch{}
     const extra=profile==='business'&&t.dir!=='in'?['💼 Salary','🤝 Partner share','💸 Loan','🏧 Withdrawal','🎬 '+HO.l]:profile===HO.k?['👤 পার্সোনাল','🏢 বিজনেস']:['🏢 বিজনেস','🎬 '+HO.l];
     return `<div class="h-q" id="q-${t.id}"><div class="h-q-top"><div><b>${esc(t.question||`৳${Math.round(n(t.amount)).toLocaleString('en-IN')} ${t.dir==='in'?'এসেছে':'গেছে'} — এটা কিসের?`)}</b>
       <div class="li-s">${txTime(t.ts)} — ${esc(t.provider||'')}${t.counterparty?' — '+esc(t.counterparty):''}</div></div><span class="amt ${t.dir==='in'?'in':'out'}">${t.dir==='in'?'+':'−'}${hk(t.amount)}</span></div>
       <div class="h-opts">${[...o,...extra].map(x=>`<button class="btn btn-ghost btn-sm" onclick="hisabAnswer('${t.id}',this.textContent)">${esc(x)}</button>`).join('')}</div>
       <form class="h-ask" onsubmit="event.preventDefault();hisabAnswer('${t.id}',this.a.value)"><input class="inp" name="a" placeholder="নিজে লিখুন… (যেমন: আম্মুকে দিলাম)"><button class="btn btn-primary btn-sm">Save</button></form></div>`}).join('')}</div></section>`;
}
async function hisabAnswer(id,text){
  text=String(text||'').trim();if(!text)return;const box=$('#q-'+id);if(box)box.style.opacity=.5;
  const {data,error}=await sb.functions.invoke('hisab-ai',{body:{action:'answer',id,text}});
  if(error||data?.error){if(box)box.style.opacity=1;return toast(data?.error||error.message)}
  toast(data.profile==='business'?'Saved as business — waiting for your OK':data.profile===HO.k?'Saved to '+HO.l:'Saved');hisabReload();
}
const fromPhone=()=>[...D.income.filter(i=>i.origin==='hisab'&&i.status==='pending').map(i=>({kind:'in',r:i})),...D.expenses.filter(e=>e.origin==='hisab'&&e.approval_status==='pending').map(e=>({kind:'out',r:e}))];

async function renderHisab(){
  if(!H.loaded){$('#view').innerHTML='<div class="glass card empty"><div class="spin" style="margin:0 auto 10px"></div>Loading Hisab…</div>';try{await loadHisab()}catch(e){$('#view').innerHTML=errorBox(e.message);return}}
  const biz=H.tab==='business';
  const r0=hRange(),pk=H.per.k||'30';
  const perMenu=`<span class="hz-per"><i class="ti ti-calendar"></i>${esc(r0.label)}</span><details class="menu" id="h-permenu"><summary class="icon-btn" title="Change period" aria-label="Change period"><i class="ti ti-dots"></i></summary><div class="menu-pop hz-pop">
     <small>Show</small>${H_PER.filter(([k])=>k!=='month'&&k!=='custom').map(([k,l])=>`<button data-k="${k}" class="${pk===k?'on':''}">${k==='all'?'All time':'Last '+l}${pk===k?'<i class="ti ti-check"></i>':''}</button>`).join('')}
     <hr><small>One month</small><label class="hz-f"><span>Month</span><input type="month" id="h-pm" value="${pk==='month'?esc(r0.from.slice(0,7)):''}"></label>
     <hr><small>Custom dates</small><label class="hz-f"><span>From</span><input type="date" id="h-pf" value="${pk==='custom'?esc(r0.from):''}"></label><label class="hz-f"><span>To</span><input type="date" id="h-pt" value="${pk==='custom'?esc(r0.to):''}"></label>
     <button class="on" id="h-pgo" style="justify-content:center;margin-top:4px">Show these dates</button></div></details>`;
  $('#view').innerHTML=head('Hisab',`${H.tab==='all'?'Every bank account and wallet as it stands right now.':biz?'SA Media business money.':H.tab===HO.k?esc(HO.l)+' money, kept apart from Personal and Business.':'Your personal money. Only you can see this.'} <span class="hint">${H.acc.length?`Phone synced ${hLastSync()}`:'Waiting for the phone app to sync.'}</span>`,
    `${perMenu}<button class="icon-btn" title="${H.hide?'Show':'Hide'} amounts" onclick="H.hide=!H.hide;localStorage.setItem('hisab-hide',H.hide?'1':'0');renderHisab()"><i class="ti ${H.hide?'ti-eye-off':'ti-eye'}"></i></button>
     <button class="icon-btn" title="Refresh" onclick="hisabReload()"><i class="ti ti-refresh"></i></button><button class="btn btn-primary" onclick="hisabAdd()"><i class="ti ti-plus"></i>Add</button>`)+
  `${hOverview()}
  <div class="stack hz-main" id="h-main" style="--c:${hCol(H.tab)}">${hisabMain()}</div>${hisabChatCard()}`;
  bindHisabSum();
  const setPer=p=>{H.per={...H.per,...p};localStorage.setItem('hisab-per',JSON.stringify(H.per));renderHisab()};
  $('#h-permenu').querySelectorAll('button[data-k]').forEach(b=>b.onclick=()=>setPer({k:b.dataset.k}));
  $('#h-pm').onchange=e=>{if(e.target.value)setPer({k:'month',m:e.target.value})};
  $('#h-pgo').onclick=()=>{const a=$('#h-pf').value,b=$('#h-pt').value;if(!a&&!b)return toast('Pick a From or To date first');setPer({k:'custom',from:a||b,to:b||a})};
  bindHisabList();bindChat();
}
/* Every real account as it stands now, and whose money is inside it. */
function hisabAll(){
  const rows=H.acc.filter(a=>!a.archived).map(a=>{const sh=H.shares.filter(x=>x.account_client_id===a.client_id&&Math.abs(n(x.amount))>=0.5),real=n(a.balance)+sh.reduce((s,x)=>s+n(x.amount),0);
    const parts=[[a.profile,n(a.balance)],...sh.map(x=>[x.profile,n(x.amount)])].filter(([,v],i)=>Math.abs(v)>=0.5||(!i&&!sh.length));return {a,real,parts}}).sort((x,y)=>y.real-x.real);
  const total=rows.reduce((s,r)=>s+r.real,0),nm=p=>p==='business'?'SA Media':(H_NAME[p]||p);
  return `<section class="glass slab hz-slab"><div class="hz-total"><div class="slab-label">In all accounts right now</div><div class="money-xl">${H.hide?'•••••':`<span class="cur">৳</span>${Math.round(total).toLocaleString('en-IN')}`}</div></div>
    <div class="h-accs">${rows.map(r=>`<div class="h-acc"><small>${esc(r.a.name)}</small><b>${hk(r.real)}</b></div>`).join('')}</div></section>
  <section class="glass card"><div class="card-h"><h2>Each account, and whose money is in it</h2><span class="sub">Real balance = all parts added. A minus part means that person has used someone else’s money from this account.</span></div>
   <div class="list">${rows.map(r=>{const pos=r.parts.filter(([,v])=>v>0).reduce((s,[,v])=>s+v,0),off=r.a.bank_balance!=null&&Math.abs(n(r.a.bank_balance)-r.real)>=1;
     return `<div class="li hz-accrow"><div class="li-ic"><i class="ti ${/bkash|nagad|rocket/i.test(r.a.name+' '+(r.a.provider||''))?'ti-device-mobile':/binance|usdt/i.test(r.a.name+' '+(r.a.provider||''))?'ti-currency-bitcoin':'ti-building-bank'}"></i></div>
      <div style="min-width:0"><div class="li-t">${esc(r.a.name)}${off?` <span class="pill sun" title="The phone last saw this balance from the bank">Bank says ${hk(r.a.bank_balance)}</span>`:''}</div>
       <div class="hz-parts">${r.parts.map(([p,v])=>`<span class="hz-part ${v<0?'neg':''}" style="--c:${hCol(p)}"><i></i>${esc(nm(p))} <b>${hk(v)}</b> <em>${v<0?'ধার নেওয়া':hPct(v,pos)}</em></span>`).join('')}</div>
       <div class="hz-share" style="margin:8px 0 0">${r.parts.filter(([,v])=>v>0).map(([p,v])=>`<i style="width:${(v/pos*100).toFixed(2)}%;--c:${hCol(p)}" title="${esc(nm(p))} ${hPct(v,pos)}"></i>`).join('')}</div></div>
      <b class="hz-real">${hk(r.real)}</b><button class="btn btn-ghost btn-sm" onclick="hisabSplit('${r.a.client_id}')">Edit split</button></div>`}).join('')||'<div class="empty">No accounts yet. Add balances in the phone app.</div>'}
    <div class="li hz-accrow"><div class="li-ic"><i class="ti ti-sum"></i></div><div class="li-t">Total</div><b class="hz-real">${hk(total)}</b><span></span></div></div></section>`;
}
function bindHisabSum(){const s=$('#h-sum');if(s)s.onclick=e=>{const b=e.target.closest('[data-k]');if(!b)return;H.tab=b.dataset.k;localStorage.setItem('hisab-tab',H.tab);H.f='all';renderHisab()}}
function hisabMain(){return H.tab==='all'?hisabAll():H.tab==='business'?hisabBusiness():H.tab===HO.k?hisabOwn():hisabPersonal()}
const H_NAME={personal:'Personal',business:'Business'};
function hLastSync(){const t=[...H.acc,...H.tx].map(x=>x.updated_at).sort().pop();return t?txTime(t):'—'}

function hisabPersonal(){
  const r=hRange(),m=hPeriod('personal',r),total=hProfileTotal('personal');
  const ppl=Object.entries(hPeople()).filter(([,v])=>Math.abs(v)>0.5),owed=ppl.filter(([,v])=>v>0).reduce((s,[,v])=>s+v,0),owe=ppl.filter(([,v])=>v<0).reduce((s,[,v])=>s-v,0);
  return `<section class="glass slab hz-slab"><div class="hz-total"><div class="slab-label">Personal money now</div><div class="money-xl">${H.hide?'•••••':`<span class="cur">৳</span>${Math.round(total).toLocaleString('en-IN')}`}</div></div>
    <div class="h-accs">${hChips('personal','No accounts yet. Add balances in the phone app.')}</div></section>
  ${askCard('personal')}
  <div class="row r-3">${kpi('ti-arrow-up-right','Spent',hk(m.out),esc(r.label),'rose')}${kpi('ti-arrow-down-left','Came in',hk(m.inc),esc(r.label))}${kpi('ti-users','পাওনা / দেনা',`${hk(owed)}`,`You owe ${hk(owe)}`,'sun')}</div>
  <div class="hz-cols"><div class="stack">${hisabTxCard('personal')}</div><div class="stack">${hCatCard('personal',r)}
  <section class="glass card"><div class="card-h"><h2>পাওনা / দেনা</h2><span class="sub">+ they owe you, − you owe</span></div><div class="list">${ppl.map(([p,v])=>`<div class="li" style="grid-template-columns:36px minmax(0,1fr) auto"><div class="li-ic ${v>0?'in':'out'}"><i class="ti ti-user"></i></div><div class="li-t">${esc(p)}</div><span class="amt ${v>0?'in':'out'}">${v>0?'+':'−'}${hk(Math.abs(v))}</span></div>`).join('')||'<div class="empty">Nothing owed either way.</div>'}</div></section></div></div>`;
}
function accChip(a){return `<div class="h-acc"><small>${esc(a.name)}${a.mixed?' <span class="pill grey">shared</span>':''}</small><b>${hk(a.balance)}</b>${a.mixed&&a.bank_balance!=null?`<small class="hint">Bank balance ${hk(a.bank_balance)}</small>`:''}</div>`}

function hisabBusiness(){
  const r=hRange();
  const om={};H.tx.filter(t=>t.profile==='business'&&t.owner_money&&t.status!=='ignored'&&inRange(dhakaDay(t.ts),r)).forEach(t=>om[t.owner_money]=(om[t.owner_money]||0)+n(t.amount));
  const waiting=fromPhone();
  return `<section class="glass slab hz-slab"><div class="hz-total"><div class="slab-label">Money in the business (SA Media)</div><div class="money-xl">${H.hide?'•••••':`<span class="cur">৳</span>${Math.round(balance()).toLocaleString('en-IN')}`}</div></div>
    <div class="h-accs">${hChips('business','Mark Wise as a Business account in the phone app to see it here.')}</div>
    ${hBookLine()}</section>
  ${askCard('business')}
  ${waiting.length?`<section class="glass card"><div class="card-h"><h2>From the Hisab app — needs your OK</h2><span class="sub">${waiting.length} waiting. They count only after you approve.</span></div>
   <div class="list">${waiting.map(({kind,r})=>`<div class="li"><div class="li-ic ${kind}"><i class="ti ti-device-mobile"></i></div>
     <div style="min-width:0"><div class="li-t">${esc(kind==='in'?r.source:r.payee)} <span class="pill sun">${esc(kind==='in'?'Income':r.category)}</span></div><div class="li-s">${fmtDate(r.date)}${r.channel_id?' — '+esc(chName(r.channel_id)):''}${r.description?' — '+esc(r.description):''}</div></div>
     <span class="amt ${kind}">${kind==='in'?'+':'−'}${hk(r.amount)}</span>
     <div style="display:flex;gap:6px"><button class="btn btn-primary btn-sm" onclick="hisabApprove('${kind}','${r.id}')">Approve</button><button class="btn btn-ghost btn-sm" onclick="openEntry('${kind}','${r.id}')">Edit</button>${r.hisab_txn_id?`<button class="btn btn-ghost btn-sm" title="It was personal money" onclick="hisabNotBiz('${r.hisab_txn_id}')">Personal</button>`:''}</div></div>`).join('')||'<div class="empty"><i class="ti ti-circle-check"></i><b>All clear</b>Nothing from the phone is waiting.</div>'}</div></section>`:''}
  ${Object.values(om).some(v=>v)?`<div class="row r-4">${Object.entries(OWNER_MONEY).slice(0,4).map(([k,l])=>kpi('ti-user-dollar',l,hk(om[k]||0),esc(r.label),'sun')).join('')}</div>`:''}
  ${hChannelCard(r)}
  ${hisabTxCard('business')}`;
}


/* ── Own-channel profile: own money, own accounts' shares, earmarks ── */
function hShareRows(profile){return H.shares.filter(x=>x.profile===profile&&n(x.amount)!==0).map(x=>({share:x,acc:H.acc.find(a=>a.client_id===x.account_client_id)})).filter(r=>r.acc)}
function hProfileTotal(profile){
  const own=H.acc.filter(a=>a.profile===profile&&!a.archived).reduce((s,a)=>s+n(a.balance),0);
  return own+H.shares.filter(x=>x.profile===profile).reduce((s,x)=>s+n(x.amount),0);
}
function hisabOwn(){
  const r=hRange(),m=hPeriod(HO.k,r),total=hProfileTotal(HO.k);
  const own=H.acc.filter(a=>a.profile===HO.k&&!a.archived),shared=hShareRows(HO.k);
  const marks=H.marks.filter(x=>x.profile===HO.k),marked=marks.reduce((s,x)=>s+n(x.amount),0),rest=total-marked;
  const split=H.acc.filter(a=>a.mixed||H.shares.some(x=>x.account_client_id===a.client_id));
  return `<section class="glass slab hz-slab"><div class="hz-total"><div class="slab-label">${esc(HO.l)} money now</div><div class="money-xl">${H.hide?'•••••':`<span class="cur">৳</span>${Math.round(total).toLocaleString('en-IN')}`}</div></div>
    <div class="h-accs">${own.map(accChip).join('')}${shared.map(({share,acc})=>`<div class="h-acc"><small>${esc(acc.name)} <span class="pill grey">${esc(HO.l)} share</span></small><b>${hk(share.amount)}</b></div>`).join('')||(own.length?'':'<span class="hint">No '+esc(HO.l)+' money yet. Split a bank account below, or tell Hisab AI.</span>')}</div></section>
  ${askCard(HO.k)}
  <section class="glass card"><div class="card-h"><h2>Earmarked — set aside</h2><button class="btn btn-ghost btn-sm" onclick="hisabEarmarks()"><i class="ti ti-pencil"></i>Edit</button></div>
    <div class="list">${marks.map(x=>`<div class="li" style="grid-template-columns:36px minmax(0,1fr) auto"><div class="li-ic in"><i class="ti ti-bookmark"></i></div><div class="li-t">${esc(x.name)}${x.note?`<div class="li-s">${esc(x.note)}</div>`:''}</div><span class="amt">${hk(x.amount)}</span></div>`).join('')||'<div class="empty">Nothing set aside yet.</div>'}
     <div class="li" style="grid-template-columns:36px minmax(0,1fr) auto"><div class="li-ic"><i class="ti ti-coin"></i></div><div class="li-t">Not earmarked (বাকি)</div><span class="amt ${rest<0?'out':''}">${hk(rest)}</span></div></div></section>
  <div class="row r-3">${kpi('ti-arrow-up-right','Spent',hk(m.out),esc(r.label),'rose')}${kpi('ti-arrow-down-left','Came in',hk(m.inc),esc(r.label))}${kpi('ti-bookmark','Earmarked',hk(marked),`${marks.length} item${marks.length===1?'':'s'}`,'sun')}</div>
  ${split.length?`<section class="glass card"><div class="card-h"><h2>One bank account, many parts</h2><span class="sub">Real bank balance = all parts added together</span></div><div class="list">${split.map(a=>{const sh=H.shares.filter(x=>x.account_client_id===a.client_id),sum=n(a.balance)+sh.reduce((s,x)=>s+n(x.amount),0);
     return `<div class="li" style="grid-template-columns:36px minmax(0,1fr) auto auto"><div class="li-ic"><i class="ti ti-building-bank"></i></div><div style="min-width:0"><div class="li-t">${esc(a.name)} — ${hk(sum)}</div><div class="li-s">${H_NAME[a.profile]} ${hk(a.balance)}${sh.map(x=>` + ${H_NAME[x.profile]} ${hk(x.amount)}`).join('')}</div></div><span></span><button class="btn btn-ghost btn-sm" onclick="hisabSplit('${a.client_id}')">Edit split</button></div>`}).join('')}</div></section>`:''}
  ${hisabTxCard(HO.k)}`;
}
function hisabEarmarks(){
  const rows=H.marks.filter(x=>x.profile===HO.k);
  const row=x=>`<div class="h-mk" data-id="${x?.id||''}" style="display:grid;grid-template-columns:minmax(0,1fr) 130px 36px;gap:8px;margin-bottom:8px"><input class="inp" name="name" placeholder="Name (e.g. Sadik-এর PC)" value="${esc(x?.name||'')}"><input class="inp" name="amount" type="number" min="0" step="any" placeholder="৳" value="${esc(x?.amount??'')}"><button type="button" class="icon-btn" title="Remove" data-rm><i class="ti ti-trash"></i></button></div>`;
  dialog(`<form class="dlg-body"><h2>${esc(HO.l)} earmarks</h2><p class="dlg-sub">Parts of ${esc(HO.l)}’s money that are already set aside. The rest shows as “Not earmarked”.</p><div id="mk-rows">${rows.map(row).join('')}</div>
    <button type="button" class="btn btn-ghost btn-sm" id="mk-add"><i class="ti ti-plus"></i>Add</button><p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">Save</button></footer></form>`,d=>{
    const box=d.querySelector('#mk-rows'),bind=()=>box.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>b.closest('.h-mk').remove());bind();
    d.querySelector('#mk-add').onclick=()=>{box.insertAdjacentHTML('beforeend',row());bind()};
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const err=d.querySelector('.err');
      const keep=[...box.querySelectorAll('.h-mk')].map(r=>({id:r.dataset.id,name:r.querySelector('[name=name]').value.trim(),amount:n(r.querySelector('[name=amount]').value)})).filter(x=>x.name);
      const gone=rows.filter(x=>!keep.some(k=>k.id===x.id)).map(x=>x.id);
      try{
        if(gone.length){const r=await sb.from('hisab_earmarks').delete().in('id',gone);if(r.error)throw r.error}
        for(const k of keep){const r=k.id?await sb.from('hisab_earmarks').update({name:k.name,amount:k.amount}).eq('id',k.id):await sb.from('hisab_earmarks').insert({profile:HO.k,name:k.name,amount:k.amount});if(r.error)throw r.error}
      }catch(ex){err.textContent=ex.message;return}
      d.close();toast('Earmarks saved');hisabReload()};
  });
}
function hisabSplit(cid){
  const a=H.acc.find(x=>x.client_id===cid);if(!a)return;
  const sh=H.shares.filter(x=>x.account_client_id===cid);
  const profs=['personal','business',HO.k].filter(p=>p!==a.profile);
  dialog(`<form class="dlg-body"><h2>${esc(a.name)} — who owns which part?</h2><p class="dlg-sub">One real bank account, split between profiles. Each tab shows only its own part. Real bank balance is the total of all parts.</p>
    <div class="grid2"><label class="fld"><span>${H_NAME[a.profile]} part (৳)</span><input class="inp" name="main" type="number" step="any" value="${esc(a.balance)}"></label>
    ${profs.map(p=>`<label class="fld"><span>${H_NAME[p]} part (৳)</span><input class="inp" name="s_${p}" type="number" step="any" value="${esc(sh.find(x=>x.profile===p)?.amount??0)}"></label>`).join('')}</div>
    <p class="hint" id="sp-total"></p><p class="err" role="alert"></p><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">Save</button></footer></form>`,d=>{
    const f=d.querySelector('form'),tot=()=>{const t=n(f.main.value)+profs.reduce((s,p)=>s+n(f['s_'+p].value),0);d.querySelector('#sp-total').textContent='Real bank balance: ৳'+Math.round(t).toLocaleString('en-IN')};f.oninput=tot;tot();
    f.onsubmit=async e=>{e.preventDefault();const err=d.querySelector('.err'),main=n(f.main.value),parts=profs.map(p=>({p,v:n(f['s_'+p].value)}));
      try{
        for(const {p,v} of parts){const r=await sb.from('hisab_account_shares').upsert({account_client_id:cid,profile:p,amount:v,owner_id:user.id},{onConflict:'owner_id,account_client_id,profile'});if(r.error)throw r.error}
        const r=await sb.from('hisab_accounts').update({balance:main,mixed:true,bank_balance:main+parts.reduce((s,x)=>s+x.v,0),balance_at:new Date().toISOString()}).eq('client_id',cid);if(r.error)throw r.error;
      }catch(ex){err.textContent=ex.message;return}
      d.close();toast('Split saved');hisabReload()};
  });
}

function hisabTxCard(profile){
  const f=[['all','All'],['out','Out'],['in','In'],['self','Own transfers'],['ask','Needs answer']];
  return `<section class="glass card"><div class="card-h" style="flex-wrap:wrap"><h2>${H_NAME[profile]||'Personal'} transactions</h2>
    <div class="filters" style="margin:0"><div class="seg" id="h-f">${f.map(([k,l])=>`<button data-k="${k}" class="${H.f===k?'on':''}">${l}</button>`).join('')}</div><input class="inp search" id="h-q" placeholder="Search" value="${esc(H.q)}"></div></div>
    <div class="list" id="h-list"></div></section>`;
}
function hisabRows(){
  const q=H.q.trim().toLowerCase(),r=hRange();
  return H.tx.filter(t=>t.profile===H.tab&&t.status!=='ignored'&&inRange(dhakaDay(t.ts),r)&&(H.f==='all'||(H.f==='ask'?['asking','pending','classifying'].includes(t.status):t.dir===H.f))&&(!q||`${t.counterparty} ${t.purpose} ${t.category} ${t.provider} ${t.trx}`.toLowerCase().includes(q)));
}
function bindHisabList(){
  const draw=()=>{const rows=hisabRows();$('#h-list').innerHTML=rows.slice(0,400).map(hisabRow).join('')||'<div class="empty"><i class="ti ti-filter-off"></i><b>Nothing here</b>Change the filter, or wait for the phone to sync.</div>'};
  const seg=$('#h-f');if(!seg)return;
  seg.onclick=e=>{const b=e.target.closest('button');if(!b)return;H.f=b.dataset.k;seg.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));draw()};
  $('#h-q').oninput=e=>{H.q=e.target.value;draw()};draw();
}
function hisabRow(t){
  const ic=t.dir==='in'?'in':'out',icon=t.dir==='self'?'ti-arrows-left-right':t.dir==='in'?'ti-arrow-down-left':'ti-arrow-up-right';
  const ask=['asking','pending','classifying'].includes(t.status);
  const tag=t.owner_money?`<span class="pill sun">${OWNER_MONEY[t.owner_money]}</span>`:t.finance_kind?`<span class="pill">${t.finance_kind==='income'?'In SA Media':'In SA Media'}</span>`:ask?'<span class="pill sun">Ask</span>':'';
  return `<div class="li h-li" onclick="hisabEdit('${t.id}')"><div class="li-ic ${ic}"><i class="ti ${icon}"></i></div>
   <div style="min-width:0"><div class="li-t">${esc(t.purpose||t.counterparty||t.category||t.kind||'Transaction')}</div><div class="li-s">${txTime(t.ts)} — ${esc(t.provider||'')}${t.counterparty&&t.purpose?' — '+esc(t.counterparty):''}${t.category?' — '+esc(t.category):''}</div></div>
   <div>${tag}</div><span class="amt ${ic}">${t.dir==='in'?'+':t.dir==='self'?'':'−'}${hk(t.amount)}${n(t.fee)?`<small class="hint"> +${hk(t.fee)} fee</small>`:''}</span></div>`;
}

function hisabEdit(id){
  const t=H.tx.find(x=>x.id===id);if(!t)return;
  const cats=t.dir==='in'?INCOME_SOURCES:EXPENSE_CATS;
  dialog(`<form class="dlg-body" id="h-ed"><h2>${t.dir==='in'?'+':'−'}${taka(t.amount)} ${t.dir==='in'?'from':'to'} ${esc(t.counterparty||t.provider||'')}</h2>
   <p class="dlg-sub">${txTime(t.ts)} — ${esc(t.provider||'')}${t.trx?' — TrxID '+esc(t.trx):''}${t.raw?`<br><span class="hint">${esc(String(t.raw).slice(0,220))}</span>`:''}</p>
   <div class="grid2">
    <label class="fld full"><span>What was it for?</span><input class="inp" name="purpose" value="${esc(t.purpose||'')}"></label>
    <label class="fld"><span>Category</span><input class="inp" name="category" value="${esc(t.category||'')}"></label>
    <label class="fld"><span>Whose money?</span><select class="inp" name="profile"><option value="personal" ${t.profile==='personal'?'selected':''}>Personal</option><option value="business" ${t.profile==='business'?'selected':''}>Business (SA Media)</option><option value="${HO.k}" ${t.profile===HO.k?'selected':''}>${esc(HO.l)}</option></select></label>
    <div class="full h-biz" style="display:${t.profile==='business'?'contents':'none'}">
     <label class="fld"><span>Business to you?</span><select class="inp" name="owner_money"><option value="">No — a normal business ${t.dir==='in'?'income':'cost'}</option>${Object.entries(OWNER_MONEY).map(([k,l])=>`<option value="${k}" ${t.owner_money===k?'selected':''}>${l}</option>`).join('')}</select></label>
     <label class="fld"><span>${t.dir==='in'?'Income source':'Expense category'}</span><select class="inp" name="biz_category"><option value="">Auto</option>${opts(cats,t.biz_category||'')}</select></label>
     <label class="fld full"><span>Channel</span><select class="inp" name="biz_channel_id">${chOpts(t.biz_channel_id)}</select></label>
     <p class="hint full">Business rows go to SA Media as “waiting” until you approve them.</p></div>
   </div>
   <footer><button type="button" class="btn btn-ghost" style="margin-right:auto;color:var(--rose)" id="h-ign">Remove from totals</button><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">Save</button></footer></form>`,d=>{
    const f=d.querySelector('#h-ed');
    f.profile.onchange=()=>d.querySelector('.h-biz').style.display=f.profile.value==='business'?'contents':'none';
    d.querySelector('#h-ign').onclick=async()=>{const {error}=await sb.from('hisab_txns').update({status:'ignored'}).eq('id',id);if(error)return toast(error.message);d.close();toast('Removed');hisabReload()};
    f.onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(f));const biz=fd.profile==='business';
      const row={purpose:fd.purpose||null,category:fd.category||null,profile:fd.profile,owner_money:biz?fd.owner_money||null:null,biz_category:biz?fd.biz_category||null:null,biz_channel_id:biz?fd.biz_channel_id||null:null};
      if(['asking','pending','classifying'].includes(t.status))row.status='done';
      const {error}=await sb.from('hisab_txns').update(row).eq('id',id);if(error)return toast(error.message);d.close();toast('Saved — the phone will pick it up');hisabReload()};
  });
}
function hisabAdd(){
  if(H.tab==='all'){H.tab='personal';localStorage.setItem('hisab-tab','personal');renderHisab()}
  const biz=H.tab==='business',accs=H.acc.filter(a=>a.profile===H.tab||a.mixed||H.shares.some(x=>x.account_client_id===a.client_id&&x.profile===H.tab));
  dialog(`<form class="dlg-body" id="h-add"><h2>Add to Hisab</h2><p class="dlg-sub">For money the phone didn’t see (cash, etc.). It shows up in the app too.</p><div class="grid2">
   <label class="fld"><span>Type</span><select class="inp" name="dir"><option value="out">Money out</option><option value="in">Money in</option></select></label>
   <label class="fld"><span>Amount (৳)</span><input class="inp" name="amount" type="number" step="any" required></label>
   <label class="fld"><span>Date</span><input class="inp" name="date" type="date" value="${todayISO()}"></label>
   <label class="fld"><span>Account</span><select class="inp" name="account"><option value="">Cash</option>${accs.map(a=>`<option value="${esc(a.client_id)}">${esc(a.name)}</option>`).join('')}</select></label>
   <label class="fld full"><span>What for / who</span><input class="inp" name="purpose" placeholder="e.g. Lunch with team"></label>
   <label class="fld"><span>Profile</span><select class="inp" name="profile"><option value="personal" ${H.tab==='personal'?'selected':''}>Personal</option><option value="business" ${biz?'selected':''}>Business</option><option value="${HO.k}" ${H.tab===HO.k?'selected':''}>${esc(HO.l)}</option></select></label>
   <label class="fld"><span>Category</span><input class="inp" name="category"></label></div>
   <footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">Add</button></footer></form>`,d=>{
    d.querySelector('form').onsubmit=async e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(e.target));const a=H.acc.find(x=>x.client_id===fd.account);
      const {error}=await sb.from('hisab_txns').insert({ts:new Date(fd.date+'T12:00:00+06:00').toISOString(),amount:n(fd.amount),dir:fd.dir,kind:a?.kind||'cash',provider:a?.provider||'cash',purpose:fd.purpose||null,
        category:fd.category||null,profile:fd.profile,status:'done',source:'web',account_client_id:fd.account||null});
      if(error)return toast(error.message);d.close();toast('Added');hisabReload()};
  });
}
async function hisabApprove(kind,id){await markDone(kind,id)}
async function hisabNotBiz(txnId){
  const {error}=await sb.from('hisab_txns').update({profile:'personal',owner_money:null}).eq('id',txnId);
  if(error)return toast(error.message);toast('Moved back to personal');await loadData();hisabReload();
}
/* One set of numbers everywhere: when this tab is looked at again (or every 90 s while open), fetch fresh data and redraw the page that is showing.
   Skipped while a dialog is open or something is being typed, so nothing the owner is writing is lost. */
function hisabBusyTyping(){const a=document.activeElement;return !!document.querySelector('dialog[open]')||H.busy||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.value)}
async function hisabFresh(maxAge){
  const pg=(location.hash.replace(/^#\/?/,'').split('/')[0])||'';
  if(typeof user==='undefined'||!user||typeof isOwner!=='function'||!isOwner()||!D.loaded||document.hidden||hisabBusyTyping()||Date.now()-(H.at||0)<maxAge||H.freshing)return;
  if(!['hisab','dashboard','transactions','channels','partners','subscriptions','reports'].includes(pg))return;
  H.freshing=true;
  try{await Promise.all([H.loaded||pg==='hisab'?loadHisab():0,loadData()]);H.at=Date.now();if(!hisabBusyTyping()){if(pg==='hisab'){const y=scrollY,log=$('#h-log'),ly=log?.scrollTop,msg=$('#h-msg')?.value;await renderHisab();scrollTo(0,y);const l2=$('#h-log');if(l2&&ly!=null)l2.scrollTop=ly;if(msg&&$('#h-msg'))$('#h-msg').value=msg}else route()}}catch{}
  H.freshing=false;
}
if(typeof document.addEventListener==='function'){
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)hisabFresh(15000)});
  if(typeof window!=='undefined'&&window.addEventListener){window.addEventListener('focus',()=>hisabFresh(15000));window.addEventListener('hashchange',()=>hisabFresh(60000))}
  if(typeof setInterval==='function')setInterval(()=>hisabFresh(90000),30000);
}
async function hisabReload(){try{await Promise.all([loadHisab(),loadData()])}catch(e){toast(e.message)}if(location.hash.startsWith('#/hisab'))renderHisab();else route()}

/* ── AI chat (edge function hisab-ai) ─────────────── */
function hisabChatCard(solo){
  return `<section class="glass card h-chat ${H.max&&!solo&&!H.min?'h-max':''} ${H.min&&!solo?'h-min':''} ${solo?'h-solo':'h-float'}" id="h-chatcard">${solo?'':'<div class="h-rx" title="Drag to make wider"></div><div class="h-ry" title="Drag to make taller"></div>'}
   <div class="card-h"><h2 onclick="if(H.min)hisabMin()"><i class="ti ti-sparkles" style="color:var(--teal)"></i> Ask Hisab AI</h2><div style="display:flex;gap:6px;align-items:center">${solo?`<div class="seg" id="h-solotab">${[['personal','Personal'],['business','Business'],[HO.k,HO.l]].map(([k,l])=>`<button data-k="${k}" class="${H.tab===k?'on':''}">${l}</button>`).join('')}</div>`:`<button class="icon-btn" id="h-minbtn" title="${H.min?'Open chat':'Minimize'}" onclick="hisabMin()"><i class="ti ${H.min?'ti-chevron-up':'ti-minus'}"></i></button><button class="icon-btn" title="Open in a new tab" onclick="hisabPopout()"><i class="ti ti-external-link"></i></button><button class="icon-btn" title="${H.max?'Make small':'Full screen'}" onclick="H.max=!H.max;$('#h-chatcard').classList.toggle('h-max',H.max);this.innerHTML=H.max?'<i class=\'ti ti-arrows-minimize\'></i>':'<i class=\'ti ti-arrows-maximize\'></i>'"><i class="ti ${H.max?'ti-arrows-minimize':'ti-arrows-maximize'}"></i></button>`}<button class="icon-btn" title="Clear chat" onclick="hisabClearChat()"><i class="ti ti-trash"></i></button></div></div>
   <div class="h-log" id="h-log">${H.chat.map(m=>chatBubble(m.role,m.text)).join('')||'<div class="hint" style="padding:8px">যেমন: “এই মাসে কত খরচ হলো?”, “Wise থেকে 20k নিলাম partner share”, “পার্টনার কত দেয়?”</div>'}</div>
   <div class="h-imgprev" id="h-imgprev" hidden></div>
   <form id="h-chat" class="h-ask"><label class="icon-btn" title="Add a screenshot (or paste / drop one)"><i class="ti ti-photo"></i><input type="file" accept="image/*" hidden id="h-img"></label>
    <input class="inp" id="h-msg" placeholder="Ask or tell Hisab… (Ctrl+V pastes a screenshot)" autocomplete="off"><button class="btn btn-primary btn-sm" ${H.busy?'disabled':''}><i class="ti ti-send"></i></button></form>
   <div class="hint" id="h-imgname"></div></section>`;
}
function hisabPopout(){
  /* A normal new tab beside this one (no window features, so the browser does not make a separate window). */
  const w=window.open(location.href.split('#')[0]+'#/hisab-ai','_blank');
  if(!w)toast('Your browser blocked the new tab — allow pop-ups for this site');
}
function hisabMin(){
  H.min=!H.min;localStorage.setItem('hisab-min',H.min?'1':'0');if(H.min)H.max=false;
  const c=$('#h-chatcard');if(c){c.classList.toggle('h-min',H.min);if(H.min)c.classList.remove('h-max')}
  const b=$('#h-minbtn');if(b){b.title=H.min?'Open chat':'Minimize';b.innerHTML=`<i class="ti ${H.min?'ti-chevron-up':'ti-minus'}"></i>`}
  if(!H.min){const l=$('#h-log');if(l)l.scrollTop=l.scrollHeight}
}
async function renderHisabSolo(){
  const v=$('#view');
  if(!H.loaded){v.innerHTML='<div class="glass card empty"><div class="spin" style="margin:0 auto 10px"></div>Loading Hisab AI…</div>';try{await loadHisab()}catch(e){v.innerHTML=errorBox(e.message);return}}
  v.innerHTML=hisabChatCard(true);bindChat();
  $('#h-solotab').onclick=e=>{const b=e.target.closest('button');if(!b)return;H.tab=b.dataset.k;localStorage.setItem('hisab-tab',H.tab);$('#h-solotab').querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b))};
}
function hisabJpeg(f){return new Promise((ok,bad)=>{const img=new Image();img.onload=()=>{const k=Math.min(1,1568/Math.max(img.width,img.height)),cv=document.createElement('canvas');cv.width=Math.round(img.width*k);cv.height=Math.round(img.height*k);cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);ok(cv.toDataURL('image/jpeg',.85).split(',')[1])};img.onerror=bad;img.src=URL.createObjectURL(f)})}
function chatBubble(role,text){return role==='user'?`<div class="h-b me">${esc(text).replace(/\n/g,'<br>')}</div>`:`<div class="h-b ai${/```chart/.test(text)?' wide':''}">${hcRich(text)}</div>`}
function bindResize(){
  const card=$('#h-chatcard');if(!card||!card.classList.contains('h-float'))return;
  const w=Number(localStorage.getItem('hisab-fw'))||0,h=Number(localStorage.getItem('hisab-fh'))||0;
  if(w)card.style.setProperty('--chatw',w+'px');if(h)card.style.setProperty('--chatp',h+'px');
  const drag=(el,axis)=>el.addEventListener('pointerdown',e=>{if(H.max||H.min)return;e.preventDefault();el.setPointerCapture(e.pointerId);document.body.classList.add('h-dragging');
    const move=ev=>{if(axis==='x'){const nw=Math.max(340,Math.min(innerWidth-44,innerWidth-22-ev.clientX));card.style.setProperty('--chatw',nw+'px');localStorage.setItem('hisab-fw',Math.round(nw))}
      else{const nh=Math.max(360,Math.min(innerHeight-44,innerHeight-22-ev.clientY));card.style.setProperty('--chatp',nh+'px');localStorage.setItem('hisab-fh',Math.round(nh))}};
    const up=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',up);document.body.classList.remove('h-dragging')};
    el.addEventListener('pointermove',move);el.addEventListener('pointerup',up)});
  drag(card.querySelector('.h-rx'),'x');drag(card.querySelector('.h-ry'),'y');
  card.querySelector('.h-rx').ondblclick=card.querySelector('.h-ry').ondblclick=()=>{localStorage.removeItem('hisab-fw');localStorage.removeItem('hisab-fh');card.style.removeProperty('--chatw');card.style.removeProperty('--chatp')};
}
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(H.max){H.max=false;$('#h-chatcard')?.classList.remove('h-max')}else if(!H.min&&$('#h-chatcard')?.classList.contains('h-float')&&!document.querySelector('dialog[open]'))hisabMin()});
function bindChat(){
  bindResize();
  const log=$('#h-log');if(log)log.scrollTop=log.scrollHeight;
  const attach=async f=>{if(!f||!f.type.startsWith('image/'))return;
    if(f.size>25*1024*1024){toast('That image is too big');return}
    try{H.img=await hisabJpeg(f)}catch{toast('Could not read that image');return}
    const pv=$('#h-imgprev');pv.hidden=false;pv.innerHTML=`<img src="data:image/jpeg;base64,${H.img}" alt="Attached screenshot"><span>${esc(f.name&&f.name!=='image.png'?f.name:'Pasted screenshot')}</span><button type="button" class="icon-btn" title="Remove" id="h-imgx"><i class="ti ti-x"></i></button>`;
    $('#h-imgx').onclick=clearImg};
  const clearImg=()=>{H.img=null;const pv=$('#h-imgprev');if(pv){pv.hidden=true;pv.innerHTML=''}};
  $('#h-img').onchange=async e=>{await attach(e.target.files[0]);e.target.value=''};
  const card=$('#h-chatcard');
  card.addEventListener('paste',e=>{const f=[...(e.clipboardData?.files||[])].find(x=>x.type.startsWith('image/'));if(f){e.preventDefault();attach(f)}});
  ['dragenter','dragover'].forEach(ev=>card.addEventListener(ev,e=>{if([...(e.dataTransfer?.types||[])].includes('Files')){e.preventDefault();card.classList.add('h-drop')}}));
  ['dragleave','drop'].forEach(ev=>card.addEventListener(ev,e=>{if(ev==='dragleave'&&card.contains(e.relatedTarget))return;card.classList.remove('h-drop')}));
  card.addEventListener('drop',e=>{const f=[...(e.dataTransfer?.files||[])].find(x=>x.type.startsWith('image/'));if(f){e.preventDefault();attach(f)}});
  H.attach=attach;
  if(!window._hPasteBound){window._hPasteBound=1;document.addEventListener('paste',e=>{if(!$('#h-chatcard')||e.defaultPrevented)return;const t=e.target;if(t&&t.closest&&t.closest('input,textarea,[contenteditable=true]'))return;const f=[...(e.clipboardData?.files||[])].find(x=>x.type.startsWith('image/'));if(f){e.preventDefault();H.attach?.(f)}})}
  $('#h-chat').onsubmit=async e=>{e.preventDefault();if(H.busy)return;const inp=$('#h-msg'),text=inp.value.trim();if(!text&&!H.img)return;
    H.busy=true;inp.value='';log.insertAdjacentHTML('beforeend',chatBubble('user',(H.img?'📷 ':'')+text)+'<div class="h-b ai" id="h-think"><span class="spin" style="width:16px;height:16px;display:inline-block"></span></div>');log.scrollTop=log.scrollHeight;
    const image=H.img;clearImg();
    const {data,error}=await sb.functions.invoke('hisab-ai',{body:{message:text,profile:H.tab,image}});
    H.busy=false;$('#h-think')?.remove();
    let msg=error?(await error.context?.json?.().catch(()=>null))?.error||error.message:data?.error||data?.reply||'✓';
    log.insertAdjacentHTML('beforeend',chatBubble('assistant',msg));log.scrollTop=log.scrollHeight;
    H.chat.push({role:'user',text},{role:'assistant',text:msg});
    if(data?.changed){await Promise.all([loadHisab(),loadData()]).catch(()=>{});const m=$('#h-main');if(m){m.innerHTML=hisabMain();bindHisabList()}const sm=$('#h-sum');if(sm){sm.outerHTML=hOverview();bindHisabSum()}}
  };
}
async function hisabClearChat(){await sb.functions.invoke('hisab-ai',{body:{action:'clear'}});H.chat=[];renderHisab()}
