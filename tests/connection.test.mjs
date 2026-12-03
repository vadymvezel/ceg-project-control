import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {newStore} from './fixtures.mjs';
import {LocalConnection} from '../connection.mjs';
import {protectedStore} from '../secrets.mjs';
import {Zoho,imageScopes} from '../zoho.mjs';

async function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'ceg-oauth-')),store=await newStore(),configFile=join(dir,'config.local.json'),vaults=new Map();let stamp=Date.parse('2026-11-18T10:00:00Z'),syncs=0;
 writeFileSync(configFile,JSON.stringify({region:'eu',portalId:'123',syncMinutes:15,syncProjectCodes:['26520'],projects:{'26520':{zohoId:'10',milestones:{phase:'production'}}}}));
 const vaultFactory=file=>({read:()=>structuredClone(vaults.get(file)||null),write:value=>vaults.set(file,structuredClone(value)),remove:()=>vaults.delete(file)});
 const zohoFactory=(settings,tokens,save)=>({accounts:'https://accounts.zoho.eu',tokens,async token(){this.tokens={access_token:'private-access',refresh_token:'private-refresh',expiresAt:stamp+3600000};save(this.tokens);},async testConnection(){return {portalId:'123',portalName:'cegukraine',projects:[{code:'26520',id:'10'}]};},async sync(){syncs++;return {ok:1,total:1};}});
 const options={root:pathToFileURL(dir+'/'),origin:'http://127.0.0.1:8765',dataDir:dir,configFile,store,vaultFactory,zohoFactory,now:()=>stamp};
 return {dir,store,configFile,options,vaults,advance:ms=>stamp+=ms,syncs:()=>syncs,async close(){await store.db.close();rmSync(dir,{recursive:true,force:true});}};
}

test('local OAuth keeps credentials out of public status/config and validates state before exchanging any code',async()=>{
 const f=await fixture();try{const connection=new LocalConnection(f.options);assert.equal(connection.connected,false);assert.throws(()=>connection.authorize(),/Save your/);
  connection.saveClient({clientId:'1000.LOCALCLIENT',clientSecret:'private-client-secret'});const disk=JSON.parse(readFileSync(f.configFile,'utf8'));assert.equal(disk.projects['26520'].zohoId,'10');assert.equal(disk.clientSecret,undefined);assert.equal(disk.clientId,undefined);
  assert.doesNotMatch(JSON.stringify(connection.status()),/private-client-secret|private-access|private-refresh/);const url=new URL(connection.authorize().url),state=url.searchParams.get('state');assert.ok(state.length>=32);assert.equal(url.searchParams.get('access_type'),'offline');
  await assert.rejects(()=>connection.completeAuthorization('é','wrong-code'),/expired or did not start/);assert.equal(connection.tokens,null);
  await connection.completeAuthorization(state,'one-time-code');assert.equal(connection.connected,true);assert.equal(connection.status().hasRefreshToken,true);await assert.rejects(()=>connection.completeAuthorization(state,'replayed-code'),/expired/);
  assert.doesNotMatch(JSON.stringify(connection.status()),/private-client-secret|private-access|private-refresh/);
 }finally{await f.close();}
});

test('authorization cancellation, expiry, restart, scheduling and disconnect preserve local project decisions',async()=>{
 const f=await fixture();try{let connection=new LocalConnection(f.options);connection.saveClient({clientId:'1000.LOCALCLIENT',clientSecret:'private-client-secret'});
  const cancelled=new URL(connection.authorize().url).searchParams.get('state');assert.deepEqual(await connection.completeAuthorization(cancelled,null,true),{cancelled:true});assert.equal(connection.connected,false);
  const expired=new URL(connection.authorize().url).searchParams.get('state');f.advance(600001);await assert.rejects(()=>connection.completeAuthorization(expired,'expired-code'),/expired/);
  const state=new URL(connection.authorize().url).searchParams.get('state');await connection.completeAuthorization(state,'fresh-code');
  await f.store.save('live','26520',{...await f.store.manual('live','26520'),clientOverride:'Protected client',risk:'On hold'});await f.store.addComment('live','26520','Keep this note','oauth-note');const before=await f.store.manual('live','26520');
  await connection.tick();assert.equal(f.syncs(),1);await connection.tick();assert.equal(f.syncs(),1);f.advance(15*60000);await connection.tick();assert.equal(f.syncs(),2);
  connection=new LocalConnection(f.options);assert.equal(connection.connected,true);assert.throws(()=>connection.saveClient({clientSecret:'replacement'}),/Disconnect/);connection.disconnect();assert.equal(connection.connected,false);assert.equal(connection.configured,true);assert.deepEqual(await f.store.manual('live','26520'),before);assert.equal((await f.store.comments('live','26520')).length,1);
 }finally{await f.close();}
});

test('expired Zoho access tokens refresh once for concurrent calls and retain the refresh token',async()=>{
 let refreshes=0,saved;const zoho=new Zoho({region:'eu',clientId:'id',clientSecret:'secret'},{access_token:'expired',refresh_token:'keep-refresh',expiresAt:0},value=>saved=value,async url=>{
  if(String(url).includes('/token')){refreshes++;await new Promise(resolve=>setTimeout(resolve,10));return new Response(JSON.stringify({access_token:'new-access',expires_in:3600}));}
  return new Response('{}');
 });await Promise.all([zoho.api('/portals'),zoho.api('/portals')]);assert.equal(refreshes,1);assert.equal(saved.refresh_token,'keep-refresh');assert.equal(saved.access_token,'new-access');
 const initial=new Zoho({region:'eu'},null,()=>{throw Error('Must not store incomplete authorization');},async()=>new Response(JSON.stringify({access_token:'no-refresh'})));
 await assert.rejects(()=>initial.token({grant_type:'authorization_code',code:'code'}),/did not return a refresh/);
 const changedAccount=new Zoho({region:'eu'},{refresh_token:'old-refresh',verifiedAt:'previous-verification',portalId:'123'},()=>{},async()=>new Response(JSON.stringify({access_token:'new-account-access',refresh_token:'new-account-refresh'})));
 await changedAccount.token({grant_type:'authorization_code',code:'new-account-code'});assert.equal(changedAccount.tokens.verifiedAt,undefined);assert.equal(changedAccount.tokens.portalId,undefined);
});

test('connection check confirms portal identity and every configured pilot before reporting connected',async()=>{
 const zoho=new Zoho({region:'eu',portalId:'123',syncProjectCodes:['26520','26575'],projects:{'26520':{zohoId:'10'},'26575':{zohoId:'11'}}},{},()=>{});
 zoho.all=async(path,key)=>key==='portals'?[{id:'123',portal_name:'cegukraine'}]:[{id:'10',name:'26520 Casino'}];
 await assert.rejects(()=>zoho.testConnection(),/26575 is unavailable/);
 zoho.all=async(path,key)=>key==='portals'?[{id:'123',portal_name:'cegukraine'}]:[{id:'10',name:'26520 Casino'},{id:'11',name:'26575 Jefferson'}];
 assert.equal((await zoho.testConnection()).projects.length,2);zoho.c.portalId='999';await assert.rejects(()=>zoho.testConnection(),/cannot access/);
});

test('an authorized callback with a verification failure retains the grant and returns an actionable connection error',async()=>{
 const f=await fixture();try{const connection=new LocalConnection(f.options);connection.saveClient({clientId:'1000.LOCALCLIENT',clientSecret:'private-client-secret'});const state=new URL(connection.authorize().url).searchParams.get('state');connection.adapter.testConnection=async()=>{throw Error('Portal access check failed');};await assert.rejects(()=>connection.completeAuthorization(state,'valid-code'),error=>error.oauthHandled===true&&error.message==='Portal access check failed');assert.equal(connection.status().hasRefreshToken,true);assert.equal(connection.connected,false);assert.equal(connection.status().lastError,'Portal access check failed');}finally{await f.close();}
});

test('Windows credential storage encrypts credentials and reads them back without exposing plaintext',{skip:process.platform!=='win32'},()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-dpapi-')),file=join(dir,'secret.dpapi'),vault=protectedStore(file);try{vault.write({clientSecret:'private-test-only-value'});assert.doesNotMatch(readFileSync(file,'utf8'),/private-test-only-value|clientSecret/);assert.equal(vault.read().clientSecret,'private-test-only-value');vault.remove();assert.equal(vault.read(),null);}finally{rmSync(dir,{recursive:true});}
});

test('an expanded project scope replaces a cached adapter and rate-limit retries preserve manual data',async()=>{
 const f=await fixture();try{
  const connection=new LocalConnection(f.options);const first=connection.adapter;
  const raw=JSON.parse(readFileSync(f.configFile,'utf8'));raw.syncProjectCodes.push('26535');writeFileSync(f.configFile,JSON.stringify(raw));assert.notEqual(connection.adapter,first);
  connection.saveClient({clientId:'1000.LOCALCLIENT',clientSecret:'private-client-secret'});const state=new URL(connection.authorize().url).searchParams.get('state');await connection.completeAuthorization(state,'new-code');
  await f.store.save('live','26520',{...await f.store.manual('live','26520'),risk:'On hold'});connection.adapter.sync=async()=>{throw Object.assign(Error('Zoho request limit'),{code:'ZOHO_RATE_LIMIT',retryAfterMs:300000});};
  await assert.rejects(()=>connection.sync(),/request limit/);assert.equal(connection.nextSyncAt,f.options.now()+300000);assert.equal((await f.store.manual('live','26520')).risk,'On hold');
  const restarted=new LocalConnection(f.options);await restarted.ready;assert.equal(restarted.nextSyncAt,connection.nextSyncAt);
 }finally{await f.close();}
});

test('image access is opt-in, survives renewal, and never exposes token values',async()=>{
 const f=await fixture();try{
  const connection=new LocalConnection(f.options);connection.saveClient({clientId:'1000.LOCALCLIENT',clientSecret:'private-client-secret'});
  const base=new URL(connection.authorize().url);assert(!base.searchParams.get('scope').includes('documents.READ'));assert.equal(connection.status().images.authorized,false);
  const requested=new URL(connection.authorize({images:true}).url);for(const scope of imageScopes)assert(requested.searchParams.get('scope').split(',').includes(scope));
  await connection.completeAuthorization(requested.searchParams.get('state'),'fresh-image-grant');assert.equal(connection.status().images.authorized,true);
  const renewed=new URL(connection.authorize().url);assert(renewed.searchParams.get('scope').includes('documents.READ'));assert.doesNotMatch(JSON.stringify(connection.status()),/private-client-secret|private-access|private-refresh/);
 }finally{await f.close();}
});
