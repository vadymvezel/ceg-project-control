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
// A profile photo: PNG, JPEG or WebP (the browser shrinks it to a small square first), at most 256 KB.
export const AVATAR_MAX=256*1024;
export function avatarType(bytes){
 const b=Buffer.from(bytes);
 if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(b.length>=12&&b.subarray(0,4).toString('latin1')==='RIFF'&&b.subarray(8,12).toString('latin1')==='WEBP')return 'image/webp';
 return null;
}
// Without the photo itself, so lists of people stay small.
const COLS='id,name,display_name,handle,email,own_email,role,account,avatar_at,status,status_text,last_seen';
// Status a person chooses (Available, Away, Busy, Do not disturb, Invisible) and a short text of their own.
export const personStatuses=['available','away','busy','dnd','invisible'];
// Online = the app was open in the last 90 s (it reports every 30 s; a hidden browser tab may report once a minute).
// Available but no mouse or keyboard for 5 minutes = Idle. Invisible shows as offline to everyone else.
export const ONLINE_MS=90000;
export function presenceOf({status,statusText,seen,beat},now=Date.now()){
 const chosen=personStatuses.includes(status)?status:'available',text=statusText||'';
 if(chosen==='invisible')return {state:'offline',text:'',seen:null};
 const at=beat?.seen||(seen?Date.parse(seen):0),online=!!at&&now-at<ONLINE_MS;
 return {state:online?(chosen==='available'?(beat?.active===false?'idle':'available'):chosen):'offline',text,seen:at?new Date(at).toISOString():null};
}
export function cleanEmail(v){
 const s=String(v??'').trim();if(!s)return null;
 if(s.length>160||!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(s))throw fail(400,'E-mail: check the address, e.g. name@company.com.');
 return s;
}
export function createPeople(store){
 const {db}=store;
 // The latest report of each person's browser (in memory); last_seen is written to the database at most once a minute.
 const beats=new Map();
 const shape=r=>r&&{id:r.id,name:r.display_name||r.name,handle:r.handle||r.id,email:r.own_email||r.email||null,role:r.role||'',avatar:r.avatar_at||null,
  presence:presenceOf({status:r.status,statusText:r.status_text,seen:r.last_seen,beat:beats.get(r.id)})};
 return {
  list:async()=>(await db.all(`SELECT ${COLS} FROM people ORDER BY name`)).map(shape),
  has:async id=>!!(await db.get('SELECT 1 x FROM people WHERE id=?',String(id||''))),
  name:async id=>{const r=await db.get('SELECT name,display_name FROM people WHERE id=?',String(id||''));return r?r.display_name||r.name:id;},
  // The person behind a sign-in account ("windows:ceg-ukr\\osm"), or null.
  async byAccount(account){return shape(await db.get(`SELECT ${COLS} FROM people WHERE LOWER(account)=LOWER(?) ORDER BY id`,String(account||'')))||null;},
  // The person an @handle (or their original id) points to: @vadim and @ovv are both the same person after a rename.
  async byHandle(h){const k=String(h||'').toLowerCase();return shape(await db.get(`SELECT ${COLS} FROM people WHERE id=? OR handle=? ORDER BY id`,k,k));},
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
  // The browser of a person reports that the app is open (active = mouse or keyboard used in the last 5 minutes).
  async beat(id,active=true){
   const key=String(id||''),t=Date.now(),old=beats.get(key);beats.set(key,{seen:t,active:!!active,saved:old?.saved||0});
   if(t-(old?.saved||0)>=60000){beats.get(key).saved=t;await db.run('UPDATE people SET last_seen=? WHERE id=?',new Date(t).toISOString(),key);}
  },
  // Each person chooses their own status and may add a short text ("On site until 15:00").
  async setStatus(id,{status,text}={}){
   const s=String(status||'available');if(!personStatuses.includes(s))throw fail(400,'Unknown status.');
   const clean=String(text??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,80);
   const row=await db.get('SELECT id FROM people WHERE id=?',String(id||''));if(!row)throw fail(404,'Unknown person.');
   await db.run('UPDATE people SET status=?,status_text=? WHERE id=?',s==='available'?null:s,clean||null,row.id);
   return {id:row.id,status:s,text:clean};
  },
  // Each person types their own e-mail; empty = the one of the sign-in again, if it has one.
  async setEmail(id,email){
   const clean=cleanEmail(email),row=await db.get(`SELECT ${COLS} FROM people WHERE id=?`,String(id||''));if(!row)throw fail(404,'Unknown person.');
   if(clean!==(row.own_email||null)){await db.run('UPDATE people SET own_email=?,updated_at=? WHERE id=?',clean,new Date().toISOString(),row.id);
    await store.log('live',null,'people',`${row.display_name||row.name} ${clean?'changed':'removed'} their e-mail`);}
   return {id:row.id,email:shape({...row,own_email:clean}).email};
  },
  // The status a person chose for themself (Invisible included), for their own status menu.
  async myStatus(id){const r=await db.get('SELECT status,status_text FROM people WHERE id=?',String(id||''));return {status:r?.status||'available',statusText:r?.status_text||''};},
  // Every person's presence (Invisible shows as offline): for the dots and "last seen" in Chat.
  async presence(){return Object.fromEntries((await db.all(`SELECT ${COLS} FROM people ORDER BY id`)).map(r=>[r.id,shape(r).presence]));},
  get:async id=>shape(await db.get(`SELECT ${COLS} FROM people WHERE id=?`,String(id||''))),
  // Each person sets or removes their own photo (image: "data:image/…;base64,…", or null to remove it).
  async setAvatar(id,image){
   const row=await db.get('SELECT id,name,display_name FROM people WHERE id=?',String(id||''));if(!row)throw fail(404,'Unknown person.');
   let data=null,stamp=null;
   if(image!=null){
    const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(image));if(!m)throw fail(400,'Choose a PNG, JPEG or WebP picture.');
    const bytes=Buffer.from(m[2],'base64');if(!bytes.length)throw fail(400,'The picture is empty.');if(bytes.length>AVATAR_MAX)throw fail(400,'The picture is too large (at most 256 KB).');
    const type=avatarType(bytes);if(!type)throw fail(400,'This file is not a PNG, JPEG or WebP picture.');
    data=type+';'+bytes.toString('base64');stamp=new Date().toISOString();
   }
   await db.run('UPDATE people SET avatar=?,avatar_at=? WHERE id=?',data,stamp,row.id);
   await store.log('live',null,'people',`${row.display_name||row.name} ${data?'changed':'removed'} their profile photo`);
   return {id:row.id,avatar:stamp};
  },
  // The photo of a person: {type, bytes} or null.
  async avatar(id){
   const r=await db.get('SELECT avatar FROM people WHERE id=?',String(id||''));if(!r?.avatar)return null;
   const i=r.avatar.indexOf(';');return {type:r.avatar.slice(0,i),bytes:Buffer.from(r.avatar.slice(i+1),'base64')};
  },
  // The person behind an account, created on first use; name, e-mail and role follow the latest sign-in.
  async ensure({account,name,email=null,role=''}){
   const old=await db.get('SELECT * FROM people WHERE account=?',String(account)),clean=String(name||'User').trim().slice(0,120)||'User';
   if(old){if(old.name!==clean||(old.email||null)!==email||(old.role||'')!==role)await db.run('UPDATE people SET name=?,email=?,role=?,updated_at=? WHERE id=?',clean,email,role,new Date().toISOString(),old.id);return shape({...old,name:clean,email,role});}
   return db.tx(async()=>{const again=await db.get('SELECT * FROM people WHERE account=?',String(account));if(again)return shape(again);
    const id=handleFor(clean,new Set((await db.all('SELECT id,handle FROM people')).flatMap(r=>[r.id,r.handle]).filter(Boolean)));
    await db.run('INSERT INTO people(id,name,email,role,account,updated_at) VALUES(?,?,?,?,?,?)',id,clean,email,role,String(account),new Date().toISOString());
    return shape({id,name:clean,email,role});});
  }
 };
}
