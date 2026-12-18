import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join,dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { LocalConnection } from './connection.mjs';
import { createStore,pilots,stages } from './store.mjs';

import { productionMinutes,clientName,submissionKeys,ticketRemaining } from './public/project-data.js';
import { ticketRegister } from './tickets.mjs';
import { timeLogRegister } from './time-logs.mjs';
import {createScheduleStore,buildSchedule,buildPortfolio} from './schedule.mjs';
import {createBackupService} from './backup.mjs';
import {createAssignmentNotifier} from './assign-notify.mjs';
import {createPrefs} from './prefs.mjs';
import {buildManifest} from './manifest.mjs';
import {createProjectStatus} from './project-status.mjs';
import {createActivity,drawersByMark} from './activity.mjs';
import {createTeamStore,buildTeamFact,teamView,teamNameFor} from './team.mjs';
import {createDialogs} from './dialogs.mjs';
import {createChat,platesRole} from './chat.mjs';
import {createElementFiles,ticketMessages} from './element-files.mjs';
import {createSheets} from './sheets.mjs';
import {markKey,matchDrawings,folderStatus} from './drawings.mjs';
import {markHistory} from './public/mark-history.js';
import {createMarkAudit} from './mark-audit.mjs';
import {createRevitTasks} from './revit-tasks.mjs';
import {personCode} from './public/timesheet.js';
import {calendarToday} from './public/schedule-data.js';
import {officeHours,officeCode,otherCode,otherProjects} from './public/office-hours.js';
import {environment} from './environments.mjs';
import {authFromEnv,requiredRole,hasRole} from './auth.mjs';
import {tabOf,writeTabOf,viewTabs,tabs as accessTabs} from './access.mjs';
import {runAs} from './actor.mjs';
import {createPeople} from './people.mjs';
import {createNotifyFeed,createNotices} from './notify.mjs';
import {userInfo} from 'node:os';
import {databaseTarget} from './secrets.mjs';
import {createManualProjects} from './manual-projects.mjs';
import {createTimesheet,weekStart} from './timesheet.mjs';
import {CliqReader,readBundle,loadBundle,saveUploaded,listBundles,summary as cliqSummary,guessPerson,importRows} from './cliq.mjs';
const env=environment(),root=new URL('./',import.meta.url),dir=fileURLToPath(root),port=Number(process.env.PORT||env.port);
// Single PC (default): listen on 127.0.0.1 only. Server: CEG_LISTEN=0.0.0.0 and CEG_PUBLIC_URL=https://<name> (the address people open).
const listen=process.env.CEG_LISTEN||'127.0.0.1',origin=(process.env.CEG_PUBLIC_URL||`http://127.0.0.1:${port}`).replace(/\/+$/,'');
const allowedHosts=new Set([new URL(origin).host,`127.0.0.1:${port}`]);
// Database: PostgreSQL when CEG_DATABASE_URL (or the encrypted data/database-url.dpapi) is set, otherwise the SQLite file.
const dataDir=process.env.CEG_DB?dirname(process.env.CEG_DB):join(dir,env.dataDir),databaseUrl=databaseTarget({dataDir,sqliteFile:process.env.CEG_DB||join(dataDir,'ceg.sqlite')});
const store=await createStore(databaseUrl);
let cliqJob=null;
const auth=authFromEnv({store,publicUrl:origin,dataDir,listen,envName:env.name});
// Never open the app to the network without sign-in, unless explicitly accepted for a closed pilot.
if(!['127.0.0.1','::1','localhost'].includes(listen)&&!auth&&process.env.CEG_ALLOW_NO_AUTH!=='1'){console.error(`Refusing to listen on ${listen} without sign-in. Set CEG_AUTH=windows or CEG_AUTH=entra (see docs/SERVER_SETUP.md), or CEG_ALLOW_NO_AUTH=1 for a closed pilot.`);process.exit(2);}
// Outside production every page carries a coloured "DEVELOPMENT"/"TEST" ribbon so nobody mistakes a copy for the real data.
const indexHtml=()=>{const html=readFileSync(join(dir,'public','index.html'),'utf8');return env.name==='production'?html:html.replace('<body ',`<body data-env="${env.name}" `);};
const calendarStore=createScheduleStore(store),teamStore=createTeamStore(store),people=createPeople(store),dialogs=createDialogs(store,people),chat=await createChat(store,people),assignNotifier=createAssignmentNotifier({people,chat}),notices=createNotices(store),projectStatus=createProjectStatus(store,people),elementFiles=createElementFiles(store,{people,numberProjects:['26545']}),sheets=createSheets(store),notifyFeed=createNotifyFeed(store,people,chat.canOpen),prefs=createPrefs(store),manualProjects=createManualProjects(store),timesheet=createTimesheet(store,{register:(m,code)=>elementFiles.register(m,code)});
// Whose settings these are: the signed-in account, or the person at the PC in the single-PC version.
const prefsOwner=user=>user?(user.account||'entra:'+user.id):'local';
// Who writes in Chat and Dialogs: the signed-in person, or on the single-PC version the one local user (CEG_LOCAL_USER, default the Windows account name).
const localName=process.env.CEG_LOCAL_USER||userInfo().username||'Local user';
const personOf=user=>user?people.ensure({account:user.account||'entra:'+user.id,name:user.name,email:user.email,role:user.role}):people.ensure({account:'local',name:localName,role:'Admin'});
const csrf=randomBytes(32).toString('hex');
const connection=new LocalConnection({root,store,origin,dataDir});await connection.ready;
const settings=()=>connection.settings();
// Activity tab: the drawing PDFs of every project with a Production Excel are looked at every 10 minutes (read only).
const markAudit=createMarkAudit(store),revitTasks=createRevitTasks(store);
const activity=createActivity({store,elementFiles,catalog:()=>store.catalog('live'),
 whoDrew:async(code,checking=false)=>{const auto=await store.auto(code);return drawersByMark(await store.records(code,'tasks'),await store.records(code,'logs'),auto.ticketMapping||settings().projects?.[code]||{},checking);},
 checkerName:async initials=>{const p=await people.byHandle(initials).catch(()=>null);return p?.id?await people.name(p.id):initials;},
 // New drawing PDFs add Drawing / Check / Update rows to the timesheet of whoever saved or checked them.
 onEvents:(code,events,reg)=>timesheet.autoFromDrawings(code,events,reg,{
  personByHandle:async h=>(await people.byHandle(h).catch(()=>null))?.id||null,
  personByLogin:async l=>(await people.byHandle(String(l).split('\\').pop()).catch(()=>null))?.id||null})});
if(!process.env.CEG_NO_ACTIVITY_SCAN)activity.start();
// Drawn / Checked / Submitted: by the PDF folders where the project has a Production Excel (element-files.mjs), else Zoho's.
async function projects(mode){const cfg=settings(),out=[],byPdf=await elementFiles.pdfCounts();for(const [code,name] of await store.catalog(mode)){
 const m=await store.manual(mode,code),raw=await store.catalogData(code),cached=await store.auto(code);
 out.push({code,name,auto:{client:raw.client_company?.name||null,start:raw.start_date||null,team:cfg.projects[code]?.team||raw.manualProject?.team||null,...cached,...(byPdf[code]?{tickets:{...cached.tickets,...byPdf[code],source:'pdf'}}:{})},manual:m,manualProject:raw.manualProject||null,lastComment:await store.latestComment(mode,code)});
 }return out;}
const knownProject=async(mode,code)=>{const p=(await store.catalog(mode)).find(p=>p[0]===code);if(!p)throw new Error('Unknown project');return p;};
async function manualHistory(code){
 return (await store.db.all("SELECT at,message FROM events WHERE mode='live' AND code=? AND kind='manual' ORDER BY id",code)).flatMap(e=>{try{const m=JSON.parse(e.message);return m.before&&m.after?[{day:String(e.at).slice(0,10),before:m.before,after:m.after}]:[];}catch{return [];}});
}
async function calendarProject(code,daily=false){
 const entry=(await store.catalog('live')).find(p=>p[0]===code);if(!entry)throw Error('Unknown project');
 const auto=await store.auto(code),raw=await store.catalogData(code);
 return buildSchedule({project:{code,name:entry[1],manual:await store.manual('live',code),auto:{start:raw.start_date||null,team:raw.project_group?.name||null,...auto}},tasks:await store.records(code,'tasks'),logs:await store.records(code,'logs'),lists:await store.records(code,'lists'),mapping:auto.ticketMapping||settings().projects[code]||{},forecasts:await calendarStore.read(code),history:await manualHistory(code),notes:await store.comments('live',code),daily});
}
// The portfolio calendar parses every task and time log of every project; keep it until data or settings change.
let portfolioCache={key:null,value:null},officeCache=new Map();
// The Team tab reads every project's per-person days; rebuilt only when Zoho data or settings change.
let teamCache={key:null,value:null};
// A rebuild already running is shared, so ten people opening Team at once cause one rebuild.
async function cachedTeamFact(){const today=calendarToday(),key=store.rev+'|'+connection.settingsKey()+'|'+today;if(teamCache.key!==key)teamCache={key,value:(async()=>{const list=[];for(const [code,name] of await store.catalog('live'))list.push({code,name,team:settings().projects[code]?.team||null,plan:await calendarProject(code),daily:await calendarProject(code,true)});return buildTeamFact(list,today);})()};try{return await teamCache.value;}catch(e){teamCache={key:null,value:null};throw e;}}
async function cachedOfficeHours(year){if(!/^\d{4}$/.test(String(year)))throw Object.assign(new Error('Choose a year'),{status:400});const today=calendarToday(),key=store.rev+'|'+year+'|'+today,hit=officeCache.get(year);if(hit?.key===key)return hit.value;
 const value=(async()=>{const projects=[];for(const [code,name] of await store.catalog('live'))projects.push({code,name,logs:await store.records(code,'logs')});projects.push(...otherProjects(await store.records(otherCode,'logs')));const state=await store.officeState();return {...officeHours({projects,office:await store.records(officeCode,'logs'),year,today}),office:{name:state.name||null,lastSynced:state.lastSynced||null}};})();
 officeCache.clear();officeCache.set(year,{key,value});try{return await value;}catch(e){officeCache.delete(year);throw e;}}
async function cachedPortfolio(){const key=store.rev+'|'+connection.settingsKey();if(portfolioCache.key!==key)portfolioCache={key,value:(async()=>{const list=[];for(const [code] of await store.catalog('live'))list.push(await calendarProject(code));return buildPortfolio(list);})()};try{return await portfolioCache.value;}catch(e){portfolioCache={key:null,value:null};throw e;}}
// data may be a promise: every route can hand over the store's answer directly. A refused promise becomes the error answer
// here, because `return send(...)` hands the promise out of the route's try/catch.
const send=async(res,status,data,type='application/json; charset=utf-8',extra={})=>{try{data=await data;}catch(e){status=e.status||400;data={error:e.message};type='application/json; charset=utf-8';}if(res.headersSent)return;res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",...extra});res.end(type.startsWith('application/json')?JSON.stringify(data):data);};
async function body(req,max=60000){const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>max)throw Object.assign(new Error('Request too large'),{status:413});chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}
const page=(res,status,title,text,link)=>send(res,status,`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>${title}</title><link rel="stylesheet" href="/style.css"></head><body class="auth-page"><main class="auth-card"><span class="brand-one"><img src="/ceg-one-logo.webp" alt="CEG One" width="1536" height="1024"></span><h1>${title}</h1><p>${text.replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</p>${link?`<p><a class="button" href="${link[0]}">${link[1]}</a></p>`:''}</main></body></html>`,'text/html; charset=utf-8');
const redirect=(res,location,headers={})=>{res.writeHead(303,{Location:location,'Cache-Control':'no-store',...headers});res.end();};
// Sign-in pages and the files they need are open; everything else needs a session when sign-in is on.
let manifestCache=null;const manifestWithIcons=()=>manifestCache??=buildManifest(join(dir,'public'));
const openPaths=new Set(['/auth/login','/auth/callback','/auth/logout','/auth/signed-out','/style.css','/ceg-logo.svg','/ceg-mark.svg','/ceg-one-logo.webp','/ceg-one-mark.svg','/ceg-one-32.png','/ceg-one-180.png','/ceg-one-192.png','/ceg-one-512.png','/manifest.webmanifest','/api/health']);
const server=http.createServer(async(req,res)=>{
 try {
  if(!allowedHosts.has(req.headers.host))return send(res,403,{error:'Use '+origin});
  const u=new URL(req.url,origin),mode='live';
  // Windows sign-in may refuse the person outright (no CEG One group, directory unreachable): show why.
  let user=null,refused=null;if(auth){try{user=await auth.session(req);}catch(e){refused=e;}}
  if(auth?.kind==='windows'&&u.pathname.startsWith('/auth/'))return redirect(res,'/');
  if(auth?.kind==='windows'&&!user&&!openPaths.has(u.pathname)){
   const status=refused?.status||401,message=refused?refused.message:'Windows sign-in did not reach CEG One. Open '+origin+' from a computer in the office domain.';
   return req.method==='GET'&&!u.pathname.startsWith('/api/')?page(res,status,'No access to CEG One',message):send(res,status,{error:message});
  }
  if(refused&&auth.kind!=='windows')throw refused;
  if(auth&&u.pathname.startsWith('/auth/')){
   if(u.pathname==='/auth/login')return redirect(res,auth.loginUrl(u.searchParams.get('return')));
   if(u.pathname==='/auth/callback'){try{const r=await auth.callback(Object.fromEntries(u.searchParams));return redirect(res,r.returnTo,{'Set-Cookie':r.cookie});}catch(e){return page(res,e.status||400,'Sign-in failed',e.message,['/auth/login','Try again']);}}
   if(u.pathname==='/auth/logout'){const clear=await auth.logout(req);await store.log('live',null,'signin',JSON.stringify({signedOut:user?.name||null}));return redirect(res,'/auth/signed-out',{'Set-Cookie':clear});}
   if(u.pathname==='/auth/signed-out')return page(res,200,'Signed out','You have signed out of CEG One.',['/auth/login','Sign in again']);
  }
  if(auth&&!openPaths.has(u.pathname)){
   if(!user)return req.method==='GET'&&!u.pathname.startsWith('/api/')?redirect(res,'/auth/login?return='+encodeURIComponent(u.pathname+u.search)):send(res,401,{error:'Sign in again.',signIn:'/auth/login'});
   const needed=requiredRole(req.method,u.pathname);if(!hasRole(user.role,needed))return send(res,403,{error:`This needs the ${needed} role; you are ${user.role}. Ask the administrator if you need it.`});
   // A tab the administrator closed for this person is closed for its data too, not only hidden in the menu.
   const tab=tabOf(req.method,u.pathname);if(tab&&user.hiddenTabs?.includes(tab))return send(res,403,{error:'This tab is closed for you. Ask the administrator if you need it.'});
   // A view-only tab: its data can be read but not changed (talking — chat, comments, profile — stays open).
   if(needed!=='Viewer'&&user.readOnlyTabs?.includes(writeTabOf(req.method,u.pathname)))return send(res,403,{error:'You can view this tab but not change it. Ask the administrator if you need to edit.'});
  }
  if(req.method!=='GET'){
   if(req.headers.origin!==origin||req.headers['x-ceg-token']!==(user?user.csrf:csrf))return send(res,403,{error:'Invalid request origin or token. Reload the page.'});
  }
  return await runAs(user,()=>route(req,res,u,mode,user));
 }catch(e){if(!res.headersSent)send(res,e.status||400,{error:e.message});}
});
// Who may add the Plates Excel of a project: whoever edits projects, and the people with the BIM Support role in it.
const mayAddPlates=async(user,person,code)=>!user||hasRole(user.role,'Planner')&&!user.readOnlyTabs?.includes('overview')||(await chat.projectRoles(code,person)).some(r=>r.toLowerCase()===platesRole.toLowerCase());
async function route(req,res,u,mode,user){
 try {
  // For update.ps1 and monitoring: answers without sign-in and says nothing about the data.
  if(u.pathname==='/api/health'&&req.method==='GET')return send(res,200,{app:'ceg-project-control',environment:env.name,ok:true});
  if(u.pathname==='/api/state'&&req.method==='GET'){
   // The person behind the sign-in, created on first visit so the administrator can name them at once; the name
   // they were given on Users & access wins over the sign-in name.
   const person=user&&auth?.access?await personOf(user):null,self=person||(!auth?await personOf(null):null);
   return send(res,200,{app:'ceg-project-control',environment:env.name,database:store.db.dialect,auth:auth?auth.kind:'none',user:user?{name:person?.name||user.name,email:user.email,role:user.role,...(user.login?{login:user.login}:{}),hiddenTabs:user.hiddenTabs||[],readOnlyTabs:user.readOnlyTabs||[]}:null,prefs:await prefs.get(prefsOwner(user)),me:self?{id:self.id,avatar:self.avatar,...await people.myStatus(self.id)}:null,manageAccess:!!(auth?.access&&user?.role==='Admin'),projects:await projects(mode),mode,connected:connection.connected,configured:connection.configured,syncProjectCodes:settings().syncProjectCodes||[],busy:connection.busy,connection:connection.status(),csrf:user?user.csrf:csrf,now:new Date().toISOString()});
  }
  // Profile photos: anyone signed in sees them (the address carries the version, so the browser may keep it), and each
  // person sets or removes only their own.
  if(u.pathname==='/api/avatar'&&req.method==='GET'){const a=await people.avatar(u.searchParams.get('id'));if(!a)return send(res,404,{error:'No photo.'});return send(res,200,a.bytes,a.type,{'Cache-Control':'private, max-age=31536000, immutable'});}
  // Chat status: the app reports every 30 s that it is open (active = used in the last 5 minutes); each person chooses
  // their own status and short text.
  if(u.pathname==='/api/profile/presence'&&req.method==='POST'){const b=await body(req),me=await personOf(user);await people.beat(me.id,b.active!==false);return send(res,200,{ok:true});}
  if(u.pathname==='/api/profile/status'&&req.method==='POST'){const b=await body(req),me=await personOf(user);return send(res,200,await people.setStatus(me.id,b));}
  if(u.pathname==='/api/profile/email'&&req.method==='POST'){const b=await body(req),me=await personOf(user);return send(res,200,await people.setEmail(me.id,b.email));}
  // My birthday and my time off (Team → Month, the profile menu): open to everyone for their own record only.
  if(u.pathname.startsWith('/api/profile/team')){
   const me=await personOf(user),view=await teamView(await cachedTeamFact(),teamStore),name=teamNameFor(view.people.map(p=>p.name),me.name);
   if(!name)return send(res,u.pathname==='/api/profile/team'&&req.method==='GET'?200:400,u.pathname==='/api/profile/team'&&req.method==='GET'?{name:null,me:me.name,email:me.email,reason:`Your name in CEG One, “${me.name}”, is not in Team. Ask the administrator to set your full name in Users & access exactly as in Zoho.`}:{error:`Your name in CEG One, “${me.name}”, is not in Team. Ask the administrator to set your full name in Users & access exactly as in Zoho.`});
   if(u.pathname==='/api/profile/team'&&req.method==='GET')return send(res,200,{...await teamStore.mine(name),email:me.email});
   if(u.pathname==='/api/profile/team/birthday'&&req.method==='POST'){const b=await body(req);return send(res,200,teamStore.saveMyBirthday(name,b.birthday));}
   if(u.pathname==='/api/profile/team/timeoff'&&req.method==='POST'){const b=await body(req);return send(res,200,teamStore.saveMyTimeOff(name,b));}
  }
  // Tasks for the person's own Revit (revit-tasks.mjs). The button in a mark's card leaves one; the CEG plugin in Revit asks
  // GET /api/revit/next with the same Windows sign-in, which also gives it the token its POSTs need (take, done).
  if(u.pathname.startsWith('/api/revit/')){const route=u.pathname.slice(10),by=(await personOf(user)).id;
   if(req.method==='GET'&&route==='/next')return send(res,200,(async()=>({task:await revitTasks.next(by),token:user?user.csrf:csrf}))());
   if(req.method==='GET'&&route==='/task')return send(res,200,revitTasks.get({by,id:u.searchParams.get('id')}));
   if(req.method==='POST'){const b=await body(req,8000);
    // The plates come from the Audit of plate versions on the server, never from the browser.
    if(route==='/plates')return send(res,200,(async()=>{const [code,project]=await knownProject(mode,String(b.code||'')),reg=await elementFiles.register(mode,code),k=markKey(b.mark),row=(reg.rows||[]).find(r=>markKey(r.mark)===k);
     if(!k||!row)throw Object.assign(new Error('This structure is not in the element list'),{status:404});
     const p=Object.values(await elementFiles.platesUsed(code,k))[0];if(!p||p.error)throw Object.assign(new Error(p?'The PLATES VERSION file of this mark could not be read':'This mark has no PLATES VERSION file yet'),{status:409});
     return revitTasks.platesTask({by,code,project,mark:row.mark,folder:p.folder,file:p.file,plates:p.bad.map(x=>({plate:x.mark,from:x.model,to:x.list,count:x.count}))});})());
    if(route==='/take')return send(res,200,revitTasks.take({by,id:b.id}));
    if(route==='/done')return send(res,200,revitTasks.done({by,id:b.id,ok:b.ok,message:b.message}));
    if(route==='/cancel')return send(res,200,revitTasks.cancel({by,id:b.id}));}
  }
  if(u.pathname==='/api/profile/avatar'&&req.method==='POST'){const b=await body(req,400000),me=await personOf(user);return send(res,200,await people.setAvatar(me.id,b.image??null));}
  // The person's own settings (Project overview sorting and filters); anyone signed in may keep theirs.
  if(u.pathname==='/api/prefs'&&req.method==='GET')return send(res,200,await prefs.get(prefsOwner(user)));
  if(u.pathname==='/api/prefs'&&req.method==='POST'){const b=await body(req);return send(res,200,await prefs.set(prefsOwner(user),String(b.key||''),b.value));}
  // Users & access (Windows sign-in, administrator only: requiredRole makes /api/access Admin).
  if(u.pathname==='/api/access'&&auth?.access){
   // Each person with the name and @handle Chat shows (null until they have opened Chat or Issues).
   if(req.method==='GET'){const chat=new Map((await store.db.all('SELECT account,id,name,display_name,handle,own_email FROM people ORDER BY id')).map(r=>[r.account,{name:r.display_name||r.name,handle:r.handle||r.id,custom:!!r.display_name,email:r.own_email||null}]));return send(res,200,{tabs:accessTabs,viewTabs,people:(await auth.access.list()).map(p=>({...p,email:chat.get(p.id)?.email||p.email,chat:chat.get(p.id)||null}))});}
   if(req.method==='POST'){const b=await body(req);return send(res,200,auth.access.set(b.id,b));}
  }
  if(u.pathname==='/api/access/person'&&auth?.access&&req.method==='POST'){const b=await body(req);return send(res,200,people.rename(b.id,b));}
  if(u.pathname==='/api/schedule'&&req.method==='GET')return send(res,200,await calendarProject(u.searchParams.get('code'),u.searchParams.get('daily')==='1'));
  if(u.pathname==='/api/schedule/portfolio'&&req.method==='GET')return send(res,200,cachedPortfolio());
  // Office hours of one year by week: every project's Zoho hours plus the internal CEG-UKRAINE hours (others, time off).
  if(u.pathname==='/api/schedule/office-hours'&&req.method==='GET')return send(res,200,cachedOfficeHours(u.searchParams.get('year')||calendarToday().slice(0,4)));
  if(u.pathname==='/api/schedule'&&req.method==='POST'){
   const b=await body(req),project=await calendarProject(b.code);return send(res,200,calendarStore.save(b.code,b.key,b.forecast,b.version,project.rows.map(r=>r.key)));
  }
  // Project window (B+): status comments and category statuses (ours, never Zoho), and the project's plan from Team.
  if(u.pathname==='/api/activity'&&req.method==='GET')return send(res,200,await activity.list({days:u.searchParams.get('days'),code:String(u.searchParams.get('code')||'')}));
  if(u.pathname==='/api/project-status'&&req.method==='GET')return send(res,200,projectStatus.get(u.searchParams.get('code')));
  if(u.pathname==='/api/project-status/comment'&&req.method==='POST'){const b=await body(req,8000);return send(res,200,projectStatus.comment({...b,by:(await personOf(user)).id}));}
  if(u.pathname==='/api/project-status/category'&&req.method==='POST'){const b=await body(req,8000);return send(res,200,projectStatus.saveCategory({...b,by:(await personOf(user)).id}));}
  if(u.pathname==='/api/project-plan'&&req.method==='GET'){const code=String(u.searchParams.get('code')||'');return send(res,200,{assignments:(await teamStore.assignments()).filter(a=>a.code===code),holidays:await teamStore.holidays()});}
  if(u.pathname==='/api/team'&&req.method==='GET')return send(res,200,{today:calendarToday(),...await teamView(await cachedTeamFact(),teamStore)});
  // Each saved change also tells the person planned, by a direct message in Chat a minute later (assign-notify.mjs).
  if(u.pathname==='/api/team/assignment'&&req.method==='POST'){const b=await body(req),projects=(await cachedTeamFact()).projects,before=b.id!=null?await teamStore.assignment(b.id):null;
   let saved;try{saved=b.delete?await teamStore.deleteAssignment(b.id,b.version):await teamStore.saveAssignment(b,projects);}catch(e){return send(res,e.status||400,{error:e.message});}
   const after=b.delete?null:saved;let notify=null;
   if(before||after){try{notify=await assignNotifier.queue({by:(await personOf(user)).id,id:(after||before).id,before,after,projects});}catch(e){console.error('Assignment message not queued: '+e.message);}}
   return send(res,200,{...saved,notify});}
  if(u.pathname==='/api/team/timeoff'&&req.method==='POST'){const b=await body(req);return send(res,200,b.delete?teamStore.deleteTimeOff(b.id,b.version):teamStore.saveTimeOff(b));}
  if(u.pathname==='/api/team/holiday'&&req.method==='POST'){const b=await body(req);if(Array.isArray(b.add)){const saved=[];for(const h of b.add.slice(0,40))saved.push(await teamStore.saveHoliday(h));return send(res,200,saved);}return send(res,200,b.delete?teamStore.deleteHoliday(b.day):teamStore.saveHoliday(b));}
  if(u.pathname==='/api/team/start'&&req.method==='POST'){const b=await body(req);return send(res,200,await teamStore.saveStart(b.name,b.startDate));}
  if(u.pathname==='/api/team/person'&&req.method==='POST')return send(res,200,teamStore.savePerson(await body(req)));
  // Excel files of the element register (Production / Plates). Reading is for everyone; adding and changing needs Planner.
  // Sheets of a project (Excel-like tabs in the element window). Reading: everyone; writing: Planner (auth.mjs).
  if(u.pathname.startsWith('/api/sheets')){
   const route=u.pathname.slice(11)||'/',by=(await personOf(user)).id,q=u.searchParams;
   if(req.method==='GET'&&route==='/')return send(res,200,sheets.list(mode,q.get('code')));
   if(req.method==='GET'&&route==='/cells')return send(res,200,sheets.cells(mode,q.get('id'),Number(q.get('since')||0)));
   if(req.method==='GET'&&route==='/image'){const i=await sheets.image(mode,q.get('id'),q.get('r'),q.get('c'));return send(res,200,i.bytes,i.type,{'Cache-Control':'private, max-age=31536000, immutable'});}
   if(req.method==='POST'){const b=await body(req,route==='/set'?8000000:60000);
    if(route==='/create')return send(res,200,sheets.create(mode,{...b,by}));
    if(route==='/rename')return send(res,200,sheets.rename(mode,{...b,by}));
    if(route==='/delete')return send(res,200,sheets.remove(mode,{...b,by}));
    if(route==='/widths')return send(res,200,sheets.widths(mode,{...b,by}));
    if(route==='/set'){try{return send(res,200,await sheets.set(mode,{...b,by}));}catch(e){if(e.clash)return send(res,409,{error:e.message,clash:e.clash});throw e;}}}
  }
  if(u.pathname.startsWith('/api/element-files')){
   const route=u.pathname.slice(18)||'/',by=(await personOf(user)).id;
   if(req.method==='GET'&&route==='/')return send(res,200,elementFiles.list(mode,u.searchParams.get('code')));
   // My tickets in every project; a mark Drawn in Zoho or with a PDF in a stage folder is done and left out.
   if(req.method==='GET'&&route==='/tickets')return send(res,200,elementFiles.tickets(mode,by,{zohoDrawn:async code=>{const auto=await store.auto(code);if(!auto.lastSynced||!auto.sourceKind)return new Set();
    const r=ticketRegister(await store.records(code,'tasks'),await store.records(code,'lists'),auto.ticketMapping||settings().projects[code]||{});return new Set(r.items.filter(i=>i.drawn).map(i=>markKey(i.name.replace(/^\d{5}_/,''))));}}));
   // Who can be chosen in this project (Modeller): the members of the project's chat; none set = everyone, with a note.
   if(req.method==='GET'&&route==='/people')return send(res,200,(async()=>{const code=u.searchParams.get('code');await knownProject(mode,code);const members=await chat.projectMembers(code);return {members:members.length?members:null,addPlates:await mayAddPlates(user,by,code)};})());
   if(req.method==='GET'&&route==='/production-codes')return send(res,200,elementFiles.productionCodes());
   if(req.method==='GET'&&route==='/plans')return send(res,200,elementFiles.plans(mode,u.searchParams.get('code'),{fresh:u.searchParams.get('fresh')==='1'}));
   if(req.method==='GET'&&route==='/plan-notes')return send(res,200,(async()=>{const notes=await elementFiles.planNotes(mode,u.searchParams.get('code'),u.searchParams.get('plan'));for(const n of notes)n.byName=await people.name?.(n.by)||n.by;return notes;})());
   if(req.method==='GET'&&route==='/plan')return send(res,200,elementFiles.plan(mode,u.searchParams.get('code'),u.searchParams.get('path')));
   // The path of one mark (its card in the element list): its PDFs now, Activity's events and, for the administrator,
   // the hours of everyone's timesheet on it (others see the steps without hours, as in Timesheet › Projects).
   if(req.method==='GET'&&route==='/mark-history')return send(res,200,(async()=>{const code=String(u.searchParams.get('code')||''),mark=String(u.searchParams.get('mark')||'').slice(0,80);
    await knownProject(mode,code);const reg=await elementFiles.register(mode,code),k=markKey(mark),admin=!user||user.role==='Admin';
    const rows=(reg.rows||[]).filter(r=>markKey(r.mark)===k),plates=rows.length?[]:(reg.plates?.rows||[]).filter(r=>markKey(r.mark)===k),all=[...rows,...plates];
    if(!k||!all.length)throw Object.assign(new Error('This mark is not in the element list'),{status:404});
    const pdf=all.find(r=>r.pdf)?.pdf||null,controlNos=[...new Set(all.map(r=>r.controlNo).filter(Boolean))];
    const names=new Map((await store.db.all('SELECT id,name FROM people ORDER BY id')).map(p=>[p.id,p.name])),code_=id=>personCode(names.get(id)||id);
    const modeller=[...new Set(all.map(r=>reg.assignments?.[r.controlNo||'mark:'+r.mark]?.to).filter(Boolean))].map(code_).join(', ');
    const events=(await store.db.all('SELECT mark,kind,path,checker,at FROM drawing_events WHERE code=? ORDER BY at,id',code)).filter(e=>markKey(e.mark)===k)
     .map(e=>({kind:e.kind,path:e.path,checker:e.checker,at:e.at,status:folderStatus(String(e.path).split('/').slice(0,-1))}));
    const hours=admin?(await store.db.all("SELECT person,work,week,mark,minutes_json,source,reason FROM timesheet_rows WHERE code=? AND mark<>'' ORDER BY week,id",code)).filter(r=>markKey(r.mark)===k)
     .map(r=>({person:r.person,work:r.work,week:r.week,source:r.source,reason:r.reason,minutes:(()=>{try{return JSON.parse(r.minutes_json);}catch{return [];}})()})):[];
    const by=pdf?.drawnBy?(pdf.drawnBy.id?code_(pdf.drawnBy.id):pdf.drawnBy.login||''):'';
    return {...markHistory({mark:all[0].mark,locations:pdf?.locations||[],events,hours,drawnBy:by,modeller,code:code_}),code,category:all[0].category||'',plate:!rows.length,controlNos,modeller,hoursShown:admin,audit:{...await markAudit.mark(code,all[0].mark),plates:rows.length?Object.values(await elementFiles.platesUsed(code,k))[0]||null:null,revit:rows.length?await revitTasks.latest((await personOf(user)).id,code,all[0].mark):null}};})());
   // The audited marks of a project with their open remarks, and the marks modelled with another version of a plate than
   // the plates list has (plates = how many): the ⚠ in the element list.
   if(req.method==='GET'&&route==='/audits')return send(res,200,(async()=>{const code=String(u.searchParams.get('code')||'');await knownProject(mode,code);const marks=await markAudit.project(code),used=await elementFiles.platesUsed(code),names=new Map(Object.keys(marks).map(m=>[markKey(m),m]));
    for(const [mark,p] of Object.entries(used))if(p.bad.length){const m=names.get(markKey(mark))||mark;marks[m]={total:0,open:0,...marks[m],plates:p.bad.length};}return marks;})());
   // Only which Revit CSV the plates' status is from: an open window asks every minute whether there is a newer one.
   if(req.method==='GET'&&route==='/plate-status')return send(res,200,elementFiles.plateStatus(mode,u.searchParams.get('code')));
   if(req.method==='GET'&&route==='/register')return send(res,200,elementFiles.register(mode,u.searchParams.get('code'),{fresh:u.searchParams.get('fresh')==='1'}));
   // A drawing PDF from the project's ~Production folder (read only), opened in the browser.
   if(req.method==='GET'&&route==='/pdf'){const f=await elementFiles.pdf(mode,u.searchParams.get('code'),u.searchParams.get('path')),ascii=f.name.replace(/[^\x20-\x7e]|["\\]/g,'_');
    return send(res,200,f.data,'application/pdf',{'Content-Disposition':`inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`});}
   if(req.method==='GET'&&route==='/download'){const f=await elementFiles.download(mode,u.searchParams.get('id')),ascii=f.name.replace(/[^\x20-\x7e]|["\\]/g,'_');
    return send(res,200,f.data,'application/octet-stream',{'Content-Disposition':`attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`});}
   // The project folders drawing PDFs are looked up in: Admin only (auth.mjs).
   if(route==='/project-folders')return send(res,200,req.method==='POST'?elementFiles.saveProjectFolders({...await body(req,20000),by}):elementFiles.projectFolders());
   if(req.method==='POST'){const b=await body(req,route==='/upload'||route==='/plates-upload'?22000000:route.startsWith('/move')?300000:20000);
    if(route==='/upload')return send(res,200,elementFiles.upload(mode,{...b,by}));
    // The Plates Excel from the element window: also for the project's BIM Support, who has no other right to its files.
    if(route==='/plates-upload')return send(res,200,(async()=>{await knownProject(mode,b.code);if(!await mayAddPlates(user,by,b.code))throw Object.assign(new Error(`Only the project's ${platesRole} can add the Plates Excel. Ask the administrator.`),{status:403});
     return elementFiles.upload(mode,{code:b.code,name:b.name,data:b.data,kind:'plates',by});})());
    if(route==='/status')return send(res,200,elementFiles.setStatus(mode,{...b,by}));
    if(route==='/delete')return send(res,200,elementFiles.remove(mode,{...b,by}));
    // Comments kept on a plan: open to every role (auth.mjs), like the chat the comment was sent to.
    if(route==='/plan-note')return send(res,200,elementFiles.addPlanNote(mode,{...b,by}));
    if(route==='/plan-note-remove')return send(res,200,elementFiles.removePlanNote(mode,{...b,by}));
    if(route==='/flag')return send(res,200,elementFiles.setFlag(mode,{...b,by}));
    if(route==='/flags')return send(res,200,elementFiles.setFlags(mode,{...b,by}));
    // On hold only: open to every role (auth.mjs), so it cannot set any other tick.
    if(route==='/hold')return send(res,200,elementFiles.setFlags(mode,{...b,flag:'hold',by}));
    // Modeller of control numbers: anyone can assign; the people concerned get a direct message from whoever did it.
    // Audit of a mark: an Admin records a check (scripts/audit.mjs), anyone who sees the project ticks what is fixed.
    if(route==='/audit-tick')return send(res,200,(async()=>{await knownProject(mode,b.code);return markAudit.tick({...b,by});})());
    if(route==='/audit-record')return send(res,200,(async()=>{await knownProject(mode,b.code);const reg=await elementFiles.register(mode,b.code),k=markKey(b.mark),row=[...(reg.rows||[]),...(reg.plates?.rows||[])].find(r=>markKey(r.mark)===k);
     if(!k||!row)throw Object.assign(new Error('This mark is not in the element list'),{status:404});return markAudit.record({...b,code:String(b.code),mark:row.mark,by});})());
    if(route==='/assign'){const r=await elementFiles.assign(mode,{...b,by}),project=(await knownProject(mode,b.code))[1];
     for(const m of ticketMessages({by,code:b.code,project,label:String(b.label||'').slice(0,80),to:r.to,changed:r.changed}))
      // A notice (pop-up), not a chat message: the ticket itself is in their Task list › Tickets.
      try{await notices.add({to:m.person,by,kind:'ticket',title:m.title,body:m.body,code:b.code});}catch(e){console.error('Ticket notice to '+m.person+' failed: '+e.message);}
     // The new modeller gets a Drawing row in this week's timesheet; whoever had it loses such rows that have no hours.
     if(mode==='live'&&r.changed.length)try{await timesheet.autoFromAssignment(b.code,r,{rows:(await elementFiles.activeRows(b.code))?.rows||[],plates:(await elementFiles.activeRows(b.code,'plates'))?.rows||[]});}catch(e){console.error('Timesheet rows from the assignment failed: '+e.message);}
     return send(res,200,{...r,assignments:await elementFiles.assignments(b.code)});}
    // Moving PDFs on the projects share: Admin only (auth.mjs); preview first, then move, and move back by batch.
    if(route==='/move-preview')return send(res,200,elementFiles.movePreview(mode,b));
    if(route==='/move')return send(res,200,elementFiles.move(mode,{...b,by}));
    if(route==='/move-undo')return send(res,200,elementFiles.moveUndo(mode,{...b,by}));}
   if(req.method==='GET'&&route==='/move-folders')return send(res,200,elementFiles.moveFolders(mode,u.searchParams.get('code')));
   if(req.method==='GET'&&route==='/moves')return send(res,200,elementFiles.moves(mode,u.searchParams.get('code')));
   return send(res,404,{error:'Not found'});
  }
  if(u.pathname==='/api/elements'&&req.method==='GET'){
   const code=u.searchParams.get('code'),project=await knownProject(mode,code);
   const auto=await store.auto(code);if(!auto.lastSynced||!auto.sourceKind)return send(res,200,{available:false,reason:'No real Zoho import or update is available for this project yet.',items:[],categories:[]});
   const result=ticketRegister(await store.records(code,'tasks'),await store.records(code,'lists'),auto.ticketMapping||settings().projects[code]||{});
   // ?pdf=1: each mark also gets the furthest folder its PDF is in (~Production, read only), for the calendar's Drawn counts.
   if(u.searchParams.get('pdf')==='1'){const d=await elementFiles.drawings(code).catch(()=>({available:false}));result.pdfAvailable=!!d.available;
    if(d.available){const strip=n=>String(n||'').replace(/^\d{5}_/,''),found=matchDrawings(result.items.map(i=>strip(i.name)),d.files);result.items=result.items.map(i=>({...i,pdf:found[strip(i.name)]?.status||null}));}}
   return send(res,200,{...result,project:{code,name:project[1]},sourceKind:auto.sourceKind||null,updatedAt:auto.lastSynced||null,period:auto.sourcePeriod||null});
  }
  if(u.pathname==='/api/events'&&req.method==='GET'){
   // Optional filters: ?code=26520&kind=manual&limit=200&before=<event id>. Default stays the latest 100 events.
   const code=u.searchParams.get('code'),kind=u.searchParams.get('kind'),before=Number(u.searchParams.get('before')||0),limit=Math.min(500,Math.max(1,Number(u.searchParams.get('limit')||100)||100));
   const where=['mode=?'],args=[mode];if(code){where.push('code=?');args.push(code);}if(kind){const kinds=kind.split(',').filter(Boolean).slice(0,12);where.push(`kind IN (${kinds.map(()=>'?').join(',')})`);args.push(...kinds);}if(Number.isSafeInteger(before)&&before>0){where.push('id<?');args.push(before);}
   return send(res,200,store.db.all(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`,...args,limit));
  }
  if(u.pathname==='/api/members'&&req.method==='GET'){
   const code=u.searchParams.get('code'),project=await knownProject(mode,code);
   const auto=await store.auto(code);if(!auto.lastSynced||!auto.sourceKind)return send(res,200,{available:false,reason:'Import this project or connect Zoho to see its contributors and hours.',items:[]});
   const result=timeLogRegister(await store.records(code,'tasks'),await store.records(code,'logs'),await store.records(code,'lists'),auto.ticketMapping||settings().projects[code]||{});
   return send(res,200,{available:true,items:result.items,counts:{erection:result.erectionModelers,production:result.modelers,all:result.items.length},unassignedMinutes:result.unassignedMinutes,project:{code,name:project[1]},sourceKind:auto.sourceKind,updatedAt:auto.lastSynced,period:auto.sourcePeriod||null});
  }
  // ＋ Project offers the project folders on the share that are not in the list yet (number and name from the folder).
  if(u.pathname==='/api/projects/folders'&&req.method==='GET')return send(res,200,(async()=>{const have=new Set((await store.catalog('live')).map(p=>p[0]));return (await elementFiles.projectFolderList()).filter(f=>!have.has(f.code)).map(({code,name})=>({code,name}));})());
  // Timesheet (timesheet.mjs): everyone keeps their own week; the administrator sees everyone's and exports it.
  if(u.pathname==='/api/timesheet'||u.pathname.startsWith('/api/timesheet/')){
   const me=await personOf(user),admin=!user||user.role==='Admin',route=u.pathname.slice('/api/timesheet'.length),week=u.searchParams.get('week')||weekStart();
   if(req.method==='GET'){
    if(route==='')return send(res,200,(async()=>({week,person:me.id,admin,rows:await timesheet.week(me.id,week),myProjects:await chat.projectsOf(me.id),timer:await timesheet.timer(me.id),period:await timesheet.period()}))());
    if(route==='/settings')return send(res,200,(async()=>({period:await timesheet.period(),aliases:admin?await timesheet.aliases():{},people:admin?await store.db.all('SELECT id,name FROM people ORDER BY name,id'):[]}))());
    if(route==='/timer')return send(res,200,(async()=>({timer:await timesheet.timer(me.id),remind:await timesheet.remind(me.id,{notices,holidays:(await teamStore.holidays()).map(h=>h.day)})}))());
    if(route==='/marks'){const code=u.searchParams.get('code');await knownProject(mode,code);return send(res,200,timesheet.marks(mode,code,me.id));}
    if(route==='/history'){if(!admin)return send(res,403,{error:'Only the administrator sees the history'});return send(res,200,timesheet.history(u.searchParams.get('code'),u.searchParams.get('category'),u.searchParams.get('mark')));}
    if(route==='/summary'){if(!admin)return send(res,403,{error:'Only the administrator sees the hours of a project.'});return send(res,200,timesheet.summary('live',u.searchParams.get('code')));}
    if(route==='/team'){if(!admin)return send(res,403,{error:'Only the administrator sees everyone\'s timesheet.'});
     return send(res,200,(async()=>({week,rows:await timesheet.team(week),people:await store.db.all('SELECT id,name FROM people ORDER BY name,id')}))());}
    const month=u.searchParams.get('month');
    if(route==='/month')return send(res,200,(async()=>({month,admin,...(await timesheet.month(me.id,month)),myProjects:await chat.projectsOf(me.id)}))());
    if(route==='/team-month'){if(!admin)return send(res,403,{error:'Only the administrator sees everyone\'s timesheet.'});
     return send(res,200,(async()=>({month,...(await timesheet.teamMonth(month)),people:await store.db.all('SELECT id,name FROM people ORDER BY name,id')}))());}
    if(route==='/export'){const all=admin&&u.searchParams.get('all')==='1',period=month||week,file=month?await timesheet.exportMonth(month,{person:all?null:me.id}):await timesheet.exportWeek(week,{person:all?null:me.id});
     return send(res,200,file,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{'Content-Disposition':`attachment; filename="Timesheet ${period}${all?'':' '+me.id}.xlsx"`});}
   }
   if(req.method==='POST'){const b=await body(req),by=me.name;
    if(route==='/add')return send(res,200,timesheet.add(me.id,b.week,b.rows,by));
    if(route==='/hours')return send(res,200,timesheet.setHours(me.id,b,by));
    if(route==='/remove')return send(res,200,timesheet.remove(me.id,b,by));
    if(route==='/copy')return send(res,200,timesheet.copyLast(me.id,b.week,by));
    if(route==='/settings'){if(!admin)return send(res,403,{error:'Only the administrator changes the timesheet settings.'});return send(res,200,(async()=>{if(b.aliases!=null)await timesheet.setAliases(b.aliases,by);return timesheet.setPeriod(b.period,by);})());}
    if(route==='/work')return send(res,200,timesheet.changeWork(me.id,b,by));
    if(route==='/timer/start')return send(res,200,timesheet.startTimer(me.id,b,by));
    if(route==='/timer/stop')return send(res,200,timesheet.stopTimer(me.id,by,b));
    if(route==='/timer/pause')return send(res,200,timesheet.pauseTimer(me.id,by));
    if(route==='/timer/resume')return send(res,200,timesheet.resumeTimer(me.id,by,b));
   }
   return send(res,404,{error:'Not found'});}
  // Projects added by hand (not in Zoho): add, change, take out of the list. Planners and admins, in the live data.
  if(u.pathname.startsWith('/api/projects/manual')&&req.method==='POST'){if(mode!=='live')return send(res,400,{error:'Switch to the real data to add a project.'});
   const b=await body(req),by=(await personOf(user)).name,route=u.pathname.slice('/api/projects/manual'.length);
   if(route==='')return send(res,200,manualProjects.add(b,by));if(route==='/update')return send(res,200,manualProjects.update(b,by));if(route==='/archive')return send(res,200,manualProjects.archive(b,by));
   return send(res,404,{error:'Not found'});}
  if(u.pathname==='/api/manual'&&req.method==='POST'){const b=await body(req);await knownProject(mode,b.code);return send(res,200,store.save(mode,b.code,b.manual));}
  if(u.pathname==='/api/comments'&&req.method==='GET'){
   const code=u.searchParams.get('code');await knownProject(mode,code);return send(res,200,store.comments(mode,code));
  }
  if(u.pathname==='/api/comments'&&req.method==='POST'){
   const b=await body(req);await knownProject(mode,b.code);return send(res,200,store.addComment(mode,b.code,b.text,b.requestId));
  }
  // Pop-up notifications (right side of the screen and Windows): new Issues notifications, direct messages, @mentions.
  if(u.pathname==='/api/notify'&&req.method==='GET'){
   const me=(await personOf(user)).id,has=k=>u.searchParams.has(k);
   return send(res,200,notifyFeed(me,has('d')&&has('c')?{d:u.searchParams.get('d'),c:u.searchParams.get('c'),n:has('n')?u.searchParams.get('n'):null}:null,{chat:!(user?.hiddenTabs||[]).includes('dialogs')}));
  }
  if(u.pathname.startsWith('/api/dialogs')){
   // The person is never taken from the browser: user= in the query or body is replaced by the signed-in person.
   const me=(await personOf(user)).id,q={...Object.fromEntries(u.searchParams),user:me},route=u.pathname.slice(12)||'/';
   if(req.method==='GET'){
    if(route==='/users')return send(res,200,(await dialogs.users()).map(p=>({...p,me:p.id===me})));
    if(route==='/config')return send(res,200,dialogs.config());
    if(route==='/notifications')return send(res,200,dialogs.notifications(q.user));
    if(route==='/thread')return send(res,200,dialogs.thread(q.id,q.user));
    if(route==='/')return send(res,200,dialogs.list(q));
   }else{
    const b={...await body(req,route==='/'||route==='/message'?1900000:60000),user:me};
    if(route==='/')return send(res,200,dialogs.create(b));
    if(route==='/message')return send(res,200,dialogs.reply(b));
    if(route==='/update')return send(res,200,dialogs.update(b));
    if(route==='/delete')return send(res,200,dialogs.remove(b));
    if(route==='/message/edit')return send(res,200,dialogs.editMessage(b));
    if(route==='/message/delete')return send(res,200,dialogs.deleteMessage(b));
    if(route==='/notifications/read'){await dialogs.readAll(b.user);return send(res,200,dialogs.notifications(b.user));}
   }
  }
  if(u.pathname.startsWith('/api/chat')){
   const me=(await personOf(user)).id,q={...Object.fromEntries(u.searchParams),user:me},route=u.pathname.slice(9)||'/';
   if(req.method==='GET'){
    if(route==='/production-options'){
     const code=q.code,known=(await store.catalog(mode)).some(p=>p[0]===code),auto=known?await store.auto(code):{},plain=n=>String(n||'').replace(/^\d+_/,'').trim(),skip=new Set(['foundation','horizontal framing','vertical framing','stair framing','plates']);
     // Element types of this project: its Zoho task lists (minus the five standard ticket packages) and the verified element categories.
     const fromLists=known?(await store.records(code,'lists')).map(l=>plain(l.name)).filter(n=>n&&!skip.has(n.toLowerCase())):[];let fromRegister=[];
     if(known&&auto.lastSynced&&auto.sourceKind){try{fromRegister=(ticketRegister(await store.records(code,'tasks'),await store.records(code,'lists'),auto.ticketMapping||settings().projects[code]||{}).categories||[]).map(c=>plain(c.name));}catch{}}
     const seen=new Set(),zoho=[...fromLists,...fromRegister].filter(n=>n&&!seen.has(n.toLowerCase())&&seen.add(n.toLowerCase()));
     return send(res,200,{categories:zoho,packages:chat.standardElements(),note:zoho.length?'':'This project has no element lists in Zoho yet, so only the standard precast types are offered.'});
    }
    if(route==='/info')return send(res,200,chat.info(q.id));
    if(route==='/members')return send(res,200,chat.members(q.user,q.id));
    if(route==='/element-notes')return send(res,200,chat.elementNotes(q.user,q.code));
    if(route==='/tasks')return send(res,200,chat.tasks(q.user,q.scope));
    if(route==='/task')return send(res,200,chat.task(q.user,q.id));
    if(route==='/config')return send(res,200,chat.config());
    if(route==='/tree')return send(res,200,chat.tree(q.user));
    if(route==='/messages')return send(res,200,chat.messages(q.user,q.id));
    if(route==='/dm')return send(res,200,chat.dm(q.user,q.with));
    if(route==='/search')return send(res,200,chat.search(q.user,q.q));
    if(route==='/live')return send(res,200,chat.live(q.user,q.ids));
    // Attached files: pictures open in the browser, everything else is downloaded (never shown as a page of this site).
    if(route==='/file'){const f=await chat.file(q.user,q.id),safe=/^image\/(png|jpeg|gif|webp)$/.test(f.type)&&q.download!=='1',ascii=f.name.replace(/[^\x20-\x7e]|["\\]/g,'_');
     return send(res,200,f.data,safe?f.type:'application/octet-stream',{'Content-Disposition':`${safe?'inline':'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`});}
   }else{
    const b={...await body(req,route==='/message'?30000000:route==='/task/reply'||route==='/element-comment'?1900000:60000),user:me};
    if(route==='/message')return send(res,200,chat.send(b));
    if(route==='/message/react')return send(res,200,chat.react(b));
    if(route==='/message/pin')return send(res,200,chat.pin(b));
    if(route==='/message/forward')return send(res,200,chat.forward(b));
    if(route==='/typing')return send(res,200,chat.typing(b));
    if(route==='/pin-chat')return send(res,200,chat.pinChat(b));
    if(route==='/element-comment')return send(res,200,chat.elementComment(b));
    if(route==='/element-note')return send(res,200,chat.elementNote(b));
    if(route==='/element-note-delete')return send(res,200,chat.deleteElementNote(b));
    if(route==='/task/update')return send(res,200,chat.updateTask(b));
    if(route==='/task/reply')return send(res,200,chat.replyTask(b));
    if(route==='/task/delete')return send(res,200,chat.deleteTask(b));
    if(route==='/message/edit')return send(res,200,chat.editMessage(b));
    if(route==='/message/task')return send(res,200,chat.taskFromMessage(b));
    if(route==='/message/delete')return send(res,200,chat.deleteMessage(b));
    if(route==='/rename')return send(res,200,chat.rename(b));
    if(route==='/members')return send(res,200,chat.setMembers(b));
    if(route==='/group')return send(res,200,chat.createGroup(b));
    if(route==='/group/members')return send(res,200,chat.setGroupMembers(b));
    if(route==='/group/leave')return send(res,200,chat.leaveGroup(b));
    if(route==='/delete')return send(res,200,chat.remove(b));
    if(route==='/production')return send(res,200,chat.createProduction({by:b.user,parentId:b.parentId,names:Array.isArray(b.names)?b.names:[]}));
    if(route==='/channels')return send(res,200,chat.create({by:b.user,code:b.code,names:Array.isArray(b.names)?b.names:[]}));
   }
  }
  if(u.pathname==='/api/sync'&&req.method==='POST'){const b=await body(req);return send(res,200,await connection.sync(!!b.full));}
  if(u.pathname==='/api/discovery'&&req.method==='GET'){
   const code=u.searchParams.get('code');await knownProject(mode,code);
   return send(res,200,{lists:(await store.records(code,'lists')).map(l=>({id:l.id,name:l.name,milestone:l.milestone})),statuses:[...new Map((await store.records(code,'tasks')).map(t=>[t.status?.id,t.status])).values()].filter(Boolean)});
  }
  if(u.pathname==='/api/connection'&&req.method==='GET')return send(res,200,connection.status());
  if(u.pathname==='/api/connection/config'&&req.method==='POST')return send(res,200,connection.saveClient(await body(req)));
  if(u.pathname==='/api/connection/test'&&req.method==='POST')return send(res,200,await connection.test());
  // Moving old conversations from Zoho Cliq into Chat (administrator only, see cliq.mjs): read the channels into a bundle,
  // match the people, import into the chosen channels. Reading only GETs from Cliq; importing never notifies anyone.
  if(u.pathname.startsWith('/api/cliq/')){
   const route=u.pathname.slice(10),dir=join(dataDir,'cliq'),reader=()=>new CliqReader(connection.adapter);
   if(route==='status'&&req.method==='GET')return send(res,200,{authorized:connection.status().cliq?.authorized||false,job:cliqJob,bundles:await listBundles(dir)});
   if(route==='channels'&&req.method==='GET')return send(res,200,await reader().channels(u.searchParams.get('name')||''));
   if(route==='read'&&req.method==='POST'){const b=await body(req);if(cliqJob?.state==='reading')return send(res,409,{error:'Cliq is already being read. Wait until it finishes.'});
    const ids=Array.isArray(b.channels)?b.channels.map(String).slice(0,20):[];cliqJob={state:'reading',progress:'Starting',started:new Date().toISOString()};
    readBundle(reader(),ids,{dir,progress:t=>{cliqJob.progress=t;}}).then(r=>{cliqJob={state:'done',result:r};store.log('live',null,'chat','Read '+r.channels.map(c=>'#'+c.name+' ('+c.messages+')').join(', ')+' from Zoho Cliq into bundle '+r.id).catch(()=>{});}).catch(e=>{cliqJob={state:'failed',error:e.message};});
    return send(res,202,cliqJob);}
   if(route==='bundle'&&req.method==='GET'){const id=u.searchParams.get('id'),b=await loadBundle(dir,id),sum=cliqSummary(b),rows=await store.db.all('SELECT id,name,display_name,email,account FROM people ORDER BY id');
    return send(res,200,{id,...sum,people:sum.people.map(p=>({...p,guess:guessPerson(p,rows)})),candidates:(await people.list()).map(p=>({id:p.id,name:p.name,handle:p.handle}))});}
   if(route==='bundle/download'&&req.method==='GET'){const id=u.searchParams.get('id'),b=await loadBundle(dir,id);return send(res,200,b,'application/json; charset=utf-8',{'Content-Disposition':`attachment; filename="cliq-${id}.json"`});}
   if(route==='bundle/upload'&&req.method==='POST')return send(res,200,await saveUploaded(dir,await body(req,80*1024*1024)));
   if(route==='import'&&req.method==='POST'){const b=await body(req),me=(await personOf(user)).id,bundle=await loadBundle(dir,b.id),targets=b.targets||{},map=b.people||{};
    const list=await people.list(),known=new Map(list.map(p=>[p.id,p]));const peopleMap={};for(const [k,v] of Object.entries(map))if(v&&known.has(String(v)))peopleMap[k]=String(v);
    const plan=[];for(const ch of bundle.channels){const to=Number(targets[ch.id]);if(!to)continue;const {rows,missing}=importRows(ch,peopleMap,id=>known.get(id)?.handle||id);
     if(missing.length)return send(res,400,{error:`Match every person first. #${ch.name}: ${missing.join(', ')}`});plan.push({ch,to,rows});}
    if(!plan.length)return send(res,400,{error:'Choose where each Cliq channel goes.'});
    const out=[];for(const p of plan){const r=await chat.importMessages({user:me,id:p.to,rows:p.rows});out.push({channel:p.ch.name,to:p.to,...r});}
    return send(res,200,{imported:out});}
   return send(res,404,{error:'Not found'});
  }
  if(u.pathname==='/api/oauth/start'&&req.method==='POST'){const b=await body(req);return send(res,200,connection.authorize({images:b.images===true,cliq:b.cliq===true}));}
  if(u.pathname==='/oauth/callback'&&req.method==='GET'){
   try{await connection.completeAuthorization(u.searchParams.get('state'),u.searchParams.get('code'),!!u.searchParams.get('error'));}catch(error){if(!error.oauthHandled)throw error;}
   res.writeHead(303,{Location:'/?mode=live&tab=connection'});res.end();
   if(connection.connected)connection.tick().catch(()=>{});return;
  }
  if(u.pathname==='/api/disconnect'&&req.method==='POST')return send(res,200,await connection.disconnect());
  if(u.pathname==='/api/export'&&req.method==='GET'){
   const toHours=x=>x==null?'':x/60;
   const rows=[['Mode','Project number','Project','Client','Team','Foundation','Horizontal','Vertical','Stairs','Masters','Tickets total','Drawn','Drawn remaining','Checked','Checked remaining','Submitted / Job use','Job use remaining','Erection hours','Production total hours','Erection modelers','Production modelers','Start','Expected finish','Risk','Last synced',...submissionKeys.map(s=>s+' planned submission'),'Latest note','Latest note at'],...(await projects(mode)).map(p=>[mode,p.code,p.name,clientName(p),p.auto.team,...stages.map(s=>p.manual.erection[s]),p.manual.masters,p.auto.tickets?.total,p.auto.tickets?.drawn,ticketRemaining(p.auto.tickets,'drawn'),p.auto.tickets?.checked,ticketRemaining(p.auto.tickets,'checked'),p.auto.tickets?.jobUse,ticketRemaining(p.auto.tickets,'jobUse'),toHours(p.auto.hours?.erection),toHours(productionMinutes(p.auto.hours)),p.auto.erectionModelers,p.auto.modelers,p.manual.startOverride||p.auto.start,p.manual.expectedFinish,p.manual.risk,p.auto.lastSynced,...submissionKeys.map(s=>p.manual.submissionDates[s]),p.lastComment?.text||p.manual.comment,p.lastComment?.at])];
   const cell=x=>{const text=String(x??'');const risky=typeof x==='string'&&/^[=+@\-\t\r]/.test(text)&&!/^-?\d+(?:[.,]\d+)?$/.test(text);return '"'+(risky?"'"+text:text).replaceAll('"','""')+'"';};res.setHeader('Content-Disposition',`attachment; filename="CEG-${mode}.csv"`);return send(res,200,'\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n'),'text/csv; charset=utf-8');
  }
  const files={'/':'index.html','/app.js':'app.js','/project-detail.js':'project-detail.js','/elements.js':'elements.js','/element-files.js':'element-files.js','/element-columns.js':'element-columns.js','/plan-match.js':'plan-match.js','/plan-view.js':'plan-view.js','/pins.js':'pins.js','/new-window.js':'new-window.js','/mark-audit.js':'mark-audit.js','/production-tables.js':'production-tables.js','/timesheet.js':'timesheet.js','/timesheet-panel.js':'timesheet-panel.js','/timesheet-summary.js':'timesheet-summary.js','/manual-project.js':'manual-project.js','/manual-project-dialog.js':'manual-project-dialog.js','/pin-rail.js':'pin-rail.js','/sheets.js':'sheets.js','/team-month.js':'team-month.js','/my-team.js':'my-team.js','/pdf-overlay.js':'pdf-overlay.js','/project-view.js':'project-view.js','/news.js':'news.js','/project-info-data.js':'project-info-data.js','/members.js':'members.js','/connection.js':'connection.js','/access.js':'access.js','/notify.js':'notify.js','/mention.js':'mention.js','/markup.js':'markup.js','/chat-extras.js':'chat-extras.js','/table-controls.js':'table-controls.js','/table-columns.js':'table-columns.js','/project-data.js':'project-data.js','/style.css':'style.css','/ceg-logo.svg':'ceg-logo.svg','/ceg-mark.svg':'ceg-mark.svg','/ceg-one-logo.webp':'ceg-one-logo.webp','/ceg-one-mark.svg':'ceg-one-mark.svg','/ceg-one-32.png':'ceg-one-32.png','/ceg-one-180.png':'ceg-one-180.png','/ceg-one-192.png':'ceg-one-192.png','/ceg-one-512.png':'ceg-one-512.png','/manifest.webmanifest':'manifest.webmanifest','/ceg-one-logo-transparent.svg':'ceg-one-logo-transparent.svg','/theme.js':'theme.js','/studio.css':'studio.css','/schedule.js':'schedule.js','/schedule-data.js':'schedule-data.js','/mark-history.js':'mark-history.js','/office-hours.js':'office-hours.js','/office-hours-view.js':'office-hours-view.js','/schedule.css':'schedule.css','/date-field.js':'date-field.js','/project-charts.js':'project-charts.js','/team.js':'team.js','/team-data.js':'team-data.js','/team.css':'team.css','/dialogs.js':'dialogs.js','/chat.js':'chat.js','/chat-order.js':'chat-order.js','/chat-colors.js':'chat-colors.js'};
  if(req.method==='GET'&&u.pathname==='/')return send(res,200,indexHtml(),'text/html; charset=utf-8');
  // pdf.js (PDF overlay), served from our own node_modules: only these two files and the standard font files by name.
  const vendor={'/vendor/pdf.min.mjs':'build/pdf.min.mjs','/vendor/pdf.worker.min.mjs':'build/pdf.worker.min.mjs'},font=/^\/vendor\/standard_fonts\/([A-Za-z0-9_-]+\.(pfb|ttf))$/.exec(u.pathname);
  if(req.method==='GET'&&(vendor[u.pathname]||font)){const file=join(dir,'node_modules','pdfjs-dist',vendor[u.pathname]||join('standard_fonts',font[1]));
   let data;try{data=readFileSync(file);}catch{return send(res,404,{error:'Not found'});}
   return send(res,200,data,font?'application/octet-stream':'text/javascript; charset=utf-8',{'Cache-Control':'public, max-age=86400'});}
  // The app's manifest carries its icons inside it (data: addresses): the office server's Windows sign-in answers 401 to
  // a request without credentials, so icons fetched on their own may not arrive and Windows then draws the letter C.
  if(req.method==='GET'&&u.pathname==='/manifest.webmanifest')return send(res,200,manifestWithIcons(),'application/manifest+json');
  if(req.method==='GET'&&files[u.pathname])return send(res,200,readFileSync(join(dir,'public',files[u.pathname])),u.pathname.endsWith('.svg')?'image/svg+xml':u.pathname.endsWith('.webp')?'image/webp':u.pathname.endsWith('.png')?'image/png':u.pathname.endsWith('.webmanifest')?'application/manifest+json':u.pathname.endsWith('.js')?'text/javascript; charset=utf-8':u.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8');
  send(res,404,{error:'Not found'});
 }catch(e){if(!res.headersSent)send(res,e.status||400,{error:e.message});}
}
server.listen(port,listen,()=>console.log(`CEG One 1.1 · ${env.name} · ${origin}`));
// Stored element Excel files are read again once when the reading rules change (in the background; a failure only logs).
elementFiles.reread().then(n=>{if(n)console.log(`Element Excel files read again: ${n}`);},e=>console.error('Element Excel re-read failed:',e.message));
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?`Port ${port} is occupied. Open ${origin} or close the other application.`:e.message);process.exit(1);});
const backups=createBackupService({store,dir:process.env.CEG_BACKUP_DIR||join(dataDir,'backups','auto'),mirror:process.env.CEG_BACKUP_MIRROR||null});
const nightStop=()=>timesheet.stopNight().catch(e=>console.error('Stopping the timers at midnight failed:',e.message));nightStop();
const timer=setInterval(()=>{connection.tick().catch(()=>{});backups.tick();nightStop();},15000);timer.unref();
const firstBackup=setTimeout(()=>backups.tick(),4000);firstBackup.unref();
const initial=setTimeout(()=>connection.tick().catch(()=>{}),1000);initial.unref();
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearTimeout(initial);clearTimeout(firstBackup);clearInterval(timer);server.close(async()=>{await store.db.close();process.exit(0);});});
