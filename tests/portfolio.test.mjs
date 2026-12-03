import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolioCodes,portfolioMapping} from '../portfolio.mjs';
import {categoryTable,contributorTable} from '../public/project-detail.js';
import {Zoho} from '../zoho.mjs';
test('portfolio mapping follows actual phases, keeps overrides and excludes masters from element quantities',()=>{
 const lists=[{id:'f',name:'26545_Foundation',milestone:{id:'e',name:'Erection'}},{id:'b',name:'26545_Beams (FAB)',milestone:{id:'p',name:'Production'}},{id:'m',name:'26545_Beams (Masters)',milestone:{id:'p',name:'Production'}},{id:'x',name:'Coordination',milestone:{id:'x',name:'Other'}}];
 const tasks=['b','m','x'].flatMap(id=>[{id,depth:0,tasklist:{id}},{id:id+'d',name:id+'_DRAWING',parental_info:{parent_task_id:id}}]);
 const result=portfolioMapping({id:'12',start_date:'2026-07-10',created_time:'2023-08-16T06:00:00Z',project_group:{name:'Revit'}},lists,tasks,{tasklists:{b:'checking'}});
 assert.equal(result.logStartDate,'2023-08-16');assert.equal(result.milestones.e,'erection');assert.equal(result.milestones.p,'production');assert.equal(result.milestones.x,undefined);assert.equal(result.tasklists.b,'checking');assert.deepEqual(result.ticketTasklistIds,['b']);assert.equal(result.team,'Revit');
 assert.equal(portfolioCodes.length,23);assert.ok(!portfolioCodes.includes('25605'));assert.ok(!portfolioCodes.includes('26507'));assert.ok(!portfolioCodes.includes('24520'));
});
test('project category view preserves unknown values and real zero, and escapes source names',()=>{
 const html=categoryTable({available:true,categories:[{id:'<id>',name:'<script>',total:10,drawn:0,checked:null,checkedUkr:null,checkedUsa:0,jobUse:4}],totals:{total:10,drawn:0,checked:null,checkedUkr:null,checkedUsa:0,jobUse:4}});
 assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);assert.match(html,/\(10\)/);assert.match(html,/\(6\)/);assert.match(html,/<td>—<\/td>/);
 assert.doesNotMatch(categoryTable({available:false,reason:'Not mapped'}),/<table/);
 const people=contributorTable({available:true,items:[{name:'<b>',erectionMinutes:0,productionMinutes:60,totalMinutes:60}]},value=>String(value));assert.match(people,/&lt;b&gt;/);assert.match(people,/<td>0<\/td>/);
});
test('Zoho rolling throttling reported as HTTP 400 is recognized as a timed retry',async()=>{
 const z=new Zoho({region:'eu'},{access_token:'test',expiresAt:Date.now()+3600000},()=>{},async()=>new Response(JSON.stringify({error:{title:'URL_ROLLING_THROTTLES_LIMIT_EXCEEDED'}}),{status:400}));
 await assert.rejects(()=>z.api('/portal/123/projects/1/tasks'),error=>error.code==='ZOHO_RATE_LIMIT'&&error.retryAfterMs===300000);
 const real=new Zoho({region:'eu'},{},()=>{});assert.equal(real.requestIntervalMs,750);
});
