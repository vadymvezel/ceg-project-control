// Column filters of the element list, the way Product Schedule has them: on every column "Contains" and
// "Doesn't contain" terms (separated by spaces, "quoted phrase" for a phrase), and a list of the column's values.
// A row shows if its cell contains any "Contains" term and none of the "Doesn't contain" terms. (Blanks) is an empty cell.
// Shared by the browser and the tests.
export const blanks='(blanks)';
export function parseTerms(text){
 const out=[],re=/"([^"]*)"|(\S+)/g;let m;
 while((m=re.exec(String(text??'')))){const t=(m[1]??m[2]).trim().toLowerCase();if(t&&!out.includes(t))out.push(t);}
 return out;
}
const hit=(values,term)=>term===blanks?!values.length:values.some(v=>v.includes(term));
// values: the cell's values (a mark has one, a grouped mark several control numbers…).
export function matchesRule(values,rule={}){
 const list=(values||[]).map(v=>String(v??'').trim().toLowerCase()).filter(Boolean),inc=parseTerms(rule.contains),exc=parseTerms(rule.excludes);
 if(inc.length&&!inc.some(t=>hit(list,t)))return false;
 return !exc.some(t=>hit(list,t));
}
export const activeRule=rule=>!!(parseTerms(rule?.contains).length||parseTerms(rule?.excludes).length);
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
