// Projects added by hand (not in Zoho): table manual_projects. store.catalog() shows them next to the Zoho projects, so
// Project overview, Team, Calendar, Chat and the element window work for them as for any project. The Zoho sync never
// touches this table; when the same number later comes from Zoho, the Zoho project is shown and this row stays as it was.
// Every change is written to the events log; edits check the version (409 when someone else changed it first).
import {cleanManualProject} from './public/manual-project.js';

const fail=(status,message)=>Object.assign(Error(message),{status});
const clean=v=>{try{return cleanManualProject(v);}catch(e){throw fail(400,e.message);}};

export function createManualProjects(store){
 const {db}=store,now=()=>new Date().toISOString();
 const row=code=>db.get('SELECT code,name,client,team,created_by,created_at,archived_at,version FROM manual_projects WHERE code=?',code);
 const inZoho=async code=>!!(await db.get('SELECT code FROM catalog WHERE code=?',code));
 const out=r=>r&&{code:r.code,name:r.name,client:r.client,team:r.team,createdBy:r.created_by,createdAt:r.created_at,archived:!!r.archived_at,version:Number(r.version)};
 const checkVersion=(r,version)=>{if(!r)throw fail(404,'This project was not added by hand.');if(Number(version)!==Number(r.version))throw fail(409,'Someone else changed this project a moment ago. Reload and try again.');};
 return {
  async list(){return (await db.all('SELECT code,name,client,team,created_by,created_at,archived_at,version FROM manual_projects ORDER BY code')).map(out);},
  async get(code){return out(await row(String(code)));},
  // A new project; a number that was archived before comes back with the new details.
  async add(value,by){const p=clean(value);
   return db.tx(async()=>{
    if(await inZoho(p.code))throw fail(409,`Project ${p.code} is already in the list (from Zoho).`);
    const old=await row(p.code);
    if(old&&!old.archived_at)throw fail(409,`Project ${p.code} was already added by hand.`);
    if(old)await db.run('UPDATE manual_projects SET name=?,client=?,team=?,archived_at=NULL,version=version+1 WHERE code=?',p.name,p.client,p.team,p.code);
    else await db.run('INSERT INTO manual_projects(code,name,client,team,created_by,created_at,version) VALUES(?,?,?,?,?,?,1)',p.code,p.name,p.client,p.team,String(by||''),now());
    await store.log('live',p.code,'project',`${by} ${old?'restored':'added'} project ${p.code} ${p.name} by hand (not in Zoho)`);store.touch();
    return out(await row(p.code));});
  },
  async update(value,by){const p=clean(value);
   return db.tx(async()=>{const old=await row(p.code);checkVersion(old,value.version);
    await db.run('UPDATE manual_projects SET name=?,client=?,team=?,version=version+1 WHERE code=?',p.name,p.client,p.team,p.code);
    const changes=[['name',old.name,p.name],['client',old.client,p.client],['team',old.team,p.team]].filter(([,a,b])=>a!==b).map(([k,a,b])=>`${k} “${a}” → “${b}”`);
    await store.log('live',p.code,'project',`${by} changed project ${p.code} (added by hand): ${changes.join(', ')||'nothing'}`);store.touch();
    return out(await row(p.code));});
  },
  // Archived: no longer in the list. Its planning data (fields, notes, Team, files) is kept, and comes back with it.
  async archive({code,version},by){code=String(code??'');
   return db.tx(async()=>{const old=await row(code);checkVersion(old,version);
    await db.run('UPDATE manual_projects SET archived_at=?,version=version+1 WHERE code=?',now(),code);
    await store.log('live',code,'project',`${by} removed project ${code} ${old.name} (added by hand) from the list; its data is kept`);store.touch();
    return out(await row(code));});
  }
 };
}
