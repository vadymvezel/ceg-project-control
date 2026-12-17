// Timesheet tab (trial): My week — rows of project › category · work › marks with hours typed straight into the day
// cells — and, for the administrator, Team: everyone's week, a person unfolds to their work. Rules and the export order
// are in timesheet.js; the server is timesheet.mjs.
import {createTimesheetSummary} from './timesheet-summary.js';
import {filterProjects} from './project-data.js';
import {workName,categoryName,worksFor,dayClosed,monthWeeks,monthOf,addMonths,WORKS,STAGES,noMarks,SOURCES,SHEET_CATEGORIES,DAYS,needsSource,parseHours,formatHours,total,isSpecial,specialOrder,FIXED_LABEL,addDays,weekStart,personCode} from './timesheet.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// The work as a coloured tag, apart from the name of the construction.
const WORK_LABEL={'CREATE/ SETTINGS REVIT FILES':'Create / settings'};
const workTag=w=>`<span class="ts-tag ts-w-${String(w).toLowerCase().replace(/[^a-z]+/g,'-').replace(/-+$/,'')}">${esc(WORK_LABEL[w]||workName(w))}</span>`;
const clock=ms=>{const t=Math.max(0,Math.floor(ms/1000));return `${Math.floor(t/3600)}:${String(Math.floor(t/60)%60).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;};
const MONTH_NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dayLabel=d=>{const x=new Date(d+'T12:00:00');return `${x.getDate()} ${MONTHS[x.getMonth()]}`;};
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
// Marks that pass the picker's filter and search: a number, several, or a range (5570-5575) of the mark's last number.
const FILTERS=[['mine','Mine',m=>m.mine],['todo','Not finished',m=>!/In USA|Sent to Tindall|Submitted|Ready/i.test(m.status)],['nopdf','No PDF yet',m=>!m.status],['all','All',()=>true]];
function markMatch(query){const q=String(query||'').trim(),range=q.match(/^(\d+)\s*-\s*(\d+)$/),num=m=>Number((m.match(/(\d+)(?!.*\d)/)||[])[1]);
 return m=>!q||(range?num(m.mark)>=+range[1]&&num(m.mark)<=+range[2]:q.split(/[\s,]+/).some(t=>t&&m.mark.toLowerCase().includes(t.toLowerCase())));}
// The categories of the picker: those of the Production Excel (with marks), then the fixed ones without marks
// (Erection task lists, Plates) that are not there already.
export const withSheetCategories=cats=>[...(cats||[]),...SHEET_CATEGORIES.filter(n=>!(cats||[]).some(c=>c.name===n)).map(name=>({name,marks:null}))];
export function shownMarks(marks,filter,query){const fn=(FILTERS.find(f=>f[0]===filter)||FILTERS[3])[2],match=markMatch(query);return (marks||[]).filter(m=>fn(m)&&match(m));}

export function createTimesheetPanel({root,api,toast,projects=()=>[]}){
// Categories folded by a click on their line (kept in this browser).
 let collapsed=new Set((()=>{try{return JSON.parse(localStorage.getItem('ts.collapsed')||'[]');}catch{return [];}})());
 let summary=null,remind=null,period_=null,me='',settings=null,groupMonth=false,editWork=null,editGroups=new Map(),week=weekStart(),period='week',month=monthOf(weekStart()),monthData=null,timer=null,ticker=null,view='mine',rows=[],admin=false,myProjects=[],allProjects=false,picker=null,team=null,open=new Set(),busy=false;
 // Categories whose marks without hours are shown (a long list of empty marks is folded to one line).
 const unfolded=new Set();const FOLD=5;
 const projectName=code=>projects().find(p=>String(p.code)===String(code))?.name||'';
 const marksCache=new Map();
 const loadMarks=code=>{if(!marksCache.has(code))marksCache.set(code,api('/api/timesheet/marks?code='+encodeURIComponent(code)).catch(e=>{marksCache.delete(code);throw e;}));return marksCache.get(code);};

 async function load(){busy=true;try{
  const d=await api('/api/timesheet?week='+week);rows=d.rows;admin=d.admin;period_=d.period||null;me=d.person;myProjects=d.myProjects||[];timer=d.timer||null;showTimer();if(!admin&&view==='team')view='mine';
  if(!admin&&view==='projects')view='mine';
  if(view==='projects'){}
  else if(period==='month')monthData=await api(`/api/timesheet/${view==='team'?'team-month':'month'}?month=${month}`);
  else if(view==='team')team=await api('/api/timesheet/team?week='+week);
 }catch(e){toast(e.message);}finally{busy=false;}render();}

 // Mine, Team and Projects (the summary sheet of each project), for the administrator.
 const viewSwitch=()=>admin?`<div class="ts-views">${[['mine','Mine'],['team','Team'],['projects','Projects']].map(([k,l])=>`<button type="button" class="button${view===k?' selected':''}" data-ts-view="${k}">${l}</button>`).join('')}</div>`:'';
 function head(){
  const end=addDays(week,6),thisMonth=monthOf(weekStart());
  const nav=period==='week'
   ?`<button type="button" class="button" data-ts-week="-7" aria-label="Previous week">‹</button><button type="button" class="button${week===weekStart()?' selected':''}" data-ts-week="0">This week</button><button type="button" class="button" data-ts-week="7" aria-label="Next week">›</button><b>${dayLabel(week)} – ${dayLabel(end)} ${end.slice(0,4)}</b>`
   :`<button type="button" class="button" data-ts-month="-1" aria-label="Previous month">‹</button><button type="button" class="button${month===thisMonth?' selected':''}" data-ts-month="0">This month</button><button type="button" class="button" data-ts-month="1" aria-label="Next month">›</button><b>${MONTH_NAMES[Number(month.slice(5,7))-1]} ${month.slice(0,4)}</b>`;
  const reminder=remind&&period==='week'?`<div class="ts-remind">⏰ ${esc(remind.day)}: ${formatHours(remind.minutes)||'0'} of 7:00 logged. <button type="button" class="ts-plus" data-ts-goto="${esc(remind.week)}">Open that week</button></div>`:'';
  if(view==='projects')return `<div class="ts-head"><div class="ts-week">${filtersHtml()}</div><div class="ts-tools">${viewSwitch()}</div></div>`;
  return reminder+`<div class="ts-head"><div class="ts-week"><div class="ts-views"><button type="button" class="button${period==='week'?' selected':''}" data-ts-period="week">Week</button><button type="button" class="button${period==='month'?' selected':''}" data-ts-period="month">Month</button></div>${nav}</div>`
  +`<div class="ts-tools">${timer?timerChip():''}${viewSwitch()}`
  +(view==='mine'&&period==='week'?`<button type="button" class="button" data-ts-copy>Copy last week</button><button type="button" class="primary" data-ts-add aria-expanded="${picker?'true':'false'}">${picker?'× Close':'＋ Add work'}</button>`:'')
  +(admin?`<button type="button" class="button${settings?' selected':''}" data-ts-settings title="Time log period">⚙ Settings</button>`:'')
  +(period==='month'?`<button type="button" class="button${groupMonth?' selected':''}" data-ts-group title="One line per category and work instead of every mark">Group</button>`:'')
  +`<a class="button" href="/api/timesheet/export?${period==='month'?'month='+month:'week='+week}${view==='team'?'&all=1':''}" download>Export Excel</a></div></div>`;
 }
 // Change the work of a category's rows (all its marks): works with marks for marks, Coordination for a whole category.
 function workEditor(c){const marked=c.rows.some(r=>r.mark),works=worksFor(stageOf(c.category)).filter(w=>noMarks(w)!==marked||w===c.work);
  return `<tr class="ts-editwork"><td colspan="10"><div class="ts-editwork-box"><span>Work of ${c.rows.length>1?`these ${c.rows.length} marks`:'this row'}:</span>`
   +works.map(w=>`<button type="button" class="button${w===c.work?' selected':''}" data-ts-ew-work="${esc(w)}">${esc(WORK_LABEL[w]||w)}</button>`).join('')
   +`<span class="ts-ew-source" hidden>came through <select data-ts-ew-source><option value="">—</option>${SOURCES.map(x=>`<option>${esc(x)}</option>`).join('')}</select><input data-ts-ew-reason placeholder="Reason (optional)" maxlength="200"></span>`
   +`<button type="button" class="primary" data-ts-ew-save>Save</button><button type="button" class="button" data-ts-ew-cancel>Cancel</button><small class="muted">Hours stay; a row that already has this work takes them.</small></div></td></tr>`;}
 // Settings (administrator): the time log period, like Zoho's "Log past time".
 function settingsHtml(){const p=settings.period,custom=p.days!=null,names=new Map(settings.people.map(x=>[x.id,x.name]));
  const left=settings.people.filter(x=>!p.exclude.includes(x.id));
  return `<div class="ts-settings"><b>Time log period</b>`
   +`<label class="ts-set-row"><span>Log past time</span><select data-ts-set-mode><option value="none"${custom?'':' selected'}>No limit</option><option value="custom"${custom?' selected':''}>Customize</option></select>`
   +(custom?`<label class="ts-check"><input type="checkbox" data-ts-set-edit${p.applyOnEdit?' checked':''}> Apply this restriction when changing hours already logged</label>`:'')+`</label>`
   +(custom?`<label class="ts-set-row"><span>→ Allow time logs for</span><input type="number" min="0" max="365" data-ts-set-days value="${p.days}"> day(s) before the current day</label>`
   +`<div class="ts-set-row"><span>→ Exclude users</span><div class="ts-chips">${p.exclude.map(id=>`<span class="ts-chip">${esc(names.get(id)||id)}<button type="button" data-ts-set-unexclude="${esc(id)}" aria-label="Remove ${esc(names.get(id)||id)}">×</button></span>`).join('')}`
   +`<select data-ts-set-exclude><option value="">＋ Add a person…</option>${left.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></div></div>`:'')
   +`<b>Same person in the Team calendar</b><label class="ts-set-row"><span>CEG One = Team</span><input data-ts-set-aliases value="${esc(Object.entries(settings.aliases||{}).map(([k,v])=>k+' = '+v).join(', '))}" placeholder="OTM = OVP"></label><small class="muted">Vacation, Sick and Time off go to the Team calendar of the person with the same name or code. Write a pair here when the codes differ.</small>`
   +`<div class="ts-set-actions"><button type="button" class="primary" data-ts-set-save>Save</button><button type="button" class="button" data-ts-set-close>Close</button><small class="muted">Today and future days are always open; older days become read only.</small></div></div>`;}
 // The running timer: a chip in the head with the time so far and Stop; the left bar's Timesheet button shows it too.
 // In a chip the stage word is left out, so the category, work and mark are seen; the full label is the hint.
 const shortTimer=l=>esc(String(l).replace(/^(\d{5}) (?:PRODUCTION|ERECTION)-/,'$1 '));
 const timerOf=id=>timer&&[timer,...(timer.others||[])].find(t=>t.rowId===id);
 // The current timer, then the paused ones behind it.
 const timerChip=()=>`<span class="ts-timer${timer.paused?' paused':''}"><span class="ts-dot" aria-hidden="true"></span><b data-ts-elapsed>${clock(timerMs())}</b><span class="ts-timer-label" title="${esc(timer.label)}">${timer.paused?'Paused · ':''}${shortTimer(timer.label)}</span>${pauseButton('button')}<button type="button" class="button" data-ts-timer-stop="${timer.rowId}">■ Stop</button></span>${(timer.others||[]).map(t=>`<span class="ts-timer ts-aside paused"><b>${clock(t.bankedMs)}</b><span class="ts-timer-label" title="Paused · ${esc(t.label)}">${shortTimer(t.label)}</span><button type="button" class="button" data-ts-timer-resume="${t.rowId}" title="Go on with ${esc(t.label)}${timer.paused?'':'; the running timer is paused'}" aria-label="Go on with ${esc(t.label)}">▶</button><button type="button" class="button" data-ts-timer-stop="${t.rowId}" title="Stop: the time goes into the day it was started" aria-label="Stop the timer on ${esc(t.label)}">■</button></span>`).join('')}`;
 // The time so far: what ran before a pause, plus the current run unless paused (the server's figure at load, then the clock).
 const timerMs=()=>timer?(timer.paused?timer.bankedMs:timer.bankedMs+Math.max(0,Date.now()-new Date(timer.runAt).getTime())):0;
 const pauseButton=cls=>timer.paused?`<button type="button" class="${cls}" data-ts-timer-resume="${timer.rowId}" title="Go on with the timer">▶ Go on</button>`:`<button type="button" class="${cls}" data-ts-timer-pause title="Pause the timer: the paused time is not counted">⏸ Pause</button>`;
 function showTimer(){const nav=document.querySelector('.nav[data-page="timesheet"]');nav?.classList.toggle('timer-on',!!timer);nav?.classList.toggle('timer-paused',!!timer?.paused);if(nav)nav.title=timer?`Timer ${timer.paused?'paused':'running'}: ${timer.label}${timer.others?.length?` · ${timer.others.length} more paused`:''}`:'Timesheet: your hours of the week';
  clearInterval(ticker);if(timer&&!timer.paused){const day=new Date().getDate();ticker=setInterval(()=>{if(new Date().getDate()!==day&&new Date().getSeconds()>=30){clearInterval(ticker);if(root.hidden)api('/api/timesheet/timer').then(d=>{timer=d.timer;showTimer();},()=>{});else load();return;}const t=clock(timerMs());document.querySelectorAll('[data-ts-elapsed]').forEach(e=>e.textContent=t);},1000);}}
 const timerButton=r=>r.week!==weekStart()?'':timer?.rowId===r.id?`${pauseButton('ts-run')}<button type="button" class="ts-run on${timer.paused?' paused':''}" data-ts-timer-stop="${r.id}" title="Stop the timer: the time goes into the day it was started">■ <span data-ts-elapsed>${clock(timerMs())}</span></button>`:timerOf(r.id)?`<button type="button" class="ts-run" data-ts-timer-resume="${r.id}" title="Go on with this timer${timer.paused?'':'; the running one is paused'}">▶ Go on</button><button type="button" class="ts-run on paused" data-ts-timer-stop="${r.id}" title="Stop the timer: the time goes into the day it was started">■ ${clock(timerOf(r.id).bankedMs)}</button>`:`<button type="button" class="ts-run" data-ts-timer-start="${r.id}" title="Start a timer on this row; a running one is paused (the timer goes on with the tab closed)">▶</button>`;
 // Saturday and Sunday (columns 5 and 6) have a background of their own in the week and the team.
 const we=i=>i>=5?' ts-we':'';
 const dayHead=()=>DAYS.map((d,i)=>`<th class="ts-day${today()===addDays(week,i)?' today':''}${we(i)}">${d}<small>${dayLabel(addDays(week,i))}</small></th>`).join('');

 // My week: project › category · work › marks; Vacation and Others at the bottom.
 // Timesheet › Projects: the filters of Project overview (search, team, status, sort), kept in this browser.
 const STATUS_PICKS=[['On track','On track'],['At risk','At risk'],['On hold','HOLD (CEG)'],['HOLD (Sub)','HOLD (Sub)'],['HOLD (A/E)','HOLD (A/E)'],['Blocked','Blocked'],['Complete','Completed']];
 let pf={q:'',team:'',statuses:[],sort:'code'};try{pf={...pf,...JSON.parse(localStorage.getItem('ts.projects.filter')||'{}')};}catch{}
 const savePf=()=>{try{localStorage.setItem('ts.projects.filter',JSON.stringify(pf));}catch{}};
 const filteredProjects=()=>{const list=filterProjects(projects(),{query:pf.q,team:pf.team,statuses:pf.statuses}).map(p=>({code:String(p.code),name:p.name}));
  return list.sort(pf.sort==='name'?(a,b)=>String(a.name).localeCompare(String(b.name)):pf.sort==='newest'?(a,b)=>b.code.localeCompare(a.code):(a,b)=>a.code.localeCompare(b.code));};
 const filtersHtml=()=>`<div class="ts-pfilters"><label class="search"><span>⌕</span><input data-ts-pf-q value="${esc(pf.q)}" placeholder="Search project number, name or client…" aria-label="Search projects"></label>`
  +`<div class="ts-views">${[['','All teams'],['Revit','Revit'],['Tekla','Tekla']].map(([k,l])=>`<button type="button" class="button${pf.team===k?' selected':''}" data-ts-pf-team="${k}">${l}</button>`).join('')}</div>`
  +`<div class="ts-pf-status">${STATUS_PICKS.map(([k,l])=>`<button type="button" class="ts-chip-btn${pf.statuses.includes(k)?' on':''}" data-ts-pf-status="${esc(k)}">${esc(l)}</button>`).join('')}</div>`
  +`<select data-ts-pf-sort aria-label="Sort projects">${[['code','Project number ↑'],['newest','Newest projects ↓'],['name','Name A–Z']].map(([k,l])=>`<option value="${k}"${pf.sort===k?' selected':''}>${l}</option>`).join('')}</select>`
  +`${pf.q||pf.team||pf.statuses.length?'<button type="button" class="ts-plus" data-ts-pf-clear>Clear filters</button>':''}<span class="muted" data-ts-pf-count></span></div>`;
 const catRank=n=>{const i=SHEET_CATEGORIES.indexOf(n);return i<0?99:i;};
 function mine(){
  const work=rows.filter(r=>!isSpecial(r.code)),special=rows.filter(r=>isSpecial(r.code)).sort((a,b)=>specialOrder(a.code)-specialOrder(b.code));
  const groups=[];for(const r of work){let p=groups.find(g=>g.code===r.code);if(!p)groups.push(p={code:r.code,cats:[]});
   const k=r.category+'|'+r.work;let c=p.cats.find(x=>x.k===k);if(!c)p.cats.push(c={k,category:r.category,work:r.work,rows:[]});c.rows.push(r);}
  groups.sort((a,b)=>a.code.localeCompare(b.code));
  const sumOf=list=>[0,1,2,3,4,5,6].map(i=>list.reduce((a,r)=>a+(r.minutes[i]||0),0));
  // A day closed by the time log period (Settings) is read only.
  const closed=(i,m)=>dayClosed(addDays(week,i),{period:period_,person:me,today:today(),editing:m>0});
  const cells=r=>r.minutes.map((m,i)=>{const c=closed(i,m);return `<td class="${we(i)}"><input class="ts-cell${c?' ts-locked':''}" data-ts-id="${r.id}" data-ts-day="${i}" value="${formatHours(m)}" placeholder="${c?'':'–'}"${c?` readonly title="Closed: hours are logged for the last ${period_.days} day(s) only"`:''} aria-label="${esc(DAYS[i])} hours"></td>`;}).join('');
  let h=`<table class="ts-table"><thead><tr><th class="ts-work">Work</th>${dayHead()}<th>Total</th><th class="ts-note"></th></tr></thead><tbody>`;
  if(!groups.length)h+=`<tr><td colspan="10" class="ts-empty">No work this week yet. ＋ Add work: project, category, work and marks; then type hours in the day cells.</td></tr>`;
  for(const g of groups){h+=`<tr class="ts-project"><td colspan="10">${esc(g.code)} · ${esc(projectName(g.code))}</td></tr>`;
   let stage='';g.cats.sort((a,b)=>(stageOf(a.category)!=='ERECTION')-(stageOf(b.category)!=='ERECTION')||(STAGES.includes(b.category))-(STAGES.includes(a.category))||(stageOf(a.category)==='ERECTION'?catRank(a.category)-catRank(b.category)||worksFor('ERECTION').indexOf(a.work)-worksFor('ERECTION').indexOf(b.work):0));
   let lastCat='';
   for(const c of g.cats){const s=sumOf(c.rows);if(stageOf(c.category)!==stage){stage=stageOf(c.category);h+=`<tr class="ts-stage-row${stage==='ERECTION'?' ts-er':' ts-pr'}"><td colspan="10">${stage==='ERECTION'?'Erection':'Production'}${view==='mine'?` <button type="button" class="ts-plus" data-ts-addstage="${esc(g.code)}|${stage}" title="Add a category of ${stage==='ERECTION'?'Erection':'Production'} in this project">＋ category</button>`:''}</td></tr>`;}
    const gkey=g.code+'|'+c.k;editGroups.set(gkey,c.rows);
    // Erection: one line per category, its works under it.
    const sub=stage==='ERECTION'&&c.category!==stage;if(sub&&c.category!==lastCat)h+=`<tr class="ts-catgroup ts-er"><td colspan="10">${esc(categoryName(c.category))}</td></tr>`;lastCat=c.category;
    const label=(sub?'<span class="ts-subwork"></span>':`<span class="ts-cname">${esc(c.category===stage?'All':categoryName(c.category))}</span>`)+`<button type="button" class="ts-tagbtn" data-ts-edit-work="${esc(gkey)}" title="Wrong work? Change it">${workTag(c.work)}</button>`;
    const editor=editWork===gkey?workEditor(c):'';
    // A row without marks (Coordination, Erection, Plates) is one line with its own day cells.
    if(c.rows.length===1&&!c.rows[0].mark){const r=c.rows[0];h+=`<tr class="ts-cat ts-single${stage==='ERECTION'?' ts-er':' ts-pr'}"><td class="ts-work" title="${esc(c.category)} · ${esc(c.work)}">${label}</td>${cells(r)}<td>${formatHours(total(r.minutes))}</td><td class="ts-note">${timerButton(r)}${total(r.minutes)||timerOf(r.id)?'':`<button type="button" class="ts-remove" data-ts-remove="${r.id}" title="Remove this row" aria-label="Remove ${esc(c.category)}">×</button>`}</td></tr>${editor}`;continue;}
    // Hours can go on the category itself (a row without a mark) or on its marks.
    const whole=c.rows.find(r=>!r.mark),marked=c.rows.filter(r=>r.mark),shut=collapsed.has(gkey),withHours=marked.filter(r=>total(r.minutes)).length;
    h+=`<tr class="ts-cat ts-fold-head${stage==='ERECTION'?' ts-er':' ts-pr'}" data-ts-collapse="${esc(gkey)}"><td class="ts-work" title="Click to ${shut?'open':'fold'} the marks"><span class="ts-caret" aria-hidden="true">${shut?'▸':'▾'}</span>${label}${shut?` <small class="muted">${marked.length} mark${marked.length>1?'s':''}${withHours?`, ${withHours} with hours`:''}</small>`:''} ${noMarks(c.work)?'':`<button type="button" class="ts-plus" data-ts-more="${esc(g.code)}|${esc(c.category)}|${esc(c.work)}">＋ mark</button>`}</td>${[0,1,2,3,4,5,6].map(i=>{const m=whole?.minutes[i]||0,cl=closed(i,m);return `<td class="${we(i)}"><input class="ts-cell ts-catcell${cl?' ts-locked':''}" ${whole?`data-ts-id="${whole.id}"`:`data-ts-catnew="${esc(gkey)}"`} data-ts-day="${i}" value="${formatHours(m)}" placeholder="${cl?'':'–'}"${cl?' readonly':''} title="Hours on the whole category, not on one mark" aria-label="${esc(DAYS[i])} hours on the whole category"></td>`;}).join('')}<td>${whole?formatHours(total(whole.minutes)):''}</td><td class="ts-note">${whole?timerButton(whole):week===weekStart()?`<button type="button" class="ts-run" data-ts-cattimer="${esc(gkey)}" title="Start a timer on the whole category; a running one is paused (the timer goes on with the tab closed)">▶</button>`:''}</td></tr>${editor}`;
    if(shut)continue;
    const key=g.code+'|'+c.k,empty=marked.filter(r=>!total(r.minutes)),fold=empty.length>FOLD&&!unfolded.has(key);
    for(const r of marked){if(fold&&!total(r.minutes))continue;h+=`<tr class="ts-mark${stage==='ERECTION'?' ts-er':' ts-pr'}"><td class="ts-work">${esc(r.mark||'whole category')}${r.origin==='auto'?' <span class="ts-auto" title="Added by CEG One from the drawing PDF; type your hours">auto</span>':r.origin==='assigned'?' <span class="ts-auto" title="Added by CEG One: you were assigned as modeller of this mark; type your hours">assigned</span>':''}${needsSource(r.work)&&!r.source?` <button type="button" class="ts-need" data-ts-edit-work="${esc(gkey)}" title="Choose what this update came through">Came through?</button>`:''}</td>${cells(r)}<td>${formatHours(total(r.minutes))}</td><td class="ts-note">${timerButton(r)}${r.source?`<span class="ts-src" title="${esc(r.reason)}">${esc(r.source)}${r.reason?' · '+esc(r.reason):''}</span>`:''}${total(r.minutes)||timerOf(r.id)?'':`<button type="button" class="ts-remove" data-ts-remove="${r.id}" title="Remove this row" aria-label="Remove ${esc(r.mark||r.category)}">×</button>`}</td></tr>`;}
    if(empty.length>FOLD)h+=`<tr class="ts-fold${stage==='ERECTION'?' ts-er':' ts-pr'}"><td colspan="10"><button type="button" class="ts-plus" data-ts-fold="${esc(key)}">${fold?`Show ${empty.length} marks without hours`:'Hide marks without hours'}</button></td></tr>`;}}
  h+=`<tr class="ts-project"><td colspan="10">Vacation, sick, time off and others</td></tr>`;
  for(const r of special)h+=`<tr class="ts-mark ts-${r.code.toLowerCase()}"><td class="ts-work">${r.code==='OTHERS'?'Others: education, codes, Revit families, project clarification':FIXED_LABEL[r.code]}</td>${cells(r)}<td>${formatHours(total(r.minutes))}</td><td class="ts-note">${r.code==='OTHERS'?timerButton(r):''}</td></tr>`;
  const all=sumOf(rows);
  h+=`<tr class="ts-total"><td class="ts-work">Day total</td>${all.map((m,i)=>`<td class="${m>=420?'ok':m?'low':''}${we(i)}">${formatHours(m)||'0'}</td>`).join('')}<td>${formatHours(total(all))||'0'}</td><td></td></tr></tbody></table>`;
  return h+`<p class="ts-hint">Type hours in a day cell: 1:30 or 1.5. Saved at once. Hours are kept in CEG One only, not in Zoho.</p>`;
 }

 // The add-work picker: project, category, work, who an update came through, and marks (search, filters, a short list).
 // Production or Erection: the stage decides the categories offered (Erection has no marks: one row per category).
 const stageOf=name=>/^ERECTION(-|$)/.test(name)?'ERECTION':'PRODUCTION';
 function pickerHtml(){const p=picker,need=needsSource(p.work),cats=(p.categories||[]).filter(c=>stageOf(c.name)===p.stage),whole=noMarks(p.work),cat=cats.find(c=>c.name===p.category),marks=whole?null:cat?.marks||null;
  // Your projects (you are in their chat), by number; all of them if you are in none, or on All projects.
  const every=projects().map(x=>String(x.code)),mineOnly=!allProjects&&myProjects.some(c=>every.includes(c)),list=(mineOnly?every.filter(c=>myProjects.includes(c)||c===p.code):every).sort();
  const projectOpts=list.map(c=>`<option value="${esc(c)}"${c===p.code?' selected':''}>${esc(c)} · ${esc(projectName(c))}</option>`).join('');
  let h=`<div class="ts-picker"><div class="ts-row"><span class="ts-lab">Project</span><select data-ts-p-project><option value="">Choose a project</option>${projectOpts}</select>${myProjects.length?`<button type="button" class="button${allProjects?' selected':''}" data-ts-p-allprojects title="Show the projects whose chat you are not in as well">${allProjects?'Only my projects':'All projects'}</button>`:''}</div>`;
  if(p.code){
   h+=`<div class="ts-row"><span class="ts-lab">Stage</span><div class="ts-seg">${['ERECTION','PRODUCTION'].map(st=>`<button type="button" class="ts-segbtn ${st==='ERECTION'?'er':'pr'}${st===p.stage?' on':''}" data-ts-p-stage="${st}">${st==='PRODUCTION'?'Production':'Erection'}</button>`).join('')}</div></div>`;
   h+=`<div class="ts-picker-body${marks?' with-marks':''}"><div class="ts-picker-left">`;
   h+=`<div class="ts-row"><span class="ts-lab">Work</span><div class="ts-btns">${worksFor(p.stage).map(w=>`<button type="button" class="ts-chip-btn${w===p.work?' on':''}" data-ts-p-work="${esc(w)}">${esc(workName(w))}</button>`).join('')}</div></div>`;
   h+=`<div class="ts-row"><span class="ts-lab">Category</span><div class="ts-btns">${p.loading?'<span class="muted">Loading the marks…</span>':cats.map(c=>`<button type="button" class="ts-chip-btn cat${c.name===p.category?' on':''}" data-ts-p-cat="${esc(c.name)}">${esc(categoryName(c.name))}${c.marks?`<small>${c.marks.length}</small>`:''}</button>`).join('')}</div></div>`;
   if(need)h+=`<div class="ts-row"><span class="ts-lab">Came through</span><div class="ts-btns">${SOURCES.map(s=>`<button type="button" class="ts-chip-btn cat${s===p.source?' on':''}" data-ts-p-src="${esc(s)}">${esc(s)}</button>`).join('')}</div></div><div class="ts-row"><span class="ts-lab">Reason</span><input data-ts-p-reason value="${esc(p.reason)}" placeholder="For example RFI 21: corbel moved" maxlength="200"></div>`;
   if(!marks&&p.category)h+=`<div class="ts-row"><span class="ts-lab">Marks</span><span class="muted">${whole?'Coordination is on the whole category: one row, no marks.':'No marks here: one row for the whole category.'}</span></div>`;
   h+='</div>';
   if(marks){const shown=shownMarks(marks,p.filter,p.query),match=markMatch(p.query);
    h+=`<div class="ts-markcol"><input data-ts-p-query value="${esc(p.query)}" placeholder="Find: 5567, 5567 5570 or 5570-5575"><div class="ts-filters">${FILTERS.map(([k,l,g])=>`<button type="button" class="button${k===p.filter?' selected':''}" data-ts-p-filter="${k}">${l}<small>${marks.filter(m=>g(m)&&match(m)).length}</small></button>`).join('')}</div>`;
    h+=`<div class="ts-mark-list" role="group" aria-label="Marks">${shown.map(m=>`<label class="${p.chosen.has(m.mark)?'on':''}"><input type="checkbox" data-ts-p-mark="${esc(m.mark)}"${p.chosen.has(m.mark)?' checked':''}><span>${esc(m.mark)}</span><small>${esc(m.status||'')}${m.why?.length?' · '+esc(m.why.join(', ')):''}</small></label>`).join('')||'<p class="muted">No marks match</p>'}</div>`;
    h+=`<div class="ts-markfoot">${shown.length?`<button type="button" class="button" data-ts-p-all>Tick all shown (${shown.length})</button>`:''}<span>${p.chosen.size?`${p.chosen.size} chosen`:''}</span>${p.chosen.size?'<button type="button" class="ts-plus" data-ts-p-clear>Clear</button>':''}</div></div>`;}
   h+='</div>';}
  h+=`<div class="ts-row ts-actions"><button type="button" class="primary" data-ts-p-ok>Add to my week${p.chosen.size?` (${p.chosen.size})`:''}</button><button type="button" class="button" data-ts-p-cancel>Cancel</button>${p.error?`<span class="ts-error">${esc(p.error)}</span>`:''}</div></div>`;
  return h;
 }
 // The first category of a stage, and the filter to start on: your own marks if you have any there.
 function pickStage(stage,category=''){const p=picker;p.stage=stage;const cats=p.categories.filter(c=>stageOf(c.name)===stage);
  p.category=cats.some(c=>c.name===category)?category:cats[0]?.name||'';if(!worksFor(stage).includes(p.work))p.work=worksFor(stage)[0];p.chosen.clear();p.query='';p.top=true;
  const c=cats.find(x=>x.name===p.category);p.filter=c?.marks?.some(m=>m.mine)?'mine':'todo';}
 async function choose(code,preset={}){const st=preset.stage||stageOf(preset.category||'');picker={code,stage:st,category:preset.category||'',work:preset.work||worksFor(st)[0],source:'',reason:'',query:'',filter:'mine',chosen:new Set(),categories:[],loading:!!code,error:''};render();
  if(!code)return;
  try{const d=await loadMarks(code);if(picker?.code!==code)return;
   picker.categories=withSheetCategories(d.categories);
   pickStage(picker.stage,picker.category);
  }catch(e){if(picker?.code!==code)return;
   // The marks did not load (the server was restarting, …): Erection and Plates need no marks, so they are still offered.
   picker.categories=withSheetCategories([]);pickStage(picker.stage,picker.category);picker.error="The marks did not load (the server did not answer). Erection and Plates can be added; choose the project again for the marks.";console.error("Timesheet marks: "+e.message);}
  picker.loading=false;render();
 }
 async function addChosen(){const p=picker,whole=noMarks(p.work),cat=whole?null:p.categories.find(c=>c.name===p.category);
  if(!p.code){p.error='Choose a project';return render();}if(!p.category){p.error='Choose a category';return render();}
  if(cat?.marks&&!p.chosen.size){p.error='Tick at least one mark';return render();}
  if(needsSource(p.work)&&!p.source){p.error=`Choose who the ${p.work.toLowerCase()} came through`;return render();}
  const base={code:p.code,category:p.category,work:p.work,source:p.source,reason:p.reason};
  try{const r=await api('/api/timesheet/add',{week,rows:cat?.marks?[...p.chosen].map(mark=>({...base,mark})):[{...base,mark:''}]});
   toast(r.added?`Added ${r.added} row${r.added>1?'s':''}`:'These rows are already in your week');p.chosen=new Set();p.error='';await load();
  }catch(e){p.error=e.message;render();}
 }

 // Team (administrator): a row per person with the days and what the hours went on; a click unfolds their work.
 // Month: columns are the weeks of the month (days of the month only); a week heading opens that week.
 function monthHtml(){if(!monthData)return '<p class="muted">Loading…</p>';const W=monthData.weeks,n=W.length,cols=n+3;
  const wh=W.map(w=>`<th><button type="button" class="ts-weeklink" data-ts-open-week="${w.week}" title="Open this week">${Number(w.from.slice(8))}–${dayLabel(w.to)}</button></th>`).join('');
  const sum=list=>W.map((_,i)=>list.reduce((a,r)=>a+(r.minutes[i]||0),0)),line=(label,m,cls='')=>`<tr class="${cls}"><td class="ts-work">${label}</td>${m.map(x=>`<td>${formatHours(x)}</td>`).join('')}<td>${formatHours(total(m))}</td></tr>`;
  if(view==='team'){const by=new Map();for(const r of monthData.rows){if(!by.has(r.person))by.set(r.person,[]);by.get(r.person).push(r);}
   const list=monthData.people.filter(p=>by.get(p.id)?.some(r=>total(r.minutes))).map(p=>({...p,code:personCode(p.name),rows:by.get(p.id)})).sort((a,b)=>a.code.localeCompare(b.code));
   let h=`<table class="ts-table ts-team ts-month"><thead><tr><th class="ts-work">Person / work</th>${wh}<th>Total</th></tr></thead><tbody>`;
   if(!list.length)h+=`<tr><td colspan="${cols}" class="ts-empty">Nobody has hours in this month yet.</td></tr>`;
   for(const p of list){const on=open.has(p.id);h+=line(`${on?'▾':'▸'} ${esc(p.name)} <small>${esc(p.code)}</small>`,sum(p.rows),'ts-person').replace('<tr class="ts-person">',`<tr class="ts-person" data-ts-person="${esc(p.id)}">`);
    if(on)h+=monthLines(lines(p.rows),cols,line,true);}
   return h+`<tr class="ts-total"><td class="ts-work">Total</td>${sum(monthData.rows).map(m=>`<td>${formatHours(m)||'0'}</td>`).join('')}<td>${formatHours(total(sum(monthData.rows)))||'0'}</td></tr></tbody></table>`;}
  let h=`<table class="ts-table ts-month"><thead><tr><th class="ts-work">Work</th>${wh}<th>Total</th></tr></thead><tbody>`;
  const ls=lines(monthData.rows);if(!ls.length)h+=`<tr><td colspan="${cols}" class="ts-empty">No hours in this month yet.</td></tr>`;
  h+=monthLines(ls,cols,line);
  const all=sum(monthData.rows);
  return h+`<tr class="ts-total"><td class="ts-work">Week total</td>${all.map(m=>`<td>${formatHours(m)||'0'}</td>`).join('')}<td>${formatHours(total(all))||'0'}</td></tr></tbody></table><p class="ts-hint">Hours of the month by week; click a week to open it and type hours there.</p>`;
 }
 // A person's month rows as lines of project › category · work, Production before Erection, Vacation… and Others
 // last; each line keeps its marks (rows) so the month can show them one by one, like the week.
 function lines(list){const m=new Map();
  for(const r of list){if(!total(r.minutes))continue;const k=r.code+'|'+r.category+'|'+r.work;
   if(!m.has(k))m.set(k,{code:r.code,stage:isSpecial(r.code)?'':stageOf(r.category),marks:[],m:Array(r.minutes.length).fill(0),first:m.size,
    label:isSpecial(r.code)?FIXED_LABEL[r.code]:`<span class="ts-cname">${esc(categoryName(r.category))}</span>${workTag(r.work)}`});
   const g=m.get(k);if(r.mark)g.marks.push(r);r.minutes.forEach((x,i)=>g.m[i]+=x);}
  return [...m.values()].map(g=>({...g,marks:g.marks.sort((a,b)=>String(a.mark).localeCompare(String(b.mark),undefined,{numeric:true}))}))
   .sort((a,b)=>isSpecial(a.code)-isSpecial(b.code)||(isSpecial(a.code)?specialOrder(a.code)-specialOrder(b.code):a.code.localeCompare(b.code)||(a.stage!=='ERECTION')-(b.stage!=='ERECTION')||a.first-b.first));}
 // The lines in the month table: grouped (one line per category · work with its count of marks) or each mark under it.
 function monthLines(ls,cols,line,team=false){let h='',last='',stage='';
  for(const g of ls){const head=isSpecial(g.code)?'~':g.code;
   if(head!==last){last=head;stage='';if(!team)h+=`<tr class="ts-project"><td colspan="${cols}">${head==='~'?'Vacation, sick, time off and others':esc(g.code)+' · '+esc(projectName(g.code))}</td></tr>`;}
   const st=g.stage?(g.stage==='ERECTION'?' ts-er':' ts-pr'):'';
   if(g.stage&&g.stage!==stage&&!team){stage=g.stage;h+=`<tr class="ts-stage-row${st}"><td colspan="${cols}">${stage==='ERECTION'?'Erection':'Production'}</td></tr>`;}
   const count=g.marks.length?` <small class="muted">${g.marks.length} mark${g.marks.length>1?'s':''}</small>`:'';
   h+=line((team?`${esc(g.code)} · `:'')+g.label+(groupMonth?count:''),g.m,'ts-cat'+st);
   if(!groupMonth)for(const r of g.marks)h+=line(esc(r.mark),r.minutes,'ts-mark'+st);}
  return h;}
 function teamHtml(){if(!team)return '<p class="muted">Loading…</p>';
  const people=team.people,by=new Map();for(const r of team.rows){if(!by.has(r.person))by.set(r.person,[]);by.get(r.person).push(r);}
  const list=people.filter(p=>by.has(p.id)&&by.get(p.id).some(r=>total(r.minutes))).map(p=>({...p,code:personCode(p.name),rows:by.get(p.id)})).sort((a,b)=>a.code.localeCompare(b.code)||a.name.localeCompare(b.name));
  const missing=people.filter(p=>!list.some(x=>x.id===p.id));
  let h=`<table class="ts-table ts-team"><thead><tr><th class="ts-work">Person / work</th><th>Code</th>${dayHead()}<th>Total</th><th class="ts-what">What</th></tr></thead><tbody>`;
  if(!list.length)h+=`<tr><td colspan="11" class="ts-empty">Nobody has hours in this week yet.</td></tr>`;
  for(const p of list){const day=[0,1,2,3,4,5,6].map(i=>p.rows.reduce((a,r)=>a+(r.minutes[i]||0),0)),work={};
   for(const r of p.rows){const k=isSpecial(r.code)?FIXED_LABEL[r.code]:r.work;work[k]=(work[k]||0)+total(r.minutes);}
   const what=Object.entries(work).filter(([,v])=>v).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<span class="${/UPDATE|REVISION/.test(k)?'ts-upd':''}">${esc(k.charAt(0)+k.slice(1).toLowerCase())} <em>${formatHours(v)}</em></span>`).join('');
   const on=open.has(p.id);
   h+=`<tr class="ts-person" data-ts-person="${esc(p.id)}"><td class="ts-work">${on?'▾':'▸'} ${esc(p.name)}</td><td>${esc(p.code)}</td>${day.map((m,i)=>`<td class="${we(i)}"><span class="ts-day-sum ${m>=420?'ok':m?'low':i<5?'none':''}">${formatHours(m)||(i<5?'0':'')}</span></td>`).join('')}<td>${formatHours(total(day))}</td><td class="ts-what">${what}</td></tr>`;
   if(!on)continue;let last='';
   const sorted=[...p.rows].filter(r=>total(r.minutes)).sort((a,b)=>(isSpecial(a.code)-isSpecial(b.code))||a.code.localeCompare(b.code)||a.position-b.position);
   const cats=new Map();for(const r of sorted){const k=r.code+'|'+r.category+'|'+r.work;if(!cats.has(k))cats.set(k,[]);cats.get(k).push(r);}
   for(const [k,rs] of cats){const r0=rs[0];if(r0.code!==last){last=r0.code;h+=`<tr class="ts-project"><td colspan="11">${isSpecial(r0.code)?FIXED_LABEL[r0.code]:esc(r0.code)+' · '+esc(projectName(r0.code))}</td></tr>`;}
    if(isSpecial(r0.code))continue;const s=[0,1,2,3,4,5,6].map(i=>rs.reduce((a,r)=>a+(r.minutes[i]||0),0));
    h+=`<tr class="ts-cat"><td class="ts-work" colspan="2">${esc(r0.category)} · ${esc(r0.work)}</td>${s.map(m=>`<td>${formatHours(m)}</td>`).join('')}<td>${formatHours(total(s))}</td><td></td></tr>`;
    for(const r of rs)if(r.mark)h+=`<tr class="ts-mark"><td class="ts-work" colspan="2">${esc(r.mark)}</td>${r.minutes.map((m,i)=>`<td class="${we(i)}">${formatHours(m)}</td>`).join('')}<td>${formatHours(total(r.minutes))}</td><td class="ts-what">${r.source?`<span class="ts-src">${esc(r.source)}${r.reason?' · '+esc(r.reason):''}</span>`:''}</td></tr>`;}}
  h+='</tbody></table>';
  // Who changed what through whom: update and revision hours by source.
  const src={};for(const r of team.rows)if(r.source)src[r.source]=(src[r.source]||0)+total(r.minutes);
  h+=`<div class="ts-sources"><b>Updates and revisions this week · came through</b>${SOURCES.map(s=>`<div><strong>${formatHours(src[s])||'0'}</strong><span>${esc(s)}</span></div>`).join('')}</div>`;
  if(missing.length)h+=`<p class="ts-hint">No hours this week: ${missing.map(p=>esc(p.name)).join(', ')}</p>`;
  return h;
 }

 function render(){if(root.hidden)return;const keep=root.querySelector('.ts-mark-list')?.scrollTop||0;
  // ＋ Add work opens on the right of the week; Month (and Team) show the table alone, the picker folded away.
  const side=view==='mine'&&period==='week'&&picker;
  root.innerHTML=`<div class="ts-wrap${side?' with-side':''}">${head()}${settings?settingsHtml():''}${view==='projects'?'<div class="ts-projects prod-tables"></div>':period==='month'?monthHtml():view==='team'?teamHtml():side?`<div class="ts-split"><div class="ts-main">${mine()}</div><aside class="ts-side" aria-label="Add work">${pickerHtml()}</aside></div>`:mine()}</div>`;
  const q=s=>root.querySelectorAll(s);
  q('[data-ts-week]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.tsWeek);week=n?addDays(week,n):weekStart();picker=null;load();});
  q('[data-ts-view]').forEach(b=>b.onclick=()=>{view=b.dataset.tsView;picker=null;load();});
  q('[data-ts-settings]').forEach(b=>b.onclick=async()=>{if(settings){settings=null;return render();}try{const d=await api('/api/timesheet/settings');settings={period:d.period,people:d.people,aliases:d.aliases||{}};render();}catch(e){toast(e.message);}});
  if(settings){const p=settings.period,box=root.querySelector('.ts-settings'),days=box.querySelector('[data-ts-set-days]');
   if(days)days.onchange=()=>{p.days=days.value===''?0:Number(days.value);};
   box.querySelector('[data-ts-set-mode]').onchange=e=>{p.days=e.target.value==='custom'?(p.days??3):null;render();};
   box.querySelector('[data-ts-set-edit]')?.addEventListener('change',e=>p.applyOnEdit=e.target.checked);
   box.querySelector('[data-ts-set-exclude]')?.addEventListener('change',e=>{if(e.target.value){p.exclude.push(e.target.value);render();}});
   box.querySelectorAll('[data-ts-set-unexclude]').forEach(x=>x.onclick=()=>{p.exclude=p.exclude.filter(id=>id!==x.dataset.tsSetUnexclude);render();});
   box.querySelector('[data-ts-set-close]').onclick=()=>{settings=null;render();};
   box.querySelector('[data-ts-set-save]').onclick=async()=>{if(days)p.days=Number(days.value);try{period_=await api('/api/timesheet/settings',{period:p,aliases:box.querySelector('[data-ts-set-aliases]')?.value??null});settings=null;toast('Timesheet settings saved');render();}catch(e){toast(e.message);}};}
  if(view==='projects'){const el=root.querySelector('.ts-projects');summary??=createTimesheetSummary({api,container:()=>root.querySelector('.ts-projects'),toast});
   const showList=()=>{const list=filteredProjects(),n=root.querySelector('[data-ts-pf-count]');if(n)n.textContent=`${list.length} project${list.length===1?'':'s'}`;if(el)summary.show(list).catch(e=>toast(e.message));};showList();
   let typing=null;q('[data-ts-pf-q]').forEach(i=>i.oninput=()=>{pf.q=i.value;savePf();clearTimeout(typing);typing=setTimeout(showList,250);});
   q('[data-ts-pf-team]').forEach(b=>b.onclick=()=>{pf.team=b.dataset.tsPfTeam;savePf();render();});
   q('[data-ts-pf-status]').forEach(b=>b.onclick=()=>{const k=b.dataset.tsPfStatus;pf.statuses=pf.statuses.includes(k)?pf.statuses.filter(x=>x!==k):[...pf.statuses,k];savePf();render();});
   q('[data-ts-pf-sort]').forEach(sel=>sel.onchange=()=>{pf.sort=sel.value;savePf();render();});
   q('[data-ts-pf-clear]').forEach(b=>b.onclick=()=>{pf={q:'',team:'',statuses:[],sort:pf.sort};savePf();render();});}
  q('[data-ts-goto]').forEach(b=>b.onclick=()=>{week=b.dataset.tsGoto;period='week';load();});
  // The first hours on a category without a row of its own: add that row (no mark), then write the hours.
  q('[data-ts-catnew]').forEach(inp=>{if(inp.readOnly)return;inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();inp.blur();}};
   inp.onchange=async()=>{const group=editGroups.get(inp.dataset.tsCatnew)||[],day=Number(inp.dataset.tsDay),first=group[0];let minutes;
    try{minutes=parseHours(inp.value);}catch(e){toast(e.message);inp.value='';return;}if(!minutes||!first){inp.value='';return;}
    try{await api('/api/timesheet/add',{week,rows:[{code:first.code,category:first.category,work:first.work,mark:'',source:first.source||'',reason:first.reason||''}]});
     const row=(await api('/api/timesheet?week='+week)).rows.find(x=>x.code===first.code&&x.category===first.category&&x.work===first.work&&!x.mark);
     if(row)await api('/api/timesheet/hours',{id:row.id,version:row.version,day,minutes});}
    catch(e){toast(e.message);}load();};});
  q('[data-ts-collapse]').forEach(tr=>tr.onclick=e=>{if(e.target.closest('button,a,input,select'))return;const k=tr.dataset.tsCollapse;collapsed.has(k)?collapsed.delete(k):collapsed.add(k);
   try{localStorage.setItem('ts.collapsed',JSON.stringify([...collapsed].slice(-500)));}catch{}render();});
  q('[data-ts-group]').forEach(b=>b.onclick=()=>{groupMonth=!groupMonth;render();});
  q('[data-ts-edit-work]').forEach(b=>b.onclick=()=>{editWork=editWork===b.dataset.tsEditWork?null:b.dataset.tsEditWork;render();});
  {const box=root.querySelector('.ts-editwork-box');if(box){let chosen=box.querySelector('[data-ts-ew-work].selected')?.dataset.tsEwWork;const src=box.querySelector('.ts-ew-source');
   const pick=w=>{chosen=w;box.querySelectorAll('[data-ts-ew-work]').forEach(x=>x.classList.toggle('selected',x.dataset.tsEwWork===w));src.hidden=!needsSource(w);};pick(chosen);
   box.querySelectorAll('[data-ts-ew-work]').forEach(x=>x.onclick=()=>pick(x.dataset.tsEwWork));
   box.querySelector('[data-ts-ew-cancel]').onclick=()=>{editWork=null;render();};
   box.querySelector('[data-ts-ew-save]').onclick=async()=>{const list=(editGroups.get(editWork)||[]).map(r=>({id:r.id,version:r.version}));
    try{const r=await api('/api/timesheet/work',{rows:list,work:chosen,source:box.querySelector('[data-ts-ew-source]').value,reason:box.querySelector('[data-ts-ew-reason]').value});
     toast(r.merged?`Work changed; ${r.merged} added to rows that had it`:'Work changed');editWork=null;load();}catch(e){toast(e.message);}};}}
  q('[data-ts-period]').forEach(b=>b.onclick=()=>{period=b.dataset.tsPeriod;if(period==='month')month=monthOf(week);picker=null;load();});
  q('[data-ts-month]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.tsMonth);month=n?addMonths(month,n):monthOf(weekStart());load();});
  q('[data-ts-open-week]').forEach(b=>b.onclick=()=>{week=b.dataset.tsOpenWeek;period='week';load();});
  // A timer on a category that has no row of its own yet: add that row (no mark), then start.
  q('[data-ts-cattimer]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const first=(editGroups.get(b.dataset.tsCattimer)||[])[0];if(!first)return;
   try{await api('/api/timesheet/add',{week,rows:[{code:first.code,category:first.category,work:first.work,mark:'',source:first.source||'',reason:first.reason||''}]});
    const row=(await api('/api/timesheet?week='+week)).rows.find(x=>x.code===first.code&&x.category===first.category&&x.work===first.work&&!x.mark);
    if(row){timer=await api('/api/timesheet/timer/start',{id:row.id});showTimer();}}catch(e){toast(e.message);}load();});
  q('[data-ts-timer-start]').forEach(b=>b.onclick=async()=>{try{timer=(await api('/api/timesheet/timer/start',{id:Number(b.dataset.tsTimerStart)}));showTimer();render();}catch(e){toast(e.message);}});
  q('[data-ts-timer-pause]').forEach(b=>b.onclick=async()=>{try{timer=await api('/api/timesheet/timer/pause',{});showTimer();render();}catch(e){toast(e.message);load();}});
  q('[data-ts-timer-resume]').forEach(b=>b.onclick=async()=>{try{timer=await api('/api/timesheet/timer/resume',{id:Number(b.dataset.tsTimerResume)});showTimer();render();}catch(e){toast(e.message);load();}});
  q('[data-ts-timer-stop]').forEach(b=>b.onclick=async()=>{try{const r=await api('/api/timesheet/timer/stop',{id:Number(b.dataset.tsTimerStop)});toast(r.added?`Timer stopped: +${formatHours(r.added)}`:'Timer stopped');timer=r.timer;showTimer();load();}catch(e){toast(e.message);load();}});
  // ＋ Add work opens the panel and closes it again; adding work keeps it open for the next rows.
  q('[data-ts-add]').forEach(b=>b.onclick=()=>{if(picker){picker=null;render();}else choose(rows.find(r=>!isSpecial(r.code))?.code||'');});
  q('[data-ts-copy]').forEach(b=>b.onclick=async()=>{try{const r=await api('/api/timesheet/copy',{week});toast(r.added?`Copied ${r.added} rows from last week`:'These rows are already here');load();}catch(e){toast(e.message);}});
  q('[data-ts-addstage]').forEach(b=>b.onclick=()=>{const [code,stage]=b.dataset.tsAddstage.split('|');choose(code,{stage});});
  q('[data-ts-more]').forEach(b=>b.onclick=()=>{const [code,category,work]=b.dataset.tsMore.split('|');choose(code,{category,work});});
  q('[data-ts-remove]').forEach(b=>b.onclick=async()=>{const r=rows.find(x=>x.id===Number(b.dataset.tsRemove));try{await api('/api/timesheet/remove',{id:r.id,version:r.version});load();}catch(e){toast(e.message);}});
  q('.ts-cell[data-ts-id]').forEach(inp=>{inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();inp.blur();}};
   inp.onchange=async()=>{const r=rows.find(x=>x.id===Number(inp.dataset.tsId)),day=Number(inp.dataset.tsDay);let minutes;
    try{minutes=parseHours(inp.value);}catch(e){toast(e.message);inp.value=formatHours(r.minutes[day]);return;}
    try{const saved=await api('/api/timesheet/hours',{id:r.id,version:r.version,day,minutes});Object.assign(r,saved);const focus=document.activeElement?.dataset;render();
     if(focus?.tsId)root.querySelector(`[data-ts-id="${focus.tsId}"][data-ts-day="${focus.tsDay}"]`)?.focus();}
    catch(e){toast(e.message);inp.value=formatHours(r.minutes[day]);if(e.status===409)load();}};});
  q('[data-ts-fold]').forEach(b=>b.onclick=()=>{const k=b.dataset.tsFold;unfolded.has(k)?unfolded.delete(k):unfolded.add(k);render();});
  q('[data-ts-person]').forEach(tr=>tr.onclick=()=>{const id=tr.dataset.tsPerson;open.has(id)?open.delete(id):open.add(id);render();});
  if(!picker)return;const p=picker;{const list=root.querySelector('.ts-mark-list');if(list)list.scrollTop=p.top?0:keep;p.top=false;}
  q('[data-ts-p-project]').forEach(s=>s.onchange=()=>choose(s.value));
  q('[data-ts-p-allprojects]').forEach(b=>b.onclick=()=>{allProjects=!allProjects;render();});
  q('[data-ts-p-stage]').forEach(b=>b.onclick=()=>{pickStage(b.dataset.tsPStage);p.error='';render();});
  q('[data-ts-p-cat]').forEach(b=>b.onclick=()=>{pickStage(p.stage,b.dataset.tsPCat);p.error='';render();});
  q('[data-ts-p-clear]').forEach(b=>b.onclick=()=>{p.chosen.clear();render();});
  q('[data-ts-p-work]').forEach(b=>b.onclick=()=>{p.work=b.dataset.tsPWork;p.error='';render();});
  q('[data-ts-p-src]').forEach(b=>b.onclick=()=>{p.source=b.dataset.tsPSrc;p.error='';render();});
  q('[data-ts-p-reason]').forEach(i=>i.oninput=()=>{p.reason=i.value;});
  q('[data-ts-p-query]').forEach(i=>i.oninput=()=>{p.query=i.value;const at=i.selectionStart;render();const n=root.querySelector('[data-ts-p-query]');n.focus();n.setSelectionRange(at,at);});
  q('[data-ts-p-filter]').forEach(b=>b.onclick=()=>{p.filter=b.dataset.tsPFilter;render();});
  q('[data-ts-p-mark]').forEach(c=>c.onchange=()=>{c.checked?p.chosen.add(c.dataset.tsPMark):p.chosen.delete(c.dataset.tsPMark);p.error='';render();});
  q('[data-ts-p-all]').forEach(b=>b.onclick=()=>{const cat=p.categories.find(c=>c.name===p.category),all=shownMarks(cat?.marks,p.filter,p.query);
   if(new Set([...p.chosen,...all.map(m=>m.mark)]).size>400){p.error='At most 400 marks at once';return render();}all.forEach(m=>p.chosen.add(m.mark));render();});
  q('[data-ts-p-ok]').forEach(b=>b.onclick=addChosen);
  q('[data-ts-p-cancel]').forEach(b=>b.onclick=()=>{picker=null;render();});
 }
 return {show(){root.hidden=false;load();},hide(){root.hidden=true;},
  // On start: is a timer running? The left bar's Timesheet button shows it from any tab.
  async peek(){try{const d=await api('/api/timesheet/timer');timer=d.timer;remind=d.remind||null;showTimer();}catch{}}};
}
