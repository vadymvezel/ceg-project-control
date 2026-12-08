import test from 'node:test';
import {editManualField,statusTone,packageStatuses} from '../public/project-data.js';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore} from '../store.mjs';
import {productionMinutes,clientName,submissionKeys} from '../public/project-data.js';
import {folderDatabase,newStore} from './fixtures.mjs';
const fixture=()=>{const dir=mkdtempSync(join(tmpdir(),'ceg-coordination-'));return {dir,file:folderDatabase(dir)};};

test('client, On hold and all submission dates survive sync, legacy clients and reopening',async()=>{
 const f=fixture();let s=await createStore(f.file);
 const value={...await s.manual('live','26520'),clientOverride:'  Client entered by director  ',masters:'On hold',risk:'On hold',submissionDates:Object.fromEntries(submissionKeys.map((key,i)=>[key,`2026-12-${String(i+1).padStart(2,'0')}`]))};value.erection.Foundation='On hold';
 const saved=await s.save('live','26520',value);
 await s.commitSync('26520',{summary:{client:'New Zoho client'},tasks:[],logs:[],lists:[],full:true},new Date().toISOString());
 assert.equal(clientName({manual:await s.manual('live','26520'),auto:await s.auto('26520')}),'Client entered by director');
 const legacy={...saved};delete legacy.clientOverride;delete legacy.submissionDates;await s.save('live','26520',legacy);
 await s.db.close();s=await createStore(f.file);const reopened=await s.manual('live','26520');
 assert.equal(reopened.clientOverride,'Client entered by director');assert.equal(reopened.risk,'On hold');assert.equal(reopened.erection.Foundation,'HOLD (CEG)');
 assert.deepEqual(reopened.submissionDates,value.submissionDates);assert.equal((await s.manual('demo','26520')).clientOverride,'');
 assert.equal((await s.manual('demo','26520')).submissionDates.Foundation,'');
 await assert.rejects(s.save('live','26520',{...reopened,submissionDates:{Foundation:'2026-02-30'}}),/Invalid date/);
 await assert.rejects(s.save('live','26520',{...reopened,clientOverride:'x'.repeat(256)}),/255/);
 await s.save('live','26520',{...reopened,clientOverride:'',submissionDates:{...reopened.submissionDates,Foundation:''}});
 assert.equal(clientName({manual:await s.manual('live','26520'),auto:await s.auto('26520')}),'New Zoho client');
 await s.db.close();rmSync(f.dir,{recursive:true,force:true});
});

test('project messages are append-only, dated, idempotent and independent of manual edits',async()=>{
 const f=fixture();let s=await createStore(f.file);const before=await s.manual('live','26520');
 const one=await s.addComment('live','26520','First coordination note','request-first');
 const two=await s.addComment('live','26520','Second note\nwith a next step','request-second');
 assert.equal((await s.addComment('live','26520','First coordination note','request-first')).id,one.id);
 assert.equal((await s.comments('live','26520')).length,2);assert.ok(two.id>one.id);assert.ok(Number.isFinite(Date.parse(one.at)));
 assert.equal((await s.manual('live','26520')).version,before.version);assert.equal((await s.comments('demo','26520')).length,0);assert.equal((await s.comments('live','26545')).length,0);
 await assert.rejects(s.addComment('live','26520','Different text','request-first'),/already used/);
 await assert.rejects(s.addComment('live','26520','   '),/message/);
 await s.commitSync('26520',{summary:{},tasks:[],logs:[],lists:[],full:true},new Date().toISOString());
 await s.db.close();s=await createStore(f.file);assert.deepEqual((await s.comments('live','26520')).map(n=>n.text),['First coordination note','Second note\nwith a next step']);
 assert.equal((await s.latestComment('live','26520')).id,two.id);await s.db.close();rmSync(f.dir,{recursive:true,force:true});
});

test('existing notes migrate once with their audit timestamp',async()=>{
 const f=fixture();let s=await createStore(f.file);
 await s.save('live','26520',{...await s.manual('live','26520'),comment:'Keep the existing project note'});
 const at='2026-11-16T09:15:00.000Z';await s.db.run("UPDATE events SET at=? WHERE kind='manual'",at);
 await s.save('live','26520',{...await s.manual('live','26520'),risk:'On hold'});await s.db.close();
 s=await createStore(f.file);const notes=await s.comments('live','26520');assert.equal(notes.length,1);assert.equal(notes[0].text,'Keep the existing project note');assert.equal(notes[0].at,at);assert.equal(notes[0].source,'legacy');
 await s.db.close();s=await createStore(f.file);assert.equal((await s.comments('live','26520')).length,1);await s.db.close();rmSync(f.dir,{recursive:true,force:true});
});

test('Production total includes modeling and checking once and never invents missing totals',()=>{
 assert.equal(productionMinutes({production:642*60,checking:96*60,erection:182*60}),738*60);
 assert.equal(productionMinutes({production:75,checking:45}),120);
 assert.equal(productionMinutes({production:0,checking:0}),0);
 assert.equal(productionMinutes(undefined),null);assert.equal(productionMinutes({production:90}),null);
});
test('inline package and date edits change only their own manual field and retain version protection',()=>{
 const manual={version:7,clientOverride:'Protected client',erection:{Foundation:'Done',Horizontal:'Checking',Vertical:'Unknown',Stairs:'On hold'},masters:'Submitted',risk:'On track',submissionDates:{Foundation:'2026-12-03',Horizontal:'2026-12-04'},expectedFinish:'2026-12-10',comment:'Keep the note'};
 const status=editManualField(manual,'erection.Foundation','On hold');assert.equal(status.erection.Foundation,'HOLD (CEG)');assert.equal(status.erection.Horizontal,'Checking');assert.equal(status.version,7);assert.equal(manual.erection.Foundation,'Done');assert.equal(status.clientOverride,'Protected client');assert.equal(status.comment,'Keep the note');
 const date=editManualField(status,'submissionDates.Foundation','2026-12-09');assert.equal(date.submissionDates.Horizontal,'2026-12-04');assert.equal(date.submissionDates.Foundation,'2026-12-09');assert.equal(date.masters,'Submitted');assert.equal(date.expectedFinish,'2026-12-10');
 assert.throws(()=>editManualField(manual,'erection.Foundation','Invented'));assert.throws(()=>editManualField(manual,'auto.hours',900));
});

test('Not in scope is a gray package status and persists for erection, production and masters independently',async()=>{
 const s=await newStore();try{let m=await s.manual('live','26520');for(const stage of ['Foundation','Horizontal','Vertical','Stairs'])m=editManualField(m,'erection.'+stage,'Not in scope');m=editManualField(m,'productionStatus','Not in scope');m=editManualField(m,'masters','Not in scope');const saved=await s.save('live','26520',m);assert.equal(saved.erection.Foundation,'Not in scope');assert.equal(saved.productionStatus,'Not in scope');assert.equal(saved.masters,'Not in scope');assert.equal(saved.erectionStatus,'Not in scope');assert.equal(statusTone('Not in scope'),'scope');assert(packageStatuses.includes('Not in scope'));
 const legacy={...saved};delete legacy.productionStatus;delete legacy.erectionStatus;const again=await s.save('live','26520',legacy);assert.equal(again.productionStatus,'Not in scope');assert.equal(again.erectionStatus,'Not in scope');
 }finally{await s.db.close();}
});
test('overall Erection status is calculated from the packages',async()=>{
 const {deriveErectionStatus}=await import('../store.mjs');const m=e=>({erection:Object.fromEntries(['Foundation','Horizontal','Vertical','Stairs'].map((s,i)=>[s,e[i]]))});
 assert.equal(deriveErectionStatus(m(['IFC','IFC','IFC','IFC']),'1'),'IFC');
 assert.equal(deriveErectionStatus(m(['IFC','For Approval','Not in scope','Not in scope']),'1'),'For Approval');
 assert.equal(deriveErectionStatus(m(['IFC','Re-submitted','For Approval','IFC']),'1'),'Re-submitted');
 assert.equal(deriveErectionStatus(m(['IFC','HOLD (A/E)','In progress','Unknown']),'1'),'HOLD (A/E)');
 assert.equal(deriveErectionStatus(m(['HOLD (A/E)','HOLD (CEG)','In progress','Unknown']),'1'),'HOLD (CEG)');
 assert.equal(deriveErectionStatus(m(['IFC','Unknown','Unknown','Unknown']),'1'),'In progress');
 assert.equal(deriveErectionStatus(m(['Not started','Unknown','Not in scope','Unknown']),'1'),'Not started');
 assert.equal(deriveErectionStatus(m(['Unknown','Unknown','Unknown','Unknown']),'1'),'Unknown');
 assert.equal(deriveErectionStatus({erection:{Foundation:'IFC'},phases:{'FAB-1':{status:'Checking'},'FAB-2':{status:'For Approval'}}},'26545'),'Checking');
 // Statuses saved before the rename are read with their new names.
 assert.equal(deriveErectionStatus(m(['Submitted','Done','On hold','Done']),'1'),'HOLD (CEG)');
 const {normalizePackageStatuses}=await import('../public/project-data.js');
 const legacy=normalizePackageStatuses({erection:{Foundation:'Done',Horizontal:'Submitted',Vertical:'On hold',Stairs:'Checking'},masters:'Submitted',risk:'On hold',phases:{'FAB-1':{status:'Done',date:''}}});
 assert.deepEqual(legacy.erection,{Foundation:'For Approval',Horizontal:'IFC',Vertical:'HOLD (CEG)',Stairs:'Checking'});
 assert.equal(legacy.masters,'IFC');assert.equal(legacy.risk,'On hold','project health keeps On hold');assert.equal(legacy.phases['FAB-1'].status,'For Approval');
});

test('a project on hold shows its open erection packages on hold; the saved statuses are kept',async()=>{
 const {shownPackageStatus,projectHold}=await import('../public/project-data.js');
 const m=risk=>({risk});
 assert.equal(projectHold(m('On hold')),'HOLD (CEG)');assert.equal(projectHold(m('HOLD (A/E)')),'HOLD (A/E)');assert.equal(projectHold(m('On track')),null);
 for(const own of ['In progress','Not started','Checking','Unknown',undefined,'Checking'])assert.equal(shownPackageStatus(m('On hold'),own),'HOLD (CEG)',String(own));
 assert.equal(shownPackageStatus(m('HOLD (Sub)'),'In progress'),'HOLD (Sub)');
 for(const own of ['For Approval','Re-submitted','IFC','Not in scope','HOLD (A/E)'])assert.equal(shownPackageStatus(m('On hold'),own),own,own+' keeps its own status');
 assert.equal(shownPackageStatus(m('On track'),'In progress'),'In progress','in work: the saved status');
 assert.equal(shownPackageStatus(m('On track'),'Done'),'For Approval','old names still read');
});
