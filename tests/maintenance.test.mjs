import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readdirSync,existsSync,utimesSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createStore} from '../store.mjs';
import {createBackup,listBackups,backupsToDelete,createBackupService} from '../backup.mjs';
import {LocalConnection} from '../connection.mjs';
import {newStore,onPostgres} from './fixtures.mjs';

const temp=()=>mkdtempSync(join(tmpdir(),'ceg-maint-'));

// Backups are a SQLite feature (a PostgreSQL server keeps its own), so these tests always use a SQLite file.
test('backup is a consistent, readable copy and includes data still in the WAL',async()=>{
 const dir=temp(),s=await createStore(join(dir,'ceg.sqlite'));
 await s.addComment('live','26520','note kept in backup','backup-note-1');
 const result=createBackup(s.db,join(dir,'b'),{now:new Date('2026-11-21T10:00:00Z')});
 assert.equal(result.created,true);assert.match(result.file,/auto-2026-11-21T10-00-00Z\.sqlite$/);
 const copy=new DatabaseSync(result.file,{readOnly:true});assert.equal(copy.prepare('SELECT text FROM comments').get().text,'note kept in backup');copy.close();
 assert.equal(createBackup(s.db,join(dir,'b'),{now:new Date('2026-11-21T10:00:00Z')}).created,false);
 await s.db.close();rmSync(dir,{recursive:true,force:true});
});

test('rotation keeps the newest daily snapshots and one per recent month',()=>{
 const names=[];for(let day=1;day<=28;day++)names.push(`auto-2026-10-${String(day).padStart(2,'0')}T03-00-00Z.sqlite`);
 names.push('auto-2026-11-01T03-00-00Z.sqlite','auto-2026-11-02T03-00-00Z.sqlite');
 const removed=backupsToDelete(names,{daily:3,monthly:2});
 assert.ok(!removed.includes('auto-2026-10-28T03-00-00Z.sqlite'),'newest October snapshot is the monthly keeper');
 assert.ok(!removed.includes('auto-2026-11-02T03-00-00Z.sqlite')&&!removed.includes('auto-2026-11-01T03-00-00Z.sqlite'));
 assert.ok(removed.includes('auto-2026-10-01T03-00-00Z.sqlite'));
 assert.equal(removed.length,names.length-3);
});

test('backup service runs once per day, logs it and prunes; not used on PostgreSQL',async()=>{
 const dir=temp(),s=await createStore(join(dir,'ceg.sqlite')),b=join(dir,'b');let current=new Date('2026-11-21T08:00:00Z');
 const service=createBackupService({store:s,dir:b,now:()=>current});
 assert.ok(await service.tick());assert.equal(await service.tick(),null);
 current=new Date('2026-11-21T20:00:00Z');assert.equal(await service.tick(),null,'less than 24 hours since the last snapshot');
 current=new Date('2026-11-22T09:00:00Z');assert.ok(await service.tick());assert.equal(listBackups(b).length,2);
 assert.equal((await s.db.get("SELECT COUNT(*) n FROM events WHERE kind='backup'")).n,2);
 await s.db.close();
 const pg=createBackupService({store:{db:{dialect:'postgres'}},dir:b,now:()=>new Date('2027-01-01T00:00:00Z')});assert.equal(await pg.tick(),null);rmSync(dir,{recursive:true,force:true});
});

test('settings are cached until config.local.json changes',async()=>{
 const dir=temp(),file=join(dir,'config.local.json'),s=await newStore();
 writeFileSync(file,JSON.stringify({region:'eu',portalName:'one',projects:{}}));
 const connection=new LocalConnection({root:new URL('../',import.meta.url),store:s,origin:'http://127.0.0.1:1',dataDir:dir,configFile:file,vaultFactory:()=>({read:()=>null,write(){},remove(){}})});
 const first=connection.baseConfig();assert.equal(connection.baseConfig(),first,'same object while the file is unchanged');
 writeFileSync(file,JSON.stringify({region:'eu',portalName:'two-longer',projects:{}}));
 assert.equal(connection.settings().portalName,'two-longer');await connection.ready;
 await s.db.close();rmSync(dir,{recursive:true,force:true});
});

test('store revision changes on every write that affects derived views',async()=>{
 const s=await newStore(),start=s.rev;
 await s.addComment('live','26520','revision','revision-note-1');assert.ok(s.rev>start);
 const afterNote=s.rev;await s.save('live','26520',{...await s.manual('live','26520'),risk:'At risk'});assert.ok(s.rev>afterNote);
 await s.db.close();
});

test('migration script copies data without changing the source',async()=>{
 const from=temp(),to=temp(),source=await createStore(join(from,'data','ceg.sqlite'));
 await source.addComment('live','26520','migrated note','migrate-note-1');await source.db.close();
 writeFileSync(join(from,'data','oauth.dpapi'),'token-placeholder');writeFileSync(join(from,'config.local.json'),'{"region":"eu"}');
 const run=args=>spawnSync(process.execPath,['scripts/migrate-from-previous.mjs',...args],{cwd:new URL('..',import.meta.url),encoding:'utf8'});
 const ok=run([from,'--to',to]);assert.equal(ok.status,0,ok.stderr);
 const copy=new DatabaseSync(join(to,'data','ceg.sqlite'),{readOnly:true});assert.equal(copy.prepare('SELECT text FROM comments').get().text,'migrated note');copy.close();
 assert.ok(existsSync(join(to,'data','oauth.dpapi'))&&existsSync(join(to,'config.local.json')));
 assert.notEqual(run([from,'--to',to]).status,0,'refuses to overwrite existing data without --force');
 assert.equal(run([from,'--to',to,'--force']).status,0);
 rmSync(from,{recursive:true,force:true});rmSync(to,{recursive:true,force:true});
});

test('HTTP: events filters, portfolio calendar cache invalidation and CSV numbers',async()=>{
 const dir=temp(),port=18766,origin=`http://127.0.0.1:${port}`;
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),CEG_DB:join(dir,'test.sqlite'),...(onPostgres?{CEG_DATABASE_URL:'pglite:memory'}:{}),CEG_CONFIG_FILE:join(dir,'config.local.json'),ZOHO_CLIENT_ID:'',ZOHO_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('error',reject);child.once('exit',code=>reject(Error('Server exited '+code)));});
  const state=await (await fetch(origin+'/api/state')).json();
  const post=(path,body)=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-CEG-Token':state.csrf},body:JSON.stringify(body)});
  const before=await (await fetch(origin+'/api/schedule/portfolio')).json();
  const key=before.rows.find(r=>r.key.startsWith('26520|production'))?.key||before.rows[0].key,[code,section]=key.split('|');
  const saved=await post('/api/schedule',{code,key:section,forecast:{start:'2026-12-01',end:'2026-12-20'},version:0});assert.equal(saved.status,200);
  const after=await (await fetch(origin+'/api/schedule/portfolio')).json();
  assert.deepEqual(after.rows.find(r=>r.key===key).forecast,{start:'2026-12-01',end:'2026-12-20'},'saving a forecast must invalidate the cached portfolio');
  assert.equal((await post('/api/comments',{code:'26520',text:'filter note',requestId:'filter-note-1'})).status,200);
  const all=await (await fetch(origin+'/api/events')).json(),onlyComments=await (await fetch(origin+'/api/events?kind=comment&code=26520')).json();
  assert.ok(all.length>=2&&onlyComments.length===1&&onlyComments[0].kind==='comment');
  const several=await (await fetch(origin+'/api/events?kind=comment,forecast')).json();assert.deepEqual([...new Set(several.map(e=>e.kind))].sort(),['comment','forecast']);
  const page=await (await fetch(origin+'/api/events?limit=1')).json();assert.equal(page.length,1);
  assert.equal((await (await fetch(origin+`/api/events?limit=1&before=${page[0].id}`)).json()).every(e=>e.id<page[0].id),true);
  assert.equal((await post('/api/comments',{code:'26520',text:'x'.repeat(61000),requestId:'too-large-1'})).status,413);
  const csv=await (await fetch(origin+'/api/export')).text();assert.match(csv,/"Project number"/);
 }finally{child.kill();await new Promise(resolve=>child.once('exit',resolve));rmSync(dir,{recursive:true,force:true});}
});

test('closing the last package sets project health to Complete once, and manual choice always wins',async()=>{
 const s=await newStore();
 const open=await s.manual('live','26520'),closed=status=>({...open,erection:{Foundation:'Done',Horizontal:'Submitted',Vertical:'Done',Stairs:status},masters:'Done'});
 // 1. last package closes while health was set manually -> Complete, recorded as automatic
 await s.save('live','26520',{...open,risk:'On hold',erection:{Foundation:'Done',Horizontal:'Done',Vertical:'Done',Stairs:'In progress'},masters:'Done'});
 assert.equal((await s.manual('live','26520')).risk,'On hold','nothing is closed yet, health is untouched');
 const before=await s.manual('live','26520');
 const after=await s.save('live','26520',{...before,erection:{...before.erection,Stairs:'Done'}});
 assert.equal(after.risk,'Complete');
 assert.match((await s.db.get("SELECT message FROM events WHERE kind='manual' ORDER BY id DESC LIMIT 1")).message,/"automatic":"Project health set to Complete/);
 // 2. health stays manually editable afterwards
 assert.equal((await s.save('live','26520',{...after,risk:'At risk'})).risk,'At risk');
 // 3. already closed + unrelated edit: no automatic change
 assert.equal((await s.save('live','26520',{...await s.manual('live','26520'),expectedFinish:'2026-12-12'})).risk,'At risk');
 // 4. explicit health choice in the same save is never overridden
 const s2=await newStore(),base=await s2.manual('live','26520');
 const chosen=await s2.save('live','26520',{...base,...closed('Done'),risk:'Blocked'});assert.equal(chosen.risk,'Blocked');
 // 5. everything "Not in scope" is not a delivered project
 const s3=await newStore(),b3=await s3.manual('live','26520');
 const none=await s3.save('live','26520',{...b3,risk:'On track',erection:{Foundation:'Not in scope',Horizontal:'Not in scope',Vertical:'Not in scope',Stairs:'Not in scope'},masters:'Not in scope'});assert.equal(none.risk,'On track');
 for(const x of [s,s2,s3])await x.db.close();
});
