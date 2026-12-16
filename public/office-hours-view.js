// The Calendar's "Office hours" window: one year by week, the hours of every project stacked (the biggest projects in
// their own colour, the others together), the internal hours on top in grey (others · education · admin, then
// vacation · sick · time off) and a dashed capacity line (people at work that week × 40 h).
// The list beside the chart names the projects one under another with their hours of the year; a click hides or shows one.
import {weekTotal} from './office-hours.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const colours=['#1f5fa8','#2e8b57','#c0602a','#7b4fa0','#b8860b','#2a8a8a','#a83a5a','#5a7d1f','#3d5a99','#8a5a2a','#4a9a6a','#9a4a8a'];
const restColour='#9fb3c8',othersColour='#6f6e69',offColour='#cfcdc4',capacityColour='#ba7517';
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const num=v=>Math.round(v).toLocaleString('en-GB');
const dm=day=>`${day.slice(8,10)}.${day.slice(5,7)}`;
const swatch=(colour,dashed=false)=>`<svg class="oh-swatch" viewBox="0 0 14 10" aria-hidden="true">${dashed?`<line x1="0" y1="5" x2="14" y2="5" stroke="${colour}" stroke-width="2" stroke-dasharray="4 2"/>`:`<rect width="10" height="10" rx="2" fill="${colour}"/>`}</svg>`;
// The series drawn bottom to top. A week nobody logged (still ahead) has no capacity line.
export function officeSeries(o){
 return [...o.projects.map((p,i)=>({key:'p'+p.code,label:`${p.code} ${p.name}`,colour:colours[i%colours.length],data:p.data,total:p.total})),
  ...(o.restCount?[{key:'rest',label:`Other projects (${o.restCount})`,colour:restColour,title:(o.restProjects||[]).map(p=>`${p.code} ${p.name} · ${num(p.total)} h`).join('\n'),data:o.rest,total:o.rest.reduce((a,b)=>a+b,0)}]:[]),
  {key:'others',label:'Others · education · admin',colour:othersColour,data:o.others,total:o.others.reduce((a,b)=>a+b,0)},
  {key:'off',label:'Vacation · sick · time off',colour:offColour,data:o.off,total:o.off.reduce((a,b)=>a+b,0)}];
}
const niceStep=max=>{const raw=max/5,p=10**Math.floor(Math.log10(raw||1));return [1,2,2.5,5,10].map(m=>m*p).find(s=>s>=raw)||p*10;};

export function createOfficeHours({api}){
 let dialog=null,data=null,year=null,hidden=new Set(),showCapacity=true,request=0;
 function ensure(){if(dialog)return dialog;dialog=document.createElement('dialog');dialog.className='office-hours';dialog.setAttribute('aria-label','Office hours');document.body.append(dialog);
  dialog.addEventListener('click',e=>{const t=e.target.closest('[data-oh]');if(e.target===dialog||t?.dataset.oh==='close'){dialog.close();return;}
   const s=e.target.closest('[data-oh-series]');if(s){const k=s.dataset.ohSeries;if(k==='capacity')showCapacity=!showCapacity;else if(hidden.has(k))hidden.delete(k);else hidden.add(k);draw();}});
  dialog.addEventListener('change',e=>{if(e.target.id==='ohYear'){year=e.target.value;hidden.clear();load();}});
  return dialog;}
 function chart(o){
  const series=officeSeries(o).filter(s=>!hidden.has(s.key)),n=o.weeks.length,W=1000,H=400,L=46,R=8,T=10,B=26,cw=(W-L-R)/n,bar=Math.max(2,cw*0.78);
  const totals=o.weeks.map((_,i)=>series.reduce((s,x)=>s+x.data[i],0)),max=Math.max(1,...totals,...(showCapacity?o.capacity:[0])),step=niceStep(max),top=Math.ceil(max/step)*step;
  const y=v=>T+(H-T-B)*(1-v/top),x=i=>L+i*cw;
  let out=`<svg class="oh-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Office hours ${o.year} by week">`;
  for(let v=0;v<=top;v+=step)out+=`<line class="oh-grid" x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}"/><text class="oh-axis" x="${L-6}" y="${y(v)+4}" text-anchor="end">${num(v)}</text>`;
  o.weeks.forEach((w,i)=>{let base=0;for(const s of series){const v=s.data[i];if(!v)continue;out+=`<rect x="${(x(i)+(cw-bar)/2).toFixed(1)}" y="${y(base+v).toFixed(1)}" width="${bar.toFixed(1)}" height="${(y(base)-y(base+v)).toFixed(1)}" fill="${s.colour}"/>`;base+=v;}});
  let lastMonth=-1;o.weeks.forEach((w,i)=>{const d=new Date(Date.parse(w+'T00:00:00Z')+3*86400000),m=d.getUTCMonth();if(d.getUTCFullYear()===o.year&&m!==lastMonth){lastMonth=m;out+=`<line class="oh-month" x1="${x(i)}" x2="${x(i)}" y1="${H-B}" y2="${H-B+5}"/><text class="oh-axis" x="${x(i)+2}" y="${H-8}">${months[m]}</text>`;}});
  if(showCapacity){let d='',on=false;o.capacity.forEach((c,i)=>{if(!c){on=false;return;}d+=`${on?'L':'M'}${x(i).toFixed(1)} ${y(c).toFixed(1)} L${(x(i)+cw).toFixed(1)} ${y(c).toFixed(1)} `;on=true;});out+=`<path class="oh-capacity" d="${d}" stroke="${capacityColour}"/>`;}
  out+=`<line class="oh-base" x1="${L}" x2="${W-R}" y1="${H-B}" y2="${H-B}"/>`;
  o.weeks.forEach((w,i)=>{out+=`<rect class="oh-hit" data-week="${i}" x="${x(i).toFixed(1)}" y="${T}" width="${cw.toFixed(1)}" height="${H-T-B}"/>`;});
  return out+'</svg>';
 }
 function tip(i){
  const o=data,series=officeSeries(o).filter(s=>!hidden.has(s.key)&&s.data[i]>0).reverse(),total=weekTotal(o,i),cap=o.capacity[i];
  return `<b>Week of ${dm(o.weeks[i])}.${o.weeks[i].slice(0,4)}</b>${series.map(s=>`<div>${swatch(s.colour)}<span>${esc(s.label)}</span><b>${num(s.data[i])}</b></div>`).join('')}<p>All ${num(total)} h · ${o.people[i]} people${cap?` · ${Math.round(total/cap*100)}% of capacity ${num(cap)} h`:''}</p>`;
 }
 function draw(){const d=ensure(),years=[];for(let y=Number(new Date().toISOString().slice(0,4));y>=2023;y--)years.push(String(y));
  const head=`<div class="oh-head"><h3>Office hours</h3><label><select id="ohYear" aria-label="Year">${years.map(y=>`<option${y===year?' selected':''}>${y}</option>`).join('')}</select></label><span class="oh-sub">hours a week · all projects, others and time off</span><button type="button" class="tp-x" data-oh="close" aria-label="Close">×</button></div>`;
  if(!data||data.error){d.innerHTML=head+`<p class="oh-note">${esc(data?.error||'Loading…')}</p>`;return;}
  const o=data,list=officeSeries(o).reverse(),all=o.weeks.reduce((s,_,i)=>s+weekTotal(o,i),0);
  d.innerHTML=head+`<div class="oh-body"><div class="oh-plot">${chart(o)}<div class="oh-tip" hidden></div></div><div class="oh-legend">${list.map(s=>`<button type="button" data-oh-series="${s.key}"${s.title?` title="${esc(s.title)}"`:''} class="${hidden.has(s.key)?'off':''}" aria-pressed="${!hidden.has(s.key)}">${swatch(s.colour)}<span>${esc(s.label)}</span><b>${num(s.total)}</b></button>`).join('')}<button type="button" data-oh-series="capacity" class="${showCapacity?'':'off'}" aria-pressed="${showCapacity}">${swatch(capacityColour,true)}<span>Capacity (people × 40 h)</span><b></b></button><p class="oh-total">All year ${num(all)} h</p></div></div>
  <p class="oh-note">Projects: Zoho time logs of every project; before last year only those followed in CEG One. Grey: the Zoho project ${esc(o.office?.name||'CEG-UKRAINE')}${o.office?.lastSynced?'':' (not read yet: it comes with the next Zoho update)'}; vacation · sick · time off by the task name. Capacity counts everyone at work that week, also who has not logged it yet; not the accountant.</p>`;
  const plot=d.querySelector('.oh-plot'),box=d.querySelector('.oh-tip');
  plot.addEventListener('mousemove',e=>{const hit=e.target.closest?.('.oh-hit');if(!hit){box.hidden=true;return;}box.innerHTML=tip(Number(hit.dataset.week));box.hidden=false;const r=plot.getBoundingClientRect(),left=e.clientX-r.left+14;box.style.left=Math.min(left,r.width-box.offsetWidth-4)+'px';box.style.top=Math.max(0,e.clientY-r.top-box.offsetHeight/2)+'px';});
  plot.addEventListener('mouseleave',()=>{box.hidden=true;});
 }
 async function load(){const mine=++request;data=null;draw();try{const next=await api('/api/schedule/office-hours?year='+encodeURIComponent(year));if(mine===request)data=next;}catch(e){if(mine===request)data={error:e.message};}if(mine===request)draw();}
 return {open(){ensure();year=year||new Date().toISOString().slice(0,4);draw();if(!dialog.open)dialog.showModal();load();}};
}
