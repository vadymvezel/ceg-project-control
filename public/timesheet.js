// Timesheet rules shared by the server (timesheet.mjs) and the browser (timesheet-panel.js): what a row may hold, how
// hours are typed, the person's code, and the order of the Excel export (decided with the director, 12 Dec 2026):
// people by code (OAK, OAL, OMB…); inside, projects by number, rows of one project in the order they were added, then
// Vacation, Others and the person's total. Hours are kept only in CEG One (not in Zoho).

export const PROJECT_PREFIX='CEG-TX-';
// Work done on a mark or a category. UPDATE and REVISION ask who the change came through and why.
// Works of each stage. Erection follows Zoho's erection task lists (26520: Coordination, Modelling, Revit support,
// Annotation, Details annotation, Checked, Revision), plus Update with what it came through.
export const WORKS_PRODUCTION=['DRAWING','CHECK','UPDATE','REVISION','CREATE/ SETTINGS REVIT FILES','COORDINATION'];
export const WORKS_ERECTION=['MODELLING','ANNOTATION','REVIT SUPPORT','CHECK','UPDATE','REVISION','COORDINATION'];
export const WORKS=[...new Set([...WORKS_PRODUCTION,...WORKS_ERECTION])];
export const worksFor=stage=>stage==='ERECTION'?WORKS_ERECTION:WORKS_PRODUCTION;
// Coordination is on a category (Production or Erection), never on single marks: one row for the category.
export const STAGES=['PRODUCTION','ERECTION'];
export const noMarks=work=>work==='COORDINATION';
export const SOURCES=['Client','PM','PE','CEG UKR','A/E/GC'];
export const needsSource=work=>work==='UPDATE'||work==='REVISION';
// Work that is not on marks: one row for the whole category.
// Categories without a mark list: the Erection task lists of Zoho (Foundation, Horizontal framing, Vertical framing,
// Stair framing) and Production plates.
export const SHEET_CATEGORIES=['ERECTION-FOUNDATION','ERECTION-HORIZONTAL FRAMING','ERECTION-VERTICAL FRAMING','ERECTION-STAIR FRAMING','ERECTION-DETAILS','PRODUCTION-PLATES'];
// Names as people read them, not in capitals: works by their label, categories word by word ("52X52 COLUMN" →
// "52X52 Column", "28\" DEEP PLB" → "28\" Deep PLB"); short words and words with figures stay as they are.
export const WORK_NAMES={DRAWING:'Drawing',CHECK:'Check',UPDATE:'Update',REVISION:'Revision','CREATE/ SETTINGS REVIT FILES':'Create / settings Revit files',
 COORDINATION:'Coordination',MODELLING:'Modelling',ANNOTATION:'Annotation','REVIT SUPPORT':'Revit support'};
export const workName=w=>WORK_NAMES[w]||String(w||'').charAt(0)+String(w||'').slice(1).toLowerCase();
export const categoryName=n=>String(n||'').replace(/^(PRODUCTION|ERECTION)-/,'').split(' ').map(x=>/^[A-Za-z]{4,}$/.test(x)?x.charAt(0).toUpperCase()+x.slice(1).toLowerCase():x).join(' ');
// The two rows every week has, at the bottom of a person's block.
export const VACATION={code:'VACATION',category:'',work:'Vacation',mark:''};
export const SICK={code:'SICK',category:'',work:'Sick',mark:''};
export const TIMEOFF={code:'TIMEOFF',category:'',work:'Time off',mark:''};
export const OTHERS={code:'OTHERS',category:'',work:'GENERAL (Education, Codes, Revit Families, Project clarification, etc.) (OTHERS)',mark:''};
// Vacation, Sick and Time off each have their own row (decided 12 Dec 2026), then Others.
export const FIXED=[VACATION,SICK,TIMEOFF];
export const FIXED_LABEL={VACATION:'Vacation',SICK:'Sick',TIMEOFF:'Time off',OTHERS:'Others'};
export const isSpecial=code=>code==='OTHERS'||FIXED.some(f=>f.code===code);
export const specialOrder=code=>['VACATION','SICK','TIMEOFF','OTHERS'].indexOf(code);
export const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const fail=m=>Object.assign(Error(m),{status:400});

// The Monday of the week of a date (YYYY-MM-DD), in the local calendar.
export function weekStart(value=new Date()){
 const d=typeof value==='string'?new Date(value+'T12:00:00'):new Date(value);if(Number.isNaN(d.getTime()))throw fail('Unknown week.');
 d.setDate(d.getDate()-((d.getDay()+6)%7));return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function addDays(day,n){const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
export function cleanWeek(week){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(week||'')))throw fail('Unknown week.');if(weekStart(week)!==week)throw fail('A week starts on Monday.');return week;}

// "1:30", "1.5", "1,5", "90m", "2" → minutes; "" → 0. At most 24 hours a day.
export function parseHours(text){
 const s=String(text??'').trim().replace(',','.');if(!s)return 0;let m;
 if((m=s.match(/^(\d{1,2}):([0-5]\d)$/)))m=Number(m[1])*60+Number(m[2]);
 else if((m=s.match(/^(\d{1,3})m$/i)))m=Number(m[1]);
 else if(/^\d{1,2}(\.\d{1,2})?$/.test(s))m=Math.round(Number(s)*60);
 else throw fail('Type hours as 1:30 or 1.5');
 if(m>24*60)throw fail('A day has at most 24 hours');return m;
}
export const formatHours=min=>{min=Math.round(Number(min)||0);return min?`${Math.floor(min/60)}:${String(min%60).padStart(2,'0')}`:'';};
export const total=minutes=>(minutes||[]).reduce((a,b)=>a+(Number(b)||0),0);

// The person's code in the export: O + first letters of the first and last name (Artemii Lemekha → OAL).
// A one-word name that is already short (OVV, the dev account) is used as it is.
export function personCode(name){const w=String(name||'').trim().split(/\s+/).filter(Boolean);if(w.length===1&&w[0].length<=4)return w[0].toUpperCase();return ('O'+(w[0]?.[0]||'')+(w.length>1?w[w.length-1][0]:'')).toUpperCase();}

// A row as a person adds it: a project with a category, work and mark ('' = the whole category), or one of the two
// special rows. Update and Revision need who it came through.
export function cleanRow(v){
 const code=String(v?.code??'').trim();
 {const f=FIXED.find(x=>x.code===code);if(f)return {...f,source:'',reason:''};}
 if(code==='OTHERS')return {...OTHERS,source:'',reason:''};
 if(!/^\d{5}$/.test(code))throw fail('Choose a project');
 const category=String(v.category??'').trim().slice(0,80),work=String(v.work??'').trim(),mark=String(v.mark??'').trim().slice(0,60);
 if(!WORKS.includes(work))throw fail('Choose the work');
 if(!category)throw fail('Choose a category');
 if(noMarks(work))return {code,category,work,mark:'',source:'',reason:''};
 const source=needsSource(work)?String(v.source??''):'';if(needsSource(work)&&!SOURCES.includes(source))throw fail(`Choose who the ${work.toLowerCase()} came through`);
 return {code,category,work,mark,source,reason:needsSource(work)?String(v.reason??'').trim().slice(0,200):''};
}

// Rows of one week for the export, in the agreed order. rows: {person,code,category,work,mark,minutes:[7],position};
// people: {id,name}. Marks of one category and work add up to one line.
export function exportBlocks(rows,people,n=7){const zero=()=>Array(n).fill(0),idx=[...Array(n).keys()];
 const byPerson=new Map();
 for(const r of rows){if(!byPerson.has(r.person))byPerson.set(r.person,[]);byPerson.get(r.person).push(r);}
 const named=[...byPerson.keys()].map(id=>{const p=people.find(x=>x.id===id);const name=p?.name||id;return {id,name,code:personCode(name)};})
  .sort((a,b)=>a.code.localeCompare(b.code)||a.name.localeCompare(b.name));
 return named.map(p=>{
  const list=[...byPerson.get(p.id)].sort((a,b)=>(a.position??0)-(b.position??0)),lines=new Map();
  for(const r of list){if(isSpecial(r.code))continue;const k=[r.code,r.work,r.category].join('|');
   if(!lines.has(k))lines.set(k,{project:PROJECT_PREFIX+r.code,code:r.code,work:r.work,category:r.category,minutes:zero(),order:lines.size});
   const l=lines.get(k);(r.minutes||[]).forEach((m,i)=>l.minutes[i]+=Number(m)||0);}
  const work=[...lines.values()].filter(l=>total(l.minutes)>0).sort((a,b)=>a.code.localeCompare(b.code)||a.order-b.order);
  const special=code=>{const m=zero();list.filter(r=>r.code===code).forEach(r=>(r.minutes||[]).forEach((x,i)=>m[i]+=Number(x)||0));return m;};
  const off=FIXED.map(f=>({code:f.code,label:f.work,minutes:special(f.code)})),others=special('OTHERS'),sum=idx.map(i=>work.reduce((a,l)=>a+l.minutes[i],0)+off.reduce((a,o)=>a+o.minutes[i],0)+others[i]);
  return {...p,work,off,others,sum};
 });
}

// A month (YYYY-MM): its weeks (Monday) with the days of each that fall in the month (0 = Monday).
export function monthWeeks(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month||'')))throw fail('Unknown month.');
 const first=month+'-01',days=new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate(),last=`${month}-${String(days).padStart(2,'0')}`,out=[];
 for(let w=weekStart(first);w<=last;w=addDays(w,7)){const inMonth=[0,1,2,3,4,5,6].filter(i=>{const d=addDays(w,i);return d>=first&&d<=last;});
  out.push({week:w,from:addDays(w,inMonth[0]),to:addDays(w,inMonth[inMonth.length-1]),days:inMonth});}
 return out;
}
export const monthOf=(day=weekStart())=>String(day).slice(0,7);
export function addMonths(month,n){const d=new Date(Number(month.slice(0,4)),Number(month.slice(5,7))-1+n,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;}
// The rows of a month's weeks as one row per person and line, with minutes per week (only days in the month).
export function foldMonth(rows,month){
 const weeks=monthWeeks(month),at=new Map(weeks.map((w,i)=>[w.week,i])),out=new Map();
 for(const r of rows){const wi=at.get(r.week);if(wi==null)continue;const k=[r.person,r.code,r.category,r.work,r.mark].join('|');
  if(!out.has(k))out.set(k,{...r,minutes:Array(weeks.length).fill(0),position:wi*10000+(r.position||0)});
  out.get(k).minutes[wi]+=weeks[wi].days.reduce((a,d)=>a+(Number(r.minutes?.[d])||0),0);}
 return [...out.values()];
}

// Time log period (the administrator's setting, like Zoho's "Log past time"): hours can be typed for today and the
// `days` days before it; older days are closed, for new hours always and for changing hours already there only with
// applyOnEdit. Future days stay open. People in `exclude` are not limited. days null = no limit.
export const localDay=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export function cleanPeriod(v){const n=v?.days===''||v?.days==null?null:Number(v.days);
 if(n!=null&&!(Number.isInteger(n)&&n>=0&&n<=365))throw fail('Days: a whole number from 0 to 365, or empty for no limit');
 return {days:n,applyOnEdit:!!v?.applyOnEdit,exclude:[...new Set((Array.isArray(v?.exclude)?v.exclude:[]).map(String).filter(Boolean))].slice(0,500)};}
export function dayClosed(day,{period,person,today=localDay(),editing=false}){
 if(!period||period.days==null||period.exclude?.includes(String(person)))return false;if(editing&&!period.applyOnEdit)return false;
 return day<addDays(today,-period.days);}

// The last working day before today (Monday → Friday), holidays skipped: the day a reminder looks at.
export function lastWorkday(today=localDay(),holidays=[]){const off=new Set(holidays);let d=addDays(today,-1);
 for(let i=0;i<14;i++,d=addDays(d,-1)){const w=new Date(d+'T12:00:00').getDay();if(w!==0&&w!==6&&!off.has(d))return d;}return addDays(today,-1);}
