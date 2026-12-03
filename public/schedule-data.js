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
