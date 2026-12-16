// Activity tab: drawings new / updated / checked are found by comparing the PDF folder with the last look; the first
// look only remembers; who saved a file is its Windows owner, else the Zoho time logs; who checked from the initials at the end of the file name.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore} from './fixtures.mjs';
import {diffDrawings,drawersByMark,createActivity,plateChecks} from '../activity.mjs';
import {tabOf,tabs} from '../access.mjs';
import {groupActivity,dayBefore} from '../public/news.js';

const f=(path,mark,status,size=100,modified='2026-12-01T10:00:00.000Z',extra={})=>({path,mark,category:'WALL',status,size,modified,checker:'',...extra});

test('new, updated and checked drawings',()=>{
 const prev=[f('4-Walls/Drawn/W-101.pdf','W-101','drawn'),f('4-Walls/Drawn/W-102.pdf','W-102','drawn'),f('4-Walls/Drawn/W-103.pdf','W-103','drawn')];
 const now=[
  f('4-Walls/Drawn/W-101.pdf','W-101','drawn'),                                   // unchanged
  f('4-Walls/Drawn/W-102.pdf','W-102','drawn',140,'2026-12-07T09:00:00.000Z'),     // replaced → updated
  f('4-Walls/Drawn/UKR Redmarks/W-103_OOM.pdf','W-103','ukr',100,'2026-12-07T11:00:00.000Z',{checker:'OOM'}), // moved to UKR → checked
  f('4-Walls/Drawn/W-104.pdf','W-104','drawn',90,'2026-12-07T08:00:00.000Z'),      // first time → new
  f('4-Walls/Drawn/W-101 - 1.pdf','W-101','drawn',80,'2026-12-07T12:00:00.000Z'),  // another file of a known mark → updated
  f('4-Walls/In USA/W-105.pdf','W-105','inusa')];
 prev.push(f('4-Walls/Drawn/UKR Redmarks/W-106_OOM.pdf','W-106','ukr'));now.push(f('4-Walls/Drawn/UKR Redmarks/W-106_OOM.pdf','W-106','ukr'),f('4-Walls/Drawn/UKR Redmarks/W-106_OVV.pdf','W-106','ukr',1,'2026-12-07T12:30:00.000Z',{checker:'OVV'})); // checked again by someone else                                  // only In USA: not followed
 const ev=diffDrawings(prev,now,'2026-12-07T13:00:00.000Z').map(e=>[e.mark,e.kind,e.checker,e.at]);
 assert.deepEqual(ev.sort(),[
  ['W-101','updated','','2026-12-07T12:00:00.000Z'],['W-102','updated','','2026-12-07T09:00:00.000Z'],
  ['W-103','checked','OOM','2026-12-07T11:00:00.000Z'],['W-104','new','','2026-12-07T08:00:00.000Z'],['W-106','checked','OVV','2026-12-07T12:30:00.000Z']]);
 assert.deepEqual(diffDrawings(now,now),[],'nothing changed, nothing to say');
 // A mark that appears straight in UKR Redmarks is new and checked.
 assert.deepEqual(diffDrawings([],[f('x/UKR Redmarks/T-9_OVV.pdf','T-9','ukr',1,'2026-12-07T10:00:00.000Z',{checker:'OVV'})]).map(e=>e.kind).sort(),['checked','new']);
});

test('who drew: most time logged on the element, checking subtasks left out',()=>{
 const tasks=[{id:1,name:'26535_W-101',depth:0,tasklist:{id:9}},{id:2,name:'W-101 D',parental_info:{parent_task_id:1},tasklist:{id:9}},{id:3,name:'W-101 C',parental_info:{parent_task_id:1},tasklist:{id:9}},{id:4,name:'W-102',depth:0,tasklist:{id:8}}];
 const logs=[{module_detail:{id:2},owner:{name:'Polina Bilous'},log_hour:'03:00'},{module_detail:{id:1},owner:{name:'Bohdan Shust'},log_hour:'01:00'},{module_detail:{id:3},owner:{name:'Mariia Kyryliak'},log_hour:'09:00'},{module_detail:{id:4},owner:{name:'X'},log_hour:'01:00'}];
 const m=drawersByMark(tasks,logs,{ticketTasklistIds:['9'],ticketSteps:{checked:{suffixes:[' C']}}});
 assert.equal(m.get('W101'),'Polina Bilous','project prefix of the Zoho task dropped');
 assert.equal(drawersByMark(tasks,logs,{ticketTasklistIds:['9'],ticketSteps:{checked:{suffixes:[' C']}}},true).get('W101'),'Mariia Kyryliak','checker from the checking subtask');assert.equal(m.has('W102'),false,'other task lists are not elements');
});

test('the first look remembers; later looks record changes with who did it',async()=>{
 const s=await newStore();let files=[{path:'4-Walls/Drawn/W-101.pdf',status:'drawn',size:10,modified:'2026-12-01T10:00:00.000Z',checker:''}];
 const reg=()=>({file:{id:1},drawings:{available:true},rows:[{mark:'W-101',category:'WALL',pdf:{locations:files}},{mark:'W-102',category:'WALL',pdf:null}]});
 await s.db.run("INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version) VALUES('26535','production','p.xlsx',1,'x','','[]',2,'[]','{}','active',?,?,1)",'you','2026-12-01T00:00:00Z');
 const a=createActivity({store:s,elementFiles:{register:async()=>reg()},catalog:async()=>[['26535','Pearl Landing Parking Garage']],
  whoDrew:async()=>new Map([['W101','Polina Bilous'],['W102','Bohdan Shust']]),checkerName:async c=>c==='OOM'?'Olena Moroz':c});
 assert.equal((await a.scan('26535')).baseline,true);
 assert.equal((await a.list({days:30})).events.length,0,'what was already there is not news');
 files=[{path:'4-Walls/Drawn/UKR Redmarks/W-101_OOM.pdf',status:'ukr',size:10,modified:new Date().toISOString(),checker:'OOM'}];
 const second=()=>({file:{id:1},drawings:{available:true},rows:[{mark:'W-101',category:'WALL',pdf:{locations:files}},{mark:'W-102',category:'WALL',pdf:{locations:[{path:'4-Walls/Drawn/W-102.pdf',status:'drawn',size:5,modified:new Date().toISOString(),checker:''}]}}]});
 const b=createActivity({store:s,elementFiles:{register:async()=>second()},catalog:async()=>[['26535','Pearl Landing Parking Garage']],
  whoDrew:async()=>new Map([['W101','Polina Bilous'],['W102','Bohdan Shust']]),checkerName:async c=>c==='OOM'?'Olena Moroz':c});
 assert.equal((await b.scan('26535')).events,2);
 const list=await b.list({days:7});
 assert.deepEqual(list.events.map(e=>[e.mark,e.kind,e.who,e.project]).sort(),[['W-101','checked','Olena Moroz','Pearl Landing Parking Garage'],['W-102','new','Bohdan Shust','Pearl Landing Parking Garage']]);
 assert.ok(list.baselines['26535']);
});

test('grouping by project and construction; the tab is closable',()=>{
 const ev=[{code:'26535',project:'Pearl',mark:'W-1',category:'WALL',kind:'new',at:'2026-12-07T10:00:00Z',who:'Polina Bilous'},{code:'26535',project:'Pearl',mark:'T-1',category:'TEE',kind:'checked',at:'2026-12-07T09:00:00Z',who:'Olena'},
  {code:'26535',project:'Pearl',mark:'W-2',category:'WALL',kind:'updated',at:'2026-12-06T10:00:00Z',who:'Polina Bilous'},{code:'26566',project:'Aura',mark:'S-1',category:'SPANDREL',kind:'new',at:'2026-12-07T10:00:00Z',who:'Bohdan'}];
 const g=groupActivity(ev);
 assert.deepEqual(g.projects.map(p=>[p.code,p.cats.map(c=>[c.name,c.saved.length,c.checked.length])]),[['26535',[['TEE',0,1],['WALL',2,0]]],['26566',[['SPANDREL',1,0]]]]);
 assert.deepEqual(g.totals,{new:2,updated:1,checked:1});assert.deepEqual(g.leaders[0],['Polina Bilous',2]);
 assert.equal(groupActivity(ev,{project:'26535',kind:'new'}).totals.updated,0);
 assert.equal(groupActivity(ev,{today:'2026-12-06'}).events.length,1);
 assert.equal(tabOf('GET','/api/activity'),'news');assert.ok(tabs.some(t=>t[0]==='news'));
});

test('each figure says how many were added the day before, with the same filters and for any period',()=>{
 const e=(code,category,kind,at)=>({code,project:code,mark:'M',category,kind,at,who:''});
 const ev=[e('1','WALL','new','2026-12-15T10:00:00Z'),e('1','WALL','new','2026-12-15T21:30:00Z'),e('1','WALL','new','2026-12-15T22:30:00Z'), // 00:30 of the 16th in Kyiv
  e('1','TEE','updated','2026-12-15T09:00:00Z'),e('2','WALL','checked','2026-12-15T09:00:00Z'),e('2','WALL','new','2026-12-13T09:00:00Z')];
 const before=o=>groupActivity(ev,{yesterday:'2026-12-15',...o}).before;
 assert.deepEqual(before(),{new:2,updated:1,checked:1});
 assert.deepEqual(before({today:'2026-12-16'}),{new:2,updated:1,checked:1},'also when only today is shown');
 assert.deepEqual(before({project:'1',category:'WALL'}),{new:2,updated:0,checked:0});
 assert.deepEqual(before({kind:'new'}),{new:2,updated:0,checked:1});
 assert.equal(dayBefore('2026-03-01'),'2026-02-28');assert.equal(dayBefore('2027-01-01'),'2026-12-31');
});

test('the plates folder: any file new or changed is an event with who saved it; the first look only remembers',async()=>{
 const s=await newStore(),reg=()=>({file:{id:1},drawings:{available:true},rows:[]});
 await s.db.run("INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version) VALUES('26545','production','p.xlsx',1,'x','','[]',0,'[]','{}','active',?,?,1)",'you','2026-12-01T00:00:00Z');
 let files=[{path:'~Plates/PL-01.pdf',name:'PL-01.pdf',size:10,modified:'2026-12-01T10:00:00.000Z',savedBy:{login:'OAA',id:'oaa'}}];
 const got=[];const a=createActivity({store:s,elementFiles:{register:async()=>reg(),plateFolder:async()=>({available:true,folder:'~Plates',files})},catalog:async()=>[['26545','Samsung']],
  whoDrew:async()=>new Map(),checkerName:async c=>c,onEvents:async(code,ev)=>got.push(...ev)});
 assert.equal((await a.scan('26545')).baseline,true);assert.equal(got.length,0,'the plates already there are not news');
 const at=new Date().toISOString();
 files=[{...files[0],size:12,modified:at},{path:'~Plates/Sleeves/NMB-3.dwg',name:'NMB-3.dwg',size:5,modified:at,savedBy:{login:'OBB',id:null}}];
 assert.equal((await a.scan('26545')).events,2);
 assert.deepEqual(got.map(e=>[e.mark,e.kind,e.category,e.plate,e.savedBy.login]).sort(),[['NMB-3','new','Plates',true,'OBB'],['PL-01','updated','Plates',true,'OAA']]);
 got.length=0;assert.equal((await a.scan('26545')).events,0,'nothing changed');
 assert.equal((await s.db.all("SELECT path FROM drawing_seen WHERE code='26545' AND path LIKE 'plates:%' ORDER BY path")).length,2,'the drawings scan does not remove them');
});

test('REVIT_Assemblies is watched like the plates folder, with a baseline of its own',async()=>{
 const s=await newStore(),reg=()=>({file:{id:1},drawings:{available:true},rows:[]});
 await s.db.run("INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version) VALUES('26545','production','p.xlsx',1,'x','','[]',0,'[]','{}','active',?,?,1)",'you','2026-12-01T00:00:00Z');
 let asm=[{path:'REVIT MODEL/REVIT_Assemblies/(a)_ABC_PB-05.rfa',name:'(a)_ABC_PB-05.rfa',size:10,modified:'2026-12-01T10:00:00.000Z',savedBy:{login:'OAA',id:'oaa'}}];
 const got=[];const a=createActivity({store:s,elementFiles:{register:async()=>reg(),assemblyFolder:async()=>({available:true,folder:'REVIT MODEL/REVIT_Assemblies',files:asm})},catalog:async()=>[['26545','Samsung']],
  whoDrew:async()=>new Map(),checkerName:async c=>c,onEvents:async(code,ev)=>got.push(...ev)});
 await a.scan('26545');assert.equal(got.length,0,'baseline');
 asm=[...asm,{path:'REVIT MODEL/REVIT_Assemblies/(a)_ABC_PB-06.0001.rfa',name:'(a)_ABC_PB-06.0001.rfa',size:3,modified:new Date().toISOString(),savedBy:{login:'OAA',id:'oaa'}}];
 assert.equal((await a.scan('26545')).events,1);
 assert.deepEqual(got.map(e=>[e.mark,e.kind,e.folder,e.category]),[['(a)_ABC_PB-06.0001','new','assemblies','Revit assemblies']]);
});

test('the watched folders are looked at in every project of the app, with or without a Production Excel',async()=>{
 const s=await newStore();let files=[{path:'~Plates/A.pdf',name:'A.pdf',size:1,modified:'2026-12-01T10:00:00.000Z',savedBy:{login:'OAA',id:'oaa'}}];
 const got=[];const a=createActivity({store:s,elementFiles:{register:async()=>({file:null,rows:[],drawings:{available:false}}),plateFolder:async()=>({available:true,folder:'~Plates',files})},
  catalog:async()=>[['26575','Jefferson City P/G']],whoDrew:async()=>new Map(),checkerName:async c=>c,onEvents:async(code,ev)=>got.push(...ev.map(e=>code+' '+e.mark))});
 await a.scanAll();assert.ok(await s.meta('activity.plates.26575'),'baseline of a project without a Production Excel');
 files=[...files,{path:'~Plates/B.pdf',name:'B.pdf',size:1,modified:new Date().toISOString(),savedBy:{login:'OAA',id:'oaa'}}];
 await a.scanAll();assert.deepEqual(got,['26575 B']);
});

test('plates: a Redmarks file or one with initials is a check; the drawn PDF marked up the same day is that check too',()=>{
 const at='2026-12-14T14:20:00.000Z',later='2026-12-14T14:24:00.000Z',drafter={login:'OAA'};
 const files=[{path:'~Plates/Drawn/UKR Redmarks/SPP413-ovv.pdf',name:'SPP413-ovv.pdf',modified:at,savedBy:{login:'OVV'}},
  {path:'~Plates/Drawn/SPP413.pdf',name:'SPP413.pdf',modified:later,savedBy:drafter},{path:'~Plates/Drawn/FOR ERECTION/SPP413.pdf',name:'SPP413.pdf',modified:later,savedBy:drafter},
  {path:'~Plates/Drawn/SPP500.pdf',name:'SPP500.pdf',modified:later,savedBy:drafter},{path:'~Plates/Drawn/UKR Redmarks/SPP600.pdf',name:'SPP600.pdf',modified:at,savedBy:{login:'OVP'}},
  {path:'~Plates/Drawn/SPP413.pdf',name:'SPP413.pdf',modified:'2026-12-20T10:00:00.000Z',savedBy:drafter}];
 const c=plateChecks(files);
 assert.deepEqual(files.map(f=>c(f)),[{checker:'OVV',own:true},{checker:'OVV',own:false},{checker:'OVV',own:false},null,{checker:'OVP',own:true},null]);
});

test('who saved a drawing is the owner of the file, not who logged most in Zoho; older events get it too',async()=>{
 const s=await newStore(),now=new Date().toISOString(),old=new Date(Date.now()-2*86400000).toISOString();
 await s.db.run("INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version) VALUES('26535','production','p.xlsx',1,'x','','[]',4,'[]','{}','active',?,?,1)",'you','2026-12-01T00:00:00Z');
 const loc=(path,modified,checker='',status='drawn')=>({path,status,size:5,modified,checker});
 let pdf={'RW-107':[loc('8/Drawn/RW-107.pdf','2026-12-01T10:00:00.000Z')],'RW-108':[loc('8/In USA/RW-108.pdf',old,'','inusa'),loc('8/Drawn/UKR Redmarks/RW-108_OOM.pdf',old,'OOM','ukr')]};
 const owner={'8/Drawn/RW-107.pdf':'OBS','8/In USA/RW-108.pdf':'OBS','8/Drawn/UKR Redmarks/RW-108_OOM.pdf':'OOM','8/Drawn/UKR Redmarks/RW-110_OOM.pdf':'OOM'},asked=[];
 const a=createActivity({store:s,catalog:async()=>[['26535','Pearl']],whoDrew:async()=>new Map(['RW107','RW108','RW109','RW110'].map(m=>[m,'Polina Bilous'])),checkerName:async c=>({OBS:'Bohdan Shust',OOM:'Olena Moroz'})[c]||c,
  elementFiles:{register:async()=>({file:{id:1},drawings:{available:true},rows:Object.entries(pdf).map(([mark,locations])=>({mark,category:'WALL',pdf:{locations}}))}),
   savers:async(code,files)=>{asked.push(...files.map(f=>f.path));return Object.fromEntries(files.filter(f=>owner[f.path]).map(f=>[f.path,owner[f.path]]));}}});
 await a.scan('26535');
 // An event written before saved_by existed; its file has been moved from Drawn to In USA since.
 await s.db.run("INSERT INTO drawing_events(code,mark,category,kind,path,checker,at,detected_at) VALUES('26535','RW-108','WALL','updated','8/Drawn/RW-108.pdf','',?,?)",old,old);
 pdf={...pdf,'RW-107':[loc('8/Drawn/RW-107.pdf',now)],'RW-109':[loc('8/Drawn/RW-109.pdf',now)],'RW-110':[loc('8/Drawn/UKR Redmarks/RW-110_OOM.pdf',now,'OOM','ukr')]};
 await a.scan('26535');
 const who=async()=>(await a.list({days:7})).events.map(e=>[e.mark,e.kind,e.who]).sort();
 assert.deepEqual(await who(),[['RW-107','updated','Bohdan Shust'],['RW-108','updated','Bohdan Shust'],['RW-109','new','Polina Bilous'],['RW-110','checked','Olena Moroz'],['RW-110','new','Polina Bilous']],
  'owner not known → Zoho; a mark first seen as a checker copy is not drawn by the checker');
 owner['8/Drawn/RW-109.pdf']='OBS';asked.length=0;await a.scan('26535');
 assert.deepEqual((await who())[2],['RW-109','new','Bohdan Shust'],'known at a later look');
 assert.deepEqual(asked,['8/Drawn/RW-109.pdf'],'files whose saver is known are not asked again');
});
