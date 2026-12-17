// Timesheet (trial): rows of a week with hours per day, Update/Revision need who it came through, a stale row is 409,
// and the Excel export follows the agreed order (people by code, projects by number, Vacation, Others, total).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newStore} from './fixtures.mjs';
import {createTimesheet} from '../timesheet.mjs';
import {readWorkbook} from '../xlsx.mjs';
import {parseHours,formatHours,personCode,weekStart,cleanRow,exportBlocks} from '../public/timesheet.js';
import {shownMarks,withSheetCategories} from '../public/timesheet-panel.js';

test('hours as people type them; weeks start on Monday; person codes',()=>{
 assert.equal(parseHours('1:30'),90);assert.equal(parseHours('1.5'),90);assert.equal(parseHours('1,25'),75);assert.equal(parseHours('45m'),45);assert.equal(parseHours(''),0);assert.equal(parseHours('8'),480);
 assert.throws(()=>parseHours('abc'),/1:30/);assert.throws(()=>parseHours('25'),/24 hours/);
 assert.equal(formatHours(135),'2:15');assert.equal(formatHours(0),'');
 assert.equal(weekStart('2026-12-12'),'2026-12-07');assert.equal(weekStart('2026-12-07'),'2026-12-07');assert.equal(weekStart('2026-12-13'),'2026-12-07');
 assert.equal(personCode('Artemii Lemekha'),'OAL');assert.equal(personCode('Mykhailo Bobrytskyi'),'OMB');assert.equal(personCode('OVV'),'OVV');
});

test('a row needs project, category and work; Update and Revision need who it came through',()=>{
 assert.throws(()=>cleanRow({code:'265',category:'X',work:'DRAWING'}),/project/);
 assert.throws(()=>cleanRow({code:'26545',category:'',work:'DRAWING'}),/category/);
 assert.throws(()=>cleanRow({code:'26545',category:'X',work:'PAINTING'}),/work/);
 assert.throws(()=>cleanRow({code:'26545',category:'X',work:'UPDATE',mark:'C1'}),/came through/);
 assert.deepEqual(cleanRow({code:'26545',category:'X',work:'REVISION',mark:'C1',source:'Client',reason:' extra insert '}),{code:'26545',category:'X',work:'REVISION',mark:'C1',source:'Client',reason:'extra insert'});
 assert.equal(cleanRow({code:'26545',category:'X',work:'DRAWING',source:'Client',reason:'x'}).source,'','only Update and Revision keep a source');
 assert.deepEqual(cleanRow({code:'26545',category:'ERECTION-PLANS',work:'COORDINATION',mark:'C1'}),{code:'26545',category:'ERECTION-PLANS',work:'COORDINATION',mark:'',source:'',reason:''},'Coordination is on a category, never a mark');
 assert.throws(()=>cleanRow({code:'26545',category:'',work:'COORDINATION'}),/category/);
});

test('the mark picker: Mine, Not finished, search by number, several or a range',()=>{
 const marks=[{mark:'C52-5500',status:'',mine:true},{mark:'C52-5501',status:'In USA',mine:false},{mark:'C52-5502',status:'UKR checked',mine:false},{mark:'C52-5510',status:'',mine:false}];
 assert.deepEqual(shownMarks(marks,'mine','').map(m=>m.mark),['C52-5500']);
 assert.deepEqual(shownMarks(marks,'todo','').map(m=>m.mark),['C52-5500','C52-5502','C52-5510']);
 assert.deepEqual(shownMarks(marks,'all','5500-5502').map(m=>m.mark),['C52-5500','C52-5501','C52-5502']);
 assert.deepEqual(shownMarks(marks,'all','5501 5510').map(m=>m.mark),['C52-5501','C52-5510']);
 assert.deepEqual(shownMarks(marks,'nopdf','').map(m=>m.mark),['C52-5500','C52-5510']);
});

test('a week: fixed rows, adding marks, hours per day, 409 on a stale row, own rows only, copy last week',async()=>{
 const s=await newStore(),ts=createTimesheet(s),week='2026-12-07';
 const first=await ts.week('ovv',week);assert.deepEqual(first.map(r=>r.code),['VACATION','SICK','TIMEOFF','OTHERS'],'Vacation, Sick, Time off and Others are in every week');
 const row={code:'26545',category:'PRODUCTION-52X52 COLUMN',work:'DRAWING'};
 assert.deepEqual(await ts.add('ovv',week,[{...row,mark:'C52-5500'},{...row,mark:'C52-5501'},{...row,mark:'C52-5500'}],'OVV'),{added:2},'the same mark twice is one row');
 await assert.rejects(ts.add('ovv',week,[{...row,work:'UPDATE',mark:'C52-5500'}],'OVV'),e=>e.status===400&&/came through/.test(e.message));
 const [a]=(await ts.week('ovv',week)).filter(r=>r.mark==='C52-5500');
 const saved=await ts.setHours('ovv',{id:a.id,version:a.version,day:0,minutes:135},'OVV');
 assert.deepEqual(saved.minutes,[135,0,0,0,0,0,0]);
 await assert.rejects(ts.setHours('ovv',{id:a.id,version:a.version,day:1,minutes:30},'OVV'),e=>e.status===409);
 await assert.rejects(ts.setHours('olena',{id:a.id,version:saved.version,day:1,minutes:30},'Olena'),e=>e.status===403,'someone else\'s row');
 await assert.rejects(ts.remove('ovv',{id:a.id,version:saved.version},'OVV'),/Clear the hours/);
 const vac=(await ts.week('ovv',week)).find(r=>r.code==='VACATION');await assert.rejects(ts.remove('ovv',{id:vac.id,version:vac.version},'OVV'),/stay/);
 const log=await s.db.all("SELECT message FROM events WHERE kind='timesheet' ORDER BY id");
 assert.ok(log.some(e=>/OVV timesheet 2026-12-07 · 26545 PRODUCTION-52X52 COLUMN DRAWING C52-5500: 0 → 2:15/.test(e.message)),'every change is in the events log');
 assert.deepEqual(await ts.copyLast('ovv','2026-12-14','OVV'),{added:2},'last week\'s rows, without their hours');
 assert.ok((await ts.week('ovv','2026-12-14')).every(r=>r.minutes.every(m=>m===0)));
});

test('export: people by code, projects by number, rows of a project in the order added, then Vacation, Others and SUM',async()=>{
 const rows=[
  {person:'b',code:'25605',category:'PRODUCTION-WALLS',work:'DRAWING',mark:'W1',minutes:[60,0,0,0,0,0,0],position:1},
  {person:'b',code:'22565',category:'PRODUCTION-PLATES',work:'DRAWING',mark:'',minutes:[0,120,0,0,0,0,0],position:2},
  {person:'b',code:'22565',category:'PRODUCTION-DTS',work:'DRAWING',mark:'D1',minutes:[30,0,0,0,0,0,0],position:3},
  {person:'b',code:'22565',category:'PRODUCTION-DTS',work:'DRAWING',mark:'D2',minutes:[30,0,0,0,0,0,0],position:4},
  {person:'b',code:'OTHERS',category:'',work:'GENERAL',mark:'',minutes:[0,0,60,0,0,0,0],position:5},
  {person:'a',code:'26516',category:'ERECTION-PLANS',work:'CREATE/ SETTINGS REVIT FILES',mark:'',minutes:[0,0,0,0,240,0,0],position:1}];
 const blocks=exportBlocks(rows,[{id:'a',name:'Mykhailo Bobrytskyi'},{id:'b',name:'Artemii Lemekha'}]);
 assert.deepEqual(blocks.map(b=>b.code),['OAL','OMB'],'people by code');
 assert.deepEqual(blocks[0].work.map(l=>[l.project,l.category,l.minutes[0]+l.minutes[1]]),[['CEG-TX-22565','PRODUCTION-PLATES',120],['CEG-TX-22565','PRODUCTION-DTS',60],['CEG-TX-25605','PRODUCTION-WALLS',60]],'projects by number; marks of a category add up; order added');
 assert.equal(blocks[0].sum.reduce((a,b)=>a+b,0),300,'the total takes Others too');
 const s=await newStore(),ts=createTimesheet(s);await s.db.run("INSERT INTO people(id,account,name) VALUES('ovv','local','Artemii Lemekha')").catch(()=>{});
 await ts.add('ovv','2026-12-07',[{code:'26545',category:'PRODUCTION-52X52 COLUMN',work:'DRAWING',mark:'C52-5500'}],'OVV');
 const r=(await ts.week('ovv','2026-12-07')).find(x=>x.mark==='C52-5500');await ts.setHours('ovv',{id:r.id,version:r.version,day:0,minutes:135},'OVV');
 const sheet=readWorkbook(await ts.exportWeek('2026-12-07'))[0].rows;
 const body=sheet.slice(2).map(x=>x.slice(0,5).join('|'));
 assert.match(body[0],/^.+\|O[A-Z]{1,3}\|\|\|$/,'the person\'s name row');
 assert.equal(body[1],'CEG-TX-26545|'+sheet[2][1]+'|DRAWING|PRODUCTION-52X52 COLUMN|2.25','quarter hours stay exact');
 assert.match(body[2],/^Vacation\|/);assert.match(body[3],/^Sick\|/);assert.match(body[4],/^Time off\|/);assert.match(body[5],/^OTHERS\|.*\|GENERAL/);
 assert.equal(sheet[8][3],'Total hours for '+sheet[2][1]);assert.equal(sheet[8][1],'SUM');
});

test('wiring: a tab open for everyone, its own routes, the panel and styles',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),
  access=readFileSync(new URL('../access.mjs',import.meta.url),'utf8'),auth=readFileSync(new URL('../auth.mjs',import.meta.url),'utf8'),panel=readFileSync(new URL('../public/timesheet-panel.js',import.meta.url),'utf8');
 assert.match(html,/data-page="timesheet"/);assert.match(html,/<section id="timesheet" hidden aria-label="Timesheet"><\/section>/);
 assert.match(app,/if\(p==='timesheet'\)timesheetPanel\.show\(\);/);
 assert.match(server,/'\/timesheet\.js':'timesheet\.js','\/timesheet-panel\.js':'timesheet-panel\.js'/);assert.match(server,/Only the administrator sees everyone/);
 assert.match(access,/\['timesheet','Timesheet'\]/);assert.match(access,/k!=='timesheet'/,'open for a new person');
 assert.match(auth,/prefs\|profile\|timesheet\)/,'every role keeps its own hours');
 assert.doesNotMatch(panel,/style="/,'no inline styles (CSP)');
});

test('Mine in the mark picker: marks you are Modeller of, whose PDF you saved, or that you checked',async()=>{
 const s=await newStore();const {createPeople}=await import('../people.mjs'),me=await createPeople(s).ensure({account:'windows:ceg-ukr\\ovp',name:'Olena P'});
 const reg={assignments:{'1':{to:me.id}},rows:[
  {category:'TEE',mark:'T-1',controlNo:'1',pdf:null},
  {category:'TEE',mark:'T-2',controlNo:'2',pdf:{label:'Drawn',drawnBy:{login:'OVP',id:null}}},
  {category:'TEE',mark:'T-3',controlNo:'3',pdf:{label:'UKR checked',checker:'OVP',drawnBy:{login:'OAA',id:null}}},
  {category:'TEE',mark:'T-4',controlNo:'4',pdf:{label:'Drawn',drawnBy:{login:'OAA',id:null}}}]};
 const ts=createTimesheet(s,{register:async()=>reg}),{categories}=await ts.marks('live','26535',me.id);
 assert.deepEqual(categories[0].marks.map(m=>[m.mark,m.mine,m.why.join(',')]),[['T-1',true,'Modeller'],['T-2',true,'drew'],['T-3',true,'checked'],['T-4',false,'']]);
});

test('timer: on a row of this week; stopping adds the minutes to the day it started',async()=>{
 const s=await newStore(),ts=createTimesheet(s),week=weekStart();
 await ts.add('ovv',week,[{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:'T-1'},{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:'T-2'}],'OVV');
 const [a]=(await ts.week('ovv',week)).filter(r=>r.mark);
 const t=await ts.startTimer('ovv',{id:a.id},'OVV');assert.equal(t.rowId,a.id);
 await assert.rejects(ts.remove('ovv',{id:a.id,version:a.version},'OVV'),/Stop the timer/);
 await s.db.run('UPDATE timesheet_timers SET started_at=? WHERE person=?',new Date(Date.now()-90*60000).toISOString(),'ovv');
 const stopped=await ts.stopTimer('ovv','OVV'),day=(new Date(Date.now()-90*60000).getDay()+6)%7;
 assert.ok(stopped.added>=89&&stopped.added<=91,'about 1:30');assert.equal(stopped.row.minutes[day],stopped.added);
 assert.equal(await ts.timer('ovv'),null);await assert.rejects(ts.stopTimer('ovv','OVV'),/No timer/);
 await ts.add('ovv','2026-01-05',[{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:'T-9'}],'OVV');
 const old=(await ts.week('ovv','2026-01-05')).find(r=>r.mark==='T-9');await assert.rejects(ts.startTimer('ovv',{id:old.id},'OVV'),/this week/);
});

test('month: the weeks of a month, only its own days counted',async()=>{
 const {monthWeeks,foldMonth}=await import('../public/timesheet.js');
 const w=monthWeeks('2026-12');assert.deepEqual(w.map(x=>x.week),['2026-11-30','2026-12-07','2026-12-14','2026-12-21','2026-12-28']);
 assert.deepEqual(w[0].days,[1,2,3,4,5,6],'30 Nov is November');assert.deepEqual(w[4].days,[0,1,2,3],'1 Jan is January');
 const rows=[{person:'p',week:'2026-11-30',code:'26545',category:'C',work:'DRAWING',mark:'T',minutes:[60,30,0,0,0,0,0],position:1},{person:'p',week:'2026-12-07',code:'26545',category:'C',work:'DRAWING',mark:'T',minutes:[0,0,45,0,0,0,0],position:1}];
 assert.deepEqual(foldMonth(rows,'2026-12')[0].minutes,[30,45,0,0,0],'the Monday in November is left out');
 const s=await newStore(),ts=createTimesheet(s);const sheet=readWorkbook(await ts.exportMonth('2026-12'))[0].rows;
 assert.deepEqual(sheet[1].slice(4),['01–06.12','07–13.12','14–20.12','21–27.12','28–31.12','Total']);
});

test('change a wrong work: rows move, an existing row takes the hours, rules still hold',async()=>{
 const s=await newStore(),ts=createTimesheet(s),week='2026-12-07',add=(work,mark,extra={})=>ts.add('ovv',week,[{code:'26545',category:'PRODUCTION-TEE',work,mark,...extra}],'OVV');
 await add('DRAWING','T-1');await add('DRAWING','T-2');await add('UPDATE','T-2',{source:'PM'});
 const rows=async()=>(await ts.week('ovv',week)).filter(r=>r.mark);let [t1,t2d,t2u]=await rows();
 await ts.setHours('ovv',{id:t2d.id,version:t2d.version,day:0,minutes:60},'OVV');[t1,t2d,t2u]=await rows();
 await ts.setHours('ovv',{id:t2u.id,version:t2u.version,day:0,minutes:30},'OVV');[t1,t2d,t2u]=await rows();
 await assert.rejects(ts.changeWork('ovv',{rows:[{id:t1.id,version:t1.version}],work:'REVISION'},'OVV'),/came through/,'a source is still needed');
 await assert.rejects(ts.changeWork('ovv',{rows:[{id:t1.id,version:t1.version}],work:'COORDINATION'},'OVV'),/without marks/);
 await assert.rejects(ts.changeWork('ovv',{rows:[{id:t1.id,version:t1.version+1}],work:'CHECK'},'OVV'),e=>e.status===409);
 await assert.rejects(ts.changeWork('other',{rows:[{id:t1.id,version:t1.version}],work:'CHECK'},'X'),e=>e.status===403);
 const r=await ts.changeWork('ovv',{rows:[{id:t1.id,version:t1.version},{id:t2d.id,version:t2d.version}],work:'UPDATE',source:'Client'},'OVV');
 assert.deepEqual(r,{moved:1,merged:1});
 const after=await rows();assert.deepEqual(after.map(x=>[x.mark,x.work,x.minutes[0]]),[['T-1','UPDATE',0],['T-2','UPDATE',90]],'T-2 Drawing hours went into T-2 Update');
 assert.equal(after[0].source,'Client');
 assert.ok((await s.db.all("SELECT message FROM events WHERE message LIKE '%work DRAWING → UPDATE%'")).length>=2,'logged');
});

test('time log period: older days closed for new hours, changes only with applyOnEdit, excluded people free',async()=>{
 const {dayClosed,cleanPeriod,addDays:add,localDay}=await import('../public/timesheet.js');
 const p=cleanPeriod({days:3,exclude:['vadym']}),today='2026-12-13';
 assert.equal(dayClosed('2026-12-10',{period:p,person:'ovv',today}),false,'3 days before is open');
 assert.equal(dayClosed('2026-12-09',{period:p,person:'ovv',today}),true);
 assert.equal(dayClosed('2026-12-09',{period:p,person:'ovv',today,editing:true}),false,'changes stay open without applyOnEdit');
 assert.equal(dayClosed('2026-12-09',{period:{...p,applyOnEdit:true},person:'ovv',today,editing:true}),true);
 assert.equal(dayClosed('2026-12-01',{period:p,person:'vadym',today}),false,'excluded');
 assert.equal(dayClosed('2026-12-20',{period:p,person:'ovv',today}),false,'future open');
 assert.equal(dayClosed('2020-01-01',{period:cleanPeriod({}),person:'ovv',today}),false,'no limit by default');
 assert.throws(()=>cleanPeriod({days:-1}),/whole number/);
 const s=await newStore(),ts=createTimesheet(s),week=weekStart(add(localDay(),-14));
 await ts.add('ovv',week,[{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:'T-1'}],'OVV');let r=(await ts.week('ovv',week)).find(x=>x.mark);
 await ts.setHours('ovv',{id:r.id,version:r.version,day:0,minutes:60},'OVV');r=(await ts.week('ovv',week)).find(x=>x.mark);
 await ts.setPeriod({days:2},'VV');assert.equal((await ts.period()).days,2);
 await assert.rejects(ts.setHours('ovv',{id:r.id,version:r.version,day:1,minutes:60},'OVV'),e=>e.status===403&&/last 2 days/.test(e.message));
 r=await ts.setHours('ovv',{id:r.id,version:r.version,day:0,minutes:90},'OVV');assert.equal(r.minutes[0],90,'a change is allowed');
 await ts.setPeriod({days:2,applyOnEdit:true},'VV');await assert.rejects(ts.setHours('ovv',{id:r.id,version:r.version,day:0,minutes:30},'OVV'),e=>e.status===403);
 await ts.setPeriod({days:2,applyOnEdit:true,exclude:['ovv']},'VV');assert.equal((await ts.setHours('ovv',{id:r.id,version:r.version,day:0,minutes:30},'OVV')).minutes[0],30);
 assert.ok((await s.db.all("SELECT message FROM events WHERE message LIKE '%timesheet period%'")).length===3);
});

test('auto rows from the drawing PDFs: Drawing for who saved it, Check for the checker, Update without a source yet',async()=>{
 const s=await newStore(),ts=createTimesheet(s);
 const reg={rows:[{mark:'T-1',category:'Tee',pdf:{drawnBy:{login:'OAA',id:'oaa'}}},{mark:'T-2',category:'Tee',pdf:{drawnBy:{login:'OBB',id:null}}},{mark:'T-3',category:'Tee',pdf:{drawnBy:{login:'OZZ',id:null}}}]};
 const at='2026-12-09T10:00:00.000Z',ev=[{mark:'T-1',category:'Tee',kind:'new',at},{mark:'T-1',category:'Tee',kind:'checked',checker:'OVP',at},{mark:'T-2',category:'Tee',kind:'updated',at},{mark:'T-3',category:'Tee',kind:'new',at}];
 const who={personByHandle:async h=>h==='OVP'?'ovp':null,personByLogin:async l=>l==='OBB'?'obb':null};
 assert.deepEqual(await ts.autoFromDrawings('26545',ev,reg,who),{added:3},'T-3: nobody known saved it');
 assert.deepEqual(await ts.autoFromDrawings('26545',ev,reg,who),{added:0},'once');
 const a=(await ts.week('oaa','2026-12-07')).find(r=>r.mark==='T-1');assert.deepEqual([a.work,a.category,a.origin,a.minutes[2]],['DRAWING','PRODUCTION-TEE','auto',0]);
 assert.equal((await ts.week('ovp','2026-12-07')).find(r=>r.mark==='T-1').work,'CHECK');
 const u=(await ts.week('obb','2026-12-07')).find(r=>r.mark==='T-2');assert.deepEqual([u.work,u.source],['UPDATE','']);
 await ts.changeWork('obb',{rows:[{id:u.id,version:u.version}],work:'UPDATE',source:'PE'},'OBB');
 assert.equal((await ts.week('obb','2026-12-07')).find(r=>r.mark==='T-2').source,'PE','the person chooses what it came through');
});

test('project summary: marks with status, who drew and checked, hours per work, Erection lines, sources',async()=>{
 const s=await newStore();
 const reg={rows:[{mark:'C-1',category:'Col',pdf:{label:'In USA',drawnBy:{login:'OAA',id:null},checker:'OVP'}},{mark:'C-2',category:'Col',pdf:null},{mark:'C-3',category:'Col',pdf:null}]};
 const ts=createTimesheet(s,{register:async()=>reg}),week='2026-12-07';
 await ts.add('ovv',week,[{code:'26545',category:'PRODUCTION-COL',work:'DRAWING',mark:'C-2'},{code:'26545',category:'PRODUCTION-COL',work:'UPDATE',mark:'C-1',source:'PM'},{code:'26545',category:'ERECTION-PLANS',work:'COORDINATION'}],'OVV');
 for(const r of (await ts.week('ovv',week)).filter(r=>r.code==='26545'))await ts.setHours('ovv',{id:r.id,version:r.version,day:1,minutes:60},'OVV');
 const d=await ts.summary('live','26545'),col=d.categories.find(c=>c.name==='PRODUCTION-COL'),er=d.categories.find(c=>c.name==='ERECTION-PLANS');
 const c1=col.marks.find(m=>m.mark==='C-1'),c2=col.marks.find(m=>m.mark==='C-2');
 assert.deepEqual([c1.status,c1.drew,c1.checked,c1.hours.UPDATE,c1.sources.UPDATE],['In USA','OAA','OVP',60,['PM']]);
 assert.ok(c2.inWork&&!c2.status&&c2.hours.DRAWING===60,'no PDF yet, hours being logged: in work');
 assert.deepEqual(er.lines.map(l=>[l.work,l.minutes]),[['COORDINATION',60]]);assert.equal(d.categories[0].stage,'ERECTION','Erection first');
 assert.deepEqual([d.totals.marks,d.totals.hours,d.sources.PM],[3,180,1]);
 const {summaryHtml}=await import('../public/timesheet-summary.js'),folded=summaryHtml(d),html=summaryHtml(d,{all:true});
 assert.doesNotMatch(folded,/>C-1</,'categories start folded');assert.match(folded,/<b>COL<\/b><span class="tsum-count">3<\/span><\/td><td colspan="3">.*1 drawn · 1 checked/);
 assert.match(html,/C-1<span class="tsum-who"><span class="tsum-pp">OVV <i>Update<\/i> 1:00<\/span><\/span><\/td><td><span class="tsum-st ok">In USA/);assert.match(html,/>C-3</,'every mark, without a PDF or hours too');
 assert.match(summaryHtml(d,{open:new Set(['PRODUCTION-COL'])}),/>C-2</);
 assert.match(html,/PM 1/);
 // Two people on one mark: both shown with their hours; the history lists the days and the changes typed.
 await ts.add('ovp',week,[{code:'26545',category:'PRODUCTION-COL',work:'CHECK',mark:'C-2'}],'OVP');
 const k=(await ts.week('ovp',week)).find(r=>r.mark==='C-2');await ts.setHours('ovp',{id:k.id,version:k.version,day:3,minutes:30},'OVP');
 const c2b=(await ts.summary('live','26545')).categories.find(c=>c.name==='PRODUCTION-COL').marks.find(m=>m.mark==='C-2');
 assert.deepEqual(c2b.who.map(x=>[x.work,x.minutes]),[['DRAWING',60],['CHECK',30]]);
 const hst=await ts.history('26545','PRODUCTION-COL','C-2');
 assert.deepEqual(hst.days.map(x=>[x.day,x.work,x.minutes]),[['2026-12-10','CHECK',30],['2026-12-08','DRAWING',60]]);
 assert.equal(hst.total,90);assert.ok(hst.changes.length>=2&&hst.changes.every(c=>/C-2/.test(c.text)),'only the changes of C-2');
 assert.ok((await ts.history('26545','PRODUCTION-COL','C-1')).changes.every(c=>/C-1/.test(c.text)),'one line added both marks: it shows under each');
 // Two people on one category line: each with their own hours.
 await ts.add('ovp',week,[{code:'26545',category:'ERECTION-PLANS',work:'COORDINATION'}],'OVP');
 const pl=(await ts.week('ovp',week)).find(r=>r.category==='ERECTION-PLANS');await ts.setHours('ovp',{id:pl.id,version:pl.version,day:2,minutes:150},'OVP');
 const ln=(await ts.summary('live','26545')).categories.find(c=>c.name==='ERECTION-PLANS').lines[0];
 assert.deepEqual([ln.minutes,ln.who.map(x=>x.minutes)],[210,[150,60]]);
 const line=await ts.history('26545','ERECTION-PLANS','');assert.deepEqual(line.days.map(x=>x.work),['COORDINATION','COORDINATION']);assert.ok(line.changes.length>=1);
 const {historyHtml}=await import('../public/timesheet-summary.js');assert.match(historyHtml(hst),/2026-12-10.*Check.*0:30/);
});

test('Erection: the task lists and works of Zoho',async()=>{
 const {SHEET_CATEGORIES,worksFor,cleanRow}=await import('../public/timesheet.js');
 for(const c of ['ERECTION-FOUNDATION','ERECTION-HORIZONTAL FRAMING','ERECTION-VERTICAL FRAMING','ERECTION-STAIR FRAMING'])assert.ok(SHEET_CATEGORIES.includes(c),c);
 assert.deepEqual(worksFor('ERECTION'),['MODELLING','ANNOTATION','REVIT SUPPORT','CHECK','UPDATE','REVISION','COORDINATION']);
 assert.ok(SHEET_CATEGORIES.includes('ERECTION-DETAILS'),'Details is a category, not a work');
 const {categoryName,workName}=await import('../public/timesheet.js');
 assert.deepEqual(['ERECTION-HORIZONTAL FRAMING','PRODUCTION-52X52 COLUMN','PRODUCTION-28" DEEP PLB','PRODUCTION-PG WITH POCKETS 1-SIDE'].map(categoryName),['Horizontal Framing','52X52 Column','28" Deep PLB','PG With Pockets 1-SIDE']);
 assert.deepEqual(['REVIT SUPPORT','CREATE/ SETTINGS REVIT FILES','MODELLING'].map(workName),['Revit support','Create / settings Revit files','Modelling']);
 assert.ok(!worksFor('PRODUCTION').includes('MODELLING')&&worksFor('PRODUCTION').includes('DRAWING'));
 assert.equal(cleanRow({code:'26520',category:'ERECTION-FOUNDATION',work:'ANNOTATION',mark:''}).work,'ANNOTATION');
});

test('the last working day: Monday looks at Friday, holidays skipped',async()=>{
 const {lastWorkday}=await import('../public/timesheet.js');
 assert.equal(lastWorkday('2026-12-14'),'2026-12-11');assert.equal(lastWorkday('2026-12-15',['2026-12-14']),'2026-12-11');
});

test('hours on the whole category next to its marks: a row without a mark',async()=>{
 const s=await newStore(),ts=createTimesheet(s),week='2026-12-07';
 await ts.add('ovv',week,[{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:'T-1'},{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:''}],'OVV');
 const rows=(await ts.week('ovv',week)).filter(r=>r.code==='26545');assert.deepEqual(rows.map(r=>r.mark).sort(),['','T-1']);
 const w=rows.find(r=>!r.mark);await ts.setHours('ovv',{id:w.id,version:w.version,day:1,minutes:480},'OVV');
 assert.deepEqual((await ts.week('ovv',week)).filter(r=>r.code==='26545').map(r=>[r.mark,r.minutes[1]]).sort(),[['',480],['T-1',0]],'the marks keep their own hours');
});

test('reminder: less than 7 hours on the last working day, once a day, only for people with a timesheet',async()=>{
 const s=await newStore(),ts=createTimesheet(s),sent=[],notices={add:async n=>sent.push(n)};
 assert.equal(await ts.remind('ovv',{notices,today:'2026-12-14'}),null,'no timesheet yet');
 await ts.add('ovv','2026-12-07',[{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:'T-1'}],'OVV');
 const r=(await ts.week('ovv','2026-12-07')).find(x=>x.mark);await ts.setHours('ovv',{id:r.id,version:r.version,day:4,minutes:210},'OVV');
 assert.deepEqual(await ts.remind('ovv',{notices,today:'2026-12-14'}),{day:'2026-12-11',week:'2026-12-07',minutes:210});
 await ts.remind('ovv',{notices,today:'2026-12-14'});assert.equal(sent.length,1,'one notice a day');assert.match(sent[0].title,/3:30 of 7:00 on 2026-12-11/);
 const v=(await ts.week('ovv','2026-12-07')).find(x=>x.code==='VACATION');await ts.setHours('ovv',{id:v.id,version:v.version,day:4,minutes:240},'OVV');
 assert.equal(await ts.remind('ovv',{notices,today:'2026-12-14'}),null,'vacation counts');
});

test('Timesheet › Projects uses the filters of Project overview',async()=>{
 const {filterProjects}=await import('../public/project-data.js');
 const ps=[{code:'26545',name:'Samsung',auto:{team:'Revit'},manual:{risk:'On track'}},{code:'26520',name:'Live Casino',auto:{team:'Tekla'},manual:{risk:'At risk'}}];
 assert.deepEqual(filterProjects(ps,{query:'265',team:'Revit',statuses:['On track']}).map(p=>p.code),['26545']);
 const src=(await import('node:fs')).readFileSync(new URL('../public/timesheet-panel.js',import.meta.url),'utf8');
 assert.match(src,/ts\.projects\.filter/,'the filters are remembered');
});

test('Vacation, Sick and Time off: timesheet → Team calendar and back, hand entries left alone',async()=>{
 const s=await newStore(),ts=createTimesheet(s),{createTeamStore}=await import('../team.mjs'),team=createTeamStore(s);
 const {createPeople}=await import('../people.mjs'),me=await createPeople(s).ensure({account:'windows:ceg-ukr\\opb',name:'OPB'});
 await team.saveTimeOff({person:'Polina Bilous',kind:'Vacation',start:'2026-01-05',end:'2026-01-05',note:''}); // the Team knows her by full name
 const week='2026-12-07',row=async code=>(await ts.week(me.id,week)).find(r=>r.code===code);
 const set=async(code,day,m)=>{const r=await row(code);await ts.setHours(me.id,{id:r.id,version:r.version,day,minutes:m},'OPB');};
 // Thursday, Friday and next Monday: one period over the weekend.
 await set('VACATION',3,480);await set('VACATION',4,480);
 const r2=(await ts.week(me.id,'2026-12-14')).find(r=>r.code==='VACATION');await ts.setHours(me.id,{id:r2.id,version:r2.version,day:0,minutes:480},'OPB');
 let offs=(await team.timeOff()).filter(o=>o.origin==='timesheet');
 assert.deepEqual(offs.map(o=>[o.person,o.kind,o.start,o.end]),[['Polina Bilous','Vacation','2026-12-10','2026-12-14']],'OPB is Polina Bilous');
 await set('SICK',1,240);assert.ok((await team.timeOff()).some(o=>o.kind==='Sick leave'&&o.start==='2026-12-08'&&o.end==='2026-12-08'));
 await set('VACATION',3,0);
 offs=(await team.timeOff()).filter(o=>o.kind==='Vacation'&&o.origin);assert.deepEqual(offs.map(o=>[o.start,o.end]),[['2026-12-11','2026-12-14']],'cleared day leaves the period');
 // A hand entry: never rewritten, and it fills 8:00 on its working days once.
 await team.saveTimeOff({person:'Polina Bilous',kind:'Day off',start:'2026-12-21',end:'2026-12-27',note:''});
 const w=await ts.week(me.id,'2026-12-21'),t=w.find(r=>r.code==='TIMEOFF');assert.deepEqual(t.minutes,[480,480,480,480,480,0,0]);
 await ts.setHours(me.id,{id:t.id,version:t.version,day:0,minutes:0},'OPB');
 assert.equal((await ts.week(me.id,'2026-12-21')).find(r=>r.code==='TIMEOFF').minutes[0],0,'a cleared day is not filled again');
 const dayoff=(await team.timeOff()).filter(o=>o.kind==='Day off');assert.deepEqual(dayoff.map(o=>[o.start,o.end,o.origin]),[['2026-12-21','2026-12-27','']],'covered by the hand entry: no copy');
 // Nobody in the Team with that name or code: nothing is written to the calendar.
 const x=await createPeople(s).ensure({account:'windows:ceg-ukr\\oxz',name:'OXZ'}),n=(await team.timeOff()).length;
 const v=(await ts.week(x.id,week)).find(r=>r.code==='VACATION');await ts.setHours(x.id,{id:v.id,version:v.version,day:2,minutes:480},'OXZ');
 assert.equal((await team.timeOff()).length,n);
 // Same person with another code: OXZ = OPB in Settings sends OXZ's vacation to Polina Bilous.
 assert.deepEqual(await ts.setAliases('oxz = opb','OVV'),{OXZ:'OPB'});await assert.rejects(ts.setAliases('nonsense','OVV'),e=>e.status===400);
 const v2=(await ts.week(x.id,week)).find(r=>r.code==='VACATION');await ts.setHours(x.id,{id:v2.id,version:v2.version,day:2,minutes:480},'OXZ');
 assert.ok((await team.timeOff()).some(o=>o.person==='Polina Bilous'&&o.start==='2026-12-09'));
});

test('a mark assigned as modeller: a Drawing row for the person; taken off: rows without hours go, rows with hours stay',async()=>{
 const s=await newStore(),ts=createTimesheet(s),at='2026-12-15T09:00:00.000Z',rows=[{mark:'C52-1',category:'52x52 Column'},{mark:'C52-2',category:'52x52 Column'}];
 const assign=async(person,list)=>{for(const [item,mark] of list)await s.db.run("INSERT INTO element_assignments(code,item,mark,assignee,assigned_by,assigned_at,version) VALUES('26545',?,?,?,'ovv',?,1) ON CONFLICT(code,item) DO UPDATE SET assignee=excluded.assignee",item,mark,person,at);};
 await assign('oaa',[['5001','C52-1'],['5002','C52-1'],['5003','C52-2']]);
 const first={to:'oaa',changed:[{key:'5001',mark:'C52-1',before:null},{key:'5002',mark:'C52-1',before:null},{key:'5003',mark:'C52-2',before:null}]};
 assert.deepEqual(await ts.autoFromAssignment('26545',first,{rows,at}),{added:2,removed:0},'one row per mark, not per control number');
 assert.deepEqual(await ts.autoFromAssignment('26545',first,{rows,at}),{added:0,removed:0},'once');
 const week=await ts.week('oaa','2026-12-14'),c1=week.find(r=>r.mark==='C52-1');
 assert.deepEqual([c1.work,c1.category,c1.origin,c1.minutes.reduce((a,b)=>a+b)],['DRAWING','PRODUCTION-52X52 COLUMN','assigned',0]);
 const c2=week.find(r=>r.mark==='C52-2');await ts.setHours('oaa',{id:c2.id,version:c2.version,day:1,minutes:60},'OAA');
 // One control number of C52-1 to obb: oaa still has the other, so their row stays; obb gets one.
 await assign('obb',[['5001','C52-1']]);
 assert.deepEqual(await ts.autoFromAssignment('26545',{to:'obb',changed:[{key:'5001',mark:'C52-1',before:'oaa'}]},{rows,at}),{added:1,removed:0});
 // All of C52-1 and C52-2 to obb: oaa's C52-1 row (no hours) goes, the C52-2 row with an hour stays.
 await assign('obb',[['5002','C52-1'],['5003','C52-2']]);
 assert.deepEqual(await ts.autoFromAssignment('26545',{to:'obb',changed:[{key:'5002',mark:'C52-1',before:'oaa'},{key:'5003',mark:'C52-2',before:'oaa'}]},{rows,at}),{added:1,removed:1});
 assert.deepEqual((await ts.week('oaa','2026-12-14')).filter(r=>r.code==='26545').map(r=>r.mark),['C52-2']);
 assert.ok((await s.db.all("SELECT message FROM events WHERE message LIKE '%assigned as modeller%'")).length===4);
 assert.equal((await s.db.all("SELECT message FROM events WHERE message LIKE '%no longer the modeller%'")).length,1);
});

test('the PDF of an assigned mark: the row from the assignment becomes auto and stays when the mark is given away',async()=>{
 const s=await newStore(),ts=createTimesheet(s),at='2026-12-15T09:00:00.000Z',rows=[{mark:'C52-1',category:'Col'}];
 await ts.autoFromAssignment('26545',{to:'oaa',changed:[{key:'5001',mark:'C52-1',before:null}]},{rows,at});
 const reg={rows:[{mark:'C52-1',category:'Col',pdf:{drawnBy:{login:'OAA',id:'oaa'}}}]};
 assert.deepEqual(await ts.autoFromDrawings('26545',[{mark:'C52-1',category:'Col',kind:'new',at:'2026-12-16T10:00:00.000Z'}],reg),{added:1});
 let w=(await ts.week('oaa','2026-12-14')).filter(r=>r.mark==='C52-1');assert.deepEqual(w.map(r=>[r.work,r.origin]),[['DRAWING','auto']],'one row, from the PDF now');
 assert.deepEqual(await ts.autoFromDrawings('26545',[{mark:'C52-1',category:'Col',kind:'new',at:'2026-12-23T10:00:00.000Z'}],reg),{added:1},'a PDF in a later week: a row of that week');
 assert.deepEqual(await ts.autoFromAssignment('26545',{to:'obb',changed:[{key:'5001',mark:'C52-1',before:'oaa'}]},{rows,at}),{added:1,removed:0},'rows from the PDF stay');
 assert.equal((await ts.week('oaa','2026-12-14')).filter(r=>r.mark==='C52-1').length,1);
});

test('plates assigned as modeller: one Drawing row on Plates without marks, gone when no plate is left',async()=>{
 const s=await newStore(),ts=createTimesheet(s),at='2026-12-15T09:00:00.000Z',rows=[{mark:'C52-1',category:'Col'}],plates=[{mark:'PL-1',category:'Plates'},{mark:'PL-2',category:'Plates'}];
 const assign=async(person,mark)=>s.db.run("INSERT INTO element_assignments(code,item,mark,assignee,assigned_by,assigned_at,version) VALUES('26545',?,?,?,'ovv',?,1) ON CONFLICT(code,item) DO UPDATE SET assignee=excluded.assignee",'mark:'+mark,mark,person,at);
 await assign('oaa','PL-1');await assign('oaa','PL-2');
 assert.deepEqual(await ts.autoFromAssignment('26545',{to:'oaa',changed:[{key:'mark:PL-1',mark:'PL-1',before:null},{key:'mark:PL-2',mark:'PL-2',before:null}]},{rows,plates,at}),{added:1,removed:0});
 assert.deepEqual((await ts.week('oaa','2026-12-14')).filter(r=>r.code==='26545').map(r=>[r.category,r.work,r.mark,r.origin]),[['PRODUCTION-PLATES','DRAWING','','assigned']]);
 await assign('obb','PL-1');
 assert.deepEqual(await ts.autoFromAssignment('26545',{to:'obb',changed:[{key:'mark:PL-1',mark:'PL-1',before:'oaa'}]},{rows,plates,at}),{added:1,removed:0},'oaa still has PL-2');
 await assign('obb','PL-2');
 assert.deepEqual(await ts.autoFromAssignment('26545',{to:'obb',changed:[{key:'mark:PL-2',mark:'PL-2',before:'oaa'}]},{rows,plates,at}),{added:0,removed:1},'no plate left for oaa');
});

test('several timers: a new one pauses the one before; go on swaps them; each stops on its own; no limit',async()=>{
 const s=await newStore(),ts=createTimesheet(s),week=weekStart(),ago=m=>new Date(Date.now()-m*60000).toISOString();
 await ts.add('ovv',week,['T-1','T-2','T-3','T-4'].map(mark=>({code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark})),'OVV');
 const [a,b,c,d]=(await ts.week('ovv',week)).filter(r=>r.mark),near=(ms,min)=>assert.ok(Math.abs(ms/60000-min)<1,`${ms/60000} is not about ${min}`);
 await ts.startTimer('ovv',{id:a.id},'OVV');await s.db.run('UPDATE timesheet_timers SET started_at=? WHERE person=?',ago(60),'ovv');
 let t=await ts.startTimer('ovv',{id:b.id},'OVV');assert.equal(t.rowId,b.id);assert.equal(t.paused,false);
 assert.deepEqual(t.others.map(x=>[x.rowId,x.paused]),[[a.id,true]],'the first is paused, not lost');near(t.others[0].elapsedMs,60);
 await s.db.run('UPDATE timesheet_timers SET started_at=? WHERE person=?',ago(30),'ovv');
 t=await ts.startTimer('ovv',{id:c.id},'OVV');assert.equal(t.others.length,2);
 t=await ts.startTimer('ovv',{id:d.id},'OVV');assert.equal(t.others.length,3,'a fourth is fine');await ts.stopTimer('ovv','OVV',{id:d.id});
 await assert.rejects(ts.remove('ovv',{id:a.id,version:a.version},'OVV'),/Stop the timer/,'a paused timer keeps its row');
 t=await ts.resumeTimer('ovv','OVV',{id:a.id});assert.equal(t.rowId,a.id);assert.equal(t.paused,false);near(t.elapsedMs,60);assert.ok(t.others.every(x=>x.paused));
 t=await ts.startTimer('ovv',{id:b.id},'OVV');assert.equal(t.rowId,b.id,'▶ on a row with a paused timer goes on with it');near(t.elapsedMs,30);assert.equal(t.others.length,2);
 let r=await ts.stopTimer('ovv','OVV',{id:a.id});assert.ok(r.added>=59&&r.added<=61);assert.equal(r.row.id,a.id);assert.equal(r.timer.rowId,b.id);assert.equal(r.timer.paused,false,'the running one goes on');
 r=await ts.stopTimer('ovv','OVV');assert.ok(r.added>=29&&r.added<=31);assert.equal(r.timer.rowId,c.id);assert.equal(r.timer.paused,true,'a stopped timer starts no other');
 t=await ts.resumeTimer('ovv','OVV');assert.equal(t.paused,false);await ts.pauseTimer('ovv','OVV');await ts.startTimer('ovv',{id:d.id},'OVV');
 await assert.rejects(ts.stopTimer('ovv','OVV',{id:a.id}),/no timer on this row/);await assert.rejects(ts.resumeTimer('obb','OBB',{id:c.id}),/no timer/,'only your own');
 assert.match((await s.db.all("SELECT message FROM events WHERE message LIKE '%started the timer%' ORDER BY id")).map(x=>x.message).join('\n'),/T-2 \(26545 PRODUCTION-TEE DRAWING T-1 paused\)/);
});

test('timers stop by themselves at midnight: up to that midnight, on the day they were started; today\'s go on',async()=>{
 const s=await newStore(),ts=createTimesheet(s);
 try{
  await ts.add('ovv',weekStart(),['N-1','N-2','N-3'].map(mark=>({code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark})),'OVV');
  const rows=(await ts.week('ovv',weekStart())).filter(r=>r.mark);
  const [a,b,c]=rows,set=(t,row,v)=>s.db.run(`UPDATE ${t} SET ${Object.keys(v).map(k=>k+'=?').join(',')} WHERE row_id=?`,...Object.values(v),row.id);
  const day=(n,h,m=0)=>{const d=new Date();d.setDate(d.getDate()+n);d.setHours(h,m,0,0);return d.toISOString();},dow=n=>(new Date(day(n,12)).getDay()+6)%7;
  for(const r of rows)await ts.startTimer('ovv',{id:r.id},'OVV');
  await set('timesheet_timers_aside',a,{started_at:day(-1,9),paused_at:day(-1,11),banked_ms:120*60000});
  await set('timesheet_timers_aside',b,{started_at:day(-1,13),paused_at:day(0,0,1),banked_ms:30*60000});
  await set('timesheet_timers',c,{started_at:day(-1,21),run_at:day(-1,22,30),banked_ms:60*60000});
  assert.equal(await ts.stopNight(new Date(day(0,8))),2,'the paused one of yesterday and the forgotten running one');
  const get=async r=>JSON.parse((await s.db.get('SELECT minutes_json FROM timesheet_rows WHERE id=?',r.id)).minutes_json);
  assert.equal((await get(a))[dow(-1)],120);assert.equal((await get(c))[dow(-1)],150,'1:00 before the pause and 1:30 up to midnight, not until 8:00');
  assert.equal((await get(b)).reduce((x,y)=>x+y,0),0);const left=await ts.timer('ovv');assert.equal(left.rowId,b.id,'used today: left for tonight');
  assert.equal(await ts.stopNight(new Date(day(0,8))),0,'a second run adds nothing');
  assert.match((await s.db.all("SELECT message FROM events WHERE message LIKE '%midnight%' ORDER BY id")).map(x=>x.message).join('\n'),/CEG One \(midnight\) stopped the timer of ovv on 26545 PRODUCTION-TEE DRAWING N-3: \+2:30/);
 }finally{await s.db.close();}
});

test('timer pause: the paused time is not counted; go on adds to what ran before',async()=>{
 const s=await newStore(),ts=createTimesheet(s),week=weekStart(),ago=m=>new Date(Date.now()-m*60000).toISOString();
 await ts.add('ovv',week,[{code:'26545',category:'PRODUCTION-TEE',work:'DRAWING',mark:'T-1'}],'OVV');
 const [a]=(await ts.week('ovv',week)).filter(r=>r.mark);
 await ts.startTimer('ovv',{id:a.id},'OVV');await assert.rejects(ts.pauseTimer('obb','OBB'),/No timer/);
 await s.db.run('UPDATE timesheet_timers SET started_at=? WHERE person=?',ago(120),'ovv');
 let t=await ts.pauseTimer('ovv','OVV');assert.equal(t.paused,true);assert.ok(Math.abs(t.elapsedMs/60000-120)<1,'2:00 ran');
 assert.equal((await ts.pauseTimer('ovv','OVV')).paused,true,'pausing twice changes nothing');
 // Paused for an hour: the banked time stays 2:00.
 await s.db.run('UPDATE timesheet_timers SET paused_at=? WHERE person=?',ago(60),'ovv');
 t=await ts.timer('ovv');assert.ok(Math.abs(t.elapsedMs/60000-120)<1);
 t=await ts.resumeTimer('ovv','OVV');assert.equal(t.paused,false);
 await s.db.run('UPDATE timesheet_timers SET run_at=? WHERE person=?',ago(30),'ovv');
 const stopped=await ts.stopTimer('ovv','OVV'),day=(new Date(Date.now()-120*60000).getDay()+6)%7;
 assert.ok(stopped.added>=149&&stopped.added<=151,'2:00 + 0:30, not the hour paused');assert.equal(stopped.row.minutes[day],stopped.added,'on the day it was first started');
 assert.equal((await s.db.all("SELECT message FROM events WHERE message LIKE '%paused the timer%' OR message LIKE '%went on with the timer%'")).length,2);
});

test('the picker offers the Erection categories and Plates even when a project has no marks or they did not load',()=>{
 const none=withSheetCategories([]);assert.ok(none.some(c=>c.name==='ERECTION-HORIZONTAL FRAMING'&&c.marks===null));assert.ok(none.some(c=>c.name==='PRODUCTION-PLATES'));
 const some=withSheetCategories([{name:'PRODUCTION-PLATES',marks:[{mark:'PL-1'}]},{name:'PRODUCTION-COL',marks:[]}]);
 assert.equal(some.filter(c=>c.name==='PRODUCTION-PLATES').length,1,'a category of the Excel is not added twice');assert.equal(some[0].marks.length,1);
});

test('a file in the plates folder: a Plates row without marks for whoever saved it',async()=>{
 const s=await newStore(),ts=createTimesheet(s),at='2026-12-15T10:00:00.000Z';
 await ts.autoFromAssignment('26545',{to:'oaa',changed:[{key:'mark:PL-1',mark:'PL-1',before:null}]},{plates:[{mark:'PL-1'}],at});
 const ev=[{mark:'PL-1',category:'Plates',kind:'new',at,plate:true,savedBy:{login:'OAA',id:'oaa'}},{mark:'NMB-3',category:'Plates',kind:'new',at,plate:true,savedBy:{login:'OAA',id:'oaa'}},
  {mark:'X-9',category:'Plates',kind:'new',at,plate:true,savedBy:{login:'OBB',id:null}},{mark:'X-10',category:'Plates',kind:'new',at,plate:true,savedBy:null}];
 assert.deepEqual(await ts.autoFromDrawings('26545',ev,{rows:[]},{personByLogin:async l=>l==='OBB'?'obb':null}),{added:2},'oaa: the assigned Plates row becomes auto; obb gets one; nobody known: none');
 assert.deepEqual((await ts.week('oaa','2026-12-14')).filter(r=>r.code==='26545').map(r=>[r.category,r.work,r.mark,r.origin]),[['PRODUCTION-PLATES','DRAWING','','auto']]);
 assert.deepEqual((await ts.week('obb','2026-12-14')).filter(r=>r.code==='26545').map(r=>[r.category,r.mark]),[['PRODUCTION-PLATES','']]);
});

test('a file saved in REVIT_Assemblies: Revit support on Erection · Details for whoever saved it',async()=>{
 const s=await newStore(),ts=createTimesheet(s),at='2026-12-15T10:00:00.000Z';
 const ev=[{mark:'A1',kind:'new',at,folder:'assemblies',savedBy:{login:'OAA',id:'oaa'}},{mark:'A1',kind:'updated',at,folder:'assemblies',savedBy:{login:'OAA',id:'oaa'}}];
 assert.deepEqual(await ts.autoFromDrawings('26545',ev,{rows:[]}),{added:1},'one row however many files');
 assert.deepEqual((await ts.week('oaa','2026-12-14')).filter(r=>r.code==='26545').map(r=>[r.category,r.work,r.mark,r.origin]),[['ERECTION-DETAILS','REVIT SUPPORT','','auto']]);
});

test('a check in the plates folder: a Check row on Plates for the checker, not Drawing or Update',async()=>{
 const s=await newStore(),ts=createTimesheet(s),at='2026-12-15T10:00:00.000Z';
 const ev=[{mark:'SPP413-ovv',kind:'checked',checker:'OVV',own:true,at,folder:'plates',plate:true,savedBy:{login:'OVV',id:'ovv'}},
  {mark:'SPP413',kind:'checked',checker:'OVV',own:false,at,folder:'plates',plate:true,savedBy:{login:'OAA',id:'oaa'}},
  {mark:'SPP600',kind:'checked',checker:'OZZ',own:true,at,folder:'plates',plate:true,savedBy:{login:'OBB',id:null}}];
 assert.deepEqual(await ts.autoFromDrawings('26545',ev,{rows:[]},{personByHandle:async h=>h==='OVV'?'ovv':null,personByLogin:async l=>l==='OBB'?'obb':null}),{added:2});
 assert.deepEqual((await ts.week('ovv','2026-12-14')).filter(r=>r.code==='26545').map(r=>[r.category,r.work,r.mark]),[['PRODUCTION-PLATES','CHECK','']]);
 assert.deepEqual((await ts.week('oaa','2026-12-14')).filter(r=>r.code==='26545'),[],'the drafter gets nothing for the checker marking the PDF up');
 assert.deepEqual((await ts.week('obb','2026-12-14')).filter(r=>r.code==='26545').map(r=>r.work),['CHECK'],'unknown initials: whoever saved the check file');
});
