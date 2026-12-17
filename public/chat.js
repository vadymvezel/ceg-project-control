// Chat tab: channel dispatcher (project channel → sub-channels branch), "Create channel" with a project picker, direct messages,
// and the Issues module (issues / input data / comments) mounted as one more section.
import {attachMentions,mentionMarkup,handlesToNames} from './mention.js';
import {openMarkup} from './markup.js';
import {applyOrder,moveInOrder} from './chat-order.js';
import {projectHue,chatPart} from './chat-colors.js';
import {quoteHtml,forwardHtml,filesHtml,reactionsHtml,pinsHtml,typingText,readFile,reactionPicker,fileIcon,fmtSize,messageMenu} from './chat-extras.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={get(k,d){try{return localStorage.getItem(k)||d;}catch{return d;}},set(k,v){try{localStorage.setItem(k,v);}catch{}}};
const when=iso=>new Date(iso).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Europe/Kyiv'});
const dayOf=iso=>new Date(iso).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Kyiv'});
// onOpenTicket(code, mark): opens the project's element list on that mark (Task list › Tickets).
export function createChat({api,projects,core,onOpenProject,onOpenElements,onOpenTicket,onOpenPlanning}){
 const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],root=()=>$('#dialogs');
 let me=core.me(),users=[],tree={groups:[],dms:[]},config={workspace:{presets:[]},projectPresets:[]},mode='panes',panes=[],drafts={},sigs={},collapsed=new Set(JSON.parse(store.get('ceg.chatCollapsed','[]'))),visible=false,timer=null,MAX=3;
 // @name for every box you write in: comments on tasks and issues, a new issue, an edited message, a marked-up picture.
 const tagPeople=()=>users.filter(u=>u.id!==me).map(u=>({handle:u.handle||u.id,name:u.name})),tag=(ta,channel=true)=>{if(ta)attachMentions(ta,{people:tagPeople,channel:()=>channel});};
 const key=v=>v.type+':'+(v.id||v.with),isOpen=v=>mode==='panes'&&panes.some(x=>key(x)===key(v)),savePanes=()=>store.set('ceg.chatPanes',JSON.stringify(panes));
 const uc=id=>{const i=users.findIndex(u=>u.id===id);let h=0;if(i<0)for(const ch of String(id))h=(h*31+ch.charCodeAt(0))>>>0;return 'u'+((i<0?h:i)%8);},name=id=>users.find(u=>u.id===id)?.name||id,initials=id=>name(id).split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 // The person's profile photo when they have one, else their initials.
 const face=id=>{const u=users.find(x=>x.id===id);return u?.avatar?`<img class="av-img" src="/api/avatar?id=${encodeURIComponent(id)}&amp;v=${encodeURIComponent(u.avatar)}" alt="">`:esc(initials(id));};
 // Status and "last seen": from the latest Chat poll, else from the list of people. Invisible people show as offline.
 const presOf=id=>live.presence?.[id]||users.find(x=>x.id===id)?.presence||{state:'offline',seen:null,text:''};
 const presWords={available:'Active now',idle:'Idle',away:'Away',busy:'Busy',dnd:'Do not disturb'};
 const ago=iso=>{const m=Math.round((Date.now()-Date.parse(iso))/60000);if(m<1)return 'just now';if(m<60)return m+' min ago';if(m<24*60&&new Date(iso).toDateString()===new Date().toDateString())return 'today '+new Date(iso).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});return new Date(iso).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});};
 const presLabel=id=>{const p=presOf(id),word=presWords[p.state]||(p.seen?'Last seen '+ago(p.seen):'Offline');return p.text?word+' · '+p.text:word;};
 const dot=id=>{const p=presOf(id);return `<i class="pres-dot p-${p.state}" title="${esc(presLabel(id))}"></i>`;};
 const mentionHtml=text=>mentionMarkup(text,users,esc);
 // Messenger state per open conversation (key k): the message being answered, files waiting to be sent, pinned list open.
 let side=['chat','channels','pins'].includes(store.get('ceg.chatSide','chat'))?store.get('ceg.chatSide','chat'):'chat',active=Number(store.get('ceg.chatActive','0'))||0,listQ='';
 let replying={},pfiles={},pinsOpen={},live={online:[],typing:{}},highlight=null,scrollSaved={},searchQ='',searchRes=null,lastTyping=0,liveTimer=null;
 const saveCollapsed=()=>store.set('ceg.chatCollapsed',JSON.stringify([...collapsed]));
 // Your own order of the Channels tab (drag projects, channels and pinned ones), kept on the server for you only.
 let order={},orderLoaded=false,orderTimer=null;
 const saveOrder=()=>{clearTimeout(orderTimer);orderTimer=setTimeout(()=>api('/api/prefs',{key:'chatOrder',value:order}).catch(e=>alert('The channel order was not saved: '+e.message)),400);};
  // Task list: tasks come from "Task@name" in a message. Panel = my open tasks; Tasks tab = everything; thread = replies under a task.
  const PRI=['Low','Normal','High','Urgent'],priCls=p=>'pri-'+String(p).toLowerCase(),notSys=m=>!String(m.body).startsWith('⚙');
  let tasks=[],pageTasks=[],taskScope='mine',taskFilter='Open',taskProject='',panelOn=store.get('ceg.chatTaskDrawer','0')==='1',openTask=null,thread=null,tdrafts={},timg={},pimg={},tsig='',tkView=store.get('ceg.taskView','mine'),tickets=null,ticketsAt=0;
  const typing=()=>{const a=document.activeElement;return !!(a&&a.tagName==='TEXTAREA'&&a.value);};
  const imgHtml=m=>m.image?`<img class="chat-img" src="${esc(m.image)}" alt="Attached image" title="Click to open full screen">`:'';
  // Edit and delete: only the author of a message, task or issue gets the buttons (the server checks it as well).
  const sigOf=d=>(d.messages.at(-1)?.id||0)+':'+d.channel.id+':'+d.messages.reduce((n,m)=>n+(m.issues||[]).reduce((k,i)=>k+i.comments.length+i.status.length,0)+(m.edited_at?1:0)+(m.readBy?.length||0)+(m.pinned_at?1:0)+(m.files?.length||0)+(m.reactions||[]).map(r=>r.emoji+r.users.join()).join().length,0)+':'+(d.pinned||[]).map(p=>p.id).join();
  const mTools=(m,k,o={})=>m.author===me&&notSys(m)?`<span class="m-tools"><button type="button" data-m-edit="${k}:${m.id}" data-raw="${esc(m.body)}" title="Edit" aria-label="Edit message">✎</button>${o.noDel?'':`<button type="button" data-m-del="${k}:${m.id}" ${o.warn?`data-warn="${esc(o.warn)}"`:''} title="Delete" aria-label="Delete message">🗑</button>`}</span>`:'',edTag=m=>m.edited_at?'<small class="m-edited">edited</small>':'';
  // One grey tick: sent. Two blue ticks: read (in a direct message by the other person, in a channel by at least one).
  const readTick=(m,dm)=>{if(m.author!==me||!notSys(m)||!m.readBy)return '';const n=m.readBy.length,title=!n?'Sent, not read yet':dm?'Read':'Read by '+m.readBy.map(name).join(', ');return `<span class="m-read${n?' read':''}" title="${esc(title)}" aria-label="${esc(title)}">${n?'✓✓':'✓'}</span>`;};
  const threadMsg=(m,k)=>`<div class="tk-msg ${notSys(m)?'':'system'} ${m.kind==='solution'?'solution':''}"><span class="dlg-avatar small ${uc(m.author)}">${face(m.author)}</span><div><div class="dlg-msg-top"><b class="${uc(m.author)}">${esc(name(m.author))}</b><small>${when(m.created_at)}</small>${edTag(m)}${mTools(m,k==='dlg'?'dlg':'chat')}</div>${notSys(m)?(m.body?`<p>${mentionHtml(m.body)}</p>`:'')+imgHtml(m):`<p>${esc(m.body.replace(/^⚙\s*/,''))}</p>`}</div></div>`;
  const taskBoxes=(m,data)=>(data.tasks||[]).filter(t=>t.message_id===m.id).map(t=>{const rs=data.messages.filter(x=>x.task_id===t.id),n=rs.filter(notSys).length;
   return `<div class="chat-task st-${t.status}"><div class="chat-task-head"><span class="chat-task-ico">☑</span><b>Task for ${esc(t.assigneeName)}</b><span class="tk-pill ${priCls(t.priority)}">${esc(t.priority)}</span><span class="tk-state ${t.status}">${t.status}</span><button type="button" class="linkbutton" data-tk-reply="${t.id}">${n?n+' repl'+(n>1?'ies':'y')+' · ':''}Reply</button></div>${rs.map(threadMsg).join('')}</div>`;}).join('');
  function readImage(file){return new Promise((res,rej)=>{if(!file||!/^image\//.test(file.type))return rej(new Error('Choose an image file'));const fr=new FileReader();fr.onerror=()=>rej(new Error('Could not read the file'));
   fr.onload=()=>{const im=new Image();im.onerror=()=>rej(new Error('That is not a valid image'));im.onload=()=>{const k=Math.min(1,1280/Math.max(im.width,im.height)),w=Math.round(im.width*k),h=Math.round(im.height*k),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(im,0,0,w,h);
    let q=.85,u=c.toDataURL('image/jpeg',q);while(u.length>1300000&&q>.4){q-=.15;u=c.toDataURL('image/jpeg',q);}u.length>1300000?rej(new Error('The image is too large')):res(u);};im.src=fr.result;};fr.readAsDataURL(file);});}
  // A picture in a chat message opens with markup tools (pen, line, arrow, box, text); the marked picture and a comment
  // go back to the same chat as a reply to that message. Pictures elsewhere (tasks, issues) open the same way, view only.
  function viewImage(i){const cid=Number(i.closest('[data-cid]')?.dataset.cid),mid=Number(i.closest('[data-mid]')?.dataset.mid);
   openMarkup(i.src,{title:'Picture',people:tagPeople,send:cid&&mid?async(comment,image)=>{await api('/api/chat/message',{user:me,id:cid,body:comment,image,replyTo:mid});await reloadAll();}:null});}
  // Issues window (same idea as Tasks): cards grouped by project, status / classification / assignee on each card, thread with comments and images right under it.
  const ISTAT=['Open','OVV to check','Sent to CEG-TX','Sent to A/E/GC','Closed'],ITONE={Open:'tone-sky','OVV to check':'tone-purple','Sent to CEG-TX':'tone-amber','Sent to A/E/GC':'tone-slate',Closed:'tone-green'};
  const ICLS=['Architectural','STRUCTURAL','MEP','ELEVATOR','Embeds & inserts','Precast','Eng: connections','Eng: design','STEEL','MODEL'],IKIND={problem:'Issue',input:'Input data',comment:'Comment'};
  let issues=[],openIssue=null,issueThread=null,issueScope='all',issueStatus='All',issueClass='',issueProject='',issueView='board',idrafts={},iimg={},isig='';
  const pname=code=>projects().find(p=>p.code===code)?.name||'';
  const asCard=t=>({...t,project:t.code,projectName:t.code+' '+pname(t.code)});
  async function loadIssues(){try{issues=(await api(`/api/dialogs?user=${me}`)).map(asCard);}catch{issues=[];}const s=issues.map(t=>[t.id,t.status,t.classification,t.assignee,t.messages,t.unread].join()).join('|'),ch=s!==isig;isig=s;return ch;}
  async function loadIssueThread(){if(!openIssue){issueThread=null;return;}try{issueThread=await api(`/api/dialogs/thread?user=${me}&id=${openIssue}`);}catch{issueThread=null;openIssue=null;}}
  const sel=(cls,attr,opts,cur,blank)=>`<select class="${cls}" ${attr} aria-label="${esc(attr)}">${blank?`<option value="">${blank}</option>`:''}${opts.map(o=>{const v=Array.isArray(o)?o[0]:o,l=Array.isArray(o)?o[1]:o;return `<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(l)}</option>`;}).join('')}</select>`;
  function issueThreadHtml(t){
   const th=issueThread&&issueThread.thread.id===t.id?issueThread:null,all=th?th.messages:[],first=all[0]&&all[0].author===t.author&&notSys(all[0])?all[0]:null,rest=all.filter(m=>m!==first),n=rest.filter(notSys).length;
   const fld=(l,k)=>`<div class="is-field"><b>${l}:</b> <span>${t[k]?esc(t[k]):'<i class="chat-none">—</i>'}</span>${t.author===me?`<span class="m-tools"><button type="button" data-is-field="${k}:${t.id}" data-raw="${esc(t[k]||'')}" title="Edit ${l.toLowerCase()}" aria-label="Edit ${l.toLowerCase()}">✎</button></span>`:''}</div>`;
   const desc=first?`<div class="is-desc">${mTools(first,'dlg',{noDel:true})}<div class="is-field"><b>Description:</b></div>${first.body?`<p>${mentionHtml(first.body)}</p>`:'<p class="chat-none">No description.</p>'}${fld('Location','location')}${fld('Product','product')}${first.image?`<div class="is-field"><b>Screen:</b></div><img class="chat-img is-big" src="${esc(first.image)}" alt="Issue screen" title="Click to open full screen">`:`<div class="is-field"><b>Screen:</b> <i class="chat-none">—</i></div>`}</div>`:th?'<div class="is-desc"><p class="chat-none">No description.</p></div>':'';
   return `${desc}<div class="tk-thread"><p class="tk-thread-h">Comments · ${n}</p>${th?rest.map(m=>threadMsg(m,'dlg')).join('')||'<p class="chat-none">No comments yet.</p>':'<p class="chat-none">Loading…</p>'}
    <form class="tk-compose" data-is-form="${t.id}"><textarea rows="2" maxlength="4000" placeholder="Write a comment… (Enter to send, Shift+Enter for a new line)">${esc(idrafts[t.id]||'')}</textarea>${iimg[t.id]?`<div class="tk-preview"><img src="${esc(iimg[t.id])}" alt="Image to send"><button type="button" data-is-unimg aria-label="Remove image">×</button></div>`:''}
    <div class="tk-compose-row"><button type="button" class="button small" data-is-attach>📎 Attach image</button><span class="chat-hint">or paste with Ctrl+V</span><input type="file" accept="image/*" hidden data-is-file><span class="is-send"><button class="primary small" type="submit" data-kind="comment">💬 Comment</button><button class="button small is-solution" type="submit" data-kind="solution">💡 Propose solution</button></span></div><p class="dlg-error" role="alert"></p></form></div>`;
  }
  function issueCard(t){
   const exp=openIssue===t.id;
   return `<article class="tk is st-${t.status==='Closed'?'Done':'Open'} ${exp?'open':''}"><button type="button" class="tk-title" data-is-open="${t.id}" aria-expanded="${exp}"><span class="is-num">#${t.id}</span> — ${esc(t.title)}${t.unread?` <b class="chat-badge">${t.unread}</b>`:''}</button>
    <p class="tk-from">${esc(IKIND[t.kind]||t.kind)} · opened by ${esc(name(t.author))}${t.classification?' · '+esc(t.classification):''}${t.location?' · 📍 '+esc(t.location):''}${t.product?' · '+esc(t.product):''}</p>
    <div class="tk-meta">${sel('is-sel '+(ITONE[t.status]||''),'data-is-status="'+t.id+'"',ISTAT,t.status)}${sel('is-sel is-cls','data-is-class="'+t.id+'"',ICLS,t.classification,'Classification…')}${sel('is-sel','data-is-assignee="'+t.id+'"',users.map(u=>[u.id,u.name]),t.assignee,'Nobody')}<button type="button" class="tk-replies" data-is-open="${t.id}" aria-label="Open thread">↩ ${t.messages}</button>${t.author===me?`<span class="m-tools"><button type="button" data-is-edit="${t.id}" data-raw="${esc(t.title)}" title="Edit title" aria-label="Edit issue title">✎</button><button type="button" data-is-del="${t.id}" title="Delete issue" aria-label="Delete issue">🗑</button></span>`:''}</div>${exp?issueThreadHtml(t):''}</article>`;
  }
  const issuesFiltered=(ignoreStatus)=>issues.filter(t=>(!issueProject||t.code===issueProject)&&(issueScope==='all'||(issueScope==='mine'?t.assignee===me:t.author===me))&&(!issueClass||t.classification===issueClass)&&(ignoreStatus||issueStatus==='All'||t.status===issueStatus));
  async function issueAct(id,patch){try{await api('/api/dialogs/update',{user:me,id:Number(id),...patch});await refreshIssues();}catch(e){alert(e.message);}}
  async function refreshIssues(focus){await Promise.all([loadIssues(),loadIssueThread()]);if(mode==='issues'){renderIssuesPage();if(focus)document.querySelector('.tk-compose textarea')?.focus();}}
  function bindIssues(el){
   el.querySelectorAll('[data-is-open]').forEach(b=>b.onclick=async()=>{const id=Number(b.dataset.isOpen);openIssue=openIssue===id?null:id;issueThread=null;await loadIssueThread();renderIssuesPage();document.querySelector('.tk-compose textarea')?.focus();loadIssues();});
   el.querySelectorAll('[data-is-status]').forEach(s=>s.onchange=()=>issueAct(s.dataset.isStatus,{status:s.value}));
   el.querySelectorAll('[data-is-class]').forEach(s=>s.onchange=()=>s.value&&issueAct(s.dataset.isClass,{classification:s.value}));
   el.querySelectorAll('[data-is-assignee]').forEach(s=>s.onchange=()=>issueAct(s.dataset.isAssignee,{assignee:s.value}));
   const form=el.querySelector('[data-is-form]');if(!form)return;const id=Number(form.dataset.isForm),ta=form.querySelector('textarea'),file=form.querySelector('[data-is-file]'),err=form.querySelector('.dlg-error');tag(ta);
   const pick=async f=>{try{iimg[id]=await readImage(f);renderIssuesPage();document.querySelector('.tk-compose textarea')?.focus();}catch(e){err.textContent=e.message;}};
   ta.oninput=()=>{idrafts[id]=ta.value;};ta.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};
   ta.onpaste=e=>{const f=[...(e.clipboardData?.files||[])].find(x=>/^image\//.test(x.type));if(f){e.preventDefault();pick(f);}};
   form.querySelector('[data-is-attach]').onclick=()=>file.click();file.onchange=()=>file.files[0]&&pick(file.files[0]);
   form.querySelector('[data-is-unimg]')?.addEventListener('click',()=>{delete iimg[id];renderIssuesPage();});
   form.onsubmit=async e=>{e.preventDefault();const kind=e.submitter?.dataset.kind==='solution'?'solution':'comment',body=ta.value.trim(),image=iimg[id]||null;if(!body&&!image){err.textContent='Write a comment or attach an image';return;}
    try{await api('/api/dialogs/message',{user:me,id,body,image,kind});idrafts[id]='';delete iimg[id];await refreshIssues(true);}catch(e2){err.textContent=e2.message;}};
  }
  function renderIssuesPage(){
   const main=$('#chMain');if(!main||mode!=='issues')return;const base=issuesFiltered(true),list=issuesFiltered(false),cnt=s=>base.filter(t=>s==='All'||t.status===s).length,pg=tree.groups.find(g=>g.code===issueProject);
   const head=`<div class="tk-page-head tk-page-top"><div><h2>${issueProject?'Issues · '+esc(pg?.name||issueProject):'Issues'}</h2><p>${issueProject?'All issues of this project only.':'Issues, input data and comments from every project.'}${issueProject?' <button type="button" class="linkbutton" id="isAllProjects">All projects →</button>':''}</p></div><button type="button" class="primary" id="isNew">+ New issue</button></div>
    <div class="segments tk-scope">${[['mine','Mine'],['created','Created by me'],['all','Everyone']].map(([k,l])=>`<button type="button" data-is-scope="${k}" class="${issueScope===k?'selected':''}">${l}</button>`).join('')}</div>
    <div class="tk-filters">${['All',...ISTAT].map(f=>`<button type="button" data-is-filter="${esc(f)}" class="chat-chip-btn ${issueStatus===f?'on':''}">${esc(f)} · ${cnt(f)}</button>`).join('')}<span class="tk-filter-gap"></span>${sel('is-sel','data-is-fclass',ICLS,issueClass,'All classifications')}${issueProject?'':sel('is-sel','data-is-fproject',projects().map(p=>[p.code,p.code+' · '+p.name]),issueProject,'All projects')}<span class="segments is-view"><button type="button" data-is-view="list" class="${issueView==='list'?'selected':''}">List</button><button type="button" data-is-view="board" class="${issueView==='board'?'selected':''}">Board</button></span></div>`;
   let body;
   if(issueView==='board'){
    const cards=t=>`<article class="dlg-card" draggable="true" data-id="${t.id}"><strong>#${t.id} — ${esc(t.title)}</strong><span class="dlg-item-meta">${esc(t.code)}${t.classification?' · '+esc(t.classification):''}</span>${t.location||t.product?`<span class="dlg-item-meta dlg-card-loc">${t.location?'📍 '+esc(t.location):''}${t.location&&t.product?' · ':''}${t.product?esc(t.product):''}</span>`:''}<span class="dlg-card-foot"><span class="dlg-kind k-${t.kind}">${esc(IKIND[t.kind])}</span>${t.assignee?`<span class="dlg-avatar small ${uc(t.assignee)}" title="${esc(name(t.assignee))}">${face(t.assignee)}</span>`:''}</span></article>`;
    body=`<div class="dlg-board">${ISTAT.map(s=>{const c=base.filter(t=>t.status===s);return `<section class="dlg-col" data-status="${esc(s)}"><h3 class="dlg-col-h ${ITONE[s]}"><span>${esc(s)}</span><b>${c.length}</b></h3><div class="dlg-col-body">${c.map(cards).join('')||'<p class="dlg-empty">Nothing here</p>'}</div></section>`;}).join('')}</div>`;
   }else body=`<div class="tk-page-list">${groupsHtml(list.map(t=>({...t,_issue:true})))||'<p class="dlg-empty">No issues here.</p>'}</div>`;
   main.innerHTML=head+body;
   $('#isNew').onclick=()=>openNewIssue();main.querySelector('#isAllProjects')?.addEventListener('click',()=>select({type:'issues'}));
   main.querySelectorAll('[data-is-scope]').forEach(b=>b.onclick=()=>{issueScope=b.dataset.isScope;renderIssuesPage();});
   main.querySelectorAll('[data-is-filter]').forEach(b=>b.onclick=()=>{issueStatus=b.dataset.isFilter;renderIssuesPage();});
   main.querySelector('[data-is-fclass]').onchange=e=>{issueClass=e.target.value;renderIssuesPage();};main.querySelector('[data-is-fproject]')?.addEventListener('change',e=>{issueProject=e.target.value;renderIssuesPage();});
   main.querySelectorAll('[data-is-view]').forEach(b=>b.onclick=()=>{issueView=b.dataset.isView;renderIssuesPage();});
   if(issueView==='board'){
    main.querySelectorAll('.dlg-card').forEach(c=>{c.onclick=async()=>{openIssue=Number(c.dataset.id);issueThread=null;await loadIssueThread();renderIssuesPage();document.querySelector('#chModal .tk-compose textarea')?.focus();};c.ondragstart=e=>{e.dataTransfer.setData('text/plain',c.dataset.id);e.dataTransfer.effectAllowed='move';};});
    main.querySelectorAll('.dlg-col').forEach(col=>{col.ondragover=e=>{e.preventDefault();col.classList.add('over');};col.ondragleave=()=>col.classList.remove('over');col.ondrop=e=>{e.preventDefault();col.classList.remove('over');const id=Number(e.dataTransfer.getData('text/plain'));if(id)issueAct(id,{status:col.dataset.status});};});
   }else bindIssues(main);
   issueModal();
  }
// In the board view an opened issue appears in a window on top of the columns.
  let issueModalOn=false;
  function issueModal(){
   const modal=$('#chModal');if(!modal)return;const t=issueView==='board'&&openIssue?issues.find(x=>x.id===openIssue):null;
   if(!t){if(issueModalOn){modal.hidden=true;modal.innerHTML='';issueModalOn=false;}return;}
   issueModalOn=true;modal.innerHTML=`<div class="chat-dialog is-wide" role="dialog" aria-modal="true" aria-label="Issue"><button class="chat-x is-modal-x" id="isModalClose" aria-label="Close">×</button>${issueCard(t)}</div>`;modal.hidden=false;
   const close=()=>{openIssue=null;issueThread=null;issueModal();};$('#isModalClose').onclick=close;modal.onclick=e=>{if(e.target===modal)close();};bindIssues(modal);
  }
  function openNewIssue(pre={}){
   const modal=$('#chModal'),list=projects(),code0=(pre.code&&list.some(x=>x.code===pre.code)?pre.code:'')||issueProject||(list[0]?.code||'');
   modal.innerHTML=`<div class="chat-dialog" role="dialog" aria-modal="true" aria-label="New issue"><div class="chat-dialog-head"><h2>New issue</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
    <label>Project<select id="niProject">${list.map(x=>`<option value="${esc(x.code)}" ${x.code===code0?'selected':''}>${esc(x.code)} · ${esc(x.name)}</option>`).join('')}</select></label>
    <div class="dlg-two"><label>Type<select id="niKind">${Object.entries(IKIND).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></label><label>Classification *<select id="niClass"><option value="">Choose…</option>${ICLS.map(c=>`<option>${esc(c)}</option>`).join('')}</select></label></div>
    <label>Title<input id="niTitle" maxlength="160" placeholder="What is this about?"></label><label>Assign to<select id="niAssignee"><option value="">Nobody</option>${users.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
    <div class="ni-two"><label>Location<input id="niLoc" maxlength="200" placeholder="Building, grid, level…"></label><label>Product<input id="niProd" maxlength="200" placeholder="Element or mark…"></label></div>
    <label>Description<textarea id="niBody" rows="4" maxlength="4000" placeholder="Describe the issue. Use @name to notify someone."></textarea></label>
    <div class="ni-shot" id="niShot" tabindex="0" role="button" aria-label="Screenshot: paste with Ctrl+V or click to choose a file"><div id="niPrev"><span class="ni-shot-ico">🖼</span><b>Screenshot</b><span>Paste with Ctrl+V, drop a file here, or click to choose</span></div></div><input type="file" accept="image/*" hidden id="niFile">
    <p class="dlg-error" id="chError" role="alert"></p><div class="dlg-compose-actions"><span></span><span><button class="button" id="chCancel" type="button">Cancel</button> <button class="primary" id="chGo">Create</button></span></div></div>`;
   modal.hidden=false;let img=pre.image||null;$('#niTitle').value=pre.title||'';$('#niBody').value=pre.body||'';tag($('#niBody'));$('#niClass').focus();const close=()=>{modal.hidden=true;};$('#chClose').onclick=$('#chCancel').onclick=close;modal.onclick=e=>{if(e.target===modal)close();};
   const idle='<span class="ni-shot-ico">🖼</span><b>Screenshot</b><span>Paste with Ctrl+V, drop a file here, or click to choose</span>';
   const prev=()=>{$('#niPrev').innerHTML=img?`<img src="${esc(img)}" alt="Screenshot to attach"><button type="button" class="tk-remove" id="niUnimg" aria-label="Remove screenshot">× Remove</button>`:idle;$('#niUnimg')?.addEventListener('click',e=>{e.stopPropagation();img=null;prev();});};
   if(img)prev();
   const take=async f=>{try{img=await readImage(f);$('#chError').textContent='';prev();}catch(er){$('#chError').textContent=er.message;}};
   const onPaste=e=>{const f=[...(e.clipboardData?.files||[])].find(x=>/^image\//.test(x.type));if(f){e.preventDefault();take(f);}};
   modal.addEventListener('paste',onPaste);$('#niShot').onclick=e=>{if(!e.target.closest('#niUnimg'))$('#niFile').click();};$('#niFile').onchange=e=>e.target.files[0]&&take(e.target.files[0]);
   $('#niShot').ondragover=e=>{e.preventDefault();$('#niShot').classList.add('over');};$('#niShot').ondragleave=()=>$('#niShot').classList.remove('over');$('#niShot').ondrop=e=>{e.preventDefault();$('#niShot').classList.remove('over');const f=e.dataTransfer.files[0];if(f)take(f);};
   $('#chGo').onclick=async()=>{try{const t=await api('/api/dialogs',{user:me,code:$('#niProject').value,kind:$('#niKind').value,title:$('#niTitle').value,classification:$('#niClass').value,assignee:$('#niAssignee').value||undefined,location:$('#niLoc').value,product:$('#niProd').value,body:$('#niBody').value,image:img,sourceMessage:pre.source});close();if(mode!=='issues'){await loadTree();await renderMain();return;}openIssue=t.id;issueStatus='All';await loadIssueThread();await loadIssues();renderIssuesPage();await loadTree();}catch(er){$('#chError').textContent=er.message;}};
  }
  
  const canEdit=t=>t.author===me||t.assignee===me;
  function threadHtml(t){
   const th=thread&&thread.task.id===t.id?thread:null,msgs=th?th.messages.filter(notSys).length:t.replies;
   return `<div class="tk-thread">${th?.source?.image?`<div class="tk-source">${imgHtml(th.source)}</div>`:''}<p class="tk-thread-h">Thread · ${msgs} repl${msgs===1?'y':'ies'}</p>${th?th.messages.map(threadMsg).join('')||'<p class="chat-none">No comments yet.</p>':'<p class="chat-none">Loading…</p>'}
    <form class="tk-compose" data-tk-form="${t.id}"><textarea rows="2" maxlength="4000" placeholder="Write a comment… (Enter to send, Shift+Enter for a new line)">${esc(tdrafts[t.id]||'')}</textarea>${timg[t.id]?`<div class="tk-preview"><img src="${esc(timg[t.id])}" alt="Image to send"><button type="button" data-tk-unimg aria-label="Remove image">×</button></div>`:''}
    <div class="tk-compose-row"><button type="button" class="button small" data-tk-attach>📎 Attach image</button><span class="chat-hint">or paste with Ctrl+V</span><input type="file" accept="image/*" hidden data-tk-file><button class="primary small" type="submit">Send</button></div><p class="dlg-error" role="alert"></p></form></div>`;
  }
  function taskCard(t){
   const exp=openTask===t.id,dis=canEdit(t)?'':'disabled';
   return `<article class="tk st-${t.status} ${exp?'open':''}"><button type="button" class="tk-title" data-tk-open="${t.id}" aria-expanded="${exp}">${esc(t.title)}</button>
    <p class="tk-from">${t.assignee===me?'from '+esc(t.authorName):'to '+esc(t.assigneeName)} · ${esc(t.path.join(' › ')||t.channelName)}</p>
    <div class="tk-meta"><select class="tk-pri ${priCls(t.priority)}" data-tk-pri="${t.id}" aria-label="Priority" ${dis}>${PRI.map(p=>`<option ${p===t.priority?'selected':''}>${p}</option>`).join('')}</select><label class="tk-due" title="Due date"><input type="date" data-tk-due="${t.id}" value="${esc(t.due||'')}" aria-label="Due date" ${dis}></label><button type="button" class="tk-replies" data-tk-open="${t.id}" aria-label="Open thread">${t.hasImage?'<span class="tk-img" title="Has an image">🖼</span>':''}↩ ${t.replies}</button></div>
    <div class="tk-actions">${t.status==='Open'?`<button type="button" class="tk-done" data-tk-st="Done" data-id="${t.id}" ${dis}>✓ Done</button><button type="button" class="tk-rej" data-tk-st="Rejected" data-id="${t.id}" ${dis}>✕ Reject</button>`:`<span class="tk-state ${t.status}">${t.status}</span><button type="button" class="button small" data-tk-st="Open" data-id="${t.id}" ${dis}>Reopen</button>`}${t.author===me?`<span class="m-tools"><button type="button" data-tk-edit="${t.id}" data-raw="${esc(t.title)}" title="Edit task" aria-label="Edit task">✎</button><button type="button" data-tk-del="${t.id}" title="Delete task" aria-label="Delete task">🗑</button></span>`:''}</div>${exp?threadHtml(t):''}</article>`;
  }
  const byProject=list=>{const g=new Map();for(const t of list){const k=t.project||'~';if(!g.has(k))g.set(k,{name:t.projectName,items:[]});g.get(k).items.push(t);}return [...g.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,v])=>v);};
  const groupsHtml=list=>byProject(list).map(g=>`<section class="tk-group"><h3>${esc(g.name)} <b>${g.items.length}</b></h3>${g.items.map(t=>t._issue?issueCard(t):taskCard(t)).join('')}</section>`).join('');
  async function loadTasks(){try{tasks=(await api(`/api/chat/tasks?user=${me}&scope=mine`)).tasks;}catch{tasks=[];}const n=tasks.filter(t=>t.status==='Open').length,c=$('#chTaskCount');if(c){c.textContent=n||'';c.hidden=!n;}const hc=$('#taskListCount');if(hc)hc.textContent=n>99?'99+':n;const s=tasks.map(t=>[t.id,t.status,t.priority,t.due,t.replies].join()).join('|'),ch=s!==tsig;tsig=s;return ch;}
  async function loadPage(){try{pageTasks=(await api(`/api/chat/tasks?user=${me}&scope=${taskScope}`)).tasks;}catch{pageTasks=[];}}
  async function loadThread(){if(!openTask){thread=null;return;}try{thread=await api(`/api/chat/task?user=${me}&id=${openTask}`);}catch{thread=null;openTask=null;}}
  function bindTasks(el){
   el.querySelectorAll('[data-tk-open]').forEach(b=>b.onclick=async()=>{const id=Number(b.dataset.tkOpen);openTask=openTask===id?null:id;thread=null;await loadThread();rerenderTasks(true);});
   el.querySelectorAll('[data-tk-pri]').forEach(s=>s.onchange=()=>act({id:s.dataset.tkPri,priority:s.value}));
   el.querySelectorAll('[data-tk-due]').forEach(s=>s.onchange=()=>act({id:s.dataset.tkDue,due:s.value||null}));
   el.querySelectorAll('[data-tk-st]').forEach(b=>b.onclick=()=>act({id:b.dataset.id,status:b.dataset.tkSt}));
   const form=el.querySelector('.tk-compose');if(!form)return;const id=Number(form.dataset.tkForm),ta=form.querySelector('textarea'),file=form.querySelector('[data-tk-file]'),err=form.querySelector('.dlg-error');tag(ta);
   const pick=async f=>{try{timg[id]=await readImage(f);rerenderTasks(true);}catch(e){err.textContent=e.message;}};
   ta.oninput=()=>{tdrafts[id]=ta.value;};ta.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};
   ta.onpaste=e=>{const f=[...(e.clipboardData?.files||[])].find(x=>/^image\//.test(x.type));if(f){e.preventDefault();pick(f);}};
   form.querySelector('[data-tk-attach]').onclick=()=>file.click();file.onchange=()=>file.files[0]&&pick(file.files[0]);
   form.querySelector('[data-tk-unimg]')?.addEventListener('click',()=>{delete timg[id];rerenderTasks(true);});
   form.onsubmit=async e=>{e.preventDefault();const body=ta.value.trim(),image=timg[id]||null;if(!body&&!image){err.textContent='Write a comment or attach an image';return;}
    try{await api('/api/chat/task/reply',{user:me,id,body,image});tdrafts[id]='';delete timg[id];await refresh(true);}catch(e2){err.textContent=e2.message;}};
  }
  async function reloadAll(){if(mode==='issues')await refreshIssues();else await refresh();loadTree().catch(()=>{});}
  // Opens a small editor in place of `anchor` (the text being edited); Esc or Cancel puts it back.
  function openEditor(anchor,text,max,save){
   document.querySelectorAll('form.m-edit').forEach(f=>{f.previousElementSibling&&(f.previousElementSibling.hidden=false);f.remove();});
   anchor.hidden=true;anchor.insertAdjacentHTML('afterend','<form class="m-edit"><textarea rows="2"></textarea><span class="m-edit-btns"><button class="primary small" type="submit">Save</button><button class="button small" type="button" data-cancel>Cancel</button></span><p class="dlg-error" role="alert"></p></form>');
   const f=anchor.nextElementSibling,ta=f.querySelector('textarea'),close=()=>{anchor.hidden=false;f.remove();};tag(ta);ta.maxLength=max;ta.value=text;ta.focus();ta.setSelectionRange(text.length,text.length);
   f.querySelector('[data-cancel]').onclick=close;ta.onkeydown=e=>{if(e.key==='Escape')close();else if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();f.requestSubmit();}};
   f.onsubmit=async e=>{e.preventDefault();try{await save(ta.value.trim());}catch(err){f.querySelector('.dlg-error').textContent=err.message;}};
  }
  async function toolClick(e){
   const b=e.target.closest('[data-m-edit],[data-m-del],[data-tk-edit],[data-tk-del],[data-is-edit],[data-is-del],[data-is-field],[data-m-issue],[data-m-task],[data-issue-ref],[data-issue-reply]');if(!b||!b.closest('.chat,#chModal'))return;e.stopPropagation();
   try{
    if(b.dataset.mEdit){const [k,id]=b.dataset.mEdit.split(':'),root=b.closest('.dlg-msg,.tk-msg,.is-desc');let p=root.matches('.is-desc')?root.querySelector(':scope > p'):root.querySelector(':scope > div > p');
     if(!p){p=document.createElement('p');p.hidden=true;(root.matches('.is-desc')?root:root.querySelector(':scope > div')).querySelector('.dlg-msg-top,.m-tools')?.after(p)||root.append(p);}
     openEditor(p,handlesToNames(b.dataset.raw||'',users),4000,async text=>{await api(k==='dlg'?'/api/dialogs/message/edit':'/api/chat/message/edit',{user:me,id:Number(id),body:text});await reloadAll();});return;}
    if(b.dataset.mDel){if(!confirm(b.dataset.warn||'Delete this message?'))return;const [k,id]=b.dataset.mDel.split(':');await api(k==='dlg'?'/api/dialogs/message/delete':'/api/chat/message/delete',{user:me,id:Number(id)});await reloadAll();return;}
    if(b.dataset.tkEdit){const id=Number(b.dataset.tkEdit);openEditor(b.closest('.tk').querySelector('.tk-title'),b.dataset.raw,300,async text=>{await api('/api/chat/task/update',{user:me,id,title:text});await reloadAll();});return;}
    if(b.dataset.tkDel){if(!confirm('Delete this task and its comments?'))return;const id=Number(b.dataset.tkDel);await api('/api/chat/task/delete',{user:me,id});if(openTask===id){openTask=null;thread=null;}await reloadAll();return;}
    if(b.dataset.isEdit){const id=Number(b.dataset.isEdit);openEditor(b.closest('.tk').querySelector('.tk-title'),b.dataset.raw,160,async text=>{await api('/api/dialogs/update',{user:me,id,title:text});await reloadAll();});return;}
    if(b.dataset.mTask){const mid=Number(b.dataset.mTask),modal=$('#chModal'),close=()=>{modal.hidden=true;};
     modal.innerHTML=`<div class="chat-dialog" role="dialog" aria-modal="true" aria-label="Assign task"><div class="chat-dialog-head"><h2>Assign task to…</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div><div class="as-list">${users.map(u=>`<button type="button" class="as-user" data-as="${esc(u.id)}"><span class="dlg-avatar ${uc(u.id)}">${face(u.id)}</span><span><b>${esc(u.name)}</b><small>${esc(u.role||'')}</small></span></button>`).join('')}</div><p class="dlg-error" id="chError" role="alert"></p></div>`;
     modal.hidden=false;$('#chClose').onclick=close;modal.onclick=ev=>{if(ev.target===modal)close();};
     modal.querySelectorAll('[data-as]').forEach(x=>x.onclick=async()=>{try{await api('/api/chat/message/task',{user:me,id:mid,assignee:x.dataset.as});close();await reloadAll();}catch(er){$('#chError').textContent=er.message;}});return;}
    if(b.dataset.mIssue){const root=b.closest('.dlg-msg'),raw=b.dataset.raw||'',first=raw.replace(/@\w+/g,m=>m).split('\n')[0].trim();openNewIssue({code:b.dataset.code,body:raw,title:first.slice(0,120),image:root?.querySelector('img.chat-img')?.getAttribute('src')||null,source:Number(b.dataset.mIssue)});return;}
    if(b.dataset.issueReply){const id=Number(b.dataset.issueReply);const blk=b.closest('.chat-issue');let anc=blk.querySelector(':scope > .reply-anchor');if(!anc){anc=document.createElement('span');anc.className='reply-anchor';anc.hidden=true;blk.append(anc);}openEditor(anc,'',4000,async text=>{if(!text)return;await api('/api/dialogs/message',{user:me,id,body:text});await reloadAll();});return;}
    if(b.dataset.issueRef){issueStatus='All';openIssue=Number(b.dataset.issueRef);await select({type:'issues'});await loadIssueThread();renderIssuesPage();return;}
    if(b.dataset.isField){const [k,id]=b.dataset.isField.split(':'),row=b.closest('.is-field');openEditor(row,b.dataset.raw,200,async text=>{await api('/api/dialogs/update',{user:me,id:Number(id),[k]:text});await reloadAll();});return;}
    if(b.dataset.isDel){if(!confirm('Delete this issue with all its comments?'))return;const id=Number(b.dataset.isDel);await api('/api/dialogs/delete',{user:me,id});if(openIssue===id){openIssue=null;issueThread=null;}await reloadAll();}
   }catch(err){alert(err.message);}
  }
  async function act(p){try{await api('/api/chat/task/update',{user:me,...p,id:Number(p.id)});await refresh();}catch(e){alert(e.message);}}
  // Tickets: a plain list of the marks I am the modeller of, by project (the element list's Modeller column); a click
  // opens the project's element list on that mark. A drawn mark leaves the list by itself.
  async function loadTickets(){ticketsAt=Date.now();try{tickets=await api('/api/element-files/tickets');}catch(e){tickets={tickets:[],done:0,error:e.message};}if(tkView==='tickets')renderTasksPanel();}
  function ticketsHtml(){if(!tickets)return '<p class="chat-none">Loading…</p>';if(tickets.error)return `<p class="chat-none">${esc(tickets.error)}</p>`;
   const list=tickets.tickets,codes=[...new Set(list.map(t=>t.code))];
   const out=codes.map(code=>{const ts=list.map((t,i)=>[t,i]).filter(([t])=>t.code===code);return `<section class="tk-group"><h3>${esc(code)} · ${esc(ts[0][0].project||'')}</h3>${ts.map(([t,i])=>`<button type="button" class="tk-ticket" data-ticket="${i}" title="Open the element list of ${esc(code)} on ${esc(t.mark)}"><span><b>${esc(t.mark)}</b>${t.type?` · ${esc(t.type)}`:''}${t.category?` <small>${esc(t.category)}</small>`:''}</span><small>${t.count} control no.${t.pdf?' · '+esc(t.pdf):''} · from ${esc(t.byName)}</small></button>`).join('')}</section>`;}).join('');
   return (out||'<p class="chat-none">No tickets for you. Tickets come from the Modeller column of a project\'s element list.</p>')+(tickets.done?`<p class="chat-none small">${tickets.done} drawn mark(s) left the list.</p>`:'');}
  function renderTasksPanel(){
   const el=$('#chTasks');if(!el)return;const show=panelOn&&mode==='panes';el.hidden=!show;$('.chat')?.classList.toggle('with-tasks',show);
   const tb=$('#taskListBtn');if(tb){tb.setAttribute('aria-expanded',String(show));tb.querySelector('.task-label').textContent=show?'Hide task list':'Task list';tb.classList.toggle('on',show);}if(!show)return;
   const open=tasks.filter(t=>t.status==='Open'),extra=thread&&openTask&&!open.some(t=>t.id===openTask)?[thread.task]:[];
   el.innerHTML=`<div class="tk-head"><h2>Task list</h2><button type="button" class="linkbutton" id="tkAll">Open all tasks →</button><button type="button" class="chat-x small" id="tkClose" title="Close the task list (Esc)" aria-label="Close the task list">×</button></div><div class="tk-tabs" role="tablist"><button type="button" role="tab" class="tk-tab${tkView==='tickets'?'':' on'}" aria-selected="${tkView!=='tickets'}" data-tk-view="mine">Mine · ${open.length} · all projects</button> <button type="button" role="tab" class="tk-tab${tkView==='tickets'?' on':''}" aria-selected="${tkView==='tickets'}" data-tk-view="tickets" title="Marks you are the modeller of, not drawn yet">Tickets${tickets?' · '+tickets.tickets.length:''}</button></div>${tkView==='tickets'?ticketsHtml():`${extra.length?`<section class="tk-group"><h3>Opened task</h3>${extra.map(taskCard).join('')}</section>`:''}${groupsHtml(open)||(extra.length?'':'<p class="chat-none">No open tasks for you. Write <b>Task@name</b> in a message to assign one.</p>')}`}`;
   el.querySelectorAll('[data-tk-view]').forEach(b=>b.onclick=()=>{tkView=b.dataset.tkView;store.set('ceg.taskView',tkView);if(tkView==='tickets')loadTickets();renderTasksPanel();});
   el.querySelectorAll('[data-ticket]').forEach(b=>b.onclick=()=>{const t=tickets?.tickets[Number(b.dataset.ticket)];if(t)onOpenTicket?.(t.code,t.mark);});
   if(tkView==='tickets'&&(!tickets||Date.now()-ticketsAt>30000))loadTickets();
   $('#tkAll').onclick=()=>select({type:'tasks'});$('#tkClose').onclick=()=>toggleTasks(false);bindTasks(el);
  }
  function renderTasksPage(){
   const main=$('#chMain');if(!main||mode!=='tasks')return;const base=pageTasks.filter(t=>!taskProject||t.project===taskProject),pg=tree.groups.find(g=>g.code===taskProject),list=base.filter(t=>taskFilter==='All'||t.status===taskFilter),n=s=>base.filter(t=>s==='All'||t.status===s).length;
   main.innerHTML=`<div class="tk-page-head"><h2>${taskProject?'Tasks · '+esc(pg?.name||taskProject):'Tasks'}</h2><p>${taskProject?'All tasks of this project only.':'Every task from every project channel.'} Write <b>Task@name</b> in a message to create one.${taskProject?' <button type="button" class="linkbutton" id="tkAllProjects">All projects →</button>':''}</p></div>
    <div class="segments tk-scope">${[['mine','Mine'],['created','Created by me'],['all','Everyone']].map(([k,l])=>`<button type="button" data-scope="${k}" class="${taskScope===k?'selected':''}">${l}</button>`).join('')}</div>
    <div class="tk-filters">${['Open','Done','Rejected','All'].map(f=>`<button type="button" data-filter="${f}" class="chat-chip-btn ${taskFilter===f?'on':''}">${f} · ${n(f)}</button>`).join('')}</div>
    <div class="tk-page-list">${groupsHtml(list)||'<p class="dlg-empty">Nothing here.</p>'}</div>`;
   main.querySelector('#tkAllProjects')?.addEventListener('click',()=>select({type:'tasks'}));
   main.querySelectorAll('[data-scope]').forEach(b=>b.onclick=async()=>{taskScope=b.dataset.scope;await loadPage();renderTasksPage();});
   main.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{taskFilter=b.dataset.filter;renderTasksPage();});bindTasks(main);
  }
  const focusCompose=f=>{if(f)document.querySelector('.tk-compose textarea')?.focus();};
  function rerenderTasks(focus){if(mode==='tasks')renderTasksPage();else renderTasksPanel();focusCompose(focus);}
  async function refresh(focus){await Promise.all([loadTasks(),loadThread()]);if(mode==='tasks'){await loadPage();renderTasksPage();}else if(mode==='panes')await renderMain();focusCompose(focus);}
  async function openThread(id){panelOn=true;store.set('ceg.chatTaskDrawer','1');openTask=id;thread=null;await loadThread();renderTasksPanel();document.querySelector('#chTasks .tk-compose')?.scrollIntoView({block:'nearest'});}
 const badge=n=>n?`<b class="chat-badge">${n>99?'99+':n}</b>`:'';
 const totalUnread=()=>tree.groups.reduce((s,g)=>s+g.unread+g.children.reduce((x,c)=>x+c.unread+c.children.reduce((y,z)=>y+z.unread,0),0),0)+tree.dms.reduce((s,d)=>s+d.unread,0)+(tree.chats||[]).reduce((s,g)=>s+g.unread,0);
 function navBadge(){const b=document.querySelector('.nav[data-page="dialogs"]');if(!b)return;let el=b.querySelector('.nav-count');const n=totalUnread();if(!n){el?.remove();return;}if(!el){el=document.createElement('b');el.className='nav-count';b.append(el);}el.textContent=n>99?'99+':n;}
 function shell(){
  root().innerHTML=`<div class="chat"><aside class="chat-nav" aria-label="Chat navigation"><div class="chat-nav-top"><a class="chat-logo" href="/" title="CEG One"><img src="/ceg-one-logo-transparent.svg" alt="CEG One" width="166" height="111"></a>
   <div class="chat-side-row"><div class="theme-picker side-picker" role="group" aria-label="What the list shows">${[['chat','Chat','Direct messages with people'],['channels','Channels','Company and project channels'],['pins','Pins','Chats you pinned']].map(([v,l,t])=>`<button type="button" class="theme-option${side===v?' selected':''}" data-side="${v}" aria-pressed="${side===v}" title="${t}">${l}</button>`).join('')}</div><button id="chNew" class="round-add" title="Create channel" aria-label="Create channel"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>
   <form class="chat-search" id="chSearchForm" role="search"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.6 15.6L20 20"/></svg><input id="chSearch" type="search" placeholder="Search chats and people" title="Type to filter the list · Enter searches all messages and files" aria-label="Search chats and people; Enter searches messages and files" value="${esc(searchQ)}"><kbd>Ctrl K</kbd></form></div><div class="chat-side-scroll">
   <div id="chChannels" class="chat-side-pane"><button class="chat-link ${mode==='tasks'?'active':''}" id="chTasksNav"><span class="chat-ico">☑</span><span>Tasks</span><b class="chat-badge" id="chTaskCount" hidden></b></button>

   <button class="chat-link ${mode==='issues'?'active':''}" id="chDialogs"><span class="chat-ico">⚑</span><span>Issues</span></button>
   <div id="chChPinned" hidden><h3 class="chat-h">Pinned</h3><div id="chChPins" class="chat-tree"></div></div><h3 class="chat-h">Company and projects</h3><div id="chTree" class="chat-tree"></div></div><div id="chDmPane" class="chat-side-pane"><h3 class="chat-h">Direct messages</h3><div id="chDms" class="chat-dms"></div></div><div id="chPinPane" class="chat-side-pane"><h3 class="chat-h">Pinned chats</h3><div id="chPins" class="chat-dms"></div></div><div id="chFound" class="chat-side-pane"></div></div></aside>
   <section id="chMain" class="chat-main"></section><aside id="chTasks" class="chat-tasks" aria-label="Task list" hidden></aside></div><div id="chModal" class="chat-modal" hidden></div>`;
  $('#chNew').onclick=()=>side==='chat'?openNewChat():openCreate();$('#chSearchForm').onsubmit=e=>{e.preventDefault();runSearch($('#chSearch').value);};$('#chSearch').oninput=e=>{listQ=e.target.value.trim().toLowerCase();renderNav();};$('#chSearch').onkeydown=e=>{if(e.key==='Escape'){if(mode==='search'){searchQ='';searchRes=null;select(panes[active]||panes.at(-1)||fallback()[0]||{type:'tasks'});}if(listQ||e.target.value){e.preventDefault();e.target.value='';listQ='';renderNav();}}};$('#chDialogs').onclick=()=>select({type:'issues'});$('#chTasksNav').onclick=()=>select({type:'tasks'});
   $$('[data-side]').forEach(b=>b.onclick=()=>{side=b.dataset.side;store.set('ceg.chatSide',side);$$('[data-side]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b));});renderNav();});

   root().onclick=e=>{const i=e.target.closest('.chat-img');if(i)viewImage(i);};
   $('.chat-side-scroll').oncontextmenu=e=>{const b=e.target.closest('[data-key]');if(!b)return;e.preventDefault();const k=b.dataset.key,on=(tree.pins||[]).includes(k),v=b.dataset.dm?{type:'dm',with:b.dataset.dm}:{type:'channel',id:Number(b.dataset.open)};
    let x=e.clientX,y=e.clientY;if(!x&&!y){const r=b.getBoundingClientRect();x=r.left+30;y=r.bottom;}
    messageMenu(x,y,{items:[{icon:'📌',label:on?'Unpin from Pins':'Pin to Pins',run:()=>pinChat(k,!on)},{icon:'↗',label:'Open',run:()=>select(v)}]});};
   // Dragging in the Channels tab: a project among projects, a channel among the channels of the same place, a pinned
   // channel in the Pinned list. The line shows where it goes; the order is yours only.
   const pane=$('#chChannels');let drag=null;
   const marks=['drop-before','drop-after'],clearMarks=()=>$$('#chChannels .drop-before,#chChannels .drop-after').forEach(x=>x.classList.remove(...marks));
   const targetOf=e=>{if(!drag)return null;let el=e.target.closest?.('[data-order-id]');while(el&&el.dataset.orderParent!==drag.parent)el=el.parentElement?.closest('[data-order-id]');return el&&el.dataset.orderId!==drag.id?el:null;};
   const afterOf=(t,e)=>{const r=(t.querySelector(':scope > .chat-grow, :scope > .chat-subrow')||t).getBoundingClientRect();return e.clientY>r.top+r.height/2;};
   pane.addEventListener('dragstart',e=>{const el=e.target.closest?.('[data-order-id]');if(!el)return;drag={parent:el.dataset.orderParent,id:el.dataset.orderId};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',drag.id);el.classList.add('dragging');});
   pane.addEventListener('dragend',()=>{drag=null;clearMarks();$$('#chChannels .dragging').forEach(x=>x.classList.toggle('dragging',false));});
   pane.addEventListener('dragover',e=>{const t=targetOf(e);clearMarks();if(!t)return;e.preventDefault();e.dataTransfer.dropEffect='move';t.classList.add(afterOf(t,e)?'drop-after':'drop-before');});
   pane.addEventListener('drop',e=>{const t=targetOf(e);if(!t)return;e.preventDefault();
    const ids=[...t.parentElement.children].filter(x=>x.dataset?.orderParent===drag.parent).map(x=>x.dataset.orderId);
    order={...order,[drag.parent]:moveInOrder(ids,drag.id,t.dataset.orderId,afterOf(t,e))};drag=null;clearMarks();saveOrder();renderNav();});
 }
 function renderNav(){
  if(!$('#chTree'))return;
  // On the Chat side everyone starts a conversation; on the Channels side the administrator creates channels.
  const nb=$('#chNew'),newChat=side==='chat';nb.hidden=!newChat&&!tree.canManage;nb.title=newChat?'New conversation':'Create channel';nb.setAttribute('aria-label',nb.title);
  const slotBadge=v=>{const n=slotOf(v);return n?`<span class="slot" title="Open in column ${n}">${n}</span>`:'';};
  $('#chChannels').hidden=side!=='channels'||!!listQ;$('#chDmPane').hidden=side!=='chat'||!!listQ;$('#chPinPane').hidden=side!=='pins'||!!listQ;$('#chFound').hidden=!listQ;
  // Direct messages, the latest conversation first; people you have not written to yet follow by name.
  const dms=[...tree.dms].sort((a,b)=>(b.last||'').localeCompare(a.last||'')||a.name.localeCompare(b.name));
  const dmRow=d=>`<button class="chat-child chat-dm ${isOpen({type:'dm',with:d.user})?'active':''} ${d.online||live.online.includes(d.user)?'online':''}" data-dm="${d.user}" title="${esc(presLabel(d.user))}"><span class="dlg-avatar small ${uc(d.user)}">${face(d.user)}${dot(d.user)}</span><span><b>${esc(d.name)}</b><small>${esc(d.preview||d.role)}</small></span>${d.last?`<time>${esc(short(d.last))}</time>`:''}${slotBadge({type:'dm',with:d.user})}${badge(d.unread)}</button>`;
  const groupRow=g=>`<button class="chat-child chat-dm chat-group ${isOpen({type:'channel',id:g.id})?'active':''}" data-open="${g.id}"><span class="dlg-avatar small grp" aria-hidden="true">${groupIcon}</span><span><b>${esc(g.name)}</b><small>${esc(g.preview||groupWho(g))}</small></span>${g.last?`<time>${esc(short(g.last))}</time>`:''}${slotBadge({type:'channel',id:g.id})}${badge(g.unread)}</button>`;
  const chats=tree.chats||[],convos=[...dms.map(d=>({last:d.last,name:d.name,html:()=>dmRow(d)})),...chats.map(g=>({last:g.last,name:g.name,html:()=>groupRow(g)}))].sort((a,b)=>(b.last||'').localeCompare(a.last||'')||a.name.localeCompare(b.name));
  const chRow=(c,path)=>`<button class="chat-child chat-found-row ${isOpen({type:'channel',id:c.id})?'active':''}" data-open="${c.id}"><span class="chat-hash">#</span><span><b>${esc(c.name)}</b>${path?`<small>${esc(path)}</small>`:''}</span>${slotBadge({type:'channel',id:c.id})}${badge(c.unread)}</button>`;
  const flat=[];for(const g of tree.groups){flat.push([g,'']);for(const c of g.children){flat.push([c,g.name]);for(const x of c.children||[])flat.push([x,g.name+' › '+c.name]);}}
  if(listQ){const hit=s=>String(s).toLowerCase().includes(listQ),ch=flat.filter(([c,p])=>hit(c.name)||hit(p)).slice(0,60),ppl=dms.filter(d=>hit(d.name)||hit(d.user)),grs=chats.filter(g=>hit(g.name)||g.members.some(u=>hit(name(u))));
   $('#chFound').innerHTML=(ppl.length?'<h3 class="chat-h">People</h3>'+ppl.map(dmRow).join(''):'')+(grs.length?'<h3 class="chat-h">Group conversations</h3>'+grs.map(groupRow).join(''):'')+(ch.length?'<h3 class="chat-h">Channels</h3>'+ch.map(([c,p])=>chRow(c,p)).join(''):'')+(ppl.length||grs.length||ch.length?'':'<p class="chat-none">No chat or person with this name. Press Enter to search the messages.</p>')+'<p class="chat-none small">Enter — search all messages and files</p>';}
  $('#chPins').innerHTML=(tree.pins||[]).map(k=>{const [t,...rest]=k.split(':'),id=rest.join(':');if(t==='dm'){const d=tree.dms.find(x=>x.user===id);return d?dmRow(d):'';}const gr=chats.find(g=>g.id===Number(id));if(gr)return groupRow(gr);const f=flat.find(([c])=>c.id===Number(id));return f?chRow(f[0],f[1]):'';}).join('')||'<p class="chat-none">No pinned chats yet. Use the pin button in the header of a chat to keep it here.</p>';
  const acts=(id,label)=>`<span class="chat-acts"><button class="chat-add" data-edit="${id}" title="Rename" aria-label="Rename ${esc(label)}">✎</button>${tree.canManage?`<button class="chat-add" data-del="${id}" title="Delete" aria-label="Delete ${esc(label)}">🗑</button>`:''}</span>`;
  const pinned=new Set(tree.pins||[]),pinBtn=(id,label)=>{const k='channel:'+id,on=pinned.has(k);return `<button class="chat-add chat-pinbtn${on?' on':''}" data-pin="${k}" title="${on?'Unpin':'Pin to the top of Channels'}" aria-label="${on?'Unpin':'Pin'} ${esc(label)}" aria-pressed="${on}">📌</button>`;};
  const row=(c,g,sym,parent)=>{const kids=applyOrder(c.children||[],order[c.id]),has=kids.length>0,open=!collapsed.has(c.id);
   return `<div class="chat-sub" draggable="true" data-order-parent="${parent}" data-order-id="${c.id}"><div class="chat-subrow">${has?`<button class="chat-caret small" data-toggle="${c.id}" aria-label="${open?'Collapse':'Expand'} ${esc(c.name)}" aria-expanded="${open}">${open?'▾':'▸'}</button>`:'<span class="chat-caret small"></span>'}<button class="chat-child ${isOpen({type:'channel',id:c.id})?'active':''}" data-open="${c.id}"><span class="chat-hash">${sym}</span><span>${esc(c.name)}</span>${slotBadge({type:'channel',id:c.id})}${has&&!open?badge(c.unread+kids.reduce((s,z)=>s+z.unread,0)):badge(c.unread)}</button>${c.production&&tree.canManage?`<button class="chat-add" data-prod="${c.id}" data-code="${esc(g.code)}" title="Add element channels (DT's, Walls…)" aria-label="Add element channels under ${esc(c.name)}">+</button>`:''}${pinBtn(c.id,c.name)}${acts(c.id,c.name)}</div>${has&&open?`<div class="chat-grand">${kids.map(x=>row(x,g,'›',c.id)).join('')}</div>`:''}</div>`;};
  // Pinned channels (yours) at the top of the Channels tab, in your order.
  const chPins=applyOrder((tree.pins||[]).filter(k=>k.startsWith('channel:')&&flat.some(([c])=>'channel:'+c.id===k)),order.pins,k=>k);
  $('#chChPinned').hidden=!chPins.length;$('#chChPins').innerHTML=chPins.map(k=>{const [c,p]=flat.find(([x])=>'channel:'+x.id===k);return `<div class="chat-pinrow" draggable="true" data-order-parent="pins" data-order-id="${k}">${chRow(c,p)}${pinBtn(c.id,c.name)}</div>`;}).join('');
  $('#chTree').innerHTML=applyOrder(tree.groups,order.root).map(g=>{const open=!collapsed.has(g.id),sum=g.unread+g.children.reduce((s,c)=>s+c.unread+c.children.reduce((y,z)=>y+z.unread,0),0);
   return `<div class="chat-group" draggable="true" data-order-parent="root" data-order-id="${g.id}"><div class="chat-grow ${isOpen({type:'channel',id:g.id})?'active':''}"><button class="chat-caret" data-toggle="${g.id}" aria-label="${open?'Collapse':'Expand'} ${esc(g.name)}" aria-expanded="${open}">${open?'▾':'▸'}</button><button class="chat-gname" data-open="${g.id}" title="${esc(g.name)}"><span class="chat-gico"${g.code?` data-hue-code="${esc(g.code)}"`:''}>${g.code?'P':'C'}</span><span>${esc(g.name)}</span>${g.members?.length||g.code?`<span class="chat-lock" title="${g.members?.length?g.members.length+' member'+(g.members.length===1?'':'s')+': only they and the administrator see this chat':'No members yet: only the administrator sees this chat'}">🔒</span>`:''}${slotBadge({type:'channel',id:g.id})}${open?badge(g.unread):badge(sum)}</button>${tree.canManage||g.team?.length?`<button class="chat-add" data-members="${g.id}" title="Members" aria-label="Members of ${esc(g.name)}">👥</button>`:''}${tree.canManage?`<button class="chat-add" data-add="${esc(g.code)}" title="Add channel here" aria-label="Add channel to ${esc(g.name)}">+</button>`:''}${acts(g.id,g.name)}</div>
   ${open?`<div class="chat-children">${g.code?`<button type="button" class="chat-child chat-ptasks ${mode==='tasks'&&taskProject===g.code?'active':''}" data-ptasks="${esc(g.code)}"${g.tasks?` title="${g.tasks} open"`:''}><span class="chat-ico">☑</span><span><b>Tasks</b></span></button><button type="button" class="chat-child chat-ptasks ${mode==='issues'&&issueProject===g.code?'active':''}" data-pissues="${esc(g.code)}"${g.issues?` title="${g.issues} open"`:''}><span class="chat-ico">⚑</span><span><b>Issues</b></span></button>`:''}${applyOrder(g.children,order[g.id]).map(c=>row(c,g,'#',g.id)).join('')||'<p class="chat-none">No sub-channels yet</p>'}</div>`:''}</div>`;}).join('')||'<p class="chat-none">No channels yet. Create the first one.</p>';
  $('#chDms').innerHTML=convos.map(x=>x.html()).join('')||'<p class="chat-none">No one else yet.</p>';
  // The same project colour as in the header of its chats.
  const codes=projects().map(p=>p.code);$$('#chTree [data-hue-code]').forEach(s=>s.style.setProperty('--project-hue',projectHue(s.dataset.hueCode,codes)));
  $$('#chTree [data-toggle]').forEach(b=>b.onclick=()=>{const id=Number(b.dataset.toggle);collapsed.has(id)?collapsed.delete(id):collapsed.add(id);saveCollapsed();renderNav();});
  $$('#chTree [data-open],#chChPins [data-open]').forEach(b=>b.onclick=()=>select({type:'channel',id:Number(b.dataset.open)}));
  $$('#chChannels [data-pin]').forEach(b=>b.onclick=e=>{e.stopPropagation();pinChat(b.dataset.pin,!pinned.has(b.dataset.pin));});
  $$('#chTree [data-pissues]').forEach(b=>b.onclick=()=>select({type:'issues',code:b.dataset.pissues}));
   $$('#chTree [data-ptasks]').forEach(b=>b.onclick=()=>select({type:'tasks',code:b.dataset.ptasks}));
   $$('#chTree [data-add]').forEach(b=>b.onclick=()=>openCreate(b.dataset.add));
  $$('#chTree [data-edit]').forEach(b=>b.onclick=()=>openRename(Number(b.dataset.edit)));
  $$('#chTree [data-members]').forEach(b=>b.onclick=()=>openMembers(Number(b.dataset.members)));
  $$('#chTree [data-del]').forEach(b=>b.onclick=()=>openDelete(Number(b.dataset.del)));
  $$('#chTree [data-prod]').forEach(b=>b.onclick=()=>openProduction(Number(b.dataset.prod),b.dataset.code));
  $$('.chat-side-scroll [data-dm]').forEach(b=>b.onclick=()=>select({type:'dm',with:b.dataset.dm}));$$('#chPins [data-open],#chFound [data-open],#chDms [data-open]').forEach(b=>b.onclick=()=>select({type:'channel',id:Number(b.dataset.open)}));
  const pins=new Set(tree.pins||[]);$$('.chat-side-scroll [data-open],.chat-side-scroll [data-dm]').forEach(b=>{const k=b.dataset.dm?'dm:'+b.dataset.dm:'channel:'+b.dataset.open;b.dataset.key=k;b.title=(pins.has(k)?'Pinned · ':'')+'Right-click to pin or unpin';if(pins.has(k)&&!b.closest('#chChannels')&&!b.querySelector('.row-pin')){const pin='<span class="row-pin" aria-label="Pinned">📌</span>',at=b.querySelector('time,.slot,.chat-badge');if(at)at.insertAdjacentHTML('beforebegin',pin);else b.insertAdjacentHTML('beforeend',pin);}});
  $('#chDialogs')?.classList.toggle('active',mode==='issues');$('#chTasksNav')?.classList.toggle('active',mode==='tasks');navBadge();
 }
 async function loadTree(){if(!orderLoaded){orderLoaded=true;try{order=(await api('/api/prefs')).chatOrder||{};}catch{}}tree=await api('/api/chat/tree?user='+me);renderNav();}
 let pendingView=null,showPageRef=null;
 async function select(v){
  if(v.type==='dialogs'){mode='dialogs';}
   else if(v.type==='issues'){mode='issues';issueProject=v.code||'';core.hide();}
   else if(v.type==='tasks'){mode='tasks';taskProject=v.code||'';if(v.code)taskScope='all';core.hide();}
  else{mode='panes';const at=panes.findIndex(x=>key(x)===key(v));if(at>=0)active=at;else{const room=panelOn?MAX-1:MAX;if(panes.length<room){panes.push(v);active=panes.length-1;}else{active=Math.min(Math.max(active,0),room-1);panes[active]=v;}}store.set('ceg.chatActive',String(active));savePanes();core.hide();}
  renderNav();await renderMain();
 }
 function closePane(i){panes.splice(i,1);if(active>=panes.length)active=Math.max(0,panes.length-1);store.set('ceg.chatActive',String(active));savePanes();renderNav();renderMain();}
 const slotOf=v=>mode==='panes'?panes.findIndex(x=>key(x)===key(v))+1:0;
 const short=iso=>{const d=new Date(iso),t=new Date();return d.toDateString()===t.toDateString()?d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Europe/Kyiv'}):d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',timeZone:'Europe/Kyiv'});};
 // The column you work in has a light frame; a chat picked on the left replaces it once all three are in use.
 function setActive(i){if(active===i)return;active=i;store.set('ceg.chatActive',String(i));$$('#chMain .chat-pane').forEach((p,j)=>p.classList.toggle('active',j===i));}
 function toggleTasks(on=!panelOn){panelOn=on;if(on&&active>=MAX-1&&panes.length>=MAX){active=MAX-2;store.set('ceg.chatActive',String(active));$$('#chMain .chat-pane').forEach((p,j)=>p.classList.toggle('active',j===active));}store.set('ceg.chatTaskDrawer',on?'1':'0');renderTasksPanel();if(on)$('#chTasks')?.querySelector('button')?.focus();else $('#taskListBtn')?.focus();}
 // A chat you pinned stays in your Pins list (only you see it).
 async function pinChat(k,on){try{await api('/api/chat/pin-chat',{user:me,key:k,pinned:on});await loadTree();$$(`#chMain .chat-pane[data-key="${CSS.escape(k)}"] [data-pinchat]`).forEach(b=>{b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));b.title=on?'Unpin this chat':'Pin this chat to your Pins list';});}catch(e){alert(e.message);}}
 async function renderPane(i,el){
  const v=panes[i];let data;
  try{data=v.type==='dm'?await api(`/api/chat/dm?user=${me}&with=${v.with}`):await api(`/api/chat/messages?user=${me}&id=${v.id}`);}catch(e){panes.splice(i,1);savePanes();el.innerHTML=`<div class="dlg-empty">${esc(e.message)}</div>`;return;}
  const c=data.channel,isDm=c.kind==='dm',isGroup=c.kind==='group',other=isDm?c.dm_key.split('|').find(x=>x!==me):null,project=c.code?projects().find(p=>p.code===c.code):null,k=key(v);
  const pres=isDm?`<span class="presence" data-presence="${esc(other)}"></span>`:'';const gInfo=isGroup?(tree.chats||[]).find(g=>g.id===c.id):null,title=isDm?name(other):c.name,crumb=(isDm?'Direct message':isGroup?'Group conversation'+(gInfo?' · '+esc(groupWho(gInfo,true)):''):data.path?.length?esc(data.path.join(' › ')):c.code?'Project channel':'Workspace channel')+(data.rollup?' · also shows its sub-channels':'');
  let last='';const msgs=data.messages.filter(m=>!m.task_id).map(m=>{const d=dayOf(m.created_at),sep=d!==last?`<div class="chat-day"><span>${esc(d)}</span></div>`:'';last=d;return sep+`<article class="dlg-msg ${uc(m.author)} ${m.author===me?'mine':''} ${m.source_id?'from-sub':''} ${m.pinned_at?'pinned':''}" data-mid="${m.id}" tabindex="0" aria-label="Message from ${esc(name(m.author))}. Right-click or the menu key for reply, reactions and more"><span class="dlg-avatar ${uc(m.author)}">${face(m.author)}</span><div><div class="dlg-msg-top"><b class="${uc(m.author)}">${esc(name(m.author))}</b><small>${when(m.created_at)}</small>${readTick(m,c.kind==='dm')}${edTag(m)}${m.pinned_at?'<span class="m-pinned" title="Pinned">📌</span>':''}<span class="m-acts"><button type="button" data-m-reply="${m.id}" title="Reply" aria-label="Reply to this message">↩</button><button type="button" data-m-react="${m.id}" title="React" aria-label="React to this message">☺</button><button type="button" data-m-fwd="${m.id}" title="Forward" aria-label="Forward this message">↪</button><button type="button" data-m-pin="${m.id}" data-on="${m.pinned_at?1:0}" title="${m.pinned_at?'Unpin':'Pin for everyone'}" aria-label="${m.pinned_at?'Unpin':'Pin'} this message">📌</button></span><button type="button" class="m-issue m-task" data-m-task="${m.id}" title="Create a task from this message" aria-label="Create a task from this message">T</button><button type="button" class="m-issue" data-m-issue="${m.id}" data-code="${esc(c.code||'')}" data-raw="${esc(m.body)}" title="Create an issue from this message" aria-label="Create an issue from this message">i</button>${mTools(m,'chat',{warn:(data.tasks||[]).some(t=>t.message_id===m.id)?'Delete this message together with its task(s)?':''})}${m.source_id?`<button type="button" class="chat-from" data-from="${m.source_id}" title="Open ${esc(m.source_name)}">› ${esc(m.source_name)}</button>`:''}</div><div class="m-bubble">${forwardHtml(m,esc)}${quoteHtml(m,esc)}${m.body?`<p>${mentionHtml(m.body)}</p>`:''}${imgHtml(m)}${filesHtml(m,esc)}</div>${reactionsHtml(m,me,name,esc)}${(m.issues||[]).map(i=>{const n=i.comments.filter(notSys).length;return `<div class="chat-task chat-issue"><div class="chat-task-head"><span class="chat-task-ico">⚑</span><b>Issue #${i.id}</b><span class="tk-state">${esc(i.status)}</span>${i.classification?`<span class="tk-pill">${esc(i.classification)}</span>`:''}<button type="button" class="linkbutton" data-issue-ref="${i.id}">Open</button><button type="button" class="linkbutton" data-issue-reply="${i.id}">${n?n+' repl'+(n>1?'ies':'y')+' · ':''}Reply</button></div>${i.comments.map(x=>threadMsg(x,'dlg')).join('')}</div>`;}).join('')}${taskBoxes(m,data)}</div></article>`;}).join('');
  el.dataset.key=k;sigs[k]=sigOf(data);
  // Header: the project channel's name opens the project overview; a sub-channel's name (Columns, Production…) opens
  // the Production element list of that category; the folder icon opens Team planning of the project.
  const rootProject=project&&!isDm&&!isGroup&&!c.parent_id,spec=project&&!isDm&&!isGroup&&c.parent_id?specOf(c)||{name:c.name}:null;
  const pinnedChat=(tree.pins||[]).includes(k),icon=isDm?`<span class="pane-icon dm dlg-avatar ${uc(other)}">${face(other)}${dot(other)}</span>`:isGroup?`<span class="pane-icon dm dlg-avatar grp">${groupIcon}</span>`:`<${c.code?'button type="button" data-planning title="Team planning of '+esc(c.code)+' (the Team calendar, this project only)" aria-label="Team planning of '+esc(c.code)+'"':'span'} class="pane-icon ${c.code?'proj':'co'}">${c.code?'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>':'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4L7 20M17 4l-2 16M4.5 9h16M3.5 15h16"/></svg>'}</${c.code?'button':'span'}>`;
  el.innerHTML=`<div class="chat-head">${icon}<div class="pane-head-text"><h2>${spec?`<button type="button" class="pane-name pane-spec" data-spec title="${spec.name?'Open the element list of '+esc(spec.name):'Open the element counts of '+esc(c.code)} (Zoho)">${esc(title)}</button>`:rootProject?`<button type="button" class="pane-name pane-spec" data-project-name title="Open the project overview of ${esc(c.code)}">${esc(title)}</button>`:`<span class="pane-name">${esc(title)}</span>`}${pres}<span class="pane-slot" title="Column ${i+1}">${i+1}</span></h2><p>${project&&!isDm?`<button type="button" class="pane-crumb" data-project title="Open project ${esc(c.code)}">${crumb} <span aria-hidden="true">↗</span></button>`:crumb}</p></div><span class="chat-headbtns">${isDm||isGroup?'':teamBtn(c)}<button type="button" class="icon-btn${pinnedChat?' on':''}" data-pinchat aria-pressed="${pinnedChat}" title="${pinnedChat?'Unpin this chat':'Pin this chat to your Pins list'}" aria-label="Pin ${esc(title)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/></svg></button><button type="button" class="icon-btn" data-more title="More: rename, delete, open project" aria-label="More actions for ${esc(title)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg></button><button type="button" class="icon-btn" data-close aria-label="Close ${esc(title)}" title="Close this column"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span></div>${pinsHtml(data.pinned,pinsOpen[k],esc)}
   <div class="chat-messages">${msgs||'<p class="dlg-empty">No messages yet. Say something.</p>'}</div><p class="chat-typing" data-typing aria-live="polite"></p>
   <form class="dlg-compose">${replying[k]?`<div class="reply-bar"><span>↩ Reply to <b>${esc(replying[k].name)}</b>: ${esc(replying[k].text)}</span><button type="button" data-reply-x aria-label="Cancel reply" title="Cancel reply (Esc)">×</button></div>`:''}<textarea rows="2" maxlength="4000" placeholder="${esc((isDm||isGroup?'Message ':'Message # ')+title)}…"></textarea>${pimg[k]?`<div class="tk-preview"><img src="${esc(pimg[k])}" alt="Image to send"><button type="button" data-pimg-x aria-label="Remove image">×</button></div>`:''}${(pfiles[k]||[]).length?`<div class="file-chips">${pfiles[k].map((f,j)=>`<span class="file-chip">${fileIcon(f.name,f.type)} ${esc(f.name)} <small>${fmtSize(f.size)}</small><button type="button" data-file-x="${j}" aria-label="Remove ${esc(f.name)}">×</button></span>`).join('')}</div>`:''}<div class="dlg-compose-actions"><span class="compose-tools"><button type="button" class="toolbtn" data-pimg-attach title="Attach files: pictures, PDF, DWG, Excel… (or paste a picture with Ctrl+V, or drop files here)" aria-label="Attach files"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.2-8.2a3.4 3.4 0 0 1 4.8 4.8l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4"/></svg></button><input type="file" multiple hidden data-pimg-file><button type="button" class="toolbtn" data-insert="@" title="Mention a colleague (@)" aria-label="Mention a colleague"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.8"/><path d="M15.8 8.2v5.1a2.5 2.5 0 0 0 5 0V12a8.8 8.8 0 1 0-3.4 6.9"/></svg></button><button type="button" class="toolbtn" data-insert="Task@" title="Assign a task: Task@name" aria-label="Assign a task"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="3.5" width="15" height="17" rx="2.2"/><path d="M8.5 12l2.2 2.2 4.8-4.8"/></svg></button></span><button class="send" type="submit" title="Send (Enter)" aria-label="Send"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l16-7-6 16-3-6.5z"/><path d="M11 14.5L20 5"/></svg></button></div></form><p class="compose-hint">Enter to send · Shift+Enter new line · right-click a message for more</p>`;
  // Each project its own icon colour; Erection lighter, Production deeper (studio.css).
  const hue=isDm||isGroup?null:projectHue(c.code,projects().map(p=>p.code)),head=el.querySelector('.chat-head');
  if(hue!=null){head.style.setProperty('--project-hue',hue);head.dataset.part=chatPart({path:data.path||[],name:c.name,production:!!c.production});}
  // Keep the place in the conversation when it is redrawn (a reaction, a new message while reading older ones).
  const box=el.querySelector('.chat-messages'),sv=scrollSaved[k];delete scrollSaved[k];box.scrollTop=sv&&!sv.bottom?sv.top:box.scrollHeight;el.dataset.cid=c.id;
  const ta=el.querySelector('textarea');ta.value=drafts[k]||'';ta.oninput=()=>{drafts[k]=ta.value;if(ta.value&&Date.now()-lastTyping>3000){lastTyping=Date.now();api('/api/chat/typing',{user:me,id:c.id}).catch(()=>{});}};
  showTyping(el);if(highlight&&jumpTo(el,highlight))highlight=null;
  el.querySelector('[data-close]').onclick=()=>closePane(i);el.dataset.key=k;el.classList.toggle('active',i===active);el.dataset.idx=i;if(!el.dataset.watch){el.dataset.watch='1';const act=()=>setActive(Number(el.dataset.idx));el.addEventListener('focusin',act);el.addEventListener('mousedown',act);}
  if(!isGroup)el.querySelector('[data-team]')?.addEventListener('click',e=>openMembers(Number(e.currentTarget.dataset.team)));el.querySelector('[data-spec]')?.addEventListener('click',()=>onOpenElements?.(c.code,spec.name));
  el.querySelector('[data-pinchat]').onclick=()=>pinChat(k,!(tree.pins||[]).includes(k));
  el.querySelector('[data-more]').onclick=e=>{const r=e.currentTarget.getBoundingClientRect(),on=(tree.pins||[]).includes(k);messageMenu(r.right-200,r.bottom+4,{items:[
   project&&!isDm?{icon:'↗',label:'Open project '+c.code,run:()=>onOpenProject?.(c.code)}:null,spec||rootProject?{icon:'▦',label:spec?.name?'Element list: '+spec.name:'Element counts',run:()=>onOpenElements?.(c.code,spec?.name||'')}:null,project&&!isDm&&!isGroup?{icon:'▤',label:'Team planning of '+c.code,run:()=>onOpenPlanning?.(c.code)}:null,{icon:'📌',label:on?'Unpin chat':'Pin chat',run:()=>pinChat(k,!on)},
   isDm?null:{icon:'✎',label:isGroup?'Rename conversation':'Rename channel',run:()=>openRename(c.id)},isDm?null:{icon:'👥',label:isGroup?'People':'Members',run:()=>isGroup?openNewChat(c.id):openMembers(c.id)},
   isGroup?{icon:'⇥',label:'Leave conversation',danger:true,run:()=>leaveGroup(c.id,c.name)}:null,{icon:'⌕',label:'Search messages',run:()=>{const s=$('#chSearch');s?.focus();}},
   {icon:'×',label:'Close column',run:()=>closePane(i)},!isDm&&!isGroup&&tree.canManage&&groupOfCh(c.id)?.code?{icon:'⇩',label:'Import from Zoho Cliq',run:()=>openCliqImport(groupOfCh(c.id)?.id)}:null,isDm||isGroup||!tree.canManage?null:{icon:'🗑',label:'Delete channel',danger:true,run:()=>openDelete(c.id)}]});};
  el.querySelectorAll('[data-insert]').forEach(b=>b.onclick=()=>{const t=b.dataset.insert,at=ta.selectionStart??ta.value.length,pre=ta.value.slice(0,at),gap=pre&&!/\s$/.test(pre)?' ':'';ta.setRangeText(gap+t,at,ta.selectionEnd??at,'end');ta.focus();ta.dispatchEvent(new Event('input',{bubbles:true}));});el.querySelectorAll('[data-from]').forEach(b=>b.onclick=()=>select({type:'channel',id:Number(b.dataset.from)}));el.querySelector('[data-project]')?.addEventListener('click',()=>onOpenProject?.(c.code));el.querySelector('[data-project-name]')?.addEventListener('click',()=>onOpenProject?.(c.code));el.querySelector('[data-planning]')?.addEventListener('click',()=>onOpenPlanning?.(c.code));
  attachMentions(ta,{people:()=>users.filter(u=>u.id!==me).map(u=>({handle:u.handle||u.id,name:u.name})),channel:()=>!isDm,onChange:v=>{drafts[k]=v;}});
   el.querySelectorAll('[data-tk-reply]').forEach(b=>b.onclick=()=>openThread(Number(b.dataset.tkReply)));
   const form=el.querySelector('form');ta.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}else if(e.key==='Escape'&&replying[k]){e.preventDefault();delete replying[k];el.querySelector('.reply-bar')?.remove();}};
  const fail=msg=>el.querySelector('.dlg-compose')?.insertAdjacentHTML('beforebegin',`<p class="dlg-error" role="alert">${esc(msg)}</p>`);
  // One picture alone goes into the message as an image; anything else (PDF, DWG, Excel, several pictures) as files.
  const pick=async list=>{const errs=[];for(const f of list){try{if(list.length===1&&!pimg[k]&&/^image\/(png|jpeg|webp|gif)$/.test(f.type))pimg[k]=await readImage(f);else{if((pfiles[k]||[]).length>=5)throw new Error('Up to 5 files in one message');(pfiles[k]=pfiles[k]||[]).push(await readFile(f,10485760));}}catch(e){errs.push(e.message);}}
   scrollSaved[k]=keepScroll(el);await renderPane(i,el);el.querySelector('textarea').focus();if(errs.length)fail(errs.join(' '));};
  const file=el.querySelector('[data-pimg-file]');el.querySelector('[data-pimg-attach]').onclick=()=>file.click();file.onchange=()=>file.files.length&&pick([...file.files]);
  el.ondragover=e=>{if([...(e.dataTransfer?.types||[])].includes('Files')){e.preventDefault();el.classList.add('drop');}};el.ondragleave=e=>{if(!el.contains(e.relatedTarget))el.classList.remove('drop');};
  el.ondrop=e=>{el.classList.remove('drop');if(e.dataTransfer?.files?.length){e.preventDefault();pick([...e.dataTransfer.files]);}};
  el.onclick=e=>paneClick(e,i,el,data,k);
  // Like in Telegram: a message shows only its text; right-click (or the menu key, or a long press) opens reactions and actions.
  // The menu presses the message's own hidden buttons, so every action keeps one code path.
  el.oncontextmenu=e=>{const art=e.target.closest('.dlg-msg[data-mid]');if(!art||!el.contains(art)||e.target.closest('.chat-task,a,textarea,input'))return;
   const m=data.messages.find(x=>x.id===Number(art.dataset.mid));if(!m)return;e.preventDefault();
   const top=art.querySelector(':scope > div > .dlg-msg-top'),btn=sel=>top?.querySelector(sel),item=(sel,icon,label,o={})=>btn(sel)?{icon,label,run:()=>btn(sel)?.click(),...o}:null;
   const picked=String(getSelection()||'').trim(),text=picked&&art.contains(getSelection().anchorNode)?picked:m.body;
   let x=e.clientX,y=e.clientY;if(!x&&!y){const b=art.getBoundingClientRect();x=b.left+24;y=b.top+24;}
   messageMenu(x,y,{emojis:config.reactions||['👍','❤️','😂','✅','👀','🙏','🔥','😮'],
    react:async emoji=>{try{await api('/api/chat/message/react',{user:me,id:m.id,emoji});await redraw(i,el);}catch(err){alert(err.message);}},
    items:[item('[data-m-reply]','↩','Reply'),item('[data-m-edit]','✎','Edit'),item('[data-m-pin]','📌',m.pinned_at?'Unpin':'Pin'),
     text?{icon:'⧉',label:text===m.body?'Copy text':'Copy selected text',run:()=>navigator.clipboard?.writeText(text).catch(()=>{})}:null,
     item('[data-m-fwd]','↪','Forward'),item('[data-m-task]','☑','Create task'),item('[data-m-issue]','⚑','Create issue'),
     item('[data-m-del]','🗑','Delete',{danger:true})]});};
  el.querySelector('[data-pimg-x]')?.addEventListener('click',async()=>{delete pimg[k];await renderPane(i,el);});
  ta.onpaste=e=>{const f=[...(e.clipboardData?.files||[])];if(f.length){e.preventDefault();pick(f);}};
  form.onsubmit=async e=>{e.preventDefault();const body=ta.value.trim(),image=pimg[k]||null,files=pfiles[k]||[];if(!body&&!image&&!files.length)return;const send=form.querySelector('[type=submit]');send.disabled=true;let r;try{r=await api('/api/chat/message',{user:me,id:c.id,body,image,files,replyTo:replying[k]?.id});}catch(err){send.disabled=false;fail(err.message);return;}drafts[k]='';delete pimg[k];delete pfiles[k];delete replying[k];lastTyping=0;await renderPane(i,el);el.querySelector('textarea')?.focus();loadTree();if(r.tasks?.length){await loadTasks();renderTasksPanel();}if(r.unknown?.length)el.querySelector('.dlg-compose')?.insertAdjacentHTML('beforebegin',`<p class="dlg-error" role="alert">No person “${esc(r.unknown.join(', '))}” — no task was created. Use ${users.map(u=>'Task@'+(u.handle||u.id)).join(' or ')}.</p>`);};
 }
 const keepScroll=el=>{const b=el.querySelector('.chat-messages');return b?{top:b.scrollTop,bottom:b.scrollHeight-b.scrollTop-b.clientHeight<40}:null;};
 // Scrolls to a message and makes it blink; false when it is not among the messages shown.
 function jumpTo(el,id){const m=el.querySelector(`[data-mid="${Number(id)}"]`);if(!m)return false;m.scrollIntoView({block:'center'});m.classList.remove('flash');void m.offsetWidth;m.classList.add('flash');return true;}
 function showTyping(el){const p=el.querySelector('[data-typing]');if(p)p.textContent=typingText(live.typing[el.dataset.cid]);
  el.querySelectorAll('[data-presence]').forEach(s=>{const id=s.dataset.presence,p=presOf(id);s.className='presence p-'+p.state+(p.state!=='offline'?' on':'');s.title=s.textContent=presLabel(id);const d=s.closest('.chat-pane')?.querySelector('.pane-icon .pres-dot');if(d){d.className='pres-dot p-'+p.state;d.title=presLabel(id);}});}
 async function redraw(i,el){scrollSaved[key(panes[i])]=keepScroll(el);await renderPane(i,el);}
 // Reply, react, forward, pin and the pinned list inside one conversation.
 async function paneClick(e,i,el,data,k){
  const b=e.target.closest('[data-m-reply],[data-m-react],[data-react],[data-m-fwd],[data-m-pin],[data-unpin],[data-jump],[data-pins-toggle],[data-reply-x],[data-file-x]');if(!b||!el.contains(b))return;
  const msgOf=id=>data.messages.find(m=>m.id===Number(id))||data.pinned?.find(m=>m.id===Number(id));
  try{
   if(b.dataset.mReply){const m=msgOf(b.dataset.mReply);replying[k]={id:m.id,name:name(m.author),text:(m.body||(m.image?'🖼 Image':m.files?.length?'📎 '+m.files[0].name:'')).replace(/\s+/g,' ').slice(0,90)};await redraw(i,el);el.querySelector('textarea')?.focus();return;}
   if(b.dataset.replyX!==undefined){delete replying[k];await redraw(i,el);return;}
   if(b.dataset.fileX!==undefined){pfiles[k]?.splice(Number(b.dataset.fileX),1);await redraw(i,el);return;}
   if(b.dataset.mReact){reactionPicker(b,config.reactions||['👍','❤️','😂','✅','👀','🙏','🔥','😮'],async emoji=>{try{await api('/api/chat/message/react',{user:me,id:Number(b.dataset.mReact),emoji});await redraw(i,el);}catch(err){alert(err.message);}});return;}
   if(b.dataset.react){await api('/api/chat/message/react',{user:me,id:Number(b.dataset.react),emoji:b.dataset.emoji});await redraw(i,el);return;}
   if(b.dataset.mPin){await api('/api/chat/message/pin',{user:me,id:Number(b.dataset.mPin),pinned:b.dataset.on!=='1'});await redraw(i,el);return;}
   if(b.dataset.unpin){await api('/api/chat/message/pin',{user:me,id:Number(b.dataset.unpin),pinned:false});await redraw(i,el);return;}
   if(b.dataset.pinsToggle!==undefined){pinsOpen[k]=!pinsOpen[k];await redraw(i,el);return;}
   if(b.dataset.jump){if(!jumpTo(el,b.dataset.jump))alert('That message is older than the ones shown here. Use Search on the left to find it.');return;}
   if(b.dataset.mFwd)openForward(msgOf(b.dataset.mFwd));
  }catch(err){alert(err.message);}
 }
 // Forward: pick a channel or a person, add a comment if you like.
 function openForward(m){
  if(!m)return;const modal=$('#chModal'),close=()=>{modal.hidden=true;};
  const chans=[];for(const g of tree.groups){chans.push([g.id,g.name]);for(const c of g.children){chans.push([c.id,g.name+' › '+c.name]);for(const x of c.children||[])chans.push([x.id,g.name+' › '+c.name+' › '+x.name]);}}
  modal.innerHTML=`<div class="chat-dialog" role="dialog" aria-modal="true" aria-label="Forward message"><div class="chat-dialog-head"><h2>Forward message</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
   <blockquote class="fwd-preview"><b>${esc(name(m.author))}</b> ${esc((m.body||'').slice(0,200))}${m.image?' 🖼':''}${m.files?.length?' 📎 '+m.files.length:''}</blockquote>
   <label>Comment (optional)<input id="fwdNote" maxlength="4000" placeholder="Add a few words…"></label>
   <input id="fwdFind" type="search" placeholder="Find a channel or a person…" aria-label="Find a channel or a person">
   <div class="fwd-list" id="fwdList"></div><p class="dlg-error" id="chError" role="alert"></p></div>`;
  modal.hidden=false;$('#chClose').onclick=close;modal.onclick=ev=>{if(ev.target===modal)close();};
  const draw=()=>{const q=$('#fwdFind').value.trim().toLowerCase(),hit=t=>!q||t.toLowerCase().includes(q);
   $('#fwdList').innerHTML=tree.dms.filter(d=>hit(d.name)).map(d=>`<button type="button" class="as-user" data-fwd-with="${esc(d.user)}"><span class="dlg-avatar small ${uc(d.user)}">${face(d.user)}</span><span><b>${esc(d.name)}</b><small>Direct message</small></span></button>`).join('')+chans.filter(([,t])=>hit(t)).map(([id,t])=>`<button type="button" class="as-user" data-fwd-to="${id}"><span class="chat-hash">#</span><span><b>${esc(t)}</b></span></button>`).join('')||'<p class="chat-none">Nothing found.</p>';
   $('#fwdList').querySelectorAll('button').forEach(x=>x.onclick=async()=>{try{const r=await api('/api/chat/message/forward',{user:me,id:m.id,to:x.dataset.fwdTo?Number(x.dataset.fwdTo):undefined,with:x.dataset.fwdWith,comment:$('#fwdNote').value});close();await loadTree();await select(r.dm?{type:'dm',with:x.dataset.fwdWith}:{type:'channel',id:r.channel});}catch(er){$('#chError').textContent=er.message;}});};
  $('#fwdFind').oninput=draw;draw();$('#fwdFind').focus();
 }
 // Search: results from every channel and your direct messages; a click opens the conversation at that message.
 function renderSearch(){
  const main=$('#chMain');if(!main||mode!=='search')return;const res=searchRes?.results||[];
  const mark=t=>{const h=esc(t),q=esc(searchQ);if(!q)return h;const at=h.toLowerCase().indexOf(q.toLowerCase());return at<0?h:h.slice(0,at)+'<mark>'+h.slice(at,at+q.length)+'</mark>'+h.slice(at+q.length);};
  main.innerHTML=`<div class="tk-page-head"><h2>Search</h2><p>${searchRes?`${res.length===60?'The newest 60':res.length} result${res.length===1?'':'s'} for “${esc(searchQ)}” in messages and file names.`:'Type at least 2 letters.'}</p></div>
   <div class="search-list">${res.map(r=>`<button type="button" class="search-hit" data-hit="${r.id}"><span class="dlg-avatar small ${uc(r.author)}">${face(r.author)}</span><span><span class="search-where">${r.dm?'✉ ':'# '}${esc(r.where)} · ${esc(r.authorName)} · ${when(r.created_at)}</span><span class="search-text">${mark(r.text)}${r.image?' 🖼':''}${r.files.map(f=>' 📎 '+mark(f)).join('')}</span></span></button>`).join('')||(searchRes?'<p class="dlg-empty">Nothing found.</p>':'')}</div>`;
  main.querySelectorAll('[data-hit]').forEach(b=>b.onclick=()=>{const r=res.find(x=>x.id===Number(b.dataset.hit));highlight=r.id;select(r.dm?{type:'dm',with:r.with}:{type:'channel',id:r.channel});});
 }
 async function runSearch(q){searchQ=q.trim();searchRes=searchQ.length<2?null:await api(`/api/chat/search?user=${me}&q=${encodeURIComponent(searchQ)}`).catch(()=>({results:[]}));mode='search';core.hide();renderNav();await renderMain();}
 // Every 3 seconds while Chat is open: who is online and who is typing in the open conversations.
 async function pollLive(){if(!visible||mode!=='panes'||document.hidden)return;const els=[...document.querySelectorAll('.chat-pane[data-cid]')];if(!els.length)return;
  try{live=await api(`/api/chat/live?user=${me}&ids=${els.map(e=>e.dataset.cid).join(',')}`);}catch{return;}
  els.forEach(showTyping);document.querySelectorAll('#chDms [data-dm]').forEach(b=>b.classList.toggle('online',live.online.includes(b.dataset.dm)));}
 async function renderMain(){
  const main=$('#chMain');if(!main)return;
  main.querySelectorAll('.chat-pane[data-key]').forEach(p=>{const s=keepScroll(p);if(s&&!scrollSaved[p.dataset.key])scrollSaved[p.dataset.key]=s;});
  if(mode==='search'){main.className='chat-main chat-card tk-page';renderSearch();renderTasksPanel();return;}
  if(mode!=='issues'&&issueModalOn){$('#chModal').hidden=true;$('#chModal').innerHTML='';issueModalOn=false;}
  if(mode==='dialogs'){main.className='chat-main chat-card';main.innerHTML='<div id="chatDialogs"></div>';renderTasksPanel();await core.show();return;}
  if(mode==='issues'){main.className='chat-main chat-card tk-page';await Promise.all([loadIssues(),loadIssueThread()]);renderIssuesPage();renderTasksPanel();return;}
   if(mode==='tasks'){main.className='chat-main chat-card tk-page';await loadPage();renderTasksPage();renderTasksPanel();return;}
   main.className='chat-main';if(mode!=='panes'||!panes.length){const hc=$('#headCount');if(hc)hc.hidden=true;}
   if(!panes.length){main.innerHTML='<div class="dlg-empty big chat-card"><h2>Chat</h2><p>Pick a channel or a person on the left. Up to three conversations stay open side by side; opening a fourth replaces the oldest.</p></div>';return;}
  const hc=$('#headCount');if(hc){hc.hidden=false;hc.textContent=panes.length+(panes.length===1?' conversation':' conversations');}
  main.innerHTML=`<div class="chat-panes n${panes.length}">${panes.map(()=>'<section class="chat-pane"></section>').join('')}</div>`;
  await Promise.all([...main.querySelectorAll('.chat-pane')].map((el,i)=>renderPane(i,el)));loadTree();renderTasksPanel();
 }
 // What the chat title opens: the Production channel and the project's own channel → all element categories (name ''),
 // a channel under Production → its category (its name, or the name of the branch under Production). Other channels → nothing.
 function specOf(c){if(!c.parent_id)return {name:''};if(c.production)return {name:''};let x=c,up=findCh(x.parent_id);
  while(up){if(up.production)return {name:x.name};x=up;up=x.parent_id?findCh(x.parent_id):null;}return null;}
 // The chat (root channel) a channel belongs to, and its members with roles as a short line everyone in it sees.
 // Group conversations: a people icon, and who is in them (first names, you last).
 const groupIcon='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M15.5 14.2c2.6-.4 4.6 1.2 5 4.3"/></svg>';
 const groupWho=(g,full)=>{const others=g.members.filter(u=>u!==me).map(u=>full?name(u):String(name(u)).split(/\s+/)[0]);return (others.length?others.join(', '):'Only you')+(full?' and you':'');};
 async function leaveGroup(id,label){if(!confirm(`Leave “${label}”? You stop seeing its messages; the others keep them. Someone in it can add you back.`))return;
  try{await api('/api/chat/group/leave',{user:me,id});panes=panes.filter(v=>!(v.type==='channel'&&v.id===id));savePanes();await loadTree();renderMain();}catch(e){alert(e.message);}}
 // New conversation (everyone): one person opens the direct messages with them; two or more start a group conversation.
 // With a group id: change who is in that conversation.
 function openNewChat(groupId){
  const modal=$('#chModal'),g=groupId?(tree.chats||[]).find(x=>x.id===groupId):null,people=[...tree.dms].sort((a,b)=>a.name.localeCompare(b.name));
  const picked=new Set(g?g.members.filter(u=>u!==me):[]);let q='';
  const draw=()=>{
   const shown=people.filter(p=>!q||p.name.toLowerCase().includes(q)||p.user.toLowerCase().includes(q)),n=picked.size;
   const go=g?'Save':n===1?'Open chat':n>1?'Start conversation':'Choose people';
   modal.innerHTML=`<div class="chat-dialog" role="dialog" aria-modal="true" aria-label="${g?'People in the conversation':'New conversation'}"><div class="chat-dialog-head"><h2>${g?'People · '+esc(g.name):'New conversation'}</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
    <p class="chat-hint">${g?'Tick who is in this conversation. Everyone in it can add people, rename it or leave.':'Tick one person for a private chat, or several for a group conversation. Only the people in it see it.'}</p>
    <input id="ncFind" type="search" placeholder="Find a person…" aria-label="Find a person" value="${esc(q)}">
    <div class="nc-list">${shown.map(p=>`<label class="nc-row${picked.has(p.user)?' on':''}"><input type="checkbox" value="${esc(p.user)}" ${picked.has(p.user)?'checked':''}><span class="dlg-avatar small ${uc(p.user)}">${face(p.user)}${dot(p.user)}</span><span><b>${esc(p.name)}</b><small>${esc(p.role||'')}</small></span></label>`).join('')||'<p class="chat-none">Nobody with this name.</p>'}</div>
    ${!g&&n>1?`<label>Name of the conversation<input id="ncName" maxlength="80" placeholder="For example: 2411 erection team (optional)"></label>`:''}
    <p class="dlg-error" id="chError" role="alert"></p><div class="dlg-compose-actions"><span class="chat-hint">${n?`${n} ${n===1?'person':'people'} chosen`:''}</span><span><button class="button" id="chCancel" type="button">Cancel</button> <button class="primary" id="chGo" ${n||g?'':'disabled'}>${go}</button></span></div></div>`;
   modal.hidden=false;$('#chClose').onclick=$('#chCancel').onclick=()=>{modal.hidden=true;};modal.onclick=e=>{if(e.target===modal)modal.hidden=true;};
   const find=$('#ncFind');find.oninput=()=>{q=find.value.trim().toLowerCase();const at=find.selectionStart;draw();const f=$('#ncFind');f.focus();f.setSelectionRange(at,at);};
   $$('#chModal .nc-row input').forEach(i=>i.onchange=()=>{const name=$('#ncName')?.value;i.checked?picked.add(i.value):picked.delete(i.value);draw();if(name&&$('#ncName'))$('#ncName').value=name;});
   $('#chGo').onclick=async()=>{try{
     if(g){await api('/api/chat/group/members',{user:me,id:g.id,members:[me,...picked]});modal.hidden=true;await loadTree();renderMain();return;}
     if(picked.size===1){modal.hidden=true;select({type:'dm',with:[...picked][0]});return;}
     const r=await api('/api/chat/group',{user:me,name:$('#ncName')?.value||'',members:[...picked]});modal.hidden=true;await loadTree();select({type:'channel',id:r.id});
    }catch(err){$('#chError').textContent=err.message;}};
  };draw();$('#ncFind').focus();
 }
 // Import from Zoho Cliq (administrator): read Cliq channels into a bundle, match the people, choose where each channel
 // goes, import. The same bundle can be downloaded and imported into the development copy first.
 async function openCliqImport(rootId){
  const modal=$('#chModal'),g=tree.groups.find(x=>x.id===rootId);if(!g)return;
  const targets=[];for(const c of g.children){targets.push({id:c.id,name:c.name,production:c.production});for(const x of c.children||[])targets.push({id:x.id,name:c.name+' › '+x.name});}
  const autoTarget=n=>{const k=String(n).toLowerCase();const exact=targets.find(t=>t.name.toLowerCase()===k);if(exact)return exact.id;if(k==='tickets'||k==='production')return targets.find(t=>t.production)?.id||'';return '';};
  let st={},found=null,bundle=null,map={},dest={},msg='',poll=null;
  const close=()=>{clearTimeout(poll);modal.hidden=true;};
  const when=t=>t?new Date(t).toLocaleDateString():'—';
  async function loadBundle(id){bundle=await api('/api/cliq/bundle?id='+encodeURIComponent(id));map={};dest={};for(const p of bundle.people)map[p.id]=p.guess?.id||'';for(const c of bundle.channels)dest[c.id]=autoTarget(c.name);draw();}
  async function watch(){try{st=await api('/api/cliq/status');}catch(e){msg=e.message;}
   if(st.job?.state==='reading'){draw();poll=setTimeout(watch,2000);return;}
   if(st.job?.state==='done'&&st.job.result&&(!bundle||bundle.id!==st.job.result.id)){await loadBundle(st.job.result.id);return;}draw();}
  function draw(){
   const job=st.job,reading=job?.state==='reading';
   const people=bundle?bundle.people.filter(p=>p.messages):[],missing=people.filter(p=>!map[p.id]).length;
   modal.innerHTML=`<div class="chat-dialog is-wide" role="dialog" aria-modal="true" aria-label="Import from Zoho Cliq"><div class="chat-dialog-head"><h2>Import from Zoho Cliq · ${esc(g.name)}</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
    ${bundle?'':`<p class="chat-hint">${st.authorized?'Find the Cliq channels of this project and read them. Reading only reads from Cliq; nothing is added to Chat until you press Import.':'CEG One may not read Cliq yet: open the Zoho connection and press <b>Allow reading Cliq</b>. You can still open a bundle file read on another CEG One.'}</p>
    ${st.authorized?`<div class="dlg-row"><input id="cqFind" value="${esc(g.code||'')}" placeholder="Cliq team or channel name" aria-label="Cliq channel name"><button class="button" id="cqSearch" type="button" ${reading?'disabled':''}>Find in Cliq</button></div>`:''}
    ${found?`<div class="nc-list">${found.map(c=>`<label class="nc-row"><input type="checkbox" value="${esc(c.id)}" checked><span><b>#${esc(c.name)}</b><small>${esc(c.team)} · ${c.messages} messages · ${c.members} people</small></span></label>`).join('')||'<p class="chat-none">No Cliq channel with this name.</p>'}</div>`:''}
    ${reading?`<p class="chat-hint">⏳ ${esc(job.progress||'Reading…')} (pictures are read slowly to stay under Cliq's limits)</p>`:''}
    ${job?.state==='failed'?`<p class="dlg-error">${esc(job.error)}</p>`:''}
    <div class="dlg-row">${(st.bundles||[]).length?`<select id="cqOld" aria-label="Earlier bundles"><option value="">Open an earlier bundle…</option>${st.bundles.map(b=>`<option>${esc(b)}</option>`).join('')}</select>`:''}<label class="button">Open a bundle file…<input type="file" id="cqFile" accept=".json,application/json" hidden></label></div>`}
    ${bundle?`<p class="chat-hint">Read from Cliq ${esc(new Date(bundle.readAt).toLocaleString())}. Check who is who and where each channel goes, then press Import. Messages keep their author and date, nobody gets a notification, and importing again adds nothing twice.</p>
     <table class="chat-members"><thead><tr><th>Cliq channel</th><th>Messages</th><th>Goes to</th></tr></thead><tbody>${bundle.channels.map(c=>`<tr><td><b>#${esc(c.name)}</b><br><small>${when(c.from)} – ${when(c.to)}</small></td><td>${c.messages}${c.files?` <small>(${c.files} files${c.skipped?`, ${c.skipped} stayed in Cliq`:''})</small>`:''}</td><td><select data-dest="${esc(c.id)}" aria-label="Where #${esc(c.name)} goes"><option value="">— skip —</option>${targets.map(t=>`<option value="${t.id}"${String(dest[c.id])===String(t.id)?' selected':''}>${esc(t.name)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
     <table class="chat-members"><thead><tr><th>Person in Cliq</th><th>Is in CEG One</th></tr></thead><tbody>${people.map(p=>`<tr><td><b>${esc(p.name)}</b><br><small>${esc(p.email||'')} · ${p.messages} messages</small></td><td><select data-who="${esc(p.id)}" aria-label="${esc(p.name)} in CEG One"><option value="">— choose —</option>${bundle.candidates.map(c=>`<option value="${esc(c.id)}"${map[p.id]===c.id?' selected':''}>${esc(c.name)} (@${esc(c.handle)})</option>`).join('')}</select>${p.guess?` <small>matched by ${esc(p.guess.why)}</small>`:''}</td></tr>`).join('')}</tbody></table>`:''}
    <p class="dlg-error" id="chError" role="alert">${esc(msg)}</p>
    <div class="dlg-compose-actions"><span>${bundle?`<a class="button" href="/api/cliq/bundle/download?id=${encodeURIComponent(bundle.id)}" download>Download bundle</a> <button class="button" id="cqBack" type="button">Back</button>`:''}</span><span><button class="button" id="chCancel" type="button">Close</button> ${bundle?`<button class="primary" id="cqImport" ${missing?'disabled title="Match every person first"':''}>Import</button>`:found&&st.authorized?`<button class="primary" id="cqRead" ${reading?'disabled':''}>Read from Cliq</button>`:''}</span></div></div>`;
   modal.hidden=false;$('#chClose').onclick=$('#chCancel').onclick=close;
   const fail=e=>{msg=e.message;draw();};
   $('#cqSearch')?.addEventListener('click',async()=>{try{msg='';found=await api('/api/cliq/channels?name='+encodeURIComponent($('#cqFind').value.trim()));draw();}catch(e){fail(e);}});
   $('#cqFind')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#cqSearch').click();}});
   $('#cqRead')?.addEventListener('click',async()=>{const ids=$$('#chModal .nc-row input:checked').map(i=>i.value);if(!ids.length){msg='Tick at least one channel.';draw();return;}try{msg='';st.job=await api('/api/cliq/read',{channels:ids});found=null;watch();}catch(e){fail(e);}});
   $('#cqOld')?.addEventListener('change',e=>{if(e.target.value)loadBundle(e.target.value).catch(fail);});
   $('#cqFile')?.addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{msg='Opening '+f.name+'…';draw();const r=await api('/api/cliq/bundle/upload',JSON.parse(await f.text()));msg='';await loadBundle(r.id);}catch(er){fail(er);}});
   $('#cqBack')?.addEventListener('click',()=>{bundle=null;msg='';watch();});
   $$('#chModal [data-dest]').forEach(s=>s.onchange=()=>{dest[s.dataset.dest]=s.value;});
   $$('#chModal [data-who]').forEach(s=>s.onchange=()=>{map[s.dataset.who]=s.value;draw();});
   $('#cqImport')?.addEventListener('click',async()=>{const chosen=bundle.channels.filter(c=>dest[c.id]),n=chosen.reduce((s,c)=>s+c.messages,0);if(!chosen.length){msg='Choose where at least one channel goes.';draw();return;}
    if(!confirm(`Import ${n} message(s) from ${chosen.map(c=>'#'+c.name).join(', ')} into ${g.name}?`))return;
    try{const r=await api('/api/cliq/import',{id:bundle.id,targets:dest,people:map});msg='';close();await loadTree();alert('Imported: '+r.imported.map(x=>`#${x.channel} — ${x.added} added${x.skipped?`, ${x.skipped} already there`:''}`).join('; '));renderMain();}catch(e){fail(e);}});
  }
  watch();
 }
 const groupOfCh=id=>tree.groups.find(g=>g.id===id||g.children.some(c=>c.id===id||(c.children||[]).some(x=>x.id===id)));
 // Members of the project (or workspace) chat: a people icon with their number in the header; the list opens on click.
 const teamBtn=c=>{const g=groupOfCh(c.id);if(!g?.team?.length)return '';const who=m=>m.name+(m.roles.length?' — '+m.roles.join(', '):'');
  return `<button type="button" class="icon-btn pane-team-btn" data-team="${g.id}" title="${esc('Members of this chat:\n'+g.team.map(who).join('\n'))}" aria-label="Members of this chat (${g.team.length})"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M15.5 14.2c2.6-.4 4.6 1.2 5 4.3"/></svg><b>${g.team.length}</b></button>`;};
 const findCh=id=>{for(const g of tree.chats||[])if(g.id===id)return {...g,kind:'group'};for(const g of tree.groups){if(g.id===id)return g;for(const c of g.children){if(c.id===id)return c;for(const x of c.children||[])if(x.id===id)return x;}}return null;};
 function openRename(id){
  const c=findCh(id),modal=$('#chModal');if(!c)return;
  modal.innerHTML=`<div class="chat-dialog" role="dialog" aria-modal="true" aria-label="Rename"><div class="chat-dialog-head"><h2>${c.kind==='group'?'Rename conversation':'Rename channel'}</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
   <label>Name<input id="chName" maxlength="${c.parent_id?40:80}" value="${esc(c.name)}"></label>${c.production?'<p class="chat-hint">“Tickets” is the production channel: it collects the messages of its sub-channels. A renamed channel stops doing that.</p>':''}
   <p class="dlg-error" id="chError" role="alert"></p><div class="dlg-compose-actions"><span></span><span><button class="button" id="chCancel" type="button">Cancel</button> <button class="primary" id="chGo">Save</button></span></div></div>`;
  modal.hidden=false;const input=$('#chName');input.focus();input.select();
  $('#chClose').onclick=$('#chCancel').onclick=()=>{modal.hidden=true;};modal.onclick=e=>{if(e.target===modal)modal.hidden=true;};
  const save=async()=>{try{await api('/api/chat/rename',{user:me,id,name:input.value});modal.hidden=true;await loadTree();renderMain();}catch(err){$('#chError').textContent=err.message;}};
  $('#chGo').onclick=save;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save();}};
 }
 // Members of a project chat (or the workspace chat) with all its channels. Only the administrator changes them;
 // with nobody ticked the chat is open to everyone who has the Chat tab.
 async function openMembers(id){
  const modal=$('#chModal');let info;try{info=await api('/api/chat/members?id='+id);}catch(e){alert(e.message);return;}
  // You once, under your own name (a second sign-in of the same name is the same person in this list).
  const myName=name(me),people=[{user:me,name:myName+' (you)'},...(tree.dms||[]).filter(d=>d.name!==myName)].sort((a,b)=>a.user===me?-1:b.user===me?1:a.name.localeCompare(b.name));
  const roles=info.roles||[],max=info.maxRoles||2,edit=info.canManage;
  // on: person → [role, role]; other: "person|slot" written in the person's own words.
  const on=new Map(info.members.map(m=>[m.id,[...(m.roles||[])]])),other=new Set();
  for(const [u,rs] of on)rs.forEach((r,k)=>{if(r&&!roles.includes(r))other.add(u+'|'+k);});
  if(!edit){
   const list=info.members;
   modal.innerHTML=`<div class="chat-dialog is-wide" role="dialog" aria-modal="true" aria-label="Chat members"><div class="chat-dialog-head"><h2>Members · ${esc(info.name)}</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
    ${list.length?`<table class="chat-members"><thead><tr><th>Who sees the chat</th><th>Role</th></tr></thead><tbody>${list.map(m=>`<tr><td>${esc(m.id===me?myName+' (you)':m.name)}</td><td>${m.roles.length?m.roles.map(r=>`<span class="chat-role">${esc(r)}</span>`).join(' '):'<span class="chat-none">—</span>'}</td></tr>`).join('')}</tbody></table>`:'<p class="chat-none">Open to everyone.</p>'}
    <div class="dlg-compose-actions"><span class="chat-hint">The administrator sets the members and roles.</span><span><button class="button" id="chCancel" type="button">Close</button></span></div></div>`;
   modal.hidden=false;$('#chClose').onclick=$('#chCancel').onclick=()=>{modal.hidden=true;};modal.onclick=e=>{if(e.target===modal)modal.hidden=true;};return;
  }
  const draw=()=>{
   const picker=(p,k)=>{const rs=on.get(p.user)||[],r=rs[k]||'',custom=other.has(p.user+'|'+k);
    return `<span class="chat-role-pick"><select data-role="${esc(p.user)}" data-slot="${k}" aria-label="${k?'Second role':'Role'} of ${esc(p.name)}"><option value="">${k?'+ second role':'— Role —'}</option>${roles.map(x=>`<option${x===r&&!custom?' selected':''}>${esc(x)}</option>`).join('')}<option value="__other"${custom?' selected':''}>Other…</option></select>${custom?`<input data-own="${esc(p.user)}" data-slot="${k}" maxlength="40" value="${esc(r)}" placeholder="Write the role" aria-label="Own role of ${esc(p.name)}">`:''}</span>`;};
   const roleCell=p=>{if(!on.has(p.user))return '<td></td>';const rs=on.get(p.user);let html=picker(p,0);if(max>1&&(rs[0]||other.has(p.user+'|0')))html+=picker(p,1);return `<td>${html}</td>`;};
   const row=p=>`<tr class="${on.has(p.user)?'on':''}"><td><label class="chat-mem-name"><input type="checkbox" value="${esc(p.user)}" ${on.has(p.user)?'checked':''}> ${esc(p.name)}</label></td>${roleCell(p)}</tr>`;
   modal.innerHTML=`<div class="chat-dialog is-wide" role="dialog" aria-modal="true" aria-label="Chat members"><div class="chat-dialog-head"><h2>Members · ${esc(info.name)}</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
    <p class="chat-hint">${on.size?`Only the ticked people (${on.size}) and the administrator see this chat and all its channels. Up to ${max} roles each; everyone in the chat sees them under the chat's name.`:info.code?'Nobody ticked: only the administrator sees this project chat. Tick the people who work on the project and give each a role.':'Nobody ticked: everyone who has the Chat tab sees this chat.'}</p>
    <table class="chat-members"><thead><tr><th>Who sees the chat</th><th>Role</th></tr></thead><tbody>${people.map(row).join('')}</tbody></table>
    <p class="dlg-error" id="chError" role="alert"></p><div class="dlg-compose-actions"><span>${on.size?`<button class="button" id="chAll" type="button">${info.code?'Untick all':'Open to everyone'}</button>`:''}</span><span><button class="button" id="chCancel" type="button">Cancel</button> <button class="primary" id="chGo">Save</button></span></div></div>`;
   modal.hidden=false;$('#chClose').onclick=$('#chCancel').onclick=()=>{modal.hidden=true;};modal.onclick=e=>{if(e.target===modal)modal.hidden=true;};
   $$('#chModal .chat-members input[type=checkbox]').forEach(i=>i.onchange=()=>{if(i.checked)on.set(i.value,on.get(i.value)||[]);else{on.delete(i.value);other.delete(i.value+'|0');other.delete(i.value+'|1');}draw();});
   $$('#chModal [data-role]').forEach(s=>s.onchange=()=>{const u=s.dataset.role,k=Number(s.dataset.slot),rs=on.get(u)||[];
    if(s.value==='__other'){other.add(u+'|'+k);rs[k]='';}else{other.delete(u+'|'+k);rs[k]=s.value;}
    if(k===0&&!rs[0]&&!other.has(u+'|0')){rs.length=0;other.delete(u+'|1');}on.set(u,rs);draw();if(s.value==='__other')$(`#chModal [data-own="${CSS.escape(u)}"][data-slot="${k}"]`)?.focus();});
   $$('#chModal [data-own]').forEach(i=>i.oninput=()=>{const rs=on.get(i.dataset.own)||[];rs[Number(i.dataset.slot)]=i.value;on.set(i.dataset.own,rs);});
   const all=$('#chAll');if(all)all.onclick=()=>{on.clear();other.clear();draw();};
   $('#chGo').onclick=async()=>{try{await api('/api/chat/members',{user:me,id:info.id,members:[...on].map(([u,rs])=>({id:u,roles:rs.map(r=>String(r||'').trim()).filter(Boolean)}))});modal.hidden=true;await loadTree();renderMain();}catch(err){$('#chError').textContent=err.message;}};
  };draw();
 }
 async function openDelete(id){
  const c=findCh(id),modal=$('#chModal');if(!c)return;let info={channels:1,messages:0};try{info=await api('/api/chat/info?id='+id);}catch{}
  modal.innerHTML=`<div class="chat-dialog" role="alertdialog" aria-modal="true" aria-label="Delete channel"><div class="chat-dialog-head"><h2>Delete channel</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
   <p>Delete <b>${esc(c.name)}</b>? This removes ${info.channels} channel${info.channels===1?'':'s'}${info.channels>1?' (with all sub-channels)':''} and ${info.messages} message${info.messages===1?'':'s'} for everyone. This cannot be undone.</p>
   <p class="dlg-error" id="chError" role="alert"></p><div class="dlg-compose-actions"><span></span><span><button class="button" id="chCancel" type="button">Cancel</button> <button class="primary danger" id="chGo">Delete</button></span></div></div>`;
  modal.hidden=false;$('#chCancel').focus();$('#chClose').onclick=$('#chCancel').onclick=()=>{modal.hidden=true;};modal.onclick=e=>{if(e.target===modal)modal.hidden=true;};
  $('#chGo').onclick=async()=>{try{const r=await api('/api/chat/delete',{user:me,id});modal.hidden=true;panes=panes.filter(v=>!(v.type==='channel'&&r.removed.includes(v.id)));savePanes();await loadTree();panes=panes.filter(valid);renderNav();renderMain();}catch(err){$('#chError').textContent=err.message;}};
 }
 // Production sub-channels: offer the project's production categories (from Zoho) and the standard packages.
 async function openProduction(parentId,code){
  const modal=$('#chModal'),p=projects().find(x=>x.code===code),g=tree.groups.find(x=>x.children.some(c=>c.id===parentId)),prod=g?.children.find(c=>c.id===parentId),have=new Set((prod?.children||[]).map(c=>c.name.toLowerCase()));
  let opts={packages:[],categories:[],note:''};try{opts=await api('/api/chat/production-options?code='+encodeURIComponent(code));}catch(e){opts.note=e.message;}
  const state={checked:new Set(),custom:[]};
  const draw=()=>{
   const chip=n=>{const ex=have.has(n.toLowerCase());return `<label class="chat-chip ${ex?'off':''}"><input type="checkbox" value="${esc(n)}" ${ex?'disabled':''} ${state.checked.has(n)&&!ex?'checked':''}><span>${ex?'✓ ':'› '}${esc(n)}</span></label>`;};
   const will=[...state.checked].filter(n=>!have.has(n.toLowerCase()));
   modal.innerHTML=`<div class="chat-dialog" role="dialog" aria-modal="true" aria-label="Add element channels"><div class="chat-dialog-head"><h2>Production elements</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
    <p class="chat-hint">Inside <b># Tickets</b> of <b>${esc(code)} ${esc(p?.name||'')}</b>. Pick the elements to open a channel for.</p>
    ${opts.categories.length?`<h3 class="chat-sub-h">This project in Zoho</h3><div class="chat-chips">${opts.categories.map(chip).join('')}</div>`:''}
    <h3 class="chat-sub-h">Standard precast elements</h3><div class="chat-chips">${opts.packages.map(chip).join('')}</div>
    ${state.custom.length?`<h3 class="chat-sub-h">Your own</h3><div class="chat-chips">${state.custom.map(chip).join('')}</div>`:''}
    ${opts.note?`<p class="chat-hint">${esc(opts.note)}</p>`:''}
    <div class="dlg-row"><input id="chCustom" maxlength="40" placeholder="Another name…"><button class="button" id="chCustomAdd" type="button">Add</button></div>
    <p class="dlg-error" id="chError" role="alert"></p><div class="dlg-compose-actions"><span class="chat-hint">${will.length?`${will.length} to create`:'Nothing selected'}</span><span><button class="button" id="chCancel" type="button">Cancel</button> <button class="primary" id="chGo" ${will.length?'':'disabled'}>Create</button></span></div></div>`;
   modal.hidden=false;$('#chClose').onclick=$('#chCancel').onclick=()=>{modal.hidden=true;};modal.onclick=e=>{if(e.target===modal)modal.hidden=true;};
   $$('#chModal .chat-chip input').forEach(i=>i.onchange=()=>{i.checked?state.checked.add(i.value):state.checked.delete(i.value);draw();});
   const add=()=>{const v=$('#chCustom').value.replace(/\s+/g,' ').trim();if(!v)return;const all=[...opts.categories,...opts.packages,...state.custom];const real=all.find(n=>n.toLowerCase()===v.toLowerCase());if(!real)state.custom.push(v);const n=real||v;if(!have.has(n.toLowerCase()))state.checked.add(n);draw();};
   $('#chCustomAdd').onclick=add;$('#chCustom').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add();}};
   $('#chGo').onclick=async()=>{try{const r=await api('/api/chat/production',{user:me,parentId,names:will});modal.hidden=true;collapsed.delete(g.id);saveCollapsed();await loadTree();select({type:'channel',id:r.created[0]});}catch(err){$('#chError').textContent=err.message;}};
  };draw();
 }
 // Create channel: pick where (CEG-UKRAINE or a project from the system), then which sub-channels to add.
 function openCreate(preCode){
  const modal=$('#chModal'),list=projects(),state={scope:preCode?'project':(preCode===''?'workspace':'project'),code:preCode||(list.find(x=>!tree.groups.some(g=>g.code===x.code))||list[0])?.code||'',custom:[],checked:new Set()};
  if(preCode==='')state.scope='workspace';
  const groupOf=code=>tree.groups.find(g=>(g.code||'')===code);
  const draw=()=>{
   const code=state.scope==='workspace'?'':state.code,g=groupOf(code),have=new Set((g?.children||[]).map(c=>c.name.toLowerCase())),presets=state.scope==='workspace'?config.workspace.presets:config.projectPresets;
   const names=[...presets,...state.custom.filter(n=>!presets.includes(n))],p=list.find(x=>x.code===code);
   if(!state.init||state.init!==state.scope+code){state.init=state.scope+code;state.checked=new Set(!g&&state.scope==='project'?['Tickets','Erection','Incoming'].filter(n=>names.includes(n)):[]);}
   const will=[...state.checked].filter(n=>!have.has(n.toLowerCase()));
   modal.innerHTML=`<div class="chat-dialog" role="dialog" aria-modal="true" aria-label="Create channel"><div class="chat-dialog-head"><h2>Create channel</h2><button class="chat-x" id="chClose" aria-label="Close">×</button></div>
    <div class="segments" id="chScope"><button data-scope="project" class="${state.scope==='project'?'selected':''}">Project</button><button data-scope="workspace" class="${state.scope==='workspace'?'selected':''}">CEG-UKRAINE</button></div>
    ${state.scope==='project'?`<label>Project from the system<select id="chProjectPick">${list.map(x=>`<option value="${esc(x.code)}" ${x.code===state.code?'selected':''}>${esc(x.code)} · ${esc(x.name)}${groupOf(x.code)?'  (has channels)':''}</option>`).join('')}</select></label>`:''}
    <p class="chat-hint">${g?`Adds sub-channels to the existing channel <b>${esc(g.name)}</b>.`:`A new channel <b>${esc(state.scope==='workspace'?'CEG-UKRAINE':code+' '+(p?.name||''))}</b> will be created. Its sub-channels appear as a branch under it.`}</p>
    <div class="chat-chips" id="chChips">${names.map(n=>{const exists=have.has(n.toLowerCase());return `<label class="chat-chip ${exists?'off':''}"><input type="checkbox" value="${esc(n)}" ${exists?'disabled':''} ${state.checked.has(n)&&!exists?'checked':''}><span>${exists?'✓ ':'# '}${esc(n)}</span></label>`;}).join('')}</div>
    <div class="dlg-row"><input id="chCustom" maxlength="40" placeholder="Another sub-channel name…"><button class="button" id="chCustomAdd" type="button">Add</button></div>
    <p class="dlg-error" id="chError" role="alert"></p><div class="dlg-compose-actions"><span class="chat-hint">${will.length?`${will.length} sub-channel${will.length>1?'s':''} to create`:g?'Nothing selected':'Channel only, no sub-channels'}</span><span><button class="button" id="chCancel" type="button">Cancel</button> <button class="primary" id="chGo" ${g&&!will.length?'disabled':''}>Create</button></span></div></div>`;
   modal.hidden=false;
   $('#chClose').onclick=$('#chCancel').onclick=()=>{modal.hidden=true;};modal.onclick=e=>{if(e.target===modal)modal.hidden=true;};
   $$('#chScope [data-scope]').forEach(b=>b.onclick=()=>{state.scope=b.dataset.scope;draw();});
   $('#chProjectPick')?.addEventListener('change',e=>{state.code=e.target.value;draw();});
   $$('#chChips input').forEach(i=>i.onchange=()=>{i.checked?state.checked.add(i.value):state.checked.delete(i.value);draw();});
   const add=()=>{const v=$('#chCustom').value.replace(/\s+/g,' ').trim();if(!v)return;if(!names.some(n=>n.toLowerCase()===v.toLowerCase())){state.custom.push(v);}const real=names.find(n=>n.toLowerCase()===v.toLowerCase())||v;if(!have.has(real.toLowerCase()))state.checked.add(real);draw();};
   $('#chCustomAdd').onclick=add;$('#chCustom').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add();}};
   $('#chGo').onclick=async()=>{try{const r=await api('/api/chat/channels',{user:me,code,names:will});modal.hidden=true;await loadTree();select({type:'channel',id:r.created.find(i=>i!==r.groupId)||r.groupId});}catch(err){$('#chError').textContent=err.message;}};
  };draw();
 }
 async function poll(){if(!visible)return;try{await loadTree();const th0=thread?thread.messages.length:0,ch=await loadTasks();if(openTask)await loadThread();if((ch||(thread?thread.messages.length:0)!==th0)&&!typing()){if(mode==='tasks'){await loadPage();renderTasksPage();}else if(mode==='panes')renderTasksPanel();}
   if(mode==='issues'){const chI=await loadIssues();if(openIssue)await loadIssueThread();if(chI&&!typing())renderIssuesPage();}if(mode!=='panes')return;const act=document.activeElement;
  const changed=await Promise.all(panes.map(async v=>{const d=await api(v.type==='dm'?`/api/chat/dm?user=${me}&with=${v.with}`:`/api/chat/messages?user=${me}&id=${v.id}`).catch(()=>null);return d&&sigs[key(v)]!==sigOf(d);}));
  if(changed.some(Boolean)&&!(act&&act.tagName==='TEXTAREA'&&act.value))renderMain();}catch{}}
 const fallback=()=>{const g=tree.groups[0];return g?[{type:'channel',id:g.children[0]?.id||g.id}]:[];};
 // A saved column is still valid if its channel exists at any depth (also an element channel such as DT's under Production).
 const valid=v=>v.type==='dm'?tree.dms.some(d=>d.user===v.with):!!findCh(v.id);
 return {
  // Opened from a pop-up notification: an issue, or a direct message / channel.
  openIssue(id){core.go(id);},
  openConversation(v){pendingView=v;showPageRef?.('dialogs');},
  async init(showPage){showPageRef=showPage;document.addEventListener('click',toolClick,true);
   $('#taskListBtn')?.addEventListener('click',()=>{if(mode==='panes')return toggleTasks();const v=panes[active]||panes.at(-1)||fallback()[0];if(v)select(v).then(()=>toggleTasks(true));});
   document.addEventListener('keydown',e=>{if(!visible)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();const s=$('#chSearch');s?.focus();s?.select();}else if(e.key==='Escape'&&panelOn&&mode==='panes'&&!e.defaultPrevented&&!document.querySelector('.msg-menu,.react-pick')&&$('#chModal')?.hidden!==false&&!e.target.closest?.('textarea,input'))toggleTasks(false);});await core.init(showPage);users=core.users();config=await api('/api/chat/config').catch(()=>config);try{panes=JSON.parse(store.get('ceg.chatPanes','[]'))||[];}catch{panes=[];}await loadTree().catch(()=>{});await loadTasks();timer=setInterval(()=>{if(visible)poll();else loadTree().catch(()=>{});},10000);liveTimer=setInterval(pollLive,3000);if(visible)this.show();},
  async show(){visible=true;const tb=$('#taskListBtn');if(tb)tb.hidden=false;if(!users.length)return;await core.refreshUsers?.();me=core.me();{const j=core.takeJump();if(j){mode='issues';issueProject='';issueStatus='All';issueScope='all';if(typeof j==='number'){openIssue=j;}}}
   shell();await loadTree().catch(()=>{});await loadTasks();panes=panes.filter(valid).slice(-MAX);if(mode==='panes'&&!panes.length)panes=fallback();
   renderNav();if(mode!=='dialogs')core.hide();await renderMain();
   if(pendingView){const v=pendingView;pendingView=null;if(valid(v))await select(v);}},
  hide(){visible=false;core.hide();const tb=$('#taskListBtn');if(tb)tb.hidden=true;},
  userChanged(){me=core.me();openIssue=null;issueThread=null;openTask=null;thread=null;panes=panes.filter(v=>!(v.type==='dm'&&v.with===me));sigs={};if(visible)this.show();else loadTree().catch(()=>{});}
 };
}
