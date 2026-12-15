// Which element of a floor plan is which row of the element list. The plan's tags (texts next to each element) are
// control numbers and marks; each tag goes to the nearest element, the closest pairs first, one tag per element and
// one element per tag. A control number names its row; an element with only a mark takes a row of that mark.
// Shared by the browser (the Plan tab) and the tests.
import {controlKey} from './element-files.js';

export const markKeyOf=m=>String(m||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,'');
const center=e=>[(e.b[0]+e.b[2])/2,(e.b[1]+e.b[3])/2];

// plan: {elements:[{b:[x0,y0,x1,y1]}], texts:[{t,x,y,k}], bounds}; rows: [{mark, controlNos:[…]}].
// Returns {byElement: row index or -1 per element, tags (tags of the list found), matched, missing: rows of the list
// whose tag is on the plan but went to no element, part: true for an outline inside another one that shares its row}.
export function matchPlan(plan,rows){
 const byCtl=new Map(),byMark=new Map();
 rows.forEach((r,i)=>{for(const c of r.controlNos||[]){const k=controlKey(c);if(k&&!byCtl.has(k))byCtl.set(k,i);}
  const m=markKeyOf(r.mark);if(m){if(!byMark.has(m))byMark.set(m,[]);byMark.get(m).push(i);}});
 const els=plan.elements||[],centers=els.map(center),[x0,y0,x1,y1]=plan.bounds||[0,0,1,1];
 // A tag farther than this from every element belongs to none (1/25 of the plan's larger side).
 const limit=Math.max(x1-x0,y1-y0)/25;
 const tags={ctl:[],mark:[]};
 for(const t of plan.texts||[]){if(t.k!=='tag')continue;const c=byCtl.get(controlKey(t.t));
  if(c!=null)tags.ctl.push({t,row:c});else{const m=byMark.get(markKeyOf(t.t));if(m)tags.mark.push({t,rows:m});}}
 // A mark written with its control number is the same tag: alone it would take a second element for another control number.
 const pair=tags.ctl.map(x=>x.t);tags.mark=tags.mark.filter(({t})=>!pair.some(c=>Math.hypot(c.x-t.x,c.y-t.y)<=3*Math.max(c.h||0,t.h||0)));
 const byElement=new Array(els.length).fill(-1),used=new Set();
 // The three nearest elements of each tag, then the closest pairs first.
 const pairs=list=>{const out=[];list.forEach((x,ti)=>{const near=[];
   for(let i=0;i<centers.length;i++){const d=Math.hypot(centers[i][0]-x.t.x,centers[i][1]-x.t.y);if(d>limit)continue;
    if(near.length<3||d<near[near.length-1][1]){near.push([i,d]);near.sort((a,b)=>a[1]-b[1]);if(near.length>3)near.pop();}}
   for(const [i,d] of near)out.push([ti,i,d]);});return out.sort((a,b)=>a[2]-b[2]);};
 const taken=new Set();
 for(const [ti,i] of pairs(tags.ctl)){if(taken.has(ti)||byElement[i]>=0||used.has(tags.ctl[ti].row))continue;byElement[i]=tags.ctl[ti].row;used.add(tags.ctl[ti].row);taken.add(ti);}
 const takenMark=new Set();
 for(const [ti,i] of pairs(tags.mark)){if(takenMark.has(ti)||byElement[i]>=0)continue;
  const free=tags.mark[ti].rows.find(r=>!used.has(r));if(free==null)continue;byElement[i]=free;used.add(free);takenMark.add(ti);}
 // A smaller outline inside a column (its section above, a corbel) is a part of it: a row that only the inner one got goes
 // to the column, and an inner one without a row shows the column's, so a click anywhere on it opens the same card.
 const size=els.map(e=>[e.b[2]-e.b[0],e.b[3]-e.b[1]]),matched=byElement.filter(r=>r>=0).length,part=new Array(els.length).fill(false);
 const outer=i=>els.findIndex((o,j)=>j!==i&&size[j][0]*size[j][1]>size[i][0]*size[i][1]&&Math.max(...size[j])<=2*Math.max(...size[i])
  &&o.b[0]<=centers[i][0]&&centers[i][0]<=o.b[2]&&o.b[1]<=centers[i][1]&&centers[i][1]<=o.b[3]);
 const outers=els.map((_,i)=>outer(i));
 outers.forEach((o,i)=>{if(o>=0&&byElement[i]>=0&&byElement[o]<0){byElement[o]=byElement[i];byElement[i]=-1;}});
 outers.forEach((o,i)=>{if(o>=0&&byElement[i]<0&&byElement[o]>=0){byElement[i]=byElement[o];part[i]=true;}});
 const missing=tags.ctl.filter((x,ti)=>!taken.has(ti)).map(x=>x.row);
 return {byElement,tags:tags.ctl.length+tags.mark.length,matched,missing,part};}

// A markup kept on a plan: up to 200 shapes (pen, line, arrow, box, text) in plan units, checked the same way in the
// browser and on the server. Anything else is dropped; a pen keeps up to 2000 points.
const markupKinds=new Set(['pen','line','arrow','rect','text']);
export function cleanShapes(list){if(list==null)return [];if(!Array.isArray(list))throw new Error('The markup is not valid');
 const num=v=>{const n=Number(v);if(!Number.isFinite(n))throw new Error('The markup is not valid');return Math.round(n*100)/100;},pt=p=>{if(!Array.isArray(p)||p.length<2)throw new Error('The markup is not valid');return [num(p[0]),num(p[1])];};
 if(list.length>200)throw new Error('Too many marks in one markup (200 at most)');
 return list.filter(s=>s&&markupKinds.has(s.tool)).map(s=>{const out={tool:s.tool,color:/^#[0-9a-f]{6}$/i.test(String(s.color))?String(s.color).toLowerCase():'#e53935',w:Math.max(0,num(s.w??1))};
  if(s.tool==='pen'){if(!Array.isArray(s.pts))throw new Error('The markup is not valid');out.pts=s.pts.slice(0,2000).map(pt);}else{out.a=pt(s.a);if(s.tool!=='text')out.b=pt(s.b);}
  if(s.tool==='text'){out.text=String(s.text??'').slice(0,300);out.fs=Math.max(0,num(s.fs??10));}return out;});}

// The sector of a control number ZONE-LEVEL-SECTOR-NUMBER (SUW-01-06-0133 → SUW 06; FAB-02A-27-0012 → FAB 27); null for
// other numbers.
export function sectorOf(controlNo){const m=String(controlNo||'').trim().toUpperCase().match(/^([A-Z]+)-([0-9A-Z]+)-(\d{1,3})-\d+$/);
 return m?{key:m[3],zone:m[1]}:null;}
// The sectors of a plan: each matched element by the control number of its row; the box around a sector's elements.
// Sorted by number; a sector of two zones names both.
export function planSectors(plan,match,rows){const map=new Map(),of=new Array(plan.elements.length).fill(null);
 match.byElement.forEach((ri,i)=>{const r=rows[ri];if(!r)return;const s=sectorOf(r.controlNos?.[0]);if(!s)return;of[i]=s.key;
  let x=map.get(s.key);if(!x){x={key:s.key,zones:[],els:[],b:[Infinity,Infinity,-Infinity,-Infinity]};map.set(s.key,x);}
  if(!x.zones.includes(s.zone))x.zones.push(s.zone);x.els.push(i);const e=plan.elements[i].b;
  x.b=[Math.min(x.b[0],e[0]),Math.min(x.b[1],e[1]),Math.max(x.b[2],e[2]),Math.max(x.b[3],e[3])];});
 return {sectors:[...map.values()].sort((a,b)=>Number(a.key)-Number(b.key)||a.key.localeCompare(b.key)),of};}
