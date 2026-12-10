// Dialogs tab: problems, input data and comments per project, with @mentions, notifications and a test "sign in as" switch.
import {attachMentions,mentionMarkup} from './mention.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kinds={problem:'Issue',input:'Input data',comment:'Comment'},statuses=['Open','OVV to check','Sent to CEG-TX','Sent to A/E/GC','Closed'],classifications=['Architectural','STRUCTURAL','MEP','ELEVATOR','Embeds & inserts','Precast','Eng: connections','Eng: design','STEEL','MODEL'],packages=['General','Foundation','Horizontal','Vertical','Stairs','Masters','Production'];
const when=iso=>new Date(iso).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Europe/Kyiv'});
const tone={Open:'tone-sky','OVV to check':'tone-purple','Sent to CEG-TX':'tone-amber','Sent to A/E/GC':'tone-slate',Closed:'tone-green'};
const imgHtml=m=>m.image?`<img class="chat-img" src="${esc(m.image)}" alt="Attached image" title="Click to open full screen">`:'';
function zoom(src){document.querySelector('.chat-lightbox')?.remove();const box=document.createElement('div'),im=new Image(),x=document.createElement('button');box.className='chat-lightbox';box.setAttribute('role','dialog');box.setAttribute('aria-label','Image');im.src=src;im.alt='Attached image';x.type='button';x.className='chat-lightbox-x';x.textContent='×';x.setAttribute('aria-label','Close');
 const close=()=>{box.remove();document.removeEventListener('keydown',key);},key=e=>{if(e.key==='Escape')close();};box.onclick=close;box.append(im,x);document.body.append(box);document.addEventListener('keydown',key);x.focus();}
function readImage(file){return new Promise((res,rej)=>{if(!file||!/^image\//.test(file.type))return rej(new Error('Choose an image file'));const fr=new FileReader();fr.onerror=()=>rej(new Error('Could not read the file'));
 fr.onload=()=>{const im=new Image();im.onerror=()=>rej(new Error('That is not a valid image'));im.onload=()=>{const k=Math.min(1,1280/Math.max(im.width,im.height)),w=Math.round(im.width*k),h=Math.round(im.height*k),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(im,0,0,w,h);
  let q=.85,u=c.toDataURL('image/jpeg',q);while(u.length>1300000&&q>.4){q-=.15;u=c.toDataURL('image/jpeg',q);}u.length>1300000?rej(new Error('The image is too large')):res(u);};im.src=fr.result;};fr.readAsDataURL(file);});}
const store={get(k,d){try{return localStorage.getItem(k)||d;}catch{return d;}},set(k,v){try{localStorage.setItem(k,v);}catch{}}};
export function createDialogs({api,projects,onOpenProject,rootSelector='#dialogs',onUser}){
 const $=s=>document.querySelector(s),rootEl=()=>$(rootSelector);
 let users=[],me=null,filters={code:'',kind:'',status:'',classification:'',mine:false,q:''},board=true,pimg={},selected=null,creating=false,timer=null,visible=false;
 const name=id=>users.find(u=>u.id===id)?.name||'—',initials=id=>name(id).split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 const face=id=>{const u=users.find(x=>x.id===id);return u?.avatar?`<img class="av-img" src="/api/avatar?id=${encodeURIComponent(id)}&amp;v=${encodeURIComponent(u.avatar)}" alt="">`:esc(initials(id));};
 const q=params=>Object.entries(params).filter(([,v])=>v!==''&&v!==false&&v!==undefined).map(([k,v])=>k+'='+encodeURIComponent(v===true?'1':v)).join('&');
 const projectOptions=(sel,all)=>(all?'<option value="">All projects</option>':'')+projects().map(p=>`<option value="${esc(p.code)}" ${p.code===sel?'selected':''}>${esc(p.code)} · ${esc(p.name)}</option>`).join('');
 const projectName=code=>{const p=projects().find(x=>x.code===code);return p?`${p.code} · ${p.name}`:code;};
 const userOptions=(sel,none)=>(none?`<option value="">${none}</option>`:'')+users.map(u=>`<option value="${u.id}" ${u.id===sel?'selected':''}>${esc(u.name)}</option>`).join('');
 function shell(){
  rootEl().innerHTML=`<div class="dlg ${board?'is-board':''}"><aside class="dlg-side"><div class="dlg-filters"><div class="dlg-row"><select id="dlgProject" aria-label="Project">${projectOptions(filters.code,true)}</select><button id="dlgNew" class="primary">+ New issue</button></div>
    <div class="segments" id="dlgView"><button data-view="board" class="${board?'selected':''}">Board</button><button data-view="list" class="${board?'':'selected'}">List</button></div>
   <div class="segments" id="dlgKinds"><button data-kind="" class="${filters.kind===''?'selected':''}">All</button>${Object.entries(kinds).map(([k,l])=>`<button data-kind="${k}" class="${filters.kind===k?'selected':''}">${l}</button>`).join('')}</div>
   <div class="dlg-row"><select id="dlgStatus" aria-label="Status"><option value="">All statuses</option>${statuses.map(s=>`<option ${s===filters.status?'selected':''}>${s}</option>`).join('')}</select><label class="dlg-mine"><input type="checkbox" id="dlgMine" ${filters.mine?'checked':''}> Only mine</label></div>
    <div class="dlg-row"><select id="dlgClass" aria-label="Classification"><option value="">All classifications</option>${classifications.map(s=>`<option ${s===filters.classification?'selected':''}>${esc(s)}</option>`).join('')}</select></div>
   <input id="dlgSearch" type="search" placeholder="Search title or message…" value="${esc(filters.q)}"></div><div id="dlgList" class="dlg-list" role="list"></div></aside><section id="dlgMain" class="dlg-main"></section></div>`;
  $('#dlgProject').onchange=e=>{filters.code=e.target.value;refreshList();};
  $('#dlgKinds').onclick=e=>{const b=e.target.closest('button');if(!b)return;filters.kind=b.dataset.kind;$$('#dlgKinds button').forEach(x=>x.classList.toggle('selected',x===b));refreshList();};
  $('#dlgStatus').onchange=e=>{filters.status=e.target.value;refreshList();};$('#dlgClass').onchange=e=>{filters.classification=e.target.value;refreshList();};
   $('#dlgView').onclick=e=>{const b=e.target.closest('button');if(!b)return;board=b.dataset.view==='board';$('.dlg')?.classList.toggle('is-board',board);$$('#dlgView button').forEach(x=>x.classList.toggle('selected',x===b));if(board){selected=null;creating=false;}renderMain();refreshList();};$('#dlgMine').onchange=e=>{filters.mine=e.target.checked;refreshList();};
  let t;$('#dlgSearch').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{filters.q=e.target.value.trim();refreshList();},250);};
  $('#dlgNew').onclick=()=>{creating=true;selected=null;renderMain();refreshList();};
   rootEl().onclick=e=>{const i=e.target.closest('.chat-img');if(i)zoom(i.src);};
 }
 const $$=s=>[...document.querySelectorAll(s)];
 async function refreshList(){
  const items=await api('/api/dialogs?'+q({user:me,code:filters.code,kind:filters.kind,status:filters.status,classification:filters.classification,mine:filters.mine,q:filters.q}));
  $('#dlgList').innerHTML=items.length?items.map(t=>`<button class="dlg-item ${t.id===selected?'active':''}" role="listitem" data-id="${t.id}"><span class="dlg-item-top"><span class="dlg-kind k-${t.kind}">${kinds[t.kind]}</span><span class="status-chip ${tone[t.status]}">${t.status}</span>${t.unread?`<b class="dlg-unread" aria-label="${t.unread} unread">${t.unread}</b>`:''}</span><strong>${esc(t.title)}</strong><span class="dlg-item-meta">${esc(t.code)}${t.classification?' · '+esc(t.classification):''}${t.package?' · '+esc(t.package):''}${t.revision?' · '+esc(t.revision):''}${t.assignee?' · → '+esc(name(t.assignee)):''}</span><span class="dlg-preview">${esc(t.preview||'')}</span><small>${esc(name(t.author))} · ${when(t.updated_at)} · ${t.messages} msg</small></button>`).join(''):'<p class="dlg-empty">No issues match. Start one with “New issue”.</p>';
  $$('#dlgList .dlg-item').forEach(b=>b.onclick=()=>open(Number(b.dataset.id)));
   if(board&&!selected&&!creating)renderBoard(items);
 }
 const mentionHtml=text=>mentionMarkup(text,users,esc);
 async function open(id){creating=false;selected=id;await renderThread();await refreshList();bell();}
 async function renderThread(){
  const {thread:t,messages}=await api(`/api/dialogs/thread?id=${selected}&user=${me}`);
  $('#dlgMain').innerHTML=`<div class="dlg-head"><div><span class="dlg-kind k-${t.kind}">${kinds[t.kind]}</span><h2>${esc(t.title)}</h2><p>${board?'<button class="linkbutton" id="dlgBack">← Board</button> · ':''}<button class="linkbutton" id="dlgProjectLink">${esc(projectName(t.code))}</button>${t.classification?' · <b>'+esc(t.classification)+'</b>':''}${t.package?' · '+esc(t.package):''}${t.revision?' · <b>'+esc(t.revision)+'</b>':''} · opened by ${esc(name(t.author))}, ${when(t.created_at)}</p></div>
   <div class="dlg-controls"><label>Status<select id="dlgSet">${statuses.map(s=>`<option ${s===t.status?'selected':''}>${s}</option>`).join('')}</select></label><label>Classification<select id="dlgClassSet">${classifications.map(s=>`<option ${s===t.classification?'selected':''}>${esc(s)}</option>`).join('')}</select></label><label>Assigned to<select id="dlgAssignee">${userOptions(t.assignee,'Nobody')}</select></label></div></div>
   <div class="dlg-messages" id="dlgMessages">${messages.map(m=>`<article class="dlg-msg ${m.author===me?'mine':''} ${m.body.startsWith('⚙')?'system':''}"><span class="dlg-avatar">${face(m.author)}</span><div><div class="dlg-msg-top"><b>${esc(name(m.author))}</b><small>${when(m.created_at)}</small></div>${m.body?`<p>${mentionHtml(m.body)}</p>`:''}${imgHtml(m)}</div></article>`).join('')||'<p class="dlg-empty">No messages yet.</p>'}</div>
   <form id="dlgReply" class="dlg-compose"><textarea id="dlgText" rows="3" maxlength="4000" placeholder="Write a message. Type @name to notify someone… (Ctrl+Enter to send)"></textarea>${pimg[selected]?`<div class="tk-preview"><img src="${esc(pimg[selected])}" alt="Image to send"><button type="button" data-pimg-x aria-label="Remove image">×</button></div>`:''}<div class="dlg-compose-actions"><span><button type="button" class="button small" data-pimg-attach title="Attach an image (or paste with Ctrl+V)">📎 Image</button><input type="file" accept="image/*" hidden data-pimg-file></span><button class="primary" type="submit">Send</button></div><p class="dlg-error" id="dlgReplyErr" role="alert"></p></form>`;
   const box=$('#dlgMessages');box.scrollTop=box.scrollHeight;
  $('#dlgProjectLink').onclick=()=>onOpenProject?.(t.code);
  $('#dlgBack')?.addEventListener('click',()=>{selected=null;renderMain();refreshList();});$('#dlgClassSet').onchange=e=>change({classification:e.target.value});
   $('#dlgSet').onchange=e=>change({status:e.target.value});$('#dlgAssignee').onchange=e=>change({assignee:e.target.value});
  attachMentions($('#dlgText'),{people:()=>users.filter(u=>u.id!==me).map(u=>({handle:u.handle||u.id,name:u.name}))});
  $('#dlgText').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('#dlgReply').requestSubmit();}};
  const err=m=>{$('#dlgReplyErr').textContent=m;},file=$('#dlgReply [data-pimg-file]'),pick=async f=>{try{const keep=$('#dlgText').value;pimg[selected]=await readImage(f);await renderThread();$('#dlgText').value=keep;$('#dlgText').focus();}catch(e){err(e.message);}};
   $('#dlgReply [data-pimg-attach]').onclick=()=>file.click();file.onchange=()=>file.files[0]&&pick(file.files[0]);
   $('#dlgReply [data-pimg-x]')?.addEventListener('click',async()=>{const keep=$('#dlgText').value;delete pimg[selected];await renderThread();$('#dlgText').value=keep;});
   $('#dlgText').onpaste=e=>{const f=[...(e.clipboardData?.files||[])].find(x=>/^image\//.test(x.type));if(f){e.preventDefault();pick(f);}};
   $('#dlgReply').onsubmit=async e=>{e.preventDefault();const body=$('#dlgText').value.trim(),image=pimg[selected]||null;if(!body&&!image)return;try{await api('/api/dialogs/message',{user:me,id:selected,body,image});delete pimg[selected];await renderThread();refreshList();}catch(e2){err(e2.message);}};
 }
 // Board: one column per status; drag a card to another column to change its status.
  function renderBoard(items){
   const main=$('#dlgMain');if(!main||!board||selected||creating)return;
   const card=t=>`<article class="dlg-card" draggable="true" data-id="${t.id}"><strong>${esc(t.title)}</strong><span class="dlg-item-meta">${esc(t.code)}${t.classification?' · '+esc(t.classification):''}</span><span class="dlg-card-foot"><span class="dlg-kind k-${t.kind}">${kinds[t.kind]}</span>${t.assignee?`<span class="dlg-avatar small" title="${esc(name(t.assignee))}">${face(t.assignee)}</span>`:''}${t.unread?`<b class="dlg-unread">${t.unread}</b>`:''}</span></article>`;
   main.innerHTML=`<div class="dlg-board-head"><h2>Issues board</h2><p>Drag a card to another column to change its status. Click a card to open it.</p></div><div class="dlg-board">${statuses.map(s=>{const c=items.filter(t=>t.status===s);return `<section class="dlg-col" data-status="${esc(s)}"><h3 class="dlg-col-h ${tone[s]}"><span>${esc(s)}</span><b>${c.length}</b></h3><div class="dlg-col-body">${c.map(card).join('')||'<p class="dlg-empty">Nothing here</p>'}</div></section>`;}).join('')}</div>`;
   $$('#dlgMain .dlg-card').forEach(c=>{c.onclick=()=>open(Number(c.dataset.id));c.ondragstart=e=>{e.dataTransfer.setData('text/plain',c.dataset.id);e.dataTransfer.effectAllowed='move';};});
   $$('#dlgMain .dlg-col').forEach(col=>{col.ondragover=e=>{e.preventDefault();col.classList.add('over');};col.ondragleave=()=>col.classList.remove('over');
    col.ondrop=async e=>{e.preventDefault();col.classList.remove('over');const id=Number(e.dataTransfer.getData('text/plain'));if(!id)return;try{await api('/api/dialogs/update',{user:me,id,status:col.dataset.status});}catch(err){alert(err.message);}refreshList();};});
  }
  async function change(patch){await api('/api/dialogs/update',{user:me,id:selected,...patch});await renderThread();refreshList();}
 function renderMain(){
  if(creating){
   $('#dlgMain').innerHTML=`<form id="dlgCreate" class="dlg-create"><h2>New issue</h2><div class="dlg-kinds-pick" role="radiogroup">${Object.entries(kinds).map(([k,l],i)=>`<label class="dlg-pick"><input type="radio" name="kind" value="${k}" ${i===0?'checked':''}><span>${l}</span></label>`).join('')}</div>
   <label>Project<select name="code" required>${projectOptions(filters.code||'',false)}</select></label><label>Title<input name="title" maxlength="160" required placeholder="What is this about?"></label>
    <label>Classification *<select name="classification" required><option value="" disabled selected>Choose…</option>${classifications.map(c=>`<option>${esc(c)}</option>`).join('')}</select></label>
   <div class="dlg-two"><label>Package<select name="package">${packages.map(p=>`<option>${p}</option>`).join('')}</select></label><label id="dlgRevision" hidden>Revision<input name="revision" maxlength="20" placeholder="Rev A"></label><label>Assign to<select name="assignee">${userOptions('','Nobody')}</select></label></div>
   <label>Message<textarea name="body" rows="5" maxlength="4000" placeholder="Details. Use @name to notify someone."></textarea></label><div class="dlg-compose-actions"><button type="button" class="button" id="dlgCancel">Cancel</button><button class="primary" type="submit">Create</button></div><p class="dlg-error" id="dlgError" role="alert"></p></form>`;
   const sync=()=>{$('#dlgRevision').hidden=$('#dlgCreate').kind.value!=='input';};$$('#dlgCreate [name=kind]').forEach(r=>r.onchange=sync);sync();
   $('#dlgCancel').onclick=()=>{creating=false;renderMain();};
   attachMentions($('#dlgCreate [name=body]'),{people:()=>users.filter(u=>u.id!==me).map(u=>({handle:u.handle||u.id,name:u.name}))});
   $('#dlgCreate').onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));try{const t=await api('/api/dialogs',{user:me,...f,package:f.package==='General'?'':f.package});await open(t.id);}catch(err){$('#dlgError').textContent=err.message;}};
  }else if(selected)renderThread();else if(board)refreshList();else $('#dlgMain').innerHTML='<div class="dlg-empty big"><h2>Issues</h2><p>Issues, input data (with revisions) and comments for every project, in one place.</p></div>';
 }
 // Top bar: notification bell. Who you are comes from the sign-in (server) or the local user (single PC).
 function mountBar(){
  const right=$('.header-right');right.insertAdjacentHTML('afterbegin',`<span class="dlg-bellwrap"><button id="dlgBell" class="dlg-bell" aria-label="Notifications" aria-haspopup="true">🔔<b id="dlgBellCount" hidden>0</b></button><div id="dlgBellMenu" class="dlg-bellmenu" hidden></div></span>`);
  $('#dlgBell').onclick=async e=>{e.stopPropagation();const menu=$('#dlgBellMenu');if(!menu.hidden){menu.hidden=true;return;}const n=await api('/api/dialogs/notifications?user='+me);
   const label={mention:'mentioned you',assigned:'assigned this to you',reply:'replied',status:'changed this',solution:'proposed a solution'};
   menu.innerHTML=`<div class="dlg-bellhead"><strong>Notifications</strong><button class="linkbutton" id="dlgReadAll">Mark all read</button></div>${n.items.length?n.items.map(i=>`<button class="dlg-note ${i.read_at?'':'unread'}" data-id="${i.thread_id}"><b>${esc(name(i.from_user)||'Someone')}</b> ${label[i.reason]||i.reason}<span>${esc(i.title)}</span><small>${esc(i.code)} · ${when(i.created_at)}</small></button>`).join(''):'<p class="dlg-empty">Nothing yet.</p>'}`;menu.hidden=false;
   $('#dlgReadAll').onclick=async ev=>{ev.stopPropagation();await api('/api/dialogs/notifications/read',{user:me});menu.hidden=true;bell();if(visible)refreshList();};
   $$('#dlgBellMenu .dlg-note').forEach(b=>b.onclick=()=>{menu.hidden=true;go(Number(b.dataset.id));});};
  document.addEventListener('click',e=>{if(!e.target.closest('.dlg-bellwrap'))$('#dlgBellMenu').hidden=true;});
 }
 // Names and @handles the administrator changes reach open pages within a minute: the list is refreshed in place,
 // so Chat (which holds the same array) shows the new names too.
 async function refreshUsers(){const fresh=await api('/api/dialogs/users').catch(()=>null);if(Array.isArray(fresh)&&fresh.length)users.splice(0,users.length,...fresh);}
 let usersTick=0;
 let showPageFn=null,jump=false;const go=id=>{selected=id;creating=false;jump=true;showPageFn('dialogs');};
 async function bell(){const n=await api('/api/dialogs/notifications?user='+me).catch(()=>null);if(!n)return;const c=$('#dlgBellCount');c.hidden=!n.unread;c.textContent=n.unread>99?'99+':n.unread;}
 return {
  async init(showPage){users=await api('/api/dialogs/users');me=users.find(u=>u.me)?.id||null;showPageFn=showPage;mountBar();bell();if(visible)this.show();timer=setInterval(()=>{bell();if(++usersTick%4===0)refreshUsers();if(visible){refreshList();if(selected&&document.activeElement?.id!=='dlgText')renderThread();}},15000);},
  async show(){visible=true;if(!users.length)return;shell();renderMain();await refreshList();bell();},
  hide(){visible=false;},
  me:()=>me,users:()=>users,refreshUsers,go,takeJump(){const j=jump;jump=false;return j?(selected||true):0;},bell
 };
}
