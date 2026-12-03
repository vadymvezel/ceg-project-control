export function minutes(value) {
 if(typeof value!=='string'||!/^\d+:\d{2}$/.test(value))throw new Error('Unsupported Time Log duration');
 const [h,m]=value.split(':').map(Number);if(m>59)throw new Error('Invalid minutes');return h*60+m;
}

export function flattenLogs(rows) {return rows.flatMap(row=>row.log_details?row.log_details.map(log=>({...log,date:log.date||row.date})):[row]);}

export function taskClassifier(lists,mapping={}) {
 const byList=mapping.tasklists||{},byPhase=mapping.milestones||{},listMap=new Map(lists.map(list=>[String(list.id),list]));
 return task=>{
  const category=byList[String(task?.tasklist?.id)]||byPhase[String(listMap.get(String(task?.tasklist?.id))?.milestone?.id||task?.milestone?.id)]||'unmapped';
  return ['erection','production','checking'].includes(category)?category:'unmapped';
 };
}

export function timeLogRegister(tasks,logs,lists,mapping={}) {
 const classify=taskClassifier(lists,mapping),taskMap=new Map(tasks.map(task=>[String(task.id),task])),people=new Map();
 const hours={erection:0,production:0,checking:0,unmapped:0};let unassignedMinutes=0;
 for(const log of logs){
  const category=classify(taskMap.get(String(log.module_detail?.id))),duration=minutes(log.log_hour||log.hours);hours[category]+=duration;
  const id=log.owner?.zpuid==null?'':String(log.owner.zpuid);if(!id){unassignedMinutes+=duration;continue;}
  const suppliedName=typeof log.owner.name==='string'?log.owner.name.trim():'';
  if(!people.has(id))people.set(id,{id,name:suppliedName||`Zoho user ${id}`,named:!!suppliedName,hours:{erection:0,production:0,checking:0,unmapped:0},categories:new Set(),logCount:0});
  const person=people.get(id);if(suppliedName){person.name=suppliedName;person.named=true;}person.hours[category]+=duration;person.categories.add(category);person.logCount++;
 }
 const items=[...people.values()].map(person=>({id:person.id,name:person.name,erectionMinutes:person.hours.erection,productionMinutes:person.hours.production+person.hours.checking,totalMinutes:Object.values(person.hours).reduce((n,value)=>n+value,0),erection:person.categories.has('erection'),production:person.categories.has('production')||person.categories.has('checking'),logCount:person.logCount})).sort((a,b)=>b.totalMinutes-a.totalMinutes||a.name.localeCompare(b.name));
 const rules=[...Object.values(mapping.tasklists||{}),...Object.values(mapping.milestones||{})];
 return {items,hours,unassignedMinutes,erectionModelers:rules.includes('erection')?items.filter(person=>person.erection).length:null,modelers:rules.some(rule=>rule==='production'||rule==='checking')?items.filter(person=>person.production).length:null};
}
