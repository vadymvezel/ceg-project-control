import {holdPeriods} from '../schedule.mjs';
import {holdSpans} from '../public/schedule-data.js';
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

test('calendar hold lines: start marked, open holds run to today, duplicates shown once, clipped to the view',()=>{
 const n=dayNumber,from=n('2026-11-01'),to=n('2026-12-31');
 const spans=holdSpans([
  {status:'hold',start:'2026-11-10',end:'2026-11-20'},
  {status:'hold',start:'2026-11-10',end:'2026-11-20'},
  {status:'block',start:'2026-12-01',end:null},
  {status:'hold',start:'1970-01-01',end:'2026-11-05'},
  {status:'hold',start:'2026-01-01',end:'2026-02-01'}],from,to,'2026-12-13');
 assert.equal(spans.length,3);
 assert.deepEqual(spans[0],{status:'hold',start:from,end:n('2026-11-04'),marked:false,open:false,since:null,until:'2026-11-05'});
 assert.deepEqual(spans[1],{status:'hold',start:n('2026-11-10'),end:n('2026-11-19'),marked:true,open:false,since:'2026-11-10',until:'2026-11-20'});
 assert.deepEqual(spans[2],{status:'block',start:n('2026-12-01'),end:n('2026-12-13'),marked:true,open:true,since:'2026-12-01',until:null});
});

test('calendar sorting: newest, number, name, problems first, next submission, latest work',async()=>{
 const {sortProjectCodes}=await import('../public/schedule-data.js');
 const projects=[{code:'26520',name:'Live Casino',manual:{risk:'Complete'}},{code:'26566',name:'Aura',manual:{risk:'On hold'}},{code:'26575',name:'Jefferson',manual:{risk:'On track'}}];
 const rows=[{projectCode:'26520',submission:'2026-12-20',actualSubmission:'2026-12-19',actual:{end:'2026-12-10'}},{projectCode:'26566',submission:'2027-01-05',actual:{end:'2026-11-30'}},{projectCode:'26575',submission:'2026-12-28',actual:{end:'2026-12-03'}}];
 const codes=['26575','26566','26520'];
 assert.deepEqual(sortProjectCodes(codes,rows,projects,'newest'),['26575','26566','26520']);
 assert.deepEqual(sortProjectCodes(codes,rows,projects,'code'),['26520','26566','26575']);
 assert.deepEqual(sortProjectCodes(codes,rows,projects,'name'),['26566','26575','26520']);
 assert.deepEqual(sortProjectCodes(codes,rows,projects,'status'),['26566','26575','26520']);
 assert.deepEqual(sortProjectCodes(codes,rows,projects,'submission'),['26575','26566','26520'],'a made submission does not count');
 assert.deepEqual(sortProjectCodes(codes,rows,projects,'work'),['26520','26575','26566']);
});

test('calendar sections count drawings by the PDF folders; unknown PDFs give no count',async()=>{
 const {pdfProgress}=await import('../public/schedule-data.js');
 const items=[{name:'26520_DT-001',categoryId:'7',pdf:'ukr'},{name:'DT-002',categoryId:'7',pdf:null},{name:'W-1',categoryId:'9',pdf:'drawn'}];
 const p=pdfProgress({pdfAvailable:true,items});
 assert.deepEqual(p.get('7'),{total:2,drawn:1});assert.deepEqual(p.get('9'),{total:1,drawn:1});
 assert.equal(pdfProgress({pdfAvailable:false,items}),null);assert.equal(pdfProgress(null),null);
});

test('calendar sorting by finish: forecast finish, else last logged work, soonest first',async()=>{
 const {sortProjectCodes}=await import('../public/schedule-data.js');
 const rows=[{projectCode:'1',summary:true,forecast:{start:'2027-01-01',end:'2027-03-01'},actual:{end:'2026-12-01'}},{projectCode:'2',summary:true,forecast:null,actual:{end:'2026-10-01'}},{projectCode:'3',summary:true,forecast:null,actual:{end:null}}];
 assert.deepEqual(sortProjectCodes(['3','1','2'],rows,[],'finish'),['2','1','3']);
});

test('calendar sorting: hours, last 4 weeks, longest on hold, team, and reverse',async()=>{
 const {sortProjectCodes,calendarSorts}=await import('../public/schedule-data.js');
 const rows=[
  {projectCode:'26501',key:'26501|erection:Foundation',group:'erection',actual:{minutes:600,days:{'2026-12-10':600}},holds:[{status:'hold',start:'2026-11-01',end:null}]},
  {projectCode:'26502',key:'26502|production:list:1',group:'production',actual:{minutes:6000,days:{'2026-01-10':6000}},holds:[{status:'hold',start:'2026-12-01',end:null}]},
  {projectCode:'26503',key:'26503|erection:Foundation',group:'erection',actual:{minutes:60,days:{'2026-12-12':60}},holds:[]}];
 const projects=[{code:'26501',auto:{team:'Tekla'}},{code:'26502',auto:{team:'Revit'}},{code:'26503',auto:{team:'Revit'}}],codes=['26501','26502','26503'],today='2026-12-13';
 const sort=(by,o={})=>sortProjectCodes(codes,rows,projects,by,{today,...o});
 assert.deepEqual(sort('hours'),['26502','26501','26503']);
 assert.deepEqual(sort('recent'),['26501','26503','26502']);
 assert.deepEqual(sort('hold'),['26501','26502','26503']);
 assert.deepEqual(sort('team'),['26503','26502','26501']);
 assert.deepEqual(sort('productionHours'),['26502','26503','26501']);
 assert.deepEqual(sort('hours',{reverse:true}),['26503','26501','26502']);
 assert.ok(calendarSorts.length>=17&&calendarSorts.every(([k,l])=>k&&l));
});

test('calendar: a hold says why, from the note written when it was set',async()=>{
 const {holdReasons}=await import('../schedule.mjs');
 const n=(day,text)=>({at:day+'T09:00:00.000Z',author:'OVV',text});
 const notes=[n('2026-11-05','⏸ HOLD (CEG) · F on hold · Waiting for drawings · rev B'),n('2026-11-06','Just a note'),n('2026-11-20','⏸ HOLD (Sub) · 11.25.26 Re submitted for approval'),n('2026-11-21','⏸ no tag here')];
 assert.deepEqual(holdReasons(notes).map(r=>[r.fields,r.text]),[[['risk','erection.Foundation'],'Waiting for drawings · rev B'],[['risk'],'11.25.26 Re submitted for approval']]);
 const m=(risk,Foundation)=>({risk,erection:{Foundation}}),history=[{day:'2026-11-05',before:m('On track','In progress'),after:m('On hold','On hold')},{day:'2026-11-09',before:m('On hold','On hold'),after:m('On track','In progress')},{day:'2026-11-20',before:m('On track','In progress'),after:m('HOLD (Sub)','In progress')}];
 const s=buildSchedule({project:{code:'26520',name:'Casino',manual:{}},history,notes}),row=s.rows.find(r=>r.key==='erection:Foundation');
 assert.deepEqual(row.holds.map(h=>[h.field,h.label,h.start,h.end,h.reason]),[['erection.Foundation','On hold','2026-11-05','2026-11-09','Waiting for drawings · rev B'],['risk','On hold','2026-11-05','2026-11-09','Waiting for drawings · rev B'],['risk','HOLD (Sub)','2026-11-20',null,'11.25.26 Re submitted for approval']]);
 const spans=holdSpans(row.holds.filter(h=>h.field==='risk'),dayNumber('2026-11-01'),dayNumber('2026-12-31'),'2026-12-17');
 assert.deepEqual([spans[1].label,spans[1].reason,spans[1].reasonBy,spans[1].open],['HOLD (Sub)','11.25.26 Re submitted for approval','OVV',true]);
 assert.equal(buildSchedule({project:{code:'26520',name:'Casino',manual:{}},history}).rows[0].holds.at(-1).reason,undefined,'no note: no reason');
});
