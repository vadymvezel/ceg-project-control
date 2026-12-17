// The plates each structure is modelled with: one CSV per mark, written by Revit when the production file is saved,
// "REVIT MODEL\…PRODUCT…\<element folder>\PLATES VERSION\RG-1002.csv" (CONTROL_MARK, CEG_VERSION, Count, JOB USE). Its
// versions are compared with the project's plates list; a plate in another version is an audit error of the structure until
// the model is saved with the right one. Read only, nothing is stored or written.
import {readdir,readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {markKey} from './drawings.mjs';
import {parseCsv} from './plate-status.mjs';

const MAX=1024*1024,norm=v=>String(v??'').toUpperCase().replace(/[^A-Z]/g,'');
// "SFX600*" is SFX600: the star only says the formwork is reused.
const plateKey=v=>String(v??'').replace(/\*/g,'').trim().replace(/\s+/g,' ').toUpperCase();
// "V2.0", "v2", "2.0" are the same version.
const versionKey=v=>{const s=String(v??'').trim().toUpperCase().replace(/^V(?=[\d.])/,'');return /^\d+(\.\d+)?$/.test(s)?String(Number(s.split('.')[0]))+'.'+Number(s.split('.')[1]||0):s;};

// [{mark, version, count}]; throws when it is not such a file.
export function readMarkPlates(text){
 const [head,...rows]=parseCsv(text),names=(head||[]).map(norm),at=names.findIndex(n=>n==='CONTROLMARK'||n==='MARK'),ver=names.findIndex(n=>n==='CEGVERSION'||n==='VERSION'),n=names.indexOf('COUNT');
 if(at<0||ver<0)throw new Error('it needs the columns CONTROL_MARK and CEG_VERSION');
 return rows.map(r=>({mark:String(r[at]??'').trim(),version:String(r[ver]??'').trim(),count:n<0?null:Number(r[n])||0})).filter(p=>p.mark);}

// plates: of one structure; list: the rows of the plates list. bad = another version than the list's; unlisted = plates
// with a version that the list does not have (or has without a version): they cannot be compared and are no error.
export function comparePlates(plates,list){
 const want=new Map();for(const r of list){const key=Object.keys(r.extra||{}).find(k=>norm(k)==='VERSION'),v=key?String(r.extra[key]).trim():'',k=plateKey(r.mark);if(!want.get(k))want.set(k,v);}
 const bad=[],unlisted=[],seen=new Set();let same=0;
 for(const p of plates){const k=plateKey(p.mark),id=k+'|'+versionKey(p.version);if(seen.has(id))continue;seen.add(id);const v=want.get(k);
  if(!v){if(p.version)unlisted.push(p.mark);}
  else if(versionKey(v)===versionKey(p.version))same++;
  else bad.push({mark:p.mark,model:p.version,list:v,count:p.count});}
 return {bad,unlisted,same};}

const skip=/^[._~]|void/i,list=async dir=>{try{return await readdir(dir,{withFileTypes:true});}catch{return [];}};
// reader(project folder) → Map(mark key → {mark, file, folder, at, plates} or {…, error}). The folders are looked at once in
// 30 seconds, a file is read again only when it changed; one Revit is still writing keeps its last good content.
export function createMarkPlatesReader({settle=3000,every=30000}={}){const kept=new Map(),looks=new Map();
 const read=async f=>{const last=kept.get(f.full),id=f.time+'|'+f.size;if(last?.id===id)return last.result;
  if(last&&!last.result.error&&Math.abs(Date.now()-f.time)<settle)return last.result;
  const about={mark:f.name.replace(/\.csv$/i,''),file:f.name,folder:f.folder,at:new Date(f.time).toISOString()};let result;
  try{if(f.size>MAX)throw new Error('it is larger than 1 MB');const b=await readFile(f.full),text=b[0]===0xff&&b[1]===0xfe?b.toString('utf16le'):b.toString('utf8');result={...about,plates:readMarkPlates(text)};}
  catch(e){result={...about,plates:[],error:e.message};}
  kept.set(f.full,{id,result});return result;};
 const look=async dir=>{const found=[],model=join(dir,'REVIT MODEL');
  for(const p of (await list(model)).filter(e=>e.isDirectory()&&/product/i.test(e.name)&&!skip.test(e.name))){
   const product=join(model,p.name),subs=(await list(product)).filter(e=>e.isDirectory()&&!skip.test(e.name));
   const folders=await Promise.all(subs.map(async s=>isVersions(s.name)?[[s.name]]:(await list(join(product,s.name))).filter(e=>e.isDirectory()&&isVersions(e.name)).map(e=>[s.name,e.name])));
   for(const sub of folders.flat())for(const e of await list(join(product,...sub))){if(!e.isFile()||!/\.csv$/i.test(e.name)||/^[~.]/.test(e.name))continue;
    const full=join(product,...sub,e.name);try{const s=await stat(full);found.push({full,name:e.name,folder:['REVIT MODEL',p.name,...sub].join('\\'),time:s.mtimeMs,size:s.size});}catch{}}}
  const out=new Map();for(const f of found.sort((a,b)=>a.time-b.time)){const k=markKey(f.name.replace(/\.csv$/i,''));if(k)out.set(k,await read(f));} // the newest file of a mark wins
  return out;};
 return dir=>{if(!dir)return Promise.resolve(new Map());const last=looks.get(dir);if(last&&Date.now()-last.at<every)return last.result;
  const result=look(dir);looks.set(dir,{at:Date.now(),result});result.catch(()=>looks.delete(dir));return result;};}
const isVersions=name=>/^plates?[\s_-]*versions?$/i.test(name);
