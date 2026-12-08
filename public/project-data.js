export const packageStatuses = ['Unknown','Not started','In progress','Checking','HOLD (CEG)','HOLD (A/E)','For Approval','Re-submitted','IFC','Not in scope'];
// Package statuses used before 1.1 renamed: Done → For Approval, Submitted → IFC, On hold → HOLD (CEG).
const legacyPackageStatus={Done:'For Approval',Submitted:'IFC','On hold':'HOLD (CEG)'};
export const packageStatusOf=status=>legacyPackageStatus[status]||status;
export const deliveredStatuses=['For Approval','Re-submitted','IFC'];
export const isHoldStatus=status=>status==='On hold'||/^HOLD \((CEG|Sub|A\/E)\)$/.test(status||'');
export function normalizePackageStatuses(manual){
 if(!manual||typeof manual!=='object')return manual;
 const out={...manual};
 if(manual.erection)out.erection=Object.fromEntries(Object.entries(manual.erection).map(([k,s])=>[k,packageStatusOf(s)]));
 for(const k of ['masters','productionStatus','erectionStatus'])if(k in manual)out[k]=packageStatusOf(manual[k]);
 if(manual.phases)out.phases=Object.fromEntries(Object.entries(manual.phases).map(([id,p])=>[id,p&&typeof p==='object'?{...p,status:packageStatusOf(p.status)}:p]));
 return out;
}
export const healthStatuses = ['Unknown','On track','At risk','On hold','HOLD (Sub)','HOLD (A/E)','Blocked','Complete'];
export const submissionKeys = ['Foundation','Horizontal','Vertical','Stairs','Masters','Production'];
export function newestProjectFirst(a,b){const numbered=code=>/^\d{5}$/.test(code);return Number(!numbered(a.code))-Number(!numbered(b.code))||String(b.code).localeCompare(String(a.code),'en-GB',{numeric:true,sensitivity:'base'});}

// Every package (four Erection stages + Masters) is finished or out of scope, and at least one was really delivered.
const closedPackage=[...deliveredStatuses,'Not in scope'];
export const isClosedPackage=status=>closedPackage.includes(packageStatusOf(status));
export function allPackagesClosed(manual){
 const statuses=[...submissionKeys.slice(0,4).map(key=>manual?.erection?.[key]),manual?.masters].map(packageStatusOf);
 return statuses.every(status=>closedPackage.includes(status))&&statuses.some(status=>deliveredStatuses.includes(status));
}
// Non-typical projects: their own phases replace Foundation / Horizontal / Vertical / Stairs.
const subs=(group,sectors)=>sectors.map((s,i)=>({id:`${group}-${i+1}`,name:`${group} SUB#${i+1}`,short:`${group}${i+1}`,sectors:s}));
export const customPhases={
 '26545':[
  {group:'FAB',title:'FAB Proper (Grids E-J)',items:subs('FAB',['Sectors 28/29 & 48/49','Sectors 30 & 50','Sectors 27 & 47','Sectors 31 & 51','Sectors 26 & 46','Sectors 32 & 52'])},
  {group:'SUE',title:'SUE (Grids A-C)',items:subs('SUE',['Sectors 68 & 69','Sector 70','Sector 67','Sector 71','Sector 66','Sector 72'])},
  {group:'SUW',title:'SUW (Grids L-N)',items:subs('SUW',['Sectors 08 & 09','Sector 10','Sector 07','Sector 11','Sector 06','Sector 12'])}
 ]
};
const phaseIndex=new Map(Object.values(customPhases).flatMap(groups=>groups.flatMap(g=>g.items.map(item=>[item.id,item]))));
export const phaseInfo=id=>phaseIndex.get(id)||null;
export const isPhaseKey=key=>phaseIndex.has(key);
export const phaseStatus=(manual,id)=>manual?.phases?.[id]?.status||'Unknown';
export const phaseDate=(manual,id)=>manual?.phases?.[id]?.date||'';
export function editManualField(manual,field,value){
 if(field!=='risk'&&!/^(submissionDates|actualSubmissions)\.|\.(date|submitted)$/.test(field))value=packageStatusOf(value);
 if(field.startsWith('phases.')){
  const [,id,prop]=field.split('.');if(!isPhaseKey(id)||!['status','date','submitted'].includes(prop))throw Error('Unknown phase field');
  if(prop==='status'&&!packageStatuses.includes(value))throw Error('Invalid package status');
  const old=manual.phases?.[id]||{status:'Unknown',date:''};return {...manual,phases:{...manual.phases,[id]:{...old,[prop]:value}}};
 }
 if(field==='masters'){if(!packageStatuses.includes(value))throw Error('Invalid package status');return {...manual,masters:value};}
 if(['erectionStatus','productionStatus'].includes(field)){if(!packageStatuses.includes(value))throw Error('Invalid package status');return {...manual,[field]:value};}
 if(field==='risk'){if(!healthStatuses.includes(value))throw Error('Invalid project status');return {...manual,risk:value};}
 const [group,key,...rest]=field.split('.');if(rest.length)throw Error('Unknown manual field');
 if(group==='erection'&&submissionKeys.slice(0,4).includes(key)){if(!packageStatuses.includes(value))throw Error('Invalid package status');return {...manual,erection:{...manual.erection,[key]:value}};}
 if(group==='submissionDates'&&submissionKeys.includes(key))return {...manual,submissionDates:{...manual.submissionDates,[key]:value}};
 if(group==='actualSubmissions'&&submissionKeys.includes(key))return {...manual,actualSubmissions:{...manual.actualSubmissions,[key]:value}};
 throw Error('Unknown manual field');
}

// Keep the source categories intact; the director sees one combined Production total.
export function productionMinutes(hours) {
 if(!Number.isFinite(hours?.production)||!Number.isFinite(hours?.checking))return null;
 return hours.production+hours.checking;
}

export function clientName(project) {
 return project.manual?.clientOverride?.trim()||project.auto?.client||null;
}

export function ticketRemaining(tickets,metric) {
 if(!['drawn','checked','jobUse'].includes(metric)||!Number.isSafeInteger(tickets?.total)||!Number.isSafeInteger(tickets?.[metric]))return null;
 return tickets.total-tickets[metric];
}

export const healthLabel=status=>status==='On hold'?'HOLD (CEG)':status;
// While the whole project is on hold (HOLD (CEG) / (Sub) / (A/E)), its open erection packages are shown with that hold
// too. Display only: the saved package status is kept and shows again when the project goes back to work. Delivered
// packages, Not in scope and a package already on hold keep their own status.
export const projectHold=manual=>isHoldStatus(manual?.risk)?healthLabel(manual.risk):null;
export function shownPackageStatus(manual,status){
 const own=packageStatusOf(status||'Unknown'),hold=projectHold(manual);
 return hold&&!isClosedPackage(own)&&!isHoldStatus(own)?hold:own;
}
const packageField={Masters:'masters',Production:'productionStatus'};
export const packageStatus=(manual,key)=>isPhaseKey(key)?phaseStatus(manual,key):packageField[key]?manual?.[packageField[key]]:manual?.erection?.[key];
// The nearest planned submission among packages that are still open.
export function nextSubmission(manual){
 const open=submissionKeys.map(key=>[key,manual?.submissionDates?.[key]]).filter(([key,date])=>date&&!closedPackage.includes(packageStatus(manual,key)))
  .concat(Object.entries(manual?.phases||{}).filter(([id,p])=>isPhaseKey(id)&&p?.date&&!closedPackage.includes(p.status)).map(([id,p])=>[id,p.date]));
 return open.sort((a,b)=>a[1].localeCompare(b[1]))[0]||null;
}
export function statusTone(status) {
 if(status==='Not in scope')return 'scope';
 if(status==='For Approval'||status==='Done')return 'gold';
 if(status==='Re-submitted')return 'indigo';
 if(status==='Complete')return 'green';
 if(status==='IFC'||status==='Submitted')return 'teal';
 if(status==='HOLD (CEG)'||status==='On hold')return 'orange';
 if(status==='HOLD (A/E)')return 'brown';
 if(status==='HOLD (Sub)')return 'rose';
 if(['On track','In progress'].includes(status))return 'blue';
 if(status==='Checking')return 'purple';
 if(status==='At risk')return 'yellow';
 if(status==='Blocked')return 'red';
 return 'neutral';
}

export function filterProjects(projects,{query='',team='',statuses=[]}={}) {
 const q=query.toLocaleLowerCase('en-GB').trim(),selected=new Set(statuses);
 return projects.filter(project=>(!team||project.auto.team===team)&&(!selected.size||selected.has(project.manual.risk))&&`${project.code} ${project.name} ${clientName(project)||''}`.toLocaleLowerCase('en-GB').includes(q));
}

// Finds the Zoho element categories a chat channel is about ("DT's" → "DT's", "Shearwalls" → "Shear walls",
// "Columns" → "Columns (FAB)", "Columns (SUE)"…). Names are compared without case, spaces, punctuation and a plural s;
// when no name is equal, a category that starts or ends with the channel name (or the other way round) counts:
// "Slabs" finds "Solid Slabs", "Beams" finds "IT-Beams" and "R-Beams". Returns ids.
export function matchElementCategories(categories,name) {
 const norm=text=>String(text||'').toLowerCase().replace(/\([^)]*\)/g,'').replace(/[^a-z0-9а-яіїєґ]+/g,'').replace(/s$/,'');
 const target=norm(name);if(!target)return [];
 const list=(categories||[]).map(item=>({id:item.id,key:norm(item.name)}));
 const exact=list.filter(item=>item.key===target);if(exact.length)return exact.map(item=>item.id);
 return list.filter(item=>item.key&&(item.key.startsWith(target)||item.key.endsWith(target)||target.startsWith(item.key)||target.endsWith(item.key))).map(item=>item.id);
}

// The stage an element has reached, the furthest of Drawn → Checked UKR → Checked USA → Job use (Zoho CHECK tasks).
export function elementStage(item) {
 if(item?.jobUse)return {key:'jobuse',label:'Job use'};if(item?.checkedUsa)return {key:'usa',label:'Checked USA'};
 if(item?.checkedUkr)return {key:'ukr',label:'Checked UKR'};if(item?.drawn)return {key:'drawn',label:'Drawn'};return {key:'none',label:'Not drawn'};
}
// Ready: the drawing is done and checked in Ukraine, but not yet sent to the USA (not checked there, not submitted).
export const elementReady=item=>!!item?.checkedUkr&&!item.checkedUsa&&!item.jobUse;

// The categories of the element window from the project's Production Excel (its FAMILY / CATEGORY column) instead of
// the Zoho task lists: one element per unique mark of a category, in the order the Excel lists them. Drawn, Checked
// and Submitted come from the Zoho element with the same mark (letters and digits, case ignored: T-003 = t003); a mark
// Zoho does not have counts as not drawn. Without Zoho data at all those counts are unknown (null).
// rows: [{category, mark}], zohoItems: [{name:'26535_T-003', drawn, checkedUkr, checkedUsa, jobUse, status}].
export function excelCategories(rows,zohoItems,zohoAvailable=true) {
 const key=m=>String(m||'').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]+/g,'');
 const zoho=new Map((zohoItems||[]).map(item=>[key(String(item.name).replace(/^\d{5}_/,'')),item]));
 const categories=[],items=[],seen=new Set();
 for(const r of rows||[]){
  const name=String(r.category||'').trim()||'—',id='excel:'+name,mark=String(r.mark||'').trim();
  if(!categories.some(c=>c.id===id))categories.push({id,name});
  if(!mark||seen.has(id+'\n'+key(mark)))continue;seen.add(id+'\n'+key(mark));
  const z=zoho.get(key(mark)),flag=k=>zohoAvailable?!!z?.[k]:null;
  items.push({name:mark,category:name,categoryId:id,status:z?.status||'',drawn:flag('drawn'),checkedUkr:flag('checkedUkr'),checkedUsa:flag('checkedUsa'),jobUse:flag('jobUse')});
 }
 return {categories,items};
}
