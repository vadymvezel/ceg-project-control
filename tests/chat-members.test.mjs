// Chat members: a chat with members (a project or the workspace, with all its channels) is seen only by them and the
// administrator; without members it is open to everyone with the Chat tab. Only the administrator sets members.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createChat} from '../chat.mjs';
import {createNotifyFeed} from '../notify.mjs';
import {createPeople} from '../people.mjs';

const make=async()=>{const s=await seedPeople(await newStore());return {s,chat:await createChat(s)};};
const groupNames=async(chat,who)=>(await chat.tree(who)).groups.map(g=>g.name);

test('members close a chat to everyone else; the administrator still sees it; empty list opens it again',async()=>{
 const {s,chat}=await make(),g=(await chat.tree('you')).groups.find(x=>!x.code),sub=g.children[0];
 assert.deepEqual(g.members,[],'no members yet: open to everyone');
 assert.ok((await groupNames(chat,'master')).includes(g.name));
 const msg=await chat.send({user:'vadym',id:sub.id,body:'Hello @all, Task@master check this'});
 await assert.rejects(chat.setMembers({user:'master',id:g.id,members:['master']}),e=>e.status===403,'only the administrator sets members');
 await assert.rejects(chat.setMembers({user:'you',id:sub.id,members:['vadym']}),/project chat or the workspace chat/,'set on the whole chat, not one channel');
 await assert.rejects(chat.setMembers({user:'you',id:g.id,members:['nobody']}),/Unknown person/);
 const r=await chat.setMembers({user:'you',id:g.id,members:['vadym','vadym']});assert.deepEqual(r.members,['vadym']);
 assert.ok(!(await groupNames(chat,'master')).includes(g.name),'a non-member does not see the chat');
 assert.ok((await groupNames(chat,'vadym')).includes(g.name),'a member does');
 assert.ok((await groupNames(chat,'you')).includes(g.name),'the administrator always does');
 assert.deepEqual((await chat.tree('vadym')).groups.find(x=>x.id===g.id).members,['vadym']);
 for(const call of [()=>chat.messages('master',sub.id),()=>chat.send({user:'master',id:sub.id,body:'hi'}),()=>chat.react({user:'master',id:msg.id,emoji:'👍'}),()=>chat.members('master',g.id),()=>chat.rename({user:'master',id:sub.id,name:'x'})])
  await assert.rejects(call(),e=>e.status===403&&/not a member/.test(e.message));
 assert.equal((await chat.search('master','Hello')).results.length,0,'search leaves the closed chat out');
 assert.equal((await chat.search('vadym','Hello')).results.length,1);
 assert.equal((await chat.tasks('master','mine')).tasks.length,0,'tasks of a closed chat are not listed');
 assert.equal(await chat.canOpen('master',sub.id),false);assert.equal(await chat.canOpen('vadym',sub.id),true);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='chat' ORDER BY id")).map(e=>e.message).find(m=>/members of chat/.test(m));
 assert.match(log,/set the members of chat .*: vadym \(added vadym\)/);
 await chat.setMembers({user:'you',id:g.id,members:[]});
 assert.ok((await groupNames(chat,'master')).includes(g.name),'no members: open to everyone again');
 assert.equal((await chat.messages('master',sub.id)).messages.length,1);
});

test('an @all mention in a closed chat does not notify a non-member',async()=>{
 const {s,chat}=await make(),g=(await chat.tree('you')).groups.find(x=>!x.code),sub=g.children[0];
 const feed=createNotifyFeed(s,createPeople(s),chat.canOpen);
 const start=(await feed('master',null)).cursor;
 await chat.setMembers({user:'you',id:g.id,members:['vadym']});
 await chat.send({user:'vadym',id:sub.id,body:'@all meeting at 10'});
 assert.equal((await feed('master',start)).items.length,0);
 assert.equal((await feed('you',start)).items.length,1,'the administrator sees every chat');
});
