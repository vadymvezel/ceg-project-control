// Team → Month: a month calendar of the team — birthdays (day and month), anniversaries with CEG, time off (vacation, sick leave, day off…) past
// and coming, and public holidays. Shared by the browser and the tests: the pure helpers build the weeks and say what
// happens on each day; monthHtml draws it. Geometry comes from CSS classes only (the Content Security Policy).
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const pad=n=>String(n).padStart(2,'0');
export const ymd=(y,m,d)=>`${y}-${pad(m+1)}-${pad(d)}`;
export const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
const weekDays=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const isLeap=y=>y%4===0&&(y%100!==0||y%400===0);

// The weeks shown for a month (y, m = 0…11): Monday to Sunday, from the week of the 1st to the week of the last day.
export function monthWeeks(y,m){
 const first=new Date(Date.UTC(y,m,1)),shift=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(y,m+1,0)).getUTCDate(),weeks=[];
 let cur=Date.UTC(y,m,1-shift);
 while(weeks.length<6){const w=[];for(let i=0;i<7;i++){const d=new Date(cur);w.push({day:ymd(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()),n:d.getUTCDate(),inMonth:d.getUTCMonth()===m,weekend:i>=5});cur+=864e5;}
  weeks.push(w);if(Date.UTC(y,m,days)<cur)break;}
 return weeks;
}
// The day a birthday ("MM-DD") falls on in a year; 29 February is the 28th in other years.
export function birthdayIn(year,mmdd){const [mo,d]=String(mmdd).split('-').map(Number);return ymd(year,mo-1,mo===2&&d===29&&!isLeap(year)?28:d);}
// The anniversary with CEG in a year: {day, years}, or null before the first full year.
export function anniversaryIn(year,start){const years=year-Number(String(start).slice(0,4));return years>0?{day:birthdayIn(year,String(start).slice(5)),years}:null;}
export const yearsText=n=>`${n} year${n===1?'':'s'}`;
// Everything that happens on each day of the weeks: {birthdays:[name], jubilees:[{name, years}], off:[{…timeOff, past}], holiday}.
export function monthEvents(weeks,{people=[],timeOff=[],holidays=[]},today){
 const first=weeks[0][0].day,last=weeks.at(-1)[6].day,years=[...new Set([first.slice(0,4),last.slice(0,4)])].map(Number),map=new Map();
 const at=day=>{if(!map.has(day))map.set(day,{birthdays:[],jubilees:[],off:[],holiday:null});return map.get(day);};
 for(const p of people)if(p.birthday)for(const y of years){const d=birthdayIn(y,p.birthday);if(d>=first&&d<=last)at(d).birthdays.push(p.name);}
 for(const p of people)if(p.startDate)for(const y of years){const a=anniversaryIn(y,p.startDate);if(a&&a.day>=first&&a.day<=last)at(a.day).jubilees.push({name:p.name,years:a.years});}
 for(const o of timeOff){if(o.end<first||o.start>last)continue;
  for(const w of weeks)for(const c of w)if(c.day>=o.start&&c.day<=o.end)at(c.day).off.push({...o,past:o.end<today,first:c.day===o.start,last:c.day===o.end});}
 for(const h of holidays)if(h.day>=first&&h.day<=last)at(h.day).holiday=h.name;
 return map;
}
// Coming up in the next `days` days from today: birthdays, anniversaries and time off that has not ended, nearest first.
export function upcoming({people=[],timeOff=[]},today,days=45){
 const end=new Date(Date.parse(today+'T00:00:00Z')+days*864e5).toISOString().slice(0,10),y=+today.slice(0,4),out=[];
 for(const p of people)if(p.birthday)for(const yy of [y,y+1]){const d=birthdayIn(yy,p.birthday);if(d>=today&&d<=end){out.push({kind:'birthday',day:d,name:p.name});break;}}
 for(const p of people)if(p.startDate)for(const yy of [y,y+1]){const a=anniversaryIn(yy,p.startDate);if(a&&a.day>=today&&a.day<=end){out.push({kind:'jubilee',day:a.day,name:p.name,years:a.years});break;}}
 for(const o of timeOff)if(o.end>=today&&o.start<=end)out.push({kind:'off',day:o.start<today?today:o.start,name:o.person,off:o,now:o.start<=today});
 return out.sort((a,b)=>a.day.localeCompare(b.day)||a.name.localeCompare(b.name));
}
const offClass=k=>({'Vacation':'vac','Sick leave':'sick','Day off':'dayoff'}[k]||'other');
const first=n=>String(n).split(/\s+/)[0];
const short=d=>{const [y,m,dd]=d.split('-');return `${+dd} ${monthNames[+m-1].slice(0,3)}`;};

// The month page: calendar on the left, "Coming up" on the right. people = the people shown (team filter applied).
export function monthHtml({y,m,data,people,today}){
 const names=new Set(people.map(p=>p.name)),timeOff=data.timeOff.filter(o=>names.has(o.person)),weeks=monthWeeks(y,m),ev=monthEvents(weeks,{people,timeOff,holidays:data.holidays},today);
 const inMonth=pref=>[...ev.entries()].filter(([d])=>d.startsWith(pref));
 const pref=ymd(y,m,1).slice(0,7),bdays=inMonth(pref).reduce((n,[,e])=>n+e.birthdays.length,0),jubs=inMonth(pref).reduce((n,[,e])=>n+e.jubilees.length,0);
 const offPeople=new Set(timeOff.filter(o=>o.start.slice(0,7)<=pref&&o.end.slice(0,7)>=pref).map(o=>o.person)).size;
 const cell=c=>{const e=ev.get(c.day)||{birthdays:[],jubilees:[],off:[],holiday:null},more=e.birthdays.length+e.jubilees.length+e.off.length>4;
  const items=[...e.birthdays.map(n=>`<button type="button" class="tm-chip tm-bday" data-tm-person="${esc(n)}" title="🎂 Birthday: ${esc(n)}">🎂 ${esc(first(n))}</button>`),
   ...e.jubilees.map(j=>`<button type="button" class="tm-chip tm-jub" data-tm-person="${esc(j.name)}" title="🎉 ${esc(j.name)}: ${yearsText(j.years)} with CEG">🎉 ${yearsText(j.years)} · ${esc(first(j.name))}</button>`),
   ...e.off.map(o=>`<button type="button" class="tm-chip tm-off ${offClass(o.kind)}${o.past?' past':''}${o.first?' starts':''}${o.last?' ends':''}" data-tm-off="${o.id}" title="${esc(o.person)} · ${esc(o.kind)} ${esc(short(o.start))} – ${esc(short(o.end))}${o.note?' · '+esc(o.note):''}${o.past?' (past)':''}">${esc(first(o.person))}</button>`)];
  return `<div class="tm-day${c.inMonth?'':' out'}${c.weekend?' wkend':''}${e.holiday?' hol':''}${c.day===today?' today':''}${c.day<today?' gone':''}" data-tm-day="${c.day}" role="gridcell" tabindex="${c.day===today?0:-1}" aria-label="${esc(short(c.day))}${e.holiday?', holiday '+esc(e.holiday):''}${e.birthdays.length?', birthdays: '+esc(e.birthdays.join(', ')):''}${e.jubilees.length?', with CEG: '+esc(e.jubilees.map(j=>`${j.name} ${yearsText(j.years)}`).join(', ')):''}${e.off.length?', away: '+esc(e.off.map(o=>o.person).join(', ')):''}">
   <div class="tm-num"><span>${c.n}</span>${e.holiday?`<em title="${esc(e.holiday)}">${esc(e.holiday)}</em>`:''}</div><div class="tm-items">${items.slice(0,4).join('')}${more?`<span class="tm-more">+${items.length-4} more</span>`:''}</div></div>`;};
 const soon=upcoming({people,timeOff},today);
 return `<div class="tm-wrap"><div class="tm-cal"><div class="tm-title"><h3>${monthNames[m]} ${y}</h3><span class="tm-sum">🎂 ${bdays} birthday${bdays===1?'':'s'} · ${jubs?`🎉 ${jubs} anniversar${jubs===1?'y':'ies'} · `:''}🏖 ${offPeople} ${offPeople===1?'person':'people'} away${data.holidays.some(h=>h.day.startsWith(pref))?' · holidays in red':''}</span></div>
  <div class="tm-grid" role="grid" aria-label="${monthNames[m]} ${y}"><div class="tm-row tm-head" role="row">${weekDays.map((d,i)=>`<div class="tm-wd${i>=5?' wkend':''}" role="columnheader">${d}</div>`).join('')}</div>
  ${weeks.map(w=>`<div class="tm-row" role="row">${w.map(cell).join('')}</div>`).join('')}</div>
  <div class="tm-key"><span><i class="tm-chip tm-bday">🎂</i> Birthday</span><span><i class="tm-chip tm-jub">🎉</i> Years with CEG</span><span><i class="tm-chip tm-off vac"></i> Vacation</span><span><i class="tm-chip tm-off sick"></i> Sick leave</span><span><i class="tm-chip tm-off dayoff"></i> Day off</span><span><i class="tm-chip tm-off other"></i> Other</span><span><i class="tm-chip tm-off vac past"></i> Past</span><span><i class="tm-key-hol"></i> Holiday</span></div></div>
  <aside class="tm-side"><h4>Coming up · 45 days</h4>${soon.length?soon.map(s=>s.kind==='birthday'?`<button type="button" class="tm-soon" data-tm-person="${esc(s.name)}"><b>🎂 ${esc(short(s.day))}</b><span>${esc(s.name)}</span><small>${s.day===today?'today!':'birthday'}</small></button>`
   :s.kind==='jubilee'?`<button type="button" class="tm-soon jub" data-tm-person="${esc(s.name)}"><b>🎉 ${esc(short(s.day))}</b><span>${esc(s.name)}</span><small>${yearsText(s.years)} with CEG${s.day===today?' · today!':''}</small></button>`
   :`<button type="button" class="tm-soon off ${offClass(s.off.kind)}" data-tm-off="${s.off.id}"><b>${s.now?'now':esc(short(s.day))}</b><span>${esc(s.name)}</span><small>${esc(s.off.kind)} until ${esc(short(s.off.end))}</small></button>`).join(''):'<p class="tm-none">Nothing in the next 45 days.</p>'}
  <button type="button" class="primary tm-mine" data-tm-mine>✉🎂🏖 My e-mail, birthday & time off</button><button type="button" class="button tm-bdays" data-tm-bdays>🎂🎉 Birthdays and start dates…</button><p class="tm-hint">Click a day to add time off; click a name to open it.</p></aside></div>`;
}
