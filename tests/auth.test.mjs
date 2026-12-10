// Server version: Microsoft 365 sign-in against a fake Microsoft (local HTTP server), roles, sessions, audit actor,
// and the guard that refuses to open the app to the network without sign-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {requiredRole,hasRole} from '../auth.mjs';
import {onPostgres} from './fixtures.mjs';

const TENANT='tenant-test',CLIENT='client-test';
const jwt=claims=>['{"alg":"none"}',JSON.stringify(claims),''].map(s=>Buffer.from(s).toString('base64url')).join('.');

test('roles: Viewer reads and talks, Planner edits, Admin manages Zoho',()=>{
 assert.equal(requiredRole('GET','/api/state'),'Viewer');assert.equal(requiredRole('GET','/api/connection'),'Admin');
 assert.equal(requiredRole('POST','/api/comments'),'Viewer');
 assert.equal(requiredRole('POST','/api/element-files/assign'),'Viewer','anyone who sees the project may assign a modeller');
 assert.equal(requiredRole('POST','/api/element-files/hold'),'Viewer','everyone may set On hold');assert.equal(requiredRole('POST','/api/element-files/flags'),'Planner');
 assert.equal(requiredRole('POST','/api/chat/element-comment'),'Viewer','a markup or comment from the table is talking');assert.equal(requiredRole('POST','/api/chat/element-note'),'Viewer');
 assert.equal(requiredRole('POST','/api/element-files/assigned'),'Planner');assert.equal(requiredRole('POST','/api/element-files/upload'),'Planner');assert.equal(requiredRole('POST','/api/chat/message'),'Viewer');
 assert.equal(requiredRole('POST','/api/team/assignment'),'Planner');assert.equal(requiredRole('POST','/api/manual'),'Planner');assert.equal(requiredRole('POST','/api/sync'),'Planner');
 assert.equal(requiredRole('POST','/api/connection/config'),'Admin');assert.equal(requiredRole('POST','/api/oauth/start'),'Admin');assert.equal(requiredRole('POST','/api/disconnect'),'Admin');assert.equal(requiredRole('GET','/oauth/callback'),'Admin');
 assert.ok(hasRole('Admin','Planner'));assert.ok(hasRole('Planner','Viewer'));assert.ok(!hasRole('Viewer','Planner'));assert.ok(!hasRole('Nobody','Viewer'));
});

test('Microsoft sign-in: PKCE, token checks, sessions, roles, CSRF and audit actor',async()=>{
 // Fake Microsoft: the test decides which ID token the next code exchange returns.
 let next=null,lastExchange=null;
 const idp=http.createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;const form=new URLSearchParams(body);lastExchange=form;
  if(req.url===`/${TENANT}/oauth2/v2.0/token`&&form.get('client_secret')==='fake-secret'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id_token:jwt(next(form))}));}
  else{res.writeHead(400,{'Content-Type':'application/json'});res.end('{"error":"invalid_client"}');}});
 await new Promise(r=>idp.listen(0,'127.0.0.1',r));const authority=`http://127.0.0.1:${idp.address().port}`;
 const dir=mkdtempSync(join(tmpdir(),'ceg-auth-')),port=18766,origin=`http://127.0.0.1:${port}`;
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),CEG_DB:join(dir,'a.sqlite'),...(onPostgres?{CEG_DATABASE_URL:'pglite:memory'}:{}),CEG_CONFIG_FILE:join(dir,'config.local.json'),CEG_AUTH:'entra',CEG_ENTRA_TENANT_ID:TENANT,CEG_ENTRA_CLIENT_ID:CLIENT,CEG_ENTRA_CLIENT_SECRET:'fake-secret',CEG_ENTRA_AUTHORITY:authority},stdio:['ignore','pipe','pipe'],windowsHide:true});
 const get=(path,cookie)=>fetch(origin+path,{redirect:'manual',headers:cookie?{Cookie:cookie}:{}});
 const post=(path,body,cookie,csrf)=>fetch(origin+path,{method:'POST',redirect:'manual',headers:{Origin:origin,'Content-Type':'application/json','X-CEG-Token':csrf,Cookie:cookie},body:JSON.stringify(body)});
 // Full sign-in as a person with the given app roles; returns the session cookie (or the failed callback response).
 async function signIn(claims){
  const start=await get('/auth/login?return=/%3Ftab%3Dteam');assert.equal(start.status,303);
  const to=new URL(start.headers.get('location'));assert.equal(to.origin+to.pathname,`${authority}/${TENANT}/oauth2/v2.0/authorize`);
  assert.equal(to.searchParams.get('code_challenge_method'),'S256');assert.equal(to.searchParams.get('redirect_uri'),origin+'/auth/callback');
  next=form=>{assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),to.searchParams.get('code_challenge'),'PKCE verifier matches');
   return {iss:`${authority}/${TENANT}/v2.0`,tid:TENANT,aud:CLIENT,exp:Math.floor(Date.now()/1000)+3600,nonce:to.searchParams.get('nonce'),...claims};};
  const back=await get(`/auth/callback?code=c1&state=${to.searchParams.get('state')}`);
  return back.status===303?{cookie:back.headers.get('set-cookie').split(';')[0],location:back.headers.get('location')}:{failed:back};
 }
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',code=>reject(Error('Server exited '+code)));});
  assert.equal((await get('/api/state')).status,401,'API needs a session');
  const home=await get('/');assert.equal(home.status,303);assert.match(home.headers.get('location'),/^\/auth\/login/);
  assert.equal((await get('/style.css')).status,200,'sign-in page styles are open');

  const planner=await signIn({oid:'u-1',name:'Olena Planner',preferred_username:'olena@ceg.example',roles:['Planner']});
  assert.equal(planner.location,'/?tab=team','returns to the page that was asked for');
  assert.equal(lastExchange.get('redirect_uri'),origin+'/auth/callback');
  const state=await (await get('/api/state',planner.cookie)).json();
  assert.deepEqual(state.user,{name:'Olena Planner',email:'olena@ceg.example',role:'Planner',hiddenTabs:[],readOnlyTabs:[]});assert.equal(state.auth,'entra');assert.match(state.csrf,/^[0-9a-f]{64}$/);
  assert.equal((await post('/api/team/holiday',{day:'2026-12-25',name:'Christmas'},planner.cookie,'wrong')).status,403,'CSRF token is per session');
  assert.equal((await post('/api/team/holiday',{day:'2026-12-25',name:'Christmas'},planner.cookie,state.csrf)).status,200);
  const [ev]=await (await get('/api/events?kind=holiday',planner.cookie)).json();assert.equal(ev.actor,'Olena Planner <olena@ceg.example>','audit log records who changed it');
  const note=await (await post('/api/comments',{code:'26520',text:'From the server',requestId:'request-0001'},planner.cookie,state.csrf)).json();assert.equal(note.author,'Olena Planner');
  assert.equal((await post('/api/connection/config',{clientId:'x',clientSecret:'y'},planner.cookie,state.csrf)).status,403,'Zoho settings need Admin');
  // Chat: the author is the signed-in person, whatever user= the browser sends.
  const people=await (await get('/api/dialogs/users',planner.cookie)).json();assert.deepEqual(people.map(p=>[p.id,p.name,p.me]),[['olena','Olena Planner',true]]);
  const channel=(await (await get('/api/chat/tree',planner.cookie)).json()).groups[0].children[0].id;
  assert.equal((await post('/api/chat/message',{user:'vadym',id:channel,body:'Hello from the server'},planner.cookie,state.csrf)).status,200);
  const said=(await (await get(`/api/chat/messages?id=${channel}&user=vadym`,planner.cookie)).json()).messages.at(-1);assert.deepEqual([said.author,said.body],['olena','Hello from the server']);

  const viewer=await signIn({oid:'u-2',name:'Ivan Viewer',roles:['Viewer']});const vs=await (await get('/api/state',viewer.cookie)).json();
  assert.equal((await post('/api/team/holiday',{day:'2026-12-31',name:'X'},viewer.cookie,vs.csrf)).status,403,'Viewer cannot edit plans');
  assert.equal((await post('/api/comments',{code:'26520',text:'Viewer note',requestId:'request-0002'},viewer.cookie,vs.csrf)).status,200,'Viewer can write notes');

  const admin=await signIn({oid:'u-3',name:'Vadym',roles:['Viewer','Admin']});assert.equal((await (await get('/api/state',admin.cookie)).json()).user.role,'Admin','highest role wins');

  const noRole=await signIn({oid:'u-4',name:'No Role'});assert.equal(noRole.failed.status,403);assert.match(await noRole.failed.text(),/no role/);
  const otherTenant=await signIn({oid:'u-5',name:'Stranger',roles:['Admin'],tid:'other'});assert.equal(otherTenant.failed.status,401);
  const otherApp=await signIn({oid:'u-6',name:'Stranger',roles:['Admin'],aud:'other-app'});assert.equal(otherApp.failed.status,401);
  const expired=await signIn({oid:'u-7',name:'Late',roles:['Admin'],exp:Math.floor(Date.now()/1000)-3600});assert.equal(expired.failed.status,401);
  assert.equal((await get('/auth/callback?code=c1&state=made-up')).status,400,'unknown state is refused');

  const out=await get('/auth/logout',planner.cookie);assert.equal(out.status,303);assert.match(out.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await get('/api/state',planner.cookie)).status,401,'signed-out session no longer works');
  assert.equal((await get('/api/state',admin.cookie)).status,200,'other sessions are unaffected');
 }finally{child.kill();await new Promise(r=>child.once('exit',r));idp.close();rmSync(dir,{recursive:true,force:true});}
});

test('the app refuses to listen on the network without sign-in',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-guard-'));
 try{
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:'18767',CEG_LISTEN:'0.0.0.0',CEG_AUTH:'none',CEG_ALLOW_NO_AUTH:'',CEG_DB:join(dir,'g.sqlite'),CEG_CONFIG_FILE:join(dir,'config.local.json')},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let err='';child.stderr.on('data',d=>err+=d);const code=await new Promise(r=>child.once('exit',r));
  assert.equal(code,2);assert.match(err,/without sign-in/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
