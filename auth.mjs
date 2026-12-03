// Microsoft 365 (Entra ID) sign-in for the server version: OpenID Connect authorization code flow with PKCE,
// server-side sessions in SQLite, and roles from the app roles assigned in Entra ID.
// Turned on with CEG_AUTH=entra; without it the app keeps working as the single-PC version (no sign-in).
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {join} from 'node:path';
import {protectedStore} from './secrets.mjs';

export const roles=['Viewer','Planner','Admin'];
export const hasRole=(role,needed)=>roles.indexOf(role)>=roles.indexOf(needed)&&roles.includes(role);
// Viewer reads everything and may talk (chat, dialogs, project notes); Planner edits plans and statuses;
// Admin also manages the Zoho connection.
const adminPaths=/^\/(api\/(connection\/|oauth\/|disconnect$)|oauth\/callback$)/;
const talkPaths=/^\/api\/(chat|dialogs|comments)(\/|$)/;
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
 db.exec(`CREATE TABLE IF NOT EXISTS auth_users(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT,role TEXT NOT NULL,first_seen TEXT NOT NULL,last_seen TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,csrf TEXT NOT NULL,created_at TEXT NOT NULL,expires_at TEXT NOT NULL);`);
 const pending=new Map();
 const cookie=(value,maxAge)=>`${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure?'; Secure':''}`;
 return {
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
   if(!granted)throw fail(403,'Your Microsoft account has no role in CEG Project Control yet. Ask the administrator to assign Viewer, Planner or Admin.');
   const stamp=new Date(now()).toISOString(),name=String(c.name||c.preferred_username||'User').slice(0,120),email=c.preferred_username||c.email||null;
   db.prepare('INSERT INTO auth_users(id,name,email,role,first_seen,last_seen) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,role=excluded.role,last_seen=excluded.last_seen').run(c.oid,name,email,granted,stamp,stamp);
   db.prepare('DELETE FROM auth_sessions WHERE expires_at<?').run(stamp);
   const session=b64url(randomBytes(32));
   db.prepare('INSERT INTO auth_sessions(token_hash,user_id,csrf,created_at,expires_at) VALUES(?,?,?,?,?)').run(hash(session),c.oid,randomBytes(32).toString('hex'),stamp,new Date(now()+SESSION_HOURS*3600000).toISOString());
   store.log('live',null,'signin',JSON.stringify({name,email,role:granted}));
   return {cookie:cookie(session,SESSION_HOURS*3600),returnTo:p.returnTo};
  },
  // The signed-in person of a request, or null. The role is the one granted at sign-in (re-read at the next sign-in).
  session(req){
   const token=cookies(req)[COOKIE];if(!token)return null;
   const row=db.prepare('SELECT s.csrf,s.expires_at,u.id,u.name,u.email,u.role FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id WHERE s.token_hash=?').get(hash(token));
   if(!row||row.expires_at<new Date(now()).toISOString())return null;
   return {id:row.id,name:row.name,email:row.email,role:row.role,csrf:row.csrf};
  },
  logout(req){const token=cookies(req)[COOKIE];if(token)db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(hash(token));return cookie('',0);}
 };
}

// Reads the settings from environment variables (see docs/SERVER_SETUP.md). Returns null when sign-in is off.
export function authFromEnv({store,publicUrl,dataDir,env=process.env}){
 const mode=env.CEG_AUTH||'none';if(mode==='none')return null;if(mode!=='entra')throw Error('CEG_AUTH must be "none" or "entra".');
 const clientSecret=env.CEG_ENTRA_CLIENT_SECRET||protectedStore(join(dataDir,'entra-client.dpapi')).read()?.secret;
 if(!/^https:\/\//.test(publicUrl)&&!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(publicUrl))throw Error('Microsoft sign-in needs an https:// CEG_PUBLIC_URL.');
 return createAuth({store,tenantId:env.CEG_ENTRA_TENANT_ID,clientId:env.CEG_ENTRA_CLIENT_ID,clientSecret,publicUrl,authority:env.CEG_ENTRA_AUTHORITY||undefined,defaultRole:env.CEG_DEFAULT_ROLE||null});
}
