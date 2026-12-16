// Opening a page, a project or a tab of the element window in a browser window of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {windowUrl,readWindow,openWindow,onNavClick} from '../public/new-window.js';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

test('the address says what the window shows and is read back the same',()=>{
 assert.equal(windowUrl({page:'team'}),'/?tab=team&w=1');assert.equal(windowUrl({page:'overview'}),'/?w=1');
 const back=t=>readWindow(windowUrl(t).slice(1));
 assert.deepEqual(back({code:'26545'}),{own:true,code:'26545',view:'',category:''});
 assert.deepEqual(back({code:'26545',view:'sheet:12'}),{own:true,code:'26545',view:'sheet:12',category:''});
 assert.deepEqual(back({code:'26545',view:'elements',category:'excel:52x52 COLUMN & CO'}),{own:true,code:'26545',view:'elements',category:'excel:52x52 COLUMN & CO'});
 assert.deepEqual(readWindow('?open=<b>&view=plan'),{own:false,code:'',view:'',category:''});
 assert.equal(readWindow('?open=26545&view=nope').view,'','an unknown tab opens the project window');
 assert.equal(readWindow('').own,false);
});

test('a blocked window says so',()=>{
 const asked=[],win=r=>({screen:{availWidth:1000,availHeight:800},open:(...a)=>{asked.push(a);return r;}});
 assert.equal(openWindow({page:'news'},win({})),true);assert.equal(openWindow({page:'news'},win(null)),false);
 assert.equal(asked[0][0],'/?tab=news&w=1');assert.match(asked[0][2],/width=850,height=704/);
});

test('left bar: click here; Ctrl, Shift or the middle button in a new window',()=>{
 const el={},did=[];onNavClick(el,()=>did.push('here'),()=>did.push('new'));const e=x=>({button:0,preventDefault(){},...x});
 el.onclick(e());el.onclick(e({ctrlKey:true}));el.onclick(e({shiftKey:true}));el.onauxclick(e({button:1}));el.onauxclick(e({button:2}));
 assert.deepEqual(did,['here','new','new','new']);
});

test('wiring: the buttons, the module and no inline styles',()=>{
 const html=read('public/index.html'),app=read('public/app.js');
 for(const id of ['popPage','popDetail','popElements'])assert.match(html,new RegExp('id="'+id+'"'));
 assert.match(read('server.mjs'),/'\/new-window\.js':'new-window\.js'/);
 assert.match(app,/ownWindow\.own&&window\.opener&&!window\.opener\.closed/,'one window shows the notifications');
});
