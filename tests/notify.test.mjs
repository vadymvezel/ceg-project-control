// Pop-up notifications: what each person is told about (Issues notifications, direct messages, @mentions in Chat),
// that the first call replays nothing, and that a closed Chat tab means no Chat pop-ups.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createDialogs} from '../dialogs.mjs';
import {createChat} from '../chat.mjs';
import {createPeople} from '../people.mjs';
import {createNotifyFeed,createNotices} from '../notify.mjs';
import {windowsText} from '../public/notify.js';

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

test('Windows notifications: who (and where) in the title, the message itself below, the sender photo as the picture',async()=>{
 const {windowsText}=await import('../public/notify.js');
 assert.deepEqual(windowsText({kind:'dm',from:'Vadim',title:'Direct message',text:'Можна пробувати в загальному чаті'}),{title:'Vadim',body:'Можна пробувати в загальному чаті'},'no extra "Direct message" line');
 assert.deepEqual(windowsText({kind:'mention',from:'Olena',title:'#Erection · 26535',text:'@ovv check grid A'}),{title:'Olena · #Erection · 26535',body:'@ovv check grid A'});
 assert.deepEqual(windowsText({kind:'issue',reason:'reply',from:'Ivan',title:'26535 · Beam B-12',text:'Done'}),{title:'Ivan replied · 26535 · Beam B-12',body:'Done'});
 const s=await seedPeople(await newStore()),{createPeople}=await import('../people.mjs'),{createNotifyFeed}=await import('../notify.mjs'),people=createPeople(s);
 const chat=await createChat(s,people),feed=createNotifyFeed(s,people);
 const start=await feed('you',null);
 await people.setAvatar('master','data:image/png;base64,'+Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(8)]).toString('base64'));
 const dmc=await chat.dm('master','you');await chat.send({user:'master',id:dmc.channel.id,body:'Hello'});
 const got=await feed('you',start.cursor),dm=got.items.find(i=>i.kind==='dm');
 assert.match(dm.photo,/^\/api\/avatar\?id=master&v=/,'the sender photo for the notification');
});

test('a group conversation tells each of its people about every message, and nobody else',async()=>{
 const s=await seedPeople(await newStore()),chat=await createChat(s),feed=createNotifyFeed(s,createPeople(s),chat.canOpen);
 const g=await chat.createGroup({user:'you',name:'Stairs team',members:['master']});
 const m0=(await feed('master',null)).cursor,v0=(await feed('vadym',null)).cursor;
 await chat.send({user:'you',id:g.id,body:'Morning, no mention here'});
 const r=await feed('master',m0);assert.deepEqual(r.items.map(i=>[i.kind,i.title,i.text]),[['dm','Stairs team','Morning, no mention here']]);assert.deepEqual(r.items[0].open.chat,{type:'channel',id:g.id});
 assert.deepEqual((await feed('vadym',v0)).items,[],'not in the conversation');
});

test('notices (a modeller assigned): a pop-up for that person only, once, no chat message',async()=>{
 const s=await seedPeople(await newStore()),feed=createNotifyFeed(s,createPeople(s)),notices=createNotices(s);
 await notices.add({to:'master',by:'you',kind:'ticket',title:'old one',body:'before opening'});
 const m0=(await feed('master',null)).cursor,v0=(await feed('vadym',null)).cursor;assert.equal(typeof m0.n,'number');
 await notices.add({to:'master',by:'you',kind:'ticket',title:'New ticket: 26545 · Samsung',body:'C48-1 (1 control no.)',code:'26545'});
 const r=await feed('master',m0);
 assert.deepEqual(r.items.map(i=>[i.kind,i.reason,i.title,i.text]),[['notice','ticket','New ticket: 26545 · Samsung','C48-1 (1 control no.)']]);
 assert.deepEqual(r.items[0].open,{tickets:true});
 assert.deepEqual((await feed('master',r.cursor)).items,[],'shown once');
 assert.deepEqual((await feed('vadym',v0)).items,[],'only for that person');
 assert.deepEqual((await feed('master',{d:m0.d,c:m0.c})).items,[],'a browser without n starts from now');
 assert.equal((await s.db.get('SELECT COUNT(*) n FROM chat_messages')).n,0,'no chat message');
 const w=windowsText({...r.items[0],from:'You'});assert.equal(w.title,'New ticket: 26545 · Samsung');assert.match(w.body,/From You/);
});
