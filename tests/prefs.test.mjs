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

// The Channels tab of Chat in each person's own order (public/chat-order.js).
test('channel order: kept per person, checked, applied with new channels after the named ones, moved by dragging',async()=>{
 const {cleanOrder,applyOrder,moveInOrder}=await import('../public/chat-order.js');
 const s=await newStore(),prefs=createPrefs(s);
 await prefs.set('w:olena','chatOrder',{root:[7,3,'3'],12:['40','41'],pins:['channel:41','channel:7']});
 assert.deepEqual((await prefs.get('w:olena')).chatOrder,{root:['7','3'],12:['40','41'],pins:['channel:41','channel:7']},'repeats dropped, ids kept as text');
 await assert.rejects(prefs.set('w:olena','chatOrder',['7']),e=>e.status===400);
 await assert.rejects(prefs.set('w:olena','chatOrder',{'<x>':['1']}),/Unknown place/);
 assert.throws(()=>cleanOrder({root:'7'}),/list per place/);
 const groups=[{id:3,name:'26566'},{id:5,name:'CEG-UKRAINE'},{id:7,name:'26575'},{id:9,name:'new project'}];
 assert.deepEqual(applyOrder(groups,['7','3']).map(g=>g.id),[7,3,5,9],'named first in that order; the rest keep their place');
 assert.deepEqual(applyOrder(groups,undefined).map(g=>g.id),[3,5,7,9]);
 assert.deepEqual(moveInOrder(['3','5','7','9'],'9','5'),['3','9','5','7'],'dropped before the target');
 assert.deepEqual(moveInOrder(['3','5','7','9'],'3','7',true),['5','7','3','9'],'dropped after the target');
 assert.deepEqual(moveInOrder(['3','5'],'3','3'),['3','5'],'onto itself: unchanged');
});

test('element list view: hidden and moved columns and the filters of each category, per person, checked',async()=>{
 const {viewKey}=await import('../public/element-columns.js');
 const s=await newStore(),prefs=createPrefs(s),k48=viewKey('26545','production','excel:48x48 COLUMN'),k52=viewKey('26545','production','excel:52x52 COLUMN');
 assert.equal(k48,'26545|production|excel:48x48 COLUMN');
 await prefs.set('w:olena','elementList',{hidden:['group','depth'],order:{production:['stage','controlNo'],other:['x']},filters:{[k48]:{'x:SUB WORK':{contains:'FAB SUB1',excludes:''}},[k52]:{qty:{contains:'',excludes:''}}},junk:1});
 assert.deepEqual((await prefs.get('w:olena')).elementList,{hidden:['group','depth'],order:{production:['stage','controlNo']},filters:{[k48]:{'x:SUB WORK':{contains:'FAB SUB1',excludes:''}}}},'empty filters and unknown parts dropped');
 assert.deepEqual(await prefs.get('w:ivan'),{},'another person has their own');
 await assert.rejects(prefs.set('w:olena','elementList',['x']),e=>e.status===400);
 // The grouping stays after a reload; an unknown one is dropped.
 await prefs.set('w:olena','elementList',{group:'type'});assert.equal((await prefs.get('w:olena')).elementList.group,'type');
 await prefs.set('w:olena','elementList',{group:'x'});assert.equal((await prefs.get('w:olena')).elementList.group,undefined);
 // User format keeps its own columns, order, grouping and sort; unknown values are dropped.
 await prefs.set('w:olena','elementList',{user:{hidden:['note'],order:{production:['hold','mark'],x:['y']},group:'type',sort:{key:'mark',dir:'asc'},extra:1}});
 assert.deepEqual((await prefs.get('w:olena')).elementList.user,{hidden:['note'],order:{production:['hold','mark']},group:'type',sort:{key:'mark',dir:'asc'}});
 await prefs.set('w:olena','elementList',{user:{group:'nonsense',sort:{key:'x',dir:'up'}}});
 assert.deepEqual((await prefs.get('w:olena')).elementList.user,{order:{}});
});
test('element list: the sort of each list is kept, nonsense dropped',async()=>{
 const {cleanElementView}=await import('../public/element-columns.js');
 assert.deepEqual(cleanElementView({sort:{production:{key:'shop',dir:'asc'},plates:{key:null,dir:'desc'},x:{key:'a',dir:'asc'}}}).sort,{production:{key:'shop',dir:'asc'},plates:{key:null,dir:'desc'}});
 assert.equal(cleanElementView({sort:{production:{key:'shop',dir:'up'}}}).sort,undefined);
});


// The submittals chosen in a project's element window come back next time (per person, per project).
test('element list: chosen submittals are kept per project, checked',async()=>{
 const {cleanElementView}=await import('../public/element-columns.js');
 assert.deepEqual(cleanElementView({submittals:{26545:['FAB SUB#1','',{x:1},'FAB SUB#1'],26566:[],bad:'x'}}).submittals,{26545:['FAB SUB#1','']},'repeats and nonsense dropped; an empty choice is all');
 assert.equal(cleanElementView({}).submittals,undefined);
 const s=await newStore(),prefs=createPrefs(s);
 await prefs.set('w:olena','elementList',{submittals:{26545:['SUE SUB#2']}});
 assert.deepEqual((await prefs.get('w:olena')).elementList.submittals,{26545:['SUE SUB#2']});
 const {readFileSync}=await import('node:fs'),el=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
 assert.match(el,/setSubmittal\(v==='\*'\?null:v\);keepSubmittal\(\)/,'saved when a submittal is clicked');
 assert.match(el,/view\.submittals\?\.\[code\]/,'restored when the window opens');
 assert.match(css,/\.table-focus #overview #kpis\{display:block/,'Expand table keeps the status buttons');
 assert.match(css,/\.table-focus #overview\[hidden\]\{display:none\}/,'and does not show Project overview on other pages');
});
