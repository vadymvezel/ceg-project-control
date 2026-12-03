import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore} from './fixtures.mjs';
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

test('people are tied to an account: names follow the sign-in, handles stay',async()=>{
 const p=createPeople(await newStore());
 const a=await p.ensure({account:'entra:1',name:'Olena Kovalenko',email:'o@x',role:'Planner'});
 const b=await p.ensure({account:'entra:2',name:'Olena Shevchenko',role:'Viewer'});
 assert.deepEqual([a.id,b.id],['olena','olenas']);
 const renamed=await p.ensure({account:'entra:1',name:'Olena K.',email:'o@x',role:'Admin'});
 assert.equal(renamed.id,'olena');assert.equal(await p.name('olena'),'Olena K.');assert.equal((await p.get('olena')).role,'Admin');
 assert.ok(await p.has('olenas'));assert.ok(!await p.has('you'),'no built-in test users');assert.equal((await p.list()).length,2);
});

test('two first sign-ins at the same moment get one person each, never a duplicate',async()=>{
 const p=createPeople(await newStore());
 const [a,b]=await Promise.all([p.ensure({account:'entra:9',name:'Ivan'}),p.ensure({account:'entra:9',name:'Ivan'})]);
 assert.equal(a.id,b.id);assert.equal((await p.list()).length,1);
});
