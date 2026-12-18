// The control numbers written in a drawing PDF ("PIDS:SUE-03-68-0612" in its title block). The file name says only the
// mark; one PDF often covers just some of the control numbers of that mark. Only read, never changed.
// The text is read with PDF.js in a worker thread, so a project's first reading (minutes) never holds up the app. What
// was read is kept in pdf_numbers by path, size and time: a file is read again only when it changed.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

// The level may carry a letter: SUW-02A-08-01504, SUW-02P-08-01716.
const pattern=/(?<![A-Z0-9])[A-Z]{2,4}-\d{2}[A-Z]?-\d{2}-\d{3,5}(?!\d)/g;
// Goes up when the reading finds more than before: every PDF read by an older reader is read again (kept in "modified",
// so an older CEG One after a rollback reads them again too).
const READER='r2|';
export const numbersIn=text=>[...new Set(String(text||'').match(pattern)||[])].sort();
// A control number compared without the leading zeros of its last part, which are written both ways (01128, 1128).
export const numberKey=no=>String(no||'').trim().toUpperCase().replace(/\s+/g,'').replace(/-0+(?=\d+$)/,'-');

// Reads files one after another in a worker: [{path, full}] → onFile(path, numbers | null when it could not be read).
export function readInWorker(files,onFile){
 return new Promise(done=>{const w=new Worker(fileURLToPath(import.meta.url),{workerData:{pdfNumbers:files},stdout:true,stderr:true});w.unref();
  w.on('message',m=>onFile(m.path,m.numbers));w.on('error',()=>done());w.on('exit',()=>done());});
}
if(!isMainThread&&workerData?.pdfNumbers){
 const {readFile}=await import('node:fs/promises'),{getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 for(const f of workerData.pdfNumbers){let numbers=null,task=null;
  try{task=getDocument({data:new Uint8Array(await readFile(f.full)),verbosity:0,isEvalSupported:false,useSystemFonts:false});
   const doc=await task.promise,found=new Set();
   for(let i=1;i<=doc.numPages;i++){const text=await(await doc.getPage(i)).getTextContent();for(const n of numbersIn(text.items.map(x=>(x.str||'')+(x.hasEOL?'\n':'')).join('')))found.add(n);}
   numbers=[...found].sort();}catch{}
  try{await task?.destroy();}catch{}
  parentPort.postMessage({path:f.path,numbers});}
}

// numbers(code, dir, files) → {byPath: {path: [numbers]}, pending}: what is known now; the rest is being read (pending
// files) and is there on the next look. A file that could not be read is tried again after ten minutes.
export function createNumberReader(store,{read=readInWorker,wait=1500}={}){
 const {db}=store,known=new Map(),running=new Map(),failed=new Map(),stampOf=f=>`${f.size||0}|${READER}${f.modified||''}`;
 const load=async code=>{if(!known.has(code))known.set(code,new Map((await db.all('SELECT path,size,modified,numbers_json FROM pdf_numbers WHERE code=?',code)).map(r=>[r.path,{stamp:`${Number(r.size)||0}|${r.modified}`,numbers:JSON.parse(r.numbers_json)}])));return known.get(code);};
 const save=async(code,f,numbers)=>{known.get(code).set(f.path,{stamp:stampOf(f),numbers});
  await db.run('INSERT INTO pdf_numbers(code,path,size,modified,numbers_json,read_at) VALUES(?,?,?,?,?,?) ON CONFLICT(code,path) DO UPDATE SET size=excluded.size,modified=excluded.modified,numbers_json=excluded.numbers_json,read_at=excluded.read_at',code,f.path,f.size||0,READER+(f.modified||''),JSON.stringify(numbers),new Date().toISOString());};
 return async function numbers(code,dir,files){
  const have=await load(code),fresh=f=>have.get(f.path)?.stamp===stampOf(f);
  const missing=files.filter(f=>!fresh(f)&&!(failed.get(code+'|'+f.path+'|'+stampOf(f))>Date.now()-600000));
  if(missing.length&&!running.has(code)){const byPath=new Map(missing.map(f=>[f.path,f])),saving=[];
   running.set(code,(async()=>{try{await read(missing.map(f=>({path:f.path,full:join(dir,...f.path.split('/'))})),(path,list)=>{const f=byPath.get(path);if(!f)return;
     if(list)saving.push(save(code,f,list).catch(()=>{}));else failed.set(code+'|'+path+'|'+stampOf(f),Date.now());});await Promise.all(saving);}catch{}finally{running.delete(code);}})());}
  if(running.has(code)){let t;await Promise.race([running.get(code),new Promise(r=>{t=setTimeout(r,wait);})]);clearTimeout(t);}
  return {byPath:Object.fromEntries(files.filter(fresh).map(f=>[f.path,have.get(f.path).numbers])),pending:running.has(code)?missing.filter(f=>!fresh(f)&&!failed.has(code+'|'+f.path+'|'+stampOf(f))).length:0};
 };
}
