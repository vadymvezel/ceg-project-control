import {readFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {config,Zoho} from '../zoho.mjs';
import {protectedStore,atomicWrite} from '../secrets.mjs';
import {portfolioCodes,portfolioMapping} from '../portfolio.mjs';
const root=new URL('../',import.meta.url),dir=fileURLToPath(root),file=join(dir,'config.local.json'),c=config(root);
const client=protectedStore(join(dir,'data','oauth-client.dpapi')).read(),vault=protectedStore(join(dir,'data','oauth.dpapi'));
const z=new Zoho({...c,...client},vault.read(),tokens=>vault.write(tokens));
const projects=await z.all(`/portal/${c.portalId}/projects`,'projects');
const selected=portfolioCodes.map(code=>{const found=projects.filter(p=>p.name.startsWith(code+' '));if(found.length!==1)throw Error(`Project ${code} is missing or ambiguous; configuration was not changed.`);return found[0];});
const db=new DatabaseSync(join(dir,'data','ceg.sqlite'));
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),backup=join(dir,'data','backups','portfolio-'+stamp);mkdirSync(backup,{recursive:true});
copyFileSync(file,join(backup,'config.local.json'));
db.exec(`VACUUM INTO '${join(backup,'ceg.sqlite').replaceAll("'","''")}'`);
const manualBefore=JSON.stringify(db.prepare('SELECT * FROM manual ORDER BY mode,code').all()),notesBefore=JSON.stringify(db.prepare('SELECT * FROM comments ORDER BY id').all());
const raw=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
for(const project of selected){
 const code=project.name.slice(0,5),path=`/portal/${c.portalId}/projects/${project.id}`;
 const lists=await z.all(path+'/tasklists','tasklists');
 // Existing projects retain verified ticket definitions. New ones require linked Drawing / Check tasks.
 const tasks=raw.projects[code]?[]:await z.all(path+'/tasks','tasks',{sort_by:'ASC(id)'});
 raw.projects[code]=portfolioMapping(project,lists,tasks,raw.projects[code],raw.projects['26520']);
 console.log(`${code}: ${project.project_group?.name||'Unknown team'} · ${lists.length} lists · ${raw.projects[code].ticketTasklistIds.length} verified element categories · history from ${raw.projects[code].logStartDate}`);
}
raw.syncProjectCodes=portfolioCodes;delete raw.clientId;delete raw.clientSecret;
atomicWrite(file,JSON.stringify(raw,null,2)+'\n');
const put=db.prepare('INSERT INTO catalog VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,json=excluded.json');
db.exec('BEGIN IMMEDIATE');try{for(const p of selected)put.run(p.name.slice(0,5),p.name.replace(/^\d{5}[\s-]*/,''),JSON.stringify(p));db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
if(manualBefore!==JSON.stringify(db.prepare('SELECT * FROM manual ORDER BY mode,code').all())||notesBefore!==JSON.stringify(db.prepare('SELECT * FROM comments ORDER BY id').all()))throw Error('Manual-data preservation check failed.');
db.close();console.log(`Portfolio configured: ${selected.length} projects. Manual fields and notes preserved. Backup: ${backup}`);
