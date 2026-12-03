// Consistent copy of an environment's database (node scripts/snapshot-db.mjs production before-update-abc123).
// Used by update.ps1 before every update, so any update can be undone together with its data.
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {environment} from '../environments.mjs';
const env=environment(process.argv[2]||'production'),label=(process.argv[3]||'manual').replace(/[^\w.-]/g,'_');
const root=fileURLToPath(new URL('..',import.meta.url)),source=process.env.CEG_DB||join(root,env.dataDir,'ceg.sqlite');
if(!existsSync(source)){console.log('No database yet: '+source);process.exit(0);}
const dir=join(root,env.dataDir,'backups','updates'),file=join(dir,`${new Date().toISOString().replace(/[:.]/g,'-')}-${label}.sqlite`);
mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(source,{readOnly:true});try{db.prepare('VACUUM INTO ?').run(file);}finally{db.close();}
console.log(file);
