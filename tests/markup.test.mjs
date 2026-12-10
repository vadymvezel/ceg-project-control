// Picture markup in Chat: shapes drawn over a screen someone sent (pen, line, arrow, box, text), sent back as a reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {drawShape,unitOf,markupTools,markupColors} from '../public/markup.js';

// A 2D context that records what is drawn.
const recorder=()=>{const calls=[];return {calls,ctx:new Proxy({},{get:(t,k)=>k in t?t[k]:(...a)=>{calls.push([k,...a]);},set:(t,k,v)=>{t[k]=v;calls.push(['set:'+String(k),v]);return true;}})};};

test('every tool draws: pen path, line, arrow with a head, box, text with an outline',()=>{
 assert.deepEqual(markupTools.map(t=>t[0]),['pen','line','arrow','rect','text']);
 assert.equal(markupColors[0],'#e53935','red first');
 const u=unitOf(1600,900);assert.ok(u>1.7&&u<1.8,'line width grows with the picture');assert.equal(unitOf(300,200),0.6,'never thinner than this');
 const names=s=>{const r=recorder();drawShape(r.ctx,s,u);return r.calls.map(c=>c[0]);};
 assert.ok(names({tool:'pen',color:'#e53935',size:2,pts:[[0,0],[5,5],[9,2]]}).filter(n=>n==='lineTo').length===2);
 assert.equal(names({tool:'line',color:'#e53935',size:2,a:[0,0],b:[50,0]}).filter(n=>n==='fill').length,0,'a line has no head');
 assert.equal(names({tool:'arrow',color:'#e53935',size:2,a:[0,0],b:[50,0]}).filter(n=>n==='fill').length,1,'an arrow has a head');
 assert.ok(names({tool:'rect',color:'#43a047',size:1,a:[40,40],b:[10,10]}).includes('strokeRect'));
 const t=names({tool:'text',color:'#fdd835',size:2,a:[10,10],text:'Check here\nPA.3'});
 assert.equal(t.filter(n=>n==='fillText').length,2,'one line per row');assert.equal(t.filter(n=>n==='strokeText').length,2,'outlined so it reads on any drawing');
});

test('the viewer sets geometry in code, not inline styles (CSP), and chat opens it for pictures in messages',async()=>{
 const src=await readFile(new URL('../public/markup.js',import.meta.url),'utf8');
 assert.doesNotMatch(src,/style="/);
 const chat=await readFile(new URL('../public/chat.js',import.meta.url),'utf8');
 assert.match(chat,/openMarkup\(i\.src,\{title:'Picture',people:tagPeople,send:cid&&mid\?/,'only a picture in a chat message gets Send, and its comment can @tag people');
 assert.match(chat,/replyTo:mid/,'the marked picture is a reply to that message');
 const server=await readFile(new URL('../server.mjs',import.meta.url),'utf8');assert.match(server,/'\/markup\.js':'markup\.js'/);
});
