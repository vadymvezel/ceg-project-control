import test from 'node:test';
import assert from 'node:assert/strict';
import {timeLogRegister} from '../time-logs.mjs';
import {aggregate} from '../zoho.mjs';

test('contributors use stable Zoho IDs and reconcile Erection, Production including Checking and all project hours',()=>{
 const lists=['p','c','e','u'].map(id=>({id,milestone:{id:'production-phase'}})),tasks=lists.map(list=>({id:list.id,tasklist:{id:list.id}}));
 const mapping={tasklists:{c:'checking',e:'erection',u:'unmapped'},milestones:{'production-phase':'production'}};
 const log=(id,taskId,duration,owner)=>({id,module_detail:{id:taskId},log_hour:duration,owner});
 const logs=[log('1','p','01:10',{zpuid:'1',name:'Alice'}),log('2','p','00:20',{zpuid:'1',name:' Alice Updated '}),log('3','e','00:30',{zpuid:'1'}),log('4','c','00:45',{zpuid:'2',name:'Bob'}),log('5','u','00:10',{zpuid:'1'}),log('6','e','00:15')];
 const result=timeLogRegister(tasks,logs,lists,mapping);
 assert.deepEqual(result.hours,{erection:45,production:90,checking:45,unmapped:10});assert.equal(result.unassignedMinutes,15);assert.equal(result.items.length,2);assert.equal(result.erectionModelers,1);assert.equal(result.modelers,2);
 const alice=result.items.find(person=>person.id==='1'),bob=result.items.find(person=>person.id==='2');
 assert.equal(alice.name,'Alice Updated');assert.equal(alice.erectionMinutes,30);assert.equal(alice.productionMinutes,90);assert.equal(alice.totalMinutes,130);assert.equal(alice.logCount,4);
 assert.equal(bob.productionMinutes,45);assert.equal(bob.totalMinutes,45);assert.equal(bob.production,true);assert.equal(bob.erection,false);
 assert.equal(result.items.reduce((sum,person)=>sum+person.totalMinutes,0)+result.unassignedMinutes,190);
 assert.equal(aggregate(tasks,logs,lists,mapping).modelers,2);
});

test('missing names stay identifiable without invented people or assignment roles, and unmapped scopes remain unknown',()=>{
 const result=timeLogRegister([],[{id:'1',module_detail:{id:'missing'},log_hour:'00:30',owner:{zpuid:'123'}}],[],{});
 assert.equal(result.items[0].name,'Zoho user 123');assert.equal(result.items[0].totalMinutes,30);assert.equal(result.modelers,null);assert.equal(result.erectionModelers,null);assert.equal(result.items[0].production,false);
 const empty=timeLogRegister([],[],[],{tasklists:{list:'erection'}});assert.equal(empty.erectionModelers,0);assert.equal(empty.modelers,null);assert.equal(empty.items.length,0);
});
