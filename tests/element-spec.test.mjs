// Element specification opened from a Production chat: chat channel ↔ Zoho category, element stage,
// a Comment on a mark is posted to the element's chat channel, a Note stays on the mark (version / 409, audit).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createChat} from '../chat.mjs';
import {migrate} from '../schema.mjs';
import {notesOf} from '../element-notes.mjs';
import {matchElementCategories,elementStage,excelCategories} from '../public/project-data.js';

const cats=names=>names.map((name,i)=>({id:'c'+i,name}));

test('a chat channel finds its Zoho categories: exact first, then by start or end of the name',()=>{
 assert.deepEqual(matchElementCategories(cats(['DT`s','IT-Beams','Walls']),"DT's"),['c0']);
 assert.deepEqual(matchElementCategories(cats(['Shear walls','Walls','Ramp walls']),'Shearwalls'),['c0']);
 assert.deepEqual(matchElementCategories(cats(['Shear walls','Walls','Ramp walls']),'Walls'),['c1'],'an equal name wins over Shear walls / Ramp walls');
 assert.deepEqual(matchElementCategories(cats(['Columns (FAB)','Columns (SUE)','R-Beams (FAB)']),'Columns'),['c0','c1']);
 assert.deepEqual(matchElementCategories(cats(['Solid Slabs','Stairs']),'Slabs'),['c0']);
 assert.deepEqual(matchElementCategories(cats(['IT-Beams','R-Beams','Columns']),'Beams'),['c0','c1']);
 assert.deepEqual(matchElementCategories(cats(['Walls']),''),[]);
 assert.deepEqual(matchElementCategories(cats(['Walls']),'Erection'),[]);
});

test('element stage is the furthest step reached',()=>{
 assert.equal(elementStage({}).key,'none');
 assert.equal(elementStage({drawn:true}).label,'Drawn');
 assert.equal(elementStage({drawn:true,checkedUkr:true}).key,'ukr');
 assert.equal(elementStage({drawn:true,checkedUkr:true,checkedUsa:true}).key,'usa');
 assert.equal(elementStage({drawn:false,jobUse:true}).key,'jobuse');
});

const project=async()=>{const s=await seedPeople(await newStore()),chat=await createChat(s),p=(await s.catalog('live'))[0];if(!p)return null;
 let g=(await chat.tree('you')).groups.find(x=>x.code===p[0]);if(!g){await chat.create({by:'you',code:p[0],names:['Tickets']});g=(await chat.tree('you')).groups.find(x=>x.code===p[0]);}
 const tickets=g.children.find(c=>c.production);await chat.createProduction({by:'you',parentId:tickets.id,names:["DT's",'Walls']});
 await chat.setMembers({user:'you',id:g.id,members:['master','vadym']});
 g=(await chat.tree('you')).groups.find(x=>x.code===p[0]);return {s,chat,code:p[0],group:g,tickets:g.children.find(c=>c.production)};};

test('a comment on a mark goes to its category channel (else Tickets); all comments of a mark are listed',async t=>{
 const ctx=await project();if(!ctx)return t.skip('no project in the fixture catalog');const {chat,code,tickets}=ctx,dts=tickets.children.find(c=>c.name==="DT's");
 const r=await chat.elementComment({user:'master',code,element:'T-003',category:'DT`s',body:'Strand pattern differs from the model'});
 assert.equal(r.channelId,dts.id);
 const m=(await chat.messages('you',dts.id)).messages.find(x=>x.id===r.id);assert.equal(m.body,'[T-003] Strand pattern differs from the model');
 const other=await chat.elementComment({user:'vadym',code,element:'SP-101',category:'Spandrels',body:'No channel for spandrels yet'});
 assert.equal(other.channelId,tickets.id,'no matching element channel → the Tickets channel');
 await chat.elementComment({user:'you',code,element:'T-003',category:"DT's",body:'Fixed'});
 const {comments}=await chat.elementNotes('you',code);
 assert.deepEqual(comments['T-003'].map(x=>[x.by,x.text]),[['master','Strand pattern differs from the model'],['you','Fixed']],'every comment, oldest first');assert.equal(comments['SP-101'][0].channelId,tickets.id);
 await assert.rejects(chat.elementComment({user:'you',code,element:'T-003',category:"DT's",body:'  '}),/Write/);
 await assert.rejects(chat.elementComment({user:'you',code:'00000',element:'T-003',body:'x'}),e=>e.status===404);
});

test('a comment on a plate goes to the Plates channel of the project, beside Tickets; without one, to Tickets',async t=>{
 const ctx=await project();if(!ctx)return t.skip('no project in the fixture catalog');const {chat,code,tickets}=ctx;
 assert.equal((await chat.elementComment({user:'master',code,element:'SPP300',category:'Plates',body:'Hole size?'})).channelId,tickets.id,'no Plates channel yet');
 const {created}=await chat.create({by:'you',code,names:['Plates']});
 const r=await chat.elementComment({user:'master',code,element:'SPP301',category:'Plates',body:'Hole size?'});assert.equal(r.channelId,created[0]);assert.equal(r.channel,'Plates');
});

test('a markup from the PDF viewer comes with its picture and the drawing it was made on; @mentions stay in the text',async t=>{
 const ctx=await project();if(!ctx)return t.skip('no project in the fixture catalog');const {chat,code,tickets}=ctx,dts=tickets.children.find(c=>c.name==="DT's");
 const png='data:image/png;base64,iVBORw0KGgo=';
 const r=await chat.elementComment({user:'master',code,element:'T-003',category:"DT's",body:'Check the opening @you',image:png,pdf:'1-DTs/Drawn/T-003.pdf'});
 assert.equal(r.channelId,dts.id);
 const m=(await chat.messages('you',dts.id)).messages.find(x=>x.id===r.id);
 assert.equal(m.body,'[T-003] Check the opening @you\nPDF: 1-DTs/Drawn/T-003.pdf');assert.equal(m.image,png,'the picture is kept');
 const only=await chat.elementComment({user:'master',code,element:'T-003',category:"DT's",image:png});
 assert.match((await chat.messages('you',dts.id)).messages.find(x=>x.id===only.id).body,/^\[T-003\] \(markup\)$/,'a picture alone is enough');
 await assert.rejects(chat.elementComment({user:'master',code,element:'T-003',category:"DT's",body:'x',image:'data:text/html;base64,PGI+'}),/image/i,'only pictures');
});

test('notes stay on the mark as messages, not in the chat; the last one is shown; only the author deletes; logged',async t=>{
 const ctx=await project();if(!ctx)return t.skip('no project in the fixture catalog');const {s,chat,code,tickets}=ctx;
 const before=(await chat.messages('you',tickets.id)).messages.length;
 const first=await chat.elementNote({user:'master',code,element:'W-12',note:'Waiting for the opening size'});
 assert.equal((await chat.messages('you',tickets.id)).messages.length,before,'a note posts nothing to the chat');
 const second=await chat.elementNote({user:'vadym',code,element:'W-12',note:'Opening 3x4 confirmed'});
 let n=(await chat.elementNotes('vadym',code)).notes['W-12'];assert.deepEqual([n.note,n.by],['Opening 3x4 confirmed','vadym']);
 assert.deepEqual(n.list.map(x=>[x.by,x.text,x.mine]),[['master','Waiting for the opening size',false],['vadym','Opening 3x4 confirmed',true]]);
 await assert.rejects(chat.elementNote({user:'you',code,element:'W-12',note:' '}),/Write a note/);
 await assert.rejects(chat.deleteElementNote({user:'you',code,id:first.id}),e=>e.status===403);
 await chat.deleteElementNote({user:'vadym',code,id:second.id});n=(await chat.elementNotes('you',code)).notes['W-12'];assert.equal(n.note,'Waiting for the opening size','the one before is the last again');
 assert.equal((await s.db.get('SELECT note FROM element_notes WHERE code=? AND element=?',code,'W-12')).note,'Waiting for the opening size','an older version reads the same');
 await chat.deleteElementNote({user:'master',code,id:first.id});assert.equal((await chat.elementNotes('you',code)).notes['W-12'],undefined);
 await assert.rejects(chat.deleteElementNote({user:'master',code,id:first.id}),e=>e.status===404);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='chat' ORDER BY id")).map(r=>r.message).join('\n');
 assert.match(log,/master added a note on .* W-12/);assert.match(log,/vadym deleted their note on .* W-12 \(was: Opening 3x4 confirmed\)/);
});

test('the notes there were before become the first message of the mark',async()=>{
 const s=await newStore();await s.db.exec('DROP TABLE element_note_log');await s.db.run('DELETE FROM schema_migrations WHERE id=38');
 await s.db.run("INSERT INTO element_notes(code,element,note,updated_by,updated_at,version) VALUES('26520','W-1','Old note','ovv','2026-12-01T10:00:00Z',3)");
 await migrate(s.db);const n=(await notesOf(s.db,'26520'))['W-1'];assert.deepEqual([n.note,n.by,n.at,n.list.length],['Old note','ovv','2026-12-01T10:00:00Z',1]);
});

test('control numbers in a row are shown as a range when rows of a mark are grouped',async()=>{
 const {controlRanges}=await import('../public/elements.js');
 assert.equal(controlRanges(['4','5','6','7','18','19','30']),'4–7, 18, 19, 30');
 assert.equal(controlRanges(['FAB-01','2','3','4']),'FAB-01, 2–4');assert.equal(controlRanges([]),'');
});

test('Ready = checked in UKR, not yet checked in the USA and not submitted',async()=>{
 const {elementReady}=await import('../public/project-data.js');
 assert.equal(elementReady({drawn:true,checkedUkr:true}),true);
 assert.equal(elementReady({drawn:true,checkedUkr:true,checkedUsa:true}),false);
 assert.equal(elementReady({checkedUkr:true,jobUse:true}),false);assert.equal(elementReady({drawn:true}),false);assert.equal(elementReady(null),false);
});

test('the element window takes its categories from the Production Excel, one element per mark, stages from Zoho by mark',()=>{
 const rows=[{category:"DT's",mark:'T-003'},{category:"DT's",mark:'T-003'},{category:"DT's",mark:'T-004'},{category:'Beams',mark:'B1'},{category:'',mark:'X9'},{category:'Beams',mark:''}];
 const zoho=[{name:'26535_T003',drawn:true,checkedUkr:true,checkedUsa:false,jobUse:false,status:'Checked'},{name:'26535_B1',drawn:true,checkedUkr:false,checkedUsa:false,jobUse:false}];
 const {categories,items}=excelCategories(rows,zoho);
 assert.deepEqual(categories,[{id:"excel:DT's",name:"DT's"},{id:'excel:Beams',name:'Beams'},{id:'excel:—',name:'—'}],'in the Excel order; no category = —');
 assert.deepEqual(items.map(i=>[i.name,i.categoryId,i.drawn,i.checkedUkr]),[['T-003',"excel:DT's",true,true],['T-004',"excel:DT's",false,false],['B1','excel:Beams',true,false],['X9','excel:—',false,false]],
  'two control numbers of one mark are one element; T-003 = 26535_T003; a mark Zoho lacks is not drawn; a row without a mark is skipped');
 assert.equal(excelCategories(rows,[],false).items[0].drawn,null,'without Zoho data the stages are unknown');
 assert.deepEqual(matchElementCategories(categories,'DTs'),["excel:DT's"],'a chat channel still finds its category');
});

test('one comment on a group of marks (Type → Mark) is listed on every mark; Task@name in it makes a task',async t=>{
 const ctx=await project();if(!ctx)return t.skip('no project in the fixture catalog');const {chat,code,tickets}=ctx,dts=tickets.children.find(c=>c.name==="DT's");
 const r=await chat.elementComment({user:'master',code,elements:['T-003','T-004','T-003'],label:'Type DT-A',category:"DT's",body:'Strands changed Task@vadym'});
 assert.equal(r.channelId,dts.id);assert.equal(r.tasks.length,1,'one task for Vadym');
 const m=(await chat.messages('you',dts.id)).messages.find(x=>x.id===r.id);assert.match(m.body,/^\[Type DT-A: T-003, T-004\] Strands changed Task@vadym/);
 const {comments}=await chat.elementNotes('you',code);
 assert.equal(comments['T-003'][0].id,r.id);assert.equal(comments['T-004'][0].id,r.id);
 const one=await chat.elementComment({user:'master',code,elements:['T-005'],label:'Type DT-B',category:"DT's",body:'Only one'});
 assert.match((await chat.messages('you',dts.id)).messages.find(x=>x.id===one.id).body,/^\[T-005\] Only one/,'a group of one mark reads like a single comment');
});
