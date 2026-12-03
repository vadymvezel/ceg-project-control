import { mkdirSync,readdirSync,unlinkSync,copyFileSync,existsSync } from 'node:fs';
import { join } from 'node:path';

// Consistent SQLite snapshots (VACUUM INTO works while the app is running and includes the WAL).
const PREFIX='auto-',SUFFIX='.sqlite';
const stamp=date=>date.toISOString().replace(/\.\d+Z$/,'Z').replaceAll(':','-');
const quote=path=>"'"+path.replaceAll("'","''")+"'";

export function listBackups(dir){
 if(!existsSync(dir))return [];
 return readdirSync(dir).filter(name=>name.startsWith(PREFIX)&&name.endsWith(SUFFIX)).sort();
}

// Keep the newest `daily` snapshots plus the newest snapshot of each of the last `monthly` months.
export function backupsToDelete(names,{daily=14,monthly=6}={}){
 const sorted=[...names].sort(),keep=new Set(sorted.slice(-daily));
 const months=new Map();for(const name of sorted)months.set(name.slice(PREFIX.length,PREFIX.length+7),name);
 for(const name of [...months.values()].slice(-monthly))keep.add(name);
 return sorted.filter(name=>!keep.has(name));
}

export function createBackup(db,dir,{now=new Date(),mirror=null}={}){
 mkdirSync(dir,{recursive:true});
 const name=PREFIX+stamp(now)+SUFFIX,file=join(dir,name);
 if(existsSync(file))return {file,created:false};
 (db.raw||db).exec('VACUUM INTO '+quote(file)); // node:sqlite handle: VACUUM INTO must run outside any transaction
 if(mirror){try{mkdirSync(mirror,{recursive:true});copyFileSync(file,join(mirror,name));}catch(error){return {file,created:true,mirrorError:error.message};}}
 return {file,created:true};
}

export function pruneBackups(dir,{mirror=null,...options}={}){
 const removed=[];
 for(const [folder,names] of [[dir,listBackups(dir)],[mirror,mirror?listBackups(mirror):[]]]){
  if(!folder)continue;
  for(const name of backupsToDelete(names,options)){try{unlinkSync(join(folder,name));removed.push(name);}catch{}}
 }
 return removed;
}

// Runs at most one automatic backup per `everyHours`; safe to call on every timer tick.
// Only for SQLite: a PostgreSQL server (Supabase, IT) keeps its own backups and point-in-time recovery.
export function createBackupService({store,dir,mirror=null,everyHours=24,now=()=>new Date()}){
 let lastCheck=0;
 return {
  async tick(){
   if(store.db.dialect&&store.db.dialect!=='sqlite')return null;
   const current=now();if(current.getTime()-lastCheck<600000)return null;lastCheck=current.getTime();
   try{
    const latest=listBackups(dir).at(-1),latestTime=latest?Date.parse(latest.slice(PREFIX.length,-SUFFIX.length).replace(/T(\d{2})-(\d{2})-(\d{2})Z/,'T$1:$2:$3Z')):0;
    if(latest&&current.getTime()-latestTime<everyHours*3600000)return null;
    const result=createBackup(store.db,dir,{now:current,mirror});
    const removed=pruneBackups(dir,{mirror});
    await store.log('live',null,'backup',`Automatic backup ${result.file.split(/[\\/]/).at(-1)}${removed.length?` · removed ${removed.length} old`:''}${result.mirrorError?` · mirror failed: ${result.mirrorError}`:''}`);
    return result;
   }catch(error){try{await store.log('live',null,'error','Automatic backup failed: '+error.message);}catch{}return null;}
  }
 };
}
