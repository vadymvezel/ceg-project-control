// Messenger parts of a Chat message: reply quote, "forwarded from", attached files, reactions, pinned bar and
// "…is typing". Pure HTML builders (tested in node) plus two small browser helpers.
export const fmtSize=n=>n<1024?n+' B':n<1048576?Math.round(n/1024)+' KB':(n/1048576).toFixed(n<10485760?1:0)+' MB';
const ext=name=>String(name).split('.').pop().toLowerCase();
export function fileIcon(name,type=''){
 const e=ext(name);
 if(/^image\//.test(type)||['png','jpg','jpeg','gif','webp','bmp'].includes(e))return '🖼';
 if(e==='pdf')return '📕';if(['xls','xlsx','csv'].includes(e))return '📊';if(['doc','docx','rtf','txt'].includes(e))return '📝';
 if(['dwg','dxf','ifc','rvt','tekla','db1','nwd','nwc'].includes(e))return '📐';if(['zip','rar','7z'].includes(e))return '🗜';return '📄';
}
const isPicture=f=>/^image\/(png|jpeg|gif|webp)$/.test(f.type||'');
export const fileUrl=(id,download)=>`/api/chat/file?id=${Number(id)}${download?'&download=1':''}`;

// The quoted message above a reply; a click scrolls to it.
export function quoteHtml(m,esc){
 if(!m.reply)return '';const r=m.reply;
 if(r.deleted)return '<div class="m-quote gone">↩ Deleted message</div>';
 const what=r.text||(r.image?'🖼 Image':r.file?'📎 '+r.file:'');
 return `<button type="button" class="m-quote" data-jump="${r.id}" title="Show the original message"><b>${esc(r.authorName)}</b><span>${esc(what)}</span></button>`;
}
export const forwardHtml=(m,esc)=>m.forwarded_from?`<p class="m-fwd">↪ Forwarded from <b>${esc(m.forwardedName||m.forwarded_from)}</b></p>`:'';
// Pictures show as pictures; everything else as a file card that downloads.
export function filesHtml(m,esc){
 const list=m.files||[];if(!list.length)return '';
 return `<div class="m-files">${list.map(f=>isPicture(f)
  ?`<img class="chat-img m-file-img" src="${fileUrl(f.id)}" alt="${esc(f.name)}" title="${esc(f.name)} — click to open full screen" loading="lazy">`
  :`<a class="m-file" href="${fileUrl(f.id,true)}" download="${esc(f.name)}" title="Download ${esc(f.name)}"><span class="m-file-ico">${fileIcon(f.name,f.type)}</span><span><b>${esc(f.name)}</b><small>${fmtSize(f.size)}</small></span></a>`).join('')}</div>`;
}
// Reaction chips under a message: your own are highlighted; the mouse shows who reacted.
export function reactionsHtml(m,me,nameOf,esc){
 const list=m.reactions||[];if(!list.length)return '';
 return `<div class="m-reacts">${list.map(r=>{const mine=r.users.includes(me),who=r.users.map(nameOf).join(', ');
  return `<button type="button" class="m-react${mine?' on':''}" data-react="${m.id}" data-emoji="${esc(r.emoji)}" title="${esc(who)}" aria-pressed="${mine}" aria-label="${esc(r.emoji+' '+r.users.length+': '+who)}">${esc(r.emoji)} <b>${r.users.length}</b></button>`;}).join('')}</div>`;
}
// The pinned bar at the top of a conversation; open shows them all.
export function pinsHtml(pinned,open,esc){
 if(!pinned?.length)return '';const first=pinned[0],text=p=>p.text||(p.image?'🖼 Image':'📎 File');
 return `<div class="chat-pins${open?' open':''}"><button type="button" class="chat-pins-bar" data-pins-toggle aria-expanded="${!!open}"><span>📌 ${pinned.length} pinned</span><span class="chat-pins-last">${esc(first.authorName)}: ${esc(text(first))}</span><span>${open?'▴':'▾'}</span></button>${open?`<div class="chat-pins-list">${pinned.map(p=>`<div class="chat-pin"><button type="button" data-jump="${p.id}"><b>${esc(p.authorName)}</b> ${esc(text(p))}</button><button type="button" class="chat-pin-x" data-unpin="${p.id}" title="Unpin" aria-label="Unpin">×</button></div>`).join('')}</div>`:''}</div>`;
}
export function typingText(list){
 const n=(list||[]).map(x=>x.name);if(!n.length)return '';
 return n.length===1?`${n[0]} is typing…`:n.length===2?`${n[0]} and ${n[1]} are typing…`:`${n.length} people are typing…`;
}

// Reads a chosen file for sending (any type, up to max bytes).
export function readFile(file,max){return new Promise((res,rej)=>{
 if(!file)return rej(new Error('Choose a file'));if(file.size>max)return rej(new Error(`“${file.name}” is larger than ${fmtSize(max)}`));
 const fr=new FileReader();fr.onerror=()=>rej(new Error('Could not read '+file.name));fr.onload=()=>res({name:file.name,type:file.type||'application/octet-stream',size:file.size,data:String(fr.result).replace(/^data:[^,]*,/,'')});fr.readAsDataURL(file);});}

// A small row of emoji next to the button; a click picks one, a click elsewhere or Esc closes it.
export function reactionPicker(anchor,emojis,pick){
 document.querySelector('.react-pick')?.remove();
 const box=document.createElement('div');box.className='react-pick';box.setAttribute('role','menu');
 for(const e of emojis){const b=document.createElement('button');b.type='button';b.textContent=e;b.setAttribute('role','menuitem');b.setAttribute('aria-label','React '+e);b.onclick=ev=>{ev.stopPropagation();close();pick(e);};box.append(b);}
 const close=()=>{box.remove();document.removeEventListener('mousedown',out,true);document.removeEventListener('keydown',key,true);};
 const out=ev=>{if(!box.contains(ev.target))close();},key=ev=>{if(ev.key==='Escape'){ev.stopPropagation();close();anchor.focus();}};
 document.body.append(box);const r=anchor.getBoundingClientRect(),w=box.offsetWidth;
 box.style.left=Math.max(8,Math.min(window.innerWidth-w-8,r.left+r.width/2-w/2))+'px';box.style.top=Math.max(8,r.top-box.offsetHeight-6)+'px';
 document.addEventListener('mousedown',out,true);document.addEventListener('keydown',key,true);box.querySelector('button')?.focus();
 return close;
}

// Right-click menu of a message, like in Telegram: a row of reactions on top, then the actions.
// items: [{icon,label,run,danger}]; null items are skipped. Arrows move, Enter picks, Esc or a click elsewhere closes.
export function messageMenu(x,y,{emojis=[],react,items=[]}){
 document.querySelector('.msg-menu')?.remove();document.querySelector('.react-pick')?.remove();
 const box=document.createElement('div');box.className='msg-menu';box.setAttribute('role','menu');
 const close=()=>{box.remove();document.removeEventListener('mousedown',out,true);document.removeEventListener('keydown',key,true);window.removeEventListener('blur',close);document.removeEventListener('scroll',close,true);};
 const out=ev=>{if(!box.contains(ev.target))close();};
 if(react&&emojis.length){const row=document.createElement('div');row.className='msg-menu-reacts';
  for(const e of emojis){const b=document.createElement('button');b.type='button';b.textContent=e;b.setAttribute('role','menuitem');b.setAttribute('aria-label','React '+e);b.onclick=()=>{close();react(e);};row.append(b);}box.append(row);}
 for(const it of items.filter(Boolean)){const b=document.createElement('button');b.type='button';b.className='msg-menu-item'+(it.danger?' danger':'');b.setAttribute('role','menuitem');
  const i=document.createElement('span');i.className='msg-menu-ico';i.textContent=it.icon;const l=document.createElement('span');l.textContent=it.label;b.append(i,l);b.onclick=()=>{close();it.run();};box.append(b);}
 const all=()=>[...box.querySelectorAll('button')];
 const key=ev=>{const list=all(),at=list.indexOf(document.activeElement);
  if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();close();}
  else if(ev.key==='ArrowDown'||ev.key==='ArrowUp'||ev.key==='Tab'){ev.preventDefault();const d=ev.key==='ArrowUp'||(ev.key==='Tab'&&ev.shiftKey)?-1:1;list[(at+d+list.length)%list.length]?.focus();}};
 document.body.append(box);
 const w=box.offsetWidth,h=box.offsetHeight;const vw=document.documentElement.clientWidth||window.innerWidth,vh=document.documentElement.clientHeight||window.innerHeight;box.style.left=Math.max(8,Math.min(vw-w-8,x))+'px';box.style.top=Math.max(8,Math.min(vh-h-8,y))+'px';
 setTimeout(()=>{document.addEventListener('mousedown',out,true);document.addEventListener('scroll',close,true);},0);document.addEventListener('keydown',key,true);window.addEventListener('blur',close);
 (box.querySelector('.msg-menu-item')||box.querySelector('button'))?.focus({preventScroll:true});
 return close;
}
