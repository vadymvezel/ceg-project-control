// The Plan tab of the element list: a floor plan (DXF export of a Revit plan view, found in the project folder) with
// every element coloured by its status in the list. Drag to move, wheel to zoom (Shift: 1% steps), click an element
// for its card (control number, status, modeller, note, comment to the chat). The list's filters and the sectors chosen
// (several at once) dim the rest. 💬 Comment: click a point and write (with @people); ✎ Markup: draw on the plan.
// Both are sent to the project chat or personally to the people tagged, and kept on the plan or not.
import {matchPlan,markKeyOf,planSectors} from './plan-match.js';
import {controlKey} from './element-files.js';
import {attachMentions,mentionPeople} from './mention.js';
import {markupColors,markupTools} from './markup.js';

const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const planTints=[['drawn','Drawn'],['ukr','UKR checked'],['usa','In USA'],['jobuse','Job use'],['hold','On hold'],['none','No status'],['unknown','Not in the list']];
const lastLevel=new Map(); // project → the level shown last (this browser tab)
const n1=x=>Math.round(x*10)/10;
// Segments [x1,y1,x2,y2,…] as path data, y turned (SVG counts down).
export function pathOf(s){let d='';for(let i=0;i<s.length;i+=4)d+=`M${s[i]} ${n1(-s[i+1])}L${s[i+2]} ${n1(-s[i+3])}`;return d;}
const anchor=a=>['start','middle','end'][((a||1)-1)%3],baseline=a=>['hanging','central','alphabetic'][Math.floor(((a||1)-1)/3)];
// Tags Revit put on top of each other or over an element (a column, a beam): each tag that is in the way is moved up or
// down, a line at a time, to the nearest free place (up first when it is above the element's middle), so marks end up
// above and control numbers below. boxes: the elements' [x0,y0,x1,y1]. Rotated tags and grid names stay where they are.
// The box a tag's text takes on the plan (y up), from its length, height and alignment; dy moves it up or down.
export function tagBox(t,dy=0){const w=String(t.t).length*t.h*0.68,l=t.x-w*[0,0.5,1][((t.a||1)-1)%3],v=Math.floor(((t.a||1)-1)/3),y=t.y+dy,b=v===0?y-t.h:v===1?y-t.h/2:y-t.h*0.2;return [l,b,l+w,b+t.h*1.05];}
export function spreadTags(texts,boxes=[]){const box=tagBox;
 const hit=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
 // Element boxes in buckets, so each test looks at the few nearby.
 const size=Math.max(1,...texts.map(t=>t.h||0))*8,grid=new Map(),key=(i,j)=>i+','+j,left=t=>tagBox(t)[0];
 const add=(b,v)=>{for(let i=Math.floor(b[0]/size);i<=Math.floor(b[2]/size);i++)for(let j=Math.floor(b[1]/size);j<=Math.floor(b[3]/size);j++){const k=key(i,j);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(v);}};
 const near=b=>{const out=new Set();for(let i=Math.floor(b[0]/size);i<=Math.floor(b[2]/size);i++)for(let j=Math.floor(b[1]/size);j<=Math.floor(b[3]/size);j++)for(const v of grid.get(key(i,j))||[])out.add(v);return out;};
 boxes.forEach(b=>add(b,{b,el:true}));
 const out=texts.map(t=>({...t})),list=out.map((t,i)=>i).filter(i=>out[i].k==='tag'&&!out[i].rot&&out[i].h>0).sort((a,b)=>out[b].y-out[a].y||left(out[a])-left(out[b]));
 for(const i of list){const t=out[i],first=[...near(box(t,0))].find(v=>hit(box(t,0),v.b));
  if(first){const up=first.el?t.y>(first.b[1]+first.b[3])/2:true,step=t.h*1.15;let dy=0;
   for(let n=1;n<=10;n++){const d=(up===(n%2===1)?1:-1)*Math.ceil(n/2)*step,b=box(t,d);if(![...near(b)].some(v=>hit(b,v.b))){dy=d;break;}}
   t.y=Math.round((t.y+dy)*10)/10;}
  add(box(t,0),{b:box(t,0),el:false});}
 return out;}
// One markup shape as SVG, in the plan's drawing (y already turned). Sizes in plan units, so it stays on its place.
export function shapeSvg(s){const c=escape(s.color),w=n1(s.w||1);
 if(s.tool==='pen')return `<polyline points="${s.pts.map(p=>p.map(n1).join(',')).join(' ')}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
 if(s.tool==='line'||s.tool==='arrow'){let head='';if(s.tool==='arrow'){const ang=Math.atan2(s.b[1]-s.a[1],s.b[0]-s.a[0]),L=(s.w||1)*4.5,p=a=>`${n1(s.b[0]-L*Math.cos(a))},${n1(s.b[1]-L*Math.sin(a))}`;
   head=`<polygon points="${n1(s.b[0])},${n1(s.b[1])} ${p(ang-0.45)} ${p(ang+0.45)}" fill="${c}"/>`;}
  return `<line x1="${n1(s.a[0])}" y1="${n1(s.a[1])}" x2="${n1(s.b[0])}" y2="${n1(s.b[1])}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>${head}`;}
 if(s.tool==='rect')return `<rect x="${n1(Math.min(s.a[0],s.b[0]))}" y="${n1(Math.min(s.a[1],s.b[1]))}" width="${n1(Math.abs(s.b[0]-s.a[0]))}" height="${n1(Math.abs(s.b[1]-s.a[1]))}" stroke="${c}" stroke-width="${w}" fill="none"/>`;
 if(s.tool==='text'){const fs=n1(s.fs||10),halo=s.color==='#ffffff'||s.color==='#fdd835'?'#000000':'#ffffff';
  return String(s.text).split('\n').map((line,i)=>`<text x="${n1(s.a[0])}" y="${n1(s.a[1]+i*fs*1.2)}" font-size="${fs}" font-weight="700" fill="${c}" stroke="${halo}" stroke-width="${n1(fs/6)}" paint-order="stroke" dominant-baseline="hanging">${escape(line)}</text>`).join('');}
 return '';}

// rows(): every row of the list, one per control number ({mark, controlNos, keys, pdf, …}); shown(): the keys the list's
// filters let through; tint(row) / status(row): its colour key and label; onOpen(row): show it in the Mark list;
// modeller(row), note(row), saveNote(row,text), assign(row,anchor): the list's own actions for the card.
// Where a label goes, in screen pixels: right of its element, then left, below, above, at the element's top, middle and
// bottom; the first spot that covers no mark frame or other label, else the one that covers least. It always touches
// its element, so it never drifts away from it. el = [x, y, w, h] of the element, size = [w, h], placed = [[x,y,w,h]].
export function labelSpot([ex,ey,ew,eh],[w,h],placed){const g=3;
 const spots=[[ex+ew+g,ey],[ex-w-g,ey],[ex+ew+g,ey+eh/2-h/2],[ex-w-g,ey+eh/2-h/2],[ex+ew+g,ey+eh-h],[ex-w-g,ey+eh-h],[ex,ey+eh+g],[ex,ey-h-g]];
 const cover=([x,y])=>placed.reduce((n,p)=>n+Math.max(0,Math.min(x+w,p[0]+p[2])-Math.max(x,p[0]))*Math.max(0,Math.min(y+h,p[1]+p[3])-Math.max(y,p[1])),0);
 let best=spots[0],least=Infinity;for(const s of spots){const c=cover(s);if(c===0)return s;if(c<least){least=c;best=s;}}return best;}
// A sector's dashed box (SVG units, y down) and its number: small, above the box's top-left corner, so it never lies
// over the elements; never taller than half the box's short side or 1/45 of the plan (a long thin sector used to get a
// number as big as the screen).
export function sectorBox([a,b,c,d],bounds){const long=Math.max(c-a,d-b),short=Math.min(c-a,d-b),m=long*0.04;
 const planLong=bounds?Math.max(bounds[2]-bounds[0],bounds[3]-bounds[1]):long;
 const fs=Math.max(Math.min(long/9,(short+2*m)*0.5,planLong/45),planLong/400);
 return {x:a-m,y:-d-m,w:c-a+2*m,h:d-b+2*m,fs,ty:-d-m-fs*0.25};}
export function createPlanView({api,mount,code,rows,shown=()=>null,tint,status,onOpen,modeller=()=>'',note=()=>null,fields=[],saveNote=null,assign=null,getMode=()=>'live'}){
 let plans=[],plan=null,match=null,view=null,fitW=1,sectors={sectors:[],of:[]},chosen=new Set(),notes=[],mode=null,users=null,level=lastLevel.get(code)||null,query='',showCtl=true,showOther=true,turn=0,drag=null;
 const labelKey='plan-labels',saved=(()=>{try{return JSON.parse(localStorage.getItem(labelKey));}catch{return null;}})();
 let labelsOn=new Set(Array.isArray(saved)?saved:fields.filter(f=>f.on).map(f=>f.key)),labelsShown=true;
 let tool='arrow',color=markupColors[0],size=2,shapes=[],cur=null;
 mount.innerHTML=`<div class="plan-bar"><select class="plan-level" aria-label="Level"></select><label class="search"><span>⌕</span><input class="plan-find" placeholder="Find on the plan…" aria-label="Find a mark or control number on the plan"></label>
  <span class="plan-zoom"><button type="button" class="tool-button" data-zoom="-1" title="Zoom out" aria-label="Zoom out">−</button><input class="plan-zoom-value" value="100%" aria-label="Zoom, % of the whole plan" title="Zoom: 100% is the whole plan. Type a number, or use the wheel (Shift + wheel: 1% steps)"><button type="button" class="tool-button" data-zoom="1" title="Zoom in" aria-label="Zoom in">+</button></span><button type="button" class="tool-button plan-fit" title="Show the whole plan">⤢ Fit</button><label class="plan-check"><input type="checkbox" class="plan-ctl" checked> Control no.</label><label class="plan-check"><input type="checkbox" class="plan-other" checked> Background</label><label class="plan-check"><input type="checkbox" class="plan-sectorlines" checked> Sectors</label><label class="plan-check"><input type="checkbox" class="plan-pinshow" checked> Comments</label><button type="button" class="tool-button plan-comment" aria-pressed="false" title="Click a point of the plan (or an element) to comment on it">💬 Comment</button><span class="plan-labelpick"><button type="button" class="tool-button plan-labels-button" aria-expanded="false" title="Lines shown next to each element">🏷 Labels ▾</button><span class="plan-labels-menu" role="menu" hidden><label class="plan-check"><input type="checkbox" data-labels-all checked> Show labels</label>${fields.map(f=>`<label class="plan-check"><input type="checkbox" data-label="${escape(f.key)}"> ${escape(f.label)}</label>`).join('')}<span class="muted">Shown when zoomed in (up to 300 elements).</span></span></span><button type="button" class="tool-button plan-markup" aria-pressed="false" title="Draw on the plan, then send it to the chat">✎ Markup</button>
  <span class="plan-legend"></span></div>
  <div class="plan-mk" role="toolbar" aria-label="Markup tools" hidden><span class="mk-group">${markupTools.map(([k,icon,label])=>`<button type="button" class="mk-tool" data-tool="${k}" title="${label}" aria-label="${label}">${icon}</button>`).join('')}</span><span class="mk-group">${markupColors.map(c=>`<button type="button" class="mk-color" data-color="${c}" title="Colour" aria-label="Colour ${c}"></button>`).join('')}</span><span class="mk-group">${[[1,'Thin'],[2,'Medium'],[3.5,'Thick']].map(([v,l])=>`<button type="button" class="mk-size" data-size="${v}" title="${l}" aria-label="${l}"><i></i></button>`).join('')}</span><span class="mk-group"><button type="button" class="tool-button" data-mk-undo title="Undo (Ctrl+Z)">↶ Undo</button><button type="button" class="tool-button" data-mk-clear>Clear</button></span><span class="plan-mk-hint">Draw on the plan (drag the plan with the right mouse button or Space). </span><button type="button" class="primary small" data-mk-post disabled>Send…</button><button type="button" class="tool-button" data-mk-done>Close</button></div>
  <div class="plan-sectors" role="group" aria-label="Sectors" hidden></div><div class="plan-stage"><svg class="plan-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Floor plan"></svg><div class="plan-labels"></div><div class="plan-pins"></div><div class="plan-card" hidden></div><p class="plan-note" hidden></p></div>`;
 const $=s=>mount.querySelector(s),svg=$('.plan-svg'),card=$('.plan-card'),noteBox=$('.plan-note'),levelSelect=$('.plan-level'),legend=$('.plan-legend'),mk=$('.plan-mk');
 const say=t=>{noteBox.hidden=!t;noteBox.textContent=t||'';};
 function setView(v){view=v;svg.setAttribute('viewBox',`${v.x} ${v.y} ${v.w} ${v.h}`);placePins();placeLabels();const z=$('.plan-zoom-value');if(z&&document.activeElement!==z)z.value=Math.round(fitW/v.w*100)+'%';}
 // Zoom to pct (100 = the whole plan) around a point of the plan (the middle of the view by default).
 function zoomTo(pct,p){if(!view)return;const w=fitW/(Math.min(20000,Math.max(10,pct))/100),k=w/view.w;p??={x:view.x+view.w/2,y:view.y+view.h/2};
  setView({x:p.x-(p.x-view.x)*k,y:p.y-(p.y-view.y)*k,w:view.w*k,h:view.h*k});}
 function showBox(b,margin=0.08){const m=Math.max(b[2]-b[0],b[3]-b[1])*margin,w=b[2]-b[0]+2*m,h=b[3]-b[1]+2*m,r=svg.clientWidth/Math.max(1,svg.clientHeight)||1.6;
  const W=Math.max(w,h*r),H=W/r;setView({x:(b[0]+b[2])/2-W/2,y:-(b[1]+b[3])/2-H/2,w:W,h:H});}
 function fit(){if(!plan)return;const [x0,y0,x1,y1]=plan.bounds,m=Math.max(x1-x0,y1-y0)*0.03;fitW=x1-x0+2*m;setView({x:x0-m,y:-y1-m,w:fitW,h:y1-y0+2*m});}
 // Plan units per screen pixel now (for sizes drawn by hand).
 const perPx=()=>view?view.w/Math.max(1,svg.clientWidth):1;
 async function loadList(fresh=false){try{const r=await api(`/api/element-files/plans?code=${encodeURIComponent(code)}${fresh?'&fresh=1':''}`);plans=r.plans||[];if(!r.available){say(r.reason);return;}}catch(e){say(e.message);return;}
  if(!plans.length){say('No plans (.dxf) were found in the project folder. Export the plan views from Revit as DXF into the project folder.');return;}
  levelSelect.innerHTML=plans.map(p=>`<option value="${escape(p.path)}" title="${escape(p.path)}">${escape(p.level)}</option>`).join('');
  if(!plans.some(p=>p.path===level))level=plans[0].path;levelSelect.value=level;await loadPlan();}
 async function loadPlan(){const my=++turn;say('Reading the plan…');card.hidden=true;
  try{const p=await api(`/api/element-files/plan?code=${encodeURIComponent(code)}&path=${encodeURIComponent(level)}`);if(my!==turn)return;plan=p;}catch(e){if(my===turn){plan=null;svg.innerHTML='';say(e.message);}return;}
  lastLevel.set(code,level);say('');shapes=[];draw();fit();loadNotes();zoomChosen();}
 // The drawing: sector boxes, background, grids, structure, the elements (filled by status), the texts (with a white
 // outline, so a mark stays readable on any colour), kept markups and the markup being drawn.
 function draw(){const list=rows();match=matchPlan(plan,list);
  const ctls=new Set(list.flatMap(r=>(r.controlNos||[]).map(controlKey))),L=plan.lines;
  const els=plan.elements.map((e,i)=>{const [x0,y0,x1,y1]=e.b;return `<g class="plan-el" data-el="${i}"><rect x="${x0}" y="${n1(-y1)}" width="${n1(x1-x0)}" height="${n1(y1-y0)}"/><path d="${pathOf(e.s)}"/></g>`;}).join('');
  const texts=spreadTags(plan.texts,plan.elements.map(e=>e.b)).map(t=>{const cls=t.k==='grid'?'plan-gridname':ctls.has(controlKey(t.t))?'plan-ctl':'plan-tag';
   // A mark or control number sits in a framed box with a background, so it reads on any colour and over lines.
   const [bx0,by0,bx1,by1]=tagBox(t),pad=t.h*0.18,frame=t.k==='tag'?`<rect class="plan-tagbox${cls==='plan-ctl'?' ctl':''}" x="${n1(bx0-pad)}" y="${n1(-by1-pad/2)}" width="${n1(bx1-bx0+2*pad)}" height="${n1(by1-by0+pad)}" rx="${n1(t.h*0.2)}"/>`:'';
   return `${t.rot&&frame?`<g transform="rotate(${n1(-t.rot)} ${t.x} ${n1(-t.y)})">${frame}</g>`:frame}<text class="${cls}" x="${t.x}" y="${n1(-t.y)}" font-size="${t.h}" text-anchor="${anchor(t.a)}" dominant-baseline="${baseline(t.a)}"${t.rot?` transform="rotate(${n1(-t.rot)} ${t.x} ${n1(-t.y)})"`:''}>${escape(t.t)}</text>`;}).join('');
  sectors=planSectors(plan,match,list);for(const k of [...chosen])if(!sectors.sectors.some(x=>x.key===k))chosen.delete(k);
  const boxes=sectors.sectors.map(x=>{const s=sectorBox(x.b,plan.bounds);
   return `<g class="plan-sector" data-sector="${escape(x.key)}"><rect x="${n1(s.x)}" y="${n1(s.y)}" width="${n1(s.w)}" height="${n1(s.h)}"/><text x="${n1(s.x)}" y="${n1(s.ty)}" font-size="${n1(s.fs)}">${escape(x.key)}</text></g>`;}).join('');
  svg.innerHTML=`<g class="plan-sectorboxes">${boxes}</g><path class="plan-other" d="${pathOf(L.other)}"/><path class="plan-grid" d="${pathOf(L.grid)}"/><path class="plan-gridtag" d="${pathOf(L.gridTag)}"/><path class="plan-struct" d="${pathOf(L.struct)}"/><path class="plan-tagline" d="${pathOf(L.tag)}"/><g class="plan-els">${els}</g><g class="plan-texts">${texts}</g><g class="plan-kept"></g><g class="plan-marks"></g>`;
  svg.classList.toggle('no-ctl',!showCtl);svg.classList.toggle('no-other',!showOther);paint();drawKept();drawMarks();}
 // The sector chips: All, then each sector with its zone, element count and a bar of its statuses. A click chooses one
 // sector; Ctrl / Shift + click adds or removes it, so several are shown together.
 function drawSectors(counts){const bar=$('.plan-sectors');bar.hidden=!sectors.sectors.length;if(bar.hidden)return;
  bar.innerHTML=`<button type="button" class="plan-sector-chip${chosen.size?'':' on'}" data-sector="">All sectors</button>`+sectors.sectors.map(x=>`<button type="button" class="plan-sector-chip${chosen.has(x.key)?' on':''}" data-sector="${escape(x.key)}" aria-pressed="${chosen.has(x.key)}" title="${escape(x.zones.join(' / '))} · sector ${escape(x.key)} · ${x.els.length} elements. Ctrl + click: add or remove"><span>${escape(x.key)} <small>${escape(x.zones.join('/'))}</small></span><i class="plan-sector-bar"></i></button>`).join('')+`<span class="plan-sector-hint">Ctrl + click: several</span>`;
  sectors.sectors.forEach((x,i)=>{const holder=bar.querySelectorAll('.plan-sector-bar')[i],c=counts[x.key]||{};
   for(const [k] of planTints)if(c[k]){const part=document.createElement('b');part.className='t-'+k;part.style.flexGrow=String(c[k]);holder.append(part);}});
  bar.querySelectorAll('[data-sector]').forEach(b=>b.onclick=e=>{const k=b.dataset.sector;
   if(!k)chosen.clear();else if(e.ctrlKey||e.metaKey||e.shiftKey){chosen.has(k)?chosen.delete(k):chosen.add(k);}else chosen=new Set(chosen.size===1&&chosen.has(k)?[]:[k]);
   paint();zoomChosen();});}
 function zoomChosen(){const list=sectors.sectors.filter(x=>chosen.has(x.key));if(!list.length){if(view&&!chosen.size)return;fit();return;}
  showBox([Math.min(...list.map(x=>x.b[0])),Math.min(...list.map(x=>x.b[1])),Math.max(...list.map(x=>x.b[2])),Math.max(...list.map(x=>x.b[3]))]);}
 // Colours (and the legend) from the rows as they are now; search hits ringed; what the sectors or the list's filters
 // leave out is dimmed and not counted.
 function paint(){if(!plan)return;const list=rows(),q=query.trim(),qk=markKeyOf(q),qc=controlKey(q),counts={},bySector={},pass=shown();
  let inFilter=0;
  svg.querySelectorAll('.plan-el').forEach(g=>{const i=g.dataset.el,r=list[match.byElement[i]],t=r?tint(r):'unknown',sec=sectors.of[i];
   const filtered=pass&&!(r&&pass.has(r.keys?.[0])),out=(chosen.size&&!chosen.has(sec))||filtered;
   // An outline inside a column has the column's colour and is counted once, with it.
   const part=match.part[i];if(sec&&!filtered&&!part){const c=bySector[sec]??={};c[t]=(c[t]||0)+1;}if(!out&&!part){counts[t]=(counts[t]||0)+1;inFilter++;}
   g.setAttribute('class',`plan-el t-${t}${q&&r&&(markKeyOf(r.mark).includes(qk)||(r.controlNos||[]).some(c=>controlKey(c)===qc))?' hit':''}${out?' dim':''}`);});
  svg.querySelectorAll('.plan-sector').forEach(g=>g.classList.toggle('on',chosen.has(g.dataset.sector)));drawSectors(bySector);placeLabels();
  const filteredNote=pass&&pass.size<list.length?` · list filters: ${inFilter} shown`:'';
  legend.innerHTML=planTints.filter(([k])=>counts[k]).map(([k,l])=>`<span class="plan-key t-${k}"><i></i>${escape(l)} <b>${counts[k]}</b></span>`).join('')+`<span class="plan-key muted" title="Tags of the list on this plan that found an element">${match.matched} of ${match.part.filter(x=>!x).length} found in the list${chosen.size?` · sector ${escape([...chosen].sort().join(', '))}`:''}${filteredNote}</span>`;}
 // ── Comments and markups on the plan ──
 const pinsBox=$('.plan-pins'),levelLabel=()=>plans.find(p=>p.path===level)?.level||'';
 async function loadNotes(){const at=level;try{const list=await api(`/api/element-files/plan-notes?code=${encodeURIComponent(code)}&plan=${encodeURIComponent(at)}`);if(at===level){notes=list;drawPins();drawKept();}}catch{notes=[];drawPins();drawKept();}}
 function drawPins(){pinsBox.innerHTML=notes.map(n=>`<button type="button" class="plan-pin" data-pin="${n.id}" title="${escape(n.byName||n.by)}: ${escape((n.body||'Markup').slice(0,200))}"><i>${n.shapes?.length?'✎':'💬'}</i>${n.body?`<span>${escape(n.body.slice(0,140))}</span>`:''}</button>`).join('');
  pinsBox.querySelectorAll('[data-pin]').forEach(b=>b.onclick=e=>{e.stopPropagation();showPin(notes.find(n=>n.id===Number(b.dataset.pin)),b);});placePins();}
 function drawKept(){const g=svg.querySelector('.plan-kept');if(g)g.innerHTML=notes.flatMap(n=>n.shapes||[]).map(shapeSvg).join('');}
 function drawMarks(){const g=svg.querySelector('.plan-marks');if(g)g.innerHTML=[...shapes,...(cur?[cur]:[])].map(shapeSvg).join('');const post=mk.querySelector('[data-mk-post]');post.disabled=!shapes.length;}
 // Labels next to the elements in view (the lines ticked in 🏷 Labels): HTML boxes at the element's top right, the
 // same size on screen at any zoom. Too many elements in view: none, with a hint to zoom in.
 const labelsBox=$('.plan-labels');let labelsTimer=0;
 // While the view moves the labels are hidden (they would lag behind the drawing) and drawn again once it stops.
 function placeLabels(){clearTimeout(labelsTimer);labelsBox?.classList.add('moving');labelsTimer=setTimeout(drawLabels,60);}
 function drawLabels(){if(!labelsBox)return;labelsBox.classList.remove('moving');const use=fields.filter(f=>labelsOn.has(f.key));labelsBox.textContent='';if(!view||!plan||!match||!labelsShown||!use.length)return;
  const W=svg.clientWidth,H=svg.clientHeight,k=Math.min(W/view.w,H/view.h),ox=(W-view.w*k)/2,oy=(H-view.h*k)/2,list=rows(),pass=shown();
  const inView=[];plan.elements.forEach((e,i)=>{const r=list[match.byElement[i]];if(!r||match.part[i])return;const [x0,y0,x1,y1]=e.b;
   if(x1<view.x||x0>view.x+view.w||-y0<view.y||-y1>view.y+view.h)return;if(chosen.size&&!chosen.has(sectors.of[i]))return;if(pass&&!pass.has(r.keys?.[0]))return;inView.push([e,r]);});
  if(inView.length>300){const p=document.createElement('span');p.className='plan-labels-hint';p.textContent=`Zoom in to see the labels (${inView.length} elements in view)`;labelsBox.append(p);return;}
  // Boxes already on screen (the marks' frames, then the labels placed): a label that would cover one goes under it.
  const st=labelsBox.getBoundingClientRect(),placed=[];
  for(const f of svg.querySelectorAll('.plan-tagbox')){if(f.closest('.no-ctl')&&f.classList.contains('ctl'))continue;const q=f.getBoundingClientRect();
   if(q.right<st.left||q.left>st.right||q.bottom<st.top||q.top>st.bottom||!q.width)continue;placed.push([q.left-st.left,q.top-st.top,q.width,q.height]);}
  for(const [e,r] of inView){const lines=use.map(f=>[f.label,f.value(r),f.icon,f.key]).filter(([,v])=>v);if(!lines.length)continue;
   const b=document.createElement('span');b.className='plan-label';
   for(const [l,v,icon,key] of lines){const x=document.createElement('span');x.className=`l-${key}${key==='status'&&v==='On hold'?' l-hold':''}`;x.title=`${l}: ${v}`;x.textContent=key==='modeller'||key==='status'?v:icon?`${icon} ${v}`:v;b.append(x);}labelsBox.append(b);
   const el=[ox+(e.b[0]-view.x)*k,oy+(-e.b[3]-view.y)*k,(e.b[2]-e.b[0])*k,(e.b[3]-e.b[1])*k];
   const [x,y]=labelSpot(el,[b.offsetWidth,b.offsetHeight],placed);b.style.left=x+'px';b.style.top=y+'px';placed.push([x,y,b.offsetWidth,b.offsetHeight]);}}
 // Pins stay the same size on screen: placed over the drawing from the plan's point.
 function placePins(){if(!view||!pinsBox)return;const W=svg.clientWidth,H=svg.clientHeight,k=Math.min(W/view.w,H/view.h),ox=(W-view.w*k)/2,oy=(H-view.h*k)/2;
  pinsBox.querySelectorAll('[data-pin]').forEach(b=>{const n=notes.find(x=>x.id===Number(b.dataset.pin));if(!n)return;b.style.left=(ox+(n.x-view.x)*k)+'px';b.style.top=(oy+(-n.y-view.y)*k)+'px';});}
 const place=(el,at)=>{el.hidden=false;const s=mount.querySelector('.plan-stage').getBoundingClientRect();el.style.left=Math.max(8,Math.min(at.x-s.left+12,s.width-el.offsetWidth-8))+'px';el.style.top=Math.max(8,Math.min(at.y-s.top+12,s.height-el.offsetHeight-8))+'px';};
 function showPin(n,b){if(!n)return;const r=b.getBoundingClientRect();
  card.innerHTML=`<b>${escape(n.byName||n.by)}</b><span class="muted">${escape(new Date(n.at).toLocaleString())}${n.element?` · ${escape(n.element)}`:''}${n.shapes?.length?' · markup':''}</span>${n.body?`<p class="plan-pin-text">${escape(n.body)}</p>`:''}<p class="talk-error" role="alert"></p><button type="button" class="tool-button" data-pin-remove>Take off the plan</button>`;
  place(card,{x:r.right,y:r.top});card.querySelector('[data-pin-remove]').onclick=async()=>{if(!confirm('Take this off the plan? It stays in the chat.'))return;
   try{await api('/api/element-files/plan-note-remove',{code,id:n.id,version:n.version});card.hidden=true;}catch(e){card.querySelector('.talk-error').textContent=e.message;}await loadNotes();};}
 // The people tagged in a text (@Name or @handle).
 const tagged=text=>(users||[]).filter(u=>!u.me&&new RegExp(`(^|[\\s(])@(${[u.name,u.handle||u.id].map(x=>String(x).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})(?![\\p{L}\\p{N}_])`,'iu').test(text));
 // The view as it is now (with the markup) as a JPEG for the chat, under its 1 MB limit. Styles are written onto a copy.
 async function snapshot(){const W=svg.clientWidth,H=svg.clientHeight,k=2,copy=svg.cloneNode(true),from=svg.querySelectorAll('*'),to=copy.querySelectorAll('*');
  for(let i=0;i<from.length;i++){const cs=getComputedStyle(from[i]);if(cs.display==='none'){to[i].setAttribute('display','none');continue;}
   for(const p of ['fill','stroke','stroke-width','stroke-dasharray','opacity','font-weight','font-family','paint-order','stroke-linejoin','vector-effect'])to[i].setAttribute(p,cs.getPropertyValue(p));}
  copy.removeAttribute('class');copy.setAttribute('width',W*k);copy.setAttribute('height',H*k);
  const img=new Image();await new Promise((ok,bad)=>{img.onload=ok;img.onerror=()=>bad(new Error('The picture of the plan could not be made'));img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(copy));});
  const c=document.createElement('canvas');c.width=W*k;c.height=H*k;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
  let q=.85,u=c.toDataURL('image/jpeg',q);while(u.length>1300000&&q>.35){q-=.1;u=c.toDataURL('image/jpeg',q);}if(u.length>1300000)throw new Error('The picture is too large — zoom in a little and send again');return u;}
 // The comment box: a comment (or a markup) at a point, sent to the project chat or to each person tagged, kept or not.
 function compose(at,p,i,marks=null){if(!users)api('/api/dialogs/users').then(l=>{users=l;}).catch(()=>{users=[];});
  const r=i!=null?rows()[match.byElement[i]]:null,sec=i!=null?sectors.of[i]:chosen.size===1?[...chosen][0]:null,where=`Plan ${levelLabel()}${sec?` · sector ${sec}`:''}${r?` · ${r.mark}`:''}`;
  card.innerHTML=`<b>${marks?'✎':'💬'} ${escape(where)}</b><div class="plan-ta"><textarea rows="3" maxlength="3500" aria-label="Comment" placeholder="${marks?'Comment for the markup (optional)':'Comment'}… @ to tag people"></textarea></div>
   <fieldset class="plan-send"><label><input type="radio" name="plan-send" value="group" checked> Project chat (Production)</label><label><input type="radio" name="plan-send" value="dm"> Personal chat to each person tagged</label></fieldset>
   <label class="plan-check"><input type="checkbox" class="plan-keep" checked> Keep on the plan after sending</label><p class="talk-error" role="alert"></p>
   <span class="plan-card-buttons"><button type="button" class="primary small" data-send>Send</button><button type="button" class="linkbutton" data-cancel>Cancel</button></span>`;
  place(card,at);const area=card.querySelector('textarea'),err=card.querySelector('.talk-error'),go=card.querySelector('[data-send]');area.focus();
  attachMentions(area,{people:mentionPeople(api),channel:()=>card.querySelector('[name="plan-send"]:checked')?.value==='group'});
  area.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();card.hidden=true;}};
  card.querySelector('[data-cancel]').onclick=()=>{card.hidden=true;};
  go.onclick=async()=>{const text=area.value.trim(),to=card.querySelector('[name="plan-send"]:checked').value,keep=card.querySelector('.plan-keep').checked;
   if(!text&&!marks){err.textContent='Write a comment first';return;}
   const people=tagged(text);if(to==='dm'&&!people.length){err.textContent='Tag the people to write to with @ (for example @Anna)';return;}
   go.disabled=true;err.textContent='';
   try{const image=marks?await snapshot():null;let messageId=null,sentTo='';
    if(to==='group'){const s=await api('/api/chat/element-comment',{code,element:r?r.mark:`Plan ${levelLabel()}`,category:r?.group||'',body:`(${where}) ${text}`.trim(),image});messageId=s.id;sentTo=`chat “${s.channel}”`;}
    else{for(const u of people){const d=await api(`/api/chat/dm?with=${encodeURIComponent(u.id)}`);await api('/api/chat/message',{id:d.channel.id,body:`[${code} ${where}] ${text}`,image});}sentTo=people.map(u=>u.name).join(', ');}
    if(keep)await api('/api/element-files/plan-note',{code,plan:level,x:p.x,y:-p.y,element:r?.mark||'',body:text,messageId,shapes:marks||undefined});
    if(marks){shapes=[];drawMarks();setMode(null);}
    card.innerHTML=`<b>Sent</b><span>to ${escape(sentTo)}${keep?' · kept on the plan':''}</span>`;setTimeout(()=>{card.hidden=true;},2500);if(keep)await loadNotes();}
   catch(e){err.textContent=e.message;go.disabled=false;}};}
 function setMode(m){mode=mode===m?null:m;svg.classList.toggle('commenting',mode==='comment');svg.classList.toggle('marking',mode==='markup');mk.hidden=mode!=='markup';
  for(const [cls,k] of [['.plan-comment','comment'],['.plan-markup','markup']]){const b=$(cls);b.classList.toggle('on',mode===k);b.setAttribute('aria-pressed',String(mode===k));}selMk();}
 // The element card: mark and full control number(s), status, modeller (with Assign), the mark's note, comment to chat.
 const lastNote=n=>n?`<span>${escape(n.note)}</span><span class="muted plan-card-small">${escape(n.byName||n.by)} · ${escape(new Date(n.at).toLocaleString())}</span>`:'';
 function showCard(i,at){const r=rows()[match.byElement[i]];
  if(!r){card.innerHTML=`<b>Not in the list</b><span class="muted">No mark or control number of the list was found next to this element.</span><button type="button" class="tool-button" data-card-comment>💬 Comment here</button>`;}
  else{const n=note(r),who=modeller(r);
   card.innerHTML=`<div class="plan-card-head"><b>${escape(r.mark)}</b><span class="stage-chip stage-${escape(tint(r)==='usa'&&r.pdf?.status==='usachecked'?'usacheck':tint(r))}">${escape(status(r))}</span></div>
    <span class="plan-card-ctl" title="Control number">${escape((r.controlNos||[]).join(', ')||'—')}</span>${r.group?`<span class="muted">${escape(r.group)}</span>`:''}
    <div class="plan-card-row"><span>Modeller: <b>${escape(who||'—')}</b></span>${assign?`<button type="button" class="tool-button" data-card-assign>Assign…</button>`:''}</div>
    <div data-card-last>${lastNote(n)}</div>
    <label class="plan-card-label">New note on ${escape(r.mark)}<div class="plan-ta"><textarea rows="2" maxlength="2000" data-card-note placeholder="A note that stays on the mark (Enter to save)"></textarea></div></label>
    <p class="talk-error" role="alert"></p>
    <span class="plan-card-buttons"><button type="button" class="tool-button" data-card-comment>💬 Comment to chat</button><button type="button" class="tool-button" data-plan-open>Show in Mark list</button></span>`;}
  place(card,at);
  card.querySelector('[data-plan-open]')?.addEventListener('click',()=>onOpen(r));
  card.querySelector('[data-card-assign]')?.addEventListener('click',e=>assign(r,e.currentTarget));
  card.querySelector('[data-card-comment]').onclick=()=>{const b=plan.elements[i].b;compose(at,{x:(b[0]+b[2])/2,y:-(b[1]+b[3])/2},i);};
  const area=card.querySelector('[data-card-note]');
  if(area){attachMentions(area,{people:mentionPeople(api),channel:()=>true});const err=card.querySelector('.talk-error');
   const save=async()=>{const text=area.value.trim();if(!text||!saveNote||area.disabled)return;area.disabled=true;
    try{await saveNote(r,text);err.textContent='';area.value='';card.querySelector('[data-card-last]').innerHTML=lastNote(note(r));}catch(e){err.textContent=e.message;}area.disabled=false;};
   area.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();save();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();card.hidden=true;}};area.onblur=save;}}
 const point=e=>{const m=svg.getScreenCTM();if(!m)return {x:0,y:0};const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());return {x:p.x,y:p.y};};
 svg.addEventListener('wheel',e=>{if(!view)return;e.preventDefault();// One wheel step: 10% (Shift: 1%) of the zoom shown.
  const pct=fitW/view.w*100,step=e.shiftKey?0.01:0.1;zoomTo(pct*(e.deltaY<0||(!e.deltaY&&e.deltaX<0)?1+step:1/(1+step)),point(e));},{passive:false});
 mount.querySelectorAll('[data-zoom]').forEach(b=>b.onclick=()=>{if(view)zoomTo(fitW/view.w*100*(b.dataset.zoom==='1'?1.25:0.8));});
 {const z=$('.plan-zoom-value');z.onchange=()=>{const n=parseFloat(z.value);z.blur();if(n>0)zoomTo(n);else if(view)setView(view);};z.onkeydown=e=>{if(e.key==='Enter')z.onchange();};}
 $('.plan-sectorlines').onchange=e=>svg.classList.toggle('no-sectors',!e.target.checked);
 // Markup: the left button draws, the right one (or Space held) moves the plan.
 const cleanups=[];let space=false;const onKey=e=>{if(e.code==='Space'&&mode==='markup'&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName||'')){space=e.type==='keydown';e.preventDefault();}
  if(e.type==='keydown'&&mode==='markup'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName||'')){e.preventDefault();shapes.pop();drawMarks();}};
 document.addEventListener('keydown',onKey);document.addEventListener('keyup',onKey);
 svg.addEventListener('contextmenu',e=>{if(mode==='markup')e.preventDefault();});
 svg.addEventListener('pointerdown',e=>{if(!view)return;
  if(mode==='markup'&&e.button===0&&!space){e.preventDefault();const p=point(e),w=perPx()*size*1.6;
   if(tool==='text'){const t=prompt('Text on the plan');if(t&&t.trim()){shapes.push({tool:'text',color,w,fs:perPx()*(size*6+10),a:[p.x,p.y],text:t.trim().slice(0,300)});drawMarks();}return;}
   cur=tool==='pen'?{tool,color,w,pts:[[p.x,p.y]]}:{tool,color,w,a:[p.x,p.y],b:[p.x,p.y]};svg.setPointerCapture(e.pointerId);drawMarks();return;}
  if(e.button!==0&&!(mode==='markup'&&e.button===2))return;
  drag={x:e.clientX,y:e.clientY,v:{...view},moved:false,m:svg.getScreenCTM(),target:e.target};svg.setPointerCapture(e.pointerId);});
 svg.addEventListener('pointermove',e=>{
  if(cur){const p=point(e);if(cur.tool==='pen')cur.pts.push([p.x,p.y]);else cur.b=[p.x,p.y];drawMarks();return;}
  if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;if(!drag.moved)return;
  setView({...drag.v,x:drag.v.x-dx/drag.m.a,y:drag.v.y-dy/drag.m.d});svg.classList.add('dragging');});
 svg.addEventListener('pointerup',e=>{
  if(cur){const s=cur;cur=null;const tiny=s.tool==='pen'?s.pts.length<2:Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])<perPx()*3;if(!tiny)shapes.push(s);drawMarks();return;}
  const d=drag;drag=null;svg.classList.remove('dragging');if(!d||d.moved||mode==='markup')return;
  // The element under the press (pointer capture makes the svg the target of the release).
  const g=d.target.closest?.('.plan-el');
  if(mode==='comment'){setMode(null);compose(e,point(e),g?Number(g.dataset.el):null);return;}
  if(g)showCard(Number(g.dataset.el),e);else card.hidden=true;});
 const selMk=()=>{mk.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===tool));mk.querySelectorAll('[data-color]').forEach(b=>b.classList.toggle('on',b.dataset.color===color));mk.querySelectorAll('[data-size]').forEach(b=>b.classList.toggle('on',Number(b.dataset.size)===size));};
 mk.querySelectorAll('[data-color]').forEach(b=>{b.style.background=b.dataset.color;});
 mk.querySelectorAll('[data-size] i').forEach(i=>{const v=Number(i.parentElement.dataset.size);i.style.width=i.style.height=Math.round(4+v*3)+'px';});
 mk.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.tool)tool=b.dataset.tool;else if(b.dataset.color)color=b.dataset.color;else if(b.dataset.size)size=Number(b.dataset.size);
  else if('mkUndo' in b.dataset){shapes.pop();drawMarks();}else if('mkClear' in b.dataset){if(shapes.length&&confirm('Remove your marks?')){shapes=[];drawMarks();}}
  else if('mkDone' in b.dataset){if(shapes.length&&!confirm('Close without sending your marks?'))return;shapes=[];drawMarks();setMode(null);}
  else if('mkPost' in b.dataset){const all=shapes.flatMap(s=>s.pts||[s.a,s.b].filter(Boolean)),x=Math.min(...all.map(p=>p[0])),y=Math.min(...all.map(p=>p[1])),r=b.getBoundingClientRect();
   compose({x:r.left,y:r.bottom},{x,y},null,shapes.map(s=>({...s})));}
  selMk();});
 // 🏷 Labels: a small list of the lines to show; kept in this browser.
 {const menu=$('.plan-labels-menu'),btn=$('.plan-labels-button');
  menu.querySelectorAll('[data-label]').forEach(c=>{c.checked=labelsOn.has(c.dataset.label);c.onchange=()=>{c.checked?labelsOn.add(c.dataset.label):labelsOn.delete(c.dataset.label);try{localStorage.setItem(labelKey,JSON.stringify([...labelsOn]));}catch{}drawLabels();};});
  menu.querySelector('[data-labels-all]').onchange=e=>{labelsShown=e.target.checked;drawLabels();};
  btn.onclick=e=>{e.stopPropagation();menu.hidden=!menu.hidden;btn.setAttribute('aria-expanded',String(!menu.hidden));};
  const away=e=>{if(!menu.hidden&&!e.target.closest('.plan-labelpick')){menu.hidden=true;btn.setAttribute('aria-expanded','false');}};document.addEventListener('pointerdown',away);
  cleanups.push(()=>document.removeEventListener('pointerdown',away));}
 $('.plan-comment').onclick=()=>{setMode('comment');card.hidden=true;};
 $('.plan-markup').onclick=()=>{if(mode==='markup'&&shapes.length&&!confirm('Close without sending your marks?'))return;if(mode==='markup'){shapes=[];drawMarks();}setMode('markup');card.hidden=true;};
 $('.plan-pinshow').onchange=e=>{pinsBox.hidden=!e.target.checked;svg.classList.toggle('no-kept',!e.target.checked);};
 const resize=new ResizeObserver(()=>{placePins();placeLabels();});resize.observe(svg);
 levelSelect.onchange=()=>{if(shapes.length&&!confirm('Change the level without sending your marks?')){levelSelect.value=level;return;}level=levelSelect.value;loadPlan();};
 $('.plan-fit').onclick=fit;
 $('.plan-ctl').onchange=e=>{showCtl=e.target.checked;svg.classList.toggle('no-ctl',!showCtl);};
 $('.plan-other').onchange=e=>{showOther=e.target.checked;svg.classList.toggle('no-other',!showOther);};
 // Find: ring the hits and show them all.
 $('.plan-find').oninput=e=>{query=e.target.value;paint();if(!plan||!query.trim())return;
  const hits=[...svg.querySelectorAll('.plan-el.hit')].map(g=>plan.elements[g.dataset.el].b);if(!hits.length)return;
  const x0=Math.min(...hits.map(b=>b[0])),y0=Math.min(...hits.map(b=>b[1])),x1=Math.max(...hits.map(b=>b[2])),y1=Math.max(...hits.map(b=>b[3])),m=Math.max(x1-x0,y1-y0,(plan.bounds[2]-plan.bounds[0])/30);
  setView({x:(x0+x1)/2-m,y:-(y0+y1)/2-m*0.6,w:2*m,h:1.2*m});};
 loadList();
 return {refresh(){if(plan){match=matchPlan(plan,rows());paint();}},reload(){loadList(true);},destroy(){turn++;resize.disconnect();cleanups.forEach(f=>f());document.removeEventListener('keydown',onKey);document.removeEventListener('keyup',onKey);mount.innerHTML='';}};
}
