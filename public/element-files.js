// Excel files of a project's element register: Production (the constructions list exported from Revit / the model)
// and Plates (embeds), and the customer's Schedule (a date for each control number, such as "Shop Card to L/T"). Shared by the server and the browser so both apply the same rules.
// Column headings are recognised by their usual spellings (MARK / CONTROL_MARK / PIECE MARK, CONTROL NO. / ACN…),
// the same way Product Schedule reads them.
export const fileKinds={production:'Production',plates:'Plates',schedule:'Schedule'};
export const fileStatuses=['active','outdated','inactive'];
export const maxFileBytes=15*1024*1024;

const aliases={
 mark:['MARK','CONTROLMARK','PIECEMARK','MARKNO','MARKNUMBER','PIECE'],
 controlNo:['CONTROLNO','CONTROLNUMBER','CONTROLNUM','CONTROL','CTRLNO','CONTROLN','ACN'],
 count:['COUNT','REQD','REQUIRED','QTY','QTYREQD','QUANTITY','PCS','PIECES'],
 depth:['DEPTH','DIMDEPTH','THICKNESS','THK','HEIGHT','DIMHEIGHT','HT'],
 width:['WIDTH','DIMWIDTH'],
 length:['LENGTH','DIMLENGTH','LENGHT'],
 weight:['WEIGHT','DIMWEIGHT','WT','WEIGHTLBS','WGT'],
 oldMark:['OLDMARK','PREVIOUSMARK','PREVMARK'],
 description:['DESCRIPTION','DESC'],
};
// The category (group) of a row is the first column of the heading row, whatever it is called (CODE, FAMILY, NAME…),
// unless that column is a known one (MARK, CONTROL NO…); then the first of these named columns the file has.
const categoryHeads=['FAMILY','NAME','CATEGORY','TYPES','TYPE','GROUP'];
export const normalizeHeader=text=>String(text??'').toUpperCase().replace(/[^A-Z0-9]+/g,'');
const byAlias=new Map(Object.entries(aliases).flatMap(([field,list])=>list.map(a=>[a,field])));
// A heading with a prefix before a dot (Content.CONTROL_NUMBER, from a Revit / Power Query export) is read by its last part.
export const canonicalHeader=text=>{const t=String(text??''),tail=t.includes('.')?t.slice(t.lastIndexOf('.')+1):'';return byAlias.get(normalizeHeader(t))||(normalizeHeader(tail)&&byAlias.get(normalizeHeader(tail)))||null;};

// rows: the sheet as an array of rows (arrays of cell text). Finds the heading row (the first one, within the first 20,
// with a MARK column) and returns {columns, rows:[{category, mark, controlNo, count, …, extra}]}, or throws a plain message.
export function parseElementSheet(sheet,kind='production'){
 if(!fileKinds[kind])throw new Error('Choose Production, Plates or Schedule');
 if(kind==='schedule')return parseScheduleSheet(sheet);
 const table=(sheet||[]).map(r=>(r||[]).map(c=>String(c??'').trim()));
 const at=table.slice(0,20).findIndex(r=>r.some(c=>canonicalHeader(c)==='mark'));
 if(at<0)throw new Error(kind==='plates'?'This workbook has no readable MARK column. A plates file needs a MARK column and a Description column.':'This workbook has no readable MARK column. Every production file needs a mark column (MARK, CONTROL_MARK or PIECE MARK).');
 const head=table[at],index={};head.forEach((h,i)=>{const f=canonicalHeader(h);if(f&&index[f]==null)index[f]=i;});
 if(kind==='plates'){
  if(index.controlNo!=null)throw new Error('This looks like a production file, not a plates file: it has a CONTROL NO. column. Add it under Production.');
  if(index.description==null)throw new Error('This workbook has no readable Description column. A plates file needs a MARK column and a Description column.');
 }
 const firstCol=head.findIndex(h=>h),catIndex=firstCol>=0&&!canonicalHeader(head[firstCol])?firstCol:categoryHeads.map(n=>head.findIndex(h=>normalizeHeader(h)===n)).find(i=>i>=0)??-1;
 const columns=head.map((h,i)=>({index:i,header:h||`Column ${i+1}`,field:canonicalHeader(h)||(i===catIndex?'category':null)})).filter(c=>head[c.index]);
 const get=(r,f)=>index[f]==null?'':(r[index[f]]||'');
 const rows=[];
 for(const r of table.slice(at+1)){const mark=get(r,'mark');if(!mark)continue;
  const extra={};for(const c of columns)if(!c.field&&r[c.index])extra[c.header]=r[c.index];
  const count=Number(String(get(r,'count')).replace(',','.'));
  rows.push({category:catIndex>=0?(r[catIndex]||''):'',mark,controlNo:get(r,'controlNo'),count:get(r,'count')===''||!Number.isFinite(count)?null:count,
   depth:get(r,'depth'),width:get(r,'width'),length:get(r,'length'),weight:get(r,'weight'),oldMark:get(r,'oldMark'),description:get(r,'description'),extra});}
 if(!rows.length)throw new Error('This workbook has no data rows under its heading row.');
 return {columns:columns.map(({header,field})=>({header,field})),rows};
}

// ── Schedule: the customer's dates by control number (Samsung: "Taylor 1 FAB 2 - Shop Card Schedule by PID", column
// "Shop Card to L/T"). The file is sent again when dates move, so the dates follow the control number, not the row.
// The date column is the first heading with one of these words (SHOP CARD first).
const scheduleDateHeads=['SHOPCARD','DUEDATE','DEADLINE','DATE'];
// Other columns of the schedule shown beside the date, by their heading (the part after a dot: Content.Location):
// the plant (Location: Lithko, Tindall-TX…), the Product Code and the concrete's Mix Design (Mix #1, CHN685…).
export const scheduleExtraFields=[['location','LOCATION'],['productCode','PRODUCTCODE'],['mixDesign','MIXDESIGN']];
const tailHeader=h=>normalizeHeader(String(h??'').includes('.')?String(h).slice(String(h).lastIndexOf('.')+1):h);
const isoDay=(y,m,d)=>{const t=new Date(Date.UTC(y,m-1,d));return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):'';};
// An Excel day number (46332) or a written date (2026-11-06, or 11/6/2026 month first, as in US files) → 'YYYY-MM-DD';
// '' when the cell is not a date.
export function excelDate(value){
 const s=String(value??'').trim();if(!s)return '';
 if(/^\d+(\.\d+)?$/.test(s)){const n=Math.floor(Number(s));return n>=20000&&n<=80000?new Date(Date.UTC(1899,11,30)+n*864e5).toISOString().slice(0,10):'';}
 let m=/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/.exec(s);if(m)return isoDay(+m[1],+m[2],+m[3]);
 m=/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);if(m)return isoDay(m[3].length===2?2000+Number(m[3]):Number(m[3]),+m[1],+m[2]);
 return '';
}
// The key a control number is matched by: trimmed, upper case (FAB-01-29-0524).
export const controlKey=v=>String(v??'').trim().toUpperCase();
// rows: the sheet. The heading row has a CONTROL NO. column and a date column. Returns {columns, rows:[{category, mark,
// controlNo, date, location, productCode, mixDesign}]}: category is the date's month (YYYY-MM, or "No date") so the file's summary shows dates per month.
export function parseScheduleSheet(sheet){
 const table=(sheet||[]).map(r=>(r||[]).map(c=>String(c??'').trim()));
 const dateIndex=head=>{for(const k of scheduleDateHeads){const i=head.findIndex(h=>normalizeHeader(h).includes(k));if(i>=0)return i;}return -1;};
 const at=table.slice(0,20).findIndex(r=>r.some(c=>canonicalHeader(c)==='controlNo')&&dateIndex(r)>=0);
 if(at<0)throw new Error(table.slice(0,20).some(r=>r.some(c=>canonicalHeader(c)==='controlNo'))?'This workbook has no date column. A schedule needs a CONTROL NO. column and a date column (Shop Card to L/T, Due date…).':'This workbook has no readable CONTROL NO. column. A schedule needs a CONTROL NO. column and a date column (Shop Card to L/T, Due date…).');
 const head=table[at],ci=head.findIndex(h=>canonicalHeader(h)==='controlNo'),di=dateIndex(head),mi=head.findIndex(h=>canonicalHeader(h)==='mark');
 const extras=scheduleExtraFields.map(([field,name])=>({field,i:head.findIndex(h=>tailHeader(h)===name)})).filter(x=>x.i>=0);
 const rows=[];
 for(const r of table.slice(at+1)){const controlNo=r[ci]||'';if(!controlNo)continue;const date=excelDate(r[di]);
  const row={category:date?date.slice(0,7):'No date',mark:mi>=0?r[mi]||'':'',controlNo,date};for(const x of extras)row[x.field]=r[x.i]||'';rows.push(row);}
 if(!rows.length)throw new Error('This workbook has no data rows under its heading row.');
 return {columns:[{header:head[ci],field:'controlNo'},{header:head[di],field:'date'},...(mi>=0?[{header:head[mi],field:'mark'}]:[]),...extras.map(x=>({header:head[x.i],field:x.field}))],rows};
}
// The dates of the Active schedule by control number, and the date the file before it gave when that one was different:
// {KEY: {date, was, location, productCode, mixDesign}} (was: only when the control number was in the previous file with another
// date; location, productCode and mixDesign only when the file has them).
export function scheduleDates(rows,previous=null){
 const before=new Map((previous||[]).map(r=>[controlKey(r.controlNo),r.date||'']));const out={};
 for(const r of rows||[]){const k=controlKey(r.controlNo);if(!k)continue;const d={date:r.date||''};for(const [f] of scheduleExtraFields)if(r[f])d[f]=r[f];if(before.has(k)&&before.get(k)!==d.date)d.was=before.get(k);out[k]=d;}
 return out;
}
// The PID a control number ends with, with its group: FAB-03A-28-02116 → FAB#2116. The customer's schedule and the
// Production Excel can write the middle parts differently (FAB-03A-28-… against FAB-03-28-…, or another grid number),
// while group and PID stay the same. null when the number has no such form.
export function pidKey(v){
 const parts=controlKey(v).split('-');if(parts.length<3||!/^[A-Z]+$/.test(parts[0])||!/^\d+$/.test(parts[parts.length-1]))return null;
 return parts[0]+'#'+Number(parts[parts.length-1]);
}
// The schedule's dates (scheduleDates) keyed by the list's control numbers. A number of the list that is not in the
// schedule as written takes the date of the schedule's number with the same group and PID, when exactly one number on
// each side has that PID and the schedule's number is not itself in the list. Such an entry keeps the schedule's number
// in `scheduleNo` and is moved, not copied, so it is no longer counted as a number the list does not have.
export function matchScheduleDates(dates,controlNos){
 const out={...(dates||{})},list=[...new Set((controlNos||[]).map(controlKey).filter(Boolean))],inList=new Set(list);
 const count=keys=>{const m=new Map();for(const k of keys){const p=pidKey(k);if(p)m.set(p,(m.get(p)||0)+1);}return m;};
 const listPids=count(list),free=Object.keys(out).filter(k=>!inList.has(k)),freePids=count(free),byPid=new Map(free.map(k=>[pidKey(k),k]));
 for(const k of list){if(out[k])continue;const p=pidKey(k);if(!p||listPids.get(p)!==1||freePids.get(p)!==1)continue;
  const from=byPid.get(p);out[k]={...out[from],scheduleNo:from};delete out[from];}
 return out;
}

// Workbook (all sheets) → the first sheet with a MARK heading (a schedule: with CONTROL NO. and a date). sheets: [{name, rows}].
export function parseElementWorkbook(sheets,kind){
 let first;for(const s of sheets||[]){try{return {sheet:s.name,...parseElementSheet(s.rows,kind)};}catch(e){first??=e;}}
 throw first||new Error('This workbook has no sheets.');
}

// A Production file without a category column (Family…), such as a CSV of CONTROL_NUMBER and CONTROL_MARK, changes only
// what it has. Its rows are matched to the Active file by control number, and what it lacks (category, sizes, weight,
// other columns) is taken from there. Control numbers it does not list keep their row, new ones are added, and rows
// without a control number cannot be matched and are left out.
export const isPartialFile=columns=>!(columns||[]).some(c=>c.field==='category');
const rowFields=['mark','controlNo','count','depth','width','length','weight','oldMark','description'];
export function mergeRows(parsed,previous){
 const fields=new Set(parsed.columns.map(c=>c.field).filter(Boolean)),extras=parsed.columns.filter(c=>!c.field).map(c=>c.header);
 if(!fields.has('controlNo'))throw new Error('A file without a Family column changes the marks by control number: it needs a CONTROL_NUMBER column.');
 const incoming=new Map();let skipped=0;
 for(const r of parsed.rows){const k=controlKey(r.controlNo);if(k)incoming.set(k,r);else skipped++;}
 const used=new Set(),rows=[];let changed=0,kept=0;
 for(const p of previous.rows||[]){const k=controlKey(p.controlNo),n=k&&incoming.get(k);if(!n){rows.push(p);kept++;continue;}used.add(k);
  const r={...p,extra:{...(p.extra||{})}};
  for(const f of rowFields)if(fields.has(f))r[f]=n[f];
  for(const h of extras){const v=n.extra?.[h];if(v!=null&&v!=='')r.extra[h]=v;else delete r.extra[h];}
  if(r.mark!==p.mark)changed++;rows.push(r);}
 let added=0;for(const [k,n] of incoming)if(!used.has(k)){rows.push(n);added++;}
 const columns=[...(previous.columns||[])];
 for(const c of parsed.columns)if(!columns.some(x=>c.field?x.field===c.field:!x.field&&x.header===c.header))columns.push(c);
 return {columns,rows,changed,added,kept,skipped};
}

// Short summary of a file's rows for the list: categories with their row counts, unique marks.
export function summarizeRows(rows){
 const cats=new Map();for(const r of rows||[])cats.set(r.category||'—',(cats.get(r.category||'—')||0)+1);
 return {rows:(rows||[]).length,marks:new Set((rows||[]).map(r=>r.mark)).size,categories:[...cats].map(([name,count])=>({name,count}))};
}

// A mark that only holds a place until the real one is given (DT0, W0, ST0, С-ХХХ).
export const isPlaceholderMark=mark=>/^[A-ZА-ЯІЇЄҐ]+-?0$/i.test(String(mark||'').trim())||/[XХ]{3}/i.test(String(mark||''));
// Marks a control number had over the files, oldest first, without repeats or placeholders: {controlNo: ['DT-138','T-001']}.
// files: the rows of each Production file in the order they were added. Only numbers whose mark changed are kept.
export function markHistories(files){
 const seen={};
 for(const rows of files||[])for(const r of rows||[]){if(!r.controlNo||isPlaceholderMark(r.mark))continue;const list=seen[r.controlNo]??=[];if(list[list.length-1]!==r.mark)list.push(r.mark);}
 return Object.fromEntries(Object.entries(seen).filter(([,list])=>list.length>1));
}

// Project folders the drawing PDFs are looked up in (set by the administrator): one full path per line, first one that
// has the project wins. A drive path (Z:\…), a network path (\\server\share\…) or a Linux path (/…); at most 10, each
// at most 400 characters, no control characters, no ".." parts; blanks and repeats are dropped.
export const maxProjectFolders=10;
export function parseProjectFolders(value){
 const lines=(Array.isArray(value)?value:String(value??'').split(/\r?\n/)).map(v=>String(v??'').trim().replace(/^"(.*)"$/,'$1').trim()).filter(Boolean);
 const folders=[],errors=[],seen=new Set();
 for(const f of lines){
  const key=f.toLowerCase().replace(/[\\/]+$/,'');if(seen.has(key))continue;seen.add(key);
  if(f.length>400)errors.push(`Too long: ${f.slice(0,60)}…`);
  else if(/[\u0000-\u001f\u007f]/.test(f))errors.push(`Not a folder path: ${f.slice(0,60)}`);
  else if(!/^([A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+|\/)/.test(f))errors.push(`Use a full path (Z:\\… or \\\\server\\share\\…): ${f.slice(0,60)}`);
  else if(f.split(/[\\/]/).includes('..'))errors.push(`".." is not allowed: ${f.slice(0,60)}`);
  else folders.push(f.replace(/(.)[\\/]+$/,'$1'));
 }
 if(folders.length>maxProjectFolders)errors.push(`At most ${maxProjectFolders} folders`);
 return {folders:folders.slice(0,maxProjectFolders),errors};
}
