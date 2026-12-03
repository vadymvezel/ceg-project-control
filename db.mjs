// One asynchronous database interface for SQLite (single PC, today's data), PostgreSQL (server, e.g. Supabase)
// and PGlite (PostgreSQL inside Node, used by tests and for trying PostgreSQL without a server).
//
//   const db = await openDatabase('data/ceg.sqlite' | 'postgres://user@host/db' | 'pglite:memory' | 'pglite:<folder>')
//   await db.all(sql, ...params)  → rows          await db.get(sql, ...params) → first row or undefined
//   await db.run(sql, ...params)  → {changes}     await db.insert(sql, ...params) → new id
//   await db.exec(sql)            (several statements, no parameters)
//   await db.tx(async () => { … })  one transaction; every db call inside it, at any depth, joins it.
//
// SQL is written once with ? placeholders, in the subset both databases understand
// (INSERT … ON CONFLICT, COALESCE, LOWER, ||). A column named "user" must be written in double quotes.
// Write transactions are serialized (SQLite: BEGIN IMMEDIATE; PostgreSQL: one advisory lock), so the version
// checks that protect against two people overwriting each other behave the same on both databases.
import {AsyncLocalStorage} from 'node:async_hooks';
import {mkdirSync,readFileSync} from 'node:fs';
import {dirname} from 'node:path';

const clean=v=>v===undefined?null:typeof v==='boolean'?(v?1:0):v;
// ? → $1, $2 … outside quoted strings and identifiers.
export function numbered(sql){
 let out='',n=0,quote=null;
 for(const ch of sql){
  if(quote){out+=ch;if(ch===quote)quote=null;continue;}
  if(ch==="'"||ch==='"'){quote=ch;out+=ch;continue;}
  out+=ch==='?'?'$'+(++n):ch;
 }
 return out;
}
const numbers=row=>{if(row)for(const k in row)if(typeof row[k]==='bigint')row[k]=Number(row[k]);return row;};

function sqliteDatabase(file){
 if(file!==':memory:')mkdirSync(dirname(file),{recursive:true});
 const raw=new (globalThis.__cegSqlite)(file),cache=new Map();
 raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 const stmt=sql=>{let s=cache.get(sql);if(!s){s=raw.prepare(sql);cache.set(sql,s);}return s;};
 // One connection: transactions take turns (queue), and a call from outside the open transaction waits until it
 // ends, so it never becomes part of (or is rolled back with) someone else's transaction.
 const active=new AsyncLocalStorage();let queue=Promise.resolve(),open=false;
 const turn=async()=>{while(open&&!active.getStore())await queue;};
 const db={
  dialect:'sqlite',raw,
  async all(sql,...p){await turn();return stmt(sql).all(...p.map(clean));},
  async get(sql,...p){await turn();return stmt(sql).get(...p.map(clean));},
  async run(sql,...p){await turn();const r=stmt(sql).run(...p.map(clean));return {changes:Number(r.changes)};},
  async insert(sql,...p){await turn();return Number(stmt(sql).run(...p.map(clean)).lastInsertRowid);},
  async exec(sql){await turn();raw.exec(sql);},
  tx(fn){
   if(active.getStore())return fn(db);
   const next=queue.then(()=>active.run(true,async()=>{
    open=true;raw.exec('BEGIN IMMEDIATE');
    try{const r=await fn(db);raw.exec('COMMIT');return r;}catch(e){raw.exec('ROLLBACK');throw e;}finally{open=false;}
   }));
   queue=next.catch(()=>{});return next;
  },
  async close(){raw.close();}
 };
 return db;
}

// PostgreSQL through a pool (pg) or PGlite; `query(client, sql, params)` hides the difference.
// serial: one shared connection (PGlite), so a query outside a transaction also waits its turn; otherwise it would
// run inside, and be rolled back with, someone else's open transaction.
function postgresDatabase({dialect='postgres',pool,connect,query,close,serial=false}){
 const active=new AsyncLocalStorage();
 const send=(sql,p)=>{const client=active.getStore();if(client)return query(client,sql,p);return serial?connect(c=>query(c,sql,p)):query(pool,sql,p);};
 const run=(sql,p)=>send(numbered(sql),p.map(clean));
 const db={
  dialect,
  async all(sql,...p){return (await run(sql,p)).rows.map(numbers);},
  async get(sql,...p){return numbers((await run(sql,p)).rows[0]);},
  async run(sql,...p){const r=await run(sql,p);return {changes:r.rowCount??r.affectedRows??0};},
  async insert(sql,...p){return Number((await run(sql+' RETURNING id',p)).rows[0].id);},
  async exec(sql){await send(sql,null);},
  async tx(fn){
   if(active.getStore())return fn(db);
   return connect(async client=>active.run(client,async()=>{
    await query(client,'BEGIN',null);
    try{await query(client,'SELECT pg_advisory_xact_lock(4242)',null);const r=await fn(db);await query(client,'COMMIT',null);return r;}
    catch(e){try{await query(client,'ROLLBACK',null);}catch{}throw e;}
   }));
  },
  close
 };
 return db;
}

export async function openDatabase(target){
 const t=String(target||'');
 if(/^postgres(ql)?:\/\//.test(t)){
  const {default:pg}=await import('pg');
  pg.types.setTypeParser(20,v=>Number(v));pg.types.setTypeParser(1700,v=>Number(v));
  // TLS always, except to this computer. With CEG_DATABASE_CA (the provider's CA certificate file, e.g. Supabase's)
  // the server's certificate is also verified; without it the connection is encrypted but the server is not checked.
  const ca=process.env.CEG_DATABASE_CA;
  const ssl=/sslmode=disable/.test(t)||/@(localhost|127\.0\.0\.1)[:/]/.test(t)?false:ca?{ca:readFileSync(ca,'utf8'),rejectUnauthorized:true}:{rejectUnauthorized:false};
  const pool=new pg.Pool({connectionString:t.replace(/[?&]sslmode=[^&]*/,''),ssl,max:8});
  return postgresDatabase({pool,
   connect:async fn=>{const c=await pool.connect();try{return await fn(c);}finally{c.release();}},
   query:(client,sql,params)=>params?client.query(sql,params):client.query(sql),
   close:()=>pool.end()});
 }
 if(t.startsWith('pglite:')){
  const {PGlite}=await import('@electric-sql/pglite'),where=t.slice(7);
  if(where&&where!=='memory')mkdirSync(where,{recursive:true});
  const lite=new PGlite(where&&where!=='memory'?where:undefined,{parsers:{20:v=>Number(v),1700:v=>Number(v)}});
  // PGlite has one connection: transactions are queued so two never interleave.
  let queue=Promise.resolve();
  return postgresDatabase({dialect:'postgres',pool:lite,serial:true,
   connect:fn=>{const next=queue.then(()=>fn(lite));queue=next.catch(()=>{});return next;},
   query:(client,sql,params)=>params?client.query(sql,params):client.exec(sql),
   close:()=>lite.close()});
 }
 globalThis.__cegSqlite??=(await import('node:sqlite')).DatabaseSync;
 return sqliteDatabase(t.replace(/^sqlite:/,'')||':memory:');
}
