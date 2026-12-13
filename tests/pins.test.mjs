// Pinned tabs: each person pins tabs of the element window (26545 · Mark list…) to the left bar (public/pins.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newStore} from './fixtures.mjs';
import {createPrefs} from '../prefs.mjs';
import {cleanPins,togglePin,movePin,visiblePins,pinLabel,hasPin,MAX_PINS} from '../public/pins.js';
import {pinButtonsHtml} from '../public/pin-rail.js';

test('pins are checked: known tabs, no repeats, a limit',()=>{
 assert.deepEqual(cleanPins(null),[]);
 assert.deepEqual(cleanPins([{code:26545,tab:'elements'},{code:'26545',tab:'elements'},{code:'26545',tab:'sheet:7',name:'Erection',x:1}]),
  [{code:'26545',tab:'elements'},{code:'26545',tab:'sheet:7',name:'Erection'}],'codes as text, repeats dropped, only known fields');
 assert.throws(()=>cleanPins({code:'26545'}),/list/);
 assert.throws(()=>cleanPins([{code:'26545',tab:'admin'}]),/Unknown tab/);
 assert.throws(()=>cleanPins([{code:'<x>',tab:'plan'}]),/project code/);
 assert.throws(()=>cleanPins(Array.from({length:MAX_PINS+1},(_,i)=>({code:String(26500+i),tab:'plan'}))),/At most/);
});

test('pin, unpin, reorder and labels',()=>{
 const a={code:'26545',tab:'elements'},b={code:'26545',tab:'plan'},c={code:'26566',tab:'plates'};
 let list=togglePin([],a);list=togglePin(list,b);list=togglePin(list,c);
 assert.ok(hasPin(list,{code:'26545',tab:'plan'}));
 assert.deepEqual(togglePin(list,b),[a,c],'clicked again: unpinned');
 assert.deepEqual(movePin(list,'26566|plates','26545|elements'),[c,a,b],'dropped before the target');
 assert.deepEqual(movePin(list,'26545|elements','26566|plates',true),[b,c,a],'dropped after the target');
 assert.throws(()=>togglePin(Array.from({length:MAX_PINS},(_,i)=>({code:String(i),tab:'plan'})),a),/unpin one first/);
 assert.equal(pinLabel(a),'26545 · Mark list');
 assert.equal(pinLabel({code:'26545',tab:'sheet:3',name:'Erection'}),'26545 · Sheet Erection');
 assert.deepEqual(visiblePins(list,[{code:'26545'}]),[a,b],'a project the person cannot see is not shown');
 const html=pinButtonsHtml([{code:'26545',tab:'sheet:3',name:'<b>'}]);
 assert.match(html,/data-pin="26545\|sheet:3"/);assert.doesNotMatch(html,/<b>/,'names are escaped');
});

test('pins are a personal setting, checked by the server and not in the events log',async()=>{
 const s=await newStore(),prefs=createPrefs(s);
 await prefs.set('w:olena','pins',[{code:'26545',tab:'elements'},{code:'26545',tab:'elements'}]);
 await prefs.set('w:ivan','pins',[{code:'26566',tab:'plan'}]);
 assert.deepEqual((await prefs.get('w:olena')).pins,[{code:'26545',tab:'elements'}]);
 assert.deepEqual((await prefs.get('w:ivan')).pins,[{code:'26566',tab:'plan'}]);
 await assert.rejects(prefs.set('w:olena','pins',[{code:'26545',tab:'nope'}]),e=>e.status===400);
 assert.equal((await s.db.get("SELECT COUNT(*) AS n FROM events WHERE message LIKE '%pin%'")).n,0);
});

test('wiring: the left bar holds the pins, the element window opens on a pinned tab and has the Pin button',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),
  el=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8');
 assert.match(html,/Timesheet<\/span><\/button><\/nav><nav class="nav-pins" id="navPins"/,'right under Team and Timesheet');
 assert.match(app,/pinRail\.load\(data\.prefs\?\.pins\)/);assert.match(app,/const elementOptions=\{api,pins:pinRail,/);
 assert.match(el,/\{search='',tab:startTab=''\}/);assert.match(el,/id="registerPin"/);
 assert.match(readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),/'\/pins\.js':'pins\.js'.*'\/pin-rail\.js':'pin-rail\.js'/,'the browser can load both modules');
 assert.doesNotMatch(readFileSync(new URL('../public/pin-rail.js',import.meta.url),'utf8'),/style="/,'no inline styles (CSP)');
});
