// Excel files of a project's element register: Production (the constructions list exported from Revit / the model)
// and Plates (embeds). Shared by the server and the browser so both apply the same rules.
// Column headings are recognised by their usual spellings (MARK / CONTROL_MARK / PIECE MARK, CONTROL NO. / ACN…),
// the same way Product Schedule reads them.
export const fileKinds={production:'Production',plates:'Plates'};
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
// The category (group) of a row: the first of these columns the file has.
const categoryHeads=['FAMILY','NAME','CATEGORY','TYPES','TYPE','GROUP'];
export const normalizeHeader=text=>String(text??'').toUpperCase().replace(/[^A-Z0-9]+/g,'');
const byAlias=new Map(Object.entries(aliases).flatMap(([field,list])=>list.map(a=>[a,field])));
export const canonicalHeader=text=>byAlias.get(normalizeHeader(text))||null;

// rows: the sheet as an array of rows (arrays of cell text). Finds the heading row (the first one, within the first 20,
// with a MARK column) and returns {columns, rows:[{category, mark, controlNo, count, …, extra}]}, or throws a plain message.
export function parseElementSheet(sheet,kind='production'){
 if(!fileKinds[kind])throw new Error('Choose Production or Plates');
 const table=(sheet||[]).map(r=>(r||[]).map(c=>String(c??'').trim()));
 const at=table.slice(0,20).findIndex(r=>r.some(c=>canonicalHeader(c)==='mark'));
 if(at<0)throw new Error(kind==='plates'?'This workbook has no readable MARK column. A plates file needs a MARK column and a Description column.':'This workbook has no readable MARK column. Every production file needs a mark column (MARK, CONTROL_MARK or PIECE MARK).');
 const head=table[at],index={};head.forEach((h,i)=>{const f=canonicalHeader(h);if(f&&index[f]==null)index[f]=i;});
 if(kind==='plates'){
  if(index.controlNo!=null)throw new Error('This looks like a production file, not a plates file: it has a CONTROL NO. column. Add it under Production.');
  if(index.description==null)throw new Error('This workbook has no readable Description column. A plates file needs a MARK column and a Description column.');
 }
 const catIndex=categoryHeads.map(n=>head.findIndex(h=>normalizeHeader(h)===n)).find(i=>i>=0)??-1;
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

// Workbook (all sheets) → the first sheet with a MARK heading. sheets: [{name, rows}].
export function parseElementWorkbook(sheets,kind){
 let first;for(const s of sheets||[]){try{return {sheet:s.name,...parseElementSheet(s.rows,kind)};}catch(e){first??=e;}}
 throw first||new Error('This workbook has no sheets.');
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
