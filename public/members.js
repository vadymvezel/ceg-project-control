const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export function createMembersDialog({api,formatDate,formatDay,formatMinutes,openReal}) {
 const dialog=document.querySelector('#membersDialog'),body=document.querySelector('#membersBody'),source=document.querySelector('#membersSource'),footer=document.querySelector('#membersFooter');let sequence=0;
 document.querySelector('#closeMembers').onclick=()=>dialog.close();
 return async function open(project,initialScope='production'){
  const turn=++sequence;document.querySelector('#membersCode').textContent=project.code+' / PROJECT CONTRIBUTORS';document.querySelector('#membersTitle').textContent=project.name;
  body.innerHTML='<div class="empty">Loading contributors and hours…</div>';source.textContent='';footer.textContent='';if(!dialog.open)dialog.showModal();
  let data;try{data=await api('/api/members?code='+encodeURIComponent(project.code));}catch(error){body.innerHTML=`<div class="empty">${escape(error.message)}</div>`;return;}
  if(turn!==sequence||!dialog.open)return;
  if(!data.available){body.innerHTML=`<div class="register-empty"><h3>Real project contributors</h3><p>${escape(data.reason)}</p><button type="button" class="primary" id="membersOpenReal">Open real projects →</button></div>`;body.querySelector('#membersOpenReal').onclick=()=>{dialog.close();openReal();};return;}
  source.innerHTML=`<span class="badge live">${data.sourceKind==='chatgpt-zoho-import'?'VERIFIED ZOHO SNAPSHOT':'ZOHO / READ ONLY'}</span><span>${data.sourceKind==='chatgpt-zoho-import'?'Imported':'Updated'} ${formatDate(data.updatedAt)}${data.period?` · Task logs: ${formatDay(data.period.from)} – ${formatDay(data.period.to)}`:''}</span>`;
  let scope=initialScope,query='';
  body.innerHTML=`<div class="register-tabs members-tabs"><button type="button" data-member-scope="erection" ${data.counts.erection==null?'disabled':''}>Erection (${data.counts.erection??'—'})</button><button type="button" data-member-scope="production" ${data.counts.production==null?'disabled':''}>Production (${data.counts.production??'—'})</button><button type="button" data-member-scope="all">All contributors (${data.counts.all})</button></div><div class="register-toolbar"><label class="search"><span>⌕</span><input id="memberSearch" aria-label="Search contributors" placeholder="Search by name…"></label></div><div id="membersTable" class="register-table members-table"></div>`;
  const table=body.querySelector('#membersTable');
  function render(){
   body.querySelectorAll('[data-member-scope]').forEach(button=>button.classList.toggle('selected',button.dataset.memberScope===scope));
   const sortKey=scope==='production'?'productionMinutes':scope==='erection'?'erectionMinutes':'totalMinutes';
   const items=data.items.filter(person=>(scope==='all'||person[scope])&&person.name.toLowerCase().includes(query.toLowerCase().trim())).sort((a,b)=>b[sortKey]-a[sortKey]||a.name.localeCompare(b.name));
   const total=key=>items.reduce((sum,person)=>sum+person[key],0);
   table.innerHTML=`<table><thead><tr><th>Contributor</th><th>Erection h${scope==='erection'?' ↓':''}</th><th>Production h${scope==='production'?' ↓':''}</th><th>Total project h${scope==='all'?' ↓':''}</th></tr></thead><tbody>${items.map(person=>`<tr><td><strong>${escape(person.name)}</strong></td><td>${formatMinutes(person.erectionMinutes)}</td><td>${formatMinutes(person.productionMinutes)}</td><td><strong>${formatMinutes(person.totalMinutes)}</strong></td></tr>`).join('')||'<tr><td colspan="4" class="empty">No contributors match these filters</td></tr>'}</tbody><tfoot><tr><th>LISTED TOTAL</th><td>${formatMinutes(total('erectionMinutes'))}</td><td>${formatMinutes(total('productionMinutes'))}</td><td>${formatMinutes(total('totalMinutes'))}</td></tr></tfoot></table>`;
   footer.textContent=`${items.length} ${scope==='all'?'project':scope==='erection'?'Erection':'Production'} contributors · Hours cover the displayed project period. Production includes checking. These are people with task time logs, not the current assigned team.${data.unassignedMinutes?' Some source logs have no contributor ID and are excluded from this list.':''}`;
  }
  body.querySelectorAll('[data-member-scope]').forEach(button=>button.onclick=()=>{scope=button.dataset.memberScope;render();});body.querySelector('#memberSearch').oninput=event=>{query=event.target.value;render();};render();
 };
}
