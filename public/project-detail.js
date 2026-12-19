const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const count=value=>value==null?'—':escape(value);
import {splitContributors} from './project-charts.js';
export function categoryTable(register){
 if(!register.available)return `<div class="detail-empty">${escape(register.reason||'Production categories are not available from Zoho yet.')}</div>`;
 const cells=row=>['total','drawn','checkedUkr','checkedUsa','checked','jobUse'].map(key=>`<td>${count(row[key])}${['drawn','checkedUkr','checked','jobUse'].includes(key)&&row[key]!=null?` <span class="ticket-remaining">(${row.total-row[key]})</span>`:''}</td>`).join('');
 return `<div class="detail-category-scroll"><table class="detail-category-table"><thead><tr><th>Production category</th><th>Total</th><th>Drawn</th><th>Checked UKR</th><th>Checked USA</th><th>Checked total</th><th>Submitted</th></tr></thead><tbody>${register.categories.map(row=>`<tr><td><button type="button" class="detail-category-link" data-detail-category="${escape(row.id)}">${escape(row.name)} <span aria-hidden="true">↗</span></button></td>${cells(row)}</tr>`).join('')||'<tr><td colspan="7" class="detail-empty">No production elements in the mapped Zoho categories.</td></tr>'}</tbody><tfoot><tr><th>ALL CATEGORIES</th>${cells(register.totals)}</tr></tfoot></table></div><p class="detail-caption">Counts: completed (remaining). Categories and current statuses come from Zoho task lists.</p>`;
}
export function contributorTable(register,formatMinutes){
 if(!register.available)return `<div class="detail-empty">${escape(register.reason||'Contributor hours are not available yet.')}</div>`;
 const people=[...register.items].sort((a,b)=>b.totalMinutes-a.totalMinutes);
 return splitContributors(people,formatMinutes)+`<div class="detail-people-scroll"><table class="detail-people-table"><thead><tr><th>Contributor</th><th>Erection h</th><th>Production h</th><th>Total h</th></tr></thead><tbody>${people.map(person=>`<tr><td>${escape(person.name)}</td><td>${formatMinutes(person.erectionMinutes)}</td><td>${formatMinutes(person.productionMinutes)}</td><td><strong>${formatMinutes(person.totalMinutes)}</strong></td></tr>`).join('')||'<tr><td colspan="4" class="detail-empty">No contributors have task time logs for this period.</td></tr>'}</tbody></table></div>`;
}
export async function loadProjectRegisters({project,api,container,formatMinutes,openCategory}){
 const categoryTarget=container.querySelector('#detailCategories'),peopleTarget=container.querySelector('#detailPeople');
 const live=()=>container.isConnected&&categoryTarget.isConnected;
 await Promise.allSettled([
  (async()=>{try{const result=await api('/api/elements?code='+encodeURIComponent(project.code));if(!live())return;categoryTarget.innerHTML=categoryTable(result);categoryTarget.querySelectorAll('[data-detail-category]').forEach(button=>button.onclick=()=>openCategory(button.dataset.detailCategory));}catch(error){if(live())categoryTarget.innerHTML=`<p class="detail-empty">${escape(error.message)}</p>`;}})(),
  (async()=>{try{const result=await api('/api/members?code='+encodeURIComponent(project.code));if(live())peopleTarget.innerHTML=contributorTable(result,formatMinutes);}catch(error){if(live())peopleTarget.innerHTML=`<p class="detail-empty">${escape(error.message)}</p>`;}})()
 ]);
}

// Excel files of the element register (Production from Revit, Plates, the customer's Schedule of dates), like Product Schedule's "Data — Files":
// add a file, see which one is Active, set older ones Outdated / Inactive, download the original, remove it.
const fileStatusLabel={active:'Active',outdated:'Outdated',inactive:'Inactive'};
const fileSize=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
export function elementFilesHtml(result,{canEdit=true,formatDate=x=>x}={}){
 const kinds=result.kinds||{production:'Production',plates:'Plates',schedule:'Schedule'};
 return Object.entries(kinds).map(([kind,label])=>{const files=(result.files||[]).filter(f=>f.kind===kind),active=files.find(f=>f.status==='active');
  const top=(active?.summary?.categories||[]).slice(0,8).map(c=>`${escape(c.name)} ${c.count}`).join(' · ');
  return `<div class="xl-group" data-xl-kind="${kind}"><div class="xl-head"><h4>${escape(label)}</h4>${active?`<small>Active: ${count(active.rows)} rows · ${count(active.summary?.marks)} marks${top?` · ${top}`:''}</small>`:'<small>No file yet</small>'}
   ${canEdit?`<label class="button xl-add">+ Add ${escape(label)} Excel<input type="file" accept="${kind==='production'?'.xlsx,.xlsm,.csv':'.xlsx,.xlsm'}" data-xl-upload="${kind}" hidden></label>`:''}</div>
   <p class="xl-error" role="alert" hidden></p>
   ${files.length?`<table class="xl-table"><thead><tr><th>Status</th><th>File</th><th>Rows</th><th>Size</th><th>Added</th>${canEdit?'<th><span class="sr-only">Remove</span></th>':''}</tr></thead><tbody>${files.map(f=>`<tr class="xl-${f.status}">
    <td>${canEdit?`<select data-xl-status="${f.id}" data-version="${f.version}" aria-label="Status of ${escape(f.name)}">${Object.entries(fileStatusLabel).map(([k,l])=>`<option value="${k}"${k===f.status?' selected':''}${f.status==='active'&&k!=='active'?' disabled':''}>${l}</option>`).join('')}</select>`:`<span class="xl-status">${fileStatusLabel[f.status]}</span>`}</td>
    <td><a href="/api/element-files/download?id=${f.id}&mode=live" title="Download the original file">${escape(f.name)}</a></td><td>${count(f.rows)}</td><td>${fileSize(f.size)}</td><td>${escape(f.uploadedBy)} · ${escape(formatDate(f.uploadedAt))}</td>
    ${canEdit?`<td><button type="button" class="xl-x" data-xl-remove="${f.id}" data-version="${f.version}" title="Remove this file" aria-label="Remove ${escape(f.name)}">×</button></td>`:''}</tr>`).join('')}</tbody></table>`:''}</div>`;}).join('');
}
export async function loadElementFiles({project,api,container,formatDate,canEdit,readFile,confirmText=t=>window.confirm(t)}){
 const target=container.querySelector('#detailFiles');if(!target)return;
 const draw=async()=>{let result;try{result=await api('/api/element-files?code='+encodeURIComponent(project.code));}catch(error){target.innerHTML=`<p class="detail-empty">${escape(error.message)}</p>`;return;}
  if(!target.isConnected)return;target.innerHTML=elementFilesHtml(result,{canEdit,formatDate});
  const fail=(el,msg)=>{const p=el.closest('.xl-group').querySelector('.xl-error');p.textContent=msg;p.hidden=false;};
  target.querySelectorAll('[data-xl-upload]').forEach(input=>input.onchange=async()=>{const file=input.files[0];if(!file)return;const label=input.closest('label');label.classList.add('busy');
   try{const f=await readFile(file,15*1024*1024);await api('/api/element-files/upload',{code:project.code,kind:input.dataset.xlUpload,name:f.name,data:f.data});await draw();}catch(error){label.classList.remove('busy');fail(input,error.message);}});
  target.querySelectorAll('[data-xl-status]').forEach(sel=>sel.onchange=async()=>{try{await api('/api/element-files/status',{id:Number(sel.dataset.xlStatus),status:sel.value,version:Number(sel.dataset.version)});await draw();}catch(error){fail(sel,error.message);await draw();}});
  target.querySelectorAll('[data-xl-remove]').forEach(b=>b.onclick=async()=>{const name=b.closest('tr').querySelector('a').textContent;if(!confirmText(`Remove “${name}” from this project? The rows read from it go with it.`))return;
   try{await api('/api/element-files/delete',{id:Number(b.dataset.xlRemove),version:Number(b.dataset.version)});await draw();}catch(error){fail(b,error.message);}});};
 await draw();
}
