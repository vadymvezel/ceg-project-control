import {openWindow,readWindow,onNavClick} from './new-window.js';
import {createSchedulePanel} from './schedule.js';
import {createTeamPanel} from './team.js';
import {createMyTeam} from './my-team.js';
import {createDialogs} from './dialogs.js';
import {createChat} from './chat.js';
import './date-field.js';
import {packageStatuses,healthStatuses,submissionKeys,statusTone,healthLabel,packageStatus,nextSubmission,productionMinutes,clientName,filterProjects,ticketRemaining,editManualField,customPhases,phaseInfo,isPhaseKey,phaseStatus,phaseDate,deliveredStatuses,isHoldStatus,isClosedPackage,shownPackageStatus,projectHold,packageStatusOf} from './project-data.js';
import {createElementDialog} from './elements.js';
import {createPinRail} from './pin-rail.js';
import {createManualProjectDialog} from './manual-project-dialog.js';
import {createProductionTables} from './production-tables.js';
import {createTimesheetSummary} from './timesheet-summary.js';
import {createTimesheetPanel} from './timesheet-panel.js';
import {createPdfOverlay} from './pdf-overlay.js';
import {createMembersDialog} from './members.js';
import {createConnectionPanel} from './connection.js';
import {createAccessPanel} from './access.js';
import {createNotifier} from './notify.js';
import {createTableControls} from './table-controls.js';
import {loadProjectRegisters,loadElementFiles} from './project-detail.js';
import {readFile as readUpload} from './chat-extras.js';
import {combinedChart,mountPeopleChart} from './project-charts.js';
import {createProjectView} from './project-view.js';
import {createNewsPanel} from './news.js';
// The page's security policy forbids inline style attributes, so dynamic widths and colours travel as data-* and are applied through the CSSOM.
const applyDataStyles=root=>{if(root.nodeType!==1)return;for(const el of [root,...root.querySelectorAll('[data-w],[data-bg]')]){if(el.dataset?.w!==undefined)el.style.width=el.dataset.w+'%';if(el.dataset?.bg)el.style.background=el.dataset.bg;}};
new MutationObserver(list=>list.forEach(m=>m.addedNodes.forEach(applyDataStyles))).observe(document.documentElement,{childList:true,subtree:true});
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mode='live';let data,team='',view='compact',current=null,page='overview',sendProjectMessage=null,selectedStatuses=new Set();
const inlineQueues=new Map();
try{localStorage.removeItem('ceg-workspace');}catch{}
{const query=new URLSearchParams(location.search);if(query.has('mode')){query.delete('mode');history.replaceState({},'', '/'+(query.size?'?'+query:''));}}
const stages=['Foundation','Horizontal','Vertical','Stairs'],statuses=packageStatuses;
const countItems=[['','Total'],['On track','On track'],['At risk','At risk'],['On hold','HOLD (CEG)'],['HOLD (Sub)','HOLD (Sub)'],['HOLD (A/E)','HOLD (A/E)'],['Blocked','Blocked'],['Complete','Completed']];
const val=x=>x==null?'—':esc(x),fmt=x=>x==null?'—':`${Math.floor(x/60).toLocaleString('en-GB')}:${String(x%60).padStart(2,'0')}`;
const date=x=>x?esc(new Date(x.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})):'—';
const when=x=>x?esc(new Date(x).toLocaleString('en-GB',{timeZone:'Europe/Kyiv',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})):'Not updated';
const updated=a=>a.sourceKind==='chatgpt-zoho-import'?`Imported ${when(a.lastSynced)}`:when(a.lastSynced);
const chip=(s,unknown='—')=>`<span class="status-chip tone-${statusTone(s)}">${s==='Unknown'?unknown:esc(healthLabel(s))}</span>`;
const risk=r=>chip(r,'Unknown');
// A project added by hand (not in Zoho): a small badge; a click opens its details to change or remove it.
const manualBadge=p=>p.manualProject?`<button type="button" class="manual-badge" data-manual-code="${p.code}" title="Added by hand by ${esc(p.manualProject.createdBy||'')}, not in Zoho — click to change or remove">MANUAL</button>`:'';
const clientButton=p=>`<button type="button" class="client-edit ${p.manual.clientOverride?'overridden':''}" data-client-code="${p.code}" aria-label="Edit client: ${esc(p.name)}"><span>${clientName(p)?esc(clientName(p)):'Add client'}</span><span class="edit-icon" aria-hidden="true">✎</span></button>`;
const submissionDate=(p,key)=>`<button type="button" class="submission-date ${p.manual.submissionDates[key]?'has-date':''}" data-date-code="${p.code}" data-date-key="${key}" aria-label="Planned submission ${key}: ${esc(p.name)}" title="Planned submission · ${key}">${p.manual.submissionDates[key]?date(p.manual.submissionDates[key]):'＋ date'}</button>`;
const inlineStatus=(p,key,status,options=statuses)=>`<select class="status-inline tone-${statusTone(status)}" data-inline-code="${p.code}" data-inline-field="${key}" aria-label="${esc(key==='masters'?'Masters':key==='risk'?'Project health':key==='productionStatus'?'Production':key==='erectionStatus'?'Erection':key.replace('erection.',''))} status: ${esc(p.name)}">${options.map(value=>`<option value="${value}" ${value===status?'selected':''}>${value==='Unknown'&&key!=='risk'?'—':key==='risk'?healthLabel(value):value}</option>`).join('')}</select>`;
const packageCell=(p,key,status)=>{const shown=key==='Masters'?status:shownPackageStatus(p.manual,status),cell=inlineStatus(p,key==='Masters'?'masters':'erection.'+key,status);
 return `<div class="package-cell">${shown!==packageStatusOf(status||'Unknown')?cell.replace(`tone-${statusTone(status)}`,`tone-${statusTone(shown)}" title="Project on hold: shown as ${esc(shown)}; the saved status is ${esc(status||'not set')}`):cell}${submissionDate(p,key)}</div>`;};
const ticketButton=(p,metric)=>{
 const tickets=p.auto.tickets;if(tickets?.[metric]==null)return '—';const remaining=ticketRemaining(tickets,metric),label=metric==='jobUse'?'submitted':metric;
 return `<button type="button" class="ticket-count" data-elements-code="${p.code}" data-elements-metric="${metric}" aria-label="View ${label} elements: ${esc(p.name)}" title="${remaining==null?'Open element register':esc(remaining+' remaining = '+tickets.total+' total − '+tickets[metric]+' '+label)}">${val(tickets[metric])}${remaining==null?'':` <span class="ticket-remaining">(${remaining})</span>`}<span class="ticket-arrow" aria-hidden="true">↗</span></button>`;
};
const memberButton=(p,scope='production')=>{
 const count=scope==='erection'?p.auto.erectionModelers:p.auto.modelers;
 return count==null?'—':`<button type="button" class="ticket-count member-count" data-members-code="${p.code}" data-members-scope="${scope}" aria-label="View ${scope==='erection'?'Erection':'Production'} contributors: ${esc(p.name)}" title="Open people and project hours">${val(count)}<span class="ticket-arrow" aria-hidden="true">↗</span></button>`;
};
const toast=s=>{const t=$('#toast');t.textContent=s;t.hidden=false;clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>t.hidden=true,6500);};
async function api(path,body){const r=await fetch(path+(path.includes('?')?'&':'?')+'mode='+mode,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-CEG-Token':data.csrf}:{},body:body?JSON.stringify(body):undefined});
 // Server version: an expired session sends the person to Microsoft sign-in and back to this page.
 if(r.status===401){location.href='/auth/login?return='+encodeURIComponent(location.pathname+location.search);throw Error('Signing in again…');}
 const b=await r.json();if(!r.ok)throw Object.assign(Error(b.error||'Request failed'),{status:r.status});return b;}
// Signed-in person (server version only): name, role and Sign out in the header.
// Where the data lives: SQLite on this computer, or the PostgreSQL server.
function renderDatabase(){const label=$('#databaseLabel');if(label&&data.database)label.textContent=data.database==='postgres'?'Server · PostgreSQL':'Your computer · SQLite';}
// Menu entries the signed-in person may use: tabs the administrator closed, Zoho connection for non-administrators
// and Users & access are hidden. The server refuses their data as well.
function tabOpen(p){const u=data?.user;if(p==='access')return !!data?.manageAccess;if(!u)return true;if(p==='connection')return u.role==='Admin';return !(u.hiddenTabs||[]).includes(p);}
// The first page a person may open: Project overview, else Chat, else any open tab (a new person has only Chat).
// May this person change a tab's data? Viewers never; a tab the administrator made "view only" neither (the server
// refuses it too).
function canWrite(tab){const u=data?.user;if(!u)return true;if(u.role==='Viewer')return false;return !(u.readOnlyTabs||[]).includes(tab);}
function firstOpen(){return ['overview','dialogs','schedule','team','timesheet','news','activity'].find(tabOpen)||'dialogs';}
function renderTabs(){$$('.nav[data-page]').forEach(el=>el.hidden=!tabOpen(el.dataset.page));if(page&&!tabOpen(page))showPage(firstOpen());}
function renderUser(){renderDatabase();const chip=$('#userChip');if(!chip)return;if(data.user){const n=data.user.name||data.user.login||'';chip.querySelector('.who b').textContent=n;chip.querySelector('.who small').textContent=data.user.role==='Admin'?'Administrator':data.user.role;const w=n.split(/\s+/).filter(Boolean);$('#userInitials').textContent=((w.length>1?w[0][0]+w[1][0]:w[0]?.slice(0,2))||'?').toUpperCase();$('#userId').textContent=[data.user.login,data.user.email].filter(Boolean).join(' · ');}const out=chip.querySelector('.profile-out');if(out)out.hidden=data.auth!=='entra';renderTabs();document.body.classList.toggle('role-viewer',data.user?.role==='Viewer');renderPhoto();}
// Profile photo: shown in the header (else the initials) and next to the person's messages in Chat and Issues.
// The browser crops the chosen picture to a square and shrinks it to 160 × 160 before it is sent.
function renderPhoto(){
 const box=$('#userInitials'),me=data.me,has=!!me?.avatar;if(!box)return;
 box.querySelector('img')?.remove();if(!box.classList.contains('has-photo'))box.dataset.ini=box.textContent;box.classList.toggle('has-photo',has);
 box.textContent=has?'':box.dataset.ini||'';
 if(has){const img=document.createElement('img');img.className='av-img';img.alt='';img.src=`/api/avatar?id=${encodeURIComponent(me.id)}&v=${encodeURIComponent(me.avatar)}`;box.append(img);}
 const st=$('#profileStatus');if(st){st.hidden=!me;if(me&&document.activeElement!==$('#statusText')){$('#statusPick').value=me.status||'available';$('#statusText').value=me.statusText||'';}}
 box.dataset.status=me?.status||'';box.title=me?({available:'Available',away:'Away',busy:'Busy',dnd:'Do not disturb',invisible:'Invisible'}[me.status]||'')+(me.statusText?' · '+me.statusText:''):'';
 const pick=$('#photoPick'),drop=$('#photoRemove');if(pick){pick.hidden=!me;pick.textContent=has?'Change photo':'Add photo';}if(drop)drop.hidden=!has;
}
function squarePhoto(file,size=160){
 return new Promise((resolve,reject)=>{
  if(!/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type))return reject(Error('Choose a picture (PNG, JPEG or WebP).'));
  if(file.size>15*1024*1024)return reject(Error('The picture is too large (at most 15 MB).'));
  const reader=new FileReader();reader.onerror=()=>reject(Error('Could not read the picture.'));
  reader.onload=()=>{const img=new Image();img.onerror=()=>reject(Error('Could not open the picture.'));img.onload=()=>{
   const side=Math.min(img.naturalWidth,img.naturalHeight),c=document.createElement('canvas');c.width=c.height=size;
   const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,size,size);g.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,size,size);
   resolve(c.toDataURL('image/jpeg',0.88));};img.src=reader.result;};
  reader.readAsDataURL(file);
 });
}
async function savePhoto(image){await api('/api/profile/avatar',{image});await load();dialogsPanel.refreshUsers?.();toast(image?'Photo saved':'Photo removed');}
$('#photoPick')?.addEventListener('click',()=>$('#photoFile').click());
// Status: each person chooses Available, Away, Busy, Do not disturb or Invisible and may add a short text. Others see it
// in Chat with a dot and "Active now / Idle / Last seen …". The app tells the server every 30 s that it is open and
// whether the mouse or keyboard was used in the last 5 minutes (else Idle).
let lastInput=Date.now();for(const ev of ['pointerdown','keydown','pointermove','wheel','focus'])window.addEventListener(ev,()=>{lastInput=Date.now();},{passive:true});
const beat=()=>{if(data?.me)api('/api/profile/presence',{active:Date.now()-lastInput<300000&&!document.hidden}).catch(()=>{});};
setInterval(beat,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastInput=Date.now();beat();}});
async function saveStatus(){try{await api('/api/profile/status',{status:$('#statusPick').value,text:$('#statusText').value});await load();toast('Status saved');}catch(e){toast(e.message);}}
$('#statusPick')?.addEventListener('change',saveStatus);$('#statusText')?.addEventListener('change',saveStatus);$('#statusText')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}});
$('#photoFile')?.addEventListener('change',async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;try{await savePhoto(await squarePhoto(f));}catch(err){toast(err.message);}});
$('#photoRemove')?.addEventListener('click',()=>savePhoto(null).catch(err=>toast(err.message)));
async function load(){data=await api('/api/state');if(!overviewRestored){overviewRestored=true;restoreOverview(data.prefs?.overview);}renderUser();pinRail.load(data.prefs?.pins);$('#addProject').hidden=mode!=='live'||!canWrite('overview');render();if(page==='activity')events();if(page==='schedule')schedulePanel.show(data.projects);if(page==='team')teamPanel.show();}
function render(){
 const imported=data.projects.filter(p=>p.auto.sourceKind==='chatgpt-zoho-import');
 $('#modeBadge').textContent=syncing||data.busy?'⇄ SYNCING…':data.connected?'⇄ ZOHO / CONNECTED':'CONNECT ZOHO';$('#modeBadge').className='badge sync-badge '+(data.connected?'live':'amber');$('#modeBadge').disabled=syncing||!!data.busy;$('#modeBadge').title=data.connected?'Click to update from Zoho now':'Open the Zoho connection';
 $('#tableSource').textContent=mode==='demo'?'DEMO':data.connected?'ZOHO CONNECTED':imported.length?'ZOHO SNAPSHOT · AUTO SYNC OFF':'NO ZOHO DATA';$('#tableSource').className='badge '+(mode==='demo'?'amber':'live');
 const title=data.connected?'Zoho OAuth connected':imported.length?'Verified Zoho snapshot · automatic sync not connected':'Zoho OAuth is not connected';
 const note=data.connection?.lastError||(data.busy?`Updating project data from Zoho. ${data.projects.filter(p=>p.auto.hours).length}/${data.projects.length} projects have cached hours. Manual fields stay protected.`:data.connected?'Manual fields are protected. Hours cover full project history.':imported.length?'Verified Zoho snapshots are saved locally. Connect this application to enable automatic updates.':'Connect OAuth to fetch project data. Manual fields are already available.');
 $('#notice').innerHTML=`<span class="notice-icon">i</span><div><strong>${mode==='demo'?'Demonstration workspace':title}</strong><span>${mode==='demo'?'Real project names; all figures and statuses shown here are DEMO examples.':esc(note)}</span></div><button id="switchMode">${mode==='demo'?'Open real data →':'Open DEMO →'}</button>`;
 $('#switchMode').textContent='Connection details →';$('#switchMode').onclick=()=>showPage('connection');
 // A healthy connection is already shown by the badge in the header; the banner appears only when attention is needed.
 $('#notice').hidden=!!(data.connected&&!data.connection?.lastError&&!data.busy);
 const lastSync=data.connection?.lastSuccessfulSyncAt;$('#lastSync').innerHTML=data.busy?'<i class="sync-dot busy"></i>Syncing with Zoho…':lastSync?`<i class="sync-dot"></i>Last sync <b>${when(lastSync)}</b>`:'<i class="sync-dot off"></i>Not synced yet';
 $('#sync').textContent=data.busy?'Updating from Zoho…':!data.connected?'Connect Zoho':'⇄ Update from Zoho';$('#sync').disabled=data.busy;
 const ps=data.projects,known=ps.filter(p=>p.auto.hours),hours=known.reduce((a,p)=>a+Object.values(p.auto.hours).reduce((a,v)=>a+v,0),0),attention=ps.filter(p=>['At risk','On hold','HOLD (Sub)','HOLD (A/E)','Blocked'].includes(p.manual.risk));
 $('#navCount').textContent=String(ps.length);
 const tickets=ps.map(p=>p.auto.tickets?.total),ticketCount=tickets.some(x=>x!=null)?tickets.reduce((a,x)=>a+(x||0),0):null;
 const kpi=(label,value,unit,note,icon)=>`<article class="kpi" title="${esc(note)}"><label>${label}</label><span class="icon">${icon}</span><strong>${value}<small>${unit}</small></strong><p>${note}</p></article>`;
 const counters=`<article class="kpi kpi-status"><label>Projects by status · click one or several to filter</label><div class="status-counts">${countItems.map(([s,l])=>`<button type="button" class="status-count ${s?'tone-'+statusTone(s):'total'}" data-count-status="${s}" title="${s?'Show only '+l:'Show all projects'}"><strong>${s?ps.filter(p=>p.manual.risk===s).length:ps.length}</strong><span>${l}</span></button>`).join('')}</div></article>`;
 $('#kpis').innerHTML=counters+kpi('Logged time',known.length?fmt(hours):'—','h',`Task logs · full history · ${known.length}/${ps.length} projects${mode==='demo'?' · DEMO':''}`,'◷')+ticketKpi(ps);
 $$('[data-count-status]').forEach(b=>b.onclick=()=>{const s=b.dataset.countStatus;if(!s)selectedStatuses.clear();else if(selectedStatuses.has(s))selectedStatuses.delete(s);else selectedStatuses.add(s);renderStatusFilter();rows();});renderStatusFilter();
 $('#oauthStatus').textContent=data.connected?'OAuth is connected. Zoho access is read-only.':imported.length?'A real Zoho snapshot has been imported through ChatGPT. Automatic background updates still require this application’s own OAuth.':data.configured?'The OAuth client is configured. Authorize access to enable updates.':'OAuth is not connected. Local editing and DEMO mode are available.';
 $('#syncScope').textContent=data.syncProjectCodes?.length?`Update scope: ${data.syncProjectCodes.join(', ')} only.`:'Update scope: all accessible active projects.';
 $('#attention').innerHTML=attention.length?attention.map(p=>`<div class="attentionrow" data-code="${p.code}" tabindex="0" role="button"><span>!</span><div><b>${p.code} · ${esc(p.name)}</b><small>${mode==='demo'?'DEMO · ':''}${p.lastComment?.text||p.manual.comment?esc((p.lastComment?.text||p.manual.comment).slice(0,75)):'Open the project to add context and the next step'}</small></div>${risk(p.manual.risk)}</div>`).join(''):'<div class="empty">No projects are flagged. Unknown health does not mean a project is on track.</div>';
 rows();bindProjectLinks();renderConnection(data.connection);
}
const pkgLetters={Foundation:'F',Horizontal:'H',Vertical:'V',Stairs:'S',Masters:'M',Production:'P'};
const pkgChip=(p,key)=>{const s=packageStatus(p.manual,key)||'Unknown',d=p.manual.submissionDates[key];return `<button type="button" class="pkg-chip tone-${statusTone(s)}" data-pkg-code="${p.code}" data-pkg-key="${key}" aria-label="${key} package: ${s}. Change status and submission date" title="${key} · ${s==='Unknown'?'not set':s}${d?' · submit '+d:''}">${pkgLetters[key]}</button>`;};
const shortDate=x=>x?esc(new Date(x.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short'})):'';
const kyivToday=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Kyiv'});
const statusWord=s=>!s||s==='Unknown'?'Not set':s;
// One line per erection package: letter, status and planned submission. The nearest open submission is highlighted, overdue ones are red.
// Non-typical project: one row per group (FAB / SUE / SUW) with numbered chips for its sub-packages and the group's nearest open date.
function phaseLines(p,groups){
 const m=p.manual,next=nextSubmission(m),today=kyivToday(),closed=isClosedPackage;
 return `<div class="pkg-lines phase-lines">${groups.map(g=>{
  const open=g.items.filter(i=>phaseDate(m,i.id)&&!closed(phaseStatus(m,i.id))).sort((a,b)=>phaseDate(m,a.id).localeCompare(phaseDate(m,b.id)))[0],d=open?phaseDate(m,open.id):'',late=!!d&&d<today,isNext=!!open&&next?.[0]===open.id;
  const done=g.items.filter(i=>closed(phaseStatus(m,i.id))).length;
  return `<div class="phase-row${isNext?' next':''}${late?' late':''}" title="${esc(g.title)} · ${done} of ${g.items.length} closed"><span class="phase-group">${g.group}</span><span class="phase-chips">${g.items.map((i,n)=>{const st=shownPackageStatus(m,phaseStatus(m,i.id)),dt=phaseDate(m,i.id);return `<button type="button" class="pkg-chip phase-chip tone-${statusTone(st)}" data-pkg-code="${p.code}" data-pkg-key="${i.id}" title="${esc(i.name+' · '+i.sectors+' · '+statusWord(st)+(dt?' · submission '+dt:''))}" aria-label="${esc(i.name)}: ${esc(statusWord(st))}. Change status or date">${n+1}</button>`;}).join('')}</span><span class="pkg-date" title="${open?esc(open.name+' · '+open.sectors):''}">${d?shortDate(d):'—'}</span></div>`;}).join('')}</div>`;
}
function packageLines(p){
 if(customPhases[p.code])return phaseLines(p,customPhases[p.code]);
 const m=p.manual,next=nextSubmission(m),today=kyivToday();
 const held=projectHold(m),lines=stages.filter(s=>m.erection[s]!=='Not in scope').map(s=>{const own=m.erection[s]||'Unknown',st=shownPackageStatus(m,own),d=m.submissionDates[s],closed=deliveredStatuses.includes(st),late=!!d&&!closed&&d<today,isNext=next?.[0]===s;
  return `<button type="button" class="pkg-line${isNext?' next':''}${late?' late':''}${closed?' closed':''}" data-pkg-code="${p.code}" data-pkg-key="${s}" title="${s} · ${statusWord(st)}${held&&st!==own?' · project on hold (own status: '+statusWord(own)+')':''}${d?' · submission '+d:''}${late?' · overdue':''} · click to change" aria-label="${s}: ${statusWord(st)}${d?', submission '+d:''}. Change status or date"><span class="pkg-chip tone-${statusTone(st)}">${pkgLetters[s]}</span><span class="pkg-status tone-${statusTone(st)}">${esc(statusWord(st))}</span><span class="pkg-date">${d?shortDate(d):'—'}</span></button>`;}).join('');
 const other=next&&!stages.includes(next[0])?`<span class="pkg-next-other">Next: <b>${esc(pkgName(next[0]))}</b> · ${shortDate(next[1])}</span>`:'';
 return `<div class="pkg-lines">${lines||'<span class="muted">Not in scope</span>'}${other}</div>`;
}
// Latest project note; a click opens the project at Notes & next steps.
function lastNoteButton(p){
 const n=p.lastComment;
 if(!n)return `<button type="button" class="last-note empty" data-note-code="${p.code}" aria-label="Add a note: ${esc(p.name)}">＋ Add note</button>`;
 return `<button type="button" class="last-note" data-note-code="${p.code}" title="${esc(n.text)}" aria-label="Open notes: ${esc(p.name)}"><span class="last-note-text">${noteHtml(n.text)}</span><time datetime="${esc(n.at)}">${when(n.at)}</time></button>`;
}
// Separate notes window: only the project conversation, no project details.
let notesCode=null;
async function openNotes(code){
 const p=data.projects.find(x=>x.code===code);if(!p)return;notesCode=code;
 $('#notesCode').textContent=`${p.code}${p.auto.team?' · '+p.auto.team:''}`;$('#notesTitle').textContent=p.name;
 $('#notesStream').innerHTML='<div class="chat-empty">Loading messages…</div>';$('#notesDraft').value='';
 if(!$('#notesDialog').open)$('#notesDialog').showModal();$('#notesDraft').focus();
 await mountProjectMessages(code,{stream:$('#notesStream'),draft:$('#notesDraft'),button:$('#notesSend'),counter:$('#notesCount')});
}
$('#closeNotes').onclick=()=>$('#notesDialog').close();
$('#notesOpenProject').onclick=()=>{const code=notesCode;$('#notesDialog').close();openProject(code);};
$('#notesDialog').addEventListener('close',()=>{notesCode=null;if(data&&page==='overview')rows();if(data&&page==='schedule')schedulePanel.show(data.projects);});
// Portfolio-wide ticket totals in stage order, coloured like the rows in the Tickets column.
function ticketKpi(ps){
 const sum=key=>{const v=ps.map(p=>p.auto.tickets?.[key]).filter(x=>Number.isFinite(x));return v.length?v.reduce((a,x)=>a+x,0):null;};
 const total=sum('total'),fmtN=x=>x==null?'—':x.toLocaleString('en-GB'),pct=x=>x==null||!total?'':`<small>${Math.round(x/total*100)}%</small>`;
 const cell=(cls,label,x,share=true)=>`<div class="tk ${cls}"><strong>${fmtN(x)}</strong><span>${label}${share?' '+pct(x):''}</span></div>`;
 return `<article class="kpi kpi-tickets" title="Marks of all projects: by the PDF folders where there is a Production Excel, else from Zoho"><label>Production tickets · all projects</label><div class="tk-grid">${cell('t-drawn','Drawn',sum('drawn'))}${cell('t-checked','Checked',sum('checked'))}${cell('t-jobUse','Submitted',sum('jobUse'))}${cell('t-total','Total',total,false)}</div></article>`;
}
// Production tickets as three stacked rows in stage order: drawn → checked → submitted.
function ticketLines(p){
 const t=p.auto.tickets;if(!t||t.total==null)return '<span class="muted">—</span>';
 return `<div class="tlines">${[['drawn','Drawn'],['checked','Checked'],['jobUse','Submitted']].map(([k,l])=>{const v=t[k],from=t.source==='pdf'?'by the PDF folders':'from Zoho',pct=t.total?Math.min(100,(v||0)/t.total*100):0;
  return `<button type="button" class="tline t-${k}" data-elements-code="${p.code}" data-elements-metric="${k}" title="${l}: ${v??'—'} of ${t.total}${v==null?'':' · '+(t.total-v)+' remaining'} · ${from} · open by category" aria-label="${l} ${v??'unknown'} of ${t.total}: ${esc(p.name)}"><span class="tl-label">${l}</span><b class="tl-val">${v??'—'}<small>/${t.total}</small></b><span class="tl-bar"><i data-w="${pct.toFixed(1)}"></i></span></button>`;}).join('')}</div>`;
}
function compactRows(ps){
 $('#thead').innerHTML='<tr><th>PROJECT</th><th>STATUS</th><th>PACKAGES & SUBMISSIONS</th><th>HOURS</th><th>PEOPLE</th><th>PRODUCTION</th><th>TICKETS</th><th>LAST NOTE</th></tr>';
 $('#rows').innerHTML=ps.length?ps.map(p=>{const a=p.auto,m=p.manual;
  return `<tr data-code="${p.code}"><td><button class="projectbutton" data-code="${p.code}"><span class="projectglyph">▥</span><span><span class="projectnumber">${p.code}${a.team?' · '+esc(a.team):''}</span><span class="projectname">${esc(p.name)}</span></span></button>${manualBadge(p)}<div class="client">${clientButton(p)}</div></td>
  <td><div class="project-health-control">${inlineStatus(p,'risk',m.risk,healthStatuses)}</div></td>
  <td class="pkgcell">${packageLines(p)}</td>
  <td class="hours2"><b>${fmt(a.hours?.erection)}</b><small>erection</small><b>${fmt(productionMinutes(a.hours))}</b><small>production</small></td>
  <td class="people2">${memberButton(p,'erection')} <span class="muted">/</span> ${memberButton(p)}</td>
  <td><div class="pkg-row">${pkgChip(p,'Masters')}${pkgChip(p,'Production')}</div><span class="stagecaption">${ticketButton(p,'jobUse')} submitted</span></td>
  <td class="tickets3">${ticketLines(p)}</td>
  <td class="lastnote-cell">${lastNoteButton(p)}</td></tr>`;}).join(''):'<tr><td colspan="8" class="empty">No projects match these filters</td></tr>';
 $('#rowcount').textContent=`${ps.length} of ${data.projects.length} projects · locally saved data`;$('#count').textContent=String(ps.length).padStart(2,'0');$('#navCount').textContent=String(data.projects.length);bindProjectLinks();tableControls.decorate();
}
function rows(){
 saveOverview();
 // Production tables: project tabs with the element window in the page instead of the table (public/production-tables.js).
 // Timesheet: project tabs with the summary sheet of each (public/timesheet-summary.js).
 {const on=view==='tsheet';$('#tsSummary').hidden=!on;
  if(on){$('.tablewrap').hidden=true;$('#prodTables').hidden=true;document.body.classList.remove('view-ptables');let ps=tableControls.apply(filterProjects(data.projects,{query:$('#search').value,team,statuses:[...selectedStatuses]}));$('#count').textContent=String(ps.length).padStart(2,'0');tsSummary.show(ps).catch(e=>toast(e.message));return;}}
 {const pt=view==='ptables';$('.tablewrap').hidden=pt;$('#prodTables').hidden=!pt;document.body.classList.toggle('view-ptables',pt);
  if(pt){let ps=tableControls.apply(filterProjects(data.projects,{query:$('#search').value,team,statuses:[...selectedStatuses]}));$('#count').textContent=String(ps.length).padStart(2,'0');prodTables.show(ps).catch(e=>toast(e.message));return;}}
 $('.tablewrap').classList.toggle('project-ledger',view==='all');$('.tablewrap').classList.toggle('compact-table',view==='compact');
 let ps=filterProjects(data.projects,{query:$('#search').value,team,statuses:[...selectedStatuses]});
 ps=tableControls.apply(ps);
 if(view==='compact'){compactRows(ps);return;}
 if(view==='all'){allRows(ps);return;} const basic=view==='overview';
 $('#thead').innerHTML=`<tr><th>PROJECT / CLIENT</th><th><i class="auto-dot"></i> TEAM</th>${basic?'<th><i class="manual-dot"></i> ERECTION STAGES</th><th><i class="auto-dot"></i> DRAWN / TOTAL</th><th><i class="manual-dot"></i> MASTERS</th>':'<th><i class="manual-dot"></i> MASTERS</th><th><i class="auto-dot"></i> DRAWN</th><th><i class="auto-dot"></i> CHECKED</th><th><i class="auto-dot"></i> TOTAL</th>'}<th title="Zoho JOB USE status; parentheses show Total minus Submitted"><i class="auto-dot"></i> SUBMITTED</th>${basic?'':'<th><i class="auto-dot"></i> ERECTION h</th><th><i class="auto-dot"></i> PRODUCTION TOTAL h</th><th><i class="auto-dot"></i> MODELERS</th>'}<th><i class="manual-dot"></i> EXPECTED FINISH</th><th>PROJECT START</th><th><i class="auto-dot"></i> LAST UPDATED</th>${basic?'<th>ERECTION h</th><th>PRODUCTION TOTAL h</th><th>MODELERS</th><th>CHECKED</th>':''}</tr>`;
 const hoursCells=p=>[p.auto.hours?.erection,productionMinutes(p.auto.hours)].map(x=>`<td class="date">${fmt(x)}</td>`).join('')+`<td>${memberButton(p)}</td>`;
 $('#rows').innerHTML=ps.length?ps.map(p=>{const a=p.auto,m=p.manual,t=a.tickets||{},done=stages.filter(s=>deliveredStatuses.includes(m.erection[s])).length;return `<tr data-code="${p.code}"><td><button class="projectbutton" data-code="${p.code}"><span class="projectglyph">▥</span><span><span class="projectnumber">${p.code} ${mode==='demo'?' / DEMO':''}</span><span class="projectname">${esc(p.name)}</span></span></button>${manualBadge(p)}<div class="client">${clientButton(p)}</div></td><td>${a.team?`<span class="team ${a.team==='Tekla'?'tekla':''}">${esc(a.team)}</span>`:'—'}</td>${basic?`<td><div class="stagebar" title="${esc(stages.map(s=>s+': '+m.erection[s]).join(' / '))}">${stages.map(s=>`<span class="stageblock ${deliveredStatuses.includes(m.erection[s])?'done':isHoldStatus(shownPackageStatus(m,m.erection[s]))&&m.erection[s]!=='Not in scope'?'hold':m.erection[s]==='In progress'?'progress':m.erection[s]==='Checking'?'check':''}"></span>`).join('')}</div><span class="stagecaption">${done}/4 done · F / H / V / S</span></td><td><span class="ratio">${ticketButton(p,'drawn')} <span class="muted">/ ${ticketButton(p,'total')}</span></span><progress class="progressbar" max="100" value="${t.total?Math.min(100,(t.drawn||0)/t.total*100):0}" aria-label="Drawn tickets"></progress></td><td>${packageCell(p,'Masters',m.masters)}</td>`:`<td>${packageCell(p,'Masters',m.masters)}</td><td>${ticketButton(p,'drawn')}</td><td>${ticketButton(p,'checked')}</td><td>${ticketButton(p,'total')}</td>`}<td><div class="package-cell">${inlineStatus(p,'productionStatus',m.productionStatus||'Unknown')}${ticketButton(p,'jobUse')}${submissionDate(p,'Production')}</div></td>${basic?'':hoursCells(p)}<td class="date">${date(m.expectedFinish)}</td><td class="date">${date(m.startOverride||a.start)}</td><td class="date muted">${mode==='demo'?'DEMO / not updated':updated(a)}</td>${basic?hoursCells(p)+`<td>${ticketButton(p,'checked')}</td>`:''}</tr>`;}).join(''):'<tr><td colspan="13" class="empty">No projects match these filters</td></tr>';
 $('#rowcount').textContent=`${ps.length} of ${data.projects.length} projects · ${mode==='demo'?'demonstration figures':'locally saved data'}`;$('#count').textContent=String(ps.length).padStart(2,'0');$('#navCount').textContent=String(data.projects.length);bindProjectLinks();tableControls.decorate();
}
function allRows(ps){
 const auto='<i class="auto-dot"></i>',manual='<i class="manual-dot"></i>';
 $('#thead').innerHTML=`<tr class="grouphead"><th rowspan="2">PROJECT</th><th rowspan="2" title="Zoho client or your manual override">${auto}${manual}CLIENT</th><th rowspan="2">${auto}TEAM</th><th colspan="6">ERECTION</th><th colspan="5">PRODUCTION TICKETS</th><th colspan="2">PRODUCTION / TIME LOGS</th><th colspan="3">TIMELINE & CONTROL</th></tr><tr>${stages.map(s=>`<th>${manual}${s}</th>`).join('')}<th>${auto}Hours</th><th>${auto}Modelers</th><th>${manual}Masters</th><th>${auto}Drawn</th><th>${auto}Checked</th><th title="Zoho JOB USE status; parentheses show Total minus Submitted">${auto}Submitted</th><th>${auto}Total tickets</th><th title="Modeling + checking">${auto}Total hours</th><th>${auto}Modelers</th><th>${auto}Project start</th><th>${manual}Expected finish</th><th>${auto}Last updated</th></tr>`;
 $('#rows').innerHTML=ps.length?ps.map(p=>{const a=p.auto,m=p.manual,t=a.tickets||{};return `<tr data-code="${p.code}"><td><button class="projectbutton" data-code="${p.code}"><span class="projectglyph">▥</span><span><span class="projectnumber">${p.code}${mode==='demo'?' / DEMO':''}</span><span class="projectname">${esc(p.name)}</span></span></button>${manualBadge(p)}</td><td>${clientButton(p)}</td><td>${a.team?`<span class="team ${a.team==='Tekla'?'tekla':''}">${esc(a.team)}</span>`:'—'}</td>${stages.map(s=>`<td>${packageCell(p,s,m.erection[s])}</td>`).join('')}<td class="date">${fmt(a.hours?.erection)}</td><td>${memberButton(p,'erection')}</td><td>${packageCell(p,'Masters',m.masters)}</td><td>${ticketButton(p,'drawn')}</td><td>${ticketButton(p,'checked')}</td><td><div class="package-cell">${inlineStatus(p,'productionStatus',m.productionStatus||'Unknown')}${ticketButton(p,'jobUse')}${submissionDate(p,'Production')}</div></td><td><b>${ticketButton(p,'total')}</b></td><td class="date">${fmt(productionMinutes(a.hours))}</td><td>${memberButton(p)}</td><td class="date">${date(m.startOverride||a.start)}</td><td class="date">${date(m.expectedFinish)}</td><td class="date muted">${mode==='demo'?'DEMO':updated(a)}</td></tr>`;}).join(''):'<tr><td colspan="19" class="empty">No projects match these filters</td></tr>';
 $('#rowcount').textContent=`${ps.length} of ${data.projects.length} projects · ${mode==='demo'?'DEMO':'LIVE'} · all metrics in one table`;
 $('#count').textContent=String(ps.length).padStart(2,'0');$('#navCount').textContent=String(data.projects.length);bindProjectLinks();tableControls.decorate();
}
function bindProjectLinks(){
 $$('#rows tr[data-code]').forEach(row=>{
  const project=data.projects.find(p=>p.code===row.dataset.code),tone=statusTone(project.manual.risk);
  if(row.dataset.healthTone)row.classList.remove('tone-'+row.dataset.healthTone);
  row.dataset.healthTone=tone;row.classList.add('project-health','tone-'+tone);
  row.querySelector('.projectglyph').title='Project health: '+project.manual.risk;
  if(!row.querySelector('.project-health-control')){const control=document.createElement('div');control.className='project-health-control';control.innerHTML=inlineStatus(project,'risk',project.manual.risk,healthStatuses);row.querySelector('.projectbutton').insertAdjacentElement('afterend',control);}
  row.onclick=event=>{if(!event.target.closest('button,a,input,select,textarea,label'))openProject(row.dataset.code);};
  const cell=row.querySelector('td:first-child');if(!cell.querySelector('.row-edit-button')){const button=document.createElement('button');button.type='button';button.className='row-edit-button';button.textContent='✎';button.setAttribute('aria-label','Edit project '+row.dataset.code);button.title='Edit project · click anywhere in the row';button.onclick=event=>{event.stopPropagation();openProject(row.dataset.code,true);};cell.append(button);}
 });
 $$('button[data-code],.attentionrow[data-code]').forEach(el=>{el.onclick=e=>{e.stopPropagation();openProject(el.dataset.code);};if(el.tagName==='DIV')el.onkeydown=e=>{if(e.key==='Enter')openProject(el.dataset.code);};});
 $$('[data-inline-code]').forEach(el=>{el.onclick=e=>e.stopPropagation();el.onchange=()=>{el.className='status-inline tone-'+statusTone(el.value);saveInlineField(el.dataset.inlineCode,el.dataset.inlineField,el.value,el);};});
 $$('[data-pkg-code]').forEach(el=>el.onclick=e=>{e.stopPropagation();openPackageMenu(el);});
 $$('[data-note-code]').forEach(el=>el.onclick=e=>{e.stopPropagation();openNotes(el.dataset.noteCode).catch(error=>toast(error.message));});
 $$('[data-manual-code]').forEach(el=>el.onclick=e=>{e.stopPropagation();if(!canWrite('overview')){toast('Only planners can change projects added by hand');return;}openManualProject(data.projects.find(p=>p.code===el.dataset.manualCode));});
 $$('[data-client-code]').forEach(el=>el.onclick=async e=>{e.stopPropagation();await openProject(el.dataset.clientCode,true);$('#clientOverride').focus();});
 $$('[data-date-code]').forEach(el=>el.onclick=e=>{e.stopPropagation();openInlineDate(el);});
 $$('[data-elements-code]').forEach(el=>el.onclick=e=>{e.stopPropagation();openElements(data.projects.find(project=>project.code===el.dataset.elementsCode),el.dataset.elementsMetric).catch(error=>toast(error.message));});
 $$('[data-members-code]').forEach(el=>el.onclick=e=>{e.stopPropagation();openMembers(data.projects.find(project=>project.code===el.dataset.membersCode),el.dataset.membersScope).catch(error=>toast(error.message));});
}
async function saveInlineField(code,field,value,control){
 if(control)control.disabled=true;
 const previous=inlineQueues.get(code)||Promise.resolve();
 let changes=[];
 const work=previous.catch(()=>{}).then(async()=>{const p=data.projects.find(project=>project.code===code),before=p.manual;const manual=await api('/api/manual',{code,manual:editManualField(p.manual,field,value)});data.projects.find(project=>project.code===code).manual=manual;changes=holdChanges(before,manual);});
 inlineQueues.set(code,work);let saved=false;
 try{await work;saved=true;toast('Saved · '+code+' · '+field.replace('erection.','').replace('submissionDates.',''));noteHoldChanges(code,changes).catch(error=>toast(error.message));}
 catch(error){toast(error.message);try{data=await api('/api/state');}catch{}}
 finally{if(inlineQueues.get(code)===work)inlineQueues.delete(code);if(control?.isConnected)control.disabled=false;if(!inlineQueues.size)rows();}
 return saved;
}
// Hold notes: putting the project or a package on hold asks for a reason; taking it off hold writes a note automatically.
const pkgShort=key=>isPhaseKey(key)?phaseInfo(key).short:pkgLetters[key];
const pkgName=key=>isPhaseKey(key)?phaseInfo(key).name:key;
const holdTag=(key,status)=>key==='risk'?healthLabel(status):pkgShort(key)+' '+(status==='HOLD (A/E)'?'HOLD (A/E)':'HOLD (CEG)');
const resumeTag=(key,from)=>key==='risk'?healthLabel(from)+' removed':pkgShort(key)+' resumed';
function holdChanges(before={},after={}){
 const out=[],add=(key,from,to)=>{if(from!==to&&(isHoldStatus(from)||isHoldStatus(to)))out.push({key,from,to});};
 add('risk',before.risk,after.risk);stages.forEach(s=>add(s,before.erection?.[s],after.erection?.[s]));add('Masters',before.masters,after.masters);add('Production',before.productionStatus,after.productionStatus);
 new Set([...Object.keys(before.phases||{}),...Object.keys(after.phases||{})]).forEach(id=>add(id,phaseStatus(before,id),phaseStatus(after,id)));
 return out;
}
async function postNote(code,text){
 const message=await api('/api/comments',{code,text,requestId:crypto.randomUUID()});
 const p=data.projects.find(x=>x.code===code);if(p)p.lastComment=message;
 if(current?.code===code&&$('#detail').open&&$('#messageStream'))mountProjectMessages(code);
 if(notesCode===code&&$('#notesDialog').open)mountProjectMessages(code,{stream:$('#notesStream'),draft:$('#notesDraft'),button:$('#notesSend'),counter:$('#notesCount')});
 return message;
}
async function noteHoldChanges(code,changes){
 for(const c of changes.filter(c=>isHoldStatus(c.from)&&!isHoldStatus(c.to)))
  await postNote(code,`▶ ${resumeTag(c.key,c.from)} · ${c.key==='risk'?'project back in work':pkgName(c.key)+' back in work'} (now: ${c.key==='risk'?(!c.to||c.to==='Unknown'?'no status':healthLabel(c.to)):statusWord(c.to)})`);
 const holds=changes.filter(c=>isHoldStatus(c.to));if(holds.length)openHoldDialog(code,holds);
}
const tagPattern=/^(HOLD \((?:CEG|Sub|A\/E)\)(?: removed)?|(?:[FHVSMP]|(?:FAB|SUE|SUW)\d) (?:on hold|resumed|HOLD \((?:CEG|A\/E)\)))$/;
function noteTag(tag,resumed){const letter=/^([FHVSMP]|(?:FAB|SUE|SUW)\d) /.exec(tag);return `<span class="note-tag ${resumed?'resumed':'hold'}">${letter?`<span class="pkg-chip tone-${resumed?'blue':'orange'}${letter[1].length>1?' wide':''}">${letter[1]}</span>${esc(tag.slice(letter[1].length+1))}`:esc(tag)}</span>`;}
function noteHtml(text){
 const m=/^(⏸|▶) ([\s\S]*)$/.exec(text||'');if(!m)return esc(text);
 const parts=m[2].split(' · ');let i=0;const tags=[];while(i<parts.length&&tagPattern.test(parts[i]))tags.push(parts[i++]);if(!tags.length)return esc(text);
 return `<span class="note-tags">${tags.map(t=>noteTag(t,m[1]==='▶')).join('')}</span>${esc(parts.slice(i).join(' · '))}`;
}
let holdContext=null;
function openHoldDialog(code,holds){
 const p=data.projects.find(x=>x.code===code);if(!p)return;holdContext={code,tags:holds.map(h=>holdTag(h.key,h.to))};
 $('#holdCode').textContent=`${p.code} · ${p.name}`;$('#holdTitle').textContent=holds.some(h=>h.key==='risk')?'Why is the project on hold?':'Why is this part on hold?';
 $('#holdTags').innerHTML=holdContext.tags.map(t=>noteTag(t,false)).join('');$('#holdReason').value='';
 if(!$('#holdDialog').open)$('#holdDialog').showModal();$('#holdReason').focus();
}
const closeHold=()=>{holdContext=null;$('#holdDialog').close();};
$('#closeHold').onclick=closeHold;$('#skipHold').onclick=closeHold;
$('#holdReason').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#holdForm').requestSubmit();}};
$('#holdForm').onsubmit=async e=>{
 e.preventDefault();const ctx=holdContext,reason=$('#holdReason').value.trim();if(!ctx){closeHold();return;}if(!reason){closeHold();return;}
 $('#saveHold').disabled=true;try{await postNote(ctx.code,`⏸ ${ctx.tags.join(' · ')} · ${reason}`);closeHold();toast('Note added · '+ctx.code);if(page==='schedule')schedulePanel.show(data.projects);}catch(error){toast(error.message);}finally{$('#saveHold').disabled=false;}
};
const inlineDateMenu=document.createElement('div');inlineDateMenu.id='inlineDateMenu';inlineDateMenu.className='inline-date-menu';inlineDateMenu.hidden=true;inlineDateMenu.setAttribute('role','dialog');document.body.append(inlineDateMenu);
function openInlineDate(anchor){
 const code=anchor.dataset.dateCode,key=anchor.dataset.dateKey,p=data.projects.find(project=>project.code===code);
 inlineDateMenu.setAttribute('aria-label',key+' planned submission');
 inlineDateMenu.innerHTML=`<form id="inlineDateForm"><div class="inline-date-heading"><strong>${esc(key)} · planned submission</strong><button type="button" id="closeInlineDate" aria-label="Close date editor">×</button></div><label for="inlineSubmissionDate">${esc(p.code+' · '+p.name)}</label><input id="inlineSubmissionDate" type="date" value="${esc(p.manual.submissionDates[key])}" aria-label="Planned submission date"><div class="inline-date-actions"><button type="button" id="clearInlineDate" class="button">Clear date</button><button type="submit" class="primary">Save date</button></div></form>`;
 inlineDateMenu.hidden=false;const rect=anchor.getBoundingClientRect();inlineDateMenu.style.left=Math.max(12,Math.min(innerWidth-inlineDateMenu.offsetWidth-12,rect.left))+'px';inlineDateMenu.style.top=Math.max(12,Math.min(innerHeight-inlineDateMenu.offsetHeight-12,rect.bottom+8))+'px';
 $('#closeInlineDate').onclick=()=>inlineDateMenu.hidden=true;
 const save=async(value,control)=>{if(await saveInlineField(code,'submissionDates.'+key,value,control))inlineDateMenu.hidden=true;};
 $('#inlineDateForm').onsubmit=event=>{event.preventDefault();save($('#inlineSubmissionDate').value,event.submitter);};$('#clearInlineDate').onclick=event=>save('',event.currentTarget);$('#inlineSubmissionDate').focus();
}
const pkgField=key=>isPhaseKey(key)?'phases.'+key+'.status':key==='Masters'?'masters':key==='Production'?'productionStatus':'erection.'+key;
const pkgDateField=key=>isPhaseKey(key)?'phases.'+key+'.date':'submissionDates.'+key;
const pkgDate=(p,key)=>isPhaseKey(key)?phaseDate(p.manual,key):p.manual.submissionDates[key]||'';
function openPackageMenu(anchor){
 const code=anchor.dataset.pkgCode,key=anchor.dataset.pkgKey,p=data.projects.find(x=>x.code===code),cur=packageStatus(p.manual,key)||'Unknown',info=phaseInfo(key);
 inlineDateMenu.setAttribute('aria-label',pkgName(key)+' package');
 inlineDateMenu.innerHTML=`<form id="pkgForm"><div class="inline-date-heading"><strong>${esc(pkgName(key))}${info?` <small>${esc(info.sectors)}</small>`:''} · ${esc(p.code)}</strong><button type="button" id="closeInlineDate" aria-label="Close">×</button></div><div class="pkg-options" role="radiogroup">${statuses.map(s=>`<label class="pkg-option tone-${statusTone(s)}"><input type="radio" name="pkgStatus" value="${s}" ${s===cur?'checked':''}><span>${s==='Unknown'?'Not set':s==='Not in scope'?'N · Not in scope':s}</span></label>`).join('')}</div><label for="pkgDate">Submittal date</label><input id="pkgDate" type="date" value="${esc(pkgDate(p,key))}"><div class="inline-date-actions"><button type="button" id="clearInlineDate" class="button">Clear date</button><button type="submit" class="primary">Save</button></div></form>`;
 inlineDateMenu.hidden=false;const rect=anchor.getBoundingClientRect();inlineDateMenu.style.left=Math.max(12,Math.min(innerWidth-inlineDateMenu.offsetWidth-12,rect.left))+'px';inlineDateMenu.style.top=Math.max(12,Math.min(innerHeight-inlineDateMenu.offsetHeight-12,rect.bottom+8))+'px';
 $('#closeInlineDate').onclick=()=>inlineDateMenu.hidden=true;$('#clearInlineDate').onclick=()=>{$('#pkgDate').value='';};
 $('#pkgForm').onsubmit=async event=>{event.preventDefault();const status=new FormData(event.target).get('pkgStatus'),date=$('#pkgDate').value;inlineDateMenu.hidden=true;
  if(status!==cur)await saveInlineField(code,pkgField(key),status);if(date!==pkgDate(p,key))await saveInlineField(code,pkgDateField(key),date);};
}
document.addEventListener('click',event=>{if(!inlineDateMenu.hidden&&!inlineDateMenu.contains(event.target)&&!event.target.closest('[data-date-code]'))inlineDateMenu.hidden=true;});
document.addEventListener('keydown',event=>{if(event.key==='Escape')inlineDateMenu.hidden=true;});
const field=(label,name,value,type='text',attrs='')=>`<div class="field"><label for="${name}"><i class="manual-dot"></i>${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value??'')}" ${type==='number'?'min="0" max="1000000" step="1"':''} ${attrs}></div>`;
const select=(label,name,value,options)=>`<div class="field"><label for="${name}"><i class="manual-dot"></i>${label}</label><select class="status-select tone-${statusTone(value)}" id="${name}" name="${name}">${options.map(x=>`<option class="tone-${statusTone(x)}" ${x===value?'selected':''}>${esc(x)}</option>`).join('')}</select></div>`;
const plannedInput=(key,m)=>field('Planned submission','submit'+key,m.submissionDates[key],'date',`aria-label="${key} · planned submission"`);
async function openProject(code,editing=false){
 if(inlineQueues.size)await Promise.allSettled([...inlineQueues.values()]);
 const noteDraft=current?.code===code&&$('#detail').open?$('#messageDraft')?.value||'':'';
 current=data.projects.find(p=>p.code===code);const p=current,m=p.manual,a=p.auto;
 $('#detail').dataset.view=editing?'edit':'info';$('#detailCode').textContent=`${code} / ${editing?'EDIT PROJECT':'PROJECT INFORMATION'}`;$('#detailTitle').textContent=p.name;
 $('#saveProject').hidden=!editing;$('#editProject').hidden=editing;$('#detail').classList.toggle('pv-info',!editing);
 // Information view: layout B+ (project-view.js). Editing keeps the form below.
 if(!editing){$('#detailCode').textContent=code;$('#detailBody').scrollTop=0;if(!$('#detail').open)$('#detail').showModal();await projectView.open(p);return;}
 projectView.hide();
 $('#detailBody').innerHTML=`
  <div class="detail-meta"><span class="team ${a.team==='Tekla'?'tekla':''}">${val(a.team)}</span>${risk(m.risk)}<span>Client <strong>${esc(clientName(p)||'Not set')}</strong></span><span>Started <strong>${date(m.startOverride||a.start)}</strong></span><span>Expected finish <strong>${date(m.expectedFinish)}</strong></span><span class="detail-sync">Updated ${updated(a)}</span></div>
  <div class="detail-metrics"><article><label>Erection hours</label><strong>${fmt(a.hours?.erection)}<small> h</small></strong><span>${memberButton(p,'erection')} contributors</span></article><article><label>Production hours</label><strong>${fmt(productionMinutes(a.hours))}<small> h</small></strong><span>${memberButton(p)} contributors · includes checking</span></article><article><label>Production tickets</label><strong>${ticketButton(p,'total')}</strong><span>Unique elements in Zoho</span></article><article><label>Drawn</label><strong>${ticketButton(p,'drawn')}</strong><span>Completed (remaining)</span></article><article><label>Checked</label><strong>${ticketButton(p,'checked')}</strong><span>Completed (remaining)</span></article><article><label>Submitted</label><strong>${ticketButton(p,'jobUse')}</strong><span>Completed (remaining)</span></article></div>
  <div class="detail-planning"><section class="detail-section detail-erection"><div class="detail-section-heading"><div><span class="detail-kicker">ERECTION</span><h3>Packages & submissions</h3></div><span class="detail-manual"><i class="manual-dot"></i>Your input</span></div><div class="erection-overall-status"><div class="field"><label><i class="auto-dot"></i>Overall erection status · auto</label><span class="status-chip tone-${statusTone(m.erectionStatus||'Unknown')}" title="Calculated from ${customPhases[code]?'the FAB / SUE / SUW phases':'Foundation, Horizontal, Vertical and Stairs'}">${!m.erectionStatus||m.erectionStatus==='Unknown'?'—':esc(m.erectionStatus)}</span></div></div>${customPhases[code]?customPhases[code].map(g=>`<div class="phase-editor-group"><h4>${esc(g.title)}</h4><div class="formgrid phase-grid">${g.items.map(i=>`<div class="package-editor">${select(i.name+' · '+i.sectors,'phase-'+i.id,phaseStatus(m,i.id),statuses)}${field('Planned submission','phasedate-'+i.id,phaseDate(m,i.id),'date',`aria-label="${esc(i.name)} · planned submission"`)}</div>`).join('')}</div></div>`).join(''):`<div class="formgrid four">${stages.map((s,i)=>`<div class="package-editor">${select(s,'stage'+i,m.erection[s],statuses)}${plannedInput(s,m)}</div>`).join('')}</div>`}</section>
  <section class="detail-section detail-forecast"><div class="detail-section-heading"><div><span class="detail-kicker">PRODUCTION</span><h3>Masters & submission</h3></div><span class="detail-manual"><i class="manual-dot"></i>Your input</span></div><div class="formgrid"><div class="package-editor">${select('Production status','productionStatus',m.productionStatus||'Unknown',statuses)}${select('Masters','masters',m.masters,statuses)}${plannedInput('Masters',m)}</div><div class="package-editor"><div class="field source-field"><label><i class="auto-dot"></i>Submitted</label><div class="source-field-value">${ticketButton(p,'jobUse')}</div></div>${plannedInput('Production',m)}</div></div></section></div>
  <section class="detail-section detail-project-fields"><div class="detail-section-heading"><div><span class="detail-kicker">PROJECT DETAILS</span><h3>Client, dates & project health</h3></div></div><div class="detail-fields">${field('Client name','clientOverride',m.clientOverride,'text',`maxlength="255" placeholder="${esc(a.client||'Enter client name')}"`)}${field('Project start / correction','startOverride',m.startOverride,'date')}${field('Expected finish','expectedFinish',m.expectedFinish,'date')}${select('Project health / risk','risk',m.risk,healthStatuses)}</div><p class="detail-caption">Zoho client: ${val(a.client)}. An empty Client name uses the Zoho value.${a.zohoFinish?` Zoho planned finish: ${date(a.zohoFinish)}.`:''}</p></section>
  <section class="detail-section detail-production"><div class="detail-section-heading"><div><span class="detail-kicker">PRODUCTION REGISTER</span><h3>Elements by category</h3></div><button type="button" class="button" data-elements-code="${code}" data-elements-metric="total">Open element register ↗</button></div><div id="detailCategories" aria-live="polite"><p class="detail-empty">Loading production categories…</p></div></section>
  <section class="detail-section detail-files"><div class="detail-section-heading"><div><span class="detail-kicker">PRODUCTION FILES</span><h3>Excel: Production &amp; Plates</h3></div></div><p class="detail-caption">The Production Excel (from Revit) is the list of the project's elements; the Plates Excel lists its embeds. The newest file you add becomes Active, the one before it Outdated.</p><div id="detailFiles" aria-live="polite"><p class="detail-empty">Loading Excel files…</p></div></section>
  <section class="detail-section detail-people-hours"><div class="detail-section-heading"><div><span class="detail-kicker">PEOPLE & HOURS</span><h3>Project contributors</h3></div><button type="button" class="button" data-members-code="${code}" data-members-scope="all">Explore hours ↗</button></div><p class="detail-caption">${a.sourcePeriod?`Task logs: ${date(a.sourcePeriod.from)} – ${date(a.sourcePeriod.to)}. `:''}Hours cover full project history. Contributors are people with recorded time, rather than the current assigned team.</p><div id="detailPeople" aria-live="polite"><p class="detail-empty">Loading contributors…</p></div></section>
  <details id="discovery"><summary>Zoho source details</summary><p>Project ID: ${val(a.zohoId)} · ${val(a.sourceCounts?.tasks)} tasks · ${val(a.sourceCounts?.timeLogs)} time logs. Mapping priority: task-list ID → milestone ID.</p><pre id="discoveryData">Available after a real-data update.</pre></details>
  <section class="detail-notes"><div class="notes-heading"><div><span class="detail-kicker">PROJECT CONVERSATION</span><h3>Notes & next steps</h3></div><span id="messageCount" class="badge"></span></div><div class="project-chat" aria-label="Project notes"><div id="messageStream" class="chat-stream" role="log" aria-live="polite"><div class="chat-empty">Loading messages…</div></div><div class="chat-compose"><textarea id="messageDraft" aria-label="New message" placeholder="Write a project note or the next step…" maxlength="10000" rows="2"></textarea><button type="button" id="sendMessage" class="primary" disabled>Send ↑</button></div><div class="chat-hint">Enter to send · Shift+Enter for a new line · each message is saved with its date</div></div></section>`;
 if(!editing){
  $$('#detailBody .detail-planning input,#detailBody .detail-planning select,#detailBody .detail-fields input,#detailBody .detail-fields select').forEach(input=>{
   const text=document.createElement('span');text.id=input.id;
   if(input.tagName==='SELECT'){text.className='status-chip tone-'+statusTone(input.value);text.textContent=input.value==='Unknown'?'—':input.value;}
   else{text.className='info-field-value';const value=input.id==='clientOverride'?clientName(p):input.id==='startOverride'?m.startOverride||a.start:input.value;text.textContent=input.type==='date'?(value?new Date(value.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'—'):value||'—';}
   input.replaceWith(text);
  });
  $$('#detailBody .detail-manual').forEach(label=>label.innerHTML='<i class="manual-dot"></i>Local status');
 }
 $('#messageDraft').value=noteDraft;
 $$('#detailBody .status-select').forEach(el=>el.onchange=()=>{el.className='status-select tone-'+statusTone(el.value);});
 if(!$('#detail').open)$('#detail').showModal();$('#detailBody').scrollTop=0;
 bindProjectLinks();
 // Order in the information view: metrics → packages & submissions → who worked → … → hours timeline near the bottom.
 if(!editing){$('#detailBody .detail-planning')?.insertAdjacentHTML('afterend','<section class="detail-section detail-charts"><div class="detail-section-heading"><div><span class="detail-kicker">PEOPLE</span><h3>Who worked, and on which days</h3></div></div><div id="detailPeopleDays" class="pc-box"><p class="detail-empty">Loading…</p></div></section>');
  $('#detailBody #discovery')?.insertAdjacentHTML('beforebegin','<section class="detail-section detail-charts"><div class="detail-section-heading"><div><span class="detail-kicker">TIMELINE</span><h3>Erection & Production hours</h3></div></div><div id="detailCombined" class="pc-box"><p class="detail-empty">Loading…</p></div></section>');
  api('/api/schedule?daily=1&code='+encodeURIComponent(code)).then(s=>{if(current?.code!==code||!$('#detailCombined'))return;$('#detailCombined').innerHTML=combinedChart(s.rows);mountPeopleChart($('#detailPeopleDays'),s.rows);$$('#detailBody [data-scroll-end]').forEach(el=>el.scrollLeft=el.scrollWidth);}).catch(e=>{if($('#detailCombined')){$('#detailCombined').innerHTML=$('#detailPeopleDays').innerHTML='<p class="detail-empty">'+esc(e.message)+'</p>';}});}
 // Information view as one large dashboard: work on the left, conversation and registers on the right.
 if(!editing){
  const body=$('#detailBody'),left=document.createElement('div'),right=document.createElement('div');left.className='detail-col detail-col-left';right.className='detail-col detail-col-right';
  const pick=selector=>[...body.querySelectorAll(':scope > '+selector)];
  left.append(...pick('.detail-planning'),...pick('.detail-charts'));
  right.append(...pick('.detail-notes'),...pick('.detail-production'),...pick('.detail-people-hours'),...pick('#discovery'));
  const cols=document.createElement('div');cols.className='detail-columns';cols.append(left,right);body.append(cols);
  body.append(...pick('.detail-files')); // the Excel files block is the last one, full width under both columns
 }
 mountProjectMessages(code);
 loadProjectRegisters({project:p,api,container:$('#detailBody'),formatMinutes:fmt,openCategory:category=>openElements(p,'total',category).catch(error=>toast(error.message))});
 loadElementFiles({project:p,api,container:$('#detailBody'),formatDate:when,canEdit:canWrite('overview'),readFile:readUpload});
 $('#discovery').ontoggle=async e=>{if(e.target.open&&mode==='live')try{$('#discoveryData').textContent=JSON.stringify(await api('/api/discovery?code='+code),null,2);}catch(e){toast(e.message);}};
}
// The same conversation is used inside the project window and in the separate notes window.
async function mountProjectMessages(code,els=null){
 const inNotes=!!els,{stream,draft,button,counter}=els||{stream:$('#messageStream'),draft:$('#messageDraft'),button:$('#sendMessage'),counter:$('#messageCount')};let messages=[],loading=true,sending=false,pending=null;
 const project=data.projects.find(p=>p.code===code);
 const active=()=>inNotes?notesCode===code&&$('#notesDialog').open:current?.code===code&&stream.isConnected;
 const enable=()=>{button.disabled=loading||sending||!draft.value.trim();button.textContent=sending?'Sending…':'Send ↑';};
 const render=()=>{stream.innerHTML=messages.length?messages.map(n=>`<article class="chat-message"><div class="message-author">${esc(n.author==='Ви'?'You':n.author)}${n.source==='legacy'?' · imported earlier note':''}</div><div class="message-text">${noteHtml(n.text)}</div><time datetime="${esc(n.at)}">${esc(new Date(n.at).toLocaleString('en-GB',{timeZone:'Europe/Kyiv',dateStyle:'medium',timeStyle:'short'}))}</time></article>`).join(''):'<div class="chat-empty">Start the project conversation.<br>Each message is saved separately with its date and time.</div>';counter.textContent=String(messages.length);stream.scrollTop=stream.scrollHeight;};
 const send=async()=>{
  const text=draft.value.trim();if(!text)return;
  if(loading)throw Error('The conversation is still loading. Please try again in a moment.');
  if(sending)throw Error('Your message is already being sent.');
  if(!pending||pending.text!==text)pending={text,requestId:crypto.randomUUID()};sending=true;enable();
  try{const message=await api('/api/comments',{code,text,requestId:pending.requestId});if(!active())return;if(!messages.some(n=>n.id===message.id))messages.push(message);if(project)project.lastComment=message;draft.value='';pending=null;render();}
  finally{sending=false;if(active())enable();}
 };
 if(!inNotes)sendProjectMessage=send;button.onclick=()=>send().catch(e=>toast(e.message));draft.oninput=enable;draft.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!button.disabled)send().catch(e=>toast(e.message));}};
 try{const saved=await api('/api/comments?code='+encodeURIComponent(code));if(!active())return;messages=saved;render();}
 catch(e){if(active()){stream.innerHTML='<div class="chat-empty">Could not load the conversation. Close and reopen this project.</div>';toast(e.message);}}
 finally{loading=false;if(active())enable();}
}
$('#detailForm').onsubmit=async e=>{e.preventDefault();if($('#detail').dataset.view!=='edit')return;const f=new FormData(e.target),groups=customPhases[current.code],phases=groups?Object.fromEntries(groups.flatMap(g=>g.items).map(i=>[i.id,{status:f.get('phase-'+i.id)||'Unknown',date:f.get('phasedate-'+i.id)||''}])):undefined,manual={version:current.manual.version,clientOverride:f.get('clientOverride'),submissionDates:Object.fromEntries(submissionKeys.map(s=>[s,f.get('submit'+s)??current.manual.submissionDates[s]??''])),erection:Object.fromEntries(stages.map((s,i)=>[s,f.get('stage'+i)??current.manual.erection[s]])),...(phases?{phases}:{}),masters:f.get('masters'),erectionStatus:f.get('erectionStatus'),productionStatus:f.get('productionStatus'),submitted:current.manual.submitted,startOverride:f.get('startOverride'),expectedFinish:f.get('expectedFinish'),risk:f.get('risk')};const code=current.code,before=current.manual;try{if($('#messageDraft').value.trim())await sendProjectMessage();await api('/api/manual',{code,manual});$('#detail').close();await load();toast('Changes saved · '+mode.toUpperCase());noteHoldChanges(code,holdChanges(before,manual)).catch(error=>toast(error.message));}catch(e){toast(e.message);}};
$('#closeDetail').onclick=()=>$('#detail').close();
var newsPanel=createNewsPanel({api,root:$('#news'),toast,formatDate:x=>new Date(x).toLocaleString('en-GB',{timeZone:'Europe/Kyiv',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})});
var projectView=createProjectView({api,toast,canEdit:()=>canWrite('overview'),formatDate:when,readUpload,
 openElements:(p,metric,category)=>Promise.resolve(openElements(p,metric,category)).catch(e=>toast(e.message)),openMembers:(p,scope)=>Promise.resolve(openMembers(p,scope)).catch(e=>toast(e.message)),
 mountMessages:code=>mountProjectMessages(code),onEdit:()=>openProject(current.code,true)});
$('#detail').addEventListener('close',()=>{if(data&&page==='overview')rows();});
// Minimise the project window (from Project overview, Calendar schedule or Team), as the element window does: it waits as
// it is (tab, scroll, typed edits) in a bar at the bottom while the pages are free to use; a click brings it back.
{const detail=$('#detail'),dock=document.createElement('div');dock.className='window-dock window-dock-project';dock.hidden=true;dock.setAttribute('role','region');dock.setAttribute('aria-label','Minimised project window');
 dock.innerHTML='<button type="button" class="window-dock-open" title="Open the project window again, as you left it"><span class="window-dock-icon" aria-hidden="true">▢</span><span data-dock-text></span></button><button type="button" class="window-dock-close" aria-label="Close the project window" title="Close">×</button>';
 (document.querySelector('#windowDocks')||document.body.appendChild(Object.assign(document.createElement('div'),{id:'windowDocks',className:'window-docks'}))).append(dock);
 $('#minimizeDetail').onclick=()=>{if(!detail.open)return;dock.querySelector('[data-dock-text]').textContent=[$('#detailCode').textContent,$('#detailTitle').textContent].filter(Boolean).join(' · ');detail.close();dock.hidden=false;};
 dock.querySelector('.window-dock-open').onclick=()=>{dock.hidden=true;if(!detail.open)detail.showModal();};
 dock.querySelector('.window-dock-close').onclick=()=>{dock.hidden=true;};
 // Opening any project window (another project too) takes the bar away.
 new MutationObserver(()=>{if(detail.open)dock.hidden=true;}).observe(detail,{attributes:true,attributeFilter:['open']});}
$('#editProject').onclick=()=>openProject(current.code,true);
const eventGroups={changes:'manual,comment,status-comment,category-status,forecast,assignment,timeoff,holiday,backup,import,error',updates:'sync,sync-summary',all:''};let eventGroup='changes',eventItems=[];
const eventText=e=>{if(e.kind==='manual')return `<details><summary>Before and after values</summary><pre>${esc(JSON.stringify(JSON.parse(e.message),null,2))}</pre></details>`;if(['assignment','timeoff','holiday'].includes(e.kind)){try{const m=JSON.parse(e.message),x=m.after||m.before||{},what=e.kind==='holiday'?`Holiday ${x.day} · ${x.name}`:e.kind==='timeoff'?`Time off · ${x.person} · ${x.kind} ${x.start} → ${x.end}`:`Assignment · ${x.person} · ${x.code} ${x.workKey} · ${x.start} → ${x.end} · ${x.load}%`;return `<span>${esc(m.action)}: ${esc(what)}</span>`;}catch{}}if(e.kind==='forecast'){try{const f=JSON.parse(e.message),p=x=>x?x.start+' → '+x.end:'not set';return `<span>${esc(f.section)} forecast: ${esc(p(f.before))} → ${esc(p(f.after))}</span>`;}catch{}}return `<span>${esc(e.message.replace(/^Додано примітку #/,'Added note #'))}</span>`;};
function renderEvents(){$('#events').innerHTML=eventItems.length?eventItems.map(e=>`<article class="event"><time>${when(e.at)}</time><p>${esc(e.code||'Portfolio')} · ${esc(e.kind)}${e.actor?' · <b>'+esc(e.actor.replace(/ <.*>$/,''))+'</b>':''}</p>${eventText(e)}</article>`).join(''):'<div class="empty">Nothing recorded in this view yet.</div>';$('#eventsMore').hidden=eventItems.length===0||eventItems.length%100!==0;$$('#eventFilter button').forEach(b=>b.classList.toggle('selected',b.dataset.events===eventGroup));}
async function events(more=false){try{const kind=eventGroups[eventGroup],before=more&&eventItems.length?eventItems.at(-1).id:0,rows=await api('/api/events?limit=100'+(kind?'&kind='+kind:'')+(before?'&before='+before:''));eventItems=more?eventItems.concat(rows):rows;renderEvents();}catch(e){toast(e.message);}}
$$('#eventFilter button').forEach(b=>b.onclick=()=>{eventGroup=b.dataset.events;events();});$('#eventsMore').onclick=()=>events(true);
function showPage(p){if(data&&!tabOpen(p))p=firstOpen();page=p;{const ro=!!data&&['overview','schedule','team'].includes(p)&&!canWrite(p)&&data.user?.role!=='Viewer';document.body.classList.toggle('view-only-tab',ro);let note=$('#viewOnlyNote');if(!note&&$('.head-title')){note=document.createElement('span');note.id='viewOnlyNote';note.className='view-only-note';note.textContent='👁 View only';note.title='You can look at this tab but not change it. Ask the administrator if you need to edit.';$('.head-title').append(note);}}document.body.classList.toggle('page-schedule',p==='schedule');document.body.classList.toggle('page-overview',p==='overview');document.body.classList.toggle('page-team',p==='team');document.body.classList.toggle('page-dialogs',p==='dialogs');dialogsPanel.hide();if(p==='dialogs')dialogsPanel.show();['overview','schedule','team','timesheet','dialogs','news','activity','connection','access'].forEach(x=>$('#'+x).hidden=x!==p);if(p==='timesheet')timesheetPanel.show();$$('.nav').forEach(el=>el.classList.toggle('active',el.dataset.page===p));$('#crumb').textContent={overview:'Projects',schedule:'Planning',team:'Planning',timesheet:'Planning',dialogs:'Communication',news:'Production',activity:'History',connection:'Settings',access:'Settings'}[p];$('#headTitle').textContent={overview:'Project overview',schedule:'Calendar schedule',team:'Team',timesheet:'Timesheet',dialogs:'Messages',news:'Activity',activity:'Activity log',connection:'Zoho connection',access:'Users & access'}[p];if(p!=='dialogs'){$('#headCount').hidden=true;$('#taskListBtn').hidden=true;}$('#pageTitle').textContent={overview:'Projects under control.',schedule:'A timeline you can move.',team:'Who works on what.',dialogs:'Channels, direct messages, problems and input data.',news:'Drawings saved and checked, and who did it.',activity:'Every decision, recorded.',connection:'Data from the source.',access:'Who sees what.'}[p];setTableFocus(p==='overview'&&focusPreference,false);if(p==='activity')events();if(p==='news')newsPanel.show();if(p==='access')accessPanel.show();if(p==='schedule'&&data)schedulePanel.show(data.projects);if(p==='team'&&data)teamPanel.show(true);const query=new URLSearchParams(location.search);p==='overview'?query.delete('tab'):query.set('tab',p);history.replaceState({},'', '/'+(query.size?'?'+query:''));}
// A page, the project window or the element window in a browser window of its own (public/new-window.js).
const openApart=target=>{const ok=openWindow(target);if(!ok)toast('The browser blocked the new window. Allow pop-ups for CEG One and try again.');return ok;};
$$('.nav').forEach(el=>onNavClick(el,()=>showPage(el.dataset.page),()=>openApart({page:el.dataset.page})));
$('#popPage').onclick=()=>openApart({page});
// It closes here once it is open there, unless something is typed and not sent.
$('#popDetail').onclick=()=>{if(openApart({code:current.code})&&![...$('#detail').querySelectorAll('textarea')].some(t=>t.value!==t.defaultValue))$('#detail').close();};
// Status filter as plain clickable words next to search; several can be active at once. The header counters share the same selection.
const statusWordList=['On track','At risk','On hold','HOLD (Sub)','HOLD (A/E)','Blocked','Complete','Unknown'];
function renderStatusFilter(){
 if($('#statusWords'))$('#statusWords').innerHTML=`<button type="button" class="status-word all${selectedStatuses.size?'':' selected'}" data-status-word="" aria-pressed="${!selectedStatuses.size}">All</button>`+statusWordList.map(s=>`<button type="button" class="status-word tone-${statusTone(s)}${selectedStatuses.has(s)?' selected':''}" data-status-word="${s}" aria-pressed="${selectedStatuses.has(s)}">${s==='Unknown'?'No status':esc(healthLabel(s))}</button>`).join('');
 $$('[data-status-word]').forEach(b=>b.onclick=()=>{const s=b.dataset.statusWord;if(!s)selectedStatuses.clear();else if(selectedStatuses.has(s))selectedStatuses.delete(s);else selectedStatuses.add(s);renderStatusFilter();if(data)rows();});
 $$('[data-count-status]').forEach(b=>{const s=b.dataset.countStatus;const on=s?selectedStatuses.has(s):!selectedStatuses.size;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));b.title=s?(on?'Remove '+b.textContent.replace(/^\d+/,'')+' from the filter':'Add '+b.textContent.replace(/^\d+/,'')+' to the filter'):'Show all projects';});
 $('#statusPicks').hidden=true;
}
$('#search').oninput=rows;
$$('[data-team]').forEach(el=>el.onclick=()=>{team=el.dataset.team;$$('[data-team]').forEach(e=>e.classList.toggle('selected',e===el));rows();});
$$('[data-view]').forEach(el=>el.onclick=()=>{view=el.dataset.view;$$('[data-view]').forEach(e=>e.classList.toggle('selected',e===el));$('.tablewrap').scrollLeft=0;$('.tablewrap').scrollTop=0;rows();});
let syncing=false;
$('#modeBadge').onclick=()=>{if(!syncing&&data)doSync();};
async function doSync(full=false){if(mode==='live'&&!data.connected){showPage('connection');return;}const b=$('#sync');b.disabled=true;b.textContent='Updating…';syncing=true;$('#modeBadge').textContent='⇄ SYNCING…';$('#modeBadge').disabled=true;$('#lastSync').innerHTML='<i class="sync-dot busy"></i>Syncing with Zoho…';try{const r=await api('/api/sync',{full});toast(r.demo?r.message:`Updated ${r.ok}/${r.total} projects. ${r.ok<r.total?'See the activity log for errors.':''}`);await load();}catch(e){toast(e.message);}finally{syncing=false;b.disabled=false;b.textContent=mode==='live'&&!data.connected?'Connect Zoho':'⇄ Update from Zoho';if(data)render();}}
$('#sync').onclick=()=>doSync();
let focusPreference=false;try{focusPreference=localStorage.getItem('ceg-table-focus')==='true';}catch{}
function setTableFocus(active,persist=true){document.body.classList.toggle('table-focus',active);$('#tableFocus').textContent=active?'↙ Exit focus':'⤢ Expand table';$('#tableFocus').setAttribute('aria-pressed',String(active));if(persist){focusPreference=active;try{localStorage.setItem('ceg-table-focus',String(active));}catch{}}}
$('#printTable').onclick=()=>{
 // Header for the paper copy: what is shown and with which filters. The table itself is already filtered.
 const bits=[],team=$('#teams .selected')?.textContent.trim(),q=$('#search').value.trim(),view=$('.viewtabs .selected'),picks=[...document.querySelectorAll('#statusPicks:not([hidden]) *, #columnFilterPicks:not([hidden]) *')].filter(x=>!x.children.length&&x.textContent.trim()).map(x=>x.textContent.trim().replace(/\s*[×✕]$/,''));
 if(team&&$('#teams .selected')?.dataset.team)bits.push('Team: '+team);if(q)bits.push('Search: “'+q+'”');if(picks.length)bits.push('Filters: '+[...new Set(picks)].join(', '));
 $('#printHead').textContent='Project portfolio · '+($('#rowcount').textContent.split(' · ')[0]||'')+' · '+(view?view.textContent.trim()+' view':'')+' · '+new Date().toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})+(bits.length?' — '+bits.join(' · '):'');
 const t=document.querySelector('.tablewrap table');t.style.removeProperty('--pz');document.documentElement.style.setProperty('--pz',String(Math.max(.3,Math.min(1,1030/Math.max(1,t.scrollWidth))).toFixed(3)));
 window.print();};
window.addEventListener('afterprint',()=>document.documentElement.style.removeProperty('--pz'));
$('#tableFocus').onclick=()=>setTableFocus(!document.body.classList.contains('table-focus'));
setTableFocus(focusPreference,false);renderStatusFilter();
$('#search').value=new URLSearchParams(location.search).get('project')||'';
// Moving PDFs on the projects share is for Admin (the single-PC version has no sign-in: the person at the PC may).
// ＋ Project: a project not in Zoho (public/manual-project-dialog.js); after saving, the list is read again.
const openManualProject=createManualProjectDialog({api,toast,onSaved:()=>load()});
$('#addProject').onclick=()=>openManualProject(null);
// Tabs of the element window each person pinned to the left bar (public/pin-rail.js).
const pinRail=createPinRail({api,container:()=>$('#navPins'),projects:()=>data?.projects||[],open:(p,tab)=>openElements(p,'total','','',{tab}).catch(e=>toast(e.message)),openApart:pin=>openApart({code:pin.code,view:pin.tab})});
const elementOptions={api,pins:pinRail,readFile:readUpload,openApart:target=>openApart(target),getMode:()=>mode,formatDate:when,onOpenChat:v=>dialogsPanel.openConversation(v),canMove:()=>!data?.user||data.user.role==='Admin',isAdmin:()=>!data?.user||data.user.role==='Admin',canEdit:()=>canWrite('overview'),openOverlay:createPdfOverlay({formatDate:when,api})};
const openElements=createElementDialog(elementOptions);
const tsSummary=createTimesheetSummary({api,container:()=>$('#tsSummary'),toast});
const prodTables=createProductionTables({api,container:()=>$('#prodTables'),makeWindow:host=>createElementDialog({...elementOptions,host}),savedTab:()=>data?.prefs?.productionTab||null});
const openMembers=createMembersDialog({api,formatDate:when,formatDay:date,formatMinutes:fmt,openReal:()=>{showPage('connection');}});
const tableControls=createTableControls({getProjects:()=>data?.projects||[],getView:()=>view,onChange:()=>{$('.tablewrap').scrollTop=0;rows();}});
tableControls.reset();
// Project overview keeps each person's view, team, status filter, column filters and sort on the server, so they stay
// after a reload, a new version of the app or on another computer. Restored once, at the first load; the search box is
// not kept. Saved a moment after the last change, only when something really changed.
let overviewRestored=false,overviewSaved='',overviewTimer=null;
function overviewState(){return {view,team,statuses:[...selectedStatuses].sort(),table:tableControls.state()};}
function restoreOverview(p){
 if(!p||typeof p!=='object')return;
 if($$('[data-view]').some(e=>e.dataset.view===p.view)){view=p.view;$$('[data-view]').forEach(e=>e.classList.toggle('selected',e.dataset.view===view));}
 if(typeof p.team==='string'&&$$('[data-team]').some(e=>e.dataset.team===p.team)){team=p.team;$$('[data-team]').forEach(e=>e.classList.toggle('selected',e.dataset.team===team));}
 if(Array.isArray(p.statuses)){selectedStatuses.clear();p.statuses.filter(s=>statusWordList.includes(s)).forEach(s=>selectedStatuses.add(s));renderStatusFilter();}
 tableControls.restore(p.table);overviewSaved=JSON.stringify(overviewState());
}
function saveOverview(){
 if(!overviewRestored)return;const json=JSON.stringify(overviewState());if(json===overviewSaved)return;
 clearTimeout(overviewTimer);overviewTimer=setTimeout(()=>{api('/api/prefs',{key:'overview',value:JSON.parse(json)}).then(()=>{overviewSaved=json;}).catch(()=>{});},800);
}
const renderConnection=createConnectionPanel({api,load,toast,formatDate:when});
const accessPanel=createAccessPanel({root:$('#accessList'),api,toast,formatDate:when});
const schedulePanel=createSchedulePanel({root:$('#schedule'),api,toast,openNotes:code=>openNotes(code).catch(error=>toast(error.message)),noteText:noteHtml,healthLabel,onStatusSaved:(code,before,after)=>noteHoldChanges(code,holdChanges(before,after)).catch(error=>toast(error.message))});
const myTeam=createMyTeam({api,toast,onChange:()=>{if(page==='team')teamPanel.reload();}});
{const b=$('#myTeamOpen');if(b)b.onclick=()=>myTeam.open().catch(e=>toast(e.message));}
const timesheetPanel=createTimesheetPanel({root:$('#timesheet'),api,toast,projects:()=>data?.projects||[]});
// A running timer shows on the left bar's Timesheet button from the start, whatever tab is open.
{const peekTimer=()=>data?timesheetPanel.peek():setTimeout(peekTimer,1000);setTimeout(peekTimer,1000);}
const teamPanel=createTeamPanel({root:$('#team'),api,toast,canEdit:()=>canWrite('team'),isAdmin:()=>!data?.user||data.user.role==='Admin',onMine:()=>myTeam.open()});
var openFromChat=code=>{showPage('overview');openProject(code);},dialogsCore=createDialogs({api,projects:()=>data?.projects||[],onOpenProject:openFromChat,rootSelector:'#chatDialogs',onUser:()=>dialogsPanel.userChanged()}),dialogsPanel=createChat({api,projects:()=>data?.projects||[],core:dialogsCore,onOpenProject:openFromChat,onOpenPlanning:code=>{teamPanel.showProject(code);showPage('team');},onOpenElements:(code,channelName)=>{const p=(data?.projects||[]).find(x=>x.code===code);if(p)openElements(p,'total','',channelName).catch(e=>toast(e.message));},onOpenTicket:(code,mark)=>{const p=(data?.projects||[]).find(x=>x.code===code);if(p)openElements(p,'total','','',{search:mark}).catch(e=>toast(e.message));else toast('Project '+code+' is not in the list');}});
const requestedPage=new URLSearchParams(location.search).get('tab');if(['connection','activity','news','schedule','team','timesheet','dialogs','access'].includes(requestedPage))showPage(requestedPage);
// Pop-up notifications open the issue or the conversation they are about.
const notifier=createNotifier({api,quiet:()=>data?.me?.status==='dnd',onOpen:open=>{if(open?.issue)dialogsPanel.openIssue(open.issue);else if(open?.chat)dialogsPanel.openConversation(open.chat);else if(open?.tickets&&tabOpen('dialogs'))showPage('dialogs');else if(open?.timesheet&&tabOpen('timesheet'))showPage('timesheet');}});
// This window was opened for one project or one tab of its elements: that fills it, without − and × (the browser window
// has its own). Once it closes anyway (a link to Chat…), this is CEG One as usual.
const ownWindow=readWindow(location.search);
async function openAsked(){
 const {own,code,view,category}=ownWindow;if(!code)return;
 const p=data.projects.find(x=>String(x.code)===code);if(!p){toast('Project '+code+' is not in the list');return;}
 const d=view?$('#elementDialog'):$('#detail');if(own){d.classList.add('own-window');document.title=code+' · '+p.name;}
 const keep=e=>{if(e.target===d)e.preventDefault();};d.addEventListener('cancel',keep);
 d.addEventListener('close',()=>{d.removeEventListener('cancel',keep);d.classList.remove('own-window');document.title='CEG One 1.1';
  const q=new URLSearchParams(location.search);for(const k of ['open','view','cat'])q.delete(k);history.replaceState({},'','/'+(q.size?'?'+q:''));},{once:true});
 if(view)await openElements(p,'total',category,'',{tab:view});else await openProject(code);
}
// One window shows the pop-up notifications: the first one, or this one when the window it came from is closed.
function startNotifier(){if(ownWindow.own&&window.opener&&!window.opener.closed){setTimeout(startNotifier,15000);return;}return notifier.start();}
load().then(()=>{beat();return dialogsPanel.init(showPage);}).then(()=>{openAsked().catch(e=>toast(e.message));return startNotifier();}).catch(e=>toast('Could not load data: '+e.message));
setInterval(()=>{if(!schedulePanel.isInteracting()&&!teamPanel.isInteracting()&&!$('#detail').open&&!$('#holdDialog').open&&!$('#notesDialog').open&&!inlineQueues.size&&inlineDateMenu.hidden&&!document.activeElement?.matches('.status-inline'))load().catch(()=>{});},15000);
