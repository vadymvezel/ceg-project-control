// Column filters of the element list (as in Product Schedule): Contains / Doesn't contain terms, (Blanks),
// the values list of a column with counts, and adding a value as a term.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTerms,matchesRule,filterByColumns,columnValues,addTerm,activeRule,blanks} from '../public/element-columns.js';

test('terms are split by spaces, "quoted" phrases stay whole, case is ignored',()=>{
 assert.deepEqual(parseTerms('T-0 dt  "UKR checked" t-0'),['t-0','dt','ukr checked']);
 assert.deepEqual(parseTerms(''),[]);assert.equal(activeRule({contains:'  '}),false);assert.equal(activeRule({excludes:'x'}),true);
});

test('a cell passes with any Contains term and no Doesn\'t contain term; (blanks) is an empty cell',()=>{
 assert.equal(matchesRule(['T-003'],{contains:'t-00 w-'}),true);
 assert.equal(matchesRule(['W-12'],{contains:'t-'}),false);
 assert.equal(matchesRule(['T-003'],{contains:'t-',excludes:'003'}),false);
 assert.equal(matchesRule(['4','5'],{contains:'5'}),true,'any value of a grouped cell');
 assert.equal(matchesRule([],{contains:blanks}),true);assert.equal(matchesRule([''],{excludes:blanks}),false);assert.equal(matchesRule(['x'],{excludes:blanks}),true);
 assert.equal(matchesRule(['x'],{}),true);
});

const rows=[{mark:'T-10',pdf:'Drawn'},{mark:'T-2',pdf:'In USA'},{mark:'W-1',pdf:''},{mark:'T-2',pdf:'Drawn'}];
const valuesOf=(r,k)=>[r[k]];

test('filters of several columns all apply; the column being edited can be left out for its own values',()=>{
 const f={mark:{contains:'t-'},pdf:{contains:'drawn'}};
 assert.deepEqual(filterByColumns(rows,f,valuesOf).map(r=>r.mark),['T-10','T-2']);
 assert.equal(filterByColumns(rows,f,valuesOf,'pdf').length,3);
 assert.equal(filterByColumns(rows,{},valuesOf),rows);
});

test('the values list counts each value, sorts T-2 before T-10, puts (blanks) first and dims what the rule drops',()=>{
 assert.deepEqual(columnValues(rows,'mark',valuesOf).map(v=>[v.value,v.count]),[['T-2',2],['T-10',1],['W-1',1]]);
 const pdf=columnValues(rows,'pdf',valuesOf,{excludes:'usa'});
 assert.deepEqual(pdf.map(v=>[v.value,v.count,v.isMatch]),[[blanks,1,true],['Drawn',2,true],['In USA',1,false]]);
});

test('a picked value is added once; a value with a space is quoted',()=>{
 assert.equal(addTerm('','T-2'),'T-2');assert.equal(addTerm('T-2','t-2'),'T-2');assert.equal(addTerm('T-2','In USA'),'T-2 "In USA"');
});

test('sorting: largest first, then smallest first, then off; numbers and marks in natural order; empty cells last',async()=>{
 const {sortRows,nextSort}=await import('../public/element-columns.js');
 const list=[{v:'9'},{v:''},{v:'10'},{v:'2'}],get=(r)=>r.v;
 assert.deepEqual(sortRows(list,'v','desc',get).map(get),['10','9','2','']);
 assert.deepEqual(sortRows(list,'v','asc',get).map(get),['2','9','10','']);
 assert.deepEqual(sortRows([{v:'T-10'},{v:'T-2'}],'v','asc',get).map(get),['T-2','T-10']);
 assert.equal(sortRows(list,null,'desc',get),list);
 let s={key:null,dir:'desc'};s=nextSort(s,'total');assert.deepEqual(s,{key:'total',dir:'desc'});s=nextSort(s,'total');assert.equal(s.dir,'asc');s=nextSort(s,'total');assert.equal(s.key,null);
 assert.deepEqual(nextSort({key:'total',dir:'asc'},'drawn'),{key:'drawn',dir:'desc'});
});

test('file location: only the last folder, once per folder, the folder with the freshest PDF first',async()=>{
 const {folderLocations}=await import('../public/element-columns.js');
 const f=folderLocations([{dir:'9-Shear Walls/Drawn',path:'a',modified:'2026-11-01'},{dir:'9-Shear Walls/Ready',path:'b',modified:'2026-12-01'},{dir:'9-Shear Walls/Ready',path:'c',modified:'2026-12-03'},{dir:'',path:'d',modified:''}]);
 assert.deepEqual(f.map(x=>[x.folder,x.file.path,x.count]),[['Ready','c',2],['Drawn','a',1],['~Production','d',1]]);
 assert.deepEqual(folderLocations([]),[]);
});

test('file location leaves redmarks out (UKR Redmarks, USA Redmarks), only the construction drawings stay',async()=>{
 const {folderLocations,isRedmark}=await import('../public/element-columns.js');
 const f=folderLocations([{dir:'9-Shear Walls/Drawn',path:'a',modified:'2026-11-01'},{dir:'9-Shear Walls/Redmarks',path:'b',modified:'2026-12-03'},{dir:'9-Shear Walls/Drawn/UKR Redmarks',path:'c',modified:'2026-12-04'},{dir:'9-Shear Walls/In USA',path:'d',modified:'2026-11-20'}]);
 assert.deepEqual(f.map(x=>x.folder),['In USA','Drawn']);
 assert.equal(isRedmark({dir:'USA Red-marks'}),true);assert.equal(isRedmark({dir:'Drawn'}),false);
 assert.deepEqual(folderLocations([{dir:'X/Redmarks',path:'b'}]),[]);
});
