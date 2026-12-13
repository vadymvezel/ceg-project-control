// Users & access defaults: a new person sees only Chat until the administrator opens more; the people who had already
// signed in before this rule keep the tabs they had (migration 14).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore} from './fixtures.mjs';
import {createAccess,DEFAULT_HIDDEN,DEFAULT_VIEW,tabs,writeTabOf} from '../access.mjs';
import {migrate} from '../schema.mjs';

const user=(s,id,name)=>s.db.run('INSERT INTO auth_users(id,name,email,role,first_seen,last_seen) VALUES(?,?,?,?,?,?)',id,name,null,'Planner','2026-12-01','2026-12-01');

test('a new person has Chat, and Project overview and Team to look at; the administrator opens more and it stays',async()=>{
 const s=await newStore(),access=createAccess(s,{isAdmin:id=>id==='w:boss'});
 assert.deepEqual(tabs.map(t=>t[0]).filter(k=>!DEFAULT_HIDDEN.includes(k)),['overview','team','timesheet','dialogs'],'Chat, Project overview, Team and Timesheet are there by default');
 assert.deepEqual(DEFAULT_VIEW,['overview','team'],'Project overview and Team only to look at');
 await user(s,'w:new','New Person');await user(s,'w:boss','Boss');
 const fresh=await access.of('w:new');assert.equal(fresh.role,'Planner');assert.deepEqual(fresh.hiddenTabs,DEFAULT_HIDDEN);assert.deepEqual(fresh.readOnlyTabs,['overview','team']);
 const listed=await access.list();assert.deepEqual(listed.find(p=>p.id==='w:new').hiddenTabs,DEFAULT_HIDDEN);
 assert.deepEqual(listed.find(p=>p.id==='w:new').readOnlyTabs,DEFAULT_VIEW,'Users & access shows a new person as view only, not Open (saving the row would have opened it)');assert.deepEqual(listed.find(p=>p.id==='w:boss').hiddenTabs,[],'the administrator sees everything');
 await access.set('w:new',{role:'Planner',hiddenTabs:['activity'],version:0});
 assert.deepEqual(await access.of('w:new'),{role:'Planner',hiddenTabs:['activity'],readOnlyTabs:[],version:1},'opened tabs stay open, and fully open once saved');
 const log=JSON.parse((await s.db.get("SELECT message FROM events WHERE kind='access' ORDER BY id DESC")).message);
 assert.deepEqual([log.before.hiddenTabs,log.before.readOnlyTabs],[DEFAULT_HIDDEN,DEFAULT_VIEW],'the log shows how the person started');
});

test('people who signed in before keep their tabs; people set to Chat only stay Chat only',async()=>{
 const s=await newStore();
 await user(s,'w:old','Old Hand');await user(s,'w:chat','Chat Only');await user(s,'w:some','Some Closed');
 await s.db.run('INSERT INTO access(account,role,hidden_tabs,version,updated_at) VALUES(?,?,?,?,?)','w:chat','Planner','["activity","schedule","team"]',2,'x');
 await s.db.run('INSERT INTO access(account,role,hidden_tabs,version,updated_at) VALUES(?,?,?,?,?)','w:some','Viewer','["team"]',1,'x');
 await s.db.run('DELETE FROM schema_migrations WHERE id=14');
 assert.deepEqual(await migrate(s.db),[14]);
 const access=createAccess(s,{isAdmin:()=>false});
 assert.deepEqual((await access.of('w:old')).hiddenTabs,[],'an existing person keeps every tab');
 assert.deepEqual((await access.of('w:chat')).hiddenTabs,['activity','news','overview','schedule','team'],'Chat only stays Chat only');
 assert.equal((await access.of('w:chat')).version,3,'an open Users & access screen must reload');
 assert.deepEqual(await access.of('w:some'),{role:'Viewer',hiddenTabs:['team'],readOnlyTabs:[],version:1},'other settings untouched');
});

test('view-only tabs: set by the administrator, never together with closed, and the tab a change belongs to',async()=>{
 const s=await newStore(),access=createAccess(s,{isAdmin:()=>false});await user(s,'w:p','Planner Person');
 const r=await access.set('w:p',{role:'Planner',hiddenTabs:['schedule','team'],readOnlyTabs:['overview','team'],version:0});
 assert.deepEqual([r.hiddenTabs,r.readOnlyTabs],[['schedule','team'],['overview']],'a closed tab is not also view only');
 assert.deepEqual((await access.of('w:p')).readOnlyTabs,['overview']);
 await assert.rejects(access.set('w:p',{role:'Planner',hiddenTabs:[],readOnlyTabs:['dialogs'],version:1}),/can be view only/,'Chat has nothing to protect');
 const log=JSON.parse((await s.db.get("SELECT message FROM events WHERE kind='access' ORDER BY id DESC")).message);assert.deepEqual(log.after.readOnlyTabs,['overview']);
 assert.equal(writeTabOf('POST','/api/team/assignment'),'team');assert.equal(writeTabOf('POST','/api/schedule'),'schedule');
 for(const p of ['/api/manual','/api/project-status/category','/api/element-files/assign','/api/sheets/set','/api/sync'])assert.equal(writeTabOf('POST',p),'overview',p);
});
