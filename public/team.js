import {dayNumber,dayString,dateLabel,calendarToday,calendarTicks} from './schedule-data.js';
import {weeklyLoad,loadLevel,lanes,HOURS_PER_DAY,teamNames,timeOffKinds,offDays,ukrainianHolidays,isWeekend,plannedHours,BACKGROUND_LOAD} from './team-data.js';
import {newestProjectFirst} from './project-data.js';
import {monthHtml,monthNames} from './team-month.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hm=minutes=>`${Math.floor(minutes/60)}:${String(Math.round(minutes%60)).padStart(2,'0')}`;
const palette=['#2f6fb0','#c0612b','#2e8b6a','#8a4fb5','#b8892a','#c23f6b','#3a8fa8','#6b7d2a','#a0522d','#4a5db8','#d0743c','#5b9a3c','#9c4a8c','#2a7f8f','#b35a5a','#5a6f8f'];
const ZOOM={day:{days:14,px:70,label:'Days'},week:{days:42,px:30,label:'Weeks'},month:{days:98,px:13,label:'Months'},quarter:{days:182,px:6,label:'Quarter'}};
const LABEL=240;
// Row metrics: normal view, or squeezed so every person fits on one screen (Fit all).
let FACT_H=18,BAR_H=24,LOAD_H=22,PAD=6,GAP=4,SP=4;
export function createTeamPanel({root,api,toast,canEdit=()=>true,isAdmin=()=>true,onMine=()=>{}}){
 // View only (Viewer, or Team made view only for this person): the calendar can be looked at, nothing changes.
 const viewOnly=()=>{if(canEdit())return false;toast('View only: you can look at Team but not change it.');return true;};
 let fit=false,data=null,zoom='month',from=null,px=13,team='',onlyOver=false,showHidden=false,drag=null,saving=false,colors=new Map(),group='people',sort='name',pf='',frozen=null;
 try{pf=localStorage.getItem('ceg-team-project')||'';zoom=localStorage.getItem('ceg-team-zoom')||'month';if(!ZOOM[zoom])zoom='month';team=localStorage.getItem('ceg-team-team')||'';group=['projects','month'].includes(localStorage.getItem('ceg-team-group'))?localStorage.getItem('ceg-team-group'):'people';sort=localStorage.getItem('ceg-team-sort')||'project';}catch{}
 const $=s=>root.querySelector(s);
 root.innerHTML=`<div class="team-head"><div class="team-tools"><div class="team-zoom team-group" role="group" aria-label="Rows"><button type="button" data-team-rows="people">By people</button><button type="button" data-team-rows="projects">By project</button><button type="button" data-team-rows="month" title="Month calendar: birthdays, vacations and other time off, holidays">📅 Month</button></div><div class="team-zoom" role="group" aria-label="Team zoom">${Object.entries(ZOOM).map(([k,z])=>`<button type="button" data-team-zoom="${k}">${z.label}</button>`).join('')}</div>
 <div class="team-nav"><button type="button" class="button" data-team-nav="-1" aria-label="Earlier">←</button><button type="button" class="button" data-team-nav="0">Today</button><button type="button" class="button" data-team-nav="1" aria-label="Later">→</button></div><span id="teamRange" class="team-range"></span>
 <div class="team-filter" role="group" aria-label="Team"><button type="button" data-team-group="">All</button>${teamNames.map(t=>`<button type="button" data-team-group="${t}">${t}</button>`).join('')}</div>
 <label class="team-proj"><select id="teamProject" aria-label="Filter by project"></select></label>
 <button type="button" class="button" id="teamHold" aria-pressed="false" title="Keep people in the current order while you plan — they stop jumping between groups">🔓 Hold order</button>
 <label class="team-sort"><select id="teamSort" aria-label="Sort people"><option value="project">Grouped by project</option><option value="projectList">By project (no headers)</option><option value="name">Name A–Z</option><option value="load">Most loaded first</option><option value="free">Free first</option></select></label>
 <label class="team-check team-people-only"><input type="checkbox" id="teamOver"> Only overloaded</label><label class="team-check team-people-only"><input type="checkbox" id="teamHidden"> Show hidden</label>
 <button type="button" class="button team-fit-btn" id="teamFit" aria-pressed="false" title="Squeeze the rows so everyone fits on one screen">⤢ Fit all</button><button type="button" class="button team-holidays-btn" id="teamHolidays">Holidays…</button><button type="button" class="primary team-add" id="teamAdd">＋ Assignment</button></div>
 <div class="team-key"><span><i class="tk-fact"></i> Logged in Zoho</span><span><i class="tk-plan"></i> Erection plan</span><span><i class="tk-plan prod"></i> Production plan</span><span><i class="tk-off"></i> Time off</span><span><i class="tk-holiday"></i> Holiday</span><span class="tk-load ok">≤90%</span><span class="tk-load full">90–110%</span><span class="tk-load over">&gt;110%</span><span class="tk-load free">free</span><span class="team-key-note">Drag a bar to move it · to another person to reassign · hold Ctrl to copy</span></div></div>
 <div class="team-card"><div id="teamScroll" class="team-scroll"><div class="team-loading">Loading people and time logs…</div></div></div>`;
 const pop=document.createElement('div');pop.className='team-pop';pop.hidden=true;pop.setAttribute('role','dialog');document.body.append(pop);
 const closePop=()=>{pop.hidden=true;pop.classList.remove('wide');};
 document.addEventListener('pointerdown',e=>{if(!pop.hidden&&!pop.contains(e.target)&&!e.target.closest('.team-bar,.team-lanes,[data-person-menu],#teamAdd,#teamHolidays'))closePop();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pop.hidden)closePop();});
 const place=anchor=>{pop.hidden=false;const r=anchor.getBoundingClientRect?.()||{left:innerWidth/2-160,bottom:120};pop.style.left=Math.max(10,Math.min(innerWidth-pop.offsetWidth-10,r.left))+'px';pop.style.top=Math.max(10,Math.min(innerHeight-pop.offsetHeight-10,r.bottom+6))+'px';};
 const today=()=>dayNumber(data?.today||calendarToday());
 // Month calendar: the month shown (0…11) and its year; Today brings it back.
 let mon=null;const monthNow=()=>{const t=dayString(today());return {y:+t.slice(0,4),m:+t.slice(5,7)-1};};
 const monday=d=>d-((new Date(d*86400000).getUTCDay()+6)%7);
 const resetFrom=()=>{from=monday(today())-(zoom==='day'?3:zoom==='week'?7:14);};
 const to=()=>from+ZOOM[zoom].days-1;
 const project=code=>data.projects.find(p=>p.code===code);
 const workName=(code,key)=>project(code)?.names?.[key]||project(code)?.works.find(w=>w.key===key)?.name||key;
 const colorOf=code=>colors.get(code)||'#7b8794';
 const inRange=a=>dayNumber(a.end)>=from&&dayNumber(a.start)<=to();
 const personFact=name=>data.fact.filter(f=>f.name===name);
 const personPlan=name=>data.assignments.filter(a=>a.person===name);
 const personOff=name=>data.timeOff.filter(t=>t.person===name);
 const offFor=name=>offDays(data.holidays,personOff(name));
 const holidayAt=new Map();
 // Planned % of the next four weeks: used by the "most loaded" and "free first" sorting.
 const nextLoad=name=>{const s=monday(today()),w=weeklyLoad({assignments:personPlan(name),fact:[],from:s,to:s+27,off:offFor(name)});const cap=w.reduce((n,x)=>n+x.capacity,0);return cap?w.reduce((n,x)=>n+x.planned,0)/cap:0;};
 // Main project of a person: most planned hours in the next 4 weeks; without a plan, most logged hours in the last 4 weeks.
 const mainProject=name=>{const t=today(),off=offFor(name),m=new Map();for(const a of personPlan(name))m.set(a.code,(m.get(a.code)||0)+plannedHours([a],t,t+27,off));
  let best=[...m].filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1])[0];if(best)return {code:best[0],source:'plan',hours:best[1]};
  const since=dayString(t-28),l=new Map();for(const f of personFact(name))if(f.date>=since)l.set(f.code,(l.get(f.code)||0)+f.minutes);best=[...l].sort((a,b)=>b[1]-a[1])[0];return best?{code:best[0],source:'logs',hours:best[1]/60}:{code:null,source:null,hours:0};};
 function visiblePeople(){
  const list=data.people.filter(p=>(showHidden||!p.hidden)&&(!team||p.team===team)).filter(p=>!pf||mainProject(p.name).code===pf||data.assignments.some(a=>a.person===p.name&&a.code===pf&&inRange(a))).filter(p=>{
   if(!onlyOver)return true;const t=today();return weeklyLoad({assignments:personPlan(p.name),fact:[],from:Math.max(from,monday(t)),to:to(),off:offFor(p.name)}).some(w=>w.capacity&&w.planned/w.capacity*100>110);
  });
  if(frozen){const ix=n=>{const i=frozen.order.indexOf(n);return i<0?1e9:i;};list.sort((a,b)=>ix(a.name)-ix(b.name)||a.name.localeCompare(b.name));if(sort==='project'||sort==='projectList')list.forEach(p=>{const m=frozen.main.get(p.name)||mainProject(p.name);p.main=pf?{...m,code:pf}:m;});return list;}
  if(sort==='load'||sort==='free'){const l=new Map(list.map(p=>[p.name,nextLoad(p.name)]));list.sort((a,b)=>(sort==='load'?l.get(b.name)-l.get(a.name):l.get(a.name)-l.get(b.name))||a.name.localeCompare(b.name));}
  else if(sort==='project'||sort==='projectList'){const m=new Map(list.map(p=>[p.name,mainProject(p.name)]));list.sort((a,b)=>{const x=m.get(a.name),y=m.get(b.name);return (x.code?0:1)-(y.code?0:1)||(x.code&&y.code?newestProjectFirst({code:x.code},{code:y.code}):0)||(x.source===y.source?0:x.source==='plan'?-1:1)||y.hours-x.hours||a.name.localeCompare(b.name);});list.forEach(p=>p.main=pf?{...m.get(p.name),code:pf}:m.get(p.name));}
  return list;
 }
 function visibleProjects(){
  return data.projects.filter(p=>(!team||p.team===team)&&(!pf||p.code===pf)&&data.assignments.some(a=>a.code===p.code&&inRange(a))).sort(newestProjectFirst);
 }
 function header(width,count,label){
  const {months,ticks}=calendarTicks(from,to(),px);
  return `<div class="team-row team-header"><div class="team-label team-label-head">${label} <small>${count}</small></div><div class="team-time" data-wd="${width}"><div class="team-months">${months.map(m=>`<span data-l="${(m.day-from)*px}" data-wd="${m.days*px}">${esc(m.label)}</span>`).join('')}</div><div class="team-ticks">${ticks.map(t=>`<span class="${t.weekend?'weekend':''}${t.days===1&&holidayAt.has(t.day)?' holiday':''}" data-l="${(t.day-from)*px}" data-wd="${t.days*px}">${esc(t.label)}${t.minor?`<small>${esc(t.minor)}</small>`:''}</span>`).join('')}</div></div></div>`;
 }
 function bands(off=[]){
  const out=[];for(let d=from;d<=to();d++){const w=new Date(d*86400000).getUTCDay();if(w===6)out.push(`<i class="team-weekend" data-l="${(d-from)*px}" data-wd="${2*px}"></i>`);if(holidayAt.has(d))out.push(`<i class="team-holiday" data-l="${(d-from)*px}" data-wd="${px}" title="${esc(dateLabel(dayString(d),true)+' · '+holidayAt.get(d))}"></i>`);}
  for(const t of off){const s=Math.max(from,dayNumber(t.start)),e=Math.min(to(),dayNumber(t.end));if(e>=s)out.push(`<i class="team-offband" data-l="${(s-from)*px}" data-wd="${(e-s+1)*px}"></i>`);}
  const t=today();if(t>=from&&t<=to())out.push(`<i class="team-today" data-l="${(t-from)*px+px/2}"></i>`);
  return out.join('');
 }
 // Weekend and holiday days inside a bar are greyed, so it is clear that nobody works there.
 function weekendCells(s,e){const hol=new Set(data.holidays.map(h=>dayNumber(h.day))),out=[];for(let d=s;d<=e;d++)if(isWeekend(d)||hol.has(d))out.push(`<i class="tb-wk" data-l="${Math.max(0,(d-s)*px-1)}" data-wd="${px-(d===s?1:0)}"></i>`);return out.join('');}
 // One bar: planned work (colour of its project) or time off (grey).
 function bar(item,top,label,title){
  const s=Math.max(from,dayNumber(item.start)),e=Math.min(to(),dayNumber(item.end)),w=(e-s+1)*px-2,off=item.kind==='off';
  const wk=off?'':weekendCells(s,e);
  return `<div class="team-bar${item.check?' check':''}${item.thin?' thin':''}${off?' off':''}${!off&&workGroup(item)==='production'?' prod':''}${!off&&item.load<100?' partial':''}" data-item="${item.kind}:${item.id}" data-l="${(s-from)*px+1}" data-wd="${w}" data-t="${top}" data-h="${item.h||BAR_H}" ${off?'':`data-c="${colorOf(item.code)}"`} title="${esc(title+'\nDrag to move · drag an edge to change dates · Ctrl+drag or Ctrl+C then click a day to copy · click to edit')}" tabindex="0" role="button" aria-label="${esc(label.replace(/<[^>]+>/g,''))}">${w>26&&!item.thin?'<span class="tb-edge start" data-edge="start"></span>':''}${wk}<span class="tb-text">${item.check?'<b class="tb-ck">✓</b> ':''}${label}</span>${w>26?'<span class="tb-edge end" data-edge="end"></span>':''}</div>`;
 }
 // Background work (≤ about 1 h a day) gets its own thin lanes above the main bars.
 const isThin=a=>a.kind==='work'&&a.load<=BACKGROUND_LOAD;
 const thinH=()=>fit?Math.max(4,Math.round(BAR_H/2)):11;
 const perDay=a=>{const h=HOURS_PER_DAY*a.load/100;return h>=1?`${Math.round(h*10)/10} h/day`:`${Math.round(h*60)} min/day`;};
 function stack(items,base){
  const thin=lanes(items.filter(isThin)),main=lanes(items.filter(a=>!isThin(a))),th=thinH(),tc=thin.length?Math.max(...thin.map(a=>a.lane+1)):0,mc=Math.max(1,...main.map(a=>a.lane+1)),shift=tc?tc*(th+2)+2:0;
  return {bars:[...thin.map(a=>({...a,thin:true,h:th,top:base+a.lane*(th+2)})),...main.map(a=>({...a,h:BAR_H,top:base+shift+a.lane*(BAR_H+GAP)}))],height:shift+mc*(BAR_H+GAP)};
 }
 const workLabel=(a,who)=>a.thin?`<b>${esc(who)}</b> ${esc(workName(a.code,a.workKey))} · ${perDay(a)}`:`<b>${esc(who)}</b> ${esc(workName(a.code,a.workKey))}${a.load<100?` <em>${a.load}%</em>`:''}`;
 const workGroup=a=>project(a.code)?.works.find(w=>w.key===a.workKey)?.group||'erection';
 const workTitle=a=>`${a.person}\n${a.code} · ${project(a.code)?.name||''}\n${workGroup(a)==='production'?'Production':'Erection'} · ${workName(a.code,a.workKey)} · ${a.load}% (${perDay(a)})${a.load<=BACKGROUND_LOAD?' · background':''}\n${dateLabel(a.start,true)} → ${dateLabel(a.end,true)}${a.note?'\n'+a.note:''}`;
 function personRow(p,width){
  const t=today(),fact=personFact(p.name),plan=personPlan(p.name),offs=personOff(p.name),off=offFor(p.name);
  const st=stack([...plan.filter(inRange).map(a=>({...a,kind:'work'})),...offs.filter(inRange).map(o=>({...o,kind:'off'}))],PAD+FACT_H+SP),height=PAD+FACT_H+SP+st.height+SP+LOAD_H+PAD;
  const days=new Map();for(const f of fact){const d=dayNumber(f.date);if(d<from||d>to())continue;const e=days.get(d)||{total:0,items:[]};e.total+=f.minutes;e.items.push(f);days.set(d,e);}
  const factHtml=[...days].map(([d,e])=>{const top=e.items.slice().sort((a,b)=>b.minutes-a.minutes)[0],h=Math.max(3,Math.min(1,e.total/60/10)*FACT_H);
   const title=`${dateLabel(dayString(d),true)} · ${hm(e.total)} h\n`+e.items.sort((a,b)=>b.minutes-a.minutes).map(f=>`${f.code} · ${workName(f.code,f.key)} — ${hm(f.minutes)}`).join('\n');
   return `<i class="team-fact" data-l="${(d-from)*px+1}" data-wd="${Math.max(2,px-2)}" data-t="${PAD+FACT_H-h}" data-h="${h}" data-c="${colorOf(top.code)}" title="${esc(title)}"></i>`;}).join('');
  const bars=st.bars.map(a=>{const top=a.top;
   return a.kind==='off'?bar(a,top,`<b>${esc(placedKind(a))}</b>`+(a.note?' '+esc(a.note):''),`${p.name}\n${placedKind(a)}: ${dateLabel(a.start,true)} → ${dateLabel(a.end,true)}${a.note?'\n'+a.note:''}`)
    :bar(a,top,workLabel(a,a.code),workTitle(a));}).join('');
  const weeks=weeklyLoad({assignments:plan,fact,from,to:to(),off});
  const load=weeks.map(w=>{const s=Math.max(from,w.start),e=Math.min(to(),w.end);if(e<s)return '';const width=(e-s+1)*px-2,past=w.end<t,current=!past&&w.start<=t,hours=past?w.logged:w.planned,pct=w.capacity?Math.round(hours/w.capacity*100):null;
   const level=!w.capacity?'none':past?'past':loadLevel(pct),label=LOAD_H<11?'':!w.capacity?(width>=40?'off':''):fit&&width>=30?`${pct??0}%`:width>=64?`${Math.round(hours)}/${w.capacity} h`:width>=30?`${pct??0}%`:'';
   const title=`Week ${dateLabel(dayString(w.start))} – ${dateLabel(dayString(w.end),true)}\nAvailable: ${w.capacity} h (holidays and time off excluded)\nPlanned: ${Math.round(w.planned*10)/10} h (${w.capacity?Math.round(w.planned/w.capacity*100):0}%)\nLogged in Zoho: ${Math.round(w.logged*10)/10} h${past?'\n(past week: the bar shows logged hours)':current?'\n(current week)':''}`;
   return `<span class="team-load ${level}${current?' current':''}" data-l="${(s-from)*px+1}" data-wd="${width}" data-t="${height-PAD-LOAD_H}" data-h="${LOAD_H}" title="${esc(title)}">${label}</span>`;}).join('');
  const thisWeek=weeks.find(w=>w.start<=t&&w.end>=t),active=new Set(plan.filter(a=>dayNumber(a.end)>=t).map(a=>a.code)),away=offs.find(o=>dayNumber(o.start)<=t&&dayNumber(o.end)>=t);
  return `<div class="team-row${p.hidden?' is-hidden':''}" data-person="${esc(p.name)}"><div class="team-label" data-h="${height}"><div class="tl-name">${esc(p.name)}${away?` <span class="tl-away">${esc(away.kind)}</span>`:''}</div><div class="tl-meta"><button type="button" class="tl-team${p.teamSource==='manual'?' manual':''}" data-person-menu="${esc(p.name)}" title="Team, visibility, time off">${esc(p.team||'No team')} ▾</button>${active.size?`<span>${[...active].slice(0,3).map(c=>`<i class="tl-proj" data-c="${colorOf(c)}">${esc(c)}</i>`).join('')}${active.size>3?' +'+(active.size-3):''}</span>`:'<span class="tl-free">nothing planned</span>'}</div>${thisWeek?`<div class="tl-week">This week: <b>${Math.round(thisWeek.planned)}</b>/${thisWeek.capacity} h planned · ${Math.round(thisWeek.logged)} h logged</div>`:''}${p.lastLog?'':'<div class="tl-week">No Zoho logs in 120 days</div>'}</div>
  <div class="team-time team-lanes" data-wd="${width}" data-h="${height}">${bands(offs)}${factHtml}${bars}${load}</div></div>`;
 }
 const placedKind=a=>data.timeOff.find(o=>o.id===a.id)?.kind||'Time off';
 function projectRow(p,width){
  const plan=data.assignments.filter(a=>a.code===p.code&&inRange(a)),st=stack(plan.map(a=>({...a,kind:'work'})),PAD);
  const height=PAD+st.height+SP+LOAD_H+PAD,people=new Set(plan.map(a=>a.person));
  const bars=st.bars.map(a=>bar(a,a.top,workLabel(a,a.person),workTitle(a))).join('');
  // Weekly planned hours of the whole project (each person's holidays and time off excluded).
  const weeks=weeklyLoad({assignments:[],fact:[],from,to:to()}).map(w=>({...w,hours:[...people].reduce((n,name)=>n+weeklyLoad({assignments:plan.filter(a=>a.person===name),fact:[],from:w.start,to:w.end,off:offFor(name)})[0].planned,0)}));
  const load=weeks.map(w=>{const s=Math.max(from,w.start),e=Math.min(to(),w.end);if(e<s||!w.hours)return '';const width=(e-s+1)*px-2;return `<span class="team-load project" data-l="${(s-from)*px+1}" data-wd="${width}" data-t="${height-PAD-LOAD_H}" data-h="${LOAD_H}" title="${esc(`Week ${dateLabel(dayString(w.start))} – ${dateLabel(dayString(w.end),true)}\nPlanned on this project: ${Math.round(w.hours*10)/10} h`)}">${width>=34?Math.round(w.hours)+' h':''}</span>`;}).join('');
  return `<div class="team-row" data-project="${esc(p.code)}"><div class="team-label" data-h="${height}"><div class="tl-name"><i class="tl-dot" data-c="${colorOf(p.code)}"></i>${esc(p.code)} · ${esc(p.name)}</div><div class="tl-meta"><span>${esc(p.team||'No team')}</span><span>${people.size} ${people.size===1?'person':'people'}</span></div><div class="tl-week">${esc([...people].sort().join(', '))}</div></div>
  <div class="team-time team-lanes" data-wd="${width}" data-h="${height}">${bands()}${bars}${load}</div></div>`;
 }
 let shrink=0;
 function render(pass=0){
  if(!data)return;if(!pass)shrink=0;const scroll=$('#teamScroll'),days=ZOOM[zoom].days;
  root.classList.toggle('team-month-on',group==='month');
  if(group==='month'){mon=mon||monthNow();
   const people=data.people.filter(p=>(showHidden||!p.hidden)&&(!team||p.team===team));
   scroll.classList.remove('team-fit');scroll.style.maxHeight='';
   scroll.innerHTML=monthHtml({y:mon.y,m:mon.m,data,people,today:dayString(today())});
   $('#teamRange').textContent=`${monthNames[mon.m]} ${mon.y}`;
   root.querySelectorAll('[data-team-rows]').forEach(b=>b.classList.toggle('selected',b.dataset.teamRows===group));
   root.querySelectorAll('[data-team-group]').forEach(b=>b.classList.toggle('selected',b.dataset.teamGroup===team));
   $('#teamAdd').hidden=!canEdit();$('#teamHolidays').hidden=!canEdit();root.classList.toggle('team-view-only',!canEdit());root.querySelector('[data-tm-bdays]')?.toggleAttribute('hidden',!canEdit());return;}
  holidayAt.clear();for(const h of data.holidays)holidayAt.set(dayNumber(h.day),h.name);
  px=Math.max(ZOOM[zoom].px,Math.floor((scroll.clientWidth-LABEL-2)/days));const width=days*px;
  const left=scroll.scrollLeft,top=scroll.scrollTop;
  document.body.classList.toggle('team-fit-on',fit);scroll.classList.toggle('team-fit',fit);
  const shown=group==='projects'?visibleProjects():visiblePeople(),count=shown.length+(group==='people'&&sort==='project'?new Set(shown.map(p=>p.main?.code)).size*.6:0);
  if(fit&&count){const avail=Math.max(200,innerHeight-scroll.getBoundingClientRect().top-10),target=Math.max(14,Math.floor(avail/count)-shrink);scroll.style.maxHeight=avail+'px';PAD=2;SP=1;GAP=2;FACT_H=group==='projects'?0:Math.min(8,Math.max(2,Math.round(target*.12)));LOAD_H=target>=44?12:target>=26?8:5;BAR_H=Math.max(6,Math.min(24,target-(2*PAD+FACT_H+2*SP+LOAD_H+GAP)));}
  else{FACT_H=18;BAR_H=24;LOAD_H=22;PAD=6;GAP=4;SP=4;scroll.style.maxHeight='';}
  scroll.classList.toggle('team-fit',fit);$('#teamFit').classList.toggle('selected',fit);$('#teamFit').setAttribute('aria-pressed',String(fit));$('#teamFit').textContent=fit?'↙ Normal size':'⤢ Fit all';
  let body;
  if(group==='projects'){const list=visibleProjects();body=header(width,list.length,'Projects')+(list.map(p=>projectRow(p,width)).join('')||'<div class="team-empty">No planned work in these dates. Switch to “By people” or press ＋ Assignment.</div>');}
  else{const list=shown;let prev;body=header(width,list.length,'People')+(list.map(p=>{let head='';if(sort==='project'&&p.main?.code!==prev){prev=p.main?.code;const n=list.filter(x=>x.main?.code===prev).length,pr=prev&&project(prev);head=prev?`<div class="team-group-head" data-c="${colorOf(prev)}">${esc(prev)} · ${esc(pr?.name||'')} <span>${n} ${n===1?'person':'people'}</span></div>`:`<div class="team-group-head none">No plan and no Zoho logs in the last 4 weeks <span>${n}</span></div>`;}return head+personRow(p,width);}).join('')||'<div class="team-empty">No people match these filters.</div>');}
  scroll.innerHTML=`<div class="team-grid" data-wd="${LABEL+width}">${body}</div>`;
  scroll.scrollLeft=left;scroll.scrollTop=top;applyLayout(scroll);
  // Fit all: group headers and extra lanes are taller than estimated, so squeeze again until nothing scrolls.
  if(fit&&pass<4&&scroll.scrollHeight>scroll.clientHeight+1){shrink+=Math.max(1,Math.ceil((scroll.scrollHeight-scroll.clientHeight)/Math.max(1,shown.length)));return render(pass+1);}
  $('#teamRange').textContent=`${dateLabel(dayString(from))} – ${dateLabel(dayString(to()),true)}`;
  root.querySelectorAll('[data-team-zoom]').forEach(b=>b.classList.toggle('selected',b.dataset.teamZoom===zoom));
  root.querySelectorAll('[data-team-rows]').forEach(b=>b.classList.toggle('selected',b.dataset.teamRows===group));
  root.querySelectorAll('[data-team-group]').forEach(b=>b.classList.toggle('selected',b.dataset.teamGroup===team));
  root.querySelectorAll('.team-people-only,.team-sort').forEach(el=>el.hidden=group!=='people');
  $('#teamAdd').hidden=!canEdit();$('#teamHolidays').hidden=!canEdit();root.classList.toggle('team-view-only',!canEdit());
  $('#teamOver').checked=onlyOver;$('#teamHidden').checked=showHidden;$('#teamSort').value=sort;{const h=$('#teamHold');h.setAttribute('aria-pressed',frozen?'true':'false');h.textContent=frozen?'🔒 Order held':'🔓 Hold order';h.classList.toggle('selected',!!frozen);}{const sel=$('#teamProject'),list=data.projects.filter(p=>p.works.length||data.assignments.some(a=>a.code===p.code)).sort(newestProjectFirst);if(pf&&!list.some(p=>p.code===pf))pf='';sel.innerHTML='<option value="">All projects</option>'+list.map(p=>`<option value="${esc(p.code)}">${esc(p.code+' · '+p.name)}</option>`).join('');sel.value=pf;}
 }
 function applyLayout(scope){
  for(const el of scope.querySelectorAll('[data-l],[data-wd],[data-t],[data-h],[data-c]')){const d=el.dataset;
   if(d.l!==undefined)el.style.left=d.l+'px';if(d.wd!==undefined)el.style.width=d.wd+'px';if(d.t!==undefined)el.style.top=d.t+'px';if(d.h!==undefined)el.style.height=d.h+'px';if(d.c)el.style.setProperty('--c',d.c);}
 }
 // Editor for planned work and time off. A new item can switch between both kinds.
 function projectOptions(selected){return data.projects.filter(p=>p.works.length).sort(newestProjectFirst).map(p=>`<option value="${esc(p.code)}"${p.code===selected?' selected':''}>${esc(p.code+' · '+p.name)}</option>`).join('');}
 function workOptions(code,selected){const p=project(code);if(!p)return '';const g=(k,label)=>{const w=p.works.filter(x=>x.group===k);return w.length?`<optgroup label="${label}">${w.map(x=>`<option value="${esc(x.key)}"${x.key===selected?' selected':''}>${esc(x.name)}</option>`).join('')}</optgroup>`:'';};return g('erection','Erection sections')+g('production','Production categories');}
 const formValues=()=>{const v=id=>pop.querySelector(id)?.value;return {person:v('#tpPerson'),code:v('#tpProject'),workKey:v('#tpWork'),start:v('#tpStart'),end:v('#tpEnd'),load:Number(v('#tpLoad')),kind:v('#tpKind'),note:v('#tpNote'),check:!!pop.querySelector('#tpCheck')?.checked};};
 function openEditor(item,anchor,{copy=false,switchable}={}){
  const isNew=item.id==null,off=item.kind==='off',people=data.people.filter(p=>!p.hidden||p.name===item.person),canSwitch=switchable??(isNew&&!copy);
  const loads=[100,75,50,25,12.5,10,6.25];if(!off&&!loads.includes(item.load))loads.push(item.load);
  pop.innerHTML=`<div class="tp-head"><strong>${copy?'Copy':isNew?'New':'Edit'} ${off?'time off':'assignment'}</strong><button type="button" class="tp-x" data-tp="cancel" aria-label="Close">×</button></div>
  ${canSwitch?`<div class="tp-kind" role="group"><button type="button" data-tp-kind="work" class="${off?'':'selected'}">Work</button><button type="button" data-tp-kind="off" class="${off?'selected':''}">Time off</button></div>`:''}
  ${copy?'<p class="tp-hint">Change the person or the dates, then Save. The original stays as it is.</p>':''}
  <label>Person<select id="tpPerson">${people.map(p=>`<option${p.name===item.person?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label>
  ${off?`<label>Type<select id="tpKind">${timeOffKinds.map(k=>`<option${k===(item.offKind||'Vacation')?' selected':''}>${k}</option>`).join('')}</select></label>`
  :`<label>Project<select id="tpProject">${projectOptions(item.code)}</select></label><label>Work<select id="tpWork"></select></label>`}
  <div class="tp-dates"><label>Start<input type="date" id="tpStart" value="${esc(item.start)}"></label><label>Finish<input type="date" id="tpEnd" value="${esc(item.end)}"></label></div>
  ${off?'':`<label>Load<select id="tpLoad">${loads.sort((x,y)=>y-x).map(l=>`<option value="${l}"${l===item.load?' selected':''}>${perDay({load:l})} · ${l}%${l<=BACKGROUND_LOAD?' · background (thin bar)':''}</option>`).join('')}</select></label>`}
  ${off?'':`<label class="tp-check tp-checkrow"><input type="checkbox" id="tpCheck"${item.check?' checked':''}> <b>Check</b> <small>marks the task as checked — the bar gets a lighter tone and a ✓</small></label>`}
  <label>Note<input type="text" id="tpNote" maxlength="500" value="${esc(item.note||'')}" placeholder="Optional"></label>
  <p class="tp-error" role="alert"></p>
  <div class="tp-actions">${isNew?'':'<button type="button" class="button tp-delete" data-tp="delete">Delete</button><button type="button" class="button" data-tp="copy" title="Make a copy for another person or other dates">Duplicate</button>'}<span></span><button type="button" class="button" data-tp="cancel">Cancel</button><button type="button" class="primary" data-tp="save">Save</button></div>`;
  if(!off){const fill=()=>{const code=pop.querySelector('#tpProject').value;pop.querySelector('#tpWork').innerHTML=workOptions(code,code===item.code?item.workKey:'');};fill();pop.querySelector('#tpProject').onchange=fill;}
  place(anchor);
  pop.querySelectorAll('[data-tp-kind]').forEach(b=>b.onclick=()=>{const v=formValues();openEditor({...item,person:v.person,start:v.start,end:v.end,kind:b.dataset.tpKind},anchor,{switchable:true});});
  pop.querySelectorAll('[data-tp]').forEach(b=>b.onclick=()=>{const act=b.dataset.tp,v=formValues();
   if(act==='cancel')return closePop();if(act==='delete')return remove(item);
   const next=off?{id:item.id,version:item.version,kind:'off',person:v.person,offKind:v.kind,start:v.start,end:v.end,note:v.note}:{id:item.id,version:item.version,kind:'work',person:v.person,code:v.code,workKey:v.workKey,start:v.start,end:v.end,load:v.load,check:v.check,note:v.note};
   if(act==='copy')return openEditor({...next,id:null,version:undefined},anchor,{copy:true});
   save(next,true);});
  pop.querySelector(isNew&&!off?'#tpProject':'#tpPerson')?.focus();
 }
 const endpoint=item=>item.kind==='off'?'/api/team/timeoff':'/api/team/assignment';
 const payload=item=>item.kind==='off'?{id:item.id??undefined,version:item.version,person:item.person,kind:item.offKind,start:item.start,end:item.end,note:item.note||''}:{id:item.id??undefined,version:item.version,person:item.person,code:item.code,workKey:item.workKey,start:item.start,end:item.end,load:item.load,check:!!item.check,note:item.note||''};
 const asItem=(kind,x)=>kind==='off'?{...x,kind:'off',offKind:x.kind}:{...x,kind:'work'};
 // What happens to the Chat message about the change (sent a minute later, so drags in a row make one message).
 const notifyNote=(n,person)=>!n||n.self?'':n.missing?` · no message: nobody in Users & access is named ${person}`:` · ${n.name} gets a Chat message in a minute`;
 async function save(item,fromPopup=false){
  if(saving)return;saving=true;
  try{const saved=await api(endpoint(item),payload(item)),list=item.kind==='off'?data.timeOff:data.assignments,i=list.findIndex(x=>x.id===saved.id);if(i>=0)list[i]=saved;else list.push(saved);
   if(fromPopup)closePop();render();toast(item.kind==='off'?`Saved · ${saved.person} · ${saved.kind} ${dateLabel(saved.start)} → ${dateLabel(saved.end,true)}`:`Saved · ${saved.person} · ${saved.code} ${workName(saved.code,saved.workKey)}${notifyNote(saved.notify,saved.person)}`);}
  catch(error){if(fromPopup&&!pop.hidden)pop.querySelector('.tp-error').textContent=error.message;else{toast(error.message);await refresh();}}
  finally{saving=false;}
 }
 async function remove(item){
  const what=item.kind==='off'?`${item.person} · ${item.offKind}`:`${item.person} · ${item.code} ${workName(item.code,item.workKey)}`;
  if(!confirm(`Delete this ${item.kind==='off'?'time off':'assignment'}?\n${what}`))return;
  try{const r=await api(endpoint(item),{delete:true,id:item.id,version:item.version});if(item.kind==='off')data.timeOff=data.timeOff.filter(x=>x.id!==item.id);else data.assignments=data.assignments.filter(x=>x.id!==item.id);closePop();render();toast('Deleted'+(item.kind==='off'?'':notifyNote(r?.notify,item.person)));}catch(error){pop.querySelector('.tp-error').textContent=error.message;}
 }
 const findItem=key=>{const [kind,id]=key.split(':');const x=(kind==='off'?data.timeOff:data.assignments).find(v=>String(v.id)===id);return x?asItem(kind,x):null;};
 function openPersonMenu(name,anchor){
  const p=data.people.find(x=>x.name===name);if(!p)return;const offs=personOff(name).filter(o=>dayNumber(o.end)>=today()-30);
  pop.innerHTML=`<div class="tp-head"><strong>${esc(name)}</strong><button type="button" class="tp-x" data-tp="cancel" aria-label="Close">×</button></div>
  <label>Team<select id="tpTeam"><option value="">Automatic${p.autoTeam?' · '+esc(p.autoTeam):''}</option>${teamNames.map(t=>`<option${p.teamSource==='manual'&&p.team===t?' selected':''}>${t}</option>`).join('')}</select></label>
  <label>Birthday <small>(day and month)</small><input id="tpBirthday" inputmode="numeric" maxlength="5" placeholder="DD.MM" value="${p.birthday?esc(p.birthday.slice(3)+'.'+p.birthday.slice(0,2)):''}" aria-label="Birthday of ${esc(name)}, day and month"></label>
  ${isAdmin()?`<label>With CEG since <small>(the anniversary shows in Month)</small><input type="date" id="tpStart" value="${esc(p.startDate)}" aria-label="${esc(name)} with CEG since"></label>`:p.startDate?`<p class="tp-hint">🎉 With CEG since ${esc(p.startDate.split('-').reverse().join('.'))}</p>`:''}
  <label class="tp-check"><input type="checkbox" id="tpHide"${p.hidden?' checked':''}> Hide from the Team tab (left the company, not a modeler…)</label>
  <div class="tp-sub">Time off${offs.length?'':' <span>— none planned</span>'}</div>${offs.map(o=>`<button type="button" class="tp-offrow" data-tp-off="${o.id}"><b>${esc(o.kind)}</b> ${esc(dateLabel(o.start))} → ${esc(dateLabel(o.end,true))}</button>`).join('')}
  <button type="button" class="button tp-addoff" data-tp="addoff">＋ Add time off</button>
  <p class="tp-hint">Automatic team = the team of the projects this person logged most hours on in the last 120 days.</p><p class="tp-error" role="alert"></p>
  <div class="tp-actions"><span></span><button type="button" class="button" data-tp="cancel">Cancel</button><button type="button" class="primary" data-tp="save">Save</button></div>`;
  place(anchor);
  pop.querySelectorAll('[data-tp-off]').forEach(b=>b.onclick=()=>{const it=findItem('off:'+b.dataset.tpOff);if(it)openEditor(it,anchor);});
  pop.querySelectorAll('[data-tp]').forEach(b=>b.onclick=async()=>{const act=b.dataset.tp;if(act==='cancel')return closePop();
   if(act==='addoff'){const t=today();return openEditor({kind:'off',person:name,offKind:'Vacation',start:dayString(t+7),end:dayString(t+11),note:''},anchor);}
   try{const team=pop.querySelector('#tpTeam').value,hidden=pop.querySelector('#tpHide').checked,birthday=pop.querySelector('#tpBirthday').value.trim();const r=await api('/api/team/person',{name,team,hidden,birthday});Object.assign(p,{team:team||p.autoTeam,teamSource:team?'manual':'auto',hidden,birthday:r.birthday});const start=pop.querySelector('#tpStart');if(start&&start.value!==(p.startDate||''))p.startDate=(await api('/api/team/start',{name,startDate:start.value})).startDate;closePop();render();}catch(error){pop.querySelector('.tp-error').textContent=error.message;}});
 }
 // Company holidays: free list plus the official Ukrainian dates to pick from.
 function openHolidays(anchor,year=new Date().getUTCFullYear()+(new Date().getUTCMonth()>=10?1:0)){
  const have=new Set(data.holidays.map(h=>h.day)),list=data.holidays.filter(h=>h.day>=dayString(today()-60)),official=ukrainianHolidays(year);
  pop.classList.add('wide');
  pop.innerHTML=`<div class="tp-head"><strong>Company holidays</strong><button type="button" class="tp-x" data-hd="close" aria-label="Close">×</button></div>
  <p class="tp-hint">Days off for everyone. They are not counted as working days in the load, and planned work skips them.</p>
  <div class="hd-list">${list.length?list.map(h=>`<div class="hd-row"><span>${esc(dateLabel(h.day,true))}</span><b>${esc(h.name)}</b><button type="button" class="tp-x" data-hd-del="${h.day}" aria-label="Remove ${esc(h.name)}">×</button></div>`).join(''):'<div class="hd-empty">No holidays yet.</div>'}</div>
  <div class="hd-add"><input type="date" id="hdDay"><input type="text" id="hdName" maxlength="100" placeholder="Name, for example Christmas"><button type="button" class="button" data-hd="add">Add</button></div>
  <div class="tp-sub">Ukrainian public holidays <select id="hdYear">${[year-1,year,year+1].map(y=>`<option${y===year?' selected':''}>${y}</option>`).join('')}</select></div>
  <p class="tp-hint">Under martial law these are working days in Ukraine — tick only the days your company actually takes off.</p>
  <div class="hd-official">${official.map(h=>`<label class="tp-check"><input type="checkbox" value="${h.day}" data-name="${esc(h.name)}"${have.has(h.day)?' checked disabled':''}> <span>${esc(dateLabel(h.day))} · ${esc(h.name)}${isWeekend(dayNumber(h.day))?' <i>(weekend)</i>':''}${have.has(h.day)?' <i>added</i>':''}</span></label>`).join('')}</div>
  <p class="tp-error" role="alert"></p>
  <div class="tp-actions"><span></span><button type="button" class="button" data-hd="close">Close</button><button type="button" class="primary" data-hd="official">Add ticked</button></div>`;
  place(anchor);
  const err=m=>pop.querySelector('.tp-error').textContent=m;
  const reload=async()=>{data.holidays=(await api('/api/team')).holidays;render();openHolidays(anchor,Number(pop.querySelector('#hdYear')?.value)||year);};
  pop.querySelector('#hdYear').onchange=e=>openHolidays(anchor,Number(e.target.value));
  pop.querySelectorAll('[data-hd-del]').forEach(b=>b.onclick=async()=>{try{await api('/api/team/holiday',{delete:true,day:b.dataset.hdDel});await reload();}catch(e){err(e.message);}});
  pop.querySelectorAll('[data-hd]').forEach(b=>b.onclick=async()=>{const act=b.dataset.hd;if(act==='close')return closePop();
   try{if(act==='add')await api('/api/team/holiday',{day:pop.querySelector('#hdDay').value,name:pop.querySelector('#hdName').value});
    else{const add=[...pop.querySelectorAll('.hd-official input:checked:not(:disabled)')].map(i=>({day:i.value,name:i.dataset.name}));if(!add.length)return err('Tick at least one holiday.');await api('/api/team/holiday',{add});}
    await reload();toast('Holidays saved');}catch(e){err(e.message);}});
 }
 // Drag: move in time; in "By people" drop on another person to reassign; hold Ctrl (or Alt) to copy instead of moving.
 root.addEventListener('pointerdown',e=>{
  const el=e.target.closest('.team-bar');if(!el||e.button!==0||saving||!canEdit())return;const item=findItem(el.dataset.item);if(!item)return;
  e.preventDefault();drag={item,el,edge:e.target.closest('[data-edge]')?.dataset.edge||null,x:e.clientX,y:e.clientY,days:0,dy:0,left:parseFloat(el.style.left),width:parseFloat(el.style.width),copy:e.ctrlKey||e.altKey||e.metaKey,target:null};el.setPointerCapture(e.pointerId);el.classList.add('dragging');
 });
 root.addEventListener('pointermove',e=>{if(!drag)return;const {el,edge,left,width,item}=drag,span=dayNumber(item.end)-dayNumber(item.start),days=Math.round((e.clientX-drag.x)/px);
  drag.copy=drag.copy||e.ctrlKey||e.altKey||e.metaKey;el.classList.toggle('copying',drag.copy);
  if(days!==drag.days){drag.days=days;if(!edge)el.style.left=left+days*px+'px';else if(edge==='start'){const d=Math.min(days,span);el.style.left=left+d*px+'px';el.style.width=width-d*px+'px';}else{const d=Math.max(days,-span);el.style.width=width+d*px+'px';}}
  if(!edge&&group==='people'){drag.dy=e.clientY-drag.y;el.style.transform=`translateY(${drag.dy}px)`;
   const lane=document.elementsFromPoint(e.clientX,e.clientY).find(x=>x.matches?.('.team-lanes')&&!el.contains(x)),row=lane?.closest('[data-person]');const target=row&&row.dataset.person!==item.person?row.dataset.person:null;
   if(target!==drag.target){root.querySelectorAll('.drop-target').forEach(x=>x.classList.remove('drop-target'));drag.target=target;if(target)row.classList.add('drop-target');}}
 });
 const endDrag=e=>{if(!drag)return;const {item,el,edge,days,target,copy}=drag;drag=null;el.classList.remove('dragging','copying');el.style.transform='';root.querySelectorAll('.drop-target').forEach(x=>x.classList.remove('drop-target'));
  if(!days&&!target){if(e.type==='pointerup')openEditor(item,el);return;}
  const span=dayNumber(item.end)-dayNumber(item.start),s=dayNumber(item.start),en=dayNumber(item.end);
  const next=!edge?{start:dayString(s+days),end:dayString(en+days)}:edge==='start'?{start:dayString(s+Math.min(days,span)),end:item.end}:{start:item.start,end:dayString(en+Math.max(days,-span))};
  const moved={...item,...next,...(target?{person:target}:{})};
  save(copy?{...moved,id:null,version:undefined}:moved);
  if(copy)toast('Copied');};
 root.addEventListener('pointerup',endDrag);root.addEventListener('pointercancel',endDrag);
 root.addEventListener('keydown',e=>{const el=e.target.closest?.('.team-bar');if(el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();if(viewOnly())return;const it=findItem(el.dataset.item);if(it)openEditor(it,el);}});
 // Ctrl+C on a bar (hover it), then click a free day to paste a copy there; works for the same person or another one. Esc stops.
 let clip=null,hoverBar=null;
 root.addEventListener('pointerover',e=>{hoverBar=e.target.closest?.('.team-bar')||null;});
 document.addEventListener('keydown',e=>{if(!root.offsetParent)return;const typing=/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'');
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'&&!typing){const el=hoverBar||document.activeElement?.closest?.('.team-bar'),it=el&&findItem(el.dataset.item);if(it){clip={...it};e.preventDefault();toast('Copied · click a free day to paste (as many times as you need), Esc to stop');}}
  else if(e.key==='Escape'&&clip){clip=null;toast('Paste mode off');}});
 // Click on free space: new assignment from that day, two weeks long (person or project taken from the row).
 root.addEventListener('click',e=>{
  const menu=e.target.closest('[data-person-menu]');if(menu){if(viewOnly())return;openPersonMenu(menu.dataset.personMenu,menu);return;}
  const lanesEl=e.target.closest('.team-lanes');if(!lanesEl||e.target.closest('.team-bar')||drag)return;if(viewOnly())return;
  const row=lanesEl.closest('.team-row'),day=from+Math.floor((e.clientX-lanesEl.getBoundingClientRect().left)/px),anchor={getBoundingClientRect:()=>({left:e.clientX-40,bottom:e.clientY+8})};
  if(clip){const span=dayNumber(clip.end)-dayNumber(clip.start);save({...clip,id:null,version:undefined,person:row.dataset.person||clip.person,start:dayString(day),end:dayString(day+span)});return;}
  if(row.dataset.project){const code=row.dataset.project,last=data.assignments.filter(a=>a.code===code).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
   return openEditor({kind:'work',person:last?.person||visiblePeople()[0]?.name,code,workKey:last?.workKey||'',start:dayString(day),end:dayString(day),load:100,note:''},anchor);}
  const name=row.dataset.person,last=data.assignments.filter(a=>a.person===name).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
  openEditor({kind:'work',person:name,code:last?.code||'',workKey:last?.workKey||'',start:dayString(day),end:dayString(day),load:100,note:''},anchor);
 });
 // Birthdays (day and month) and, for the administrator, start dates with CEG of everyone shown, in one list; each is
 // saved when its field is left.
 function openBirthdays(anchor){
  const list=data.people.filter(p=>(showHidden||!p.hidden)&&(!team||p.team===team));pop.classList.add('wide');
  pop.innerHTML=`<div class="tp-head"><strong>🎂${isAdmin()?'🎉 Birthdays and start dates':' Birthdays of the team'}</strong><button type="button" class="tp-x" data-bd="close" aria-label="Close">×</button></div>
  <p class="tp-hint">Birthday: day and month only (DD.MM), no year.${isAdmin()?' With CEG since: the full date; the anniversary shows in Month.':''} Saved when you leave the field.</p><div class="bd-list${isAdmin()?' dates':''}">${list.map(p=>`<div class="bd-row"><span>${esc(p.name)}</span><input data-bd-name="${esc(p.name)}" inputmode="numeric" maxlength="5" placeholder="DD.MM" value="${p.birthday?esc(p.birthday.slice(3)+'.'+p.birthday.slice(0,2)):''}" aria-label="Birthday of ${esc(p.name)}">${isAdmin()?`<input type="date" data-sd-name="${esc(p.name)}" value="${esc(p.startDate)}" aria-label="${esc(p.name)} with CEG since">`:''}</div>`).join('')}</div><p class="tp-error" role="alert"></p>`;
  place(anchor);pop.querySelector('[data-bd=close]').onclick=()=>{closePop();render();};
  // Leaving the field by closing the list: the calendar is drawn again when the date is saved, an error is a message.
  const box=pop.querySelector('.bd-list'),listOpen=()=>box.isConnected&&box.offsetParent!==null,say=m=>{const el=listOpen()&&pop.querySelector('.tp-error');if(el)el.textContent=m;else if(m)toast(m);};
  pop.querySelectorAll('[data-sd-name]').forEach(inp=>inp.onblur=async()=>{const p=data.people.find(x=>x.name===inp.dataset.sdName);if(!p||inp.validity.badInput||inp.value===(p.startDate||''))return;
   try{p.startDate=(await api('/api/team/start',{name:p.name,startDate:inp.value})).startDate;inp.classList.add('saved');say('');}catch(err){say(p.name+': '+err.message);}
   if(!listOpen())render();});
  pop.querySelectorAll('[data-bd-name]').forEach(inp=>inp.onchange=async()=>{const p=data.people.find(x=>x.name===inp.dataset.bdName);if(!p)return;
   try{const r=await api('/api/team/person',{name:p.name,team:p.teamSource==='manual'?p.team:'',hidden:p.hidden,birthday:inp.value.trim()});p.birthday=r.birthday;inp.value=r.birthday?r.birthday.slice(3)+'.'+r.birthday.slice(0,2):'';inp.classList.add('saved');pop.querySelector('.tp-error').textContent='';}
   catch(err){pop.querySelector('.tp-error').textContent=p.name+': '+err.message;}});
 }
 // Month calendar: a 🎂 opens the person (birthday), a time-off chip its editor, an empty spot of a day new time off.
 root.addEventListener('click',e=>{if(group!=='month')return;
  if(e.target.closest('[data-tm-mine]')){onMine();return;}
  if(e.target.closest('[data-tm-bdays]')){if(viewOnly())return;openBirthdays(e.target.closest('[data-tm-bdays]'));return;}
  const who=e.target.closest('[data-tm-person]');if(who){if(viewOnly())return;openPersonMenu(who.dataset.tmPerson,who);return;}
  const off=e.target.closest('[data-tm-off]');if(off){if(viewOnly())return;const it=findItem('off:'+off.dataset.tmOff);if(it)openEditor(it,off);return;}
  const day=e.target.closest('[data-tm-day]');if(!day||e.target.closest('.tm-more'))return;if(viewOnly())return;
  const first=data.people.find(p=>!p.hidden&&(!team||p.team===team));if(!first)return toast('No people to plan.');
  openEditor({kind:'off',person:first.name,offKind:'Vacation',start:day.dataset.tmDay,end:day.dataset.tmDay,note:''},day);});
 $('#teamAdd').onclick=e=>{if(viewOnly())return;const first=visiblePeople()[0];if(!first)return toast('No people to plan.');const t=today();openEditor({kind:'work',person:first.name,code:'',workKey:'',start:dayString(t),end:dayString(t),load:100,note:''},e.currentTarget);};
 $('#teamHolidays').onclick=e=>{if(viewOnly())return;openHolidays(e.currentTarget);};
 $('#teamFit').onclick=()=>{fit=!fit;render();};
 root.querySelectorAll('[data-team-zoom]').forEach(b=>b.onclick=()=>{zoom=b.dataset.teamZoom;try{localStorage.setItem('ceg-team-zoom',zoom);}catch{}resetFrom();render();});
 root.querySelectorAll('[data-team-rows]').forEach(b=>b.onclick=()=>{group=b.dataset.teamRows;try{localStorage.setItem('ceg-team-group',group);}catch{}render();});
 root.querySelectorAll('[data-team-nav]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.teamNav);if(group==='month'){if(!n)mon=monthNow();else{const t=mon.y*12+mon.m+n;mon={y:Math.floor(t/12),m:t%12};}render();return;}if(!n)resetFrom();else from+=n*(zoom==='day'?7:zoom==='week'?7:zoom==='month'?28:91);render();});
 root.querySelectorAll('[data-team-group]').forEach(b=>b.onclick=()=>{team=b.dataset.teamGroup;try{localStorage.setItem('ceg-team-team',team);}catch{}render();});
 $('#teamHold').onclick=()=>{if(frozen)frozen=null;else{const cur=visiblePeople();frozen={order:cur.map(p=>p.name),main:new Map(cur.map(p=>[p.name,p.main]))};}render();};
 $('#teamProject').onchange=e=>{pf=e.target.value;try{localStorage.setItem('ceg-team-project',pf);}catch{}render();};
 $('#teamSort').onchange=e=>{frozen=null;sort=e.target.value;try{localStorage.setItem('ceg-team-sort',sort);}catch{}render();};
 $('#teamOver').onchange=e=>{onlyOver=e.target.checked;render();};$('#teamHidden').onchange=e=>{showHidden=e.target.checked;render();};
 addEventListener('resize',()=>{if(!root.hidden&&data)render();});
 async function refresh(){
  try{data=await api('/api/team');const codes=data.projects.map(p=>p.code).sort();colors=new Map(codes.map((c,i)=>[c,palette[i%palette.length]]));if(from==null)resetFrom();render();}
  catch(error){$('#teamScroll').innerHTML=`<div class="team-loading">Could not load the team: ${esc(error.message)}</div>`;}
 }
 let last=0;
 // Background reloads (every 15 s from app.js) refresh at most once a minute; opening the tab always refreshes.
 // Opened from a chat: the Team calendar filtered to one project.
 return {reload(){last=0;refresh();},showProject(code){pf=String(code||'');try{localStorage.setItem('ceg-team-project',pf);}catch{}if(data)render();},show(force=false){if(drag||!pop.hidden||saving||(!force&&Date.now()-last<60000))return;last=Date.now();refresh();},isInteracting:()=>!!drag||!pop.hidden||saving};
}
