const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const count=value=>value==null?'—':escape(value);
import {splitContributors} from './project-charts.js';
export function categoryTable(register){
 if(!register.available)return `<div class="detail-empty">${escape(register.reason||'Production categories are not available from Zoho yet.')}</div>`;
 const cells=row=>['total','drawn','checkedUkr','checkedUsa','checked','jobUse'].map(key=>`<td>${count(row[key])}${['drawn','checked','jobUse'].includes(key)&&row[key]!=null?` <span class="ticket-remaining">(${row.total-row[key]})</span>`:''}</td>`).join('');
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
