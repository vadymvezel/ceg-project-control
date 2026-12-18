// The plates a structure is modelled with (PLATES VERSION\RG-1002.csv from Revit) against the project's plates list.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,utimesSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {newStore} from './fixtures.mjs';
import {readMarkPlates,comparePlates,createMarkPlatesReader} from '../mark-plates.mjs';
import {createElementFiles} from '../element-files.mjs';
import {auditOpen,auditFlagHtml,auditGroupHtml,auditHtml} from '../public/mark-audit.js';

const csv='\ufeffCONTROL_MARK,CEG_VERSION,Count,JOB USE\r\nD.S. D101A,,16,\r\nINX102,V2.0,30,Yes\r\nSFX600*,V8.0,1,Yes\r\nSIX550,V1.1,4,No\r\n';
const list=[{mark:'INX102',extra:{Version:'V2.0'}},{mark:'SFX600',extra:{Version:'V8.0'}},{mark:'SIX550',extra:{Version:'V1.2'}},{mark:'D.S. D101A',extra:{}}];

test('a plate in another version is an error; the star of reusable formwork and how a version is written are not',()=>{
 const plates=readMarkPlates(csv);assert.equal(plates.length,4);
 assert.deepEqual(comparePlates(plates,list),{bad:[{mark:'SIX550',model:'V1.1',list:'V1.2',count:4}],unlisted:[],same:2});
 const one=(version,v)=>comparePlates([{mark:'A1',version,count:1}],[{mark:'a1 ',extra:v==null?{}:{VERSION:v}}]);
 assert.equal(one('V2','2.0').same,1);assert.equal(one('V1.1','V1.10').bad.length,1,'1.1 is not 1.10');
 assert.equal(one('','V1.0').bad.length,1,'no version in the model');assert.deepEqual(one('V1.0',null),{bad:[],unlisted:['A1'],same:0},'nothing to compare with');
 assert.deepEqual(comparePlates([{mark:'B',version:'V1.0'},{mark:'B',version:'V1.0'},{mark:'B',version:'V2.0'}],[{mark:'B',extra:{Version:'V2.0'}}]).bad.length,1);
 assert.throws(()=>readMarkPlates('a,b\n1,2'),/CONTROL_MARK/);
});

const tree=()=>{const root=mkdtempSync(join(tmpdir(),'ceg-mp-')),put=(rel,text,ago=600)=>{const f=join(root,rel);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,text);const t=new Date(Date.now()-ago*1000);utimesSync(f,t,t);};return {root,put};};

test('the files are found beside the models; Void is left out, the newest file of a mark counts, a broken one says why',async()=>{
 const {root,put}=tree(),P='REVIT MODEL/xxxx_PRODUCT_(r2X)/';
 try{const read=createMarkPlatesReader({every:0});assert.equal((await read(null)).size,0);assert.equal((await read(root)).size,0,'no folder');
  put(P+'2_Beams PG/PLATES VERSION/RG-1002.csv',csv);put(P+'VOID/PLATES VERSION/RG-1.csv',csv);put(P+'2_Beams PG/PLATES VERSION/~$RG-2.csv',csv);put(P+'2_Beams PG/RG-3.csv',csv);
  put(P+'4_Columns/PLATES VERSION/C-1.csv','no');put(P+'PLATES VERSION/RG-9.csv',csv);
  let m=await read(root);assert.deepEqual([...m.keys()].sort(),['C1','RG1002','RG9']);assert.match(m.get('C1').error,/CONTROL_MARK/);assert.equal(m.get('RG1002').plates.length,4);
  put(P+'PLATES VERSION/RG-1002.csv',csv.replace('V1.1','V1.2'),60);m=await read(root);assert.equal(m.get('RG1002').plates[3].version,'V1.2');
  put(P+'PLATES VERSION/RG-1002.csv','CONTROL',0);assert.equal((await read(root)).get('RG1002').plates.length,4,'still being written');
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('a project: the error is on its structure and goes when the model is saved with the right plate',async()=>{
 const {root,put}=tree(),s=await newStore(),code='26545',f='26545 Samsung/REVIT MODEL/PRODUCT/2_Beams PG/PLATES VERSION/RG-1002.csv',at=new Date().toISOString();
 const add=(kind,rows)=>s.db.run("INSERT INTO element_files(code,kind,name,size,sha256,data,rows_json,row_count,columns_json,summary_json,sheet,status,uploaded_by,uploaded_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",code,kind,kind+'.xlsx',1,kind,'',JSON.stringify(rows),rows.length,'[]','{}','','active','you',at,1);
 try{put(f,csv);put('26545 Samsung/~Production/x.txt','');const files=createElementFiles(s,{projectsRoot:root});
  assert.deepEqual(await files.platesUsed(code),{},'no element list yet');
  await add('production',[{mark:'RG-1002',controlNo:'1'},{mark:'RG-1002',controlNo:'2'},{mark:'RG-1003',controlNo:'3'}]);await add('plates',list);
  const used=await files.platesUsed(code);assert.deepEqual(Object.keys(used),['RG-1002']);assert.deepEqual(used['RG-1002'].bad.map(b=>b.mark),['SIX550']);assert.equal(used['RG-1002'].list,'plates.xlsx');
  assert.deepEqual(await files.platesUsed(code,'RG1003'),{});
  put(f,csv.replace('V1.1','V1.2'),60);const later=createElementFiles(s,{projectsRoot:root});assert.deepEqual((await later.platesUsed(code,'RG1002'))['RG-1002'].bad,[]);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('the list and the card show it with the other audit remarks, escaped',()=>{
 const plates={file:'RG-1002.csv',folder:'F',at:'2026-12-17T15:21:00Z',list:'L.csv',bad:[{mark:'<b>X',model:'',list:'V2.0',count:4}],unlisted:['Z1'],same:3};
 assert.equal(auditOpen({open:1,plates:2}),3);assert.equal(auditOpen(undefined),0);
 assert.match(auditFlagHtml('RG-1',{open:0,total:0,plates:1}),/1 plate is in another version[^>]*>⚠ Audit: 1 open/);assert.match(auditGroupHtml('t',['RG-1'],{'RG-1':{open:1,plates:1}}),/2 open on 1 mark</);
 const html=auditHtml({checks:[],items:[],plates});assert.match(html,/No audit of this mark yet/);assert.match(html,/⚠ 1 to update/);assert.match(html,/without a version in the model/);assert.match(html,/Z1/);assert.doesNotMatch(html,/<b>X|style=/);
 const ok=auditHtml({checks:[],items:[],plates:{...plates,bad:[],unlisted:[]}});assert.match(ok,/<h4>Audit <span class="ma-count ma-pl ok" title="All 3 plates[^>]*>Plates ✓/);assert.doesNotMatch(ok,/Plate versions/,'nothing more when all match');
 assert.match(html,/Plates ⚠ 1</);assert.match(auditHtml({checks:[],items:[]}),/ma-pl none[^>]*>Plates –/);assert.doesNotMatch(auditHtml({checks:[],items:[]}),/Plate versions/);
 assert.match(auditHtml({checks:[{no:1,at:''}],items:[{id:1,text:'x'}],plates:{...plates,bad:[]}}),/<h4>Audit <span class="ma-count ma-pl ok"[^>]*>Plates ✓<\/span> <span class="ma-count">⚠ 1 open/);
});
