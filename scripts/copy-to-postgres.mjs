// Copies all data from a SQLite database to PostgreSQL and proves the copy is complete.
//
//   npm run copy-to-postgres -- --env=development            SQLite of that environment → its PostgreSQL
//   npm run copy-to-postgres -- --env=test --to=pglite:data/test/pg   (try PostgreSQL locally, no server)
//
// The PostgreSQL address comes from CEG_DATABASE_URL or <dataDir>/database-url.dpapi (npm run set-database-url),
// never from the command line, so the password does not end up in the shell history.
// The source is never changed: a snapshot of it is taken first and the copy is made from the snapshot.
// The target must be empty (add --replace to empty it first). Everything is written in one transaction:
// if anything fails, the target is left as it was. After the copy, every table is compared row by row.
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {openDatabase} from '../db.mjs';
import {migrate,tables,identityTables} from '../schema.mjs';

const quoted=c=>'"'+c+'"';
// Values compared as text, so 12.5 (SQLite REAL) and 12.5 (PostgreSQL DOUBLE PRECISION) are the same.
const fingerprint=(rows,cols)=>{const lines=rows.map(r=>JSON.stringify(cols.map(c=>r[c]==null?null:String(r[c])))).sort();return {rows:lines.length,sha256:createHash('sha256').update(lines.join('\n')).digest('hex')};};
async function columnsOf(db,table){
 if(db.dialect==='sqlite')return (await db.all(`PRAGMA table_info(${table})`)).map(c=>c.name);
 return (await db.all('SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? ORDER BY ordinal_position',table)).map(c=>c.column_name);
}

export async function copyDatabase({sourceFile,target,replace=false,log=()=>{}}){
 if(!existsSync(sourceFile))throw Error('No SQLite database at '+sourceFile);
 const work=mkdtempSync(join(tmpdir(),'ceg-copy-')),snapshot=join(work,'source.sqlite');
 const {DatabaseSync}=await import('node:sqlite');
 const original=new DatabaseSync(sourceFile,{readOnly:true});try{original.prepare('VACUUM INTO ?').run(snapshot);}finally{original.close();}
 const source=await openDatabase(snapshot),to=typeof target==='object'?target:await openDatabase(target);
 try{
  if(to.dialect!=='postgres')throw Error('The target must be PostgreSQL (postgres://… or pglite:…).');
  await migrate(source);await migrate(to); // both at the latest structure (the snapshot, not the original, is upgraded)
  const filled=[];for(const t of tables)if((await to.get(`SELECT COUNT(*) n FROM ${t}`)).n)filled.push(t);
  if(filled.length&&!replace)throw Error('The target already has data in: '+filled.join(', ')+'. Use --replace to overwrite it.');
  const plan=[];
  for(const t of tables){const have=new Set(await columnsOf(to,t)),cols=(await columnsOf(source,t)).filter(c=>have.has(c));plan.push({t,cols});}
  await to.tx(async()=>{
   if(filled.length)await to.exec('TRUNCATE '+tables.join(',')+' RESTART IDENTITY');
   for(const {t,cols} of plan){
    const rows=await source.all(`SELECT ${cols.map(quoted).join(',')} FROM ${t}`),size=Math.max(1,Math.floor(30000/cols.length));
    for(let i=0;i<rows.length;i+=size){const part=rows.slice(i,i+size);
     await to.run(`INSERT INTO ${t}(${cols.map(quoted).join(',')}) VALUES ${part.map(()=>'('+cols.map(()=>'?').join(',')+')').join(',')}`,...part.flatMap(r=>cols.map(c=>r[c])));}
    log(`${t}: ${rows.length}`);
   }
   // New rows continue after the highest copied id.
   for(const t of identityTables)await to.get(`SELECT setval(pg_get_serial_sequence('${t}','id'),(SELECT COALESCE(MAX(id),0)+1 FROM ${t}),false) v`);
  });
  const report=[];
  for(const {t,cols} of plan){
   const a=fingerprint(await source.all(`SELECT ${cols.map(quoted).join(',')} FROM ${t}`),cols),b=fingerprint(await to.all(`SELECT ${cols.map(quoted).join(',')} FROM ${t}`),cols);
   report.push({table:t,source:a.rows,target:b.rows,same:a.rows===b.rows&&a.sha256===b.sha256});
  }
  return {ok:report.every(r=>r.same),tables:report};
 }finally{await source.close();if(typeof target!=='object')await to.close();rmSync(work,{recursive:true,force:true});}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {environment}=await import('../environments.mjs'),{databaseTarget}=await import('../secrets.mjs');
 const arg=name=>process.argv.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3);
 const env=environment(arg('env')||'development'),root=fileURLToPath(new URL('..',import.meta.url)),dataDir=join(root,env.dataDir);
 if(env.name==='production'&&!process.argv.includes('--production'))throw Error('Copying production data needs --production: do it only for the planned switch, after a backup.');
 const sourceFile=arg('from')||join(dataDir,'ceg.sqlite'),target=arg('to')||databaseTarget({dataDir,sqliteFile:null});
 if(!target||!/^(postgres(ql)?:\/\/|pglite:)/.test(target))throw Error('No PostgreSQL address for '+env.name+'. Run: npm run set-database-url -- --env='+env.name+'  (or pass --to=pglite:<folder> to try it locally).');
 console.log(`Copying ${sourceFile} → ${target.replace(/\/\/([^:@/]+):[^@]*@/,'//$1:***@')}`);
 const result=await copyDatabase({sourceFile,target,replace:process.argv.includes('--replace'),log:line=>console.log('  '+line)});
 console.log('\nCheck (row count and content fingerprint of every table):');
 for(const r of result.tables)console.log(`  ${r.same?'OK  ':'DIFF'} ${r.table.padEnd(22)} ${String(r.source).padStart(7)} → ${String(r.target).padStart(7)}`);
 console.log(result.ok?'\nAll tables copied completely.':'\nThe copy differs from the source. Do not switch to it.');
 process.exit(result.ok?0:1);
}
