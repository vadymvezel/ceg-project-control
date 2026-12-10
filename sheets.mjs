// Sheets of a project: as many Excel-like tabs as the team needs, beside the element list. Every cell is saved on its
// own with its own version, so several people can edit one sheet at once: a change to a cell someone else changed
// meanwhile is refused (409) and the screen reloads it. A paste or a fill of many cells is one change (one event, one
// sheet revision). The browser asks every ~15 s for the cells changed since the revision it has.
// A cell holds text, a style (fill, alignment, bold) and optionally a picture (a pasted screenshot, under 1 MB).
export const sheetFills=['amber','green','blue','red','violet','gray'];
export const sheetAligns=['left','center','right'];
export const sheetLimits={rows:5000,cols:200,text:4000,cells:20000,name:60,sheets:50,width:[40,800]};

const bad=(message,status=400)=>Object.assign(new Error(message),{status});
const imageRe=/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

// The style of a cell as stored: only known keys and values; null when it has none.
export function cleanStyle(s){
 if(!s||typeof s!=='object')return null;const out={};
 if(sheetFills.includes(s.fill))out.fill=s.fill;if(sheetAligns.includes(s.align))out.align=s.align;if(s.bold===true)out.bold=true;
 return Object.keys(out).length?out:null;
}
export function cleanImage(v){if(v==null||v==='')return null;const t=String(v);if(t.length>1400000||!imageRe.test(t))throw bad('A picture must be a PNG, JPEG, WebP or GIF under 1 MB');return t;}
const cleanName=v=>String(v??'').replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,sheetLimits.name);

export function createSheets(store){
 const {db}=store,now=()=>new Date().toISOString();
 const known=async(mode,code)=>{if(!(await store.catalog(mode)).some(p=>p[0]===code))throw bad('Unknown project',404);return code;};
 const sheet=async id=>{const s=await db.get('SELECT * FROM project_sheets WHERE id=?',Number(id));if(!s)throw bad('This sheet was deleted — reopen the list',404);return s;};
 const shapeSheet=s=>({id:Number(s.id),code:s.code,name:s.name,position:Number(s.position),cols:JSON.parse(s.cols_json||'{}'),rev:Number(s.rev),version:Number(s.version),createdBy:s.created_by,createdAt:s.created_at});
 const shapeCell=r=>({r:Number(r.r),c:Number(r.c),v:r.value,s:r.style?JSON.parse(r.style):null,img:!!r.has_image,ver:Number(r.version),by:r.updated_by,at:r.updated_at});
 const log=(mode,code,message)=>store.log(mode,code,'sheets',message);
 const ref=(r,c)=>{let s='',n=c+1;while(n){s=String.fromCharCode(65+(n-1)%26)+s;n=Math.floor((n-1)/26);}return s+(r+1);};
 const api={
  async list(mode,code){await known(mode,code);return (await db.all('SELECT * FROM project_sheets WHERE code=? ORDER BY position,id',code)).map(shapeSheet);},
  async create(mode,{by,code,name}){await known(mode,code);const n=cleanName(name)||'Sheet';
   return db.tx(async()=>{const all=await db.all('SELECT name,position FROM project_sheets WHERE code=? ORDER BY position',code);
    if(all.length>=sheetLimits.sheets)throw bad(`A project can have at most ${sheetLimits.sheets} sheets`);
    if(all.some(s=>s.name.toLowerCase()===n.toLowerCase()))throw bad('A sheet of this name is already there');
    const id=await db.insert('INSERT INTO project_sheets(code,name,position,cols_json,rev,created_by,created_at,version) VALUES(?,?,?,?,?,?,?,?)',code,n,all.length?Math.max(...all.map(s=>Number(s.position)))+1:0,'{}',0,by,now(),1);
    await log(mode,code,`${by} added sheet “${n}”`);return shapeSheet(await sheet(id));});},
  async rename(mode,{by,id,name,version}){const s=await sheet(id);await known(mode,s.code);const n=cleanName(name);if(!n)throw bad('Write a name');
   return db.tx(async()=>{const now0=await sheet(id);if(Number(now0.version)!==Number(version))throw bad('Someone else changed this sheet — reload to see it',409);
    if((await db.all('SELECT name FROM project_sheets WHERE code=? AND id<>? ORDER BY id',s.code,s.id)).some(x=>x.name.toLowerCase()===n.toLowerCase()))throw bad('A sheet of this name is already there');
    await db.run('UPDATE project_sheets SET name=?,version=version+1 WHERE id=?',n,s.id);await log(mode,s.code,`${by} renamed sheet “${s.name}” to “${n}”`);return shapeSheet(await sheet(id));});},
  async remove(mode,{by,id,version}){const s=await sheet(id);await known(mode,s.code);
   return db.tx(async()=>{const now0=await sheet(id);if(Number(now0.version)!==Number(version))throw bad('Someone else changed this sheet — reload to see it',409);
    const n=Number((await db.get("SELECT COUNT(*) n FROM sheet_cells WHERE sheet_id=? AND (value<>'' OR image IS NOT NULL)",s.id)).n);
    await db.run('DELETE FROM sheet_cells WHERE sheet_id=?',s.id);await db.run('DELETE FROM project_sheets WHERE id=?',s.id);
    await log(mode,s.code,`${by} deleted sheet “${s.name}” (${n} filled cell(s))`);return {removed:Number(s.id)};});},
  // Column widths (pixels by column number): the latest one wins; nothing is lost by it.
  async widths(mode,{by,id,cols}){const s=await sheet(id);await known(mode,s.code);const w={},[lo,hi]=sheetLimits.width;
   for(const [k,v] of Object.entries(cols||{})){const c=Number(k),px=Math.round(Number(v));if(Number.isInteger(c)&&c>=0&&c<sheetLimits.cols&&px>=lo&&px<=hi)w[c]=px;}
   const merged={...JSON.parse(s.cols_json||'{}'),...w};await db.run('UPDATE project_sheets SET cols_json=? WHERE id=?',JSON.stringify(merged),s.id);
   await log(mode,s.code,`${by} changed column widths of sheet “${s.name}”`);return {cols:merged};},
  // The sheet and its cells changed after revision since (0 = all). Pictures come separately (image()).
  async cells(mode,id,since=0){const s=await sheet(id);await known(mode,s.code);
   const rows=await db.all('SELECT r,c,value,style,CASE WHEN image IS NULL THEN 0 ELSE 1 END has_image,version,updated_by,updated_at FROM sheet_cells WHERE sheet_id=? AND rev>? ORDER BY r,c',s.id,Number(since)||0);
   return {sheet:shapeSheet(s),cells:rows.map(shapeCell)};},
  async image(mode,id,r,c){const s=await sheet(id);await known(mode,s.code);const x=await db.get('SELECT image FROM sheet_cells WHERE sheet_id=? AND r=? AND c=?',s.id,Number(r),Number(c));
   if(!x?.image)throw bad('No picture in this cell',404);const m=/^data:(image\/[a-z]+);base64,(.*)$/.exec(x.image);return {type:m[1],bytes:Buffer.from(m[2],'base64')};},
  // cells: [{r, c, version, v?, s?, img?}] — a field left out stays as it is; img null removes the picture.
  // All or nothing: one cell changed by someone else since the screen read it (version) refuses the whole change (409),
  // with the cells that clash, so the screen can reload them.
  async set(mode,{by,id,cells}){const s=await sheet(id);await known(mode,s.code);
   if(!Array.isArray(cells)||!cells.length)throw bad('Nothing to save');if(cells.length>sheetLimits.cells)throw bad(`At most ${sheetLimits.cells} cells at once`);
   const seen=new Set(),list=[];
   for(const x of cells){const r=Number(x?.r),c=Number(x?.c);if(!Number.isInteger(r)||!Number.isInteger(c)||r<0||c<0||r>=sheetLimits.rows||c>=sheetLimits.cols)throw bad('A cell is outside the sheet');
    const k=r+':'+c;if(seen.has(k))continue;seen.add(k);
    list.push({r,c,version:Number(x.version||0),v:'v' in x?String(x.v??'').replace(/\r\n?/g,'\n').slice(0,sheetLimits.text):undefined,s:'s' in x?cleanStyle(x.s):undefined,img:'img' in x?cleanImage(x.img):undefined});}
   return db.tx(async()=>{const cur=await sheet(id),rev=Number(cur.rev)+1,at=now(),clash=[],out=[];
    const old=new Map();for(const x of list){const o=await db.get('SELECT value,style,image,version FROM sheet_cells WHERE sheet_id=? AND r=? AND c=?',s.id,x.r,x.c);old.set(x.r+':'+x.c,o);if((o?Number(o.version):0)!==x.version)clash.push({r:x.r,c:x.c});}
    if(clash.length)throw Object.assign(bad(`Someone else changed ${clash.length===1?'this cell':clash.length+' of these cells'} meanwhile — the sheet is reloaded`,409),{clash});
    let changed=0;
    for(const x of list){const o=old.get(x.r+':'+x.c),value=x.v!==undefined?x.v:o?.value??'',style=x.s!==undefined?(x.s?JSON.stringify(x.s):null):o?.style??null,image=x.img!==undefined?x.img:o?.image??null;
     if(o&&o.value===value&&(o.style??null)===style&&(o.image??null)===image)continue;if(!o&&!value&&!style&&!image)continue;
     const v=(o?Number(o.version):0)+1;changed++;
     await db.run('INSERT INTO sheet_cells(sheet_id,r,c,value,style,image,rev,updated_by,updated_at,version) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(sheet_id,r,c) DO UPDATE SET value=excluded.value,style=excluded.style,image=excluded.image,rev=excluded.rev,updated_by=excluded.updated_by,updated_at=excluded.updated_at,version=excluded.version',s.id,x.r,x.c,value,style,image,rev,by,at,v);
     out.push({r:x.r,c:x.c,v:value,s:style?JSON.parse(style):null,img:!!image,ver:v,by,at});}
    if(!changed)return {rev:Number(cur.rev),cells:[]};
    await db.run('UPDATE project_sheets SET rev=? WHERE id=?',rev,s.id);
    const first=out[0],last=out[out.length-1],one=out.length===1;
    await log(mode,s.code,`${by} changed ${one?'cell '+ref(first.r,first.c):out.length+' cells ('+ref(first.r,first.c)+'…'+ref(last.r,last.c)+')'} of sheet “${s.name}”${one?`: ${first.img&&x0(list,first)?'[picture] ':''}${String(first.v).slice(0,80)}`:''}`);
    return {rev,cells:out};});},
 };
 const x0=(list,cell)=>list.find(x=>x.r===cell.r&&x.c===cell.c)?.img;
 return api;
}
