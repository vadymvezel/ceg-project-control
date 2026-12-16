import { readFileSync,existsSync } from 'node:fs';
import { ticketRegister } from './tickets.mjs';
import { minutes,flattenLogs,timeLogRegister,taskClassifier } from './time-logs.mjs';
export { minutes,flattenLogs };
export const scopes='ZohoProjects.portals.READ,ZohoProjects.projects.READ,ZohoProjects.tasks.READ,ZohoProjects.tasklists.READ,ZohoProjects.timesheets.READ';
export const imageScopes=['ZohoProjects.documents.READ','ZohoProjects.portals.CREATE','ZohoProjects.bugs.READ'];
// Reading Zoho Cliq (channels, messages, files) for moving old conversations into Chat: READ only, asked separately.
export const cliqScopes=['ZohoCliq.Channels.READ','ZohoCliq.Messages.READ','ZohoCliq.Attachments.READ'];
export const grantedScopes=tokens=>[...new Set(String(tokens?.scope||tokens?.authorizedScopes||'').split(/[\s,]+/).filter(Boolean))];
export function config(root,file=process.env.CEG_CONFIG_FILE||new URL('./config.local.json',root)) {
 const c=existsSync(file)?JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')):{};
 c.clientId=process.env.ZOHO_CLIENT_ID||c.clientId||'';c.clientSecret=process.env.ZOHO_CLIENT_SECRET||c.clientSecret||'';
 c.region=c.region||'eu';if(!['com','eu','in','com.au','jp','ca','com.cn','sa','uk','ae','sg'].includes(c.region))throw new Error('Unsupported Zoho region');
 c.portalName=c.portalName||'cegukraine';c.projects=c.projects||{};
 if(c.syncProjectCodes!==undefined&&(!Array.isArray(c.syncProjectCodes)||c.syncProjectCodes.some(code=>typeof code!=='string'||! /^(\d{5}|Z\d+)$/.test(code))))throw new Error('syncProjectCodes must contain project codes');
 return c;
}
export function aggregate(tasks,logs,lists,mapping={}) {
 const {hours,modelers,erectionModelers}=timeLogRegister(tasks,logs,lists,mapping),category=taskClassifier(lists,mapping);
 // Ticket identity is explicitly configured; never equate an arbitrary task to a drawing.
 const tickets=tasks.filter(t=>(mapping.ticketTasklistIds||[]).includes(String(t.tasklist?.id)));
 const names=mapping.ticketStatuses||{};
 const hasTickets=(mapping.ticketTasklistIds||[]).length>0;
 const count=key=>hasTickets&&Array.isArray(names[key])?tickets.filter(t=>names[key].includes(String(t.status?.id))).length:null;
 const register=ticketRegister(tasks,lists,mapping);
 return {hours,erectionModelers,modelers,tickets:register.available?{total:register.totals.total,drawn:register.totals.drawn,checked:register.totals.checked,jobUse:register.totals.jobUse}:{total:hasTickets?tickets.length:null,drawn:count('drawn'),checked:count('checked'),jobUse:null},ticketMapping:mapping,ticketCoverage:register.available?register.coverage:null,unmappedTasks:tasks.filter(task=>category(task)==='unmapped').length};
}
export class Zoho {
 constructor(c,tokens,saveTokens,fetcher=fetch){this.c=c;this.tokens=tokens;this.saveTokens=saveTokens;this.fetcher=fetcher;this.requestSlots=new Map();this.requestIntervalMs=c.requestIntervalMs??(fetcher===fetch?750:0);this.accounts=c.region==='ca'?'https://accounts.zohocloud.ca':`https://accounts.zoho.${c.region}`;this.base=c.region==='ca'?'https://projects.zohocloud.ca/api/v3':`https://projects.zoho.${c.region}/api/v3`;}
 async token(params){
  const r=await this.fetcher(this.accounts+'/oauth/v2/token',{method:'POST',body:new URLSearchParams({...params,client_id:this.c.clientId,client_secret:this.c.clientSecret}),signal:AbortSignal.timeout(30000)});
  const t=await r.json();if(!r.ok||!t.access_token){const known=['invalid_client','invalid_client_secret','invalid_code','invalid_grant','invalid_scope','access_denied'].includes(t.error)?t.error:'authorization_failed';throw Object.assign(new Error(`Zoho authorization failed (${known}). ${known==='invalid_client'||known==='invalid_client_secret'?'Check the saved client details and EU region.':'Authorize this application again.'}`),{code:params.grant_type==='refresh_token'?'ZOHO_REAUTH_REQUIRED':'ZOHO_AUTH_FAILED'});}
  // A new grant must never fall back to an older refresh token with fewer scopes.
  if(params.grant_type==='authorization_code'&&!t.refresh_token)throw Object.assign(new Error('Zoho did not return a refresh token for the new authorization. Authorize again and approve offline access.'),{code:'ZOHO_REAUTH_REQUIRED'});
  this.tokens={...this.tokens,...t,expiresAt:Date.now()+Number(t.expires_in||3600)*1000};if(params.grant_type==='authorization_code'){delete this.tokens.verifiedAt;delete this.tokens.portalId;delete this.tokens.authorizedScopes;if(!t.scope)delete this.tokens.scope;}this.saveTokens(this.tokens);return t;
 }
 async refresh(){
  if(!this.tokens?.refresh_token)throw Object.assign(new Error('Authorize this application to enable automatic updates.'),{code:'ZOHO_REAUTH_REQUIRED'});
  if(!this.refreshPromise)this.refreshPromise=this.token({grant_type:'refresh_token',refresh_token:this.tokens.refresh_token}).finally(()=>this.refreshPromise=null);
  return this.refreshPromise;
 }
 async api(path,params={},retry=true){
  // Zoho applies a rolling limit to each API family, across projects and pages.
  const family=path.split('/').at(-1),slot=Math.max(Date.now(),this.requestSlots.get(family)||0);this.requestSlots.set(family,slot+this.requestIntervalMs);
  if(slot>Date.now())await new Promise(resolve=>setTimeout(resolve,slot-Date.now()));
  if(!this.tokens?.access_token||!this.tokens.expiresAt||Date.now()>this.tokens.expiresAt-60000)await this.refresh();
  const u=new URL(this.base+path);for(const [k,v]of Object.entries(params))u.searchParams.set(k,String(v));
  const r=await this.fetcher(u,{headers:{Authorization:`Bearer ${this.tokens.access_token}`},signal:AbortSignal.timeout(30000)});
  if(r.status===401&&retry){await this.refresh();return this.api(path,params,false);}
  if(!r.ok){
   const problem=await r.json().catch(()=>({})),title=problem.error?.title||problem.error?.code||'';
   if(r.status===429||/THROTTL|RATE_LIMIT/i.test(title))throw Object.assign(new Error(`Zoho request limit (${r.status}). Updates are paused for 5 minutes and will resume automatically. Cached data and manual fields are preserved.`),{code:'ZOHO_RATE_LIMIT',retryAfterMs:Math.max(300000,Number(r.headers.get('retry-after')||0)*1000)});
   throw new Error(`Zoho API ${r.status}: ${path.split('/').at(-1)}. Check your permissions and portal ID.`);
  }
  const data=await r.json();if(data.error)throw new Error('Zoho API returned an error');return data;
 }
 async all(path,key,params={}) {
  const result=[];
  for(let page=1;page<=1000;page++) {
   const d=await this.api(path,{...params,page,per_page:100});
   const rows=Array.isArray(d)?d:Array.isArray(d?.[key])?d[key]:Array.isArray(d?.result)?d.result:null;
   if(!rows)throw new Error(`Unsupported Zoho response: ${key}`);
   result.push(...rows);
   if(d.page_info?.has_next_page===false||(!d.page_info&&rows.length<100))return result;
   if(d.page_info?.has_next_page===undefined&&rows.length<100)return result;
  }throw new Error('Zoho pagination limit; no partial data committed');
 }
 async testConnection(){
  const portals=await this.all('/portals','portals'),portal=portals.find(p=>this.c.portalId?String(p.id)===String(this.c.portalId):[p.name,p.portal_name,p.link_name].includes(this.c.portalName));
  if(!portal)throw new Error('This Zoho account cannot access the configured CEG portal. Check the account and permissions.');
  const id=String(portal.id);if(!/^\d+$/.test(id))throw new Error('Zoho returned an invalid portal ID.');
  const projects=await this.all(`/portal/${id}/projects`,'projects'),codes=this.c.syncProjectCodes||[],selected=[];
  for(const code of codes){const map=this.c.projects[code]||{},matches=projects.filter(project=>map.zohoId?String(project.id)===String(map.zohoId):project.name?.startsWith(code+' '));if(matches.length!==1)throw new Error(`Project ${code} is unavailable or ambiguous for this Zoho account.`);selected.push({code,id:String(matches[0].id),name:matches[0].name});}
  return {portalId:id,portalName:portal.portal_name||portal.name||this.c.portalName,projects:selected,accessibleProjects:projects.length};
 }
 async sync(store,force=false) {
  let portal=this.c.portalId;
  if(!portal){const ps=await this.all('/portals','portals');const p=ps.find(p=>p.name===this.c.portalName||p.portal_name===this.c.portalName||p.link_name===this.c.portalName);if(!p)throw new Error('Portal cegukraine not found. Set numeric portalId.');portal=String(p.id);}
  if(!/^\d+$/.test(String(portal)))throw new Error('portalId must be numeric');
  const projects=await this.all(`/portal/${portal}/projects`,'projects');
  const scope=this.c.syncProjectCodes||[];
  await store.registerProjects(scope.length?projects.filter(p=>scope.some(code=>this.c.projects[code]?.zohoId?String(p.id)===String(this.c.projects[code].zohoId):new RegExp(`^${code}(?:\\D|$)`).test(p.name))):projects);let ok=0;
  const synced=new Map();for(const [code] of await store.catalog('live',{withManual:false}))synced.set(code,!!(await store.auto(code)).lastSynced);
  const catalog=(await store.catalog('live',{withManual:false})).filter(([code])=>!scope.length||scope.includes(code)).sort((a,b)=>Number(synced.get(a[0]))-Number(synced.get(b[0])));
  for(const [code] of catalog){
   try {
    const map=this.c.projects[code]||{};const matches=projects.filter(p=>map.zohoId?String(p.id)===String(map.zohoId):code.startsWith('Z')?String(p.id)===code.slice(1):new RegExp(`^${code}(?:\\D|$)`).test(p.name));
    if(matches.length!==1)throw new Error('Project match missing or ambiguous; configure zohoId');
    const p=matches[0],path=`/portal/${portal}/projects/${p.id}`,old=await store.auto(code),stamp=new Date().toISOString();
    const lastFull=old.lastFull;const full=force||old.sourceKind==='chatgpt-zoho-import'||!old.lastSynced||!lastFull||Date.now()-Date.parse(lastFull)>86400000;
    const modifiedDay=full?null:new Date(Date.parse(old.lastSynced)-86400000).toISOString().slice(0,10);
    const taskParams={sort_by:'ASC(id)',...(!full?{filter:JSON.stringify({criteria:[{field_name:'last_updated_time',criteria_condition:'greater_than_or_equal',value:[modifiedDay]}],pattern:'1'})}:{})};
    const tasks=await this.all(path+'/tasks','tasks',taskParams);
    const lists=await this.all(path+'/tasklists','tasklists');
    // Full project-span snapshots reconcile deleted logs; incremental uses modified date, including backdated edits.
    let logs;
    const logStart=(map.logStartDate||p.start_date||p.created_time||'').slice(0,10),logEnd=stamp.slice(0,10);
    if(full){
     if(!logStart||!/^\d{4}-\d{2}-\d{2}$/.test(logStart)||logStart>logEnd)throw new Error('A valid logStartDate or project start date is required');
     logs=await this.logsBetween(path,logStart,logEnd);
    }
    else {
     const start=new Date(Date.parse(old.lastSynced)-86400000).toISOString().slice(0,10),end=stamp.slice(0,10);
     logs=flattenLogs(await this.all(path+'/timelogs','time_logs',{view_type:'customdate',start_date:start,end_date:end,fetch_by_modified_time:true,module:JSON.stringify({type:'task'})}));
    }
    const merge=(old,delta)=>[...new Map([...old,...delta].map(x=>[String(x.id),x])).values()];
    const allTasks=full?tasks:merge(await store.records(code,'tasks'),tasks),allLogs=full?logs:merge(await store.records(code,'logs'),logs);
    const summary={...aggregate(allTasks,allLogs,lists,map),client:p.client_company?.name||p.client?.name||null,team:map.team||p.project_group?.name||null,start:p.start_date||null,zohoFinish:p.end_date||null,lastFull:full?stamp:lastFull,zohoId:String(p.id),sourceKind:'zoho-oauth',sourcePeriod:{from:logStart||old.sourcePeriod?.from,to:logEnd},sourceCounts:{tasks:allTasks.length,timeLogs:allLogs.length}};
    await store.commitSync(code,{summary,tasks,logs,lists,full},stamp);ok++;
   }catch(e){await store.log('live',code,'error',e.message);if(['ZOHO_REAUTH_REQUIRED','ZOHO_RATE_LIMIT'].includes(e.code))throw e;}
  }
  await this.syncOffice(store,portal,projects,force);
  await this.syncOther(store,portal,projects,force);
  return {ok,total:catalog.length};
 }
 // Every task time log of a project between two days, in windows of 180 days (Zoho's limit), each log once.
 async logsBetween(path,from,to,params={}){
  const logs=[];let cursor=from;
  while(cursor<=to){const until=new Date(cursor+'T00:00:00Z');until.setUTCDate(until.getUTCDate()+179);const end=until.toISOString().slice(0,10)<to?until.toISOString().slice(0,10):to;
   logs.push(...flattenLogs(await this.all(path+'/timelogs','time_logs',{view_type:'customdate',start_date:cursor,end_date:end,module:JSON.stringify({type:'task'}),...params})));
   const next=new Date(end+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);cursor=next.toISOString().slice(0,10);
  }
  return [...new Map(logs.map(log=>[String(log.id),log])).values()];
 }
 // The internal Zoho project (officeProject, by default CEG-UKRAINE: education, admin, vacation, sick, time off) is not a
 // project of the catalog: only its time logs are read, for the Office hours chart, from 1 January of last year
 // (officeLogStartDate). Read only, like everything else; a failure here never stops the project updates.
 async syncOffice(store,portal,projects,force=false){
  const name=this.c.officeProject??'CEG-UKRAINE',p=name?projects.find(x=>String(x.name||'').trim()===name):null;if(!p)return null;
  try{
   const path=`/portal/${portal}/projects/${p.id}`,stamp=new Date().toISOString(),today=stamp.slice(0,10),old=await store.officeState();
   const full=force||!old.lastSynced||!old.lastFull||Date.now()-Date.parse(old.lastFull)>86400000;
   const start=this.c.officeLogStartDate||`${Number(today.slice(0,4))-1}-01-01`;
   if(!/^\d{4}-\d{2}-\d{2}$/.test(start))throw new Error('officeLogStartDate must be YYYY-MM-DD');
   const logs=full?await this.logsBetween(path,start,today):flattenLogs(await this.all(path+'/timelogs','time_logs',{view_type:'customdate',start_date:new Date(Date.parse(old.lastSynced)-86400000).toISOString().slice(0,10),end_date:today,fetch_by_modified_time:true,module:JSON.stringify({type:'task'})}));
   await store.commitOffice({logs,full,zohoId:String(p.id),name},stamp);return {full,logs:logs.length};
  }catch(e){await store.log('live',null,'error','Office hours ('+name+'): '+e.message);if(['ZOHO_REAUTH_REQUIRED','ZOHO_RATE_LIMIT'].includes(e.code))throw e;return null;}
 }
 // The hours of every other Zoho project, archived ones too, for the Office hours chart only: the time logs of the whole
 // portal without the projects the app already has and without the internal one, from 1 January of last year. Once a week,
 // and whenever the list of left out projects changes, everything is read; in between only the last 45 days. Read only.
 async syncOther(store,portal,projects,force=false){
  const name=this.c.officeProject??'CEG-UKRAINE';if(!name)return null;
  try{
   const have=new Set(projects.filter(x=>String(x.name||'').trim()===name).map(x=>String(x.id)));
   for(const [code] of await store.catalog('live',{withManual:false})){const auto=await store.auto(code);if(!auto.lastSynced)continue;
    const id=auto.zohoId||this.c.projects?.[code]?.zohoId||projects.find(p=>new RegExp(`^${code}(?:\\D|$)`).test(p.name||''))?.id;if(id)have.add(String(id));}
   const without=[...have].sort(),stamp=new Date().toISOString(),today=stamp.slice(0,10),old=await store.otherState();
   const start=this.c.officeLogStartDate||`${Number(today.slice(0,4))-1}-01-01`;if(!/^\d{4}-\d{2}-\d{2}$/.test(start))throw new Error('officeLogStartDate must be YYYY-MM-DD');
   const full=force||!old.lastFull||old.start!==start||Date.now()-Date.parse(old.lastFull)>7*86400000||JSON.stringify(old.without)!==JSON.stringify(without);
   const recent=new Date(Date.parse(today)-45*86400000).toISOString().slice(0,10),from=full||recent<start?start:recent;
   const criteria=[{field_name:'project_type',criteria_condition:'is',value:['all']},...(without.length?[{field_name:'project',criteria_condition:'is_not',value:without}]:[])];
   // The filter is also applied here: a project counted twice would be worse than one left out.
   const logs=(await this.logsBetween(`/portal/${portal}`,from,today,{filter:JSON.stringify({criteria,pattern:criteria.map((_,i)=>i+1).join(' AND ')})})).filter(l=>l.project?.id&&!have.has(String(l.project.id)));
   const changed=await store.commitOther({logs,full,from,start,without},stamp);return {full,logs:logs.length,changed};
  }catch(e){await store.log('live',null,'error','Office hours (other projects): '+e.message);if(['ZOHO_REAUTH_REQUIRED','ZOHO_RATE_LIMIT'].includes(e.code))throw e;return null;}
 }
}
