import {ticketRemaining} from './project-data.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const value=x=>x==null?'—':escape(x);
const mark=(x,label='Done')=>x==null?'<span class="muted">—</span>':`<span class="element-mark ${x?'yes':'no'}">${x?escape(label):'—'}</span>`;
export function createElementDialog({api,getMode,formatDate}) {
 const dialog=document.querySelector('#elementDialog'),body=document.querySelector('#elementBody'),source=document.querySelector('#elementSource'),footer=document.querySelector('#elementFooter');
 document.querySelector('#closeElements').onclick=()=>dialog.close();let sequence=0;
 return async function open(project,metric='total',initialCategory=''){
  const turn=++sequence;document.querySelector('#elementCode').textContent=project.code+' / ZOHO ELEMENTS';document.querySelector('#elementTitle').textContent=project.name;
  body.innerHTML='<div class="empty">Loading the element register…</div>';source.textContent='';footer.textContent='';if(!dialog.open)dialog.showModal();
  let data;try{data=await api('/api/elements?code='+encodeURIComponent(project.code));}catch(error){body.innerHTML=`<div class="empty">${escape(error.message)}</div>`;return;}
  if(turn!==sequence||!dialog.open)return;
  if(!data.available){body.innerHTML=`<div class="register-empty"><h3>Real Zoho elements only</h3><p>${escape(data.reason||'Import this project or connect Zoho to inspect its elements.')}</p></div>`;return;}
  source.innerHTML=`<span class="badge live">${data.sourceKind==='chatgpt-zoho-import'?'VERIFIED ZOHO SNAPSHOT':'ZOHO / READ ONLY'}</span><span>${data.items.length} unique elements · ${data.sourceKind==='chatgpt-zoho-import'?'Imported':'Updated'} ${formatDate(data.updatedAt)}</span>`;
  let tab=initialCategory?'elements':'categories',selectedMetric=metric,query='',category=initialCategory,selected=new Set(data.categories.map(item=>item.id));
  const metrics=[['total','All elements'],['drawn','Drawn'],['checked','Checked'],['jobUse','Submitted']];
  body.innerHTML=`<div class="register-tabs"><button type="button" data-register-tab="categories">By category</button><button type="button" data-register-tab="elements">Element list</button></div><div class="register-toolbar"><label class="search"><span>⌕</span><input id="elementSearch" aria-label="Search elements" placeholder="Search element or category…"></label><select id="elementCategory" aria-label="Element category"><option value="">All categories</option>${data.categories.map(item=>`<option value="${escape(item.id)}">${escape(item.name)}</option>`).join('')}</select><select id="elementMetric" aria-label="Element status">${metrics.map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></div><div id="registerTable" class="register-table"></div>`;
  const table=body.querySelector('#registerTable'),categorySelect=body.querySelector('#elementCategory'),metricSelect=body.querySelector('#elementMetric');metricSelect.value=selectedMetric;categorySelect.value=category;
  const sum=(rows,key)=>rows.some(row=>row[key]==null)?null:rows.reduce((n,row)=>n+Number(row[key]),0);
  const totals=rows=>({total:rows.length,drawn:sum(rows,'drawn'),remaining:sum(rows,'drawn')==null?null:rows.length-sum(rows,'drawn'),checkedUkr:sum(rows,'checkedUkr'),checkedUsa:sum(rows,'checkedUsa'),checked:sum(rows,'checked'),jobUse:sum(rows,'jobUse')});
  const cells=summary=>['total','drawn','remaining','checkedUkr','checkedUsa','checked','jobUse'].map(key=>{const remaining=ticketRemaining(summary,key);return `<td>${value(summary[key])}${remaining==null?'':` <span class="ticket-remaining" title="Remaining = total minus this count">(${remaining})</span>`}</td>`;}).join('');
  function render(){
   body.querySelectorAll('[data-register-tab]').forEach(button=>button.classList.toggle('selected',button.dataset.registerTab===tab));metricSelect.hidden=tab!=='elements';
   const q=query.toLowerCase().trim(),all=data.items.filter(item=>(!category||item.categoryId===category)&&(!q||`${item.name} ${item.category} ${item.status}`.toLowerCase().includes(q)));
   if(tab==='categories'){
    const categories=data.categories.filter(item=>all.some(element=>element.categoryId===item.id));
    table.innerHTML=`<table><thead><tr><th><span class="sr-only">Include in total</span></th><th>Category</th><th>Total</th><th>Drawn</th><th>Remaining</th><th>Checked UKR</th><th>Checked USA</th><th>Checked total</th><th>Submitted</th></tr></thead><tbody>${categories.map(item=>`<tr><td><input type="checkbox" class="category-check" data-category-id="${escape(item.id)}" aria-label="Include ${escape(item.name)} in total" ${selected.has(item.id)?'checked':''}></td><td><button class="category-link" type="button" data-open-category="${escape(item.id)}">${escape(item.name)} ↗</button></td>${cells(totals(all.filter(element=>element.categoryId===item.id)))}</tr>`).join('')||'<tr><td colspan="9" class="empty">No matching categories</td></tr>'}</tbody><tfoot><tr><th colspan="2">SELECTED TOTAL</th>${cells(totals(all.filter(item=>selected.has(item.categoryId))))}</tr></tfoot></table>`;
    table.querySelectorAll('[data-category-id]').forEach(box=>box.onchange=()=>{box.checked?selected.add(box.dataset.categoryId):selected.delete(box.dataset.categoryId);render();});
    table.querySelectorAll('[data-open-category]').forEach(button=>button.onclick=()=>{category=button.dataset.openCategory;categorySelect.value=category;tab='elements';selectedMetric='total';metricSelect.value='total';render();});
    footer.textContent='Select categories to compare totals; project data stays unchanged. Checked UKR / USA reflect current CHECK task statuses, not approval history. Click a category to inspect its elements.';
   } else {
    const items=all.filter(item=>selectedMetric==='total'||item[selectedMetric]===true);
    table.innerHTML=`<table><thead><tr><th>Element</th><th>Category</th><th>Zoho status</th><th>Drawn</th><th>Checked UKR</th><th>Checked USA</th><th>Submitted</th></tr></thead><tbody>${items.map(item=>`<tr><td><strong>${escape(item.name.replace(/^\d{5}_/,''))}</strong><details class="element-steps"><summary>Zoho tasks</summary>${item.steps.map(step=>`<div><span>${escape(step.name)}</span><b>${escape(step.status)}</b></div>`).join('')}</details></td><td>${escape(item.category)}</td><td><span class="source-status">${escape(item.status)}</span></td><td>${mark(item.drawn,'Drawn')}</td><td>${mark(item.checkedUkr,'Checked')}</td><td>${mark(item.checkedUsa,'Checked')}</td><td>${mark(item.jobUse,'Submitted')}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No elements match these filters</td></tr>'}</tbody></table>`;
    footer.textContent=`${items.length} of ${data.items.length} elements · Counts use root elements and their linked Drawing / Check tasks. No changes are sent to Zoho.`;
   }
  }
  body.querySelectorAll('[data-register-tab]').forEach(button=>button.onclick=()=>{tab=button.dataset.registerTab;render();});
  body.querySelector('#elementSearch').oninput=event=>{query=event.target.value;render();};categorySelect.onchange=()=>{category=categorySelect.value;render();};metricSelect.onchange=()=>{selectedMetric=metricSelect.value;render();};render();
 };
}
