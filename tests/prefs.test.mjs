// Each person's own settings: Project overview keeps view, team, status filter, column filters and sort between visits.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore} from './fixtures.mjs';
import {createPrefs} from '../prefs.mjs';
import {requiredRole} from '../auth.mjs';

test('settings are kept per person and replaced, not mixed',async()=>{
 const s=await newStore(),prefs=createPrefs(s);
 assert.deepEqual(await prefs.get('w:olena'),{},'nothing saved yet');
 const mine={view:'all',team:'Tekla',statuses:['On hold'],table:{sorting:{key:'name',direction:'asc'},filters:{risk:{values:['On hold']}}}};
 await prefs.set('w:olena','overview',mine);
 await prefs.set('w:ivan','overview',{view:'compact'});
 assert.deepEqual(await prefs.get('w:olena'),{overview:mine});
 await prefs.set('w:olena','overview',{view:'overview'});
 assert.deepEqual((await prefs.get('w:olena')).overview,{view:'overview'},'the newest replaces the old');
 assert.deepEqual((await prefs.get('w:ivan')).overview,{view:'compact'},'another person is untouched');
 await assert.rejects(prefs.set('w:olena','theme','dark'),e=>e.status===400,'only known settings');
 await assert.rejects(prefs.set('w:olena','overview',{x:'a'.repeat(20000)}),/too large/);
 assert.equal((await s.db.get("SELECT COUNT(*) AS n FROM events WHERE message LIKE '%overview%'")).n,0,'not project data: not in the events log');
});

test('every role may keep its own settings',()=>{
 assert.equal(requiredRole('POST','/api/prefs'),'Viewer');
});
