// Drawing PDFs of a project, read (never written) from its ~Production folder on the projects share, the way
// Product Schedule finds them: the folder a PDF lies in is its status (Drawn, UKR Redmarks, Ready, Redmarks, In USA,
// JU / Job use, On hold; Void is skipped), the mark is a word of the file name, and "_OOZ" at the end is the checker.
import {readdir,stat,open,rename,unlink,mkdir} from 'node:fs/promises';
import {existsSync,statSync} from 'node:fs';
import {join,resolve,sep,extname} from 'node:path';
import {numberKey} from './pdf-numbers.mjs';

export const drawingStages={drawn:{label:'Drawn',rank:1},ukr:{label:'UKR checked',rank:2},ready:{label:'Ready',rank:3},redmarks:{label:'USA redmarks',rank:4},
 inusa:{label:'In USA',rank:5},jobuse:{label:'Job use',rank:6},onhold:{label:'On hold',rank:0},folder:{label:'Folder',rank:0}};
// The folders projects are looked up in, in this order. The administrator sets them in CEG One (Zoho connection page →
// Project folders); CEG_DRAWINGS_ROOT (one folder, or several separated by ";") overrides them; with neither, the
// Windows default below. A project is found in whichever folder holds it (it moves from In Progress to Finished or Hold).
export const defaultProjectsRoot=()=>process.platform==='win32'?'Z:\\01) Projects in Progress':'';
export const projectRoots=root=>(Array.isArray(root)?root:String(root||'').split(';')).map(r=>String(r).trim()).filter(Boolean);

// The status of one folder name, or null when the name says nothing ("2-Beams PB DROP-IN").
// "Sent to Tindall" is In USA for every colour and count; only its label says where it was sent (sentFolder).
const sentName=name=>/sent.*tindall/i.test(String(name||''));
export const SENT_LABEL='Sent to Tindall';
export function segmentStatus(name){
 const s=String(name||'').toLowerCase(),flat=s.replace(/[^a-z0-9]+/g,'');
 if(flat.includes('void'))return 'void';
 if(flat.includes('jobuse')||/^ju(\b|[^a-z])/.test(s))return 'jobuse';
 if(flat.includes('onhold'))return 'onhold';
 if(flat.includes('ukr'))return 'ukr';
 if(flat.includes('redmark'))return 'redmarks';
 if(flat.includes('inusa')||/^usa\b/.test(s)||sentName(s))return 'inusa';
 if(flat.includes('ready'))return 'ready';
 if(flat.includes('drawn'))return 'drawn';
 return null;
}
// Folders from the top of ~Production down to the file: the deepest one that says something wins; Void or
// Masters ("3-Columns_MASTERS") anywhere skips it: master sheets are not the drawings of the marks.
export function folderStatus(segments){
 const list=segments.map(segmentStatus);if(list.includes('void')||segments.some(s=>/master/i.test(String(s||''))))return null;
 for(let i=list.length-1;i>=0;i--)if(list[i])return list[i];return 'folder';
}
// The folder that gives the status is a Sent to Tindall one.
export const sentFolder=segments=>sentName([...segments].reverse().find(segmentStatus));
// The label of a status: Sent to Tindall when a PDF at that stage lies in such a folder.
const labelOf=(status,locations)=>locations.some(l=>l.status===status&&l.sent)?SENT_LABEL:drawingStages[status].label;
// Words of a name, and every run of 1–4 neighbouring words joined: "26445_RLB-1001-PRELIM" → RLB1001, "T001" → T001.
// Cyrillic letters that look Latin are read as Latin: "С52-3064" (Cyrillic С) is mark C52-3064.
const lookalike={'А':'A','В':'B','С':'C','Е':'E','Н':'H','І':'I','К':'K','М':'M','О':'O','Р':'P','Т':'T','Х':'X','У':'Y'};
const words=name=>String(name||'').toUpperCase().replace(/[АВСЕНІКМОРТХУ]/g,ch=>lookalike[ch]).split(/[^A-Z0-9А-ЯІЇЄҐ]+/).filter(Boolean);
export const markKey=mark=>words(mark).join('');
function nameKeys(name){const w=words(name),keys=new Set();for(let i=0;i<w.length;i++){let k='';for(let j=i;j<Math.min(w.length,i+4);j++){k+=w[j];keys.add(k);}}return keys;}
export function checkerOf(fileName){const w=String(fileName).replace(/\.pdf$/i,'').split(/[^A-Za-zА-Яа-яІЇЄҐії0-9]+/).filter(Boolean),last=w[w.length-1]||'',prev=w[w.length-2]||'';
 const code=[last,prev].find(x=>/^[OО][A-ZА-ЯІЇЄҐ]{2}$/i.test(x));return code?code.toUpperCase():'';}

// The ~Production folder of a project: "<root>\<code> <name>\~Production", from the first of the roots (one folder, a
// ";"-separated list or an array) that has it. null when none has it; a root that cannot be read is skipped.
export async function productionFolder(root,code){
 if(!code)return null;
 for(const r of projectRoots(root)){
  let entries;try{if(!existsSync(r))continue;entries=await readdir(r,{withFileTypes:true});}catch{continue;}
  const entry=entries.find(d=>d.isDirectory()&&(d.name===code||d.name.startsWith(code+' ')));
  const dir=entry?join(r,entry.name,'~Production'):null;if(dir&&existsSync(dir))return dir;
 }
 return null;
}
// Every PDF under the folder (not in Void or Masters, not the .pschd side folders), with its status, checker and time.
export async function scanDrawings(dir){
 const out=[];
 async function walk(path,segments){
  let entries;try{entries=await readdir(path,{withFileTypes:true});}catch{return;}
  for(const e of entries){
   if(e.isDirectory()){if(/\.pschd\./i.test(e.name)||e.name.startsWith('.'))continue;await walk(join(path,e.name),[...segments,e.name]);continue;}
   if(!e.isFile()||extname(e.name).toLowerCase()!=='.pdf'||e.name.startsWith('~$'))continue;
   const status=folderStatus(segments);if(!status)continue;
   let modified=null,size=0;try{const st=await stat(join(path,e.name));modified=st.mtime.toISOString();size=st.size;}catch{}
   out.push({path:[...segments,e.name].join('/'),dir:segments.join('/'),category:segments[0]||'',name:e.name,status,...(sentFolder(segments)?{sent:true}:{}),checker:checkerOf(e.name),modified,size,keys:nameKeys(e.name.replace(/\.pdf$/i,''))});
  }
 }
 await walk(dir,[]);return out;
}
// For each mark: where its PDFs are, its furthest status, the checker, and whether it is duplicated
// (PDFs of one mark in two element folders, or two copies at the same stage in folders side by side; a sub-folder of
// that stage's folder, such as Redmarks/from Tindall, and revisions in one folder, _V1 _V2, are not duplicates).
export function matchDrawings(marks,files){
 const byKey=new Map();for(const f of files)for(const k of f.keys){if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push(f);}
 const result={};
 for(const m of new Set(marks)){const k=markKey(m);if(!k)continue;const found=byKey.get(k)||[];if(!found.length)continue;
  const locations=found.map(f=>({status:f.status,label:labelOf(f.status,[f]),...(f.sent?{sent:true}:{}),dir:f.dir,name:f.name,path:f.path,checker:f.checker,modified:f.modified,size:f.size||0}))
   .sort((a,b)=>drawingStages[a.status].rank-drawingStages[b.status].rank||a.path.localeCompare(b.path));
  const top=locations.reduce((best,l)=>drawingStages[l.status].rank>drawingStages[best].rank?l.status:best,locations[0].status);
  const perStage=new Map();for(const l of locations){if(!perStage.has(l.label))perStage.set(l.label,new Set());perStage.get(l.label).add(l.dir);}
  const categories=new Set(found.map(f=>f.category));
  // A folder inside another one of the same stage (Redmarks/from Tindall in Redmarks) is the same place, not a copy.
  const separate=dirs=>[...dirs].filter(d=>![...dirs].some(o=>o!==d&&d.startsWith(o+'/'))).length;
  const duplicate=categories.size>1||[...perStage.values()].some(dirs=>separate(dirs)>1);
  result[m]={status:top,label:labelOf(top,locations),checker:locations.map(l=>l.checker).filter(Boolean).pop()||'',locations,duplicate};
 }
 return result;
}
// The PDF status of each control number, for a project whose PDFs are read (pdf-numbers.mjs): rows = the element list,
// pdf = matchDrawings by mark, byPath = {path: [numbers]} of the PDFs read. Returns, per row, null or only what differs
// from its mark:
// · {pdfNo:{status,label,checker,paths}} the number is in some PDFs of its mark: the status comes from those (and from
//   PDFs that list no numbers at all); · {pdfNo:{status:'notinpdf'}} its mark's PDFs list numbers, but not this one;
// · {pdfIn:[mark]} the newest PDF of another mark lists it.
// A mark with a PDF not read yet, or with no numbers in any PDF, stays as the file names say.
export function statusByNumber(rows,pdf,byPath){
 const sets=new Map(Object.entries(byPath||{}).map(([path,list])=>[path,new Set(list.map(numberKey))])),lists=new Map(),elsewhere=new Map();
 for(const [mark,p] of Object.entries(pdf)){if(!p.locations.every(l=>sets.has(l.path)))continue;const numbered=p.locations.filter(l=>sets.get(l.path).size);if(!numbered.length)continue;lists.set(mark,numbered);
  const newest=numbered.reduce((a,b)=>String(b.modified||'')>String(a.modified||'')?b:a);
  for(const k of sets.get(newest.path)){if(!elsewhere.has(k))elsewhere.set(k,new Map());elsewhere.get(k).set(mark,newest.path);}}
 return rows.map(r=>{if(!r.controlNo)return null;const k=numberKey(r.controlNo),p=pdf[r.mark],numbered=lists.get(r.mark),out={};
  const own=new Set((p?.locations||[]).map(l=>l.path)),others=[...elsewhere.get(k)||[]].filter(([m,path])=>markKey(m)!==markKey(r.mark)&&!own.has(path)).map(([m])=>m).sort();if(others.length)out.pdfIn=others;
  if(numbered){const inIt=numbered.filter(l=>sets.get(l.path).has(k));
   if(!inIt.length)out.pdfNo={status:'notinpdf',label:'Not in PDF',checker:'',paths:[]};
   else if(inIt.length<numbered.length){const mine=p.locations.filter(l=>inIt.includes(l)||!sets.get(l.path).size),top=mine.reduce((best,l)=>drawingStages[l.status].rank>drawingStages[best].rank?l.status:best,mine[0].status);
    out.pdfNo={status:top,label:labelOf(top,mine),checker:mine.map(l=>l.checker).filter(Boolean).pop()||'',paths:mine.map(l=>l.path)};}}
  return out.pdfNo||out.pdfIn?out:null;});
}
// The PDF that tells who drew a mark: not a checker's copy (UKR Redmarks, Redmarks, "_OOZ" at the end); the earliest
// stage first (Drawn, Ready, In USA, Job use; "Sent to Tindall" and a folder that says no stage last: often copies), then the
// oldest. null when there is none.
const drawnOrder=['drawn','ready','inusa','jobuse','onhold','folder'],drawnAt=l=>drawnOrder.indexOf(l.sent?'folder':l.status);
export function drawnFile(locations){
 const list=(locations||[]).filter(l=>drawnOrder.includes(l.status)&&!l.checker);
 return list.sort((a,b)=>drawnAt(a)-drawnAt(b)||String(a.modified||'').localeCompare(String(b.modified||''))||a.path.localeCompare(b.path))[0]||null;
}
// A PDF path inside the folder, checked so nothing outside ~Production (or not a PDF) can be read.
export function safePdfPath(dir,rel){
 const full=resolve(dir,String(rel||'').replace(/\//g,sep));
 if(!full.startsWith(resolve(dir)+sep)||extname(full).toLowerCase()!=='.pdf')throw Object.assign(new Error('Not a drawing of this project'),{status:400});
 return full;
}

// ── Moving drawing PDFs between folders of ~Production (Admin only, see auth.mjs) ──
// A target is a folder inside each file's element folder ("In USA", "Drawn/UKR Redmarks"), so one move can take PDFs of
// several element folders (1-DTs, 9-Shear Walls) to the same stage. Only existing folders; nothing is ever overwritten.
const cleanRel=rel=>String(rel||'').replace(/\\/g,'/').split('/').map(s=>s.trim()).filter(Boolean);
const inside=(dir,full)=>full.startsWith(resolve(dir)+sep);
// Every folder under ~Production as "1-DTs/Drawn/UKR Redmarks", and the targets: the folders inside element folders.
export async function listFolders(dir){
 const all=[];
 async function walk(path,segments){let entries;try{entries=await readdir(path,{withFileTypes:true});}catch{return;}
  for(const e of entries)if(e.isDirectory()&&!/\.pschd\./i.test(e.name)&&!e.name.startsWith('.')){const next=[...segments,e.name];all.push(next.join('/'));await walk(join(path,e.name),next);}}
 await walk(dir,[]);
 const targets=[...new Set(all.map(f=>f.split('/').slice(1).join('/')).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 return {folders:all.sort((a,b)=>a.localeCompare(b)),targets};
}
// The stages of the status switch (Drawn | Ready | In USA | Job use) and the folder of each stage inside an element
// folder: the shallowest folder whose own status is that stage, not in Void ("1-DTs" + ready → "Drawn/Ready",
// jobuse → "JU DTs"). null when the element folder has none.
export const switchStages=['drawn','ready','inusa','jobuse'];
export function stageFolder(folders,element,stage){
 const hits=(folders||[]).map(f=>String(f).split('/')).filter(p=>p.length>1&&p[0]===element&&folderStatus(p.slice(1))===stage&&segmentStatus(p[p.length-1])===stage&&!sentName(p[p.length-1]))
  .sort((a,b)=>a.length-b.length||a.join('/').localeCompare(b.join('/')));
 return hits.length?hits[0].slice(1).join('/'):null;
}
const fileInfo=full=>{try{const s=statSync(full);return {size:s.size,modified:s.mtime.toISOString()};}catch{return null;}};
// What moving each PDF would do: ok, replace (a file of that name is there and replacing it was asked), exists (one is
// there: it stays unless replacing is asked), same, missing-folder, gone, invalid. items are paths (all to target) or
// {path, target, replace}; a target "stage:ready" means the folder of that stage in each file's element folder (needs
// folders from listFolders). With a file already there, both files' size and time are given (fromInfo, toInfo).
export function planMoves(dir,items,target,{folders=null}={}){
 const seen=new Set();
 const list=[...new Map((items||[]).map(x=>typeof x==='string'?{path:x,target}:{path:x?.path,target:x?.target??target,replace:!!x?.replace}).map(x=>[x.path,x])).values()];
 return list.map(item=>{
  const parts=cleanRel(item.path),from=parts.join('/'),name=parts[parts.length-1]||'';let full;
  const stage=/^stage:([a-z]+)$/.exec(String(item.target||''))?.[1];
  if(stage&&!switchStages.includes(stage))throw Object.assign(new Error('Choose the status to move to'),{status:400});
  const t=stage?null:cleanRel(item.target);if(!stage&&(!t.length||t.includes('..')||t.includes('.')))throw Object.assign(new Error('Choose the folder to move to'),{status:400});
  try{full=safePdfPath(dir,from);}catch{return {from,to:'',status:'invalid'};}
  if(parts.length<2)return {from,to:'',status:'invalid'};
  const sub=stage?stageFolder(folders,parts[0],stage):t.join('/');
  if(stage&&!sub)return {from,to:'',stage,status:'missing-folder'};
  const toParts=[parts[0],...cleanRel(sub),name],to=toParts.join('/'),folder=resolve(dir,...toParts.slice(0,-1)),dest=resolve(dir,...toParts);
  const base={from,to,...(stage?{stage}:{})};
  if(!inside(dir,dest))return {...base,status:'invalid'};
  if(!existsSync(full))return {...base,status:'gone'};
  if(resolve(full)===dest)return {...base,status:'same'};
  if(!existsSync(folder))return {...base,status:'missing-folder'};
  if(existsSync(dest)||seen.has(dest.toLowerCase())){const both={fromInfo:fileInfo(full),toInfo:fileInfo(dest)};
   if(item.replace&&existsSync(dest)&&!seen.has(dest.toLowerCase())){seen.add(dest.toLowerCase());return {...base,...both,status:'replace'};}
   return {...base,...both,status:'exists'};}
  seen.add(dest.toLowerCase());return {...base,status:'ok'};
 });
}
// Where a replaced PDF is kept: the Void folder next to it (Void is skipped when PDFs are read), with the time in the name,
// e.g. "1-DTs/In USA/Void/T-003 (replaced 2026-12-05 1901).pdf" (local time of the server).
export function asidePath(to,at=new Date()){
 const parts=cleanRel(to),name=parts.pop()||'',d=new Date(at),two=n=>String(n).padStart(2,'0'),stamp=`${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}`;
 return [...parts,'Void',`${name.replace(/\.pdf$/i,'')} (replaced ${stamp}).pdf`].join('/');
}
// Replaces the PDF at to with the one at from: the old one goes to its Void folder first (aside), so it can come back.
// If moving the new one in fails, the old one is put back.
export async function replaceDrawing(dir,from,to,aside){
 const dest=safePdfPath(dir,to),keep=safePdfPath(dir,aside),src=safePdfPath(dir,from);
 if(!existsSync(src))throw Object.assign(new Error('The PDF is no longer there'),{status:404});
 if(!existsSync(dest))return moveDrawing(dir,from,to);
 await mkdir(resolve(keep,'..'),{recursive:true});
 await moveDrawing(dir,to,aside);
 try{await moveDrawing(dir,from,to);}catch(e){await moveDrawing(dir,aside,to).catch(()=>{});throw e;}
}
// Moves one PDF inside ~Production. The target name is claimed first with an empty file opened "wx" (fails if anything
// is there), then the PDF is renamed over that claim, so a file someone else just put there is never replaced.
export async function moveDrawing(dir,from,to){
 const src=safePdfPath(dir,from),dest=safePdfPath(dir,to);
 if(!existsSync(src))throw Object.assign(new Error('The PDF is no longer there'),{status:404});
 const claim=await open(dest,'wx');await claim.close();
 try{await rename(src,dest);}catch(e){await unlink(dest).catch(()=>{});throw e;}
}
