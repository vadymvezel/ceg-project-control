import test from 'node:test';
import assert from 'node:assert/strict';
import {filterTableProjects,sortTableProjects,parseRangeNumber,filterDay,viewColumns,emptyKey} from '../public/table-columns.js';
const project=(code,overrides={})=>({code,name:'Project '+code,manual:{clientOverride:'',erection:{Foundation:'Unknown',Horizontal:'Unknown',Vertical:'Unknown',Stairs:'Unknown'},masters:'Unknown',risk:'Unknown',expectedFinish:'',startOverride:'',...overrides.manual},auto:{...overrides.auto}});

test('hours and counts sort numerically in both directions with real zero before missing values',()=>{
 const projects=[project('A',{auto:{hours:{erection:0,production:60030,checking:0},modelers:2,tickets:{drawn:3}}}),project('B',{auto:{hours:{erection:0,production:59990,checking:0},modelers:12,tickets:{drawn:100}}}),project('C'),project('D',{auto:{hours:{erection:0,production:0,checking:0},modelers:0,tickets:{drawn:0}}})];
 assert.deepEqual(sortTableProjects(projects,{key:'productionHours',direction:'desc'}).map(p=>p.code),['A','B','D','C']);
 assert.deepEqual(sortTableProjects(projects,{key:'productionHours',direction:'asc'}).map(p=>p.code),['D','B','A','C']);
 assert.deepEqual(sortTableProjects(projects,{key:'modelers',direction:'desc'}).map(p=>p.code),['B','A','D','C']);
 assert.deepEqual(sortTableProjects(projects,{key:'drawn',direction:'desc'}).map(p=>p.code),['B','A','D','C']);
});

test('column filters combine with AND, selected statuses use OR and client overrides are searchable',()=>{
 const projects=[project('1',{manual:{clientOverride:'Tindall',erection:{Foundation:'Done'}},auto:{team:'Revit',hours:{production:30030,checking:0}}}),project('2',{manual:{clientOverride:'Tindall North',erection:{Foundation:'Checking'}},auto:{team:'Tekla',hours:{production:60000,checking:0}}}),project('3',{auto:{team:'Revit'}})];
 const filters={client:{query:'TINDALL'},Foundation:{values:['Done','Checking']},productionHours:{min:parseRangeNumber('500:30','hours'),max:60000}};
 assert.equal(filterTableProjects(projects,filters).length,2);assert.deepEqual(filterTableProjects(projects,{...filters,team:{values:['Revit']}}).map(p=>p.code),['1']);
 assert.deepEqual(filterTableProjects(projects,{client:{emptyOnly:true}}).map(p=>p.code),['3']);assert.equal(filterTableProjects(projects,{team:{values:[]}}).length,0);
 assert.deepEqual(filterTableProjects(projects,{Foundation:{values:[emptyKey]}}).map(p=>p.code),['3']);
});

test('date filters include endpoints, respect manual start dates and use Kyiv dates for updates',()=>{
 const projects=[project('1',{manual:{startOverride:'2026-11-18'},auto:{start:'2026-01-01',lastSynced:'2026-11-17T22:30:00Z'}}),project('2',{auto:{start:'2026-11-17',lastSynced:'2026-11-17T10:30:00Z'}}),project('3')];
 assert.equal(filterDay('2026-11-17T22:30:00Z','datetime'),'2026-11-18');
 assert.deepEqual(filterTableProjects(projects,{start:{from:'2026-11-18',to:'2026-11-18'}}).map(p=>p.code),['1']);
 assert.deepEqual(filterTableProjects(projects,{updated:{from:'2026-11-18',to:'2026-11-18'}}).map(p=>p.code),['1']);
});

test('hour ranges parse h:mm or decimal hours without confusing minutes with counts',()=>{
 assert.equal(parseRangeNumber('500:30','hours'),30030);assert.equal(parseRangeNumber('500.5','hours'),30030);assert.equal(parseRangeNumber('500,5','hours'),30030);assert.equal(parseRangeNumber('500','hours'),30000);assert.equal(parseRangeNumber('12','number'),12);assert.equal(parseRangeNumber('','hours'),null);
 assert.throws(()=>parseRangeNumber('1:90','hours'));assert.throws(()=>parseRangeNumber('-1','hours'));assert.throws(()=>parseRangeNumber('1.5','number'));
 assert.equal(viewColumns.all.length,19);assert.equal(viewColumns.overview.length,13);assert.equal(viewColumns.production.length,13);for(const [name,keys] of Object.entries(viewColumns))assert.equal(keys.includes('risk'),name==='compact');
});

test('the default list is newest first and project status remains filterable without a duplicate risk column',()=>{
 const values=[project('25596'),project('26520'),project('Z123'),project('26575')];assert.deepEqual(sortTableProjects(values).map(p=>p.code),['26575','26520','25596','Z123']);
 assert.equal(filterTableProjects([project('26520',{manual:{risk:'On hold'}}),project('26575',{manual:{risk:'On track'}})],{risk:{values:['On hold']}})[0].code,'26520');
});
