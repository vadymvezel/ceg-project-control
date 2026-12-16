// Activity tab: drawings saved (New / Updated) and checked in the PDF folders, by project and construction, with who
// did it. Data from GET /api/activity (activity.mjs). No inline styles (Content Security Policy).
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kyivDay=iso=>new Date(iso).toLocaleDateString('en-CA',{timeZone:'Europe/Kyiv'});
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
const periods=[['today','Today',1],['7d','7 days',7],['30d','30 days',30]];
// The calendar day before a day (YYYY-MM-DD).
export const dayBefore=day=>new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);

// Groups the events: project → construction → saved (new, updated) and checked. Pure, for the tests too.
export function groupActivity(events,{project='all',category='all',kind='all',today=null,yesterday=null}={}){
 const fits=e=>(category==='all'||(e.category||'Other')===category)&&(kind==='all'||e.kind==='checked'||e.kind===kind);
 let list=events.filter(e=>!today||kyivDay(e.at)===today);
 const inProject=list.filter(e=>project==='all'||e.code===project);
 const shown=inProject.filter(fits);
 // How many of each were added the day before, with the same project and filters, whatever the period shown.
 const before=yesterday?events.filter(e=>(project==='all'||e.code===project)&&fits(e)&&kyivDay(e.at)===yesterday):[];
 const projects=[];
 for(const e of shown){let p=projects.find(x=>x.code===e.code);if(!p)projects.push(p={code:e.code,name:e.project,cats:[]});
  let c=p.cats.find(x=>x.name===e.category);if(!c)p.cats.push(c={name:e.category||'Other',saved:[],checked:[]});
  (e.kind==='checked'?c.checked:c.saved).push(e);}
 projects.sort((a,b)=>a.code.localeCompare(b.code));for(const p of projects)p.cats.sort((a,b)=>a.name.localeCompare(b.name));
 const people=new Map();for(const e of shown)if(e.who)people.set(e.who,(people.get(e.who)||0)+1);
 const count=(xs,k)=>xs.filter(e=>e.kind===k).length;
 return {projects,categories:[...new Set(inProject.map(e=>e.category||'Other'))].sort().map(name=>({name,n:inProject.filter(e=>(e.category||'Other')===name).length})),
  totals:{new:count(shown,'new'),updated:count(shown,'updated'),checked:count(shown,'checked')},
  before:{new:count(before,'new'),updated:count(before,'updated'),checked:count(before,'checked')},leaders:[...people].sort((a,b)=>b[1]-a[1]).slice(0,4),perProject:code=>list.filter(e=>code==='all'||e.code===code).length,events:list};
}

export function createNewsPanel({api,root,toast,formatDate}){
 const state={period:'7d',project:'all',category:'all',kind:'all'};let data=null,loading=false;
 async function load(){
  if(loading)return;loading=true;if(!data)root.innerHTML='<div class="nw-empty">Looking at the PDF folders…</div>';
  // At least 2 days, so that the whole of yesterday is there for the + of each figure.
  try{data=await api('/api/activity?days='+Math.max(2,periods.find(p=>p[0]===state.period)?.[2]||7));draw();}
  catch(e){root.innerHTML=`<div class="nw-empty">${esc(e.message)}</div>`;toast?.(e.message);}finally{loading=false;}
 }
 const row=(e,saved)=>`<div class="nw-row"><a class="nw-mark" href="/api/element-files/pdf?code=${encodeURIComponent(e.code)}&amp;path=${encodeURIComponent(e.path)}&amp;mode=live" target="_blank" rel="noopener" title="Open the PDF">${esc(e.mark)}</a>
  ${saved?`<span class="nw-badge ${e.kind}" title="${e.kind==='new'?'First time this mark is in the PDF folders':'Seen before; its PDF was replaced or another file was added'}">${e.kind==='new'?'New':'Updated'}</span>`:''}
  <span class="nw-who"><span class="nw-ini ${saved?'':'chk'}" aria-hidden="true">${esc(initials(e.who||e.checker))}</span>${e.who?esc(e.who):`<span class="nw-muted">${esc(e.checker||'Not known')}</span>`}</span>
  <time datetime="${esc(e.at)}">${esc(formatDate(e.at))}</time></div>`;
 function draw(){
  const now=kyivDay(new Date().toISOString()),yesterday=dayBefore(now),today=state.period==='today'?now:null;
  const g=groupActivity(data.events,{...state,today,yesterday});
  const plus=n=>`<small class="nw-plus${n?'':' none'}" title="Added yesterday, ${yesterday.split('-').reverse().join('.')}">+${n} yesterday</small>`;
  const known=new Map(data.projects.map(p=>[p.code,p.name]));for(const e of data.events)if(!known.has(e.code))known.set(e.code,e.project);
  const btn=(attr,value,on,html,cls)=>`<button type="button" class="${cls}" data-${attr}="${esc(value)}" aria-pressed="${on}">${html}</button>`;
  const since=Object.entries(data.baselines||{}).filter(([,at])=>at).map(([code,at])=>`${code} since ${formatDate(at)}`).join(' · ');
  root.innerHTML=`<div class="nw-top"><nav class="nw-projects" aria-label="Projects">${[['all','All projects','Every project'],...[...known].sort((a,b)=>a[0].localeCompare(b[0])).map(([c,n])=>[c,c,n])].map(([id,code,name])=>
    btn('nw-project',id,state.project===id,`<b>${esc(code)}</b><small>${esc(name)}</small><em>${g.perProject(id)} changes</em>`,'nw-ptab')).join('')}</nav>
   <div class="nw-seg" role="group" aria-label="Period">${periods.map(([id,l])=>btn('nw-period',id,state.period===id,l,'')).join('')}</div></div>
   <div class="nw-bar"><span class="nw-kicker">Production</span>${[{name:'all',n:g.categories.reduce((s,c)=>s+c.n,0)},...g.categories].map(c=>btn('nw-cat',c.name,state.category===c.name,`${c.name==='all'?'All':esc(c.name)} <span>${c.n}</span>`,'nw-pill')).join('')}
    <div class="nw-seg light" role="group" aria-label="Drawings">${[['all','All'],['new','New'],['updated','Updated']].map(([id,l])=>btn('nw-kind',id,state.kind===id,l,'')).join('')}</div></div>
   <div class="nw-stats"><article><label>New drawings</label><strong class="new">${g.totals.new}</strong>${plus(g.before.new)}</article><article><label>Updated</label><strong class="upd">${g.totals.updated}</strong>${plus(g.before.updated)}</article><article><label>Checked · UKR</label><strong class="chk">${g.totals.checked}</strong>${plus(g.before.checked)}</article>
    <article class="wide"><label>Most active</label><div>${g.leaders.map(([n,k])=>`<span><span class="nw-ini" aria-hidden="true">${esc(initials(n))}</span>${esc(n)} <b>${k}</b></span>`).join('')||'<span class="nw-muted">Nobody yet</span>'}</div></article></div>
   ${g.projects.map(p=>`<section class="nw-project"><header><h2>${esc(p.code)} <span>${esc(p.name)}</span></h2><p><span class="s">${p.cats.reduce((n,c)=>n+c.saved.length,0)} saved</span><span class="c">${p.cats.reduce((n,c)=>n+c.checked.length,0)} checked</span><span>${p.cats.length} construction${p.cats.length===1?'':'s'}</span></p></header>
    ${p.cats.map(c=>`<div class="nw-cat"><div class="nw-cat-name"><b>${esc(c.name)}</b><small>${c.saved.length} saved · ${c.checked.length} checked</small></div>
     <div class="nw-col"><h3 class="s">Saved · Drawn</h3>${c.saved.map(e=>row(e,true)).join('')||'<p class="nw-muted">Nothing saved in this period.</p>'}</div>
     <div class="nw-col"><h3 class="c">Checked · UKR</h3>${c.checked.map(e=>row(e,false)).join('')||'<p class="nw-muted">Nothing checked in this period.</p>'}</div></div>`).join('')}</section>`).join('')
    ||`<div class="nw-empty">${data.projects.length?'No drawings were saved or checked in this period.':'No project has a Production Excel yet: add one in a project’s Production files to follow its drawings here.'}</div>`}
   <p class="nw-note">New = a mark of the Production Excel whose PDF appears for the first time · Updated = its PDF in Drawn or UKR Redmarks was replaced, or another file was added · Checked = a new PDF of it in UKR Redmarks (the checker is the initials at the end of the file name, else who logged the checking in Zoho). The name under Saved = who saved that file (its Windows owner); if the folder does not tell, who logged the most time on the element in Zoho. ${since?`Watching: ${esc(since)}; drawings saved before that are not listed.`:''} Folders are looked at every 10 minutes.</p>`;
  root.querySelectorAll('[data-nw-project]').forEach(b=>b.onclick=()=>{state.project=b.dataset.nwProject;state.category='all';draw();});
  root.querySelectorAll('[data-nw-cat]').forEach(b=>b.onclick=()=>{state.category=b.dataset.nwCat;draw();});
  root.querySelectorAll('[data-nw-kind]').forEach(b=>b.onclick=()=>{state.kind=b.dataset.nwKind;draw();});
  root.querySelectorAll('[data-nw-period]').forEach(b=>b.onclick=()=>{state.period=b.dataset.nwPeriod;load();});
 }
 return {show:load};
}
