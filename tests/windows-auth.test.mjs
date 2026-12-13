// Office server: Windows domain sign-in through IIS (CEG_AUTH=windows). The account comes in the X-CEG-User header,
// trusted only from 127.0.0.1; one AD group lets people in (a fake directory here); the administrator is fixed in the
// settings; everyone else is a Planner until the administrator changes their role or closes tabs on Users & access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWindowsAuth,parseAccount} from '../windows-auth.mjs';
import {tabOf,DEFAULT_HIDDEN,DEFAULT_VIEW} from '../access.mjs';
import {requiredRole} from '../auth.mjs';
import {newStore,onPostgres} from './fixtures.mjs';

const GROUP='CEG-One-Users';
const people={
 ovv:{name:'Vadym Director',email:'ovv@ceg-ukr.local',groups:[]},
 olena:{name:'Олена Коваленко',email:'olena@ceg-ukr.local',groups:['CEG-One-Users','Company']},
 ivan:{name:'Ivan Engineer',groups:['ceg-one-users']},
 guest:{name:'No Group',groups:['Company']},
 gone:{name:'Left Company',groups:['CEG-One-Users'],disabled:true}
};
const req=(account,remoteAddress='127.0.0.1')=>({headers:account===undefined?{}:{'x-ceg-user':account},socket:{remoteAddress}});
const settings={domain:'CEG-UKR',accessGroup:GROUP,admins:['CEG-UKR\\ovv']};

test('account names from IIS: DOMAIN\\login only',()=>{
 assert.deepEqual(parseAccount('CEG-UKR\\OVV'),{domain:'CEG-UKR',login:'ovv'});
 for(const bad of ['ovv','ovv@ceg-ukr.local','CEG-UKR\\','CEG-UKR\\a\\b','CEG-UKR\\x)(cn=*','','\\ovv'])assert.equal(parseAccount(bad),null,bad);
});

test('tabs the administrator can close, and the data each one guards',()=>{
 assert.equal(tabOf('GET','/api/schedule/portfolio'),'schedule');assert.equal(tabOf('POST','/api/schedule'),'schedule');
 assert.equal(tabOf('GET','/api/schedule'),null,'the project card keeps its own chart');
 assert.equal(tabOf('POST','/api/team/assignment'),'team');assert.equal(tabOf('GET','/api/chat/channels'),'dialogs');assert.equal(tabOf('GET','/api/events'),'activity');
 assert.equal(tabOf('GET','/api/dialogs'),null,'project dialogs belong to Project overview');assert.equal(tabOf('GET','/api/state'),null);
 assert.equal(requiredRole('GET','/api/access'),'Admin');assert.equal(requiredRole('POST','/api/access'),'Admin');assert.equal(requiredRole('GET','/api/connection'),'Admin');
});

test('Windows sign-in: entry group, fixed administrator, Planner by default, roles and tabs from the app',async()=>{
 const store=await newStore();let lookups=0;
 const directory=async(login,groups)=>{lookups++;assert.deepEqual(groups,[GROUP]);const p=people[login];return p?{found:true,...p}:{found:false};};
 assert.throws(()=>createWindowsAuth({store,...settings,accessGroup:'',directory}),/CEG_ACCESS_GROUP/);
 assert.throws(()=>createWindowsAuth({store,...settings,domain:'',directory}),/CEG_WINDOWS_DOMAIN/);
 assert.throws(()=>createWindowsAuth({store,...settings,admins:[],directory}),/CEG_ADMIN_ACCOUNTS/);
 assert.throws(()=>createWindowsAuth({store,...settings,admins:['OTHER\\x'],directory}),/not a CEG-UKR/);
 const auth=createWindowsAuth({store,...settings,domain:'ceg-ukr',directory});assert.equal(auth.kind,'windows');
 const boss=await auth.session(req('CEG-UKR\\OVV'));
 assert.equal(boss.role,'Admin','the administrator needs no group');assert.deepEqual(boss.hiddenTabs,[]);
 const olena=await auth.session(req('CEG-UKR\\Olena'));
 assert.equal(olena.role,'Planner','everyone else starts as Planner');assert.deepEqual(olena.hiddenTabs,DEFAULT_HIDDEN,'with only Chat open');
 assert.equal(olena.name,'Олена Коваленко');assert.equal(olena.email,'olena@ceg-ukr.local');
 assert.equal(olena.login,'CEG-UKR\\olena');assert.equal(olena.account,'windows:ceg-ukr\\olena');assert.match(olena.csrf,/^[0-9a-f]{64}$/);
 assert.equal((await auth.session(req('ceg-ukr\\OLENA'))).csrf,olena.csrf,'same person, same token');assert.notEqual(boss.csrf,olena.csrf);
 assert.equal(lookups,2,'the directory answer is cached');
 assert.equal((await auth.session(req('CEG-UKR\\ivan'))).role,'Planner','group names compare without case');
 assert.equal(await auth.session(req(undefined)),null,'no header: not signed in');
 await assert.rejects(auth.session(req('CEG-UKR\\guest')),e=>e.status===403&&/not in the CEG One group CEG-One-Users/.test(e.message));
 await assert.rejects(auth.session(req('CEG-UKR\\gone')),e=>e.status===403&&/disabled/.test(e.message));
 await assert.rejects(auth.session(req('CEG-UKR\\nobody')),e=>e.status===403&&/not found/.test(e.message));
 await assert.rejects(auth.session(req('OTHER\\olena')),e=>e.status===403&&/Only CEG-UKR/.test(e.message));
 await assert.rejects(auth.session(req('olena')),e=>e.status===403&&/account name "olena", which CEG One cannot read/.test(e.message),'the refusal shows what IIS sent');
 await assert.rejects(auth.session(req('')),e=>e.status===403&&/empty account name.*LOGON_USER/.test(e.message),'an empty header points IT to the IIS authentication settings');
 await assert.rejects(auth.session(req('a\nb')),e=>!/\n/.test(e.message),'control characters are not echoed');
 await assert.rejects(auth.session(req('CEG-UKR\\olena','10.0.0.5')),e=>e.status===403&&/only from IIS/.test(e.message),'header from the network is ignored');
 const down=createWindowsAuth({store,...settings,directory:async()=>{throw Error('LDAP server unavailable');}});
 await assert.rejects(down.session(req('CEG-UKR\\olena')),e=>e.status===503&&/domain directory/.test(e.message));

 // The administrator's changes apply at the next request, without waiting for the directory cache.
 const list=await auth.access.list();
 assert.deepEqual(list.map(p=>[p.id,p.role,p.admin]),[['windows:ceg-ukr\\ivan','Planner',false],['windows:ceg-ukr\\ovv','Admin',true],['windows:ceg-ukr\\olena','Planner',false]]);
 await auth.access.set('windows:ceg-ukr\\olena',{role:'Viewer',hiddenTabs:['team','activity','team'],version:0});
 const after=await auth.session(req('CEG-UKR\\olena'));assert.equal(after.role,'Viewer');assert.deepEqual(after.hiddenTabs,['activity','team']);
 await assert.rejects(auth.access.set('windows:ceg-ukr\\olena',{role:'Planner',hiddenTabs:[],version:0}),e=>e.status===409,'a stale screen cannot overwrite');
 await assert.rejects(auth.access.set('windows:ceg-ukr\\olena',{role:'Admin',hiddenTabs:[],version:1}),/Viewer or Planner/,'nobody can be made Admin in the app');
 await assert.rejects(auth.access.set('windows:ceg-ukr\\ovv',{role:'Viewer',hiddenTabs:['team'],version:0}),/server settings/,'the administrator cannot be limited');
 await assert.rejects(auth.access.set('windows:ceg-ukr\\olena',{role:'Planner',hiddenTabs:['connection'],version:1}),/Unknown tab/);
 await assert.rejects(auth.access.set('windows:ceg-ukr\\someone',{role:'Planner',hiddenTabs:[],version:0}),e=>e.status===404);
 const change=JSON.parse((await store.db.get("SELECT message FROM events WHERE kind='access' ORDER BY id DESC")).message);
 assert.deepEqual(change,{person:'Олена Коваленко',account:'windows:ceg-ukr\\olena',before:{role:'Planner',hiddenTabs:DEFAULT_HIDDEN,readOnlyTabs:DEFAULT_VIEW},after:{role:'Viewer',hiddenTabs:['activity','team'],readOnlyTabs:[]}});
 const signins=(await store.db.all("SELECT message FROM events WHERE kind='signin' ORDER BY id")).map(e=>JSON.parse(e.message).account);
 assert.deepEqual(signins,['CEG-UKR\\ovv','CEG-UKR\\olena','CEG-UKR\\ivan'],'one sign-in entry per person, not per request');
});

test('Windows sign-in on the server: IIS header, Users & access, closed tabs, audit actor, no sign-out',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-win-')),port=18768,origin=`http://127.0.0.1:${port}`,file=join(dir,'directory.json');
 writeFileSync(file,JSON.stringify(people));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CEG_ENV:'test',PORT:String(port),CEG_LISTEN:'127.0.0.1',CEG_DB:join(dir,'w.sqlite'),...(onPostgres?{CEG_DATABASE_URL:'pglite:memory'}:{}),CEG_CONFIG_FILE:join(dir,'config.local.json'),CEG_AUTH:'windows',CEG_WINDOWS_DOMAIN:'CEG-UKR',CEG_ACCESS_GROUP:GROUP,CEG_ADMIN_ACCOUNTS:'CEG-UKR\\ovv',CEG_WINDOWS_DIRECTORY_FILE:file},stdio:['ignore','pipe','pipe'],windowsHide:true});
 const as=account=>account?{'X-CEG-User':account}:{};
 const get=(path,account)=>fetch(origin+path,{redirect:'manual',headers:as(account)});
 const post=(path,body,account,csrf)=>fetch(origin+path,{method:'POST',headers:{...as(account),Origin:origin,'Content-Type':'application/json','X-CEG-Token':csrf},body:JSON.stringify(body)});
 const state=async account=>(await get('/api/state',account)).json();
 try{
  for(let i=0;i<100;i++){try{await get('/style.css');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  const health=await get('/api/health');assert.equal(health.status,200,'the health check needs no sign-in');assert.deepEqual(await health.json(),{app:'ceg-project-control',environment:'test',ok:true});
  const none=await get('/');assert.equal(none.status,401);assert.match(await none.text(),/Windows sign-in did not reach CEG One/);
  assert.equal((await get('/api/state')).status,401);
  const guest=await get('/','CEG-UKR\\guest');assert.equal(guest.status,403);assert.match(await guest.text(),/not in the CEG One group/);
  assert.equal((await get('/style.css','CEG-UKR\\guest')).status,200,'the refusal page can load its style');
  assert.equal((await get('/auth/logout','CEG-UKR\\olena')).status,303,'no Microsoft sign-in pages in this mode');
  const olena=await state('CEG-UKR\\olena');
  assert.equal(olena.auth,'windows');assert.equal(olena.manageAccess,false);
  assert.deepEqual(olena.user,{name:'Олена Коваленко',email:'olena@ceg-ukr.local',role:'Planner',login:'CEG-UKR\\olena',hiddenTabs:DEFAULT_HIDDEN,readOnlyTabs:DEFAULT_VIEW});
  assert.equal((await get('/api/access','CEG-UKR\\olena')).status,403,'only the administrator sees Users & access');
  assert.equal((await get('/api/connection','CEG-UKR\\olena')).status,403,'and the Zoho connection');
  assert.equal((await get('/api/team','CEG-UKR\\olena')).status,200,'a new person can look at Team');
  assert.equal((await get('/api/schedule/portfolio','CEG-UKR\\olena')).status,403,'Calendar schedule stays closed');
  for(const [path,b] of [['/api/team/assignment',{}],['/api/manual',{code:'x'}],['/api/sheets/create',{code:'x',name:'S'}]]){
   const r=await post(path,b,'CEG-UKR\\olena',olena.csrf);assert.equal(r.status,403,path+' is a change of a view-only tab');assert.match((await r.json()).error,/view this tab but not change it/);}
  const boss=await state('CEG-UKR\\ovv');assert.equal(boss.user.role,'Admin');assert.equal(boss.manageAccess,true);
  const list=await (await get('/api/access','CEG-UKR\\ovv')).json();
  assert.deepEqual(list.tabs.map(t=>t[0]),['overview','schedule','team','timesheet','dialogs','activity','news']);
  const person=list.people.find(p=>p.id==='windows:ceg-ukr\\olena');assert.equal(person.role,'Planner');
  assert.equal((await post('/api/access',{id:person.id,role:'Viewer',hiddenTabs:['team'],version:person.version},'CEG-UKR\\olena',olena.csrf)).status,403,'a Planner cannot change access');
  const saved=await post('/api/access',{id:person.id,role:'Viewer',hiddenTabs:['team'],version:person.version},'CEG-UKR\\ovv',boss.csrf);assert.equal(saved.status,200);
  const limited=await state('CEG-UKR\\olena');assert.equal(limited.user.role,'Viewer');assert.deepEqual(limited.user.hiddenTabs,['team']);
  const closed=await get('/api/team','CEG-UKR\\olena');assert.equal(closed.status,403);assert.match((await closed.json()).error,/tab is closed/);
  const refused=await post('/api/manual',{code:'x'},'CEG-UKR\\olena',olena.csrf);assert.equal(refused.status,403);assert.match((await refused.json()).error,/Planner role/);
  assert.equal((await post('/api/chat/message',{text:'hi'},'CEG-UKR\\olena',boss.csrf)).status,403,'another person\'s token is refused');
  const events=await (await get('/api/events?kind=access','CEG-UKR\\ovv')).json(),rows=Array.isArray(events)?events:events.events;
  assert.match(String(rows[0].actor||''),/Vadym Director/,'the access change names the administrator');
  // Name and @handle in Chat, set by the administrator on Users & access.
  await get('/api/dialogs/users','CEG-UKR\\olena');
  const chatPerson=(await (await get('/api/access','CEG-UKR\\ovv')).json()).people.find(p=>p.id==='windows:ceg-ukr\\olena');
  assert.equal(chatPerson.chat.custom,false);assert.ok(chatPerson.chat.handle);
  assert.equal((await post('/api/access/person',{id:chatPerson.id,name:'Olena K',handle:'olenak'},'CEG-UKR\\olena',olena.csrf)).status,403,'only the administrator renames');
  const renamed=await post('/api/access/person',{id:chatPerson.id,name:'Olena K',handle:'olenak'},'CEG-UKR\\ovv',boss.csrf);assert.equal(renamed.status,200);
  assert.deepEqual((await renamed.json()).handle,'olenak');
  const seen=(await (await get('/api/dialogs/users','CEG-UKR\\ovv')).json()).find(u=>u.handle==='olenak');assert.equal(seen.name,'Olena K');
  assert.equal((await state('CEG-UKR\\olena')).user.name,'Olena K','the top bar shows the given name');
  const signins=await (await get('/api/events?kind=signin','CEG-UKR\\ovv')).json(),srows=Array.isArray(signins)?signins:signins.events;
  const entry=srows.map(e=>({...e,m:JSON.parse(e.message)})).find(e=>e.m.account==='CEG-UKR\\olena');
  assert.equal(entry?.m.name,'Олена Коваленко');assert.match(String(entry.actor||''),/Олена Коваленко/,'the sign-in entry names the person');
 }finally{child.kill();await new Promise(r=>child.once('exit',r));rmSync(dir,{recursive:true,force:true});}
});

test('Windows sign-in refuses to start unless Node listens on 127.0.0.1, and refuses a fake directory in production',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-wguard-'));
 const run=extra=>new Promise(resolve=>{const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:'18769',CEG_AUTH:'windows',CEG_WINDOWS_DOMAIN:'CEG-UKR',CEG_ACCESS_GROUP:GROUP,CEG_ADMIN_ACCOUNTS:'CEG-UKR\\ovv',CEG_DB:join(dir,'g.sqlite'),CEG_CONFIG_FILE:join(dir,'config.local.json'),...extra},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let err='';child.stderr.on('data',d=>err+=d);child.once('exit',code=>resolve({code,err}));});
 try{
  const net=await run({CEG_LISTEN:'0.0.0.0'});assert.notEqual(net.code,0);assert.match(net.err,/listen on 127\.0\.0\.1 only/);
  const fake=await run({CEG_LISTEN:'127.0.0.1',CEG_ENV:'production',CEG_WINDOWS_DIRECTORY_FILE:join(dir,'x.json')});assert.notEqual(fake.code,0);assert.match(fake.err,/refused in production/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
