// The element window can be minimised: its button is in the page, and the code keeps the window (and the project window
// under it) as they were, so a minimised window comes back with its tab, filters and an open sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),js=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8');

test('element window: minimise button, a bar to bring it back, the sheet kept while minimised',()=>{
 assert.match(html,/id="elementDialog"[\s\S]*id="minimizeElements"[^>]*aria-label="Minimise the element window"/);
 assert.doesNotMatch(html.match(/<dialog id="elementDialog"[\s\S]*?<\/dialog>/)[0],/style="/,'no inline styles (CSP)');
 assert.match(js,/dialog\.addEventListener\('close',\(\)=>\{if\(minimizing\)\{minimizing=false;return;\}/,'a minimised window keeps its sheet');
 assert.match(js,/under=\[\.\.\.document\.querySelectorAll\('dialog\[open\]'\)\]/,'the windows under it go along');
 assert.match(js,/data-talk-open[^\n]*minimize\(\)/,'opening a comment in Chat minimises instead of closing');
});

test('project window: minimise button and a bar to bring it back, as the element window',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(html,/id="detail"[\s\S]*id="minimizeDetail"[^>]*aria-label="Minimise the project window"[^>]*>–<\/button><button type="button" id="closeDetail"/);
 assert.match(app,/\$\('#minimizeDetail'\)\.onclick=\(\)=>\{if\(!detail\.open\)return;[^\n]*detail\.close\(\);dock\.hidden=false;\}/,'minimise keeps the window and shows the bar');
 assert.match(app,/window-dock-open'\)\.onclick=\(\)=>\{dock\.hidden=true;if\(!detail\.open\)detail\.showModal\(\);\}/,'a click brings it back');
});

test('minimised windows share one bar side by side; @mentions readable on the dark theme',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/studio.css',import.meta.url),'utf8');
 for(const code of [js,app])assert.match(code,/document\.querySelector\('#windowDocks'\)\|\|document\.body\.appendChild[^\n]*\.append\(dock\)/,'each bar goes into #windowDocks');
 assert.match(css,/\.window-docks\{position:fixed;[^}]*display:flex;gap:10px/);assert.doesNotMatch(css,/\.window-dock\{position:fixed/,'a bar is not placed on its own');
 assert.match(css,/html\[data-theme="dark"\] \.chat \.m-bubble p \.dlg-mention[^{]*\{background:rgba\(255,196,60,\.20\);color:#FFD77A\}/);
});

test('chat list: the + of a sub-channel and of a project is not covered by another button',()=>{
 const css=readFileSync(new URL('../public/studio.css',import.meta.url),'utf8');
 assert.match(css,/\.chat-nav \.chat-subrow>\.chat-add\[data-prod\]\{right:70px\}/,'+ (element channels) left of the 📌');
 assert.match(css,/\.chat-nav \.chat-grow>\.chat-add\[data-members\]\{right:70px\}/,'Members left of the project +');
});

test('element list: the agreed status colours, In USA not blue',()=>{
 const css=readFileSync(new URL('../public/studio.css',import.meta.url),'utf8');
 for(const [stage,hex] of [['drawn','#FCF3DF'],['ukr','#F1F2C4'],['usa','#DDF1EC'],['jobuse','#DCEFC9'],['hold','#F9DEDB']])
  assert.match(css,new RegExp(`tr\\.stage-${stage} td\\{background:${hex}\\}`),stage);
});

test('element list: USA checked is its own step after In USA',async()=>{
 const {usaChecked}=await import('../public/element-columns.js');
 const pdf={status:'inusa',label:'In USA'};
 assert.deepEqual(usaChecked(pdf,{checkedUsa:true}),{status:'usachecked',label:'USA checked'});
 assert.equal(usaChecked(pdf,{checkedUsa:false}),pdf,'not checked yet');
 assert.equal(usaChecked(pdf,{checkedUsa:true,jobUse:true}),pdf,'Job use is further');
 assert.equal(usaChecked({status:'drawn',label:'Drawn'},{checkedUsa:true}).status,'drawn','only a PDF in In USA');
 assert.equal(usaChecked(null,{checkedUsa:true}),null);
 const css=readFileSync(new URL('../public/studio.css',import.meta.url),'utf8');
 assert.match(css,/\.stage-chip\.stage-usacheck\{/,'USA checked has its own chip');
 assert.doesNotMatch(css,/tr\.stage-usacheck/,'its row keeps the In USA colour');
 const js=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8');
 assert.match(js,/function stageTint\(r\)\{if\(r\.pdf\?\.status===.notinpdf.\|\|r\.pdf\?\.of\)return .none.;const p=r\.pdf/,'the row colour follows the PDF column first');
});

test('chat list: Tasks and Issues of a project show no red count (it read as a notification); the open count is in the hint', async()=>{
 const {readFile}=await import('node:fs/promises');const src=await readFile(new URL('../public/chat.js',import.meta.url),'utf8');
 const row=src.slice(src.indexOf('data-ptasks="${esc(g.code)}"'),src.indexOf('applyOrder(g.children'));
 assert.doesNotMatch(row,/badge\(/);assert.match(row,/title="\$\{g\.tasks\} open"/);assert.match(row,/title="\$\{g\.issues\} open"/);});
