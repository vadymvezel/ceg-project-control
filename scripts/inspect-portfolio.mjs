import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {config,Zoho} from '../zoho.mjs';
import {protectedStore} from '../secrets.mjs';
const root=new URL('../',import.meta.url),dir=fileURLToPath(root),c=config(root);
const client=protectedStore(join(dir,'data','oauth-client.dpapi')).read();
const vault=protectedStore(join(dir,'data','oauth.dpapi'));
const z=new Zoho({...c,...client},vault.read(),tokens=>vault.write(tokens));
const all=await z.all(`/portal/${c.portalId}/projects`,'projects');
const codes=['26545','26520','22565','25596','25563','25562','26535','26529','25566','26526','26516','26556','24576','25599','26537','26501','26536','25597','26519','25549','26566','25541','26575'];
console.log(JSON.stringify({accessible:all.length,projects:all.filter(p=>codes.some(code=>p.name.startsWith(code+' '))).map(p=>({id:p.id,name:p.name,start:p.start_date,created:p.created_time,group:p.project_group}))},null,2));
for(const code of process.argv.slice(2)){
 const p=all.find(p=>p.name.startsWith(code+' '));if(!p)continue;
 const lists=await z.all(`/portal/${c.portalId}/projects/${p.id}/tasklists`,'tasklists');
 console.log(JSON.stringify({code,lists:lists.map(l=>({id:l.id,name:l.name,milestone:l.milestone}))},null,2));
}
