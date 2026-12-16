// Activity tab: what happened to the drawing PDFs of each project, found by comparing the ~Production folder with what
// CEG One saw there last time (the share is only read, never written).
//  new      a mark of the Production Excel whose PDF is seen for the first time;
//  updated  a mark seen before whose PDF in Drawn or UKR Redmarks was replaced (other size or time) or got another file;
//  checked  a new PDF of the mark in UKR Redmarks, a second check too (the checker is the "_OOM" at the end of its name).
// The first look at a project only remembers what is there: nothing that existed before CEG One looked is called new.
// Who saved it is the Windows owner of the file (saved_by). Only when the share does not tell: whoever logged the most
// time on the mark's element task in Zoho (checking steps left out).
import {markKey,drawingStages,checkerOf} from './drawings.mjs';
import {minutes} from './time-logs.mjs';

const watched=new Set(['drawn','ukr']);

// What changed between the last snapshot and the files found now. previous: [{path,mark,status,size,modified}];
// current: [{path,mark,category,status,size,modified,checker}]. Returns events [{mark,category,kind,path,checker,at}].
// In the plates folder a check is a file in a Redmarks folder or with the checker's initials at the end of its name
// (SPP412-ovv.pdf → OVV). A plate changed within a day of a check of it is that check too (the checker marked the
// drawn PDF up in place: Windows keeps the first saver as its owner, so it is not their update). files: the folder's
// files [{path, name, modified, savedBy}]. Returns f → {checker, own} for a check, else null.
export function plateChecks(files){
 const stem=f=>f.name.replace(/\.[^.]+$/,'');
 const base=f=>{const n=stem(f),c=checkerOf(n);return markKey(c?n.replace(new RegExp('[^A-Za-z0-9]*'+c+'$','i'),''):n);};
 const isCheck=f=>!!checkerOf(stem(f))||/(^|\/)[^/]*redmarks?[^/]*\//i.test(f.path);
 const checks=(files||[]).filter(isCheck).map(f=>({key:base(f),checker:checkerOf(stem(f))||f.savedBy?.login||'',at:Date.parse(f.modified||0)}));
 return f=>{if(isCheck(f))return {checker:checkerOf(stem(f))||f.savedBy?.login||'',own:true};
  const k=base(f),t=Date.parse(f.modified||0),c=checks.find(x=>x.key===k&&Math.abs(x.at-t)<=86400000);
  return c?{checker:c.checker,own:false}:null;};
}
export function diffDrawings(previous,current,now=new Date().toISOString()){
 const before=new Map(previous.map(p=>[p.path,p])),seenMarks=new Set(previous.map(p=>markKey(p.mark)));
 const byMark=new Map();for(const f of current){const k=markKey(f.mark);if(!byMark.has(k))byMark.set(k,[]);byMark.get(k).push(f);}
 const events=[],at=f=>f.modified||now;
 for(const [k,files] of byMark){
  const add=(kind,f)=>{if(!events.some(e=>markKey(e.mark)===k&&e.kind===kind))events.push({mark:f.mark,category:f.category||'',kind,path:f.path,checker:f.checker||'',at:at(f)});};
  const checked=files.filter(f=>f.status==='ukr').sort((a,b)=>String(b.modified).localeCompare(String(a.modified)))[0];
  if(!seenMarks.has(k)){
   const first=[...files].sort((a,b)=>(drawingStages[a.status]?.rank||9)-(drawingStages[b.status]?.rank||9))[0];
   if(files.some(f=>watched.has(f.status)))add('new',files.find(f=>f.status==='drawn')||first);
   if(checked)add('checked',checked);
   continue;
  }
  for(const f of files){
   if(!watched.has(f.status))continue;const p=before.get(f.path);
   if(!p){add(f.status==='drawn'?'updated':'checked',f);continue;}
   if(Number(p.size)!==Number(f.size||0)||String(p.modified||'')!==String(f.modified||''))add('updated',f);
  }
 }
 return events;
}

// The Zoho person who drew each mark: most minutes logged on the element's root task ("26535_T-010") and its subtasks,
// checking subtasks (names ending with a "checked" suffix of the ticket mapping, "_CHECK") left out. With checking=true:
// who logged the most on the checking subtasks instead. Map markKey (project prefix dropped) → name.
export function drawersByMark(tasks,logs,mapping={},checking=false){
 const listIds=(mapping.ticketTasklistIds||[]).map(String),checkSuffixes=(mapping.ticketSteps?.checked?.suffixes||[]).map(s=>String(s).toUpperCase());
 const roots=tasks.filter(t=>(!listIds.length||listIds.includes(String(t.tasklist?.id)))&&(t.depth===0||(t.depth==null&&!t.parental_info?.parent_task_id)));
 const owner=new Map();for(const r of roots)owner.set(String(r.id),String(r.id));
 for(const t of tasks){const parent=String(t.parental_info?.parent_task_id||'');if(!owner.has(parent))continue;const isCheck=checkSuffixes.some(s=>String(t.name||'').trim().toUpperCase().endsWith(s));if(isCheck===checking)owner.set(String(t.id),parent);}
 if(checking)for(const r of roots)owner.delete(String(r.id));
 const sums=new Map();
 for(const log of logs){const root=owner.get(String(log.module_detail?.id||''));const name=String(log.owner?.name||'').trim();if(!root||!name)continue;
  let m=0;try{m=minutes(log.log_hour||log.hours);}catch{continue;}
  if(!sums.has(root))sums.set(root,new Map());const per=sums.get(root);per.set(name,(per.get(name)||0)+m);}
 const out=new Map();
 for(const r of roots){const per=sums.get(String(r.id));if(!per)continue;const top=[...per].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];out.set(markKey(String(r.name).replace(/^\d{5}_/,'')),top[0]);}
 return out;
}

// onEvents(code,events,register): after new events are saved (Timesheet adds its rows from them).
export function createActivity({store,elementFiles,catalog,whoDrew,checkerName,onEvents=null,everyMs=10*60000}){
 const {db}=store,lastScan=new Map();let running=null;
 const baselineKey=code=>'activity.baseline.'+code;
 // Watched folders: any file, new or changed, is an event (the file name as its mark) with who saved it, kept in
 // drawing_seen as "<key>:<path>" apart from the drawings. The first look at a folder is its baseline (no events), so
 // what is already there does not all come up as new. folder: the event's e.folder, read by the timesheet.
 // · plates: ~Production\~Plates (since 14 Dec 2026) → Plates rows.
 // · assemblies: REVIT MODEL\REVIT_Assemblies (since 14 Dec 2026) → Erection · Details · Revit support rows.
 const WATCHED=[{key:'plates',meta:'activity.plates.',category:'Plates',list:'plateFolder'},{key:'assemblies',meta:'activity.assemblies.',category:'Revit assemblies',list:'assemblyFolder'}];
 async function scanFolder(code,w){
  if(!elementFiles[w.list])return [];const pf=await elementFiles[w.list](code);if(!pf.available||!pf.folder)return [];
  const now=new Date().toISOString(),prefix=w.key+':';
  return db.tx(async()=>{
   const previous=new Map((await db.all("SELECT path,size,modified FROM drawing_seen WHERE code=? AND path LIKE ? ORDER BY path",code,prefix+'%')).map(p=>[p.path,p]));
   const first=!(await store.meta(w.meta+code)),events=[],keep=new Set(),check=w.key==='plates'?plateChecks(pf.files):()=>null;
   for(const f of pf.files){const path=prefix+f.path,p=previous.get(path),mark=f.name.replace(/\.[^.]+$/,'');keep.add(path);
    const kind=!p?'new':Number(p.size)!==Number(f.size||0)||String(p.modified||'')!==String(f.modified||'')?'updated':'';
    if(kind&&!first){const c=check(f),e={mark,category:w.category,kind:c?'checked':kind,path:f.path,checker:c?.checker||'',own:!!c?.own,at:f.modified||now,folder:w.key,plate:w.key==='plates',savedBy:f.savedBy||null};
     await db.insert('INSERT INTO drawing_events(code,mark,category,kind,path,checker,at,detected_at,saved_by) VALUES(?,?,?,?,?,?,?,?,?)',code,e.mark,e.category,e.kind,e.path,e.checker,e.at,now,e.savedBy?.login||'');events.push(e);}
    await db.run('INSERT INTO drawing_seen(code,path,mark,status,size,modified,seen_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code,path) DO UPDATE SET mark=excluded.mark,status=excluded.status,size=excluded.size,modified=excluded.modified,seen_at=excluded.seen_at',code,path,mark,w.key,f.size||0,f.modified,now);}
   for(const p of previous.keys())if(!keep.has(p))await db.run('DELETE FROM drawing_seen WHERE code=? AND path=?',code,p);
   if(first)await store.setMeta(w.meta+code,now);
   return events;});
 }
 // Who saved the drawings of the events that do not say it yet: the new ones, and older ones (90 days, as far back as the
 // tab goes) while that very file, by its time, is still there or was moved to another folder (not a checker's copy).
 async function nameSavers(code,current){
  if(!elementFiles.savers)return;
  const open=await db.all("SELECT id,mark,path,at FROM drawing_events WHERE code=? AND saved_by='' AND kind<>'checked' AND at>=? ORDER BY id",code,new Date(Date.now()-90*86400000).toISOString());
  if(!open.length)return;
  const pick=open.map(e=>{const same=current.filter(f=>f.modified===e.at&&markKey(f.mark)===markKey(e.mark));
   return [e,same.find(f=>f.path===e.path)||same.find(f=>!f.checker&&!/redmark/i.test(f.path))];}).filter(x=>x[1]);
  const who=await elementFiles.savers(code,[...new Map(pick.map(([,f])=>[f.path,f])).values()]);
  for(const [e,f] of pick)if(who[f.path])await db.run('UPDATE drawing_events SET saved_by=? WHERE id=?',who[f.path],e.id);
 }
 // Looks at one project's folders and records what changed: the drawing PDFs (with a Production Excel), the watched folders.
 async function scan(code){
  const reg=await elementFiles.register('live',code).catch(()=>null);lastScan.set(code,Date.now());
  // The drawings: only for a project with a Production Excel and a ~Production folder. The watched folders: every project.
  let result={code,skipped:true,events:[]};
  if(reg?.file&&reg.drawings?.available){
   const current=[],marks=new Set();
   for(const r of reg.rows){const k=markKey(r.mark);if(!k||marks.has(k)||!r.pdf)continue;marks.add(k);
    for(const l of r.pdf.locations)current.push({path:l.path,mark:r.mark,category:r.category||'',status:l.status,size:l.size||0,modified:l.modified||null,checker:l.checker||''});}
   const now=new Date().toISOString();
   result=await db.tx(async()=>{
    const previous=await db.all("SELECT path,mark,status,size,modified FROM drawing_seen WHERE code=? AND path NOT LIKE 'plates:%' AND path NOT LIKE 'assemblies:%' ORDER BY path",code);
    const first=!(await store.meta(baselineKey(code)));
    const events=first?[]:diffDrawings(previous,current,now);
    for(const e of events)await db.insert('INSERT INTO drawing_events(code,mark,category,kind,path,checker,at,detected_at,saved_by) VALUES(?,?,?,?,?,?,?,?,?)',code,e.mark,e.category,e.kind,e.path,e.checker,e.at,now,'');
    const keep=new Set(current.map(f=>f.path));
    for(const p of previous)if(!keep.has(p.path))await db.run('DELETE FROM drawing_seen WHERE code=? AND path=?',code,p.path);
    for(const f of current)await db.run('INSERT INTO drawing_seen(code,path,mark,status,size,modified,seen_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code,path) DO UPDATE SET mark=excluded.mark,status=excluded.status,size=excluded.size,modified=excluded.modified,seen_at=excluded.seen_at',code,f.path,f.mark,f.status,f.size,f.modified,now);
    if(first)await store.setMeta(baselineKey(code),now);
    return {code,baseline:first,events,files:current.length};
   });
   await nameSavers(code,current).catch(e=>console.error('Activity › who saved, '+code+':',e.message));
  }
  const all=[...result.events];
  for(const w of WATCHED)all.push(...await scanFolder(code,w).catch(e=>{console.error('Activity › '+w.key+' of '+code+':',e.message);return [];}));
  if(onEvents&&all.length)try{await onEvents(code,all,reg);}catch(e){console.error('Activity → timesheet:',e.message);}
  return {...result,events:all.length};
 }
 // Every project, one after another.
 async function scanAll(){
  if(running)return running;
  // Every project of the app: the drawings where there is a Production Excel, the watched folders everywhere.
  running=(async()=>{const codes=(await catalog()).map(p=>String(p[0])).sort();
   const out=[];for(const c of codes){try{out.push(await scan(c));}catch(e){out.push({code:c,error:e.message});}}return out;})().finally(()=>{running=null;});
  return running;
 }
 return {
  scan,scanAll,
  // Events of the last `days` days (all projects or one), newest first, with who did it.
  async list({days=7,code=''}={}){
   const since=new Date(Date.now()-Math.max(1,Math.min(90,Number(days)||7))*86400000).toISOString();
   // Folders not looked at for 2 minutes are looked at again first, so the tab is current when opened.
   const stale=Date.now()-Math.max(...[...lastScan.values()],0)>120000;if(stale)await scanAll();
   const rows=await db.all(`SELECT id,code,mark,category,kind,path,checker,at,saved_by FROM drawing_events WHERE at>=?${code?' AND code=?':''} ORDER BY at DESC,id DESC`,...(code?[since,code]:[since]));
   const names=new Map((await catalog()).map(p=>[p[0],p[1]])),drawers=new Map(),checkers=new Map();
   const events=[];
   for(const r of rows.slice(0,2000)){
    if(!drawers.has(r.code))drawers.set(r.code,await whoDrew(r.code).catch(()=>new Map()));
    let who='';
    const person=async key=>{if(!checkers.has(key))checkers.set(key,await checkerName(key));return checkers.get(key);};
    if(r.kind==='checked'){const key=r.checker||'';if(key)who=await person(key);
     else{if(!checkers.has('#'+r.code))checkers.set('#'+r.code,await whoDrew(r.code,true).catch(()=>new Map()));who=checkers.get('#'+r.code).get(markKey(r.mark))||'';}}
    // A mark first seen as its checker's copy: the checker saved that file, but did not draw the mark.
    else if(r.saved_by&&!(r.kind==='new'&&/redmark/i.test(r.path)))who=await person(r.saved_by);
    else who=drawers.get(r.code).get(markKey(r.mark))||'';
    events.push({id:r.id,code:r.code,project:names.get(r.code)||'',mark:r.mark,category:r.category,kind:r.kind,path:r.path,at:r.at,who,checker:r.checker});
   }
   const projects=(await db.all("SELECT DISTINCT code FROM element_files WHERE kind='production' AND status='active' ORDER BY code")).map(r=>({code:r.code,name:names.get(r.code)||''}));
   const baselines={};for(const p of projects)baselines[p.code]=await store.meta(baselineKey(p.code));
   return {days:Number(days)||7,events,projects,baselines,scannedAt:lastScan.size?new Date(Math.max(...lastScan.values())).toISOString():null};
  },
  start(){const t=setInterval(()=>scanAll().catch(()=>{}),everyMs);t.unref?.();const first=setTimeout(()=>scanAll().catch(()=>{}),20000);first.unref?.();return ()=>{clearInterval(t);clearTimeout(first);};}
 };
}
