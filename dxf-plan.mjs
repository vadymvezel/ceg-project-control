// Floor plans from DXF exports of Revit plan views (read only): the grids with their bubbles, the structure, other lines,
// the elements (blocks that draw one element, e.g. a column) and the tag texts (marks, control numbers, grid names).
// Blocks are opened with their position, rotation and scale; nothing outside the file is read.
import {readdir,readFile,stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,relative,sep,basename} from 'node:path';
import {projectRoots} from './drawings.mjs';

const units={1:'in',2:'ft',4:'mm',5:'cm',6:'m'};
// What a layer is: grid lines, grid bubbles and names, tags (marks, control numbers), structure, or the rest.
export function layerClass(layer){const l=String(layer||'').toUpperCase();
 if(/GRID/.test(l))return /IDEN|HEAD|BUBBLE|TAG|TEXT|ANNO/.test(l)?'gridTag':'grid';
 if(/IDEN|TAG|ANNO|TEXT|DIM|SYMB/.test(l))return 'tag';
 if(/^S-|STRUCT/.test(l))return 'struct';
 return 'other';}
// MTEXT formatting (\P new line, \A1; \fArial|b0; {…}) out, plain text in.
export const plainText=t=>String(t||'').replace(/\\U\+([0-9A-Fa-f]{4})/g,(_,h)=>String.fromCharCode(parseInt(h,16))).replace(/\\P/g,' ').replace(/\\[A-Za-z][^;\\{}]*;/g,'').replace(/\\(.)/g,'$1').replace(/[{}]/g,'').replace(/\s+/g,' ').trim();

// The entities of the file: the BLOCKS (name → base point and entities) and the ENTITIES section, with the header's units.
export function readDxf(text){
 const L=String(text).split(/\r?\n/),blocks=new Map(),top=[];let section=null,list=null,block=null,cur=null,head=null,insunits=0;
 const finish=()=>{if(!cur)return;if(cur.type==='BLOCK'){block={name:cur.c[2]?.[0]||'',base:[num(cur.c[10]),num(cur.c[20])],ents:[]};blocks.set(block.name,block);list=block.ents;}
  else if(cur.type==='ENDBLK'){block=null;list=null;}
  else if(cur.type==='VERTEX'){const p=list?.[list.length-1];if(p?.type==='POLYLINE')p.pts.push([num(cur.c[10]),num(cur.c[20])]);}
  else if(cur.type==='SEQEND'){}
  else if(list){const e=entity(cur);if(e)list.push(e);}
  cur=null;};
 for(let i=0;i+1<L.length;i+=2){const code=L[i].trim(),v=L[i+1];
  if(code==='0'){finish();
   if(v==='SECTION'){section=String(L[i+3]||'').trim();list=section==='ENTITIES'?top:null;continue;}
   if(v==='ENDSEC'){section=null;list=null;continue;}
   if(section==='BLOCKS'||section==='ENTITIES')cur={type:v,c:{},order:[]};continue;}
  if(section==='HEADER'){if(code==='9')head=v.trim();else if(head==='$INSUNITS'&&code==='70')insunits=Number(v);continue;}
  if(cur){(cur.c[code]??=[]).push(v);cur.order.push([code,v]);}}
 finish();
 return {blocks,entities:top,units:units[insunits]||'',insunits};}
const num=a=>Number(a?.[0])||0;
function entity(r){const c=r.c,layer=(c[8]?.[0]||'0').trim();
 switch(r.type){
  case 'LINE':return {type:'LINE',layer,p:[num(c[10]),num(c[20]),num(c[11]),num(c[21])]};
  case 'LWPOLYLINE':{const pts=[];let x=null;for(const [k,v] of r.order){if(k==='10')x=Number(v);else if(k==='20'&&x!=null){pts.push([x,Number(v)]);x=null;}}
   return {type:'POLY',layer,pts,closed:(Number(c[70]?.[0])&1)===1};}
  case 'POLYLINE':return {type:'POLYLINE',layer,pts:[],closed:(Number(c[70]?.[0])&1)===1};
  case 'CIRCLE':return {type:'ARC',layer,c:[num(c[10]),num(c[20])],r:num(c[40]),a:[0,360]};
  case 'ARC':return {type:'ARC',layer,c:[num(c[10]),num(c[20])],r:num(c[40]),a:[num(c[50]),num(c[51])]};
  case 'TEXT':case 'MTEXT':{const t=plainText([...(c[3]||[]),...(c[1]||[])].join(''));if(!t)return null;
   let rot=num(c[50]);if(r.type==='MTEXT'&&c[11])rot=Math.atan2(num(c[21]),num(c[11]))*180/Math.PI;
   // TEXT aligned by 72/73 is placed at its second point.
   const aligned=r.type==='TEXT'&&(num(c[72])||num(c[73]))&&c[11];
   return {type:'TEXT',layer,t,at:aligned?[num(c[11]),num(c[21])]:[num(c[10]),num(c[20])],h:num(c[40])||1,rot,attach:r.type==='MTEXT'?num(c[71])||1:textAttach(num(c[72]),num(c[73]))};}
  case 'INSERT':return {type:'INSERT',layer,name:c[2]?.[0]||'',at:[num(c[10]),num(c[20])],s:[Number(c[41]?.[0]??1)||1,Number(c[42]?.[0]??1)||1],rot:num(c[50])};
  default:return null;}}
// TEXT alignment (72 horizontal, 73 vertical) as an MTEXT attachment point (1 top left … 9 bottom right).
const textAttach=(h,v)=>{const col=h===1||h===4?2:h===2?3:1,row=v===3?1:v===2?2:3;return (row-1)*3+col;};

// 2D transform [a,b,c,d,e,f]: x' = a x + c y + e, y' = b x + d y + f.
const mul=(m,n)=>[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
const apply=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
const insertMatrix=(e,base)=>{const r=e.rot*Math.PI/180,cos=Math.cos(r),sin=Math.sin(r);
 return mul([e.s[0]*cos,e.s[0]*sin,-e.s[1]*sin,e.s[1]*cos,e.at[0],e.at[1]],[1,0,0,1,-base[0],-base[1]]);};
const r1=x=>Math.round(x*10)/10;

// The plan: lines by class as flat [x1,y1,x2,y2,…], elements ({b: box, s: segments}), texts, bounds and units.
// An element is a block that draws structure and holds no other block (a column), wherever it is inserted.
export function buildPlan(dxf){
 const lines={grid:[],gridTag:[],struct:[],tag:[],other:[]},texts=[],elements=[];
 const simple=new Map();
 const isElementBlock=b=>{if(!b)return false;if(!simple.has(b.name))simple.set(b.name,!b.ents.some(e=>e.type==='INSERT')&&b.ents.some(e=>e.type!=='TEXT'&&layerClass(e.layer)==='struct'));return simple.get(b.name);};
 const seg=(out,m,a,b)=>{const p=apply(m,a[0],a[1]),q=apply(m,b[0],b[1]);out.push(r1(p[0]),r1(p[1]),r1(q[0]),r1(q[1]));};
 function draw(ents,m,parentLayer,depth,into){
  for(const e of ents){const layer=e.layer==='0'&&parentLayer?parentLayer:e.layer,cls=layerClass(layer),out=into||lines[cls];
   if(e.type==='LINE')seg(out,m,[e.p[0],e.p[1]],[e.p[2],e.p[3]]);
   else if(e.type==='POLY'||e.type==='POLYLINE'){const p=e.pts;for(let i=1;i<p.length;i++)seg(out,m,p[i-1],p[i]);if(e.closed&&p.length>2)seg(out,m,p[p.length-1],p[0]);}
   else if(e.type==='ARC'){let [a0,a1]=e.a;if(a1<=a0)a1+=360;const n=Math.max(4,Math.ceil((a1-a0)/15));let prev=null;
    for(let i=0;i<=n;i++){const a=(a0+(a1-a0)*i/n)*Math.PI/180,pt=[e.c[0]+e.r*Math.cos(a),e.c[1]+e.r*Math.sin(a)];if(prev)seg(out,m,prev,pt);prev=pt;}}
   else if(e.type==='TEXT'){if(into||cls==='other'||cls==='struct'||cls==='grid')continue;
    const p=apply(m,e.at[0],e.at[1]),scale=Math.hypot(m[0],m[1]),turn=Math.atan2(m[1],m[0])*180/Math.PI;
    texts.push({t:e.t,x:r1(p[0]),y:r1(p[1]),h:r1(e.h*scale),rot:Math.round((e.rot+turn)*10)/10,a:e.attach,k:cls==='gridTag'?'grid':'tag'});}
   else if(e.type==='INSERT'&&depth<8){const b=dxf.blocks.get(e.name);if(!b)continue;const mm=mul(m,insertMatrix(e,b.base));
    if(!into&&isElementBlock(b)){const s=[];draw(b.ents,mm,layer,depth+1,s);
     // Tags and grid lines drawn inside an element block stay where they belong.
     if(s.length){let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(let i=0;i<s.length;i+=2){x0=Math.min(x0,s[i]);x1=Math.max(x1,s[i]);y0=Math.min(y0,s[i+1]);y1=Math.max(y1,s[i+1]);}
      elements.push({b:[x0,y0,x1,y1],s,name:b.name});}}
    else draw(b.ents,mm,layer,depth+1,into);}}}
 draw(dxf.entities,[1,0,0,1,0,0],null,0,null);
 // The size of the whole drawing decides what is small enough to be one element.
 {let a=Infinity,b=-Infinity,c=Infinity,d=-Infinity;for(const k of Object.keys(lines)){const s=lines[k];for(let i=0;i<s.length;i+=2){if(s[i]<a)a=s[i];if(s[i]>b)b=s[i];if(s[i+1]<c)c=s[i+1];if(s[i+1]>d)d=s[i+1];}}
  lines.struct=outlines(lines.struct,elements,a===Infinity?0:Math.max(b-a,d-c));}
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 const grow=(a)=>{for(let i=0;i<a.length;i+=2){if(a[i]<x0)x0=a[i];if(a[i]>x1)x1=a[i];if(a[i+1]<y0)y0=a[i+1];if(a[i+1]>y1)y1=a[i+1];}};
 for(const k of ['grid','gridTag','struct'])grow(lines[k]);for(const e of elements)grow(e.b);
 if(x0===Infinity){grow(lines.other);grow(lines.tag);}
 return {units:dxf.units,bounds:x0===Infinity?[0,0,1,1]:[x0,y0,x1,y1],lines,elements:onePerBox(elements).map(({b,s})=>({b,s})),texts};}

// Revit may export one element twice, one outline exactly on the other. Only one is kept (the one with more lines):
// the mark goes to one of them, and the empty one on top would take the clicks and the next tag.
export function onePerBox(elements){const at=new Map();
 for(const e of elements){const k=e.b.map(v=>Math.round(v)).join(','),was=at.get(k);if(!was||e.s.length>was.s.length)at.set(k,e);}
 return [...at.values()];}

// Structure drawn as loose lines (a linked model's columns, girders with pockets): every closed outline of joined lines that is small next to the
// whole plan (at most 1/20 of its larger side, size; by default of these lines) becomes an element; the rest stays
// lines. Closed means that a loop is left when the loose ends are taken off: the pockets of a girder add lines along its
// edge, so three lines may meet in a point. Returns the lines left.
export function outlines(segs,elements,size=0){
 const n=segs.length/4;if(!n)return segs;
 const parent=new Int32Array(n).map((_,i)=>i),find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
 const ends=new Map(),key=(x,y)=>Math.round(x*2)+','+Math.round(y*2);
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(let i=0;i<n;i++)for(const k of [0,2]){const x=segs[i*4+k],y=segs[i*4+k+1];if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
  const id=key(x,y),j=ends.get(id);if(j==null)ends.set(id,i);else parent[find(i)]=find(j);}
 // The lines of a group without its loose ends (a line of no length, then every line that ends at a free point).
 const loop=list=>{const a=i=>key(segs[i*4],segs[i*4+1]),b=i=>key(segs[i*4+2],segs[i*4+3]);let live=list.filter(i=>a(i)!==b(i));
  for(;;){const degree=new Map();for(const i of live)for(const id of [a(i),b(i)])degree.set(id,(degree.get(id)||0)+1);
   const next=live.filter(i=>degree.get(a(i))>1&&degree.get(b(i))>1);if(next.length===live.length)return live;live=next;}};
 const groups=new Map();for(let i=0;i<n;i++){const r=find(i);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(i);}
 const limit=(size||Math.max(x1-x0,y1-y0))/20,rest=[];
 for(const list of groups.values()){let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;const s=[],round=loop(list),closed=round.length>=3;
  for(const i of round)for(const k of [0,2]){const x=segs[i*4+k],y=segs[i*4+k+1];a=Math.min(a,x);c=Math.max(c,x);b=Math.min(b,y);d=Math.max(d,y);}
  for(const i of list){s.push(segs[i*4],segs[i*4+1],segs[i*4+2],segs[i*4+3]);}
  if(closed&&Math.max(c-a,d-b)<=limit&&c>a&&d>b)elements.push({b:[a,b,c,d],s});else rest.push(...s);}
 return rest;}

// The level of a plan file from its name: "… - PLAN LEVEL 02A.dxf" → "LEVEL 02A"; else the name without .dxf.
export function levelName(file){const n=basename(String(file)).replace(/\.dxf$/i,'').trim();
 const m=n.match(/(?:^|[\s_-])((?:LEVEL|LVL|FLOOR|ROOF|FOUNDATION)\b.*)$/i);return (m?m[1]:n.split(' - ').pop()).trim();}
const levelSort=(a,b)=>a.level.localeCompare(b.level,'en',{numeric:true})||a.path.localeCompare(b.path);

// The project folder "<root>\<code> <name>" from the first root that has it, or null.
export async function projectFolder(root,code){
 if(!code)return null;
 for(const r of projectRoots(root)){let entries;try{if(!existsSync(r))continue;entries=await readdir(r,{withFileTypes:true});}catch{continue;}
  const d=entries.find(x=>x.isDirectory()&&(x.name===code||x.name.startsWith(code+' ')));if(d)return join(r,d.name);}
 return null;}
// Every .dxf under the project folder, at most 5 folders deep. Folders starting with "~" or "." (~Production with its
// thousands of PDFs, ~Details) and .pschd side folders are not opened: plans are exported elsewhere.
export async function findPlans(dir,{depth=5}={}){
 const out=[];
 async function walk(path,d){let entries;try{entries=await readdir(path,{withFileTypes:true});}catch{return;}
  for(const e of entries){if(e.isDirectory()){if(d<depth&&!/^[~.]/.test(e.name)&&!/\.pschd\./i.test(e.name))await walk(join(path,e.name),d+1);continue;}
   if(/\.dxf$/i.test(e.name)){let s=null;try{s=await stat(join(path,e.name));}catch{continue;}
    out.push({path:relative(dir,join(path,e.name)).split(sep).join('/'),name:e.name,level:levelName(e.name),size:s.size,modified:s.mtime.toISOString()});}}}
 await walk(dir,0);return out.sort(levelSort);}
// A path given back by the browser, checked: a .dxf inside the folder, without "..".
export function safePlanPath(dir,rel){const r=String(rel||'').replace(/\\/g,'/');
 if(!/\.dxf$/i.test(r)||r.split('/').some(p=>p==='..'||p==='')||/^[a-z]:/i.test(r)||r.startsWith('/'))throw Object.assign(new Error('Not a plan of this project'),{status:400});
 return join(dir,...r.split('/'));}
export async function readPlan(file){return buildPlan(readDxf(await readFile(file,'utf8')));}
