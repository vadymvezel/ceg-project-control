// Office server: Windows domain sign-in through IIS (CEG_AUTH=windows). The account comes in the X-CEG-User header,
// trusted only from 127.0.0.1; roles come from AD groups (a fake directory here); the audit log names the person.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWindowsAuth,parseAccount} from '../windows-auth.mjs';
import {newStore,onPostgres} from './fixtures.mjs';

const groups={Viewer:'CEG-One-Viewers',Planner:'CEG-One-Planners',Admin:'CEG-One-Admins'};
const people={
 olena:{name:'Олена Коваленко',email:'olena@ceg-ukr.local',groups:['CEG-One-Planners','Company']},
 ivan:{name:'Ivan Viewer',groups:['ceg-one-viewers']},
 boss:{name:'Admin Person',groups:['CEG-One-Viewers','CEG-One-Admins']},
 guest:{name:'No Group',groups:['Company']},
 gone:{name:'Left Company',groups:['CEG-One-Admins'],disabled:true}
};
const req=(account,remoteAddress='127.0.0.1')=>({headers:account===undefined?{}:{'x-ceg-user':account},socket:{remoteAddress}});

test('account names from IIS: DOMAIN\\login only',()=>{
 assert.deepEqual(parseAccount('CEG-UKR\\OVV'),{domain:'CEG-UKR',login:'ovv'});
 for(const bad of ['ovv','ovv@ceg-ukr.local','CEG-UKR\\','CEG-UKR\\a\\b','CEG-UKR\\x)(cn=*','','\\ovv'])assert.equal(parseAccount(bad),null,bad);
});

test('Windows sign-in: roles from AD groups, refusals, cache, CSRF and the sign-in log',async()=>{
 const store=await newStore();let lookups=0;
 const directory=async login=>{lookups++;const p=people[login];return p?{found:true,...p}:{found:false};};
 {
  assert.throws(()=>createWindowsAuth({store,domain:'CEG-UKR',groups:{Viewer:'V'},directory}),/CEG_ROLE_GROUP_PLANNER/);
  assert.throws(()=>createWindowsAuth({store,groups,directory}),/CEG_WINDOWS_DOMAIN/);
  const auth=createWindowsAuth({store,domain:'ceg-ukr',groups,directory});assert.equal(auth.kind,'windows');
  const olena=await auth.session(req('CEG-UKR\\Olena'));
  assert.equal(olena.role,'Planner');assert.equal(olena.name,'Олена Коваленко');assert.equal(olena.email,'olena@ceg-ukr.local');
  assert.equal(olena.login,'CEG-UKR\\olena');assert.equal(olena.account,'windows:ceg-ukr\\olena');assert.match(olena.csrf,/^[0-9a-f]{64}$/);
  assert.equal((await auth.session(req('ceg-ukr\\OLENA'))).csrf,olena.csrf,'same person, same token');
  assert.equal(lookups,1,'the directory answer is cached');
  assert.equal((await auth.session(req('CEG-UKR\\ivan'))).role,'Viewer','group names compare without case');
  assert.equal((await auth.session(req('CEG-UKR\\boss'))).role,'Admin','the highest role wins');
  assert.notEqual((await auth.session(req('CEG-UKR\\boss'))).csrf,olena.csrf);
  assert.equal(await auth.session(req(undefined)),null,'no header: not signed in');
  await assert.rejects(auth.session(req('CEG-UKR\\guest')),e=>e.status===403&&/not in any CEG One group/.test(e.message));
  await assert.rejects(auth.session(req('CEG-UKR\\gone')),e=>e.status===403&&/disabled/.test(e.message));
  await assert.rejects(auth.session(req('CEG-UKR\\nobody')),e=>e.status===403&&/not found/.test(e.message));
  await assert.rejects(auth.session(req('OTHER\\olena')),e=>e.status===403&&/Only CEG-UKR/.test(e.message));
  await assert.rejects(auth.session(req('olena')),e=>e.status===403);
  await assert.rejects(auth.session(req('CEG-UKR\\olena','10.0.0.5')),e=>e.status===403&&/only from IIS/.test(e.message),'header from the network is ignored');
  const down=createWindowsAuth({store,domain:'CEG-UKR',groups,directory:async()=>{throw Error('LDAP server unavailable');}});
  await assert.rejects(down.session(req('CEG-UKR\\olena')),e=>e.status===503&&/domain directory/.test(e.message));
  const signins=(await store.db.all("SELECT message FROM events WHERE kind='signin' ORDER BY id")).map(e=>JSON.parse(e.message).account);
  assert.deepEqual(signins,['CEG-UKR\\olena','CEG-UKR\\ivan','CEG-UKR\\boss'],'one sign-in entry per person, not per request');
  assert.equal((await store.db.get("SELECT role FROM auth_users WHERE id='windows:ceg-ukr\\olena'")).role,'Planner');
 }
});

test('Windows sign-in on the server: IIS header, roles, audit actor, no sign-out',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-win-')),port=18768,origin=`http://127.0.0.1:${port}`,file=join(dir,'directory.json');
 writeFileSync(file,JSON.stringify(people));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CEG_ENV:'test',PORT:String(port),CEG_LISTEN:'127.0.0.1',CEG_DB:join(dir,'w.sqlite'),...(onPostgres?{CEG_DATABASE_URL:'pglite:memory'}:{}),CEG_CONFIG_FILE:join(dir,'config.local.json'),CEG_AUTH:'windows',CEG_WINDOWS_DOMAIN:'CEG-UKR',CEG_ROLE_GROUP_VIEWER:groups.Viewer,CEG_ROLE_GROUP_PLANNER:groups.Planner,CEG_ROLE_GROUP_ADMIN:groups.Admin,CEG_WINDOWS_DIRECTORY_FILE:file},stdio:['ignore','pipe','pipe'],windowsHide:true});
 const as=account=>account?{'X-CEG-User':account}:{};
 const get=(path,account)=>fetch(origin+path,{redirect:'manual',headers:as(account)});
 const post=(path,body,account,csrf)=>fetch(origin+path,{method:'POST',headers:{...as(account),Origin:origin,'Content-Type':'application/json','X-CEG-Token':csrf},body:JSON.stringify(body)});
 try{
  for(let i=0;i<100;i++){try{await get('/style.css');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  const none=await get('/');assert.equal(none.status,401);assert.match(await none.text(),/Windows sign-in did not reach CEG One/);
  assert.equal((await get('/api/state')).status,401);
  const guest=await get('/','CEG-UKR\\guest');assert.equal(guest.status,403);assert.match(await guest.text(),/not in any CEG One group/);
  assert.equal((await get('/style.css','CEG-UKR\\guest')).status,200,'the refusal page can load its style');
  assert.equal((await get('/auth/logout','CEG-UKR\\olena')).status,303,'no Microsoft sign-in pages in this mode');
  const state=await (await get('/api/state','CEG-UKR\\olena')).json();
  assert.equal(state.auth,'windows');assert.deepEqual(state.user,{name:'Олена Коваленко',email:'olena@ceg-ukr.local',role:'Planner',login:'CEG-UKR\\olena'});
  const viewer=await (await get('/api/state','CEG-UKR\\ivan')).json();
  const refused=await post('/api/team/holiday',{date:'2027-01-01',name:'Test'},'CEG-UKR\\ivan',viewer.csrf);assert.equal(refused.status,403);assert.match((await refused.json()).error,/Planner role/);
  assert.equal((await post('/api/chat/message',{text:'hi'},'CEG-UKR\\olena',viewer.csrf)).status,403,'another person\'s token is refused');
  const events=await (await get('/api/events?kind=signin','CEG-UKR\\olena')).json(),list=Array.isArray(events)?events:events.events;
  const entry=list.map(e=>({...e,m:JSON.parse(e.message)})).find(e=>e.m.account==='CEG-UKR\\olena');
  assert.equal(entry?.m.name,'Олена Коваленко','the sign-in is in the Activity log with name and account');
  assert.match(String(entry.actor||''),/Олена Коваленко/,'and the actor of the entry is the person');
 }finally{child.kill();await new Promise(r=>child.once('exit',r));rmSync(dir,{recursive:true,force:true});}
});

test('Windows sign-in refuses to start unless Node listens on 127.0.0.1, and refuses a fake directory in production',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-wguard-'));
 const run=extra=>new Promise(resolve=>{const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:'18769',CEG_AUTH:'windows',CEG_WINDOWS_DOMAIN:'CEG-UKR',CEG_ROLE_GROUP_VIEWER:'V',CEG_ROLE_GROUP_PLANNER:'P',CEG_ROLE_GROUP_ADMIN:'A',CEG_DB:join(dir,'g.sqlite'),CEG_CONFIG_FILE:join(dir,'config.local.json'),...extra},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let err='';child.stderr.on('data',d=>err+=d);child.once('exit',code=>resolve({code,err}));});
 try{
  const net=await run({CEG_LISTEN:'0.0.0.0'});assert.notEqual(net.code,0);assert.match(net.err,/listen on 127\.0\.0\.1 only/);
  const fake=await run({CEG_LISTEN:'127.0.0.1',CEG_ENV:'production',CEG_WINDOWS_DIRECTORY_FILE:join(dir,'x.json')});assert.notEqual(fake.code,0);assert.match(fake.err,/refused in production/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
