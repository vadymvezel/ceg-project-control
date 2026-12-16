import { randomUUID } from 'node:crypto';
import { currentActor,currentUser } from './actor.mjs';
import { openDatabase } from './db.mjs';
import { migrate } from './schema.mjs';
import { packageStatuses,healthStatuses,submissionKeys,newestProjectFirst,allPackagesClosed,customPhases,normalizePackageStatuses,packageStatusOf,deliveredStatuses } from './public/project-data.js';
export const pilots = [
 ['26520','Live Casino PG'],['26545','Samsung FAB1 Extension'],
 ['25596','AvalonBay - Middletown PG'],['26537','Olia Lot 1 PG'],['26535','Pearl Landing Parking Garage']
];
export const stages = ['Foundation','Horizontal','Vertical','Stairs'];
export const statuses = packageStatuses;
const BATCH=400;
// target: a SQLite file, ':memory:', 'postgres://…' or 'pglite:memory' (see db.mjs). An already opened database is also accepted.
export async function createStore(target) {
 const db=typeof target==='object'&&target?.all?target:await openDatabase(target);
 await migrate(db);
 // Move each pre-chat note once; its existing audit entry supplies the original date.
 for(const row of await db.all('SELECT mode,code,json FROM manual')) {
  const note=JSON.parse(row.json).comment;
  if(typeof note!=='string'||!note.trim())continue;
  const event=(await db.all("SELECT at,message FROM events WHERE mode=? AND code=? AND kind='manual' ORDER BY id DESC",row.mode,row.code)).find(e=>{const edit=JSON.parse(e.message);return edit.after?.comment?.trim()===note.trim()&&edit.before?.comment?.trim()!==note.trim();});
  await db.run("INSERT INTO comments(mode,code,at,author,text,request_id,source) VALUES(?,?,?,?,?,'legacy-v1','legacy') ON CONFLICT(mode,code,request_id) DO NOTHING",row.mode,row.code,event?.at||new Date().toISOString(),'You',note.trim());
 }
 // events.actor: the signed-in person who made the change (null for Zoho sync, backups and the single-PC version).
 const log=(mode,code,kind,message)=>db.run('INSERT INTO events(at,mode,code,kind,message,actor) VALUES(?,?,?,?,?,?)',new Date().toISOString(),mode,code,kind,message,currentActor());
 return { db,log,rev:0,touch(){this.rev++;},
  // [code, name] of every project: the pilots, the projects added by hand (manual_projects, not archived) and Zoho's;
  // a Zoho project wins over one added by hand with the same number. withManual:false = only what the Zoho sync fetches.
  async catalog(mode='live',{withManual=true}={}) {if(mode==='demo')return [...pilots].sort((a,b)=>newestProjectFirst({code:a[0]},{code:b[0]}));
   const manual=withManual?(await db.all('SELECT code,name FROM manual_projects WHERE archived_at IS NULL ORDER BY code')).map(r=>[r.code,r.name]):[];
   return [...new Map([...pilots,...manual,...(await db.all('SELECT code,name FROM catalog ORDER BY code')).map(r=>[r.code,r.name])].map(p=>[p[0],p])).values()].sort((a,b)=>newestProjectFirst({code:a[0]},{code:b[0]}));},
  async registerProjects(projects) {
   this.touch();
   await db.tx(async()=>{for(const p of projects){const number=p.name.match(/^(\d{5})(?:\D|$)/)?.[1];let code=number||'Z'+p.id;
    // Ambiguous five-digit numbers require explicit mapping and are not silently merged.
    if(number&&projects.filter(x=>new RegExp(`^${number}(?:\\D|$)`).test(x.name)).length>1)code='Z'+p.id;
    await db.run('INSERT INTO catalog(code,name,json) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,json=excluded.json',code,number?p.name.replace(/^\d{5}[\s-]*/, ''):p.name,JSON.stringify(p));
   }});
  },
  // Zoho's project record; for a project added by hand, its client and team, with manualProject (version, who added it).
  async catalogData(code) {const r=await db.get('SELECT json FROM catalog WHERE code=?',code);if(r)return JSON.parse(r.json);
   const m=await db.get('SELECT code,name,client,team,created_by,created_at,version FROM manual_projects WHERE code=? AND archived_at IS NULL',code);
   return m?{name:m.name,client_company:m.client?{name:m.client}:null,manualProject:{team:m.team||null,createdBy:m.created_by,createdAt:m.created_at,version:Number(m.version)}}:{};},
  async manual(mode,code) {
   const r=await db.get('SELECT * FROM manual WHERE mode=? AND code=?',mode,code);
   const defaults={clientOverride:'',submissionDates:Object.fromEntries(submissionKeys.map(s=>[s,''])),erection:Object.fromEntries(stages.map(s=>[s,'Unknown'])),erectionStatus:'Unknown',productionStatus:'Unknown',masters:'Unknown',submitted:null,expectedFinish:'',startOverride:'',risk:'Unknown',comment:'',phases:{},actualSubmissions:Object.fromEntries(submissionKeys.map(s=>[s,'']))};
   const value=normalizePackageStatuses(r?JSON.parse(r.json):{});
   const result={...defaults,...value,submissionDates:{...defaults.submissionDates,...value.submissionDates},actualSubmissions:{...defaults.actualSubmissions,...value.actualSubmissions},phases:{...value.phases},version:r?.version||0};
   return {...result,erectionStatus:deriveErectionStatus(result,code)};
  },
  async save(mode,code,value) {
   const saved=await db.tx(async()=>{
    const old=await this.manual(mode,code); if(value.version!==old.version) throw Object.assign(new Error('This project was changed in another window. Close and reopen it to load the latest values.'),{status:409});
    let v=validateManual({...old,...value,submissionDates:{...old.submissionDates,...value.submissionDates},phases:{...old.phases,...value.phases},actualSubmissions:{...old.actualSubmissions,...value.actualSubmissions},clientOverride:value.clientOverride??old.clientOverride});
    // When this save closes the last open package, the project health becomes Complete automatically.
    // It is a one-time change at the moment of closing: the health stays manually editable afterwards and an explicit
    // health choice made in the same save is never overridden.
    let autoComplete=false;
    if(!allPackagesClosed(old)&&allPackagesClosed(v)&&v.risk===old.risk&&v.risk!=='Complete'){v={...v,risk:'Complete'};autoComplete=true;}
    await db.run('INSERT INTO manual(mode,code,json,version) VALUES(?,?,?,?) ON CONFLICT(mode,code) DO UPDATE SET json=excluded.json,version=excluded.version',mode,code,JSON.stringify(v),old.version+1);
    await log(mode,code,'manual',JSON.stringify({before:old,after:v,...(autoComplete?{automatic:'Project health set to Complete because all packages are closed'}:{})}));
    return true;
   });
   if(saved)this.touch();return this.manual(mode,code);
  },
  comments(mode,code) {return db.all('SELECT id,at,author,text,source FROM comments WHERE mode=? AND code=? ORDER BY id',mode,code);},
  async latestComment(mode,code) {return (await db.get('SELECT id,at,author,text,source FROM comments WHERE mode=? AND code=? ORDER BY id DESC LIMIT 1',mode,code))||null;},
  async addComment(mode,code,text,requestId=randomUUID()) {
   if(typeof text!=='string'||!text.trim()||text.trim().length>10000)throw new Error('Enter a message of up to 10,000 characters');
   if(typeof requestId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(requestId))throw new Error('Invalid message request ID');
   const clean=text.trim();
   const created=await db.tx(async()=>{
    const existing=await db.get('SELECT * FROM comments WHERE mode=? AND code=? AND request_id=?',mode,code,requestId);
    if(existing){if(existing.text!==clean)throw Object.assign(new Error('Message request ID already used'),{status:409});return existing.id;}
    const id=await db.insert('INSERT INTO comments(mode,code,at,author,text,request_id) VALUES(?,?,?,?,?,?)',mode,code,new Date().toISOString(),currentUser()?.name||'You',clean,requestId);
    await log(mode,code,'comment',`Added note #${id}`);return id;
   });
   this.touch();
   return db.get('SELECT id,at,author,text,source FROM comments WHERE id=?',created);
  },
  async auto(code) {const r=await db.get('SELECT * FROM auto WHERE code=?',code);return r?{...JSON.parse(r.json),lastSynced:r.synced}:{};},
  // Ordered by id as plain text (as SQLite returned them through its key), the same on both databases.
  async records(code,kind) {return (await db.all('SELECT id,json FROM records WHERE code=? AND kind=?',code,kind)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(r=>JSON.parse(r.json));},
  async commitSync(code,{summary,tasks,logs,lists,full},stamp) {
   for(const items of [tasks,logs,lists])for(const x of items)if(!x.id)throw new Error('Zoho record missing ID');
   await db.tx(async()=>{
    for(const [kind,all] of [['tasks',tasks],['logs',logs],['lists',lists]]) {
     // The same record can come twice (overlapping pages); the last copy wins, as it did row by row.
     const items=[...new Map(all.map(x=>[String(x.id),x])).values()];
     if(full||kind==='lists')await db.run('DELETE FROM records WHERE code=? AND kind=?',code,kind);
     // Many rows per statement: a full update writes tens of thousands of records, which must not take one round trip each.
     for(let i=0;i<items.length;i+=BATCH){const part=items.slice(i,i+BATCH);
      await db.run(`INSERT INTO records(code,kind,id,json) VALUES ${part.map(()=>'(?,?,?,?)').join(',')} ON CONFLICT(code,kind,id) DO UPDATE SET json=excluded.json`,...part.flatMap(x=>[code,kind,String(x.id),JSON.stringify(x)]));}
    }
    await db.run('INSERT INTO auto(code,json,synced) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET json=excluded.json,synced=excluded.synced',code,JSON.stringify(summary),stamp);
    await log('live',code,summary.sourceKind==='chatgpt-zoho-import'?'import':'sync',`${summary.sourceKind==='chatgpt-zoho-import'?'Verified Zoho snapshot import':full?'Full reconciliation':'Incremental update'} · ${tasks.length} tasks · ${logs.length} time logs`);
   });
   this.touch();
  },
  // Time logs of the internal Zoho project (CEG-UKRAINE) for Office hours: kept under the code OFFICE, which is not in the
  // catalog, with only what the chart needs (no notes). A full update replaces them; an incremental one adds and changes.
  async officeState(){try{return JSON.parse(await this.meta('office.sync')||'{}');}catch{return {};}},
  async commitOffice({logs,full,zohoId,name},stamp){
   const slim=[...new Map(logs.filter(x=>x.id).map(x=>[String(x.id),{id:String(x.id),date:String(x.date||'').slice(0,10),log_hour:x.log_hour,owner:{zpuid:x.owner?.zpuid??null,name:x.owner?.name??null},module_detail:{id:x.module_detail?.id??null,name:x.module_detail?.name??null}}])).values()];
   const old=await this.officeState();
   await db.tx(async()=>{
    if(full)await db.run("DELETE FROM records WHERE code='OFFICE' AND kind='logs'");
    for(let i=0;i<slim.length;i+=BATCH){const part=slim.slice(i,i+BATCH);
     await db.run(`INSERT INTO records(code,kind,id,json) VALUES ${part.map(()=>'(?,?,?,?)').join(',')} ON CONFLICT(code,kind,id) DO UPDATE SET json=excluded.json`,...part.flatMap(x=>['OFFICE','logs',x.id,JSON.stringify(x)]));}
    await db.run('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','office.sync',JSON.stringify({zohoId,name,lastSynced:stamp,lastFull:full?stamp:old.lastFull||null}));
    await log('live','OFFICE','sync',`Office hours (${name}): ${full?'full reconciliation':'incremental update'} · ${slim.length} time logs`);
   });
   this.touch();
  },
  // Time logs of the Zoho projects the app does not follow, for Office hours only: code OTHER, with the project's name.
  // Only what differs is written, so the updates every few minutes leave the charts' caches alone.
  async otherState(){try{return JSON.parse(await this.meta('other.sync')||'{}');}catch{return {};}},
  async commitOther({logs,full,from,start,without},stamp){
   const next=new Map(logs.filter(x=>x.id).map(x=>[String(x.id),JSON.stringify({id:String(x.id),date:String(x.date||'').slice(0,10),log_hour:x.log_hour,owner:{zpuid:x.owner?.zpuid??null,name:x.owner?.name??null},project:{id:String(x.project?.id??''),name:String(x.project?.name??'')}})]));
   const old=await this.otherState(),was=new Map((await db.all("SELECT id,json FROM records WHERE code='OTHER' AND kind='logs'")).map(r=>[r.id,r.json]));
   const gone=[...was].filter(([id,json])=>!next.has(id)&&(full||JSON.parse(json).date>=from)).map(([id])=>id),write=[...next].filter(([id,json])=>was.get(id)!==json);
   await db.tx(async()=>{
    for(let i=0;i<gone.length;i+=BATCH){const part=gone.slice(i,i+BATCH);await db.run(`DELETE FROM records WHERE code='OTHER' AND kind='logs' AND id IN (${part.map(()=>'?').join(',')})`,...part);}
    for(let i=0;i<write.length;i+=BATCH){const part=write.slice(i,i+BATCH);
     await db.run(`INSERT INTO records(code,kind,id,json) VALUES ${part.map(()=>'(?,?,?,?)').join(',')} ON CONFLICT(code,kind,id) DO UPDATE SET json=excluded.json`,...part.flatMap(([id,json])=>['OTHER','logs',id,json]));}
    await db.run('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','other.sync',JSON.stringify({lastSynced:stamp,lastFull:full?stamp:old.lastFull||null,start,without}));
    if(gone.length||write.length)await log('live','OFFICE','sync',`Office hours (other projects): ${full?'full reconciliation':'last days'} · ${write.length} time logs written, ${gone.length} removed`);
   });
   if(gone.length||write.length)this.touch();return write.length+gone.length;
  },
  async meta(key){return (await db.get('SELECT value FROM meta WHERE key=?',key))?.value??null;},
  async setMeta(key,value){await db.run('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,String(value));}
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
