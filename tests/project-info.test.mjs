// Project window B+: category status and notes, comments under statuses, plan hours from Team assignments and the
// cumulative plan vs actual with a forecast at the recent pace.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createPeople} from '../people.mjs';
import {createProjectStatus} from '../project-status.mjs';
import {validateCategoryStatus,validateStatusComment,categoryStatusLabel,shownCategoryStatus,categoryCounts,sortCategoryRows,plannedDays,hoursTimeline} from '../public/project-info-data.js';
import {timelineSvg,dateBadge} from '../public/project-view.js';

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

test('category status follows the drawings: In progress, Drawn, Checking, Checked, Job use; a Hold stays',()=>{
 const n=(drawn,checkedUkr=0,ju=0)=>({drawn,checkedUkr,checkedUsa:0,ju});
 assert.deepEqual(shownCategoryStatus(null,n(0),10),{status:'not_started',auto:false},'nothing saved yet');
 assert.deepEqual(shownCategoryStatus(null,n(3),10),{status:'in_progress',auto:true},'some drawn');
 assert.deepEqual(shownCategoryStatus(null,n(9,4),10),{status:'in_progress',auto:true},'checking starts only when all are drawn');
 assert.deepEqual(shownCategoryStatus(null,n(10),10),{status:'drawn',auto:true});
 assert.deepEqual(shownCategoryStatus(null,n(10,4),10),{status:'checking',auto:true});
 assert.deepEqual(shownCategoryStatus(null,n(10,10),10),{status:'checked',auto:true});
 assert.deepEqual(shownCategoryStatus(null,n(10,10,10),10),{status:'job_use',auto:true});
 assert.deepEqual(shownCategoryStatus({status:'hold_ae'},n(10,10),10),{status:'hold_ae',auto:false},'a Hold someone chose stays');
 assert.deepEqual(shownCategoryStatus({status:'drawn'},n(2),10),{status:'drawn',auto:false},'never below a chosen step');
 assert.deepEqual(shownCategoryStatus({status:'in_progress'},n(10,3),10),{status:'checking',auto:true},'the drawings move it on');
 assert.deepEqual(shownCategoryStatus(null,n(0),0),{status:'not_started',auto:false},'no marks');
 for(const k of ['drawn','checking','checked','job_use'])assert.equal(validateCategoryStatus({category:'TEE',status:k}).status,k);
});

test('Production counts: a checked mark is also drawn; with the PDF folders only the PDFs count, else Zoho',()=>{
 const items=[{name:'T-1',drawn:false,checkedUkr:true,checkedUsa:false},{name:'T-2',drawn:true,checkedUkr:false,checkedUsa:false},{name:'T-3',drawn:false,checkedUkr:false,checkedUsa:false},{name:'T-4',drawn:false,checkedUkr:false,checkedUsa:false},{name:'T-5',drawn:false,checkedUkr:false,checkedUsa:false}];
 const stage={'T-3':'inusa','T-4':'ukr','T-5':'jobuse'};
 assert.deepEqual(categoryCounts(items,m=>stage[m]||'',true),{drawn:3,checkedUkr:3,checkedUsa:2,ju:1},'what Zoho says of T-1 and T-2 does not count');
 assert.deepEqual(categoryCounts(items),{drawn:2,checkedUkr:1,checkedUsa:0,ju:null},'Zoho only: still cumulative');
 const noZoho=items.map(i=>({name:i.name,drawn:null,checkedUkr:null,checkedUsa:null}));
 assert.deepEqual(categoryCounts(noZoho,m=>stage[m]||'',true),{drawn:3,checkedUkr:3,checkedUsa:2,ju:1},'PDF folders alone');
 assert.equal(categoryCounts(noZoho).drawn,null,'nothing known: —');
});

test('planned dates show as pills: late, soon, done or none',()=>{
 const today=new Date(2026,11,7);
 assert.match(dateBadge('2026-10-04','In progress','Planned submission',today),/pv-date is-late.*04 Oct 2026 · 64 d late/);
 assert.match(dateBadge('2026-12-15','In progress','x',today),/is-soon.*in 8 d/);
 assert.match(dateBadge('2026-10-04','Approved','x',today),/is-done/);assert.match(dateBadge('2026-10-04','For Approval','x',today),/is-done/,'sent for approval: the submission is done');
 assert.match(dateBadge('2027-03-01','','x',today),/class="pv-date "/);
 assert.match(dateBadge('','','x',today),/No date/);
});

test('timeline: packages on one day share a marker, production is its own colour, labels do not overlap',()=>{
 const t=hoursTimeline({actual:new Map([['2026-06-02',600],['2026-12-01',480]]),plan:new Map([['2026-12-01',480],['2027-01-10',480]]),today:'2026-12-07',deadline:'2026-12-31'});
 const svg=timelineSvg(t,[],{submissionDates:{Foundation:'2026-10-04',Horizontal:'2026-10-04',Vertical:'2026-10-04',Stairs:'2026-10-04',Masters:'2026-11-01',Production:'2026-12-30'}});
 assert.equal((svg.match(/class="tl-sub tl-erec"/g)||[]).length,1,'four packages, one marker');
 assert.match(svg,/>Erection: Foundation, Horizontal, Vertical, Stairs</);
 assert.equal((svg.match(/class="tl-sub tl-prod"/g)||[]).length,2,'masters and production in their own colour');
 assert.match(svg,/tl-today-label" text-anchor="end">Today/,'today steps left of a close deadline');
 assert.match(svg,/tl-dl-label">Deadline/,'the deadline label goes right of its line');
 assert.doesNotMatch(svg,/style=/);
});

test('the Production table sorts by status in step order, by counts and by name; unknown counts last',()=>{
 const r=(name,status,drawn,note='')=>({name,status,total:10,drawn,checkedUkr:null,checkedUsa:null,ju:null,note});
 const rows=[r('WALL','in_progress',4),r('BEAM','checked',2),r('TEE','hold_ae',27,'waiting'),r('SLAB','not_started',null),r('COLUMN','checked',4),r('STAIR','checking',1)];
 const names=x=>x.map(y=>y.name);
 assert.deepEqual(names(sortCategoryRows(rows,'status',1)),['SLAB','WALL','STAIR','BEAM','COLUMN','TEE'],'Not started → … → Checked, then Hold; same status A–Z');
 assert.deepEqual(names(sortCategoryRows(rows,'status',-1)),['TEE','BEAM','COLUMN','STAIR','WALL','SLAB']);
 assert.deepEqual(names(sortCategoryRows(rows,'drawn',-1)),['TEE','COLUMN','WALL','BEAM','STAIR','SLAB'],'— goes last');
 assert.deepEqual(names(sortCategoryRows(rows,'category',1)),['BEAM','COLUMN','SLAB','STAIR','TEE','WALL']);
 assert.equal(sortCategoryRows(rows,'note',1)[0].name,'TEE','rows with a note first');
 assert.deepEqual(names(sortCategoryRows(rows,'')),names(rows),'no column: the Production Excel order');
 assert.notEqual(sortCategoryRows(rows,'status'),rows,'a copy, the input is untouched');
});

test('the Production table is sorted by status unless someone picks another column',async()=>{
 const {readFile}=await import('node:fs/promises');
 const src=await readFile(new URL('../public/project-view.js',import.meta.url),'utf8');
 assert.match(src,/CAT_SORT_DEFAULT=\{by:'status',dir:1\}/);
});

test('the element window counts a mark as far as its PDF folder says, like the project window and Project overview',async()=>{
 const {withFolderStages,categoryCounts,pdfTickets}=await import('../public/project-info-data.js');
 const items=[{name:'T-001',drawn:false,checkedUkr:false,checkedUsa:false,jobUse:false},{name:'T-002',drawn:true,checkedUkr:false,checkedUsa:false,jobUse:false},
  {name:'W-1',drawn:false,checkedUkr:false,checkedUsa:false,jobUse:false},{name:'W-2',drawn:false,checkedUkr:false,checkedUsa:false,jobUse:false}];
 const rows=[{mark:'T-001',pdf:{status:'drawn'}},{mark:'T-001',pdf:{status:'ready'}},{mark:'w-1',pdf:{status:'jobuse'}},{mark:'W-2',pdf:null}];
 const out=withFolderStages(items,rows),by=Object.fromEntries(out.map(i=>[i.name,i]));
 assert.deepEqual([by['T-001'].drawn,by['T-001'].checkedUkr,by['T-001'].checkedUsa],[true,true,false],'the furthest folder of the mark (Ready) wins');
 assert.equal(by['T-002'].drawn,false,'Zoho alone does not count');
 assert.deepEqual([by['W-1'].checkedUsa,by['W-1'].jobUse],[true,true]);assert.equal(by['W-2'].drawn,false);
 assert.equal(items[0].drawn,false,'the Zoho items are not changed');
 const stage={'T-001':'ready','W-1':'jobuse'};const n=categoryCounts(items,m=>stage[m]||'',true);
 assert.equal(out.filter(i=>i.drawn).length,n.drawn);assert.equal(out.filter(i=>i.checkedUkr).length,n.checkedUkr);assert.equal(out.filter(i=>i.jobUse).length,n.ju);
 assert.deepEqual(pdfTickets(rows),{total:3,drawn:2,checked:2,jobUse:1},'one per mark');assert.equal(pdfTickets([]),null);
});
