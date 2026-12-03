import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore,pilots} from '../store.mjs';
import {aggregate,minutes,flattenLogs,Zoho} from '../zoho.mjs';
import {newStore,folderDatabase} from './fixtures.mjs';
const temp=()=>mkdtempSync(join(tmpdir(),'ceg-test-'));
test('manual survives reopen; demo isolated; optimistic conflict',async()=>{
 const dir=temp(),file=folderDatabase(dir);let s=await createStore(file);
 const m={...await s.manual('live','26520'),comment:'Actual local decision',risk:'At risk'};
 await s.save('live','26520',m);await assert.rejects(s.save('live','26520',m),/changed in another window/);
 assert.equal((await s.manual('demo','26520')).comment,'');await s.db.close();s=await createStore(file);
 assert.equal((await s.manual('live','26520')).comment,m.comment);assert.equal((await s.manual('live','26520')).version,1);await s.db.close();rmSync(dir,{recursive:true,force:true});
});
test('two saves of the same version at the same moment: one wins, the other gets 409',async()=>{
 const s=await newStore(),m={...await s.manual('live','26520'),comment:'A'};
 const results=await Promise.allSettled([s.save('live','26520',m),s.save('live','26520',{...m,comment:'B'})]);
 assert.deepEqual(results.map(r=>r.status).sort(),['fulfilled','rejected']);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
 assert.equal((await s.manual('live','26520')).version,1);
});
test('sync cannot overwrite manual; incremental upserts; full removes deleted records; rollback',async()=>{
 const s=await newStore();await s.save('live','26520',{...await s.manual('live','26520'),submitted:123,comment:'Protected'});
 const commit=(tasks,full=true)=>s.commitSync('26520',{summary:{hours:{}},tasks,logs:[],lists:[],full},'2026-11-17T12:00:00Z');
 await commit([{id:'1',name:'A'},{id:'2',name:'B'}]);await commit([{id:'1',name:'A edited'}],false);
 const tasks=async()=>(await s.records('26520','tasks')).sort((a,b)=>a.id.localeCompare(b.id));
 assert.equal((await tasks()).length,2);assert.equal((await tasks())[0].name,'A edited');
 await commit([{id:'1',name:'A edited'}]);assert.equal((await tasks()).length,1);
 assert.equal((await s.manual('live','26520')).submitted,123);assert.equal((await s.manual('live','26520')).comment,'Protected');
 await assert.rejects(commit([{name:'Invalid record'}]),/missing ID/);assert.equal((await tasks()).length,1);
 // A failure in the middle of a transaction leaves nothing half-written.
 await assert.rejects(s.db.tx(async()=>{await s.db.run("DELETE FROM records WHERE code='26520'");throw new Error('stop');}),/stop/);assert.equal((await tasks()).length,1);
});
test('a full update of more records than one batch holds is written completely',async()=>{
 const s=await newStore(),tasks=Array.from({length:1203},(_,i)=>({id:String(i+1),name:'T'+i}));
 await s.commitSync('26520',{summary:{hours:{}},tasks:[...tasks,{id:'5',name:'duplicate wins'}],logs:[],lists:[],full:true},'2026-11-17T12:00:00Z');
 const saved=await s.records('26520','tasks');assert.equal(saved.length,1203);assert.equal(saved.find(t=>t.id==='5').name,'duplicate wins');
});
test('classification uses list precedence, milestone fallback and retains unclassified minutes',()=>{
 const tasks=[{id:'t1',tasklist:{id:'l1'},status:{id:'checked'}},{id:'t2',tasklist:{id:'l2'},status:{id:'drawn'}},{id:'t3',tasklist:{id:'unknown'}}];
 const logs=tasks.map((t,i)=>({id:String(i),module_detail:{id:t.id},log_hour:'01:15',owner:{zpuid:'person1'}}));logs.push({id:'4',module_detail:{id:'missing'},log_hour:'00:30'});
 const mapping={tasklists:{l1:'checking'},milestones:{m1:'production'},ticketTasklistIds:['l1','l2'],ticketStatuses:{drawn:['drawn','checked'],checked:['checked']}};
 const a=aggregate(tasks,logs,[{id:'l1',milestone:{id:'m1'}},{id:'l2',milestone:{id:'m1'}}],mapping);
 assert.deepEqual(a.hours,{erection:0,production:75,checking:75,unmapped:105});assert.equal(a.modelers,1);assert.deepEqual(a.tickets,{total:2,drawn:2,checked:1,jobUse:null});
 const empty=aggregate([],[],[],{});assert.equal(empty.tickets.total,null);assert.equal(empty.modelers,null);
 assert.equal(minutes('4903:19'),294199);assert.throws(()=>minutes('1:90'));assert.throws(()=>minutes('1.5'));
 assert.deepEqual(flattenLogs([{date:'2026-11-01',log_details:[{id:'x'}]}]),[{date:'2026-11-01',id:'x'}]);
});
test('pagination fetches all pages and rejects malformed responses',async()=>{
 const z=new Zoho({region:'eu'},{access_token:'test',expiresAt:Date.now()+3600000},()=>{});let calls=0;
 z.api=async()=>({tasks:[{id:String(++calls)}],page_info:{has_next_page:calls<3}});
 assert.equal((await z.all('/tasks','tasks')).length,3);assert.equal(calls,3);
 z.api=async()=>({unexpected:[]});await assert.rejects(()=>z.all('/tasks','tasks'),/Unsupported/);
});
test('401 refresh once, 429 fails clearly, and API base is regional',async()=>{
 let calls=0,saved=false;
 const z=new Zoho({region:'eu',clientId:'test',clientSecret:'test'},{access_token:'old',refresh_token:'refresh',expiresAt:Date.now()+3600000},()=>saved=true,async url=>{
  calls++;if(String(url).includes('/token'))return new Response(JSON.stringify({access_token:'new',expires_in:3600}));
  return new Response('{}',{status:calls===1?401:200});
 });await z.api('/portals');assert.equal(calls,3);assert.equal(saved,true);assert.equal(z.base,'https://projects.zoho.eu/api/v3');
 z.fetcher=async()=>new Response('{}',{status:429});await assert.rejects(()=>z.api('/portals'),/429/);
});
test('five-project sync is transactional; subsequent run requests deltas; partial failure preserves cache',async()=>{
 const s=await newStore();const c={region:'eu',portalId:'123',projects:{}};
 const z=new Zoho(c,{},()=>{});let fail=false,deltaSeen=false;
 z.all=async(path,key,params={})=>{
  if(key==='projects')return pilots.map(([code,name])=>({id:code,name:code+' '+name,start_date:new Date().toISOString().slice(0,10)}));
  if(key==='tasks'){if(fail&&path.includes('26520'))throw new Error('Test network failure');if(params.filter){const filter=JSON.parse(params.filter);assert.equal(filter.criteria[0].field_name,'last_updated_time');assert.equal(filter.criteria[0].criteria_condition,'greater_than_or_equal');assert.match(filter.criteria[0].value[0],/^\d{4}-\d{2}-\d{2}$/);deltaSeen=true;}return [{id:'task',tasklist:{id:'list'}}];}
  if(key==='tasklists')return [{id:'list',name:'Production'}];
  return [{date:'2026-11-17',log_details:[{id:'log',module_detail:{id:'task'},log_hour:'01:00'}]}];
 };
 assert.deepEqual(await z.sync(s),{ok:5,total:5});const before=(await s.auto('26520')).lastSynced;
 assert.deepEqual(await z.sync(s),{ok:5,total:5});assert.equal(deltaSeen,true);
 fail=true;assert.deepEqual(await z.sync(s),{ok:4,total:5});assert.ok((await s.auto('26520')).lastSynced);assert.ok((await s.db.all("SELECT * FROM events WHERE kind='error'")).length);
 assert.ok(before);
});
test('portal catalog includes every accessible project beyond the five pilots',async()=>{
 const s=await newStore();
 await s.registerProjects([{id:'10',name:'26520 Live Casino PG'},{id:'11',name:'26575 Jefferson City PG'},{id:'12',name:'Internal coordination'}]);
 assert.equal((await s.catalog()).length,7);assert.equal((await s.catalog('demo')).length,5);
 assert.ok((await s.catalog()).some(p=>p[0]==='26575'));assert.ok((await s.catalog()).some(p=>p[0]==='Z12'));
 await s.save('live','26575',{...await s.manual('live','26575'),comment:'New portal project'});assert.equal((await s.manual('live','26575')).comment,'New portal project');
});
