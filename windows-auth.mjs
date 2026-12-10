// Windows domain sign-in for the office server (CEG_AUTH=windows). IIS checks the person with Windows Authentication
// (Kerberos/NTLM) and forwards the account as the X-CEG-User header ("CEG-UKR\login"), always overwriting any value the
// browser sent. The app trusts that header only because Node listens on 127.0.0.1 and the request comes from 127.0.0.1,
// i.e. from IIS on the same server. Who may enter: members of one AD group (CEG_ACCESS_GROUP), read as the app's service
// account. Administrators: only the accounts in CEG_ADMIN_ACCOUNTS. Everyone else's role and tabs: set in the app (access.mjs).
import {createHmac,randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {runAs} from './actor.mjs';
import {createAccess} from './access.mjs';

export const HEADER='x-ceg-user';
const CACHE_MINUTES=5,SIGNIN_LOG_HOURS=12;
const loopback=new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);
const fail=(status,message)=>Object.assign(Error(message),{status});
// DOMAIN\login; the login is a sAMAccountName (no \ / " [ ] : ; | = , + * ? < > @ or spaces).
const ACCOUNT=/^([A-Za-z0-9][A-Za-z0-9.-]{0,63})\\([^\\/"[\]:;|=,+*?<>@\s]{1,64})$/;
// What the "No access" page says when the header holds no DOMAIN\login, with what IIS actually sent, so IT can see at
// once whether the rewrite rule passes nothing ({LOGON_USER} empty) or another form of the name.
export function unreadable(raw){
 const value=String(Array.isArray(raw)?raw.join(', '):raw??'').replace(/[\x00-\x1f\x7f]/g,'?').trim();
 if(!value)return 'IIS sent an empty account name, so the rewrite rule did not get the signed-in person ({LOGON_USER} is empty). In IIS, check that this site has Windows Authentication on and Anonymous Authentication off (docs/SERVER_SETUP.md, step 2W).';
 return `IIS sent the account name "${value.length>80?value.slice(0,80)+'…':value}", which CEG One cannot read. Expected DOMAIN\\login, for example CEG-UKR\\login.`;
}
export function parseAccount(value){const m=ACCOUNT.exec(String(value||'').trim());return m?{domain:m[1].toUpperCase(),login:m[2].toLowerCase()}:null;}

// admins: ['CEG-UKR\\ovv', …]; accessGroup: the AD group whose members may enter (nested groups count).
// directory(login, groupNames) → {found, name, email, disabled, groups:[names the person belongs to, nested included]}.
export function createWindowsAuth({store,domain,accessGroup,admins,directory,now=Date.now}){
 if(!domain)throw Error('Windows sign-in needs CEG_WINDOWS_DOMAIN, the NetBIOS domain name (e.g. CEG-UKR).');
 if(!accessGroup)throw Error('Windows sign-in needs CEG_ACCESS_GROUP, the AD group whose members may use CEG One.');
 domain=domain.toUpperCase();
 const adminIds=new Set((admins||[]).map(a=>{const p=parseAccount(a);if(!p||p.domain!==domain)throw Error(`CEG_ADMIN_ACCOUNTS: "${a}" is not a ${domain}\\login account.`);return 'windows:'+(p.domain+'\\'+p.login).toLowerCase();}));
 if(!adminIds.size)throw Error('Windows sign-in needs CEG_ADMIN_ACCOUNTS, the account(s) of the administrator, e.g. CEG-UKR\\ovv.');
 const isAdmin=id=>adminIds.has(String(id||'').toLowerCase()),access=createAccess(store,{isAdmin});
 const {db}=store,key=randomBytes(32),cache=new Map(),signedIn=new Map();
 // Per-person CSRF token, stable while the app runs (a restart gives new ones; the page then reloads its state).
 const csrfOf=id=>createHmac('sha256',key).update(id).digest('hex');
 // Who the person is (from AD, cached 5 minutes). The role and tabs are read per request, so the administrator's changes apply at once.
 async function resolve(account){
  const t=now(),hit=cache.get(account.login);if(hit&&hit.until>t)return hit.value;
  const value=(async()=>{
   let found;try{found=await directory(account.login,[accessGroup]);}catch(e){throw fail(503,'CEG One cannot reach the domain directory right now. Try again in a minute; if it persists, tell IT. ('+String(e.message).slice(0,200)+')');}
   if(!found?.found||found.disabled)throw fail(403,`The account ${account.domain}\\${account.login} was not found in the domain or is disabled.`);
   const id=`${account.domain}\\${account.login}`.toLowerCase(),admin=isAdmin('windows:'+id);
   if(!admin&&!(found.groups||[]).some(g=>String(g).toLowerCase()===accessGroup.toLowerCase()))throw fail(403,`Your account ${account.domain}\\${account.login} is not in the CEG One group ${accessGroup}. Ask IT to add you.`);
   const name=String(found.name||account.login).trim().slice(0,120)||account.login,email=found.email?String(found.email).slice(0,200):null,stamp=new Date(now()).toISOString();
   await db.run('INSERT INTO auth_users(id,name,email,role,first_seen,last_seen) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,last_seen=excluded.last_seen','windows:'+id,name,email,admin?'Admin':'User',stamp,stamp);
   return {id,account:'windows:'+id,login:`${account.domain}\\${account.login}`,name,email,admin,csrf:csrfOf(id)};
  })();
  cache.set(account.login,{until:t+CACHE_MINUTES*60000,value});
  // A failure is remembered only briefly, so a fix by IT (group added, directory back) shows up quickly.
  value.catch(()=>{const c=cache.get(account.login);if(c?.value===value)c.until=Math.min(c.until,now()+30000);});
  if(cache.size>2000)for(const [k,v] of cache)if(v.until<t)cache.delete(k);
  return value;
 }
 return {
  kind:'windows',access,isAdmin,
  // The signed-in person, or null when the request did not come through IIS with a checked account.
  // Throws 403 for an account outside the CEG One group, 503 when the directory cannot be read.
  async session(req){
   const raw=req.headers[HEADER];if(raw===undefined)return null;
   if(!loopback.has(req.socket?.remoteAddress))throw fail(403,'The sign-in header is accepted only from IIS on this server.');
   const account=parseAccount(raw);
   if(!account)throw fail(403,unreadable(raw));
   if(account.domain!==domain)throw fail(403,`Only ${domain} accounts can use CEG One.`);
   const who=await resolve(account),{role,hiddenTabs,readOnlyTabs}=who.admin?{role:'Admin',hiddenTabs:[],readOnlyTabs:[]}:await access.of(who.account);
   const user={...who,role,hiddenTabs,readOnlyTabs};
   // One "signin" entry per person per 12 hours in the Activity log, not one per request.
   const last=signedIn.get(user.id)||0;if(now()-last>SIGNIN_LOG_HOURS*3600000){signedIn.set(user.id,now());await runAs(user,()=>store.log('live',null,'signin',JSON.stringify({name:user.name,email:user.email,role:user.role,account:user.login})));}
   return user;
  }
 };
}

// Active Directory lookup as the app's own Windows account (integrated authentication, no password), through ADSI in
// Windows PowerShell. The login and group names travel in environment variables, never inside the script text, and are
// escaped for LDAP filters. Group membership includes nested groups (LDAP_MATCHING_RULE_IN_CHAIN).
const ADSI=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
function Esc([string]$s){ $s.Replace('\','\5c').Replace('*','\2a').Replace('(','\28').Replace(')','\29').Replace([string][char]0,'\00') }
$root=New-Object System.DirectoryServices.DirectoryEntry
function Find([string]$filter,[string[]]$props){ $s=New-Object System.DirectoryServices.DirectorySearcher($root); $s.Filter=$filter; foreach($p in $props){[void]$s.PropertiesToLoad.Add($p)}; $s.FindOne() }
$u=Find "(&(objectCategory=person)(objectClass=user)(sAMAccountName=$(Esc $env:CEG_AD_LOGIN)))" @('distinguishedName','displayName','mail','userAccountControl')
if(-not $u){ '{"found":false}'; exit 0 }
$dn=[string]$u.Properties['distinguishedname'][0]
$groups=New-Object System.Collections.ArrayList
foreach($g in ($env:CEG_AD_GROUPS -split "\n")){
 if(-not $g){continue}
 $gr=Find "(&(objectClass=group)(sAMAccountName=$(Esc $g)))" @('distinguishedName')
 if(-not $gr){continue}
 $gdn=[string]$gr.Properties['distinguishedname'][0]
 if(Find "(&(distinguishedName=$(Esc $dn))(memberOf:1.2.840.113556.1.4.1941:=$(Esc $gdn)))" @('cn')){ [void]$groups.Add($g) }
}
$uac=0; if($u.Properties['useraccountcontrol'].Count){ $uac=[int]$u.Properties['useraccountcontrol'][0] }
$o=@{found=$true;name=[string]$u.Properties['displayname'][0];email=[string]$u.Properties['mail'][0];disabled=[bool]($uac -band 2);groups=[object[]]$groups.ToArray()}
ConvertTo-Json -InputObject $o -Compress
`;
export function adsiDirectory({timeoutMs=20000}={}){
 return (login,groupNames)=>new Promise((resolve,reject)=>{
  execFile('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',ADSI],{env:{...process.env,CEG_AD_LOGIN:login,CEG_AD_GROUPS:groupNames.join('\n')},timeout:timeoutMs,windowsHide:true,encoding:'utf8',maxBuffer:1<<20},(error,stdout,stderr)=>{
   if(error)return reject(Error((stderr||error.message).trim().split('\n')[0]));
   try{const r=JSON.parse(stdout.trim());resolve({...r,groups:Array.isArray(r.groups)?r.groups:r.groups?[r.groups]:[]});}catch{reject(Error('Unreadable directory answer'));}
  });
 });
}
// Outside production a JSON file can stand in for Active Directory ({"login":{"name","email","groups":[…]}}), so the
// server can be tested without a domain. Production always asks the real directory.
export function fileDirectory(path){
 return async login=>{const all=JSON.parse(readFileSync(path,'utf8')),p=all[login];return p?{found:true,disabled:!!p.disabled,name:p.name,email:p.email||null,groups:p.groups||[]}:{found:false};};
}
