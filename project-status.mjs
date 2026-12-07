// Project window (B+): comments under package / master statuses and a status and note per Production category.
// Local data only (never Zoho). Every change is written to the events log; category rows carry a version (409 on conflict).
import {validateCategoryStatus,validateStatusComment} from './public/project-info-data.js';
const conflict=message=>Object.assign(Error(message),{status:409});

export function createProjectStatus(store,people){
 const {db}=store,now=()=>new Date().toISOString();
 const nameOf=async id=>people?await people.name(id):id;
 return {
  // Latest comment per section and every category row of a project.
  async get(code){
   const c=String(code||'');
   const rows=await db.all('SELECT id,section,body,author,created_at FROM project_status_comments WHERE code=? ORDER BY id',c),comments={};
   for(const r of rows)comments[r.section]={id:r.id,body:r.body,author:r.author,authorName:await nameOf(r.author),at:r.created_at};
   const categories=(await db.all('SELECT category,status,note,updated_by,updated_at,version FROM project_category_status WHERE code=? ORDER BY category',c))
    .map(r=>({category:r.category,status:r.status,note:r.note,updatedBy:r.updated_by,updatedAt:r.updated_at,version:r.version}));
   return {comments,categories};
  },
  async comment({by,code,section,body}){
   const c=String(code||'').slice(0,20);if(!c)throw Object.assign(Error('Choose a project.'),{status:400});
   const v=validateStatusComment({section,body}),at=now();
   return db.tx(async()=>{
    const id=await db.insert('INSERT INTO project_status_comments(code,section,body,author,created_at) VALUES(?,?,?,?,?)',c,v.section,v.body,by,at);
    await store.log('live',c,'status-comment',JSON.stringify({section:v.section,body:v.body}));
    return {id,section:v.section,body:v.body,author:by,authorName:await nameOf(by),at};
   });
  },
  async saveCategory({by,code,category,status,note,version}){
   const c=String(code||'').slice(0,20);if(!c)throw Object.assign(Error('Choose a project.'),{status:400});
   const v=validateCategoryStatus({category,status,note}),at=now();
   return db.tx(async()=>{
    const old=await db.get('SELECT * FROM project_category_status WHERE code=? AND category=?',c,v.category);
    if(old&&Number(version)!==old.version)throw conflict('This category was changed in another window. Reloaded; adjust it again.');
    if(!old&&version!=null&&Number(version)!==0)throw conflict('This category was reset in another window. Reloaded; adjust it again.');
    if(old)await db.run('UPDATE project_category_status SET status=?,note=?,updated_by=?,updated_at=?,version=version+1 WHERE code=? AND category=?',v.status,v.note,by,at,c,v.category);
    else await db.run('INSERT INTO project_category_status(code,category,status,note,updated_by,updated_at,version) VALUES(?,?,?,?,?,?,1)',c,v.category,v.status,v.note,by,at);
    await store.log('live',c,'category-status',JSON.stringify({category:v.category,before:old?{status:old.status,note:old.note}:null,after:{status:v.status,note:v.note}}));
    return {category:v.category,status:v.status,note:v.note,updatedBy:by,updatedAt:at,version:(old?.version||0)+1};
   });
  }
 };
}
