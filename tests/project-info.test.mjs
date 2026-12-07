// Project window B+: category status and notes, comments under statuses, plan hours from Team assignments and the
// cumulative plan vs actual with a forecast at the recent pace.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createPeople} from '../people.mjs';
import {createProjectStatus} from '../project-status.mjs';
import {validateCategoryStatus,validateStatusComment,categoryStatusLabel,plannedDays,hoursTimeline} from '../public/project-info-data.js';
import {timelineSvg} from '../public/project-view.js';

test('category status and comment rules',()=>{
 assert.deepEqual(validateCategoryStatus({category:' WALL ',status:'hold_ae',note:'  waiting   for\nA/E  '}),{category:'WALL',status:'hold_ae',note:'waiting for A/E'});
 assert.equal(validateCategoryStatus({category:'TEE'}).status,'not_started');
 assert.throws(()=>validateCategoryStatus({category:'TEE',status:'done'}),/Unknown category status/);
 assert.throws(()=>validateCategoryStatus({category:'  '}),/Choose a category/);
 assert.equal(validateCategoryStatus({category:'X',note:'a'.repeat(400)}).note.length,300);
 assert.equal(categoryStatusLabel('hold_ceg'),'Hold (CEG)');assert.equal(categoryStatusLabel('nope'),'Not started');
 assert.deepEqual(validateStatusComment({section:'erection:Vertical',body:' Waiting for EOR '}),{section:'erection:Vertical',body:'Waiting for EOR'});
 for(const section of ['masters','production','phase:FAB-1'])assert.equal(validateStatusComment({section,body:'x'}).section,section);
 assert.throws(()=>validateStatusComment({section:'erection:Roof',body:'x'}),/Unknown status/);
 assert.throws(()=>validateStatusComment({section:'masters',body:'  '}),/Write a comment/);
});

test('planned hours: load of an 8-hour day, weekdays only, holidays skipped',()=>{
 // Mon 7 Dec 2026 – Sun 13 Dec 2026, 50 %; Wed 9 Dec is a holiday; another project's row is ignored.
 const plan=plannedDays([{code:'26535',start:'2026-12-07',end:'2026-12-13',load:50},{code:'26545',start:'2026-12-07',end:'2026-12-07',load:100},{code:'26535',start:'2026-12-07',end:'2026-12-07',load:25}],'26535',[{day:'2026-12-09'}]);
 assert.deepEqual([...plan],[['2026-12-07',360],['2026-12-08',240],['2026-12-10',240],['2026-12-11',240]]);
});

test('timeline: plan starts from the work already logged; forecast at the recent pace',()=>{
 const actual=new Map([['2026-11-02',600],['2026-11-30',480],['2026-12-01',480]]);
 const plan=new Map([['2026-12-01',480],['2026-12-02',480],['2026-12-03',480],['2026-12-04',480]]);
 const t=hoursTimeline({actual,plan,today:'2026-12-02',deadline:'2026-12-04'});
 assert.equal(t.from,'2026-11-02');assert.equal(t.done,1560);
 assert.deepEqual(t.plan[0],['2026-11-30',1080],'plan anchored at the cumulative of the day before it starts');
 assert.equal(t.planTotal,1080+4*480);assert.equal(t.planToDate,1080+2*480);assert.equal(t.gap,1560-2040);
 assert.equal(t.pacePerDay,Math.round(1560/56),"all logs fall within the last 8 weeks");
 assert.ok(t.finish>'2026-12-04'&&t.daysVsDeadline>0,'behind: the forecast is after the deadline');
 assert.equal(t.actual.at(-1)[0],'2026-12-02','actual line runs to today');
 // Without a plan: no gap, no forecast. Without anything: null.
 const bare=hoursTimeline({actual,today:'2026-12-02'});assert.equal(bare.planTotal,null);assert.equal(bare.finish,null);assert.equal(bare.gap,null);
 assert.equal(hoursTimeline({actual:new Map(),today:'2026-12-02'}),null);
 // All planned work done: the forecast is today.
 assert.equal(hoursTimeline({actual:new Map([['2026-12-01',5000],['2026-12-02',600]]),plan:new Map([['2026-12-02',480]]),today:'2026-12-02'}).finish,'2026-12-02');
});

test('the timeline chart is SVG without inline styles',()=>{
 const t=hoursTimeline({actual:new Map([['2026-11-02',600],['2026-12-01',480]]),plan:new Map([['2026-12-01',480],['2026-12-10',480]]),today:'2026-12-02',deadline:'2026-12-20'});
 const svg=timelineSvg(t,[{start:'2026-11-10',end:'2026-11-20',status:'hold'}],{submissionDates:{Vertical:'2026-12-15',Stairs:''}});
 assert.match(svg,/^<svg /);assert.doesNotMatch(svg,/style=/);
 for(const c of ['tl-plan','tl-actual','tl-hold','tl-sub','tl-today','tl-deadline','tl-gap'])assert.ok(svg.includes(c),c);
 assert.match(svg,/Vertical · planned submission/);assert.doesNotMatch(svg,/Stairs/);
});

test('status comments and category rows are stored, versioned and logged',async()=>{
 const s=await seedPeople(await newStore()),people=createPeople(s),status=createProjectStatus(s,people);
 await people.rename('test:Master',{name:'Mariia Kyryliak',handle:'mariia'});
 const c=await status.comment({by:'master',code:'26535',section:'erection:Vertical',body:'Waiting for the EOR answer'});
 assert.equal(c.authorName,'Mariia Kyryliak');
 await status.comment({by:'you',code:'26535',section:'erection:Vertical',body:'Answer received'});
 let got=await status.get('26535');
 assert.equal(got.comments['erection:Vertical'].body,'Answer received','the latest comment is shown');
 assert.deepEqual(await status.get('26545'),{comments:{},categories:[]});
 const a=await status.saveCategory({by:'you',code:'26535',category:'WALL',status:'in_progress',note:'Gridline A',version:0});
 assert.equal(a.version,1);
 const b=await status.saveCategory({by:'master',code:'26535',category:'WALL',status:'hold_ae',note:'',version:1});
 assert.equal(b.version,2);
 await assert.rejects(status.saveCategory({by:'you',code:'26535',category:'WALL',status:'not_started',version:1}),e=>e.status===409);
 got=await status.get('26535');assert.deepEqual(got.categories.map(x=>[x.category,x.status,x.version]),[['WALL','hold_ae',2]]);
 await assert.rejects(status.comment({by:'you',code:'',section:'masters',body:'x'}),e=>e.status===400);
 const kinds=(await s.db.all("SELECT kind FROM events WHERE kind IN ('status-comment','category-status') ORDER BY id")).map(r=>r.kind);
 assert.deepEqual(kinds,['status-comment','status-comment','category-status','category-status']);
});

test('the project window scrolls as one page on wide screens too',async()=>{
 const {readFile}=await import('node:fs/promises');
 const css=await readFile(new URL('../public/style.css',import.meta.url),'utf8');
 const old=css.indexOf('#detail[data-view="info"] .dialogbody{display:flex;flex-direction:column;overflow:hidden}'),fix=css.lastIndexOf('#detail.pv-info .dialogbody{display:block;overflow-y:auto');
 assert.ok(fix>old,'the B+ rule comes after the old fit-to-window rule, so it wins');
});
