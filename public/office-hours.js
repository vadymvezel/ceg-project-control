// Office hours: every logged hour of the office per week of one year, shared by the server (GET /api/schedule/office-hours)
// and the Calendar's "Office hours" window. Project hours come from each project's Zoho time logs; the hours of the
// internal Zoho project CEG-UKRAINE (education, admin, vacation, sick, time off) are kept apart under the code OFFICE
// and split by task name into "others" and "off". Capacity = people at work that week × 40 h (staffWeeks).
export const officeCode='OFFICE';
// The Zoho projects the app does not follow: their logs are kept together under this code, each with its project's name.
export const otherCode='OTHER';
export function otherProjects(logs){const map=new Map();
 for(const log of logs||[]){const full=String(log?.project?.name||'').trim(),key=String(log?.project?.id||full);if(!key)continue;
  if(!map.has(key)){const m=/^(\d{5})\s*[-–]?\s*(.*)$/.exec(full);map.set(key,{code:m?m[1]:full||key,name:m?m[2]:'',logs:[]});}map.get(key).logs.push(log);}
 return [...map.values()];}
const offPattern=/vacat|sick|time ?off|day ?off|\brest\b|holiday|відпуст|лікарн/i;
export const officeKind=taskName=>offPattern.test(String(taskName||''))?'off':'others';
const DAY=86400000;
const iso=ms=>new Date(ms).toISOString().slice(0,10);
// The Monday of the week holding this day (YYYY-MM-DD).
export function mondayOf(day){const t=Date.parse(String(day).slice(0,10)+'T00:00:00Z');if(Number.isNaN(t))return null;return iso(t-((new Date(t).getUTCDay()+6)%7)*DAY);}
// Every Monday of the weeks that touch the year: the first week may start in late December of the year before.
export function yearWeeks(year){const out=[];for(let t=Date.parse(mondayOf(`${year}-01-01`)+'T00:00:00Z'),end=Date.parse(`${year}-12-31T00:00:00Z`);t<=end;t+=7*DAY)out.push(iso(t));return out;}
export function logMinutes(log){const m=/^(\d+):(\d{2})$/.exec(String(log?.log_hour||''));return m?Number(m[1])*60+Number(m[2]):0;}
const person=log=>String(log?.owner?.zpuid||log?.owner?.zuid||log?.owner?.name||'');
// The people at work in each week (Monday → Set of people). Someone who logged nothing in a week, not even a vacation, is
// still at work when they logged up to 5 weeks before and after it, or until today when their last log is at most 30 days
// old. Whoever keeps the books (accounting tasks and no project hours) is not counted: capacity is for the projects.
const accountant=/accountant|бухгалт/i;
export function staffWeeks(projects,office,today=null){
 const seen=new Map(),onProject=new Set(),books=new Set(),out=new Map();
 const see=log=>{const who=person(log),w=mondayOf(log?.date),day=String(log?.date||'').slice(0,10);if(!who||!w||!logMinutes(log))return null;
  let p=seen.get(who);if(!p)seen.set(who,p={weeks:new Set(),last:''});p.weeks.add(w);if(day>p.last)p.last=day;return who;};
 for(const p of projects)for(const log of p.logs||[]){const who=see(log);if(who)onProject.add(who);}
 for(const log of office){const who=see(log);if(who&&accountant.test(String(log.module_detail?.name||log.task?.name||'')))books.add(who);}
 for(const [who,{weeks,last}] of seen){if(books.has(who)&&!onProject.has(who))continue;
  const list=[...weeks].sort().map(w=>Date.parse(w+'T00:00:00Z')),add=ms=>{const w=iso(ms);if(!out.has(w))out.set(w,new Set());out.get(w).add(who);};
  list.forEach((t,i)=>{add(t);const next=list[i+1];if(next&&next-t<=6*7*DAY)for(let k=t+7*DAY;k<next;k+=7*DAY)add(k);});
  if(today&&last<today&&Date.parse(today)-Date.parse(last)<=30*DAY)for(let k=list.at(-1)+7*DAY,end=Date.parse(mondayOf(today)+'T00:00:00Z');k<=end;k+=7*DAY)add(k);}
 return out;}
// projects: [{code,name,logs}], office: the CEG-UKRAINE logs. top: how many projects get their own colour; the rest
// are summed into "rest". Hours are rounded to whole hours per week.
export function officeHours({projects=[],office=[],year,top=12,today=null}){
 year=Number(year);if(!Number.isInteger(year)||year<2000||year>2100)throw new Error('Choose a year');
 const weeks=yearWeeks(year),index=new Map(weeks.map((w,i)=>[w,i])),n=weeks.length,staff=staffWeeks(projects,office,today);
 const at=log=>{const w=mondayOf(log?.date);return w==null?undefined:index.get(w);};
 const rows=projects.map(p=>{const data=new Array(n).fill(0);for(const log of p.logs||[]){const i=at(log),m=logMinutes(log);if(i===undefined||!m)continue;data[i]+=m;}return {code:String(p.code),name:String(p.name||''),data,total:data.reduce((a,b)=>a+b,0)};}).filter(r=>r.total>0);
 rows.sort((a,b)=>b.total-a.total||a.code.localeCompare(b.code));
 const others=new Array(n).fill(0),off=new Array(n).fill(0);
 for(const log of office){const i=at(log),m=logMinutes(log);if(i===undefined||!m)continue;(officeKind(log.module_detail?.name||log.task?.name)==='off'?off:others)[i]+=m;}
 const h=list=>list.map(m=>Math.round(m/60)),shown=rows.slice(0,top),rest=new Array(n).fill(0);
 for(const r of rows.slice(top))r.data.forEach((m,i)=>rest[i]+=m);
 const count=weeks.map(w=>staff.get(w)?.size||0);
 return {year,weeks,projects:shown.map(r=>({code:r.code,name:r.name,total:Math.round(r.total/60),data:h(r.data)})),rest:h(rest),restCount:Math.max(0,rows.length-top),restProjects:rows.slice(top).map(r=>({code:r.code,name:r.name,total:Math.round(r.total/60)})),others:h(others),off:h(off),people:count,capacity:count.map(c=>c*40)};
}
// The total of one week (projects, rest, others and off) in hours.
export const weekTotal=(o,i)=>o.projects.reduce((s,p)=>s+p.data[i],0)+o.rest[i]+o.others[i]+o.off[i];
