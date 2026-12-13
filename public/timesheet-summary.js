// Project overview › Timesheet: every project of the overview as a tab; the chosen one shows its summary sheet — each
// mark of the Production Excel with its PDF status, who drew it, who checked it and the hours of each work from
// everyone's timesheet (GET /api/timesheet/summary, administrator), Erection and Coordination as lines of their own.
import {formatHours,categoryName} from './timesheet.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const SUMMARY_WORKS=['DRAWING','MODELLING','ANNOTATION','CHECK','UPDATE','REVISION','REVIT SUPPORT','CREATE/ SETTINGS REVIT FILES','COORDINATION'];
const WORK_HEAD={MODELLING:'Modelling',ANNOTATION:'Annotation','DETAILS ANNOTATION':'Details annot.','REVIT SUPPORT':'Revit support',DRAWING:'Drawing',CHECK:'Check',UPDATE:'Update',REVISION:'Revision','CREATE/ SETTINGS REVIT FILES':'Create / settings',COORDINATION:'Coordination'};
const statusClass=s=>/usa|submitted|ready/i.test(s)?'ok':/check/i.test(s)?'chk':/rev/i.test(s)?'rev':s&&!/no pdf/i.test(s)?'drawn':'none';
const short=n=>categoryName(n);

// The sheet of one project: figures on top; Erection, then Production, each with its hours; each category one line
// (marks, progress of drawn and checked, hours of each work); a click opens its marks, every one of them.
// open: the categories shown open (a Set of names); all: every category open.
export function summaryHtml(d,{open=new Set(),all=false}={}){
 const used=SUMMARY_WORKS.filter(w=>d.categories.some(c=>c.marks.some(m=>m.hours[w])||c.lines.some(l=>l.work===w&&l.minutes)));
 const works=used.length?used:['DRAWING','CHECK'],cols=5+works.length,t=d.totals,h=m=>m?formatHours(m):'',pc=(n,of)=>of?Math.round(n/of*100):0;
 const src=Object.entries(d.sources||{}).sort((a,b)=>b[1]-a[1]);
 let o=`<div class="tsum-cards">`
  +`<div><small>Marks</small><b>${t.marks}</b><span>in the Production Excel</span></div>`
  +`<div><small>Drawn</small><b>${t.drawn}</b><span class="tsum-kbar"><i class="d" data-w="${pc(t.drawn,t.marks)}"></i></span><span>${pc(t.drawn,t.marks)}% of the marks</span></div>`
  +`<div><small>Checked</small><b>${t.checked}</b><span class="tsum-kbar"><i class="c" data-w="${pc(t.checked,t.marks)}"></i></span><span>${pc(t.checked,t.marks)}% of the marks</span></div>`
  +`<div><small>Hours</small><b>${formatHours(t.hours)||'0'}</b><span>from everyone's timesheet</span></div>`
  +`<div><small>Updates · revisions</small><b>${t.updates} · ${t.revisions}</b><span>${src.length?src.map(([k,v])=>`${esc(k)} ${v}`).join(' · '):'nothing came through yet'}</span></div></div>`;
 o+=`<div class="tsum-box"><table class="tsum"><colgroup><col class="c-name"><col class="c-prog"><col class="c-who"><col class="c-who">${works.map(()=>'<col class="c-h">').join('')}<col class="c-h"></colgroup>`
  +`<thead><tr><th>Category / mark</th><th>Progress</th><th>Drew</th><th>Checked</th>${works.map(w=>`<th class="num">${esc(WORK_HEAD[w])}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>`;
 let stage='';
 for(const c of d.categories){
  if(c.stage!==stage){stage=c.stage;const hs=d.categories.filter(x=>x.stage===stage).reduce((a,x)=>a+x.hours,0);
   o+=`<tr class="tsum-stage ${stage==='ERECTION'?'er':'pr'}"><td colspan="${cols-1}">${stage==='ERECTION'?'Erection':'Production'}</td><td class="num">${h(hs)}</td></tr>`;}
  const st=stage==='ERECTION'?'er':'pr',isOpen=all||open.has(c.name),sum=w=>c.marks.reduce((a,m)=>a+(m.hours[w]||0),0)+c.lines.filter(l=>l.work===w).reduce((a,l)=>a+l.minutes,0);
  const prog=c.count?`<span class="tsum-bar"><i class="d" data-w="${pc(c.drawn,c.count)}"></i><i class="c" data-w="${pc(c.checked,c.count)}"></i></span><span class="tsum-meta">${c.drawn} drawn · ${c.checked} checked</span>`:'';
  o+=`<tr class="tsum-cat ${st}${c.count?'':' nomarks'}"${c.count?` data-tsum-cat="${esc(c.name)}"`:''}><td><span class="ts-caret">${c.count?(isOpen?'▾':'▸'):''}</span><b>${esc(short(c.name))}</b>${c.count?`<span class="tsum-count">${c.count}</span>`:''}</td>`
   +`<td colspan="3">${prog}</td>`+works.map(w=>`<td class="num">${h(sum(w))}</td>`).join('')+`<td class="num b">${h(c.hours)}</td></tr>`;
  for(const l of c.lines)o+=`<tr class="tsum-row tsum-markrow ${st}" data-tsum-mark="" data-tsum-mcat="${esc(c.name)}" data-tsum-mwork="${esc(l.work)}" title="Click: when and who logged the hours"><td colspan="4"><span class="tsum-line">${esc(WORK_HEAD[l.work]||l.work)}</span><span class="tsum-who in">${(l.who||[]).map(x=>`<span class="tsum-pp">${esc(x.person)} ${h(x.minutes)}</span>`).join('')}</span></td>${works.map(w=>`<td class="num">${w===l.work?h(l.minutes):''}</td>`).join('')}<td class="num">${h(l.minutes)}</td></tr>`;
  if(!isOpen)continue;
  for(const m of c.marks)
   o+=`<tr class="tsum-row tsum-markrow ${st}" data-tsum-mark="${esc(m.mark)}" data-tsum-mcat="${esc(c.name)}" title="Click: when and who logged the hours"><td class="tsum-mark"><span class="ts-caret">${m.total?'▸':''}</span>${esc(m.mark)}${(m.who||[]).length?`<span class="tsum-who">${m.who.map(x=>`<span class="tsum-pp">${esc(x.person)} <i>${esc(WORK_HEAD[x.work]||x.work)}</i> ${h(x.minutes)}</span>`).join('')}</span>`:''}</td><td>${m.status?`<span class="tsum-st ${statusClass(m.status)}">${esc(m.status)}</span>`:'<span class="tsum-none">—</span>'}</td>`
    +`<td>${m.drew?esc(m.drew):m.inWork?`<span class="tsum-inwork">${esc(m.inWork)} · in work</span>`:''}</td><td>${m.checked?esc(m.checked):''}</td>`
    +works.map(w=>`<td class="num">${h(m.hours[w])}${m.sources[w]?.length?`<small>${esc(m.sources[w].join(', '))}</small>`:''}</td>`).join('')+`<td class="num b">${h(m.total)}</td></tr>`;}
 o+='</tbody></table></div>';
 return o+'<p class="tsum-src muted">Click a category to open its marks. Drew: who saved the PDF (else the most Drawing hours); Checked: the initials in the PDF name (else the most Check hours).</p>';
}

// The history under a mark: the hours of each day (who, which work, where the change came from) and when they were typed.
export function historyHtml(x,work=''){const days=work?x.days.filter(d=>d.work===work):x.days,time=at=>{const d=new Date(at),z=n=>String(n).padStart(2,'0');return isNaN(d)?String(at):`${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;};
 if(!days.length)return '<span class="muted">No hours logged on this yet.</span>';
 const changes=work?x.changes.filter(c=>c.text.includes(' '+work)):x.changes;
 return `<div class="tsum-histbox"><div><b>Hours by day</b><table class="tsum-htab"><tbody>${days.map(d=>`<tr><td>${esc(d.day)}</td><td title="${esc(d.name)}"><b>${esc(d.person)}</b></td><td>${esc(WORK_HEAD[d.work]||d.work)}${d.auto?' <span class="tsum-auto">auto</span>':''}${d.source?` <small>${esc(d.source)}${d.reason?' · '+esc(d.reason):''}</small>`:''}</td><td class="num">${formatHours(d.minutes)}</td></tr>`).join('')}</tbody></table></div>`
  +`<div><b>Typed</b>${changes.length?`<ul class="tsum-log">${changes.slice(0,30).map(c=>`<li><time>${esc(time(c.at))}</time> ${esc(c.text.replace(/ timesheet (\d{4}-\d\d-\d\d) · /,' · $1 · ').replace(' to the timesheet of week ',' to week ').replace(`${x.code} ${x.category} `,''))}</li>`).join('')}</ul>`:'<p class="muted">No changes recorded.</p>'}</div></div>`;}

// The view with project tabs (the overview's projects after its filters), the last one chosen kept in memory.
export function createTimesheetSummary({api,container,toast=()=>{}}){
 let current=null,all=false,cache=new Map();const open=new Set();
 async function show(projects){const el=container();if(!el)return;const list=projects||[];
  if(!list.some(p=>String(p.code)===current))current=list[0]?String(list[0].code):null;
  el.innerHTML=`<div class="prod-tabs" role="tablist" aria-label="Projects">${list.map(p=>`<button type="button" role="tab" class="prod-tab${String(p.code)===current?' selected':''}" aria-selected="${String(p.code)===current}" data-tsum-tab="${esc(p.code)}"><b>${esc(p.code)}</b> ${esc(p.name||'')}</button>`).join('')}</div>`
   +`<div class="tsum-wrap"><div class="tsum-tools"><button type="button" class="button${all?' selected':''}" data-tsum-all>${all?'Fold all':'Open all'}</button></div><div data-tsum-body><p class="muted">Loading…</p></div></div>`;
  el.querySelectorAll('[data-tsum-tab]').forEach(b=>b.onclick=()=>{current=b.dataset.tsumTab;open.clear();all=false;show(list);});
  el.querySelector('[data-tsum-all]').onclick=()=>{all=!all;if(!all)open.clear();show(list);};
  const body=el.querySelector('[data-tsum-body]');if(!current){body.innerHTML='<p class="muted">No project in this list.</p>';return;}
  try{const code=current;let d=cache.get(code);if(!d||Date.now()-d.at>30000){d={at:Date.now(),data:await api('/api/timesheet/summary?code='+encodeURIComponent(code))};cache.set(code,d);}
   if(code!==current)return;body.innerHTML=summaryHtml(d.data,{open,all});
   body.querySelectorAll('.tsum-bar i,.tsum-kbar i').forEach(i=>i.style.width=i.dataset.w+'%');
   body.querySelectorAll('[data-tsum-mark]').forEach(tr=>tr.onclick=async()=>{const next=tr.nextElementSibling;
    if(next?.classList.contains('tsum-hist')){next.remove();tr.classList.remove('open');return;}
    const cols=tr.children.length+(Number(tr.children[0].colSpan||1)-1),row=document.createElement('tr');row.className='tsum-hist';row.innerHTML=`<td colspan="${cols}"><span class="muted">Loading…</span></td>`;tr.after(row);tr.classList.add('open');
    try{const x=await api(`/api/timesheet/history?code=${encodeURIComponent(code)}&category=${encodeURIComponent(tr.dataset.tsumMcat)}&mark=${encodeURIComponent(tr.dataset.tsumMark)}`);row.firstElementChild.innerHTML=historyHtml(x,tr.dataset.tsumMwork);}
    catch(e){row.firstElementChild.innerHTML=`<span class="muted">${esc(e.message)}</span>`;}});
   body.querySelectorAll('[data-tsum-cat]').forEach(tr=>tr.onclick=()=>{const k=tr.dataset.tsumCat;if(all){all=false;d.data.categories.forEach(c=>open.add(c.name));}open.has(k)?open.delete(k):open.add(k);show(list);});}
  catch(e){body.innerHTML=`<p class="muted">${esc(e.message)}</p>`;}}
 return {show};
}
