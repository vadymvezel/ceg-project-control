import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {newStore} from './fixtures.mjs';
import {numbersIn,numberKey,createNumberReader,readInWorker} from '../pdf-numbers.mjs';
import {statusByNumber,matchDrawings} from '../drawings.mjs';
import {rowPdf,groupPdf} from '../public/element-columns.js';

// A small real PDF with the given lines of text, one page each.
function pdfOf(pages){
 const objs=['<</Type/Catalog/Pages 2 0 R>>',`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_,i)=>`${4+i*2} 0 R`).join(' ')}]>>`,'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
 pages.forEach((lines,i)=>{const s=`BT /F1 10 Tf 20 180 Td ${lines.map(l=>`(${l}) Tj 0 -14 Td`).join(' ')} ET`;
  objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5+i*2} 0 R>>`,`<</Length ${s.length}>>stream\n${s}\nendstream`);});
 let out='%PDF-1.4\n';const at=objs.map((o,i)=>{const p=out.length;out+=`${i+1} 0 obj${o}endobj\n`;return p;}),x=out.length;
 return Buffer.from(out+`xref\n0 ${objs.length+1}\n0000000000 65535 f \n${at.map(p=>String(p).padStart(10,'0')+' 00000 n \n').join('')}trailer<</Size ${objs.length+1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`,'latin1');
}
const file=(path,status,modified='2026-12-01',checker='')=>({path,name:path.split('/').pop(),dir:path.split('/').slice(0,-1).join('/'),category:path.split('/')[0],status,modified,size:5,checker,keys:new Set([path.split('/').pop().replace(/\.pdf$/,'').split('_')[0].replace(/-/g,'')])});

test('control numbers in the text of a PDF, compared without leading zeros',()=>{
 assert.deepEqual(numbersIn('PIDS:SUE-03-68-0612 PIDS:SUE-03-68-0612\nFAB-03-28-02115 12/3/2026 SUE SUB#1 AB-1-2'),['FAB-03-28-02115','SUE-03-68-0612']);
 assert.deepEqual(numbersIn('SUW-02A-08-01504 PIDS:SUW-02P-08-01716 ABCDE-02A-08-01504 SUW-02AB-08-01504'),['SUW-02A-08-01504','SUW-02P-08-01716'],'a level with a letter');
 assert.equal(numberKey('SUW-03-09-01128'),numberKey(' suw-03-09-1128'));assert.notEqual(numberKey('SUW-03-09-01128'),numberKey('SUW-03-08-01128'));
});

test('real PDFs are read in a worker; a broken one gives null',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-pids-')),got={};
 writeFileSync(join(dir,'a.pdf'),pdfOf([['ERECTION'],['PIDS:SUE-03-68-0612','PIDS:SUE-03-68-0613']]));writeFileSync(join(dir,'b.pdf'),'not a pdf');writeFileSync(join(dir,'c.pdf'),pdfOf([['RB-5004']]));
 await readInWorker(['a','b','c'].map(n=>({path:n,full:join(dir,n+'.pdf')})),(p,n)=>{got[p]=n;});
 assert.deepEqual(got,{a:['SUE-03-68-0612','SUE-03-68-0613'],b:null,c:[]});
});

test('a file is read once and again only when it changed; kept in the database',async()=>{
 const store=await newStore(),asked=[],read=async(files,on)=>{for(const f of files){asked.push(f.path);on(f.path,f.path==='bad.pdf'?null:['SUE-03-68-0612']);}};
 const files=[{path:'x/a.pdf',size:5,modified:'m1'},{path:'bad.pdf',size:1,modified:'m1'}],reader=createNumberReader(store,{read});
 assert.deepEqual(await reader('26545','/d',files),{byPath:{'x/a.pdf':['SUE-03-68-0612']},pending:0});await reader('26545','/d',files);assert.deepEqual(asked,['x/a.pdf','bad.pdf'],'a broken file is not asked again at once');
 const after=createNumberReader(store,{read});await after('26545','/d',[files[0]]);assert.equal(asked.length,2,'known after a restart');
 await after('26545','/d',[{...files[0],modified:'m2'}]);assert.equal(asked.length,3);
 await store.db.run("UPDATE pdf_numbers SET modified='m2' WHERE path='x/a.pdf'");await createNumberReader(store,{read})('26545','/d',[{...files[0],modified:'m2'}]);assert.equal(asked.length,4,'read by an older reader: read again');
 let go;const slow=createNumberReader(store,{wait:20,read:(f,on)=>new Promise(r=>{go=()=>{on('n.pdf',[]);r();};})});
 assert.deepEqual(await slow('26545','/d',[{path:'n.pdf',size:1,modified:'m'}]),{byPath:{},pending:1},'the page does not wait for a long reading');go();await store.db.close();
});

test('status by control number: in the PDF, not in it, in the PDF of another mark; by file name without numbers',()=>{
 const rows=[['C-1','S-01-01-0001'],['C-1','S-01-01-0002'],['C-1','S-01-01-0003'],['C-2','S-01-01-0004'],['C-3','S-01-01-0005'],['C-4','S-01-01-0006'],['C-1','']].map(([mark,controlNo])=>({mark,controlNo}));
 const files=[file('Col/Drawn/C-1.pdf','drawn','2026-12-01'),file('Col/In USA/C-1.pdf','inusa','2026-12-05'),file('Col/Drawn/C-2.pdf','drawn'),file('Col/Drawn/C-4.pdf','drawn')],pdf=matchDrawings(rows.map(r=>r.mark),files);
 const n=(no)=>'S-01-01-'+no,byPath={'Col/Drawn/C-1.pdf':[n('0001'),n('0002')],'Col/In USA/C-1.pdf':[n('00001'),n('0004')],'Col/Drawn/C-2.pdf':[]};
 const out=statusByNumber(rows,pdf,byPath);
 assert.equal(out[0],null,'in every PDF of its mark: nothing differs');
 assert.deepEqual(out[1].pdfNo,{status:'drawn',label:'Drawn',checker:'',paths:['Col/Drawn/C-1.pdf']},'only the older one covers it');
 assert.equal(out[2].pdfNo.status,'notinpdf');assert.deepEqual(out[3],{pdfIn:['C-1']},'its own PDF lists no numbers, so it keeps its status');
 assert.equal(out[4],null,'no PDF');assert.equal(out[5],null,'a PDF not read yet changes nothing');assert.equal(out[6],null);
 const row=i=>({...rows[i],pdf:pdf[rows[i].mark],...out[i]}),p=[0,1,2].map(i=>rowPdf(row(i)));
 assert.deepEqual(p.map(x=>x.label),['In USA','Drawn','Not in PDF']);assert.equal(p[1].locations.length,2,'the tools still see every PDF of the mark');assert.equal(p[1].own.length,1);
 const g=groupPdf(pdf['C-1'],p.map(pdf=>({pdf})));assert.deepEqual([g.label,g.part,g.of],['In USA',1,3]);assert.equal(groupPdf(pdf['C-1'],[{pdf:p[0]}]),pdf['C-1']);
});
