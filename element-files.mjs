// Excel files of a project's element register (Production and Plates), like Product Schedule's "Data — Files":
// each upload is kept whole (the original file can be downloaded again) with its rows read out; one file of each kind
// is Active, older ones become Outdated, a file can be set Inactive. Rows are read by xlsx.mjs and the shared rules in
// public/element-files.js. Every change is written to the events log.
import {createHash} from 'node:crypto';
import {readWorkbook} from './xlsx.mjs';
import {parseElementWorkbook,summarizeRows,fileKinds,fileStatuses,maxFileBytes,isPlaceholderMark,markHistories,parseProjectFolders} from './public/element-files.js';
import {productionFolder,scanDrawings,matchDrawings,safePdfPath,defaultProjectsRoot,projectRoots,listFolders,planMoves,moveDrawing,replaceDrawing,asidePath} from './drawings.mjs';
import {randomUUID} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {basename} from 'node:path';
export const elementFlags={ovv:'OVV checked'};

const bad=(message,status=400)=>Object.assign(new Error(message),{status});
const cleanName=v=>String(v??'').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g,'_').replace(/^[.\s]+/,'').trim().slice(0,160)||'workbook.xlsx';

// projectsRoot: folders fixed by the server (CEG_DRAWINGS_ROOT, or the tests); otherwise the ones the administrator saved
// (meta "project-folders"), else the Windows default.
export function createElementFiles(store,{projectsRoot=process.env.CEG_DRAWINGS_ROOT||''}={}){
 const folderKey='project-folders';
 const savedFolders=async()=>{try{const v=JSON.parse(await store.meta(folderKey)||'null');return v&&Array.isArray(v.folders)?v:null;}catch{return null;}};
 const roots=async()=>projectsRoot?projectRoots(projectsRoot):(await savedFolders())?.folders||projectRoots(defaultProjectsRoot());
 const scans=new Map(); // code → {at, dir, files}: the drawings folder is read at most once a minute per project
 const {db}=store,now=()=>new Date().toISOString();
 const known=async(mode,code)=>{if(!(await store.catalog(mode)).some(p=>p[0]===code))throw bad('Unknown project',404);return code;};
 const row=async id=>{const r=await db.get('SELECT id,code,kind,name,size,sha256,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version FROM element_files WHERE id=?',Number(id));if(!r)throw bad('File not found',404);return r;};
 const shape=r=>({id:r.id,code:r.code,kind:r.kind,name:r.name,size:Number(r.size),rows:Number(r.row_count),status:r.status,uploadedBy:r.uploaded_by,uploadedAt:r.uploaded_at,version:Number(r.version),
  columns:JSON.parse(r.columns_json||'[]'),summary:JSON.parse(r.summary_json||'{}')});
 const log=(mode,code,message)=>store.log(mode,code,'element-files',message);
 const api={
  // Files of a project, newest first per kind.
  async list(mode,code){await known(mode,code);
   const rows=await db.all('SELECT id,code,kind,name,size,sha256,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version FROM element_files WHERE code=? ORDER BY kind,uploaded_at DESC,id DESC',code);
   return {files:rows.map(shape),kinds:fileKinds};},
  // data: the file as base64. The rows are read now; a file that cannot be read is refused with the reason.
  async upload(mode,{by,code,kind,name,data}){await known(mode,code);if(!fileKinds[kind])throw bad('Choose Production or Plates');
   const raw=String(data??'').replace(/^data:[^,]*;base64,/,'');if(!raw||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))throw bad('The file could not be read');
   const buf=Buffer.from(raw,'base64');if(buf.length>maxFileBytes)throw bad('The Excel file must be under 15 MB');
   const file=cleanName(name);if(!/\.(xlsx|xlsm)$/i.test(file))throw bad(/\.xls$/i.test(file)?'This is an old .xls workbook. Save it as .xlsx in Excel and add it again.':'Choose an Excel file (.xlsx or .xlsm)');
   let parsed;try{parsed=parseElementWorkbook(readWorkbook(buf),kind);}catch(e){throw bad(e.message);}
   const sha=createHash('sha256').update(buf).digest('hex');
   return db.tx(async()=>{
    const same=await db.get('SELECT name FROM element_files WHERE code=? AND kind=? AND sha256=?',code,kind,sha);if(same)throw bad(`This file is already added (“${same.name}”)`,409);
    const before=await db.get("SELECT id,name FROM element_files WHERE code=? AND kind=? AND status='active'",code,kind);
    if(before)await db.run("UPDATE element_files SET status='outdated',version=version+1 WHERE id=?",before.id);
    const summary=summarizeRows(parsed.rows);
    const id=await db.insert('INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,sheet,status,uploaded_by,uploaded_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
     code,kind,file,buf.length,sha,raw,JSON.stringify(parsed.rows),parsed.rows.length,JSON.stringify(parsed.columns),JSON.stringify(summary),parsed.sheet||'','active',by,now(),1);
    await log(mode,code,`${by} added ${fileKinds[kind]} Excel “${file}” (${parsed.rows.length} rows, ${summary.marks} marks) as Active${before?`; “${before.name}” is now Outdated`:''}`);
    return shape(await row(id));});},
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
  async register(mode,code){await known(mode,code);
   const files=await db.all("SELECT id,name,status,rows_json FROM element_files WHERE code=? AND kind='production' AND status<>'inactive' ORDER BY id",code);
   const active=files.find(f=>f.status==='active');
   const flags={};for(const r of await db.all('SELECT element,flag,value,updated_by,updated_at,version FROM element_flags WHERE code=? ORDER BY element,flag',code))(flags[r.element]??={})[r.flag]={on:!!Number(r.value),by:r.updated_by,at:r.updated_at,version:Number(r.version)};
   if(!active)return {file:null,rows:[],flags,flagNames:elementFlags,drawings:{available:false,reason:'Add the Production Excel (from Revit) to see the element list with control numbers and mark history.'}};
   const rows=JSON.parse(active.rows_json),history=markHistories(files.map(f=>JSON.parse(f.rows_json)));
   const last=files.length>1?JSON.parse(files[files.length-2].rows_json):[];
   const now=new Set(rows.map(r=>r.controlNo).filter(Boolean)),removed=files[files.length-1]===active?last.filter(r=>r.controlNo&&!now.has(r.controlNo)&&!isPlaceholderMark(r.mark)).length:0;
   const drawings=await api.drawings(code);
   const pdf=drawings.available?matchDrawings(rows.map(r=>r.mark),drawings.files):{};
   return {file:{id:active.id,name:active.name},removed,rows:rows.map(r=>({...r,history:r.controlNo?history[r.controlNo]||[]:[],pdf:pdf[r.mark]||null})),flags,flagNames:elementFlags,
    drawings:{available:drawings.available,reason:drawings.reason||'',folder:drawings.dir||'',files:drawings.files?.length||0,scannedAt:drawings.at||null}};},
  // The drawing PDFs of a project (cached for a minute). Read only: nothing is ever written to the share.
  async drawings(code){const hit=scans.get(code);if(hit&&Date.now()-hit.time<60000)return hit;
   const where=await roots();let dir=null;try{dir=await productionFolder(where,code);}catch{}
   const result=dir?{available:true,dir,files:await scanDrawings(dir),at:new Date().toISOString(),time:Date.now()}:{available:false,reason:where.length?`No ~Production folder of ${code} was found under ${where.join(' or ')}.`:'No project folders are set (Zoho connection page → Project folders).',files:[],time:Date.now()};
   scans.set(code,result);return result;},
  // One PDF of the project's ~Production folder, for opening in the browser.
  async pdf(mode,code,path){await known(mode,code);const d=await api.drawings(code);if(!d.available)throw bad(d.reason,404);
   const full=safePdfPath(d.dir,path);try{return {name:basename(full),data:await readFile(full)}}catch{throw bad('That PDF is no longer there — it may have been moved',404);}},
  // A manual tick on a mark (OVV checked). version must be the one the screen showed (409 otherwise).
  async setFlag(mode,{by,code,element,flag,on,version=0}){await known(mode,code);if(!elementFlags[flag])throw bad('Unknown tick');const mark=String(element??'').trim().slice(0,60);if(!mark)throw bad('Choose an element');
   return db.tx(async()=>{const r=await db.get('SELECT value,version FROM element_flags WHERE code=? AND element=? AND flag=?',code,mark,flag);
    if((r?Number(r.version):0)!==Number(version||0))throw bad('Someone else changed this tick — reload to see it',409);
    const v=(r?Number(r.version):0)+1,at=now();
    await db.run('INSERT INTO element_flags(code,element,flag,value,updated_by,updated_at,version) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code,element,flag) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at,version=excluded.version',code,mark,flag,on?1:0,by,at,v);
    await log(mode,code,`${by} ${on?'ticked':'cleared'} ${elementFlags[flag]} on ${mark}`);return {element:mark,flag,on:!!on,by,at,version:v};});},
  // ── Moving PDFs between folders of ~Production (Admin only: auth.mjs) ──
  // The project folders (Admin): where they come from, whether each can be read now, and who saved them last.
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
  // Rows of the Active file of a kind (the project's skeleton), or null.
  async activeRows(code,kind='production'){const f=await db.get("SELECT id,name,rows_json FROM element_files WHERE code=? AND kind=? AND status='active'",code,kind);
   return f?{id:f.id,name:f.name,rows:JSON.parse(f.rows_json)}:null;},
 };
 return api;
}
