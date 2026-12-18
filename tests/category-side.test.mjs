// Production tab of the element window: each category's status beside its counts (the same as Project overview) and
// the team's notes on the category, kept as messages like the notes of a mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {newStore,seedPeople} from './fixtures.mjs';
import {createChat} from '../chat.mjs';
import {notesOf} from '../element-notes.mjs';
import {categoryStatusMap,categoryNoteKey} from '../public/project-info-data.js';

const cats={categories:[{id:'w',name:'WALL'},{id:'t',name:'TEE'},{id:'s',name:'STAIR'}],
 items:[{name:'W-1',categoryId:'w'},{name:'W-2',categoryId:'w'},{name:'T-1',categoryId:'t'},{name:'S-1',categoryId:'s'}]};
const rows=[{mark:'W-1',pdf:{status:'drawn'}},{mark:'T-1',pdf:{status:'ukr'}},{mark:'T-1',pdf:{status:'drawn'}}];

test('the status of each category is set from the PDF folders, a chosen Hold stays, and the version and note come along',()=>{
 const m=categoryStatusMap(cats,rows,true,[{category:'STAIR',status:'hold_ae',note:'RFI 21',version:3}]);
 assert.deepEqual(m.get('WALL'),{status:'in_progress',auto:true,version:0,note:''},'one of two walls drawn');
 assert.deepEqual(m.get('TEE'),{status:'checked',auto:true,version:0,note:''},'the furthest PDF of a mark counts');
 assert.deepEqual(m.get('STAIR'),{status:'hold_ae',auto:false,version:3,note:'RFI 21'});
 assert.equal(categoryStatusMap(cats,rows,false,[]).get('WALL').status,'not_started','without the PDF folders and Zoho nothing is known');
 assert.equal(categoryStatusMap(cats,rows,true,[{category:'WALL',status:'checking',version:1}]).get('WALL').status,'checking','a chosen step is never lowered');
});

test('notes on a category are messages with their author, kept apart from the marks',async()=>{
 const s=await seedPeople(await newStore()),chat=await createChat(s),key=categoryNoteKey(' WALL ');
 assert.equal(key,'category:WALL');
 const a=await chat.elementNote({user:'master',code:'26535',element:key,note:'Openings from the latest arch set'});
 await chat.elementNote({user:'vadym',code:'26535',element:key,note:'Waiting for RFI 14'});
 const notes=await notesOf(s.db,'26535',{reader:'master'});
 assert.deepEqual(notes[key].list.map(n=>[n.by,n.text,n.mine]),[['master','Openings from the latest arch set',true],['vadym','Waiting for RFI 14',false]]);
 assert.equal(notes.WALL,undefined,'a mark named like the category has no notes');
 await assert.rejects(chat.deleteElementNote({user:'vadym',code:'26535',id:a.id}),/Only the author/);
 await chat.deleteElementNote({user:'master',code:'26535',id:a.id});
 assert.deepEqual((await notesOf(s.db,'26535'))[key].list.map(n=>n.text),['Waiting for RFI 14']);
});

test('the Production tab shows Status and Team notes and saves them with the overview rules',async()=>{
 const src=await readFile(new URL('../public/elements.js',import.meta.url),'utf8');
 assert.match(src,/<th class="cat-side">Status<\/th><th class="cat-side">Team notes<\/th>/);
 assert.match(src,/projectStatus&&canEdit\(\)\?`<select class="pv-cat-status/,'only those who may edit the overview change the status');
 assert.match(src,/api\('\/api\/project-status\/category',\{code,category:name,status:sel\.value,note:s\?\.note\|\|'',version:s\?\.version\|\|0\}\)/,'the overview note is kept when the status changes');
 assert.match(src,/element:categoryNoteKey\(area\.dataset\.catNote\)/);
});
