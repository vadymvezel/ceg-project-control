// The path of a mark (its card in the element list): steps from the PDF folders and Activity's events, newest last in
// the data (the card turns it round), with the timesheet's hours on the step they belong to.
import test from 'node:test';
import assert from 'node:assert/strict';
import {markHistory,markCardHtml} from '../public/mark-history.js';

const week='2026-12-14',m=(day,min)=>{const a=[0,0,0,0,0,0,0];a[day]=min;return a;};

test('the steps of a mark from Drawn to Job use, with the hours of each work',()=>{
 const h=markHistory({mark:'C48-1001',drawnBy:'OAA',modeller:'OAA',
  locations:[{status:'drawn',path:'1-Col/Drawn/C48-1001.pdf',modified:'2026-12-14T09:00:00Z'},{status:'ukr',path:'1-Col/Drawn/UKR Redmarks/C48-1001_OVV.pdf',modified:'2026-12-16T09:00:00Z',checker:'OVV'},
   {status:'inusa',path:'1-Col/In USA/C48-1001.pdf',modified:'2026-12-22T09:00:00Z'},{status:'redmarks',path:'1-Col/Redmarks/C48-1001_TD.pdf',modified:'2027-01-02T09:00:00Z'},
   {status:'jobuse',path:'1-Col/Job Use/C48-1001.pdf',modified:'2027-01-05T09:00:00Z'}],
  events:[{kind:'new',at:'2026-12-14T09:00:00Z',path:'1-Col/Drawn/C48-1001.pdf'},{kind:'checked',at:'2026-12-16T09:00:00Z',checker:'OVV',path:'1-Col/Drawn/UKR Redmarks/C48-1001_OVV.pdf'},
   {kind:'updated',at:'2026-12-17T09:00:00Z',path:'1-Col/Drawn/C48-1001.pdf'}],
  hours:[{person:'oaa',work:'DRAWING',week,minutes:m(0,380)},{person:'ovv',work:'CHECK',week,minutes:m(2,55)},{person:'oaa',work:'UPDATE',week,minutes:m(3,30),source:'CEG UKR',reason:'after check'},
   {person:'oaa',work:'REVISION',week:'2027-01-11',minutes:m(4,70),source:'Client',reason:'RFI 21'},{person:'oaa',work:'COORDINATION',week,minutes:m(1,15)}],
  code:p=>p.toUpperCase()});
 assert.deepEqual(h.steps.map(s=>[s.kind,s.day,s.who,s.hours]),[['drawn','2026-12-14','OAA',380],['checked','2026-12-16','OVV',55],['updated','2026-12-17','OAA',30],
  ['inusa','2026-12-22','',0],['redmarks','2027-01-02','',0],['jobuse','2027-01-05','',0],['revision','2027-01-15','OAA',70]]);
 assert.equal(h.steps[2].source,'CEG UKR');assert.equal(h.steps[6].reason,'RFI 21');
 assert.deepEqual(h.totals,{minutes:550,other:15,updates:1,revisions:1,days:22});assert.equal(h.status,'Revision');
 const html=markCardHtml({...h,code:'26545',hoursShown:true});
 assert.ok(html.indexOf('Revision')<html.indexOf('Job use')&&html.indexOf('Job use')<html.indexOf('In USA'),'newest on top');
 assert.match(html,/9:10/);assert.doesNotMatch(markCardHtml({...h,hoursShown:false}),/6:20/,'no hours for someone who may not see them');
});

test('no events yet: the drawn PDF dates Drawn; an update without a replaced PDF is a step of its own; nothing at all',()=>{
 const h=markHistory({mark:'T-1',locations:[{status:'drawn',path:'T/Drawn/T-1.pdf',modified:'2026-11-02T10:00:00Z'}],
  hours:[{person:'obb',work:'UPDATE',week,minutes:m(1,45),source:'PM'}],code:p=>p.toUpperCase()});
 assert.deepEqual(h.steps.map(s=>[s.kind,s.day,s.who,s.hours]),[['drawn','2026-11-02','',0],['updated','2026-12-15','OBB',45]]);
 const none=markHistory({mark:'X'});assert.deepEqual([none.steps,none.status],[[],'No PDF']);
 assert.match(markCardHtml({...none,hoursShown:true}),/No PDF of this mark yet/);
 assert.match(markCardHtml({mark:'<b>',steps:[],totals:{}}),/&lt;b&gt;/,'escaped');
});

test('Drawn stays at the bottom; copies replaced the same day are one update',()=>{
 const h=markHistory({mark:'C52-5500',locations:[{status:'inusa',path:'C/In USA/C52-5500.pdf',modified:'2026-12-03T09:00:00Z'}],
  events:[{kind:'updated',at:'2026-12-14T10:00:00Z',path:'C/Drawn/C52-5500.pdf'},{kind:'updated',at:'2026-12-14T10:05:00Z',path:'C/Drawn/FOR ERECTION/C52-5500.pdf'}],
  hours:[{person:'ovv',work:'DRAWING',week:'2026-12-07',minutes:m(0,60)}],code:p=>p.toUpperCase()});
 assert.deepEqual(h.steps.map(s=>s.kind),['drawn','inusa','updated']);
});
