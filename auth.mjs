// Microsoft 365 (Entra ID) sign-in for the server version: OpenID Connect authorization code flow with PKCE,
// server-side sessions in SQLite, and roles from the app roles assigned in Entra ID.
// Turned on with CEG_AUTH=entra (CEG_AUTH=windows: Windows domain sign-in through IIS, windows-auth.mjs); without it the app keeps working as the single-PC version (no sign-in).
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {join} from 'node:path';
import {protectedStore} from './secrets.mjs';
import {createWindowsAuth,adsiDirectory,fileDirectory} from './windows-auth.mjs';

export const roles=['Viewer','Planner','Admin'];
export const hasRole=(role,needed)=>roles.indexOf(role)>=roles.indexOf(needed)&&roles.includes(role);
// Viewer reads everything and may talk (chat, dialogs, project notes); Planner edits plans and statuses;
// Admin also sets the day a person started with CEG (/api/team/start), manages the Zoho connection and moves drawing PDFs on the projects share (/api/element-files/move…).
const adminPaths=/^\/(api\/(connection(\/|$)|oauth\/|cliq\/|disconnect$|access(\/person)?$|team\/start$|element-files\/(moves?(-|$)|project-folders$|audit-record$))|oauth\/callback$)/;
// /api/prefs and /api/profile: a person's own settings and profile photo, which every role may keep.
// /api/element-files/assign: choosing who draws a control number is a message to that person, so anyone who can see
// the project may do it, also with Project overview view only (decided 10 Dec 2026).
// /api/element-files/hold: On hold on control numbers, which every role may set or release (decided 10 Dec 2026).
// /api/element-files/plan-note(-remove): comments kept on a floor plan; they are chat comments, so every role may write them.
// /api/element-files/audit-tick: the employee's tick on an audit remark, for every role (16 Dec 2026); recording an audit
// (/audit-record) is Admin.
// /api/element-files/plates-upload: open to every role here; server.mjs lets through only who may edit projects and the
// project's BIM Support.
// /api/timesheet: everyone keeps their own hours (trial, 12 Dec 2026).
// /api/revit/…: tasks for the person's own Revit; each person reads and closes only their own (revit-tasks.mjs).
const talkPaths=/^\/api\/((chat|dialogs|comments|prefs|profile|timesheet)(\/|$)|revit\/|element-files\/(assign|hold|plan-note|plan-note-remove|audit-tick|plates-upload)$)/;
export function requiredRole(method,path){
 if(adminPaths.test(path))return 'Admin';
 if(method==='GET'||method==='HEAD'||talkPaths.test(path))return 'Viewer';
 return 'Planner';
}

const SESSION_HOURS=12,PENDING_MINUTES=10,COOKIE='ceg_session';
const b64url=buf=>Buffer.from(buf).toString('base64url');
const hash=text=>createHash('sha256').update(text).digest('hex');
const same=(a,b)=>{const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&timingSafeEqual(x,y);};
const fail=(status,message)=>Object.assign(Error(message),{status});
const safeReturn=p=>typeof p==='string'&&p.startsWith('/')&&!p.startsWith('//')&&!p.includes('\\')?p:'/';
const cookies=req=>Object.fromEntries(String(req.headers.cookie||'').split(';').map(c=>c.trim().split('=')).filter(p=>p.length===2));

export function createAuth({store,tenantId,clientId,clientSecret,publicUrl,authority='https://login.microsoftonline.com',defaultRole=null,fetchImpl=fetch,now=Date.now}){
 if(!tenantId||!clientId||!clientSecret)throw Error('Microsoft sign-in needs CEG_ENTRA_TENANT_ID, CEG_ENTRA_CLIENT_ID and the client secret.');
 if(defaultRole&&!roles.includes(defaultRole))throw Error('CEG_DEFAULT_ROLE must be Viewer, Planner or Admin.');
 const {db}=store,base=authority.replace(/\/+$/,'')+'/'+tenantId,issuer=base+'/v2.0',redirectUri=publicUrl+'/auth/callback',secure=publicUrl.startsWith('https:');
 const pending=new Map();
 const cookie=(value,maxAge)=>`${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure?'; Secure':''}`;
 return {
  kind:'entra',
  cookieName:COOKIE,
  // Step 1: send the browser to Microsoft with a one-time state, nonce and PKCE challenge.
  loginUrl(returnTo){
   const t=now();for(const [k,v] of pending)if(v.expires<t)pending.delete(k);if(pending.size>500)pending.clear();
   const state=b64url(randomBytes(24)),nonce=b64url(randomBytes(24)),verifier=b64url(randomBytes(48));
   pending.set(state,{nonce,verifier,returnTo:safeReturn(returnTo),expires:t+PENDING_MINUTES*60000});
   const url=new URL(base+'/oauth2/v2.0/authorize');
   url.search=new URLSearchParams({client_id:clientId,response_type:'code',redirect_uri:redirectUri,response_mode:'query',scope:'openid profile email',state,nonce,code_challenge:b64url(createHash('sha256').update(verifier).digest()),code_challenge_method:'S256',prompt:'select_account'});
   return url.toString();
  },
  // Step 2: Microsoft returns with a code; exchange it directly with Microsoft and check the ID token.
  async callback({state,code,error}){
   const p=pending.get(String(state||''));pending.delete(String(state||''));
   if(error)throw fail(401,'Microsoft sign-in was cancelled or refused: '+String(error).slice(0,100));
   if(!p||p.expires<now())throw fail(400,'This sign-in link has expired. Sign in again.');
   if(!code)throw fail(400,'Microsoft did not return a sign-in code.');
   const r=await fetchImpl(base+'/oauth2/v2.0/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',code,redirect_uri:redirectUri,code_verifier:p.verifier,scope:'openid profile email'})});
   const token=await r.json().catch(()=>({}));if(!r.ok||!token.id_token)throw fail(401,'Microsoft did not confirm the sign-in'+(token.error?` (${token.error})`:'')+'.');
   // The ID token came straight from Microsoft's token endpoint over TLS, so its signature check may be skipped
   // (OpenID Connect Core 3.1.3.7, rule 6); every claim that ties it to this tenant, app and sign-in is checked.
   let c;try{c=JSON.parse(Buffer.from(token.id_token.split('.')[1],'base64url').toString('utf8'));}catch{throw fail(401,'Unreadable sign-in token.');}
   if(c.iss!==issuer||c.tid!==tenantId||c.aud!==clientId)throw fail(401,'The sign-in token is not for this company or application.');
   if(!same(c.nonce,p.nonce))throw fail(401,'The sign-in token does not match this sign-in.');
   if(!(c.exp*1000>now()-120000))throw fail(401,'The sign-in token has expired. Sign in again.');
   if(!c.oid)throw fail(401,'The sign-in token has no user id.');
   const granted=(Array.isArray(c.roles)?c.roles:[]).filter(r=>roles.includes(r)).sort((a,b)=>roles.indexOf(b)-roles.indexOf(a))[0]||defaultRole;
   if(!granted)throw fail(403,'Your Microsoft account has no role in CEG One yet. Ask the administrator to assign Viewer, Planner or Admin.');
   const stamp=new Date(now()).toISOString(),name=String(c.name||c.preferred_username||'User').slice(0,120),email=c.preferred_username||c.email||null;
   await db.run('INSERT INTO auth_users(id,name,email,role,first_seen,last_seen) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,role=excluded.role,last_seen=excluded.last_seen',c.oid,name,email,granted,stamp,stamp);
   await db.run('DELETE FROM auth_sessions WHERE expires_at<?',stamp);
   const session=b64url(randomBytes(32));
   await db.run('INSERT INTO auth_sessions(token_hash,user_id,csrf,created_at,expires_at) VALUES(?,?,?,?,?)',hash(session),c.oid,randomBytes(32).toString('hex'),stamp,new Date(now()+SESSION_HOURS*3600000).toISOString());
   await store.log('live',null,'signin',JSON.stringify({name,email,role:granted}));
   return {cookie:cookie(session,SESSION_HOURS*3600),returnTo:p.returnTo};
  },
  // The signed-in person of a request, or null. The role is the one granted at sign-in (re-read at the next sign-in).
  async session(req){
   const token=cookies(req)[COOKIE];if(!token)return null;
   const row=await db.get('SELECT s.csrf,s.expires_at,u.id,u.name,u.email,u.role FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id WHERE s.token_hash=?',hash(token));
   if(!row||row.expires_at<new Date(now()).toISOString())return null;
   return {id:row.id,name:row.name,email:row.email,role:row.role,csrf:row.csrf};
  },
  async logout(req){const token=cookies(req)[COOKIE];if(token)await db.run('DELETE FROM auth_sessions WHERE token_hash=?',hash(token));return cookie('',0);}
 };
}

// Reads the settings from environment variables (see docs/SERVER_SETUP.md). Returns null when sign-in is off.
// listen is the address Node listens on: Windows sign-in trusts IIS's header, so it requires 127.0.0.1.
export function authFromEnv({store,publicUrl,dataDir,listen='127.0.0.1',envName='production',env=process.env}){
 const mode=env.CEG_AUTH||'none';if(mode==='none')return null;
 if(!['entra','windows'].includes(mode))throw Error('CEG_AUTH must be "none", "entra" or "windows".');
 if(!/^https:\/\//.test(publicUrl)&&!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(publicUrl))throw Error('Sign-in needs an https:// CEG_PUBLIC_URL.');
 if(mode==='windows'){
  if(!['127.0.0.1','::1'].includes(listen))throw Error('Windows sign-in trusts the account name IIS forwards, so Node must listen on 127.0.0.1 only (CEG_LISTEN=127.0.0.1) behind IIS.');
  if(env.CEG_WINDOWS_DIRECTORY_FILE&&envName==='production')throw Error('CEG_WINDOWS_DIRECTORY_FILE is for testing only and is refused in production.');
  return createWindowsAuth({store,domain:env.CEG_WINDOWS_DOMAIN,accessGroup:env.CEG_ACCESS_GROUP,admins:String(env.CEG_ADMIN_ACCOUNTS||'').split(/[,;]/).map(s=>s.trim()).filter(Boolean),directory:env.CEG_WINDOWS_DIRECTORY_FILE?fileDirectory(env.CEG_WINDOWS_DIRECTORY_FILE):adsiDirectory()});
 }
 const clientSecret=env.CEG_ENTRA_CLIENT_SECRET||protectedStore(join(dataDir,'entra-client.dpapi')).read()?.secret;
 return createAuth({store,tenantId:env.CEG_ENTRA_TENANT_ID,clientId:env.CEG_ENTRA_CLIENT_ID,clientSecret,publicUrl,authority:env.CEG_ENTRA_AUTHORITY||undefined,defaultRole:env.CEG_DEFAULT_ROLE||null});
}
