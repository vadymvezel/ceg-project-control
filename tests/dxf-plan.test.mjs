// Floor plans from DXF exports of Revit plan views: the reader (blocks, loose outlines, tags, grids), the plan files of a
// project folder, and which element of the plan is which row of the element list.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readDxf,buildPlan,layerClass,plainText,levelName,findPlans,safePlanPath,projectFolder,outlines,onePerBox} from '../dxf-plan.mjs';
import {matchPlan,sectorOf,planSectors,cleanShapes} from '../public/plan-match.js';
import {newStore,seedPeople} from './fixtures.mjs';
import {createElementFiles} from '../element-files.mjs';
import {requiredRole} from '../auth.mjs';
import {pathOf,spreadTags,shapeSvg} from '../public/plan-view.js';

// A DXF from group-code pairs: one pair per two lines, as the format has it.
const dxf=parts=>parts.flat(Infinity).map(String).join('\n')+'\n';
const line=(layer,x1,y1,x2,y2)=>[0,'LINE',8,layer,10,x1,20,y1,11,x2,21,y2];
const mtext=(layer,t,x,y)=>[0,'MTEXT',8,layer,10,x,20,y,40,10,71,5,1,t];
const square=(layer,x,y,s)=>[line(layer,x,y,x+s,y),line(layer,x+s,y,x+s,y+s),line(layer,x+s,y+s,x,y+s),line(layer,x,y+s,x,y)];
const sample=()=>dxf([
 [0,'SECTION',2,'HEADER',9,'$INSUNITS',70,1,0,'ENDSEC'],
 [0,'SECTION',2,'BLOCKS'],
 // A column drawn around its base point (0,0), 50 × 50.
 [0,'BLOCK',8,'0',2,'COLUMN - PCC52',10,0,20,0],square('S-BEAM',-25,-25,50),[0,'ENDBLK'],
 // A linked model: grids, one column inserted in it, and a loose square column of its own.
 [0,'BLOCK',8,'0',2,'Linked model',10,0,20,0],line('S-GRID',0,-100,0,3000),line('S-GRID',-100,0,3000,0),
 [0,'INSERT',8,'S-BEAM',2,'COLUMN - PCC52',10,2000,20,0],square('S-BEAM',975,-25,50),[0,'ENDBLK'],
 [0,'ENDSEC'],
 [0,'SECTION',2,'ENTITIES'],
 [0,'INSERT',8,'0',2,'Linked model',10,0,20,0],
 // The same column block placed again and turned 90°: its box moves with it.
 [0,'INSERT',8,'S-BEAM',2,'COLUMN - PCC52',10,0,20,2000,50,90],
 mtext('S-BEAM-IDEN','C52-3051',1000,40),mtext('S-BEAM-IDEN','SUW-01-06-0133',1000,60),
 mtext('S-BEAM-IDEN','C52-3052',2000,40),mtext('S-BEAM-IDEN','{\\fArial|b0;SUW-01-06-0134}',2000,60),
 mtext('S-BEAM-IDEN','C52-9999',0,2040),
 mtext('S-GRID-IDEN','A',0,3050),
 [0,'ENDSEC',0,'EOF']]);

test('dxf plan: layers are told apart by their names, MTEXT formatting is taken out', ()=>{
 assert.equal(layerClass('S-GRID'),'grid');assert.equal(layerClass('S-GRID-IDEN'),'gridTag');assert.equal(layerClass('S-BEAM-IDEN'),'tag');
 assert.equal(layerClass('S-BEAM'),'struct');assert.equal(layerClass('A-GENM'),'other');
 assert.equal(plainText('{\\fArial|b0|i0;C52}\\P\\U+0410'),'C52 А');});

test('dxf plan: columns from blocks (moved and turned) and from loose closed outlines; grids, tags and units', ()=>{
 const plan=buildPlan(readDxf(sample()));
 assert.equal(plan.units,'in');
 assert.equal(plan.elements.length,3,'two column blocks and one loose square');
 const boxes=plan.elements.map(e=>e.b.map(Math.round)).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 assert.deepEqual(boxes,[[-25,1975,25,2025],[975,-25,1025,25],[1975,-25,2025,25]]);
 assert.equal(plan.lines.struct.length,0,'the loose square became an element, not lines');
 assert.equal(plan.lines.grid.length,8,'two grid lines');
 const tags=plan.texts.filter(t=>t.k==='tag').map(t=>t.t);
 assert.deepEqual(tags,['C52-3051','SUW-01-06-0133','C52-3052','SUW-01-06-0134','C52-9999']);
 assert.deepEqual(plan.texts.filter(t=>t.k==='grid').map(t=>t.t),['A']);
 assert.equal(pathOf([1,2,3,4]),'M1 -2L3 -4','y turned for the screen');});

test('dxf plan: an open run of lines and a large outline stay lines', ()=>{
 const els=[];const rest=outlines([0,0,10,0, 10,0,10,10, 5000,0,5000,5000],els);
 assert.equal(els.length,0);assert.equal(rest.length,12);
 const big=[];outlines([0,0,4000,0,4000,0,4000,4000,4000,4000,0,4000,0,4000,0,0, 0,0,10,0],big);assert.equal(big.length,0,'larger than 1/20 of the plan');});

test('dxf plan: each element gets its row by the control number next to it, else by its mark; renamed marks follow the Excel', ()=>{
 const plan=buildPlan(readDxf(sample()));
 // The Excel renamed C52-3052 to C52-3052A since the plan was exported: the control number still finds it.
 const rows=[{mark:'C52-3051',controlNos:['SUW-01-06-0133']},{mark:'C52-3052A',controlNos:['SUW-01-06-0134']},{mark:'C52-9999',controlNos:['SUW-01-09-0001']},{mark:'X-1',controlNos:['FAB-1']}];
 const m=matchPlan(plan,rows),rowAt=(x,y)=>m.byElement[plan.elements.findIndex(e=>e.b[0]<=x&&x<=e.b[2]&&e.b[1]<=y&&y<=e.b[3])];
 assert.equal(rowAt(1000,0),0);assert.equal(rowAt(2000,0),1,'by control number, though the mark on the plan is the old one');
 assert.equal(rowAt(0,2000),2,'only a mark next to it');
 assert.equal(m.matched,3);assert.deepEqual(m.missing,[]);
 // A row is used once: two tags of the same control number do not colour two elements.
 const twice=matchPlan({...plan,texts:[...plan.texts,{t:'SUW-01-06-0133',x:2000,y:60,k:'tag'}]},rows);
 assert.equal(twice.byElement.filter(r=>r===0).length,1);});

test('dxf plan: an element exported twice on the same spot is one element, with its mark', ()=>{
 const once=sample(),twice=once.replace(mtext('S-BEAM-IDEN','C52-3051',1000,40).join('\n'),
  [[0,'INSERT',8,'S-BEAM',2,'COLUMN - PCC52',10,1000,20,0],mtext('S-BEAM-IDEN','C52-3051',1000,40)].flat(Infinity).join('\n'));
 assert.notEqual(twice,once);
 const plan=buildPlan(readDxf(twice));assert.equal(plan.elements.length,3,'not four');
 const m=matchPlan(plan,[{mark:'C52-3051',controlNos:['SUW-01-06-0133']},{mark:'C52-3052',controlNos:['SUW-01-06-0134']},{mark:'C52-9999',controlNos:[]}]);
 assert.equal(m.matched,3);assert.ok(m.byElement.every(r=>r>=0),'no empty outline to click');
 // The outline with more lines stays; a neighbour of another size is another element.
 const kept=onePerBox([{b:[0,0,40,460],s:[1,1,1,1]},{b:[0.1,0,40,460],s:[1,1,1,1,2,2,2,2]},{b:[0,0,36,68],s:[3,3,3,3]}]);
 assert.deepEqual(kept.map(e=>e.s.length),[8,4]);});

test('dxf plan: a girder with pockets (lines meeting by three) is an element; loose ends do not make one', ()=>{
 // 376 × 40 with one pocket in the upper edge, whose opening is also drawn: three lines meet at both its corners.
 const girder=[0,0,376,0, 376,0,376,40, 376,40,136,40, 136,40,136,32, 136,32,96,32, 96,32,96,40, 96,40,0,40, 0,40,0,0, 96,40,136,40];
 const els=[];assert.equal(outlines([...girder, 9000,0,9000,9000],els).length,4);
 assert.deepEqual(els.map(e=>e.b),[[0,0,376,40]]);
 // A loose end on it changes nothing; a star of three lines is no outline.
 const tail=[];outlines([...girder,376,40,400,60, 400,60,400,60, 9000,0,9000,9000],tail);assert.deepEqual(tail.map(e=>e.b),[[0,0,376,40]]);
 const star=[];outlines([0,0,10,0, 0,0,0,10, 0,0,-10,0, 5000,0,5000,5000],star);assert.equal(star.length,0);});

test('dxf plan: a mark with its control number is one tag; an outline inside a column is part of it', ()=>{
 const el=(x,y,w,h)=>({b:[x-w/2,y-h/2,x+w/2,y+h/2],s:[]}),tag=(t,x,y)=>({t,x,y,h:13,k:'tag'});
 const rows=[{mark:'RB-1',controlNos:['SUW-04-08-0001']},{mark:'RB-1',controlNos:['SUW-04-09-0002']},{mark:'C52-1',controlNos:['SUW-03-08-0003']}];
 const plan={bounds:[0,0,10000,5000],elements:[el(1000,1000,40,460),el(1150,1000,36,490),el(1500,1000,52,52),el(1500,1001,36,36)],
  texts:[tag('RB-1',990,1016),tag('SUW-04-08-0001',990,1000),tag('C52-1',1500,1056),tag('SUW-03-08-0003',1500,1040)]};
 const m=matchPlan(plan,rows);
 assert.equal(m.byElement[0],0);assert.equal(m.byElement[1],-1,'the beam without a tag does not get the number of another sector');
 assert.deepEqual([m.byElement[2],m.byElement[3]],[2,2],'a click on the column or on the section inside it opens the column');
 assert.deepEqual(m.part,[false,false,false,true]);assert.equal(m.matched,2);});

test('dxf plan: level names from the file names', ()=>{
 assert.equal(levelName('23533 Samsung Central_(r23) - Section - PLAN LEVEL 02A.dxf'),'LEVEL 02A');
 assert.equal(levelName('Roof plan.dxf'),'Roof plan');
 assert.equal(levelName('26535 - P2.dxf'),'P2');});

test('dxf plan: plans of a project folder, ~ folders skipped, paths from the browser checked', async()=>{
 const root=await mkdtemp(join(tmpdir(),'ceg-plans-'));
 try{const dir=join(root,'26545 Samsung');await mkdir(join(dir,'Temp Files','DXF'),{recursive:true});await mkdir(join(dir,'~Production'),{recursive:true});
  await writeFile(join(dir,'Temp Files','DXF','A - PLAN LEVEL 02.dxf'),sample());await writeFile(join(dir,'Temp Files','DXF','A - PLAN LEVEL 01.dxf'),sample());
  await writeFile(join(dir,'~Production','skip - PLAN LEVEL 09.dxf'),sample());await writeFile(join(dir,'notes.txt'),'x');
  assert.equal(await projectFolder(root,'26545'),dir);assert.equal(await projectFolder(root,'99999'),null);
  const list=await findPlans(dir);
  assert.deepEqual(list.map(p=>[p.level,p.path]),[['LEVEL 01','Temp Files/DXF/A - PLAN LEVEL 01.dxf'],['LEVEL 02','Temp Files/DXF/A - PLAN LEVEL 02.dxf']]);
  assert.equal(safePlanPath(dir,list[0].path),join(dir,'Temp Files','DXF','A - PLAN LEVEL 01.dxf'));
  for(const bad of ['../x.dxf','Temp Files/../../x.dxf','C:/x.dxf','/etc/x.dxf','notes.txt',''])assert.throws(()=>safePlanPath(dir,bad),/Not a plan/,bad);}
 finally{await rm(root,{recursive:true,force:true});}});

test('dxf plan: sectors come from the control numbers (ZONE-LEVEL-SECTOR-NUMBER), one box per sector', ()=>{
 assert.deepEqual(sectorOf('SUW-01-06-0133'),{key:'06',zone:'SUW'});assert.deepEqual(sectorOf('fab-02A-27-0012'),{key:'27',zone:'FAB'});
 assert.equal(sectorOf('T-003'),null);assert.equal(sectorOf(''),null);
 const plan={elements:[{b:[0,0,10,10]},{b:[100,0,110,10]},{b:[500,0,510,10]}],texts:[],bounds:[0,0,510,10]};
 const rows=[{mark:'A',controlNos:['SUW-01-06-0001']},{mark:'B',controlNos:['SUW-01-06-0002']},{mark:'C',controlNos:['FAB-01-26-0001']}];
 const s=planSectors(plan,{byElement:[0,1,2]},rows);
 assert.deepEqual(s.sectors.map(x=>[x.key,x.zones,x.els,x.b]),[['06',['SUW'],[0,1],[0,0,110,10]],['26',['FAB'],[2],[500,0,510,10]]]);
 assert.deepEqual(s.of,['06','06','26']);
 assert.deepEqual(planSectors(plan,{byElement:[-1,-1,-1]},rows).sectors,[],'no matched element, no sectors');});

test('dxf plan: comments kept on a plan — saved with who and where, taken off with the version shown, logged', async()=>{
 const s=await seedPeople(await newStore()),files=createElementFiles(s),code=(await s.catalog('live'))[0][0],plan='Temp/A - PLAN LEVEL 01.dxf';
 const n=await files.addPlanNote('live',{by:'you',code,plan,x:120000.5,y:64591.25,element:'C52-3051',body:'  Check the corbel @Master ',messageId:7});
 assert.deepEqual([n.x,n.y,n.element,n.body,n.messageId,n.by,n.version],[120000.5,64591.25,'C52-3051','Check the corbel @Master',7,'you',1]);
 await files.addPlanNote('live',{by:'master',code,plan:'Temp/A - PLAN LEVEL 02.dxf',x:1,y:2,body:'Other level'});
 assert.deepEqual((await files.planNotes('live',code,plan)).map(x=>x.body),['Check the corbel @Master'],'only the notes of that plan');
 await assert.rejects(files.addPlanNote('live',{by:'you',code,plan,x:1,y:2,body:'  '}),/Write a comment/);
 await assert.rejects(files.addPlanNote('live',{by:'you',code,plan:'x.pdf',x:1,y:2,body:'a'}),/Choose a plan/);
 await assert.rejects(files.addPlanNote('live',{by:'you',code,plan,x:'a',y:2,body:'a'}),/Choose a point/);
 await assert.rejects(files.addPlanNote('live',{by:'you',code:'00000',plan,x:1,y:2,body:'a'}),/Unknown project/);
 await assert.rejects(files.removePlanNote('live',{by:'master',code,id:n.id,version:0}),e=>e.status===409);
 await files.removePlanNote('live',{by:'master',code,id:n.id,version:1});
 assert.deepEqual(await files.planNotes('live',code,plan),[]);
 await assert.rejects(files.removePlanNote('live',{by:'master',code,id:n.id,version:2}),e=>e.status===404);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(r=>r.message).join('\n');
 assert.match(log,/you kept a comment on the plan “A - PLAN LEVEL 01\.dxf” at C52-3051: Check the corbel/);
 assert.match(log,/master took the comment of you off the plan/);});

test('dxf plan: every role may comment on a plan (as in the chat); other element changes keep their roles', ()=>{
 assert.equal(requiredRole('POST','/api/element-files/plan-note'),'Viewer');assert.equal(requiredRole('POST','/api/element-files/plan-note-remove'),'Viewer');
 assert.notEqual(requiredRole('POST','/api/element-files/upload'),'Viewer');
 assert.equal(requiredRole('POST','/api/element-files/move'),'Admin');});

test('dxf plan: the Plan tab colours by the list rows (one per control number) and its markup has no inline styles', async()=>{
 const {readFile}=await import('node:fs/promises');
 const list=await readFile(new URL('../public/elements.js',import.meta.url),'utf8'),view=await readFile(new URL('../public/plan-view.js',import.meta.url),'utf8');
 assert.match(list,/data-register-tab="plan" hidden/);assert.match(list,/createPlanView\(\{api,mount:planMount,code,getMode,rows:\(\)=>prodListRows\(true\),shown:shownKeys,tint:rowTint/);
 assert.doesNotMatch(view,/style="/,'CSP: geometry through el.style only');
 assert.match(view,/value="group" checked> Project chat/);assert.match(view,/value="dm"> Personal chat/);assert.match(view,/class="plan-keep" checked/);});

test('dxf plan: tags over an element or over each other move above or below it; others stay', ()=>{
 const t=(text,x,y,a=5)=>({t:text,x,y,h:10,a,k:'tag'}),col=[90,20,110,60];
 const out=spreadTags([t('C48-1518GL',100,50),t('C43-15236',104,50),t('FAB-03-29-0289',100,35),t('FAB-03-29-0256',104,35),t('C10-1',600,50),{t:'A',x:100,y:50,h:10,k:'grid'}],[col]);
 const box=o=>[o.x-o.t.length*3.4,o.y-5,o.x+o.t.length*3.4,o.y+5],hit=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
 for(const o of out.slice(0,4)){assert.ok(!hit(box(o),col),`${o.t} is off the column`);assert.equal(o.x,o.t.startsWith('C48')||o.t.endsWith('0289')?100:104,'x stays');}
 for(let a=0;a<4;a++)for(let b=a+1;b<4;b++)assert.ok(!hit(box(out[a]),box(out[b])),`${out[a].t} and ${out[b].t} do not overlap`);
 assert.ok(out[0].y>60&&out[1].y>60,'the marks go above');assert.ok(out[2].y<20&&out[3].y<20,'the control numbers go below');
 assert.deepEqual([out[4].x,out[4].y],[600,50],'a free tag is not moved');assert.deepEqual([out[5].x,out[5].y],[100,50],'grid names stay');
 const turned=spreadTags([{...t('X1',0,0),rot:90},{...t('X2',1,0),rot:90}],[[-5,-5,5,5]]);assert.deepEqual(turned.map(x=>x.y),[0,0]);});

test('dxf plan: a markup kept on a plan — shapes checked the same on both sides, saved with the pin, drawn as SVG', async()=>{
 assert.deepEqual(cleanShapes([{tool:'arrow',color:'#E53935',w:'2',a:[1,2],b:[3.456,4]},{tool:'script',a:[0,0]},{tool:'text',color:'red',a:[5,6],text:'x'.repeat(400),fs:12}]),
  [{tool:'arrow',color:'#e53935',w:2,a:[1,2],b:[3.46,4]},{tool:'text',color:'#e53935',w:1,a:[5,6],text:'x'.repeat(300),fs:12}]);
 assert.throws(()=>cleanShapes([{tool:'line',a:[1,'x'],b:[1,2]}]),/not valid/);assert.throws(()=>cleanShapes('x'),/not valid/);
 assert.throws(()=>cleanShapes(Array(201).fill({tool:'pen',pts:[[0,0],[1,1]]})),/200 at most/);
 assert.match(shapeSvg({tool:'text',color:'#111111',a:[0,0],text:'<b>',fs:10}),/&lt;b&gt;/);
 assert.match(shapeSvg({tool:'rect',color:'#1e88e5',w:2,a:[0,0],b:[-5,4]}),/x="-5" y="0" width="5" height="4"/);
 const s=await seedPeople(await newStore()),files=createElementFiles(s),code=(await s.catalog('live'))[0][0],plan='Temp/A - PLAN LEVEL 01.dxf';
 const n=await files.addPlanNote('live',{by:'you',code,plan,x:1,y:2,body:'',shapes:[{tool:'pen',color:'#43a047',w:3,pts:[[0,0],[5,5]]}]});
 assert.deepEqual([n.body,n.shapes],['',[{tool:'pen',color:'#43a047',w:3,pts:[[0,0],[5,5]]}]]);
 assert.deepEqual((await files.planNotes('live',code,plan))[0].shapes.length,1);
 const c=await files.addPlanNote('live',{by:'you',code,plan,x:1,y:2,body:'plain'});assert.deepEqual(c.shapes,[]);
 await assert.rejects(files.addPlanNote('live',{by:'you',code,plan,x:1,y:2,body:'',shapes:[]}),/Write a comment/);
 await assert.rejects(files.addPlanNote('live',{by:'you',code,plan,x:1,y:2,body:'a',shapes:[{tool:'line',a:[1],b:[1,2]}]}),e=>e.status===400);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='element-files' ORDER BY id")).map(r=>r.message).join('\n');
 assert.match(log,/you kept a markup \(1 mark\) on the plan “A - PLAN LEVEL 01\.dxf”/);});

test('dxf plan: the card has the note, the modeller and a chat comment; labels, sectors and the list filters wired', async()=>{
 const {readFile}=await import('node:fs/promises');
 const list=await readFile(new URL('../public/elements.js',import.meta.url),'utf8'),view=await readFile(new URL('../public/plan-view.js',import.meta.url),'utf8'),css=await readFile(new URL('../public/style.css',import.meta.url),'utf8');
 for(const x of ['data-card-note','data-card-assign','data-card-comment','plan-labels-menu','data-mk-post','Ctrl + click'])assert.ok(view.includes(x),x);
 assert.match(view,/e\.ctrlKey\|\|e\.metaKey\|\|e\.shiftKey/,'several sectors with Ctrl / Shift');
 assert.match(list,/saveNote:async\(r,text\)=>\{await api\('\/api\/chat\/element-note'/);assert.match(list,/key:'modeller',label:'Modeller'/);
 assert.match(css,/\.plan-card \.mention-list\{top:100%;bottom:auto\}/,'the @ list opens below the box, inside the card');
 assert.match(css,/\.plan-tagbox\{fill:#fff/,'marks sit in a framed box with a background');assert.match(css,/\.l-modeller\{border-color:#c9b8ef;background:#f2edfd/,'the modeller chip as in the list');});

test('sector numbers are small and sit above the box; labels stay next to their element',async()=>{
 const {sectorBox,labelSpot}=await import('../public/plan-view.js');
 // A long thin sector on a big plan: the number is not screen-sized and is not over the elements.
 const s=sectorBox([0,0,9000,300],[0,0,10000,6000]);assert.ok(s.fs<=10000/45+1e-9&&s.fs<=s.h*0.5+1e-9,'small');assert.ok(s.ty<s.y,'above the box');
 // Free right side → right of the element; right side taken → left; everything taken → still touching the element.
 assert.deepEqual(labelSpot([100,100,10,40],[50,20],[]),[113,100]);
 assert.deepEqual(labelSpot([100,100,10,40],[50,20],[[110,90,200,80]]),[47,100]);
 const crowd=[[0,0,1000,1000]],[x,y]=labelSpot([100,100,10,40],[50,20],crowd);
 assert.ok(x>=100-50-3&&x<=113&&y>=100-20-3&&y<=143,'never drifts away');
 const css=await (await import('node:fs/promises')).readFile(new URL('../public/style.css',import.meta.url),'utf8');
 assert.match(css,/\.plan-labels\.moving\{visibility:hidden\}/);
});
