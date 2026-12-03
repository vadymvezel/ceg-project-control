import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createStore} from '../store.mjs';import {seedPeople} from './fixtures.mjs';import {createDialogs,mentionsOf} from '../dialogs.mjs';
const make=()=>createDialogs(seedPeople(createStore(join(mkdtempSync(join(tmpdir(),'ceg-dlg-')),'t.sqlite'))));
test('mentions pick only known users',()=>{assert.deepEqual(mentionsOf('hi @master and @MASTER, @you @nobody a@b.c',id=>['you','master','vadym'].includes(id)),['master','you']);});
test('a problem notifies the assignee and mentioned user, replies notify the other side',()=>{
 const d=make(),t=d.create({user:'you',code:'26520',kind:'problem',title:'Stairs clash',classification:'STRUCTURAL',body:'@master please check',assignee:'master',package:'Stairs'});
 let n=d.notifications('master');assert.equal(n.unread,1);assert.equal(n.items[0].reason,'assigned');assert.equal(d.notifications('you').unread,0);
 assert.equal(d.list({user:'master'})[0].unread,1);
 d.thread(t.id,'master');assert.equal(d.notifications('master').unread,0);assert.equal(d.list({user:'master'})[0].unread,0);
 d.reply({user:'master',id:t.id,body:'Checked, sending photo'});n=d.notifications('you');assert.equal(n.unread,1);assert.equal(n.items[0].reason,'reply');
 assert.equal(d.list({user:'you'})[0].unread,1);
});
test('status and assignee changes are recorded in the conversation and audit log',()=>{
 const store=createStore(join(mkdtempSync(join(tmpdir(),'ceg-dlg-')),'t.sqlite')),d=createDialogs(seedPeople(store)),t=d.create({user:'you',code:'26520',kind:'input',title:'Rev B drawings',classification:'Precast',revision:'Rev B',body:''});
 const u=d.update({user:'master',id:t.id,status:'Closed'});assert.equal(u.status,'Closed');
 assert.match(d.thread(t.id,'you').messages.at(-1).body,/Open → Closed/);
 assert.ok(store.db.prepare("SELECT COUNT(*) n FROM events WHERE kind='dialog'").get().n>=2);
 assert.equal(d.notifications('you').items[0].reason,'status');
});
test('validation: unknown users, empty text and bad kinds are rejected',()=>{
 const d=make();assert.throws(()=>d.create({user:'x',code:'1',kind:'problem',title:'t'}),/Unknown user/);assert.throws(()=>d.create({user:'you',code:'1',kind:'bogus',title:'t'}),/Unknown dialog type/);
 const t=d.create({user:'you',code:'1',kind:'comment',title:'t',classification:'MEP'});assert.throws(()=>d.reply({user:'you',id:t.id,body:'  '}),/Write a message/);assert.throws(()=>d.update({user:'you',id:t.id,status:'Nope'}),/Unknown status/);
 assert.equal(d.list({user:'you',q:'t'}).length,1);assert.equal(d.list({user:'you',kind:'problem'}).length,0);
});
test('issues need a classification from the list, can change it, and accept images in messages',()=>{const store=createStore(join(mkdtempSync(join(tmpdir(),'ceg-dlg-')),'t.sqlite')),d=createDialogs(seedPeople(store));
 assert.throws(()=>d.create({user:'you',code:'1',kind:'problem',title:'t'}),/classification/i);assert.throws(()=>d.create({user:'you',code:'1',kind:'problem',title:'t',classification:'Bug'}),/classification/i);
 const t=d.create({user:'you',code:'1',kind:'problem',title:'Clash',classification:'MEP'});assert.equal(t.classification,'MEP');
 assert.equal(d.update({user:'you',id:t.id,classification:'ELEVATOR'}).classification,'ELEVATOR');assert.throws(()=>d.update({user:'you',id:t.id,classification:'x'}),/classification/i);
 const png='data:image/png;base64,iVBORw0KGgo=';d.reply({user:'you',id:t.id,body:'',image:png});assert.equal(d.thread(t.id,'you').messages.at(-1).image,png);assert.throws(()=>d.reply({user:'you',id:t.id,body:'x',image:'data:text/html;base64,AAAA'}),/image/i);
 assert.equal(d.list({user:'you',classification:'ELEVATOR'}).length,1);assert.equal(d.list({user:'you',classification:'MEP'}).length,0);
 assert.deepEqual(d.config().statuses,['Open','OVV to check','Sent to CEG-TX','Sent to A/E/GC','Closed']);});
test('a reply can be marked as a proposed solution and notifies the other side',()=>{const store=createStore(join(mkdtempSync(join(tmpdir(),'ceg-dlg-')),'t.sqlite')),d=createDialogs(seedPeople(store));
 const t=d.create({user:'you',code:'1',kind:'problem',title:'Clash',classification:'MEP',assignee:'master'});d.reply({user:'master',id:t.id,body:'Move the duct 50 mm up',kind:'solution'});d.reply({user:'master',id:t.id,body:'ok',kind:'weird'});
 const m=d.thread(t.id,'you').messages;assert.equal(m.at(-2).kind,'solution');assert.equal(m.at(-1).kind,null);assert.ok(d.notifications('you').items.some(i=>i.reason==='solution'));});
