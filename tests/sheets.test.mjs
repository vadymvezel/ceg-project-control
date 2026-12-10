// Sheets of a project: tabs added, renamed and deleted (409 on a stale screen); cells saved one by one with their own
// version so several people edit at once; a paste is one change; refresh by revision; pictures in cells; audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createSheets,cleanStyle,cleanImage} from '../sheets.mjs';
import {requiredRole} from '../auth.mjs';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const setup=async()=>{const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];return {s,code,sheets:createSheets(s)};};

test('sheets: add, rename and delete tabs of a project; names unique; stale screen refused; logged',async t=>{
 const {s,code,sheets}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 const a=await sheets.create('live',{by:'you',code,name:'  BEAM   MASTERS '});assert.equal(a.name,'BEAM MASTERS');assert.equal(a.version,1);
 const b=await sheets.create('live',{by:'master',code,name:''});assert.equal(b.name,'Sheet');assert.ok(b.position>a.position);
 await assert.rejects(sheets.create('live',{by:'you',code,name:'beam masters'}),/already there/);
 await assert.rejects(sheets.create('live',{by:'you',code:'00000',name:'X'}),e=>e.status===404);
 const r=await sheets.rename('live',{by:'you',id:b.id,name:'Columns',version:1});assert.equal(r.version,2);
 await assert.rejects(sheets.rename('live',{by:'master',id:b.id,name:'Other',version:1}),e=>e.status===409);
 assert.deepEqual((await sheets.list('live',code)).map(x=>x.name),['BEAM MASTERS','Columns']);
 await sheets.set('live',{by:'you',id:b.id,cells:[{r:0,c:0,v:'x'}]});
 await assert.rejects(sheets.remove('live',{by:'you',id:b.id,version:1}),e=>e.status===409);
 await sheets.remove('live',{by:'you',id:b.id,version:2});
 assert.deepEqual((await sheets.list('live',code)).map(x=>x.name),['BEAM MASTERS']);
 await assert.rejects(sheets.cells('live',b.id),e=>e.status===404);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='sheets' ORDER BY id")).map(x=>x.message).join('\n');
 assert.match(log,/you added sheet “BEAM MASTERS”/);assert.match(log,/you renamed sheet “Sheet” to “Columns”/);assert.match(log,/you deleted sheet “Columns” \(1 filled cell\(s\)\)/);
});

test('cells: two people edit at once; the same cell is refused (409, nothing saved); a paste is one change; refresh since a revision',async t=>{
 const {s,code,sheets}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 const {id}=await sheets.create('live',{by:'you',code,name:'S'});
 const one=await sheets.set('live',{by:'you',id,cells:[{r:0,c:0,v:'PB-01',s:{fill:'green',align:'center',bold:true,junk:1}}]});
 assert.equal(one.rev,1);assert.deepEqual(one.cells[0].s,{fill:'green',align:'center',bold:true});assert.equal(one.cells[0].ver,1);
 // Master edits another cell from the same screen: fine. Then edits A1 with the old version: refused, nothing of the batch saved.
 await sheets.set('live',{by:'master',id,cells:[{r:0,c:1,v:`3'-0"`}]});
 await assert.rejects(sheets.set('live',{by:'master',id,cells:[{r:5,c:5,v:'kept?'},{r:0,c:0,v:'PB-02',version:0}]}),e=>e.status===409&&e.clash.length===1&&e.clash[0].r===0);
 assert.equal((await sheets.cells('live',id)).cells.some(c=>c.r===5),false,'all or nothing');
 // A block pasted from Excel: one revision, one event.
 const before=(await s.db.get("SELECT COUNT(*) n FROM events WHERE kind='sheets'")).n;
 const block=[];for(let r=1;r<=3;r++)for(let c=0;c<3;c++)block.push({r,c,v:`${r}-${c}`});
 const p=await sheets.set('live',{by:'vadym',id,cells:block});assert.equal(p.cells.length,9);assert.equal(p.rev,3);
 assert.equal((await s.db.get("SELECT COUNT(*) n FROM events WHERE kind='sheets'")).n,before+1,'one event for the paste');
 assert.match((await s.db.get("SELECT message FROM events WHERE kind='sheets' ORDER BY id DESC")).message,/vadym changed 9 cells \(A2…C4\) of sheet “S”/);
 // Refresh: only what changed after revision 2; a style left out stays; clearing keeps the cell so others see it cleared.
 const since=await sheets.cells('live',id,2);assert.equal(since.cells.length,9);assert.equal(since.sheet.rev,3);
 await sheets.set('live',{by:'you',id,cells:[{r:0,c:0,v:'PB-01A',version:1}]});
 let a1=(await sheets.cells('live',id)).cells.find(c=>c.r===0&&c.c===0);assert.equal(a1.v,'PB-01A');assert.equal(a1.s.fill,'green');assert.equal(a1.ver,2);
 await sheets.set('live',{by:'you',id,cells:[{r:1,c:0,v:'',version:1}]});
 assert.deepEqual((await sheets.cells('live',id,4)).cells.map(c=>[c.r,c.c,c.v]),[[1,0,'']]);
 // Saving what is already there changes nothing.
 assert.deepEqual((await sheets.set('live',{by:'you',id,cells:[{r:0,c:0,v:'PB-01A',version:2}]})).cells,[]);
 await assert.rejects(sheets.set('live',{by:'you',id,cells:[{r:5000,c:0,v:'x'}]}),/outside/);
});

test('pictures: a screenshot pasted into a cell is kept and served; only pictures under 1 MB; removed with null',async t=>{
 const {code,sheets}=await setup();if(!code)return t.skip('no project in the fixture catalog');
 const {id}=await sheets.create('live',{by:'you',code,name:'S'});
 const r=await sheets.set('live',{by:'you',id,cells:[{r:2,c:3,img:png}]});assert.equal(r.cells[0].img,true);assert.equal(r.cells[0].v,'');
 const i=await sheets.image('live',id,2,3);assert.equal(i.type,'image/png');assert.ok(i.bytes.length>10);
 await assert.rejects(sheets.set('live',{by:'you',id,cells:[{r:0,c:0,img:'data:text/html;base64,PGI+'}]}),/picture/);
 await sheets.set('live',{by:'you',id,cells:[{r:2,c:3,img:null,version:1}]});
 await assert.rejects(sheets.image('live',id,2,3),e=>e.status===404);
 assert.equal(cleanImage(''),null);assert.deepEqual(cleanStyle({fill:'pink',align:'middle'}),null);
 assert.equal(requiredRole('POST','/api/sheets/set'),'Planner');assert.equal(requiredRole('GET','/api/sheets/cells'),'Viewer');
});

test('copy and paste with Excel: tab-separated text with quoted cells; fill repeats the source block down or right',async()=>{
 const {parseTsv,toTsv,fillPlan,colName}=await import('../public/sheets.js');
 assert.deepEqual(parseTsv('PB-01\t3\'-0"\t#6\r\nPB-02\t\t#6\r\n'),[['PB-01',`3'-0"`,'#6'],['PB-02','','#6']]);
 assert.deepEqual(parseTsv('"two\nlines"\t"say ""hi"""\nx'),[['two\nlines','say "hi"'],['x']]);
 assert.deepEqual(parseTsv('only'),[['only']]);assert.deepEqual(parseTsv(''),[]);
 const back=[['a\tb','c'],['"q"','']];assert.deepEqual(parseTsv(toTsv(back)),back);
 const plan=fillPlan({r1:0,c1:0,r2:1,c2:0},{r1:0,c1:0,r2:4,c2:0});
 assert.deepEqual(plan.map(p=>[p.r,p.from.r]),[[2,0],[3,1],[4,0]],'two cells repeated down');
 assert.deepEqual(fillPlan({r1:0,c1:0,r2:0,c2:0},{r1:0,c1:0,r2:0,c2:2}).map(p=>[p.c,p.from.c]),[[1,0],[2,0]]);
 assert.equal(colName(0),'A');assert.equal(colName(25),'Z');assert.equal(colName(26),'AA');
});
