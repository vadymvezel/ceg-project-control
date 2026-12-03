import {holdPeriods} from '../schedule.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createStore} from '../store.mjs';
import {createScheduleStore,buildSchedule,buildPortfolio} from '../schedule.mjs';
import {snapshotFixture,folderDatabase} from './fixtures.mjs';
import {dayNumber,dayString,addDays,validateForecast,shiftForecast,resizeForecast,calendarExtent,periodDays} from '../public/schedule-data.js';

test('calendar dates and forecast manipulation use whole dates across leap days and DST',()=>{
 assert.equal(dayNumber('2026-02-30'),null);assert.equal(addDays('2024-02-28',1),'2024-02-29');assert.equal(addDays('2026-03-28',2),'2026-03-30');assert.equal(dayString(dayNumber('2026-10-25')),'2026-10-25');
 assert.equal(periodDays({start:'2026-11-18',end:'2026-11-18'}),1);
 assert.deepEqual(shiftForecast({start:'2026-11-18',end:'2026-11-24'},7),{start:'2026-11-25',end:'2026-12-01'});
 assert.deepEqual(resizeForecast({start:'2026-11-18',end:'2026-11-24'},'start',20),{start:'2026-11-24',end:'2026-11-24'});
 assert.deepEqual(resizeForecast({start:'2026-11-18',end:'2026-11-24'},'end',-20),{start:'2026-11-18',end:'2026-11-18'});
 assert.throws(()=>validateForecast('2026-11-20','2026-11-19'),/before/);assert.throws(()=>validateForecast('2026-02-30','2026-12-01'),/valid/);assert.deepEqual(validateForecast(null,null),{start:null,end:null});
 const extent=calendarExtent([{actual:{start:'2023-01-01',end:'2026-11-18'},forecast:{start:'2026-11-19',end:'2027-03-10'}}],'2026-11-18');assert(extent.from<dayNumber('2023-01-01'));assert(extent.to>dayNumber('2027-03-10'));
});

test('calendar source spans come only from logs, sections stay ordered, and summary totals count each log once',()=>{
 const f=snapshotFixture(),project={code:f.code,name:f.project.name,auto:{start:f.project.start_date,lastSynced:f.source.importedAt},manual:{erection:{Foundation:'Done'},submissionDates:{Foundation:'2026-11-30'}}};
 f.tasks[0].last_modified_time='2027-12-31T00:00:00Z';
 f.lists.push({id:'99',name:'26520_Roof',milestone:{name:'Erection'}});
 const result=buildSchedule({project,tasks:f.tasks,logs:f.logs,lists:f.lists,mapping:f.mapping});
 assert.deepEqual(result.rows.filter(r=>!r.summary).slice(0,4).map(r=>r.key),['erection:Foundation','erection:Horizontal','erection:Vertical','erection:Stairs']);
 const foundation=result.rows.find(r=>r.key==='erection:Foundation'),production=result.rows.find(r=>r.key==='production:all'),walls=result.rows.find(r=>r.key==='production:list:20');
 assert.equal(foundation.actual.start,'2026-11-16');assert.equal(foundation.actual.end,'2026-11-16');assert.equal(foundation.submission,'2026-11-30');assert.equal(foundation.forecast,null);assert.equal(foundation.manualStatus,'Done');
 assert.equal(production.actual.minutes,120);assert.equal(walls.actual.minutes,120);assert.equal(result.totals.minutes,240);assert.equal(result.totals.logCount,3);assert.equal(result.totals.end,'2026-11-16');
 assert(result.rows.findIndex(r=>r.key==='erection:list:99')<result.rows.findIndex(r=>r.key==='production:all'));
 assert.equal(result.rows.find(r=>r.key==='erection:Horizontal').actual.start,null);
 const extra=buildSchedule({project,tasks:f.tasks,logs:[...f.logs,{id:'unknown',module_detail:{id:'missing'},date:'2026-11-18',log_hour:'01:00'},{id:'no-date',module_detail:{id:'70'},log_hour:'00:30'}],lists:f.lists,mapping:f.mapping});assert.equal(extra.totals.minutes,330);assert.equal(extra.totals.undatedLogs,1);assert.equal(extra.rows.find(r=>r.key==='other:missing-task').actual.minutes,60);
});

test('portfolio has exactly Erection and Production for every project; section forecasts roll up without duplicate hours',()=>{
 const f=snapshotFixture(),schedule=buildSchedule({project:{code:'26520',name:'Casino',manual:{productionStatus:'Not in scope'}},tasks:f.tasks,logs:f.logs,lists:f.lists,mapping:f.mapping,forecasts:[{row_key:'erection:Foundation',start_day:'2026-11-10',end_day:'2026-11-20',version:1},{row_key:'erection:Vertical',start_day:'2026-11-21',end_day:'2026-12-03',version:1}]});
 const other=buildSchedule({project:{code:'26575',name:'Jefferson',manual:{}},tasks:[],logs:[],lists:[]});const result=buildPortfolio([other,schedule]);
 const summaries=result.rows.filter(r=>r.summary);assert.equal(summaries.length,4);assert(summaries.every(r=>['Erection','Production'].includes(r.name)));assert(result.rows.length>summaries.length,'section rows are available for the Details view');assert.equal(result.totals.minutes,240);assert.equal(summaries[0].projectCode,'26575');
 const erection=result.rows.find(r=>r.key==='26520|erection:all');assert.equal(erection.forecast.start,'2026-11-10');assert.equal(erection.forecast.end,'2026-12-03');assert.equal(erection.forecastSource,'sections');assert.equal(erection.sourceKey,'erection:all');assert.equal(result.rows.find(r=>r.key==='26520|production:all').manualStatus,'Not in scope');
});

test('forecasts persist independently from sync and manual fields, with atomic version protection and audit history',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-calendar-')),file=folderDatabase(dir);let s=await createStore(file),calendar=createScheduleStore(s);try{
  const before=await s.manual('live','26520');const a=await calendar.save('26520','erection:Foundation',{start:'2026-11-20',end:'2026-12-01'},0,['erection:Foundation']);assert.equal(a.version,1);
  const same=await calendar.save('26520','erection:Foundation',{start:'2026-11-20',end:'2026-12-01'},1,['erection:Foundation']);assert.equal(same.version,1);
  await assert.rejects(calendar.save('26520','erection:Foundation',{start:'2026-11-21',end:'2026-12-02'},0,['erection:Foundation']),e=>e.status===409);
  await assert.rejects(calendar.save('26520','unknown',{start:'2026-11-20',end:'2026-11-21'},0,['erection:Foundation']),/Unknown/);
  await s.commitSync('26520',{summary:{},tasks:[],logs:[],lists:[],full:true},new Date().toISOString());assert.equal((await s.manual('live','26520')).version,before.version);assert.deepEqual(await s.manual('live','26520'),before);
  await s.db.close();s=await createStore(file);calendar=createScheduleStore(s);assert.equal((await calendar.read('26520'))[0].end_day,'2026-12-01');assert.equal((await calendar.read('26535')).length,0);
  const cleared=await calendar.save('26520','erection:Foundation',{start:null,end:null},1,['erection:Foundation']);assert.equal(cleared.version,2);assert.equal(cleared.start_day,null);assert.equal((await s.db.get("SELECT count(*) n FROM events WHERE kind='forecast'")).n,2);
 }finally{await s.db.close();rmSync(dir,{recursive:true,force:true});}
});

test('hold and block periods are rebuilt from saved edits; actual work is recorded per day',()=>{
 const history=[{day:'2026-11-05',before:{erection:{Foundation:'In progress'},risk:'On track'},after:{erection:{Foundation:'On hold'},risk:'On track'}},{day:'2026-11-09',before:{erection:{Foundation:'On hold'}},after:{erection:{Foundation:'In progress'}}}];
 assert.deepEqual(holdPeriods(history,'erection.Foundation'),[{start:'2026-11-05',status:'hold',end:'2026-11-09'}]);
 assert.deepEqual(holdPeriods([{day:'2026-11-12',before:{risk:'On track'},after:{risk:'Blocked'}}],'risk'),[{start:'2026-11-12',status:'block',end:null}]);
 assert.deepEqual(holdPeriods([],'risk'),[]);
 const f=snapshotFixture(),s=buildSchedule({project:{code:'26520',name:'Casino',manual:{}},tasks:f.tasks,logs:f.logs,lists:f.lists,mapping:f.mapping,daily:true});
 const total=s.rows.filter(r=>r.summary).reduce((n,r)=>n+Object.values(r.actual.days).reduce((a,b)=>a+b,0),0);assert.equal(total,s.totals.minutes);
 assert.equal(s.rows.filter(r=>!r.summary).flatMap(r=>r.daily||[]).reduce((n,x)=>n+x.minutes,0),s.totals.minutes);
});
