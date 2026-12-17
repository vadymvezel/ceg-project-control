// Plates: Checked, Job use and Version from the newest Revit CSV in X_COUNT\PLATES of the project folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,utimesSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {newStore} from './fixtures.mjs';
import {parseCsv,readPlateStatus,withPlateStatus,createPlateStatusReader} from '../plate-status.mjs';
import {createElementFiles} from '../element-files.mjs';

const head='\ufeffMARK,Description,Checked,Job use,Version\r\n';
const csv=head+'SFX616,"PL 1/2""x2\'-7"" (A36), w/(1)PL",OVV/MJK,Yes,V5.0\r\nSFX617,PL,,No,V2.0\r\nTRX115,BAR,,,\r\n';

test('CSV: quotes, commas and line breaks in cells; semicolons and tabs too; a cut off file is refused',()=>{
 assert.deepEqual(parseCsv('a,b\r\n"1,""x""\n2",3\r\n\r\n'),[['a','b'],['1,"x"\n2','3']]);
 assert.deepEqual(parseCsv('a;b\n1,5;2'),[['a','b'],['1,5','2']]);assert.deepEqual(parseCsv('a\tb\n1\t'),[['a','b'],['1','']]);
 assert.throws(()=>parseCsv('a,b\n1,"cut'),/middle of a cell/);
 const s=readPlateStatus(csv);assert.deepEqual(s.columns,['Checked','Job use','Version']);assert.deepEqual(s.marks.get('SFX616'),{Checked:'OVV/MJK','Job use':'Yes',Version:'V5.0'});
 assert.throws(()=>readPlateStatus('Description,Checked\nx,y'),/MARK column/);assert.throws(()=>readPlateStatus('MARK,Description\nx,y'),/MARK column/);assert.throws(()=>readPlateStatus(head),/no marks/);
});

test('status by mark: the CSV wins, empty there is empty; a plate it lacks keeps the Excel; marks only in the CSV follow',()=>{
 const rows=[{mark:'SFX616',count:5,extra:{TYPES:'Embed',Version:'V4.1'}},{mark:'sfx617 ',extra:{CHECKED:'KRM',Version:'V1.0'}},{mark:'WILSON SLEEVE',extra:{Version:'V1.0'}}];
 const r=withPlateStatus(rows,readPlateStatus(csv));
 assert.deepEqual(r.rows.map(x=>x.extra),[{TYPES:'Embed',Version:'V5.0',Checked:'OVV/MJK','Job use':'Yes'},{Version:'V2.0','Job use':'No'},{Version:'V1.0'},{}]);
 assert.deepEqual(r.rows[3],{category:'Only in Revit CSV',mark:'TRX115',controlNo:'',count:null,depth:'',width:'',length:'',weight:'',oldMark:'',description:'BAR',extra:{}});assert.equal(r.added,1);
 assert.equal(r.matched,2);assert.equal(r.missing,1);assert.equal(r.rows[0].count,5);assert.equal(rows[0].extra.Version,'V4.1','the stored rows are not touched');
});

test('the newest CSV of the folder, read again when it changes; a half written or wrong one leaves the last good one',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-ps-')),at=s=>new Date(Date.now()-s*1000),put=(name,text,ago)=>{const f=join(dir,'X_COUNT','PLATES',name);writeFileSync(f,text);utimesSync(f,at(ago),at(ago));};
 try{const read=createPlateStatusReader();assert.equal(await read('1',null),null);assert.equal(await read('1',dir),null,'no folder');
  mkdirSync(join(dir,'X_COUNT','PLATES'),{recursive:true});assert.equal(await read('1',dir),null,'empty folder');
  put('bad.csv','nothing',900);assert.match((await read('1',dir)).error,/MARK column/);
  put('A.csv',csv,600);put('notes.txt','x',1);put('~$B.csv','x',1);assert.equal((await read('1',dir)).file,'A.csv');
  put('A.csv',csv.replace('V5.0','V6.0'),500);assert.equal((await read('1',dir)).marks.get('SFX616').Version,'V6.0');
  put('B.csv',csv.replace('V5.0','V7.0'),0);assert.equal((await read('1',dir)).file,'A.csv','still being written');
  put('B.csv',csv.replace('V5.0','V7.0'),60);assert.equal((await read('1',dir)).marks.get('SFX616').Version,'V7.0');
  put('C.csv','MARK,Version\nSFX616,"cut',30);const r=await read('1',dir);assert.equal(r.file,'B.csv');assert.equal(r.newer.file,'C.csv');assert.match(r.newer.error,/middle of a cell/);
  put('D.csv',Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('MARK\tVersion\r\nSFX616\tV8.0\r\n','utf16le')]),20);assert.equal((await read('1',dir)).marks.get('SFX616').Version,'V8.0','a Unicode text from Excel');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('register: the plates show the status of the CSV and say which file it is; without one the Excel stays',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ceg-psr-')),s=await newStore();
 try{const code=(await s.catalog('live'))[0][0],folder=join(root,code+' Test','X_COUNT','PLATES');
  const add=(kind,rows)=>s.db.run('INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,sheet,status,uploaded_by,uploaded_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',code,kind,kind+'.xlsx',1,kind,'',JSON.stringify(rows),rows.length,'[]','{}','','active','OVV','2026-12-17T08:00:00Z',1);
  await add('production',[{mark:'T-1',controlNo:'1',extra:{}}]);await add('plates',[{mark:'SFX616',count:3,extra:{Version:'V4.1'}},{mark:'WILSON',extra:{}}]);
  const files=createElementFiles(s,{projectsRoot:root,owners:async()=>({})});
  assert.equal((await files.register('live',code)).plates.status,null);
  mkdirSync(folder,{recursive:true});writeFileSync(join(folder,'PLATES VERSION EXPORT.csv'),csv);
  const p=(await files.register('live',code)).plates;assert.deepEqual(p.rows.map(r=>r.mark),['SFX616','WILSON','SFX617','TRX115']);assert.deepEqual(p.rows[2].extra,{'Job use':'No',Version:'V2.0'});assert.deepEqual(p.rows[0].extra,{Version:'V5.0',Checked:'OVV/MJK','Job use':'Yes'});assert.equal(p.rows[0].count,3);
  assert.equal(p.status.file,'PLATES VERSION EXPORT.csv');assert.equal(p.status.matched,1);assert.equal(p.status.missing,1);assert.equal(p.status.error,'');
  assert.deepEqual((await files.plateStatus('live',code)).status,p.status,'what an open window asks every minute');await assert.rejects(files.plateStatus('live','00000'),/Unknown project/);
  assert.equal((await files.activeRows(code,'plates')).rows.length,4,'the added marks can be assigned like the others');
  assert.equal(JSON.parse((await s.db.get("SELECT rows_json FROM element_files WHERE kind='plates'")).rows_json)[0].extra.Version,'V4.1','the Excel itself is not changed');
 }finally{await s.db.close();rmSync(root,{recursive:true,force:true});}
});

test('the Plates tab has no Qty column; the Mark list keeps it',async()=>{
 const {readFileSync}=await import('node:fs'),el=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8'),at=el.indexOf("if(kind!=='plates')return all;"),plates=el.slice(at,el.indexOf('let columns=buildColumns()',at));
 assert.ok(at>0&&plates.includes("pick('modeller')"));assert.doesNotMatch(plates,/qty/);assert.match(el,/key:'qty',label:'Qty',vals/);
});
