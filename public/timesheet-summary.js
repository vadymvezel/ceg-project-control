// Project overview › Timesheet: every project of the overview as a tab; the chosen one shows its summary sheet — each
// mark of the Production Excel with its PDF status, who drew it, who checked it and the hours of each work from
// everyone's timesheet (GET /api/timesheet/summary, administrator), Erection and Coordination as lines of their own.
import {formatHours} from './timesheet.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const SUMMARY_WORKS=['DRAWING','CHECK','UPDATE','REVISION','CREATE/ SETTINGS REVIT FILES','COORDINATION'];
const WORK_HEAD={DRAWING:'Drawing',CHECK:'Check',UPDATE:'Update',REVISION:'Revision','CREATE/ SETTINGS REVIT FILES':'Create / settings',COORDINATION:'Coordination'};
const statusClass=s=>/usa|submitted|ready/i.test(s)?'ok':/check/i.test(s)?'chk':/rev/i.test(s)?'rev':s&&!/no pdf/i.test(s)?'drawn':'none';
const short=n=>n.replace(/^(PRODUCTION|ERECTION)-/,'');

// The sheet of one project: Erection, then Production; each category one line (marks, a bar of drawn and checked,
// hours of each work); a click opens its marks, every one of them, with or without a PDF or hours.
// open: the categories shown open (a Set of names); all: every category open.
export function summaryHtml(d,{open=new Set(),all=false}={}){
 const used=SUMMARY_WORKS.filter(w=>d.categories.some(c=>c.marks.some(m=>m.hours[w])||c.lines.some(l=>l.work===w&&l.minutes)));
 const works=used.length?used:['DRAWING','CHECK'],cols=5+works.length,t=d.totals,h=m=>m?formatHours(m):'';
 let o=`<div class="tsum-cards"><div><small>Marks</small><b>${t.marks}</b></div><div><small>Drawn / checked</small><b>${t.drawn} / ${t.checked}</b></div><div><small>Hours</small><b>${formatHours(t.hours)||'0'}</b></div><div><small>Updates · revisions</small><b>${t.updates} · ${t.revisions}</b></div></div>`;
 o+=`<table class="tsum"><colgroup><col class="c-mark"><col class="c-st"><col class="c-who"><col class="c-who">${works.map(()=>'<col class="c-h">').join('')}<col class="c-h"></colgroup>`
  +`<thead><tr><th>Category / mark</th><th>Status</th><th>Drew</th><th>Checked</th>${works.map(w=>`<th class="num">${esc(WORK_HEAD[w])}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>`;
 let stage='';
 for(const c of d.categories){
  if(c.stage!==stage){stage=c.stage;o+=`<tr class="tsum-stage ${stage==='ERECTION'?'er':'pr'}"><td colspan="${cols}">${stage==='ERECTION'?'Erection':'Production'}</td></tr>`;}
  const st=stage==='ERECTION'?'er':'pr',isOpen=all||open.has(c.name),sum=w=>c.marks.reduce((a,m)=>a+(m.hours[w]||0),0)+c.lines.filter(l=>l.work===w).reduce((a,l)=>a+l.minutes,0);
  const pct=n=>c.count?Math.round(n/c.count*100):0,bar=c.count?`<span class="tsum-bar" title="${c.drawn} drawn, ${c.checked} checked of ${c.count}"><i class="d" data-w="${pct(c.drawn)}"></i><i class="c" data-w="${pct(c.checked)}"></i></span>`:'';
  o+=`<tr class="tsum-cat ${st}" data-tsum-cat="${esc(c.name)}"><td><span class="ts-caret">${c.count?(isOpen?'▾':'▸'):''}</span>${esc(short(c.name))}</td>`
   +`<td colspan="3">${c.count?`${bar}<span class="tsum-meta">${c.count} marks · ${c.drawn} drawn · ${c.checked} checked</span>`:'<span class="tsum-meta">no marks</span>'}</td>`
   +works.map(w=>`<td class="num">${h(sum(w))}</td>`).join('')+`<td class="num b">${h(c.hours)}</td></tr>`;
  for(const l of c.lines)o+=`<tr class="tsum-row ${st}"><td colspan="4"><span class="tsum-line">${esc(WORK_HEAD[l.work]||l.work)}</span> <small>${esc(l.people.join(', '))}</small></td>${works.map(w=>`<td class="num">${w===l.work?h(l.minutes):''}</td>`).join('')}<td class="num b">${h(l.minutes)}</td></tr>`;
  if(!isOpen)continue;
  for(const m of c.marks)
   o+=`<tr class="tsum-row ${st}"><td class="tsum-mark">${esc(m.mark)}</td><td>${m.status?`<span class="tsum-st ${statusClass(m.status)}">${esc(m.status)}</span>`:'<span class="muted">—</span>'}</td>`
    +`<td>${m.drew?esc(m.drew):m.inWork?`<span class="tsum-inwork">${esc(m.inWork)} · in work</span>`:''}</td><td>${m.checked?esc(m.checked):''}</td>`
    +works.map(w=>`<td class="num">${h(m.hours[w])}${m.sources[w]?.length?` <small>${esc(m.sources[w].join(', '))}</small>`:''}</td>`).join('')+`<td class="num b">${h(m.total)}</td></tr>`;}
 o+='</tbody></table>';
 const src=Object.entries(d.sources||{}).sort((a,b)=>b[1]-a[1]);
 if(src.length)o+=`<p class="tsum-src">Updates and revisions came through: ${src.map(([k,v])=>`<span>${esc(k)} ${v}</span>`).join('')}</p>`;
 return o+'<p class="tsum-src muted">Click a category to open its marks. Drew: who saved the PDF (else the most Drawing hours); Checked: the initials in the PDF name (else the most Check hours).</p>';
}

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
   body.querySelectorAll('.tsum-bar i').forEach(i=>i.style.width=i.dataset.w+'%');
   body.querySelectorAll('[data-tsum-cat]').forEach(tr=>tr.onclick=()=>{const k=tr.dataset.tsumCat;if(all){all=false;d.data.categories.forEach(c=>open.add(c.name));}open.has(k)?open.delete(k):open.add(k);show(list);});}
  catch(e){body.innerHTML=`<p class="muted">${esc(e.message)}</p>`;}}
 return {show};
}
