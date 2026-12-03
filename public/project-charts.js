const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=86400000,num=d=>Date.parse(d+'T00:00:00Z')/DAY,str=n=>new Date(n*DAY).toISOString().slice(0,10);
const h=m=>`${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`;
const palette=['#c9806a','#2f6db3','#2e7864','#8a63b8','#d19a2e','#4f9fb5','#b4556b','#6f7f3f'];
const short=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short'});
const sections=rows=>rows.filter(r=>!r.summary&&(r.daily||[]).length);
// Combined Erection + Production hours per day.
export function combinedChart(rows){
 const per=new Map();let from=Infinity,to=-Infinity;
 for(const r of sections(rows))for(const x of r.daily){const n=num(x.date),e=per.get(x.date)||{erection:0,production:0};e[r.group==='erection'?'erection':'production']+=x.minutes;per.set(x.date,e);from=Math.min(from,n);to=Math.max(to,n);}
 if(!per.size)return '<p class="detail-empty">No logged work with dates yet.</p>';
 const days=to-from+1,w=Math.max(6,Math.min(18,Math.floor(1100/days))),height=100,max=Math.max(...[...per.values()].map(v=>v.erection+v.production),480);
 let bars='',axis='',lastMonth='';
 for(let n=from;n<=to;n++){const d=str(n),v=per.get(d),x=(n-from)*w,month=d.slice(0,7);
  if(month!==lastMonth){lastMonth=month;axis+=`<text x="${x+2}" y="${height+14}" class="ax">${new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'2-digit'})}</text><line x1="${x}" x2="${x}" y1="0" y2="${height}" class="grid"/>`;}
  if(!v)continue;const he=v.erection/max*height,hp=v.production/max*height;
  bars+=`<g><title>${esc(short(d)+' · erection '+h(v.erection)+' · production '+h(v.production))}</title>${v.production?`<rect x="${x}" y="${height-he-hp}" width="${w-1}" height="${hp}" fill="#2f6db3"/>`:''}${v.erection?`<rect x="${x}" y="${height-he}" width="${w-1}" height="${he}" fill="#c9806a"/>`:''}</g>`;}
 return `<div class="pc-scroll" data-scroll-end><svg width="${days*w}" height="${height+22}" role="img" aria-label="Erection and production hours per day">${axis}${bars}</svg></div><div class="pc-legend"><span><i data-bg="#c9806a"></i>Erection</span><span><i data-bg="#2f6db3"></i>Production</span><span class="muted">Hours per day · full project history</span></div>`;
}
// Distinct colours for the people chart, so every section in the legend can be told apart.
const sectionPalette=['#c9806a','#2f6db3','#2e7864','#8a63b8','#d19a2e','#4f9fb5','#b4556b','#6f7f3f','#e0703a','#1d3f73','#7cb35b','#c25bb0','#8c6d46','#6b7c8f','#e2b93b','#3aa39a'];
// Who worked on which day, with a legend that switches sections on and off and two buttons that keep only Erection or only Production.
export function mountPeopleChart(container,rows){
 const all=sections(rows),colors=new Map();all.forEach(r=>{if(!colors.has(r.name))colors.set(r.name,sectionPalette[colors.size%sectionPalette.length]);});
 const names=[...colors.keys()],hidden=new Set();let group='';
 const groupOf=name=>all.find(r=>r.name===name)?.group;
 const render=()=>{
  const visible=all.filter(r=>!hidden.has(r.name)&&(!group||r.group===group));
  const groupButtons=['erection','production'].filter(g=>all.some(r=>r.group===g)).map(g=>`<button type="button" class="pc-group${group===g?' selected':''}" data-pc-group="${g}" aria-pressed="${group===g}">${g==='erection'?'Erection':'Production'} only</button>`).join('');
  const legend=names.map((n,i)=>{const off=hidden.has(n)||(group&&groupOf(n)!==group);return `<button type="button" class="pc-toggle${off?' off':''}" data-pc-section="${i}" aria-pressed="${!off}" title="${off?'Show':'Hide'} ${esc(n)}"><i data-bg="${colors.get(n)}"></i>${esc(n)}</button>`;}).join('');
  container.innerHTML=peopleChart(visible,colors,true)+`<div class="pc-legend pc-legend-interactive"><span class="pc-groups">${groupButtons}<button type="button" class="pc-group" data-pc-all${!group&&!hidden.size?' disabled':''}>Show all</button></span>${legend}<span class="muted">Click a section to hide or show it · bar height = hours that day (full = 8 h)</span></div>`;
  container.querySelectorAll('[data-scroll-end]').forEach(el=>el.scrollLeft=el.scrollWidth);
  container.querySelectorAll('[data-pc-group]').forEach(b=>b.onclick=()=>{group=group===b.dataset.pcGroup?'':b.dataset.pcGroup;hidden.clear();render();});
  container.querySelector('[data-pc-all]').onclick=()=>{group='';hidden.clear();render();};
  container.querySelectorAll('[data-pc-section]').forEach(b=>b.onclick=()=>{const n=names[Number(b.dataset.pcSection)];if(group){names.forEach(x=>{if(groupOf(x)!==group)hidden.add(x);});group='';}hidden.has(n)?hidden.delete(n):hidden.add(n);render();});
 };
 render();
}
// Who worked on which day: one row per person, a column per day, height = hours (8 h = full), colour = section.
export function peopleChart(rows,fixedColors=null,bare=false){
 const people=new Map(),colors=fixedColors||new Map();let from=Infinity,to=-Infinity;
 for(const r of (bare?rows:sections(rows))){if(!colors.has(r.name))colors.set(r.name,palette[colors.size%palette.length]);
  for(const x of r.daily){const n=num(x.date);from=Math.min(from,n);to=Math.max(to,n);const p=people.get(x.name)||{total:0,days:new Map()};p.total+=x.minutes;const d=p.days.get(x.date)||new Map();d.set(r.name,(d.get(r.name)||0)+x.minutes);p.days.set(x.date,d);people.set(x.name,p);}}
 if(!people.size)return bare?'<p class="detail-empty">No logged work for the selected sections.</p>':'<p class="detail-empty">No people have dated time logs yet.</p>';
 const cell=14,rowH=20,days=to-from+1,names=[...people.entries()].sort((a,b)=>b[1].total-a[1].total);
 let head='',lastMonth='';for(let n=from;n<=to;n++){const d=str(n),m=d.slice(0,7);if(m!==lastMonth){lastMonth=m;head+=`<text x="${(n-from)*cell+2}" y="12" class="ax">${new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'2-digit'})}</text>`;}}
 const weekends=Array.from({length:days},(_,i)=>[0,6].includes(new Date((from+i)*DAY).getUTCDay())?`<rect x="${i*cell}" y="0" width="${cell}" height="${names.length*rowH}" fill="#f1f4f8"/>`:'').join('');
 const body=names.map(([name,p],i)=>{let g='';for(const [date,secs] of p.days){let used=0;const x=(num(date)-from)*cell,total=[...secs.values()].reduce((a,b)=>a+b,0),scale=Math.min(1,8*60/Math.max(total,8*60)),tip=short(date)+' · '+name+' · '+h(total)+' h\n'+[...secs].map(([s,m])=>s+': '+h(m)).join('\n');
   g+=`<g><title>${esc(tip)}</title>`;for(const [s,m] of secs){const ph=Math.min(rowH-4,m/480*(rowH-4)*(total>480?480/total:1)*1);g+=`<rect x="${x+1}" y="${(i*rowH+rowH-2)-used-ph}" width="${cell-2}" height="${Math.max(ph,2)}" fill="${colors.get(s)}" rx="1.5"/>`;used+=ph;}g+='</g>';}
  return g;}).join('');
 const labels=names.map(([n,p],i)=>`<div class="pc-name"><b>${esc(n)}</b><span>${h(p.total)}</span></div>`).join('');
 const chart=`<div class="pc-people"><div class="pc-names">${labels}</div><div class="pc-scroll" data-scroll-end><svg width="${days*cell}" height="${names.length*rowH+18}" role="img" aria-label="People and days worked"><g>${head}</g><g transform="translate(0,18)">${weekends}${body}</g></svg></div></div>`;
 return bare?chart:chart+`<div class="pc-legend">${[...colors].map(([n,c])=>`<span><i data-bg="${c}"></i>${esc(n)}</span>`).join('')}<span class="muted">Bar height = hours that day (full = 8 h)</span></div>`;
}
export function splitContributors(items,formatMinutes){
 const col=(title,key)=>{const list=items.filter(p=>p[key]>0).sort((a,b)=>b[key]-a[key]),max=Math.max(1,...list.map(p=>p[key]));return `<div class="pc-split-col"><h4>${title} <span class="muted">${list.length}</span></h4>${list.map(p=>`<div class="pc-person"><span>${esc(p.name)}</span><b>${formatMinutes(p[key])}</b><i data-w="${(p[key]/max*100).toFixed(1)}"></i></div>`).join('')||'<p class="detail-empty">Nobody yet</p>'}</div>`;};
 return `<div class="pc-split">${col('Erection','erectionMinutes')}${col('Production','productionMinutes')}</div>`;
}
