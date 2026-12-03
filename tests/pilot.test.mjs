import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {snapshotFixture} from './fixtures.mjs';
import {ticketRegister} from '../tickets.mjs';
import {importSnapshot,validateSnapshot} from '../snapshot.mjs';
import {createStore,pilots} from '../store.mjs';
import {Zoho} from '../zoho.mjs';
import {filterProjects,ticketRemaining} from '../public/project-data.js';

test('ticket balances use the same total for Drawn, Checked and Job use, preserving unknowns',()=>{
 const tickets={total:384,drawn:249,checked:228,jobUse:196};
 assert.equal(ticketRemaining(tickets,'drawn'),135);assert.equal(ticketRemaining(tickets,'checked'),156);assert.equal(ticketRemaining(tickets,'jobUse'),188);
 assert.equal(ticketRemaining({total:261,jobUse:0},'jobUse'),261);assert.equal(ticketRemaining({total:261,jobUse:261},'jobUse'),0);
 assert.equal(ticketRemaining({total:384,jobUse:null},'jobUse'),null);assert.equal(ticketRemaining({drawn:1},'drawn'),null);assert.equal(ticketRemaining(tickets,'total'),null);
});

test('Zoho register counts root elements once, follows parent IDs and separates UKR/USA',()=>{
 const s=snapshotFixture(),r=ticketRegister(s.tasks,s.lists,s.mapping);
 assert.equal(r.items.length,2);assert.deepEqual(r.totals,{total:2,drawn:1,checked:2,checkedUkr:1,checkedUsa:1,jobUse:1,remaining:1});
 assert.equal(r.categories.length,1);assert.equal(r.categories[0].name,'Walls');assert.deepEqual(r.coverage,{missingDrawing:0,missingCheck:0});
 assert.equal(r.items.find(item=>item.id==='30').drawn,true);assert.equal(r.items.find(item=>item.id==='40').checked,true);
 assert.equal(ticketRegister(s.tasks,s.lists,{}).available,false);
});

test('verified snapshot import reconciles every log and preserves all manual data and notes',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-import-')),store=createStore(join(dir,'test.sqlite')),snapshot=snapshotFixture();
 store.save('live','26520',{...store.manual('live','26520'),clientOverride:'Director client',risk:'On hold',submissionDates:{Foundation:'2026-12-01'}});store.addComment('live','26520','Keep this note','keep-note-id');
 const manual=store.manual('live','26520'),result=importSnapshot(store,snapshot,'example-hash');
 assert.equal(result.totalMinutes,240);assert.equal(result.tickets.total,2);assert.equal(result.tickets.jobUse,1);assert.deepEqual(store.manual('live','26520'),manual);assert.equal(store.comments('live','26520').length,1);
 assert.equal(store.auto('26520').tickets.jobUse,1);assert.equal(store.manual('live','26520').submitted,null);
 assert.equal(store.auto('26520').sourceKind,'chatgpt-zoho-import');assert.equal(store.auto('26520').sourceProof.sha256,'example-hash');assert.equal(store.db.prepare("SELECT count(*) n FROM events WHERE kind='import'").get().n,1);
 const bad=structuredClone(snapshot);bad.verification.reportedTotalMinutes=239;assert.throws(()=>importSnapshot(store,bad),/does not match/);assert.equal(store.auto('26520').tickets.total,2);
 const duplicate=structuredClone(snapshot);duplicate.logs.push(duplicate.logs[0]);assert.throws(()=>validateSnapshot(duplicate),/duplicate/);
 const gap=structuredClone(snapshot);gap.source.windows[0].start='2026-11-02';assert.throws(()=>validateSnapshot(gap),/Gap/);
 store.db.close();rmSync(dir,{recursive:true});
});

test('multiple status choices use OR and combine with search and team filters',()=>{
 const projects=['On track','At risk','On hold','Blocked','Unknown'].map((risk,i)=>({code:String(i),name:'Project '+i,manual:{risk,clientOverride:i===2?'Target client':''},auto:{team:i%2?'Tekla':'Revit'}}));
 assert.equal(filterProjects(projects,{statuses:['On track','At risk']}).length,2);
 assert.equal(filterProjects(projects,{statuses:['On track','At risk'],team:'Revit'}).length,1);
 assert.equal(filterProjects(projects,{statuses:['On hold','Blocked'],query:' TARGET CLIENT '})[0].code,'2');
 assert.equal(filterProjects(projects,{statuses:[]}).length,5);assert.equal(filterProjects(projects,{statuses:['Complete']}).length,0);
});

test('OAuth pilot scope updates only the selected project and uses explicit date windows',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-scope-')),store=createStore(join(dir,'test.sqlite')),today=new Date().toISOString().slice(0,10),calls=[];
 const z=new Zoho({region:'eu',portalId:'123',syncProjectCodes:['26520'],projects:{}},{},()=>{});
 z.all=async(path,key,params={})=>{calls.push({path,key,params});if(key==='projects')return pilots.map(([code,name])=>({id:code,name:code+' '+name,start_date:today+'T00:00:00.000Z'}));if(key==='tasks')return [];if(key==='tasklists')return [];return [];};
 assert.deepEqual(await z.sync(store),{ok:1,total:1});assert.equal(calls.filter(call=>call.key==='tasks').length,1);assert.ok(calls.filter(call=>call.key==='tasks').every(call=>call.path.includes('/26520/')));
 const timeCall=calls.find(call=>call.key==='time_logs');assert.equal(timeCall.params.view_type,'customdate');assert.equal(timeCall.params.start_date,today);assert.equal(store.auto('26520').sourceKind,'zoho-oauth');
 assert.deepEqual(store.auto('26545'),{});store.db.close();rmSync(dir,{recursive:true});
});

test('Zoho responses accept named arrays, the connector wrapper and direct OAuth bare arrays',async()=>{
 const z=new Zoho({region:'eu'},{},()=>{});z.api=async()=>({result:[{id:'123',portal_name:'cegukraine'}],page_info:{has_next_page:false}});
 assert.equal((await z.all('/portals','portals'))[0].portal_name,'cegukraine');
 z.api=async()=>[{id:'123',portal_name:'cegukraine'}];assert.equal((await z.all('/portals','portals'))[0].id,'123');
 let pages=0;z.api=async()=>++pages===1?Array.from({length:100},(_,i)=>({id:String(i)})):[{id:'100'}];assert.equal((await z.all('/projects','projects')).length,101);assert.equal(pages,2);
});
