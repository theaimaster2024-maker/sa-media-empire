'use strict';
/* YouTube Studio numbers (private, owner only), filled by the studio-analytics function once a day.
   Shown on each channel page under the public YouTube card. Uses esc, kpi, agoText, toast, sb, D, isOwner from app.js. */

function stN(v){return v===null||v===undefined?'—':Number(v).toLocaleString('en-US')}
function stDur(sec){sec=Math.round(Number(sec)||0);const m=Math.floor(sec/60),s=sec%60;return `${m}:${String(s).padStart(2,'0')}`}
function stPct(v){return v===null||v===undefined?'—':(Number(v)).toFixed(1)+'%'}
function stIso(d){const m=String(d||'').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);if(!m)return '';return stDur((+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0))}
const ST_TRAFFIC={YT_SEARCH:'YouTube search',SUBSCRIBER:'Home page & subscribers',RELATED_VIDEO:'Suggested videos',BROWSE:'Browse features',SHORTS:'Shorts feed',EXT_URL:'Other websites',NO_LINK_OTHER:'Direct or unknown',PLAYLIST:'Playlists',YT_CHANNEL:'Channel pages',NOTIFICATION:'Notifications',END_SCREEN:'End screens',YT_OTHER_PAGE:'Other YouTube pages',ANNOTATION:'Cards',HASHTAGS:'Hashtags',SOUND_PAGE:'Sound pages',CAMPAIGN_CARD:'Campaign cards',ADVERTISING:'Ads',LIVE_REDIRECT:'Live redirect',PRODUCT_PAGE:'Product pages',VIDEO_REMIXES:'Remixes',IMMERSIVE_LIVE:'Immersive live'};
const ST_DEVICE={MOBILE:'Mobile',TV:'TV',DESKTOP:'Computer',TABLET:'Tablet',GAME_CONSOLE:'Game console',UNKNOWN_PLATFORM:'Unknown'};
let stRegion=null;try{stRegion=new Intl.DisplayNames(['en'],{type:'region'})}catch{}
const stCountry=c=>{try{return stRegion?.of(c)||c}catch{return c}};

async function studioCopyLink(){
  try{
    const {data,error}=await sb.functions.invoke('studio-analytics',{body:{action:'link'}});
    let msg=data?.error;if(error){try{msg=(await error.context.json()).error}catch{msg=msg||error.message}}
    if(msg){toast(msg);return}
    try{await navigator.clipboard.writeText(data.url);toast('Connect link copied. Open it where the channel is signed in.')}
    catch{prompt('Copy this connect link:',data.url)}
  }catch(e){toast('Could not get the link: '+e.message)}
}
async function studioRefresh(ytId,id){
  const b=document.getElementById('st-refresh');if(b){b.disabled=true;b.innerHTML='<i class="ti ti-loader-2 spin"></i>Refreshing…'}
  try{
    const {data,error}=await sb.functions.invoke('studio-analytics',{body:{action:'sync',yt_channel_id:ytId}});
    let msg=data?.error;if(error){try{msg=(await error.context.json()).error}catch{msg=msg||error.message}}
    const bad=(data?.results||[]).find(r=>r.error);
    toast(msg||(bad?'Failed: '+bad.error:'Studio numbers updated'));
  }catch(e){toast('Could not refresh: '+e.message)}
  const c=D.channels.find(x=>x.id===id);if(c)loadStudio(c);
}

/* small charts */
function stBars(rows){ // daily views, oldest first
  if(!rows.length)return '<div class="empty">No daily numbers yet.</div>';
  const W=720,H=140,max=Math.max(1,...rows.map(r=>Number(r.views)||0)),bw=W/rows.length;
  const bars=rows.map((r,i)=>{const h=(Number(r.views)||0)/max*(H-18);return `<rect x="${(i*bw+1).toFixed(1)}" y="${(H-h).toFixed(1)}" width="${Math.max(1,bw-2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="var(--teal,#0E7C74)"><title>${esc(r.day)}: ${stN(r.views)} views, +${stN(r.subs_gained)} subs</title></rect>`}).join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:150px" role="img" aria-label="Daily views">${bars}<text x="0" y="11" font-size="11" fill="currentColor" opacity=".6">${stN(max)}</text></svg>
   <div style="display:flex;justify-content:space-between;font-size:12px;opacity:.6"><span>${esc(rows[0].day)}</span><span>${esc(rows[rows.length-1].day)}</span></div>`;
}
function stCurve(pts){ // retention: [ratio, watch_ratio], 0..1
  if(!pts.length)return '';
  const W=260,H=90,ymax=Math.max(1,...pts.map(p=>p[1]));
  const line=pts.map(p=>`${(p[0]*W).toFixed(1)},${(H-p[1]/ymax*(H-6)).toFixed(1)}`).join(' ');
  const y10=pts.find(p=>p[0]>=0.1),y50=pts.find(p=>p[0]>=0.5);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:90px" role="img" aria-label="Audience retention"><polyline points="0,${H} ${line} ${W},${H}" fill="rgba(229,72,77,.12)" stroke="none"/><polyline points="${line}" fill="none" stroke="#e5484d" stroke-width="2"/></svg>
   <div style="display:flex;justify-content:space-between;font-size:12px;opacity:.7"><span>At 10%: <b>${y10?Math.round(y10[1]*100)+'%':'—'}</b> left</span><span>Halfway: <b>${y50?Math.round(y50[1]*100)+'%':'—'}</b> left</span></div>`;
}
function stMeters(rows,label,total){
  const max=Math.max(1,...rows.map(r=>Number(r.v)||0));
  return rows.map(r=>`<div class="meter-row"><b>${esc(label(r))}</b><span>${stN(r.v)} <small class="hint">${total?Math.round(Number(r.v)/total*100)+'%':''}</small></span><div class="meter"><span style="width:${Number(r.v)/max*100}%"></span></div></div>`).join('')||'<div class="empty">No data yet.</div>';
}

async function loadStudio(c){
  const box=document.getElementById('studio-box');if(!box||!isOwner())return;
  const head=(sub,btns)=>`<div class="card-h"><h2><i class="ti ti-chart-dots-3" style="color:#e5484d"></i> Studio <small class="hint">private</small></h2><span class="sub">${sub}</span><div style="margin-left:auto;display:flex;gap:8px">${btns}</div></div>`;
  const connectBtn=`<button class="btn btn-ghost btn-sm" onclick="studioCopyLink()"><i class="ti ti-link"></i>Copy connect link</button>`;
  const ytId=c.youtube_channel_id;
  if(!ytId){box.innerHTML=`<section class="glass card">${head('Add the YouTube link and refresh stats first.','')}</section>`;return}
  box.innerHTML=`<section class="glass card">${head('Loading…','')}</section>`;
  const [ch,daily,vids,br,aud,ret]=await Promise.all([
    sb.from('studio_channels').select('*').eq('yt_channel_id',ytId).maybeSingle(),
    sb.from('studio_daily').select('*').eq('yt_channel_id',ytId).order('day',{ascending:false}).limit(90),
    sb.from('studio_videos').select('*').eq('yt_channel_id',ytId).order('views',{ascending:false}).limit(50),
    sb.from('studio_breakdown').select('*').eq('yt_channel_id',ytId).order('views',{ascending:false}),
    sb.from('studio_audience').select('*').eq('yt_channel_id',ytId),
    sb.from('studio_retention').select('video_id,ratio,watch_ratio').eq('yt_channel_id',ytId).order('ratio').limit(2000),
  ]);
  if(!ch.data){
    box.innerHTML=`<section class="glass card">${head('Not connected yet',connectBtn)}<div class="empty">Watch time, retention, traffic sources, search terms and audience show here once the channel is connected. Copy the connect link, open it in the browser where this channel is signed in, pick the channel and press Allow.</div></section>`;
    return;
  }
  const s=ch.data,d=daily.data||[];
  // trim leading days with no views, so a new channel's chart starts when it started
  const asc=[...d].reverse();const first=asc.findIndex(r=>Number(r.views)>0);const chartRows=first<0?[]:asc.slice(first);
  const last=d.slice(0,28),prev=d.slice(28,56);
  const sum=(rows,k)=>rows.reduce((a,r)=>a+Number(r[k]||0),0);
  const wavg=(rows,k)=>{const v=sum(rows,'views');return v?rows.reduce((a,r)=>a+Number(r[k]||0)*Number(r.views||0),0)/v:null};
  const ch28=(a,b)=>b?`${a>=b?'+':''}${Math.round((a-b)/b*100)}% vs the 28 days before`:'Last 28 days';
  const views=sum(last,'views'),hours=sum(last,'watch_minutes')/60,net=sum(last,'subs_gained')-sum(last,'subs_lost');
  const avgPct=wavg(last,'avg_view_pct'),avgSec=wavg(last,'avg_view_sec');

  const traffic=(br.data||[]).filter(r=>r.kind==='traffic').map(r=>({...r,v:r.views})),search=(br.data||[]).filter(r=>r.kind==='search');
  const a=aud.data||[];
  const countries=a.filter(r=>r.kind==='country').map(r=>({...r,v:r.value})).sort((x,y)=>y.v-x.v);
  const devices=a.filter(r=>r.kind==='device').map(r=>({...r,v:r.value})).sort((x,y)=>y.v-x.v);
  const ages={};let fem=0,mal=0;
  a.filter(r=>r.kind==='age_gender').forEach(r=>{const [ag,g]=r.label.split('|');ages[ag]=ages[ag]||{female:0,male:0,other:0};ages[ag][g==='female'?'female':g==='male'?'male':'other']+=Number(r.value)||0;if(g==='female')fem+=Number(r.value)||0;if(g==='male')mal+=Number(r.value)||0});
  const ageRows=Object.keys(ages).sort().map(k=>{const x=ages[k],t=x.female+x.male+x.other;return `<div class="meter-row"><b>${esc(k.replace('age',''))}</b><span>${t.toFixed(1)}% <small class="hint">women ${x.female.toFixed(1)}%, men ${x.male.toFixed(1)}%</small></span><div class="meter"><span style="width:${Math.min(100,t*2.5)}%"></span></div></div>`}).join('')||'<div class="empty">YouTube shows age and gender only when there are enough viewers.</div>';

  const vList=vids.data||[];const vTitle={};vList.forEach(v=>vTitle[v.video_id]=v.title||v.video_id);
  const curves={};(ret.data||[]).forEach(r=>{(curves[r.video_id]=curves[r.video_id]||[]).push([Number(r.ratio),Number(r.watch_ratio)])});
  const curveCards=Object.keys(curves).sort((x,y)=>vList.findIndex(v=>v.video_id===x)-vList.findIndex(v=>v.video_id===y)).slice(0,6)
    .map(id=>`<div class="glass" style="padding:12px 14px;border-radius:14px"><div style="font-weight:700;font-size:13px;line-height:1.35;min-height:36px">${esc(vTitle[id]||id)}</div>${stCurve(curves[id])}</div>`).join('');

  const vRows=vList.map(v=>`<tr><td><a href="https://www.youtube.com/watch?v=${esc(v.video_id)}" target="_blank" rel="noopener">${esc(v.title||v.video_id)}</a><div class="hint" style="font-size:12px">${esc(v.published||'')}${v.duration?' · '+stIso(v.duration):''}</div></td><td>${stN(v.views)}</td><td>${stN(Math.round((v.watch_minutes||0)/60))} h</td><td>${stPct(v.avg_view_pct)}</td><td>${stDur(v.avg_view_sec)}</td><td>${v.subs_gained!=null?'+'+stN(v.subs_gained):'—'}</td><td>${stN(v.likes)}</td><td>${stN(v.comments)}</td></tr>`).join('');

  const sub2=t=>`<div class="card-h" style="margin-top:22px"><h2>${t}</h2></div>`;
  box.innerHTML=`<section class="glass card">${head(s.last_error?`<span class="neg">${esc(s.last_error)}</span>`:'Updated '+agoText(s.last_run_at),`<button class="btn btn-ghost btn-sm" id="st-refresh" onclick="studioRefresh('${esc(ytId)}','${esc(c.id)}')"><i class="ti ti-refresh"></i>Refresh</button>${connectBtn}`)}
    <div class="row r-4">${kpi('ti-eye','Views, 28 days',stN(views),ch28(views,sum(prev,'views')))}${kpi('ti-clock','Watch time, 28 days',stN(Math.round(hours))+' h',ch28(hours,sum(prev,'watch_minutes')/60))}${kpi('ti-player-play','Average view',avgSec!=null?stDur(avgSec):'—',avgPct!=null?stPct(avgPct)+' of each video watched':'—')}${kpi('ti-users-plus','New subscribers, 28 days',`${net>=0?'+':''}${stN(net)}`,`${stN(sum(last,'subs_gained'))} gained, ${stN(sum(last,'subs_lost'))} lost`)}</div>

    ${sub2('Views per day')}${stBars(chartRows)}

    ${sub2('Videos, last 28 days')}<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Video</th><th>Views</th><th>Watch time</th><th>Avg %</th><th>Avg time</th><th>Subs</th><th>Likes</th><th>Comments</th></tr></thead><tbody>${vRows||'<tr><td colspan="8" class="empty">No views in the last 28 days.</td></tr>'}</tbody></table></div>

    ${curveCards?sub2('Where viewers leave <small class="hint">share of viewers still watching, top videos</small>')+`<div class="row r-3">${curveCards}</div>`:''}

    <div class="row r-1-1" style="margin-top:8px"><div>${sub2('Where viewers come from')}${stMeters(traffic,r=>ST_TRAFFIC[r.label]||r.label,sum(traffic,'v'))}</div>
    <div>${sub2('What they searched on YouTube')}${search.length?search.map(r=>`<div class="meter-row"><b>${esc(r.label)}</b><span>${stN(r.views)}</span></div>`).join(''):'<div class="empty">No search views yet.</div>'}</div></div>

    <div class="row r-3" style="margin-top:8px"><div>${sub2('Countries')}${stMeters(countries,r=>stCountry(r.label),sum(countries,'v'))}</div>
    <div>${sub2(`Age and gender <small class="hint">women ${fem.toFixed(0)}%, men ${mal.toFixed(0)}%</small>`)}${ageRows}</div>
    <div>${sub2('Devices')}${stMeters(devices,r=>ST_DEVICE[r.label]||r.label,sum(devices,'v'))}</div></div>
  </section>`;
}
