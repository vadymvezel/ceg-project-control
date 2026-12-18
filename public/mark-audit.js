// Audit of a mark: the remarks of a drawing check, each with two ticks. The employee ticks what they fixed (or says why it
// is not a mistake); the next audit confirms it. A remark is closed only with both ticks. Shared by the server
// (mark-audit.mjs) and the browser (the ⚠ in the element list and the Audit column of a mark's card).
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
// "16.12.26 14:20", in the reader's own time zone.
export const when=at=>{const d=new Date(at||'');return isNaN(d)?'':`${pad(d.getDate())}.${pad(d.getMonth()+1)}.${pad(d.getFullYear()%100)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;};

export const TEXT_MAX=500,ITEMS_MAX=50;
// closed: both ticks; waiting: fixed, the audit has not looked yet; confirmed: the audit found it fixed, the employee has
// not ticked; returned: ticked, but the audit found it is still there; open: nobody ticked.
export const auditState=i=>i.done&&i.ok?'closed':i.ok?'confirmed':i.done?'waiting':i.returned?'returned':'open';
export const openCount=items=>(items||[]).filter(i=>auditState(i)!=='closed').length;
// Fixed by the employee, the audit has not looked yet (part of openCount).
export const fixedCount=items=>(items||[]).filter(i=>auditState(i)==='waiting').length;
// The values of the list's filter for a mark: Audit open (a remark nobody fixed, or a plate in another version), Audit fixed
// (fixed, waiting for the audit), Audit closed (every remark closed), Plate version.
export const auditFilterValues=a=>!a?[]:[...((a.open||0)-(a.fixed||0)+(a.plates||0)>0?['Audit open']:[]),...(a.fixed?['Audit fixed']:[]),...(a.total&&!a.open?['Audit closed']:[]),...(a.plates?['Plate version']:[])];

const text=(v,what)=>{const t=String(v??'').trim();if(t.length>TEXT_MAX)throw Error(`${what} is longer than ${TEXT_MAX} characters`);return t;};
// What an audit brings: verdicts on every remark still open ({id, ok, reply}) and new remarks ({text, place}).
// items: the remarks of the mark now. Returns the cleaned audit or throws what is wrong with it.
export function checkAudit(input,items=[]){
 const verdicts=[],seen=new Set(),byId=new Map(items.map(i=>[Number(i.id),i]));
 for(const v of input?.items||[]){const id=Number(v?.id);if(!byId.has(id))throw Error(`Remark ${v?.id} is not on this mark`);if(seen.has(id))throw Error(`Remark ${id} is given twice`);
  if(typeof v.ok!=='boolean')throw Error(`Remark ${id}: ok must be true or false`);seen.add(id);verdicts.push({id,ok:v.ok,reply:text(v.reply,'A reply')});}
 const missed=items.filter(i=>auditState(i)!=='closed'&&!seen.has(Number(i.id)));
 if(missed.length)throw Error(`Say ok true or false for every open remark; missing: ${missed.map(i=>i.id).join(', ')}`);
 const add=(input?.add||[]).map(a=>{const t=text(a?.text,'A remark');if(!t)throw Error('A remark has no text');return {text:t,place:text(a?.place,'A place').slice(0,120)};});
 if(items.length+add.length>ITEMS_MAX)throw Error(`At most ${ITEMS_MAX} remarks on one mark`);
 return {verdicts,add,file:String(input?.file??'').trim().slice(0,300)};
}

// What is open on a mark in the list: its remarks and its plates in a wrong version.
export const auditOpen=a=>(a?.open||0)+(a?.plates||0);
const platesWord=n=>`${n} plate${n===1?' is':'s are'} in another version than the plates list`;

// The ⚠ beside the PDF status in the element list; nothing when no remark is open.
export const auditFlagHtml=(mark,a)=>auditOpen(a)?` <button type="button" class="pdf-dup audit-flag" data-mark-card="${esc(mark)}" title="${[a.open?`${a.open} of ${a.total} audit remarks are not closed`:'',a.plates?platesWord(a.plates):''].filter(Boolean).join('; ')} — click to see them">⚠ Audit: ${auditOpen(a)} open</button>`:'';

// The same for a closed group of the list (a Type): how many of its marks have open remarks. audits: {mark: {open}}.
// It opens the group like its arrow does; on a mark's own row the ⚠ of the mark opens the card instead.
export function auditGroupHtml(key,marks,audits){
 const open=[...new Set(marks)].filter(m=>auditOpen(audits?.[m])),n=open.reduce((a,m)=>a+auditOpen(audits[m]),0);
 return n?` <button type="button" class="pdf-dup audit-flag" data-tree="${esc(key)}" title="Open audit remarks: ${esc(open.slice(0,12).join(', '))}${open.length>12?` and ${open.length-12} more`:''} — click to open or close the group">⚠ Audit: ${n} open on ${open.length} mark${open.length===1?'':'s'}</button>`:'';
}

// A task for the person's own Revit (revit-tasks.mjs). Stored: waiting, taken, done, failed, cancelled. Shown also: expired
// (no Revit took it within an hour: it is no longer given out) and lost (taken, no answer within 30 minutes).
export const REVIT_ACTIVE=['waiting','taken'],REVIT_WAIT_MIN=60,REVIT_WORK_MIN=30;
export function revitState(t,now=new Date()){const age=at=>(now-new Date(at))/60000;
 if(t?.state==='waiting'&&age(t.createdAt)>REVIT_WAIT_MIN)return 'expired';
 if(t?.state==='taken'&&age(t.takenAt)>REVIT_WORK_MIN)return 'lost';
 return t?.state||'';}
// Under the plates to update: the button that sends them to the person's Revit, or how the task sent is going.
export function revitHtml(t){const active=REVIT_ACTIVE.includes(t?.state);
 const line={waiting:`Sent to your Revit · ${when(t?.createdAt)} · waiting for the CEG plugin to take it`,taken:`Revit is updating the plates · since ${when(t?.takenAt)}`,
  done:`Revit updated the plates · ${when(t?.doneAt)}${t?.message?' · '+t.message:''} — this closes when the model is saved`,failed:`Revit could not update them · ${when(t?.doneAt)}${t?.message?' · '+t.message:''}`,
  expired:'No Revit took it within an hour: open the model in Revit with the CEG plugin and send it again',lost:`Revit took it ${when(t?.takenAt)} and did not answer`}[t?.state];
 return `<p class="ma-revit${t?' ma-revit-'+t.state:''}">${line?`<span>${esc(line)}</span>`:''}${active?`<button type="button" class="tool-button" data-revit-cancel="${t.id}">Cancel</button>`:`<button type="button" class="tool-button" data-revit-plates title="Your own Revit, with the CEG plugin and this model open, changes these plates to the versions of the plates list">${t&&t.state!=='cancelled'?'Send to Revit again':'Update in Revit'}</button>`}</p>`;}

const lineOf=i=>({closed:`Closed · audit confirmed, ${when(i.okAt)}`,waiting:`Waiting for audit · ${i.doneName||i.doneBy}, ${when(i.doneAt)}`,confirmed:'Audit confirmed · tick Fixed to close',returned:'Returned · still not fixed',open:'Open'})[auditState(i)];
// The plates of the structure against the plates list. No ticks: it closes by itself when the model is saved with the right one.
// In the heading of the Audit: Plates ✓ when every plate of the model is in the version of the plates list, ⚠ when not,
// grey when the mark has no PLATES VERSION file yet. Details below only when something is wrong.
function platesBadge(p){
 if(!p)return ` <span class="ma-count ma-pl none" title="No PLATES VERSION file of this mark yet: its plates are not checked">Plates –</span>`;
 const n=p.bad.length,tip=p.error?'The PLATES VERSION file could not be read':n?`${n} plate${n===1?' is':'s are'} in another version than the plates list`:`All ${p.same} plates with a version match the plates list`;
 return ` <span class="ma-count ma-pl${n||p.error?'':' ok'}" title="${esc(tip)} · ${esc(p.file)}, ${when(p.at)} · ${esc(p.list)}">${n||p.error?`Plates ⚠ ${p.error?'not read':n}`:'Plates ✓'}</span>`;}
function platesHtml(p,revit){if(!p||!p.bad.length&&!p.error&&!p.unlisted.length)return '';const n=p.bad.length,from=`${esc(p.file)} · ${when(p.at)}`;
 return `<h4 class="ma-plates">Plate versions <span class="ma-count${n||p.error?'':' ok'}">${p.error?'⚠ not read':n?`⚠ ${n} to update`:`✓ ${p.same} match`}</span></h4><p class="mh-note" title="${esc(p.folder)}">Model: ${from} · compared with ${esc(p.list)}</p>`
  +(p.error?`<p class="mh-empty">The file could not be read: ${esc(p.error)}</p>`:'')
  +p.bad.map(b=>`<div class="ma-plate"><b>${esc(b.mark)}</b> is ${b.model?esc(b.model):'without a version'} in the model, the plates list has <b>${esc(b.list)}</b>${b.count?` <small>${b.count} pcs</small>`:''}</div>`).join('')
  +(n?'<p class="mh-note">Update the plates in the Revit model and save it: this closes by itself.</p>'+revitHtml(revit):'')
  +(p.unlisted.length?`<p class="mh-note">Not compared, no version in the plates list: ${p.unlisted.map(esc).join(', ')}</p>`:'');}
// The Audit column of the card: the last check and its remarks, then the versions of the plates.
export const auditHtml=a=>remarksHtml(a,platesBadge(a?.plates))+platesHtml(a?.plates,a?.revit);
function remarksHtml(a,badge=''){
 const items=a?.items||[],last=a?.checks?.at(-1);
 if(!last)return `<h4>Audit${badge}</h4><p class="mh-empty">No audit of this mark yet.</p>`;
 const open=openCount(items);
 return `<h4>Audit${badge} <span class="ma-count${open?'':' ok'}">${items.length?open?`⚠ ${open} open`:'✓ all closed':'✓ no remarks'}</span></h4>
 <p class="mh-note">Audit · check ${last.no} · ${when(last.at)}${last.file?' · '+esc(last.file.split('/').slice(-2).join('/')):''}</p>
 ${items.length?`<div class="ma-row ma-heads"><span>Remark</span><span>Fixed</span><span>Audit</span></div>`:''}${items.map((i,n)=>{const s=auditState(i);
  return `<div class="ma-row ma-${s}"><div><span class="ma-text">${n+1}. ${esc(i.text)}</span><small class="ma-line">${[i.place,lineOf(i)].filter(Boolean).map(esc).join(' · ')}</small>${i.note?`<small>Not a mistake: ${esc(i.note)}</small>`:''}${i.reply?`<small>Audit: ${esc(i.reply)}</small>`:''}${i.done||i.ok?'':`<button type="button" class="ma-why" data-audit-why="${i.id}" title="Tick it with the reason why the drawing is right; the next audit reads it">Not a mistake…</button>`}</div>
  <label><input type="checkbox" data-audit-tick="${i.id}" ${i.done?'checked':''} ${s==='closed'?'disabled':''} aria-label="Fixed: remark ${n+1}"></label><label><input type="checkbox" class="ma-ok" disabled ${i.ok?'checked':''} aria-label="Audit: remark ${n+1} is confirmed"></label></div>`;}).join('')}
 <p class="talk-error" role="alert" data-audit-error></p>`;
}

// Messages (the chat comments on the mark) and its notes, as one conversation by time; the newest at the bottom, beside the
// box to write in. notes: {list} of element-notes.mjs.
export function talkHtml(mark,comments=[],notes=null){
 const all=[...comments.map(c=>({...c,tag:'chat'})),...(notes?.list||[]).map(n=>({...n,tag:n.kind==='note'?'note':n.kind}))].sort((a,b)=>String(a.at).localeCompare(String(b.at)));
 return `<h4>Messages and notes</h4>${all.length?`<div class="ma-talk" data-talk-list>${all.map(c=>`<div class="ma-msg ma-msg-${c.tag}"><small>${esc(c.byName||c.by)} · ${when(c.at)} · ${c.tag==='chat'?'chat':'note'}${c.mine&&c.tag==='note'?` <button type="button" data-note-delete="${c.id}" title="Delete my note" aria-label="Delete my note">×</button>`:''}</small><span>${esc(c.text)}</span></div>`).join('')}</div>`:'<p class="mh-empty">No messages or notes yet.</p>'}
 <form data-card-talk><textarea rows="3" maxlength="2000" aria-label="Note or message on ${esc(mark)}" placeholder="Write a note (stays on the mark) or a message to the chat"></textarea><span><button class="tool-button" value="note">Save note</button> <button class="tool-button" value="chat">Send to chat</button></span></form>
 <p class="talk-error" role="alert" data-talk-error></p>`;
}
