import test from 'node:test';import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';import {createDialogs,mentionsOf} from '../dialogs.mjs';
const setup=async()=>{const store=await seedPeople(await newStore());return {store,d:createDialogs(store)};};
const make=async()=>(await setup()).d;
test('mentions pick only known users',()=>{assert.deepEqual(mentionsOf('hi @master and @MASTER, @you @nobody a@b.c',id=>['you','master','vadym'].includes(id)),['master','you']);});
test('a problem notifies the assignee and mentioned user, replies notify the other side',async()=>{
 const d=await make(),t=await d.create({user:'you',code:'26520',kind:'problem',title:'Stairs clash',classification:'STRUCTURAL',body:'@master please check',assignee:'master',package:'Stairs'});
 let n=await d.notifications('master');assert.equal(n.unread,1);assert.equal(n.items[0].reason,'assigned');assert.equal((await d.notifications('you')).unread,0);
 assert.equal((await d.list({user:'master'}))[0].unread,1);
 await d.thread(t.id,'master');assert.equal((await d.notifications('master')).unread,0);assert.equal((await d.list({user:'master'}))[0].unread,0);
 await d.reply({user:'master',id:t.id,body:'Checked, sending photo'});n=await d.notifications('you');assert.equal(n.unread,1);assert.equal(n.items[0].reason,'reply');
 assert.equal((await d.list({user:'you'}))[0].unread,1);
});
test('status and assignee changes are recorded in the conversation and audit log',async()=>{
 const {store,d}=await setup(),t=await d.create({user:'you',code:'26520',kind:'input',title:'Rev B drawings',classification:'Precast',revision:'Rev B',body:''});
 const u=await d.update({user:'master',id:t.id,status:'Closed'});assert.equal(u.status,'Closed');
 assert.match((await d.thread(t.id,'you')).messages.at(-1).body,/Open → Closed/);
 assert.ok((await store.db.get("SELECT COUNT(*) n FROM events WHERE kind='dialog'")).n>=2);
 assert.equal((await d.notifications('you')).items[0].reason,'status');
});
test('validation: unknown users, empty text and bad kinds are rejected',async()=>{
 const d=await make();await assert.rejects(d.create({user:'x',code:'1',kind:'problem',title:'t'}),/Unknown user/);await assert.rejects(d.create({user:'you',code:'1',kind:'bogus',title:'t'}),/Unknown dialog type/);
 const t=await d.create({user:'you',code:'1',kind:'comment',title:'t',classification:'MEP'});await assert.rejects(d.reply({user:'you',id:t.id,body:'  '}),/Write a message/);await assert.rejects(d.update({user:'you',id:t.id,status:'Nope'}),/Unknown status/);
 assert.equal((await d.list({user:'you',q:'t'})).length,1);assert.equal((await d.list({user:'you',kind:'problem'})).length,0);
 assert.equal((await d.list({user:'you',q:'T'})).length,1,'search ignores letter case on both databases');
});
test('issues need a classification from the list, can change it, and accept images in messages',async()=>{const d=await make();
 await assert.rejects(d.create({user:'you',code:'1',kind:'problem',title:'t'}),/classification/i);await assert.rejects(d.create({user:'you',code:'1',kind:'problem',title:'t',classification:'Bug'}),/classification/i);
 const t=await d.create({user:'you',code:'1',kind:'problem',title:'Clash',classification:'MEP'});assert.equal(t.classification,'MEP');
 assert.equal((await d.update({user:'you',id:t.id,classification:'ELEVATOR'})).classification,'ELEVATOR');await assert.rejects(d.update({user:'you',id:t.id,classification:'x'}),/classification/i);
 const png='data:image/png;base64,iVBORw0KGgo=';await d.reply({user:'you',id:t.id,body:'',image:png});assert.equal((await d.thread(t.id,'you')).messages.at(-1).image,png);await assert.rejects(d.reply({user:'you',id:t.id,body:'x',image:'data:text/html;base64,AAAA'}),/image/i);
 assert.equal((await d.list({user:'you',classification:'ELEVATOR'})).length,1);assert.equal((await d.list({user:'you',classification:'MEP'})).length,0);
 assert.deepEqual(d.config().statuses,['Open','OVV to check','Sent to CEG-TX','Sent to A/E/GC','Closed']);});
test('a reply can be marked as a proposed solution and notifies the other side',async()=>{const d=await make();
 const t=await d.create({user:'you',code:'1',kind:'problem',title:'Clash',classification:'MEP',assignee:'master'});await d.reply({user:'master',id:t.id,body:'Move the duct 50 mm up',kind:'solution'});await d.reply({user:'master',id:t.id,body:'ok',kind:'weird'});
 const m=(await d.thread(t.id,'you')).messages;assert.equal(m.at(-2).kind,'solution');assert.equal(m.at(-1).kind,null);assert.ok((await d.notifications('you')).items.some(i=>i.reason==='solution'));});
