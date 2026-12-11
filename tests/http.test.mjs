import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore} from '../store.mjs';
import {importSnapshot} from '../snapshot.mjs';
import {snapshotFixture} from './fixtures.mjs';
test('HTTP local app: real-only workspace, manual persistence, CSRF, registers and CSV',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-http-')),port=18765,origin=`http://127.0.0.1:${port}`;
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),CEG_DB:join(dir,'test.sqlite'),CEG_CONFIG_FILE:join(dir,'config.local.json'),ZOHO_CLIENT_ID:'',ZOHO_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe'],windowsHide:true});
 try {
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('error',reject);child.once('exit',code=>reject(Error('Server exited '+code)));});
  const state=await (await fetch(origin+'/api/state?mode=live')).json();assert.equal(state.projects.length,5);assert.equal(state.connected,false);assert.equal(state.projects.find(p=>p.code==='26520').auto.hours,undefined);
  const payload={code:'26520',manual:{...state.projects.find(p=>p.code==='26520').manual,clientOverride:'HTTP client',submitted:99,risk:'On hold',submissionDates:{...state.projects.find(p=>p.code==='26520').manual.submissionDates,Foundation:'2026-12-03'},comment:'HTTP saved locally'}};
  const post=(path,body,token=state.csrf)=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-CEG-Token':token},body:JSON.stringify(body)});
  assert.equal((await post('/api/manual?mode=live',payload,'wrong')).status,403);
  assert.equal((await post('/api/manual?mode=live',payload)).status,200);
  assert.equal((await post('/api/manual?mode=live',payload)).status,409);
  const saved=await (await fetch(origin+'/api/state?mode=live')).json();assert.equal(saved.projects.find(p=>p.code==='26520').manual.comment,'HTTP saved locally');
  assert.equal(saved.projects.find(p=>p.code==='26520').manual.clientOverride,'HTTP client');assert.equal(saved.projects.find(p=>p.code==='26520').manual.submissionDates.Foundation,'2026-12-03');assert.equal(saved.projects.find(p=>p.code==='26520').manual.risk,'On hold');
  const note={code:'26520',text:'Message sent through HTTP',requestId:'http-request-note'};
  assert.equal((await post('/api/comments?mode=live',note,'wrong')).status,403);
  const first=await (await post('/api/comments?mode=live',note)).json();const repeated=await (await post('/api/comments?mode=live',note)).json();assert.equal(first.id,repeated.id);
  const notes=await (await fetch(origin+'/api/comments?mode=live&code=26520')).json();assert.equal(notes.length,1);assert.match(notes[0].at,/T/);
  assert.equal((await (await fetch(origin+'/api/comments?mode=demo&code=26520')).json()).length,1);
  const afterMessage=await (await fetch(origin+'/api/state?mode=live')).json();assert.equal(afterMessage.projects.find(p=>p.code==='26520').manual.version,saved.projects.find(p=>p.code==='26520').manual.version);
  const legacy=await (await fetch(origin+'/api/state?mode=demo')).json();assert.equal(legacy.mode,'live');assert.equal(legacy.projects.find(p=>p.code==='26520').manual.comment,'HTTP saved locally');assert.equal(legacy.projects.find(p=>p.code==='26520').auto.hours,undefined);
  assert.equal((await post('/api/sync?mode=demo',{})).status,400);
  const noAuth=await post('/api/sync?mode=live',{});assert.equal(noAuth.status,400);
  const csv=await fetch(origin+'/api/export?mode=live');assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);const csvText=await csv.text();assert.match(csvText,/Message sent through HTTP/);assert.match(csvText,/HTTP client/);assert.match(csvText,/2026-12-03/);assert.match(csvText,/Production total hours/);assert.doesNotMatch(csvText,/Checking hours/);
  const legacyCsv=await (await fetch(origin+'/api/export?mode=demo')).text();const csvLines=legacyCsv.split('\r\n'),totalColumn=csvLines[0].split(';').indexOf('"Production total hours"');assert.equal(csvLines.find(line=>line.includes('"26520"')).split(';')[totalColumn],'""');
  // A Cliq bundle downloads as the JSON it was uploaded as (once encoded), so it can be uploaded into another CEG One.
  const up=await (await post('/api/cliq/bundle/upload?mode=live',{source:'zoho-cliq',readAt:'2026-12-11T00:00:00Z',channels:[],people:[]})).json();
  const down=await (await fetch(origin+'/api/cliq/bundle/download?mode=live&id='+up.id)).json();assert.equal(down.source,'zoho-cliq');assert.deepEqual(down.channels,[]);
  const html=await fetch(origin+'/');assert.equal(html.status,200);const markup=await html.text();assert.match(markup,/<title>CEG One/);assert.doesNotMatch(markup,/DEMO|workspaceSwitch/);
  const emptyRegister=await (await fetch(origin+'/api/elements?mode=live&code=26520')).json();assert.equal(emptyRegister.available,false);
  const emptyMembers=await (await fetch(origin+'/api/members?mode=live&code=26520')).json();assert.equal(emptyMembers.available,false);
  const fixtureStore=await createStore(join(dir,'test.sqlite'));await importSnapshot(fixtureStore,snapshotFixture());await fixtureStore.db.close();
  const register=await (await fetch(origin+'/api/elements?mode=live&code=26520')).json();assert.equal(register.available,true);assert.equal(register.items.length,2);assert.equal(register.totals.total,2);assert.equal(register.sourceKind,'chatgpt-zoho-import');
  const importedState=await (await fetch(origin+'/api/state?mode=live')).json();assert.equal(importedState.projects.find(p=>p.code==='26520').auto.tickets.jobUse,1);assert.equal(importedState.projects.find(p=>p.code==='26520').manual.submitted,99);
  const importedCsv=(await (await fetch(origin+'/api/export?mode=live')).text()).split('\r\n'),headers=importedCsv[0].split(';'),pilotRow=importedCsv.find(line=>line.includes('"26520"')).split(';');assert.equal(pilotRow[headers.indexOf('"Submitted / Job use"')],'"1"');assert.equal(pilotRow[headers.indexOf('"Job use remaining"')],'"1"');assert.ok(!headers.includes('"Unmapped hours"'));
  const legacyRegister=await (await fetch(origin+'/api/elements?mode=demo&code=26520')).json();assert.equal(legacyRegister.available,true);assert.equal(legacyRegister.totals.total,2);
  const members=await (await fetch(origin+'/api/members?mode=live&code=26520')).json();assert.equal(members.available,true);assert.equal(members.items.length,1);assert.equal(members.items[0].productionMinutes,120);assert.equal(members.items[0].erectionMinutes,120);assert.equal(members.items[0].totalMinutes,240);assert.deepEqual(members.counts,{erection:1,production:1,all:1});assert.equal(members.sourceKind,'chatgpt-zoho-import');
  const schedule=await (await fetch(origin+'/api/schedule?code=26520')).json();assert.equal(schedule.totals.minutes,240);const portfolio=await (await fetch(origin+'/api/schedule/portfolio')).json();const summaries=portfolio.rows.filter(r=>r.summary);assert.equal(summaries.length,10,'one Erection and one Production summary per project');assert(summaries.every(r=>['Erection','Production'].includes(r.name)));assert(portfolio.rows.length>summaries.length,'the portfolio also carries each project\'s sections');assert.deepEqual(state.projects.map(p=>p.code),['26545','26537','26535','26520','25596']);assert.equal(schedule.rows.find(r=>r.key==='erection:Foundation').actual.start,'2026-11-16');assert.equal(schedule.rows.find(r=>r.key==='erection:Foundation').forecast,null);
  const forecast={code:'26520',key:'erection:Foundation',forecast:{start:'2026-11-20',end:'2026-11-30'},version:0};
  assert.equal((await post('/api/schedule',forecast,'wrong')).status,403);assert.equal((await post('/api/schedule',forecast)).status,200);assert.equal((await post('/api/schedule',forecast)).status,409);
  assert.equal((await (await fetch(origin+'/api/schedule?code=26520')).json()).rows.find(r=>r.key==='erection:Foundation').forecast.end,'2026-11-30');assert.equal((await fetch(origin+'/api/schedule?code=99999')).status,400);
  assert.equal((await post('/api/schedule',{...forecast,key:'unknown',version:1})).status,400);assert.equal((await post('/api/schedule',{...forecast,forecast:{start:'2026-11-30',end:'2026-11-20'},version:1})).status,400);
  for(const file of ['/schedule.js','/schedule-data.js','/schedule.css'])assert.equal((await fetch(origin+file)).status,200);
  const legacyMembers=await (await fetch(origin+'/api/members?mode=demo&code=26520')).json();assert.equal(legacyMembers.available,true);assert.equal(legacyMembers.items.length,1);assert.equal((await fetch(origin+'/api/members?mode=live&code=99999')).status,400);
  assert.equal((await fetch(origin+'/project-detail.js')).status,200);
  assert.equal((await fetch(origin+'/elements.js')).status,200);
  assert.equal((await fetch(origin+'/element-files.js')).status,200);
  assert.equal((await fetch(origin+'/element-columns.js')).status,200);
  assert.equal((await fetch(origin+'/pdf-overlay.js')).status,200);assert.equal((await fetch(origin+'/vendor/pdf.min.mjs')).status,200);assert.equal((await fetch(origin+'/vendor/pdf.worker.min.mjs')).status,200);
  assert.equal((await fetch(origin+'/vendor/standard_fonts/FoxitFixed.pfb')).status,200);assert.equal((await fetch(origin+'/vendor/standard_fonts/..%2Fpackage.json')).status,404);assert.equal((await fetch(origin+'/vendor/LICENSE')).status,404);
  assert.equal((await fetch(origin+'/members.js')).status,200);
  // Project window B+: its modules are served; comments and category statuses are saved locally; the plan comes from Team.
  for(const f of ['/project-view.js','/project-info-data.js','/news.js'])assert.equal((await fetch(origin+f)).status,200,f);
  {const a=await (await fetch(origin+'/api/activity?days=7')).json();assert.ok(Array.isArray(a.events)&&Array.isArray(a.projects),'Activity tab data');}
  {const c=await post('/api/project-status/comment',{code:'26520',section:'masters',body:'Masters sent for review'});assert.equal(c.status,200);
   const k=await (await post('/api/project-status/category',{code:'26520',category:'WALL',status:'hold_ceg',note:'',version:0})).json();assert.equal(k.version,1);
   assert.equal((await post('/api/project-status/category',{code:'26520',category:'WALL',status:'in_progress',version:0})).status,409);
   const s=await (await fetch(origin+'/api/project-status?code=26520')).json();assert.equal(s.comments.masters.body,'Masters sent for review');assert.equal(s.categories[0].status,'hold_ceg');
   const plan=await (await fetch(origin+'/api/project-plan?code=26520')).json();assert.ok(Array.isArray(plan.assignments)&&Array.isArray(plan.holidays));}
  // Desktop and taskbar shortcuts take the PNG icons named in the manifest, not the SVG mark (else Chrome draws a letter).
  {const m=await fetch(origin+'/manifest.webmanifest');assert.equal(m.headers.get('content-type'),'application/manifest+json');const man=await m.json();assert.equal(man.name,'CEG One');
   for(const size of ['192','512']){const icon=man.icons.find(i=>i.sizes===size+'x'+size);assert.equal(icon.type,'image/png');assert.ok(icon.src.startsWith('data:image/png;base64,'),'the icon is inside the manifest');const r=await fetch(origin+'/ceg-one-'+size+'.png');assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');}
   const html=await (await fetch(origin+'/')).text();assert.match(html,/rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials"/,'behind IIS Windows sign-in an anonymous manifest request gets 401');assert.match(html,/rel="apple-touch-icon"/);}
  assert.equal((await fetch(origin+'/connection.js')).status,200);assert.equal((await fetch(origin+'/access.js')).status,200);assert.equal((await fetch(origin+'/mention.js')).status,200);assert.equal((await fetch(origin+'/chat-extras.js')).status,200);assert.equal((await fetch(origin+'/theme.js')).status,200);assert.equal((await fetch(origin+'/studio.css')).status,200);assert.equal((await fetch(origin+'/ceg-one-logo-transparent.svg')).headers.get('content-type'),'image/svg+xml');{const logo=await fetch(origin+'/ceg-one-logo.webp');assert.equal(logo.status,200);assert.equal(logo.headers.get('content-type'),'image/webp');const mark=await fetch(origin+'/ceg-one-mark.svg');assert.equal(mark.headers.get('content-type'),'image/svg+xml');}assert.equal((await fetch(origin+'/table-columns.js')).status,200);assert.equal((await fetch(origin+'/table-controls.js')).status,200);const connection=await (await fetch(origin+'/api/connection')).json();assert.equal(connection.connected,false);assert.equal(connection.configured,false);assert.equal(connection.redirectUri,origin+'/oauth/callback');
  assert.equal((await post('/api/connection/config',{clientId:'1000.TESTCLIENT',clientSecret:'private-test-secret'},'wrong')).status,403);
  const configured=await (await post('/api/connection/config',{clientId:'1000.TESTCLIENT',clientSecret:'private-test-secret'})).json();assert.equal(configured.configured,true);assert.equal(configured.connected,false);assert.doesNotMatch(JSON.stringify(configured),/private-test-secret/);
  const authorization=await (await post('/api/oauth/start',{})).json(),authorizationUrl=new URL(authorization.url);assert.equal(authorizationUrl.hostname,'accounts.zoho.eu');assert.equal(authorizationUrl.searchParams.get('access_type'),'offline');assert.equal(authorizationUrl.searchParams.get('redirect_uri'),origin+'/oauth/callback');assert.ok(authorizationUrl.searchParams.get('scope').split(',').every(scope=>scope.endsWith('.READ')));
  assert.equal((await fetch(origin+'/oauth/callback?state=incorrect&code=fake')).status,400);const disconnected=await (await post('/api/disconnect',{})).json();assert.equal(disconnected.ok,true);
 }finally{child.kill();await new Promise(resolve=>child.once('exit',resolve));rmSync(dir,{recursive:true,force:true});}
});
