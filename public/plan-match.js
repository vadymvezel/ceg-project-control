// Which element of a floor plan is which row of the element list. The plan's tags (texts next to each element) are
// control numbers and marks; each tag goes to the nearest element, the closest pairs first, one tag per element and
// one element per tag. A control number names its row; an element with only a mark takes a row of that mark.
// Shared by the browser (the Plan tab) and the tests.
import {controlKey} from './element-files.js';

export const markKeyOf=m=>String(m||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,'');
const center=e=>[(e.b[0]+e.b[2])/2,(e.b[1]+e.b[3])/2];

// plan: {elements:[{b:[x0,y0,x1,y1]}], texts:[{t,x,y,k}], bounds}; rows: [{mark, controlNos:[…]}].
// Returns {byElement: row index or -1 per element, tags (tags of the list found), matched, missing: rows of the list
// whose tag is on the plan but went to no element}.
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
 const missing=tags.ctl.filter((x,ti)=>!taken.has(ti)).map(x=>x.row);
 return {byElement,tags:tags.ctl.length+tags.mark.length,matched:byElement.filter(r=>r>=0).length,missing};}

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
