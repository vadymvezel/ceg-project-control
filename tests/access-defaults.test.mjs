// Users & access defaults: a new person sees only Chat until the administrator opens more; the people who had already
// signed in before this rule keep the tabs they had (migration 14).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore} from './fixtures.mjs';
import {createAccess,DEFAULT_HIDDEN,tabs} from '../access.mjs';
import {migrate} from '../schema.mjs';

const user=(s,id,name)=>s.db.run('INSERT INTO auth_users(id,name,email,role,first_seen,last_seen) VALUES(?,?,?,?,?,?)',id,name,null,'Planner','2026-12-01','2026-12-01');

test('a new person has only Chat open; the administrator opens more and it stays',async()=>{
 const s=await newStore(),access=createAccess(s,{isAdmin:id=>id==='w:boss'});
 assert.deepEqual(tabs.map(t=>t[0]).filter(k=>!DEFAULT_HIDDEN.includes(k)),['dialogs'],'only Chat is open by default');
 assert.ok(DEFAULT_HIDDEN.includes('overview'),'Project overview can be closed too');
 await user(s,'w:new','New Person');await user(s,'w:boss','Boss');
 const fresh=await access.of('w:new');assert.equal(fresh.role,'Planner');assert.deepEqual(fresh.hiddenTabs,DEFAULT_HIDDEN);
 const listed=await access.list();assert.deepEqual(listed.find(p=>p.id==='w:new').hiddenTabs,DEFAULT_HIDDEN);assert.deepEqual(listed.find(p=>p.id==='w:boss').hiddenTabs,[],'the administrator sees everything');
 await access.set('w:new',{role:'Planner',hiddenTabs:['activity'],version:0});
 assert.deepEqual((await access.of('w:new')).hiddenTabs,['activity'],'opened tabs stay open');
 const log=JSON.parse((await s.db.get("SELECT message FROM events WHERE kind='access' ORDER BY id DESC")).message);
 assert.deepEqual(log.before.hiddenTabs,DEFAULT_HIDDEN,'the log shows the person started with only Chat');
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
 assert.deepEqual(await access.of('w:some'),{role:'Viewer',hiddenTabs:['team'],version:1},'other settings untouched');
});
