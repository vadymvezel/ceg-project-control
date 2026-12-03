// Team tab: who worked on what (Zoho time logs) and who is planned on what (assignments saved locally).
import {validateAssignment,validateTimeOff,validateHoliday,teamNames} from './public/team-data.js';
import {dayNumber,dayString} from './public/schedule-data.js';
const FACT_DAYS=180,PEOPLE_DAYS=120;
const assignable=r=>!r.summary&&(r.group==='erection'||r.group==='production')&&!/:unlisted$/.test(r.key);
export function createTeamStore(store){
 const {db}=store;
 db.exec(`CREATE TABLE IF NOT EXISTS team_assignments(id INTEGER PRIMARY KEY,person TEXT NOT NULL,code TEXT NOT NULL,work_key TEXT NOT NULL,start_day TEXT NOT NULL,end_day TEXT NOT NULL,load INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS team_people(name TEXT PRIMARY KEY,team TEXT,hidden INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS team_timeoff(id INTEGER PRIMARY KEY,person TEXT NOT NULL,kind TEXT NOT NULL,start_day TEXT NOT NULL,end_day TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS team_holidays(day TEXT PRIMARY KEY,name TEXT NOT NULL,updated_at TEXT NOT NULL);`);
 try{db.exec('ALTER TABLE team_assignments ADD COLUMN check_flag INTEGER NOT NULL DEFAULT 0');}catch{}
 const offShape=r=>({id:r.id,person:r.person,kind:r.kind,start:r.start_day,end:r.end_day,note:r.note,version:r.version,updatedAt:r.updated_at});
 const shape=r=>({id:r.id,person:r.person,code:r.code,workKey:r.work_key,start:r.start_day,end:r.end_day,load:r.load,note:r.note,check:!!r.check_flag,version:r.version,updatedAt:r.updated_at});
 const get=id=>db.prepare('SELECT * FROM team_assignments WHERE id=?').get(id);
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 return {
  assignments(){return db.prepare('SELECT * FROM team_assignments ORDER BY start_day,id').all().map(shape);},
  holidays(){return db.prepare('SELECT day,name FROM team_holidays ORDER BY day').all().map(r=>({day:r.day,name:r.name}));},
  saveHoliday(value){const v=validateHoliday(value);db.prepare('INSERT INTO team_holidays(day,name,updated_at) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at').run(v.day,v.name,new Date().toISOString());store.log('live',null,'holiday',JSON.stringify({action:'added',after:v}));return v;},
  deleteHoliday(day){const old=db.prepare('SELECT day,name FROM team_holidays WHERE day=?').get(String(day||''));if(old){db.prepare('DELETE FROM team_holidays WHERE day=?').run(old.day);store.log('live',null,'holiday',JSON.stringify({action:'removed',before:{day:old.day,name:old.name}}));}return {deleted:true};},
  timeOff(){return db.prepare('SELECT * FROM team_timeoff ORDER BY start_day,id').all().map(offShape);},
  saveTimeOff(value){
   const v=validateTimeOff(value),stamp=new Date().toISOString(),getOff=id=>db.prepare('SELECT * FROM team_timeoff WHERE id=?').get(id);
   return tx(()=>{
    if(value.id==null){const r=db.prepare('INSERT INTO team_timeoff(person,kind,start_day,end_day,note,version,updated_at) VALUES(?,?,?,?,?,1,?)').run(v.person,v.kind,v.start,v.end,v.note,stamp);store.log('live',null,'timeoff',JSON.stringify({action:'added',after:v}));return offShape(getOff(r.lastInsertRowid));}
    const old=getOff(Number(value.id));if(!old)throw Object.assign(Error('This time off was deleted in another window.'),{status:409});if(old.version!==value.version)throw Object.assign(Error('This time off changed in another window. Reloaded the latest plan; adjust it again.'),{status:409});
    db.prepare('UPDATE team_timeoff SET person=?,kind=?,start_day=?,end_day=?,note=?,version=version+1,updated_at=? WHERE id=?').run(v.person,v.kind,v.start,v.end,v.note,stamp,old.id);store.log('live',null,'timeoff',JSON.stringify({action:'changed',before:offShape(old),after:v}));return offShape(getOff(old.id));
   });
  },
  deleteTimeOff(id,version){return tx(()=>{const old=db.prepare('SELECT * FROM team_timeoff WHERE id=?').get(Number(id));if(!old)return {deleted:true};if(old.version!==version)throw Object.assign(Error('This time off changed in another window. Reloaded the latest plan.'),{status:409});db.prepare('DELETE FROM team_timeoff WHERE id=?').run(old.id);store.log('live',null,'timeoff',JSON.stringify({action:'removed',before:offShape(old)}));return {deleted:true};});},
  people(){return db.prepare('SELECT * FROM team_people').all().map(r=>({name:r.name,team:r.team||null,hidden:!!r.hidden}));},
  saveAssignment(value,projects){
   const v=validateAssignment(value,{projects}),stamp=new Date().toISOString();
   return tx(()=>{
    if(value.id==null){const r=db.prepare('INSERT INTO team_assignments(person,code,work_key,start_day,end_day,load,note,check_flag,version,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?)').run(v.person,v.code,v.workKey,v.start,v.end,v.load,v.note,v.check?1:0,stamp);
     store.log('live',v.code,'assignment',JSON.stringify({action:'added',after:v}));return shape(get(r.lastInsertRowid));}
    const old=get(Number(value.id));if(!old)throw Object.assign(Error('This assignment was deleted in another window.'),{status:409});
    if(old.version!==value.version)throw Object.assign(Error('This assignment changed in another window. Reloaded the latest plan; adjust it again.'),{status:409});
    db.prepare('UPDATE team_assignments SET person=?,code=?,work_key=?,start_day=?,end_day=?,load=?,note=?,check_flag=?,version=version+1,updated_at=? WHERE id=?').run(v.person,v.code,v.workKey,v.start,v.end,v.load,v.note,v.check?1:0,stamp,old.id);
    store.log('live',v.code,'assignment',JSON.stringify({action:'changed',before:shape(old),after:v}));return shape(get(old.id));
   });
  },
  deleteAssignment(id,version){
   return tx(()=>{const old=get(Number(id));if(!old)return {deleted:true};if(old.version!==version)throw Object.assign(Error('This assignment changed in another window. Reloaded the latest plan.'),{status:409});
    db.prepare('DELETE FROM team_assignments WHERE id=?').run(old.id);store.log('live',old.code,'assignment',JSON.stringify({action:'removed',before:shape(old)}));return {deleted:true};});
  },
  savePerson({name,team,hidden}){
   const n=typeof name==='string'?name.trim():'';if(!n||n.length>120)throw Error('Unknown person.');
   const t=team==null||team===''?null:String(team);if(t!==null&&!teamNames.includes(t))throw Error('Choose Tekla or Revit.');
   db.prepare('INSERT INTO team_people(name,team,hidden,updated_at) VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET team=excluded.team,hidden=excluded.hidden,updated_at=excluded.updated_at').run(n,t,hidden?1:0,new Date().toISOString());
   return {name:n,team:t,hidden:!!hidden};
  }
 };
}
// schedules: [{plan, daily}] per project — plan = calendar rows (assignable sections), daily = rows with per-person days.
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
export function teamView(fact,teamStore){
 const saved=new Map(teamStore.people().map(p=>[p.name,p])),assignments=teamStore.assignments(),byName=new Map(fact.people.map(p=>[p.name,p]));
 const timeOff=teamStore.timeOff();for(const a of [...assignments,...timeOff])if(!byName.has(a.person))byName.set(a.person,{name:a.person,lastLog:null,autoTeam:null});
 const people=[...byName.values()].map(p=>{const s=saved.get(p.name);return {...p,team:s?.team||p.autoTeam||null,teamSource:s?.team?'manual':'auto',hidden:!!s?.hidden};}).sort((a,b)=>a.name.localeCompare(b.name));
 return {people,projects:fact.projects,fact:fact.fact,assignments,timeOff,holidays:teamStore.holidays()};
}
