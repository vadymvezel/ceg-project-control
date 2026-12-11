// Who drew a mark nobody was assigned: the Windows owner of its drawn PDF. Shown in the Modeller column as "PDF",
// never stored as an assignment, never in Tickets.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ownerLogin,createOwnerReader} from '../pdf-owners.mjs';
import {drawnFile} from '../drawings.mjs';
import {modellersWithPdf} from '../public/element-columns.js';
import {newStore,seedPeople} from './fixtures.mjs';
import {createElementFiles} from '../element-files.mjs';
import {createPeople} from '../people.mjs';
import {crc32,deflateRawSync} from 'node:zlib';

test('owner names: a domain login, never a group or a system account',()=>{
 assert.equal(ownerLogin('CEG-UKR\\OSM'),'ceg-ukr\\osm');
 for(const x of ['BUILTIN\\Administrators','NT AUTHORITY\\SYSTEM','CEG-UKR\\Domain Admins','OSM','',null,'S-1-5-21-1'])assert.equal(ownerLogin(x),'',String(x));
});

test('the drawn PDF: not a checker copy, the earliest stage first (a folder without a stage last), then the oldest',()=>{
 const l=(status,path,modified,checker='')=>({status,path,modified,checker});
 assert.equal(drawnFile([l('ukr','A/Drawn/UKR Redmarks/X_OOZ.pdf','2026-01-01','OOZ'),l('redmarks','A/Redmarks/X.pdf','2026-01-02'),l('inusa','A/In USA/X.pdf','2026-03-01'),l('drawn','A/Drawn/X.pdf','2026-04-01')]).path,'A/Drawn/X.pdf');
 assert.equal(drawnFile([l('jobuse','A/JU/X.pdf','2026-02-01'),l('inusa','A/In USA/X.pdf','2026-03-01')]).path,'A/In USA/X.pdf');
 assert.equal(drawnFile([l('folder','A/Sent to Tindall/26445_X.pdf','2026-01-01'),l('ready','A/Drawn/Ready/X.pdf','2026-05-01')]).path,'A/Drawn/Ready/X.pdf');
 assert.equal(drawnFile([l('ukr','A/Drawn/UKR Redmarks/X_OOZ.pdf','2026-01-01','OOZ')]),null);
});

test('owners are read once per file and time; a slow first read returns what is known and finishes later',async()=>{
 let calls=0;const read=async paths=>{calls++;await new Promise(r=>setTimeout(r,30));return Object.fromEntries(paths.map(p=>[p,'CEG-UKR\\OSM']));};
 const owners=createOwnerReader({read,wait:5});
 const files=[{full:'a.pdf',modified:'1'},{full:'b.pdf',modified:'1'}];
 assert.deepEqual(await owners(files),{},'nothing known yet after the short wait');
 await new Promise(r=>setTimeout(r,60));
 assert.deepEqual(await owners(files),{'a.pdf':'ceg-ukr\\osm','b.pdf':'ceg-ukr\\osm'});assert.equal(calls,1);
 await owners([{full:'a.pdf',modified:'2'}]);await new Promise(r=>setTimeout(r,60));assert.equal(calls,2,'a changed file is asked again');
});

test('the Modeller column: assigned people, else who saved the PDF; the rest free',()=>{
 const as={'C-1':{to:'omk',toName:'Mariia'}};
 const rows=[{keys:['C-1'],pdf:{drawnBy:{login:'OSM',name:'Oleh'}}},{keys:['C-2'],pdf:{drawnBy:{login:'OSM',name:'Oleh'}}},{keys:['C-3'],pdf:{drawnBy:{login:'OKK',name:null}}},{keys:['C-4'],pdf:null}];
 assert.deepEqual(modellersWithPdf(rows,as),{names:['Mariia'],pdf:['OKK','Oleh'],none:1});
 assert.deepEqual(modellersWithPdf([rows[1]],as),{names:[],pdf:['Oleh'],none:0});
});

// A one-sheet .xlsx for the Production Excel.
const makeXlsx=rows=>{const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
 const col=i=>String.fromCharCode(65+i),sheet=`<?xml version="1.0"?><worksheet><sheetData>${rows.map((r,i)=>`<row r="${i+1}">${r.map((v,j)=>`<c r="${col(j)}${i+1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
 const files={'[Content_Types].xml':'<?xml version="1.0"?><Types/>','xl/workbook.xml':'<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':sheet};
 const parts=[],central=[];let offset=0;
 for(const [name,text] of Object.entries(files)){const data=Buffer.from(text),comp=deflateRawSync(data),n=Buffer.from(name),h=Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(8,8);h.writeUInt32LE(crc32(data),14);h.writeUInt32LE(comp.length,18);h.writeUInt32LE(data.length,22);h.writeUInt16LE(n.length,26);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);c.writeUInt32LE(crc32(data),16);c.writeUInt32LE(comp.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
  parts.push(h,n,comp);central.push(c,n);offset+=30+n.length+comp.length;}
 const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(central.length/2,8);end.writeUInt16LE(central.length/2,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...parts,cd,end]).toString('base64');};

test('register: a mark nobody was assigned shows who saved its drawn PDF; nothing is assigned and Tickets stay empty',async t=>{
 const s=await seedPeople(await newStore()),code=(await s.catalog('live'))[0]?.[0];if(!code)return t.skip('no project in the fixture catalog');
 const people=createPeople(s),you=(await people.list()).find(p=>p.name==='You').id;
 await people.ensure({account:'windows:ceg-ukr\\osm',name:'Oleh Modeller'});
 const root=await mkdtemp(join(tmpdir(),'ceg-owner-'));
 try{
  const dir=join(root,`${code} Test`,'~Production','PG');await mkdir(join(dir,'Drawn','UKR Redmarks'),{recursive:true});
  await writeFile(join(dir,'Drawn','RG-3500.pdf'),'%PDF');await writeFile(join(dir,'Drawn','UKR Redmarks','RG-3500_OOZ.pdf'),'%PDF');await writeFile(join(dir,'Drawn','RG-3084.pdf'),'%PDF');
  const asked=[];const owners=async files=>{asked.push(...files.map(f=>f.full));return Object.fromEntries(files.map(f=>[f.full,f.full.includes('3084')?'ceg-ukr\\okk':'ceg-ukr\\osm']));};
  const files=createElementFiles(s,{projectsRoot:root,people,owners});
  const rows=[['Family','TYPE','CONTROL_MARK','CONTROL_NUMBER'],['PG','PG-02','RG-3500','C-1'],['PG','PG-02','RG-3084','C-3']];
  await files.upload('live',{by:you,code,kind:'production',name:'p.xlsx',data:makeXlsx(rows)});
  const reg=await files.register('live',code),by=Object.fromEntries(reg.rows.map(r=>[r.mark,r.pdf?.drawnBy]));
  assert.deepEqual(by['RG-3500'],{login:'OSM',id:(await people.byAccount('windows:ceg-ukr\\osm')).id,name:'Oleh Modeller'});
  assert.deepEqual(by['RG-3084'],{login:'OKK',id:null,name:null},'an account that never signed in shows its login');
  assert.equal(asked.some(p=>p.includes('UKR Redmarks')),false,'the checker copy is not asked');
  assert.deepEqual(reg.assignments,{},'nothing is assigned');
  assert.deepEqual((await files.tickets('live',(await people.byAccount('windows:ceg-ukr\\osm')).id)).tickets,[],'not in Tickets');
 }finally{await rm(root,{recursive:true,force:true});}
});

test('the list shows the PDF modeller apart and does not put it in Tickets',async()=>{
 const src=await readFile(new URL('../public/elements.js',import.meta.url),'utf8'),css=await readFile(new URL('../public/style.css',import.meta.url),'utf8');
 assert.match(src,/m=modellersWithPdf\(rows,assignments\)/);assert.match(src,/' from-pdf'/);assert.match(css,/\.modeller-cell\.from-pdf\{/);
});
