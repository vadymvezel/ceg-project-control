// A sheet of a project in the element window: an Excel-like grid. Click or drag to select, type or F2 / Enter to edit,
// Delete clears, Ctrl+C / Ctrl+V copy and paste blocks to and from Excel (tab-separated text), one value pasted into
// several selected cells goes into all of them, Ctrl+D / Ctrl+R and the fill handle (the square at the corner of the
// selection) fill down or right, Ctrl+V of a screenshot puts the picture into the cell. Fill, bold and alignment from
// the toolbar. Every change is saved at once (one paste or fill = one change) and other people's changes come in every
// 15 seconds. Geometry is set through el.style (the Content Security Policy forbids style="…" in markup).
export const fills=['amber','green','blue','red','violet','gray'];
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const colName=c=>{let s='',n=c+1;while(n){s=String.fromCharCode(65+(n-1)%26)+s;n=Math.floor((n-1)/26);}return s;};

// Tab-separated text as Excel copies it: rows by line, cells by tab, a cell with a tab, a line break or quotes is in
// "…" with "" for a quote. A last empty line is dropped.
export function parseTsv(text){
 const t=String(text??'').replace(/\r\n?/g,'\n'),rows=[];let row=[],cell='',i=0,quoted=false,start=true;
 while(i<t.length){const ch=t[i];
  if(quoted){if(ch==='"'){if(t[i+1]==='"'){cell+='"';i+=2;continue;}quoted=false;i++;continue;}cell+=ch;i++;continue;}
  if(start&&ch==='"'){quoted=true;start=false;i++;continue;}
  if(ch==='\t'){row.push(cell);cell='';start=true;i++;continue;}
  if(ch==='\n'){row.push(cell);rows.push(row);row=[];cell='';start=true;i++;continue;}
  cell+=ch;start=false;i++;}
 if(cell!==''||row.length)row.push(cell),rows.push(row);
 return rows;
}
export const toTsv=rows=>rows.map(r=>r.map(v=>{const s=String(v??'');return /[\t\n"]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}).join('\t')).join('\r\n');
// Filling a target range from a source block by repeating it (down or right), as Excel copies when it sees no series.
// Returns [{r, c, from:{r, c}}] for the target cells outside the source.
export function fillPlan(src,dst){
 const out=[],h=src.r2-src.r1+1,w=src.c2-src.c1+1;
 for(let r=dst.r1;r<=dst.r2;r++)for(let c=dst.c1;c<=dst.c2;c++){if(r>=src.r1&&r<=src.r2&&c>=src.c1&&c<=src.c2)continue;
  out.push({r,c,from:{r:src.r1+(((r-src.r1)%h)+h)%h,c:src.c1+(((c-src.c1)%w)+w)%w}});}
 return out;
}

// Filters above the columns: a row shows when each filled filter finds one of its words (space-separated) in the
// cell of its column, ignoring case; -word: the cell must not contain it; =word: the whole cell is it (=Drawn is not
// "Not drawn"). Row 1 holds the headings and always shows.
export const filterWords=text=>String(text??'').toLowerCase().split(/\s+/).filter(Boolean);
export function rowMatches(valueOf,filters){
 for(const [c,text] of Object.entries(filters||{})){const words=filterWords(text);if(!words.length)continue;
  const v=String(valueOf(Number(c))??'').trim().toLowerCase(),hit=w=>w[0]==='='?v===w.slice(1):v.includes(w);
  const not=words.filter(w=>w[0]==='-'&&w.length>1).map(w=>w.slice(1)),yes=words.filter(w=>!(w[0]==='-'&&w.length>1));
  if(not.some(hit)||(yes.length&&!yes.some(hit)))return false;}
 return true;
}
// Fill from Production: the fields you choose (Mark, Control No, Type, Stage, dates…), each in a column with its
// heading in row 1. Control No is always one of them: by it a row already in the sheet is found again, so its notes in
// other columns stay beside it and its chosen fields are brought up to date; a new control number goes below the last
// used row. A field already in row 1 (by its heading) keeps its column; a new one goes right of the last used column.
// Nothing is removed. Returns {cells:[{r,c,v}], added, updated, gone} or {blocked} when row 1 holds headings but no
// "Control No" (the sheet is used for something else).
export const fillHeadings=['Mark','Control No','Type','Stage'];
export function fillFromRows(valueOf,lastRow,lastCol,rows,fields=fillHeadings.map((label,i)=>({key:['mark','controlNo','type','stage'][i],label}))){
 const norm=v=>String(v??'').trim().toLowerCase(),key=v=>String(v??'').trim().toUpperCase(),cols=new Map();let any=false;
 for(let c=0;c<=lastCol;c++){const h=norm(valueOf(0,c));if(h){any=true;if(!cols.has(h))cols.set(h,c);}}
 const list=fields.some(f=>f.key==='controlNo')?fields:[{key:'controlNo',label:'Control No'},...fields];
 const keyField=list.find(f=>f.key==='controlNo');
 if(any&&!cols.has(norm(keyField.label)))return {blocked:true};
 const cells=[],place=new Map();let next=any?lastCol+1:0;
 for(const f of list){const c=cols.has(norm(f.label))?cols.get(norm(f.label)):next++;place.set(f.key,c);if(String(valueOf(0,c)??'').trim()!==f.label&&!cols.has(norm(f.label)))cells.push({r:0,c,v:f.label});}
 const kc=place.get('controlNo'),at=new Map();
 for(let r=1;r<=lastRow;r++){const k=key(valueOf(r,kc));if(k&&!at.has(k))at.set(k,r);}
 let nextRow=lastRow+1,added=0,updated=0;const seen=new Set();
 for(const x of rows){const k=key(x.controlNo);if(!k||seen.has(k))continue;seen.add(k);const vals=list.map(f=>({c:place.get(f.key),v:String(x[f.key]??'')}));
  if(at.has(k)){const r=at.get(k),ch=vals.filter(y=>y.c!==kc&&String(valueOf(r,y.c)??'')!==y.v).map(y=>({r,...y}));if(ch.length){cells.push(...ch);updated++;}}
  else{const r=Math.max(nextRow,1);for(const y of vals)cells.push({r,...y});nextRow=r+1;added++;}}
 return {cells,added,updated,gone:[...at.keys()].filter(k=>!seen.has(k)).length};
}

// source (optional): () => {categories:[name], fields:[{key, label, on}], rows(category or '') => [{controlNo, <key>…}]} — the
// Production Excel of the project, for Fill from Production.
export function createSheetView({api,mount,sheet,getMode,onGone=()=>{},canEdit=true,source=null}){
 const id=sheet.id,cells=new Map(),key=(r,c)=>r+':'+c;let rev=0,cols={...sheet.cols},rows=60,ncols=26,sel={r1:0,c1:0,r2:0,c2:0,ar:0,ac:0},editing=null,timer=null,gone=false,dragging=null;
 mount.innerHTML=`<div class="sheet-tools" role="toolbar" aria-label="Cell format">
  <span class="sheet-label">Fill</span>${fills.map(f=>`<button type="button" class="sheet-swatch fill-${f}" data-fill="${f}" title="Fill ${f}" aria-label="Fill ${f}"></button>`).join('')}<button type="button" class="sheet-swatch none" data-fill="" title="No fill" aria-label="No fill">⁄</button>
  <span class="sheet-sep"></span><button type="button" class="sheet-btn" data-bold title="Bold (Ctrl+B)"><b>B</b></button>
  <span class="sheet-sep"></span><span class="sheet-label">Align</span>${['left','center','right'].map(a=>`<button type="button" class="sheet-btn" data-align="${a}" title="Align ${a}" aria-label="Align ${a}">${{left:'⯇',center:'≡',right:'⯈'}[a]}</button>`).join('')}
  ${source&&canEdit?'<span class="sheet-sep"></span><button type="button" class="sheet-btn wide" data-fill-from title="Mark, Control No, Type, Stage, dates… from the Production Excel: choose the columns">⇣ Fill from Production</button>':''}
  <button type="button" class="sheet-btn wide" data-clear-filters hidden>✕ Clear filters</button>
  <span class="sheet-status" role="status"></span></div>
  <div class="sheet-scroll" tabindex="0" aria-label="Sheet ${esc(sheet.name)} — arrows move, type to edit, Ctrl+C / Ctrl+V copy and paste"><table class="sheet-grid"><colgroup></colgroup><thead></thead><tbody></tbody></table><div class="sheet-handle" title="Drag to fill down or right"></div></div>
  <div class="sheet-more"><button type="button" class="tool-button" data-more-rows>+ 50 rows</button><button type="button" class="tool-button" data-more-cols>+ 10 columns</button><small class="muted">Ctrl+C / Ctrl+V with Excel · one value pasted into a selection fills it · Ctrl+D fill down · Ctrl+V a screenshot into a cell · changes of others come in every 15 s</small></div>`;
 const scroll=mount.querySelector('.sheet-scroll'),grid=mount.querySelector('.sheet-grid'),handle=mount.querySelector('.sheet-handle'),status=mount.querySelector('.sheet-status');
 const say=(text,bad=false)=>{status.textContent=text;status.classList.toggle('bad',bad);};
 const imgUrl=(r,c,ver)=>`/api/sheets/image?id=${id}&r=${r}&c=${c}&v=${ver}&mode=${encodeURIComponent(getMode())}`;
 const width=c=>cols[c]||(c===0?120:100);
 // Filters (yours, on this screen only): column -> text. Hidden rows are skipped by Delete, fill and paste into a range.
 let filters={};const filtered=()=>Object.values(filters).some(t=>filterWords(t).length);
 const hiddenRow=r=>r>0&&filtered()&&!rowMatches(c=>cells.get(key(r,c))?.v,filters);
 function applyFilters(){let shown=0,used=0;const on=filtered();
  [...grid.tBodies[0].rows].forEach((tr,r)=>{const h=hiddenRow(r);tr.hidden=h;if(r>0&&[...cells.values()].length&&!h&&rowUsed(r))shown++;});
  for(let r=1;r<rows;r++)if(rowUsed(r))used++;
  mount.querySelector('[data-clear-filters]').hidden=!on;if(on)say(`${shown} of ${used} rows shown`);}
 const rowUsed=r=>{for(let c=0;c<ncols;c++)if(cells.get(key(r,c))?.v)return true;return false;};
 const cellHtml=(r,c)=>{const x=cells.get(key(r,c));if(!x)return '';return `${x.img?`<img class="cell-img" src="${imgUrl(r,c,x.ver)}" alt="Picture in ${colName(c)}${r+1}" data-img="${r}:${c}">`:''}${esc(x.v)}`;};
 const cellClass=(r,c)=>{const s=cells.get(key(r,c))?.s;return s?[s.fill?'fill-'+s.fill:'',s.align?'al-'+s.align:'',s.bold?'bold':''].filter(Boolean).join(' '):'';};
 const td=(r,c)=>grid.tBodies[0].rows[r]?.cells[c+1];
 function fit(){let mr=0,mc=0;for(const x of cells.values()){if(x.r>mr)mr=x.r;if(x.c>mc)mc=x.c;}rows=Math.max(rows,mr+21);ncols=Math.max(ncols,mc+6);}
 function draw(){fit();
  grid.querySelector('colgroup').innerHTML='<col class="sheet-rowhead-col">'+Array.from({length:ncols},()=>'<col>').join('');
  [...grid.querySelectorAll('col')].slice(1).forEach((col,c)=>{col.style.width=width(c)+'px';});
  grid.tHead.innerHTML=`<tr><th class="sheet-corner"></th>${Array.from({length:ncols},(_,c)=>`<th data-col="${c}">${colName(c)}<span class="col-resize" data-resize="${c}"></span></th>`).join('')}</tr>
   <tr class="sheet-filters"><th class="sheet-corner" title="Filters: words separated by spaces (any of them) · -word leaves it out · =word the whole cell">⏷</th>${Array.from({length:ncols},(_,c)=>`<th><input type="search" data-filter="${c}" value="${esc(filters[c]||'')}" placeholder="Filter" title="Words (any of them) · -word leaves it out · =Drawn the whole cell" aria-label="Filter column ${colName(c)}"></th>`).join('')}</tr>`;
  let h='';for(let r=0;r<rows;r++){h+=`<tr><th class="sheet-rownum" data-row="${r}">${r+1}</th>`;for(let c=0;c<ncols;c++)h+=`<td data-r="${r}" data-c="${c}" class="${cellClass(r,c)}">${cellHtml(r,c)}</td>`;h+='</tr>';}
  grid.tBodies[0].innerHTML=h;let w=46;for(let c=0;c<ncols;c++)w+=width(c);grid.style.width=w+'px';applyFilters();paint();}
 // Many cells at once (a paste, a fill, Fill from Production): one redraw when some are outside the drawn grid, not one
 // per cell (thousands of rows would freeze the page).
 function updateMany(list){if(list.some(x=>!td(x.r,x.c))){draw();return;}for(const x of list)update(x.r,x.c);}
 function update(r,c){const el=td(r,c);if(!el){draw();return;}el.className=cellClass(r,c);el.innerHTML=cellHtml(r,c);if(filtered()){const tr=el.parentElement;tr.hidden=hiddenRow(r);}}
 const norm=s=>({r1:Math.min(s.r1,s.r2),r2:Math.max(s.r1,s.r2),c1:Math.min(s.c1,s.c2),c2:Math.max(s.c1,s.c2)});
 function paint(){const n=norm(sel);grid.querySelectorAll('td.sel,td.cur').forEach(el=>el.classList.remove('sel','cur'));
  for(let r=n.r1;r<=n.r2;r++)for(let c=n.c1;c<=n.c2;c++)td(r,c)?.classList.add('sel');td(sel.ar,sel.ac)?.classList.add('cur');
  const last=td(n.r2,n.c2);if(last){handle.hidden=!canEdit;handle.style.left=(last.offsetLeft+last.offsetWidth-4)+'px';handle.style.top=(last.offsetTop+last.offsetHeight-4)+'px';}
  grid.tHead.querySelectorAll('th[data-col]').forEach(th=>th.classList.toggle('on',+th.dataset.col>=n.c1&&+th.dataset.col<=n.c2));
  grid.querySelectorAll('th[data-row]').forEach(th=>th.classList.toggle('on',+th.dataset.row>=n.r1&&+th.dataset.row<=n.r2));}
 function select(r,c,extend=false){r=Math.max(0,r);c=Math.max(0,c);if(r>=rows-5){rows=r+30;draw();}if(c>=ncols-2){ncols=c+10;draw();}
  if(extend){sel.r2=r;sel.c2=c;}else sel={r1:r,c1:c,r2:r,c2:c,ar:r,ac:c};paint();td(r,c)?.scrollIntoView({block:'nearest',inline:'nearest'});}
 // Saving: the cells as they are shown now (with the version read) go in one request; refused = reload.
 async function save(list,what='Saved'){if(!list.length)return;if(!canEdit){say('You can only read this sheet',true);return;}
  const before=list.map(x=>({...x,old:cells.get(key(x.r,x.c))}));
  for(const x of list){const o=cells.get(key(x.r,x.c))||{r:x.r,c:x.c,v:'',s:null,img:false,ver:0};const n={...o};if('v' in x)n.v=x.v;if('s' in x)n.s=x.s;if('img' in x)n.img=!!x.img;cells.set(key(x.r,x.c),n);}updateMany(list);
  say('Saving…');
  try{const r=await api('/api/sheets/set',{id,cells:before.map(({old,...x})=>({...x,version:old?.ver||0}))});
   for(const c of r.cells)cells.set(key(c.r,c.c),c);if(r.rev>rev&&r.rev===rev+1)rev=r.rev;updateMany(r.cells);say(r.cells.length?what:'No change');}
  catch(e){say(e.message,true);if(e.status===404){gone=true;onGone();return;}await reload();}}
 async function reload(){try{const r=await api(`/api/sheets/cells?id=${id}`);cells.clear();for(const c of r.cells)cells.set(key(c.r,c.c),c);rev=r.sheet.rev;cols={...r.sheet.cols};draw();}catch(e){if(e.status===404){gone=true;onGone();}else say(e.message,true);}}
 async function poll(){if(gone||document.hidden)return;try{const r=await api(`/api/sheets/cells?id=${id}&since=${rev}`);
   const got=r.cells.filter(c=>!(editing&&editing.r===c.r&&editing.c===c.c));for(const c of got)cells.set(key(c.r,c.c),c);updateMany(got);
   if(r.cells.length)say(`${r.cells.length} cell(s) changed by others`);rev=Math.max(rev,r.sheet.rev);
   if(JSON.stringify(r.sheet.cols)!==JSON.stringify(cols)){cols={...r.sheet.cols};draw();}}
  catch(e){if(e.status===404){gone=true;onGone();}}}
 const range=()=>norm(sel),each=f=>{const n=range();for(let r=n.r1;r<=n.r2;r++){if(hiddenRow(r))continue;for(let c=n.c1;c<=n.c2;c++)f(r,c);}};
 const styleOf=(r,c)=>({...(cells.get(key(r,c))?.s||{})});
 function setStyle(change){const list=[];each((r,c)=>{const s={...styleOf(r,c),...change};for(const k of Object.keys(s))if(s[k]===''||s[k]===false)delete s[k];list.push({r,c,s:Object.keys(s).length?s:null});});save(list,'Format saved');}
 // Editing a cell: a box over it; Enter saves and goes down, Tab right, Alt+Enter a new line, Esc leaves it.
 function edit(text){if(!canEdit){say('You can only read this sheet',true);return;}const r=sel.ar,c=sel.ac,el=td(r,c);if(!el)return;
  const box=document.createElement('textarea');box.className='sheet-editor';box.value=text??cells.get(key(r,c))?.v??'';
  scroll.append(box);box.style.left=el.offsetLeft+'px';box.style.top=el.offsetTop+'px';box.style.minWidth=el.offsetWidth+'px';box.style.minHeight=el.offsetHeight+'px';
  editing={r,c,box};box.focus();box.setSelectionRange(box.value.length,box.value.length);
  const done=(move,keep=true)=>{if(!editing)return;const v=box.value;editing=null;box.remove();if(keep&&v!==(cells.get(key(r,c))?.v??''))save([{r,c,v}]);scroll.focus();if(move)select(r+move[0],c+move[1]);};
  box.onkeydown=e=>{if(e.key==='Enter'&&!e.altKey&&!e.shiftKey){e.preventDefault();done([1,0]);}else if(e.key==='Enter'&&e.altKey){e.preventDefault();box.setRangeText('\n',box.selectionStart,box.selectionEnd,'end');}
   else if(e.key==='Tab'){e.preventDefault();done([0,e.shiftKey?-1:1]);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(null,false);}};
  box.onblur=()=>done(null);}
 function copy(e){const n=range(),out=[];for(let r=n.r1;r<=n.r2;r++){const row=[];for(let c=n.c1;c<=n.c2;c++)row.push(cells.get(key(r,c))?.v??'');out.push(row);}
  e.clipboardData.setData('text/plain',toTsv(out));e.preventDefault();say(`Copied ${out.length}×${out[0].length}`);}
 function paste(e){if(editing)return;e.preventDefault();
  const file=[...(e.clipboardData?.items||[])].find(i=>i.kind==='file'&&/^image\//.test(i.type))?.getAsFile();
  if(file){if(file.size>1000000){say('The picture is over 1 MB — make the screenshot smaller',true);return;}const rd=new FileReader();rd.onload=()=>save([{r:sel.ar,c:sel.ac,img:rd.result}],'Picture saved');rd.readAsDataURL(file);return;}
  const data=parseTsv(e.clipboardData?.getData('text/plain')||'');if(!data.length)return;const n=range(),list=[];
  if(data.length===1&&data[0].length===1&&(n.r2>n.r1||n.c2>n.c1))each((r,c)=>list.push({r,c,v:data[0][0]}));
  else data.forEach((row,i)=>row.forEach((v,j)=>list.push({r:sel.ar+i,c:sel.ac+j,v})));
  const far=list.reduce((m,x)=>({r:Math.max(m.r,x.r),c:Math.max(m.c,x.c)}),{r:0,c:0});if(far.r>=rows||far.c>=ncols){rows=Math.max(rows,far.r+21);ncols=Math.max(ncols,far.c+3);draw();}
  if(!(data.length===1&&data[0].length===1)){sel={r1:sel.ar,c1:sel.ac,r2:far.r,c2:far.c,ar:sel.ar,ac:sel.ac};paint();}
  save(list,`Pasted ${list.length} cell(s)`);}
 const copyOf=(from,r,c)=>{const x=cells.get(key(from.r,from.c));return {r,c,v:x?.v??'',s:x?.s||null};};
 function fill(dst,src=range()){save(fillPlan(src,dst).filter(p=>!hiddenRow(p.r)).map(p=>copyOf(p.from,p.r,p.c)),'Filled');}
 // Fill from Production: choose a category (or all), then columns A–D are written; notes in other columns stay.
 function fillFrom(button){mount.querySelector('.sheet-fillfrom')?.remove();const src=source?.();if(!src){say('This project has no Production Excel',true);return;}
  const box=document.createElement('div');box.className='sheet-fillfrom';box.setAttribute('role','dialog');box.setAttribute('aria-label','Fill from Production');
  // The fields you chose last time (this browser), else the usual ones; Control No is always filled (rows are found by it).
  let mine=null;try{mine=JSON.parse(localStorage.getItem('ceg.sheetFill.fields'));}catch{}
  const isOn=f=>f.key==='controlNo'||(Array.isArray(mine)?mine.includes(f.key):f.on);
  box.innerHTML=`<label>Category <select data-cat><option value="">All categories</option>${src.categories.map(c=>`<option>${esc(c)}</option>`).join('')}</select></label>
   <fieldset class="sheet-fillfields"><legend>Fill these columns</legend>${src.fields.map(f=>`<label><input type="checkbox" data-field="${esc(f.key)}"${isOn(f)?' checked':''}${f.key==='controlNo'?' disabled title="Always: rows are found by the control number"':''}> ${esc(f.label)}</label>`).join('')}</fieldset>
   <p class="muted">Each in its own column, heading in row 1, in this order. A control number already in the sheet keeps its row and notes; new ones go below; a column already there (same heading) is updated. Nothing is removed.</p>
   <div><button type="button" class="tool-button primary" data-go>Fill</button> <button type="button" class="tool-button" data-cancel>Cancel</button></div>`;
  mount.querySelector('.sheet-tools').append(box);box.style.left=button.offsetLeft+'px';box.querySelector('select').focus();
  box.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();box.remove();scroll.focus();}};
  box.onclick=async e=>{if(e.target.closest('[data-cancel]')){box.remove();scroll.focus();return;}if(!e.target.closest('[data-go]'))return;
   const chosen=src.fields.filter(f=>box.querySelector(`[data-field="${CSS.escape(f.key)}"]`).checked);
   try{localStorage.setItem('ceg.sheetFill.fields',JSON.stringify(chosen.map(f=>f.key)));}catch{}
   const cat=box.querySelector('[data-cat]').value,list=src.rows(cat);let last=0,lastC=-1;for(const x of cells.values())if(x.v||x.img){if(x.r>last)last=x.r;if(x.c>lastC)lastC=x.c;}
   const plan=fillFromRows((r,c)=>cells.get(key(r,c))?.v,last,lastC,list,chosen);box.remove();
   if(plan.blocked){say('Row 1 holds other headings and no “Control No”: use an empty sheet (＋ Sheet) or add a Control No column first',true);return;}
   if(plan.cells.some(x=>x.c>=ncols)){ncols=Math.max(...plan.cells.map(x=>x.c))+6;draw();}
   await save(plan.cells,`From Production${cat?' · '+cat:''}: ${plan.added} added, ${plan.updated} updated${plan.gone?`, ${plan.gone} no longer in this list (kept)`:''}`);
   if(!plan.cells.length)say(`From Production: already up to date${plan.gone?`, ${plan.gone} no longer in this list (kept)`:''}`);};}
 // Mouse: select, drag to extend, double-click edits, the fill handle fills, a picture opens big, column edges resize.
 scroll.addEventListener('mousedown',e=>{
  const rs=e.target.closest('[data-resize]');if(rs){e.preventDefault();const c=+rs.dataset.resize,x0=e.clientX,w0=width(c),col=grid.querySelectorAll('col')[c+1];
   const move=ev=>{cols[c]=Math.max(40,Math.min(800,w0+ev.clientX-x0));col.style.width=cols[c]+'px';paint();};
   const up=()=>{document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up);draw();if(canEdit)api('/api/sheets/widths',{id,cols:{[c]:cols[c]}}).catch(err=>say(err.message,true));};
   document.addEventListener('mousemove',move);document.addEventListener('mouseup',up);return;}
  if(e.target===handle){e.preventDefault();dragging={fill:true,src:range()};return;}
  if(e.target.closest('.sheet-editor'))return;
  const col=e.target.closest('th[data-col]'),row=e.target.closest('th[data-row]');
  if(col){const c=+col.dataset.col;sel={r1:0,c1:c,r2:rows-1,c2:c,ar:0,ac:c};paint();scroll.focus();e.preventDefault();return;}
  if(row){const r=+row.dataset.row;sel={r1:r,c1:0,r2:r,c2:ncols-1,ar:r,ac:0};paint();scroll.focus();e.preventDefault();return;}
  const cell=e.target.closest('td[data-r]');if(!cell)return;if(e.target.closest('[data-img]')&&!e.shiftKey)return;
  select(+cell.dataset.r,+cell.dataset.c,e.shiftKey);dragging={fill:false};scroll.focus();e.preventDefault();});
 scroll.addEventListener('mouseover',e=>{if(!dragging)return;const cell=e.target.closest('td[data-r]');if(!cell)return;const r=+cell.dataset.r,c=+cell.dataset.c;
  if(dragging.fill){const s=dragging.src,down=r>s.r2,right=c>s.c2;dragging.to=down&&(r-s.r2>=c-s.c2||!right)?{r1:s.r1,c1:s.c1,r2:r,c2:s.c2}:right?{r1:s.r1,c1:s.c1,r2:s.r2,c2:c}:null;
   grid.querySelectorAll('td.fillto').forEach(x=>x.classList.remove('fillto'));if(dragging.to)for(let y=dragging.to.r1;y<=dragging.to.r2;y++)for(let x=dragging.to.c1;x<=dragging.to.c2;x++)td(y,x)?.classList.add('fillto');}
  else{sel.r2=r;sel.c2=c;paint();}});
 const onUp=()=>{if(!dragging)return;const d=dragging;dragging=null;grid.querySelectorAll('td.fillto').forEach(x=>x.classList.remove('fillto'));
  if(d.fill&&d.to){sel={...d.to,ar:sel.ar,ac:sel.ac};paint();fill(d.to,d.src);}};
 document.addEventListener('mouseup',onUp);
 scroll.addEventListener('dblclick',e=>{if(e.target.closest('td[data-r]')&&!e.target.closest('[data-img]'))edit();});
 scroll.addEventListener('click',e=>{const i=e.target.closest('[data-img]');if(!i)return;const [r,c]=i.dataset.img.split(':').map(Number);select(r,c);
  const v=document.createElement('div');v.className='sheet-viewer';v.setAttribute('role','dialog');v.setAttribute('aria-label','Picture');v.tabIndex=-1;
  v.innerHTML=`<img src="${i.getAttribute('src')}" alt="Picture in ${colName(c)}${r+1}"><div class="sheet-viewer-bar"><span>${colName(c)}${r+1} · click or Esc to close</span>${canEdit?'<button type="button" class="tool-button" data-img-remove>Remove picture</button>':''}</div>`;
  mount.append(v);v.focus();const close=()=>{v.remove();scroll.focus();};v.onclick=ev=>{if(ev.target.closest('[data-img-remove]')){save([{r,c,img:null}],'Picture removed');close();return;}close();};
  v.onkeydown=ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();close();}};});
 scroll.addEventListener('keydown',e=>{if(editing||e.target!==scroll)return;const ctrl=e.ctrlKey||e.metaKey,k=e.key;
  const moves={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
  if(moves[k]){e.preventDefault();const [dr,dc]=moves[k];if(e.shiftKey)select(sel.r2+dr,sel.c2+dc,true);else select(sel.ar+dr,sel.ac+dc);return;}
  if(k==='Tab'){e.preventDefault();select(sel.ar,sel.ac+(e.shiftKey?-1:1));return;}
  if(k==='Enter'||k==='F2'){e.preventDefault();edit();return;}
  if(k==='Delete'||k==='Backspace'){e.preventDefault();const list=[];each((r,c)=>{if(cells.get(key(r,c))?.v)list.push({r,c,v:''});});save(list,'Cleared');return;}
  if(ctrl&&k.toLowerCase()==='d'){e.preventDefault();const n=range();if(n.r2>n.r1)fill(n,{r1:n.r1,c1:n.c1,r2:n.r1,c2:n.c2});return;}
  if(ctrl&&k.toLowerCase()==='r'){e.preventDefault();const n=range();if(n.c2>n.c1)fill(n,{r1:n.r1,c1:n.c1,r2:n.r2,c2:n.c1});return;}
  if(ctrl&&k.toLowerCase()==='b'){e.preventDefault();setStyle({bold:!styleOf(sel.ar,sel.ac).bold});return;}
  if(ctrl&&k.toLowerCase()==='a'){e.preventDefault();sel={r1:0,c1:0,r2:rows-1,c2:ncols-1,ar:sel.ar,ac:sel.ac};paint();return;}
  if(!ctrl&&!e.altKey&&k.length===1){e.preventDefault();edit(k);}});
 scroll.addEventListener('copy',e=>{if(!editing)copy(e);});
 scroll.addEventListener('cut',e=>{if(editing)return;copy(e);const list=[];each((r,c)=>{if(cells.get(key(r,c))?.v)list.push({r,c,v:''});});save(list,'Cut');});
 scroll.addEventListener('paste',paste);
 mount.querySelector('.sheet-tools').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if('fillFrom' in b.dataset){fillFrom(b);return;}if('clearFilters' in b.dataset){filters={};grid.querySelectorAll('[data-filter]').forEach(i=>i.value='');applyFilters();say('');return;}
  if(b.closest('.sheet-fillfrom'))return;
  if('fill' in b.dataset)setStyle({fill:b.dataset.fill});else if('bold' in b.dataset)setStyle({bold:!styleOf(sel.ar,sel.ac).bold});else if(b.dataset.align)setStyle({align:styleOf(sel.ar,sel.ac).align===b.dataset.align?'':b.dataset.align});scroll.focus();});
 mount.querySelector('[data-more-rows]').onclick=()=>{rows+=50;draw();};mount.querySelector('[data-more-cols]').onclick=()=>{ncols+=10;draw();};
 grid.tHead.addEventListener('input',e=>{const i=e.target.closest('[data-filter]');if(!i)return;filters={...filters,[i.dataset.filter]:i.value};applyFilters();});
 grid.tHead.addEventListener('mousedown',e=>{if(e.target.closest('[data-filter]'))e.stopPropagation();});
 reload().then(()=>{scroll.focus();say(canEdit?'':'Read only');});timer=setInterval(poll,15000);
 return {destroy(){clearInterval(timer);gone=true;document.removeEventListener('mouseup',onUp);mount.innerHTML='';},id};
}
