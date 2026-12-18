/* Website visitors: a card on the owner's Dashboard with counts from samediaempire.com.
   The site logs anonymous page views (stats.js on the site → log_site_visit); site_stats() is owner-only. */
const SS_PAGES={'/':'Home','/blog.html':'Blog (all posts)','/privacy.html':'Privacy policy','/youtube-data-bot.html':'SA YouTube Data Bot','/404.html':'Page not found'};
function ssPage(p){
  if(SS_PAGES[p])return SS_PAGES[p];
  const m=p.match(/^\/blog\/(.+?)(\.html)?$/);
  if(m){const t=m[1].replace(/-/g,' ').replace(/\byoutube\b/g,'YouTube').replace(/\bytescrow\b/g,'YTEscrow').replace(/\badsense\b/g,'AdSense');return t.charAt(0).toUpperCase()+t.slice(1)}
  return p;
}
function ssSource(r){
  if(!r||r==='direct')return ['Direct or bookmark','ti-link'];
  if(/(^|\.)google\./.test(r))return ['Google','ti-brand-google'];
  if(/facebook\.com$|^fb\.|messenger\.com$/.test(r))return ['Facebook','ti-brand-facebook'];
  if(r==='t.co'||/(^|\.)(x|twitter)\.com$/.test(r))return ['X (Twitter)','ti-brand-x'];
  if(/bing\.com$/.test(r))return ['Bing','ti-search'];
  if(/youtube\.com$/.test(r))return ['YouTube','ti-brand-youtube'];
  if(/linkedin\.com$|lnkd\.in$/.test(r))return ['LinkedIn','ti-brand-linkedin'];
  if(/chatgpt\.com$|openai\.com$|perplexity\.ai$|claude\.ai$/.test(r))return ['AI assistants','ti-sparkles'];
  if(/duckduckgo\.com$/.test(r))return ['DuckDuckGo','ti-search'];
  return [r,'ti-world'];
}
function ssNum(v){return Number(v||0).toLocaleString('en-US')}
async function siteStats(mode='dash'){
  const full=mode==='full',page=full?'settings':'dashboard';
  if(typeof isOwner!=='function'||!isOwner())return;
  const onDash=()=>{const pg=location.hash.replace(/^#\/?/,'').split('/')[0]||'dashboard';return pg===page};
  if(!onDash())return;
  const {data,error}=await sb.rpc('site_stats');
  if(!onDash())return;
  const host=full?$('#view'):$('#view .dz .stack');if(!host)return;
  $('#site-stats')?.remove();
  const box=document.createElement('section');box.id='site-stats';box.className='glass card ss'+(full?' ss-full':' ss-mini');
  if(error||!data){box.innerHTML=`<div class="card-h"><h2>Website visitors</h2></div><div class="empty">Could not load the visitor counts${error?': '+esc(error.message):''}.</div>`;}
  else{
    const d=data,days=d.days||[],max=Math.max(1,...days.map(x=>x.visitors));
    const since=d.since?fmtDate(d.since):null;
    const tile=(label,o,on)=>`<div class="ss-tile${on?' on':''}"><small>${label}</small><b>${ssNum(o?.visitors)}</b><span>${ssNum(o?.views)} page view${o?.views===1?'':'s'}</span></div>`;
    const src={};(d.sources||[]).forEach(s=>{const [n,i]=ssSource(s.ref);(src[n]=src[n]||{n,i,v:0}).v+=s.visits});
    const srcRows=Object.values(src).sort((a,b)=>b.v-a.v).slice(0,6),srcTot=srcRows.reduce((s,x)=>s+x.v,0);
    const pages=d.pages||[],pgTot=pages.reduce((s,x)=>s+x.views,0);
    const bar=(label,icon,v,tot)=>`<div class="ss-row"><div class="ss-l">${icon?`<i class="ti ${icon}"></i>`:''}<span>${esc(label)}</span></div><b>${ssNum(v)}</b><div class="ss-track"><i style="width:${tot?Math.max(3,Math.round(v/tot*100)):0}%"></i></div></div>`;
    box.innerHTML=`<div class="card-h"><h2><i class="ti ti-world"></i> Website visitors</h2><span class="sub">samediaempire.com${since?` · counting since ${since}`:''}</span>${full?'<a class="btn btn-ghost btn-sm" href="https://samediaempire.com/" target="_blank" rel="noopener">Open site</a>':'<a class="btn btn-ghost btn-sm" href="#/settings">Details</a>'}</div>
    <div class="ss-tiles">${tile('Today',d.today,true)}${tile('Last 7 days',d.week)}${tile('Last 30 days',d.month)}${tile('All time',d.all)}</div>
    ${!full?'':d.all?.views?`<div class="ss-chart" aria-label="Visitors per day, last 30 days">${days.map(x=>`<div class="ss-col" title="${fmtDate(x.d)}: ${x.visitors} visitor${x.visitors===1?'':'s'}, ${x.views} view${x.views===1?'':'s'}"><span style="height:${x.visitors?Math.max(4,x.visitors/max*100):0}%"></span></div>`).join('')}</div><div class="ss-axis"><small>30 days ago</small><small>Today</small></div>
    <div class="ss-cols"><div><h3>Most read, 30 days</h3>${pages.map(p=>bar(ssPage(p.path),'',p.views,pgTot)).join('')}</div>
    <div><h3>Where visitors came from</h3>${srcRows.map(s=>bar(s.n,s.i,s.v,srcTot)).join('')}</div></div>`
    :`<div class="empty"><i class="ti ti-clock"></i><b>Counting started</b><span class="hint">Numbers appear here as people visit the site.</span></div>`}
    ${full?`<p class="ss-note"><i class="ti ti-info-circle"></i>So your own visits are not counted, open <a href="https://samediaempire.com/?notrack=1" target="_blank" rel="noopener">samediaempire.com/?notrack=1</a> once on each phone and computer you use.</p>`:''}`;
  }
  host.append(box);
}
