// Sheets: filters above the columns and Fill from Production (public/sheets.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {rowMatches,fillFromRows,fillHeadings} from '../public/sheets.js';

test('filters: every filled filter must find one of its words in its column, ignoring case',()=>{
 const row=['C52-5009','SUE-01-66-0748','PCC52-A','Drawn'],v=c=>row[c];
 assert.equal(rowMatches(v,{}),true);assert.equal(rowMatches(v,{3:'drawn'}),true);
 assert.equal(rowMatches(v,{3:'not'}),false);assert.equal(rowMatches(v,{1:'sue-02 sue-01',3:'  '}),true,'words: any of them; blank filter ignored');
 assert.equal(rowMatches(v,{1:'SUE-01',2:'PCC48'}),false,'columns: all of them');
 assert.equal(rowMatches(c=>['','','','Not drawn'][c],{3:'=drawn'}),false,'=: the whole cell');assert.equal(rowMatches(v,{3:'=drawn'}),true);
 assert.equal(rowMatches(c=>['','','','Not drawn'][c],{3:'-not'}),false,'-: left out');assert.equal(rowMatches(v,{3:'-not'}),true);
 assert.equal(rowMatches(v,{1:'sue -0748'}),false);
});

test('fill from Production: headings, new control numbers below, known ones keep their row and notes, nothing removed',()=>{
 const grid=new Map(),set=(r,c,v)=>grid.set(r+':'+c,v),get=(r,c)=>grid.get(r+':'+c);
 const first=fillFromRows(get,0,-1,[{mark:'C52-5009',controlNo:'SUE-01-66-0748',type:'PCC52-A',stage:'Not drawn'},{mark:'C52-5010',controlNo:'SUE-01-66-0749',type:'PCC52-A',stage:'Not drawn'},{mark:'X',controlNo:'sue-01-66-0748 ',type:'',stage:''}]);
 assert.deepEqual([first.added,first.updated,first.gone],[2,0,0],'a repeated control number once');
 for(const x of first.cells)set(x.r,x.c,x.v);
 assert.deepEqual(fillHeadings.map((_,c)=>get(0,c)),['Mark','Control No','Type','Stage']);
 assert.deepEqual([0,1,2,3].map(c=>get(2,c)),['C52-5010','SUE-01-66-0749','PCC52-A','Not drawn']);
 set(1,4,'check the pocket');set(3,4,'free note');
 const again=fillFromRows(get,3,4,[{mark:'C52-5011',controlNo:'SUE-01-66-0752',type:'PCC52-A',stage:'Not drawn'},{mark:'C52-5009',controlNo:'SUE-01-66-0748',type:'PCC52-A',stage:'Drawn'}]);
 assert.deepEqual([again.added,again.updated,again.gone],[1,1,1]);
 assert.deepEqual(again.cells,[{r:4,c:0,v:'C52-5011'},{r:4,c:1,v:'SUE-01-66-0752'},{r:4,c:2,v:'PCC52-A'},{r:4,c:3,v:'Not drawn'},{r:1,c:3,v:'Drawn'}],'only what changed; below the last used row');
 assert.equal(fillFromRows(get,3,4,[{mark:'C52-5010',controlNo:'SUE-01-66-0749',type:'PCC52-A',stage:'Not drawn'}]).cells.length,0,'up to date');
 const other=new Map([['0:0','Beam']]);assert.equal(fillFromRows((r,c)=>other.get(r+':'+c),0,0,[]).blocked,true,'a sheet with other headings is not written over');
});

test('fill from Production: only the chosen fields; Control No always; a new field goes right of the used columns',()=>{
 const grid=new Map(),get=(r,c)=>grid.get(r+':'+c),put=list=>list.forEach(x=>grid.set(x.r+':'+x.c,x.v));
 const rows=[{mark:'C52-5009',controlNo:'SUE-01-66-0748',stage:'Drawn',date:'2027-03-29',location:'Lithko'}];
 const a=fillFromRows(get,0,-1,rows,[{key:'mark',label:'Mark'},{key:'stage',label:'Stage'}]);put(a.cells);
 assert.deepEqual([0,1,2].map(c=>get(0,c)),['Control No','Mark','Stage'],'Control No added first when not chosen');
 grid.set('1:3','note');
 const b=fillFromRows(get,1,3,rows,[{key:'controlNo',label:'Control No'},{key:'date',label:'Shop Card to L/T'},{key:'stage',label:'Stage'}]);put(b.cells);
 assert.deepEqual(b.cells,[{r:0,c:4,v:'Shop Card to L/T'},{r:1,c:4,v:'2027-03-29'}],'the date in a new column after the note; Stage unchanged');
 assert.equal(get(1,3),'note');
});
