// The database layer: placeholders, migrations on old SQLite files, and the SQLite → PostgreSQL copy with its check.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {numbered,openDatabase} from '../db.mjs';
import {migrations} from '../schema.mjs';
import {createStore} from '../store.mjs';
import {createTeamStore} from '../team.mjs';
import {createChat} from '../chat.mjs';
import {copyDatabase} from '../scripts/copy-to-postgres.mjs';
import {seedPeople} from './fixtures.mjs';
const temp=()=>mkdtempSync(join(tmpdir(),'ceg-db-'));

test('? placeholders become $1, $2 … but not inside quoted text or names',()=>{
 assert.equal(numbered('SELECT * FROM t WHERE a=? AND b=?'),'SELECT * FROM t WHERE a=$1 AND b=$2');
 assert.equal(numbered(`SELECT '?' x,"we?ird" FROM t WHERE c=?`),`SELECT '?' x,"we?ird" FROM t WHERE c=$1`);
});

test('migrations run once and bring an old SQLite file up to date without touching its data',async()=>{
 const dir=temp(),file=join(dir,'old.sqlite');
 try{
  // A database from before the later columns (no events.actor, no team_assignments.check_flag, no migrations table).
  const old=new DatabaseSync(file);
  old.exec("CREATE TABLE events(id INTEGER PRIMARY KEY,at TEXT NOT NULL,mode TEXT,code TEXT,kind TEXT,message TEXT); INSERT INTO events(at,kind,message) VALUES('2026-01-01','manual','kept');");
  old.exec("CREATE TABLE team_assignments(id INTEGER PRIMARY KEY,person TEXT NOT NULL,code TEXT NOT NULL,work_key TEXT NOT NULL,start_day TEXT NOT NULL,end_day TEXT NOT NULL,load INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL,updated_at TEXT NOT NULL); INSERT INTO team_assignments(person,code,work_key,start_day,end_day,load,version,updated_at) VALUES('Ivan','26520','erection:Foundation','2026-12-01','2026-12-05',100,1,'x');");
  old.close();
  let s=await createStore(file);
  assert.deepEqual((await s.db.all('SELECT id FROM schema_migrations ORDER BY id')).map(r=>r.id),migrations.map(m=>m.id));
  assert.equal((await s.db.get("SELECT message FROM events WHERE kind='manual'")).message,'kept');
  assert.equal((await s.db.get('SELECT check_flag FROM team_assignments')).check_flag,0,'missing column added with its default');
  await s.log('live',null,'test','actor column works');await s.db.close();
  s=await createStore(file);assert.equal((await s.db.all('SELECT id FROM schema_migrations')).length,migrations.length,'a second start runs nothing again');await s.db.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('copy to PostgreSQL: every table complete and identical, ids continue, source unchanged, empty target required',async()=>{
 const dir=temp(),file=join(dir,'ceg.sqlite');
 try{
  const s=await seedPeople(await createStore(file));
  await s.save('live','26520',{...await s.manual('live','26520'),risk:'At risk',comment:'Director note'});
  await s.addComment('live','26520','A note with “quotes” and ünïcode','copy-note-0001');
  await s.commitSync('26520',{summary:{hours:{}},tasks:Array.from({length:950},(_,i)=>({id:String(i+1),name:'Task '+i})),logs:[{id:'l1',log_hour:'01:00'}],lists:[],full:true},'2026-12-01T00:00:00Z');
  await createTeamStore(s).saveAssignment({person:'Ivan',code:'26520',workKey:'erection:Foundation',start:'2026-12-01',end:'2026-12-12',load:12.5},[{code:'26520',works:[{key:'erection:Foundation',name:'Foundation',group:'erection'}]}]);
  const chat=await createChat(s),ch=(await chat.tree('you')).groups[0].children[0].id;await chat.send({user:'you',id:ch,body:'Task@master check'});await chat.messages('master',ch);
  const before=new DatabaseSync(file,{readOnly:true}),sourceEvents=before.prepare('SELECT COUNT(*) n FROM events').get().n;before.close();
  await s.db.close();

  const pg=await openDatabase('pglite:memory');
  const result=await copyDatabase({sourceFile:file,target:pg});
  assert.equal(result.ok,true,JSON.stringify(result.tables.filter(t=>!t.same)));
  assert.equal(result.tables.find(t=>t.table==='records').target,951);
  const copy=await createStore(pg);
  assert.equal((await copy.manual('live','26520')).comment,'Director note');
  assert.equal((await createTeamStore(copy).assignments())[0].load,12.5,'fractional load kept exactly');
  const next=await copy.addComment('live','26520','Written after the switch','copy-note-0002');assert.ok(next.id>1,'new ids continue after the copied ones');
  const after=new DatabaseSync(file,{readOnly:true});assert.equal(after.prepare('SELECT COUNT(*) n FROM events').get().n,sourceEvents,'source unchanged');after.close();
  await assert.rejects(copyDatabase({sourceFile:file,target:pg}),/already has data/);
  assert.equal((await copyDatabase({sourceFile:file,target:pg,replace:true})).ok,true,'--replace empties the target first');
  assert.equal((await copy.comments('live','26520')).length,1,'the replaced target holds exactly the source');
  await pg.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
