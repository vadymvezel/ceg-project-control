// Who may do and see what, set by the administrator inside the app (Users & access screen). Used with Windows sign-in:
// the administrators are fixed in the server settings (CEG_ADMIN_ACCOUNTS) and cannot be granted here; everyone else
// is a Planner with only Chat open until the administrator opens more. Every change is in the Activity log.

// Tabs the administrator can close for a person (keys = the page names of the browser). Zoho connection and Users & access
// are for administrators only. Closing Project overview closes the page; the project list stays available to Chat.
export const tabs=[['overview','Project overview'],['schedule','Calendar schedule'],['team','Team'],['timesheet','Timesheet'],['dialogs','Chat'],['activity','Activity log'],['news','Activity']];
const tabKeys=new Set(tabs.map(t=>t[0]));
export const DEFAULT_ROLE='Planner';
// Tabs that can also be opened "view only": the person sees them but cannot change their data (Project overview covers the
// projects, their statuses, Production files and sheets; Team the planning; Calendar schedule the dates).
export const viewTabs=['overview','schedule','team'];
// A person the administrator has not set up yet has Chat, and Project overview and Team to look at (view only); the
// administrator opens the rest, or more, in Users & access.
export const DEFAULT_VIEW=['overview','team'];
// Timesheet is open for everyone: each person keeps their own hours there.
export const DEFAULT_HIDDEN=tabs.map(t=>t[0]).filter(k=>k!=='dialogs'&&k!=='timesheet'&&!DEFAULT_VIEW.includes(k)).sort();
// The tab a data request belongs to, or null when it serves every tab. GET /api/schedule?code= stays open: the project
// card of Project overview shows the project's own chart from it.
export function tabOf(method,path){
 if(path==='/api/schedule/portfolio'||path==='/api/schedule/office-hours'||(path==='/api/schedule'&&method!=='GET'))return 'schedule';
 if(path==='/api/team'||path.startsWith('/api/team/'))return 'team';
 if(path==='/api/timesheet'||path.startsWith('/api/timesheet/'))return 'timesheet';
 if(path==='/api/chat'||path.startsWith('/api/chat/'))return 'dialogs';
 if(path==='/api/events')return 'activity';
 if(path==='/api/activity'||path.startsWith('/api/activity/'))return 'news';
 return null;
}
// The tab a change belongs to, for "view only": its own tab, else Project overview (project fields, statuses, Production
// files, sheets, sync). Talking (chat, comments, preferences, profile) is never a change of a tab.
export const writeTabOf=(method,path)=>tabOf(method,path)||'overview';
const fail=(status,message)=>Object.assign(Error(message),{status});
const parseTabs=text=>{try{const t=JSON.parse(text||'[]');return Array.isArray(t)?t.filter(k=>tabKeys.has(k)):[];}catch{return [];}};

export function createAccess(store,{isAdmin}){
 const {db}=store;
 const shape=(id,row)=>{const hiddenTabs=row?.hidden_tabs!=null?parseTabs(row.hidden_tabs):[...DEFAULT_HIDDEN];
  // No access row yet (row is missing, or the Users & access list's LEFT JOIN gave nulls): the defaults. A saved row
  // always has hidden_tabs; its readonly_tabs is what the administrator chose.
  const view=row?.hidden_tabs!=null?parseTabs(row.readonly_tabs):[...DEFAULT_VIEW];
  return {role:row?.role||DEFAULT_ROLE,hiddenTabs,readOnlyTabs:view.filter(k=>viewTabs.includes(k)&&!hiddenTabs.includes(k)),version:row?.version||0};};
 return {
  // Role and closed tabs of one account (auth_users id, e.g. "windows:ceg-ukr\\olena").
  async of(id){return shape(id,await db.get('SELECT role,hidden_tabs,readonly_tabs,version FROM access WHERE account=?',id));},
  // Everyone who has opened the app, with their access, for the administrator.
  async list(){
   const rows=await db.all('SELECT u.id,u.name,u.email,u.last_seen,a.role,a.hidden_tabs,a.readonly_tabs,a.version FROM auth_users u LEFT JOIN access a ON a.account=u.id ORDER BY u.name,u.id');
   return rows.map(r=>({id:r.id,name:r.name,email:r.email||null,lastSeen:r.last_seen,admin:isAdmin(r.id),...(isAdmin(r.id)?{role:'Admin',hiddenTabs:[],readOnlyTabs:[],version:0}:shape(r.id,r))}));
  },
  // Sets a person's role (Viewer or Planner), closed tabs and view-only tabs. version must be the one the screen showed
  // (409 otherwise).
  async set(id,{role,hiddenTabs,readOnlyTabs=[],version}){
   id=String(id||'');
   if(isAdmin(id))throw fail(400,'Administrators are set in the server settings and always have full access.');
   if(!['Viewer','Planner'].includes(role))throw fail(400,'The role must be Viewer or Planner.');
   if(!Array.isArray(hiddenTabs)||hiddenTabs.some(t=>!tabKeys.has(t)))throw fail(400,'Unknown tab.');
   if(!Array.isArray(readOnlyTabs)||readOnlyTabs.some(t=>!viewTabs.includes(t)))throw fail(400,'Only Project overview, Calendar schedule and Team can be view only.');
   const closed=[...new Set(hiddenTabs)].sort(),view=[...new Set(readOnlyTabs)].filter(t=>!closed.includes(t)).sort();
   return db.tx(async()=>{
    const person=await db.get('SELECT name FROM auth_users WHERE id=?',id);if(!person)throw fail(404,'Unknown person.');
    const row=await db.get('SELECT role,hidden_tabs,readonly_tabs,version FROM access WHERE account=?',id),before=shape(id,row);
    if(Number(version)!==before.version)throw fail(409,'Someone else changed this person\'s access. Reload the list.');
    const next=before.version+1,stamp=new Date().toISOString();
    await db.run('INSERT INTO access(account,role,hidden_tabs,readonly_tabs,version,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET role=excluded.role,hidden_tabs=excluded.hidden_tabs,readonly_tabs=excluded.readonly_tabs,version=excluded.version,updated_at=excluded.updated_at',id,role,JSON.stringify(closed),JSON.stringify(view),next,stamp);
    await store.log('live',null,'access',JSON.stringify({person:person.name,account:id,before:{role:before.role,hiddenTabs:before.hiddenTabs,readOnlyTabs:before.readOnlyTabs},after:{role,hiddenTabs:closed,readOnlyTabs:view}}));
    return {role,hiddenTabs:closed,readOnlyTabs:view,version:next};
   });
  }
 };
}
