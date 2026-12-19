// Excel files of a project's element register (Production and Plates), like Product Schedule's "Data — Files":
// each upload is kept whole (the original file can be downloaded again) with its rows read out; one file of each kind
// is Active, older ones become Outdated, a file can be set Inactive. Rows are read by xlsx.mjs and the shared rules in
// public/element-files.js. Every change is written to the events log.
import {createHash} from 'node:crypto';
import {readWorkbook} from './xlsx.mjs';
import {holdNotes,NOTE_MAX} from './element-notes.mjs';
import {parseElementWorkbook,summarizeRows,fileKinds,fileStatuses,maxFileBytes,isPlaceholderMark,markHistories,parseProjectFolders,scheduleDates,scheduleExtraFields,matchScheduleDates,isPartialFile,mergeRows} from './public/element-files.js';
import {drawingStages,markKey,productionFolder,scanDrawings,matchDrawings,safePdfPath,defaultProjectsRoot,projectRoots,listFolders,planMoves,moveDrawing,replaceDrawing,asidePath,drawnFile,statusByNumber} from './drawings.mjs';
import {createNumberReader} from './pdf-numbers.mjs';
import {createOwnerReader} from './pdf-owners.mjs';
import {randomUUID} from 'node:crypto';
import {readFile,stat,readdir} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {projectFolder,findPlans,safePlanPath,readPlan} from './dxf-plan.mjs';
import {pdfTickets} from './public/project-info-data.js';
import {createMarkPlatesReader,comparePlates} from './mark-plates.mjs';
import {createPlateStatusReader,withPlateStatus,statusFolder,parseCsv} from './plate-status.mjs';
import {cleanShapes} from './public/plan-match.js';
// Manual flags of the element list: OVV checked and On hold, per control number (an older OVV tick may be on a whole mark); the key is the control
// number, or mark:<mark> for a row without one — assignmentKey).
export const elementFlags={ovv:'OVV checked',hold:'On hold'};

// The PDFs of the plates: those in a top folder of ~Production named like Plates (~Plates, Plates, 10-Plates).
export const platesOnly=files=>(files||[]).filter(f=>/plates?$/i.test(String(f.category||'').replace(/[^A-Za-z]+$/,'')));
const bad=(message,status=400)=>Object.assign(new Error(message),{status});
// A CSV (Production only) is read as one sheet: UTF-8, or the Windows code page Excel saves "CSV" in.
const csvText=buf=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(buf);}catch{return new TextDecoder('windows-1251').decode(buf);}};
const sheetsOf=(file,buf)=>/\.csv$/i.test(file)?[{name:file.replace(/\.csv$/i,''),rows:parseCsv(csvText(buf))}]:readWorkbook(buf);
const cleanName=v=>String(v??'').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g,'_').replace(/^[.\s]+/,'').trim().slice(0,160)||'workbook.xlsx';

// projectsRoot: folders fixed by the server (CEG_DRAWINGS_ROOT, or the tests); otherwise the ones the administrator saved
// (meta "project-folders"), else the Windows default.
// The key of a row for its modeller: its control number, or "mark:<mark>" for a row without one.
export const assignmentKey=(mark,controlNo)=>String(controlNo||'').trim()||'mark:'+String(mark||'').trim();
// A ticket is done (and leaves the Tickets list) once its mark is drawn: a PDF in a stage folder, or Drawn in Zoho.
export const ticketDone=(pdf,zohoDrawn)=>!!zohoDrawn||!!pdf&&(drawingStages[pdf.status]?.rank||0)>=1;

// The direct messages a modeller change sends: to the new modeller (📌) and to whoever had some of it before (✖), never
// to the person who made the change. label: what was assigned as the list showed it ("Type PG-02", "RG-3500").
export function ticketMessages({by,code,project,label,to,changed}){
 const out=[],what=list=>{const marks=[...new Set(list.map(c=>c.mark))];return `${marks.slice(0,12).join(', ')}${marks.length>12?` +${marks.length-12} more`:''} (${list.length} control no.)`;};
 const head=`${code}${project?' · '+project:''}${label?' — '+label:''}`;
 if(to&&to!==by&&changed.length)out.push({person:to,title:`New ticket: ${head}`,text:`📌 New ticket: ${head}\n${what(changed)}\nIt is in your Task list › Tickets until it is drawn.`,body:`${what(changed)} — in your Task list › Tickets until drawn`});
 const lost=new Map();for(const c of changed)if(c.before&&c.before!==to&&c.before!==by){if(!lost.has(c.before))lost.set(c.before,[]);lost.get(c.before).push(c);}
 for(const [person,list] of lost)out.push({person,title:`Ticket taken off you: ${head}`,text:`✖ Ticket taken off you: ${head}\n${what(list)}`,body:what(list)});
 return out;
}

// people: who can be chosen as modeller (people.get(id) → the person or null). owners: who saved PDFs (pdf-owners.mjs).
export function createElementFiles(store,{projectsRoot=process.env.CEG_DRAWINGS_ROOT||'',people=null,owners=createOwnerReader(),numberProjects=[],numbers=createNumberReader(store)}={}){
 // numberProjects: the projects whose PDFs are read for their control numbers (the others go by the file names only).
 const folderKey='project-folders';
 const savedFolders=async()=>{try{const v=JSON.parse(await store.meta(folderKey)||'null');return v&&Array.isArray(v.folders)?v:null;}catch{return null;}};
 const roots=async()=>projectsRoot?projectRoots(projectsRoot):(await savedFolders())?.folders||projectRoots(defaultProjectsRoot());
 const planScans=new Map(),planCache=new Map(); // floor plans: the list per project (5 minutes), the last plans read (by file and time)
 const plateStatus=createPlateStatusReader(); // Checked, Job use and Version of the plates from the CSV in X_COUNT\PLATES
 const markPlates=createMarkPlatesReader(); // the plates and versions each structure is modelled with, from PLATES VERSION
 const scans=new Map(); // code → {at, dir, files}: the drawings folder is read at most once a minute per project
 const {db}=store,now=()=>new Date().toISOString();
 // Who drew each mark by its PDF: the Windows owner of its drawn PDF (drawnFile), as {login:"OSM", id, name} on pdf[mark]
 // (id and name when that account has signed in to CEG One). Only shown in the list; never an assignment or a ticket.
 const drawnBy=async(dir,pdf)=>{const pick=Object.values(pdf).map(p=>[p,drawnFile(p.locations)]).filter(x=>x[1]).map(([p,f])=>[p,join(dir,...f.path.split('/')),f.modified]);
  let found={};try{found=await owners(pick.map(([,full,modified])=>({full,modified})));}catch{}
  const who=new Map();
  for(const [p,full] of pick){const login=found[full];if(!login)continue;
   if(!who.has(login)){let person=null;try{person=await people?.byAccount?.('windows:'+login)||null;}catch{}who.set(login,person);}
   const person=who.get(login);p.drawnBy={login:login.split('\\').pop().toUpperCase(),id:person?.id||null,name:person?.name||null};}};
// Every file under a watched folder with who saved it (see plateFolder). segments: the path shown, from the folder.
 const folderFiles=async(root,start)=>{const files=[];
  const walk=async(path,segments)=>{let entries;try{entries=await readdir(path,{withFileTypes:true});}catch{return;}
   for(const e of entries){if(e.name.startsWith('.')||e.name.startsWith('~$'))continue;
    if(e.isDirectory()){if(/^void$/i.test(e.name)||/\.pschd\./i.test(e.name))continue;await walk(join(path,e.name),[...segments,e.name]);continue;}
    if(!e.isFile()||/^(thumbs\.db|desktop\.ini)$/i.test(e.name))continue;
    let modified=null,size=0;try{const st=await stat(join(path,e.name));modified=st.mtime.toISOString();size=st.size;}catch{}
    files.push({path:[...segments,e.name].join('/'),name:e.name,full:join(path,e.name),modified,size});}};
  await walk(root,start);
  let found={};try{found=await owners(files.map(f=>({full:f.full,modified:f.modified})));}catch{}
  const who=new Map();
  for(const f of files){const login=found[f.full];delete f.full;if(!login)continue;
   if(!who.has(login)){let person=null;try{person=await people?.byAccount?.('windows:'+login)||null;}catch{}who.set(login,person);}
   const person=who.get(login);f.savedBy={login:login.split('\\').pop().toUpperCase(),id:person?.id||null,name:person?.name||null};}
  return files;};
 const known=async(mode,code)=>{if(!(await store.catalog(mode)).some(p=>p[0]===code))throw bad('Unknown project',404);return code;};
 const row=async id=>{const r=await db.get('SELECT id,code,kind,name,size,sha256,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version FROM element_files WHERE id=?',Number(id));if(!r)throw bad('File not found',404);return r;};
 const shape=r=>({id:r.id,code:r.code,kind:r.kind,name:r.name,size:Number(r.size),rows:Number(r.row_count),status:r.status,uploadedBy:r.uploaded_by,uploadedAt:r.uploaded_at,version:Number(r.version),
  columns:JSON.parse(r.columns_json||'[]'),summary:JSON.parse(r.summary_json||'{}')});
 const log=(mode,code,message)=>store.log(mode,code,'element-files',message);
 const planNote=r=>({id:Number(r.id),plan:r.plan,x:Number(r.x),y:Number(r.y),element:r.element||null,body:r.body,messageId:r.message_id==null?null:Number(r.message_id),shapes:r.shapes?JSON.parse(r.shapes):[],by:r.created_by,at:r.created_at,version:Number(r.version)});
  // A Schedule file read from its original ({rows, columns}), kept per file id; the stored rows if it cannot be read.
  const schedules=new Map();
  const scheduleFile=async id=>{if(!schedules.has(id)){const r=await db.get('SELECT data,rows_json,columns_json FROM element_files WHERE id=?',id);let p;
   try{p=parseElementWorkbook(readWorkbook(Buffer.from(r.data,'base64')),'schedule');}catch{p={rows:JSON.parse(r.rows_json||'[]'),columns:JSON.parse(r.columns_json||'[]')};}schedules.set(id,p);}
   return schedules.get(id);};
 // The counts by PDF of a project with a Production Excel, kept for Project overview (meta "overview.pdf.<code>"): written
 // whenever its list is read, at least every 10 minutes by the Activity look. The last ones stay while the share is away.
 const ticketsKey='overview.pdf.';
 const keepTickets=async(code,t)=>{try{const text=t?JSON.stringify(t):'';if((await store.meta(ticketsKey+code)||'')!==text)await store.setMeta(ticketsKey+code,text);}catch(e){console.error('Counts by PDF not kept: '+e.message);}};
 // The plates with their status, and the marks the Excel lacks, from the newest Revit CSV in X_COUNT\PLATES, when there is one.
 const withStatus=async(code,f)=>{let s=null;try{s=await plateStatus(code,await projectFolder(await roots(),code));}catch(e){console.error('Plates status not read: '+e.message);}
  const r=s?.marks?withPlateStatus(f.rows,s):{rows:f.rows,matched:0,missing:0,added:0};
  return {...f,rows:r.rows,status:s?{file:s.file,at:s.at,folder:statusFolder.join('\\'),columns:s.columns||[],matched:r.matched,missing:r.missing,added:r.added,error:s.error||s.newer?.error||'',...(s.newer?{newer:s.newer.file}:{})}:null};};
 const api={
  // Reads the stored Production and Plates originals again when the reading rules changed (the category is now the
  // first column), once per rules version. Only rows whose category changed are rewritten; nothing typed by hand is touched.
  async reread(){const key='element-files.rules',rules='first-column-category';if(await store.meta(key)===rules)return 0;let changed=0;
   for(const f of await db.all("SELECT id,code,kind,name,data,rows_json FROM element_files WHERE kind IN ('production','plates') ORDER BY id")){
    let parsed;try{parsed=parseElementWorkbook(readWorkbook(Buffer.from(f.data,'base64')),f.kind);}catch{continue;}
    const old=JSON.parse(f.rows_json||'[]');if(old.length===parsed.rows.length&&old.every((r,i)=>r.category===parsed.rows[i].category))continue;
    await db.run('UPDATE element_files SET rows_json=?,row_count=?,columns_json=?,summary_json=?,version=version+1 WHERE id=?',JSON.stringify(parsed.rows),parsed.rows.length,JSON.stringify(parsed.columns),JSON.stringify(summarizeRows(parsed.rows)),f.id);
    await log('live',f.code,`${fileKinds[f.kind]} Excel “${f.name}” read again: the category is now its first column`);changed++;}
   await store.setMeta(key,rules);return changed;},
  // Files of a project, newest first per kind.
  async list(mode,code){await known(mode,code);
   const rows=await db.all('SELECT id,code,kind,name,size,sha256,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version FROM element_files WHERE code=? ORDER BY kind,uploaded_at DESC,id DESC',code);
   return {files:rows.map(shape),kinds:fileKinds};},
  // data: the file as base64. The rows are read now; a file that cannot be read is refused with the reason.
  async upload(mode,{by,code,kind,name,data}){await known(mode,code);if(!fileKinds[kind])throw bad('Choose Production, Plates or Schedule');
   const raw=String(data??'').replace(/^data:[^,]*;base64,/,'');if(!raw||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))throw bad('The file could not be read');
   const buf=Buffer.from(raw,'base64');if(buf.length>maxFileBytes)throw bad('The Excel file must be under 15 MB');
   const file=cleanName(name),csv=kind==='production'&&/\.csv$/i.test(file);
   if(!csv&&!/\.(xlsx|xlsm)$/i.test(file))throw bad(/\.xls$/i.test(file)?'This is an old .xls workbook. Save it as .xlsx in Excel and add it again.':kind==='production'?'Choose an Excel file (.xlsx or .xlsm) or a CSV file':'Choose an Excel file (.xlsx or .xlsm)');
   let parsed;try{parsed=parseElementWorkbook(sheetsOf(file,buf),kind);}catch(e){throw bad(e.message);}
   const sha=createHash('sha256').update(buf).digest('hex'),label=`${fileKinds[kind]} ${csv?'CSV':'Excel'}`;
   return db.tx(async()=>{
    const same=await db.get('SELECT name FROM element_files WHERE code=? AND kind=? AND sha256=?',code,kind,sha);if(same)throw bad(`This file is already added (“${same.name}”)`,409);
    const before=await db.get("SELECT id,name,rows_json,columns_json FROM element_files WHERE code=? AND kind=? AND status='active'",code,kind);
    // A Production file without a Family column only changes the marks (and whatever else it has) of the Active file.
    let merged=null;if(kind==='production'&&before&&isPartialFile(parsed.columns)){
     try{merged=mergeRows(parsed,{rows:JSON.parse(before.rows_json||'[]'),columns:JSON.parse(before.columns_json||'[]')});}catch(e){throw bad(e.message);}
     parsed={...parsed,rows:merged.rows,columns:merged.columns};}
    if(before)await db.run("UPDATE element_files SET status='outdated',version=version+1 WHERE id=?",before.id);
    const summary=summarizeRows(parsed.rows);
    const id=await db.insert('INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,sheet,status,uploaded_by,uploaded_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
     code,kind,file,buf.length,sha,raw,JSON.stringify(parsed.rows),parsed.rows.length,JSON.stringify(parsed.columns),JSON.stringify(summary),parsed.sheet||'','active',by,now(),1);
    await log(mode,code,merged?`${by} added ${label} “${file}” as Active, changing “${before.name}” by control number: ${merged.changed} marks changed, ${merged.added} new rows, ${merged.kept} rows kept as they were${merged.skipped?`, ${merged.skipped} rows without a control number left out`:''}; “${before.name}” is now Outdated`
     :`${by} added ${label} “${file}” (${parsed.rows.length} rows, ${summary.marks} marks) as Active${before?`; “${before.name}” is now Outdated`:''}`);
    return {...shape(await row(id)),...(merged?{merged:{changed:merged.changed,added:merged.added,kept:merged.kept,skipped:merged.skipped}}:{})};});},
  // Active / Outdated / Inactive. Making a file Active makes the current Active one Outdated; the Active file itself
  // changes only by making another one Active (there is always one Active file while any exist).
  async setStatus(mode,{by,id,status,version}){if(!fileStatuses.includes(status))throw bad('Choose Active, Outdated or Inactive');
   return db.tx(async()=>{const f=await row(id);await known(mode,f.code);if(Number(f.version)!==Number(version))throw bad('Someone else changed this file — reload to see it',409);
    if(f.status===status)return shape(f);
    if(f.status==='active')throw bad('This is the active file — make another file Active first');
    if(status==='active')await db.run("UPDATE element_files SET status='outdated',version=version+1 WHERE code=? AND kind=? AND status='active'",f.code,f.kind);
    await db.run('UPDATE element_files SET status=?,version=version+1 WHERE id=?',status,f.id);
    await log(mode,f.code,`${by} set ${fileKinds[f.kind]} Excel “${f.name}” to ${status[0].toUpperCase()+status.slice(1)}`);
    return shape(await row(f.id));});},
  // Removes a stored file. The Active one only when it is the last file of its kind.
  async remove(mode,{by,id,version}){return db.tx(async()=>{const f=await row(id);await known(mode,f.code);if(Number(f.version)!==Number(version))throw bad('Someone else changed this file — reload to see it',409);
    if(f.status==='active'&&(await db.get('SELECT COUNT(*) n FROM element_files WHERE code=? AND kind=?',f.code,f.kind)).n>1)throw bad('This is the active file — make another file Active first');
    await db.run('DELETE FROM element_files WHERE id=?',f.id);await log(mode,f.code,`${by} removed ${fileKinds[f.kind]} Excel “${f.name}” (${f.row_count} rows)`);return {removed:f.id};});},
  async download(mode,id){const f=await db.get('SELECT code,name,data FROM element_files WHERE id=?',Number(id));if(!f)throw bad('File not found',404);await known(mode,f.code);
   return {name:f.name,data:Buffer.from(f.data,'base64')};},
  // The element list of a project as Product Schedule shows it: the rows of the Active Production Excel with the mark
  // history over all its files (same control number, another mark), the PDFs found for each mark in ~Production and
  // the manual ticks. null rows when no Production Excel is added yet.
  async register(mode,code,{fresh=false}={}){await known(mode,code);
   const files=await db.all("SELECT id,name,status,rows_json FROM element_files WHERE code=? AND kind='production' AND status<>'inactive' ORDER BY id",code);
   const active=files.find(f=>f.status==='active');
   const flags={};for(const r of await db.all('SELECT element,flag,value,updated_by,updated_at,version FROM element_flags WHERE code=? ORDER BY element,flag',code))(flags[r.element]??={})[r.flag]={on:!!Number(r.value),by:r.updated_by,at:r.updated_at,version:Number(r.version)};
   const assignments=await api.assignments(code),schedule=await api.schedule(code),plateFile=await api.activeRows(code,'plates');
   if(!active){await keepTickets(code,null);return {file:null,rows:[],flags,assignments,schedule,plates:null,flagNames:elementFlags,drawings:{available:false,reason:'Add the Production Excel (from Revit) to see the element list with control numbers and mark history.'}};}
   const rows=JSON.parse(active.rows_json),history=markHistories(files.map(f=>JSON.parse(f.rows_json)));
   const last=files.length>1?JSON.parse(files[files.length-2].rows_json):[];
   const now=new Set(rows.map(r=>r.controlNo).filter(Boolean)),removed=files[files.length-1]===active?last.filter(r=>r.controlNo&&!now.has(r.controlNo)&&!isPlaceholderMark(r.mark)).length:0;
   const drawings=await api.drawings(code,{fresh});
   const pdf=drawings.available?matchDrawings(rows.map(r=>r.mark),drawings.files):{};
   if(drawings.available){await drawnBy(drawings.dir,pdf);await keepTickets(code,pdfTickets(rows.map(r=>({...r,pdf:pdf[r.mark]||null}))));}
   // Each control number's own PDF status, where the PDFs of the project are read; a failure leaves the marks' status.
   let byNumber=null,numbersPending=0;
   if(drawings.available&&numberProjects.includes(code)){try{const used=new Map(Object.values(pdf).flatMap(p=>p.locations).map(l=>[l.path,l])),n=await numbers(code,drawings.dir,[...used.values()]);numbersPending=n.pending;byNumber=statusByNumber(rows,pdf,n.byPath);}catch(e){console.error('Control numbers of the PDFs not read: '+e.message);}}
   // Plates (embeds): the Active Plates Excel, each mark with its PDFs from the plates folder of ~Production (~Plates).
   const plateFiles=drawings.available?platesOnly(drawings.files):[],platePdf=plateFile&&plateFiles.length?matchDrawings(plateFile.rows.map(r=>r.mark),plateFiles):{};
   const plates=plateFile?{file:{id:plateFile.id,name:plateFile.name},status:plateFile.status,folder:plateFiles[0]?.category||'',rows:plateFile.rows.map(r=>({...r,pdf:platePdf[r.mark]||null}))}:null;
   // The schedule's dates keyed by this list's control numbers, matched by PID where the two files write them differently.
   const matched=schedule?{...schedule,dates:matchScheduleDates(schedule.dates,rows.map(r=>r.controlNo))}:null;
   return {file:{id:active.id,name:active.name},removed,schedule:matched,plates,rows:rows.map((r,i)=>({...r,...byNumber?.[i],history:r.controlNo?history[r.controlNo]||[]:[],pdf:pdf[r.mark]||null})),flags,assignments,flagNames:elementFlags,
    drawings:{available:drawings.available,reason:drawings.reason||'',folder:drawings.dir||'',files:drawings.files?.length||0,scannedAt:drawings.at||null,...(byNumber?{byNumber:true,numbersPending}:{})}};},
  // The customer's dates by control number from the Active Schedule file: {file, label (its date heading, such as
  // "Shop Card to L/T"), dates:{CONTROL NO: {date, was}}}; was = the date in the file added before it, when it changed.
  // null when the project has no Schedule file (the column then does not show).
  // extras: the other columns shown beside the date [{field, label}] (Location, Product Code, Mix Design). Each file is read again
  // from its original (once per server start), so a file added before a column was known shows it too.
  async schedule(code){const files=await db.all("SELECT id,name,status FROM element_files WHERE code=? AND kind='schedule' AND status<>'inactive' ORDER BY id",code);
   const i=files.findIndex(f=>f.status==='active');if(i<0)return null;const f=await scheduleFile(files[i].id),prev=i>0?(await scheduleFile(files[i-1].id)).rows:null;
   const label=f.columns.find(c=>c.field==='date')?.header||'Date',tail=h=>String(h).includes('.')?String(h).slice(String(h).lastIndexOf('.')+1):String(h);
   const extras=scheduleExtraFields.map(([field])=>f.columns.find(c=>c.field===field)).filter(Boolean).map(c=>({field:c.field,label:tail(c.header).trim()||c.field}));
   return {file:{id:files[i].id,name:files[i].name},label,extras,dates:scheduleDates(f.rows,prev)};},
  // The drawing PDFs of a project (cached for a minute; fresh reads the folders again, at most every 2 s). Read only:
  // nothing is ever written to the share.
  // Watched folders (read only): every file in them (not Void, not Office's ~$ temporary files, not Thumbs.db) with who
  // saved it (the Windows owner) as {login, id, name}. The timesheet gives them rows (activity.mjs → timesheet.mjs).
  // · plateFolder: the plates folder of ~Production (~Plates, Plates, 10-Plates).
  // · assemblyFolder: REVIT MODEL\REVIT_Assemblies of the project folder (the Revit assembly families).
  async plateFolder(code){let dir=null;try{dir=await productionFolder(await roots(),code);}catch{}if(!dir)return {available:false,folder:null,files:[]};
   let top=null;try{top=(await readdir(dir,{withFileTypes:true})).find(e=>e.isDirectory()&&/plates?$/i.test(e.name.replace(/[^A-Za-z]+$/,'')))?.name||null;}catch{}
   if(!top)return {available:true,folder:null,files:[]};
   return {available:true,folder:top,files:await folderFiles(join(dir,top),[top])};},
  async assemblyFolder(code){const where=await roots();let dir=null;try{dir=await projectFolder(where,code);}catch{}
   if(!dir)return {available:false,folder:null,files:[]};
   const sub=['REVIT MODEL','REVIT_Assemblies'];try{await stat(join(dir,...sub));}catch{return {available:true,folder:null,files:[]};}
   return {available:true,folder:sub.join('/'),files:await folderFiles(join(dir,...sub),[...sub])};},
  // Who saved these drawing PDFs (the Windows owner): files [{path, modified}] → {path: "OBS"}; unknown ones left out.
  async savers(code,files){const d=await api.drawings(code);if(!d.available||!files.length)return {};
   const list=files.map(f=>({path:f.path,full:join(d.dir,...f.path.split('/')),modified:f.modified}));let found={};
   // Asked twice: the reader answers without the new files while it is busy with another list.
   for(let i=0;i<2&&list.some(f=>!(f.full in found));i++)try{found=await owners(list.map(({full,modified})=>({full,modified})));}catch{}
   return Object.fromEntries(list.filter(f=>found[f.full]).map(f=>[f.path,found[f.full].split('\\').pop().toUpperCase()]));},
  async drawings(code,{fresh=false}={}){const hit=scans.get(code);if(hit&&Date.now()-hit.time<(fresh?2000:60000))return hit;
   const where=await roots();let dir=null;try{dir=await productionFolder(where,code);}catch{}
   const result=dir?{available:true,dir,files:await scanDrawings(dir),at:new Date().toISOString(),time:Date.now()}:{available:false,reason:where.length?`No ~Production folder of ${code} was found under ${where.join(' or ')}.`:'No project folders are set (Zoho connection page → Project folders).',files:[],time:Date.now()};
   scans.set(code,result);return result;},
  // Floor plans (DXF exports of Revit plan views) found in the project folder, one per level; read only.
  async plans(mode,code,{fresh=false}={}){await known(mode,code);const hit=planScans.get(code);if(hit&&Date.now()-hit.time<(fresh?2000:300000))return hit.result;
   const where=await roots();let dir=null;try{dir=await projectFolder(where,code);}catch{}
   const result=dir?{available:true,folder:dir,plans:await findPlans(dir)}:{available:false,reason:`No project folder of ${code} was found under ${where.join(' or ')||'the project folders'}.`,plans:[]};
   planScans.set(code,{time:Date.now(),dir,result});return result;},
  async plan(mode,code,path){const list=await api.plans(mode,code),hit=planScans.get(code);if(!list.available)throw bad(list.reason,404);
   const file=safePlanPath(hit.dir,path);let s;try{s=await stat(file);}catch{throw bad('That plan is no longer there — it may have been moved',404);}
   const key=file+'|'+s.mtimeMs;if(!planCache.has(key)){let plan;try{plan=await readPlan(file);}catch(e){throw bad('The plan could not be read: '+e.message);}
    planCache.set(key,plan);while(planCache.size>8)planCache.delete(planCache.keys().next().value);}
   return planCache.get(key);},
  // Comments kept on a plan: the pins of one plan file, oldest first (removed ones left out).
  async planNotes(mode,code,plan){await known(mode,code);
   return (await db.all('SELECT id,plan,x,y,element,body,message_id,shapes,created_by,created_at,version FROM plan_notes WHERE code=? AND plan=? AND removed_at IS NULL ORDER BY id',code,String(plan||''))).map(planNote);},
  // A comment already sent to the chat (messageId), kept on the plan at x, y (the plan's own units).
  async addPlanNote(mode,{by,code,plan,x,y,element,body,messageId,shapes}){await known(mode,code);const p=String(plan||'').slice(0,400),text=String(body??'').trim().slice(0,3500);
   if(!/\.dxf$/i.test(p))throw bad('Choose a plan');let marks;try{marks=cleanShapes(shapes);}catch(e){throw bad(e.message);}if(!text&&!marks.length)throw bad('Write a comment first');if(!Number.isFinite(Number(x))||!Number.isFinite(Number(y)))throw bad('Choose a point on the plan');
   const el=String(element||'').slice(0,80)||null;
   return db.tx(async()=>{const id=await db.insert('INSERT INTO plan_notes(code,plan,x,y,element,body,message_id,shapes,created_by,created_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?)',code,p,Number(x),Number(y),el,text,Number(messageId)||null,marks.length?JSON.stringify(marks):null,by,now(),1);
    await log(mode,code,`${by} kept a ${marks.length?`markup (${marks.length} mark${marks.length===1?'':'s'})`:'comment'} on the plan “${p.split('/').pop()}”${el?` at ${el}`:''}${text?`: ${text.slice(0,120)}`:''}`);
    return planNote(await db.get('SELECT * FROM plan_notes WHERE id=?',id));});},
  // Takes a pin off the plan (anyone who can comment; the chat message stays). version as shown, 409 otherwise.
  async removePlanNote(mode,{by,code,id,version}){await known(mode,code);
   return db.tx(async()=>{const r=await db.get('SELECT * FROM plan_notes WHERE id=? AND code=?',Number(id),code);if(!r||r.removed_at)throw bad('That comment is no longer on the plan',404);
    if(Number(r.version)!==Number(version))throw bad('Someone else changed this comment — reload to see it',409);
    await db.run('UPDATE plan_notes SET removed_by=?,removed_at=?,version=version+1 WHERE id=?',by,now(),r.id);
    await log(mode,code,`${by} took the comment of ${r.created_by} off the plan “${String(r.plan).split('/').pop()}”: ${String(r.body).slice(0,120)}`);return {removed:r.id};});},
  // One PDF of the project's ~Production folder, for opening in the browser.
  async pdf(mode,code,path){await known(mode,code);const d=await api.drawings(code);if(!d.available)throw bad(d.reason,404);
   const full=safePdfPath(d.dir,path);try{return {name:basename(full),data:await readFile(full)}}catch{throw bad('That PDF is no longer there — it may have been moved',404);}},
  // A manual tick on a mark (OVV checked). version must be the one the screen showed (409 otherwise).
  async setFlag(mode,{by,code,element,flag,on,version=0}){await known(mode,code);if(!elementFlags[flag])throw bad('Unknown tick');if(flag==='hold')throw bad('On hold needs a reason — reload the page');const mark=String(element??'').trim().slice(0,60);if(!mark)throw bad('Choose an element');
   return db.tx(async()=>{const r=await db.get('SELECT value,version FROM element_flags WHERE code=? AND element=? AND flag=?',code,mark,flag);
    if((r?Number(r.version):0)!==Number(version||0))throw bad('Someone else changed this tick — reload to see it',409);
    const v=(r?Number(r.version):0)+1,at=now();
    await db.run('INSERT INTO element_flags(code,element,flag,value,updated_by,updated_at,version) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code,element,flag) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at,version=excluded.version',code,mark,flag,on?1:0,by,at,v);
    await log(mode,code,`${by} ${on?'ticked':'cleared'} ${elementFlags[flag]} on ${mark}`);return {element:mark,flag,on:!!on,by,at,version:v};});},
  // One flag on several elements at once (On hold for a whole mark or type): all or nothing, one line in the log.
  // items = [{element, version, mark}] with the versions the screen showed (409 if any changed). On hold needs a reason
  // (note): it becomes a note on each mark, and releasing writes one by itself (element-notes.mjs).
  async setFlags(mode,{by,code,items,flag,on,label='',note=''}){await known(mode,code);if(!elementFlags[flag])throw bad('Unknown tick');
   const list=[...new Map((Array.isArray(items)?items:[]).map(i=>[String(i?.element??'').trim().slice(0,80),Number(i?.version||0)])).entries()].filter(([e])=>e);
   if(!list.length)throw bad('Choose an element');if(list.length>5000)throw bad('Too many elements at once');
   const reason=String(note??'').trim().slice(0,NOTE_MAX);if(flag==='hold'&&on&&!reason)throw bad('Write why it is on hold');
   const marks=new Map(items.filter(i=>i?.mark).map(i=>[String(i?.element??'').trim().slice(0,80),String(i?.mark??'').replace(/\s+/g,' ').trim().slice(0,60)])),news=[];
   return db.tx(async()=>{const at=now(),out=[];let changed=0;
    for(const [element,version] of list){const r=await db.get('SELECT value,version FROM element_flags WHERE code=? AND element=? AND flag=?',code,element,flag);
     if((r?Number(r.version):0)!==version)throw bad('Someone else changed one of these — reload to see it',409);
     if(r&&!!Number(r.value)===!!on){out.push({element,flag,on:!!on,version:Number(r.version)});continue;}
     const v=(r?Number(r.version):0)+1;changed++;news.push({element,mark:marks.get(element)||''});
     await db.run('INSERT INTO element_flags(code,element,flag,value,updated_by,updated_at,version) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code,element,flag) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at,version=excluded.version',code,element,flag,on?1:0,by,at,v);
     out.push({element,flag,on:!!on,by,at,version:v});}
    if(flag==='hold'&&changed)await holdNotes(db,{code,changed:news,on:!!on,reason,by,at});
    if(changed)await log(mode,code,`${by} ${on?'set':'cleared'} ${elementFlags[flag]} on ${changed} element(s)${label?' of '+String(label).slice(0,80):''}: ${list.slice(0,8).map(x=>x[0].replace(/^mark:/,'')).join(', ')}${list.length>8?'…':''}${flag==='hold'&&on?` — ${reason.slice(0,200)}`:''}`);
    return {items:out,changed};});},
  // ── Modellers: who draws each control number. Anyone can assign; the person gets a message (server.mjs) ──
  async assignments(code){const out={};
   for(const r of await db.all('SELECT item,mark,assignee,assigned_by,assigned_at,version FROM element_assignments WHERE code=? ORDER BY item',code))
    out[r.item]={mark:r.mark,to:r.assignee,toName:await people?.name?.(r.assignee)||r.assignee,by:r.assigned_by,at:r.assigned_at,version:Number(r.version)};
   return out;},
  // items: [{key, mark, version}] as the screen showed them (version 0 = nobody yet); to: a person's id, or '' to clear.
  // All or nothing: one item changed by someone else meanwhile refuses the whole change (409).
  // Returns {to, changed:[{key, mark, before}]} — before: who had it (null = nobody).
  async assign(mode,{by,code,items,to}){await known(mode,code);const who=String(to??'').trim();
   if(who&&people&&!await people.has(who))throw bad('Choose a person from the list');
   if(!Array.isArray(items)||!items.length)throw bad('Choose control numbers first');if(items.length>5000)throw bad('Too many control numbers at once');
   const list=[...new Map(items.map(i=>[String(i?.key??'').trim().slice(0,120),i])).entries()].filter(([k])=>k).map(([key,i])=>({key,mark:String(i.mark??'').trim().slice(0,60),version:Number(i.version||0)}));
   return db.tx(async()=>{const changed=[],at=now();
    for(const i of list){const r=await db.get('SELECT assignee,version FROM element_assignments WHERE code=? AND item=?',code,i.key);
     if((r?Number(r.version):0)!==i.version)throw bad('Someone else changed the modeller of these elements — reload to see it',409);
     if((r?.assignee||'')===who)continue;
     if(who)await db.run('INSERT INTO element_assignments(code,item,mark,assignee,assigned_by,assigned_at,version) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code,item) DO UPDATE SET mark=excluded.mark,assignee=excluded.assignee,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at,version=excluded.version',code,i.key,i.mark,who,by,at,(r?Number(r.version):0)+1);
     else await db.run('DELETE FROM element_assignments WHERE code=? AND item=?',code,i.key);
     changed.push({key:i.key,mark:i.mark,before:r?.assignee||null});}
    if(changed.length){const marks=[...new Set(changed.map(c=>c.mark))];
     await log(mode,code,`${by} ${who?'assigned '+who+' as modeller of':'removed the modeller of'} ${changed.length} control number(s): ${marks.slice(0,10).join(', ')}${marks.length>10?` +${marks.length-10} more`:''}`);}
    return {to:who,changed};});},
  // The tickets of one person in every project: their marks that are not drawn yet (drawn ones are counted, not listed).
  // zohoDrawn(code) → Set of mark keys Drawn in Zoho. Type and category come from the Active Production Excel.
  async tickets(mode,person,{zohoDrawn=async()=>new Set()}={}){
   const names=new Map((await store.catalog(mode)).map(p=>[p[0],p[1]])),rows=(await db.all('SELECT code,item,mark,assigned_by,assigned_at FROM element_assignments WHERE assignee=? ORDER BY code,mark,item',person)).filter(r=>names.has(r.code));
   const byCode=new Map();for(const r of rows){if(!byCode.has(r.code))byCode.set(r.code,[]);byCode.get(r.code).push(r);}
   const tickets=[];let done=0;
   for(const [code,list] of byCode){
    const f=await db.get("SELECT rows_json,columns_json FROM element_files WHERE code=? AND kind='production' AND status='active'",code),excel=f?JSON.parse(f.rows_json):[];
    const typeHead=JSON.parse(f?.columns_json||'[]').find(c=>!c.field&&/^TYPES?$/i.test(String(c.header).replace(/[^A-Za-z]/g,'')))?.header||null;
    const info=new Map();for(const r of excel){const k=assignmentKey(r.mark,r.controlNo);if(!info.has(k))info.set(k,r);}
    const marks=[...new Set(list.map(r=>r.mark))],d=await api.drawings(code),pdf=d.available?matchDrawings(marks,d.files):{},zoho=await zohoDrawn(code);
    const byMark=new Map();for(const r of list){if(!byMark.has(r.mark))byMark.set(r.mark,[]);byMark.get(r.mark).push(r);}
    for(const [mark,items] of byMark){if(ticketDone(pdf[mark],zoho.has(markKey(mark)))){done++;continue;}
     const x=info.get(items[0].item),last=items.reduce((a,b)=>b.assigned_at>a.assigned_at?b:a);
     tickets.push({code,project:names.get(code),mark,type:typeHead?x?.extra?.[typeHead]||'':'',category:x?.category||'',count:items.length,controlNos:items.map(i=>i.item).filter(k=>!k.startsWith('mark:')),
      by:last.assigned_by,byName:await people?.name?.(last.assigned_by)||last.assigned_by,at:last.assigned_at,pdf:pdf[mark]?.label||null});}
   }
   return {tickets,done};},
  // ── Moving PDFs between folders of ~Production (Admin only: auth.mjs) ──
  // The project folders (Admin): where they come from, whether each can be read now, and who saved them last.
  // Project folders on the share (each "26601 Riverside PG" in the project folders): number and name, for ＋ Project.
  // Only read; a number in two places is listed once (the first folder wins).
  // Projects with an Active Production Excel (Project overview › Production tables gives each of them a tab).
  async productionCodes(){return (await db.all("SELECT DISTINCT code FROM element_files WHERE kind='production' AND status='active' ORDER BY code")).map(r=>r.code);},
  async projectFolderList(){const seen=new Map();
   for(const root of await roots()){let entries;try{entries=await readdir(root,{withFileTypes:true});}catch{continue;}
    for(const e of entries){const m=e.isDirectory()&&e.name.match(/^(\d{5})(?:[\s_-]+(.*))?$/);if(m&&!seen.has(m[1]))seen.set(m[1],{code:m[1],name:(m[2]||'').trim()||m[1],folder:join(root,e.name)});}}
   return [...seen.values()].sort((a,b)=>b.code.localeCompare(a.code));},
  async projectFolders(){const saved=await savedFolders(),fixed=!!projectsRoot,list=await roots();
   const folders=await Promise.all(list.map(async path=>{try{return {path,ok:(await stat(path)).isDirectory()};}catch{return {path,ok:false};}}));
   return {folders,source:fixed?'server':saved?'saved':'default',version:Number(saved?.version||0),updatedBy:saved?.by||null,updatedAt:saved?.at||null};},
  // Saves the folders (Admin). Refused while the server fixes them (CEG_DRAWINGS_ROOT), on a stale version (409) or a bad path.
  async saveProjectFolders({by,folders,version}){
   if(projectsRoot)throw bad('The project folders are set on the server (CEG_DRAWINGS_ROOT) and cannot be changed here',409);
   const {folders:list,errors}=parseProjectFolders(folders);if(errors.length)throw bad(errors.join('; '));if(!list.length)throw bad('Add at least one folder');
   return db.tx(async()=>{const saved=await savedFolders();if(Number(saved?.version||0)!==Number(version||0))throw bad('Someone else changed the project folders — reload to see them',409);
    const before=saved?.folders||projectRoots(defaultProjectsRoot()),next={folders:list,version:Number(saved?.version||0)+1,by,at:now()};
    await store.setMeta(folderKey,JSON.stringify(next));scans.clear();
    await store.log('live','','settings',`${by} set the project folders for drawing PDFs: ${list.join('; ')} (were: ${before.join('; ')||'none'})`);
    return api.projectFolders();});},
  // Folders a PDF can be moved to: the folders inside the element folders ("Drawn", "In USA", "Drawn/UKR Redmarks").
  async moveFolders(mode,code){await known(mode,code);const d=await api.drawings(code);if(!d.available)throw bad(d.reason,404);return listFolders(d.dir);},
  // What a move would do, file by file, before anything is moved. Either paths + target (a folder), or items
  // [{path, target, replace}] where a target may be a status of the switch ("stage:inusa").
  async movePreview(mode,{code,paths,target,items}){await known(mode,code);const d=await api.drawings(code);if(!d.available)throw bad(d.reason,404);
   const list=Array.isArray(items)?items:Array.isArray(paths)?paths:[];
   if(!list.length)throw bad('Choose the PDFs to move');if(list.length>500)throw bad('Move at most 500 PDFs at a time');
   const staged=list.some(x=>/^stage:/.test(String((typeof x==='string'?target:x?.target??target)||'')));
   return {target:target||null,moves:planMoves(d.dir,list,target,{folders:staged?(await listFolders(d.dir)).folders:null})};},
  // Moves the PDFs that can be moved (each is checked again just before). A file of the same name in the target folder is
  // replaced only when that was asked for that file: it goes to the Void folder next to it first. Every file moved
  // (the replaced one too) is written to drawing_moves (one batch, so all of it can be moved back) and to the events log.
  async move(mode,{by,code,paths,target,items}){const {moves}=await api.movePreview(mode,{code,paths,target,items});const d=await api.drawings(code),batch=randomUUID(),at=now(),done=[],rows=[];
   for(const m of moves){if(m.status!=='ok'&&m.status!=='replace')continue;
    try{if(m.status==='replace'){const aside=asidePath(m.to);await replaceDrawing(d.dir,m.from,m.to,aside);m.aside=aside;rows.push([m.to,aside]);m.status='replaced';}
     else{await moveDrawing(d.dir,m.from,m.to);m.status='moved';}
     rows.push([m.from,m.to]);done.push(m);}
    catch(e){m.status=e.code==='EEXIST'?'exists':'failed';m.error=e.code==='EEXIST'?'':e.message;}}
   for(const [from,to] of rows)await db.run('INSERT INTO drawing_moves(code,batch,from_path,to_path,moved_by,moved_at) VALUES(?,?,?,?,?,?)',code,batch,from,to,by,at);
   const where=target&&!/^stage:/.test(target)?` to “${target}”`:'';
   if(done.length)await log(mode,code,`${by} moved ${done.length} drawing PDF${done.length===1?'':'s'}${where}: ${done.slice(0,20).map(m=>`${m.from} → ${m.to}${m.aside?` (replaced; the old one kept as ${m.aside})`:''}`).join('; ')}${done.length>20?` … and ${done.length-20} more`:''}`);
   scans.delete(code);return {batch:done.length?batch:null,moved:done.length,moves};},
  // The last moves of a project, newest first, one entry per batch.
  async moves(mode,code){await known(mode,code);
   const rows=await db.all('SELECT batch,from_path,to_path,moved_by,moved_at,undone_by,undone_at FROM drawing_moves WHERE code=? ORDER BY id DESC',code),batches=new Map();
   for(const r of rows){if(!batches.has(r.batch)){if(batches.size>=20)continue;batches.set(r.batch,{batch:r.batch,by:r.moved_by,at:r.moved_at,undoneBy:r.undone_by||null,undoneAt:r.undone_at||null,files:[]});}const b=batches.get(r.batch);if(b)b.files.push({from:r.from_path,to:r.to_path});}
   return {batches:[...batches.values()]};},
  // Moves a batch back where it was, file by file, last move first (so a replaced PDF comes back after the new one left);
  // a file that was moved again or whose old place is taken stays.
  async moveUndo(mode,{by,code,batch}){await known(mode,code);const d=await api.drawings(code);if(!d.available)throw bad(d.reason,404);
   const rows=await db.all('SELECT id,from_path,to_path,undone_at FROM drawing_moves WHERE code=? AND batch=? ORDER BY id DESC',code,String(batch||''));
   if(!rows.length)throw bad('That move was not found',404);if(rows.every(r=>r.undone_at))throw bad('That move was already moved back',409);
   const result=[],at=now();
   for(const r of rows){if(r.undone_at)continue;try{await moveDrawing(d.dir,r.to_path,r.from_path);await db.run('UPDATE drawing_moves SET undone_by=?,undone_at=? WHERE id=?',by,at,r.id);result.push({from:r.to_path,to:r.from_path,status:'moved'});}
    catch(e){result.push({from:r.to_path,to:r.from_path,status:e.code==='EEXIST'?'exists':e.status===404?'gone':'failed'});}}
   const back=result.filter(x=>x.status==='moved').length;
   await log(mode,code,`${by} moved ${back} of ${rows.length} drawing PDF${rows.length===1?'':'s'} back to where they were`);
   scans.delete(code);return {moved:back,moves:result};},
  // {code: {total, drawn, checked, jobUse}} of the projects counted by their PDFs.
  async pdfCounts(){const out={};for(const r of await db.all("SELECT key,value FROM meta WHERE key LIKE 'overview.pdf.%' ORDER BY key"))try{if(r.value)out[r.key.slice(ticketsKey.length)]=JSON.parse(r.value);}catch{}return out;},
  async plateStatus(mode,code){await known(mode,code);return {status:(await api.activeRows(code,'plates'))?.status||null};},
  // The plates of the structures against the plates list: {MARK: {file, folder, at, list, bad, unlisted, same} or {…, error}}
  // of the marks in the element list that have a PLATES VERSION file. only: just this mark (markKey).
  async platesUsed(code,only=''){let found;try{found=await markPlates(await projectFolder(await roots(),code));}catch(e){console.error('Plates of the structures not read: '+e.message);return {};}
   if(!found.size||only&&!found.has(only))return {};
   const [rows,plates]=await Promise.all([api.activeRows(code),api.activeRows(code,'plates')]),out={};if(!rows||!plates)return {};
   for(const mark of new Set(rows.rows.map(r=>r.mark))){const k=markKey(mark),f=found.get(k);if(!f||only&&k!==only)continue;
    const about={file:f.file,folder:f.folder,at:f.at,list:plates.status?.matched?plates.status.file:plates.name};out[mark]=f.error?{...about,error:f.error,bad:[],unlisted:[],same:0}:{...about,...comparePlates(f.plates,plates.rows)};}
   return out;},
  // Rows of the Active file of a kind (the project's skeleton), or null.
  async activeRows(code,kind='production'){const f=await db.get("SELECT id,name,rows_json FROM element_files WHERE code=? AND kind=? AND status='active'",code,kind);
   if(!f)return null;const r={id:f.id,name:f.name,rows:JSON.parse(f.rows_json)};return kind==='plates'?withStatus(code,r):r;},
 };
 return api;
}
