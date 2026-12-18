// Audit of a mark: remarks with two ticks (employee, audit), closed only with both; returned when still not fixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {newStore,seedPeople} from './fixtures.mjs';
import {createMarkAudit} from '../mark-audit.mjs';
import {readFileSync} from 'node:fs';
import {auditState,auditFlagHtml,auditGroupHtml,auditHtml,talkHtml,checkAudit,auditFilterValues,fixedCount} from '../public/mark-audit.js';
import {markHistory,markCardHtml} from '../public/mark-history.js';
import {requiredRole} from '../auth.mjs';

const code='26545',mark='C52-3076';
const setup=async()=>{const s=await seedPeople(await newStore());return {s,audit:createMarkAudit(s)};};
const states=a=>a.items.map(auditState);

test('two ticks close a remark; a remark still there goes back to the employee',async()=>{
 const {s,audit}=await setup();
 let a=await audit.record({by:'you',code,mark,after:0,file:'C/Drawn/C52-3076.pdf',add:[{text:'Weight is missing',place:'Title block'},{text:'Length differs'},{text:'Plate not in the BOM'}]});
 assert.deepEqual(states(a),['open','open','open']);assert.deepEqual(await audit.project(code),{[mark]:{check:1,total:3,open:3,fixed:0}});
 const [one,two,three]=a.items;
 a=await audit.tick({by:'vadym',code,id:one.id,done:true,version:one.version});assert.equal(a.items[0].doneName,'Vadym');
 a=await audit.tick({by:'vadym',code,id:two.id,done:true,note:'RFI 12 changed it',version:two.version});
 assert.deepEqual(states(a),['waiting','waiting','open']);assert.equal((await audit.project(code))[mark].open,3,'the ⚠ stays until the audit confirms');assert.equal((await audit.project(code))[mark].fixed,2);
 a=await audit.record({by:'you',code,mark,after:1,items:[{id:one.id,ok:true},{id:two.id,ok:false,reply:'RFI 12 is about C52-3077'},{id:three.id,ok:true}],add:[{text:'New remark'}]});
 assert.deepEqual(states(a),['closed','returned','confirmed','open']);assert.equal(a.items[1].done,false);assert.equal(a.items[1].note,'RFI 12 changed it');
 a=await audit.tick({by:'master',code,id:three.id,done:true,version:a.items[2].version});assert.equal(states(a)[2],'closed','the audit came first, the employee closes it');
 await assert.rejects(audit.tick({by:'master',code,id:one.id,done:false,version:a.items[0].version}),e=>e.status===409,'closed stays closed');
 a=await audit.record({by:'you',code,mark,after:2,items:[{id:one.id,ok:false},{id:two.id,ok:true},{id:a.items[3].id,ok:true}]});
 assert.equal(states(a)[0],'returned','a closed remark that came back');
 const log=(await s.db.all("SELECT message FROM events WHERE kind='audit' ORDER BY id")).map(r=>r.message).join('\n');
 assert.match(log,/recorded audit check 1 of C52-3076/);assert.match(log,/vadym ticked audit remark/);
});

test('stale ticks and audits are refused; every open remark needs a verdict; no remarks is an audit too',async()=>{
 const {audit}=await setup(),a=await audit.record({by:'you',code,mark,after:0,add:[{text:'A'}]}),i=a.items[0];
 await audit.tick({by:'vadym',code,id:i.id,done:true,version:i.version});
 await assert.rejects(audit.tick({by:'master',code,id:i.id,done:true,version:i.version}),e=>e.status===409);
 await assert.rejects(audit.tick({by:'master',code:'26500',id:i.id,done:true,version:2}),e=>e.status===404,'a remark of another project');
 await assert.rejects(audit.record({by:'you',code,mark,after:0,add:[]}),e=>e.status===409);
 await assert.rejects(audit.record({by:'you',code,mark,after:1,add:[]}),/every open remark/);
 assert.equal((await audit.mark(code,mark)).checks.length,1,'a refused audit leaves nothing');
 await audit.record({by:'you',code,mark:'C52-1',after:0});assert.equal((await audit.project(code))['C52-1'].open,0);
 assert.throws(()=>checkAudit({add:[{text:' '}]}),/no text/);assert.throws(()=>checkAudit({items:[{id:9,ok:true}]}),/not on this mark/);
 assert.throws(()=>checkAudit({items:[{id:1,ok:'yes'}]},[{id:1}]),/true or false/);assert.throws(()=>checkAudit({add:[{text:'x'.repeat(501)}]}),/longer/);
});

test('roles: an Admin records, everyone ticks',()=>{
 assert.equal(requiredRole('POST','/api/element-files/audit-record'),'Admin');assert.equal(requiredRole('POST','/api/element-files/audit-tick'),'Viewer');
 assert.equal(requiredRole('GET','/api/element-files/audits'),'Viewer');
});

test('the list shows ⚠ while a remark is open; the card has three columns and escapes what people write',async()=>{
 assert.equal(auditFlagHtml(mark,undefined),'');assert.equal(auditFlagHtml(mark,{open:0,total:2}),'');assert.match(auditFlagHtml(mark,{open:3,total:4}),/⚠ Audit: 3 open/);
 const {audit}=await setup(),a=await audit.record({by:'you',code,mark,after:0,add:[{text:'<img src=x>'}]});
 const html=markCardHtml({...markHistory({mark}),code},[auditHtml(a),talkHtml(mark,[{by:'vadym',at:'2026-12-16T10:00:00Z',text:'<b>hi'}],{list:[{id:1,kind:'note',by:'you',at:'2026-12-16T09:00:00Z',text:'</span><b>x',mine:true},{id:2,kind:'hold',by:'you',at:'2026-12-16T11:00:00Z',text:'⏸ On hold · RFI',mine:false}]})]);
 assert.equal((html.match(/<section>/g)||[]).length,3);assert.doesNotMatch(html,/<img|<b>hi|style=|<b>x/);assert.ok(html.indexOf('12-16')<0&&html.indexOf('data-note-delete="1"')>0&&!html.includes('data-note-delete="2"'));assert.ok(html.indexOf('&lt;b&gt;hi')<html.indexOf('On hold')&&html.indexOf('&lt;b&gt;x')<html.indexOf('&lt;b&gt;hi'),'one conversation by time');assert.match(html,/<span>Fixed<\/span><span>Audit<\/span>/);assert.doesNotMatch(html,/claude/i);
 assert.match(auditHtml({checks:[],items:[]}),/No audit of this mark yet/);assert.match(auditHtml({checks:[{no:1,at:''}],items:[]}),/no remarks/);
});

test('the filter: open, fixed by the employee, closed by the audit, a plate in another version',()=>{
 assert.deepEqual(auditFilterValues(undefined),[]);assert.deepEqual(auditFilterValues({total:3,open:3,fixed:0}),['Audit open']);
 assert.deepEqual(auditFilterValues({total:3,open:3,fixed:2}),['Audit open','Audit fixed']);assert.deepEqual(auditFilterValues({total:2,open:2,fixed:2}),['Audit fixed']);
 assert.deepEqual(auditFilterValues({total:2,open:0,fixed:0}),['Audit closed']);assert.deepEqual(auditFilterValues({total:0,open:0,plates:1}),['Audit open','Plate version']);
 assert.equal(fixedCount([{done:true},{done:true,ok:true},{ok:true},{}]),1);
});

test('grouped list: the ⚠ is on the group row, so control numbers need not be opened one by one',()=>{
 const audits={'C52-1':{open:2,total:2},'C52-2':{open:0,total:1},'C52-3':{open:1,total:3}};
 const html=auditGroupHtml('t:PCC52-A',['C52-1','C52-1','C52-2','C52-3','C52-4'],audits);
 assert.match(html,/⚠ Audit: 3 open on 2 marks/,'a mark with many control numbers counts once');assert.match(html,/data-tree="t:PCC52-A"/);assert.match(html,/C52-1, C52-3/);
 assert.match(auditGroupHtml('t:a',['C52-3'],audits),/1 open on 1 mark</);assert.equal(auditGroupHtml('t:a',['C52-2','C52-4'],audits),'');assert.equal(auditGroupHtml('t:a',['C52-1'],undefined),'');
 assert.doesNotMatch(auditGroupHtml('"><b>',['C52-1'],audits),/<b>/);
 const js=readFileSync(new URL('../public/elements.js',import.meta.url),'utf8');
 assert.match(js,/kind==='MARK'\?auditFlagHtml\(g\.name,audits\[g\.name\]\):auditGroupHtml\(/);
});

test('scripts/audit.mjs asks for what it needs',()=>{const r=spawnSync(process.execPath,['scripts/audit.mjs','record'],{encoding:'utf8'});assert.equal(r.status,2);assert.match(r.stderr,/Usage/);});
