// Excel files of the element register: our own .xlsx reader, heading rules (the usual spellings from Revit /
// Product Schedule files), Production vs Plates, Active / Outdated / Inactive, duplicates, download, audit.
import {notesOf} from '../element-notes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateRawSync} from 'node:zlib';
import {newStore,seedPeople} from './fixtures.mjs';
import {readWorkbook,unzip} from '../xlsx.mjs';
import {parseElementSheet,parseElementWorkbook,canonicalHeader,summarizeRows,excelDate,scheduleDates,pidKey,matchScheduleDates,isPartialFile,mergeRows} from '../public/element-files.js';
import {createElementFiles,ticketMessages,ticketDone,assignmentKey,platesOnly} from '../element-files.mjs';
import {createPeople} from '../people.mjs';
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

// The customer's schedule (Samsung "Shop Card Schedule by PID"): Content.* headings, Excel day numbers, a date by control number.
const shopCards=[['Content.CONTROL_MARK','Content.CONTROL_NUMBER','PID','Content.Family','Shop Card to L/T','STATUS'],['C48-1001','FAB-01-29-0524',524,'COLUMN',46332,'ISSUED'],['C48-1001','FAB-01-28-0522',522,'COLUMN','11/13/2026',''],['C48-1042','fab-01-49-0562 ',562,'COLUMN','',''],['','','','','','']];

test('Schedule: dates by control number from Excel day numbers or written dates; Content.* headings read by their last part',()=>{
 for(const [v,d] of [[46332,'2026-11-06'],['46332.5','2026-11-06'],['11/13/2026','2026-11-13'],['2027-06-11','2027-06-11'],['2/30/2027',''],['TBD',''],['',''],[12,'']])assert.equal(excelDate(v),d,String(v));
 assert.equal(canonicalHeader('Content.CONTROL_NUMBER'),'controlNo');assert.equal(canonicalHeader('Content.CONTROL_MARK'),'mark');assert.equal(canonicalHeader('CONTROL NO.'),'controlNo');
 const p=parseElementWorkbook(readWorkbook(makeXlsx([{name:'PID List',rows:shopCards}])),'schedule');
 assert.deepEqual(p.rows,[{category:'2026-11',mark:'C48-1001',controlNo:'FAB-01-29-0524',date:'2026-11-06'},{category:'2026-11',mark:'C48-1001',controlNo:'FAB-01-28-0522',date:'2026-11-13'},{category:'No date',mark:'C48-1042',controlNo:'fab-01-49-0562',date:''}]);
 assert.deepEqual(p.columns.find(c=>c.field==='date'),{header:'Shop Card to L/T',field:'date'});
 assert.throws(()=>parseElementSheet([['MARK','Shop Card to L/T'],['A',46332]],'schedule'),/no readable CONTROL NO/);
 assert.throws(()=>parseElementSheet([['CONTROL NO.','STATUS'],['A','x']],'schedule'),/no date column/);
 const was=scheduleDates([{controlNo:'A',date:'2026-12-01'},{controlNo:'b',date:'2026-12-05'},{controlNo:'C',date:'2027-01-01'}],[{controlNo:'A',date:'2026-11-20'},{controlNo:'B',date:'2026-12-05'}]);
 assert.deepEqual(was,{A:{date:'2026-12-01',was:'2026-11-20'},B:{date:'2026-12-05'},C:{date:'2027-01-01'}},'was only when the date moved; a new control number has none');
});

test('schedule dates match the list by group and PID when the two files write the control number differently',()=>{
 assert.equal(pidKey('FAB-03A-28-02116'),'FAB#2116');assert.equal(pidKey(' fab-03-28-2116 '),'FAB#2116');
 assert.equal(pidKey('SUE-03-69-0637'),'SUE#637');assert.equal(pidKey('A'),null);assert.equal(pidKey('FAB-03-X'),null);
 const dates={'FAB-03A-28-02116':{date:'2026-12-17',location:'Tindall-MS'},'FAB-02A-27-02205':{date:'2026-12-20'},'SUE-01-69-0857':{date:'2026-12-10'},'SUW-01-01-0001':{date:'2027-01-05'},'XYZ-9':{date:'2027-01-06'}};
 const m=matchScheduleDates(dates,['FAB-03-28-02116','FAB-02A-26-02205','SUE-01-69-0857','SUE-01-01-0001','']);
 assert.deepEqual(m['FAB-03-28-02116'],{date:'2026-12-17',location:'Tindall-MS',scheduleNo:'FAB-03A-28-02116'},'the letter A differs');
 assert.deepEqual(m['FAB-02A-26-02205'],{date:'2026-12-20',scheduleNo:'FAB-02A-27-02205'},'the grid number differs');
 assert.deepEqual(m['SUE-01-69-0857'],{date:'2026-12-10'},'an exact number is taken as it is');
 assert.equal(m['SUE-01-01-0001'],undefined,'another group with the same PID is not matched');
 assert.ok(!m['FAB-03A-28-02116']&&!m['FAB-02A-27-02205'],'a matched number moves to the list number');
 assert.ok(m['SUW-01-01-0001']&&m['XYZ-9'],'numbers the list does not have stay, to be counted');
 const twice=matchScheduleDates({'FAB-03A-28-02116':{date:'2026-12-17'},'FAB-04-28-02116':{date:'2026-12-18'}},['FAB-03-28-02116']);
 assert.equal(twice['FAB-03-28-02116'],undefined,'two schedule numbers with one PID: no guess');
 const taken=matchScheduleDates({'FAB-03A-28-02116':{date:'2026-12-17'}},['FAB-03-28-02116','FAB-03A-28-02116']);
 assert.equal(taken['FAB-03-28-02116'],undefined,'a schedule number the list has itself is not given to another');
});

test('register: the Active Schedule gives each control number its date and the one before when it moved; no Schedule, no dates',async t=>{
 const {files,code}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 await files.upload('live',{by:'you',code,kind:'production',name:'marks.xlsx',data:b64(makeXlsx([{name:'S',rows:markList}]))});
 assert.equal((await files.register('live',code)).schedule,null);
 const rows=[shopCards[0],['C48-1207GL','FAB-01-26-0359',359,'COLUMN',46350,'']];
 const first=await files.upload('live',{by:'you',code,kind:'schedule',name:'Shop Card Schedule 1.xlsx',data:b64(makeXlsx([{name:'PID List',rows}]))});
 assert.deepEqual([first.status,first.rows],['active',1]);
 assert.deepEqual((await files.register('live',code)).schedule,{file:{id:first.id,name:'Shop Card Schedule 1.xlsx'},label:'Shop Card to L/T',extras:[],dates:{'FAB-01-26-0359':{date:'2026-11-24'}}});
 await files.upload('live',{by:'you',code,kind:'schedule',name:'Shop Card Schedule 2.xlsx',data:b64(makeXlsx([{name:'PID List',rows:[rows[0],['C48-1207GL','FAB-01-26-0359',359,'COLUMN',46364,'']]}]))});
 const r=await files.register('live',code);
 assert.deepEqual(r.schedule.dates['FAB-01-26-0359'],{date:'2026-12-08',was:'2026-11-24'});assert.equal(r.file.name,'marks.xlsx','the Production file stays the element list');
 await files.upload('live',{by:'you',code,kind:'schedule',name:'Shop Card Schedule 3.xlsx',data:b64(makeXlsx([{name:'PID List',rows:[rows[0],['C48-1207GL','FAB-01A-26-0359',359,'COLUMN',46370,'']]}]))});
 assert.deepEqual((await files.register('live',code)).schedule.dates['FAB-01-26-0359'],{date:'2026-12-14',scheduleNo:'FAB-01A-26-0359'},'written with A in the schedule: matched by PID');
 await assert.rejects(files.upload('live',{by:'you',code,kind:'schedule',name:'marks.xlsx',data:b64(makeXlsx([{name:'S',rows:revit}]))}),/no date column/);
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
  // On hold: per control number, several at once (a whole type or mark), all or nothing on a conflict, one log line.
  const held=await files.setFlags('live',{by:'you',code,flag:'hold',on:true,note:'Waiting for RFI 21',label:'TEE',items:[{element:'C-1',mark:'T-001',version:0},{element:'mark:T-002',version:0},{element:'C-1',version:0}]});
  assert.equal(held.changed,2);assert.deepEqual(held.items.map(x=>[x.element,x.on,x.version]),[['C-1',true,1],['mark:T-002',true,1]]);
  await assert.rejects(files.setFlags('live',{by:'me',code,flag:'hold',on:false,items:[{element:'C-1',version:1},{element:'mark:T-002',version:0}]}),e=>e.status===409);
  assert.equal((await files.register('live',code)).flags['C-1'].hold.on,true,'nothing changed by the refused call');
  const again=await files.setFlags('live',{by:'me',code,flag:'hold',on:true,note:'again',items:[{element:'C-1',version:1}]});assert.equal(again.changed,0,'already on hold');
  await files.setFlags('live',{by:'me',code,flag:'hold',on:false,items:[{element:'C-1',mark:'T-001',version:1},{element:'mark:T-002',version:1}]});
  await assert.rejects(files.setFlags('live',{by:'me',code,flag:'hold',on:true,note:' ',items:[{element:'C-1',version:2}]}),/why it is on hold/);await assert.rejects(files.setFlag('live',{by:'me',code,element:'C-1',flag:'hold',on:true,version:2}),/reason/);
  const said=await notesOf(s.db,code);assert.deepEqual(said['T-001'].list.map(n=>[n.kind,n.text]),[['hold','⏸ On hold · Waiting for RFI 21 · C-1'],['release','▶ Off hold · C-1']],'setting it again while on hold adds nothing');assert.equal(said['T-002'].list[0].text,'⏸ On hold · Waiting for RFI 21');
  const f=(await files.register('live',code)).flags;assert.equal(f['C-1'].hold.on,false);assert.equal(f['mark:T-002'].hold.version,2);
  await assert.rejects(files.setFlags('live',{by:'me',code,flag:'hold',on:true,items:[]}),/Choose an element/);
  const log2=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(x=>x.message).join('\n');
  assert.match(log2,/you set On hold on 2 element\(s\) of TEE: C-1, T-002/);assert.match(log2,/me cleared On hold on 2 element/);
  // OVV checked per control number: ticking one row of a mark leaves the other control numbers of that mark alone.
  await files.setFlag('live',{by:'me',code,element:'T-001',flag:'ovv',on:true,version:2});
  const one=await files.setFlags('live',{by:'me',code,flag:'ovv',on:true,label:'T-001 · C-1',items:[{element:'C-1',version:0}]});
  assert.deepEqual(one.items.map(x=>[x.element,x.on]),[['C-1',true]]);
  const off=await files.setFlags('live',{by:'me',code,flag:'ovv',on:false,label:'T-001 · C-2',items:[{element:'C-2',version:0}]});
  assert.equal(off.changed,1,'clearing a control number under an older tick on the mark is kept as its own record');
  const f2=(await files.register('live',code)).flags;assert.equal(f2['C-1'].ovv.on,true);assert.equal(f2['C-2'].ovv.on,false);assert.equal(f2['T-001'].ovv.on,true,'the mark tick is not changed');
 }finally{await rm(root,{recursive:true,force:true});}
});

test('register: plates come from the Active Plates Excel, their PDFs only from the plates folder of ~Production',async t=>{
 const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 assert.deepEqual(platesOnly([{category:'~Plates'},{category:'10-Plates'},{category:'Plate'},{category:'2-Beams PLB'},{category:'TEE'}]).map(f=>f.category),['~Plates','10-Plates','Plate']);
 const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];if(!code)return t.skip('no project in the fixture catalog');
 const root=await mkdtemp(join(tmpdir(),'ceg-plates-'));
 try{const prod=join(root,code+' Test','~Production');
  await mkdir(join(prod,'~Plates','JU Plates'),{recursive:true});await mkdir(join(prod,'~Plates','Drawn','FOR ERECTION'),{recursive:true});await mkdir(join(prod,'TEE','Drawn'),{recursive:true});
  await writeFile(join(prod,'~Plates','JU Plates','SFX600.pdf'),'%PDF');await writeFile(join(prod,'~Plates','Drawn','FOR ERECTION','SFX600.pdf'),'%PDF');await writeFile(join(prod,'TEE','Drawn','INX057 T-001.pdf'),'%PDF');
  const files=createElementFiles(s,{projectsRoot:root});
  await files.upload('live',{by:'you',code,kind:'production',name:'a.xlsx',data:b64(makeXlsx([{name:'S',rows:revit}]))});
  assert.equal((await files.register('live',code)).plates,null,'no Plates Excel, no plates');
  await files.upload('live',{by:'you',code,kind:'plates',name:'PLATES.xlsx',data:b64(makeXlsx([{name:'ALL PLATES',rows:plates}]))});
  const r=await files.register('live',code);
  assert.deepEqual([r.plates.file.name,r.plates.folder,r.plates.rows.length],['PLATES.xlsx','~Plates',2]);
  const sfx=r.plates.rows.find(x=>x.mark==='SFX600'),inx=r.plates.rows.find(x=>x.mark==='INX057');
  assert.equal(sfx.pdf.status,'jobuse');assert.deepEqual(sfx.pdf.locations.map(l=>l.path).sort(),['~Plates/Drawn/FOR ERECTION/SFX600.pdf','~Plates/JU Plates/SFX600.pdf']);
  assert.deepEqual([sfx.description,sfx.category,sfx.extra.Checked],['PL 1/2"x2\'-7 7/8" & bent','Formliner','JAO']);
  assert.equal(inx.pdf,null,'a construction drawing that names the plate is not its PDF');
 }finally{await rm(root,{recursive:true,force:true});}
});

test('moves: preview, move (logged, one batch), list of recent moves, move back; Admin only by route',async t=>{
 const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{existsSync}=await import('node:fs');
 const {requiredRole}=await import('../auth.mjs');
 for(const p of ['/api/element-files/move','/api/element-files/move-preview','/api/element-files/move-undo','/api/element-files/moves','/api/element-files/move-folders'])assert.equal(requiredRole('POST',p),'Admin',p);
 assert.equal(requiredRole('GET','/api/element-files/register'),'Viewer');assert.equal(requiredRole('POST','/api/element-files/flag'),'Planner');assert.equal(requiredRole('POST','/api/element-files/flags'),'Planner');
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
  // A PDF added on the share: the cached scan does not see it, a fresh one (Sources) does, at most every 2 s.
  const count=async o=>(await files.drawings(code,o)).files.length,before=await count();
  await writeFile(join(finished,code+' Test','~Production','TEE','Drawn','T-002.pdf'),'%PDF');
  assert.equal(await count(),before,'cached for a minute');assert.equal(await count({fresh:true}),before,'not again within 2 s');
  await new Promise(r=>setTimeout(r,2100));assert.equal(await count({fresh:true}),before+1,'Sources reads the folders again');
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

test('modellers: anyone assigns one control number or a whole group, 409 on a stale screen, logged; tickets leave once drawn',async t=>{
 const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];if(!code)return t.skip('no project in the fixture catalog');
 const people=createPeople(s),list=await people.list(),you=list.find(p=>p.name==='You').id,master=list.find(p=>p.name==='Master').id,vadym=list.find(p=>p.name==='Vadym').id;
 const root=await mkdtemp(join(tmpdir(),'ceg-assign-'));
 try{
  const files=createElementFiles(s,{projectsRoot:root,people});
  const rows=[['Family','TYPE','CONTROL_MARK','CONTROL_NUMBER'],['PG','PG-02','RG-3500','C-1'],['PG','PG-02','RG-3500','C-2'],['PG','PG-02','RG-3084','C-3'],['PG','PG-04','RG-4001','']];
  await files.upload('live',{by:you,code,kind:'production',name:'p.xlsx',data:b64(makeXlsx([{name:'S',rows}]))});
  assert.equal(assignmentKey('RG-4001',''),'mark:RG-4001');assert.equal(assignmentKey('RG-3500','C-1'),'C-1');
  // A whole type: three control numbers to Master.
  const group=[{key:'C-1',mark:'RG-3500'},{key:'C-2',mark:'RG-3500'},{key:'C-3',mark:'RG-3084'}];
  const a=await files.assign('live',{by:you,code,items:group,to:master});
  assert.equal(a.to,master);assert.deepEqual(a.changed.map(c=>[c.key,c.before]),[['C-1',null],['C-2',null],['C-3',null]]);
  let as=(await files.register('live',code)).assignments;assert.equal(as['C-1'].to,master);assert.equal(as['C-1'].toName,'Master');assert.equal(as['C-3'].version,1);
  // The same screen again (version 0) is refused as a whole; nothing changes.
  await assert.rejects(files.assign('live',{by:vadym,code,items:[{key:'C-1',mark:'RG-3500'}],to:vadym}),e=>e.status===409);
  assert.equal((await files.assignments(code))['C-1'].to,master);
  await assert.rejects(files.assign('live',{by:you,code,items:[{key:'C-1',mark:'RG-3500',version:1}],to:'nobody-here'}),/Choose a person/);
  // One control number to Vadym; a row without a control number by its mark; then cleared.
  const b=await files.assign('live',{by:vadym,code,items:[{key:'C-2',mark:'RG-3500',version:1},{key:'mark:RG-4001',mark:'RG-4001'}],to:vadym});
  assert.deepEqual(b.changed.map(c=>c.before),[master,null]);
  // Tickets: Master has RG-3500 (C-1) and RG-3084 (C-3), with type and category from the Excel.
  let tk=await files.tickets('live',master);
  assert.deepEqual(tk.tickets.map(x=>[x.mark,x.type,x.category,x.count,x.byName]),[['RG-3084','PG-02','PG',1,'You'],['RG-3500','PG-02','PG',1,'You']]);assert.equal(tk.done,0);
  // A PDF in a stage folder, or Drawn in Zoho, takes the mark off the list.
  await mkdir(join(root,code+' Test','~Production','PG','Drawn'),{recursive:true});await writeFile(join(root,code+' Test','~Production','PG','Drawn','RG-3084.pdf'),'%PDF');
  tk=await createElementFiles(s,{projectsRoot:root,people}).tickets('live',master,{zohoDrawn:async()=>new Set(['RG3500'])});
  assert.deepEqual(tk.tickets,[]);assert.equal(tk.done,2);
  await files.assign('live',{by:you,code,items:[{key:'mark:RG-4001',mark:'RG-4001',version:1}],to:''});
  assert.equal((await files.assignments(code))['mark:RG-4001'],undefined);
  const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(x=>x.message).join('\n');
  assert.match(log,new RegExp(`${you} assigned ${master} as modeller of 3 control number\\(s\\): RG-3500, RG-3084`));assert.match(log,/removed the modeller of 1 control number\(s\): RG-4001/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('ticket messages: the new modeller and whoever lost some, never the person who did it; done = drawn PDF or Zoho',()=>{
 const changed=[{key:'C-1',mark:'RG-3500',before:null},{key:'C-2',mark:'RG-3500',before:'kos'},{key:'C-3',mark:'RG-3084',before:'me'}];
 const m=ticketMessages({by:'me',code:'26545',project:'Samsung',label:'Type PG-02',to:'pol',changed});
 assert.deepEqual(m.map(x=>x.person),['pol','kos']);
 assert.match(m[0].text,/^📌 New ticket: 26545 · Samsung — Type PG-02\nRG-3500, RG-3084 \(3 control no\.\)/);assert.match(m[1].text,/✖ Ticket taken off you: .*\nRG-3500 \(1 control no\.\)/);
 assert.deepEqual(ticketMessages({by:'pol',code:'1',to:'pol',changed}).map(x=>x.person),['kos','me'],'assigning yourself sends you nothing');
 assert.ok(m.every(x=>x.title&&x.body&&!x.body.includes('\n')),'each has a short title and body for the pop-up');
 assert.equal(ticketDone(null,false),false);assert.equal(ticketDone({status:'onhold'},false),false);assert.equal(ticketDone({status:'folder'},false),false);
 assert.equal(ticketDone({status:'drawn'},false),true);assert.equal(ticketDone(null,true),true);
});

test('Schedule: Location (plant) and Product Code beside the date, also for a file added before they were read',async t=>{
 const rows=[['Content.CONTROL_MARK','Content.CONTROL_NUMBER','Shop Card to L/T','Content.Location','Product Code'],['C48-1001','FAB-01-29-0524',46332,'Lithko',999],['C48-1042','FAB-01-49-0562',46340,'',''],];
 const p=parseElementWorkbook(readWorkbook(makeXlsx([{name:'PID List',rows}])),'schedule');
 assert.deepEqual(p.rows[0],{category:'2026-11',mark:'C48-1001',controlNo:'FAB-01-29-0524',date:'2026-11-06',location:'Lithko',productCode:'999'});
 assert.deepEqual(scheduleDates(p.rows,null),{'FAB-01-29-0524':{date:'2026-11-06',location:'Lithko',productCode:'999'},'FAB-01-49-0562':{date:'2026-11-14'}},'empty ones are left out');
 const {files,code,s}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 const up=await files.upload('live',{by:'you',code,kind:'schedule',name:'Shop Card Schedule.xlsx',data:b64(makeXlsx([{name:'PID List',rows}]))});
 // As a file stored by the version that read only the date.
 await s.db.run('UPDATE element_files SET rows_json=?,columns_json=? WHERE id=?',JSON.stringify(p.rows.map(({location,productCode,...r})=>r)),'[]',up.id);
 const sch=(await createElementFiles(s).register('live',code)).schedule;
 assert.deepEqual(sch.extras,[{field:'location',label:'Location'},{field:'productCode',label:'Product Code'}]);
 assert.equal(sch.dates['FAB-01-29-0524'].location,'Lithko');
});

test('Schedule: Mix Design is read like Product Code, and only when the file has it',async t=>{
 const rows=[['Content.CONTROL_MARK','Content.CONTROL_NUMBER','Content.Location','Product Code','Mix Design','Shop Card to L/T'],['RB-3059','SUW-02A-12-0870','Lithko',999,'Mix #2',46373],['RB-3537','SUW-02A-08-01536','Tindall-INFRA',831,'CHN685',46372]];
 const p=parseElementWorkbook(readWorkbook(makeXlsx([{name:'PID List',rows}])),'schedule');
 assert.deepEqual(p.rows.map(r=>[r.productCode,r.mixDesign]),[['999','Mix #2'],['831','CHN685']]);
 const {files,code}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 const add=(name,r)=>files.upload('live',{by:'you',code,kind:'schedule',name,data:b64(makeXlsx([{name:'PID List',rows:r}]))}),schedule=async()=>(await files.register('live',code)).schedule;
 await add('Old.xlsx',rows.map(r=>r.filter((_,i)=>i!==4)));
 assert.deepEqual((await schedule()).extras.map(x=>x.field),['location','productCode'],'no empty column for a file without it');
 await add('New.xlsx',rows);const sch=await schedule();
 assert.deepEqual(sch.extras.at(-1),{field:'mixDesign',label:'Mix Design'});
 assert.equal(sch.dates['SUW-02A-12-0870'].mixDesign,'Mix #2');assert.equal(sch.dates['SUW-02A-12-0870'].was,undefined,'the same date is not a change');
});

test('the list ticks OVV checked per control number, with an older tick on the mark as the fallback',async()=>{
 const src=await (await import('node:fs/promises')).readFile(new URL('../public/elements.js',import.meta.url),'utf8');
 assert.match(src,/const ovvOf=\(r,k\)=>flags\[k\]\?\.ovv\|\|flags\[r\.mark\]\?\.ovv;/);
 assert.match(src,/api\('\/api\/element-files\/flags',\{code,flag:'ovv',on,label:t\.label,items:t\.keys\.map/);
 assert.match(src,/vals:r=>\[ovvOn\(r\)\?'Yes':'No'\],html:r=>tickHtml\(r\)/);
 assert.doesNotMatch(src,/'\/api\/element-files\/flag',\{code,element:m,flag:'ovv'/,'no tick on the whole mark any more');
});

test('the category is the first column whatever it is called (CODE); a MARK first column falls back to a named one',()=>{
 const code=parseElementSheet([['PRODUCT SCHEDULE - ALL'],['CODE','MARK','CONTROL','DEPTH','WIDTH','LENGTH','WEIGHT'],['DOUBLE TEE','DT-001','005','2.50','11.22','60.04','52286']]);
 assert.equal(code.rows[0].category,'DOUBLE TEE');assert.equal(code.columns[0].field,'category');assert.deepEqual(code.rows[0].extra,{});
 const markFirst=parseElementSheet([['MARK','CONTROL NO','FAMILY'],['T-1','1','TEE']]);
 assert.equal(markFirst.rows[0].category,'TEE');
});

test('stored files are read again once with the first-column category; other files and the second run change nothing',async()=>{
 const {s,files,code}=await setup();
 const f=await files.upload('live',{by:'you',code,kind:'production',name:'X_COUNT.xlsx',data:b64(makeXlsx([{name:'S',rows:[['CODE','MARK','CONTROL'],['DOUBLE TEE','DT-001','005']]}]))});
 // As stored by the old rules: no category.
 await s.db.run('UPDATE element_files SET rows_json=? WHERE id=?',JSON.stringify([{category:'',mark:'DT-001',controlNo:'005'}]),f.id);
 assert.equal(await files.reread(),1);
 assert.equal((await files.activeRows(code)).rows[0].category,'DOUBLE TEE');
 assert.equal(await files.reread(),0,'only once');
});

test('BIM Support of a project adds its Plates Excel from the element window, and nothing else',async()=>{
 const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync,writeFileSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{onPostgres}=await import('./fixtures.mjs');
 const dir=mkdtempSync(join(tmpdir(),'ceg-plates-')),port=18773,origin=`http://127.0.0.1:${port}`,file=join(dir,'directory.json'),olena='CEG-UKR\\olena',ivan='CEG-UKR\\ivan',ovv='CEG-UKR\\ovv';
 writeFileSync(file,JSON.stringify({ovv:{name:'Vadym Director',groups:[]},olena:{name:'Olena K',groups:['CEG-One-Users']},ivan:{name:'Ivan E',groups:['CEG-One-Users']}}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CEG_ENV:'test',PORT:String(port),CEG_LISTEN:'127.0.0.1',CEG_DB:join(dir,'p.sqlite'),...(onPostgres?{CEG_DATABASE_URL:'pglite:memory'}:{}),CEG_CONFIG_FILE:join(dir,'config.local.json'),CEG_AUTH:'windows',CEG_WINDOWS_DOMAIN:'CEG-UKR',CEG_ACCESS_GROUP:'CEG-One-Users',CEG_ADMIN_ACCOUNTS:ovv,CEG_WINDOWS_DIRECTORY_FILE:file},stdio:'ignore',windowsHide:true});
 const get=async(path,who)=>(await fetch(origin+path,{headers:{'X-CEG-User':who}})).json();
 const post=async(path,body,who)=>{const r=await fetch(origin+path,{method:'POST',headers:{'X-CEG-User':who,Origin:origin,'Content-Type':'application/json','X-CEG-Token':(await get('/api/state',who)).csrf},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
 const xl=rows=>makeXlsx([{name:'P',rows}]).toString('base64');
 try{
  for(let i=0;i<100;i++){try{await fetch(origin+'/api/health');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  const codes=(await get('/api/state',ovv)).projects.map(p=>p.code),[code,other]=codes;assert.ok(code&&other);
  const addPlates=async(c,who)=>(await get('/api/element-files/people?code='+c,who)).addPlates,up=(c,who,extra={})=>post('/api/element-files/plates-upload',{code:c,name:'PLATES 12-17-26.xlsx',data:xl(plates),...extra},who);
  for(const who of [olena,ivan])await get('/api/dialogs/users',who);
  const id=(await get('/api/dialogs/users',ovv)).find(p=>p.name==='Olena K').id;
  assert.equal(await addPlates(code,olena),false);assert.equal((await up(code,olena)).status,403,'a person who only views projects');
  let chat=(await get('/api/chat/tree',ovv)).groups.find(g=>g.code===code);
  if(!chat){await post('/api/chat/channels',{code},ovv);chat=(await get('/api/chat/tree',ovv)).groups.find(g=>g.code===code);}
  assert.equal((await post('/api/chat/members',{id:chat.id,members:[{id,roles:['BIM Support']}]},olena)).status,403,'nobody gives themselves the role');
  assert.equal((await post('/api/chat/members',{id:chat.id,members:[{id,roles:['Modeller']}]},ovv)).status,200);assert.equal(await addPlates(code,olena),false,'another role');
  assert.equal((await post('/api/chat/members',{id:chat.id,members:[{id,roles:['Modeller','BIM Support']}]},ovv)).status,200);
  assert.equal(await addPlates(code,olena),true);assert.equal(await addPlates(code,ivan),false);assert.equal(await addPlates(other,olena),false,'only in that project');assert.equal(await addPlates(other,ovv),true,'who edits projects');
  const first=await up(code,olena,{kind:'production'});assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.kind,'plates','always the Plates file');assert.equal(first.body.status,'active');
  assert.equal((await up(code,olena)).status,409,'the same file twice');assert.equal((await up(other,olena)).status,403);assert.equal((await up(code,ivan)).status,403);
  assert.equal((await up(code,olena,{name:'PLATES 12-18-26.xlsx',data:xl([...plates,['INX999','NEW','','','V1.0',1,'NMB Sleeve']])})).status,200);
  const files=(await get('/api/element-files?code='+code,ovv)).files;assert.deepEqual(files.map(f=>[f.name,f.status]).sort(),[['PLATES 12-17-26.xlsx','outdated'],['PLATES 12-18-26.xlsx','active']],'the one before is kept');
  const old=files.find(f=>f.status==='outdated');
  for(const [path,b] of [['upload',{code,kind:'production',name:'P.xlsx',data:xl(revit)}],['status',{id:old.id,status:'active',version:old.version}],['delete',{id:old.id,version:old.version}]])assert.equal((await post('/api/element-files/'+path,b,olena)).status,403,path+' stays closed');
 }finally{child.kill();await new Promise(r=>child.exitCode!=null||child.signalCode?r():child.once('exit',r));rmSync(dir,{recursive:true,force:true});}
});

test('Sources: Production and Schedule Excel buttons are only for the administrator, Plates also for BIM Support',async()=>{
 const {readFileSync}=await import('node:fs'),el=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(el,/admin=!!readFile&&isAdmin\(\),addProduction=admin\?addExcel\('production'/);assert.match(el,/addSchedule=admin\?addExcel\('schedule'/);assert.match(el,/addPlates=chatPeople\?\.addPlates&&readFile\?/);
 assert.match(app,/isAdmin:\(\)=>!data\?\.user\|\|data\.user\.role==='Admin'/);assert.match(el,/isAdmin=\(\)=>false/,'without the option nobody sees them');
});

test('Project overview: the counts by PDF of a project with a Production Excel are kept, also while the share is away',async()=>{
 const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const root=mkdtempSync(join(tmpdir(),'ceg-ov-')),s=await newStore();
 try{const [code,other]=(await s.catalog('live')).map(p=>p[0]),prod=join(root,code+' Test','~Production','1-Walls');
  const put=(folder,name)=>{mkdirSync(join(prod,folder),{recursive:true});writeFileSync(join(prod,folder,name),'x');};
  put('Drawn','W-1.pdf');put('UKR Redmarks','W-2.pdf');put('Job use','W-3.pdf');
  const rows=['W-1','W-1','W-2','W-3','W-4'].map((mark,i)=>({mark,controlNo:String(i+1),category:'WALL',extra:{}}));
  await s.db.run('INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,sheet,status,uploaded_by,uploaded_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',code,'production','P.xlsx',1,'x','',JSON.stringify(rows),5,'[]','{}','','active','OVV','2026-12-17T08:00:00Z',1);
  const make=dir=>createElementFiles(s,{projectsRoot:dir,owners:async()=>({})}),files=make(root);
  assert.deepEqual(await files.pdfCounts(),{});await files.register('live',code);await files.register('live',other);
  const want={[code]:{total:4,drawn:3,checked:2,jobUse:1}};assert.deepEqual(await files.pdfCounts(),want,'a project without an Excel stays on Zoho');
  const away=make(join(root,'nowhere'));await away.register('live',code);assert.deepEqual(await away.pdfCounts(),want,'the last numbers stay');
  await s.db.run("UPDATE element_files SET status='inactive'");await files.register('live',code);assert.deepEqual(await files.pdfCounts(),{},'no Excel any more: back to Zoho');
 }finally{await s.db.close();rmSync(root,{recursive:true,force:true});}
});

// A marks-only file (CONTROL_NUMBER + CONTROL_MARK, no Family) changes only the marks of the Active file by control number.
const fullList=[['Family','TYPE','CONTROL_MARK','CONTROL_NUMBER','LENGTH','WEIGHT','SUB WORK'],
 ['48x48 COLUMN','PCC48-B','C-XXX','FAB-01-26-0358',`41' - 10 1/4"`,100400.95,'FAB SUB#5'],
 ['48x48 COLUMN','PCC48-B','C48-1207GL','FAB-01-26-0359',`41' - 10 1/4"`,100400.95,'FAB SUB#5'],
 ['BEAM','IT-1','B-101','FAB-01-26-0400',`30' - 0"`,20000,'FAB SUB#6']];

test('mergeRows: marks change by control number; the rest, unlisted numbers and columns stay; new numbers added',()=>{
 const prev=parseElementSheet(fullList),part=parseElementSheet([['CONTROL_NUMBER','CONTROL_MARK'],['fab-01-26-0358','C48-1307L'],['FAB-01-26-0359','C48-1207GL'],['FAB-01-26-0999','C48-2000'],['','C48-3000']]);
 assert.equal(isPartialFile(part.columns),true);assert.equal(isPartialFile(prev.columns),false);
 const m=mergeRows(part,prev);
 assert.deepEqual([m.changed,m.added,m.kept,m.skipped],[1,1,1,1]);
 assert.deepEqual(m.rows.map(r=>[r.category,r.mark,r.controlNo,r.weight,r.extra['SUB WORK']||'']),[
  ['48x48 COLUMN','C48-1307L','fab-01-26-0358','100400.95','FAB SUB#5'],['48x48 COLUMN','C48-1207GL','FAB-01-26-0359','100400.95','FAB SUB#5'],
  ['BEAM','B-101','FAB-01-26-0400','20000','FAB SUB#6'],['','C48-2000','FAB-01-26-0999','','']]);
 assert.deepEqual(m.columns.map(c=>c.header),prev.columns.map(c=>c.header));
 // A column the small file has replaces that column only; an empty cell clears it.
 const sub=mergeRows(parseElementSheet([['CONTROL_NUMBER','CONTROL_MARK','SUB WORK'],['FAB-01-26-0400','B-101','FAB SUB#7'],['FAB-01-26-0359','C48-1207GL','']]),prev);
 assert.deepEqual(sub.rows.map(r=>r.extra['SUB WORK']||''),['FAB SUB#5','','FAB SUB#7']);
 assert.throws(()=>mergeRows(parseElementSheet([['CONTROL_MARK'],['C-1']]),prev),/needs a CONTROL_NUMBER column/);
});

test('upload: a CSV of control numbers and marks becomes Active with the Family, sizes and submittals of the file before',async t=>{
 const {s,files,code}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 // Without an Active file a CSV is read as it is.
 const lone=await files.upload('live',{by:'you',code,kind:'production',name:'only marks.csv',data:b64(Buffer.from('CONTROL_NUMBER,CONTROL_MARK\nFAB-01-26-0358,C-1\n'))});
 assert.equal(lone.rows,1);await files.remove('live',{by:'you',id:lone.id,version:lone.version});
 await files.upload('live',{by:'you',code,kind:'production',name:'PRODUCT MARK LIST_12-16-26.xlsx',data:b64(makeXlsx([{name:'Лист1',rows:fullList}]))});
 const csv='\ufeffCONTROL_NUMBER;CONTROL_MARK\r\nFAB-01-26-0358;C48-1307L\r\nFAB-01-26-0359;C48-1207GL\r\n';
 const r=await files.upload('live',{by:'you',code,kind:'production',name:'marks 12-19-26.csv',data:b64(Buffer.from(csv))});
 assert.deepEqual([r.status,r.rows,r.merged],['active',3,{changed:1,added:0,kept:1,skipped:0}]);
 const active=await files.activeRows(code);
 assert.deepEqual(active.rows.map(x=>[x.category,x.mark,x.extra['SUB WORK']]),[['48x48 COLUMN','C48-1307L','FAB SUB#5'],['48x48 COLUMN','C48-1207GL','FAB SUB#5'],['BEAM','B-101','FAB SUB#6']]);
 // A CSV saved by Excel in the Windows code page is read too; only Production takes CSV.
 const ansi=Buffer.from([...Buffer.from('CONTROL_NUMBER,CONTROL_MARK,NOTE\nFAB-01-26-0400,B-102,'),0xEF,0xF0,0xE8,0xEC,10]);
 await files.upload('live',{by:'you',code,kind:'production',name:'ansi.csv',data:b64(ansi)});
 assert.equal((await files.activeRows(code)).rows[2].extra.NOTE,'прим');
 await assert.rejects(files.upload('live',{by:'you',code,kind:'schedule',name:'dates.csv',data:b64(Buffer.from('a,b\n1,2'))}),/Choose an Excel file/);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(x=>x.message).join('\n');
 assert.match(log,/changing “PRODUCT MARK LIST_12-16-26\.xlsx” by control number: 1 marks changed, 0 new rows, 1 rows kept/);
});
