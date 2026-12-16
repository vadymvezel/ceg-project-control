// Projects added by hand, not in Zoho (manual-projects.mjs): in the catalog like any project, safe from the Zoho sync,
// replaced by Zoho's when the same number comes from there, every change in the events log.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newStore} from './fixtures.mjs';
import {createManualProjects} from '../manual-projects.mjs';
import {cleanManualProject} from '../public/manual-project.js';
import {requiredRole} from '../auth.mjs';
import {writeTabOf} from '../access.mjs';

test('the form is checked the same way in the browser and on the server',()=>{
 assert.deepEqual(cleanManualProject({code:' 26601 ',name:'26601 Riverside  PG',client:' ACME ',team:'Tekla'}),{code:'26601',name:'Riverside PG',client:'ACME',team:'Tekla'},'number taken off the name, spaces tidied');
 assert.throws(()=>cleanManualProject({code:'2660',name:'x'}),/five digits/);
 assert.throws(()=>cleanManualProject({code:'26601',name:' '}),/name/);
 assert.throws(()=>cleanManualProject({code:'26601',name:'x',team:'Excel'}),/Team/);
});

test('added by hand: in the catalog, with client and team; changed; removed; restored',async()=>{
 const s=await newStore(),mp=createManualProjects(s);
 const p=await mp.add({code:'26601',name:'Riverside PG',client:'ACME',team:'Revit'},'Vadym');
 assert.equal(p.version,1);
 assert.ok((await s.catalog('live')).some(([c,n])=>c==='26601'&&n==='Riverside PG'),'shown with the other projects');
 assert.ok(!(await s.catalog('live',{withManual:false})).some(([c])=>c==='26601'),'the Zoho sync does not try to fetch it');
 assert.ok(!(await s.catalog('demo')).some(([c])=>c==='26601'),'not in the demo data');
 const raw=await s.catalogData('26601');
 assert.equal(raw.client_company.name,'ACME');assert.equal(raw.manualProject.team,'Revit');assert.equal(raw.manualProject.createdBy,'Vadym');
 await assert.rejects(mp.add({code:'26601',name:'Again'},'Vadym'),e=>e.status===409,'a number only once');
 const q=await mp.update({code:'26601',name:'Riverside Garage',client:'ACME',team:'Tekla',version:1},'Olena');
 assert.equal(q.version,2);
 await assert.rejects(mp.update({code:'26601',name:'Old tab',client:'',team:'',version:1},'Ivan'),e=>e.status===409,'a stale version is refused');
 await s.save('live','26601',{...await s.manual('live','26601'),comment:'keep me'});
 await mp.archive({code:'26601',version:2},'Vadym');
 assert.ok(!(await s.catalog('live')).some(([c])=>c==='26601'),'removed from the list');
 assert.equal((await s.manual('live','26601')).comment,'keep me','its planning data is kept');
 const back=await mp.add({code:'26601',name:'Riverside Garage',client:'ACME',team:''},'Vadym');
 assert.equal(back.archived,false);assert.ok((await s.catalog('live')).some(([c])=>c==='26601'),'added again: it comes back');
 const log=(await s.db.all("SELECT message FROM events WHERE code='26601' AND kind='project' ORDER BY id")).map(r=>r.message);
 assert.equal(log.length,4);assert.match(log[0],/Vadym added project 26601 Riverside PG by hand/);assert.match(log[1],/name “Riverside PG” → “Riverside Garage”, team “Revit” → “Tekla”/);
 assert.match(log[2],/removed project 26601/);assert.match(log[3],/restored/);
});

test('a number already in Zoho cannot be added; Zoho takes the place of one added by hand',async()=>{
 const s=await newStore(),mp=createManualProjects(s);
 await s.registerProjects([{id:'10',name:'26520 Example project'}]);
 await assert.rejects(mp.add({code:'26520',name:'Mine'},'Vadym'),e=>e.status===409&&/from Zoho/.test(e.message));
 await mp.add({code:'26602',name:'Hand made',client:'X'},'Vadym');
 await s.registerProjects([{id:'11',name:'26602 Zoho name',client_company:{name:'Zoho client'}}]);
 const rows=(await s.catalog('live')).filter(([c])=>c==='26602');
 assert.deepEqual(rows,[['26602','Zoho name']],'one project, Zoho\'s');
 assert.equal((await s.catalogData('26602')).client_company.name,'Zoho client');assert.equal((await s.catalogData('26602')).manualProject,undefined);
 assert.ok(await mp.get('26602'),'the row added by hand is kept as it was');
});

test('planners and admins add projects, as a change of Project overview; the browser can load the window',()=>{
 for(const p of ['/api/projects/manual','/api/projects/manual/update','/api/projects/manual/archive']){assert.equal(requiredRole('POST',p),'Planner');assert.equal(writeTabOf('POST',p),'overview');}
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),zoho=readFileSync(new URL('../zoho.mjs',import.meta.url),'utf8');
 assert.match(server,/'\/manual-project\.js':'manual-project\.js','\/manual-project-dialog\.js':'manual-project-dialog\.js'/);
 assert.match(server,/manualProject:raw\.manualProject\|\|null/);
 assert.match(app,/\$\('#addProject'\)\.hidden=mode!=='live'\|\|!canWrite\('overview'\)/);
 const walks=zoho.match(/store\.catalog\([^)]*\)/g)||[];assert.ok(walks.length>=2&&walks.every(c=>c==="store.catalog('live',{withManual:false})"),'the sync only walks Zoho projects');
 assert.doesNotMatch(readFileSync(new URL('../public/manual-project-dialog.js',import.meta.url),'utf8'),/style="/,'no inline styles (CSP)');
});

// ＋ Project offers the project folders on the share: number and name from "26601 Riverside PG".
test('project folders on the share: number and name, once each, newest first',async()=>{
 const {mkdtempSync,mkdirSync,writeFileSync}=await import('node:fs'),{join}=await import('node:path'),{tmpdir}=await import('node:os');
 const {createElementFiles}=await import('../element-files.mjs');
 const a=mkdtempSync(join(tmpdir(),'ceg-folders-')),b=mkdtempSync(join(tmpdir(),'ceg-folders-'));
 for(const d of ['26601 Riverside PG','26545 Samsung FAB1 Extension','Administration','2660 Short']) mkdirSync(join(a,d));
 mkdirSync(join(b,'26601 Copy elsewhere'));mkdirSync(join(b,'26602_Lake PG'));writeFileSync(join(b,'26603 not a folder.txt'),'');
 const ef=createElementFiles(await newStore(),{projectsRoot:a+';'+b,owners:{owner:async()=>null,owners:async()=>({})}});
 assert.deepEqual((await ef.projectFolderList()).map(f=>[f.code,f.name]),[['26602','Lake PG'],['26601','Riverside PG'],['26545','Samsung FAB1 Extension']]);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),dlg=readFileSync(new URL('../public/manual-project-dialog.js',import.meta.url),'utf8');
 assert.match(server,/\/api\/projects\/folders'.*filter\(f=>!have\.has\(f\.code\)\)/,'folders already in the list are left out');
 assert.match(dlg,/api\('\/api\/projects\/folders'\)/);assert.match(dlg,/form\.elements\.code\.value=pick\.value;form\.elements\.name\.value=/,'choosing a folder fills number and name');
});
