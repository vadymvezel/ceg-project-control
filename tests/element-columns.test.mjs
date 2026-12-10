// Column filters of the element list (as in Product Schedule): Contains / Doesn't contain terms, (Blanks),
// the values list of a column with counts, and adding a value as a term.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTerms,matchesRule,filterByColumns,columnValues,addTerm,activeRule,blanks,containsLines,geometryExtras,submittalHeader,submittalList,rowsOfSubmittal} from '../public/element-columns.js';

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

test('category side list: categories with elements, in order, with drawn of total',async()=>{
 const {categoryNav}=await import('../public/element-columns.js');
 const cats=[{id:'a',name:'48x48 COLUMN'},{id:'b',name:'PG-01'},{id:'c',name:'Empty'}];
 const items=[{categoryId:'b',drawn:1},{categoryId:'a',drawn:1},{categoryId:'a',drawn:0},{categoryId:'b',drawn:null}];
 assert.deepEqual(categoryNav(cats,items),[{id:'a',name:'48x48 COLUMN',total:2,drawn:1},{id:'b',name:'PG-01',total:2,drawn:null}]);
 assert.deepEqual(categoryNav(cats,[]),[]);
});

test('extra Excel columns (TYPE next to Family, VOLUME) become columns of their own, in file order',async()=>{
 const {extraHeaders}=await import('../public/element-columns.js');
 assert.deepEqual(extraHeaders([{extra:{TYPE:'PCC48-B',VOLUME:'24.94'}},{extra:{}},{extra:{TYPE:'PCC40-A',NOTE:'x'}},{}]),['TYPE','VOLUME','NOTE']);
 assert.deepEqual(extraHeaders([]),[]);
});

test('Type → Mark tree: groups in natural order with their control numbers; modellers of a group; the TYPE column',async()=>{
 const {treeGroups,modellersOf,typeHeader,assignKey}=await import('../public/element-columns.js');
 const rows=[{mark:'RG-3500',type:'PG-10'},{mark:'RG-3084',type:'PG-2'},{mark:'RG-3500',type:'PG-10'},{mark:'RG-3505',type:'PG-10'}];
 const t=treeGroups(rows,r=>r.type);
 assert.deepEqual(t.map(g=>[g.name,g.rows.length,g.marks.map(m=>[m.name,m.rows.length])]),[['PG-2',1,[['RG-3084',1]]],['PG-10',3,[['RG-3500',2],['RG-3505',1]]]]);
 assert.deepEqual(treeGroups(rows,null).map(g=>g.name),['RG-3084','RG-3500','RG-3505']);
 assert.notEqual(t[1].marks[0].key,treeGroups(rows,null)[1].key,'a mark under a type has its own open/closed state');
 const as={'C-1':{to:'pol',toName:'Polina'},'C-2':{to:'kos',toName:'Kostiantyn'}};
 assert.deepEqual(modellersOf(['C-1','C-2','C-3'],as),{names:['Kostiantyn','Polina'],none:1});assert.deepEqual(modellersOf([],as),{names:[],none:0});
 assert.equal(typeHeader([{extra:{VOLUME:'1',TYPE:'PCC48-B'}}]),'TYPE');assert.equal(typeHeader([{extra:{VOLUME:'1'}}]),null);
 assert.equal(assignKey('RG-1','C-9'),'C-9');assert.equal(assignKey('RG-1',''),'mark:RG-1');
});

test('+ More: Contains lines are AND, terms in one line OR; empty lines are ignored',()=>{
 const rule={contains:'SUE-03 SUW-03',also:['-66- -67-',' '],excludes:'0750'};
 assert.deepEqual(containsLines(rule),[['sue-03','suw-03'],['-66-','-67-']]);
 assert.equal(matchesRule(['SUE-03-66-0747'],rule),true);assert.equal(matchesRule(['SUW-03-67-0101'],rule),true);
 assert.equal(matchesRule(['SUE-03-70-0800'],rule),false,'second line not met');assert.equal(matchesRule(['SUE-04-66-0747'],rule),false,'first line not met');
 assert.equal(matchesRule(['SUE-03-66-0750'],rule),false,"Doesn't contain still wins");
 assert.equal(activeRule({also:['x']}),true);assert.equal(activeRule({also:['  ']}),false);
 const rows=[{c:'FAB-01-28-1'},{c:'FAB-02-28-2'},{c:'FAB-01-30-3'}],valuesOf=(r)=>[r.c];
 assert.deepEqual(filterByColumns(rows,{c:{contains:'FAB-01',also:['-28-']}},valuesOf).map(r=>r.c),['FAB-01-28-1']);
});

test('VOLUME belongs with the geometry columns',()=>{
 assert.deepEqual(geometryExtras(['TYPE','VOLUME','Volume (cu yd)','vol','PID']),['x:VOLUME','x:vol']);
});

test('submittals: the SUBMITTAL column, each one with its marks and control numbers, natural order, none last',()=>{
 const rows=[{mark:'C48-1001',extra:{Submittal:'FAB SUB#10'}},{mark:'C48-1001',extra:{Submittal:'FAB SUB#2'}},{mark:'C48-1042',extra:{Submittal:'FAB SUB#2'}},{mark:'RLB-1',extra:{TYPE:'X'}}];
 assert.equal(submittalHeader(rows),'Submittal');assert.equal(submittalHeader([{extra:{'Submittals ':'x'}}]),'Submittals ');assert.equal(submittalHeader([{extra:{TYPE:'x'}}]),null);
 for(const h of ['Submittal #','SUBMITTAL NO.','Submittal Package','SUB','Sub #','SUB WORK'])assert.equal(submittalHeader([{extra:{[h]:'x'}}]),h,h);
 assert.equal(submittalHeader([{extra:{SUBTYPE:'x'}}]),null,'not every SUB…');assert.equal(submittalHeader([{extra:{Submitted:'x'}}]),null,'a Submitted date is not the submittal');
 assert.deepEqual(submittalList(rows,'Submittal'),[{value:'FAB SUB#2',rows:2,marks:2},{value:'FAB SUB#10',rows:1,marks:1},{value:'',rows:1,marks:1}]);
 assert.deepEqual(rowsOfSubmittal(rows,'Submittal','FAB SUB#2').map(r=>r.mark),['C48-1001','C48-1042']);
 assert.deepEqual(rowsOfSubmittal(rows,'Submittal','').map(r=>r.mark),['RLB-1'],'no submittal');
 assert.equal(rowsOfSubmittal(rows,'Submittal',null).length,4,'all');
 assert.deepEqual(rowsOfSubmittal(rows,'Submittal',['FAB SUB#10','']).map(r=>r.mark),['C48-1001','RLB-1'],'several together');
 assert.equal(rowsOfSubmittal(rows,'Submittal',[]).length,4,'none chosen: all');
});

test('column order: yours first, new columns after, fixed ones (Mark) stay in place',async()=>{
 const {orderColumns}=await import('../public/element-columns.js');
 const cols=[{key:'mark',fixed:true},{key:'controlNo'},{key:'schedule'},{key:'qty'},{key:'stage'}];
 assert.deepEqual(orderColumns(cols,['stage','controlNo']).map(c=>c.key),['mark','stage','controlNo','schedule','qty']);
 assert.deepEqual(orderColumns(cols,[]).map(c=>c.key),cols.map(c=>c.key));
 assert.deepEqual(orderColumns(cols,['mark','gone','qty']).map(c=>c.key),['mark','qty','controlNo','schedule','stage'],'a key no longer there is ignored');
});

test('groups of control numbers: their leading letters, in the order the Excel lists them',async()=>{
 const {controlGroup,controlGroups}=await import('../public/element-columns.js');
 assert.equal(controlGroup('FAB-01-29-0524'),'FAB');assert.equal(controlGroup(' sue-02a-10-1 '),'SUE');assert.equal(controlGroup('SUW04-12'),'SUW');
 assert.equal(controlGroup('0524'),'');assert.equal(controlGroup(''),'');
 const g=controlGroups([{controlNo:'SUE-01-1'},{controlNo:'FAB-01-2'},{controlNo:'SUE-02-3'},{controlNo:''}]);
 assert.deepEqual(g.map(x=>[x.name,x.rows.length]),[['SUE',2],['FAB',1]]);
});

test('a submittal in its group table is shown without the group name',async()=>{
 const {submittalShort}=await import('../public/element-columns.js');
 assert.equal(submittalShort('FAB SUB#1','FAB'),'SUB#1');assert.equal(submittalShort('SUE-SUB#2','SUE'),'SUB#2');
 assert.equal(submittalShort('SUW SUB#3','FAB'),'SUW SUB#3');assert.equal(submittalShort('FAB','FAB'),'FAB');assert.equal(submittalShort('','FAB'),'');
});
