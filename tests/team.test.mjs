import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore} from '../store.mjs';
import {createTeamStore,buildTeamFact,teamView} from '../team.mjs';
import {workingDays,plannedHours,weeklyLoad,loadLevel,lanes,validateAssignment,validateTimeOff,validateHoliday,offDays,orthodoxEaster,ukrainianHolidays} from '../public/team-data.js';
import {dayNumber} from '../public/schedule-data.js';
import {newStore} from './fixtures.mjs';
const projects=[{code:'26575',works:[{key:'erection:Foundation',name:'Foundation',group:'erection'},{key:'production:list:1',name:'Plates',group:'production'}]}];
const plan=(start,end,load=100)=>({start,end,load});

test('working days, planned hours and weekly load count Monday–Friday only',()=>{
 assert.equal(workingDays(dayNumber('2026-11-23'),dayNumber('2026-11-29')),5);
 assert.equal(workingDays(dayNumber('2026-11-28'),dayNumber('2026-11-29')),0,'a weekend has no working days');
 assert.equal(plannedHours([plan('2026-11-23','2026-12-06')],dayNumber('2026-11-23'),dayNumber('2026-11-29')),40);
 assert.equal(plannedHours([plan('2026-11-23','2026-11-25',50)],dayNumber('2026-11-23'),dayNumber('2026-11-29')),12);
 const weeks=weeklyLoad({assignments:[plan('2026-11-25','2026-12-01'),plan('2026-11-23','2026-11-29',50)],fact:[{date:'2026-11-24',minutes:450},{date:'2026-12-01',minutes:60}],from:dayNumber('2026-11-25'),to:dayNumber('2026-12-06')});
 assert.equal(weeks.length,2);assert.equal(weeks[0].start,dayNumber('2026-11-23'),'weeks start on Monday');
 assert.deepEqual([weeks[0].capacity,weeks[0].planned,weeks[0].logged],[40,44,7.5]);assert.deepEqual([weeks[1].planned,weeks[1].logged],[16,1]);
 assert.deepEqual([loadLevel(null),loadLevel(0),loadLevel(50),loadLevel(90),loadLevel(110),loadLevel(111)],['none','free','ok','full','full','over']);
});
test('overlapping assignments get separate lanes',()=>{
 const r=lanes([{id:1,start:'2026-12-01',end:'2026-12-10'},{id:2,start:'2026-12-05',end:'2026-12-20'},{id:3,start:'2026-12-11',end:'2026-12-12'}]);
 assert.deepEqual(r.map(x=>[x.id,x.lane]),[[1,0],[2,1],[3,0]]);
});
test('assignments accept only Erection sections and Production categories of the chosen project',()=>{
 const ok={person:' Ivan ',code:'26575',workKey:'production:list:1',start:'2026-12-01',end:'2026-12-12',load:50};
 assert.equal(validateAssignment(ok,{projects}).person,'Ivan');assert.equal(validateAssignment({...ok,load:12.5},{projects}).load,12.5,'1 h a day of background work');
 for(const [bad,message] of [[{workKey:'other:missing-task'},/Erection section/],[{code:'99999'},/project/],[{end:'2026-11-30'},/before start/],[{load:0},/Load/],[{load:12.345},/Load/],[{load:4},/Load/],[{start:'2026-02-30'},/valid/],[{person:''},/person/]])
  assert.throws(()=>validateAssignment({...ok,...bad},{projects}),message);
});
test('assignments are saved, versioned, logged and deleted; people keep a manual team and hidden flag',async()=>{
 {
  const store=await newStore(),team=createTeamStore(store);
  const a=await team.saveAssignment({person:'Ivan',code:'26575',workKey:'erection:Foundation',start:'2026-12-01',end:'2026-12-12',load:100},projects);
  assert.equal(a.version,1);const b=await team.saveAssignment({...a,end:'2026-12-19'},projects);assert.equal(b.version,2);assert.equal(b.end,'2026-12-19');
  await assert.rejects(team.saveAssignment({...a,end:'2026-12-26'},projects),/another window/);
  await assert.rejects(team.deleteAssignment(a.id,1),/another window/);
  assert.deepEqual(await team.deleteAssignment(a.id,2),{deleted:true});assert.equal((await team.assignments()).length,0);
  assert.equal((await store.db.get("SELECT COUNT(*) n FROM events WHERE kind='assignment'")).n,3);
  const quarter=await team.saveAssignment({person:'Ivan',code:'26575',workKey:'erection:Foundation',start:'2026-12-01',end:'2026-12-12',load:12.5},projects);assert.equal(quarter.load,12.5,'a fractional load is kept exactly');
  await team.savePerson({name:'Ivan',team:'Tekla',hidden:true});await assert.rejects(team.savePerson({name:'Ivan',team:'Other'}),/Tekla or Revit/);
  const fact=buildTeamFact([{code:'26575',name:'Jefferson',team:'Revit',plan:{rows:[{key:'erection:all',summary:true,group:'erection'},{key:'erection:Foundation',name:'Foundation',group:'erection'},{key:'other:missing-task',name:'Other',group:'other'}]},daily:{rows:[{key:'erection:Foundation',name:'Foundation',daily:[{date:'2026-11-20',name:'Ivan',minutes:240},{date:'2026-11-20',name:'Olga',minutes:60},{date:'2025-01-01',name:'Old',minutes:60}]}]}}],'2026-11-27');
  assert.deepEqual(fact.projects[0].works.map(w=>w.key),['erection:Foundation'],'only Erection sections and Production categories can be planned');
  assert.deepEqual(fact.people.map(p=>p.name).sort(),['Ivan','Olga'],'people without logs in 120 days are left out');
  const view=await teamView(fact,team);const ivan=view.people.find(p=>p.name==='Ivan'),olga=view.people.find(p=>p.name==='Olga');
  assert.deepEqual([ivan.team,ivan.teamSource,ivan.hidden],['Tekla','manual',true]);assert.deepEqual([olga.team,olga.teamSource],['Revit','auto']);
  await store.db.close();
 }
});

test('holidays and time off reduce capacity and planned hours',()=>{
 const off=offDays([{day:'2026-12-25',name:'Christmas'}],[{start:'2026-12-22',end:'2026-12-23'}]);
 assert.equal(workingDays(dayNumber('2026-12-21'),dayNumber('2026-12-27'),off),2,'Mon, Thu left');
 const [w]=weeklyLoad({assignments:[plan('2026-12-21','2026-12-27')],fact:[],from:dayNumber('2026-12-21'),to:dayNumber('2026-12-27'),off});
 assert.deepEqual([w.capacity,w.planned],[16,16]);
 assert.throws(()=>validateTimeOff({person:'Ivan',kind:'Holiday',start:'2026-12-01',end:'2026-12-02'}),/type/);
 assert.equal(validateTimeOff({person:'Ivan',kind:'Vacation',start:'2026-12-01',end:'2026-12-02'}).kind,'Vacation');
 assert.throws(()=>validateHoliday({day:'2026-13-01',name:'X'}),/valid date/);assert.throws(()=>validateHoliday({day:'2026-12-25',name:' '}),/name/);
});
test('Ukrainian public holidays include Orthodox Easter and Trinity',()=>{
 assert.deepEqual([orthodoxEaster(2025),orthodoxEaster(2026),orthodoxEaster(2027)],['2025-04-20','2026-04-12','2027-05-02']);
 const h=ukrainianHolidays(2027);assert.equal(h.length,11);assert.ok(h.some(x=>x.day==='2027-06-20'&&x.name==='Trinity'));assert.ok(h.some(x=>x.day==='2027-12-25'));
});
test('time off and holidays are stored, versioned and listed',async()=>{
 {
  const store=await newStore(),team=createTeamStore(store);
  const o=await team.saveTimeOff({person:'Olga',kind:'Vacation',start:'2026-12-21',end:'2026-12-31'});assert.equal(o.version,1);
  await assert.rejects(team.saveTimeOff({...o,version:5}),/another window/);
  assert.equal((await team.saveTimeOff({...o,kind:'Sick leave'})).kind,'Sick leave');
  await team.saveHoliday({day:'2026-12-25',name:'Christmas'});await team.saveHoliday({day:'2026-12-25',name:'Christmas Day'});
  assert.deepEqual(await team.holidays(),[{day:'2026-12-25',name:'Christmas Day'}]);
  const view=await teamView({projects:[],people:[],fact:[]},team);assert.equal(view.timeOff.length,1);assert.equal(view.holidays.length,1);assert.ok(view.people.some(p=>p.name==='Olga'),'a person with only time off still shows');
  await team.deleteHoliday('2026-12-25');assert.equal((await team.holidays()).length,0);assert.deepEqual(await team.deleteTimeOff(o.id,2),{deleted:true});
  await store.db.close();
 }
});