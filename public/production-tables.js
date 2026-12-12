// Project overview › Production tables: every project with a Production Excel as a tab in one row; the chosen one shows
// its element window right here (Production table, submittals, Mark list, Plan…), as in the project's own window.
// The projects follow the overview's search, team and status filter; the last one chosen is kept for each person.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Projects that get a tab: those shown in the overview that have a Production Excel, in the overview's order.
export function tablesProjects(projects,codes){const have=new Set(codes||[]);return (projects||[]).filter(p=>have.has(String(p.code)));}
// The tab to show: the one asked for, else the last one kept, else the first.
export function chosenTab(list,wanted,saved){const codes=list.map(p=>String(p.code));return codes.includes(wanted)?wanted:codes.includes(saved)?saved:codes[0]||null;}

export function createProductionTables({api,container,makeWindow,savedTab=()=>null}){
 let codes=null,codesAt=0,current=null,open=null,host=null,shownCode=null;
 const loadCodes=async()=>{if(!codes||Date.now()-codesAt>60000){codes=await api('/api/element-files/production-codes').catch(()=>codes||[]);codesAt=Date.now();}return codes;};
 function ensureHost(el){
  if(host&&host.isConnected)return;
  host=document.createElement('div');host.className='element-dialog element-inline';
  host.innerHTML='<div class="dialoghead"><div><div data-el-code class="eyebrow"></div><h2 data-el-title></h2></div><div class="element-head-tools"><button type="button" data-el-source-toggle class="tool-button source-toggle" aria-expanded="false" title="Where the data comes from: Zoho, the Excel files, the PDF folders">ⓘ Sources</button></div></div><div data-el-source class="element-source source-pop" hidden></div><div data-el-body class="element-body"></div><div data-el-footer class="element-footer"></div>';
  el.append(host);open=makeWindow(host);shownCode=null;
 }
 async function show(projects){
  const el=container();if(!el)return;
  const list=tablesProjects(projects,await loadCodes());
  current=chosenTab(list,current,savedTab());
  let bar=el.querySelector('.prod-tabs');if(!bar){bar=document.createElement('div');bar.className='prod-tabs';bar.setAttribute('role','tablist');bar.setAttribute('aria-label','Projects with a Production Excel');el.prepend(bar);}
  bar.innerHTML=list.length?list.map(p=>`<button type="button" role="tab" class="prod-tab${String(p.code)===current?' selected':''}" aria-selected="${String(p.code)===current}" data-prod-tab="${esc(p.code)}" title="${esc(p.code+' · '+p.name)}">${esc(p.code)}<small>${esc(p.name)}</small></button>`).join('')
   :'<p class="prod-empty">No project in this list has a Production Excel yet. Add one in the project window › Production files.</p>';
  bar.querySelectorAll('[data-prod-tab]').forEach(b=>b.onclick=()=>{current=b.dataset.prodTab;api('/api/prefs',{key:'productionTab',value:current}).catch(()=>{});show(projects);});
  if(!current){host?.remove();host=null;return;}
  ensureHost(el);
  if(shownCode!==current){shownCode=current;const p=list.find(x=>String(x.code)===current);await open(p,'total','','',{tab:'categories'});}
 }
 return {show,refresh(){codes=null;}};
}
