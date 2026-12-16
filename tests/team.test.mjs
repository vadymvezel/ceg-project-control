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
test('birthdays: day and month only, kept when the team or hidden flag is saved, logged',async()=>{
 const {cleanBirthday}=await import('../team.mjs');
 assert.equal(cleanBirthday('24.08'),'08-24');assert.equal(cleanBirthday('2-9'),'02-09');assert.equal(cleanBirthday('29.02'),'02-29');assert.equal(cleanBirthday(''),null);
 assert.throws(()=>cleanBirthday('31.04'),/no such day/);assert.throws(()=>cleanBirthday('1990-08-24'),/day and month/,'no year is stored');
 const store=await newStore(),team=createTeamStore(store);
 assert.equal((await team.savePerson({name:'Olena',team:'Tekla',birthday:'24.08'})).birthday,'08-24');
 await team.savePerson({name:'Olena',team:'Revit',hidden:false});
 assert.deepEqual((await team.people()).find(p=>p.name==='Olena'),{name:'Olena',team:'Revit',hidden:false,birthday:'08-24',startDate:null},'saving the team keeps the birthday');
 await team.savePerson({name:'Olena',team:'Revit',birthday:''});assert.equal((await team.people())[0].birthday,null);
 const log=(await store.db.all("SELECT message FROM events WHERE kind='team' ORDER BY id")).map(r=>r.message);
 assert.deepEqual(log,['Birthday of Olena set to 08-24','Birthday of Olena removed']);
});

test('month calendar: weeks Monday to Sunday, birthdays, time off past and coming, holidays, coming up',async()=>{
 const {monthWeeks,monthEvents,upcoming,birthdayIn,monthHtml}=await import('../public/team-month.js');
 const weeks=monthWeeks(2026,11);
 assert.equal(weeks[0][0].day,'2026-11-30','December 2026 starts on Tuesday: the week from Monday 30 November');
 assert.equal(weeks.at(-1)[6].day,'2027-01-03');assert.equal(weeks.length,5);assert.ok(weeks[0][5].weekend&&!weeks[0][0].inMonth);
 assert.equal(birthdayIn(2027,'02-29'),'2027-02-28');assert.equal(birthdayIn(2028,'02-29'),'2028-02-29');
 const data={people:[{name:'Olena K',birthday:'12-24'},{name:'Ivan P',birthday:'01-02'},{name:'No Date'}],
  timeOff:[{id:1,person:'Ivan P',kind:'Vacation',start:'2026-12-01',end:'2026-12-04',note:''},{id:2,person:'Olena K',kind:'Sick leave',start:'2026-12-14',end:'2026-12-15',note:''}],
  holidays:[{day:'2026-12-25',name:'Christmas'}]};
 const ev=monthEvents(weeks,data,'2026-12-10');
 assert.deepEqual(ev.get('2026-12-24').birthdays,['Olena K']);assert.deepEqual(ev.get('2027-01-02').birthdays,['Ivan P'],'the next year in the last week too');
 assert.equal(ev.get('2026-12-02').off[0].past,true);assert.equal(ev.get('2026-12-14').off[0].past,false);assert.equal(ev.get('2026-12-14').off[0].first,true);
 assert.equal(ev.get('2026-12-25').holiday,'Christmas');
 const soon=upcoming(data,'2026-12-10');
 assert.deepEqual(soon.map(s=>[s.kind,s.day,s.name]),[['off','2026-12-14','Olena K'],['birthday','2026-12-24','Olena K'],['birthday','2027-01-02','Ivan P']]);
 const html=monthHtml({y:2026,m:11,data,people:data.people,today:'2026-12-10'});
 assert.match(html,/December 2026/);assert.match(html,/🎂 1 birthday · 🏖 2 people away/,"counts only the month itself");assert.match(html,/data-tm-off="1"/);assert.ok(!/style=/.test(html),'no inline styles (CSP)');
});

test('start date with CEG: set by the administrator only, kept with the rest, the anniversary in the month',async()=>{
 const {cleanStart}=await import('../team.mjs'),{requiredRole}=await import('../auth.mjs'),{anniversaryIn,monthWeeks,monthEvents,upcoming,monthHtml}=await import('../public/team-month.js');
 assert.equal(requiredRole('POST','/api/team/start'),'Admin');assert.equal(requiredRole('POST','/api/team/person'),'Planner');
 assert.equal(cleanStart(''),null);assert.equal(cleanStart('2020-02-29'),'2020-02-29');
 for(const bad of ['2021-02-29','12.03.2021','0021-03-12','2031-01-01'])assert.throws(()=>cleanStart(bad,'2026-12-16'),e=>e.status===400,bad);
 const store=await newStore(),team=createTeamStore(store);
 await team.saveStart('Olena',"2021-12-20");await team.savePerson({name:'Olena',team:'Tekla',birthday:'24.08'});
 assert.deepEqual((await team.people())[0],{name:'Olena',team:'Tekla',hidden:false,birthday:'08-24',startDate:'2021-12-20'});
 assert.equal((await team.saveMyBirthday('Olena','05.03')).birthday,'03-05');assert.equal((await team.mine('Olena')).startDate,'2021-12-20','a person sees it but their own saving keeps it');
 await team.saveStart('Olena','2021-12-20');await team.saveStart('Olena','');
 assert.deepEqual((await team.people())[0],{name:'Olena',team:'Tekla',hidden:false,birthday:'03-05',startDate:null});
 const log=(await store.db.all("SELECT message FROM events WHERE kind='team' ORDER BY id")).map(r=>r.message);
 assert.deepEqual([log[0],log.at(-1),log.length],['Olena with CEG since 2021-12-20','Start date of Olena removed',4]);
 assert.equal(anniversaryIn(2021,'2021-12-20'),null,'not on the first day itself');assert.deepEqual(anniversaryIn(2027,'2020-02-29'),{day:'2027-02-28',years:7});
 const people=[{name:'Olena K',startDate:'2021-12-20'},{name:'Ivan P',startDate:'2026-01-02'},{name:'New One',startDate:'2026-12-18'}],data={people,timeOff:[],holidays:[]};
 const ev=monthEvents(monthWeeks(2026,11),data,'2026-12-16');
 assert.deepEqual(ev.get('2026-12-20').jubilees,[{name:'Olena K',years:5}]);assert.deepEqual(ev.get('2027-01-02').jubilees,[{name:'Ivan P',years:1}]);assert.equal(ev.get('2026-12-18'),undefined);
 assert.deepEqual(upcoming(data,'2026-12-16').map(s=>[s.kind,s.day,s.years]),[['jubilee','2026-12-20',5],['jubilee','2027-01-02',1]]);
 const html=monthHtml({y:2026,m:11,data,people,today:'2026-12-16'});assert.match(html,/🎉 1 anniversary/);assert.match(html,/🎉 5 years · Olena/);assert.match(html,/1 year with CEG/);assert.ok(!/style=/.test(html));
});

test('own e-mail: everyone their own, stays after the next sign-in, empty goes back to the sign-in one',async()=>{
 const {createPeople}=await import('../people.mjs'),{requiredRole}=await import('../auth.mjs'),store=await newStore(),people=createPeople(store);
 assert.equal(requiredRole('POST','/api/profile/email'),'Viewer');
 const me=await people.ensure({account:'windows:x\\ok',name:'Olena K',email:null,role:'Viewer'}),other=await people.ensure({account:'windows:x\\ip',name:'Ivan P',email:'ivan@sign.in',role:'Viewer'});
 assert.equal((await people.setEmail(me.id,' olena@company.example ')).email,'olena@company.example');
 assert.equal((await people.ensure({account:'windows:x\\ok',name:'Olena K',email:null,role:'Planner'})).email,'olena@company.example');assert.equal((await people.get(me.id)).email,'olena@company.example');
 for(const bad of ['olena','a@b','a b@c.ua','a@b.ua,c@d.ua','<a@b.ua>'])await assert.rejects(people.setEmail(me.id,bad),e=>e.status===400,bad);
 await people.setEmail(other.id,'ivan@own.example');assert.equal((await people.setEmail(other.id,'')).email,'ivan@sign.in');assert.equal((await people.setEmail(me.id,'')).email,null);
 const log=(await store.db.all("SELECT message FROM events WHERE kind='people' ORDER BY id")).map(r=>r.message);
 assert.equal(log.length,4);assert.ok(!log.join().includes('@'),'the address itself is not in the log');
});

test('my birthday and time off: everyone their own, never someone else\'s',async()=>{
 const {teamNameFor}=await import('../team.mjs');
 assert.equal(teamNameFor(['Olena Kovalenko','Ivan P'],'  olena   kovalenko '),'Olena Kovalenko','the full name in CEG One, spaces and case aside');
 assert.equal(teamNameFor(['Olena Kovalenko'],'Olena'),null,'a first name alone is not enough');
 const store=await newStore(),team=createTeamStore(store);
 await team.savePerson({name:'Olena',team:'Tekla',hidden:false});
 assert.equal((await team.saveMyBirthday('Olena','05.03')).birthday,'03-05');
 assert.deepEqual((await team.people()).find(p=>p.name==='Olena'),{name:'Olena',team:'Tekla',hidden:false,birthday:'03-05',startDate:null},'the team stays');
 const mine=await team.saveMyTimeOff('Olena',{person:'Ivan',kind:'Vacation',start:'2027-01-10',end:'2027-01-14',note:''});
 assert.equal(mine.person,'Olena','always for the person herself');
 const ivans=await team.saveTimeOff({person:'Ivan',kind:'Vacation',start:'2027-02-01',end:'2027-02-03',note:''});
 await assert.rejects(team.saveMyTimeOff('Olena',{...ivans,start:'2027-02-02'}),e=>e.status===403,'not someone else\'s');
 await assert.rejects(team.saveMyTimeOff('Olena',{id:ivans.id,version:ivans.version,delete:true}),e=>e.status===403);
 const changed=await team.saveMyTimeOff('Olena',{...mine,end:'2027-01-15'});assert.equal(changed.end,'2027-01-15');
 assert.deepEqual((await team.mine('Olena')).timeOff.map(o=>o.end),['2027-01-15']);
 await team.saveMyTimeOff('Olena',{id:changed.id,version:changed.version,delete:true});assert.equal((await team.mine('Olena')).timeOff.length,0);
});
