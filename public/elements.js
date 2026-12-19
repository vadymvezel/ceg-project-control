import {attachMentions,mentionPeople} from './mention.js';
import {createSheetView} from './sheets.js';
import {createPlanView} from './plan-view.js';
import {withFolderStages,categoryStatuses,categoryStatusLabel,categoryStatusMap,categoryNoteKey} from './project-info-data.js';
import {matchElementCategories,elementStage,elementReady,excelCategories} from './project-data.js';
import {controlKey} from './element-files.js';
import {usaChecked,rowPdf,groupPdf,filterByColumns,columnValues,activeRule,addTerm,sortRows,nextSort,folderLocations,isRedmark,categoryNav,extraHeaders,typeHeader,assignKey,treeGroups,modellersOf,modellersWithPdf,geometryExtras,submittalHeader,submittalList,rowsOfSubmittal,orderColumns,viewKey,controlGroups,submittalShort} from './element-columns.js';
import {moveInOrder} from './chat-order.js';
import {pinLabel} from './pins.js';
import {markCardHtml} from './mark-history.js';
import {auditFlagHtml,auditGroupHtml,auditHtml,talkHtml,openCount,fixedCount,auditFilterValues,REVIT_ACTIVE} from './mark-audit.js';
const isRedmarkPath=path=>isRedmark({dir:String(path||'').split('/').slice(0,-1).join('/')});
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const value=x=>x==null?'—':escape(x);
const cell=x=>x==null||x===''?'<span class="muted">—</span>':escape(x);
const mark=(x,label='Done')=>x==null?'<span class="muted">—</span>':`<span class="element-mark ${x?'yes':'no'}">${x?escape(label):'—'}</span>`;
const yesNo=x=>x==null?'':x?'Yes':'No';
const funnel='<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M2 3h12L9.5 8v4l-3 1V8L2 3Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
// A mark compared the way the drawings are matched: letters and digits only, upper case (T-003 = t003).
const keyOf=m=>String(m||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,'');
// Control numbers in short form: whole numbers in a row become a range (4, 5, 6, 7, 18 → 4–7, 18); others stay as they are.
export function controlRanges(list){const out=[];let a=null,b=null;const flush=()=>{if(a!=null)out.push(a===b?String(a):b===a+1?`${a}, ${b}`:`${a}–${b}`);a=b=null;};
 for(const x of list){const n=/^\d+$/.test(String(x))?Number(x):null;if(n!=null&&b!=null&&n===b+1){b=n;continue;}flush();if(n!=null){a=b=n;}else out.push(String(x));}flush();return out.join(', ');}
// PDF folder status → the colour of the same stage in Zoho.
// User format: all categories, with a view of its own (columns, their order, filters, grouping, sort) kept for you.
const USER_FORMAT='@user';
const pdfTint={drawn:'drawn',ukr:'ukr',ready:'ukr',redmarks:'usa',inusa:'usa',usachecked:'usa',jobuse:'jobuse',onhold:'hold',folder:'none'};
// Columns hidden until shown (Show geometry, or the Columns menu). Kept in this browser, like Product Schedule's column-visibility.json.
const geometry=['depth','width','length','weight'],defaultHidden=['group',...geometry],hiddenKey='ceg.elementColumns.hidden';
// Column order (drag a heading left or right), per list (Mark list / Plates), kept in this browser like hidden columns.
const orderKey=k=>'ceg.elementColumns.order.'+k,loadOrder=k=>{try{const v=JSON.parse(localStorage.getItem(orderKey(k)));if(Array.isArray(v))return v.map(String);}catch{}return [];};
const loadHidden=()=>{try{const v=JSON.parse(localStorage.getItem(hiddenKey));if(Array.isArray(v))return new Set(v);}catch{}return new Set(defaultHidden);};
export function createElementDialog({api,getMode,formatDate,onOpenChat,canMove=()=>false,isAdmin=()=>false,canEdit=()=>true,openOverlay=null,readFile=null,pins=null,host=null,openApart=null}) {
 // Your view (hidden and moved columns, filters of each category), kept on the server for you; read once. The first
 // time it starts from what this browser kept before.
 let view=null,viewTimer=null;
 const loadView=async()=>{if(view)return view;let v=null;try{v=(await api('/api/prefs')).elementList||null;}catch{}
  if(!v){v={order:{},filters:{}};try{const h=JSON.parse(localStorage.getItem(hiddenKey));if(Array.isArray(h))v.hidden=h;}catch{}for(const k of ['production','plates']){const o=loadOrder(k);if(o.length)v.order[k]=o;}}
  v.order=v.order||{};v.filters=v.filters||{};return view=v;};
 const saveView=()=>{clearTimeout(viewTimer);viewTimer=setTimeout(()=>api('/api/prefs',{key:'elementList',value:view}).catch(()=>{}),600);};
 // host: the same window placed in a page (Project overview › Production tables) instead of the dialog: its parts are
 // [data-el-code], [data-el-title], [data-el-source-toggle], [data-el-source], [data-el-body], [data-el-footer].
 const inline=!!host,part=(id,key)=>inline?host.querySelector(`[data-el-${key}]`):document.querySelector('#'+id);
 const dialog=host||document.querySelector('#elementDialog'),body=part('elementBody','body'),source=part('elementSource','source'),sourceToggle=part('elementSourceToggle','source-toggle'),footer=part('elementFooter','footer'),codeEl=part('elementCode','code'),titleEl=part('elementTitle','title');
 const isOpen=()=>inline?host.isConnected:dialog.open;
 // The sources (Zoho, Excel files, PDF folders) open from a button in the head, so the head stays low.
 const showSource=on=>{source.hidden=!on;sourceToggle?.setAttribute('aria-expanded',String(on));sourceToggle?.classList.toggle('on',on);};
 // Opening the sources also reads the PDF folders again, so a PDF moved on the share shows without reopening the window.
 let refreshPdfs=null;
 if(sourceToggle)sourceToggle.onclick=e=>{e.stopPropagation();const open=source.hidden;showSource(open);if(open)refreshPdfs?.();};
 dialog.addEventListener('click',e=>{if(!source.hidden&&!source.contains(e.target)&&e.target!==sourceToggle)showSource(false);});
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'&&!source.hidden){e.preventDefault();showSource(false);}});
 if(!inline)document.querySelector('#closeElements').onclick=()=>{dock.hidden=true;dialog.close();};let sequence=0,sheetView=null;
 // Minimise, as in a browser: the window leaves the screen as it is (tab, filters, scroll, an open sheet) and waits in a
 // bar at the bottom of the screen; a click there brings it back, × there closes it for good.
 let minimizing=false,under=[];
 const dock=document.createElement('div');dock.className='window-dock';dock.hidden=true;dock.setAttribute('role','region');dock.setAttribute('aria-label','Minimised window');
 dock.innerHTML='<button type="button" class="window-dock-open" title="Open the element window again, as you left it"><span class="window-dock-icon" aria-hidden="true">▢</span><span data-dock-text></span></button><button type="button" class="window-dock-close" aria-label="Close the element window" title="Close">×</button>';
 // Into the bar of minimised windows (shared with the project window, app.js), beside the others.
 if(!inline)(document.querySelector('#windowDocks')||document.body.appendChild(Object.assign(document.createElement('div'),{id:'windowDocks',className:'window-docks'}))).append(dock);
 const minimize=()=>{if(!dialog.open)return;dock.querySelector('[data-dock-text]').textContent=`${codeEl.textContent.replace(' / ELEMENTS','')} · ${titleEl.textContent}`;
  // The windows under it (the project window it was opened from) go along and come back with it, edits kept, so the page
  // itself (Chat…) is free to use.
  under=[...document.querySelectorAll('dialog[open]')].filter(d=>d!==dialog);for(const d of under)d.close();
  minimizing=true;dialog.close();dock.hidden=false;};
 const restore=()=>{dock.hidden=true;for(const d of under)if(!d.open&&d.isConnected)d.showModal();under=[];if(!dialog.open)dialog.showModal();};
 dock.querySelector('.window-dock-open').onclick=restore;
 dock.querySelector('.window-dock-close').onclick=()=>{dock.hidden=true;under=[];sheetView?.destroy();sheetView=null;};
 if(!inline)document.querySelector('#minimizeElements').onclick=minimize;
 // ⧉: the tab shown now, in a window of its own (new-window.js); this one closes when that worked.
 let apart=null;
 if(!inline)document.querySelector('#popElements').onclick=()=>{if(apart&&openApart?.(apart()))dialog.close();};
 // An open sheet stops asking for changes when the window closes.
 // The close event comes a moment later: a minimised window keeps its sheet.
 dialog.addEventListener('close',()=>{if(minimizing){minimizing=false;return;}sheetView?.destroy();sheetView=null;});
 // A click outside an open column filter or columns menu closes it.
 dialog.addEventListener('mousedown',e=>{const pop=dialog.querySelector('.colfilter-pop');if(pop&&!pop.contains(e.target)&&!e.target.closest('[data-filter-col],#elementColumns'))pop.remove();});
 // channelName (from Chat): a Production sub-channel opens its own category, the Production channel all of them.
 // search: text for the search box (a ticket opens the list on its mark). tab: the tab to open on (a pinned button in
 // the left bar): elements, categories, plates, plan or sheet:<id>.
 return async function open(project,metric='total',initialCategory='',channelName='',{search='',tab:startTab=''}={}){
  const turn=++sequence,code=project.code,q=encodeURIComponent(code);apart=()=>({code,view:startTab||'elements',category:initialCategory});codeEl.textContent=code+' / ELEMENTS';titleEl.textContent=project.name;
  body.innerHTML='<div class="empty">Loading the element register…</div>';source.textContent='';showSource(false);footer.textContent='';dock.hidden=true;under=[];if(!inline&&!dialog.open)dialog.showModal();
  // Zoho (stages), the project's Production Excel with the drawing PDFs and ticks, comments (→ chat) and notes (stay here).
  let [data,reg,talk0,audits]=await Promise.all([api('/api/elements?code='+q).catch(error=>({available:false,reason:error.message,items:[],categories:[]})),
   api('/api/element-files/register?code='+q).catch(()=>null),api('/api/chat/element-notes?code='+q).catch(()=>({notes:{},comments:{}})),api('/api/element-files/audits?code='+q).catch(()=>({}))]);
  const [everyone,sheetList0,chatPeople,projectStatus0]=await Promise.all([api('/api/dialogs/users').catch(()=>[]),api('/api/sheets?code='+q).catch(()=>[]),api('/api/element-files/people?code='+q).catch(()=>({members:null})),api('/api/project-status?code='+q).catch(()=>null),loadView()]);let projectStatus=projectStatus0;let sheetList=sheetList0;
  // Modeller: only the people of this project's chat (everyone while the chat has no members yet).
  const chatMembers=chatPeople?.members?new Set(chatPeople.members):null,people=chatMembers?everyone.filter(p=>chatMembers.has(p.id)):everyone;
  sheetView?.destroy();sheetView=null;
  let talk=talk0;
  if(turn!==sequence||!isOpen())return;
  const excel=!!reg?.file;const typeHead=excel?typeHeader(reg.rows):null;
  // Categories: the Production Excel's own (FAMILY / CATEGORY column, one element per mark, stages from Zoho by mark);
  // without an Excel, the Zoho task lists. A Zoho category asked for from outside opens the Excel one with that name.
  // Submittal chosen above the Production table (null = all): the Production totals and the Mark list count only its
  // control numbers. Only when the Production Excel has a SUBMITTAL column.
  // Several can be chosen: each click adds or takes away one; All submittals clears the choice.
  const subHead=excel?submittalHeader(reg.rows):null;let submittal=null;
  // The choice is kept for you per project (your elementList setting) and comes back when the window opens again;
  // a submittal no longer in the Excel is dropped.
  const keepSubmittal=()=>{const all={...(view.submittals||{})};if(submittal)all[code]=submittal;else delete all[code];if(Object.keys(all).length)view.submittals=all;else delete view.submittals;saveView();};
  const groupSub={};// each group table's own submittals: group name → list (none = all of that group)
  const subLabel=()=>submittal.map(v=>v||'(none)').join(', ');
  const prodRows=()=>excel?rowsOfSubmittal(reg.rows,subHead,submittal):[];
  let prodCats=excel?excelCategories(reg.rows,data.items,data.available):{categories:data.categories,items:data.items};
  // Plates (embeds): the Plates tab, from the project's Plates Excel, its PDFs in ~Production/~Plates. Its categories are
  // the TYPES of the file (Embed Plate, Formliner, PVC…). kind: which list the Element list shows (production / plates).
  const plateRows=()=>reg?.plates?.rows||[],hasPlates=excel&&plateRows().length>0;
  const plateCats=hasPlates?excelCategories(plateRows(),data.items,data.available):{categories:[],items:[]};
  let kind='production',cats=prodCats;
  // With the PDF folders read, a mark counts as far as its PDF folder says, as in Project overview and the project window.
  const folderStages=excel&&!!reg.drawings?.available;if(folderStages){prodCats.items=withFolderStages(prodCats.items,reg.rows);if(hasPlates)plateCats.items=withFolderStages(plateCats.items,plateRows());}
  const setSubmittal=v=>{if(v==null)submittal=null;else{const now=new Set(submittal||[]);now.has(v)?now.delete(v):now.add(v);submittal=now.size?submittalList(reg.rows,subHead).map(x=>x.value).filter(x=>now.has(x)):null;}prodCats=excelCategories(prodRows(),data.items,data.available);if(folderStages)prodCats.items=withFolderStages(prodCats.items,prodRows());if(kind==='production')cats=prodCats;limit=500;};
  if(subHead&&view.submittals?.[code]){const have=new Set(submittalList(reg.rows,subHead).map(x=>x.value)),kept=view.submittals[code].filter(v=>have.has(v));
   if(kept.length){submittal=submittalList(reg.rows,subHead).map(x=>x.value).filter(v=>kept.includes(v));prodCats=excelCategories(prodRows(),data.items,data.available);if(folderStages)prodCats.items=withFolderStages(prodCats.items,prodRows());cats=prodCats;}}
  const stageByMark=new Map(folderStages?[...plateCats.items,...prodCats.items].map(i=>[keyOf(i.name),i]):[]);
  if(excel&&initialCategory&&!initialCategory.startsWith('excel:'))initialCategory=matchElementCategories(cats.categories,data.categories.find(c=>c.id===initialCategory)?.name||'')[0]||'';
  const flags=reg?.flags||{},drawings=reg?.drawings||{available:false},mover=excel&&drawings.available&&canMove();
  if(excel)for(const r of [...reg.rows,...plateRows()])if(r.pdf)r.pdf.mark=r.mark;
  // + beside each Excel. Plates: whoever edits projects and the project's BIM Support (the server checks it too). Production
  // and Schedule: only the administrator here; others who edit projects add them in the project window, as before.
  const addExcel=(kind,label,title)=>`<label class="button xl-add source-add" title="${title} (${kind==='production'?'.xlsx or .csv; a file without a Family column, such as CONTROL_NUMBER and CONTROL_MARK, only changes the marks by control number':'.xlsx'}): it becomes the Active one, the one before is kept as Outdated">+ ${label} Excel<input type="file" accept="${kind==='production'?'.xlsx,.xlsm,.csv':'.xlsx,.xlsm'}" data-source-add="${kind}" aria-label="Add ${label} Excel"></label>`;
  const admin=!!readFile&&isAdmin(),addProduction=admin?addExcel('production','Production','Add a newer Production Excel, the mark list from Revit'):'',addPlates=chatPeople?.addPlates&&readFile?addExcel('plates','Plates','Add a newer Plates Excel'):'',addSchedule=admin?addExcel('schedule','Schedule',"Add a newer Schedule Excel, the customer's dates"):'';
  source.innerHTML=[data.available?`<span class="badge live">${data.sourceKind==='chatgpt-zoho-import'?'VERIFIED ZOHO SNAPSHOT':'ZOHO / READ ONLY'}</span><span>${data.items.length} Zoho elements · ${data.sourceKind==='chatgpt-zoho-import'?'Imported':'Updated'} ${formatDate(data.updatedAt)}</span>`:'<span class="badge">NO ZOHO DATA</span>',
   excel?`<span class="badge">EXCEL</span><span title="The Active Production file">${escape(reg.file.name)} · ${reg.rows.length} rows</span>${addProduction}${hasPlates?`<span title="The Active Plates file">· ${escape(reg.plates.file.name)} · ${plateRows().length} plates</span>${addPlates}<span data-plate-status></span>`:addPlates}${reg.schedule?`<span title="The Active Schedule file: its dates are in the Mark list, after Control No">· Dates: ${escape(reg.schedule.file.name)}</span>`:''}${addSchedule}`:'<span class="muted">No Production Excel — add it in the project window for control numbers and mark history</span>'+addProduction+addPlates+addSchedule,
   excel?(drawings.available?`<span class="badge">PDF</span><span title="${escape(drawings.folder)}">${drawings.files} drawings in ~Production · read ${formatDate(drawings.scannedAt)}</span>${drawings.byNumber?`<span title="The status of each control number comes from the numbers written in the PDF (PIDS)">· by control number${drawings.numbersPending?` (still reading ${drawings.numbersPending} PDFs, reopen in a minute)`:''}</span>`:''}`:`<span class="muted" title="${escape(drawings.reason)}">PDF folder not found</span>`):''].join('');
  // The CSV the plates' Checked, Job use and Version come from (plate-status.mjs); written again when the list is read again.
  const showPlateStatus=()=>{const el=source.querySelector('[data-plate-status]'),s=reg?.plates?.status;if(!el)return;el.hidden=!s;if(!s)return;
   el.className=s.error?'talk-error':'';el.textContent=s.error?`· Status: “${s.newer||s.file}” not read (${s.error})${s.newer?`, showing ${s.file}`:''}`:`· Status: ${s.file} · ${formatDate(s.at)}`;
   el.title=`Checked, Job use and Version of the plates, from the newest CSV in ${s.folder} of the project folder: ${s.matched} plates found in it${s.missing?`, ${s.missing} not (they keep the Excel's)`:''}${s.added?`, ${s.added} more marks only in the CSV`:''}`;};showPlateStatus();
  if(source.querySelector('[data-source-add]'))source.insertAdjacentHTML('beforeend','<span class="talk-error" role="alert" data-source-error></span>');
  source.querySelectorAll('[data-source-add]').forEach(input=>input.onchange=async()=>{const file=input.files[0],kind=input.dataset.sourceAdd,all=[...source.querySelectorAll('[data-source-add]')],label=input.closest('label'),error=source.querySelector('[data-source-error]');if(!file)return;
   label.classList.add('busy');all.forEach(x=>x.disabled=true);error.textContent='';
   try{const f=await readFile(file,15*1024*1024),sent={code,name:f.name,data:f.data};await (kind==='plates'?api('/api/element-files/plates-upload',sent):api('/api/element-files/upload',{...sent,kind}));if(turn!==sequence||!isOpen())return;
    await open(project,metric,'',channelName,{tab:kind==='plates'?'plates':kind==='schedule'?'elements':''});showSource(true);}
   catch(err){label.classList.remove('busy');all.forEach(x=>x.disabled=false);input.value='';error.textContent=err.message;}});
  if(!data.available&&!excel){body.innerHTML=`<div class="register-empty"><h3>No element list yet</h3><p>${escape(data.reason||'Import this project or connect Zoho to inspect its elements.')}</p><p>Or add the Production Excel (from Revit) in the project window.</p></div>`;return;}
  let tab=initialCategory||!(data.available||excel)?'elements':'categories',selectedMetric=metric,query='',category=initialCategory,selected=new Set(cats.categories.map(item=>item.id)),grouped=false,limit=500,groupMode=['','mark','type','marks'].includes(view.group)?view.group:'',openGroups=new Set(),targets=[];grouped=groupMode==='mark';
  let planView=null; // the Plan tab, made when first opened
  if(search){query=search;tab='elements';}
  // Geometry of this list: the size columns and the Excel's VOLUME; hidden with them while all of them are hidden.
  const geometryCols=[...geometry,...(excel?geometryExtras(extraHeaders(reg.rows)):[])],defaults=[...defaultHidden,...geometryCols.filter(k=>!geometry.includes(k))];
  let filters={},filtersKey=null,hidden=view.hidden?new Set(view.hidden):new Set(defaultHidden),popup=null,catSort={key:null,dir:'desc'},listSort={key:null,dir:'desc'};
  const savedSort=k=>view.sort?.[k]?{...view.sort[k]}:{key:null,dir:'desc'};
  if(geometry.every(k=>hidden.has(k)))for(const k of geometryCols)hidden.add(k);
  const arrow=(sort,key)=>sort.key===key?(sort.dir==='desc'?' ▼':' ▲'):'';
  // One matching category opens its element list; several (Columns (FAB), Columns (SUE)…) are the ones ticked in the totals.
  // The Plates chat (or a Plates category asked for) opens the Plates tab.
  const platesAsked=hasPlates&&/^plates?$/i.test(String(channelName||data.categories.find(c=>c.id===initialCategory)?.name||'').replace(/\s*\(.*\)\s*$/,'').trim());
  const matched=channelName&&!platesAsked?matchElementCategories(cats.categories,channelName):[];
  if(platesAsked){tab='elements';kind='plates';cats=plateCats;category='';}
  else if(matched.length===1){tab='elements';category=matched[0];}else if(matched.length>1)selected=new Set(matched);
  // A pinned tab: opened as it was pinned, when the project still has it (a deleted sheet opens the Mark list).
  if(startTab==='plates'&&hasPlates){tab='elements';kind='plates';cats=plateCats;category='';}
  else if(startTab==='categories'&&(data.available||excel))tab='categories';
  else if(startTab==='plan'&&excel)tab='plan';
  else if(startTab==='elements'||/^sheet:/.test(startTab)){tab=sheetList.some(s=>'sheet:'+s.id===startTab)?startTab:'elements';}
  listSort=savedSort(kind);
  const metrics=[['total','All elements'],['drawn','Drawn'],['checked','Checked'],['jobUse','Submitted']];
  body.innerHTML=`<div class="register-tabs"><button type="button" data-register-tab="plates" ${hasPlates?'':'hidden'} title="Plates (embeds) from the Plates Excel, with their PDFs in ~Production / ~Plates">Plates</button><button type="button" data-register-tab="categories" ${data.available||excel?'':'hidden'} title="Totals by category">Production</button><button type="button" data-register-tab="elements" title="Every mark and control number">Mark list</button><button type="button" data-register-tab="plan" hidden title="Floor plans (DXF exports of the Revit plan views in the project folder), every element coloured by its status">Plan</button><span id="sheetTabs" class="sheet-tabs"></span><button type="button" class="sheet-add" id="sheetAdd" title="Add a sheet — an Excel-like table everyone in the project can edit">＋ Sheet</button><button type="button" class="register-pin" id="registerPin" ${pins?'':'hidden'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3.5h6l-1 5.5 3.5 3.5v1.5h-11V12.5L10 9z"/><path d="M12 14v6.5"/></svg><span>Pin</span></button></div><div class="register-toolbar"><label class="search"><span>⌕</span><input id="elementSearch" aria-label="Search elements" placeholder="Search mark, control number or category…"></label><select id="elementCategory" aria-label="Category" ${data.available||excel?'':'hidden'}><option value="">${excel?'All categories':'All Zoho categories'}</option><option value="${USER_FORMAT}">User format</option>${cats.categories.map(item=>`<option value="${escape(item.id)}">${escape(item.name)}</option>`).join('')}</select><select id="elementMetric" aria-label="Element status">${metrics.map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select><span class="list-tools"><select id="elementGroup" aria-label="Group the list" ${excel?'':'hidden'}><option value="">No grouping</option><option value="mark">One row per mark</option><option value="marks">Mark → control no.</option>${excel?`<option value="type">${typeHead?'Type':'Group'} → Mark → control no.</option>`:''}</select><button type="button" class="tool-button" id="elementGeometry" ${excel?'':'hidden'}>Show geometry</button><button type="button" class="tool-button" id="elementColumns">Columns ▾</button><button type="button" class="tool-button" id="elementMove" hidden title="Move the PDFs of the marks shown to another folder (Admin)">⇄ Move PDFs</button><button type="button" class="tool-button clear-filters" id="elementClearFilters" hidden></button></span></div><div id="submittalBar" class="submittal-bar" role="group" aria-label="Submittal" hidden></div><div class="register-main"><nav id="registerCats" class="register-cats" aria-label="Categories" hidden></nav><div id="registerTable" class="register-table"></div><div id="registerSheet" class="register-sheet" hidden></div><div id="registerPlan" class="register-plan" hidden></div></div>`;
  const catsNav=body.querySelector('#registerCats'),table=body.querySelector('#registerTable'),categorySelect=body.querySelector('#elementCategory'),metricSelect=body.querySelector('#elementMetric'),tools=body.querySelector('.list-tools'),clearButton=body.querySelector('#elementClearFilters'),geometryButton=body.querySelector('#elementGeometry');metricSelect.value=selectedMetric;categorySelect.value=category;
  const sum=(rows,key)=>rows.some(row=>row[key]==null)?null:rows.reduce((n,row)=>n+Number(row[key]),0);
  // By category: Ready = checked in UKR but not yet sent to the USA (Zoho); OVV checked = the manual ticks of the list.
  // Drawn has no "(remaining)" (the Remaining column shows it); OVV checked and Submitted keep it.
  const totals=rows=>({total:rows.length,drawn:sum(rows,'drawn'),remaining:sum(rows,'drawn')==null?null:rows.length-sum(rows,'drawn'),checkedUkr:sum(rows,'checkedUkr'),
   ready:rows.some(row=>row.checkedUkr==null)?null:rows.filter(elementReady).length,checkedUsa:sum(rows,'checkedUsa'),ovv:rows.filter(row=>flags[markOf(row)]?.ovv?.on).length,jobUse:sum(rows,'jobUse')});
  const categoryLabels={total:'Total',drawn:'Drawn',remaining:'Remain',checkedUkr:'Checked UKR',ready:'Ready',checkedUsa:'Checked USA',ovv:'OVV checked',jobUse:'Submitted'};
  const categoryKeys=['total','drawn','remaining','checkedUkr','ready','checkedUsa','ovv','jobUse'],withRemaining=new Set(['checkedUkr','ovv','jobUse']);
  const cells=summary=>categoryKeys.map(key=>{const remaining=withRemaining.has(key)&&summary[key]!=null?summary.total-summary[key]:null;return `<td>${value(summary[key])}${remaining==null?'':` <span class="ticket-remaining" title="Remaining = total minus this count">(${remaining})</span>`}</td>`;}).join('');
  // The mark is the element name without the project number (26535_T-003 → T-003).
  const markOf=item=>item.name.replace(/^\d{5}_/,'');
  const zohoByKey=new Map(data.items.map(item=>[keyOf(markOf(item)),item]));
  // Modellers: who draws each control number (anyone can assign; the person gets a message and a ticket).
  let assignments=reg?.assignments||{};
  // The customer's dates (Schedule Excel of this project, e.g. Shop Card to L/T) by control number; no file, no column.
  const schedule=excel?reg.schedule||null:null,datesOf=list=>schedule?list.map(c=>schedule.dates[controlKey(c)]).filter(Boolean):[];
  const withDate=list=>list.filter(d=>d.date),uniq=list=>[...new Set(list.filter(Boolean))];
  // How well the schedule fits the Production Excel: its control numbers the list does not have (another revision of the
  // numbering) and the list's numbers without a date. Shown under the list so a mismatch is not taken for "no date".
  const scheduleFit=schedule?(()=>{const ours=new Set(reg.rows.map(r=>controlKey(r.controlNo)).filter(Boolean));
   return {notInList:Object.keys(schedule.dates).filter(k=>!ours.has(k)).length,noDate:[...ours].filter(k=>!schedule.dates[k]?.date).length};})():null;
  // Rows of the list: one per control number of the Excel (or per mark when grouped), else one per Zoho element.
  // For Fill from Production in a sheet: the control numbers of the Production Excel with Type and Zoho stage.
  const sheetSource=()=>{if(!excel)return null;const sch=schedule,sub=subHead;
   const fields=[{key:'mark',label:'Mark',on:true},{key:'controlNo',label:'Control No',on:true},{key:'category',label:'Category'},...(typeHead?[{key:'type',label:'Type',on:true}]:[]),
    {key:'stage',label:'Stage',on:true},{key:'qty',label:'Qty'},...(sch?[{key:'date',label:sch.label},...(sch.extras||[]).map(x=>({key:'sch:'+x.field,label:x.label}))]:[]),
    ...(sub?[{key:'submittal',label:'Submittal'}]:[]),{key:'pdf',label:'PDF'}];
   return {categories:prodCats.categories.map(c=>c.name),fields,
    rows:cat=>reg.rows.filter(r=>!cat||(String(r.category||'').trim()||'—')===cat).map(r=>{const z=zohoByKey.get(keyOf(r.mark)),d=sch?.dates[controlKey(r.controlNo)]||{};
     const o={mark:r.mark,controlNo:r.controlNo,category:r.category||'',type:typeHead?r.extra?.[typeHead]||'':'',stage:z?elementStage(z).label:'Not in Zoho',qty:r.count??'',
      date:d.date||'',submittal:sub?r.extra?.[sub]||'':'',pdf:rowPdf(r)?.label||(drawings.available?'No PDF':'')};
     for(const x of sch?.extras||[])o['sch:'+x.field]=d[x.field]||'';return o;})};};
  // Production tab, right side: one table per group of control numbers (FAB, SUE, SUW…), its categories and total, for
  // the submittal chosen above; the same counting as the main table. Shown when the Excel has two groups or more.
  function groupTables(){
   if(!excel||kind!=='production')return '';const groups=controlGroups(reg.rows);if(groups.length<2)return '';
   const qq=query.toLowerCase().trim();
   return `<div class="group-tables">${groups.map(g=>{const chosen=groupSub[g.name]||[],rows=rowsOfSubmittal(g.rows,subHead,chosen.length?chosen:null);
    const subs=subHead?submittalList(g.rows,subHead):[];
    const chips=subs.length>1?`<div class="submittal-bar group-subs">${[{value:null,label:'All',rows:g.rows.length},...subs.map(x=>({...x,label:x.value?submittalShort(x.value,g.name):'No submittal'}))].map(x=>{const on=x.value==null?!chosen.length:chosen.includes(x.value);
     return `<button type="button" class="submittal-chip${on?' on':''}" data-group-sub="${escape(g.name)}" data-sub="${x.value==null?'*':escape(x.value)}" aria-pressed="${on}" title="${escape(x.value??'All submittals of '+g.name)} · ${x.rows} control numbers">${escape(x.label)} <small>${x.rows}</small></button>`;}).join('')}</div>`:'';
    const gc=excelCategories(rows,data.items,data.available);if(folderStages)gc.items=withFolderStages(gc.items,rows);
    const items=gc.items.filter(item=>!qq||`${item.name} ${item.category} ${item.status}`.toLowerCase().includes(qq)),list=gc.categories.filter(c=>items.some(i=>i.categoryId===c.id));
    return `<section class="group-table"><h4>General — ${escape(g.name)} <small>${rows.length} control no.</small></h4>${chips}<table class="category-table compact"><thead><tr><th>Category</th>${categoryKeys.map(k=>`<th>${escape(categoryLabels[k]||k)}</th>`).join('')}</tr></thead>
     <tbody>${list.map(c=>`<tr><td>${escape(c.name)}</td>${cells(totals(items.filter(i=>i.categoryId===c.id)))}</tr>`).join('')}</tbody><tfoot><tr><th>TOTAL</th>${cells(totals(items))}</tr></tfoot></table></section>`;}).join('')}</div>`;}
  function listRows(){
   // Plates: one row per plate of the Plates Excel (its TYPES is the category); keyed by mark (no control numbers).
   if(kind==='plates')return plateRows().map(r=>({mark:r.mark,controlNos:[],dates:[],keys:[assignKey(r.mark,'')],type:'',count:r.count,group:r.category,catId:'excel:'+(String(r.category||'').trim()||'—'),description:r.description,extra:r.extra||{},pdf:r.pdf,histories:[],zoho:zohoByKey.get(keyOf(r.mark))||null}));
   if(!excel)return data.items.map(item=>({mark:markOf(item),controlNos:[],group:item.category,catId:item.categoryId,zoho:item,pdf:null,histories:[]}));
   const rows=prodListRows();
   if(!grouped)return rows;
   const byMark=new Map();
   for(const r of rows){const g=byMark.get(r.mark);if(!g){byMark.set(r.mark,{...r,controlNos:[...r.controlNos],dates:[...r.dates],keys:[...r.keys],histories:[...r.histories],pieces:1,parts:[r],pdfIn:[...r.pdfIn]});continue;}
    g.parts.push(r);for(const m of r.pdfIn)if(!g.pdfIn.includes(m))g.pdfIn.push(m);
    g.controlNos.push(...r.controlNos);g.dates.push(...r.dates);g.keys.push(...r.keys);g.pieces++;g.count=g.count==null||r.count==null?null:g.count+r.count;
    for(const h of r.histories)if(!g.histories.some(x=>x.join()===h.join()))g.histories.push(h);}
   return [...byMark.values()].map(g=>({...g,count:g.count??g.pieces,pdf:groupPdf(g.markPdf,g.parts)}));
  }
  // One row per control number of the Production Excel (the Mark list ungrouped; the Plan tab colours by these).
  // all: every row of the Excel, whatever submittal is chosen (the plan matches against all and dims what is filtered out).
  function prodListRows(all=false){
   const rows=(all?(excel?reg.rows:[]):prodRows()).map(r=>({mark:r.mark,controlNos:r.controlNo?[r.controlNo]:[],dates:datesOf(r.controlNo?[r.controlNo]:[]),keys:[assignKey(r.mark,r.controlNo)],type:typeHead?r.extra?.[typeHead]||'':'',count:r.count,group:r.category,catId:'excel:'+(String(r.category||'').trim()||'—'),depth:r.depth,width:r.width,length:r.length,weight:r.weight,extra:r.extra||{},pdf:rowPdf(r),markPdf:r.pdf,pdfIn:r.pdfIn||[],histories:r.history?.length?[r.history]:[],zoho:zohoByKey.get(keyOf(r.mark))||null}));
   for(const x of rows){x.pdf=usaChecked(x.pdf,x.zoho);x.markPdf=usaChecked(x.markPdf,x.zoho);}
   return rows;
  }
  // Cells. Each column has its values (for the filters) and its HTML.
  const pdfHref=l=>`/api/element-files/pdf?code=${encodeURIComponent(code)}&path=${encodeURIComponent(l.path)}&mode=${encodeURIComponent(getMode())}`;
  // Compact cells: one line per row. Zoho tasks, who ticked, who wrote a note and when are in the hint (hover).
  const stageHtml=z=>{if(!z)return '<span class="muted">Not in Zoho</span>';const stage=elementStage(z),tasks=z.steps.map(step=>`${step.name}: ${step.status}`).join('\n');
   return `<span class="stage-chip stage-${stage.key}" title="${escape(tasks||'No Zoho tasks')}">${escape(stage.label)}</span>`;};
  const pdfHtml=p=>p?`<span class="stage-chip stage-${p.status==='usachecked'?'usacheck':pdfTint[p.status]||'none'}${p.status==='notinpdf'?' not-in-pdf':''}"${p.status==='notinpdf'?' title="There is a PDF of this mark, but it does not list this control number"':''}>${escape(p.label)}</span>${p.of?` <small class="muted" title="${p.part} of the ${p.of} control numbers of this mark have this status">${p.part} of ${p.of}</small>`:''}${p.duplicate?' <span class="pdf-dup" title="PDFs of this mark lie in more than one folder at the same stage, or in two element folders">⚠ Duplicate</span>':''}`:`<span class="muted">${drawings.available?'No PDF':'—'}</span>`;
  // File location: only the folder of each PDF (Drawn, Redmarks…), once per folder; the folder with the freshest file is bold.
  // A folder opens its newest PDF; the hint shows the full path, the date and how many PDFs the folder has.
  function locationHtml(p){const list=p?folderLocations(p.own||p.locations):[];if(!list.length)return `<span class="muted">${p?'Only redmarks':'—'}</span>`;
   return (mover?`<button type="button" class="cell-tool" data-move-mark="${escape(p.mark||'')}" title="Move the PDFs of this mark to another folder" aria-label="Move PDFs">⇄</button>`:'')+(openOverlay&&p.locations.length?`<button type="button" class="cell-tool" data-markup-mark="${escape(p.mark||'')}" title="Open the drawing, mark it up and send it to the chat with @someone" aria-label="Mark up the PDF">✎</button>`:'')+(openOverlay&&p.locations.length>1?`<button type="button" class="cell-tool" data-overlay-mark="${escape(p.mark||'')}" title="Lay two PDFs of this mark over each other" aria-label="Overlay PDFs">⧉</button>`:'')+list.map((f,i)=>`<a class="pdf-folder${i===0?' freshest':''}" href="${pdfHref(f.file)}" target="_blank" rel="noopener" title="${escape(f.file.path)}${f.file.modified?' · '+escape(formatDate(f.file.modified)):''}${f.count>1?` · ${f.count} PDFs in this folder`:''}">${escape(f.folder)}</a>`).join('');}
  // A date of the customer's schedule: the earliest one of the row (a grouped mark has several, +n more); ↻ when the
  // previous Schedule file had another date (the hint says which).
  const day=d=>d?new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'none';
  const dateHtml=all=>{const list=withDate(all);if(!list.length)return '<span class="muted">—</span>';const s=[...list].sort((a,b)=>a.date.localeCompare(b.date)),moved=s.filter(d=>'was' in d);
   return `<span title="${escape(s.length>1?s.map(d=>day(d.date)).join(', '):'')}">${escape(day(s[0].date))}${s.length>1?` <span class="muted">+${s.length-1}</span>`:''}</span>${moved.length?` <span class="date-moved" title="${escape(moved.map(d=>`Was ${day(d.was)} in the previous schedule`).join('\n'))}">↻</span>`:''}`;};
  const tickMeta=f=>f?.on?`${f.by} · ${formatDate(f.at)}`:'';
  // OVV checked is ticked per control number (the row's keys, like On hold). An older tick on the whole mark still
  // counts for a control number that has no tick of its own.
  const ovvOf=(r,k)=>flags[k]?.ovv||flags[r.mark]?.ovv;
  const ovvOn=r=>{const keys=r.keys?.length?r.keys:[r.mark];return keys.every(k=>ovvOf(r,k)?.on);};
  const tickHtml=r=>{const keys=r.keys?.length?r.keys:[r.mark],f=keys.length===1?ovvOf(r,keys[0]):null,on=ovvOn(r),label=r.controlNos?.length===1?`${r.mark} · ${r.controlNos[0]}`:r.mark;
   targets.push({ovv:true,keys,label});const i=targets.length-1;
   return `<label title="${escape((on&&f?tickMeta(f):'')||(on?'Checked':'Not checked'))}"><input type="checkbox" data-tick="${i}" aria-label="OVV checked ${escape(label)}" ${on?'checked':''}></label>`;};
  const commentsHtml=m=>{const list=talk.comments[m]||[],k=escape(m);
   return `<span class="talk-actions"><button type="button" class="talk-add" data-talk-comment="${k}" title="Comment — it goes to the chat" aria-label="Comment on ${k}">＋</button>${list.length?`<button type="button" class="talk-add" data-talk-open="${k}" title="Open the chat" aria-label="Open the chat of ${k}">↗</button>`:''}</span><div class="talk-row">${list.map(c=>`<div class="talk-line" title="${escape(c.byName||c.by)} · ${escape(formatDate(c.at))}"><b>${escape(c.byName||c.by)}:</b> ${escape(c.text)}</div>`).join('')}</div>`;};
  const noteMeta=n=>n?`${n.byName||n.by} · ${formatDate(n.at)}${n.list?.length>1?` · ${n.list.length} notes, click the mark to see them all`:''}`:'';
  // The last note, and a box for a new one; all of them are in the mark's card.
  const noteHtml=m=>{const n=talk.notes[m],k=escape(m);return `<div class="note-last" data-note-last="${k}" title="${escape(noteMeta(n))}"${n?'':' hidden'}>${escape(n?.note||'')}</div><textarea class="note-area" data-note="${k}" rows="1" maxlength="2000" aria-label="New note on ${k}" placeholder="Add a note…"></textarea><p class="talk-error" role="alert"></p>`;};
  // A modeller cell (one row or a whole group): who has it, or + Assign; a click opens the list of people.
  const target=(rows,label)=>{const items=[],seen=new Set();for(const r of rows)for(const k of r.keys||[])if(!seen.has(k)){seen.add(k);items.push({key:k,mark:r.mark,version:assignments[k]?.version||0});}
   targets.push({items,label,marks:[...new Set(rows.map(r=>r.mark))],category:rows[0]?.group||''});return targets.length-1;};
  // Nobody assigned but the drawn PDF was saved by someone: that person, in a dashed chip marked "PDF" (not in Tickets).
  const modellerHtml=(rows,label)=>{const keys=rows.flatMap(r=>r.keys||[]),m=modellersWithPdf(rows,assignments),i=target(rows,label);
   const onlyPdf=!m.names.length&&m.pdf.length===1&&!m.none,all=[...m.names.map(escape),...m.pdf.map(n=>`${escape(n)} <small>PDF</small>`)];
   const text=!all.length?'<span class="muted">+ Assign</span>':onlyPdf?`${escape(m.pdf[0])} <small>PDF</small>`:m.names.length===1&&!m.pdf.length&&!m.none?escape(m.names[0]):`Mixed · ${all.join(', ')}${m.none?` · ${m.none} free`:''}`;
   const pdfNote=m.pdf.length?` · ${m.pdf.join(', ')}: saved the drawn PDF, nobody was assigned (not in Tickets)`:'';
   return `<button type="button" class="modeller-cell${m.names.length?' set':onlyPdf?' from-pdf':''}" data-assign="${i}" title="Modeller of ${escape(label)} (${keys.length} control no.)${escape(pdfNote)} — click to choose">${text}</button>`;};
  // On hold: a button per control number, or for every control number of a type or mark at once.
  const holdHtml=(rows,label)=>{const keys=[...new Set(rows.flatMap(r=>r.keys||[]))];if(!keys.length)return '';const n=keys.filter(k=>flags[k]?.hold?.on).length;
   targets.push({hold:true,keys,label,marks:Object.fromEntries(rows.flatMap(r=>(r.keys||[]).map(k=>[k,r.mark])))});const i=targets.length-1,all=n===keys.length,last=keys.length===1?flags[keys[0]]?.hold:null;
   return `<button type="button" class="hold-btn${all?' on':n?' some':''}" data-hold="${i}" aria-pressed="${all}" title="${all?'On hold — click to release':n?`${n} of ${keys.length} on hold — click to hold all`:'Click to put on hold'}${keys.length>1?` (${keys.length} control no. of ${escape(label)})`:''}${last?.on?` · ${escape(last.by)} · ${escape(formatDate(last.at))}`:''}">${all?'⏸ On hold':n?`⏸ ${n}/${keys.length}`:'Hold'}</button>`;};
  const zohoCol=(key,label,flag,word)=>({key,label,sub:'Zoho',vals:r=>[yesNo(r.zoho?.[flag])],html:r=>mark(r.zoho?r.zoho[flag]:null,word)});
  function buildColumns(){const all=[
   {key:'mark',label:excel?'Mark':'Element',vals:r=>[r.mark],html:r=>`<button type="button" class="mark-open" data-mark-card="${escape(r.mark)}" title="The path of ${escape(r.mark)}: drawn, checked, updated, In USA, Job use — with the hours">${escape(r.mark)}</button>`,fixed:true},
   ...(excel?[
    {key:'controlNo',label:'Control No',vals:r=>r.controlNos,html:r=>r.controlNos.length?escape(controlRanges(r.controlNos)):'<span class="muted">—</span>',cls:'control-nos'},
    ...(schedule?[{key:'schedule',label:schedule.label,sub:'Customer',vals:r=>withDate(r.dates).map(d=>d.date).sort(),html:r=>dateHtml(r.dates),cls:'date-cell'},
     // Location (plant), Product Code and Mix Design from the same schedule.
     ...(schedule.extras||[]).map(x=>({key:'sch:'+x.field,label:x.label,sub:'Customer',vals:r=>uniq(r.dates.map(d=>d[x.field])),html:r=>cell(uniq(r.dates.map(d=>d[x.field])).join(', ')||null)}))]:[]),
    {key:'qty',label:'Qty',vals:r=>[r.count],html:r=>cell(r.count)},
    {key:'modeller',label:'Modeller',vals:r=>{const m=modellersWithPdf([r],assignments),all=[...m.names,...m.pdf];return all.length?all:[''];},html:r=>modellerHtml([r],r.controlNos.length===1?`${r.mark} · ${r.controlNos[0]}`:r.mark),
     group:(rows,label)=>modellerHtml(rows,label),cls:'modeller-td'},
    {key:'hold',label:'On hold',vals:r=>[onHold(r)?'On hold':'No'],html:r=>holdHtml([r],r.controlNos.length===1?`${r.mark} · ${r.controlNos[0]}`:r.mark),group:(rows,label)=>holdHtml(rows,label),cls:'hold-td'},
    {key:'group',label:'Excel group',vals:r=>[r.group],html:r=>cell(r.group)},
    {key:'depth',label:'Height / Depth',vals:r=>[r.depth],html:r=>cell(r.depth)},
    {key:'width',label:'Width',vals:r=>[r.width],html:r=>cell(r.width)},
    {key:'length',label:'Length',vals:r=>[r.length],html:r=>cell(r.length)},
    {key:'weight',label:'Weight',vals:r=>[r.weight],html:r=>cell(r.weight)},
    // Every other column of the Excel (TYPE, VOLUME…), as it is in the file.
    ...extraHeaders(reg.rows).map(h=>({key:'x:'+h,label:h,sub:'Excel',vals:r=>[r.extra?.[h]],html:r=>cell(r.extra?.[h])}))]:[]),
   {key:'stage',label:'Stage',sub:'Zoho',vals:r=>[r.zoho?elementStage(r.zoho).label:'Not in Zoho'],html:r=>stageHtml(r.zoho)},
   ...(excel?[]:[{key:'category',label:'Category',vals:r=>[r.zoho.category],html:r=>escape(r.zoho.category)},{key:'zohoStatus',label:'Zoho status',vals:r=>[r.zoho.status],html:r=>`<span class="source-status">${escape(r.zoho.status)}</span>`}]),
   zohoCol('drawn','Drawn','drawn','Drawn'),zohoCol('checkedUkr','Checked UKR','checkedUkr','Checked'),zohoCol('checkedUsa','Checked USA','checkedUsa','Checked'),zohoCol('jobUse','Submitted','jobUse','Submitted'),
   ...(excel?[
    {key:'pdf',label:'PDF',sub:'~Production',vals:r=>[...(r.pdf?[r.pdf.label,...(r.pdf.duplicate?['Duplicate']:[])]:[drawings.available?'No PDF':'']),...(r.pdfIn?.length?['In PDF of another mark']:[]),...auditFilterValues(audits[r.mark])],html:r=>pdfHtml(r.pdf)+(r.pdfIn?.length?` <span class="pdf-dup" title="The PDF of ${escape(r.pdfIn.join(', '))} lists ${r.controlNos.length===1?'this control number':'a control number of this mark'}; in the Excel it belongs to ${escape(r.mark)}">⚠ In PDF of ${escape(r.pdfIn.join(', '))}</span>`:'')+(groupMode==='type'||groupMode==='marks'?'':auditFlagHtml(r.mark,audits[r.mark]))},// in a tree the ⚠ is once, on the MARK row
    {key:'checker',label:'Checker',vals:r=>[r.pdf?.checker],html:r=>cell(r.pdf?.checker)},
    {key:'location',label:'File location',vals:r=>r.pdf?folderLocations(r.pdf.own||r.pdf.locations).map(f=>f.folder):[],html:r=>locationHtml(r.pdf),cls:'location-cell'},
    {key:'history',label:'Mark history',vals:r=>r.histories.flat(),html:r=>r.histories.length?r.histories.map(h=>`<div>${h.map(escape).join(' → ')}</div>`).join(''):'<span class="muted">—</span>',cls:'mark-history'}]:[]),
   {key:'ovv',label:'OVV checked',vals:r=>[ovvOn(r)?'Yes':'No'],html:r=>tickHtml(r),cls:'tick-cell'},
   {key:'comments',label:'Comments',sub:'→ chat',vals:r=>(talk.comments[r.mark]||[]).map(c=>c.text),html:r=>commentsHtml(r.mark),cls:'talk',
    group:(rows,label)=>{const marks=new Set(rows.map(r=>r.mark)).size;return `<button type="button" class="talk-add wide" data-group-comment="${target(rows,label)}" title="One comment on all ${marks} mark(s) of ${escape(label)} — it goes to the chat; Task@name makes a task">＋ all ${marks}</button>`;}},
   {key:'note',label:'Note',sub:'stays here',vals:r=>[talk.notes[r.mark]?.note],html:r=>noteHtml(r.mark),cls:'talk note-cell'},
  ];
   if(kind!=='plates')return all;
   // Plates: the same tools as the Mark list (modeller, PDF status, checker, File location with move / mark up / overlay,
   // OVV checked, comments to the Plates chat, notes) with the Plates Excel's own columns (Description, TYPES, Checked…).
   const pick=k=>all.find(c=>c.key===k);
   return [pick('mark'),{key:'description',label:'Description',sub:'Excel',vals:r=>[r.description],html:r=>cell(r.description),cls:'plate-desc'},
    {key:'ptype',label:'Type',sub:'Excel',vals:r=>[r.group],html:r=>cell(r.group)},pick('modeller'),
    ...extraHeaders(plateRows()).map(h=>({key:'x:'+h,label:h,sub:reg.plates.status?.columns?.some(c=>c.toUpperCase()===h.trim().toUpperCase())?'Revit CSV':'Excel',vals:r=>[r.extra?.[h]],html:r=>cell(r.extra?.[h])})),
    ...['stage','drawn','checkedUkr','checkedUsa','jobUse','pdf','checker','location','ovv','comments','note'].map(pick)].filter(Boolean);
  }
  let columns=buildColumns(),byKey={};const valuesOf=(r,k)=>byKey[k]?byKey[k].vals(r):[];
  const setColumns=()=>{columns=buildColumns();byKey=Object.fromEntries(columns.map(c=>[c.key,c]));};setColumns();
  // Mark list ⇄ Plates: each list has its own categories; filters, sorting, grouping and the category start fresh.
  function setKind(k){if(k===kind)return;if(category===USER_FORMAT)setCategory('');kind=k;cats=k==='plates'?plateCats:prodCats;category='';listSort=savedSort(k);limit=500;groupMode=k==='plates'?'':['','mark','type','marks'].includes(view.group)?view.group:'';grouped=groupMode==='mark';openGroups=new Set();
   body.querySelector('#elementGroup').value=groupMode;categorySelect.innerHTML=`<option value="">All categories</option><option value="${USER_FORMAT}">User format</option>${cats.categories.map(item=>`<option value="${escape(item.id)}">${escape(item.name)}</option>`).join('')}`;setColumns();}
  // The column order and hidden columns of the view in use: User format has its own.
  const orderOf=()=>category===USER_FORMAT?(view.user.order||{})[kind]:view.order[kind];
  const setOrder=o=>{const t=category===USER_FORMAT?(view.user.order??={}):view.order;if(o)t[kind]=o;else delete t[kind];};
  // Switching to or from User format swaps the view: its columns, grouping and sort come back as you left them.
  let outside=null;
  function setCategory(c){const was=category===USER_FORMAT,now=c===USER_FORMAT;category=c;categorySelect.value=c;if(was===now)return;
   if(now){view.user??={};outside={hidden,groupMode,listSort};hidden=view.user.hidden?new Set(view.user.hidden):new Set(hidden);
    groupMode=view.user.group||'';listSort=view.user.sort||{key:null,dir:'desc'};}
   else if(outside){({hidden,groupMode,listSort}=outside);outside=null;}
   grouped=groupMode==='mark';body.querySelector('#elementGroup').value=groupMode;openGroups=new Set();}
  // Grouping and sort of User format are kept as they change.
  function keepUserFormat(){if(category!==USER_FORMAT){let changed=false;if(kind!=='plates'&&(view.group||'')!==groupMode){view.group=groupMode;changed=true;}
   if(JSON.stringify(view.sort?.[kind]||{key:null,dir:'desc'})!==JSON.stringify(listSort)){view.sort??={};view.sort[kind]={key:listSort.key,dir:listSort.dir};changed=true;}if(changed)saveView();return;}const u=view.user;if(u.group!==groupMode||JSON.stringify(u.sort||null)!==JSON.stringify(listSort)){u.group=groupMode;u.sort=listSort;saveView();}}
  const shownColumns=()=>orderColumns(columns,orderOf()).filter(c=>c.fixed||!hidden.has(c.key));
  const moveColumn=(from,to,after)=>{const keys=orderColumns(columns,orderOf()).filter(c=>!c.fixed).map(c=>c.key);
   setOrder(moveInOrder(keys,from,to,after));saveView();render();};
  // Column filters belong to one category of one list: switching category shows that category's own filters.
  const syncFilters=()=>{if(filtersKey){const j=JSON.stringify(filters),was=JSON.stringify(view.filters[filtersKey]||{});
    if(j!==was){if(j==='{}')delete view.filters[filtersKey];else view.filters[filtersKey]=JSON.parse(j);saveView();}}
   const k=viewKey(code,kind,category);if(k!==filtersKey){filtersKey=k;filters=JSON.parse(JSON.stringify(view.filters[k]||{}));}};
  const saveHidden=()=>{if(category===USER_FORMAT)view.user.hidden=[...hidden];else view.hidden=[...hidden];saveView();};
  const onHold=r=>(r.keys||[]).some(k=>flags[k]?.hold?.on);
  // The row colour follows the PDF column (the folders are where the status lives); Zoho's stage only without a PDF.
  // A number that is not in the PDF of its mark, or a mark with only some of its numbers there, stays plain.
  function stageTint(r){if(r.pdf?.status==='notinpdf'||r.pdf?.of)return 'none';const p=r.pdf?pdfTint[r.pdf.status]||'none':'none';if(p!=='none')return p;return r.zoho?elementStage(r.zoho).key:'none';}
  // On hold (the button of the row, or its PDF in an On hold folder) is red; otherwise the stage colour.
  function rowTint(r){return onHold(r)?'hold':stageTint(r);}
  // A group (type or mark) is coloured only when all its control numbers have the same status (or are all on hold);
  // one not drawn or at another stage leaves it plain.
  function groupTint(rows){const t=new Set(rows.map(rowTint));return t.size===1?[...t][0]:'none';}
  // Rows before the column filters: Zoho category, Zoho status and the search box.
  function baseRows(list=listRows()){const qq=query.toLowerCase().trim();
   return list.filter(r=>(!category||category===USER_FORMAT||r.catId===category)&&(selectedMetric==='total'||(folderStages?stageByMark.get(keyOf(r.mark))?.[selectedMetric]:r.zoho?.[selectedMetric])===true)
    &&(!qq||`${r.mark} ${r.controlNos.join(' ')} ${r.group} ${r.description||''} ${r.zoho?.category||''} ${r.zoho?.status||''}`.toLowerCase().includes(qq)));}
  function render(){
   closePopup();syncFilters();keepUserFormat();{const g=body.querySelector('#elementGroup');if(g&&g.value!==groupMode)g.value=groupMode;}
   body.querySelectorAll('[data-register-tab]').forEach(button=>button.classList.toggle('selected',button.dataset.registerTab===(tab==='elements'&&kind==='plates'?'plates':tab)));
   drawPin();
   const plates=kind==='plates';body.querySelector('#elementGroup').hidden=!excel||plates;geometryButton.hidden=!excel||plates;
   // A sheet tab: the grid instead of the list (its own toolbar; it saves and refreshes by itself).
   const sheetOn=tab.startsWith('sheet:'),sheetMount=body.querySelector('#registerSheet'),planOn=tab==='plan',planMount=body.querySelector('#registerPlan');
   body.querySelector('.register-toolbar').hidden=sheetOn;body.querySelector('.register-toolbar').classList.toggle('on-plan',planOn);table.hidden=sheetOn||planOn;sheetMount.hidden=!sheetOn;planMount.hidden=!planOn;
   // Submittals above the Production table and the Mark list: All, then each one of the Excel (marks in it).
   const bar=body.querySelector('#submittalBar');bar.hidden=sheetOn||!subHead||plates;
   if(!bar.hidden){const chips=[{value:null,label:'All submittals',marks:new Set(reg.rows.map(r=>r.mark)).size,rows:reg.rows.length},...submittalList(reg.rows,subHead).map(x=>({...x,label:x.value||'No submittal'}))];
    bar.innerHTML=chips.map(x=>`<button type="button" class="submittal-chip${(x.value==null?submittal==null:!!submittal?.includes(x.value))?' on':''}" data-submittal="${x.value==null?'*':escape(x.value)}" aria-pressed="${x.value==null?submittal==null:!!submittal?.includes(x.value)}" title="${x.marks} marks · ${x.rows} control numbers">${escape(x.label)} <small>${x.marks}</small></button>`).join('');
    bar.querySelectorAll('[data-submittal]').forEach(b=>b.onclick=()=>{const v=b.dataset.submittal;setSubmittal(v==='*'?null:v);keepSubmittal();render();});}
   if(sheetOn){catsNav.hidden=true;const sid=Number(tab.slice(6)),sh=sheetList.find(s=>s.id===sid);if(!sh){tab='elements';render();return;}
    if(sheetView?.id!==sid){sheetView?.destroy();sheetView=createSheetView({api,mount:sheetMount,sheet:sh,getMode,canEdit:canEdit(),source:sheetSource,onGone:async()=>{alert(`Sheet “${sh.name}” was deleted by someone else.`);await reloadSheets();tab='elements';render();}});}
    footer.textContent=`Sheet “${sh.name}” — saved for everyone in ${code} as you type; others' changes come in every 15 seconds. Double-click its tab to rename it; right-click for Delete.`;return;}
   // The Plan tab: the list's filters (search, category, status, submittal, column filters) dim what they leave out.
   if(planOn){catsNav.hidden=true;if(sheetView){sheetView.destroy();sheetView=null;}
    for(const el of [metricSelect,categorySelect,tools])el.classList.remove('off');
    const active=Object.entries(filters).filter(([,r])=>activeRule(r)).map(([k])=>k);clearButton.hidden=!active.length;clearButton.textContent=`✕ Clear ${active.length} column filter${active.length===1?'':'s'}`;
    const shownKeys=()=>new Set(filterByColumns(baseRows(prodListRows()),filters,valuesOf).map(r=>r.keys[0]));
    if(!planView)planView=createPlanView({api,mount:planMount,code,getMode,rows:()=>prodListRows(true),shown:shownKeys,tint:rowTint,status:r=>onHold(r)?'On hold':r.pdf?.label||(r.zoho?elementStage(r.zoho).label:'No status'),
     onOpen:r=>{tab='elements';setKind('production');query=r.controlNos?.[0]||r.mark;body.querySelector('#elementSearch').value=query;render();},
     modeller:r=>{const m=modellersWithPdf([r],assignments);return [...m.names,...m.pdf].join(', ');},
     note:r=>talk.notes?.[r.mark]||null,
     // The lines that can be shown next to each element on the plan (the person ticks which).
     fields:[{key:'modeller',label:'Modeller',icon:'👤',on:true,value:r=>{const m=modellersWithPdf([r],assignments);return [...m.names,...m.pdf].join(', ');}},
      ...(schedule?[{key:'date',label:schedule.label||'Date',icon:'📅',on:true,value:r=>{const d=withDate(r.dates||[]).map(x=>x.date).sort()[0],t=d?new Date(String(d).slice(0,10)+'T12:00:00'):null;return t&&!isNaN(t)?t.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):d||'';}}]:[]),
      {key:'status',label:'Status',icon:'●',value:r=>onHold(r)?'On hold':r.pdf?.label||(r.zoho?elementStage(r.zoho).label:'')},
      ...(subHead?[{key:'submittal',label:'Submittal',icon:'▣',value:r=>r.extra?.[subHead]||''}]:[]),
      {key:'note',label:'Note',icon:'✎',value:r=>talk.notes?.[r.mark]?.note||''}],
     saveNote:async(r,text)=>{await api('/api/chat/element-note',{code,element:r.mark,note:text});talk=await api('/api/chat/element-notes?code='+q);},
     assign:(r,anchor)=>openAssign({items:r.keys.map(k=>({key:k,mark:r.mark,version:assignments[k]?.version||0})),label:r.mark,marks:[r.mark],category:r.group},anchor)});
    else planView.refresh();
    footer.textContent=`Plan — the DXF plans in the project folder of ${code}, each element coloured by its status in the list (PDF folder, else Zoho; On hold red). The list's filters above dim what they leave out. Drag to move, wheel to zoom, click an element for its card.`;return;}
   if(sheetView){sheetView.destroy();sheetView=null;}metricSelect.classList.toggle('off',tab!=='elements');tools.classList.toggle('off',tab!=='elements');categorySelect.classList.toggle('off',tab!=='elements');
   const scroll=table.scrollTop,scrollLeft=table.scrollLeft;
   drawCategoryNav();
   if(tab==='categories'){
    const qq=query.toLowerCase().trim(),all=cats.items.filter(item=>(!qq||`${item.name} ${item.category} ${item.status}`.toLowerCase().includes(qq)));
    const side=kind==='production',sideHead=side?'<th class="cat-side">Status</th><th class="cat-side">Team notes</th>':'',sideCells=name=>side?categorySideHtml(name):'';
    const catCols=[['name','Category'],['total','Total'],['drawn','Drawn'],['remaining','Remaining'],['checkedUkr','Checked UKR'],['ready','Ready'],['checkedUsa','Checked USA'],['ovv','OVV checked'],['jobUse','Submitted']];
    const categories=sortRows(cats.categories.filter(item=>all.some(element=>element.categoryId===item.id)).map(item=>({item,sum:totals(all.filter(element=>element.categoryId===item.id))})),catSort.key,catSort.dir,(c,k)=>k==='name'?c.item.name:c.sum[k]);
    table.innerHTML=`<table class="category-table"><thead><tr><th><span class="sr-only">Include in total</span></th>${catCols.map(([k,l])=>`<th><button type="button" class="sort-head${catSort.key===k?' on':''}" data-sort-cat="${k}" title="Sort by ${l}: largest first, then smallest first">${l}${arrow(catSort,k)}</button></th>`).join('')}${sideHead}</tr></thead><tbody>${categories.map(({item,sum})=>`<tr><td><input type="checkbox" class="category-check" data-category-id="${escape(item.id)}" aria-label="Include ${escape(item.name)} in total" ${selected.has(item.id)?'checked':''}></td><td><button class="category-link" type="button" data-open-category="${escape(item.id)}">${escape(item.name)} ↗</button></td>${cells(sum)}${sideCells(item.name)}</tr>`).join('')||`<tr><td colspan="${catCols.length+1+(side?2:0)}" class="empty">No matching categories</td></tr>`}</tbody><tfoot><tr><th colspan="2">SELECTED TOTAL</th>${cells(totals(all.filter(item=>selected.has(item.categoryId))))}${side?'<td></td><td></td>':''}</tr></tfoot></table>${groupTables()}`;
    table.classList.toggle('with-groups',!!table.querySelector('.group-tables'));
    table.querySelectorAll('[data-sort-cat]').forEach(b=>b.onclick=()=>{catSort=nextSort(catSort,b.dataset.sortCat);render();});
    bindCategorySide();
    table.querySelectorAll('[data-category-id]').forEach(box=>box.onchange=()=>{box.checked?selected.add(box.dataset.categoryId):selected.delete(box.dataset.categoryId);render();});
    table.querySelectorAll('[data-group-sub]').forEach(b=>b.onclick=()=>{const g=b.dataset.groupSub,v=b.dataset.sub;
     if(v==='*')delete groupSub[g];else{const now=new Set(groupSub[g]||[]);now.has(v)?now.delete(v):now.add(v);const order=submittalList(reg.rows,subHead).map(x=>x.value);groupSub[g]=order.filter(x=>now.has(x));if(!groupSub[g].length)delete groupSub[g];}
     render();});
    table.querySelectorAll('[data-open-category]').forEach(button=>button.onclick=()=>{setCategory(button.dataset.openCategory);tab='elements';selectedMetric='total';metricSelect.value='total';render();});
    footer.textContent=(submittal!=null?`Submittal${submittal.length>1?'s':''} ${subLabel()} only. `:'')+(excel?`Categories from the Production Excel (${reg.file.name}), one element per mark; Drawn, Checked and Submitted ${folderStages?'by the PDF folder of the mark in ~Production (as in Project overview)':'from Zoho by mark (a mark Zoho does not have counts as not drawn)'}. `:'')+'Select categories to compare totals; project data stays unchanged. '+(folderStages?'':'Checked UKR / USA reflect current CHECK task statuses, not approval history. ')+'Click a category to inspect its elements.';
    return;
   }
   const base=baseRows(),items=shownItems=sortRows(filterByColumns(base,filters,valuesOf),listSort.key,listSort.dir,(r,k)=>valuesOf(r,k)[0]),cols=shownColumns(),shown=items.slice(0,limit);
   const active=Object.entries(filters).filter(([,r])=>activeRule(r)).map(([k])=>k);
   clearButton.hidden=!active.length;clearButton.textContent=`✕ Clear ${active.length} column filter${active.length===1?'':'s'}`;
   const geometryShown=geometryCols.every(k=>!hidden.has(k));geometryButton.textContent=geometryShown?'Hide geometry':'Show geometry';geometryButton.classList.toggle('on',geometryShown);
   const hiddenCount=columns.filter(c=>!c.fixed&&hidden.has(c.key)).length;body.querySelector('#elementColumns').textContent=hiddenCount?`Columns (${hiddenCount} hidden) ▾`:'Columns ▾';
   const head=cols.map(c=>`<th data-col="${c.key}"${c.fixed?'':' draggable="true" title="Drag to move this column left or right"'}><button type="button" class="sort-head th-label${listSort.key===c.key?' on':''}" data-sort-col="${c.key}" title="Sort by ${escape(c.label)}: largest first, then smallest first">${escape(c.label)}${c.sub?` <small>${escape(c.sub)}</small>`:''}${arrow(listSort,c.key)}</button><button type="button" class="col-filter${active.includes(c.key)?' on':''}" data-filter-col="${c.key}" aria-label="Filter ${escape(c.label)}" title="Filter ${escape(c.label)}">${funnel}</button></th>`).join('');
   targets=[];const rowHtml=(r,cls='')=>`<tr class="stage-${rowTint(r)}${cls}">${cols.map(c=>`<td${c.cls?` class="${c.cls}"`:''}>${c.html(r)}</td>`).join('')}</tr>`;
   const tree=groupMode==='type'||groupMode==='marks';let bodyHtml;
   if(tree){
    // Type → Mark → control numbers (or Mark → control numbers): a group row has the counts, its modeller and a comment
    // for all of it; its other cells stay empty. Groups start closed.
    const lead=Math.max(1,cols.findIndex(c=>c.group)<0?cols.length:cols.findIndex(c=>c.group));
    const groupRow=(g,level,kind,counts)=>{const on=openGroups.has(g.key),label=`${kind==='MARK'?'':kind==='TYPE'&&typeHead?'Type ':kind==='GROUP'?'':''}${g.name}`;
     return `<tr class="tree-row tree-${level} stage-${groupTint(g.rows)}"><td colspan="${lead}"><button type="button" class="tree-toggle" data-tree="${escape(g.key)}" aria-expanded="${on}"><span aria-hidden="true">${on?'▾':'▸'}</span> <small>${kind}</small> <b>${escape(g.name)}</b> <span class="muted">— ${counts}</span></button>${kind==='MARK'?auditFlagHtml(g.name,audits[g.name]):auditGroupHtml(g.key,g.rows.map(r=>r.mark),audits)}</td>${cols.slice(lead).map(c=>`<td${c.cls?` class="${c.cls}"`:''}>${c.group?c.group(g.rows,label):''}</td>`).join('')}</tr>`;};
    const markRows=(g,level)=>groupRow(g,level,'MARK',`${g.rows.length} control no.`)+(openGroups.has(g.key)?g.rows.slice(0,300).map(r=>rowHtml(r,' tree-leaf tree-leaf-'+level)).join('')+(g.rows.length>300?`<tr><td colspan="${cols.length}" class="muted">… ${g.rows.length-300} more — filter to see them</td></tr>`:''):'');
    const groups=treeGroups(items,groupMode==='type'?r=>(typeHead?r.type:r.group)||'—':null);
    bodyHtml=groups.map(g=>g.marks?groupRow(g,1,typeHead?'TYPE':'GROUP',`${g.marks.length} mark${g.marks.length===1?'':'s'} · ${g.rows.length} control no.`)+(openGroups.has(g.key)?g.marks.map(m=>markRows(m,2)).join(''):''):markRows(g,1)).join('');
   }else bodyHtml=shown.map(r=>rowHtml(r)).join('');
   table.innerHTML=`<table class="element-list${tree?' tree':''}"><thead><tr>${head}</tr></thead><tbody>${bodyHtml||`<tr><td colspan="${cols.length}" class="empty">No elements match these filters</td></tr>`}</tbody></table>${!tree&&items.length>shown.length?`<div class="register-more"><button type="button" class="tool-button" data-show-more>Show ${Math.min(500,items.length-shown.length)} more of ${items.length-shown.length}</button></div>`:''}`;
   table.scrollTop=scroll;table.scrollLeft=scrollLeft;
   const dups=items.filter(r=>r.pdf?.duplicate).length,all=listRows().length;
   if(kind==='plates'){footer.textContent=[`Showing ${items.length} of ${all} plates${items.length<all?' (filtered)':''} from “${reg.plates.file.name}”`,dups?`${dups} with duplicate PDFs`:'',
    drawings.available?`PDF from ~Production / ${reg.plates.folder||'~Plates'} (read only)${reg.plates.folder?'':' — no plates folder found'}`:'','Comments go to the Plates chat.','Click ⏷ in a heading to filter it; right-click a heading to show or hide columns.'].filter(Boolean).join(' · ');wire();return;}
   footer.textContent=[`Showing ${items.length} of ${all} ${excel?(grouped?'unique marks':'control numbers'):'elements'}${items.length<all?' (filtered)':''}${submittal!=null?` of submittal${submittal.length>1?'s':''} ${subLabel()}`:''}${groupMode==='type'||groupMode==='marks'?` · ${new Set(items.map(r=>r.mark)).size} marks`:''}`,excel&&dups?`${dups} with duplicate PDFs`:'',reg?.removed?`${reg.removed} control numbers dropped since the previous Excel`:'',
    scheduleFit?`${schedule.label} from “${schedule.file.name}”${scheduleFit.noDate?`: ${scheduleFit.noDate} control numbers have no date`:''}${scheduleFit.notInList?`${scheduleFit.noDate?',':':'} ${scheduleFit.notInList} of the schedule's control numbers are not in the Production Excel (another numbering?)`:''}`:'',
    excel?'Stage and the Drawn / Checked / Submitted columns come from Zoho by mark; PDF from the ~Production folders (read only).':'Counts use root elements and their linked Drawing / Check tasks.','Click ⏷ in a heading to filter it; right-click a heading to show or hide columns.'].filter(Boolean).join(' · ');
   wire();
  }
  // Pin: the tab shown now (this project) as a button in the left bar, for this person only; clicked again, unpinned.
  function shownPin(){const t=tab==='elements'&&kind==='plates'?'plates':tab,pin={code,tab:t};if(t.startsWith('sheet:'))pin.name=sheetList.find(s=>'sheet:'+s.id===t)?.name||'';return pin;}
  apart=()=>{const view=shownPin().tab;return {code,view,category:view==='elements'?category:''};};
  function drawPin(){const b=body.querySelector('#registerPin');if(!b||!pins)return;const pin=shownPin(),on=pins.has(pin);
   b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));b.querySelector('span').textContent=on?'Pinned':'Pin';
   b.title=on?`“${pinLabel(pin)}” is pinned to the left bar — click to unpin`:`Pin “${pinLabel(pin)}” to the left bar: one click opens it from anywhere (only for you)`;}
  // Sheet tabs: as many as the team needs. Click opens; double-click renames; right-click offers Rename and Delete.
  async function reloadSheets(){try{sheetList=await api('/api/sheets?code='+q);}catch{}drawSheetTabs();}
  function drawSheetTabs(){const holder=body.querySelector('#sheetTabs');
   holder.innerHTML=sheetList.map(s=>`<button type="button" data-register-tab="sheet:${s.id}" data-sheet-id="${s.id}" title="Sheet ${escape(s.name)} — double-click to rename, right-click for more">${escape(s.name)}</button>`).join('');
   holder.querySelectorAll('[data-sheet-id]').forEach(b=>{const s=sheetList.find(x=>x.id===Number(b.dataset.sheetId));b.classList.toggle('selected',tab===b.dataset.registerTab);
    b.onclick=()=>{tab=b.dataset.registerTab;render();};b.ondblclick=()=>renameSheet(s);
    b.oncontextmenu=e=>{e.preventDefault();closePopup();popup=document.createElement('div');popup.className='colfilter-pop sheet-menu';popup.setAttribute('role','menu');
     popup.innerHTML=`<button type="button" class="tool-button" data-sm="rename" role="menuitem">Rename</button><button type="button" class="tool-button danger" data-sm="delete" role="menuitem">Delete sheet</button>`;dialog.append(popup);place(popup,b);
     popup.querySelector('[data-sm=rename]').onclick=()=>{closePopup();renameSheet(s);};popup.querySelector('[data-sm=delete]').onclick=()=>{closePopup();deleteSheet(s);};};});}
  async function renameSheet(s){const name=prompt('Name of the sheet',s.name);if(name==null||name.trim()===s.name)return;
   try{await api('/api/sheets/rename',{id:s.id,name,version:s.version});}catch(e){alert(e.message);}await reloadSheets();render();}
  async function deleteSheet(s){if(!confirm(`Delete sheet “${s.name}” with everything in it, for everyone in ${code}? This cannot be undone.`))return;
   try{await api('/api/sheets/delete',{id:s.id,version:s.version});}catch(e){alert(e.message);}if(tab==='sheet:'+s.id)tab='elements';await reloadSheets();render();}
  body.querySelector('#sheetAdd').hidden=!canEdit();
  body.querySelector('#sheetAdd').onclick=async()=>{const name=prompt('Name of the new sheet',`Sheet ${sheetList.length+1}`);if(name==null)return;
   try{const s=await api('/api/sheets/create',{code,name});await reloadSheets();tab='sheet:'+s.id;render();}catch(e){alert(e.message);}};
  drawSheetTabs();
  // Beside the element list: every category, so another one opens with one click, without going back to By category.
  function drawCategoryNav(){
   const list=categoryNav(cats.categories,cats.items);catsNav.hidden=tab!=='elements'||list.length<2;if(catsNav.hidden)return;
   const keep=catsNav.scrollTop,all=cats.items.length;
   catsNav.innerHTML=`<button type="button" class="register-cat${category?'':' on'}" data-nav-category=""${category?'':' aria-current="true"'}><span>All categories</span><small>${all}</small></button>`
    +`<button type="button" class="register-cat user-format${category===USER_FORMAT?' on':''}" data-nav-category="${USER_FORMAT}"${category===USER_FORMAT?' aria-current="true"':''} title="All categories with your own view: the columns, their order, filters, grouping and sort you set here are kept for you"><span>User format</span><small>${all}</small></button>`+list.map(c=>`<button type="button" class="register-cat${c.id===category?' on':''}" data-nav-category="${escape(c.id)}"${c.id===category?' aria-current="true"':''} title="${escape(c.name)}"><span>${escape(c.name)}</span><small>${c.drawn==null?c.total:`${c.drawn}/${c.total}`}</small></button>`).join('');
   catsNav.scrollTop=keep;
   catsNav.querySelectorAll('[data-nav-category]').forEach(b=>b.onclick=()=>{setCategory(b.dataset.navCategory);limit=500;table.scrollTop=0;render();});
  }
  // The filter of one column: Contains / Doesn't contain and its values (+ adds to Contains, − to Doesn't contain).
  function closePopup(){popup?.remove();popup=null;}
  async function openMarkCard(mark,anchor){closePopup();const el=document.createElement('div');popup=el;el.className='colfilter-pop mark-card';el.setAttribute('role','dialog');el.setAttribute('aria-label','Path of '+mark);
   el.innerHTML=`<p class="mh-empty">Loading ${escape(mark)}…</p>`;dialog.append(el);place(el,anchor);
   try{const h=await api('/api/element-files/mark-history?code='+q+'&mark='+encodeURIComponent(mark));if(popup!==el)return;drawCard(el,h,anchor);return;}
   catch(e){if(popup!==el)return;el.innerHTML=`<p class="mh-empty">${escape(e.message)}</p>`;}
   el.querySelector('[data-mh-close]')?.addEventListener('click',closePopup);place(el,anchor);}
  // The card: the steps, the audit's remarks with the employee's ticks, the mark's chat messages and its note. What is
  // typed but not sent stays when a tick or the other box redraws it.
  function drawCard(el,h,anchor){const typed=[...el.querySelectorAll('textarea')].map(t=>t.value!==t.defaultValue?t.value:null);
   el.classList.add('wide');el.innerHTML=markCardHtml(h,[auditHtml(h.audit),talkHtml(h.mark,talk.comments?.[h.mark],talk.notes?.[h.mark])]);
   [...el.querySelectorAll('textarea')].forEach((t,i)=>{if(typed[i]!=null)t.value=typed[i];});
   el.querySelector('[data-mh-close]').onclick=closePopup;
   const say=(key,text)=>{el.querySelector(`[data-${key}-error]`).textContent=text;},shown=()=>popup===el&&el.isConnected;
   // After a tick, a message or a note the list behind is drawn again (the new ⚠ and talk); the card is set aside for it,
   // as drawing the list closes what is open over it.
   const changed=()=>{const open=shown();if(open){popup=null;el.remove();}render();if(open){popup=el;dialog.append(el);drawCard(el,h,anchor);}};
   const tick=async(id,done,note='')=>{const item=h.audit.items.find(i=>i.id===Number(id));
    try{h.audit={plates:h.audit.plates,revit:h.audit.revit,...await api('/api/element-files/audit-tick',{code,id:item.id,done,note,version:item.version})};audits[h.mark]={...audits[h.mark],total:h.audit.items.length,open:openCount(h.audit.items),fixed:fixedCount(h.audit.items)};changed();}
    catch(e){if(shown()){drawCard(el,h,anchor);say('audit',e.message);}}};
   el.querySelectorAll('[data-audit-tick]').forEach(b=>b.onchange=()=>{b.disabled=true;tick(b.dataset.auditTick,b.checked);});
   el.querySelectorAll('[data-audit-why]').forEach(b=>b.onclick=()=>{const why=prompt('Why is this not a mistake? The next audit reads it.');if(why?.trim())tick(b.dataset.auditWhy,true,why.trim());});
   // Update in Revit: a task for the person's own Revit (revit-tasks.mjs). While it is open the card asks how it goes every
   // 4 s; once Revit has done it, the mark again every 10 s for 2 minutes, until the saved model clears the plates.
   const revit=async call=>{try{h.audit={...h.audit,revit:await call()};if(h.audit.revit.state==='done')el.revitUntil=Date.now()+120000;}catch(e){if(shown()){drawCard(el,h,anchor);say('audit',e.message);}return;}if(shown())drawCard(el,h,anchor);};
   el.querySelector('[data-revit-plates]')?.addEventListener('click',e=>{e.target.disabled=true;revit(()=>api('/api/revit/plates',{code,mark:h.mark}));});
   el.querySelector('[data-revit-cancel]')?.addEventListener('click',e=>{e.target.disabled=true;revit(()=>api('/api/revit/cancel',{id:Number(e.target.dataset.revitCancel)}));});
   clearTimeout(el.revitTimer);const task=h.audit?.revit;
   if(REVIT_ACTIVE.includes(task?.state))el.revitTimer=setTimeout(()=>shown()&&revit(()=>api('/api/revit/task?id='+task.id)),4000);
   else if(task?.state==='done'&&h.audit.plates?.bad?.length&&Date.now()<(el.revitUntil||0))el.revitTimer=setTimeout(async()=>{if(!shown())return;try{const n=await api('/api/element-files/mark-history?code='+q+'&mark='+encodeURIComponent(h.mark));if(shown()){audits[n.mark]={...audits[n.mark],plates:n.audit.plates?.bad?.length||0};drawCard(el,n,anchor);}}catch{}},10000);
   {const list=el.querySelector('[data-talk-list]');if(list)list.scrollTop=list.scrollHeight;}
   const form=el.querySelector('[data-card-talk]'),area=form.querySelector('textarea'),buttons=[...form.querySelectorAll('button')];
   const talked=async save=>{buttons.forEach(b=>b.disabled=true);try{await save();talk=await api('/api/chat/element-notes?code='+q);changed();}catch(error){buttons.forEach(b=>b.disabled=false);if(shown())say('talk',error.message);}};
   attachMentions(area,{people:mentionPeople(api),channel:()=>true});
   form.onsubmit=e=>{e.preventDefault();if(buttons[0].disabled)return;const body=area.value.trim(),chat=e.submitter?.value==='chat';if(!body){say('talk',chat?'Write a message first':'Write a note first');return;}
    talked(async()=>{await (chat?api('/api/chat/element-comment',{code,element:h.mark,category:categoryOf(h.mark),body}):api('/api/chat/element-note',{code,element:h.mark,note:body}));area.value='';});};
   el.querySelectorAll('[data-note-delete]').forEach(b=>b.onclick=()=>{if(confirm('Delete your note?'))talked(()=>api('/api/chat/element-note-delete',{code,id:Number(b.dataset.noteDelete)}));});
   place(el,anchor);}
  // An anchor that was drawn again is gone from the page: what it opened stays where it is.
  function place(el,anchor){if(!anchor.isConnected&&el.style.left)return;const d=dialog.getBoundingClientRect(),a=anchor.getBoundingClientRect();el.style.left=Math.max(8,Math.min(a.left-d.left,d.width-el.offsetWidth-8))+'px';el.style.top=Math.min(a.bottom-d.top+4,d.height-el.offsetHeight-8)+'px';}
  // + More adds another Contains line: terms in one line are OR, the lines are AND (element-columns.js).
  function openFilter(key,anchor){
   closePopup();const col=byKey[key],rows=filterByColumns(baseRows(),filters,valuesOf,key),had=filters[key]||{};
   const draft={contains:had.contains||'',also:[...(had.also||[])],excludes:had.excludes||''};
   popup=document.createElement('div');popup.className='colfilter-pop';popup.setAttribute('role','dialog');popup.setAttribute('aria-label','Filter '+col.label);
   popup.innerHTML=`<h4>${escape(col.label)}</h4><label>Contains:<input data-f="contains" autocomplete="off"></label><div class="colfilter-also"></div><button type="button" class="linkbutton colfilter-more" data-f-more title="Another line that must hold too (AND)">+ More (and contains)</button><label>Doesn't contain:<input data-f="excludes" autocomplete="off"></label><p class="colfilter-help">Separate terms with spaces. A row shows if it contains any term of each "Contains" line and none of the "Doesn't contain" terms (+ More: another line that must hold too). Click a value to add it to the field you were in, or use + / − on it; dimmed values are filtered out.</p><p class="colfilter-count"></p><div class="colfilter-values"></div><div class="colfilter-buttons"><button type="button" class="tool-button" data-f-clear>Clear</button><button type="button" class="tool-button" data-f-cancel>Cancel</button><button type="button" class="primary small" data-f-ok>OK</button></div>`;
   dialog.append(popup);
   // A field: 'contains', 'excludes' or 'also:<n>' (the n-th + More line).
   let field='contains';const get=f=>f.startsWith('also:')?draft.also[Number(f.slice(5))]??'':draft[f],set=(f,v)=>{if(f.startsWith('also:'))draft.also[Number(f.slice(5))]=v;else draft[f]=v;};
   const inputOf=f=>popup.querySelector(`[data-f="${f}"]`),alsoBox=popup.querySelector('.colfilter-also');
   const wireInput=input=>{const f=input.dataset.f;input.value=get(f);input.onfocus=()=>{field=f;};input.oninput=()=>{set(f,input.value);fill();};input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply();}};};
   function drawAlso(){alsoBox.innerHTML=draft.also.map((_,i)=>`<label class="colfilter-and"><span>and contains:</span><input data-f="also:${i}" autocomplete="off"><button type="button" class="colfilter-x" data-f-drop="${i}" title="Remove this line" aria-label="Remove this line">×</button></label>`).join('');
    alsoBox.querySelectorAll('input').forEach(wireInput);
    alsoBox.querySelectorAll('[data-f-drop]').forEach(b=>b.onclick=()=>{draft.also.splice(Number(b.dataset.fDrop),1);if(field.startsWith('also:'))field='contains';drawAlso();fill();});}
   const list=popup.querySelector('.colfilter-values'),count=popup.querySelector('.colfilter-count');
   function fill(){const values=columnValues(rows,key,valuesOf,draft),matching=values.filter(v=>v.isMatch).length,shownValues=values.slice(0,200);
    count.textContent=`${matching} of ${values.length} value(s) match${values.length>200?', showing first 200':''}`;
    list.innerHTML=shownValues.map((v,i)=>`<div class="colfilter-value${v.isMatch?'':' dim'}"><button type="button" class="colfilter-pick" data-i="${i}" title="Add to the field you were in">${escape(v.blank?'(Blanks)':v.value)}</button><small>${v.count}</small><button type="button" class="colfilter-plus" data-i="${i}" title="Add to the Contains line you were in" aria-label="Add ${escape(v.value)} to Contains">+</button><button type="button" class="colfilter-minus" data-i="${i}" title="Add to Doesn't contain" aria-label="Add ${escape(v.value)} to Doesn't contain">−</button></div>`).join('')||'<p class="muted">No values</p>';
    const add=(f,i)=>{set(f,addTerm(get(f),shownValues[Number(i)].value));inputOf(f).value=get(f);fill();};
    list.querySelectorAll('.colfilter-pick').forEach(b=>b.onclick=()=>add(field,b.dataset.i));list.querySelectorAll('.colfilter-plus').forEach(b=>b.onclick=()=>add(field==='excludes'?'contains':field,b.dataset.i));list.querySelectorAll('.colfilter-minus').forEach(b=>b.onclick=()=>add('excludes',b.dataset.i));}
   wireInput(inputOf('contains'));wireInput(inputOf('excludes'));drawAlso();
   popup.querySelector('[data-f-more]').onclick=()=>{draft.also.push('');drawAlso();field='also:'+(draft.also.length-1);inputOf(field).focus();};
   const apply=()=>{const also=draft.also.filter(t=>String(t).trim()),rule={contains:draft.contains,excludes:draft.excludes,...(also.length?{also}:{})};if(activeRule(rule))filters[key]=rule;else delete filters[key];limit=500;render();};
   popup.querySelector('[data-f-ok]').onclick=apply;popup.querySelector('[data-f-cancel]').onclick=closePopup;popup.querySelector('[data-f-clear]').onclick=()=>{delete filters[key];render();};
   popup.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePopup();}};
   fill();place(popup,anchor);inputOf('contains').focus();
  }
  // Show or hide columns (the Mark column always stays).
  function openColumns(anchor){
   closePopup();popup=document.createElement('div');popup.className='colfilter-pop columns-pop';popup.setAttribute('role','dialog');popup.setAttribute('aria-label','Show or hide columns');
   popup.innerHTML=`<h4>Show / hide columns</h4>${columns.filter(c=>!c.fixed).map(c=>`<label class="columns-item"><input type="checkbox" data-show-col="${c.key}" ${hidden.has(c.key)?'':'checked'}> ${escape(c.label)}${c.sub?` <small>${escape(c.sub)}</small>`:''}</label>`).join('')}<div class="colfilter-buttons"><button type="button" class="tool-button" data-cols-default>Default</button><button type="button" class="primary small" data-cols-close>Close</button></div>`;
   dialog.append(popup);
   popup.querySelectorAll('[data-show-col]').forEach(box=>box.onchange=()=>{box.checked?hidden.delete(box.dataset.showCol):hidden.add(box.dataset.showCol);saveHidden();const keep=popup;popup=null;render();popup=keep;dialog.append(keep);});
   popup.querySelector('[data-cols-default]').onclick=()=>{hidden=new Set(defaults);saveHidden();setOrder(null);saveView();render();};popup.querySelector('[data-cols-close]').onclick=closePopup;
   popup.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePopup();}};
   place(popup,anchor);
  }
  // ── Moving PDFs (Admin): pick the PDFs, the folder, see what would happen, then move; recent moves can be moved back ──
  let shownItems=[];
  async function reloadRegister(fresh=false){try{const r=await api('/api/element-files/register?code='+q+(fresh?'&fresh=1':''));reg=r;Object.assign(flags,r.flags||{});Object.assign(drawings,r.drawings||{});for(const x of [...reg.rows,...plateRows()])if(x.pdf)x.pdf.mark=x.mark;
   if(hasPlates){Object.assign(plateCats,excelCategories(plateRows(),data.items,data.available));if(folderStages)plateCats.items=withFolderStages(plateCats.items,plateRows());setColumns();}showPlateStatus();}catch{}render();}
  // The ⚠ of the audits is asked again every minute while the Mark list is open: a model saved with other plates shows by itself.
  {let asked=Date.now(),asking=false;const ready=()=>turn===sequence&&isOpen()&&!document.hidden&&body.offsetParent&&tab==='elements'&&kind!=='plates'&&!popup?.isConnected&&!(/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')&&body.contains(document.activeElement));
   const timer=setInterval(async()=>{if(turn!==sequence||inline&&!host.isConnected){clearInterval(timer);return;}if(asking||Date.now()-asked<60000||!ready())return;asking=true;asked=Date.now();
    try{const next=await api('/api/element-files/audits?code='+q);if(JSON.stringify(next)!==JSON.stringify(audits)){if(ready()){audits=next;render();}else asked=0;}}catch{}finally{asking=false;}},2000);}
  // A newer Revit CSV shows by itself: the open Plates list asks every minute. Not while something is typed or a small window is open.
  if(hasPlates){const csvOf=s=>s?[s.file,s.at,s.newer,s.error].join('|'):'',busy=()=>popup?.isConnected||/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')&&body.contains(document.activeElement);let asking=false,asked=Date.now(),shown=false; // looked at every 2 s, asked once a minute and when the Plates tab is opened
   const timer=setInterval(async()=>{if(turn!==sequence||inline&&!host.isConnected){clearInterval(timer);return;}
    const on=tab==='elements'&&kind==='plates';if(on&&!shown)asked=0;shown=on;
    const ready=()=>turn===sequence&&isOpen()&&!document.hidden&&body.offsetParent&&tab==='elements'&&kind==='plates'&&!busy();if(asking||Date.now()-asked<60000||!ready())return;asking=true;asked=Date.now();
    try{const {status}=await api('/api/element-files/plate-status?code='+q);if(csvOf(status)!==csvOf(reg.plates.status)){if(ready())await reloadRegister();else asked=0;}}catch{}finally{asking=false;}},2000);}
  refreshPdfs=async()=>{sourceToggle?.classList.add('busy');try{audits=await api('/api/element-files/audits?code='+q).catch(()=>audits);await reloadRegister(true);planView?.reload();}finally{sourceToggle?.classList.remove('busy');}};
  // The status switch of each PDF (Drawn | Ready | In USA | Job use): choosing another status moves the PDF to that
  // folder of its element folder. A PDF of the same name already there is shown under the row with both files' time and
  // size, a compare (overlay) button and Replace; the old one then goes to the Void folder. Moves can be moved back.
  const switchLabels={drawn:'Drawn',ready:'Ready',inusa:'In USA',jobuse:'Job use'};
  const kb=n=>n==null?'':n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
  function openMove(rows,message=''){
   const files=[],seen=new Set();for(const r of rows)for(const l of r.pdf?.locations||[])if(!seen.has(l.path)&&!isRedmarkPath(l.path)){seen.add(l.path);files.push({mark:r.mark,...l});}
   if(!files.length){alert('These marks have no drawing PDFs to move (redmarks are not moved here).');return;}
   const marks=[...new Set(files.map(f=>f.mark))],chosen=files.map(()=>null),replace=files.map(()=>false);let plan=new Map(),turn=0;
   const sw=(i,current,pick)=>`<div class="stage-switch" role="radiogroup" aria-label="Status of ${escape(i<0?'all PDFs':files[i].path)}">${Object.entries(switchLabels).map(([k,v])=>`<button type="button" role="radio" data-stage="${k}" data-row="${i}" class="stage-option${k===current?' current':''}${k===pick?' selected':''}" aria-checked="${k===(pick||current)}" title="${k===current?'Where it is now':'Move it to '+v}">${v}</button>`).join('')}</div>`;
   closePopup();popup=document.createElement('div');popup.className='colfilter-pop move-pop';popup.setAttribute('role','dialog');popup.setAttribute('aria-label','Move PDFs');
   popup.innerHTML=`<h4>Move PDFs · ${files.length} file${files.length===1?'':'s'} of ${marks.length} mark(s)</h4>
    <p class="colfilter-help">Move the switch of a PDF to its new status: it moves to that folder of its own element folder (Drawn, Drawn/Ready, In USA, JU…). If a PDF of that name is already there, both are shown under the row — compare them and tick <b>Replace</b> if the new one should take its place (the old one is kept in the Void folder). Every move is logged and can be moved back.</p>
    ${message?`<p class="colfilter-count">${escape(message)}</p>`:''}
    ${files.length>1?`<div class="move-row move-all"><div class="move-name"><b>All PDFs</b></div>${sw(-1,null,null)}</div>`:''}
    <div class="move-files">${files.map((f,i)=>`<div class="move-row" data-row="${i}"><div class="move-name"><b>${escape(f.mark)}</b> ${escape(f.path)}${f.modified?` <span class="muted">· ${escape(formatDate(f.modified))}</span>`:''}</div>${sw(i,switchLabels[f.status]?f.status:null,null)}<div class="move-note" data-note="${i}"></div></div>`).join('')}</div>
    <div class="move-preview"></div>
    <div class="colfilter-buttons"><button type="button" class="tool-button" data-move-history>Recent moves</button><button type="button" class="tool-button" data-move-cancel>Close</button><button type="button" class="primary small" data-move-go disabled>Move</button></div>`;
   dialog.append(popup);popup.classList.add('centered');
   const preview=popup.querySelector('.move-preview'),go=popup.querySelector('[data-move-go]');
   const items=()=>files.map((f,i)=>chosen[i]?{path:f.path,target:'stage:'+chosen[i],replace:replace[i]}:null).filter(Boolean);
   const ready=()=>[...plan.values()].filter(m=>m.status==='ok'||m.status==='replace');
   const folderOf=p=>String(p||'').split('/').slice(0,-1).join('/');
   function paint(){
    files.forEach((f,i)=>{const row=popup.querySelector(`.move-row[data-row="${i}"]`);row.querySelectorAll('[data-stage]').forEach(b=>{const on=b.dataset.stage===chosen[i];b.classList.toggle('selected',on);b.setAttribute('aria-checked',String(on||(!chosen[i]&&b.classList.contains('current'))));});
     const note=row.querySelector('[data-note]'),m=chosen[i]?plan.get(f.path):null;row.classList.toggle('changed',!!m&&(m.status==='ok'||m.status==='replace'));
     if(!m){note.innerHTML='';return;}
     if(m.status==='ok')note.innerHTML=`<span class="move-ok">→ ${escape(m.to)}</span>`;
     else if(m.status==='exists'||m.status==='replace'){const a=m.fromInfo||{},b=m.toInfo||{},newer=String(a.modified||'')>String(b.modified||''),older=String(a.modified||'')<String(b.modified||'');
      note.innerHTML=`<div class="move-dup"><div class="move-dup-head">A PDF of this name is already in <b>${escape(folderOf(m.to))}</b>:</div>
       <div class="${newer?'freshest':''}">This one · ${escape(m.from)} · ${escape(a.modified?formatDate(a.modified):'')} · ${kb(a.size)}</div>
       <div class="${older?'freshest':''}">Already there · ${escape(m.to)} · ${escape(b.modified?formatDate(b.modified):'')} · ${kb(b.size)}</div>
       <div class="move-dup-actions">${openOverlay?`<button type="button" class="tool-button" data-compare="${i}">⧉ Compare</button>`:''}<label><input type="checkbox" data-replace="${i}" ${replace[i]?'checked':''}> Replace it (the old one goes to Void)</label></div></div>`;}
     else note.innerHTML=`<span class="muted">${escape({same:'Already there.',['missing-folder']:`${f.path.split('/')[0]} has no ${switchLabels[chosen[i]]} folder — it stays.`,gone:'No longer there.',invalid:'Not a PDF of this project.'}[m.status]||m.status)}</span>`;
    });
    popup.querySelectorAll('[data-replace]').forEach(b=>b.onchange=()=>{replace[Number(b.dataset.replace)]=b.checked;check();});
    popup.querySelectorAll('[data-compare]').forEach(b=>b.onclick=()=>{const f=files[Number(b.dataset.compare)],m=plan.get(f.path);
     openOverlay({mark:f.mark,code,category:categoryOf(f.mark),files:[{...f,href:pdfHref(f)},{path:m.to,name:m.to.split('/').pop(),dir:folderOf(m.to),modified:m.toInfo?.modified,href:pdfHref({path:m.to})}]});});
    const n=ready().length;go.disabled=!n;go.textContent=n?`Move ${n} PDF${n===1?'':'s'}`:'Move';
   }
   async function check(){const my=++turn,list=items();if(!list.length){plan=new Map();paint();return;}
    try{const r=await api('/api/element-files/move-preview',{code,items:list});if(my!==turn)return;plan=new Map(r.moves.map(m=>[m.from,m]));preview.innerHTML='';}
    catch(e){if(my!==turn)return;plan=new Map();preview.innerHTML=`<p class="talk-error">${escape(e.message)}</p>`;}
    paint();}
   popup.querySelectorAll('[data-stage]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.row),k=b.dataset.stage;
    const set=j=>{const now=switchLabels[files[j].status]?files[j].status:null;chosen[j]=k===now||chosen[j]===k&&i>=0?null:k;};
    if(i<0){files.forEach((_,j)=>set(j));popup.querySelectorAll('.move-all [data-stage]').forEach(x=>x.classList.toggle('selected',x===b));}else set(i);check();});
   const reopen=async msg=>{popup?.remove();popup=null;await reloadRegister();openMove(shownItems.filter(r=>marks.includes(r.mark)).length?shownItems.filter(r=>marks.includes(r.mark)):rows,msg);};
   go.onclick=async()=>{const list=ready(),rep=list.filter(m=>m.status==='replace').length;if(!list.length)return;
    if(!confirm(`Move ${list.length} PDF${list.length===1?'':'s'} on the projects share?${rep?`\n${rep} PDF${rep===1?'':'s'} of the same name will be replaced; the old one${rep===1?' goes':'s go'} to the Void folder.`:''}`))return;go.disabled=true;
    try{const r=await api('/api/element-files/move',{code,items:items().filter(x=>list.some(m=>m.from===x.path))});const bad=r.moves.filter(m=>m.status!=='moved'&&m.status!=='replaced');
     await reopen(`Moved ${r.moved} of ${list.length}.${r.batch?' Recent moves → Move back returns them.':''}${bad.length?` Not moved: ${bad.map(m=>m.from).join(', ')}.`:''}`);}
    catch(e){preview.innerHTML=`<p class="talk-error">${escape(e.message)}</p>`;go.disabled=false;}};
   popup.querySelector('[data-move-history]').onclick=async()=>{try{const r=await api('/api/element-files/moves?code='+q);
    preview.innerHTML=r.batches.length?r.batches.map(b=>`<div class="move-batch"><b>${escape(b.by)}</b> · ${escape(formatDate(b.at))} · ${b.files.map(f=>`${escape(f.from.split('/').pop())} → ${escape(folderOf(f.to))}`).join(', ')}${b.undoneAt?` · <span class="muted">moved back by ${escape(b.undoneBy)}</span>`:` <button type="button" class="tool-button" data-move-undo="${escape(b.batch)}">Move back</button>`}</div>`).join(''):'<p class="muted">No PDFs were moved in this project yet.</p>';
    preview.querySelectorAll('[data-move-undo]').forEach(b=>b.onclick=async()=>{if(!confirm('Move these PDFs back to where they were?'))return;b.disabled=true;
     try{const u=await api('/api/element-files/move-undo',{code,batch:b.dataset.moveUndo});await reopen(`Moved back ${u.moved} of ${u.moves.length}.`);}
     catch(e){alert(e.message);b.disabled=false;}});}
    catch(e){preview.innerHTML=`<p class="talk-error">${escape(e.message)}</p>`;}};
   popup.querySelector('[data-move-cancel]').onclick=closePopup;popup.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePopup();}};
  }
  // Choose the modeller of a row or a group: the people of CEG One, or nobody. The new modeller gets a direct message.
  function openAssign(t,anchor){
   closePopup();popup=document.createElement('div');popup.className='colfilter-pop assign-pop';popup.setAttribute('role','dialog');popup.setAttribute('aria-label','Choose the modeller');
   const now=modellersOf(t.items.map(i=>i.key),assignments);
   popup.innerHTML=`<h4>Modeller · ${escape(t.label)}</h4><p class="colfilter-help">${t.items.length} control number(s) of ${t.marks.length} mark(s). The person gets a message, and the marks are in their Task list › Tickets until drawn.</p><p class="colfilter-help">${chatMembers?'People of the project chat '+escape(code)+' (add someone in Chat › members to see them here).':'The project chat has no members yet, so everyone is listed. Add the team in Chat › members.'}</p><p class="talk-error" role="alert"></p><input type="search" data-assign-find placeholder="Find a person" aria-label="Find a person"><div class="assign-list">${people.map(p=>`<button type="button" class="assign-person${now.names.length===1&&!now.none&&now.names[0]===p.name?' on':''}" data-assign-to="${escape(p.id)}">${escape(p.name)}${p.me?' <small>(me)</small>':''}</button>`).join('')}</div><div class="colfilter-buttons"><button type="button" class="tool-button" data-assign-to="">Nobody</button><button type="button" class="tool-button" data-assign-close>Close</button></div>`;
   dialog.append(popup);
   popup.querySelector('[data-assign-find]').oninput=e=>{const k=e.target.value.toLowerCase().trim();popup.querySelectorAll('.assign-person').forEach(b=>{b.hidden=!!k&&!b.textContent.toLowerCase().includes(k);});};
   popup.querySelectorAll('[data-assign-to]').forEach(b=>b.onclick=async()=>{b.disabled=true;
    try{const r=await api('/api/element-files/assign',{code,items:t.items,to:b.dataset.assignTo,label:t.label});assignments=r.assignments||assignments;closePopup();render();}
    catch(e){popup.querySelector('.talk-error').textContent=e.message;b.disabled=false;if(e.status===409||/reload/i.test(e.message)){try{assignments=(await api('/api/element-files/register?code='+q)).assignments||assignments;}catch{}}}});
   popup.querySelector('[data-assign-close]').onclick=closePopup;popup.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePopup();}};
   place(popup,anchor);popup.querySelector('[data-assign-find]').focus();
  }
  // Production tab, beside the counts: the category's status, the same as in Project overview (dashed = set from the
  // drawings; only those who may edit the overview change it), and the team's notes on the category as messages, each
  // with its author and time (kept like the notes of a mark, under category:<name>; anyone may write, only the author
  // deletes). The status counts the whole project, not only the submittal chosen above.
  function categoryStatusNow(){const all=excel?excelCategories(reg.rows,data.items,data.available):{categories:data.categories||[],items:data.items||[]};
   return categoryStatusMap(all,excel?reg.rows:[],folderStages,projectStatus?.categories||[]);}
  let statusNow=null;
  function categorySideHtml(name){statusNow??=categoryStatusNow();const s=statusNow.get(name)||{status:'not_started',auto:false,version:0,note:''},n=escape(name);
   const autoTitle=s.auto?` title="Set automatically from ${folderStages?'the PDF folders':'Zoho'}, as in Project overview. A Hold you choose always stays."`:'';
   const status=projectStatus&&canEdit()?`<select class="pv-cat-status cat-${s.status}${s.auto?' is-auto':''}" data-cat-status="${n}"${autoTitle} aria-label="Status of ${n}${s.auto?' (automatic)':''}">${categoryStatuses.map(([k,l])=>`<option value="${k}"${k===s.status?' selected':''}>${l}</option>`).join('')}</select>`
    :`<span class="pv-cat-chip cat-${s.status}${s.auto?' is-auto':''}"${autoTitle}>${categoryStatusLabel(s.status)}</span>`;
   const list=talk.notes?.[categoryNoteKey(name)]?.list||[];
   const msgs=list.map(m=>`<div class="cat-msg"><small>${escape(m.byName||m.by)} · ${escape(formatDate(m.at))}${m.mine?` <button type="button" class="cat-msg-del" data-cat-note-delete="${m.id}" title="Delete my note" aria-label="Delete my note">×</button>`:''}</small><span>${escape(m.text)}</span></div>`).join('');
   return `<td class="cat-side">${status}</td><td class="cat-side cat-notes">${msgs?`<div class="cat-msgs">${msgs}</div>`:''}<textarea class="note-area" data-cat-note="${n}" rows="1" maxlength="2000" aria-label="New note on ${n}" placeholder="Add a note…"></textarea><p class="talk-error" role="alert"></p></td>`;}
  function bindCategorySide(){
   statusNow=null;
   table.querySelectorAll('.cat-msgs').forEach(box=>box.scrollTop=box.scrollHeight);
   table.querySelectorAll('[data-cat-status]').forEach(sel=>sel.onchange=async()=>{const name=sel.dataset.catStatus,s=categoryStatusNow().get(name);sel.disabled=true;
    try{const r=await api('/api/project-status/category',{code,category:name,status:sel.value,note:s?.note||'',version:s?.version||0});
     const list=projectStatus.categories||(projectStatus.categories=[]),i=list.findIndex(c=>c.category===r.category);if(i>=0)list[i]=r;else list.push(r);}
    catch(e){alert(e.message);try{projectStatus=await api('/api/project-status?code='+q);}catch{}}
    render();});
   const saveCatNote=async area=>{const text=area.value.trim(),error=area.parentElement.querySelector('.talk-error');if(!text||area.disabled)return;error.textContent='';area.disabled=true;
    try{await api('/api/chat/element-note',{code,element:categoryNoteKey(area.dataset.catNote),note:text});area.value='';}
    catch(e){error.textContent=e.message+' — your text is kept here; press Enter to try again.';area.disabled=false;return;}
    try{talk=await api('/api/chat/element-notes?code='+q);}catch{}render();};
   table.querySelectorAll('[data-cat-note]').forEach(area=>{
    area.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();saveCatNote(area);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();area.value='';area.blur();}};
    area.onblur=()=>saveCatNote(area);});
   table.querySelectorAll('[data-cat-note-delete]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete your note?'))return;b.disabled=true;
    try{await api('/api/chat/element-note-delete',{code,id:Number(b.dataset.catNoteDelete)});talk=await api('/api/chat/element-notes?code='+q);}catch(e){alert(e.message);}render();});
  }
  function categoryOf(m){if(kind==='plates')return 'Plates';return data.items.find(item=>markOf(item)===m)?.category||reg?.rows.find(r=>r.mark===m)?.category||'';}
  function editor(td,{placeholder,label,save,mentions=false}){
   td.innerHTML=`<form class="talk-form"><textarea rows="2" maxlength="2000" aria-label="${escape(label)}" placeholder="${escape(placeholder)}"></textarea><span><button type="submit" class="primary small">${escape(label)}</button><button type="button" class="linkbutton" data-talk-cancel>Cancel</button></span><p class="talk-error" role="alert"></p></form>`;
   const form=td.querySelector('form'),area=form.querySelector('textarea');area.focus();if(mentions)attachMentions(area,{people:mentionPeople(api),channel:()=>true});
   area.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();render();}};
   form.querySelector('[data-talk-cancel]').onclick=()=>render();
   form.onsubmit=async e=>{e.preventDefault();try{await save(area.value);talk=await api('/api/chat/element-notes?code='+q);render();}catch(error){form.querySelector('.talk-error').textContent=error.message;}};}
  const same=(attr,m)=>[...table.querySelectorAll(`[${attr}]`)].filter(el=>el.getAttribute(attr)===m);
  async function saveNote(area){const m=area.dataset.note,text=area.value.trim(),error=area.parentElement.querySelector('.talk-error');
   if(!text||area.disabled)return;error.textContent='';area.disabled=true;
   try{await api('/api/chat/element-note',{code,element:m,note:text});area.value='';}catch(e){error.textContent=e.message+' — your text is kept here; press Enter to try again.';area.disabled=false;return;}
   area.disabled=false;try{talk=await api('/api/chat/element-notes?code='+q);}catch{}
   const now=talk.notes[m];for(const el of same('data-note-last',m)){el.textContent=now?.note||'';el.title=noteMeta(now);el.hidden=!now;}}
  // On hold needs a reason (as for a package in Project overview): it is kept as a note on each mark.
  function openHold(t,anchor){closePopup();const el=popup=document.createElement('div');el.className='colfilter-pop hold-pop';el.setAttribute('role','dialog');el.setAttribute('aria-label','Why is it on hold');
   const keys=t.keys.filter(k=>!flags[k]?.hold?.on);
   el.innerHTML=`<h4>Why is it on hold?</h4><p class="colfilter-help">${escape(t.label)} · ${keys.length} control no.</p><form class="talk-form"><textarea rows="3" maxlength="2000" required aria-label="Reason" placeholder="For example: waiting for RFI 21"></textarea><span><button class="primary small">Put on hold</button> <button type="button" class="linkbutton" data-hold-cancel>Cancel</button></span><p class="talk-error" role="alert"></p></form>`;
   dialog.append(el);place(el,anchor);const form=el.querySelector('form'),area=el.querySelector('textarea');area.focus();attachMentions(area,{people:mentionPeople(api),channel:()=>true});
   el.querySelector('[data-hold-cancel]').onclick=closePopup;el.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePopup();}};
   area.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};
   form.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('.primary'),note=area.value.trim();if(b.disabled)return;if(!note){form.querySelector('.talk-error').textContent='Write why it is on hold';return;}b.disabled=true;
    try{await setHold(t,true,note);if(popup===el)closePopup();render();}catch(error){b.disabled=false;form.querySelector('.talk-error').textContent=error.message;if(error.status===409)await reloadRegister();}};}
  async function setHold(t,on,note=''){const r=await api('/api/element-files/hold',{code,on,note,label:t.label,items:t.keys.map(k=>({element:k,mark:t.marks[k],version:flags[k]?.hold?.version||0}))});
   for(const x of r.items)(flags[x.element]??={}).hold=x;try{talk=await api('/api/chat/element-notes?code='+q);}catch{}}
  function wire(){
   table.querySelector('[data-show-more]')?.addEventListener('click',()=>{limit+=500;render();});
   table.querySelectorAll('[data-tree]').forEach(b=>b.onclick=()=>{const k=b.dataset.tree;openGroups.has(k)?openGroups.delete(k):openGroups.add(k);render();});
   table.querySelectorAll('[data-assign]').forEach(b=>b.onclick=e=>{e.stopPropagation();openAssign(targets[Number(b.dataset.assign)],b);});
   table.querySelectorAll('[data-group-comment]').forEach(b=>b.onclick=()=>{const t=targets[Number(b.dataset.groupComment)];
    editor(b.closest('td'),{placeholder:`Comment on ${t.label} (${t.marks.length} marks) — it is posted to the chat once (Enter). Task@name makes a task.`,label:'Send to chat',mentions:true,
     save:text=>api('/api/chat/element-comment',{code,elements:t.marks,label:t.label,category:categoryOf(t.marks[0]),body:text})});});
   table.querySelectorAll('[data-filter-col]').forEach(b=>b.onclick=e=>{e.stopPropagation();const open=popup?.isConnected&&popup.dataset.col===b.dataset.filterCol;closePopup();if(!open){openFilter(b.dataset.filterCol,b);popup.dataset.col=b.dataset.filterCol;}});
   // A mark: its card with the path from Drawn to Job use and Revision (GET /api/element-files/mark-history).
   table.querySelectorAll('[data-mark-card]').forEach(b=>b.onclick=e=>{e.stopPropagation();openMarkCard(b.dataset.markCard,b);});
   table.querySelectorAll('[data-move-mark]').forEach(b=>b.onclick=()=>openMove(shownItems.filter(r=>r.mark===b.dataset.moveMark).slice(0,1)));
   const viewer=(mark,markup)=>{const r=shownItems.find(x=>x.mark===mark);if(r?.pdf&&openOverlay)openOverlay({mark:r.mark,code,category:categoryOf(r.mark),markup,files:r.pdf.locations.map(l=>({...l,href:pdfHref(l)}))});};
   table.querySelectorAll('[data-overlay-mark]').forEach(b=>b.onclick=()=>viewer(b.dataset.overlayMark,false));
   table.querySelectorAll('[data-markup-mark]').forEach(b=>b.onclick=()=>viewer(b.dataset.markupMark,true));
   table.querySelectorAll('[data-sort-col]').forEach(b=>b.onclick=()=>{listSort=nextSort(listSort,b.dataset.sortCol);render();});
   // Drag a heading left or right: a line shows where the column goes.
   {let from=null;const ths=[...table.querySelectorAll('thead th[draggable]')],clear=()=>ths.forEach(t=>t.classList.remove('drop-left','drop-right','dragging'));
    const after=(th,e)=>{const r=th.getBoundingClientRect();return e.clientX>r.left+r.width/2;};
    ths.forEach(th=>{th.ondragstart=e=>{from=th.dataset.col;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',from);th.classList.add('dragging');};
     th.ondragend=()=>{from=null;clear();};
     th.ondragover=e=>{if(!from||th.dataset.col===from)return;e.preventDefault();ths.forEach(t=>t.classList.remove('drop-left','drop-right'));th.classList.add(after(th,e)?'drop-right':'drop-left');};
     th.ondrop=e=>{if(!from||th.dataset.col===from)return;e.preventDefault();const f=from;from=null;clear();moveColumn(f,th.dataset.col,after(th,e));};});}
   table.querySelectorAll('thead th').forEach(th=>th.oncontextmenu=e=>{e.preventDefault();openColumns(th);});
   table.querySelectorAll('[data-talk-comment]').forEach(b=>b.onclick=()=>{const m=b.dataset.talkComment;editor(b.closest('td'),{placeholder:'Comment on '+m+' — it is posted to the chat (Enter)',label:'Send to chat',mentions:true,save:text=>api('/api/chat/element-comment',{code,element:m,category:categoryOf(m),body:text})});});
   table.querySelectorAll('[data-talk-open]').forEach(b=>b.onclick=()=>{const list=talk.comments[b.dataset.talkOpen]||[],c=list[list.length-1];if(c&&onOpenChat){minimize();onOpenChat({type:'channel',id:c.channelId});}});
   table.querySelectorAll('[data-note]').forEach(area=>{
    area.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();saveNote(area);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();area.value='';area.blur();}};
    area.onblur=()=>saveNote(area);});
   table.querySelectorAll('[data-hold]').forEach(b=>b.onclick=async()=>{const t=targets[Number(b.dataset.hold)];if(!t?.hold)return;
    if(!t.keys.every(k=>flags[k]?.hold?.on))return openHold(t,b);
    b.disabled=true;try{await setHold(t,false);}
    catch(e){alert(e.message);if(e.status===409)await reloadRegister();}
    render();});
   // OVV checked: only the control number(s) of this row are ticked or cleared, never the other rows of the mark.
   table.querySelectorAll('[data-tick]').forEach(box=>box.onchange=async()=>{const t=targets[Number(box.dataset.tick)];if(!t?.ovv)return;const on=box.checked;box.disabled=true;
    try{const r=await api('/api/element-files/flags',{code,flag:'ovv',on,label:t.label,items:t.keys.map(k=>({element:k,version:flags[k]?.ovv?.version||0}))});
     for(const x of r.items)(flags[x.element]??={}).ovv=x;}
    catch(e){box.checked=!on;alert(e.message);if(e.status===409||/reload/i.test(e.message)){try{Object.assign(flags,(await api('/api/element-files/register?code='+q)).flags);}catch{}}}
    render();});
  }
  body.querySelectorAll('[data-register-tab]').forEach(button=>button.onclick=()=>{const t=button.dataset.registerTab;
   if(t==='plates'){setKind('plates');tab='elements';}else{if(t==='elements'||t==='categories'||t==='plan')setKind('production');tab=t;}render();});
  // The Plan tab shows when the project folder has DXF plans (and the Production Excel names the control numbers).
  if(excel)api('/api/element-files/plans?code='+q).then(r=>{const b=body.querySelector('[data-register-tab="plan"]');if(b&&r.plans?.length)b.hidden=false;}).catch(()=>{});
  body.querySelector('#elementSearch').oninput=event=>{query=event.target.value;limit=500;render();};categorySelect.onchange=()=>{setCategory(categorySelect.value);limit=500;render();};metricSelect.onchange=()=>{selectedMetric=metricSelect.value;render();};
  body.querySelector('#elementGroup').onchange=e=>{groupMode=e.target.value;grouped=groupMode==='mark';limit=500;render();};
  if(search)body.querySelector('#elementSearch').value=search;
  geometryButton.onclick=()=>{const on=geometryCols.every(k=>!hidden.has(k));for(const k of geometryCols)on?hidden.add(k):hidden.delete(k);saveHidden();render();};
  const moveButton=body.querySelector('#elementMove');moveButton.hidden=!mover;moveButton.onclick=()=>openMove(shownItems);
  body.querySelector('#elementColumns').onclick=e=>{const open=popup?.isConnected&&popup.classList.contains('columns-pop');closePopup();if(!open)openColumns(e.currentTarget);};
  clearButton.onclick=()=>{filters={};limit=500;render();};
  body.querySelector('#registerPin').onclick=async()=>{try{await pins.toggle(shownPin());}catch(e){alert(e.message);}drawPin();};
  render();
 };
}
