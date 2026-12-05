// Excel files of the element register: our own .xlsx reader, heading rules (the usual spellings from Revit /
// Product Schedule files), Production vs Plates, Active / Outdated / Inactive, duplicates, download, audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateRawSync} from 'node:zlib';
import {newStore,seedPeople} from './fixtures.mjs';
import {readWorkbook,unzip} from '../xlsx.mjs';
import {parseElementSheet,parseElementWorkbook,canonicalHeader,summarizeRows} from '../public/element-files.js';
import {createElementFiles} from '../element-files.mjs';
import {elementFilesHtml} from '../public/project-detail.js';

// A minimal .xlsx: shared strings for text, numbers as values, one cell with a cached formula result.
function makeXlsx(sheets){
 const strings=[],si=t=>{let i=strings.indexOf(t);if(i<0){i=strings.length;strings.push(t);}return i;};
 const esc=t=>String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const col=i=>{let s='';i++;while(i){s=String.fromCharCode(65+(i-1)%26)+s;i=Math.floor((i-1)/26);}return s;};
 const sheetXml=rows=>`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r,ri)=>`<row r="${ri+1}">${r.map((v,ci)=>v===''||v==null?'':typeof v==='number'?`<c r="${col(ci)}${ri+1}"><v>${v}</v></c>`:typeof v==='object'?`<c r="${col(ci)}${ri+1}" t="str"><f>${esc(v.f)}</f><v>${esc(v.v)}</v></c>`:`<c r="${col(ci)}${ri+1}" t="s"><v>${si(v)}</v></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
 const files={'[Content_Types].xml':'<?xml version="1.0"?><Types/>',
  'xl/workbook.xml':`<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s,i)=>`<sheet name="${esc(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<?xml version="1.0"?><Relationships>${sheets.map((s,i)=>`<Relationship Id="rId${i+1}" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`};
 sheets.forEach((s,i)=>{files[`xl/worksheets/sheet${i+1}.xml`]=sheetXml(s.rows);});
 files['xl/sharedStrings.xml']=`<?xml version="1.0"?><sst>${strings.map(t=>`<si><t>${esc(t)}</t></si>`).join('')}</sst>`;
 const locals=[],central=[];let offset=0;
 for(const [name,text] of Object.entries(files)){const raw=Buffer.from(text),data=deflateRawSync(raw),n=Buffer.from(name),crc=crc32(raw);
  const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(8,8);h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(raw.length,22);h.writeUInt16LE(n.length,26);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
  locals.push(h,n,data);central.push(c,n);offset+=30+n.length+data.length;}
 const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(central.length/2,8);end.writeUInt16LE(central.length/2,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...locals,cd,end]);
}
const revit=[[' NAME','MARK','ACN','QUANTITY','HEIGHT','WIDTH','LENGHT','WEIGHT'],[' TEE','T-001',1,1,`2'-4"`,`11'-11 3/4"`,`61'-8 5/8"`,28074],[' TEE','T-002',2,1,`2'-4"`,`7'-11 1/2"`,`61'-8 5/8"`,23331],['WALL','W-101',3,1,`10'-0"`,`8"`,`20'-0"`,9000],['','','','','','','',''],[' STAIR','ST-016',691,1,`14'-8"`,'','',13447]];
const markList=[['Family','TYPE','CONTROL_MARK','CONTROL_NUMBER','LENGTH','WEIGHT'],[{f:'IF(LEFT(B2,5)="PCC48","48x48 COLUMN","")',v:'48x48 COLUMN'},'PCC48-B','C48-1207GL','FAB-01-26-0359',`41' - 10 1/4"`,100400.95]];
const plates=[['MARK','Description','Checked','Job use','Version','COUNT','TYPES'],['INX057','NMB A11W SLEEVE','OVV','Yes','V2.0',16728,'NMB Sleeve'],['SFX600','PL 1/2"x2\'-7 7/8" & bent','JAO','No','V8.0',86,'Formliner']];

test('the reader returns every sheet with text, numbers and cached formula results; old .xls and junk are refused',()=>{
 const sheets=readWorkbook(makeXlsx([{name:'Info',rows:[['Project 26535']]},{name:'CEG_PRODUCT SHEDULE',rows:revit}]));
 assert.deepEqual(sheets.map(s=>s.name),['Info','CEG_PRODUCT SHEDULE']);
 assert.deepEqual(sheets[1].rows[1],[' TEE','T-001','1','1',`2'-4"`,`11'-11 3/4"`,`61'-8 5/8"`,'28074']);
 assert.equal(readWorkbook(makeXlsx([{name:'Лист1',rows:markList}]))[0].rows[1][0],'48x48 COLUMN');
 const xls=Buffer.alloc(64);xls.writeUInt32LE(0xe011cfd0,0);assert.throws(()=>unzip(xls),/old \.xls/);
 assert.throws(()=>readWorkbook(Buffer.from('not a workbook at all, just text')),/not an Excel/);
});

test('headings are recognised by their usual spellings; rows keep extra columns; blank marks are skipped',()=>{
 for(const [h,f] of [['CONTROL_MARK','mark'],['Piece Mark','mark'],['CONTROL NO.','controlNo'],['ACN','controlNo'],['QTY','count'],['LENGHT','length'],['THK','depth'],['WT','weight'],['OLD MARK','oldMark'],['Desc','description'],['Volume',null]])assert.equal(canonicalHeader(h),f,h);
 const p=parseElementWorkbook(readWorkbook(makeXlsx([{name:'Info',rows:[['Project 26535']]},{name:'S',rows:revit}])),'production');
 assert.equal(p.sheet,'S','the first sheet with a MARK heading is used');
 assert.equal(p.rows.length,4);assert.deepEqual(p.rows[0],{category:'TEE',mark:'T-001',controlNo:'1',count:1,depth:`2'-4"`,width:`11'-11 3/4"`,length:`61'-8 5/8"`,weight:'28074',oldMark:'',description:'',extra:{}});
 const m=parseElementSheet(readWorkbook(makeXlsx([{name:'Лист1',rows:markList}]))[0].rows);
 assert.deepEqual([m.rows[0].category,m.rows[0].mark,m.rows[0].controlNo,m.rows[0].count,m.rows[0].extra],['48x48 COLUMN','C48-1207GL','FAB-01-26-0359',null,{TYPE:'PCC48-B'}]);
 assert.deepEqual(summarizeRows(p.rows),{rows:4,marks:4,categories:[{name:'TEE',count:2},{name:'WALL',count:1},{name:'STAIR',count:1}]});
});

test('Plates need MARK and Description and no control number; Production needs MARK',()=>{
 const pl=parseElementSheet(plates,'plates');assert.deepEqual([pl.rows[1].mark,pl.rows[1].category,pl.rows[1].count,pl.rows[1].extra],['SFX600','Formliner',86,{Checked:'JAO','Job use':'No',Version:'V8.0'}]);
 assert.throws(()=>parseElementSheet(revit,'plates'),/production file, not a plates file/);
 assert.throws(()=>parseElementSheet([['MARK','COUNT'],['A',1]],'plates'),/Description/);
 assert.throws(()=>parseElementSheet([['NAME','QTY'],['TEE',1]],'production'),/no readable MARK/);
 assert.throws(()=>parseElementSheet([['MARK'],['']],'production'),/no data rows/);
});

const setup=async()=>{const s=await seedPeople(await newStore()),files=createElementFiles(s),code=(await s.catalog('live'))[0]?.[0];return {s,files,code};};
const b64=buf=>buf.toString('base64');

test('upload: the newest file is Active, the one before Outdated; duplicates, wrong kinds and unknown projects refused',async t=>{
 const {s,files,code}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 const first=await files.upload('live',{by:'you',code,kind:'production',name:'PRODUCT SHEDULE_07.21.26.xlsx',data:b64(makeXlsx([{name:'S',rows:revit.slice(0,3)}]))});
 assert.deepEqual([first.status,first.rows,first.summary.marks],['active',2,2]);
 const second=await files.upload('live',{by:'master',code,kind:'production',name:'PRODUCT SHEDULE_11.05.26.xlsm',data:b64(makeXlsx([{name:'S',rows:revit}]))});
 let list=(await files.list('live',code)).files;assert.deepEqual(list.map(f=>[f.name,f.status]),[['PRODUCT SHEDULE_11.05.26.xlsm','active'],['PRODUCT SHEDULE_07.21.26.xlsx','outdated']]);
 await assert.rejects(files.upload('live',{by:'you',code,kind:'production',name:'copy.xlsx',data:b64(makeXlsx([{name:'S',rows:revit}]))}),e=>e.status===409&&/already added/.test(e.message));
 await assert.rejects(files.upload('live',{by:'you',code,kind:'plates',name:'p.xlsx',data:b64(makeXlsx([{name:'S',rows:revit}]))}),/not a plates file/);
 await assert.rejects(files.upload('live',{by:'you',code,kind:'production',name:'old.xls',data:b64(Buffer.from('x'))}),/old \.xls/);
 await assert.rejects(files.upload('live',{by:'you',code:'00000',kind:'production',name:'a.xlsx',data:b64(makeXlsx([{name:'S',rows:revit}]))}),e=>e.status===404);
 const pl=await files.upload('live',{by:'you',code,kind:'plates',name:'PLATES – 11-16-26.xlsx',data:b64(makeXlsx([{name:'ALL PLATES ',rows:plates}]))});assert.equal(pl.status,'active','each kind has its own Active file');
 assert.equal((await files.activeRows(code,'production')).rows.length,4);assert.equal((await files.download('live',second.id)).data.length>100,true);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(r=>r.message).join('\n');
 assert.match(log,/master added Production Excel “PRODUCT SHEDULE_11\.05\.26\.xlsm” \(4 rows, 4 marks\) as Active; “PRODUCT SHEDULE_07\.21\.26\.xlsx” is now Outdated/);
});

test('statuses: making a file Active outdates the current one; the Active file cannot be set aside or removed while others exist',async t=>{
 const {files,code}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 const a=await files.upload('live',{by:'you',code,kind:'production',name:'a.xlsx',data:b64(makeXlsx([{name:'S',rows:revit.slice(0,2)}]))});
 const b=await files.upload('live',{by:'you',code,kind:'production',name:'b.xlsx',data:b64(makeXlsx([{name:'S',rows:revit}]))});
 const oldA=(await files.list('live',code)).files.find(f=>f.id===a.id);
 await assert.rejects(files.setStatus('live',{by:'you',id:b.id,status:'inactive',version:b.version}),/active file/);
 await assert.rejects(files.setStatus('live',{by:'you',id:a.id,status:'active',version:a.version}),e=>e.status===409,'a stale version is refused');
 const now=await files.setStatus('live',{by:'vadym',id:a.id,status:'active',version:oldA.version});assert.equal(now.status,'active');
 const list=(await files.list('live',code)).files;assert.deepEqual(list.map(f=>f.status).sort(),['active','outdated']);
 const bNow=list.find(f=>f.id===b.id);await files.setStatus('live',{by:'you',id:b.id,status:'inactive',version:bNow.version});
 const aNow=(await files.list('live',code)).files.find(f=>f.id===a.id);
 await assert.rejects(files.remove('live',{by:'you',id:a.id,version:aNow.version}),/active file/);
 const bLast=(await files.list('live',code)).files.find(f=>f.id===b.id);await files.remove('live',{by:'you',id:b.id,version:bLast.version});
 await files.remove('live',{by:'you',id:a.id,version:aNow.version});assert.equal((await files.list('live',code)).files.length,0,'the last file can go');
});

test('the files block lists both kinds; Viewers see no add / status / remove controls; names are escaped',()=>{
 const result={kinds:{production:'Production',plates:'Plates'},files:[{id:1,kind:'production',name:'<b>x</b>.xlsx',size:2048,rows:4,status:'active',uploadedBy:'you',uploadedAt:'2026-12-05T10:00:00Z',version:1,summary:{marks:4,categories:[{name:'TEE',count:2}]}}]};
 const edit=elementFilesHtml(result,{canEdit:true}),view=elementFilesHtml(result,{canEdit:false});
 assert.match(edit,/data-xl-upload="production"/);assert.match(edit,/data-xl-upload="plates"/);assert.match(edit,/data-xl-status="1"/);assert.match(edit,/Active: 4 rows · 4 marks · TEE 2/);
 assert.doesNotMatch(view,/data-xl-upload|data-xl-status|data-xl-remove/);assert.match(view,/No file yet/);
 assert.doesNotMatch(edit,/<b>x<\/b>/);assert.match(edit,/&lt;b&gt;x&lt;\/b&gt;\.xlsx/);
});

test('register: Excel rows with mark history, PDFs from ~Production and OVV ticks (409 on a stale tick, logged)',async t=>{
 const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];if(!code)return t.skip('no project in the fixture catalog');
 const root=await mkdtemp(join(tmpdir(),'ceg-register-'));
 try{
  await mkdir(join(root,code+' Test','~Production','TEE','Drawn'),{recursive:true});await writeFile(join(root,code+' Test','~Production','TEE','Drawn','T-002_OVV.pdf'),'%PDF');
  const files=createElementFiles(s,{projectsRoot:root});
  assert.equal((await files.register('live',code)).file,null,'no Production Excel yet');
  await files.upload('live',{by:'you',code,kind:'production',name:'a.xlsx',data:b64(makeXlsx([{name:'S',rows:[revit[0],[' TEE','DT-138',1,1,'','','',1],revit[2]]}]))});
  await files.upload('live',{by:'you',code,kind:'production',name:'b.xlsx',data:b64(makeXlsx([{name:'S',rows:revit}]))});
  const r=await files.register('live',code);
  assert.equal(r.file.name,'b.xlsx');assert.equal(r.drawings.available,true);
  const t1=r.rows.find(x=>x.mark==='T-001'),t2=r.rows.find(x=>x.mark==='T-002');
  assert.deepEqual(t1.history,['DT-138','T-001']);assert.equal(t1.pdf,null);
  assert.equal(t2.pdf.status,'drawn');assert.equal(t2.pdf.locations[0].path,'TEE/Drawn/T-002_OVV.pdf');
  assert.equal((await files.pdf('live',code,'TEE/Drawn/T-002_OVV.pdf')).name,'T-002_OVV.pdf');
  await assert.rejects(files.pdf('live',code,'../x.pdf'),e=>e.status===400);
  const on=await files.setFlag('live',{by:'master',code,element:'T-001',flag:'ovv',on:true,version:0});assert.equal(on.version,1);
  await assert.rejects(files.setFlag('live',{by:'you',code,element:'T-001',flag:'ovv',on:false,version:0}),e=>e.status===409);
  await assert.rejects(files.setFlag('live',{by:'you',code,element:'T-001',flag:'other',on:true}),/Unknown tick/);
  assert.deepEqual((({on,by,version})=>({on,by,version}))((await files.register('live',code)).flags['T-001'].ovv),{on:true,by:'master',version:1});
  await files.setFlag('live',{by:'you',code,element:'T-001',flag:'ovv',on:false,version:1});
  assert.equal((await files.register('live',code)).flags['T-001'].ovv.on,false);
  const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(x=>x.message).join('\n');
  assert.match(log,/master ticked OVV checked on T-001/);assert.match(log,/you cleared OVV checked on T-001/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('moves: preview, move (logged, one batch), list of recent moves, move back; Admin only by route',async t=>{
 const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{existsSync}=await import('node:fs');
 const {requiredRole}=await import('../auth.mjs');
 for(const p of ['/api/element-files/move','/api/element-files/move-preview','/api/element-files/move-undo','/api/element-files/moves','/api/element-files/move-folders'])assert.equal(requiredRole('POST',p),'Admin',p);
 assert.equal(requiredRole('GET','/api/element-files/register'),'Viewer');assert.equal(requiredRole('POST','/api/element-files/flag'),'Planner');
 const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];if(!code)return t.skip('no project in the fixture catalog');
 const root=await mkdtemp(join(tmpdir(),'ceg-moves-'));
 try{
  const prod=join(root,code+' Test','~Production');await mkdir(join(prod,'TEE','Drawn'),{recursive:true});await mkdir(join(prod,'TEE','In USA'),{recursive:true});
  await writeFile(join(prod,'TEE','Drawn','T-001.pdf'),'%PDF');await writeFile(join(prod,'TEE','Drawn','T-002.pdf'),'%PDF');
  const files=createElementFiles(s,{projectsRoot:root});
  assert.deepEqual((await files.moveFolders('live',code)).targets,['Drawn','In USA']);
  const pre=await files.movePreview('live',{code,paths:['TEE/Drawn/T-001.pdf'],target:'In USA'});assert.equal(pre.moves[0].status,'ok');
  assert.equal(existsSync(join(prod,'TEE','Drawn','T-001.pdf')),true,'a preview moves nothing');
  const r=await files.move('live',{by:'you',code,paths:['TEE/Drawn/T-001.pdf','TEE/Drawn/T-002.pdf'],target:'In USA'});
  assert.equal(r.moved,2);assert.ok(r.batch);assert.equal(existsSync(join(prod,'TEE','In USA','T-002.pdf')),true);
  const list=await files.moves('live',code);assert.equal(list.batches.length,1);assert.equal(list.batches[0].files.length,2);assert.equal(list.batches[0].by,'you');
  const back=await files.moveUndo('live',{by:'master',code,batch:r.batch});assert.equal(back.moved,2);
  assert.equal(existsSync(join(prod,'TEE','Drawn','T-001.pdf')),true);assert.equal(existsSync(join(prod,'TEE','In USA','T-001.pdf')),false);
  await assert.rejects(files.moveUndo('live',{by:'master',code,batch:r.batch}),e=>e.status===409);
  assert.equal((await files.moves('live',code)).batches[0].undoneBy,'master');
  await assert.rejects(files.movePreview('live',{code,paths:[],target:'In USA'}),/Choose the PDFs/);
  const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(x=>x.message).join('\n');
  assert.match(log,/you moved 2 drawing PDFs to “In USA”: TEE\/Drawn\/T-001\.pdf → TEE\/In USA\/T-001\.pdf/);assert.match(log,/master moved 2 of 2 drawing PDFs back/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('status switch: a PDF moves to the folder of a stage; a same-named PDF is replaced only when asked, kept in Void and brought back by Move back',async t=>{
 const {mkdtemp,mkdir,writeFile,readFile,rm,readdir}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{existsSync}=await import('node:fs');
 const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];if(!code)return t.skip('no project in the fixture catalog');
 const root=await mkdtemp(join(tmpdir(),'ceg-switch-'));
 try{
  const prod=join(root,code+' Test','~Production');for(const d of ['Drawn','Drawn/Ready','In USA','JU DTs'])await mkdir(join(prod,'TEE',...d.split('/')),{recursive:true});
  await writeFile(join(prod,'TEE','Drawn','T-001.pdf'),'%PDF new 1');await writeFile(join(prod,'TEE','Drawn','T-002.pdf'),'%PDF new 2');await writeFile(join(prod,'TEE','In USA','T-002.pdf'),'%PDF old 2');
  const files=createElementFiles(s,{projectsRoot:root});
  const items=[{path:'TEE/Drawn/T-001.pdf',target:'stage:ready'},{path:'TEE/Drawn/T-002.pdf',target:'stage:inusa'}];
  const pre=await files.movePreview('live',{code,items});assert.deepEqual(pre.moves.map(m=>m.status),['ok','exists']);assert.ok(pre.moves[1].toInfo);
  const kept=await files.move('live',{by:'you',code,items});assert.equal(kept.moved,1,'without replace the same-named PDF stays');
  assert.equal(await readFile(join(prod,'TEE','In USA','T-002.pdf'),'utf8'),'%PDF old 2');assert.equal(existsSync(join(prod,'TEE','Drawn','Ready','T-001.pdf')),true);
  const r=await files.move('live',{by:'you',code,items:[{path:'TEE/Drawn/T-002.pdf',target:'stage:inusa',replace:true}]});
  assert.equal(r.moves[0].status,'replaced');assert.equal(await readFile(join(prod,'TEE','In USA','T-002.pdf'),'utf8'),'%PDF new 2');
  const voided=await readdir(join(prod,'TEE','In USA','Void'));assert.equal(voided.length,1);assert.match(voided[0],/^T-002 \(replaced .+\)\.pdf$/);
  const back=await files.moveUndo('live',{by:'master',code,batch:r.batch});assert.equal(back.moved,2,'the new one and the replaced one');
  assert.equal(await readFile(join(prod,'TEE','In USA','T-002.pdf'),'utf8'),'%PDF old 2');assert.equal(await readFile(join(prod,'TEE','Drawn','T-002.pdf'),'utf8'),'%PDF new 2');
  const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(x=>x.message).join('\n');
  assert.match(log,/TEE\/Drawn\/T-002\.pdf → TEE\/In USA\/T-002\.pdf \(replaced; the old one kept as TEE\/In USA\/Void\/T-002 \(replaced /);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('project folders: full paths only, one per line, repeats and blanks dropped, at most 10',async()=>{
 const {parseProjectFolders}=await import('../public/element-files.js');
 const r=parseProjectFolders('Z:\\01) Projects in Progress\\\n\n\\\\server\\data\\02) Finished Projects\nz:\\01) projects in progress\n"/mnt/projects"\nrelative\\folder\nC:\\a\\..\\b');
 assert.deepEqual(r.folders,['Z:\\01) Projects in Progress','\\\\server\\data\\02) Finished Projects','/mnt/projects']);
 assert.equal(r.errors.length,2);assert.match(r.errors[0],/full path/);assert.match(r.errors[1],/\.\./);
 assert.match(parseProjectFolders(Array.from({length:11},(_,i)=>'Z:\\p'+i)).errors[0],/At most 10/);
});

test('project folders: an Admin sets them in the app (logged, 409 on a stale version); the server setting wins; PDFs are found there',async t=>{
 const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const {requiredRole}=await import('../auth.mjs');
 for(const m of ['GET','POST'])assert.equal(requiredRole(m,'/api/element-files/project-folders'),'Admin');
 const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];if(!code)return t.skip('no project in the fixture catalog');
 const base=await mkdtemp(join(tmpdir(),'ceg-folders-'));
 const saved=process.env.CEG_DRAWINGS_ROOT;delete process.env.CEG_DRAWINGS_ROOT;
 try{
  const progress=join(base,'01) Projects in Progress'),finished=join(base,'02) Finished Projects');
  await mkdir(join(finished,code+' Test','~Production','TEE','Drawn'),{recursive:true});await mkdir(progress,{recursive:true});
  await writeFile(join(finished,code+' Test','~Production','TEE','Drawn','T-001.pdf'),'%PDF');
  const files=createElementFiles(s);
  const first=await files.projectFolders();assert.equal(first.source,'default');assert.equal(first.version,0);
  const r=await files.saveProjectFolders({by:'you',folders:[progress,join(base,'missing'),finished],version:0});
  assert.equal(r.source,'saved');assert.equal(r.version,1);assert.equal(r.updatedBy,'you');
  assert.deepEqual(r.folders.map(f=>f.ok),[true,false,true],'each folder: found or not');
  assert.equal((await files.drawings(code)).dir,join(finished,code+' Test','~Production'),'a project in the second folder is found');
  await assert.rejects(files.saveProjectFolders({by:'master',folders:[progress],version:0}),e=>e.status===409);
  await assert.rejects(files.saveProjectFolders({by:'you',folders:['relative'],version:1}),/full path/);
  await assert.rejects(files.saveProjectFolders({by:'you',folders:[],version:1}),/at least one/);
  const log=(await s.db.all("SELECT message FROM events WHERE kind='settings' ORDER BY id")).map(x=>x.message).join('\n');
  assert.match(log,/you set the project folders for drawing PDFs: .*01\) Projects in Progress.*02\) Finished Projects \(were: /);
  const fixed=createElementFiles(s,{projectsRoot:progress});const f=await fixed.projectFolders();
  assert.equal(f.source,'server');assert.deepEqual(f.folders.map(x=>x.path),[progress],'the server setting wins');
  await assert.rejects(fixed.saveProjectFolders({by:'you',folders:[finished],version:1}),e=>e.status===409&&/server/.test(e.message));
 }finally{if(saved!==undefined)process.env.CEG_DRAWINGS_ROOT=saved;await rm(base,{recursive:true,force:true});}
});
