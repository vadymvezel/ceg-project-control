import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore,pilots} from '../store.mjs';
import {aggregate,minutes,flattenLogs,Zoho} from '../zoho.mjs';
const temp=()=>mkdtempSync(join(tmpdir(),'ceg-test-'));
test('manual survives reopen; demo isolated; optimistic conflict',()=>{
 const dir=temp(),file=join(dir,'test.sqlite');let s=createStore(file);
 const m={...s.manual('live','26520'),comment:'Actual local decision',risk:'At risk'};
 s.save('live','26520',m);assert.throws(()=>s.save('live','26520',m),/changed in another window/);
 assert.equal(s.manual('demo','26520').comment,'');s.db.close();s=createStore(file);
 assert.equal(s.manual('live','26520').comment,m.comment);assert.equal(s.manual('live','26520').version,1);s.db.close();rmSync(dir,{recursive:true});
});
test('sync cannot overwrite manual; incremental upserts; full removes deleted records; rollback',()=>{
 const dir=temp(),s=createStore(join(dir,'db'));s.save('live','26520',{...s.manual('live','26520'),submitted:123,comment:'Protected'});
 const commit=(tasks,full=true)=>s.commitSync('26520',{summary:{hours:{}},tasks,logs:[],lists:[],full},'2026-11-17T12:00:00Z');
 commit([{id:'1',name:'A'},{id:'2',name:'B'}]);commit([{id:'1',name:'A edited'}],false);
 assert.equal(s.records('26520','tasks').length,2);assert.equal(s.records('26520','tasks')[0].name,'A edited');
 commit([{id:'1',name:'A edited'}]);assert.equal(s.records('26520','tasks').length,1);
 assert.equal(s.manual('live','26520').submitted,123);assert.equal(s.manual('live','26520').comment,'Protected');
 assert.throws(()=>commit([{name:'Invalid record'}]),/missing ID/);assert.equal(s.records('26520','tasks').length,1);
 s.db.close();rmSync(dir,{recursive:true});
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
 const dir=temp(),s=createStore(join(dir,'db'));const c={region:'eu',portalId:'123',projects:{}};
 const z=new Zoho(c,{},()=>{});let fail=false,deltaSeen=false;
 z.all=async(path,key,params={})=>{
  if(key==='projects')return pilots.map(([code,name])=>({id:code,name:code+' '+name,start_date:new Date().toISOString().slice(0,10)}));
  if(key==='tasks'){if(fail&&path.includes('26520'))throw new Error('Test network failure');if(params.filter){const filter=JSON.parse(params.filter);assert.equal(filter.criteria[0].field_name,'last_updated_time');assert.equal(filter.criteria[0].criteria_condition,'greater_than_or_equal');assert.match(filter.criteria[0].value[0],/^\d{4}-\d{2}-\d{2}$/);deltaSeen=true;}return [{id:'task',tasklist:{id:'list'}}];}
  if(key==='tasklists')return [{id:'list',name:'Production'}];
  return [{date:'2026-11-17',log_details:[{id:'log',module_detail:{id:'task'},log_hour:'01:00'}]}];
 };
 assert.deepEqual(await z.sync(s),{ok:5,total:5});const before=s.auto('26520').lastSynced;
 assert.deepEqual(await z.sync(s),{ok:5,total:5});assert.equal(deltaSeen,true);
 fail=true;assert.deepEqual(await z.sync(s),{ok:4,total:5});assert.ok(s.auto('26520').lastSynced);assert.ok(s.db.prepare("SELECT * FROM events WHERE kind='error'").all().length);
 assert.ok(before);s.db.close();rmSync(dir,{recursive:true});
});
test('portal catalog includes every accessible project beyond the five pilots',async()=>{
 const dir=temp(),s=createStore(join(dir,'db'));
 s.registerProjects([{id:'10',name:'26520 Live Casino PG'},{id:'11',name:'26575 Jefferson City PG'},{id:'12',name:'Internal coordination'}]);
 assert.equal(s.catalog().length,7);assert.equal(s.catalog('demo').length,5);
 assert.ok(s.catalog().some(p=>p[0]==='26575'));assert.ok(s.catalog().some(p=>p[0]==='Z12'));
 s.save('live','26575',{...s.manual('live','26575'),comment:'New portal project'});assert.equal(s.manual('live','26575').comment,'New portal project');
 s.db.close();rmSync(dir,{recursive:true});
});
