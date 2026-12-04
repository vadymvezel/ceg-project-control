// Users & access (administrator only, Windows sign-in): every person who has opened CEG One, their role (Viewer or
// Planner) and which tabs are open for them. A change saves at once; the server checks it again and logs it.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createAccessPanel({root,api,toast,formatDate}){
 let tabs=[],people=[];
 const row=p=>`<tr data-id="${esc(p.id)}"><td><b>${esc(p.name)}</b><div class="access-sub">${esc(p.id.replace(/^windows:/,'').toUpperCase())}${p.email?' · '+esc(p.email):''}</div></td>`+
  `<td>${p.admin?'<span class="statuspill green">Admin</span>':`<select data-role aria-label="Role of ${esc(p.name)}">${['Planner','Viewer'].map(r=>`<option${r===p.role?' selected':''}>${r}</option>`).join('')}</select>`}</td>`+
  tabs.map(([key,label])=>`<td class="access-tab"><input type="checkbox" data-tab="${key}" aria-label="${esc(label)} for ${esc(p.name)}"${p.hiddenTabs.includes(key)?'':' checked'}${p.admin?' disabled':''}></td>`).join('')+
  `<td class="muted">${p.lastSeen?formatDate(p.lastSeen):''}</td></tr>`;
 function render(){
  root.innerHTML=people.length?`<table class="access-table"><thead><tr><th>Person</th><th>Role</th>${tabs.map(t=>`<th class="access-tab">${esc(t[1])}</th>`).join('')}<th>Last seen</th></tr></thead><tbody>${people.map(row).join('')}</tbody></table>`:'<div class="empty">Nobody has opened CEG One yet. People appear here after their first visit.</div>';
 }
 async function save(tr){
  const p=people.find(x=>x.id===tr.dataset.id);if(!p||p.admin)return;
  const role=tr.querySelector('[data-role]').value,hiddenTabs=[...tr.querySelectorAll('[data-tab]')].filter(i=>!i.checked).map(i=>i.dataset.tab);
  tr.querySelectorAll('select,input').forEach(el=>el.disabled=true);
  try{Object.assign(p,await api('/api/access',{id:p.id,role,hiddenTabs,version:p.version}));toast(`Saved: ${p.name} — ${p.role}${p.hiddenTabs.length?', '+p.hiddenTabs.length+' tab(s) closed':''}.`);}
  catch(e){toast(e.message);await show();return;}
  tr.querySelectorAll('select,input').forEach(el=>el.disabled=false);
 }
 root.addEventListener('change',e=>{const tr=e.target.closest('tr[data-id]');if(tr)save(tr);});
 async function show(){try{const r=await api('/api/access');tabs=r.tabs;people=r.people;render();}catch(e){root.innerHTML=`<div class="empty">${esc(e.message)}</div>`;}}
 return {show};
}
