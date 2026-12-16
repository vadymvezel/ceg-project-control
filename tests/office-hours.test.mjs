import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore} from './fixtures.mjs';
import {Zoho} from '../zoho.mjs';
import {officeHours,officeKind,staffWeeks,yearWeeks,mondayOf,weekTotal,officeCode} from '../public/office-hours.js';
import {tabOf} from '../access.mjs';

const log=(id,date,hours,who,task='Task',extra={})=>({id,date,log_hour:hours,owner:{zpuid:who,name:who},module_detail:{name:task},...extra});

test('office hours: weeks of a year start on the Monday before 1 January and end with the week of 31 December',()=>{
 assert.equal(mondayOf('2026-01-01'),'2025-12-29');assert.equal(mondayOf('2026-12-13'),'2026-12-07');assert.equal(mondayOf('nope'),null);
 const w=yearWeeks(2026);assert.equal(w[0],'2025-12-29');assert.equal(w.at(-1),'2026-12-28');assert.equal(w.length,53);
});

test('office hours: vacation, sick and time off are told from education and admin by the task name',()=>{
 for(const n of ['Vacation OPB 05/18/26','SICK DAY OMB','OVV Time OFF 05-13-2026','Rest','vacation_OAP','Day off'])assert.equal(officeKind(n),'off',n);
 for(const n of ['Education','Others (educations, project clarification)','Admin task (ONP)','Accountant work','Restoration'])assert.equal(officeKind(n),'others',n);
});

test('office hours: projects stacked by week, the biggest on their own, the rest together, others and time off apart, capacity per person',()=>{
 const projects=[
  {code:'26545',name:'Samsung',logs:[log('a','2026-03-02','08:00','p1'),log('b','2026-03-03','07:30','p2'),log('x','2025-12-20','08:00','p1')]},
  {code:'26520',name:'Live Casino',logs:[log('c','2026-03-04','04:00','p3')]},
  {code:'25563',name:'MDC01',logs:[log('d','2026-03-05','02:00','p1')]},
  {code:'26575',name:'Empty',logs:[]}];
 const office=[log('e','2026-03-06','08:00','p4','Vacation OVV'),log('f','2026-03-06','03:00','p2','Education'),log('g','bad','08:00','p5','Education')];
 const o=officeHours({projects,office,year:2026,top:2}),i=o.weeks.indexOf('2026-03-02');
 assert.deepEqual(o.projects.map(p=>[p.code,p.total]),[['26545',16],['26520',4]]);
 assert.equal(o.projects[0].data[i],16);assert.equal(o.rest[i],2);assert.equal(o.restCount,1);
 assert.equal(o.others[i],3);assert.equal(o.off[i],8);assert.equal(o.people[i],4);assert.equal(o.capacity[i],160);
 assert.equal(weekTotal(o,i),33);assert.equal(o.projects[0].data.reduce((a,b)=>a+b,0),16,'a log of the year before is left out');
 assert.throws(()=>officeHours({year:'x'}),/Choose a year/);
});

test('office hours: capacity counts who is at work also in a week without a log, and not the accountant',()=>{
 const logs=[log('a','2026-03-02','08:00','p1'),log('b','2026-03-16','08:00','p1'),log('c','2026-03-04','08:00','p2'),log('d','2026-03-25','08:00','p3'),
  log('e','2026-01-05','08:00','p4'),log('f','2026-03-25','08:00','p4')];
 const office=[log('g','2026-03-02','08:00','acc','Accountant work(ONP)'),log('h','2026-03-10','08:00','acc','Vacation ONP'),log('i','2026-03-02','02:00','p1','Accountant work')];
 const at=today=>{const s=staffWeeks([{logs}],office,today);return w=>[...(s.get(w)||[])].sort();};
 const on=at('2026-04-08');
 assert.deepEqual(on('2026-03-02'),['p1','p2'],'the accountant is not counted; a project person who helped with the books is');
 assert.deepEqual(on('2026-03-09'),['p1'],'between two logs; p2 left: the last log is more than 30 days old');
 assert.deepEqual(on('2026-04-06'),['p1','p3','p4'],'not logged yet this week');
 assert.deepEqual(on('2026-04-13'),[],'nobody in the weeks ahead');
 assert.deepEqual(on('2026-02-02'),[],'p4 was away for more than 5 weeks');
 assert.deepEqual(at(null)('2026-03-30'),[]);
 const o=officeHours({projects:[{code:'1',name:'A',logs}],office,year:2026,today:'2026-04-08'}),i=o.weeks.indexOf('2026-04-06');
 assert.equal(o.people[i],3);assert.equal(o.capacity[i],120);assert.equal(o.others[o.weeks.indexOf('2026-03-02')],10,'her hours stay in Others');
});

test('Zoho update reads the CEG-UKRAINE time logs (read only) under OFFICE, without notes; a full update replaces them',async()=>{
 const store=await newStore(),calls=[];
 const z=new Zoho({region:'eu',portalId:'123',syncProjectCodes:['26520'],projects:{}},{},()=>{});
 let office=[{date:'2026-03-06',log_details:[log('o1','2026-03-06','08:00','p4','Vacation',{notes:'<p>private</p>'}),log('o2','2026-03-06','02:00','p4','Education')]}];
 z.all=async(path,key,params={})=>{calls.push({path,key,params});
  if(key==='projects')return [{id:'26520',name:'26520 Live Casino PG',start_date:'2026-03-01'},{id:'777',name:'CEG-UKRAINE'}];
  if(key==='time_logs')return path.includes('/777/')?office:[];return [];};
 assert.deepEqual(await z.sync(store),{ok:1,total:1},'the office project does not count as a project');
 assert.deepEqual((await store.catalog('live')).map(p=>p[0]).includes('Z777'),false);
 const officeCalls=calls.filter(c=>c.path.includes('/777/'));assert.ok(officeCalls.every(c=>c.key==='time_logs'),'only time logs are read');
 assert.equal(officeCalls[0].params.start_date,`${Number(new Date().toISOString().slice(0,4))-1}-01-01`);
 let logs=await store.records(officeCode,'logs');assert.deepEqual(logs.map(l=>l.id),['o1','o2']);assert.equal(logs[0].notes,undefined);assert.equal(logs[0].module_detail.name,'Vacation');
 const state=await store.officeState();assert.equal(state.zohoId,'777');assert.ok(state.lastFull);
 // Within a day: incremental, by modified time, adds and changes.
 calls.length=0;office=[{date:'2026-03-09',log_details:[log('o3','2026-03-09','01:00','p4','Education')]}];await z.sync(store);
 const inc=calls.find(c=>c.path.includes('/777/'));assert.equal(inc.params.fetch_by_modified_time,true);
 assert.deepEqual((await store.records(officeCode,'logs')).map(l=>l.id),['o1','o2','o3']);
 // A forced full update removes what Zoho no longer has.
 office=[{date:'2026-03-06',log_details:[log('o2','2026-03-06','02:00','p4','Education')]}];await z.sync(store,true);
 assert.deepEqual((await store.records(officeCode,'logs')).map(l=>l.id),['o2']);
 await store.db.close();
});

test('Zoho update without an office project, or with it switched off, reads nothing more',async()=>{
 const store=await newStore(),calls=[];
 const z=new Zoho({region:'eu',portalId:'123',syncProjectCodes:['26520'],projects:{},officeProject:''},{},()=>{});
 z.all=async(path,key)=>{calls.push(path);if(key==='projects')return [{id:'26520',name:'26520 Live Casino PG',start_date:'2026-03-01'},{id:'777',name:'CEG-UKRAINE'}];return [];};
 await z.sync(store);assert.ok(!calls.some(p=>p.includes('/777/')));assert.deepEqual(await store.records(officeCode,'logs'),[]);await store.db.close();
});

test('office hours belong to the Calendar schedule tab',()=>{assert.equal(tabOf('GET','/api/schedule/office-hours'),'schedule');});
