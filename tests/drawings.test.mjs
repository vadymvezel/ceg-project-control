// Drawing PDFs read from a project's ~Production folder (never written): folder name → status, Void skipped,
// mark found in the file name (Cyrillic lookalikes too), checker code, duplicates, and no path outside the folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {segmentStatus,folderStatus,markKey,checkerOf,productionFolder,scanDrawings,matchDrawings,safePdfPath} from '../drawings.mjs';
import {markHistories,isPlaceholderMark} from '../public/element-files.js';

test('a folder name gives the status; the deepest folder that says something wins; Void skips the file',()=>{
 assert.equal(segmentStatus('01 Drawn'),'drawn');assert.equal(segmentStatus('UKR Redmarks'),'ukr');assert.equal(segmentStatus('USA Redmarks'),'redmarks');
 assert.equal(segmentStatus('In USA'),'inusa');assert.equal(segmentStatus('JU 11-05'),'jobuse');assert.equal(segmentStatus('Job Use'),'jobuse');
 assert.equal(segmentStatus('On hold'),'onhold');assert.equal(segmentStatus('2-Beams PB DROP-IN'),null);
 assert.equal(folderStatus(['DT','Drawn','Ready']),'ready');assert.equal(folderStatus(['DT','Sent']),'folder');assert.equal(folderStatus(['DT','Void','Drawn']),null);assert.equal(folderStatus(['3-Columns_MASTERS','In USA']),null,'master sheets are not read');assert.equal(folderStatus(['Beams','Drawn','Masters']),null);
});

test('Sent to Tindall is In USA with its own label; not a duplicate of In USA, and nothing is moved there by the status switch',async()=>{
 const {sentFolder,drawnFile,stageFolder}=await import('../drawings.mjs'),{usaChecked}=await import('../public/element-columns.js');
 assert.equal(segmentStatus('Sent to Tindall'),'inusa');assert.equal(folderStatus(['2-Beams','Sent to Tindall']),'inusa');assert.equal(sentFolder(['2-Beams','Sent to Tindall','12-17']),true);
 assert.equal(segmentStatus('from Tindall'),null);assert.equal(folderStatus(['2-Beams','Sent to Tindall','Redmarks']),'redmarks');assert.equal(sentFolder(['2-Beams','Sent to Tindall','Redmarks']),false);assert.equal(folderStatus(['2-Beams','Sent to Tindall','Void']),null);
 const root=await mkdtemp(join(tmpdir(),'ceg-sent-'));
 try{const put=async(dir,name)=>{await mkdir(join(root,dir),{recursive:true});await writeFile(join(root,dir,name),'%PDF-1.4');};
  await put('B/Redmarks','RB-1.pdf');await put('B/Sent to Tindall','RB-1.pdf');await put('B/In USA','RB-2.pdf');await put('B/Sent to Tindall','RB-2.pdf');await put('B/In USA','RB-3.pdf');await put('B/Sent to Tindall','RB-4.pdf');await put('B/JU Beams','RB-4.pdf');
  const m=matchDrawings(['RB-1','RB-2','RB-3','RB-4'],await scanDrawings(root));
  assert.deepEqual(Object.values(m).map(p=>[p.status,p.label,p.duplicate]),[['inusa','Sent to Tindall',false],['inusa','Sent to Tindall',false],['inusa','In USA',false],['jobuse','Job use',false]]);
  assert.equal(drawnFile(m['RB-2'].locations).path,'B/In USA/RB-2.pdf','a copy that was sent does not tell who drew it');
  assert.equal(usaChecked(m['RB-1'],{checkedUsa:true}).label,'Sent to Tindall');assert.equal(usaChecked(m['RB-3'],{checkedUsa:true}).label,'USA checked');
 }finally{await rm(root,{recursive:true,force:true});}
 assert.equal(stageFolder(['B/Sent to Tindall'],'B','inusa'),null);assert.equal(stageFolder(['B/Sent to Tindall','B/Z In USA'],'B','inusa'),'Z In USA');
});

test('marks match file names by their letters and digits; Cyrillic lookalikes count; the checker is _O?? at the end',()=>{
 assert.equal(markKey('T-003'),'T003');assert.equal(markKey('С52-3064'),'C523064','a Cyrillic С reads as Latin C');
 assert.equal(checkerOf('26535_T-003_OOZ.pdf'),'OOZ');assert.equal(checkerOf('26535_T-003.pdf'),'');
});

test('scan, match, duplicates and safe paths in a temporary ~Production folder',async()=>{
 const root=await mkdtemp(join(tmpdir(),'ceg-drawings-'));
 try{
  const prod=join(root,'26535 Test Garage','~Production'),put=async(dir,name)=>{await mkdir(join(prod,dir),{recursive:true});await writeFile(join(prod,dir,name),'%PDF-1.4');};
  await put('DT/Drawn','26535_T-003_OVV.pdf');await put('DT/UKR Redmarks','26535_T-003_OOZ.pdf');await put('DT/Void','26535_T-004.pdf');
  await put('Walls/Drawn','W-12.pdf');await put('Walls/Drawn/Old','W-12.pdf');await put('DT','notes.txt');
  await put('Columns/Drawn','C-7.pdf');await put('Columns/Drawn copy','C-7.pdf');await put('Columns/Redmarks','C-1001_V3-krm.pdf');await put('Columns/Redmarks/from Tindall','C-1001 PRELIM.pdf');await put('Columns/JU Columns','C-1001_V1.pdf');await put('Columns/JU Columns','C-1001_V2.pdf');
  assert.equal(await productionFolder(root,'26535'),prod);assert.equal(await productionFolder(root,'99999'),null);
  const files=await scanDrawings(prod);
  assert.deepEqual(files.map(f=>f.path).filter(p=>!p.startsWith('Columns/')).sort(),['DT/Drawn/26535_T-003_OVV.pdf','DT/UKR Redmarks/26535_T-003_OOZ.pdf','Walls/Drawn/Old/W-12.pdf','Walls/Drawn/W-12.pdf'],'Void and non-PDF files are left out');
  const m=matchDrawings(['T-003','T-004','W-12','X-1','C-7','C-1001'],files);
  assert.equal(m['T-003'].status,'ukr');assert.equal(m['T-003'].checker,'OOZ');assert.equal(m['T-003'].locations.length,2);assert.equal(m['T-003'].duplicate,false,'two stages are not a duplicate');
  assert.equal(m['T-004'],undefined,'a voided drawing does not count');assert.equal(m['X-1'],undefined);
  assert.equal(m['C-7'].duplicate,true,'the same stage in two folders side by side is a duplicate');
  assert.equal(m['W-12'].duplicate,false,'a sub-folder of the same stage (Drawn/Old) is not a second place');
  assert.equal(m['C-1001'].duplicate,false,'Redmarks/from Tindall and revisions _V1 _V2 in one folder are not duplicates');assert.equal(m['C-1001'].status,'jobuse');
  assert.equal(safePdfPath(prod,'DT/Drawn/26535_T-003_OVV.pdf'),join(prod,'DT','Drawn','26535_T-003_OVV.pdf'));
  assert.throws(()=>safePdfPath(prod,'../../secret.pdf'),e=>e.status===400);assert.throws(()=>safePdfPath(prod,'DT/notes.txt'),e=>e.status===400);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('mark history: same control number, another mark, over the files; placeholders are left out',()=>{
 assert.equal(isPlaceholderMark('DT0'),true);assert.equal(isPlaceholderMark('С-ХХХ'),true);assert.equal(isPlaceholderMark('DT-138'),false);
 const h=markHistories([[{controlNo:'1',mark:'DT0'},{controlNo:'2',mark:'W-1'}],[{controlNo:'1',mark:'DT-138'},{controlNo:'2',mark:'W-1'}],[{controlNo:'1',mark:'T-001'}]]);
 assert.deepEqual(h,{1:['DT-138','T-001']});
});

test('a project is found in any of the project folders (In Progress, Finished, Sample, Hold), in their order',async()=>{
 const {projectRoots}=await import('../drawings.mjs');
 const base=await mkdtemp(join(tmpdir(),'ceg-roots-'));
 try{
  const progress=join(base,'01) Projects in Progress'),finished=join(base,'02) Finished Projects'),hold=join(base,'04) Hold Projects');
  await mkdir(join(progress,'26535 Pearl','~Production'),{recursive:true});await mkdir(join(finished,'19430 New Trails PG','~Production'),{recursive:true});
  await mkdir(join(hold,'26535 Pearl old','~Production'),{recursive:true});await mkdir(join(finished,'11111 No production'),{recursive:true});
  const roots=[progress,finished,join(base,'missing'),hold].join(';');
  assert.equal(await productionFolder(roots,'19430'),join(finished,'19430 New Trails PG','~Production'),'a finished project');
  assert.equal(await productionFolder(roots,'26535'),join(progress,'26535 Pearl','~Production'),'the first folder that has it wins');
  assert.equal(await productionFolder(roots,'11111'),null,'no ~Production');assert.equal(await productionFolder([hold],'26535'),join(hold,'26535 Pearl old','~Production'),'a list works too');
  assert.deepEqual(projectRoots(' a ; ;b'),['a','b']);
 }finally{await rm(base,{recursive:true,force:true});}
});

test('moving PDFs: folders to choose, a preview of each file, and no file is ever overwritten',async()=>{
 const {listFolders,planMoves,moveDrawing}=await import('../drawings.mjs');const {existsSync}=await import('node:fs');
 const root=await mkdtemp(join(tmpdir(),'ceg-move-'));
 try{
  const put=async(dir,name)=>{await mkdir(join(root,dir),{recursive:true});if(name)await writeFile(join(root,dir,name),'%PDF '+name);};
  await put('1-DTs/Drawn','T-001.pdf');await put('1-DTs/Drawn','T-002.pdf');await put('1-DTs/In USA','T-002.pdf');await put('9-Walls/Drawn','W-1.pdf');await put('9-Walls/Drawn/UKR Redmarks','');await put('1-DTs/Drawn/UKR Redmarks','');
  const f=await listFolders(root);assert.ok(f.targets.includes('In USA'));assert.ok(f.targets.includes('Drawn/UKR Redmarks'));assert.ok(f.folders.includes('9-Walls/Drawn'));
  const plan=planMoves(root,['1-DTs/Drawn/T-001.pdf','1-DTs/Drawn/T-002.pdf','9-Walls/Drawn/W-1.pdf','1-DTs/Drawn/T-009.pdf','../x.pdf','1-DTs/In USA/T-002.pdf'],'In USA');
  assert.deepEqual(plan.map(m=>m.status),['ok','exists','missing-folder','gone','invalid','same']);
  assert.equal(plan[0].to,'1-DTs/In USA/T-001.pdf');
  assert.throws(()=>planMoves(root,['1-DTs/Drawn/T-001.pdf'],'../..'),/Choose the folder/);
  await moveDrawing(root,'1-DTs/Drawn/T-001.pdf','1-DTs/In USA/T-001.pdf');
  assert.equal(existsSync(join(root,'1-DTs','In USA','T-001.pdf')),true);assert.equal(existsSync(join(root,'1-DTs','Drawn','T-001.pdf')),false);
  await assert.rejects(moveDrawing(root,'1-DTs/Drawn/T-002.pdf','1-DTs/In USA/T-002.pdf'),e=>e.code==='EEXIST');
  const {readFile}=await import('node:fs/promises');assert.equal(await readFile(join(root,'1-DTs','In USA','T-002.pdf'),'utf8'),'%PDF T-002.pdf');
  assert.equal(existsSync(join(root,'1-DTs','Drawn','T-002.pdf')),true,'the refused PDF stays where it was');
 }finally{await rm(root,{recursive:true,force:true});}
});

test('the status switch: each stage is a folder inside the element folder; replacing keeps the old PDF in Void',async()=>{
 const {listFolders,planMoves,stageFolder,replaceDrawing,asidePath}=await import('../drawings.mjs');const {existsSync}=await import('node:fs');const {readFile}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'ceg-stage-'));
 try{
  const put=async(dir,name,text)=>{await mkdir(join(root,dir),{recursive:true});if(name)await writeFile(join(root,dir,name),text||'%PDF '+name);};
  await put('1-DTs/Drawn','T-001.pdf');await put('1-DTs/Drawn','T-002.pdf','%PDF new');await put('1-DTs/Drawn/Ready');await put('1-DTs/Drawn/Void');await put('1-DTs/In USA','T-002.pdf','%PDF old');
  await put('1-DTs/JU DTs');await put('1-DTs/Drawn/UKR Redmarks');await put('9-Walls/Drawn','W-1.pdf');
  const {folders}=await listFolders(root);
  assert.deepEqual(['drawn','ready','inusa','jobuse'].map(s=>stageFolder(folders,'1-DTs',s)),['Drawn','Drawn/Ready','In USA','JU DTs']);
  assert.equal(stageFolder(folders,'9-Walls','inusa'),null,'no In USA folder in 9-Walls');
  const plan=planMoves(root,[{path:'1-DTs/Drawn/T-001.pdf',target:'stage:ready'},{path:'1-DTs/Drawn/T-002.pdf',target:'stage:inusa'},{path:'9-Walls/Drawn/W-1.pdf',target:'stage:inusa'}],null,{folders});
  assert.deepEqual(plan.map(m=>[m.status,m.to]),[['ok','1-DTs/Drawn/Ready/T-001.pdf'],['exists','1-DTs/In USA/T-002.pdf'],['missing-folder','']]);
  assert.ok(plan[1].fromInfo.size>0&&plan[1].toInfo.modified,'both files are described');
  assert.equal(planMoves(root,[{path:'1-DTs/Drawn/T-002.pdf',target:'stage:inusa',replace:true}],null,{folders})[0].status,'replace');
  assert.throws(()=>planMoves(root,[{path:'1-DTs/Drawn/T-001.pdf',target:'stage:void'}],null,{folders}),/Choose the status/);
  const aside=asidePath('1-DTs/In USA/T-002.pdf',new Date(2026,11,5,19,1));assert.equal(aside,'1-DTs/In USA/Void/T-002 (replaced 2026-12-05 1901).pdf');
  await replaceDrawing(root,'1-DTs/Drawn/T-002.pdf','1-DTs/In USA/T-002.pdf',aside);
  assert.equal(await readFile(join(root,'1-DTs','In USA','T-002.pdf'),'utf8'),'%PDF new');
  assert.equal(await readFile(join(root,...aside.split('/')),'utf8'),'%PDF old','the old one is kept in Void');
  assert.equal(existsSync(join(root,'1-DTs','Drawn','T-002.pdf')),false);
 }finally{await rm(root,{recursive:true,force:true});}
});
