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
