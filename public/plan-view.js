// The Plan tab of the element list: a floor plan (DXF export of a Revit plan view, found in the project folder) with
// every element coloured by its status in the list. Drag to move, wheel to zoom (Shift: 1% steps), click an element
// for its card; the sectors (from the control numbers) above it show one sector at a time. 💬 Comment: click a point,
// write (with @people), send to the project chat or to the people tagged, and keep it on the plan as a pin or not.
import {matchPlan,markKeyOf,planSectors} from './plan-match.js';
import {controlKey} from './element-files.js';
import {attachMentions,mentionPeople} from './mention.js';

const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const planTints=[['drawn','Drawn'],['ukr','UKR checked'],['usa','In USA'],['jobuse','Job use'],['hold','On hold'],['none','No status'],['unknown','Not in the list']];
const lastLevel=new Map(); // project → the level shown last (this browser tab)
const n1=x=>Math.round(x*10)/10;
// Segments [x1,y1,x2,y2,…] as path data, y turned (SVG counts down).
export function pathOf(s){let d='';for(let i=0;i<s.length;i+=4)d+=`M${s[i]} ${n1(-s[i+1])}L${s[i+2]} ${n1(-s[i+3])}`;return d;}
const anchor=a=>['start','middle','end'][((a||1)-1)%3],baseline=a=>['hanging','central','alphabetic'][Math.floor(((a||1)-1)/3)];

// rows(): the list's rows, one per control number ({mark, controlNos, pdf, …}); tint(row): its colour key;
// status(row): its status label; onOpen(row): show it in the Mark list.
export function createPlanView({api,mount,code,rows,tint,status,onOpen,getMode=()=>'live'}){
 let plans=[],plan=null,match=null,view=null,fitW=1,sectors={sectors:[],of:[]},sector=null,notes=[],commenting=false,users=null,level=lastLevel.get(code)||null,query='',showCtl=false,showOther=true,turn=0,drag=null;
 mount.innerHTML=`<div class="plan-bar"><select class="plan-level" aria-label="Level"></select><label class="search"><span>⌕</span><input class="plan-find" placeholder="Find a mark or control number…" aria-label="Find on the plan"></label>
  <span class="plan-zoom"><button type="button" class="tool-button" data-zoom="-1" title="Zoom out" aria-label="Zoom out">−</button><input class="plan-zoom-value" value="100%" aria-label="Zoom, % of the whole plan" title="Zoom: 100% is the whole plan. Type a number, or use the wheel (Shift + wheel: 1% steps)"><button type="button" class="tool-button" data-zoom="1" title="Zoom in" aria-label="Zoom in">+</button></span><button type="button" class="tool-button plan-fit" title="Show the whole plan">⤢ Fit</button><label class="plan-check"><input type="checkbox" class="plan-ctl"> Control no.</label><label class="plan-check"><input type="checkbox" class="plan-other" checked> Background</label><label class="plan-check"><input type="checkbox" class="plan-sectorlines" checked> Sectors</label><label class="plan-check"><input type="checkbox" class="plan-pinshow" checked> Comments</label><button type="button" class="tool-button plan-comment" aria-pressed="false" title="Click a point of the plan (or an element) to comment on it">💬 Comment</button>
  <span class="plan-legend"></span></div><div class="plan-sectors" role="group" aria-label="Sectors" hidden></div><div class="plan-stage"><svg class="plan-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Floor plan"></svg><div class="plan-pins"></div><div class="plan-card" hidden></div><p class="plan-note" hidden></p></div>`;
 const $=s=>mount.querySelector(s),svg=$('.plan-svg'),card=$('.plan-card'),note=$('.plan-note'),levelSelect=$('.plan-level'),legend=$('.plan-legend');
 const say=t=>{note.hidden=!t;note.textContent=t||'';};
 function setView(v){view=v;svg.setAttribute('viewBox',`${v.x} ${v.y} ${v.w} ${v.h}`);placePins();const z=$('.plan-zoom-value');if(z&&document.activeElement!==z)z.value=Math.round(fitW/v.w*100)+'%';}
 // Zoom to pct (100 = the whole plan) around a point of the plan (the middle of the view by default).
 function zoomTo(pct,p){if(!view)return;const w=fitW/(Math.min(20000,Math.max(10,pct))/100),k=w/view.w;p??={x:view.x+view.w/2,y:view.y+view.h/2};
  setView({x:p.x-(p.x-view.x)*k,y:p.y-(p.y-view.y)*k,w:view.w*k,h:view.h*k});}
 function showBox(b,margin=0.08){const m=Math.max(b[2]-b[0],b[3]-b[1])*margin,w=b[2]-b[0]+2*m,h=b[3]-b[1]+2*m,r=svg.clientWidth/Math.max(1,svg.clientHeight)||1.6;
  const W=Math.max(w,h*r),H=W/r;setView({x:(b[0]+b[2])/2-W/2,y:-(b[1]+b[3])/2-H/2,w:W,h:H});}
 function fit(){if(!plan)return;const [x0,y0,x1,y1]=plan.bounds,m=Math.max(x1-x0,y1-y0)*0.03;fitW=x1-x0+2*m;setView({x:x0-m,y:-y1-m,w:fitW,h:y1-y0+2*m});}
 async function loadList(fresh=false){try{const r=await api(`/api/element-files/plans?code=${encodeURIComponent(code)}${fresh?'&fresh=1':''}`);plans=r.plans||[];if(!r.available){say(r.reason);return;}}catch(e){say(e.message);return;}
  if(!plans.length){say('No plans (.dxf) were found in the project folder. Export the plan views from Revit as DXF into the project folder.');return;}
  levelSelect.innerHTML=plans.map(p=>`<option value="${escape(p.path)}" title="${escape(p.path)}">${escape(p.level)}</option>`).join('');
  if(!plans.some(p=>p.path===level))level=plans[0].path;levelSelect.value=level;await loadPlan();}
 async function loadPlan(){const my=++turn;say('Reading the plan…');card.hidden=true;
  try{const p=await api(`/api/element-files/plan?code=${encodeURIComponent(code)}&path=${encodeURIComponent(level)}`);if(my!==turn)return;plan=p;}catch(e){if(my===turn){plan=null;svg.innerHTML='';say(e.message);}return;}
  lastLevel.set(code,level);say('');draw();fit();loadNotes();const s=sector&&sectors.sectors.find(x=>x.key===sector);if(s)showBox(s.b);}
 // The drawing: background, grids, structure, the elements (filled by status), then the texts.
 function draw(){const list=rows();match=matchPlan(plan,list);
  const ctls=new Set(list.flatMap(r=>(r.controlNos||[]).map(controlKey))),L=plan.lines;
  const els=plan.elements.map((e,i)=>{const [x0,y0,x1,y1]=e.b;return `<g class="plan-el" data-el="${i}"><rect x="${x0}" y="${n1(-y1)}" width="${n1(x1-x0)}" height="${n1(y1-y0)}"/><path d="${pathOf(e.s)}"/></g>`;}).join('');
  const texts=plan.texts.map(t=>{const cls=t.k==='grid'?'plan-gridname':ctls.has(controlKey(t.t))?'plan-ctl':'plan-tag';
   return `<text class="${cls}" x="${t.x}" y="${n1(-t.y)}" font-size="${t.h}" text-anchor="${anchor(t.a)}" dominant-baseline="${baseline(t.a)}"${t.rot?` transform="rotate(${n1(-t.rot)} ${t.x} ${n1(-t.y)})"`:''}>${escape(t.t)}</text>`;}).join('');
  sectors=planSectors(plan,match,list);if(sector&&!sectors.sectors.some(x=>x.key===sector))sector=null;
  const boxes=sectors.sectors.map(x=>{const [a,b,c,d]=x.b,m=Math.max(c-a,d-b)*0.04,h=Math.max(c-a,d-b)/9;
   return `<g class="plan-sector" data-sector="${escape(x.key)}"><rect x="${n1(a-m)}" y="${n1(-d-m)}" width="${n1(c-a+2*m)}" height="${n1(d-b+2*m)}"/><text x="${n1((a+c)/2)}" y="${n1(-(b+d)/2)}" font-size="${n1(h)}" text-anchor="middle" dominant-baseline="central">${escape(x.key)}</text></g>`;}).join('');
  svg.innerHTML=`<g class="plan-sectorboxes">${boxes}</g><path class="plan-other" d="${pathOf(L.other)}"/><path class="plan-grid" d="${pathOf(L.grid)}"/><path class="plan-gridtag" d="${pathOf(L.gridTag)}"/><path class="plan-struct" d="${pathOf(L.struct)}"/><path class="plan-tagline" d="${pathOf(L.tag)}"/><g class="plan-els">${els}</g><g class="plan-texts">${texts}</g>`;
  svg.classList.toggle('no-ctl',!showCtl);svg.classList.toggle('no-other',!showOther);paint();}
 // The sector chips: All, then each sector with its zone, element count and a bar of its statuses.
 function drawSectors(counts){const bar=$('.plan-sectors');bar.hidden=!sectors.sectors.length;if(bar.hidden)return;
  bar.innerHTML=`<button type="button" class="plan-sector-chip${sector?'':' on'}" data-sector="">All sectors</button>`+sectors.sectors.map(x=>`<button type="button" class="plan-sector-chip${sector===x.key?' on':''}" data-sector="${escape(x.key)}" title="${escape(x.zones.join(' / '))} · sector ${escape(x.key)} · ${x.els.length} elements"><span>${escape(x.key)} <small>${escape(x.zones.join('/'))}</small></span><i class="plan-sector-bar"></i></button>`).join('');
  sectors.sectors.forEach((x,i)=>{const holder=bar.querySelectorAll('.plan-sector-bar')[i],c=counts[x.key]||{};
   for(const [k] of planTints)if(c[k]){const part=document.createElement('b');part.className='t-'+k;part.style.flexGrow=String(c[k]);holder.append(part);}});
  bar.querySelectorAll('[data-sector]').forEach(b=>b.onclick=()=>{sector=b.dataset.sector||null;paint();const s=sectors.sectors.find(x=>x.key===sector);if(s)showBox(s.b);else fit();});}
 // Colours (and the legend) from the rows as they are now; search hits ringed.
 function paint(){if(!plan)return;const list=rows(),q=query.trim(),qk=markKeyOf(q),qc=controlKey(q),counts={};
  const bySector={};
  svg.querySelectorAll('.plan-el').forEach(g=>{const i=g.dataset.el,r=list[match.byElement[i]],t=r?tint(r):'unknown',sec=sectors.of[i],out=sector&&sec!==sector;
   if(sec){const c=bySector[sec]??={};c[t]=(c[t]||0)+1;}if(!out)counts[t]=(counts[t]||0)+1;
   g.setAttribute('class',`plan-el t-${t}${q&&r&&(markKeyOf(r.mark).includes(qk)||(r.controlNos||[]).some(c=>controlKey(c)===qc))?' hit':''}${out?' dim':''}`);});
  svg.querySelectorAll('.plan-sector').forEach(g=>g.classList.toggle('on',g.dataset.sector===sector));drawSectors(bySector);
  legend.innerHTML=planTints.filter(([k])=>counts[k]).map(([k,l])=>`<span class="plan-key t-${k}"><i></i>${escape(l)} <b>${counts[k]}</b></span>`).join('')+`<span class="plan-key muted" title="Tags of the list on this plan that found an element">${match.matched} of ${plan.elements.length} elements found in the list${sector?` · sector ${escape(sector)}`:''}</span>`;}
 // ── Comments on the plan ──
 const pinsBox=$('.plan-pins'),levelLabel=()=>plans.find(p=>p.path===level)?.level||'';
 async function loadNotes(){const at=level;try{const list=await api(`/api/element-files/plan-notes?code=${encodeURIComponent(code)}&plan=${encodeURIComponent(at)}`);if(at===level){notes=list;drawPins();}}catch{notes=[];drawPins();}}
 function drawPins(){pinsBox.innerHTML=notes.map(n=>`<button type="button" class="plan-pin" data-pin="${n.id}" title="${escape(n.byName||n.by)}: ${escape(n.body.slice(0,200))}">💬</button>`).join('');
  pinsBox.querySelectorAll('[data-pin]').forEach(b=>b.onclick=e=>{e.stopPropagation();showPin(notes.find(n=>n.id===Number(b.dataset.pin)),b);});placePins();}
 // Pins stay the same size on screen: placed over the drawing from the plan's point.
 function placePins(){if(!view||!pinsBox)return;const W=svg.clientWidth,H=svg.clientHeight,k=Math.min(W/view.w,H/view.h),ox=(W-view.w*k)/2,oy=(H-view.h*k)/2;
  pinsBox.querySelectorAll('[data-pin]').forEach(b=>{const n=notes.find(x=>x.id===Number(b.dataset.pin));if(!n)return;b.style.left=(ox+(n.x-view.x)*k)+'px';b.style.top=(oy+(-n.y-view.y)*k)+'px';});}
 const place=(el,at)=>{el.hidden=false;const s=mount.querySelector('.plan-stage').getBoundingClientRect();el.style.left=Math.max(8,Math.min(at.x-s.left+12,s.width-el.offsetWidth-8))+'px';el.style.top=Math.max(8,Math.min(at.y-s.top+12,s.height-el.offsetHeight-8))+'px';};
 function showPin(n,b){if(!n)return;const r=b.getBoundingClientRect();
  card.innerHTML=`<b>${escape(n.byName||n.by)}</b><span class="muted">${escape(new Date(n.at).toLocaleString())}${n.element?` · ${escape(n.element)}`:''}</span><p class="plan-pin-text">${escape(n.body)}</p><p class="talk-error" role="alert"></p><button type="button" class="tool-button" data-pin-remove>Take off the plan</button>`;
  place(card,{x:r.right,y:r.top});card.querySelector('[data-pin-remove]').onclick=async()=>{if(!confirm('Take this comment off the plan? It stays in the chat.'))return;
   try{await api('/api/element-files/plan-note-remove',{code,id:n.id,version:n.version});card.hidden=true;}catch(e){card.querySelector('.talk-error').textContent=e.message;}await loadNotes();};}
 // The people tagged in a text (@Name or @handle).
 const tagged=text=>(users||[]).filter(u=>!u.me&&new RegExp(`(^|[\\s(])@(${[u.name,u.handle||u.id].map(x=>String(x).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})(?![\\p{L}\\p{N}_])`,'iu').test(text));
 function compose(at,p,i){if(!users)api('/api/dialogs/users').then(l=>{users=l;}).catch(()=>{users=[];});
  const r=i!=null?rows()[match.byElement[i]]:null,sec=(i!=null?sectors.of[i]:null)||sector,where=`Plan ${levelLabel()}${sec?` · sector ${sec}`:''}${r?` · ${r.mark}`:''}`;
  card.innerHTML=`<b>💬 ${escape(where)}</b><textarea rows="3" maxlength="3500" aria-label="Comment" placeholder="Comment… @ to tag people"></textarea>
   <fieldset class="plan-send"><label><input type="radio" name="plan-send" value="group" checked> Project chat (Production)</label><label><input type="radio" name="plan-send" value="dm"> Personal chat to each person tagged</label></fieldset>
   <label class="plan-check"><input type="checkbox" class="plan-keep" checked> Keep on the plan after sending</label><p class="talk-error" role="alert"></p>
   <span class="plan-card-buttons"><button type="button" class="primary small" data-send>Send</button><button type="button" class="linkbutton" data-cancel>Cancel</button></span>`;
  place(card,at);const area=card.querySelector('textarea'),err=card.querySelector('.talk-error'),go=card.querySelector('[data-send]');area.focus();
  attachMentions(area,{people:mentionPeople(api),channel:()=>card.querySelector('[name="plan-send"]:checked')?.value==='group'});
  area.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();card.hidden=true;}};
  card.querySelector('[data-cancel]').onclick=()=>{card.hidden=true;};
  go.onclick=async()=>{const text=area.value.trim(),to=card.querySelector('[name="plan-send"]:checked').value,keep=card.querySelector('.plan-keep').checked;
   if(!text){err.textContent='Write a comment first';return;}
   const people=tagged(text);if(to==='dm'&&!people.length){err.textContent='Tag the people to write to with @ (for example @Anna)';return;}
   go.disabled=true;err.textContent='';
   try{let messageId=null,sentTo='';
    if(to==='group'){const s=await api('/api/chat/element-comment',{code,element:r?r.mark:`Plan ${levelLabel()}`,category:r?.group||'',body:r?`(${where}) ${text}`:text});messageId=s.id;sentTo=`chat “${s.channel}”`;}
    else{for(const u of people){const d=await api(`/api/chat/dm?with=${encodeURIComponent(u.id)}`);await api('/api/chat/message',{id:d.channel.id,body:`[${code} ${where}] ${text}`});}sentTo=people.map(u=>u.name).join(', ');}
    if(keep)await api('/api/element-files/plan-note',{code,plan:level,x:p.x,y:-p.y,element:r?.mark||'',body:text,messageId});
    card.innerHTML=`<b>Sent</b><span>to ${escape(sentTo)}${keep?' · kept on the plan':''}</span>`;setTimeout(()=>{card.hidden=true;},2500);if(keep)await loadNotes();}
   catch(e){err.textContent=e.message;go.disabled=false;}};}
 function setCommenting(on){commenting=on;svg.classList.toggle('commenting',on);const b=$('.plan-comment');b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));}
 function showCard(i,at){const r=rows()[match.byElement[i]];
  card.innerHTML=r?`<b>${escape(r.mark)}</b><span>${escape((r.controlNos||[]).join(', '))}</span><span class="stage-chip stage-${escape(tint(r)==='usa'&&r.pdf?.status==='usachecked'?'usacheck':tint(r))}">${escape(status(r))}</span><button type="button" class="tool-button" data-plan-open>Show in Mark list</button>`
   :`<b>Not in the list</b><span class="muted">No mark or control number of the list was found next to this element.</span>`;
  card.hidden=false;const s=mount.querySelector('.plan-stage').getBoundingClientRect();card.style.left=Math.min(at.x-s.left+12,s.width-card.offsetWidth-8)+'px';card.style.top=Math.min(at.y-s.top+12,s.height-card.offsetHeight-8)+'px';
  const b=card.querySelector('[data-plan-open]');if(b)b.onclick=()=>onOpen(r);}
 const point=e=>{const m=svg.getScreenCTM();if(!m)return {x:0,y:0};const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());return {x:p.x,y:p.y};};
 svg.addEventListener('wheel',e=>{if(!view)return;e.preventDefault();// One wheel step: 10% (Shift: 1%) of the zoom shown.
  const pct=fitW/view.w*100,step=e.shiftKey?0.01:0.1;zoomTo(pct*(e.deltaY<0||(!e.deltaY&&e.deltaX<0)?1+step:1/(1+step)),point(e));},{passive:false});
 mount.querySelectorAll('[data-zoom]').forEach(b=>b.onclick=()=>{if(view)zoomTo(fitW/view.w*100*(b.dataset.zoom==='1'?1.25:0.8));});
 {const z=$('.plan-zoom-value');z.onchange=()=>{const n=parseFloat(z.value);z.blur();if(n>0)zoomTo(n);else if(view)setView(view);};z.onkeydown=e=>{if(e.key==='Enter')z.onchange();};}
 $('.plan-sectorlines').onchange=e=>svg.classList.toggle('no-sectors',!e.target.checked);
 svg.addEventListener('pointerdown',e=>{if(!view||e.button!==0)return;drag={x:e.clientX,y:e.clientY,v:{...view},moved:false,m:svg.getScreenCTM(),target:e.target};svg.setPointerCapture(e.pointerId);});
 svg.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;if(!drag.moved)return;
  setView({...drag.v,x:drag.v.x-dx/drag.m.a,y:drag.v.y-dy/drag.m.d});svg.classList.add('dragging');});
 svg.addEventListener('pointerup',e=>{const d=drag;drag=null;svg.classList.remove('dragging');if(!d||d.moved)return;
  // The element under the press (pointer capture makes the svg the target of the release).
  const g=d.target.closest?.('.plan-el');
  if(commenting){setCommenting(false);compose(e,point(e),g?Number(g.dataset.el):null);return;}
  if(g)showCard(Number(g.dataset.el),e);else card.hidden=true;});
 $('.plan-comment').onclick=()=>{setCommenting(!commenting);card.hidden=true;};
 $('.plan-pinshow').onchange=e=>{pinsBox.hidden=!e.target.checked;};
 new ResizeObserver(()=>placePins()).observe(svg);
 levelSelect.onchange=()=>{level=levelSelect.value;loadPlan();};
 $('.plan-fit').onclick=fit;
 $('.plan-ctl').onchange=e=>{showCtl=e.target.checked;svg.classList.toggle('no-ctl',!showCtl);};
 $('.plan-other').onchange=e=>{showOther=e.target.checked;svg.classList.toggle('no-other',!showOther);};
 // Find: ring the hits and show them all.
 $('.plan-find').oninput=e=>{query=e.target.value;paint();if(!plan||!query.trim())return;
  const hits=[...svg.querySelectorAll('.plan-el.hit')].map(g=>plan.elements[g.dataset.el].b);if(!hits.length)return;
  const x0=Math.min(...hits.map(b=>b[0])),y0=Math.min(...hits.map(b=>b[1])),x1=Math.max(...hits.map(b=>b[2])),y1=Math.max(...hits.map(b=>b[3])),m=Math.max(x1-x0,y1-y0,(plan.bounds[2]-plan.bounds[0])/30);
  setView({x:(x0+x1)/2-m,y:-(y0+y1)/2-m*0.6,w:2*m,h:1.2*m});};
 loadList();
 return {refresh(){if(plan){match=matchPlan(plan,rows());paint();}},reload(){loadList(true);},destroy(){turn++;mount.innerHTML='';}};
}
