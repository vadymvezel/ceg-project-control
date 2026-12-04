// Copies data from the folder of an earlier version (CEG One, formerly CEG Project Control) into this one.
// The source is only read (never changed). Usage:
//   node scripts/migrate-from-previous.mjs ..\CEG_Project_Control_1_0 [--force]
// Close this application first. The old copy may keep running, but do not run both at once afterwards
// (they share the same Zoho authorization and request limits).
import { DatabaseSync } from 'node:sqlite';
import { existsSync,mkdirSync,copyFileSync,statSync,unlinkSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args=process.argv.slice(2),force=args.includes('--force'),toIndex=args.indexOf('--to');
// --to <folder> is for tests; normally the target is this application folder.
const here=toIndex>=0?resolve(args[toIndex+1]):resolve(fileURLToPath(new URL('..',import.meta.url)));
const source=args.find((a,i)=>!a.startsWith('--')&&(toIndex<0||i!==toIndex+1));
if(!source){console.error('Usage: node scripts/migrate-from-previous.mjs <path to previous folder> [--force]');process.exit(1);}
const from=resolve(source);
if(from===here){console.error('The source must be a different folder.');process.exit(1);}
const sourceDb=join(from,'data','ceg.sqlite'),targetDir=join(here,'data'),targetDb=join(targetDir,'ceg.sqlite');
if(!existsSync(sourceDb)){console.error('No data/ceg.sqlite found in '+from);process.exit(1);}
mkdirSync(targetDir,{recursive:true});
if(existsSync(targetDb)&&statSync(targetDb).size>8192&&!force){console.error('data/ceg.sqlite already contains data here. Use --force to replace it.');process.exit(1);}
if(existsSync(targetDb)&&force){for(const suffix of ['','-wal','-shm']){try{unlinkSync(targetDb+suffix);}catch{}}}
const db=new DatabaseSync(sourceDb,{readOnly:true});
try{db.exec("VACUUM INTO '"+targetDb.replaceAll("'","''")+"'");}finally{db.close();}
const copied=['ceg.sqlite'];
for(const name of ['oauth.dpapi','oauth-client.dpapi','image-authorization.json']){const file=join(from,'data',name);if(existsSync(file)){copyFileSync(file,join(targetDir,name));copied.push(name);}}
if(existsSync(join(from,'config.local.json'))){copyFileSync(join(from,'config.local.json'),join(here,'config.local.json'));copied.push('config.local.json');}
console.log('Copied: '+copied.join(', '));
console.log('Done. Start with START.cmd. Old backups in data/backups were not copied.');
