const DAY=86400000;
export function dayNumber(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const n=Date.parse(value+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===value?n/DAY:null;}
export const dayString=value=>new Date(value*DAY).toISOString().slice(0,10);
export const addDays=(value,days)=>dayString(dayNumber(value)+days);
export const calendarToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function dateLabel(value,year=false){return value?new Date(value+'T12:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',...(year?{year:'numeric'}:{})}):'—';}
export function validateForecast(start,end){
 if((start===null||start==='')&&(end===null||end===''))return {start:null,end:null};
 const a=dayNumber(start),b=dayNumber(end);if(a===null||b===null)throw Error('Choose valid start and finish dates.');
 if(a<dayNumber('2000-01-01')||b>dayNumber('2100-12-31'))throw Error('Choose dates between 2000 and 2100.');
 if(b<a)throw Error('Forecast finish cannot be before its start.');return {start,end};
}
export function shiftForecast(period,days){return {start:addDays(period.start,days),end:addDays(period.end,days)};}
export function resizeForecast(period,edge,days){const next={...period};if(edge==='start')next.start=dayString(Math.min(dayNumber(period.end),dayNumber(period.start)+days));else if(edge==='end')next.end=dayString(Math.max(dayNumber(period.start),dayNumber(period.end)+days));else throw Error('Unknown forecast edge');return next;}
export const periodDays=period=>dayNumber(period.end)-dayNumber(period.start)+1;
export function calendarExtent(rows,today=calendarToday()){
 const dates=rows.flatMap(r=>[r.actual?.start,r.actual?.end,r.forecast?.start,r.forecast?.end,r.submission]).filter(d=>dayNumber(d)!==null),now=dayNumber(today);
 let from=dates.length?Math.min(...dates.map(dayNumber)):now-14,to=dates.length?Math.max(...dates.map(dayNumber)):now+69;
 if(!dates.length||to>=now-90){from=Math.min(from,now-7);to=Math.max(to,now+35);}
 from-=7;to+=14;if(to-from<83)to=from+83;return {from,to};
}
export function calendarTicks(from,to,pixelsPerDay){
 const months=[],ticks=[];let monthStart=from;
 for(let n=from;n<=to;n++){const d=new Date(n*DAY),next=n+1,first=n===from||d.getUTCDate()===1;
  if(first){if(n>from){months[months.length-1].days=n-monthStart;}monthStart=n;months.push({day:n,days:to-n+1,label:d.toLocaleDateString('en-GB',{timeZone:'UTC',month:'long',year:'numeric'})});}
  if(pixelsPerDay>=22)ticks.push({day:n,days:1,label:String(d.getUTCDate()),minor:d.toLocaleDateString('en-GB',{weekday:'narrow',timeZone:'UTC'}),weekend:[0,6].includes(d.getUTCDay())});
  else if(pixelsPerDay>=7&&d.getUTCDay()===1)ticks.push({day:n,days:Math.min(7,to-n+1),label:d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',timeZone:'UTC'})});
  else if(pixelsPerDay>=2&&pixelsPerDay<7&&d.getUTCDate()===1)ticks.push({day:n,days:Math.min(31,to-n+1),label:d.toLocaleDateString('en-GB',{month:'short',timeZone:'UTC'})});
  else if(pixelsPerDay<2&&d.getUTCDate()===1&&d.getUTCMonth()%3===0)ticks.push({day:n,days:90,label:'Q'+(Math.floor(d.getUTCMonth()/3)+1)+' '+d.getUTCFullYear()});
 }
 return {months,ticks};
}
// Hold and Blocked periods for the calendar, in day numbers clipped to the view: `marked` says the start is a real
// day (a vertical line is drawn there), `open` that the project has not come back yet (the line runs to today).
// The same period from the project status and from the section status is shown once.
export function holdSpans(holds,from,to,today=calendarToday()){
 const seen=new Set(),out=[],now=dayNumber(today);
 for(const h of holds||[]){if(h.status!=='hold'&&h.status!=='block')continue;const id=h.status+'|'+h.start+'|'+(h.end||'');if(seen.has(id))continue;seen.add(id);
  const marked=dayNumber(h.start)!==null&&h.start>'2000',start=marked?dayNumber(h.start):from,end=h.end?dayNumber(h.end)-1:now;
  if(end<start||end<from||start>to)continue;out.push({status:h.status,start:Math.max(start,from),end:Math.min(end,to),marked:marked&&start>=from,open:!h.end,since:marked?h.start:null,until:h.end||null,...(h.field?{field:h.field,label:h.label,reason:h.reason||'',reasonBy:h.reasonBy||'',reasonAt:h.reasonAt||null}:{})});}
 return out.sort((a,b)=>a.start-b.start);
}
// Order of the projects in the calendar, in groups for the menu: [group, [[key, label]…]]. reverse turns any order round.
export const calendarSortGroups=[
 ['Project',[['newest','Newest first'],['code','Number ↑'],['name','Name A–Z'],['team','Team (Revit, Tekla)']]],
 ['Status',[['status','Problems first'],['hold','Longest on hold'],['erection','Erection status'],['production','Production status']]],
 ['Dates',[['finish','Finishing first'],['started','Started first'],['submission','Next submission'],['forecastStart','Forecast start'],['work','Latest work']]],
 ['Hours',[['hours','Most hours'],['recent','Most hours, last 4 weeks'],['erectionHours','Most Erection hours'],['productionHours','Most Production hours']]]];
export const calendarSorts=calendarSortGroups.flatMap(([,list])=>list);
const statusRank=['Blocked','HOLD (A/E)','HOLD (Sub)','On hold','At risk','On track','Unknown','Complete'];
const packageRank=['HOLD (A/E)','HOLD (CEG)','In progress','Checking','Not started','Unknown','For Approval','Re-submitted','IFC','Not in scope'];
export function sortProjectCodes(codes,rows,projects,by='newest',{reverse=false,today=calendarToday()}={}){
 const info=new Map(codes.map(c=>[c,{p:projects.find(p=>p.code===c),rows:rows.filter(r=>r.projectCode===c)}]));
 const num=(a,b)=>String(a).localeCompare(String(b),'en-GB',{numeric:true,sensitivity:'base'});
 const numbered=c=>/^\d{5}$/.test(c),newest=(a,b)=>Number(!numbered(a))-Number(!numbered(b))||num(b,a);
 const rs=c=>info.get(c).rows,sum=(c,test)=>rs(c).filter(r=>!r.summary&&test(r)).reduce((t,r)=>t+(r.actual?.minutes||0),0);
 const since=dayString(dayNumber(today)-27);
 const next=c=>rs(c).filter(r=>r.submission&&!r.actualSubmission).map(r=>r.submission).sort()[0]||'9999';
 const last=c=>rs(c).map(r=>r.actual?.end).filter(Boolean).sort().at(-1)||'';
 const first=c=>rs(c).map(r=>r.actual?.start).filter(Boolean).sort()[0]||'9999';
 const finish=c=>rs(c).filter(r=>r.summary&&r.forecast).map(r=>r.forecast.end).sort().at(-1)||last(c)||'9999';
 const fstart=c=>rs(c).filter(r=>r.forecast).map(r=>r.forecast.start).sort()[0]||'9999';
 const held=c=>rs(c).flatMap(r=>r.holds||[]).filter(h=>!h.end&&(h.status==='hold'||h.status==='block')).map(h=>h.start).sort()[0]||'9999';
 const recent=c=>rs(c).filter(r=>!r.summary).reduce((t,r)=>t+Object.entries(r.actual?.days||{}).filter(([d])=>d>=since&&d<=today).reduce((x,[,m])=>x+m,0),0);
 const rank=c=>{const i=statusRank.indexOf(info.get(c).p?.manual?.risk||'Unknown');return i<0?statusRank.length:i;};
 const pkg=(c,key)=>{const r=rs(c).find(x=>x.key.endsWith(key)||x.key===key),i=packageRank.indexOf(r?.manualStatus||'Unknown');return i<0?packageRank.length:i;};
 const team=c=>({Revit:0,Tekla:1}[info.get(c).p?.auto?.team??rs(c)[0]?.team]??2);
 const text=(a,b)=>a.localeCompare(b),most=f=>(a,b)=>f(b)-f(a)||newest(a,b);
 const cmp={newest,code:num,name:(a,b)=>String(info.get(a).p?.name||'').localeCompare(String(info.get(b).p?.name||''),'en-GB',{sensitivity:'base'})||num(a,b),
  team:(a,b)=>team(a)-team(b)||newest(a,b),status:(a,b)=>rank(a)-rank(b)||newest(a,b),hold:(a,b)=>text(held(a),held(b))||rank(a)-rank(b)||newest(a,b),
  erection:(a,b)=>pkg(a,'erection:all')-pkg(b,'erection:all')||newest(a,b),production:(a,b)=>pkg(a,'production:all')-pkg(b,'production:all')||newest(a,b),
  finish:(a,b)=>text(finish(a),finish(b))||newest(a,b),started:(a,b)=>text(first(a),first(b))||newest(a,b),submission:(a,b)=>text(next(a),next(b))||newest(a,b),
  forecastStart:(a,b)=>text(fstart(a),fstart(b))||newest(a,b),work:(a,b)=>text(last(b),last(a))||newest(a,b),
  hours:most(c=>sum(c,()=>true)),recent:most(recent),erectionHours:most(c=>sum(c,r=>r.group==='erection')),productionHours:most(c=>sum(c,r=>r.group==='production'))}[by]||newest;
 const out=codes.slice().sort(cmp);return reverse?out.reverse():out;
}
// Drawings progress of each Zoho task list by the PDF folders (/api/elements?pdf=1): total = the marks (Zoho tasks) of
// the list, drawn = those whose PDF is in Drawn or a later folder. Map(listId → {total, drawn}), or null when the
// project folder is not found.
export function pdfProgress(elements){
 if(!elements?.pdfAvailable)return null;const out=new Map();
 for(const i of elements.items||[]){const id=String(i.categoryId),x=out.get(id)||{total:0,drawn:0};x.total++;if(i.pdf)x.drawn++;out.set(id,x);}
 return out;
}
