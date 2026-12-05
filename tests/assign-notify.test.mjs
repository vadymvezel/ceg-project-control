// A Team assignment tells the person planned by a direct message in Chat: project, work, dates and load; drags in a row
// make one message; nobody is written to when the Team name has no CEG One user.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createPeople} from '../people.mjs';
import {createChat} from '../chat.mjs';
import {assignmentMessages,personForTeamName,createAssignmentNotifier,day} from '../assign-notify.mjs';

const projects=[{code:'26535',name:'Pearl Landing Parking Garage',works:[{key:'erection:horizontal',name:'Horizontal'},{key:'production:dt',name:"DT's"}]}];
const plan={person:'Mariia Kyryliak',code:'26535',workKey:'erection:horizontal',start:'2026-12-08',end:'2026-12-12',load:50,note:'',check:false};

test('messages name the project, the work, the dates and the load',()=>{
 assert.equal(day('2026-12-08'),'08 Dec 2026');
 const [added]=assignmentMessages({before:null,after:plan,projects});
 assert.equal(added.person,'Mariia Kyryliak');
 assert.equal(added.text,'📌 New assignment: 26535 · Pearl Landing Parking Garage — Horizontal\n08 Dec 2026 – 12 Dec 2026 · load 50% (4 h a day)');
 const [changed]=assignmentMessages({before:plan,after:{...plan,start:'2026-12-09',end:'2026-12-09',load:100,note:'Gridline A'},projects});
 assert.equal(changed.text,'✏️ Assignment changed: 26535 · Pearl Landing Parking Garage — Horizontal\n09 Dec 2026 · load 100%\nNote: Gridline A\nWas: 08 Dec 2026 – 12 Dec 2026 · load 50% (4 h a day)');
 assert.match(assignmentMessages({before:plan,after:{...plan,workKey:'production:dt',check:true},projects})[0].text,/— DT's \(checking\)\n[\s\S]*Was: 26535 · Pearl Landing Parking Garage — Horizontal, 08 Dec/);
 assert.match(assignmentMessages({before:plan,after:null,projects})[0].text,/^✖ Assignment removed: 26535/);
 assert.deepEqual(assignmentMessages({before:plan,after:{...plan},projects}),[],'nothing the person cares about changed');
 // Given to someone else: the first person hears it was removed, the second that it is new.
 assert.deepEqual(assignmentMessages({before:plan,after:{...plan,person:'Olena'},projects}).map(m=>[m.person,m.text.slice(0,2)]),[['Mariia Kyryliak','✖ '],['Olena','📌']]);
});

test('the Team name is matched to the name Chat shows, case and spaces ignored',()=>{
 const list=[{id:'omk',name:'Mariia Kyryliak'},{id:'ovv',name:'OVV'}];
 assert.equal(personForTeamName(list,'  mariia   KYRYLIAK ').id,'omk');
 assert.equal(personForTeamName(list,'Mariia'),null);assert.equal(personForTeamName(list,''),null);
});

test('the person gets one direct message from the planner after the changes settle',async()=>{
 const s=await seedPeople(await newStore()),people=createPeople(s),chat=await createChat(s,people);
 await people.rename('test:Master',{name:'Mariia Kyryliak',handle:'mariia'});
 const n=createAssignmentNotifier({people,chat,delayMs:60000});
 assert.deepEqual(await n.queue({by:'you',id:7,before:null,after:{...plan,id:7},projects}),{name:'Mariia Kyryliak',self:false});
 await n.queue({by:'you',id:7,before:{...plan,id:7},after:{...plan,id:7,start:'2026-12-10',end:'2026-12-14'},projects});
 await n.flush();
 const dm=await chat.dm('master','you'),texts=dm.messages.map(m=>m.body);
 assert.equal(texts.length,1,'two saves in a row, one message');
 assert.match(texts[0],/^📌 New assignment: 26535 · Pearl Landing Parking Garage — Horizontal\n10 Dec 2026 – 14 Dec 2026/);
 assert.equal(dm.messages[0].author,'you');
 // Added and removed within the minute: nothing to say.
 await n.queue({by:'you',id:8,before:null,after:{...plan,id:8},projects});await n.queue({by:'you',id:8,before:{...plan,id:8},after:null,projects});await n.flush();
 assert.equal((await chat.dm('master','you')).messages.length,1);
 // No CEG One user with that name, or the planner planning themself: no message.
 assert.deepEqual(await n.queue({by:'you',id:9,before:null,after:{...plan,id:9,person:'Somebody Else'},projects}),{missing:true});
 await people.rename('test:You',{name:'Vadim Vezel',handle:'you'});
 assert.equal((await n.queue({by:'you',id:10,before:null,after:{...plan,id:10,person:'Vadim Vezel'},projects})).self,true);
 await n.flush();assert.equal((await chat.dm('master','you')).messages.length,1);
});
