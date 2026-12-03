// Saves the PostgreSQL connection string of one environment, encrypted for this Windows account (DPAPI), in
// <dataDir>/database-url.dpapi. The app then uses PostgreSQL instead of the SQLite file.
//
//   npm run set-database-url -- --env=development      then paste the connection string and press Enter
//   npm run set-database-url -- --env=development --remove   back to SQLite
//
// The string contains the database password: paste it only here, in your own terminal, never in chat or a file.
// On a server, CEG_DATABASE_URL in the service's protected settings does the same (see docs/SERVER_SETUP.md).
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {environment} from '../environments.mjs';
import {protectedStore} from '../secrets.mjs';
import {openDatabase} from '../db.mjs';

const arg=name=>process.argv.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3);
const env=environment(arg('env')||'development'),file=join(fileURLToPath(new URL('..',import.meta.url)),env.dataDir,'database-url.dpapi'),vault=protectedStore(file);
if(process.argv.includes('--remove')){vault.remove();console.log(`${env.name}: PostgreSQL address removed; the app uses SQLite again.`);process.exit(0);}
const rl=createInterface({input:process.stdin,output:process.stdout});
const url=(await new Promise(r=>rl.question(`PostgreSQL connection string for ${env.name} (postgresql://…): `,r))).trim();rl.close();
if(!/^postgres(ql)?:\/\/[^\s]+$/.test(url))throw Error('That is not a postgresql:// connection string.');
const db=await openDatabase(url);
try{const r=await db.get('SELECT current_database() db,version() v');console.log(`Connected: database ${r.db}, ${String(r.v).split(',')[0]}`);}
finally{await db.close();}
vault.write({url});
console.log(`Saved, encrypted, in ${file}. Restart the ${env.name} app to use PostgreSQL.`);
