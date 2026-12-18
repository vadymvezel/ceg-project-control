// Tasks for a person's own Revit: the card leaves one, the CEG plugin takes it and answers; nobody else sees or closes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {newStore,seedPeople,onPostgres} from './fixtures.mjs';
import {createRevitTasks} from '../revit-tasks.mjs';
import {revitState,revitHtml,auditHtml} from '../public/mark-audit.js';
import {requiredRole} from '../auth.mjs';

const code='26545',mark='RG-1002',plates=[{plate:'SFX600*',from:'V6.0',to:'V8.0',count:4}];
const setup=async()=>{let t=new Date('2026-12-18T10:00:00Z');const s=await seedPeople(await newStore());return {s,clock:m=>{t=new Date(t.getTime()+m*60000);},revit:createRevitTasks(s,{now:()=>t})};};

test('a plates task goes only to its owner: waiting, taken by one Revit, then done',async()=>{
 const {s,revit}=await setup();
 const a=await revit.platesTask({by:'vadym',code,project:'26545 Example',mark,folder:'REVIT MODEL/PRODUCT/RG',file:'RG-1002.csv',plates});
 assert.equal(a.state,'waiting');assert.deepEqual(a.plates,[{plate:'SFX600*',from:'V6.0',to:'V8.0',count:4}]);assert.equal(a.project,'26545 Example');
 assert.equal(await revit.next('master'),null,'another person gets nothing');assert.equal((await revit.next('vadym')).id,a.id);
 await assert.rejects(revit.take({by:'master',id:a.id}),e=>e.status===404,'nor can take it');
 assert.equal((await revit.take({by:'vadym',id:a.id})).state,'taken');
 await assert.rejects(revit.take({by:'vadym',id:a.id}),e=>e.status===409,'a second Revit of the same person');
 assert.equal(await revit.next('vadym'),null,'taken is no longer given out');
 await assert.rejects(revit.done({by:'vadym',id:a.id,ok:'yes'}),/ok must be/);
 const d=await revit.done({by:'vadym',id:a.id,ok:true,message:'SFX600 6.0 → 8.0, 4 pcs'});assert.equal(d.state,'done');assert.equal(d.message,'SFX600 6.0 → 8.0, 4 pcs');
 await assert.rejects(revit.done({by:'vadym',id:a.id,ok:true}),e=>e.status===409,'closed once');
 assert.equal((await revit.latest('vadym',code,'rg-1002')).id,a.id);assert.equal(await revit.latest('master',code,mark),null);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='revit' ORDER BY id")).map(r=>r.message).join('\n');
 assert.match(log,/vadym sent Revit task #\d+ to update plates of RG-1002: SFX600\* V6.0→V8.0/);assert.match(log,/took task/);assert.match(log,/did task .*4 pcs/);
});

test('a new task replaces the open one; cancel; nothing to update is refused; old tasks expire',async()=>{
 const {revit,clock}=await setup();
 await assert.rejects(revit.platesTask({by:'vadym',code,mark,plates:[]}),/nothing to update/);
 const a=await revit.platesTask({by:'vadym',code,mark,plates}),b=await revit.platesTask({by:'vadym',code,mark,plates});
 assert.equal((await revit.get({by:'vadym',id:a.id})).state,'cancelled');assert.equal((await revit.next('vadym')).id,b.id);
 await assert.rejects(revit.cancel({by:'master',id:b.id}),e=>e.status===404);
 assert.equal((await revit.cancel({by:'vadym',id:b.id})).state,'cancelled');await assert.rejects(revit.cancel({by:'vadym',id:b.id}),e=>e.status===409);
 const c=await revit.platesTask({by:'vadym',code,mark,plates});clock(61);
 assert.equal(await revit.next('vadym'),null,'no Revit took it within an hour');assert.equal((await revit.get({by:'vadym',id:c.id})).state,'expired');
 await assert.rejects(revit.take({by:'vadym',id:c.id}),e=>e.status===409);
 const d=await revit.platesTask({by:'vadym',code,mark,plates});await revit.take({by:'vadym',id:d.id});clock(31);
 assert.equal((await revit.get({by:'vadym',id:d.id})).state,'lost');
 assert.equal((await revit.done({by:'vadym',id:d.id,ok:false,message:'Model not open'})).state,'failed','a late answer is still taken');
});

test('the card: Update in Revit under plates to update, then how the task goes',()=>{
 const p={file:'RG-1002.csv',folder:'F',at:'2026-12-18T08:54:00Z',list:'PLATES.xlsx',bad:[{mark:'SFX600',model:'V6.0',list:'V8.0',count:4}],unlisted:[],same:3};
 assert.match(auditHtml({checks:[],items:[],plates:p}),/data-revit-plates[^>]*>Update in Revit</);
 assert.doesNotMatch(auditHtml({checks:[],items:[],plates:{...p,bad:[]}}),/data-revit/,'nothing to update, no button');
 const t={id:7,createdAt:'2026-12-18T10:00:00Z',takenAt:'2026-12-18T10:01:00Z',doneAt:'2026-12-18T10:02:00Z'};
 assert.match(revitHtml({...t,state:'waiting'}),/waiting for the CEG plugin.*data-revit-cancel="7"/);assert.doesNotMatch(revitHtml({...t,state:'taken'}),/data-revit-plates/);
 assert.match(revitHtml({...t,state:'done',message:'4 <pcs>'}),/Revit updated the plates.*4 &lt;pcs&gt;.*Send to Revit again/);
 assert.match(revitHtml({...t,state:'failed',message:'Model not open'}),/could not update them.*Model not open/);
 assert.match(revitHtml({...t,state:'cancelled'}),/>Update in Revit</);
 assert.equal(revitState({...t,state:'waiting'},new Date('2026-12-18T11:01:00Z')),'expired');assert.equal(revitState({...t,state:'taken'},new Date('2026-12-18T10:20:00Z')),'taken');
});

test('the card shows the task of whoever opens it (by is the drawer of the mark there)',()=>{
 const server=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/revit:rows\.length\?await revitTasks\.latest\(\(await personOf\(user\)\)\.id,code,all\[0\]\.mark\)/);
});

test('every role may use its own Revit tasks',()=>{for(const p of ['/api/revit/plates','/api/revit/take','/api/revit/done','/api/revit/cancel'])assert.equal(requiredRole('POST',p),'Viewer',p);});

test('the plugin signs in with Windows and gets the token for its answers from /api/revit/next',async()=>{
 const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync,writeFileSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const dir=mkdtempSync(join(tmpdir(),'ceg-revit-')),port=18779,origin=`http://127.0.0.1:${port}`,file=join(dir,'directory.json'),olena='CEG-UKR\\olena',ovv='CEG-UKR\\ovv';
 writeFileSync(file,JSON.stringify({ovv:{name:'Vadym Director',groups:[]},olena:{name:'Olena K',groups:['CEG-One-Users']}}));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CEG_ENV:'test',PORT:String(port),CEG_LISTEN:'127.0.0.1',CEG_DB:join(dir,'p.sqlite'),...(onPostgres?{CEG_DATABASE_URL:'pglite:memory'}:{}),CEG_CONFIG_FILE:join(dir,'config.local.json'),CEG_AUTH:'windows',CEG_WINDOWS_DOMAIN:'CEG-UKR',CEG_ACCESS_GROUP:'CEG-One-Users',CEG_ADMIN_ACCOUNTS:ovv,CEG_WINDOWS_DIRECTORY_FILE:file,CEG_NO_ACTIVITY_SCAN:'1'},stdio:'ignore',windowsHide:true});
 const post=(path,body,who,token)=>fetch(origin+path,{method:'POST',headers:{'X-CEG-User':who,Origin:origin,'Content-Type':'application/json',...(token?{'X-CEG-Token':token}:{})},body:JSON.stringify(body)});
 try{
  for(let i=0;i<100;i++){try{await fetch(origin+'/api/health');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  const n=await (await fetch(origin+'/api/revit/next',{headers:{'X-CEG-User':olena}})).json();assert.equal(n.task,null);assert.match(n.token,/^[0-9a-f]{64}$/);
  assert.equal((await post('/api/revit/take',{id:1},olena)).status,403,'no token, no answer');
  const r=await post('/api/revit/take',{id:1},olena,n.token);assert.equal(r.status,404,'signed in and allowed: only the task is not there');
  const [code]=(await (await fetch(origin+'/api/state',{headers:{'X-CEG-User':ovv}})).json()).projects.map(p=>p.code);
  assert.equal((await post('/api/revit/plates',{code,mark:'NOPE-1'},olena,n.token)).status,404,'a mark not in the list');
  assert.equal((await fetch(origin+'/api/revit/next')).status,401,'without Windows sign-in');
 }finally{child.kill();await new Promise(r=>child.exitCode!=null||child.signalCode?r():child.once('exit',r));rmSync(dir,{recursive:true,force:true});}
});
