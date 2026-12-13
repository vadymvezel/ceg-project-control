// Project overview › Production tables: a tab for each project with an Active Production Excel, the element window of
// the chosen one in the page, the last one kept per person (public/production-tables.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newStore} from './fixtures.mjs';
import {createElementFiles} from '../element-files.mjs';
import {createPrefs} from '../prefs.mjs';
import {tablesProjects,chosenTab} from '../public/production-tables.js';

test('tabs: the projects shown that have a Production Excel, in the overview\'s order; the last one chosen comes back',()=>{
 const projects=[{code:'26566',name:'Aura'},{code:'26545',name:'Samsung'},{code:'26535',name:'Pearl'}];
 const list=tablesProjects(projects,['26535','26545','99999']);
 assert.deepEqual(list.map(p=>p.code),['26545','26535'],'only those with an Excel, in the list\'s order');
 assert.equal(chosenTab(list,'26535','26545'),'26535','the one clicked');
 assert.equal(chosenTab(list,null,'26535'),'26535','else the one kept');
 assert.equal(chosenTab(list,'26566','11111'),'26545','else the first');
 assert.equal(chosenTab([],null,'26545'),null);
});

test('projects with an Active Production Excel; the chosen tab is a personal setting',async()=>{
 const s=await newStore(),ef=createElementFiles(s,{owners:{owner:async()=>null,owners:async()=>({})}}),now=new Date().toISOString();
 const add=(code,kind,status)=>s.db.run('INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,status,uploaded_by,uploaded_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)',code,kind,'f.xlsx',1,'x','','[]',0,'[]','{}',status,'you',now);
 await add('26545','production','active');await add('26545','production','outdated');await add('26535','production','inactive');await add('26566','plates','active');await add('26520','production','active');
 assert.deepEqual(await ef.productionCodes(),['26520','26545'],'Active Production files only, each project once');
 const prefs=createPrefs(s);await prefs.set('w:olena','productionTab','26545');
 assert.equal((await prefs.get('w:olena')).productionTab,'26545');
 await assert.rejects(prefs.set('w:olena','productionTab','<b>'),e=>e.status===400);
});

test('wiring: a view of Project overview with the element window placed in the page',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),
  el=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8'),server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(html,/<button data-view="ptables">Production tables<\/button>/);assert.match(html,/<div id="prodTables" class="prod-tables" hidden><\/div><div id="tsSummary" class="prod-tables" hidden><\/div><div class="tablewrap">/);
 assert.match(app,/makeWindow:host=>createElementDialog\(\{\.\.\.elementOptions,host\}\)/);assert.match(app,/const pt=view==='ptables';\$\('\.tablewrap'\)\.hidden=pt;/);
 assert.match(el,/const isOpen=\(\)=>inline\?host\.isConnected:dialog\.open;/,'in the page the window is always open');
 assert.match(el,/if\(!inline&&!dialog\.open\)dialog\.showModal\(\);/,'and never opens the dialog');
 assert.match(server,/'\/production-tables\.js':'production-tables\.js'/);assert.match(server,/route==='\/production-codes'/);
 assert.doesNotMatch(readFileSync(new URL('../public/production-tables.js',import.meta.url),'utf8'),/style="/,'no inline styles (CSP)');
});
