// Moving old conversations from Zoho Cliq into Chat: Cliq is only read (GET), people are matched before anything is
// written, imported messages keep their author and date, notify nobody and are never added twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {newStore,seedPeople} from './fixtures.mjs';
import {createChat} from '../chat.mjs';
import {createNotifyFeed} from '../notify.mjs';
import {createPeople} from '../people.mjs';
import {cliqText,guessPerson,CliqReader,messageOf,readBundle,importRows,loadBundle,saveUploaded,listBundles} from '../cliq.mjs';
import {cliqScopes} from '../zoho.mjs';

const PNG=Buffer.from('89504e470d0a1a0a0000000d49484452','hex');

// A pretend Zoho connection that answers like Cliq and records every request.
function fakeZoho({scopes=cliqScopes,status={}}={}){
 const calls=[];
 const channel={channel_id:'T1',chat_id:'CT_1',name:'#Erection',teams:{x:'26535 Pearl Landing PG'},total_message_count:3,participant_count:2};
 const messages=[
  {id:'m2',time:2000,type:'file',sender:{id:'u2',name:'Bohdan Shust'},content:{file:{id:'f1',name:'shot.png',type:'image/png',dimensions:{size:PNG.length}},comment:'see {@u1}'},mentions:{u1:{name:'Vadym Vezel'}}},
  {id:'m1',time:1000,type:'text',sender:{id:'u1',name:'Vadym Vezel'},content:{text:'Hello \\*team\\* :thumbsup:'}},
  {id:'e1',time:1500,type:'info',sender:{id:'u1'},content:{}},
 ];
 const zoho={c:{region:'eu'},tokens:{access_token:'x',expiresAt:Date.now()+3600e3,scope:scopes.join(' ')},refresh:async()=>{},
  fetcher:async(u,opt)=>{calls.push({url:String(u),method:opt.method});const p=new URL(u).pathname.replace('/api/v2','');
   if(status[p])return new Response('',{status:status[p]});
   const json=d=>new Response(JSON.stringify(d),{status:200,headers:{'content-type':'application/json'}});
   if(p==='/channels')return json({channels:[channel]});
   if(p==='/channels/T1/members')return json({members:[{user_id:'u1',name:'Vadym Vezel',email_id:'vadym@example.test'},{user_id:'u2',name:'Bohdan Shust',email_id:''}]});
   if(p==='/chats/CT_1/messages')return json({data:messages});
   if(p==='/files/f1')return new Response(PNG,{status:200,headers:{'content-type':'image/png'}});
   return new Response('',{status:404});}};
 return {zoho,calls};
}
const reader=z=>new CliqReader(z,{wait:async()=>{},spacing:{}});

test('Cliq text: mentions become handles, escapes and emoji codes are cleaned up',()=>{
 assert.equal(cliqText('Hi {@u1} and {@u9} \\*bold\\* :thumbsup:',{mentions:{u9:{name:'Ann'}},handleOf:id=>id==='u1'?'vadym':null}),'Hi @vadym and @Ann *bold* 👍');
 assert.equal(cliqText('a  \n\n\n\nb'),'a\n\nb');
});

test('people are matched by e-mail, name or the Windows login made of the initials, and only when it is certain',()=>{
 const people=[{id:'ovv',name:'Vadym V',email:'v@x.test',account:'windows:ceg-ukr\\ovv'},{id:'obs',name:'Bohdan',email:'',account:'windows:ceg-ukr\\obs'},{id:'pol',name:'Polina Bilous',email:'',account:''}];
 assert.deepEqual(guessPerson({email:'V@X.test',name:'Someone'},people),{id:'ovv',why:'e-mail'});
 assert.deepEqual(guessPerson({email:'',name:'polina bilous'},people),{id:'pol',why:'name'});
 assert.deepEqual(guessPerson({email:'',name:'Bohdan Shust'},people),{id:'obs',why:'login OBS'});
 assert.equal(guessPerson({email:'',name:'Nobody Here'},people),null);
});

test('the reader only sends GET requests and refuses without the Cliq read scopes',async()=>{
 const {zoho,calls}=fakeZoho();const r=reader(zoho);
 assert.equal((await r.channels('26535'))[0].chatId,'CT_1');
 const ms=await r.messages('CT_1');assert.deepEqual(ms.map(m=>m.id),['m1','e1','m2'],'oldest first');
 assert.ok(calls.every(c=>c.method==='GET'));
 await assert.rejects(reader(fakeZoho({scopes:['ZohoProjects.projects.READ']}).zoho).channels('x'),e=>e.code==='CLIQ_AUTH_REQUIRED');
 await assert.rejects(reader(fakeZoho({status:{'/channels':429}}).zoho).channels('x'),e=>e.code==='CLIQ_RATE_LIMIT');
 assert.equal(messageOf({id:'e',time:1,type:'info',content:{}}),null,'events are skipped');
});

test('a read makes a bundle with people, messages and pictures; it can be downloaded and uploaded elsewhere',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cliq-'));
 try{
  const {zoho}=fakeZoho(),steps=[];
  const r=await readBundle(reader(zoho),['T1'],{dir,progress:t=>steps.push(t)});
  assert.equal(r.channels[0].messages,2);assert.equal(r.channels[0].files,1);assert.ok(steps.length);
  const b=await loadBundle(dir,r.id);assert.equal(b.channels[0].messages[1].file.data,PNG.toString('base64'));
  assert.deepEqual(b.people.map(p=>p.id).sort(),['u1','u2']);
  const up=await saveUploaded(dir,b);assert.notEqual(up.id,r.id);assert.equal((await listBundles(dir)).length,2);
  await assert.rejects(saveUploaded(dir,{hello:1}),/not a Zoho Cliq bundle/);
  await assert.rejects(loadBundle(dir,'../../etc'),/Unknown bundle/);
  await assert.rejects(readBundle(reader(zoho),['T9'],{dir}),/Choose Cliq channels/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('import keeps author and date, adds pictures, notifies nobody and never adds a message twice',async()=>{
 const s=await seedPeople(await newStore()),chat=await createChat(s),g=(await chat.tree('you')).groups.find(x=>!x.code),sub=g.children[0];
 const feed=createNotifyFeed(s,createPeople(s),chat.canOpen),start=(await feed('master',null)).cursor;
 await chat.send({user:'master',id:sub.id,body:'today'});
 const {zoho}=fakeZoho(),dir=await mkdtemp(join(tmpdir(),'cliq-'));
 try{
  const bundle=await loadBundle(dir,(await readBundle(reader(zoho),['T1'],{dir})).id),ch=bundle.channels[0];
  assert.deepEqual(importRows(ch,{u1:'vadym'},h=>h).missing,['Bohdan Shust'],'an unmatched sender stops the import');
  const {rows}=importRows(ch,{u1:'vadym',u2:'master'},h=>h);
  assert.equal(rows[0].body,'Hello *team* 👍');assert.equal(rows[1].body,'see @vadym');assert.match(rows[1].image,/^data:image\/png;base64,/);
  await assert.rejects(chat.importMessages({user:'master',id:sub.id,rows}),e=>e.status===403,'administrator only');
  const r=await chat.importMessages({user:'you',id:sub.id,rows});assert.deepEqual([r.added,r.skipped],[2,0]);
  const again=await chat.importMessages({user:'you',id:sub.id,rows});assert.deepEqual([again.added,again.skipped],[0,2]);
  const list=(await chat.messages('you',sub.id)).messages;
  assert.deepEqual(list.map(m=>m.body),['Hello *team* 👍','see @vadym','today'],'old messages sit before today by their date');
  assert.equal(list[0].author,'vadym');assert.equal(list[0].created_at,new Date(1000).toISOString());assert.ok(list[1].image);
  const items=(await feed('master',start)).items;
  assert.ok(!items.some(i=>/Hello|see @vadym/.test(i.text||i.body||JSON.stringify(i))),'imported messages notify nobody');
  const log=(await s.db.all("SELECT message FROM events WHERE kind='chat' ORDER BY id")).map(e=>e.message);
  assert.ok(log.some(m=>/you imported 2 old message\(s\)/.test(m)));
 }finally{await rm(dir,{recursive:true,force:true});}
});
