import {taskClassifier,minutes} from './time-logs.mjs';
import {dayNumber,validateForecast} from './public/schedule-data.js';
import {customPhases} from './public/project-data.js';
const baseStages=[['Foundation',/foundation/i],['Horizontal',/horizontal\s*framing/i],['Vertical',/vertical\s*framing/i],['Stairs',/stair\s*framing/i]];
const clean=value=>String(value||'').replace(/^\d{5}[\s_-]*/,'').trim();
const emptyActual=()=>({start:null,end:null,minutes:0,logCount:0,undatedLogs:0,days:{}});
function addLog(actual,log){const duration=minutes(log.log_hour||log.hours);actual.minutes+=duration;actual.logCount++;if(!duration)return;const date=log.date?.slice(0,10);if(dayNumber(date)===null){actual.undatedLogs++;return;}actual.days[date]=(actual.days[date]||0)+duration;if(!actual.start||date<actual.start)actual.start=date;if(!actual.end||date>actual.end)actual.end=date;}
function combine(rows){const result=emptyActual();for(const r of rows){const a=r.actual;result.minutes+=a.minutes;result.logCount+=a.logCount;result.undatedLogs+=a.undatedLogs;for(const [day,m] of Object.entries(a.days||{}))result.days[day]=(result.days[day]||0)+m;if(a.start&&(!result.start||a.start<result.start))result.start=a.start;if(a.end&&(!result.end||a.end>result.end))result.end=a.end;}return result;}
// Periods when a status was On hold or Blocked, rebuilt from the saved edit history (only edits made in this application are known).
const statusOf=(manual,field)=>field?.startsWith('phases.')?manual?.phases?.[field.split('.')[1]]?.status:field==='risk'||field==='masters'||field==='erectionStatus'||field==='productionStatus'?manual?.[field]:manual?.erection?.[field.replace('erection.','')];
export function holdPeriods(history,field){
 if(!field||!history.length)return [];const kind=v=>v==='On hold'||/^HOLD \((CEG|Sub|A\/E)\)$/.test(v||'')?'hold':v==='Blocked'?'block':null,out=[];let open=null;
 const initial=kind(statusOf(history[0].before,field));if(initial)open={start:'1970-01-01',status:initial};
 for(const e of history){const now=kind(statusOf(e.after,field));if(open&&now!==open.status){out.push({...open,end:e.day});open=null;}if(now&&!open)open={start:e.day,status:now};}
 if(open)out.push({...open,end:null});return out;
}
// Why something is on hold: the note the app asks for when a status is set to HOLD, "⏸ HOLD (Sub) · F on hold · reason".
// A tag without a letter is the project itself (field risk); otherwise F/H/V/S/M/P or a phase (FAB1).
const tagField=tag=>{if(/^HOLD \((CEG|Sub|A\/E)\)$/.test(tag))return 'risk';const m=/^(\S+) (?:on hold|HOLD \((?:CEG|A\/E)\))$/.exec(tag);if(!m)return null;
 const own={F:'erection.Foundation',H:'erection.Horizontal',V:'erection.Vertical',S:'erection.Stairs',M:'masters',P:'productionStatus'}[m[1]];if(own)return own;
 const phase=Object.values(customPhases).flatMap(groups=>groups.flatMap(g=>g.items)).find(i=>i.short===m[1]);return phase?'phases.'+phase.id+'.status':null;};
export function holdReasons(notes){
 return (notes||[]).flatMap(n=>{const m=/^⏸ ([\s\S]*)$/.exec(n.text||'');if(!m)return [];const parts=m[1].split(' · '),fields=[];while(parts.length&&tagField(parts[0]))fields.push(tagField(parts.shift()));
  const text=parts.join(' · ').trim();return fields.length&&text?[{fields,text,by:n.author||'',at:n.at}]:[];});
}
// The hold periods of a field with its status word and the last reason written during each.
function explainedHolds(history,field,reasons){
 return holdPeriods(history,field).map(h=>{const during=day=>day>=h.start&&(!h.end||day<h.end||h.start===h.end),held=v=>/^(On hold|Blocked|HOLD \(.+\))$/.test(v||'');
  const label=history.filter(e=>during(e.day)).map(e=>statusOf(e.after,field)).filter(held).at(-1)||statusOf(history[0].before,field),why=reasons.filter(r=>r.fields.includes(field)&&during(String(r.at).slice(0,10))).at(-1);
  return {...h,field,label,...(why?{reason:why.text,reasonBy:why.by,reasonAt:why.at}:{})};});
}
export function buildSchedule({project,tasks=[],logs=[],lists=[],mapping={},forecasts=[],history=[],notes=[],daily=false}){
 const reasons=holdReasons(notes);
 const plans=new Map(forecasts.map(p=>[p.row_key,p])),classify=taskClassifier(lists,mapping),listMap=new Map(lists.map(l=>[String(l.id),l])),rows=[],byKey=new Map();
 const row=(key,name,group,extra={})=>{if(byKey.has(key))return byKey.get(key);const saved=plans.get(key);const r={key,name,group,summary:false,actual:emptyActual(),taskCount:0,closedTasks:0,manualStatus:null,submission:null,forecast:saved?.start_day?{start:saved.start_day,end:saved.end_day}:null,version:saved?.version||0,updatedAt:saved?.updated_at||null,...extra};rows.push(r);byKey.set(key,r);return r;};
 const erection=row('erection:all','Erection','erection',{summary:true,statusField:'erectionStatus',manualStatus:project.manual?.erectionStatus||'Unknown'});
 const stageRows=baseStages.map(([key])=>row('erection:'+key,key==='Horizontal'?'Horizontal framing':key==='Vertical'?'Vertical framing':key==='Stairs'?'Stair framing':key,'erection',{statusField:'erection.'+key,manualStatus:project.manual?.erection?.[key]||'Unknown',submission:project.manual?.submissionDates?.[key]||null,submittedField:'actualSubmissions.'+key,actualSubmission:project.manual?.actualSubmissions?.[key]||null}));
 const production=row('production:all','Production','production',{summary:true,statusField:'productionStatus',manualStatus:project.manual?.productionStatus||'Unknown',submission:project.manual?.submissionDates?.Production||null,submittedField:'actualSubmissions.Production',actualSubmission:project.manual?.actualSubmissions?.Production||null});
 const masters=row('production:Masters','Masters','production',{statusField:'masters',manualStatus:project.manual?.masters||'Unknown',submission:project.manual?.submissionDates?.Masters||null,submittedField:'actualSubmissions.Masters',actualSubmission:project.manual?.actualSubmissions?.Masters||null});
 const category=list=>{
  const mapped=classify({tasklist:{id:String(list.id)},milestone:list.milestone});
  // Explicit phase names are source metadata when a new project's mapping is not configured yet.
  if(mapped!=='unmapped')return mapped==='checking'?'production':mapped;
  if(/^erection$/i.test(list.milestone?.name||''))return 'erection';if(/^production$/i.test(list.milestone?.name||''))return 'production';return 'other';
 };
 const rowForList=list=>{const group=category(list),name=clean(list.name)||'Unnamed section';if(group==='erection'){const index=baseStages.findIndex(([,regex])=>regex.test(name));return index>=0?stageRows[index]:row('erection:list:'+list.id,name,group,{listId:String(list.id)});}if(group==='production'&&/\bmasters?\b/i.test(name))return masters;return row(group+':list:'+list.id,name,group,{listId:String(list.id)});};
 const ordered=lists.slice().sort((a,b)=>(a.sequence?.milestone_sequence??1e9)-(b.sequence?.milestone_sequence??1e9)||(a.sequence?.project_sequence??1e9)-(b.sequence?.project_sequence??1e9)||clean(a.name).localeCompare(clean(b.name)));
 for(const list of ordered)rowForList(list);
 const assigned=new Map();for(const t of tasks){const list=listMap.get(String(t.tasklist?.id));let r;
  if(list)r=/(?:^|[^a-z])masters?(?:$|[^a-z])/i.test(t.name||'')&&category(list)==='production'?masters:rowForList(list);
  else{const cat=classify(t),phase=t.milestone?.name||'',group=cat==='erection'||/^erection$/i.test(phase)?'erection':['production','checking'].includes(cat)||/^production$/i.test(phase)?'production':'other';const index=group==='erection'?baseStages.findIndex(([,regex])=>regex.test(t.name||'')):-1;r=index>=0?stageRows[index]:row(group+':unlisted',group==='other'?'Other recorded work':'Other '+group+' work',group);}
  r.taskCount++;if(t.is_completed===true||t.status?.is_closed_type===true)r.closedTasks++;assigned.set(String(t.id),r);
 }
 const dailyMaps=new Map();
 for(const log of logs){const r=assigned.get(String(log.module_detail?.id))||row('other:missing-task','Work without task details','other');addLog(r.actual,log);
  if(daily){const date=log.date?.slice(0,10),m=minutes(log.log_hour||log.hours);if(dayNumber(date)!==null&&m){const name=(log.owner?.name||'').trim()||(log.owner?.zpuid==null?'Unassigned':'Zoho user '+log.owner.zpuid),map=dailyMaps.get(r.key)||new Map();map.set(date+'|'+name,(map.get(date+'|'+name)||0)+m);dailyMaps.set(r.key,map);}}}
 // Projects with their own phases: one Erection section per phase (status, planned submission, forecast).
 // Zoho logs stay on the original task lists, so their hours count in the Erection total but are not split by phase.
 const phaseGroups=customPhases[project.code];
 if(phaseGroups)for(const g of phaseGroups)for(const i of g.items)row('erection:phase:'+i.id,`${i.name} · ${i.sectors}`,'erection',{statusField:`phases.${i.id}.status`,manualStatus:project.manual?.phases?.[i.id]?.status||'Unknown',submission:project.manual?.phases?.[i.id]?.date||null,submittedField:`phases.${i.id}.submitted`,actualSubmission:project.manual?.phases?.[i.id]?.submitted||null,phaseGroup:g.title});
 // Summary bars do not count hours twice and never imply an actual completion date.
 for(const summary of [erection,production]){const children=rows.filter(r=>r.group===summary.group&&!r.summary);summary.actual=combine(children);summary.taskCount=children.reduce((s,r)=>s+r.taskCount,0);summary.closedTasks=children.reduce((s,r)=>s+r.closedTasks,0);summary.forecastSource=summary.forecast?'manual':null;
  if(!summary.forecast){const periods=children.map(r=>r.forecast).filter(Boolean);if(periods.length){summary.forecast={start:periods.map(p=>p.start).sort()[0],end:periods.map(p=>p.end).sort().at(-1)};summary.forecastSource='sections';}}
 }
 for(const r of rows){r.holds=[...explainedHolds(history,r.statusField,reasons),...explainedHolds(history,'risk',reasons)];if(daily&&!r.summary)r.daily=[...(dailyMaps.get(r.key)||[])].map(([k,minutes])=>{const [date,name]=[k.slice(0,10),k.slice(11)];return {date,name,minutes};});}
 for(const r of rows){r.projectCode=project.code;r.projectName=project.name;r.projectStart=project.manual?.startOverride||project.auto?.start||null;r.sourceKey=r.key;}
 // For phase projects the original Zoho erection lists are hidden after their hours were added to the Erection total.
 // (The daily view for the project charts keeps them, so people and hours per section stay visible there.)
 if(phaseGroups&&!daily){const keep=rows.filter(r=>r.group!=='erection'||r.summary||r.key.startsWith('erection:phase:'));rows.length=0;rows.push(...keep);}
 const groupOrder={erection:0,production:1,other:2};rows.sort((a,b)=>groupOrder[a.group]-groupOrder[b.group]);
 return {project:{code:project.code,name:project.name,team:project.auto?.team||null,start:project.manual?.startOverride||project.auto?.start||null},rows,totals:combine(rows.filter(r=>!r.summary)),source:{updatedAt:project.auto?.lastSynced||null,kind:project.auto?.sourceKind||null,period:project.auto?.sourcePeriod||null},forecastCount:rows.filter(r=>r.forecast).length};
}
export function buildPortfolio(schedules){
 const rows=schedules.flatMap(s=>s.rows.map(r=>({...r,key:s.project.code+'|'+r.key,team:s.project.team}))),totals=combine(rows.filter(r=>r.summary)),updates=schedules.map(s=>s.source.updatedAt).filter(Boolean).sort();
 return {portfolio:true,project:{code:'all',name:'All projects',team:null},projects:schedules.map(s=>s.project),rows,totals,source:{updatedAt:updates.at(-1)||null},forecastCount:rows.filter(r=>r.summary&&r.forecast).length};
}
export function createScheduleStore(store){
 const {db}=store;
 return {
  read(code){return db.all('SELECT * FROM calendar_forecasts WHERE code=?',code);},
  async save(code,key,period,version,allowedKeys){
   if(!allowedKeys.includes(key))throw Error('Unknown calendar section. Reload the project.');
   const {start,end}=validateForecast(period?.start,period?.end);if(!Number.isSafeInteger(version)||version<0)throw Error('Invalid forecast version.');
   const get=()=>db.get('SELECT * FROM calendar_forecasts WHERE code=? AND row_key=?',code,key);
   return db.tx(async()=>{const old=await get();if((old?.version||0)!==version)throw Object.assign(Error('This forecast changed in another window. Reloaded the latest dates; adjust it again.'),{status:409});
    if((old?.start_day||null)===start&&(old?.end_day||null)===end)return old||{code,row_key:key,start_day:null,end_day:null,version:0,updated_at:null};
    const stamp=new Date().toISOString();await db.run('INSERT INTO calendar_forecasts(code,row_key,start_day,end_day,version,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(code,row_key) DO UPDATE SET start_day=excluded.start_day,end_day=excluded.end_day,version=excluded.version,updated_at=excluded.updated_at',code,key,start,end,version+1,stamp);
    await store.log('live',code,'forecast',JSON.stringify({section:key,before:old?{start:old.start_day,end:old.end_day}:null,after:{start,end}}));store.touch?.();return get();
   });
  }
 };
}
