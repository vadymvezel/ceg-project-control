// "My e-mail, birthday & time off": everyone sets their own e-mail, birthday (day and month) and adds, changes or removes their own
// vacation, sick leave or day off — whatever their role or Team access. Opened from the profile menu and Team → Month.
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const kinds=['Vacation','Sick leave','Day off','Other'];
const dm=b=>b?b.slice(3)+'.'+b.slice(0,2):'';
const label=d=>{const [y,m,dd]=String(d).split('-');return `${+dd}.${m}.${y}`;};

export function createMyTeam({api,toast,onChange=()=>{}}){
 let dialog=null,mine=null,editing=null;
 function ensure(){if(dialog)return dialog;dialog=document.createElement('dialog');dialog.className='my-team';dialog.setAttribute('aria-label','My e-mail, birthday and time off');document.body.append(dialog);
  dialog.addEventListener('click',onClick);dialog.addEventListener('change',e=>{if(e.target.id==='mtBirthday')saveBirthday();if(e.target.id==='mtEmail')saveEmail();});return dialog;}
 const today=()=>new Date().toISOString().slice(0,10);
 function draw(){const d=ensure();
  // The e-mail belongs to the person in CEG One, so it is there also for someone who is not in Team.
  const email=mine&&'email' in mine?`<label class="mt-bday mt-email">✉ E-mail <input id="mtEmail" type="email" maxlength="160" autocomplete="email" placeholder="name@company.com" value="${esc(mine.email)}"></label>`:'';
  if(!mine?.name){d.innerHTML=`<div class="mt-head"><h3>My e-mail, birthday & time off</h3><button type="button" class="tp-x" data-mt="close" aria-label="Close">×</button></div>${email}<p class="mt-note">${esc(mine?.reason||'Loading…')}</p><p class="tp-error" role="alert"></p>`;return;}
  const list=mine.timeOff.filter(o=>o.end>=new Date(Date.now()-60*864e5).toISOString().slice(0,10)).sort((a,b)=>b.start.localeCompare(a.start)),e=editing||{kind:'Vacation',start:'',end:'',note:''};
  d.innerHTML=`<div class="mt-head"><h3>My e-mail, birthday & time off</h3><button type="button" class="tp-x" data-mt="close" aria-label="Close">×</button></div>
  <p class="mt-who">In Team as <b>${esc(mine.name)}</b>. Only you (and the planners) can change these.</p>
  ${email}
  <label class="mt-bday">🎂 Birthday <small>day and month, no year</small><input id="mtBirthday" inputmode="numeric" maxlength="5" placeholder="DD.MM" value="${esc(dm(mine.birthday))}"></label>
  ${mine.startDate?`<p class="mt-since">🎉 With CEG since <b>${esc(label(mine.startDate))}</b> <small>set by the administrator</small></p>`:''}
  <h4>🏖 My time off</h4>
  <div class="mt-list">${list.length?list.map(o=>`<div class="mt-row${o.end<today()?' past':''}"><b>${esc(o.kind)}</b><span>${esc(label(o.start))} → ${esc(label(o.end))}${o.note?' · '+esc(o.note):''}</span><button type="button" class="button" data-mt-edit="${o.id}">Change</button><button type="button" class="button danger" data-mt-del="${o.id}" aria-label="Remove ${esc(o.kind)} ${esc(label(o.start))}">×</button></div>`).join(''):'<p class="mt-note">Nothing planned.</p>'}</div>
  <div class="mt-form"><h5>${editing?'Change time off':'Add time off'}</h5>
   <select id="mtKind" aria-label="Kind">${kinds.map(k=>`<option${k===e.kind?' selected':''}>${k}</option>`).join('')}</select>
   <label>From<input type="date" id="mtStart" value="${esc(e.start)}"></label><label>To<input type="date" id="mtEnd" value="${esc(e.end)}"></label>
   <input id="mtNote" maxlength="200" placeholder="Note (optional)" value="${esc(e.note)}" aria-label="Note">
   <div class="mt-actions">${editing?'<button type="button" class="button" data-mt="cancel">Cancel</button>':''}<button type="button" class="primary" data-mt="save">${editing?'Save':'Add'}</button></div></div>
  <p class="tp-error" role="alert"></p>`;}
 const err=m=>{const el=dialog.querySelector('.tp-error');if(el)el.textContent=m||'';};
 async function load(){try{mine=await api('/api/profile/team');}catch(e){mine={name:null,reason:e.message};}draw();}
 async function saveBirthday(){const v=dialog.querySelector('#mtBirthday').value.trim();
  try{const r=await api('/api/profile/team/birthday',{birthday:v});mine.birthday=r.birthday;dialog.querySelector('#mtBirthday').value=dm(r.birthday);dialog.querySelector('#mtBirthday').classList.add('saved');err('');toast(r.birthday?'Birthday saved':'Birthday removed');onChange();}
  catch(e){err(e.message);}}
 async function saveEmail(){const el=dialog.querySelector('#mtEmail');
  try{const r=await api('/api/profile/email',{email:el.value.trim()});mine.email=r.email;el.value=r.email||'';el.classList.add('saved');err('');toast(r.email?'E-mail saved':'E-mail removed');}
  catch(e){err(e.message);}}
 async function onClick(e){const b=e.target.closest('button');if(!b)return;
  if(b.dataset.mt==='close'){dialog.close();return;}
  if(b.dataset.mt==='cancel'){editing=null;draw();return;}
  if(b.dataset.mtEdit){editing=mine.timeOff.find(o=>String(o.id)===b.dataset.mtEdit)||null;draw();dialog.querySelector('#mtStart')?.focus();return;}
  if(b.dataset.mtDel){const o=mine.timeOff.find(x=>String(x.id)===b.dataset.mtDel);if(!o||!confirm(`Remove ${o.kind} ${label(o.start)} → ${label(o.end)}?`))return;
   try{await api('/api/profile/team/timeoff',{id:o.id,version:o.version,delete:true});toast('Removed');onChange();await load();}catch(x){err(x.message);}return;}
  if(b.dataset.mt==='save'){const v={kind:dialog.querySelector('#mtKind').value,start:dialog.querySelector('#mtStart').value,end:dialog.querySelector('#mtEnd').value||dialog.querySelector('#mtStart').value,note:dialog.querySelector('#mtNote').value.trim()};
   if(!v.start){err('Choose the first day.');return;}
   try{await api('/api/profile/team/timeoff',editing?{...v,id:editing.id,version:editing.version}:v);toast(editing?'Time off changed':'Time off added');editing=null;onChange();await load();}catch(x){err(x.message);}}}
 return {async open(){ensure();editing=null;mine=null;draw();if(!dialog.open)dialog.showModal();await load();}};
}
