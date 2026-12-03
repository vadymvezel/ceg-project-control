// Shared (server + browser) rules of the Team tab: working days, holidays, time off, planned load and bar lanes.
import {dayNumber,dayString} from './schedule-data.js';
export const HOURS_PER_DAY=8;
export const teamNames=['Tekla','Revit'];
// Work at or below this load (about 1 h a day) is background work and is drawn as a thin bar.
export const BACKGROUND_LOAD=15;
export const timeOffKinds=['Vacation','Sick leave','Day off','Other'];
export const isWeekend=day=>{const w=new Date(day*86400000).getUTCDay();return w===0||w===6;};
// off: optional Set of day numbers that are not worked (company holidays, the person's time off).
export const isWorkingDay=(day,off)=>!isWeekend(day)&&!off?.has(day);
export function workingDays(from,to,off){let n=0;for(let d=from;d<=to;d++)if(isWorkingDay(d,off))n++;return n;}
const cleanText=(value,max,label)=>{const t=typeof value==='string'?value.trim():'';if(t.length>max)throw Error(`${label} must not exceed ${max} characters.`);return t;};
function period(value){
 const start=dayNumber(value?.start),end=dayNumber(value?.end);if(start===null||end===null)throw Error('Choose valid start and finish dates.');
 if(end<start)throw Error('Finish cannot be before start.');if(end-start>730)throw Error('A period can last at most two years.');return {start:value.start,end:value.end};
}
const personOf=value=>{const p=typeof value?.person==='string'?value.person.trim():'';if(!p||p.length>120)throw Error('Choose a person.');return p;};
export function validateAssignment(value,{projects}){
 const person=personOf(value),code=String(value?.code||''),project=projects.find(p=>p.code===code);if(!project)throw Error('Choose a project.');
 const workKey=String(value?.workKey||'');if(!project.works.some(w=>w.key===workKey))throw Error('Choose an Erection section or a Production category.');
 const {start,end}=period(value);
 // Load in % of an 8-hour day; background work may be small, for example 12.5 % = 1 h a day.
 const load=Number(value?.load);if(!Number.isFinite(load)||load<5||load>100||Math.round(load*100)!==load*100)throw Error('Load must be from 5 to 100 % (at most two decimals).');
 return {person,code,workKey,start,end,load,note:cleanText(value?.note,500,'The note'),check:value?.check===true||value?.check===1};
}
export function validateTimeOff(value){
 const person=personOf(value),kind=String(value?.kind||'');if(!timeOffKinds.includes(kind))throw Error('Choose the type of time off.');
 return {person,kind,...period(value),note:cleanText(value?.note,500,'The note')};
}
export function validateHoliday(value){
 if(dayNumber(value?.day)===null)throw Error('Choose a valid date.');const name=cleanText(value?.name,100,'The name');if(!name)throw Error('Enter the holiday name.');
 return {day:value.day,name};
}
// Days a person does not work: company holidays plus their own time off.
export function offDays(holidays,timeOff){const s=new Set(holidays.map(h=>dayNumber(h.day)));for(const t of timeOff)for(let d=dayNumber(t.start);d<=dayNumber(t.end);d++)s.add(d);return s;}
// Planned hours in [from,to]: each assignment adds load % of 8 h on every working day it covers (holidays and time off excluded).
export function plannedHours(assignments,from,to,off){
 let h=0;for(const a of assignments){const s=Math.max(from,dayNumber(a.start)),e=Math.min(to,dayNumber(a.end));if(e>=s)h+=workingDays(s,e,off)*HOURS_PER_DAY*a.load/100;}return h;
}
// Weekly load from Monday to Sunday: planned hours, logged hours and capacity (working days not off × 8 h).
export function weeklyLoad({assignments,fact,from,to,off}){
 const weeks=[];let start=from-((new Date(from*86400000).getUTCDay()+6)%7);
 for(;start<=to;start+=7){const end=start+6,capacity=workingDays(start,end,off)*HOURS_PER_DAY;
  const logged=fact.filter(f=>{const d=dayNumber(f.date);return d>=start&&d<=end;}).reduce((n,f)=>n+f.minutes,0)/60;
  weeks.push({start,end,capacity,planned:plannedHours(assignments,start,end,off),logged});}
 return weeks;
}
export function loadLevel(percent){if(percent==null)return 'none';if(percent>110)return 'over';if(percent>=90)return 'full';if(percent>0)return 'ok';return 'free';}
// Overlapping bars go to separate lanes so none hides another.
export function lanes(items){
 const sorted=items.slice().sort((a,b)=>a.start.localeCompare(b.start)||b.end.localeCompare(a.end)),ends=[];
 return sorted.map(item=>{let lane=ends.findIndex(end=>end<item.start);if(lane<0){lane=ends.length;ends.push(item.end);}else ends[lane]=item.end;return {...item,lane};});
}
export const shiftDays=(value,days)=>dayString(dayNumber(value)+days);
// Orthodox Easter (Julian computus, shown in the Gregorian calendar; valid 1900–2099).
export function orthodoxEaster(year){
 const a=year%4,b=year%7,c=year%19,d=(19*c+15)%30,e=(2*a+4*b-d+34)%7,month=Math.floor((d+e+114)/31),day=((d+e+114)%31)+1;
 return dayString(dayNumber(`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`)+13);
}
// Ukrainian public holidays (Labour Code, art. 73). Under martial law they are working days, so the user picks which ones the company takes off.
export function ukrainianHolidays(year){
 const easter=orthodoxEaster(year),y=String(year);
 return [[y+'-01-01','New Year'],[y+'-03-08','International Women’s Day'],[easter,'Easter'],[y+'-05-01','Labour Day'],[y+'-05-08','Day of Remembrance and Victory'],[shiftDays(easter,49),'Trinity'],[y+'-06-28','Constitution Day'],[y+'-07-15','Statehood Day'],[y+'-08-24','Independence Day'],[y+'-10-01','Defenders Day'],[y+'-12-25','Christmas']]
  .map(([day,name])=>({day,name})).sort((a,b)=>a.day.localeCompare(b.day));
}
