// The path of one mark, bottom to top: Drawn → Checked → Updated → In USA → Redmarks USA → Updated → Job use → Revision,
// each step with who, when, the file and the hours of the timesheet spent on it. Shared by the server (GET
// /api/element-files/mark-history) and the browser (the card opened from the element list).
//
// Sources:
// · locations: the mark's PDFs now ({status, path, modified, checker}) — a step for each stage folder it is in, dated by
//   the file (In USA, USA redmarks and Job use have no events: Activity watches Drawn and UKR only);
// · events: Activity's drawing events ({kind new|updated|checked, at, path, checker, status}) since it started watching;
// · hours: the timesheet rows of the mark ({person, work, week, minutes[7], source, reason}) — Drawing hours go to Drawn,
//   Check to Checked, each day of Update or Revision to the nearest Updated / Revision step (a step of their own when
//   there is none within 3 days);
// · drawnBy / modeller: who saved the drawn PDF (Windows owner) and who was assigned.
export const STEP_LABEL={drawn:'Drawn',checked:'Checked',updated:'Updated',inusa:'In USA',redmarks:'Redmarks USA',jobuse:'Job use',revision:'Revision',ready:'Ready'};
const DAY=86400000;
const dayOf=t=>String(t||'').slice(0,10);
const addDays=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const gap=(a,b)=>Math.abs(Date.parse(dayOf(a)+'T00:00:00Z')-Date.parse(dayOf(b)+'T00:00:00Z'))/DAY;
const short=p=>String(p||'').split('/').slice(-2).join('/');

export function markHistory({mark='',locations=[],events=[],hours=[],drawnBy='',modeller='',code=person=>person}={}){
 const steps=[],add=s=>{steps.push({hours:0,people:{},source:'',reason:'',who:'',file:'',...s});return steps[steps.length-1];};
 const byStatus=new Map();for(const l of locations||[]){if(!l?.status)continue;if(!byStatus.has(l.status))byStatus.set(l.status,[]);byStatus.get(l.status).push(l);}
 const first=list=>[...list].sort((a,b)=>String(a.modified||'').localeCompare(String(b.modified||'')))[0];
 const ev=[...(events||[])].sort((a,b)=>String(a.at).localeCompare(String(b.at)));
 // Drawn: the first "new" event, else the drawn PDF's date.
 const made=ev.find(e=>e.kind==='new'),drawnPdf=first(byStatus.get('drawn')||[]);
 if(made||drawnPdf)add({kind:'drawn',at:made?.at||drawnPdf?.modified||'',who:drawnBy||modeller||'',file:short(made?.path||drawnPdf?.path)});
 // Checked: each check event, else the UKR Redmarks PDF.
 const checks=ev.filter(e=>e.kind==='checked');
 for(const e of checks)add({kind:'checked',at:e.at,who:e.checker||'',file:short(e.path)});
 if(!checks.length){const u=first(byStatus.get('ukr')||[]);if(u)add({kind:'checked',at:u.modified||'',who:u.checker||'',file:short(u.path)});}
 // Updated: replaced PDFs.
 // (copies replaced the same day — Drawn and FOR ERECTION — are one update)
 for(const e of ev.filter(e=>e.kind==='updated'))if(!steps.some(s=>s.kind==='updated'&&dayOf(s.at)===dayOf(e.at)))add({kind:'updated',at:e.at,who:'',file:short(e.path)});
 // The stages on the USA side, dated by their files.
 for(const st of ['ready','inusa','redmarks','jobuse']){const l=first(byStatus.get(st)||[]);if(l)add({kind:st,at:l.modified||'',who:l.checker||'',file:short(l.path)});}
 // Hours of the timesheet, by day.
 const days=[];for(const r of hours||[])(r.minutes||[]).forEach((m,i)=>{if(m)days.push({day:addDays(r.week,i),person:code(r.person),work:r.work,minutes:Number(m),source:r.source||'',reason:r.reason||''});});
 days.sort((a,b)=>a.day.localeCompare(b.day));
 const put=(s,d)=>{s.hours+=d.minutes;s.people[d.person]=(s.people[d.person]||0)+d.minutes;if(d.source&&!s.source){s.source=d.source;s.reason=d.reason;}};
 const nearest=(kind,day,within=Infinity)=>steps.filter(s=>s.kind===kind&&s.at).map(s=>[s,gap(s.at,day)]).filter(x=>x[1]<=within).sort((a,b)=>a[1]-b[1])[0]?.[0];
 let other=0;
 for(const d of days){
  if(d.work==='DRAWING'){const s=steps.find(x=>x.kind==='drawn')||add({kind:'drawn',at:d.day});put(s,d);}
  else if(d.work==='CHECK'){const s=nearest('checked',d.day)||add({kind:'checked',at:d.day});put(s,d);}
  else if(d.work==='UPDATE'||d.work==='REVISION'){const kind=d.work==='UPDATE'?'updated':'revision';const s=nearest(kind,d.day,3)||add({kind,at:d.day});put(s,d);}
  else other+=d.minutes;}
 // Who: the people with hours when no file says it.
 for(const s of steps){const p=Object.entries(s.people).sort((a,b)=>b[1]-a[1]).map(x=>x[0]);if(!s.who&&p.length)s.who=p.join(', ');if(s.kind==='drawn'&&!s.who)s.who=modeller||'';}
 // Drawn is always the first step (its date may come only from the hours); the rest by date.
 steps.sort((a,b)=>(a.kind!=='drawn')-(b.kind!=='drawn')||String(a.at).localeCompare(String(b.at))||order(a.kind)-order(b.kind));
 for(const s of steps){s.label=STEP_LABEL[s.kind]||s.kind;s.day=dayOf(s.at);}
 const total=days.reduce((a,d)=>a+d.minutes,0),drawn=steps.find(s=>s.kind==='drawn'),job=steps.find(s=>s.kind==='jobuse');
 return {mark,steps,status:steps.length?steps[steps.length-1].label:'No PDF',totals:{minutes:total,other,updates:steps.filter(s=>s.kind==='updated').length,revisions:steps.filter(s=>s.kind==='revision').length,
  days:drawn?.day&&job?.day?Math.round(gap(drawn.day,job.day)):null}};
}
const ORDER=['drawn','checked','updated','ready','inusa','redmarks','jobuse','revision'];
const order=k=>{const i=ORDER.indexOf(k);return i<0?99:i;};

// The card of a mark (element list): the steps newest on top, each with who, the date, the file and its hours.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hm=m=>m?`${Math.floor(m/60)}:${String(Math.round(m%60)).padStart(2,'0')}`:'';
const date=d=>d?`${d.slice(8,10)}.${d.slice(5,7)}.${d.slice(2,4)}`:'';
const WORK={drawn:'Drawing',checked:'Check',updated:'Update',revision:'Revision'};
// side: the columns beside the steps (Audit, Messages and notes), already HTML.
export function markCardHtml(h,side=[]){
 const {head,steps}=pathHtml(h);
 return head+(side.length?`<div class="mh-cols"><section><h4>Status</h4>${steps}</section>${side.map(s=>`<section>${s}</section>`).join('')}</div>`:steps);
}
function pathHtml(h){
 const t=h.totals||{},steps=[...(h.steps||[])].reverse();
 let o=`<div class="mh-head"><div><b class="mh-mark">${esc(h.mark)}</b><small>${esc(h.code||'')}${h.category?' · '+esc(h.category):''}${h.controlNos?.length?` · ${h.controlNos.length} control no.`:''}${h.modeller?' · Modeller '+esc(h.modeller):''}</small></div><span class="mh-status mh-${esc(steps[0]?.kind||'none')}">${esc(h.status||'')}</span><button type="button" class="mh-x" data-mh-close aria-label="Close">×</button></div>`;
 o+=`<div class="mh-figs">${h.hoursShown?`<span><b>${hm(t.minutes)||'0'}</b>hours</span>`:''}<span><b>${t.updates||0}</b>updates</span><span><b>${t.revisions||0}</b>revisions</span>${t.days!=null?`<span><b>${t.days}</b>days to Job use</span>`:''}</div>`;
 const head=o;if(!steps.length)return {head,steps:'<p class="mh-empty">No PDF of this mark yet and no hours on it.</p>'};
 o='<ol class="mh-steps">';
 for(const s of steps){const ppl=Object.entries(s.people||{}).sort((a,b)=>b[1]-a[1]);
  o+=`<li class="mh-step mh-${esc(s.kind)}"><span class="mh-dot" aria-hidden="true"></span><div class="mh-body"><b>${esc(s.label)}</b>${s.source?` <span class="mh-src" title="${esc(s.reason)}">${esc(s.source)}${s.reason?' · '+esc(s.reason):''}</span>`:''}`
   +`<small>${[s.who,date(s.day),s.file].filter(Boolean).map(esc).join(' · ')}</small></div>`
   +`<div class="mh-hours">${h.hoursShown&&s.hours?`${hm(s.hours)}<small>${esc(WORK[s.kind]||'')}${ppl.length>1?' · '+ppl.map(([p,m])=>esc(p)+' '+hm(m)).join(', '):''}</small>`:'<span class="muted">—</span>'}</div></li>`;}
 o+='</ol>';
 o+=`<p class="mh-note">Dates from the PDF folders and Activity (watching since 11 Dec 2026)${h.hoursShown?'; hours from the timesheet':''}${h.hoursShown&&t.other?` (+${hm(t.other)} other work)`:''}.</p>`;
 return {head,steps:o};
}
