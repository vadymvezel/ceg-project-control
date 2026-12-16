// Team tab: who worked on what (Zoho time logs) and who is planned on what (assignments saved locally).
import {validateAssignment,validateTimeOff,validateHoliday,teamNames} from './public/team-data.js';
import {dayNumber,dayString} from './public/schedule-data.js';
const FACT_DAYS=180,PEOPLE_DAYS=120;
const assignable=r=>!r.summary&&(r.group==='erection'||r.group==='production')&&!/:unlisted$/.test(r.key);
// A birthday as day and month only: "MM-DD" (also "DD.MM" as typed); empty = none. 29 February is allowed.
export function cleanBirthday(v){
 const s=String(v??'').trim();if(!s)return null;let m=/^(\d{1,2})-(\d{1,2})$/.exec(s),mo,d;
 if(m){mo=+m[1];d=+m[2];}else if((m=/^(\d{1,2})\.(\d{1,2})$/.exec(s))){d=+m[1];mo=+m[2];}else throw Object.assign(Error('Birthday: day and month, e.g. 24.08.'),{status:400});
 const max=[31,29,31,30,31,30,31,31,30,31,30,31][mo-1];if(!max||d<1||d>max)throw Object.assign(Error('Birthday: no such day.'),{status:400});
 return String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0');
}
// The day a person started with CEG: "YYYY-MM-DD", a real day, not ahead of today by more than a year; empty = not known.
export function cleanStart(v,today=new Date().toISOString().slice(0,10)){
 const s=String(v??'').trim(),bad=m=>Object.assign(Error('With CEG since: '+m),{status:400});if(!s)return null;
 const t=/^\d{4}-\d{2}-\d{2}$/.test(s)?Date.parse(s+'T00:00:00Z'):NaN;if(Number.isNaN(t)||new Date(t).toISOString().slice(0,10)!==s)throw bad('no such day.');
 if(s<'1970-01-01'||t>Date.parse(today)+366*864e5)throw bad('check the year.');return s;
}
// The Team name of a signed-in person: the Team (Zoho) name equal to their full name in CEG One, or null.
export function teamNameFor(names,myName){const key=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase(),k=key(myName);return k?names.find(n=>key(n)===k)||null:null;}
export function createTeamStore(store){
 const {db}=store;
 const offShape=r=>({id:r.id,person:r.person,kind:r.kind,start:r.start_day,end:r.end_day,note:r.note,version:r.version,updatedAt:r.updated_at,origin:r.origin||''});
 const shape=r=>({id:r.id,person:r.person,code:r.code,workKey:r.work_key,start:r.start_day,end:r.end_day,load:r.load,note:r.note,check:!!r.check_flag,version:r.version,updatedAt:r.updated_at});
 const get=id=>db.get('SELECT * FROM team_assignments WHERE id=?',id),getOff=id=>db.get('SELECT * FROM team_timeoff WHERE id=?',id);
 const conflict=message=>Object.assign(Error(message),{status:409});
 return {
  async assignment(id){const r=await get(Number(id));return r?shape(r):null;},
  async assignments(){return (await db.all('SELECT * FROM team_assignments ORDER BY start_day,id')).map(shape);},
  async holidays(){return (await db.all('SELECT day,name FROM team_holidays ORDER BY day')).map(r=>({day:r.day,name:r.name}));},
  async saveHoliday(value){const v=validateHoliday(value);await db.tx(async()=>{await db.run('INSERT INTO team_holidays(day,name,updated_at) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at',v.day,v.name,new Date().toISOString());await store.log('live',null,'holiday',JSON.stringify({action:'added',after:v}));});return v;},
  async deleteHoliday(day){await db.tx(async()=>{const old=await db.get('SELECT day,name FROM team_holidays WHERE day=?',String(day||''));if(old){await db.run('DELETE FROM team_holidays WHERE day=?',old.day);await store.log('live',null,'holiday',JSON.stringify({action:'removed',before:{day:old.day,name:old.name}}));}});return {deleted:true};},
  async timeOff(){return (await db.all('SELECT * FROM team_timeoff ORDER BY start_day,id')).map(offShape);},
  async saveTimeOff(value){
   const v=validateTimeOff(value),stamp=new Date().toISOString();
   return db.tx(async()=>{
    if(value.id==null){const id=await db.insert('INSERT INTO team_timeoff(person,kind,start_day,end_day,note,version,updated_at) VALUES(?,?,?,?,?,1,?)',v.person,v.kind,v.start,v.end,v.note,stamp);await store.log('live',null,'timeoff',JSON.stringify({action:'added',after:v}));return offShape(await getOff(id));}
    const old=await getOff(Number(value.id));if(!old)throw conflict('This time off was deleted in another window.');if(old.version!==value.version)throw conflict('This time off changed in another window. Reloaded the latest plan; adjust it again.');
    await db.run('UPDATE team_timeoff SET person=?,kind=?,start_day=?,end_day=?,note=?,origin=\'\',version=version+1,updated_at=? WHERE id=?',v.person,v.kind,v.start,v.end,v.note,stamp,old.id);await store.log('live',null,'timeoff',JSON.stringify({action:'changed',before:offShape(old),after:v}));return offShape(await getOff(old.id));
   });
  },
  deleteTimeOff(id,version){return db.tx(async()=>{const old=await getOff(Number(id));if(!old)return {deleted:true};if(old.version!==version)throw conflict('This time off changed in another window. Reloaded the latest plan.');await db.run('DELETE FROM team_timeoff WHERE id=?',old.id);await store.log('live',null,'timeoff',JSON.stringify({action:'removed',before:offShape(old)}));return {deleted:true};});},
  // "Mine": everyone may set their own birthday and their own time off, whatever their role or Team access; nobody
  // else's. name = their Team name (teamNameFor).
  async mine(name){const saved=(await this.people()).find(p=>p.name===name);return {name,birthday:saved?.birthday||null,startDate:saved?.startDate||null,timeOff:(await this.timeOff()).filter(o=>o.person===name)};},
  async saveMyBirthday(name,birthday){const saved=(await this.people()).find(p=>p.name===name);return this.savePerson({name,team:saved?.team||null,hidden:!!saved?.hidden,birthday:birthday??''});},
  async saveMyTimeOff(name,value){
   if(value.id!=null){const old=await getOff(Number(value.id));if(!old)throw conflict('This time off was deleted in another window.');
    if(old.person!==name)throw Object.assign(Error('You can change only your own time off.'),{status:403});
    if(value.delete)return this.deleteTimeOff(old.id,value.version);}
   return this.saveTimeOff({...value,person:name});
  },
  async people(){return (await db.all('SELECT * FROM team_people')).map(r=>({name:r.name,team:r.team||null,hidden:!!r.hidden,birthday:r.birthday||null,startDate:r.start_date||null}));},
  // The day a person started with CEG; only the administrator sets it (auth.mjs, adminPaths).
  async saveStart(name,date){
   const n=typeof name==='string'?name.trim():'';if(!n||n.length>120)throw Object.assign(Error('Unknown person.'),{status:400});const d=cleanStart(date);
   return db.tx(async()=>{const old=(await db.get('SELECT start_date FROM team_people WHERE name=?',n))?.start_date||null;
    if(d!==old){await db.run('INSERT INTO team_people(name,hidden,start_date,updated_at) VALUES(?,0,?,?) ON CONFLICT(name) DO UPDATE SET start_date=excluded.start_date,updated_at=excluded.updated_at',n,d,new Date().toISOString());
     await store.log('live',null,'team',d?`${n} with CEG since ${d}`:`Start date of ${n} removed`);}
    return {name:n,startDate:d};});
  },
  async saveAssignment(value,projects){
   const v=validateAssignment(value,{projects}),stamp=new Date().toISOString();
   return db.tx(async()=>{
    if(value.id==null){const id=await db.insert('INSERT INTO team_assignments(person,code,work_key,start_day,end_day,load,note,check_flag,version,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?)',v.person,v.code,v.workKey,v.start,v.end,v.load,v.note,v.check?1:0,stamp);
     await store.log('live',v.code,'assignment',JSON.stringify({action:'added',after:v}));return shape(await get(id));}
    const old=await get(Number(value.id));if(!old)throw conflict('This assignment was deleted in another window.');
    if(old.version!==value.version)throw conflict('This assignment changed in another window. Reloaded the latest plan; adjust it again.');
    await db.run('UPDATE team_assignments SET person=?,code=?,work_key=?,start_day=?,end_day=?,load=?,note=?,check_flag=?,version=version+1,updated_at=? WHERE id=?',v.person,v.code,v.workKey,v.start,v.end,v.load,v.note,v.check?1:0,stamp,old.id);
    await store.log('live',v.code,'assignment',JSON.stringify({action:'changed',before:shape(old),after:v}));return shape(await get(old.id));
   });
  },
  deleteAssignment(id,version){
   return db.tx(async()=>{const old=await get(Number(id));if(!old)return {deleted:true};if(old.version!==version)throw conflict('This assignment changed in another window. Reloaded the latest plan.');
    await db.run('DELETE FROM team_assignments WHERE id=?',old.id);await store.log('live',old.code,'assignment',JSON.stringify({action:'removed',before:shape(old)}));return {deleted:true};});
  },
  // Team, hidden and birthday of a person. The birthday is only day and month ("MM-DD", no year); left out = unchanged.
  async savePerson({name,team,hidden,birthday}){
   const n=typeof name==='string'?name.trim():'';if(!n||n.length>120)throw Error('Unknown person.');
   const t=team==null||team===''?null:String(team);if(t!==null&&!teamNames.includes(t))throw Error('Choose Tekla or Revit.');
   return db.tx(async()=>{
    const old=await db.get('SELECT birthday FROM team_people WHERE name=?',n),b=birthday===undefined?old?.birthday||null:cleanBirthday(birthday);
    await db.run('INSERT INTO team_people(name,team,hidden,birthday,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET team=excluded.team,hidden=excluded.hidden,birthday=excluded.birthday,updated_at=excluded.updated_at',n,t,hidden?1:0,b,new Date().toISOString());
    if(b!==(old?.birthday||null))await store.log('live',null,'team',b?`Birthday of ${n} set to ${b}`:`Birthday of ${n} removed`);
    return {name:n,team:t,hidden:!!hidden,birthday:b};
   });
  }
 };
}// schedules: [{plan, daily}] per project — plan = calendar rows (assignable sections), daily = rows with per-person days.
export function buildTeamFact(schedules,today){
 const now=dayNumber(today),since=dayString(now-FACT_DAYS),recent=dayString(now-PEOPLE_DAYS),fact=new Map(),seen=new Map(),teamMinutes=new Map(),projects=[];
 for(const {plan,daily,team,name,code} of schedules){
  const names={};for(const r of daily.rows)if(!r.summary)names[r.key]=r.name;for(const r of plan.rows)if(!r.summary)names[r.key]=r.name;
  projects.push({code,name,team:team||null,works:plan.rows.filter(assignable).map(r=>({key:r.key,name:r.name,group:r.group})),names});
  for(const r of daily.rows)for(const d of r.daily||[]){
   if(d.date<since||!d.minutes)continue;const k=d.name+'|'+d.date+'|'+code+'|'+r.key;fact.set(k,(fact.get(k)||0)+d.minutes);
   if(!seen.has(d.name)||seen.get(d.name)<d.date)seen.set(d.name,d.date);
   if(team&&d.date>=recent){const tk=d.name+'|'+team;teamMinutes.set(tk,(teamMinutes.get(tk)||0)+d.minutes);}
  }
 }
 const guessTeam=name=>teamNames.map(t=>[t,teamMinutes.get(name+'|'+t)||0]).sort((a,b)=>b[1]-a[1]).find(x=>x[1]>0)?.[0]||null;
 const people=[...seen].filter(([,last])=>last>=recent).map(([name,last])=>({name,lastLog:last,autoTeam:guessTeam(name)}));
 return {projects,people,fact:[...fact].map(([k,minutes])=>{const [name,date,code,key]=k.split('|');return {name,date,code,key,minutes};})};
}
export async function teamView(fact,teamStore){
 const saved=new Map((await teamStore.people()).map(p=>[p.name,p])),assignments=await teamStore.assignments(),byName=new Map(fact.people.map(p=>[p.name,p]));
 const timeOff=await teamStore.timeOff();for(const a of [...assignments,...timeOff])if(!byName.has(a.person))byName.set(a.person,{name:a.person,lastLog:null,autoTeam:null});
 const people=[...byName.values()].map(p=>{const s=saved.get(p.name);return {...p,team:s?.team||p.autoTeam||null,teamSource:s?.team?'manual':'auto',hidden:!!s?.hidden,birthday:s?.birthday||null,startDate:s?.startDate||null};}).sort((a,b)=>a.name.localeCompare(b.name));
 return {people,projects:fact.projects,fact:fact.fact,assignments,timeOff,holidays:await teamStore.holidays()};
}
