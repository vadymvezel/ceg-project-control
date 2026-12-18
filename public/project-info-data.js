// Rules and figures of the project information window (B+), shared by the server and the browser.
import {excelCategories} from './project-data.js';

// Status of a Production category of a project. The steps in order (In progress … Job use are also set automatically
// from Zoho and the PDF folders), then Hold (CEG) = held by us and Hold (A/E) = waiting for the architect or engineer.
export const categoryStatuses=[['not_started','Not started'],['in_progress','In progress'],['drawn','Drawn'],['checking','Checking'],['checked','Checked'],['job_use','Job use'],['hold_ceg','Hold (CEG)'],['hold_ae','Hold (A/E)']];
export const categoryStatusLabel=key=>(categoryStatuses.find(s=>s[0]===key)||categoryStatuses[0])[1];
const stepRank={not_started:0,in_progress:1,drawn:2,checking:3,checked:4,job_use:5};
// Drawn / Checked UKR / Checked USA / JU of one category, counted as "at least this far": a mark checked in UKR is
// also drawn. With the PDF folders read (~Production) only the PDFs count, not Zoho (17 Dec 2026: Zoho was often behind); without
// them, Zoho. A mark counts when its PDF is in a folder that far along: Drawn and later
// = drawn; UKR Redmarks, Ready and later = checked UKR; USA Redmarks, In USA, Job use = checked USA; Job use = JU.
// items: [{name, drawn, checkedUkr, checkedUsa}] (Zoho flags, null when Zoho is not connected); stageOf(mark) → the
// PDF stage key or ''. A column is null (shown "—") only when neither Zoho nor the PDF folders know anything.
const stageRank={drawn:1,ukr:2,ready:3,redmarks:4,inusa:5,jobuse:6};
export function categoryCounts(items,stageOf=()=>'',pdfKnown=false){
 const zoho=!items.some(i=>i.drawn==null);if(!zoho&&!pdfKnown)return {drawn:null,checkedUkr:null,checkedUsa:null,ju:null};
 const rank=i=>stageRank[stageOf(i.name)]||0,n=test=>items.filter(test).length;
 return {
  drawn:n(i=>pdfKnown?rank(i)>=1:i.drawn||i.checkedUkr||i.checkedUsa),
  checkedUkr:n(i=>pdfKnown?rank(i)>=2:i.checkedUkr||i.checkedUsa),
  checkedUsa:n(i=>pdfKnown?rank(i)>=4:i.checkedUsa),
  ju:pdfKnown?n(i=>rank(i)>=6):null
 };
}
// The step a category has reached by its drawings (n from categoryCounts, total = marks of the category):
// Job use = every mark in Job use; Checked = every mark checked in UKR; Checking = every mark drawn and checking begun
// (only once all are drawn); Drawn = every mark drawn; In progress = at least one drawn; else Not started.
export function autoCategoryStep(n,total){
 if(!total||!n)return 'not_started';const all=k=>(n[k]||0)>=total;
 if(all('ju'))return 'job_use';if(all('checkedUkr'))return 'checked';if(all('drawn'))return (n.checkedUkr||0)>0?'checking':'drawn';
 return (n.drawn||0)>0?'in_progress':'not_started';
}
// The status shown for a category. A Hold someone chose always stays. Otherwise the further of the chosen step and the
// step the drawings have reached (auto = the drawings decided it), so it never goes back below a chosen step.
export function shownCategoryStatus(saved,n,total){
 const chosen=saved?.status||'not_started';if(!(chosen in stepRank))return {status:chosen,auto:false};
 const auto=autoCategoryStep(n,total);return stepRank[auto]>stepRank[chosen]?{status:auto,auto:true}:{status:chosen,auto:false};
}
// The status of every Production category as Project overview shows it, for the Production tab of the element window.
// cats: {categories:[{id,name}], items:[{name,categoryId,drawn…}]} of the whole project (not one submittal); rows: the
// Production Excel's rows with their PDF stage (r.pdf.status); pdfKnown: the PDF folders were read; saved: the stored
// statuses ({category,status,note,version}). → Map name → {status, auto, version, note}.
export function categoryStatusMap(cats,rows=[],pdfKnown=false,saved=[]){
 const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,''),stage=new Map();
 if(pdfKnown)for(const r of rows){const k=key(r.mark),st=r.pdf?.status;if(st&&(stageRank[st]||0)>(stageRank[stage.get(k)]||0))stage.set(k,st);}
 const stored=new Map((saved||[]).map(c=>[c.category,c])),out=new Map();
 for(const c of cats?.categories||[]){const list=(cats.items||[]).filter(i=>i.categoryId===c.id),s=stored.get(c.name);
  const shown=shownCategoryStatus(s,categoryCounts(list,m=>stage.get(key(m))||'',pdfKnown),list.length);
  out.set(c.name,{...shown,version:s?.version||0,note:s?.note||''});}
 return out;
}
// The notes of a category are kept like the notes of a mark (element-notes.mjs), under this key, so they stay as messages.
export const categoryNoteKey=name=>'category:'+String(name??'').trim();
// Sorting the Production table. rows: [{name,status,total,drawn,checkedUkr,checkedUsa,ju,note}]; by: a column key
// ('' = the order of the Production Excel); dir 1 = ascending, -1 = descending. Status sorts by the steps in order
// (Not started … Job use), then Hold (CEG), Hold (A/E); unknown counts (—) go last; equal rows keep A–Z by name.
export const categorySortKeys=['category','status','total','drawn','checkedUkr','checkedUsa','ju','note'];
const statusOrder=k=>Math.max(0,categoryStatuses.findIndex(s=>s[0]===k));
export function sortCategoryRows(rows,by='',dir=1){
 const list=[...rows];if(!categorySortKeys.includes(by))return list;
 const byName=(a,b)=>String(a.name).localeCompare(String(b.name),undefined,{numeric:true});
 if(by==='category')return list.sort((a,b)=>dir*byName(a,b));
 if(by==='note')return list.sort((a,b)=>(!a.note)-(!b.note)||dir*String(a.note).localeCompare(String(b.note))||byName(a,b));
 const val=r=>by==='status'?statusOrder(r.status):r[by];
 return list.sort((a,b)=>{const x=val(a),y=val(b);if(x==null||y==null)return (x==null)-(y==null)||byName(a,b);return dir*(x-y)||byName(a,b);});
}
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,max);
const bad=message=>Object.assign(Error(message),{status:400});

export function validateCategoryStatus(value){
 const category=clean(value?.category,120);if(!category)throw bad('Choose a category.');
 const status=String(value?.status||'not_started');if(!categoryStatuses.some(s=>s[0]===status))throw bad('Unknown category status.');
 const note=clean(String(value?.note??'').replace(/\s+/g,' '),300);
 return {category,status,note};
}

// A comment under a status: erection:<Foundation|Horizontal|Vertical|Stairs>, phase:<id> (FAB / SUE / SUW projects),
// masters or production.
export const statusSection=/^(erection:(Foundation|Horizontal|Vertical|Stairs)|phase:[A-Za-z0-9_-]{1,40}|masters|production)$/;
export function validateStatusComment(value){
 const section=String(value?.section||'');if(!statusSection.test(section))throw bad('Unknown status for a comment.');
 const body=clean(value?.body,500);if(!body)throw bad('Write a comment first.');
 return {section,body};
}

// ---- Hours: plan vs actual -------------------------------------------------------------------------------------
const DAY=86400000;
export const dayNum=s=>Math.round(Date.parse(String(s).slice(0,10)+'T00:00:00Z')/DAY);
export const dayStr=n=>new Date(n*DAY).toISOString().slice(0,10);
const weekend=n=>{const w=new Date(n*DAY).getUTCDay();return w===0||w===6;};

// Planned minutes per day from the project's Team assignments: load % of an 8-hour working day, Monday to Friday,
// holidays excluded. assignments: [{code,start,end,load}], holidays: [{day}].
export function plannedDays(assignments,code,holidays=[]){
 const off=new Set(holidays.map(h=>h.day)),out=new Map();
 for(const a of assignments||[]){if(code&&a.code!==code)continue;
  for(let n=dayNum(a.start),e=dayNum(a.end);n<=e;n++){const d=dayStr(n);if(weekend(n)||off.has(d))continue;out.set(d,(out.get(d)||0)+Math.round(Number(a.load)*4.8));}}
 return out;
}

// Cumulative actual hours, the plan and a forecast at the pace of the last `paceDays` days.
// actual: Map or [[date, minutes]] of logged minutes per day; plan: Map date → planned minutes.
// The plan starts from what was already logged the day before its first planned day, so a plan made in the middle of a
// project is compared with the work from then on, not with the whole history.
// Returns null without logged or planned work.
export function hoursTimeline({actual,plan=new Map(),today,deadline=null,paceDays=56}){
 const logs=new Map(actual instanceof Map?actual:actual||[]),t=dayNum(today);
 const days=[...logs.keys(),...plan.keys()].map(dayNum);if(!days.length)return null;
 const from=Math.min(...days),lastLog=Math.max(from,...[...logs.keys()].map(dayNum).filter(n=>n<=t));
 const actualCum=[];let sum=0;for(let n=from;n<=Math.min(t,Math.max(lastLog,t));n++){sum+=logs.get(dayStr(n))||0;actualCum.push([n,sum]);}
 const done=sum,cumAt=n=>{let c=0;for(const [k,v] of actualCum){if(k>n)break;c=v;}return c;};
 const planKeys=[...plan.keys()].map(dayNum).sort((a,b)=>a-b),planned=planKeys.length>0;
 let planCum=[],planTotal=null,planToDate=null;
 if(planned){const start=planKeys[0],end=planKeys.at(-1);let c=cumAt(start-1);planCum.push([start-1,c]);for(let n=start;n<=end;n++){c+=plan.get(dayStr(n))||0;planCum.push([n,c]);}
  planTotal=c;planToDate=t<start?cumAt(start-1):t>=end?c:planCum.find(([n])=>n===t)[1];}
 const recent=actualCum.filter(([n])=>n>t-paceDays&&n<=t),pace=recent.length?(done-cumAt(t-paceDays))/paceDays:0;
 const remaining=planned?Math.max(0,planTotal-done):null;
 const finish=planned&&remaining===0?t:planned&&pace>0?t+Math.ceil(remaining/pace):null;
 const dl=deadline?dayNum(deadline):null;
 return {from:dayStr(from),to:dayStr(Math.max(t,planned?planKeys.at(-1):t,finish??t,dl??t)),today:dayStr(t),
  actual:actualCum.map(([n,c])=>[dayStr(n),c]),plan:planCum.map(([n,c])=>[dayStr(n),c]),done,planTotal,planToDate,
  gap:planned?done-planToDate:null,pacePerDay:Math.round(pace),finish:finish==null?null:dayStr(finish),deadline:deadline||null,
  daysVsDeadline:finish!=null&&dl!=null?finish-dl:null};
}
// The element window's By category and list filters count like the project window: a mark is drawn / checked /
// submitted when its furthest PDF folder says so (used only where the PDF folders are read).
// rows = the Production Excel rows with their pdf; items = excelCategories(...).items. Returns new items.
export function withFolderStages(items,rows){
 const key=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,''),best=new Map();
 for(const r of rows||[]){const k=key(r.mark),rk=stageRank[r.pdf?.status]||0;if(rk>(best.get(k)||0))best.set(k,rk);}
 return (items||[]).map(i=>{const rk=best.get(key(i.name))||0,usa=rk>=4,ukr=rk>=2;
  return {...i,drawn:rk>=1,checkedUkr:ukr,checked:ukr,checkedUsa:usa,jobUse:rk>=6};});
}
// Drawn / Checked / Submitted of a whole project by its PDFs, for Project overview and the cards of the project window:
// rows = the Production Excel rows with their pdf. null without marks.
export function pdfTickets(rows){
 const items=withFolderStages(excelCategories(rows,[],false).items,rows),n=k=>items.filter(i=>i[k]).length;
 return items.length?{total:items.length,drawn:n('drawn'),checked:n('checked'),jobUse:n('jobUse')}:null;
}
