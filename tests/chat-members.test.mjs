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

test('a project chat without members is seen only by the administrator; the workspace chat stays open',async()=>{
 const {s,chat}=await make(),at=new Date().toISOString();
 const pid=await s.db.insert("INSERT INTO chat_channels(parent_id,kind,code,name,created_by,created_at) VALUES(NULL,'channel','99999','99999 Test Garage','you',?)",at);
 const sub=await s.db.insert("INSERT INTO chat_channels(parent_id,kind,code,name,created_by,created_at) VALUES(?,'channel','99999','Erection','you',?)",pid,at);
 assert.ok(!(await groupNames(chat,'master')).includes('99999 Test Garage'),'no members: closed to everyone else');
 assert.ok((await groupNames(chat,'you')).includes('99999 Test Garage'),'the administrator sees it');
 assert.ok((await groupNames(chat,'master')).includes('CEG-UKRAINE'),'the workspace chat stays open');
 await assert.rejects(chat.messages('master',sub),e=>e.status===403);
 await assert.rejects(chat.elementComment({user:'master',code:'99999',element:'T-1',category:'TEE',body:'x'}),e=>e.status===403,'no comments into a chat one cannot see');
 await chat.setMembers({user:'you',id:pid,members:['master']});
 assert.ok((await groupNames(chat,'master')).includes('99999 Test Garage'));assert.ok(!(await groupNames(chat,'vadym')).includes('99999 Test Garage'));
 assert.equal((await chat.members('master',pid)).code,'99999');
 await chat.setMembers({user:'you',id:pid,members:[]});
 assert.ok(!(await groupNames(chat,'master')).includes('99999 Test Garage'),'unticking everyone closes it again');
 assert.match((await s.db.get("SELECT message FROM events WHERE kind='chat' ORDER BY id DESC")).message,/administrator only/);
});

test('members carry up to two roles: from the list or the administrator\'s own words; everyone in the chat sees them',async()=>{
 const {s,chat}=await make(),g=(await chat.tree('you')).groups.find(x=>!x.code);
 await chat.setMembers({user:'you',id:g.id,members:[{id:'vadym',roles:['Project leader','Checker']},{id:'master',role:'  Rebar   detailer '},'you']});
 const info=await chat.members('you',g.id);
 assert.deepEqual(info.members.map(m=>[m.id,m.roles,m.role]),[['master',['Rebar detailer'],'Rebar detailer'],['vadym',['Project leader','Checker'],'Project leader · Checker'],['you',[],'']]);
 assert.deepEqual(info.roles,['Project leader','Modeller','Detailer','BIM Support','Project coordinator','Checker']);assert.equal(info.maxRoles,2);
 await assert.rejects(chat.setMembers({user:'you',id:g.id,members:[{id:'vadym',roles:['Modeller','Checker','Detailer']}]}),/Up to 2 roles/);
 const r=await chat.setMembers({user:'you',id:g.id,members:[{id:'vadym',roles:['Checker']},{id:'master',roles:['Rebar detailer']},{id:'you',roles:[]}]});
 assert.deepEqual(r.changed,['vadym']);assert.deepEqual(r.added,[]);
 assert.match((await s.db.get("SELECT message FROM events WHERE kind='chat' ORDER BY id DESC")).message,/role changed: vadym \(Checker\)/);
 assert.equal((await chat.members('vadym',g.id)).members.find(m=>m.id==='vadym').role,'Checker','members see the roles');
 const team=(await chat.tree('vadym')).groups.find(x=>x.id===g.id).team;
 assert.deepEqual(team.map(m=>[m.id,m.roles]),[['master',['Rebar detailer']],['vadym',['Checker']],['you',[]]],'the chat list carries names and roles for the line under the chat name');
 await chat.setMembers({user:'you',id:g.id,members:[{id:'vadym',roles:['x'.repeat(80)]}]});
 assert.equal((await chat.members('you',g.id)).members[0].roles[0].length,40,'own words up to 40 characters');
 await s.db.run('UPDATE chat_members SET role=? WHERE channel_id=?','Modeller',g.id);
 assert.deepEqual((await chat.members('you',g.id)).members[0].roles,['Modeller'],'a single plain role from before still reads');
});

// The Modeller list of a project shows only the people of that project's chat (everyone while it has no members).
test('project members: the people of the project chat, for the lists of people in the project',async()=>{
 const {s,chat}=await make(),g=(await chat.tree('you')).groups.find(x=>x.code);
 assert.ok(g,'the seeded project chat');
 assert.deepEqual(await chat.projectMembers(g.code),[],'no members yet');
 await chat.setMembers({user:'you',id:g.id,members:['master','vadym']});
 assert.deepEqual(await chat.projectMembers(g.code),['master','vadym']);
 assert.deepEqual(await chat.projectMembers('99999'),[],'a project without a chat');
 assert.deepEqual(await chat.projectsOf('vadym'),[g.code],'Timesheet offers the projects whose chat the person is in');assert.deepEqual(await chat.projectsOf('nobody'),[]);
 const {readFileSync}=await import('node:fs'),el=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8'),server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/route==='\/people'\)return send\(res,200,\(async\(\)=>\{const code=u\.searchParams\.get\('code'\);await knownProject/);
 assert.match(el,/people=chatMembers\?everyone\.filter\(p=>chatMembers\.has\(p\.id\)\):everyone/,'the Modeller list is narrowed to the chat');
});
