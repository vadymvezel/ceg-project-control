// People of Chat and Dialogs. Each person has a short @handle (lowercase Latin letters, used in @mentions and Task@name)
// and is tied to an account: the Microsoft 365 account on the server, or the one local user on the single-PC version.
// Nobody chooses who they are in the browser: the server decides it from the sign-in.
const ua={а:'a',б:'b',в:'v',г:'h',ґ:'g',д:'d',е:'e',є:'ie',ж:'zh',з:'z',и:'y',і:'i',ї:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ь:'',ю:'iu',я:'ia',ё:'e',ы:'y',э:'e',ъ:''};
const latin=word=>[...String(word).toLowerCase()].map(c=>ua[c]??c).join('').normalize('NFD').replace(/[^a-z]/g,'');
// "Olena Kovalenko" → olena; if taken → olenak, olenako, …; never a reserved word.
export function handleFor(name,taken){
 const words=String(name||'').trim().split(/[\s.@_-]+/).map(latin).filter(Boolean),first=words[0]||'user',rest=words.slice(1).join('');
 const free=h=>!taken.has(h)&&!reserved.has(h);
 for(let i=0;i<=rest.length;i++){const h=(first+rest.slice(0,i)).slice(0,24);if(free(h))return h;}
 for(let n=0;;n++){const h=first.slice(0,20)+String.fromCharCode(97+n%26).repeat(1+Math.floor(n/26));if(free(h))return h;}
}
const reserved=new Set(['system','all','here','task']);
const fail=(status,message)=>Object.assign(Error(message),{status});
export function createPeople(store){
 const {db}=store;
 const shape=r=>r&&{id:r.id,name:r.display_name||r.name,handle:r.handle||r.id,email:r.email||null,role:r.role||''};
 return {
  list:async()=>(await db.all('SELECT * FROM people ORDER BY name')).map(shape),
  has:async id=>!!(await db.get('SELECT 1 x FROM people WHERE id=?',String(id||''))),
  name:async id=>{const r=await db.get('SELECT name,display_name FROM people WHERE id=?',String(id||''));return r?r.display_name||r.name:id;},
  // The person an @handle (or their original id) points to: @vadim and @ovv are both the same person after a rename.
  async byHandle(h){const k=String(h||'').toLowerCase();return shape(await db.get('SELECT * FROM people WHERE id=? OR handle=? ORDER BY id',k,k));},
  // Administrator: the name shown everywhere and the @handle used in mentions and Task@. Empty name = the sign-in name.
  async rename(account,{name,handle}){
   const clean=String(name??'').trim().replace(/\s+/g,' ').slice(0,60),h=String(handle??'').trim().replace(/^@/,'').toLowerCase();
   if(!/^[a-z][a-z0-9]{1,23}$/.test(h))throw fail(400,'The @handle must be 2–24 Latin letters or digits, starting with a letter.');
   if(reserved.has(h))throw fail(400,`@${h} is reserved.`);
   return db.tx(async()=>{
    const row=await db.get('SELECT * FROM people WHERE account=?',String(account||''));if(!row)throw fail(404,'This person has not opened Chat or Issues yet.');
    const clash=await db.get('SELECT id FROM people WHERE (id=? OR handle=?) AND id<>? ORDER BY id',h,h,row.id);if(clash)throw fail(409,`@${h} is already used by someone else.`);
    const before=shape(row),stamp=new Date().toISOString();
    await db.run('UPDATE people SET display_name=?,handle=?,updated_at=? WHERE id=?',clean||null,h===row.id?null:h,stamp,row.id);
    const after=shape({...row,display_name:clean||null,handle:h===row.id?null:h});
    await store.log('live',null,'people',JSON.stringify({account,before:{name:before.name,handle:before.handle},after:{name:after.name,handle:after.handle}}));
    return after;
   });
  },
  get:async id=>shape(await db.get('SELECT * FROM people WHERE id=?',String(id||''))),
  // The person behind an account, created on first use; name, e-mail and role follow the latest sign-in.
  async ensure({account,name,email=null,role=''}){
   const old=await db.get('SELECT * FROM people WHERE account=?',String(account)),clean=String(name||'User').trim().slice(0,120)||'User';
   if(old){if(old.name!==clean||(old.email||null)!==email||(old.role||'')!==role)await db.run('UPDATE people SET name=?,email=?,role=?,updated_at=? WHERE id=?',clean,email,role,new Date().toISOString(),old.id);return shape({...old,name:clean,email,role});}
   return db.tx(async()=>{const again=await db.get('SELECT * FROM people WHERE account=?',String(account));if(again)return shape(again);
    const id=handleFor(clean,new Set((await db.all('SELECT id,handle FROM people')).flatMap(r=>[r.id,r.handle]).filter(Boolean)));
    await db.run('INSERT INTO people(id,name,email,role,account,updated_at) VALUES(?,?,?,?,?,?)',id,clean,email,role,String(account),new Date().toISOString());
    return {id,name:clean,email,role};});
  }
 };
}
