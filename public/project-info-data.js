// Rules and figures of the project information window (B+), shared by the server and the browser.

// Status of a Production category of a project, set in the project window. Hold (CEG) = held by us, Hold (A/E) = waiting
// for the architect or engineer.
export const categoryStatuses=[['not_started','Not started'],['in_progress','In progress'],['hold_ceg','Hold (CEG)'],['hold_ae','Hold (A/E)']];
export const categoryStatusLabel=key=>(categoryStatuses.find(s=>s[0]===key)||categoryStatuses[0])[1];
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
