// Timesheet (trial, 12 Dec 2026): each person keeps their own week in CEG One — a row is a project with category, work
// and mark (or the whole category), with minutes for each day; Vacation and Others are two fixed rows. Hours are kept
// only here, never written to Zoho. The administrator sees everyone's week and exports it to Excel in the agreed order
// (public/timesheet.js). Every change is in the events log; a row changed by someone else first gives 409.
import {noMarks,cleanPeriod,dayClosed,needsSource,personCode,lastWorkday,localDay} from './public/timesheet.js';
import {cleanRow,cleanWeek,weekStart,addDays,FIXED,OTHERS,isSpecial,formatHours,total,exportBlocks,DAYS,PROJECT_PREFIX,monthWeeks,foldMonth} from './public/timesheet.js';
import {writeWorkbook} from './xlsx.mjs';

const fail=(status,message)=>Object.assign(Error(message),{status});
const COLS='id,person,week,code,category,work,mark,source,reason,minutes_json,position,created_at,updated_at,version,origin';
const TIMER='person,row_id,started_at,run_at,paused_at,banked_ms';
// The time a timer has counted: what it ran before a pause, plus the current run unless it is paused.
const elapsed=(t,at=Date.now())=>Number(t.banked_ms||0)+(t.paused_at?0:Math.max(0,at-new Date(t.run_at||t.started_at).getTime()));

export function createTimesheet(store,{register=null}={}){
 const {db}=store,now=()=>new Date().toISOString();
 const out=r=>r&&{id:Number(r.id),person:r.person,week:r.week,code:r.code,category:r.category,work:r.work,mark:r.mark,source:r.source,reason:r.reason,
  minutes:(()=>{try{const m=JSON.parse(r.minutes_json);return Array.isArray(m)&&m.length===7?m.map(Number):[0,0,0,0,0,0,0];}catch{return [0,0,0,0,0,0,0];}})(),position:Number(r.position),version:Number(r.version),origin:r.origin||''};
 const one=id=>db.get(`SELECT ${COLS} FROM timesheet_rows WHERE id=?`,Number(id));
 const label=r=>isSpecial(r.code)?r.work.split(' (')[0]:`${r.code} ${r.category} ${r.work}${r.mark?' '+r.mark:''}`;
 // The timers of a person, the current one first, then those set aside (the last paused first).
 const timersOf=async person=>{const t=await db.get(`SELECT ${TIMER} FROM timesheet_timers WHERE person=?`,String(person));
  const aside=await db.all('SELECT person,row_id,started_at,paused_at,banked_ms FROM timesheet_timers_aside WHERE person=? ORDER BY paused_at DESC,row_id',String(person));
  return [...(t?[t]:[]),...aside.map(a=>({...a,run_at:a.started_at,aside:true}))];};
 const timerOn=async(person,id)=>{const all=await timersOf(person),t=id==null?all[0]:all.find(x=>Number(x.row_id)===Number(id));if(!t)throw fail(400,id==null?'No timer is running':'There is no timer on this row any more');return t;};
 const timerOut=async t=>{const r=await one(t.row_id);return {rowId:Number(t.row_id),startedAt:t.started_at,runAt:t.run_at||t.started_at,paused:!!t.paused_at,bankedMs:Number(t.banked_ms||0),elapsedMs:elapsed(t),label:r?label(r):'(removed row)',code:r?.code||''};};
 // Pauses the current timer and keeps it aside, so another can run. Returns what it was on, if it was running.
 const setAside=async person=>{const t=(await timersOf(person))[0];if(!t||t.aside)return '';
  await db.run('INSERT INTO timesheet_timers_aside(person,row_id,started_at,paused_at,banked_ms) VALUES(?,?,?,?,?)',String(person),Number(t.row_id),t.started_at,t.paused_at||now(),elapsed(t));
  await db.run('DELETE FROM timesheet_timers WHERE person=?',String(person));const r=await one(t.row_id);return !t.paused_at&&r?label(r):'';};
 const timerLog=async(rowId,by,what,before='')=>{const r=await one(rowId);await store.log('live',r&&!isSpecial(r.code)?r.code:null,'timesheet',`${by} ${what}${r?' on '+label(r):''}${before?` (${before} paused)`:''}`);};
 const goOn=async(person,t,by)=>{let before='';
  if(t.aside){before=await setAside(person);await db.run('DELETE FROM timesheet_timers_aside WHERE person=? AND row_id=?',String(person),Number(t.row_id));
   await db.run('INSERT INTO timesheet_timers(person,row_id,started_at,run_at,banked_ms) VALUES(?,?,?,?,?)',String(person),Number(t.row_id),t.started_at,now(),Number(t.banked_ms||0));}
  else await db.run('UPDATE timesheet_timers SET run_at=?,paused_at=NULL WHERE person=?',now(),String(person));
  await timerLog(t.row_id,by,'went on with the timer',before);};
 // Ends a timer: its time goes into the row, on the day it was first started on.
 const finish=async(person,t,by,at=Date.now())=>{
  await db.run(`DELETE FROM ${t.aside?'timesheet_timers_aside':'timesheet_timers'} WHERE person=? AND row_id=?`,String(person),Number(t.row_id));
  const r=await one(t.row_id);if(!r)return {added:0};
  const start=new Date(t.started_at),day=(start.getDay()+6)%7,m=out(r).minutes,added=Math.min(Math.max(1,Math.round(elapsed(t,at)/60000)),24*60-m[day]);
  m[day]+=added;await db.run('UPDATE timesheet_rows SET minutes_json=?,updated_at=?,updated_by=?,version=version+1 WHERE id=?',JSON.stringify(m),now(),String(by||''),r.id);
  await store.log('live',isSpecial(r.code)?null:r.code,'timesheet',`${by} stopped the timer${String(by).startsWith('CEG One')?` of ${person}`:''} on ${label(r)}: +${formatHours(added)} on ${addDays(r.week,day)}`);
  return {added,row:out(await one(r.id))};};
 const hasTimer=async rowId=>!!(await db.get('SELECT person FROM timesheet_timers WHERE row_id=?',rowId)||await db.get('SELECT person FROM timesheet_timers_aside WHERE row_id=?',rowId));
 const insert=async(person,week,row,by)=>{
  const have=await db.get('SELECT id FROM timesheet_rows WHERE person=? AND week=? AND code=? AND category=? AND work=? AND mark=?',person,week,row.code,row.category,row.work,row.mark);
  if(have)return false;
  const pos=Number((await db.get('SELECT MAX(position) p FROM timesheet_rows WHERE person=? AND week=?',person,week))?.p??0)+1;
  await db.run('INSERT INTO timesheet_rows(person,week,code,category,work,mark,source,reason,minutes_json,position,created_at,updated_at,updated_by,version,origin) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)',
   person,week,row.code,row.category,row.work,row.mark,row.source,row.reason,'[0,0,0,0,0,0,0]',pos,now(),now(),String(by||''),row.origin||'');
  return true;
 };
 // The person's own row, else 404; someone else's row is refused (403) unless the caller may see everyone.
// The Team calendar and the timesheet, both ways. The calendar keeps people by their name (team_timeoff.person).
 // · toCalendar: the days with Vacation, Sick or Time off hours become periods in the calendar (origin 'timesheet'),
 //   neighbouring days joined over weekends and holidays; days a hand entry of the same kind already covers are left
 //   to it. Only the calendar's 'timesheet' periods of that person are rewritten; hand entries are never touched.
 // · fromCalendar: a hand entry in the calendar fills 8:00 on its working days of the week, once per day (a day
 //   cleared afterwards stays cleared).
// "Same person" in Settings: a CEG One code and the code of the Team name, when they differ (OTM = OVP).
 const cleanAliases=text=>{const out_={};for(const line of String(text||'').split(/[\n,;]+/)){const m=line.trim().toUpperCase().match(/^([A-Z]{2,5})\s*[=→>-]+\s*([A-Z]{2,5})$/);if(m)out_[m[1]]=m[2];else if(line.trim())throw fail(400,`Write each pair as OTM = OVP: ${line.trim()}`);}return out_;};
 const aliases=async()=>{try{return JSON.parse(await store.meta('timesheet.aliases')||'{}');}catch{return {};}};
 const OFF_KIND={VACATION:'Vacation',SICK:'Sick leave',TIMEOFF:'Day off'};
 // A CEG One person is often known by initials (OAA) and the Team by the full name (Oleksandr Andriienko): the same
 // name, else the one Team name whose code (personCode) is theirs. None, or two with that code: no calendar link.
 const teamName=async person=>{const p=await db.get('SELECT name,display_name FROM people WHERE id=?',person);if(!p)return null;
  const names=[...new Set([...(await db.all('SELECT name FROM team_people ORDER BY name')),...(await db.all('SELECT DISTINCT person name FROM team_timeoff ORDER BY person')),...(await db.all('SELECT DISTINCT person name FROM team_assignments ORDER BY person'))].map(r=>r.name))];
  for(const n of [p.display_name,p.name].filter(Boolean)){const same=names.find(x=>x.toLowerCase()===String(n).toLowerCase());if(same)return same;}
  const alias=await aliases();
  for(const n of [p.display_name,p.name].filter(Boolean)){const own=personCode(n),code=alias[own]||own,hits=names.filter(x=>personCode(x)===code);if(hits.length===1)return hits[0];}
  return null;};
 const holidaySet=async()=>new Set((await db.all('SELECT day FROM team_holidays ORDER BY day')).map(h=>h.day));
 const weekday=d=>{const w=new Date(d+'T12:00:00').getDay();return w!==0&&w!==6;};
 async function toCalendar(person){const name=await teamName(person);if(!name)return;const off=await holidaySet();
  const rows=await db.all("SELECT code,week,minutes_json FROM timesheet_rows WHERE person=? AND code IN ('VACATION','SICK','TIMEOFF') ORDER BY week,id",person);
  const hand=await db.all("SELECT kind,start_day,end_day FROM team_timeoff WHERE person=? AND origin='' ORDER BY start_day,id",name);
  for(const [code,kind] of Object.entries(OFF_KIND)){
   const covered=d=>hand.some(h=>h.kind===kind&&h.start_day<=d&&d<=h.end_day);
   const days=[...new Set(rows.filter(r=>r.code===code).flatMap(r=>JSON.parse(r.minutes_json||'[]').map((m,i)=>m>0?addDays(r.week,i):null)).filter(d=>d&&!covered(d)))].sort();
   const ranges=[];for(const d of days){const last=ranges.at(-1);let gap=last&&addDays(last.end,1),join=!!last;
    while(join&&gap<d){if(weekday(gap)&&!off.has(gap))join=false;gap=addDays(gap,1);}
    if(join)last.end=d;else ranges.push({start:d,end:d});}
   const now_=await db.all("SELECT id,start_day,end_day FROM team_timeoff WHERE person=? AND kind=? AND origin='timesheet' ORDER BY start_day,id",name,kind);
   if(JSON.stringify(now_.map(x=>[x.start_day,x.end_day]))===JSON.stringify(ranges.map(x=>[x.start,x.end])))continue;
   await db.run("DELETE FROM team_timeoff WHERE person=? AND kind=? AND origin='timesheet'",name,kind);
   for(const x of ranges)await db.run("INSERT INTO team_timeoff(person,kind,start_day,end_day,note,version,updated_at,origin) VALUES(?,?,?,?,?,1,?,'timesheet')",name,kind,x.start,x.end,'From the timesheet',now());
   await store.log('live',null,'timeoff',JSON.stringify({action:'timesheet',after:{person:name,kind,start:ranges[0]?.start||'',end:ranges.at(-1)?.end||'',note:`From the timesheet: ${ranges.map(x=>x.start===x.end?x.start:x.start+' – '+x.end).join(', ')||'removed'}`}}));}
 }
 async function fromCalendar(person,week){const name=await teamName(person);if(!name)return;const end=addDays(week,6);
  const hand=await db.all("SELECT id,kind,start_day,end_day FROM team_timeoff WHERE person=? AND origin='' AND start_day<=? AND end_day>=? ORDER BY start_day,id",name,end,week);if(!hand.length)return;
  const key='timesheet.calendar.'+person;let done;try{done=new Set(JSON.parse(await store.meta(key)||'[]'));}catch{done=new Set();}
  const off=await holidaySet(),code=Object.fromEntries(Object.entries(OFF_KIND).map(([c,k])=>[k,c]));let changed=false;
  await db.tx(async()=>{for(const h of hand){if(!code[h.kind])continue;
   const r=await db.get(`SELECT ${COLS} FROM timesheet_rows WHERE person=? AND week=? AND code=? AND mark='' ORDER BY id`,person,week,code[h.kind]);if(!r)continue;
   const m=out(r).minutes;let fill=false;
   for(let i=0;i<7;i++){const d=addDays(week,i),k=h.id+':'+d;if(d<h.start_day||d>h.end_day||!weekday(d)||off.has(d)||done.has(k))continue;done.add(k);changed=true;if(!m[i]){m[i]=480;fill=true;}}
   if(fill){await db.run('UPDATE timesheet_rows SET minutes_json=?,updated_at=?,updated_by=?,version=version+1 WHERE id=?',JSON.stringify(m),now(),'calendar',r.id);
    await store.log('live',null,'timesheet',`Team calendar → timesheet of ${person}, week ${week}: ${h.kind} ${h.start_day} – ${h.end_day}`);}}
   if(changed)await store.setMeta(key,JSON.stringify([...done].slice(-500)));});
 }
 const mine=async(id,person,version)=>{const r=await one(id);if(!r)throw fail(404,'This row is no longer in the timesheet. Reload.');
  if(r.person!==person)throw fail(403,'This is not your timesheet.');if(version!=null&&Number(version)!==Number(r.version))throw fail(409,'This row was changed a moment ago (in another window?). Reload and try again.');return r;};
 const api={
  // A person's week; the two fixed rows are added the first time it is opened.
  async week(person,week){week=cleanWeek(week);person=String(person);
   const have=new Set((await db.all("SELECT code FROM timesheet_rows WHERE person=? AND week=? AND mark='' AND category=''",person,week)).map(r=>r.code));
   const missing=[...FIXED,OTHERS].filter(f=>!have.has(f.code));
   if(missing.length)await db.tx(async()=>{for(const f of missing)await insert(person,week,{...f,source:'',reason:''},person);});
   await fromCalendar(person,week);
   return (await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE person=? AND week=? ORDER BY position,id`,person,week)).map(out);
  },
  // Everyone's rows of a week (administrator).
  async team(week){week=cleanWeek(week);return (await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE week=? ORDER BY person,position,id`,week)).map(out);},
  async add(person,week,rows,by){week=cleanWeek(week);if(!Array.isArray(rows)||!rows.length)throw fail(400,'Choose at least one mark');if(rows.length>400)throw fail(400,'Too many rows at once');
   let clean;try{clean=rows.map(cleanRow);}catch(e){throw fail(400,e.message);}
   return db.tx(async()=>{let added=0;for(const r of clean)if(await insert(String(person),week,r,by))added++;
    if(added)await store.log('live',clean[0].code,'timesheet',`${by} added ${added} row${added>1?'s':''} to the timesheet of week ${week}: ${clean.slice(0,5).map(label).join('; ')}${clean.length>5?' …':''}`);
    return {added};});
  },
  // Vacation, Sick and Time off hours go to the Team calendar (see toCalendar).
  syncCalendar:person=>db.tx(()=>toCalendar(String(person))),
  async setHours(person,{id,version,day,minutes},by){day=Number(day);minutes=Math.round(Number(minutes));
   if(!(day>=0&&day<7))throw fail(400,'Unknown day');if(!(minutes>=0&&minutes<=24*60))throw fail(400,'A day has at most 24 hours');
   const period=await api.period();
   return db.tx(async()=>{const r=await mine(id,String(person),version),m=out(r).minutes,before=m[day];
    if(before!==minutes&&dayClosed(addDays(r.week,day),{period,person,editing:before>0}))throw fail(403,`Hours can be logged only for the last ${period.days} day${period.days===1?'':'s'}. Ask the administrator.`);
    m[day]=minutes;
    await db.run('UPDATE timesheet_rows SET minutes_json=?,updated_at=?,updated_by=?,version=version+1 WHERE id=?',JSON.stringify(m),now(),String(by||''),r.id);
    await store.log('live',isSpecial(r.code)?null:r.code,'timesheet',`${by} timesheet ${addDays(r.week,day)} · ${label(r)}: ${formatHours(before)||'0'} → ${formatHours(minutes)||'0'}`);
    if(OFF_KIND[r.code])await toCalendar(String(person));
    return out(await one(r.id));});
  },
  // The reminder: the last working day has less than 7 hours (work, vacation, sick, time off and others together).
  // Once a day per person, as a pop-up notice; only for people who keep a timesheet (have any row).
  async remind(person,{notices=null,holidays=[],today=localDay()}={}){person=String(person);
   if(!(await db.get('SELECT id FROM timesheet_rows WHERE person=? ORDER BY id LIMIT 1',person)))return null;
   const day=lastWorkday(today,holidays),week=weekStart(new Date(day+'T12:00:00')),i=(new Date(day+'T12:00:00').getDay()+6)%7;
   const rows=(await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE person=? AND week=? ORDER BY id`,person,week)).map(out);
   const minutes=rows.reduce((a,r)=>a+(r.minutes[i]||0),0);if(minutes>=420)return null;
   const key='timesheet.reminded.'+person;
   if(notices&&(await store.meta(key))!==today){await store.setMeta(key,today);
    await notices.add({to:person,kind:'timesheet',title:`Timesheet: ${formatHours(minutes)||'0'} of 7:00 on ${day}`,body:'Type the hours of that day in the Timesheet tab.'});}
   return {day,week,minutes};
  },
  async remove(person,{id,version},by){
   return db.tx(async()=>{const r=await mine(id,String(person),version);if(isSpecial(r.code))throw fail(400,'Vacation, Sick, Time off and Others stay in every week');
    if(await hasTimer(r.id))throw fail(400,'Stop the timer on this row first');
    if(total(out(r).minutes))throw fail(400,'Clear the hours of this row first');
    await db.run('DELETE FROM timesheet_rows WHERE id=?',r.id);
    await store.log('live',r.code,'timesheet',`${by} removed ${label(r)} from the timesheet of week ${r.week}`);return {ok:true};});
  },
  // The rows of the week before (not their hours), for people who work on the same marks week after week.
  async copyLast(person,week,by){week=cleanWeek(week);const prev=addDays(week,-7);
   const rows=(await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE person=? AND week=? ORDER BY position,id`,String(person),prev)).map(out).filter(r=>!isSpecial(r.code));
   if(!rows.length)throw fail(400,'Last week has no rows to copy');
   return api.add(person,week,rows,by);
  },
  // Marks of a project for the picker: each category of the Production Excel with its marks, their PDF status and
  // why a mark is the person's: Modeller (assigned), drew (the Windows owner of its drawn PDF) or checked (the
  // initials in the PDF name are the person's login, OVP).
  async marks(mode,code,person){
   if(!register)return {categories:[]};const reg=await register(mode,code).catch(()=>null);if(!reg?.rows)return {categories:[]};
   const mineNo=new Set(Object.entries(reg.assignments||{}).filter(([,a])=>a?.to===person).map(([no])=>no));
   const account=(await db.get('SELECT account FROM people WHERE id=?',String(person)))?.account||'',login=/\\/.test(account)?account.split('\\').pop().toUpperCase():'';
   const cats=new Map();
   for(const r of reg.rows){if(!r.mark)continue;const c='PRODUCTION-'+String(r.category||'OTHER').trim().toUpperCase();
    if(!cats.has(c))cats.set(c,new Map());const ms=cats.get(c);const m=ms.get(r.mark)||{mark:r.mark,status:'',mine:false,why:[]};
    if(!m.status&&r.pdf?.label)m.status=r.pdf.label;
    const why=[mineNo.has(r.controlNo)&&'Modeller',(r.pdf?.drawnBy?.id===person||(login&&r.pdf?.drawnBy?.login===login))&&'drew',(login&&String(r.pdf?.checker||'').toUpperCase()===login)&&'checked'].filter(Boolean);
    for(const w of why)if(!m.why.includes(w))m.why.push(w);m.mine=m.why.length>0;ms.set(r.mark,m);}
   return {categories:[...cats].map(([name,ms])=>({name,marks:[...ms.values()].sort((a,b)=>a.mark.localeCompare(b.mark,undefined,{numeric:true}))}))};
  },
  // The week as an Excel file, in the agreed order (public/timesheet.js exportBlocks).
  // A wrong work: rows ({id,version}) of one category move to another work (Drawing → Update, …). A row that already
  // exists under the new work takes the hours (a day keeps at most 24 h) and the moved row goes; the events log says so.
  async changeWork(person,{rows:list,work,source,reason},by){person=String(person);
   if(!Array.isArray(list)||!list.length||list.length>500)throw fail(400,'Choose the rows');
   return db.tx(async()=>{let moved=0,merged=0;
    for(const x of list){const r=await mine(x?.id,person,x?.version);if(isSpecial(r.code))throw fail(400,'Vacation, Sick, Time off and Others have no work to change');
     if(await hasTimer(r.id))throw fail(400,'Stop the timer on this row first');
     if(r.mark&&noMarks(work))throw fail(400,`${work.toLowerCase()} is on a whole category, without marks`);
     const to=cleanRow({code:r.code,category:r.category,work,mark:r.mark,source,reason});if(to.work===r.work&&to.source===r.source&&to.reason===r.reason)continue;
     const have=to.work===r.work?null:await db.get(`SELECT ${COLS} FROM timesheet_rows WHERE person=? AND week=? AND code=? AND category=? AND work=? AND mark=?`,person,r.week,r.code,r.category,to.work,to.mark);
     if(have){const a=out(have).minutes,b=out(r).minutes,m=a.map((v,i)=>Math.min(24*60,v+b[i]));
      await db.run('UPDATE timesheet_rows SET minutes_json=?,source=?,reason=?,updated_at=?,updated_by=?,version=version+1 WHERE id=?',JSON.stringify(m),to.source||have.source,to.reason||have.reason,now(),String(by||''),have.id);
      await db.run('DELETE FROM timesheet_rows WHERE id=?',r.id);merged++;}
     else{await db.run('UPDATE timesheet_rows SET work=?,mark=?,source=?,reason=?,updated_at=?,updated_by=?,version=version+1 WHERE id=?',to.work,to.mark,to.source,to.reason,now(),String(by||''),r.id);moved++;}
     await store.log('live',r.code,'timesheet',`${by} timesheet ${r.week} · ${label(r)}: work ${r.work} → ${to.work}${to.source?' ('+to.source+')':''}${have?', hours added to the existing row':''}`);}
    return {moved,merged};});
  },
  // Rows from the drawing PDFs (Activity events): a new PDF → Drawing for whoever saved it (the Windows owner of the
  // file), a PDF in UKR Redmarks → Check for the checker of its name (_OVP), a replaced PDF → Update for whoever saved
  // it, who then chooses what it came through. No hours: the person types them. Added once (the row key is unique);
  // a row removed by the person comes back only with a new event. personOf(login or initials) → person id or null.
  async autoFromDrawings(code,events,reg,{personByLogin=async()=>null,personByHandle=async()=>null}={}){
   const rows=new Map();for(const r of reg?.rows||[])if(r.mark&&!rows.has(r.mark))rows.set(r.mark,r);let added=0;
   // A file in a watched folder (e.folder, any file), for whoever saved it (e.savedBy), one row without marks:
   // ~Plates → Drawing (Update when changed) on Plates; REVIT_Assemblies → Revit support on Erection · Details.
   for(const e of events||[]){const plate=e.folder==='plates'||!!e.plate,asm=e.folder==='assemblies',r=plate||asm?null:rows.get(e.mark);
    const work=asm?(e.kind==='checked'?null:'REVIT SUPPORT'):{new:'DRAWING',updated:'UPDATE',checked:'CHECK'}[e.kind];if(!work)continue;
    let person=null;
    if(e.kind==='checked'){person=e.checker?await personByHandle(e.checker):null;
     // A check file in ~Plates whose initials are nobody known: whoever saved it.
     if(!person&&plate&&e.own){const by=e.savedBy;person=by?.id||(by?.login?await personByLogin(by.login):null);}}
    else{const by=plate||asm?e.savedBy:r?.pdf?.drawnBy;person=by?.id||(by?.login?await personByLogin(by.login):null);}
    if(!person)continue;
    const category=asm?'ERECTION-DETAILS':plate?'PRODUCTION-PLATES':'PRODUCTION-'+String(e.category||r?.category||'OTHER').trim().toUpperCase(),mark=plate||asm?'':e.mark,day=new Date(e.at||Date.now()),week=weekStart(day);
    if(await insert(String(person),week,{code,category,work,mark,source:'',reason:'',origin:'auto'},'CEG One')){added++;
     await store.log('live',code,'timesheet',`CEG One timesheet ${week} · ${code} ${category} ${work} ${e.mark}: added for ${person} from the PDF (${e.kind})`);}
    // The same row already there from the assignment: it now comes from the PDF too (marked auto, hours kept).
    else if((await db.run("UPDATE timesheet_rows SET origin='auto',updated_at=?,version=version+1 WHERE person=? AND week=? AND code=? AND category=? AND work=? AND mark=? AND origin='assigned'",now(),String(person),week,code,category,work,mark))?.changes){added++;
     await store.log('live',code,'timesheet',`CEG One timesheet ${week} · ${code} ${category} ${work} ${e.mark}: the PDF of ${person} (${e.kind}), the row from the assignment kept`);}}
   return {added};
  },
  // Rows from the Modeller column: a mark assigned to someone → a Drawing row for that person in the week it was
  // assigned, without hours; a mark of the Plates Excel → one Drawing row on Plates, without marks. Taken off them (and
  // nothing of it left theirs: no control number of that mark, no plate at all) → their rows that came from an
  // assignment and still have no hours go away; rows with hours stay. rows / plates: the Production and Plates Excel
  // rows (the category of each mark). The result of elementFiles.assign: {to, changed:[{key, mark, before}]}.
  async autoFromAssignment(code,{to,changed},{rows=[],plates=[],at=new Date()}={}){
   const cats=new Map();for(const r of rows||[])if(r?.mark&&!cats.has(r.mark))cats.set(r.mark,r.category);
   const plate=new Set((plates||[]).map(r=>r?.mark).filter(m=>m&&!cats.has(m)));
   const week=weekStart(new Date(at)),PLATES='PRODUCTION-PLATES';
   const target=m=>plate.has(m)?{category:PLATES,mark:''}:{category:'PRODUCTION-'+String(cats.get(m)||'OTHER').trim().toUpperCase(),mark:m};
   const still=async(person,t)=>t.mark?!!await db.get('SELECT item FROM element_assignments WHERE code=? AND mark=? AND assignee=?',code,t.mark,person)
    :(await db.all('SELECT mark FROM element_assignments WHERE code=? AND assignee=? ORDER BY item',code,person)).some(r=>plate.has(r.mark));
   const targets=new Map();for(const c of changed||[]){if(!c.mark)continue;const t=target(c.mark),k=t.category+'|'+t.mark;
    if(!targets.has(k))targets.set(k,{...t,before:new Set()});if(c.before&&c.before!==to)targets.get(k).before.add(c.before);}
   let added=0,removed=0;
   return db.tx(async()=>{
    for(const t of targets.values()){const what=`${code} ${t.category} DRAWING${t.mark?' '+t.mark:''}`;
     if(to&&await insert(String(to),week,{code,category:t.category,work:'DRAWING',mark:t.mark,source:'',reason:'',origin:'assigned'},'CEG One')){added++;
      await store.log('live',code,'timesheet',`CEG One timesheet ${week} · ${what}: added for ${to} (assigned as modeller)`);}
     for(const before of t.before){if(await still(before,t))continue;
      for(const r of (await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE person=? AND code=? AND category=? AND mark=? AND origin='assigned' ORDER BY id`,before,code,t.category,t.mark)).map(out)){
       if(total(r.minutes))continue;await db.run('DELETE FROM timesheet_rows WHERE id=?',r.id);removed++;
       await store.log('live',code,'timesheet',`CEG One timesheet ${r.week} · ${label(r)}: removed for ${before} (no longer the modeller, no hours)`);}}}
    return {added,removed};});
  },
  // The summary sheet of a project: every mark of the Production Excel by category with its PDF status, who drew it
  // (the Windows owner of its PDF, else whoever logged the most Drawing hours), who checked it (the initials in the PDF
  // name, else the most Check hours) and the hours of each work from everyone's timesheet; categories and works
  // without marks (Erection, Coordination) as lines of their own; what updates and revisions came through.
  async summary(mode,code){code=String(code||'');if(!/^\d{5}$/.test(code))throw fail(400,'Choose a project');
   const reg=register?await register(mode,code).catch(()=>null):null;
   const rows=(await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE code=? ORDER BY week,position,id`,code)).map(out);
   const people=new Map((await db.all('SELECT id,name FROM people ORDER BY id')).map(p=>[p.id,p.name]));
   const short=id=>id?personCode(people.get(id)||id):'';
   const cats=new Map(),cat=(name,stage)=>{if(!cats.has(name))cats.set(name,{name,stage,marks:new Map(),lines:new Map()});return cats.get(name);};
   const markOf=(c,mark)=>{if(!c.marks.has(mark))c.marks.set(mark,{mark,status:'',drew:'',checked:'',drewBy:'',checkedBy:'',hours:{},sources:{},people:{}});return c.marks.get(mark);};
   for(const r of reg?.rows||[]){if(!r.mark)continue;const c=cat('PRODUCTION-'+String(r.category||'OTHER').trim().toUpperCase(),'PRODUCTION'),m=markOf(c,r.mark);
    if(!m.status&&r.pdf?.label)m.status=r.pdf.label;
    if(!m.drew&&r.pdf?.drawnBy)m.drew=r.pdf.drawnBy.id?short(r.pdf.drawnBy.id):r.pdf.drawnBy.login||'';
    if(!m.checked&&r.pdf?.checker)m.checked=String(r.pdf.checker).toUpperCase();}
   const sources={};
   for(const r of rows){if(isSpecial(r.code))continue;const t=total(r.minutes);const stage=/^ERECTION/.test(r.category)?'ERECTION':'PRODUCTION',c=cat(r.category,stage);
    if(needsSource(r.work)&&r.source&&t){sources[r.source]=(sources[r.source]||0)+1;}
    if(!r.mark){const l=c.lines.get(r.work)||{work:r.work,minutes:0,people:{}};l.minutes+=t;if(t)l.people[short(r.person)]=(l.people[short(r.person)]||0)+t;c.lines.set(r.work,l);continue;}
    const m=markOf(c,r.mark);m.hours[r.work]=(m.hours[r.work]||0)+t;
    if(t){const k=r.work+'|'+r.person;m.people[k]=(m.people[k]||0)+t;}
    if(r.source&&t){(m.sources[r.work]||=new Set()).add(r.source);}}
   const most=(m,work)=>{let best='',n=0;for(const [k,v] of Object.entries(m.people)){const [w,p]=k.split('|');if(w===work&&v>n){n=v;best=p;}}return best?short(best):'';};
   const order=n=>n.startsWith('ERECTION')?0:1; // Erection first, then Production
   const out_=[...cats.values()].sort((a,b)=>order(a.name)-order(b.name)).map(c=>{
    const marks=[...c.marks.values()].map(m=>{const inWork=!m.status&&Object.values(m.hours).some(Boolean);
     // No PDF yet: whoever logs the hours is drawing it now (in work), not "drew".
     const anyone=Object.entries(m.people).sort((a,b)=>b[1]-a[1])[0]?.[0].split('|')[1];
     return {mark:m.mark,status:m.status,drew:m.status?m.drew||most(m,'DRAWING'):'',checked:m.status?m.checked||most(m,'CHECK'):'',inWork:inWork?most(m,'DRAWING')||short(anyone):'',
      who:Object.entries(m.people).map(([k,v])=>{const [w,p]=k.split('|');return {person:short(p),work:w,minutes:v};}).sort((a,b)=>b.minutes-a.minutes),
      hours:m.hours,sources:Object.fromEntries(Object.entries(m.sources).map(([w,s])=>[w,[...s]])),total:Object.values(m.hours).reduce((a,b)=>a+b,0)};})
     .sort((a,b)=>String(a.mark).localeCompare(String(b.mark),undefined,{numeric:true}));
    const lines=[...c.lines.values()].map(l=>{const who=Object.entries(l.people).sort((a,b)=>b[1]-a[1]);return {work:l.work,minutes:l.minutes,people:who.map(([p])=>p),who:who.map(([person,minutes])=>({person,minutes}))};});
    const hours=marks.reduce((a,m)=>a+m.total,0)+lines.reduce((a,l)=>a+l.minutes,0);
    return {name:c.name,stage:c.stage,marks,lines,count:marks.length,drawn:marks.filter(m=>m.status&&m.status!=='No PDF').length,checked:marks.filter(m=>m.checked).length,hours};});
   const all=out_.flatMap(c=>c.marks);
   return {code,categories:out_,totals:{marks:all.length,drawn:out_.reduce((a,c)=>a+c.drawn,0),checked:out_.reduce((a,c)=>a+c.checked,0),hours:out_.reduce((a,c)=>a+c.hours,0),
    updates:all.filter(m=>m.hours.UPDATE).length,revisions:all.filter(m=>m.hours.REVISION).length},sources};
  },
  // The history of one mark (or a category line with mark ''): the hours of each day, who and which work, and every
  // change typed (from the audit log), newest first.
  async history(code,category,mark){code=String(code||'');category=String(category||'');mark=String(mark||'');
   if(!/^\d{5}$/.test(code)||!category)throw fail(400,'Choose a mark');
   const people=new Map((await db.all('SELECT id,name FROM people ORDER BY id')).map(p=>[p.id,p.name]));
   const rows=(await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE code=? AND category=? AND mark=? ORDER BY week,id`,code,category,mark)).map(out);
   const days=[];for(const r of rows)r.minutes.forEach((m,i)=>{if(m)days.push({day:addDays(r.week,i),person:personCode(people.get(r.person)||r.person),name:people.get(r.person)||r.person,work:r.work,minutes:m,source:r.source||'',reason:r.reason||'',auto:r.origin==='auto'||r.origin==='assigned'});});
   days.sort((a,b)=>b.day.localeCompare(a.day)||a.person.localeCompare(b.person));
   const esc_=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),head=`${esc_(code)} ${esc_(category)} [A-Z/ ]+?`;
   // "… 26545 PRODUCTION-COL DRAWING C-1: 0 → 2:00", "… DRAWING: 8:00 split over 3 marks (C-1, C-2, C-3)", rows added.
   const one=new RegExp(mark?`${head} ${esc_(mark)}(:|;|$| from)`:`${head}(:|;|$| from)`),split=mark?new RegExp(`${head}: .* split over .*[(, ]${esc_(mark)}[,)]`):null;
   const hit=x=>one.test(x)||!!split?.test(x);
   const changes=(await db.all("SELECT at,message,actor FROM events WHERE code=? AND kind='timesheet' AND message LIKE ? ORDER BY id DESC LIMIT 300",code,`%${category}%`)).filter(e=>hit(String(e.message))).slice(0,100).map(e=>({at:e.at,text:e.message}));
   return {code,category,mark,days,changes,total:days.reduce((a,d)=>a+d.minutes,0)};
  },
  aliases,
  async setAliases(text,by){const a=cleanAliases(text);await store.setMeta('timesheet.aliases',JSON.stringify(a));
   await store.log('live',null,'timesheet',`${by} timesheet: same person in the Team calendar ${Object.entries(a).map(([k,v])=>k+' = '+v).join(', ')||'none'}`);return a;},
  // The time log period (see dayClosed): kept in meta, set by the administrator.
  async period(){try{return cleanPeriod(JSON.parse(await store.meta('timesheet.period')||'{}'));}catch{return cleanPeriod({});}},
  async setPeriod(value,by){const p=cleanPeriod(value);await store.setMeta('timesheet.period',JSON.stringify(p));
   await store.log('live',null,'timesheet',`${by} timesheet period: ${p.days==null?'no limit':`last ${p.days} day(s)`}${p.applyOnEdit?', also for changes':''}${p.exclude.length?`, not for ${p.exclude.join(', ')}`:''}`);return p;},
  // Timers: as many as a person needs, on rows of this week, only one of them running: starting another, or going on with
  // another, pauses the one before. They run on the server, so they go on with the tab or browser closed; the paused time
  // is not counted; stopping one adds its minutes to the row's day it was first started on.
  // timer: the running (or last paused) one, with the others, paused, in `others`; null when there is none.
  async timer(person){const [t,...rest]=await timersOf(person);if(!t)return null;return {...await timerOut(t),others:await Promise.all(rest.map(timerOut))};},
  async pauseTimer(person,by){
   return db.tx(async()=>{const t=await timerOn(person);
    if(t.paused_at)return api.timer(person);
    await db.run('UPDATE timesheet_timers SET paused_at=?,banked_ms=? WHERE person=?',now(),elapsed(t),String(person));
    await timerLog(t.row_id,by,'paused the timer');return api.timer(person);});
  },
  // id: the row of the timer to go on with; without it, the current one.
  async resumeTimer(person,by,{id}={}){
   return db.tx(async()=>{const t=await timerOn(person,id);if(!t.paused_at)return api.timer(person);
    await goOn(person,t,by);return api.timer(person);});
  },
  async startTimer(person,{id},by){
   return db.tx(async()=>{const r=await mine(id,String(person),null);
    if(r.week!==weekStart())throw fail(400,'The timer runs on a row of this week');
    const all=await timersOf(person),have=all.find(t=>Number(t.row_id)===Number(r.id));
    if(have){if(have.paused_at)await goOn(person,have,by);return api.timer(person);}
    const before=await setAside(person);
    await db.run('INSERT INTO timesheet_timers(person,row_id,started_at) VALUES(?,?,?)',String(person),r.id,now());
    await timerLog(r.id,by,'started the timer',before);return api.timer(person);});
  },
  // id: the row of the timer to stop; without it, the current one. The others stay paused.
  async stopTimer(person,by,{id}={}){
   return db.tx(async()=>{const t=await timerOn(person,id),{added,row}=await finish(person,t,by);return {added,...(row?{row}:{}),timer:await api.timer(person)};});
  },
  // At midnight every timer stops by itself and its time goes to the day it was started on. A forgotten one counts up to
  // that midnight, also when the app was off then and this runs later. One that was used today is left for tonight.
  async stopNight(at=new Date()){
   const today=localDay(at),due=t=>localDay(new Date(t.paused_at||t.run_at||t.started_at))<today;let n=0;
   const all=async()=>[...(await db.all('SELECT DISTINCT person FROM timesheet_timers ORDER BY person')),...(await db.all('SELECT DISTINCT person FROM timesheet_timers_aside ORDER BY person'))].map(r=>r.person);
   for(const person of new Set(await all()))await db.tx(async()=>{for(const t of (await timersOf(person)).filter(due)){
    const night=new Date(t.run_at||t.started_at);night.setHours(24,0,0,0);await finish(person,t,'CEG One (midnight)',night.getTime());n++;}});
   return n;
  },
  // A month: the rows of its weeks, one per line with minutes per week (days of the month only).
  async month(person,month){const weeks=monthWeeks(month);for(const w of weeks)await api.week(person,w.week);
   const rows=(await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE person=? AND week IN (${weeks.map(()=>'?').join(',')}) ORDER BY week,position,id`,String(person),...weeks.map(w=>w.week))).map(out);
   return {weeks,rows:foldMonth(rows,month)};},
  async teamMonth(month){const weeks=monthWeeks(month);
   const rows=(await db.all(`SELECT ${COLS} FROM timesheet_rows WHERE week IN (${weeks.map(()=>'?').join(',')}) ORDER BY person,week,position,id`,...weeks.map(w=>w.week))).map(out);
   return {weeks,rows:foldMonth(rows,month)};},
  // The week (columns: days) or month (columns: its weeks) as an Excel file, in the agreed order (exportBlocks).
  async exportWeek(week,{person=null}={}){week=cleanWeek(week);
   const rows=person?await api.week(person,week):await api.team(week);
   return sheet(`Timesheet · week ${week}`,DAYS.map((d,i)=>{const x=addDays(week,i);return `${d} ${x.slice(8)}.${x.slice(5,7)}`;}),rows);
  },
  async exportMonth(month,{person=null}={}){const {weeks,rows}=person?await api.month(person,month):await api.teamMonth(month);
   return sheet(`Timesheet · ${month}`,weeks.map(w=>`${w.from.slice(8)}–${w.to.slice(8)}.${w.to.slice(5,7)}`),rows);
  },
  PROJECT_PREFIX,
 };
 async function sheet(title,labels,rows){
  const people=await db.all('SELECT id,name FROM people ORDER BY id'),h=m=>m?Math.round(m/60*100)/100:'',n=labels.length,blank=s=>Array.from({length:n},()=>({v:'',s}));
  const out=[[{v:title,s:'b'}],[{v:'Project',s:'head'},{v:'Code',s:'head'},{v:'Work',s:'head'},{v:'Category',s:'head'},...labels.map(v=>({v,s:'head'})),{v:'Total',s:'head'}]];
  for(const p of exportBlocks(rows,people,n)){
   out.push([{v:p.name,s:'name'},{v:p.code,s:'code'},{v:'',s:'name'},{v:'',s:'name'},...blank('name'),{v:'',s:'name'}]);
   for(const l of p.work)out.push([{v:l.project,s:'cell'},{v:p.code,s:'code'},{v:l.work,s:'cell'},{v:l.category,s:'cell'},...l.minutes.map(m=>({v:h(m),s:'num'})),{v:h(total(l.minutes)),s:'num'}]);
   for(const o of p.off)out.push([{v:o.label,s:'vac'},{v:p.code,s:'code'},{v:'',s:'vac'},{v:'',s:'vac'},...o.minutes.map(m=>({v:h(m),s:'vac'})),{v:h(total(o.minutes)),s:'vac'}]);
   out.push([{v:'OTHERS',s:'oth'},{v:p.code,s:'code'},{v:OTHERS.work,s:'oth'},{v:'',s:'oth'},...p.others.map(m=>({v:h(m),s:'oth'})),{v:h(total(p.others)),s:'oth'}]);
   out.push([{v:'',s:'cell'},{v:'SUM',s:'code'},{v:'',s:'cell'},{v:`Total hours for ${p.code}`,s:'b'},...p.sum.map(m=>({v:h(m),s:'bnum'})),{v:h(total(p.sum)),s:'bnum'}]);
  }
  return writeWorkbook([{name:'Timesheet',rows:out,widths:[22,8,34,34,...labels.map(()=>10),9]}]);
 }
 return api;
}
export {weekStart};
