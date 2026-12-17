// Column filters of the element list, the way Product Schedule has them: on every column "Contains" and
// "Doesn't contain" terms (separated by spaces, "quoted phrase" for a phrase), and a list of the column's values.
// A row shows if its cell contains any "Contains" term and none of the "Doesn't contain" terms. (Blanks) is an empty cell.
// More "Contains" lines (+ More: rule.also, a list) must all hold too: terms in one line are OR, the lines are AND
// (SUE-03 SUW-03 and then -66- -67- = level 03 of SUE or SUW, on grid 66 or 67).
// Shared by the browser and the tests.
export const blanks='(blanks)';
export function parseTerms(text){
 const out=[],re=/"([^"]*)"|(\S+)/g;let m;
 while((m=re.exec(String(text??'')))){const t=(m[1]??m[2]).trim().toLowerCase();if(t&&!out.includes(t))out.push(t);}
 return out;
}
const hit=(values,term)=>term===blanks?!values.length:values.some(v=>v.includes(term));
// values: the cell's values (a mark has one, a grouped mark several control numbers…).
// The Contains lines of a rule that have terms: the first field and every + More line.
export const containsLines=rule=>[rule?.contains,...(Array.isArray(rule?.also)?rule.also:[])].map(parseTerms).filter(t=>t.length);
export function matchesRule(values,rule={}){
 const list=(values||[]).map(v=>String(v??'').trim().toLowerCase()).filter(Boolean),exc=parseTerms(rule.excludes);
 if(!containsLines(rule).every(inc=>inc.some(t=>hit(list,t))))return false;
 return !exc.some(t=>hit(list,t));
}
export const activeRule=rule=>!!(containsLines(rule).length||parseTerms(rule?.excludes).length);
// valuesOf(row, key) → the cell's values. except: a column whose own filter is left out (for its values list).
export function filterByColumns(rows,filters,valuesOf,except=null){
 const rules=Object.entries(filters||{}).filter(([k,r])=>k!==except&&activeRule(r));
 return rules.length?rows.filter(row=>rules.every(([k,r])=>matchesRule(valuesOf(row,k),r))):rows;
}
// The distinct values of a column over rows, with how often each occurs and whether the rule keeps it, sorted
// naturally (T-2 before T-10). (Blanks) first when some cells are empty.
const natural=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
export function columnValues(rows,key,valuesOf,rule={}){
 const counts=new Map();let empty=0;
 for(const row of rows){const vals=(valuesOf(row,key)||[]).map(v=>String(v??'').trim()).filter(Boolean);if(!vals.length)empty++;for(const v of new Set(vals))counts.set(v,(counts.get(v)||0)+1);}
 const list=[...counts].sort((a,b)=>natural.compare(a[0],b[0])).map(([value,count])=>({value,count,isMatch:matchesRule([value],rule)}));
 return empty?[{value:blanks,count:empty,isMatch:matchesRule([],rule),blank:true},...list]:list;
}
// Adds a value to a terms field: quoted when it has a space, not repeated.
export function addTerm(text,value){
 const term=/\s/.test(value)?`"${value}"`:value;
 return parseTerms(text).includes(String(value).toLowerCase())?String(text??''):`${String(text??'').trim()} ${term}`.trim();
}
// Sorting by a column: numbers and marks in natural order (T-2 before T-10, 9 before 10); empty cells always last.
// dir 'desc' is largest first. A heading click goes largest first → smallest first → unsorted.
export function compareValues(a,b){
 const x=a==null?'':String(a).trim(),y=b==null?'':String(b).trim();
 if(!x||!y)return x?-1:y?1:0;
 const nx=Number(x),ny=Number(y);if(Number.isFinite(nx)&&Number.isFinite(ny))return nx-ny;
 return natural.compare(x,y);
}
export function sortRows(rows,key,dir,valueOf){
 if(!key)return rows;const sign=dir==='asc'?1:-1;
 return rows.map((row,i)=>({row,i,v:valueOf(row,key)})).sort((a,b)=>{const ea=a.v==null||a.v==='',eb=b.v==null||b.v==='';
  if(ea||eb)return ea===eb?a.i-b.i:ea?1:-1;return sign*compareValues(a.v,b.v)||a.i-b.i;}).map(x=>x.row);
}
export const nextSort=(sort,key)=>sort.key!==key?{key,dir:'desc'}:sort.dir==='desc'?{key,dir:'asc'}:{key:null,dir:'desc'};
// File location of a mark: only the folder a PDF lies in (its last folder: "Drawn", "Redmarks"), once per folder,
// newest first; each folder keeps its newest PDF. The first one is the folder with the freshest file.
// Redmarks (UKR Redmarks, USA Redmarks…) are not the construction's own drawing and are left out; they still count for the status.
export const isRedmark=l=>/red\s*-?\s*marks?/i.test(String(l?.dir||''));
export function folderLocations(locations){
 const byFolder=new Map();
 for(const l of locations||[]){if(isRedmark(l))continue;const folder=String(l.dir||'').split('/').filter(Boolean).pop()||'~Production',had=byFolder.get(folder);
  if(!had)byFolder.set(folder,{folder,file:l,count:1});else{had.count++;if(String(l.modified||'')>String(had.file.modified||''))had.file=l;}}
 return [...byFolder.values()].sort((a,b)=>String(b.file.modified||'').localeCompare(String(a.file.modified||''))||a.folder.localeCompare(b.folder));
}

// The category list beside the element list: every category that has elements, in the given order, with its total and
// how many are drawn (null when some element has no Drawn value, as in the By category table).
export function categoryNav(categories,items){
 const by=new Map();for(const it of items||[]){const k=it.categoryId;if(!by.has(k))by.set(k,[]);by.get(k).push(it);}
 return (categories||[]).filter(c=>by.has(c.id)).map(c=>{const list=by.get(c.id);return {id:c.id,name:c.name,total:list.length,drawn:list.some(x=>x.drawn==null)?null:list.reduce((n,x)=>n+Number(x.drawn),0)};});
}

// Columns of the Production Excel that have no fixed place in the list (TYPE next to Family, VOLUME…): their headings in
// the order they first appear, so each can be shown as a column of its own.
export function extraHeaders(rows){
 const seen=new Set();for(const r of rows||[])for(const k of Object.keys(r.extra||{}))if(String(k).trim())seen.add(k);
 return [...seen];
}

// Excel columns that belong with the geometry (Show geometry shows and hides them with Height, Width, Length, Weight):
// VOLUME. Returned as column keys ("x:VOLUME").
export const geometryExtras=headers=>(headers||[]).filter(h=>/^VOL(UME)?$/.test(String(h).toUpperCase().replace(/[^A-Z]/g,''))).map(h=>'x:'+h);
// The TYPE column of the Excel, when it is not the category (Samsung: Family is the category, TYPE an extra column).
export const typeHeader=rows=>extraHeaders(rows).find(h=>/^TYPES?$/i.test(String(h).replace(/[^A-Za-z]/g,'')))||null;
// The key of a row for its modeller: its control number, or "mark:<mark>" (same as assignmentKey in element-files.mjs).
export const assignKey=(mark,controlNo)=>String(controlNo||'').trim()||'mark:'+String(mark||'').trim();
// Rows (control numbers, already filtered and sorted) as a tree: [{key, name, rows, marks:[{key, name, rows}]}] for
// Type → Mark (top: r => its type), or [{key, name, rows}] by mark alone (top null). Groups in natural order (PG-2 < PG-10).
export function treeGroups(rows,top){
 const byMark=list=>{const m=new Map();for(const r of list){if(!m.has(r.mark))m.set(r.mark,[]);m.get(r.mark).push(r);}
  return [...m].sort((a,b)=>natural.compare(a[0],b[0])).map(([name,rows])=>({key:'m:'+(top?top(rows[0])+'|':'')+name,name,rows}));};
 if(!top)return byMark(rows);
 const t=new Map();for(const r of rows){const k=top(r)||'—';if(!t.has(k))t.set(k,[]);t.get(k).push(r);}
 return [...t].sort((a,b)=>natural.compare(a[0],b[0])).map(([name,rows])=>({key:'t:'+name,name,rows,marks:byMark(rows)}));
}
// The modellers of rows: the people assigned, and for control numbers nobody was assigned, who saved the mark's drawn
// PDF (pdf.drawnBy, the Windows owner of the file). Those are shown apart and never go to Tickets.
// {names:[assigned], pdf:[from the PDF], none: control numbers with neither}.
export function modellersWithPdf(rows,assignments){const names=new Set(),pdf=new Set();let none=0;
 for(const r of rows||[])for(const k of r.keys||[]){const a=assignments?.[k];if(a){names.add(a.toName||a.to);continue;}const d=r.pdf?.drawnBy;if(d)pdf.add(d.name||d.login);else none++;}
 return {names:[...names].sort(),pdf:[...pdf].sort(),none};}
// Who has these control numbers: {names:[…unique], none:count without a modeller}.
export function modellersOf(keys,assignments){const names=new Set();let none=0;for(const k of keys){const a=assignments?.[k];if(a)names.add(a.toName||a.to);else none++;}return {names:[...names].sort(),none};}

// Submittals (Samsung: FAB SUB#1, SUE SUB#3…): the SUBMITTAL column of the Production Excel, one per control number.
// The Production tab and the Mark list can be narrowed to one submittal; '' in a row is "no submittal".
// Each person's own view of the element lists, kept on the server (setting elementList): hidden columns, the order of
// the columns of each list, and the column filters of each project / list / category ("26545|production|excel:52x52").
export const viewKey=(code,kind,category)=>`${code}|${kind}|${category||''}`;
export function cleanElementView(v){
 if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('The element list settings must be an object.');
 const str=(x,n=200)=>typeof x==='string'||typeof x==='number'?String(x).slice(0,n):null,list=(a,n=300)=>Array.isArray(a)?[...new Set(a.map(x=>str(x)).filter(x=>x!=null))].slice(0,n):[];
 const out={order:{},filters:{}};if(v.hidden!=null)out.hidden=list(v.hidden);
 for(const k of ['production','plates'])if(Array.isArray(v.order?.[k]))out.order[k]=list(v.order[k]);
 for(const [key,cols] of Object.entries(v.filters||{}).slice(-200)){if(!cols||typeof cols!=='object')continue;const f={};
  for(const [col,r] of Object.entries(cols).slice(0,60)){if(!r||typeof r!=='object')continue;const rule={contains:str(r.contains,500)||'',excludes:str(r.excludes,500)||''};
   const also=list(r.also,20).map(x=>x.slice(0,500)).filter(x=>x.trim());if(also.length)rule.also=also;if(activeRule(rule))f[String(col).slice(0,200)]=rule;}
  if(Object.keys(f).length)out.filters[String(key).slice(0,200)]=f;}
 // The grouping of the list (No grouping, one row per mark, Mark → control no., Type → Mark → control no.).
 if(['','mark','type','marks'].includes(v.group))out.group=v.group;
 // The sort of each list (production, plates), kept when the window is closed or the page reloaded.
 const okSort=x=>x&&typeof x==='object'&&(x.key==null||str(x.key))&&['asc','desc'].includes(x.dir);
 for(const k of ['production','plates'])if(okSort(v.sort?.[k])){out.sort??={};out.sort[k]={key:v.sort[k].key==null?null:str(v.sort[k].key),dir:v.sort[k].dir};}
 // User format (a view of its own over all categories): hidden columns, their order, grouping and sort.
 const u=v.user;if(u&&typeof u==='object'&&!Array.isArray(u)){const user={order:{}};if(u.hidden!=null)user.hidden=list(u.hidden);
  for(const k of ['production','plates'])if(Array.isArray(u.order?.[k]))user.order[k]=list(u.order[k]);
  if(['','mark','type','marks'].includes(u.group))user.group=u.group;
  if(u.sort&&typeof u.sort==='object'&&(u.sort.key==null||str(u.sort.key))&&['asc','desc'].includes(u.sort.dir))user.sort={key:u.sort.key==null?null:str(u.sort.key),dir:u.sort.dir};
  out.user=user;}
 // The submittals chosen above the Production table and the Mark list, per project ('' = no submittal; none = all).
 if(v.submittals&&typeof v.submittals==='object'&&!Array.isArray(v.submittals))for(const [code,subs] of Object.entries(v.submittals).slice(-100)){
  const l=list(subs,100);if(l.length)(out.submittals??={})[String(code).slice(0,32)]=l;}
 return out;
}
// The group of a control number: its leading letters (FAB-01-29-0524 → FAB, SUE-…, SUW-…). Groups in the order the
// Excel first lists them, with their rows; none when the control numbers do not start with letters.
export const controlGroup=controlNo=>String(controlNo??'').trim().toUpperCase().match(/^[A-Z]+(?=[-_ ]|\d)/)?.[0]||'';
export function controlGroups(rows){
 const by=new Map();for(const r of rows||[]){const g=controlGroup(r.controlNo);if(!g)continue;if(!by.has(g))by.set(g,[]);by.get(g).push(r);}
 return [...by].map(([name,list])=>({name,rows:list}));
}
// Your own order of the columns (keys); fixed columns (Mark) stay where they are, the others follow the order and
// columns not in it (new ones) keep their place after the ones you placed.
export function orderColumns(cols,order){
 if(!Array.isArray(order)||!order.length)return cols;const at=new Map(order.map((k,i)=>[k,i]));
 const movable=cols.filter(c=>!c.fixed),sorted=movable.map((c,i)=>({c,i})).sort((a,b)=>(at.has(a.c.key)?at.get(a.c.key):order.length+a.i)-(at.has(b.c.key)?at.get(b.c.key):order.length+b.i)).map(x=>x.c);
 let j=0;return cols.map(c=>c.fixed?c:sorted[j++]);
}
// Read by its letters: SUBMITTAL, Submittals, Submittal #, SUBMITTAL NO., Submittal package, SUB, SUB #, SUB WORK.
export const submittalHeader=rows=>extraHeaders(rows).find(h=>/^(SUBMITTAL|SUBS?$|SUBNO$|SUBWORKS?$)/.test(String(h).toUpperCase().replace(/[^A-Z]/g,'')))||null;
const submittalOf=(r,head)=>String(r?.extra?.[head]??'').trim();
// [{value, rows (control numbers), marks}] in natural order (SUB#2 before SUB#10); "no submittal" ('') last.
export function submittalList(rows,head){
 if(!head)return [];const by=new Map();
 for(const r of rows||[]){const v=submittalOf(r,head);if(!by.has(v))by.set(v,{value:v,rows:0,marks:new Set()});const e=by.get(v);e.rows++;if(r.mark)e.marks.add(r.mark);}
 return [...by.values()].sort((a,b)=>(a.value?0:1)-(b.value?0:1)||natural.compare(a.value,b.value)).map(e=>({value:e.value,rows:e.rows,marks:e.marks.size}));
}
// A submittal's name inside its group's table: "FAB SUB#1" in the FAB table is "SUB#1".
export const submittalShort=(value,group)=>{const v=String(value??'');const g=String(group||'');
 return g&&v.toUpperCase().startsWith(g.toUpperCase())&&v.length>g.length?v.slice(g.length).replace(/^[\s\-_]+/,'')||v:v;};
// The rows of one submittal (null = all of them).
// value: null (all), one submittal, or a list of them (several chosen together).
export function rowsOfSubmittal(rows,head,value){
 if(!head||value==null)return rows||[];const want=new Set(Array.isArray(value)?value:[value]);if(!want.size)return rows||[];
 return (rows||[]).filter(r=>want.has(submittalOf(r,head)));
}

// The PDF status of one row: its control number's own where the PDFs were read (pdfNo, from the server), else its mark's.
// locations stay all PDFs of the mark (move, mark up, overlay); own = only the folders of this control number.
export function rowPdf(r){
 if(!r?.pdf||!r.pdfNo)return r?.pdf||null;const {paths,...own}=r.pdfNo,want=new Set(paths);
 return {...r.pdf,...own,...(own.status==='notinpdf'?{}:{own:r.pdf.locations.filter(l=>want.has(l.path))})};
}
// A grouped mark: the mark's own status, with how many of its control numbers have it (none when all do).
export function groupPdf(pdf,rows){
 if(!pdf||!rows.some(r=>r.pdf&&r.pdf.status!==pdf.status))return pdf;
 return {...pdf,part:rows.filter(r=>r.pdf?.status===pdf.status).length,of:rows.length};
}

// USA checked: a PDF in the In USA folder whose element Zoho marks Checked USA (and not yet Job use) shows as "USA checked",
// a step of its own between In USA and Job use. One sent to Tindall keeps that label.
export function usaChecked(pdf,zoho){
 if(!pdf||pdf.status!=='inusa'||pdf.label==='Sent to Tindall'||!zoho?.checkedUsa||zoho.jobUse)return pdf;
 return {...pdf,status:'usachecked',label:'USA checked'};
}
