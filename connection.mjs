import {readFileSync,existsSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {config,Zoho,scopes,imageScopes,cliqScopes,grantedScopes} from './zoho.mjs';
import {protectedStore,atomicWrite} from './secrets.mjs';

export class LocalConnection {
 constructor({root,store,origin,dataDir,configFile=process.env.CEG_CONFIG_FILE||fileURLToPath(new URL('config.local.json',root)),vaultFactory=protectedStore,zohoFactory=(...args)=>new Zoho(...args),now=Date.now}){
  Object.assign(this,{root,store,origin,configFile,zohoFactory,now});this.clientVault=vaultFactory(join(dataDir,'oauth-client.dpapi'));this.tokenVault=vaultFactory(join(dataDir,'oauth.dpapi'));this.busy=false;this.checking=false;this.pending=null;this.lastError=null;this.reauthRequired=false;this.nextSyncAt=null;this.lastAttemptAt=null;
  try{this.client=this.clientVault.read()||{};this.tokens=this.tokenVault.read();}catch(error){this.client={};this.tokens=null;this.lastError=error.message;}
  this.lastSuccessfulSyncAt=null;
  // The last complete update and any Zoho cooldown come from the database; await connection.ready before use.
  this.ready=this.load().catch(error=>{this.lastError=error.message;});
 }
 async load(){
  const lastComplete=(await this.store.db.all("SELECT at,message FROM events WHERE mode='live' AND kind='sync-summary' ORDER BY id DESC LIMIT 100")).find(event=>{const match=event.message.match(/^(\d+)\/(\d+) projects updated$/);return match&&Number(match[1])>0&&match[1]===match[2];});
  this.lastSuccessfulSyncAt=lastComplete?.at||null;
  if(this.tokens?.refresh_token){const cooldown=Number(await this.store.meta('zoho-cooldown-until')||0);this.retryAt=cooldown;this.nextSyncAt=Math.max(this.now(),cooldown);}
 }
 settingsKey(){try{const s=statSync(this.configFile);return s.mtimeMs+':'+s.size;}catch{return 'none';}}
 // config.local.json is re-read only when the file changes (it was parsed on every API call before).
 baseConfig(){const key=this.settingsKey();if(!this.configCache||this.configCache.key!==key)this.configCache={key,value:config(this.root,this.configFile)};return this.configCache.value;}
 settings(){const current=this.baseConfig();return {...current,clientId:process.env.ZOHO_CLIENT_ID||this.client.clientId||current.clientId,clientSecret:process.env.ZOHO_CLIENT_SECRET||this.client.clientSecret||current.clientSecret};}
 get connected(){return !!this.tokens?.refresh_token&&!!this.tokens.verifiedAt&&!this.reauthRequired;}
 get configured(){const settings=this.settings();return !!settings.clientId&&!!settings.clientSecret;}
 get adapter(){
  const settings=this.settings(),signature=JSON.stringify(settings);
  if(!this.currentAdapter||this.adapterSignature!==signature){this.currentAdapter=this.zohoFactory(settings,this.tokens,tokens=>{this.tokenVault.write(tokens);this.tokens=tokens;});this.adapterSignature=signature;}
  return this.currentAdapter;
 }
 status(){
  const settings=this.settings(),missing=imageScopes.filter(scope=>!grantedScopes(this.tokens).includes(scope));return {configured:this.configured,connected:this.connected,busy:this.busy,checking:this.checking,status:this.busy?'syncing':this.checking?'checking':this.reauthRequired?'reconnect_required':this.lastError?'needs_attention':this.connected?'connected':this.pending?'authorizing':this.configured?'ready':'not_configured',region:settings.region,portalName:settings.portalName,portalId:settings.portalId||null,clientIdHint:settings.clientId?settings.clientId.slice(-4):null,redirectUri:this.origin+'/oauth/callback',homepage:this.origin,consoleUrl:`https://api-console.zoho.${settings.region}/`,syncProjectCodes:settings.syncProjectCodes||[],syncMinutes:Math.max(5,Number(settings.syncMinutes)||15),lastError:this.lastError,lastSuccessfulSyncAt:this.lastSuccessfulSyncAt,lastAttemptAt:this.lastAttemptAt,nextSyncAt:this.nextSyncAt?new Date(this.nextSyncAt).toISOString():null,secureStorage:'Windows DPAPI',hasRefreshToken:!!this.tokens?.refresh_token,scope:scopes,images:{authorized:this.connected&&!missing.length,missingScopes:missing,requiredScopes:imageScopes},cliq:{authorized:this.connected&&cliqScopes.every(s=>grantedScopes(this.tokens).includes(s)),requiredScopes:cliqScopes}};
 }
 saveClient(input){
  if(this.busy||this.checking)throw new Error('Wait until the current update or check finishes.');
  if(this.tokens)throw new Error('Disconnect Zoho before changing client credentials. Your project data will stay local.');
  const old=this.settings(),clientId=String(input.clientId||old.clientId||'').trim(),clientSecret=String(input.clientSecret||old.clientSecret||'').trim();
  if(!/^[A-Za-z0-9._-]{8,500}$/.test(clientId)||!/^\S{8,1000}$/.test(clientSecret))throw new Error('Enter the Client ID and Client Secret shown in your Zoho API Console.');
  const raw=existsSync(this.configFile)?JSON.parse(readFileSync(this.configFile,'utf8').replace(/^\uFEFF/,'')):{};
  this.clientVault.write({clientId,clientSecret});this.client={clientId,clientSecret};
  delete raw.clientId;delete raw.clientSecret;atomicWrite(this.configFile,JSON.stringify(raw,null,2)+'\n');
  this.currentAdapter=null;this.configCache=null;this.pending=null;this.lastError=null;return this.status();
 }
 authorize({images=false,cliq=false}={}){
  if(!this.configured)throw new Error('Save your Zoho Client ID and Client Secret first.');
  if(this.busy||this.checking)throw new Error('Wait until the current update or check finishes.');
  const requested=[...new Set([...scopes.split(','),...grantedScopes(this.tokens),...(images?imageScopes:[]),...(cliq?cliqScopes:[])])].join(',');
  this.pending={value:randomBytes(32).toString('hex'),expires:this.now()+600000,scope:requested,images:images||cliq};this.lastError=null;
  const adapter=this.adapter,url=new URL(adapter.accounts+'/oauth/v2/auth');url.search=new URLSearchParams({scope:requested,client_id:this.settings().clientId,response_type:'code',access_type:'offline',prompt:'consent',redirect_uri:this.origin+'/oauth/callback',state:this.pending.value});return {url:String(url)};
 }
 async completeAuthorization(state,code,cancelled=false){
  const expected=Buffer.from(this.pending?.value||''),received=Buffer.from(state||'');
  if(!this.pending||this.now()>this.pending.expires||received.length!==expected.length||!timingSafeEqual(received,expected))throw new Error('Authorization expired or did not start from this application. Click Connect Zoho again.');
  const pending=this.pending;this.pending=null;if(cancelled||!code){this.lastError='Zoho authorization was cancelled. You can reconnect when ready.';return {cancelled:true};}
  try{await this.adapter.token({grant_type:'authorization_code',code,redirect_uri:this.origin+'/oauth/callback'});this.tokens={...this.adapter.tokens,authorizedScopes:pending.scope};this.adapter.tokens=this.tokens;this.tokenVault.write(this.tokens);await this.test();this.nextSyncAt=pending.images?(this.nextSyncAt||this.now()+Math.max(5,Number(this.settings().syncMinutes)||15)*60000):this.now();return {connected:true,imagesAuthorized:this.status().images.authorized};}
  catch(error){this.recordError(error);throw Object.assign(error,{oauthHandled:true});}
 }
 recordError(error){this.lastError=error.message;if(error.code==='ZOHO_REAUTH_REQUIRED')this.reauthRequired=true;if(error.code==='ZOHO_RATE_LIMIT'){this.retryAt=this.now()+error.retryAfterMs;this.saving=this.store.setMeta('zoho-cooldown-until',String(this.retryAt)).catch(()=>{});}}
 async test(){
  if(this.busy||this.checking)throw new Error('An update or connection check is already running.');
  if(!this.tokens?.refresh_token)throw new Error('Click Connect Zoho and authorize this application first.');
  this.checking=true;try{const result=await this.adapter.testConnection();this.tokens={...this.tokens,verifiedAt:new Date(this.now()).toISOString(),portalId:result.portalId};this.adapter.tokens=this.tokens;this.tokenVault.write(this.tokens);this.reauthRequired=false;this.lastError=null;return result;}
  catch(error){this.recordError(error);throw error;}finally{this.checking=false;}
 }
 async sync(full=false){
  if(this.busy||this.checking)throw Object.assign(new Error('An update or connection check is already running.'),{status:409});
  if(this.retryAt>this.now())throw Object.assign(new Error('Zoho updates are temporarily paused after its request limit. They will resume automatically at the scheduled time.'),{status:409});
  if(!this.tokens?.refresh_token||this.reauthRequired)throw new Error('Connect this application’s Zoho OAuth first.');
  if(!this.tokens.verifiedAt)await this.test();
  this.busy=true;this.lastAttemptAt=new Date(this.now()).toISOString();
  try{
   const result=await this.adapter.sync(this.store,full);await this.store.log('live',null,'sync-summary',`${result.ok}/${result.total} projects updated`);
   if(result.total&&result.ok===result.total){this.lastSuccessfulSyncAt=new Date(this.now()).toISOString();this.lastError=null;}
   else this.lastError=`${result.ok} of ${result.total} projects updated. Cached data was kept for projects that failed. See Activity log.`;
   return result;
  }catch(error){this.recordError(error);await this.saving;await this.store.log('live',null,'error',error.message).catch(()=>{});throw error;}
  finally{this.busy=false;this.nextSyncAt=this.retryAt>this.now()?this.retryAt:this.now()+Math.max(5,Number(this.settings().syncMinutes)||15)*60000;}
 }
 async tick(){if(this.pending&&this.now()<=this.pending.expires)return;if(this.pending)this.pending=null;if(this.tokens?.refresh_token&&!this.reauthRequired&&!this.busy&&!this.checking&&this.nextSyncAt!=null&&this.now()>=this.nextSyncAt)await this.sync();}
 disconnect(){
  if(this.busy||this.checking)throw new Error('Wait until the current update or check finishes.');
  this.tokenVault.remove();this.tokens=null;this.currentAdapter=null;this.pending=null;this.reauthRequired=false;this.nextSyncAt=null;this.lastError=null;return {ok:true};
 }
}
