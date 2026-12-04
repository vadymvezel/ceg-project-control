// Pop-up notifications: what each person is told about (Issues notifications, direct messages, @mentions in Chat),
// that the first call replays nothing, and that a closed Chat tab means no Chat pop-ups.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createDialogs} from '../dialogs.mjs';
import {createChat} from '../chat.mjs';
import {createPeople} from '../people.mjs';
import {createNotifyFeed} from '../notify.mjs';

test('notification feed: issues, direct messages and mentions for the right person, once',async()=>{
 const s=await seedPeople(await newStore()),d=createDialogs(s),chat=await createChat(s),feed=createNotifyFeed(s,createPeople(s));
 const general=(await chat.tree('you')).groups[0].children[0].id;
 await chat.send({user:'you',id:general,body:'old message @master'});
 // First call: only the cursor, so opening the app does not replay what happened before.
 const start=await feed('master',null);assert.deepEqual(start.items,[]);
 let master=start.cursor,vadym=(await feed('vadym',null)).cursor;

 await d.create({user:'you',code:'26520',kind:'problem',title:'Stairs clash',classification:'STRUCTURAL',body:'@master please check',assignee:'master',package:'Stairs'});
 await chat.send({user:'you',id:general,body:'Hi @master, see the drawing ![x](data:image/png;base64,AAA)'});
 await chat.send({user:'you',id:general,body:'Note for @masterplan and email a@master.com'});
 await chat.send({user:'master',id:general,body:'@master talking to myself'});
 const dm=await chat.dm('vadym','master');await chat.send({user:'vadym',id:dm.channel.id,body:'Private question'});

 let r=await feed('master',master);master=r.cursor;
 assert.deepEqual(r.items.map(i=>i.kind),['issue','mention','dm']);
 const [issue,mention,direct]=r.items;
 assert.equal(issue.title,'26520 · Stairs clash');assert.equal(issue.from,'You');assert.equal(issue.text,'@master please check');assert.ok(issue.open.issue>0);
 assert.equal(mention.text,'Hi @master, see the drawing [image]');assert.deepEqual(mention.open.chat,{type:'channel',id:general});assert.match(mention.title,/^#General/);
 assert.equal(direct.title,'Direct message');assert.equal(direct.from,'Vadym');assert.equal(direct.text,'Private question');assert.deepEqual(direct.open.chat,{type:'dm',with:'vadym'});
 assert.deepEqual((await feed('master',master)).items,[],'each item comes once');
 assert.deepEqual((await feed('vadym',vadym)).items,[],'nothing here was for Vadym, and his own message does not notify him');

 // Chat tab closed for the person: Issues still notify, Chat does not.
 await chat.send({user:'you',id:general,body:'@master again'});
 await d.create({user:'you',code:'26520',kind:'problem',title:'Second',classification:'STRUCTURAL',body:'x',assignee:'master',package:'Stairs'});
 r=await feed('master',master,{chat:false});assert.deepEqual(r.items.map(i=>i.kind),['issue']);
 assert.deepEqual((await feed('master',r.cursor)).items,[],'skipped Chat messages are not shown later either');
 assert.deepEqual((await feed('master',{d:'x',c:1})).items,[],'a broken cursor starts over');
});

test('Windows notifications: when they can be shown, and that a window behind another program counts as away',async()=>{
 const {windowsState,away}=await import('../public/notify.js');
 assert.equal(windowsState({}),'unsupported');
 assert.equal(windowsState({Notification:{permission:'granted'},isSecureContext:false}),'insecure','plain http on the network');
 for(const p of ['granted','denied','default'])assert.equal(windowsState({Notification:{permission:p},isSecureContext:true}),p);
 assert.equal(away({hidden:true,hasFocus:()=>true}),true,'background tab or minimised');
 assert.equal(away({hidden:false,hasFocus:()=>false}),true,'another program in front: the reported case');
 assert.equal(away({hidden:false,hasFocus:()=>true}),false,'looking at CEG One: cards only');
});
