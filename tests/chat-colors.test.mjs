import test from 'node:test';
import assert from 'node:assert/strict';
import {projectHue,chatPart} from '../public/chat-colors.js';

test('chat icons: every project has its own hue, and a new project does not change the others',()=>{
 const codes=['22565','24576','25541','25549','25562','25563','25566','25596','25597','25599','26501','26516','26519','26520','26526','26529','26535','26536','26537','26545','26556','26566','26575'];
 const hues=codes.map(c=>projectHue(c,codes));assert.equal(new Set(hues).size,codes.length);
 const sorted=[...hues].sort((a,b)=>a-b);assert.ok(sorted.every((h,i)=>i===0||h-sorted[i-1]>=7),'clearly apart');
 assert.deepEqual(codes.map(c=>projectHue(c,['26580',...codes].reverse())),hues);
 assert.equal(projectHue('',codes),null);assert.ok(Number.isFinite(projectHue('UNKNOWN',codes)));
});

test('chat icons: Erection and Production, with the channels inside them, have their own tone',()=>{
 const p='26535 Pearl Landing Parking Garage';
 assert.equal(chatPart({path:[],name:p}),'project');assert.equal(chatPart({path:[],name:'12345 Production Hall'}),'project','the name of the project does not count');
 assert.equal(chatPart({path:[p],name:'Erection'}),'erection');assert.equal(chatPart({path:[p,'Erection'],name:'Foundation'}),'erection');
 assert.equal(chatPart({path:[p],name:'Production'}),'production');assert.equal(chatPart({path:[p,'Production'],name:'Walls'}),'production');
 assert.equal(chatPart({path:[p],name:'Plates'}),'project');
});
