// "@" suggestions in a message box, like in messengers: typing @ (or Task@) opens a list of people under the caret
// (and "@all" in channels); arrows or the mouse choose, Enter or Tab inserts "@Full Name ", Esc closes.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// The "@word" being typed just before the caret, or null. prefix is "Task" for Task@name.
export function mentionAt(text,caret){
 const m=/(^|[\s(])((?:task)?)@([a-z0-9]*)$/i.exec(String(text).slice(0,caret));
 return m?{start:caret-m[3].length-1-m[2].length,prefix:m[2],query:m[3].toLowerCase()}:null;
}
// People matching the typed letters: handle or any word of the name starting with them; @all first in channels.
export function suggestions(people,query,{all=false,task=false}={}){
 const q=String(query||'').toLowerCase(),hit=p=>!q||p.handle.startsWith(q)||String(p.name).toLowerCase().split(/\s+/).some(w=>w.startsWith(q));
 const list=people.filter(hit).slice(0,8);
 return all&&!task&&'all'.startsWith(q)?[{handle:'all',name:'Everyone in this channel',all:true},...list]:list;
}

// A message box shows the full name the person picked ("@Mariia Kyryliak"); before the message is kept it becomes
// "@mariia", so mentions, notifications and Task@ keep working. Longer names first ("Olena K" before "Olena").
const escRe=s=>String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function namesToHandles(text,people){
 // One pass with every name (longest first), so a handle just written is never read again as another name.
 const list=[...people].filter(p=>p?.name&&(p.handle||p.id)).sort((a,b)=>b.name.length-a.name.length);if(!list.length)return String(text??'');
 const by=new Map(list.map(p=>[p.name.toLowerCase(),p.handle||p.id]).reverse());
 return String(text??'').replace(new RegExp('(^|[\\s(])((?:task)?)@('+list.map(p=>escRe(p.name)).join('|')+')(?![\\p{L}\\p{N}_])','giu'),(m,pre,task,name)=>pre+task+'@'+by.get(name.toLowerCase()));
}
// The other way, for a message opened to be edited: "@mariia" → "@Mariia Kyryliak" (also for Task@).
export function handlesToNames(text,people){
 const by=new Map();for(const p of people){if(!p?.name)continue;by.set(String(p.id).toLowerCase(),p.name);if(p.handle)by.set(String(p.handle).toLowerCase(),p.name);}
 return String(text??'').replace(/(^|[\s(])((?:task)?)@([a-z0-9]+)(?![a-z0-9_])/gi,(m,pre,task,k)=>by.has(k.toLowerCase())?pre+task+'@'+by.get(k.toLowerCase()):m);
}

// The people to tag, for a box outside Chat and Issues: asked once from the server and shared by every box on the page.
let shared=null;
export function mentionPeople(api){
 if(!shared){shared=[];api('/api/dialogs/users').then(list=>{shared.push(...list.filter(u=>!u.me).map(u=>({handle:u.handle||u.id,name:u.name})));}).catch(()=>{shared=null;});}
 return ()=>shared||[];
}

// Attaches the list to a textarea. people(): [{id,handle,name}] without the person typing; channel(): true in a channel.
export function attachMentions(ta,{people,channel=()=>false,onChange=()=>{}}){
 const box=document.createElement('div');box.className='mention-list';box.setAttribute('role','listbox');box.hidden=true;
 ta.parentElement.style.position='relative';ta.insertAdjacentElement('beforebegin',box);
 let items=[],at=null,pick=0;
 const close=()=>{box.hidden=true;items=[];at=null;};
 function draw(){
  box.innerHTML=items.map((p,i)=>`<button type="button" role="option" data-i="${i}" class="${i===pick?'on':''}" aria-selected="${i===pick}"><b>${p.all?'@all':esc(p.name)}</b><span>${p.all?esc(p.name):'@'+esc(p.handle)}</span></button>`).join('');
  box.hidden=!items.length;
 }
 function update(){
  at=mentionAt(ta.value,ta.selectionStart);
  if(!at||ta.selectionStart!==ta.selectionEnd){close();return;}
  items=suggestions(people(),at.query,{all:channel(),task:!!at.prefix});pick=0;draw();
 }
 function insert(p){
  // The full name goes into the box; the server keeps it as @handle (namesToHandles). @all stays @all.
  const end=ta.selectionStart,text=(at.prefix?at.prefix:'')+'@'+(p.all?p.handle:p.name||p.handle)+' ';
  ta.value=ta.value.slice(0,at.start)+text+ta.value.slice(end);
  const caret=at.start+text.length;ta.setSelectionRange(caret,caret);close();ta.focus();onChange(ta.value);
 }
 ta.addEventListener('input',update);
 ta.addEventListener('click',update);
 ta.addEventListener('blur',()=>setTimeout(close,150));
 // Capture on the form, so Enter picks a person instead of sending the message.
 (ta.form||ta.parentElement).addEventListener('keydown',e=>{
  if(e.target!==ta||box.hidden)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopImmediatePropagation();pick=(pick+(e.key==='ArrowDown'?1:items.length-1))%items.length;draw();}
  else if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation();insert(items[pick]);}
  else if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();}
 },true);
 box.addEventListener('mousedown',e=>{const b=e.target.closest('[data-i]');if(b){e.preventDefault();insert(items[Number(b.dataset.i)]);}});
 return {close};
}

// Escaped message text with @mentions of known people (by @handle or original id) and @all highlighted, shown by name.
export function mentionMarkup(text,users,esc){
 const by=new Map();for(const u of users){by.set(u.id,u);if(u.handle)by.set(u.handle,u);}
 const keys=[...by.keys(),'all'].sort((a,b)=>b.length-a.length).map(k=>k.replace(/[^a-z0-9]/g,'')).filter(Boolean);
 return esc(text).replace(new RegExp('(^|[^a-z0-9_])@('+keys.join('|')+')(?![a-z0-9_])','gi'),(m,pre,k)=>{const u=by.get(k.toLowerCase());return `${pre}<span class="dlg-mention">@${esc(u?u.name:'all')}</span>`;});
}
