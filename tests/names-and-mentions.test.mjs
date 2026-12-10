// The administrator renames a person (OVV → Vadim, @ovv → @vadim): the new name shows everywhere, the new @handle works
// in mentions, Task@ and notifications, and old messages with @ovv still point at the same person. Plus the "@" list
// in the message box and @all in channels.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createPeople} from '../people.mjs';
import {createChat} from '../chat.mjs';
import {createDialogs} from '../dialogs.mjs';
import {createNotifyFeed} from '../notify.mjs';
import {mentionAt,suggestions,mentionMarkup} from '../public/mention.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

test('rename: name and @handle set by the administrator, checked, logged; the id stays',async()=>{
 const s=await seedPeople(await newStore()),people=createPeople(s);
 const r=await people.rename('test:Master',{name:'Vadim Vezel',handle:'@Vadim'});
 assert.deepEqual([r.id,r.name,r.handle],['master','Vadim Vezel','vadim']);
 assert.equal(await people.name('master'),'Vadim Vezel');assert.equal((await people.byHandle('vadim')).id,'master');assert.equal((await people.byHandle('master')).id,'master','the old handle still works');
 // A new sign-in name from AD does not undo the administrator's name.
 assert.equal((await people.ensure({account:'test:Master',name:'MASTER-AD',role:'Planner'})).name,'Vadim Vezel');
 await assert.rejects(people.rename('test:You',{name:'',handle:'vadim'}),e=>e.status===409,'taken by someone else');
 await assert.rejects(people.rename('test:You',{name:'',handle:'vadym'}),e=>e.status===409,'another person\'s id');
 await assert.rejects(people.rename('test:You',{name:'',handle:'all'}),e=>e.status===400,'reserved');
 await assert.rejects(people.rename('test:You',{name:'',handle:'a b'}),e=>e.status===400);
 await assert.rejects(people.rename('test:Nobody',{name:'',handle:'nobody'}),e=>e.status===404);
 // Empty name = back to the sign-in name; handle equal to the id = no alias.
 const back=await people.rename('test:Master',{name:'',handle:'master'});assert.deepEqual([back.name,back.handle],['MASTER-AD','master']);
 const log=await s.db.all("SELECT message FROM events WHERE kind='people' ORDER BY id");assert.equal(log.length,2);assert.match(log[0].message,/"handle":"vadim"/);
 // A full name is kept as typed, letter s included; repeated spaces become one.
 assert.equal((await people.rename('test:Master',{name:'  Oleksandra   Kyryliak ',handle:'master'})).name,'Oleksandra Kyryliak');
 await people.rename('test:Master',{name:'',handle:'master'});
 // A newcomer never gets a handle somebody chose.
 await people.rename('test:You',{name:'',handle:'olena'});assert.equal((await people.ensure({account:'test:Olena',name:'Olena'})).id,'olenaa');
});

test('the new @handle works in Chat Task@, Issues mentions and notifications; @all reaches everyone in a channel',async()=>{
 const s=await seedPeople(await newStore()),people=createPeople(s),chat=await createChat(s,people),d=createDialogs(s,people),feed=createNotifyFeed(s,people);
 await people.rename('test:Master',{name:'Vadim',handle:'vadim'});
 const general=(await chat.tree('you')).groups[0].children[0].id;
 let master=(await feed('master',null)).cursor,vadym=(await feed('vadym',null)).cursor;
 const sent=await chat.send({user:'you',id:general,body:'Task@vadim check the stairs'});assert.equal(sent.tasks.length,1);
 assert.equal((await chat.tasks('master','all')).tasks.length,1,'the task went to the renamed person');
 await chat.send({user:'you',id:general,body:'@all meeting at 10'});
 const r=await feed('master',master);assert.deepEqual(r.items.map(i=>i.kind),['mention'],'@all');
 assert.equal((await feed('vadym',vadym)).items.length,1,'@all reaches others too');
 await d.create({user:'you',code:'26520',kind:'problem',title:'Clash',classification:'STRUCTURAL',body:'@vadim please look',package:'Stairs'});
 assert.equal((await feed('master',r.cursor)).items[0].kind,'issue','Issues mention by the new handle');
});

test('the "@" list: what is being typed, who matches, and how mentions are shown',()=>{
 assert.deepEqual(mentionAt('Hi @va',6),{start:3,prefix:'',query:'va'});
 assert.deepEqual(mentionAt('Task@o',6),{start:0,prefix:'Task',query:'o'});
 assert.equal(mentionAt('mail a@b',8),null,'an e-mail address is not a mention');
 assert.equal(mentionAt('@vadim done',11),null,'only right before the caret');
 const people=[{handle:'vadim',name:'Vadim Vezel'},{handle:'omk',name:'Oleh M. K'}];
 assert.deepEqual(suggestions(people,'',{all:true}).map(p=>p.handle),['all','vadim','omk'],'@all first in a channel');
 assert.deepEqual(suggestions(people,'ve').map(p=>p.handle),['vadim'],'by a word of the name');
 assert.deepEqual(suggestions(people,'a',{all:true,task:true}).map(p=>p.handle),[],'no @all for Task@');
 assert.deepEqual(suggestions(people,'',{all:false}).map(p=>p.handle),['vadim','omk'],'no @all in a direct message');
 const users=[{id:'ovv',handle:'vadim',name:'Vadim'}];
 assert.equal(mentionMarkup('@ovv and @vadim, @all <b>',users,esc),'<span class="dlg-mention">@Vadim</span> and <span class="dlg-mention">@Vadim</span>, <span class="dlg-mention">@all</span> &lt;b&gt;');
 assert.equal(mentionMarkup('a@vadim.com',users,esc),'a@vadim.com');
});

test('the message box shows full names; the message keeps @handles, so mentions, notifications and Task@ still work',async()=>{
 const {namesToHandles,handlesToNames}=await import('../public/mention.js');
 const P=[{id:'mariia',name:'Mariia Kyryliak'},{id:'ooy',handle:'oleh',name:'Oleh Yarosh'},{id:'olena',name:'Oleh'}];
 assert.equal(namesToHandles('@Mariia Kyryliak  @Oleh Yarosh, Task@Oleh check',P),'@mariia  @oleh, Task@olena check','the longer name wins');
 assert.equal(namesToHandles('mail a@Oleh.com and @mariia',P),'mail a@Oleh.com and @mariia','e-mail addresses and typed handles stay');
 assert.equal(handlesToNames('@mariia @oleh Task@ooy @all',P),'@Mariia Kyryliak @Oleh Yarosh Task@Oleh Yarosh @all','editing an old message shows names');
 const s=await seedPeople(await newStore()),people=createPeople(s),chat=await createChat(s,people);
 await people.rename('test:Master',{name:'Mariia Kyryliak',handle:'mariia'});
 const general=(await chat.tree('you')).groups.find(g=>!g.code).children[0].id,feed=createNotifyFeed(s,people),start=await feed('master',null);
 await chat.send({user:'you',id:general,body:'@Mariia Kyryliak please check'});
 assert.equal((await s.db.get('SELECT body FROM chat_messages ORDER BY id DESC LIMIT 1')).body,'@mariia please check');
 assert.equal((await feed('master',start.cursor)).items.filter(i=>i.kind==='mention').length,1,'Mariia gets the notification');
});

test('boxes outside Chat (project chat, new issue, element comments) get the people to tag once, without yourself',async()=>{
 const {mentionPeople}=await import('../public/mention.js');let calls=0;
 const api=async path=>{calls++;assert.equal(path,'/api/dialogs/users');return [{id:'ovv',handle:'vadim',name:'Vadim',me:true},{id:'mariia',name:'Mariia Kyryliak'}];};
 const a=mentionPeople(api),b=mentionPeople(api);await new Promise(r=>setTimeout(r,0));
 assert.deepEqual(a(),[{handle:'mariia',name:'Mariia Kyryliak'}]);assert.deepEqual(b(),a());assert.equal(calls,1,'asked once for the whole page');
});
