// The status of the plates from Revit: the newest CSV in X_COUNT\PLATES of the project folder ("PLATES VERSION
// EXPORT.csv": MARK, Description, Checked, Job use, Version). Checked, Job use and Version come from the CSV, by mark; the
// counts, types and categories from the Plates Excel. Marks the Excel does not have are added in a category of their own.
// Read only, nothing is stored or written.
import {readdir,readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';

export const statusFolder=['X_COUNT','PLATES'];
export const csvOnly='Only in Revit CSV';
const MAX=10*1024*1024,norm=v=>String(v??'').toUpperCase().replace(/[^A-Z]/g,''),keyOf=v=>String(v??'').trim().replace(/\s+/g,' ').toUpperCase();
const STATUS=new Map([['CHECKED','Checked'],['JOBUSE','Job use'],['VERSION','Version']]);

// Rows of a CSV text: quoted cells with commas, quotes and line breaks; comma, semicolon or tab between the cells.
export function parseCsv(text){
 const s=String(text).replace(/^\ufeff/,''),head=s.slice(0,s.search(/\r?\n|$/)),sep=[',',';','\t'].sort((a,b)=>head.split(b).length-head.split(a).length)[0];
 const rows=[];let row=[],cell='',quoted=false,open=false;
 const endCell=()=>{row.push(cell);cell='';open=false;},endRow=()=>{endCell();if(row.some(c=>c.trim()))rows.push(row);row=[];};
 for(let i=0;i<s.length;i++){const c=s[i];
  if(quoted){if(c!=='"')cell+=c;else if(s[i+1]==='"'){cell+='"';i++;}else quoted=false;}
  else if(c==='"'&&!cell&&!open){quoted=true;open=true;}
  else if(c===sep)endCell();else if(c==='\n')endRow();else if(c!=='\r')cell+=c;}
 if(quoted)throw new Error('the file ends in the middle of a cell');
 if(cell||row.length)endRow();return rows;}

// {columns:['Checked',…], marks:Map(MARK → {Checked:'OVV', …}), names:Map(MARK → {mark, description})}; throws when it is not a plates export.
export function readPlateStatus(text){
 const [head,...rows]=parseCsv(text),names=(head||[]).map(norm),at=names.indexOf('MARK'),about=names.indexOf('DESCRIPTION'),first=new Map();
 const columns=names.map((n,i)=>[STATUS.get(n),i]).filter(([n])=>n);
 if(at<0||!columns.length)throw new Error('it needs a MARK column and Checked, Job use or Version');
 const marks=new Map();for(const r of rows){const k=keyOf(r[at]);if(!k||marks.has(k))continue;first.set(k,{mark:String(r[at]).trim(),description:about<0?'':String(r[about]??'').trim()});marks.set(k,Object.fromEntries(columns.map(([n,i])=>[n,String(r[i]??'').trim()])));}
 if(!marks.size)throw new Error('it has no marks');
 return {columns:columns.map(c=>c[0]),marks,names:first};}

// The plates with the status of the CSV: an empty cell there is empty here too; a mark it does not have keeps the Excel's.
// Then the marks only the CSV has, in its order.
export function withPlateStatus(rows,status){let matched=0;
 const out=rows.map(r=>{const s=status.marks.get(keyOf(r.mark));if(!s)return r;matched++;const extra={...r.extra};
  for(const [name,value] of Object.entries(s)){const key=Object.keys(extra).find(k=>norm(k)===norm(name))||name;if(value)extra[key]=value;else delete extra[key];}
  return {...r,extra};});
 const have=new Set(rows.map(r=>keyOf(r.mark))),added=[...status.names].filter(([k])=>!have.has(k)).map(([k,n])=>({category:csvOnly,mark:n.mark,controlNo:'',count:null,depth:'',width:'',length:'',weight:'',oldMark:'',description:n.description,
  extra:Object.fromEntries(Object.entries(status.marks.get(k)).filter(([,v])=>v))}));
 return {rows:[...out,...added],matched,missing:rows.length-matched,added:added.length};}

// reader(code, project folder) → {file, at, columns, marks}, null when the project has no such CSV, or {file, at, error}.
// The folder is looked at on every call and the file read again only when it changed. While Revit is still writing it (or
// it cannot be read) the last good one stays.
export function createPlateStatusReader({settle=3000}={}){const kept=new Map();
 return async(code,dir)=>{if(!dir)return null;const folder=join(dir,...statusFolder);let names;
  try{names=(await readdir(folder,{withFileTypes:true})).filter(e=>e.isFile()&&/\.csv$/i.test(e.name)&&!/^[~.]/.test(e.name)).map(e=>e.name);}catch{return null;}
  const files=[];for(const name of names)try{const s=await stat(join(folder,name));files.push({name,time:s.mtimeMs,size:s.size});}catch{}
  const f=files.sort((a,b)=>b.time-a.time||a.name.localeCompare(b.name))[0];if(!f)return null;
  const id=[f.name,f.time,f.size].join('|'),last=kept.get(code);if(last?.id===id)return last.result;
  if(last&&!last.result.error&&Math.abs(Date.now()-f.time)<settle)return last.result;
  const about={file:f.name,at:new Date(f.time).toISOString()};
  try{if(f.size>MAX)throw new Error('it is larger than 10 MB');
   const b=await readFile(join(folder,f.name)),text=b[0]===0xff&&b[1]===0xfe?b.toString('utf16le'):b.toString('utf8'),result={...about,...readPlateStatus(text)};
   kept.set(code,{id,result});return result;}
  catch(e){return last&&!last.result.error?{...last.result,newer:{...about,error:e.message}}:{...about,error:e.message};}};}
