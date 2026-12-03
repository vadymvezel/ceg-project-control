// People of Chat and Dialogs. Each person has a short @handle (lowercase Latin letters, used in @mentions and Task@name)
// and is tied to an account: the Microsoft 365 account on the server, or the one local user on the single-PC version.
// Nobody chooses who they are in the browser: the server decides it from the sign-in.
const ua={а:'a',б:'b',в:'v',г:'h',ґ:'g',д:'d',е:'e',є:'ie',ж:'zh',з:'z',и:'y',і:'i',ї:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ь:'',ю:'iu',я:'ia',ё:'e',ы:'y',э:'e',ъ:''};
const latin=word=>[...String(word).toLowerCase()].map(c=>ua[c]??c).join('').normalize('NFD').replace(/[^a-z]/g,'');
// "Olena Kovalenko" → olena; if taken → olenak, olenako, …; never a reserved word.
export function handleFor(name,taken){
 const words=String(name||'').trim().split(/[\s.@_-]+/).map(latin).filter(Boolean),first=words[0]||'user',rest=words.slice(1).join('');
 const free=h=>!taken.has(h)&&!['system','all','here','task'].includes(h);
 for(let i=0;i<=rest.length;i++){const h=(first+rest.slice(0,i)).slice(0,24);if(free(h))return h;}
 for(let n=0;;n++){const h=first.slice(0,20)+String.fromCharCode(97+n%26).repeat(1+Math.floor(n/26));if(free(h))return h;}
}
export function createPeople(store){
 const {db}=store;
 db.exec('CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT,role TEXT,account TEXT UNIQUE NOT NULL,updated_at TEXT NOT NULL)');
 const shape=r=>r&&{id:r.id,name:r.name,email:r.email||null,role:r.role||''};
 return {
  list:()=>db.prepare('SELECT * FROM people ORDER BY name').all().map(shape),
  has:id=>!!db.prepare('SELECT 1 x FROM people WHERE id=?').get(String(id||'')),
  name:id=>db.prepare('SELECT name FROM people WHERE id=?').get(String(id||''))?.name||id,
  get:id=>shape(db.prepare('SELECT * FROM people WHERE id=?').get(String(id||''))),
  // The person behind an account, created on first use; name, e-mail and role follow the latest sign-in.
  ensure({account,name,email=null,role=''}){
   const old=db.prepare('SELECT * FROM people WHERE account=?').get(String(account)),clean=String(name||'User').trim().slice(0,120)||'User';
   if(old){if(old.name!==clean||(old.email||null)!==email||(old.role||'')!==role)db.prepare('UPDATE people SET name=?,email=?,role=?,updated_at=? WHERE id=?').run(clean,email,role,new Date().toISOString(),old.id);return shape({...old,name:clean,email,role});}
   const id=handleFor(clean,new Set(db.prepare('SELECT id FROM people').all().map(r=>r.id)));
   db.prepare('INSERT INTO people(id,name,email,role,account,updated_at) VALUES(?,?,?,?,?,?)').run(id,clean,email,role,String(account),new Date().toISOString());
   return {id,name:clean,email,role};
  }
 };
}
