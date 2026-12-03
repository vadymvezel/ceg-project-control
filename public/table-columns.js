import {packageStatuses,healthStatuses,clientName,productionMinutes,newestProjectFirst,nextSubmission} from './project-data.js';
const known=value=>value==null||value===''||value==='Unknown'?null:value;
const totalHours=project=>project.auto.hours?Object.values(project.auto.hours).reduce((sum,value)=>sum+value,0):null;
export const columns={
 project:{label:'Project',type:'text',value:p=>`${p.code} ${p.name} ${clientName(p)||''}`,sortValue:p=>p.code},
 name:{label:'Project name',type:'text',value:p=>p.name},
 client:{label:'Client',type:'choice',value:p=>clientName(p)},
 team:{label:'Team',type:'choice',options:['Revit','Tekla','Unknown'],value:p=>known(p.auto.team)},
 ...Object.fromEntries(['Foundation','Horizontal','Vertical','Stairs'].map(key=>[key,{label:key,type:'choice',options:packageStatuses,value:p=>known(p.manual.erection[key])}])),
 erectionStages:{label:'Erection stages',type:'choice',options:packageStatuses,value:p=>Object.values(p.manual.erection).map(known)},
 masters:{label:'Masters',type:'choice',options:packageStatuses,value:p=>known(p.manual.masters)},
 nextSubmission:{label:'Next submission',type:'date',value:p=>nextSubmission(p.manual)?.[1]||null},
 erectionHours:{label:'Erection hours',type:'hours',value:p=>p.auto.hours?.erection??null},
 productionHours:{label:'Production hours',type:'hours',value:p=>productionMinutes(p.auto.hours)},
 totalHours:{label:'Total logged hours',type:'hours',value:totalHours},
 erectionModelers:{label:'Erection modelers',type:'number',value:p=>p.auto.erectionModelers??null},
 modelers:{label:'Production modelers',type:'number',value:p=>p.auto.modelers??null},
 total:{label:'Total tickets',type:'number',value:p=>p.auto.tickets?.total??null},
 drawn:{label:'Drawn',type:'number',value:p=>p.auto.tickets?.drawn??null},
 checked:{label:'Checked',type:'number',value:p=>p.auto.tickets?.checked??null},
 jobUse:{label:'Submitted',type:'number',value:p=>p.auto.tickets?.jobUse??null},
 drawnRatio:{label:'Drawn completion (%)',type:'percent',value:p=>Number.isFinite(p.auto.tickets?.drawn)&&p.auto.tickets?.total>0?p.auto.tickets.drawn/p.auto.tickets.total*100:null},
 start:{label:'Project start',type:'date',value:p=>p.manual.startOverride||p.auto.start||null},
 finish:{label:'Expected finish',type:'date',value:p=>p.manual.expectedFinish||null},
 risk:{label:'Project status',type:'choice',options:healthStatuses,value:p=>known(p.manual.risk),sortValue:p=>({Complete:1,'On track':2,'On hold':4,'HOLD (Sub)':4,'HOLD (A/E)':4,'At risk':5,Blocked:6}[p.manual.risk]??null)},
 updated:{label:'Last updated',type:'datetime',value:p=>p.auto.lastSynced||null},
 lastNote:{label:'Last note',type:'datetime',value:p=>p.lastComment?.at||null}
};
export const viewColumns={
 compact:['project','risk','nextSubmission','erectionHours','erectionModelers','masters','drawn','lastNote'],
 all:['project','client','team','Foundation','Horizontal','Vertical','Stairs','erectionHours','erectionModelers','masters','drawn','checked','jobUse','total','productionHours','modelers','start','finish','updated'],
 overview:['project','team','erectionStages','drawnRatio','masters','jobUse','finish','start','updated','erectionHours','productionHours','modelers','checked'],
 production:['project','team','masters','drawn','checked','total','jobUse','erectionHours','productionHours','modelers','finish','start','updated']
};
export const sortPresets={newest:{key:'project',direction:'desc'},code:{key:'project',direction:'asc'},name:{key:'name',direction:'asc'},finish:{key:'finish',direction:'asc'},hours:{key:'totalHours',direction:'desc'},risk:{key:'risk',direction:'desc'},erectionHours:{key:'erectionHours',direction:'desc'},productionHours:{key:'productionHours',direction:'desc'},modelers:{key:'modelers',direction:'desc'},erectionModelers:{key:'erectionModelers',direction:'desc'},total:{key:'total',direction:'desc'},drawn:{key:'drawn',direction:'desc'},checked:{key:'checked',direction:'desc'},jobUse:{key:'jobUse',direction:'desc'}};
export const emptyKey='__EMPTY__';
export const choiceKey=value=>known(value)==null?emptyKey:String(value);
export function parseRangeNumber(value,type){
 const text=String(value??'').trim().replace(/\s/g,'');if(!text)return null;
 if(type==='hours'){
  if(/^\d+:\d{2}$/.test(text)){const [hours,minutes]=text.split(':').map(Number),total=hours*60+minutes;if(minutes<60&&Number.isSafeInteger(total))return total;}
  else if(/^\d+(?:[.,]\d+)?$/.test(text)){const total=Math.round(Number(text.replace(',','.'))*60);if(Number.isSafeInteger(total))return total;}
  throw Error('Enter hours as 500 or 500:30. Minutes must be 00–59.');
 }
 if(!(type==='percent'?/^\d+(?:\.\d+)?$/:/^\d+$/).test(text)||!Number.isFinite(Number(text)))throw Error('Enter a valid non-negative number.');
 return Number(text);
}
export function filterDay(value,type){
 if(!value)return null;if(type==='date')return String(value).slice(0,10);
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return null;
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date),part=type=>parts.find(value=>value.type===type).value;
 return `${part('year')}-${part('month')}-${part('day')}`;
}
function matches(project,key,rule){
 const column=columns[key];if(!column)return true;const value=column.value(project),missing=Array.isArray(value)?value.every(item=>known(item)==null):known(value)==null;
 if(rule.emptyOnly)return missing;
 if(column.type==='choice')return !Array.isArray(rule.values)||(Array.isArray(value)?value:[value]).some(item=>rule.values.includes(choiceKey(item)));
 if(column.type==='text')return !rule.query||String(value??'').toLocaleLowerCase('en-GB').includes(rule.query.toLocaleLowerCase('en-GB'));
 if(column.type==='date'||column.type==='datetime'){const day=filterDay(value,column.type);return (!rule.from&&!rule.to)||!!day&&(!rule.from||day>=rule.from)&&(!rule.to||day<=rule.to);}
 return (rule.min==null&&rule.max==null)||Number.isFinite(value)&&(rule.min==null||value>=rule.min)&&(rule.max==null||value<=rule.max);
}
export function filterTableProjects(projects,filters={}){return projects.filter(project=>Object.entries(filters).every(([key,rule])=>matches(project,key,rule)));}
export function sortTableProjects(projects,{key='project',direction='desc'}={}){
 if(key==='project'&&direction==='desc')return [...projects].sort(newestProjectFirst);
 const column=columns[key]||columns.project,collator=new Intl.Collator('en-GB',{numeric:true,sensitivity:'base'});
 const value=project=>{const raw=(column.sortValue||column.value)(project);return column.type==='datetime'&&raw?Date.parse(raw):Array.isArray(raw)?known(raw.filter(Boolean).join(', ')):known(raw);};
 return [...projects].sort((a,b)=>{const x=value(a),y=value(b),empty=v=>v==null||typeof v==='number'&&!Number.isFinite(v);if(empty(x)||empty(y))return empty(x)&&empty(y)?collator.compare(a.code,b.code):empty(x)?1:-1;const compare=typeof x==='number'&&typeof y==='number'?x-y:collator.compare(String(x),String(y));return compare*(direction==='desc'?-1:1)||collator.compare(a.code,b.code);});
}
