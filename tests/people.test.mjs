import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../store.mjs';
import {createPeople,handleFor} from '../people.mjs';

test('@handles are short Latin first names, unique, never reserved words',()=>{
 assert.equal(handleFor('Olena Kovalenko',new Set()),'olena');
 assert.equal(handleFor('Olena Kovalenko',new Set(['olena'])),'olenak');
 assert.equal(handleFor('Олена Коваленко',new Set()),'olena','Ukrainian names are transliterated');
 assert.equal(handleFor('Юрій',new Set()),'iurii');
 assert.equal(handleFor('Task',new Set()),'taska','reserved words are avoided');
 assert.equal(handleFor('',new Set()),'user');
 assert.match(handleFor('Ann',new Set(['ann','anna'])),/^[a-z]+$/);
});

test('people are tied to an account: names follow the sign-in, handles stay',()=>{
 const p=createPeople(createStore(':memory:'));
 const a=p.ensure({account:'entra:1',name:'Olena Kovalenko',email:'o@x',role:'Planner'});
 const b=p.ensure({account:'entra:2',name:'Olena Shevchenko',role:'Viewer'});
 assert.deepEqual([a.id,b.id],['olena','olenas']);
 const renamed=p.ensure({account:'entra:1',name:'Olena K.',email:'o@x',role:'Admin'});
 assert.equal(renamed.id,'olena');assert.equal(p.name('olena'),'Olena K.');assert.equal(p.get('olena').role,'Admin');
 assert.ok(p.has('olenas'));assert.ok(!p.has('you'),'no built-in test users');assert.equal(p.list().length,2);
});
