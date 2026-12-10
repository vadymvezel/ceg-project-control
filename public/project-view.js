// Project information window, layout B+: dark header with tabs (Overview, Erection, Production, People, Chat, Tasks,
// Issues). Only the information view; editing (Edit) keeps the form in app.js. Geometry (bar widths, chart lines) is set
// from code or as SVG attributes: the Content Security Policy forbids inline styles.
import {statusTone,healthLabel,clientName,productionMinutes,customPhases,phaseStatus,phaseDate,excelCategories,shownPackageStatus,projectHold} from './project-data.js';
import {mountPeopleChart,splitContributors} from './project-charts.js';
import {attachMentions,mentionPeople,handlesToNames} from './mention.js';
import {contributorTable,loadElementFiles} from './project-detail.js';
import {categoryStatuses,categoryStatusLabel,shownCategoryStatus,categoryCounts,sortCategoryRows,plannedDays,hoursTimeline,dayNum} from './project-info-data.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dmy=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(s||''));return m?`${m[3]} ${months[m[2]-1]} ${m[1]}`:'—';};
// A planned date as a pill: red when it has passed and the step is not finished, amber within two weeks.
export const dateBadge=(iso,status,what,today=new Date())=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso||''));if(!m)return '<span class="pv-date is-none">No date</span>';
 const days=Math.round((Date.UTC(+m[1],m[2]-1,+m[3])-Date.UTC(today.getFullYear(),today.getMonth(),today.getDate()))/86400000),done=/approv|ifc|complete|done|submitted|issued/i.test(String(status||''));
 const cls=done?'is-done':days<0?'is-late':days<=14?'is-soon':'',when=done?'':days<0?` · ${-days} d late`:days===0?' · today':days<=14?` · in ${days} d`:'';
 return `<span class="pv-date ${cls}" title="${what}: ${dmy(iso)}"><span aria-hidden="true">📅</span> ${dmy(iso)}${when}</span>`;};
const dm=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(s||''));return m?`${Number(m[3])} ${months[m[2]-1]}`:'';};
const stamp=iso=>{if(!iso)return '';const d=new Date(iso);return d.toLocaleString('en-GB',{timeZone:'Europe/Kyiv',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false});};
const hours=min=>min==null?'—':Math.round(min/60).toLocaleString('en-GB').replace(/,/g,' ');
const hm=x=>x==null?'—':`${Math.floor(x/60).toLocaleString('en-GB')}:${String(x%60).padStart(2,'0')}`;
const chip=(s,unknown='—')=>`<span class="status-chip tone-${statusTone(s)}">${!s||s==='Unknown'?unknown:esc(healthLabel(s))}</span>`;
const stages=['Foundation','Horizontal','Vertical','Stairs'];
// The Production table's sort column, kept between projects and visits. By default the categories are sorted by status
// (Not started → … → Job use, then Hold).
const CAT_SORT_DEFAULT={by:'status',dir:1};
let catSort={...CAT_SORT_DEFAULT};try{const v=JSON.parse(globalThis.localStorage?.getItem('pvCatSort')||'null');if(v?.by)catSort={by:String(v.by),dir:v.dir<0?-1:1};}catch{}
const tabs=[['overview','Overview'],['erection','Erection'],['production','Production'],['people','People'],['chat','Chat'],['tasks','Tasks'],['issues','Issues']];

export function createProjectView({api,toast,canEdit,openElements,openMembers,mountMessages,onEdit,readUpload,formatDate}){
 const $=s=>document.querySelector(s),dialog=$('#detail');
 let token=0;
 async function open(p){
  const run=++token,code=p.code,m=p.manual,a=p.auto,live=()=>run===token&&dialog.open&&dialog.dataset.view==='info';
  const edit=canEdit();
  // Header: team, client, dates, health; Production files and Edit on the right; the tabs under it.
  $('#detailHeadMeta').hidden=false;$('#detailActions').hidden=false;$('#detailTabs').hidden=false;
  $('#detailHeadMeta').innerHTML=`${a.team?`<span>${esc(a.team)}</span>`:''}<span>${esc(clientName(p)||'No client')}</span><span>${dmy(m.startOverride||a.start)} → ${dmy(m.expectedFinish)}</span>${chip(m.risk,'Unknown')}<span class="pv-updated">Updated ${esc(formatDate(a.lastSynced))}</span>`;
  $('#detailActions').innerHTML=`<button type="button" class="pv-head-button" data-pv-files>Production files ↗</button>${edit?'<button type="button" class="pv-head-button primary" data-pv-edit>Edit</button>':''}`;
  $('#detailTabs').innerHTML=tabs.map(([k,l])=>`<button type="button" role="tab" data-pv-tab="${k}" aria-selected="${k==='overview'}">${l}${['chat','tasks','issues'].includes(k)?` <span class="pv-count" data-pv-count="${k}">·</span>`:''}</button>`).join('');
  const body=$('#detailBody');
  body.innerHTML=`
   <div class="pv-metrics" data-in="overview">
    <article><label>Erection</label><strong>${hm(a.hours?.erection)}<small> h</small></strong><span>${member(p,'erection')} people</span></article>
    <article><label>Production</label><strong>${hm(productionMinutes(a.hours))}<small> h</small></strong><span>${member(p,'production')} people</span></article>
    <article><label>Tickets</label><strong>${ticket(p,'total')}</strong><span>Unique elements</span></article>
    <article class="pv-fill pv-fill-drawn" data-fill="${fillOf(p,'drawn')}"><label>Drawn<span class="pv-pct">${fillOf(p,'drawn')==null?'':fillOf(p,'drawn')+'%'}</span></label><strong>${ticket(p,'drawn')}</strong><span>Completed (remaining)</span></article>
    <article class="pv-fill pv-fill-checked" data-fill="${fillOf(p,'checked')}"><label>Checked<span class="pv-pct">${fillOf(p,'checked')==null?'':fillOf(p,'checked')+'%'}</span></label><strong>${ticket(p,'checked')}</strong><span>Completed (remaining)</span></article>
    <article class="pv-fill pv-fill-jobUse" data-fill="${fillOf(p,'jobUse')}"><label>Submitted<span class="pv-pct">${fillOf(p,'jobUse')==null?'':fillOf(p,'jobUse')+'%'}</span></label><strong>${ticket(p,'jobUse')}</strong><span>Completed (remaining)</span></article>
   </div>
   <div class="pv-two" data-in="overview erection production">
    <section class="pv-card" id="pvErection" data-in="overview erection"></section>
    <div class="pv-stack" data-in="overview production"><section class="pv-card" id="pvMasters"></section>
     <section class="pv-card pv-notes" data-in="overview"><div class="pv-card-head"><h3>Notes &amp; next steps</h3><span id="messageCount" class="pv-muted"></span></div>
      <div id="messageStream" class="pv-note-stream" role="log" aria-live="polite"><div class="chat-empty">Loading notes…</div></div>
      <div class="pv-compose"><textarea id="messageDraft" rows="2" maxlength="10000" aria-label="New note" placeholder="Write a note…"></textarea><button type="button" id="sendMessage" class="primary" disabled>Send ↑</button></div></section></div>
   </div>
   <section class="pv-card" id="pvProduction" data-in="overview production"><div class="pv-card-head"><h3>Production</h3><button type="button" class="button" data-elements-open>Open element register ↗</button></div><div id="pvCategories"><p class="detail-empty">Loading categories…</p></div></section>
   <section class="pv-card" id="pvTimeline" data-in="overview erection production"><div class="pv-card-head"><div><span class="pv-kicker">Timeline</span><h3>Hours: plan vs actual</h3></div><div class="pv-sums" id="pvSums"></div></div><div id="pvTimelineChart"><p class="detail-empty">Loading hours…</p></div></section>
   <section class="pv-card" data-in="overview people"><div class="pv-card-head"><h3>Who worked, and on which days</h3></div><div id="detailPeopleDays" class="pc-box"><p class="detail-empty">Loading…</p></div></section>
   <section class="pv-card" data-in="overview"><div class="pv-card-head"><div><span class="pv-kicker">People &amp; hours</span><h3>Project contributors</h3></div><button type="button" class="button" data-members-open>Explore hours ↗</button></div><div id="pvPeopleSplit"><p class="detail-empty">Loading contributors…</p></div></section>
   <section class="pv-card" data-in="people"><div class="pv-card-head"><div><span class="pv-kicker">People &amp; hours</span><h3>Project contributors</h3></div><button type="button" class="button" data-members-open>Explore hours ↗</button></div><div id="pvPeopleTable"><p class="detail-empty">Loading contributors…</p></div></section>
   <section class="pv-card pv-tabpanel" id="pvChat" data-in="chat"><p class="detail-empty">Loading the project chat…</p></section>
   <section class="pv-card pv-tabpanel" id="pvTasks" data-in="tasks"><p class="detail-empty">Loading tasks…</p></section>
   <section class="pv-card pv-tabpanel" id="pvIssues" data-in="issues"><p class="detail-empty">Loading issues…</p></section>`;
  // The three progress cards fill from the bottom up to their share of all tickets (geometry set in code: CSP).
  body.querySelectorAll('.pv-fill[data-fill]').forEach(el=>{const v=Number(el.dataset.fill);if(el.dataset.fill===''||!Number.isFinite(v))return;el.style.setProperty('--fill','0%');requestAnimationFrame(()=>requestAnimationFrame(()=>el.style.setProperty('--fill',Math.max(0,Math.min(100,Number(el.dataset.fill)||0))+'%')));});
  const show=tab=>{body.dataset.tab=tab;body.querySelectorAll('[data-in]').forEach(el=>el.hidden=!el.dataset.in.split(' ').includes(tab));
   $('#detailTabs').querySelectorAll('[data-pv-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.pvTab===tab)));body.scrollTop=0;
   if(tab==='chat')chatTab.load();if(tab==='tasks')tasksTab.load();if(tab==='issues')issuesTab.load();};
  $('#detailTabs').onclick=e=>{const b=e.target.closest('[data-pv-tab]');if(b)show(b.dataset.pvTab);};
  $('#detailActions').onclick=e=>{if(e.target.closest('[data-pv-edit]'))onEdit();if(e.target.closest('[data-pv-files]'))openFiles(p);};
  body.querySelectorAll('[data-elements-open]').forEach(b=>b.onclick=()=>openElements(p,'total'));
  body.querySelectorAll('[data-members-open]').forEach(b=>b.onclick=()=>openMembers(p,'all'));
  bindCounts(body,p);
  const chatTab=chatPanel(p,live),tasksTab=tasksPanel(p,live),issuesTab=issuesPanel(p,live);
  show('overview');
  mountMessages(code);
  // Everything else loads in parallel; each part fills its own box.
  let status={comments:{},categories:[]};
  const statusLoad=api('/api/project-status?code='+encodeURIComponent(code)).then(s=>status=s).catch(()=>status);
  statusLoad.then(()=>{if(live()){drawErection();drawMasters();}});
  drawErection();drawMasters();
  function commentLine(section){
   const c=status.comments[section];
   return `<div class="pv-comment" data-section="${esc(section)}">${c?`<span class="pv-quote">“${esc(c.body)}”</span> <span class="pv-muted">— ${esc(c.authorName||c.author)}, ${esc(stamp(c.at))}</span>`:'<span class="pv-muted">No comment yet</span>'}${edit?`<button type="button" class="pv-link" data-comment="${esc(section)}" aria-label="Comment on this status">✎ Comment</button>`:''}</div>`;
  }
  function drawErection(){
   const box=$('#pvErection');if(!box)return;const groups=customPhases[code];
   const held=projectHold(m),item=(name,own,planned,section)=>{const status=shownPackageStatus(m,own);return `<div class="pv-pkg"${held&&status!==shownPackageStatus(null,own)?` title="Project on hold · own status: ${esc(own||'not set')}"`:''}><div class="pv-pkg-top"><b>${esc(name)}</b><span class="pv-row-right">${dateBadge(planned,status,'Planned submission')}${chip(status)}</span></div>${commentLine(section)}</div>`;};
   box.innerHTML=`<div class="pv-card-head"><h3>Erection · packages &amp; submissions</h3><span class="pv-overall"><span class="pv-muted pv-small">Overall</span> ${chip(m.erectionStatus&&m.erectionStatus!=='Unknown'?shownPackageStatus(m,m.erectionStatus):m.erectionStatus)}</span></div>`+
    (groups?groups.map(g=>`<h4 class="pv-group">${esc(g.title)}</h4>`+g.items.map(i=>item(`${i.name} · ${i.sectors}`,phaseStatus(m,i.id),phaseDate(m,i.id),'phase:'+i.id)).join('')).join('')
     :stages.map(s=>item(s,m.erection?.[s],m.submissionDates?.[s],'erection:'+s)).join(''));
   bindComments(box);
  }
  function drawMasters(){
   const box=$('#pvMasters');if(!box)return;
   const row=(name,status,dateText,section)=>`<div class="pv-row"><div class="pv-row-top"><b>${esc(name)}</b><span class="pv-row-right">${dateText}${status}</span></div>${section?commentLine(section):''}</div>`;
   box.innerHTML=`<div class="pv-card-head"><h3>Production · masters &amp; submission</h3></div>`+
    row('Production status',chip(m.productionStatus),'','production')+
    row('Masters',chip(m.masters),dateBadge(m.submissionDates?.Masters,m.masters,'Planned masters'),'masters')+
    row('Production submission',`<span class="pv-small">${ticket(p,'jobUse')} submitted</span>`,dateBadge(m.submissionDates?.Production,'','Planned production submission'),null);
   bindComments(box);bindCounts(box,p);
  }
  function bindComments(box){
   box.querySelectorAll('[data-comment]').forEach(b=>b.onclick=()=>{
    const line=b.closest('.pv-comment'),section=b.dataset.comment,form=document.createElement('div');form.className='pv-comment-form';
    form.innerHTML=`<input maxlength="500" aria-label="Comment on this status" placeholder="Short comment on this status…"><button type="button" class="primary small">Save</button><button type="button" class="button small">Cancel</button>`;
    line.replaceWith(form);const input=form.querySelector('input'),[save,cancel]=form.querySelectorAll('button');input.focus();
    const done=()=>{drawErection();drawMasters();};
    const send=async()=>{const text=input.value.trim();if(!text){done();return;}save.disabled=true;
     try{const c=await api('/api/project-status/comment',{code,section,body:text});status.comments[section]=c;toast('Comment saved');}catch(e){toast(e.message);}done();};
    save.onclick=send;cancel.onclick=done;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();send();}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done();}};
   });
  }
  // Production categories: the Production Excel's (else Zoho's), their status and note, and JU = PDFs in a JU folder.
  Promise.all([api('/api/elements?code='+encodeURIComponent(code)).catch(()=>({available:false,items:[],categories:[]})),
   api('/api/element-files/register?code='+encodeURIComponent(code)).catch(()=>null),statusLoad]).then(([zoho,reg])=>{if(live())drawCategories(zoho,reg);});
  // Drawn / Checked / Submitted cards: with the Production Excel and the PDF folders, count every mark as far as
  // Zoho or its PDF folder says (Zoho drawing subtasks are often left open); Submitted = PDF in a Job use folder.
  function cardsFromFolders(zoho,reg){
   if(!reg?.file||!reg.drawings?.available)return;
   const cats=excelCategories(reg.rows,zoho.items,zoho.available),key=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,'');
   const rankOf={drawn:1,ukr:2,ready:3,redmarks:4,inusa:5,jobuse:6},stage=new Map();
   for(const r of reg.rows){const k=key(r.mark),st=r.pdf?.status;if(st&&(rankOf[st]||0)>(rankOf[stage.get(k)]||0))stage.set(k,st);}
   const n=categoryCounts(cats.items,m=>stage.get(key(m))||'',true),total=cats.items.length;if(!total)return;
   const card=(metric,value)=>{const el=body.querySelector('.pv-fill-'+metric);if(!el)return;const v=value;
    const pct=Math.round(v/total*100);el.querySelector('strong').innerHTML=`<button type="button" class="ticket-count" data-elements-code="${p.code}" data-elements-metric="${metric}" title="Open element register · Zoho and the PDF folders">${v} <span class="ticket-remaining">(${total-v})</span><span class="ticket-arrow" aria-hidden="true">↗</span></button>`;
    el.querySelector('.pv-pct').textContent=pct+'%';el.dataset.fill=pct;el.style.setProperty('--fill',pct+'%');el.title='Zoho and the PDF folders: '+v+' of '+total+' marks';bindCounts(el,p);};
   card('drawn',n.drawn);card('checked',n.checkedUkr);card('jobUse',n.ju);
  }
  function drawCategories(zoho,reg){
   const box=$('#pvCategories');if(!box)return;try{cardsFromFolders(zoho,reg);}catch{}
   const excel=!!reg?.file,cats=excel?excelCategories(reg.rows,zoho.items,zoho.available):{categories:zoho.categories||[],items:zoho.items||[]};
   if(!cats.categories.length){box.innerHTML=`<p class="detail-empty">${esc(zoho.reason||'No production categories yet: add the Production Excel (Production files) or connect Zoho.')}</p>`;return;}
   const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,'');
   // The furthest PDF folder of each mark (~Production, read only); a mark has several rows, one per control number.
   const rankOf={drawn:1,ukr:2,ready:3,redmarks:4,inusa:5,jobuse:6},stage=new Map(),pdfKnown=excel&&!!reg.drawings?.available;
   if(pdfKnown)for(const r of reg.rows){const k=key(r.mark),st=r.pdf?.status;if(st&&(rankOf[st]||0)>(rankOf[stage.get(k)]||0))stage.set(k,st);}
   const stageOf=m=>stage.get(key(m))||'';
   const saved=new Map((status.categories||[]).map(c=>[c.category,c]));
   const cell=(n,total,rem=true)=>n==null?'<td>—</td>':`<td>${n}${rem?` <span class="ticket-remaining">(${total-n})</span>`:''}</td>`;
   const facts=new Map();
   const rows=cats.categories.map(c=>{const list=cats.items.filter(i=>i.categoryId===c.id),total=list.length,stored=saved.get(c.name),n=categoryCounts(list,stageOf,pdfKnown),shown=shownCategoryStatus(stored,n,total),s={note:'',version:0,...stored,status:shown.status};
    const autoNote=shown.auto?' title="Set automatically from Zoho and the PDF folders (In progress, Drawn, Checking, Checked, Job use). A Hold you choose always stays."':'';
    facts.set(c.name,{name:c.name,status:s.status,total,drawn:n.drawn,checkedUkr:n.checkedUkr,checkedUsa:n.checkedUsa,ju:n.ju,note:s.note});
    return `<tr data-category="${esc(c.name)}" data-version="${s.version}"><td><button type="button" class="detail-category-link" data-open-category="${esc(c.id)}">${esc(c.name)} <span aria-hidden="true">↗</span></button></td>
     <td>${edit?`<select class="pv-cat-status cat-${s.status}${shown.auto?' is-auto':''}"${autoNote} aria-label="Status of ${esc(c.name)}${shown.auto?' (automatic)':''}">${categoryStatuses.map(([k,l])=>`<option value="${k}"${k===s.status?' selected':''}>${l}</option>`).join('')}</select>`:`<span class="pv-cat-chip cat-${s.status}${shown.auto?' is-auto':''}"${autoNote}>${categoryStatusLabel(s.status)}${shown.auto?' · auto':''}</span>`}</td>
     <td>${total}</td>${cell(n.drawn,total)}${cell(n.checkedUkr,total)}${cell(n.checkedUsa,total)}${cell(n.ju,total)}
     <td>${edit?`<input class="pv-cat-note" maxlength="300" value="${esc(s.note)}" placeholder="Add a note…" aria-label="Note for ${esc(c.name)}">`:esc(s.note)||'<span class="pv-muted">—</span>'}</td></tr>`;}).join('');
   box.innerHTML=`<div class="detail-category-scroll"><table class="pv-cat-table"><thead><tr>${[['category','Category'],['status','Status'],['total','Total'],['drawn','Drawn'],['checkedUkr','Checked UKR'],['checkedUsa','Checked USA'],['ju','JU'],['note','Note']].map(([k,l])=>`<th data-sort-col="${k}"><button type="button" class="pv-sort" data-sort="${k}" title="Sort by ${l}${k==='status'?' (Not started → Job use, then Hold)':k==='ju'?' · drawings whose PDF is in a JU folder':''}">${l}<span class="pv-sort-mark" aria-hidden="true"></span></button></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="pv-muted pv-small">Counts: completed (remaining). A dashed status was set automatically from the drawings. ${excel?`Categories from the Production Excel (${esc(reg.file.name)}); Drawn and Checked count a mark when Zoho says so or its PDF is in that folder or a later one (Drawn → UKR Redmarks → Ready → USA Redmarks / In USA → JU); a checked mark is also drawn. JU = PDF in a Job use folder.`:'Categories from Zoho task lists (no Production Excel yet); JU needs the Production Excel and the PDF folders.'}</p>`;
   box.querySelectorAll('[data-open-category]').forEach(b=>b.onclick=()=>openElements(p,'total',b.dataset.openCategory));
   // Sort by a column: click = ascending, again = descending, a third time = back to the default (by status). The rows
   // are moved, not redrawn, so a note being typed stays; the status is read from the row as it is now. Remembered.
   const tbody=box.querySelector('tbody'),excelOrder=[...tbody.children];
   const sortNow=()=>{const {by,dir}=catSort,now=[...facts.values()].map(f=>{const tr=excelOrder.find(r=>r.dataset.category===f.name);return {...f,status:tr?.querySelector('.pv-cat-status')?.value||f.status,note:tr?.querySelector('.pv-cat-note')?.value??f.note};});
    const order=by?sortCategoryRows(now,by,dir).map(r=>excelOrder.find(tr=>tr.dataset.category===r.name)):excelOrder;order.forEach(tr=>tr&&tbody.append(tr));
    box.querySelectorAll('th[data-sort-col]').forEach(th=>{const on=th.dataset.sortCol===by;th.setAttribute('aria-sort',on?(dir>0?'ascending':'descending'):'none');th.querySelector('.pv-sort-mark').textContent=on?(dir>0?' ▲':' ▼'):'';});};
   box.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>{const k=b.dataset.sort;catSort=catSort.by!==k?{by:k,dir:1}:catSort.dir>0?{by:k,dir:-1}:{...CAT_SORT_DEFAULT};try{localStorage.setItem('pvCatSort',JSON.stringify(catSort));}catch{}sortNow();});
   sortNow();
   const save=async tr=>{const sel=tr.querySelector('.pv-cat-status'),note=tr.querySelector('.pv-cat-note');
    try{const r=await api('/api/project-status/category',{code,category:tr.dataset.category,status:sel.value,note:note.value,version:Number(tr.dataset.version)});tr.dataset.version=r.version;sel.className='pv-cat-status cat-'+r.status;
     const i=status.categories.findIndex(c=>c.category===r.category);if(i>=0)status.categories[i]=r;else status.categories.push(r);toast('Saved · '+r.category);}
    catch(e){toast(e.message);if(e.message.includes('another window')){status=await api('/api/project-status?code='+encodeURIComponent(code)).catch(()=>status);drawCategories(zoho,reg);}}};
   box.querySelectorAll('tr[data-category]').forEach(tr=>{const sel=tr.querySelector('.pv-cat-status'),note=tr.querySelector('.pv-cat-note');if(!sel)return;
    sel.onchange=()=>save(tr);note.onchange=()=>save(tr);note.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();note.blur();}};});
  }
  // Hours: plan (Team) vs actual (Zoho time logs), the forecast and the people × days chart.
  Promise.all([api('/api/schedule?daily=1&code='+encodeURIComponent(code)),api('/api/project-plan?code='+encodeURIComponent(code)).catch(()=>({assignments:[],holidays:[]}))]).then(([s,plan])=>{
   if(!live())return;mountPeopleChart($('#detailPeopleDays'),s.rows);body.querySelectorAll('[data-scroll-end]').forEach(el=>el.scrollLeft=el.scrollWidth);
   drawTimeline(s,plan);
  }).catch(e=>{if(live()){$('#pvTimelineChart').innerHTML=$('#detailPeopleDays').innerHTML=`<p class="detail-empty">${esc(e.message)}</p>`;}});
  function drawTimeline(s,plan){
   const perDay=new Map(),holds=new Map();
   for(const r of s.rows||[]){if(!r.summary)for(const x of r.daily||[])perDay.set(x.date,(perDay.get(x.date)||0)+x.minutes);for(const h of r.holds||[])holds.set(h.start+'|'+h.end,h);}
   const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Kyiv'});
   const t=hoursTimeline({actual:perDay,plan:plannedDays(plan.assignments,code,plan.holidays),today,deadline:m.expectedFinish||null});
   const box=$('#pvTimelineChart'),sums=$('#pvSums');
   if(!t){box.innerHTML='<p class="detail-empty">No logged or planned hours yet.</p>';sums.innerHTML='';return;}
   const planned=t.planTotal!=null,behind=planned&&t.gap<0;
   sums.innerHTML=`<div class="pv-sum"><span class="pv-kicker">Done</span><b>${hours(t.done)} h${planned?` of ${hours(t.planTotal)}`:''}</b></div>`+
    `<div class="pv-sum ${planned?(behind?'warn':'good'):''}"><span class="pv-kicker">vs plan</span><b>${planned?`${t.gap>=0?'+':'−'}${hours(Math.abs(t.gap))} h ${t.gap>=0?'ahead':'behind'}`:'No plan in Team'}</b></div>`+
    `<div class="pv-sum ${t.daysVsDeadline>0?'bad':''}"><span class="pv-kicker">Forecast finish</span><b>${t.finish?`${dm(t.finish)}${t.daysVsDeadline!=null?` · ${t.daysVsDeadline>0?'+':t.daysVsDeadline<0?'−':'±'}${Math.abs(t.daysVsDeadline)} days`:''}`:planned?'No recent pace':'—'}</b></div>`;
   box.innerHTML=timelineSvg(t,[...holds.values()],m)+`<div class="pv-legend"><span class="lg-actual">━ Actual (cumulative)</span><span class="lg-plan">╍ Plan (Team assignments)</span><span class="lg-fc">┈ Forecast at the last 8 weeks’ pace</span><span class="lg-gap">■ Shaded = gap to plan</span><span class="lg-sub">○ Erection submissions</span><span class="lg-prod">○ Masters &amp; production submission</span><span class="lg-hold">■ Hold periods</span></div>`;
  }
  // Contributors: split bars on Overview, the full table on People.
  api('/api/members?code='+encodeURIComponent(code)).then(r=>{if(!live())return;
   $('#pvPeopleSplit').innerHTML=r.available?splitContributors([...r.items],hm):`<p class="detail-empty">${esc(r.reason||'Contributor hours are not available yet.')}</p>`;
   $('#pvPeopleTable').innerHTML=contributorTable(r,hm);
   body.querySelectorAll('.pc-person i[data-w],.pc-bar[data-w]').forEach(i=>i.style.width=i.dataset.w+'%');
  }).catch(e=>{if(live())$('#pvPeopleSplit').innerHTML=`<p class="detail-empty">${esc(e.message)}</p>`;});
  // Counters on the Chat, Tasks and Issues tabs: unread messages, open tasks, open issues of the project.
  api('/api/chat/tree').then(tree=>{if(!live())return;const g=(tree.groups||[]).find(x=>x.code===code),unread=g?g.unread+g.children.reduce((s,c)=>s+c.unread+(c.children||[]).reduce((y,z)=>y+z.unread,0),0):0;
   const put=(k,n)=>{const el=$(`[data-pv-count="${k}"]`);if(el)el.textContent='· '+n;};put('chat',unread);put('tasks',g?.tasks||0);put('issues',g?.issues||0);chatTab.tree(g);}).catch(()=>{});
 }
 // Production files (Excel: Production & Plates) in their own window over the project.
 function openFiles(p){
  let d=$('#pvFilesDialog');
  if(!d){d=document.createElement('dialog');d.id='pvFilesDialog';d.className='pv-files-dialog';d.setAttribute('aria-labelledby','pvFilesTitle');
   d.innerHTML='<div class="dialoghead"><div><div class="eyebrow" id="pvFilesCode"></div><h2 id="pvFilesTitle">Production files</h2></div><button type="button" class="close" aria-label="Close">×</button></div><div class="dialogbody"><p class="detail-caption">The Production Excel (from Revit) is the list of the project\'s elements; the Plates Excel lists its embeds. The newest file you add becomes Active, the one before it Outdated.</p><div id="detailFiles" aria-live="polite"></div></div>';
   document.body.append(d);d.querySelector('.close').onclick=()=>d.close();}
  d.querySelector('#pvFilesCode').textContent=p.code+' · '+p.name;d.querySelector('#detailFiles').innerHTML='<p class="detail-empty">Loading Excel files…</p>';
  d.showModal();loadElementFiles({project:p,api,container:d,formatDate,canEdit:canEdit(),readFile:readUpload});
 }
 function member(p,scope){const n=scope==='erection'?p.auto.erectionModelers:p.auto.modelers;return n==null?'—':`<button type="button" class="ticket-count member-count" data-members-code="${p.code}" data-members-scope="${scope}" title="Open people and project hours">${esc(n)}<span class="ticket-arrow" aria-hidden="true">↗</span></button>`;}
 // Share of all tickets that reached a step, for the fill of the progress cards; null when unknown.
 function fillOf(p,metric){const t=p.auto.tickets;return t?.[metric]==null||!t.total?null:Math.round(t[metric]/t.total*100);}
 function ticket(p,metric){const t=p.auto.tickets;if(t?.[metric]==null)return '—';const rem=metric==='total'?null:t.total-t[metric];return `<button type="button" class="ticket-count" data-elements-code="${p.code}" data-elements-metric="${metric}" title="Open element register">${esc(t[metric])}${rem==null?'':` <span class="ticket-remaining">(${rem})</span>`}<span class="ticket-arrow" aria-hidden="true">↗</span></button>`;}
 function bindCounts(root,p){
  root.querySelectorAll('[data-elements-code]').forEach(b=>b.onclick=e=>{e.stopPropagation();openElements(p,b.dataset.elementsMetric);});
  root.querySelectorAll('[data-members-code]').forEach(b=>b.onclick=e=>{e.stopPropagation();openMembers(p,b.dataset.membersScope);});
 }

 // ---- Chat tab: the project's channels, their messages, i (issue), T (task), ✎ (edit own) and the issue threads. ----
 let users=null;const loadUsers=async()=>users||(users=await api('/api/dialogs/users').catch(()=>[]));
 const nameOf=id=>users?.find(u=>u.id===id)?.name||id;
 function chatPanel(p,live){
  const edit=canEdit();
  let group=null,channel=null,loaded=false;const box=()=>$('#pvChat');
  const channels=()=>group?[group,...group.children.flatMap(c=>[c,...(c.children||[])])]:[];
  async function draw(){
   const el=box();if(!el||!live())return;await loadUsers();
   if(!group){el.innerHTML='<p class="detail-empty">This project has no chat yet. An administrator creates its channels in Chat.</p>';return;}
   const list=channels();if(!channel)channel=(group.children[0]||group).id;
   let d;try{d=await api('/api/chat/messages?id='+channel);}catch(e){el.innerHTML=`<p class="detail-empty">${esc(e.message)}</p>`;return;}
   if(!live())return;const me=users.find(u=>u.me)?.id;
   el.innerHTML=`<div class="pv-card-head"><div class="pv-pills" role="tablist">${list.map(c=>`<button type="button" class="pv-pill${c.id===channel?' on':''}" data-channel="${c.id}">${c.id===group.id?'# '+esc(group.name):'# '+esc(c.name)}${c.unread?` <b>${c.unread}</b>`:''}</button>`).join('')}</div></div>
    <div class="pv-messages" role="log">${d.messages.slice(-60).map(msg=>`<article class="pv-msg" data-id="${msg.id}"><div class="pv-msg-head"><b>${esc(nameOf(msg.author))}</b><span class="pv-muted pv-small">${esc(stamp(msg.created_at))}${msg.edited_at?' · edited':''}</span>
      <span class="pv-msg-acts">${edit?`<button type="button" class="pv-act" data-issue="${msg.id}" title="Create an issue from this message" aria-label="Create an issue">i</button><button type="button" class="pv-act" data-task="${msg.id}" title="Make this message a task" aria-label="Make a task"${msg.task_id?' disabled':''}>T</button>`:''}${msg.author===me?`<button type="button" class="pv-act" data-editmsg="${msg.id}" title="Edit" aria-label="Edit your message">✎</button>`:''}</span></div>
      <div class="pv-msg-body">${esc(msg.body)}${msg.image?' <span class="pv-muted">[image]</span>':''}</div>
      ${(msg.issues||[]).map(i=>`<div class="pv-thread"><b>#${i.id} ${esc(i.title)}</b> <span class="pv-chip-small">${esc(i.status)}</span>${(i.comments||[]).map(c=>`<div class="pv-thread-msg"><b>${esc(nameOf(c.author))}</b> ${esc(c.body||c.text||'')}</div>`).join('')}</div>`).join('')}</article>`).join('')||'<p class="detail-empty">No messages in this channel yet.</p>'}</div>
    <div class="pv-compose"><textarea id="pvChatDraft" rows="2" maxlength="4000" aria-label="New message" placeholder="Write a message…"></textarea><button type="button" class="primary" id="pvChatSend">Send ↑</button></div>`;
   const log=el.querySelector('.pv-messages');log.scrollTop=log.scrollHeight;
   el.querySelectorAll('[data-channel]').forEach(b=>b.onclick=()=>{channel=Number(b.dataset.channel);draw();});
   const draft=el.querySelector('#pvChatDraft'),send=async()=>{const text=draft.value.trim();if(!text)return;try{await api('/api/chat/message',{id:channel,body:text});draft.value='';await draw();}catch(e){toast(e.message);}};
   const tagged=mentionPeople(api),tag=ta=>{if(ta)attachMentions(ta,{people:tagged,channel:()=>true});};tag(draft);
   el.querySelector('#pvChatSend').onclick=send;draft.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}};
   el.querySelectorAll('[data-editmsg]').forEach(b=>b.onclick=()=>{const art=b.closest('.pv-msg'),msg=d.messages.find(x=>x.id===Number(b.dataset.editmsg)),bodyEl=art.querySelector('.pv-msg-body');
    bodyEl.innerHTML=`<textarea class="pv-edit" rows="2" maxlength="4000" aria-label="Edit message">${esc(handlesToNames(msg.body,tagged().map(u=>({id:u.handle,handle:u.handle,name:u.name}))))}</textarea><div class="pv-row-buttons"><button type="button" class="primary small">Save</button><button type="button" class="button small">Cancel</button></div>`;
    tag(bodyEl.querySelector('textarea'));const [save,cancel]=bodyEl.querySelectorAll('button');save.onclick=async()=>{try{await api('/api/chat/message/edit',{id:msg.id,body:bodyEl.querySelector('textarea').value});await draw();}catch(e){toast(e.message);}};cancel.onclick=draw;});
   el.querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>pickPerson(b,'Assign the task to',async who=>{try{await api('/api/chat/message/task',{id:Number(b.dataset.task),assignee:who});toast('Task created');await draw();}catch(e){toast(e.message);}}));
   el.querySelectorAll('[data-issue]').forEach(b=>b.onclick=()=>{const msg=d.messages.find(x=>x.id===Number(b.dataset.issue));issueForm({title:msg.body.split('\n')[0].slice(0,160),body:msg.body,sourceMessage:msg.id},()=>draw());});
  }
  return {tree(g){group=g||null;},load(){loaded=true;draw();},reload:draw,loaded:()=>loaded};
 }
 // A small list of people under a button; pick → done(id).
 function pickPerson(anchor,label,done){
  document.querySelector('.pv-pick')?.remove();
  const pop=document.createElement('div');pop.className='pv-pick';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',label);
  pop.innerHTML=`<div class="pv-muted pv-small">${esc(label)}</div>`+(users||[]).map(u=>`<button type="button" data-who="${esc(u.id)}">${esc(u.name)} <span class="pv-muted">@${esc(u.handle||u.id)}</span></button>`).join('');
  anchor.closest('.pv-msg,.pv-tabpanel').append(pop);
  pop.onclick=e=>{const b=e.target.closest('[data-who]');if(b){pop.remove();done(b.dataset.who);}};
  setTimeout(()=>document.addEventListener('click',function off(e){if(!pop.contains(e.target)){pop.remove();document.removeEventListener('click',off);}}),0);
 }

 // ---- Tasks tab: the project's chat tasks. ----
 function tasksPanel(p,live){
  const edit=canEdit();
  const box=()=>$('#pvTasks');
  async function draw(){
   const el=box();if(!el||!live())return;await loadUsers();
   let list;try{list=(await api('/api/chat/tasks?scope=all')).tasks?.filter(t=>t.project===p.code)||[];}catch(e){el.innerHTML=`<p class="detail-empty">${esc(e.message)}</p>`;return;}
   if(!live())return;const me=users.find(u=>u.me)?.id;
   el.innerHTML=`<div class="pv-card-head"><h3>Tasks</h3>${edit?'<button type="button" class="primary small" data-new-task>+ New task</button>':''}</div><div id="pvTaskForm"></div>
    <div class="detail-category-scroll"><table class="pv-task-table"><thead><tr><th><span class="sr-only">Done</span></th><th>Task</th><th>Assignee</th><th>Due</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${list.map(t=>{const mine=t.author===me||t.assignee===me;
     return `<tr data-task="${t.id}" class="${t.status==='Done'?'done':''}"><td><input type="checkbox" aria-label="Done: ${esc(t.title)}"${t.status==='Done'?' checked':''}${mine?'':' disabled'}></td><td class="pv-task-title">${esc(t.title)}<div class="pv-muted pv-small">#${esc(t.channelName)}</div></td><td>${esc(t.assigneeName)}</td>
      <td>${mine?`<input type="date" class="pv-due" value="${esc(t.due||'')}" aria-label="Due date of ${esc(t.title)}">`:dmy(t.due)}</td><td><span class="pv-chip-small st-${esc(t.status.toLowerCase())}">${esc(t.status)}</span></td>
      <td class="pv-task-acts">${mine?`<button type="button" class="pv-act" data-edit-task title="Edit the title" aria-label="Edit ${esc(t.title)}">✎</button>`:''}${t.author===me?`<button type="button" class="pv-act" data-del-task title="Delete" aria-label="Delete ${esc(t.title)}">🗑</button>`:''}</td></tr>`;}).join('')||'<tr><td colspan="6" class="detail-empty">No tasks in this project yet. A message with Task@name in the project chat makes one.</td></tr>'}</tbody></table></div>`;
   const update=async(id,patch)=>{try{await api('/api/chat/task/update',{id,...patch});await draw();}catch(e){toast(e.message);await draw();}};
   el.querySelectorAll('tr[data-task]').forEach(tr=>{const id=Number(tr.dataset.task),t=list.find(x=>x.id===id);
    tr.querySelector('input[type=checkbox]').onchange=e=>update(id,{status:e.target.checked?'Done':'Open'});
    const due=tr.querySelector('.pv-due');if(due)due.onchange=()=>update(id,{due:due.value||null});
    const ed=tr.querySelector('[data-edit-task]');if(ed)ed.onclick=()=>{const cell=tr.querySelector('.pv-task-title');cell.innerHTML=`<input class="pv-edit" maxlength="300" value="${esc(t.title)}" aria-label="Task title">`;const i=cell.querySelector('input');i.focus();
     i.onkeydown=e=>{if(e.key==='Enter')update(id,{title:i.value});if(e.key==='Escape'){e.stopPropagation();draw();}};i.onblur=()=>update(id,{title:i.value});};
    const del=tr.querySelector('[data-del-task]');if(del)del.onclick=async()=>{if(!confirm(`Delete the task “${t.title}”?`))return;try{await api('/api/chat/task/delete',{id});await draw();}catch(e){toast(e.message);}};});
   el.querySelector('[data-new-task]')?.addEventListener('click',()=>newTask(el.querySelector('#pvTaskForm')));
  }
  async function newTask(host){
   const tree=await api('/api/chat/tree').catch(()=>null),g=tree?.groups?.find(x=>x.code===p.code);
   if(!g){toast('This project has no chat yet: an administrator creates its channels in Chat.');return;}
   const channels=[g,...g.children];
   host.innerHTML=`<div class="pv-form"><label>Task<input id="pvNtTitle" maxlength="280" placeholder="What has to be done?"></label><label>Assignee<select id="pvNtWho">${users.map(u=>`<option value="${esc(u.handle||u.id)}">${esc(u.name)}</option>`).join('')}</select></label>
    <label>Due<input type="date" id="pvNtDue"></label><label>Channel<select id="pvNtCh">${channels.map(c=>`<option value="${c.id}">#${esc(c.name)}</option>`).join('')}</select></label><div class="pv-row-buttons"><button type="button" class="primary small" id="pvNtGo">Create task</button><button type="button" class="button small" id="pvNtNo">Cancel</button></div></div>`;
   host.querySelector('#pvNtNo').onclick=()=>host.innerHTML='';
   host.querySelector('#pvNtGo').onclick=async()=>{const title=host.querySelector('#pvNtTitle').value.trim();if(!title){toast('Write the task first');return;}
    try{const r=await api('/api/chat/message',{id:Number(host.querySelector('#pvNtCh').value),body:`Task@${host.querySelector('#pvNtWho').value} ${title}`});const due=host.querySelector('#pvNtDue').value;
     if(due)for(const id of r.tasks||[])await api('/api/chat/task/update',{id,due});host.innerHTML='';toast('Task created');await draw();}catch(e){toast(e.message);}};
  }
  return {load:draw};
 }

 // ---- Issues tab: the project's issues as cards; + New issue. ----
 let issueForm=()=>{};
 function issuesPanel(p,live){
  const edit=canEdit();
  const box=()=>$('#pvIssues');let config=null;
  async function draw(){
   const el=box();if(!el||!live())return;await loadUsers();
   let list;try{list=await api('/api/dialogs?code='+encodeURIComponent(p.code));}catch(e){el.innerHTML=`<p class="detail-empty">${esc(e.message)}</p>`;return;}
   if(!live())return;
   el.innerHTML=`<div class="pv-card-head"><h3>Issues</h3>${edit?'<button type="button" class="primary small" data-new-issue>+ New issue</button>':''}</div><div id="pvIssueForm"></div>
    <div class="pv-issues">${list.map(t=>`<article class="pv-issue"><div class="pv-issue-top"><b>#${t.id} ${esc(t.title)}</b><span class="pv-chip-small st-${esc(String(t.status).toLowerCase().replace(/\W+/g,'-'))}">${esc(t.status)}</span></div>
     <div class="pv-issue-meta">${t.classification?`<span>${esc(t.classification)}</span>`:''}${t.location?`<span>Location: ${esc(t.location)}</span>`:''}${t.product?`<span>Product: ${esc(t.product)}</span>`:''}${t.assignee?`<span>→ ${esc(nameOf(t.assignee))}</span>`:''}</div>
     <p class="pv-issue-text">${esc(String(t.preview||'').slice(0,280))}</p><div class="pv-muted pv-small">${Math.max(0,(t.messages||0)-1)} comment${(t.messages||0)-1===1?'':'s'} · updated ${esc(stamp(t.updated_at))}</div></article>`).join('')||'<p class="detail-empty">No issues in this project.</p>'}</div>`;
   el.querySelector('[data-new-issue]')?.addEventListener('click',()=>form({}));
  }
  async function form(pre,after=draw){
   const tab=document.querySelector('[data-pv-tab="issues"]');if($('#detailBody').dataset.tab!=='issues')tab?.click();
   await draw();const host=$('#pvIssueForm');if(!host)return;config=config||await api('/api/dialogs/config').catch(()=>({classifications:[]}));
   host.innerHTML=`<div class="pv-form"><label>Title<input id="pvNiTitle" maxlength="160" value="${esc(pre.title||'')}"></label><label>Type<select id="pvNiKind"><option value="problem">Problem</option><option value="input">Input</option><option value="comment">Comment</option></select></label>
    <label>Classification<select id="pvNiClass">${(config.classifications||[]).map(c=>`<option>${esc(c)}</option>`).join('')}</select></label><label>Assign to<select id="pvNiWho"><option value="">Nobody</option>${users.map(u=>`<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select></label>
    <label>Location<input id="pvNiLoc" maxlength="200"></label><label>Product<input id="pvNiProd" maxlength="200"></label><label class="wide">Description<textarea id="pvNiBody" rows="3" maxlength="4000">${esc(pre.body||'')}</textarea></label>
    <div class="pv-row-buttons"><button type="button" class="primary small" id="pvNiGo">Create issue</button><button type="button" class="button small" id="pvNiNo">Cancel</button></div></div>`;
   attachMentions(host.querySelector('#pvNiBody'),{people:mentionPeople(api)});
   host.querySelector('#pvNiNo').onclick=()=>host.innerHTML='';host.querySelector('#pvNiTitle').focus();
   host.querySelector('#pvNiGo').onclick=async()=>{try{await api('/api/dialogs',{code:p.code,kind:host.querySelector('#pvNiKind').value,title:host.querySelector('#pvNiTitle').value,classification:host.querySelector('#pvNiClass').value,assignee:host.querySelector('#pvNiWho').value||undefined,location:host.querySelector('#pvNiLoc').value,product:host.querySelector('#pvNiProd').value,body:host.querySelector('#pvNiBody').value,sourceMessage:pre.sourceMessage});
     host.innerHTML='';toast('Issue created');await draw();after!==draw&&after();}catch(e){toast(e.message);}};
  }
  issueForm=form;
  return {load:draw};
 }
 // Leaving the information view (Edit, or another project in edit mode) hides the B+ header parts.
 function hide(){token++;['#detailHeadMeta','#detailActions','#detailTabs'].forEach(s=>{const el=$(s);if(el){el.hidden=true;el.innerHTML='';}});}
 return {open,hide};
}

// The cumulative hours chart as SVG (attributes only, no inline style): plan dashed, actual solid, forecast dotted,
// the gap to the plan shaded, hold periods as bands, planned submissions as circles, Today and the deadline as lines.
export function timelineSvg(t,holds=[],manual={}){
 const W=1000,H=230,L=46,R=990,T=24,B=190,from=dayNum(t.from),to=Math.max(dayNum(t.to),from+1);
 const max=Math.max(1,t.done,t.planTotal||0)*1.08,x=d=>L+(dayNum(d)-from)/(to-from)*(R-L),y=v=>B-v/max*(B-T);
 const pts=list=>list.map(([d,v])=>`${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
 const step=Math.pow(10,Math.floor(Math.log10(max/60/4||1))),unit=[1,2,5,10].map(k=>k*step).find(u=>max/60/u<=5)||step*10;
 let grid='';for(let h=0;h*60<=max;h+=unit)grid+=`<line x1="${L}" y1="${y(h*60).toFixed(1)}" x2="${R}" y2="${y(h*60).toFixed(1)}" class="tl-grid"/><text x="${L-6}" y="${(y(h*60)+3).toFixed(1)}" class="tl-axis" text-anchor="end">${h.toLocaleString('en-GB')}</text>`;
 let monthsTxt='';for(let n=from;n<=to;n++){const d=new Date(n*86400000);if(d.getUTCDate()===1||n===from){monthsTxt+=`<text x="${x(d.toISOString().slice(0,10)).toFixed(1)}" y="${B+16}" class="tl-axis">${months[d.getUTCMonth()]}${d.getUTCMonth()===0||n===from?' ’'+String(d.getUTCFullYear()).slice(2):''}</text>`;}}
 const clip=d=>Math.min(Math.max(dayNum(d),from),to);
 const bands=holds.filter(h=>h.status==='hold'||h.status==='block').map(h=>{const a=clip(h.start<'2000'?t.from:h.start),b=clip(h.end||t.today);if(b<=a)return '';const xa=L+(a-from)/(to-from)*(R-L),xb=L+(b-from)/(to-from)*(R-L);return `<rect x="${xa.toFixed(1)}" y="${T}" width="${(xb-xa).toFixed(1)}" height="${B-T}" class="tl-hold"><title>${h.status==='hold'?'On hold':'Blocked'} ${dmy(h.start<'2000'?t.from:h.start)} → ${h.end?dmy(h.end):'now'}</title></rect>`;}).join('');
 let gap='';if(t.plan.length){const until=t.today,planPart=t.plan.filter(([d])=>d<=until),act=new Map(t.actual);if(planPart.length>1){const back=[...planPart].reverse().map(([d])=>[d,act.get(d)??t.done]);gap=`<polygon points="${pts(planPart)} ${pts(back)}" class="tl-gap"/>`;}}
 // Planned submissions: erection packages in purple, masters and production in orange. Packages planned on the same day
 // share one marker ("Erection: Foundation, Horizontal…"); labels that would touch move down a row.
 const kindOf=k=>['Masters','Production'].includes(k)?'prod':'erec';
 const byDay=new Map();for(const [k,d] of Object.entries(manual.submissionDates||{})){if(!d||dayNum(d)<from||dayNum(d)>to)continue;const key=kindOf(k)+'|'+d;if(!byDay.has(key))byDay.set(key,{kind:kindOf(k),d,names:[]});byDay.get(key).names.push(k);}
 const lanes=[],subs=[...byDay.values()].sort((a,b)=>dayNum(a.d)-dayNum(b.d)||a.kind.localeCompare(b.kind)).map(g=>{
  const px=x(g.d),label=g.kind==='erec'&&g.names.length>1?'Erection: '+g.names.join(', '):g.names.join(' · '),w=label.length*6.2+10,right=px>R-w-8;
  const a=right?px-w:px,b=right?px:px+w;let lane=lanes.findIndex(end=>end<a);if(lane<0){lane=lanes.length;lanes.push(b);}else lanes[lane]=b;
  return `<line x1="${px.toFixed(1)}" y1="${T}" x2="${px.toFixed(1)}" y2="${B}" class="tl-sub-line tl-${g.kind}"/><circle cx="${px.toFixed(1)}" cy="${B-6}" r="4" class="tl-sub tl-${g.kind}"><title>${esc(g.names.join(', '))} · planned submission ${dmy(g.d)}</title></circle><text x="${(right?px-5:px+5).toFixed(1)}" y="${T+10+lane*13}" class="tl-label tl-${g.kind}-label"${right?' text-anchor="end"':''}>${esc(label)}</text>`;}).join('');
 const todayX=x(t.today).toFixed(1),fc=t.finish&&t.planTotal!=null?`<polyline points="${x(t.today).toFixed(1)},${y(t.done).toFixed(1)} ${x(t.finish).toFixed(1)},${y(t.planTotal).toFixed(1)}" class="tl-forecast"/><text x="${(x(t.finish)+(x(t.finish)>R-120?-4:4)).toFixed(1)}" y="${(y(t.planTotal)-6).toFixed(1)}" class="tl-label tl-fc-label"${x(t.finish)>R-120?' text-anchor="end"':''}>Forecast ${dm(t.finish)}</text>`:'';
 // Today and the deadline close together: Today's label goes left of its line, the deadline's right of its line.
 const near=!!t.deadline&&Math.abs(x(t.deadline)-x(t.today))<170&&dayNum(t.deadline)>=dayNum(t.today);
 const dl=t.deadline&&dayNum(t.deadline)>=from&&dayNum(t.deadline)<=to?`<line x1="${x(t.deadline).toFixed(1)}" y1="${T-8}" x2="${x(t.deadline).toFixed(1)}" y2="${B}" class="tl-deadline"/><text x="${(x(t.deadline)+(near?4:-4)).toFixed(1)}" y="${T-12}" class="tl-label tl-dl-label"${near?'':' text-anchor="end"'}>Deadline ${dm(t.deadline)}</text>`:'';
 return `<svg viewBox="0 0 ${W} ${H}" class="pv-timeline" role="img" aria-label="Cumulative hours: actual ${Math.round(t.done/60)} h${t.planTotal!=null?', plan '+Math.round(t.planTotal/60)+' h':''}${t.finish?', forecast finish '+dmy(t.finish):''}">${grid}${bands}${gap}
  ${t.plan.length?`<polyline points="${pts(t.plan)}" class="tl-plan"/>`:''}<polyline points="${pts(t.actual)}" class="tl-actual"/>${fc}${subs}
  <line x1="${todayX}" y1="${T-14}" x2="${todayX}" y2="${B}" class="tl-today"/><text x="${near?(+todayX-4).toFixed(1):todayX}" y="${T-16}" class="tl-label tl-today-label" text-anchor="${near?'end':'middle'}">Today · ${dm(t.today)}</text>${dl}${monthsTxt}</svg>`;
}
