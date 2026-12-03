// Copies the production database into the development or test environment (node scripts/copy-data.mjs development).
// Only the database is copied: Zoho authorization files stay with production, so the copy cannot change anything in Zoho.
// The production database is read, never written; VACUUM INTO makes a consistent copy even while the app is running.
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {environments} from '../environments.mjs';
const target=process.argv[2],root=fileURLToPath(new URL('..',import.meta.url));
if(!['development','test'].includes(target)){console.error('Usage: node scripts/copy-data.mjs development|test');process.exit(1);}
const source=join(root,environments.production.dataDir,'ceg.sqlite'),dir=join(root,environments[target].dataDir),file=join(dir,'ceg.sqlite');
if(!existsSync(source)){console.error('No production database at '+source);process.exit(1);}
mkdirSync(dir,{recursive:true});
if(existsSync(file))renameSync(file,file+'.'+new Date().toISOString().replace(/[:.]/g,'-')+'.old');
const db=new DatabaseSync(source,{readOnly:true});
try{db.prepare('VACUUM INTO ?').run(file);}finally{db.close();}
console.log(`Copied production data to ${target}: ${file}`);
console.log(`Stop the ${target} app first if it was running, then start it with npm run ${target==='development'?'dev':'test-env'}.`);
