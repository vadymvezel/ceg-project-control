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

// The ⚠ beside the PDF status in the element list; nothing when no remark is open.
export const auditFlagHtml=(mark,a)=>a?.open?` <button type="button" class="pdf-dup audit-flag" data-mark-card="${esc(mark)}" title="${a.open} of ${a.total} audit remarks are not closed — click to see them">⚠ Audit: ${a.open} open</button>`:'';

const lineOf=i=>({closed:`Closed · audit confirmed, ${when(i.okAt)}`,waiting:`Waiting for audit · ${i.doneName||i.doneBy}, ${when(i.doneAt)}`,confirmed:'Audit confirmed · waiting for the employee',returned:'Returned · still not fixed',open:'Open'})[auditState(i)];
// The Audit column of the card: the last check and its remarks.
export function auditHtml(a){
 const items=a?.items||[],last=a?.checks?.at(-1);
 if(!last)return '<h4>Audit</h4><p class="mh-empty">No audit of this mark yet.</p>';
 const open=openCount(items);
 return `<h4>Audit <span class="ma-count${open?'':' ok'}">${items.length?open?`⚠ ${open} open`:'✓ all closed':'✓ no remarks'}</span></h4>
 <p class="mh-note">Audit · check ${last.no} · ${when(last.at)}${last.file?' · '+esc(last.file.split('/').slice(-2).join('/')):''}</p>
 ${items.length?`<div class="ma-row ma-heads"><span>Remark</span><span>Employee</span><span>Audit</span></div>`:''}${items.map((i,n)=>{const s=auditState(i);
  return `<div class="ma-row ma-${s}"><div><span class="ma-text">${n+1}. ${esc(i.text)}</span><small class="ma-line">${[i.place,lineOf(i)].filter(Boolean).map(esc).join(' · ')}</small>${i.note?`<small>Employee: ${esc(i.note)}</small>`:''}${i.reply?`<small>Audit: ${esc(i.reply)}</small>`:''}${i.done||i.ok?'':`<button type="button" class="ma-why" data-audit-why="${i.id}" title="Tick it with the reason why the drawing is right; the next audit reads it">Not a mistake…</button>`}</div>
  <label><input type="checkbox" data-audit-tick="${i.id}" ${i.done?'checked':''} ${s==='closed'?'disabled':''} aria-label="Employee: remark ${n+1} is fixed"></label><label><input type="checkbox" class="ma-ok" disabled ${i.ok?'checked':''} aria-label="Audit: remark ${n+1} is confirmed"></label></div>`;}).join('')}
 <p class="talk-error" role="alert" data-audit-error></p>`;
}

// Messages (the chat comments on the mark) and its note.
export function talkHtml(mark,comments=[],note=null){
 return `<h4>Messages and notes</h4>${comments.length?comments.map(c=>`<div class="ma-msg"><small>${esc(c.byName||c.by)} · ${when(c.at)}</small><span>${esc(c.text)}</span></div>`).join(''):'<p class="mh-empty">No messages yet.</p>'}
 <form data-card-message><textarea rows="2" maxlength="3500" aria-label="Message on ${esc(mark)}" placeholder="Write a message (goes to the chat)"></textarea><button class="tool-button">Send to chat</button></form>
 <form data-card-note><small>Note${note?` · ${esc(note.byName||note.by)} · ${when(note.at)}`:' (stays on the mark)'}</small><textarea rows="3" maxlength="2000" aria-label="Note on ${esc(mark)}" placeholder="Add a note">${esc(note?.note||'')}</textarea><button class="tool-button">Save note</button></form>
 <p class="talk-error" role="alert" data-talk-error></p>`;
}
