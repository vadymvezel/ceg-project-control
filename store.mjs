import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { currentActor,currentUser } from './actor.mjs';
import { packageStatuses,healthStatuses,submissionKeys,newestProjectFirst,allPackagesClosed,customPhases,normalizePackageStatuses,packageStatusOf,deliveredStatuses } from './public/project-data.js';
export const pilots = [
 ['26520','Live Casino PG'],['26545','Samsung FAB1 Extension'],
 ['25596','AvalonBay - Middletown PG'],['26537','Olia Lot 1 PG'],['26535','Pearl Landing Parking Garage']
];
export const stages = ['Foundation','Horizontal','Vertical','Stairs'];
export const statuses = packageStatuses;
export function createStore(file) {
 mkdirSync(dirname(file),{recursive:true});
 const db = new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS manual(mode TEXT,code TEXT,json TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(mode,code));
 CREATE TABLE IF NOT EXISTS auto(code TEXT PRIMARY KEY,json TEXT NOT NULL,synced TEXT);
 CREATE TABLE IF NOT EXISTS records(code TEXT,kind TEXT,id TEXT,json TEXT NOT NULL,PRIMARY KEY(code,kind,id));
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at TEXT NOT NULL,mode TEXT,code TEXT,kind TEXT,message TEXT);
 CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE IF NOT EXISTS catalog(code TEXT PRIMARY KEY,name TEXT NOT NULL,json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY,mode TEXT NOT NULL,code TEXT NOT NULL,at TEXT NOT NULL,author TEXT NOT NULL,text TEXT NOT NULL,request_id TEXT NOT NULL,source TEXT NOT NULL DEFAULT 'message',UNIQUE(mode,code,request_id));
 CREATE INDEX IF NOT EXISTS comments_project ON comments(mode,code,id);`);
 // Move each pre-chat note once; its existing audit entry supplies the original date.
 for(const row of db.prepare('SELECT mode,code,json FROM manual').all()) {
  const note=JSON.parse(row.json).comment;
  if(typeof note!=='string'||!note.trim())continue;
  const event=db.prepare("SELECT at,message FROM events WHERE mode=? AND code=? AND kind='manual' ORDER BY id DESC").all(row.mode,row.code).find(e=>{const edit=JSON.parse(e.message);return edit.after?.comment?.trim()===note.trim()&&edit.before?.comment?.trim()!==note.trim();});
  db.prepare("INSERT OR IGNORE INTO comments(mode,code,at,author,text,request_id,source) VALUES(?,?,?,?,?,'legacy-v1','legacy')").run(row.mode,row.code,event?.at||new Date().toISOString(),'You',note.trim());
 }
 // events.actor: the signed-in person who made the change (null for Zoho sync, backups and the single-PC version).
 try{db.exec('ALTER TABLE events ADD COLUMN actor TEXT');}catch{}
 const log=(mode,code,kind,message)=>db.prepare('INSERT INTO events(at,mode,code,kind,message,actor) VALUES(?,?,?,?,?,?)').run(new Date().toISOString(),mode,code,kind,message,currentActor());
 return { db,log,rev:0,touch(){this.rev++;},
  catalog(mode='live') {return (mode==='demo'?[...pilots]: [...new Map([...pilots,...db.prepare('SELECT code,name FROM catalog ORDER BY code').all().map(r=>[r.code,r.name])].map(p=>[p[0],p])).values()]).sort((a,b)=>newestProjectFirst({code:a[0]},{code:b[0]}));},
  registerProjects(projects) {
   const insert=db.prepare('INSERT INTO catalog VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,json=excluded.json');
   this.touch();
   for(const p of projects){const number=p.name.match(/^(\d{5})(?:\D|$)/)?.[1];let code=number||'Z'+p.id;
    // Ambiguous five-digit numbers require explicit mapping and are not silently merged.
    if(number&&projects.filter(x=>new RegExp(`^${number}(?:\\D|$)`).test(x.name)).length>1)code='Z'+p.id;
    insert.run(code,number?p.name.replace(/^\d{5}[\s-]*/, ''):p.name,JSON.stringify(p));
   }
  },
  catalogData(code) {const r=db.prepare('SELECT json FROM catalog WHERE code=?').get(code);return r?JSON.parse(r.json):{};},
  manual(mode,code) {
   const r=db.prepare('SELECT * FROM manual WHERE mode=? AND code=?').get(mode,code);
   const defaults={clientOverride:'',submissionDates:Object.fromEntries(submissionKeys.map(s=>[s,''])),erection:Object.fromEntries(stages.map(s=>[s,'Unknown'])),erectionStatus:'Unknown',productionStatus:'Unknown',masters:'Unknown',submitted:null,expectedFinish:'',startOverride:'',risk:'Unknown',comment:'',phases:{},actualSubmissions:Object.fromEntries(submissionKeys.map(s=>[s,'']))};
   const value=normalizePackageStatuses(r?JSON.parse(r.json):{});
   const result={...defaults,...value,submissionDates:{...defaults.submissionDates,...value.submissionDates},actualSubmissions:{...defaults.actualSubmissions,...value.actualSubmissions},phases:{...value.phases},version:r?.version||0};
   return {...result,erectionStatus:deriveErectionStatus(result,code)};
  },
  save(mode,code,value) {
   const old=this.manual(mode,code); if(value.version!==old.version) throw Object.assign(new Error('This project was changed in another window. Close and reopen it to load the latest values.'),{status:409});
   let v=validateManual({...old,...value,submissionDates:{...old.submissionDates,...value.submissionDates},phases:{...old.phases,...value.phases},actualSubmissions:{...old.actualSubmissions,...value.actualSubmissions},clientOverride:value.clientOverride??old.clientOverride});
   // When this save closes the last open package, the project health becomes Complete automatically.
   // It is a one-time change at the moment of closing: the health stays manually editable afterwards and an explicit
   // health choice made in the same save is never overridden.
   let autoComplete=false;
   if(!allPackagesClosed(old)&&allPackagesClosed(v)&&v.risk===old.risk&&v.risk!=='Complete'){v={...v,risk:'Complete'};autoComplete=true;}
   db.exec('BEGIN IMMEDIATE');try {db.prepare('INSERT INTO manual(mode,code,json,version) VALUES(?,?,?,?) ON CONFLICT(mode,code) DO UPDATE SET json=excluded.json,version=excluded.version').run(mode,code,JSON.stringify(v),old.version+1);log(mode,code,'manual',JSON.stringify({before:old,after:v,...(autoComplete?{automatic:'Project health set to Complete because all packages are closed'}:{})}));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;} this.touch();return this.manual(mode,code);
  },
  comments(mode,code) {return db.prepare('SELECT id,at,author,text,source FROM comments WHERE mode=? AND code=? ORDER BY id').all(mode,code);},
  latestComment(mode,code) {return db.prepare('SELECT id,at,author,text,source FROM comments WHERE mode=? AND code=? ORDER BY id DESC LIMIT 1').get(mode,code)||null;},
  addComment(mode,code,text,requestId=randomUUID()) {
   if(typeof text!=='string'||!text.trim()||text.trim().length>10000)throw new Error('Enter a message of up to 10,000 characters');
   if(typeof requestId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(requestId))throw new Error('Invalid message request ID');
   const clean=text.trim(),existing=db.prepare('SELECT * FROM comments WHERE mode=? AND code=? AND request_id=?').get(mode,code,requestId);
   if(existing){if(existing.text!==clean)throw Object.assign(new Error('Message request ID already used'),{status:409});return this.comments(mode,code).find(c=>c.id===existing.id);}
   db.exec('BEGIN IMMEDIATE');try {
    const r=db.prepare("INSERT INTO comments(mode,code,at,author,text,request_id) VALUES(?,?,?,?,?,?)").run(mode,code,new Date().toISOString(),currentUser()?.name||'You',clean,requestId);
    log(mode,code,'comment',`Added note #${r.lastInsertRowid}`);db.exec('COMMIT');this.touch();
    return this.latestComment(mode,code);
   }catch(e){db.exec('ROLLBACK');throw e;}
  },
  auto(code) {const r=db.prepare('SELECT * FROM auto WHERE code=?').get(code);return r?{...JSON.parse(r.json),lastSynced:r.synced}:{};},
  records(code,kind) {return db.prepare('SELECT json FROM records WHERE code=? AND kind=?').all(code,kind).map(r=>JSON.parse(r.json));},
  commitSync(code,{summary,tasks,logs,lists,full},stamp) {
   db.exec('BEGIN IMMEDIATE');try {
    const put=db.prepare('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(code,kind,id) DO UPDATE SET json=excluded.json');
    for(const [kind,items] of [['tasks',tasks],['logs',logs],['lists',lists]]) {
     if(full||kind==='lists')db.prepare('DELETE FROM records WHERE code=? AND kind=?').run(code,kind);
     for(const x of items){if(!x.id)throw new Error('Zoho record missing ID');put.run(code,kind,String(x.id),JSON.stringify(x));}
    }
    db.prepare('INSERT INTO auto VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET json=excluded.json,synced=excluded.synced').run(code,JSON.stringify(summary),stamp);
    log('live',code,summary.sourceKind==='chatgpt-zoho-import'?'import':'sync',`${summary.sourceKind==='chatgpt-zoho-import'?'Verified Zoho snapshot import':full?'Full reconciliation':'Incremental update'} · ${tasks.length} tasks · ${logs.length} time logs`);
    db.exec('COMMIT');this.touch();
   }catch(e){db.exec('ROLLBACK');throw e;}
  }
 };
}
// The overall Erection status is calculated from the packages, never typed in.
// Projects with their own phases (customPhases in public/project-data.js) use those phases instead of F/H/V/S.
export function deriveErectionStatus(manual,code){
 const list=(customPhases[code]?customPhases[code].flatMap(g=>g.items).map(i=>manual?.phases?.[i.id]?.status||'Unknown'):stages.map(s=>manual?.erection?.[s]||'Unknown')).map(packageStatusOf);
 const relevant=list.filter(s=>s!=='Not in scope');
 if(!list.length)return 'Unknown';
 if(!relevant.length)return 'Not in scope';
 if(relevant.includes('HOLD (CEG)'))return 'HOLD (CEG)';
 if(relevant.includes('HOLD (A/E)'))return 'HOLD (A/E)';
 if(relevant.includes('In progress'))return 'In progress';
 if(relevant.includes('Checking'))return 'Checking';
 const known=relevant.filter(s=>s!=='Unknown');if(!known.length)return 'Unknown';
 if(relevant.every(s=>s==='IFC'))return 'IFC';
 if(relevant.every(s=>deliveredStatuses.includes(s)))return relevant.includes('Re-submitted')?'Re-submitted':'For Approval';
 if(known.some(s=>deliveredStatuses.includes(s)))return 'In progress';
 return 'Not started';
}
export function validateManual(v) {
 v=normalizePackageStatuses(v);const out={erection:{}};
 for(const s of stages){if(!statuses.includes(v.erection?.[s]))throw new Error('Invalid erection status');out.erection[s]=v.erection[s];}
 if(!statuses.includes(v.masters))throw new Error('Invalid Masters status');out.masters=v.masters;
 for(const key of ['erectionStatus','productionStatus']){const status=v[key]??'Unknown';if(!statuses.includes(status))throw new Error('Invalid '+key);out[key]=status;}
 if(!healthStatuses.includes(v.risk))throw new Error('Invalid risk');out.risk=v.risk;
 const client=v.clientOverride??'';if(typeof client!=='string'||client.trim().length>255)throw new Error('The client name must not exceed 255 characters');out.clientOverride=client.trim();
 const date=value=>{if(!value)return '';if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw new Error('Invalid date');return value;};
 for(const k of ['expectedFinish','startOverride'])out[k]=date(v[k]);
 out.submissionDates=Object.fromEntries(submissionKeys.map(s=>[s,date(v.submissionDates?.[s])]));
 // Project-specific phases (for example Samsung FAB / SUE / SUW sub-packages): id → {status, date}.
 const phases=v.phases??{};if(typeof phases!=='object'||Array.isArray(phases)||Object.keys(phases).length>100)throw new Error('Invalid phases');
 out.phases={};for(const [id,phase] of Object.entries(phases)){if(!/^[A-Z]{2,4}-\d{1,2}$/.test(id))throw new Error('Invalid phase id');const status=phase?.status??'Unknown';if(!statuses.includes(status))throw new Error('Invalid phase status');out.phases[id]={status,date:date(phase?.date),submitted:date(phase?.submitted)};}
 // Actual (real) submission dates, next to the planned ones.
 out.actualSubmissions=Object.fromEntries(submissionKeys.map(s=>[s,date(v.actualSubmissions?.[s])]));
 if(v.submitted!==null&&(!Number.isInteger(v.submitted)||v.submitted<0||v.submitted>1000000))throw new Error('Invalid submitted count');out.submitted=v.submitted;
 if(typeof v.comment!=='string'||v.comment.length>10000)throw new Error('Comment too long');out.comment=v.comment;
 return out;
}
