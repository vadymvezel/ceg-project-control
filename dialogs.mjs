// Dialogs: per-project problems, input data and comments with @mentions and notifications.
// Stored locally in SQLite. Built-in users (two test ones and Vadym) let one person try the flow from several sides.
export const dialogUsers=[{id:'you',name:'You',role:'CEG'},{id:'master',name:'Test Master',role:'Foreman'},{id:'vadym',name:'Vadym',role:'Director'}];
export const dialogKinds=['problem','input','comment'];
export const dialogStatuses=['Open','OVV to check','Sent to CEG-TX','Sent to A/E/GC','Closed'];
// Same picklist as the Classification field of Zoho Projects issues (the project-specific values, without Zoho's defaults).
export const dialogClassifications=['Architectural','STRUCTURAL','MEP','ELEVATOR','Embeds & inserts','Precast','Eng: connections','Eng: design','STEEL','MODEL'];
const IMG=/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const imageOf=v=>{if(!v)return null;const t=String(v);if(t.length>1400000||!IMG.test(t))throw bad('The image must be a PNG, JPEG, WebP or GIF under 1 MB');return t;};
const userIds=dialogUsers.map(u=>u.id);
const clean=(v,max)=>String(v??'').trim().slice(0,max);
const bad=(m,status=400)=>Object.assign(new Error(m),{status});
export function mentionsOf(text){return [...new Set([...String(text).matchAll(/@([a-z]+)\b/gi)].map(m=>m[1].toLowerCase()).filter(id=>userIds.includes(id)))];}
export function createDialogs(store){
 const {db}=store;
 db.exec(`CREATE TABLE IF NOT EXISTS dialog_threads(id INTEGER PRIMARY KEY,code TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'Open',assignee TEXT,package TEXT,revision TEXT,author TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS dialog_messages(id INTEGER PRIMARY KEY,thread_id INTEGER NOT NULL,author TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS dialog_reads(user TEXT NOT NULL,thread_id INTEGER NOT NULL,last_message_id INTEGER NOT NULL,PRIMARY KEY(user,thread_id));
 CREATE TABLE IF NOT EXISTS dialog_notifications(id INTEGER PRIMARY KEY,user TEXT NOT NULL,thread_id INTEGER NOT NULL,message_id INTEGER,reason TEXT NOT NULL,created_at TEXT NOT NULL,read_at TEXT);
 CREATE INDEX IF NOT EXISTS dialog_threads_code ON dialog_threads(code,updated_at);CREATE INDEX IF NOT EXISTS dialog_messages_thread ON dialog_messages(thread_id,id);CREATE INDEX IF NOT EXISTS dialog_notifications_user ON dialog_notifications(user,read_at);`);
 for(const col of ['dialog_threads ADD COLUMN classification TEXT','dialog_messages ADD COLUMN image TEXT','dialog_messages ADD COLUMN kind TEXT','dialog_messages ADD COLUMN edited_at TEXT','dialog_threads ADD COLUMN location TEXT','dialog_threads ADD COLUMN product TEXT','dialog_threads ADD COLUMN source_message INTEGER']){try{db.exec('ALTER TABLE '+col);}catch{}}
 db.exec("UPDATE dialog_threads SET status='OVV to check' WHERE status='In progress'");db.exec("UPDATE dialog_threads SET status='Closed' WHERE status='Resolved'");
 const now=()=>new Date().toISOString(),user=id=>{if(!userIds.includes(id))throw bad('Unknown user');return id;};
 const audit=(code,message)=>{store.touch?.();db.prepare("INSERT INTO events(at,mode,code,kind,message) VALUES(?,?,?,?,?)").run(now(),'live',code,'dialog',message);};
 const notify=(to,thread,messageId,reason,at)=>db.prepare('INSERT INTO dialog_notifications(user,thread_id,message_id,reason,created_at) VALUES(?,?,?,?,?)').run(to,thread,messageId,reason,at);
 function notifyAbout(thread,message,by,text,extra={}){
  const sent=new Map();for(const id of mentionsOf(text))if(id!==by)sent.set(id,'mention');
  if(extra.assigned&&extra.assigned!==by)sent.set(extra.assigned,'assigned');
  for(const id of [thread.author,thread.assignee])if(id&&id!==by&&!sent.has(id))sent.set(id,extra.status?'status':extra.solution?'solution':'reply');
  const at=now();for(const [to,reason] of sent)notify(to,thread.id,message,reason,at);
 }
 const row=id=>{const t=db.prepare('SELECT * FROM dialog_threads WHERE id=?').get(Number(id));if(!t)throw Object.assign(new Error('Dialog not found'),{status:404});return t;};
 const markRead=(by,threadId)=>{const last=db.prepare('SELECT MAX(id) m FROM dialog_messages WHERE thread_id=?').get(threadId).m||0;db.prepare('INSERT INTO dialog_reads(user,thread_id,last_message_id) VALUES(?,?,?) ON CONFLICT(user,thread_id) DO UPDATE SET last_message_id=excluded.last_message_id').run(by,threadId,last);db.prepare("UPDATE dialog_notifications SET read_at=? WHERE user=? AND thread_id=? AND read_at IS NULL").run(now(),by,threadId);};
 return {
  users:()=>dialogUsers,
  config:()=>({statuses:dialogStatuses,classifications:dialogClassifications}),
  list({user:by,code,kind,status,q,mine,classification}){
   user(by);const where=[],args=[];if(code){where.push('t.code=?');args.push(code);}if(dialogKinds.includes(kind)){where.push('t.kind=?');args.push(kind);}if(dialogStatuses.includes(status)){where.push('t.status=?');args.push(status);}if(dialogClassifications.includes(classification)){where.push('t.classification=?');args.push(classification);}
   if(mine==='1'){where.push('(t.assignee=? OR t.author=?)');args.push(by,by);}if(q){where.push("(t.title LIKE ? OR EXISTS(SELECT 1 FROM dialog_messages m WHERE m.thread_id=t.id AND m.body LIKE ?))");args.push('%'+q+'%','%'+q+'%');}
   return db.prepare(`SELECT t.*,(SELECT COUNT(*) FROM dialog_messages m WHERE m.thread_id=t.id) messages,(SELECT body FROM dialog_messages m WHERE m.thread_id=t.id ORDER BY id DESC LIMIT 1) preview,(SELECT COUNT(*) FROM dialog_messages m WHERE m.thread_id=t.id AND m.author<>? AND m.id>COALESCE((SELECT last_message_id FROM dialog_reads r WHERE r.user=? AND r.thread_id=t.id),0)) unread FROM dialog_threads t ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY t.updated_at DESC LIMIT 300`).all(by,by,...args);
  },
  create(b){
   const by=user(b.user),kind=clean(b.kind,20),title=clean(b.title,160),text=clean(b.body,4000),cls=clean(b.classification,40),img=imageOf(b.image);
   if(!dialogKinds.includes(kind))throw bad('Unknown dialog type');if(!title)throw bad('Give the dialog a title');if(!clean(b.code,40))throw bad('Choose a project');if(!dialogClassifications.includes(cls))throw bad('Choose a classification');
   const assignee=b.assignee?user(b.assignee):null,at=now(),id=Number(db.prepare('INSERT INTO dialog_threads(code,kind,title,status,assignee,package,revision,author,created_at,updated_at,classification,location,product,source_message) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(clean(b.code,40),kind,title,'Open',assignee,clean(b.package,40)||null,kind==='input'?clean(b.revision,20)||null:null,by,at,at,cls,clean(b.location,200)||null,clean(b.product,200)||null,Number(b.sourceMessage)||null).lastInsertRowid);
   const t=row(id);let first=null;if(text||img)first=Number(db.prepare('INSERT INTO dialog_messages(thread_id,author,body,created_at,image) VALUES(?,?,?,?,?)').run(id,by,text,at,img).lastInsertRowid);
   notifyAbout(t,first,by,title+' '+text,{assigned:assignee});markRead(by,id);audit(t.code,`${by}: new ${kind} “${title}”`);return t;
  },
  thread(id,by){const t=row(id);user(by);markRead(by,t.id);return {thread:t,messages:db.prepare('SELECT * FROM dialog_messages WHERE thread_id=? ORDER BY id').all(t.id)};},
  reply({user:by,id,body,image,kind}){
   user(by);const t=row(id),text=clean(body,4000),img=imageOf(image);if(!text&&!img)throw bad('Write a message first');const at=now(),mid=Number(db.prepare('INSERT INTO dialog_messages(thread_id,author,body,created_at,image,kind) VALUES(?,?,?,?,?,?)').run(t.id,by,text,at,img,kind==='solution'?'solution':null).lastInsertRowid);
   db.prepare('UPDATE dialog_threads SET updated_at=? WHERE id=?').run(at,t.id);notifyAbout(t,mid,by,text,{solution:kind==='solution'});markRead(by,t.id);audit(t.code,`${by} replied in “${t.title}”`);return {id:mid};
  },
  update({user:by,id,status,assignee,classification,title,location,product}){
   user(by);const t=row(id);let next=t.status,to=t.assignee,note=[],cls=t.classification,name=t.title;
   let loc=t.location,prod=t.product;
   if(location!==undefined||product!==undefined){if(by!==t.author)throw bad('Only the author can edit these fields',403);if(location!==undefined){loc=clean(location,200)||null;if(loc!==t.location)note.push('location edited');}if(product!==undefined){prod=clean(product,200)||null;if(prod!==t.product)note.push('product edited');}}
   if(title!==undefined){if(by!==t.author)throw bad('Only the author can edit the issue title',403);name=clean(title,160);if(!name)throw bad('Give the issue a title');if(name!==t.title)note.push('title edited');}
   if(classification!==undefined){if(!dialogClassifications.includes(classification))throw bad('Unknown classification');cls=classification;if(cls!==t.classification)note.push('classification '+(t.classification||'—')+' → '+cls);}
   if(status!==undefined){if(!dialogStatuses.includes(status))throw bad('Unknown status');next=status;if(status!==t.status)note.push('status '+t.status+' → '+status);}
   if(assignee!==undefined){to=assignee?user(assignee):null;if(to!==t.assignee)note.push('assignee '+(t.assignee||'—')+' → '+(to||'—'));}
   if(!note.length)return t;const at=now();db.prepare('UPDATE dialog_threads SET status=?,assignee=?,classification=?,title=?,location=?,product=?,updated_at=? WHERE id=?').run(next,to,cls,name,loc,prod,at,t.id);
   const mid=Number(db.prepare('INSERT INTO dialog_messages(thread_id,author,body,created_at) VALUES(?,?,?,?)').run(t.id,by,'⚙ '+note.join(' · '),at).lastInsertRowid);
   notifyAbout({...t,assignee:to},mid,by,'',{assigned:to!==t.assignee?to:null,status:next!==t.status});markRead(by,t.id);audit(t.code,`${by}: ${note.join(', ')} in “${t.title}”`);return row(t.id);
  },
  editMessage({user:by,id,body}){user(by);const m=db.prepare('SELECT * FROM dialog_messages WHERE id=?').get(Number(id));if(!m)throw bad('Message not found',404);if(m.author!==by)throw bad('You can change only your own messages',403);if(String(m.body).startsWith('⚙'))throw bad('System notes cannot be changed',403);
   const text=clean(body,4000);if(!text&&!m.image)throw bad('Write a message first');db.prepare('UPDATE dialog_messages SET body=?,edited_at=? WHERE id=?').run(text,now(),m.id);store.touch?.();return {id:m.id};},
  deleteMessage({user:by,id}){user(by);const m=db.prepare('SELECT * FROM dialog_messages WHERE id=?').get(Number(id));if(!m)throw bad('Message not found',404);if(m.author!==by)throw bad('You can change only your own messages',403);if(String(m.body).startsWith('⚙'))throw bad('System notes cannot be changed',403);
   db.prepare('DELETE FROM dialog_notifications WHERE message_id=?').run(m.id);db.prepare('DELETE FROM dialog_messages WHERE id=?').run(m.id);store.touch?.();return {removed:m.id};},
  remove({user:by,id}){user(by);const t=row(id);if(by!==t.author)throw bad('Only the author can delete the issue',403);
   db.exec('BEGIN');try{db.prepare('DELETE FROM dialog_notifications WHERE thread_id=?').run(t.id);db.prepare('DELETE FROM dialog_reads WHERE thread_id=?').run(t.id);db.prepare('DELETE FROM dialog_messages WHERE thread_id=?').run(t.id);db.prepare('DELETE FROM dialog_threads WHERE id=?').run(t.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
   audit(t.code,`${by} deleted ${t.kind} “${t.title}”`);return {removed:t.id};},
  notifications(by,limit=40){user(by);return {unread:db.prepare('SELECT COUNT(*) n FROM dialog_notifications WHERE user=? AND read_at IS NULL').get(by).n,items:db.prepare('SELECT n.*,t.title,t.code,t.kind,(SELECT author FROM dialog_messages m WHERE m.id=n.message_id) from_user FROM dialog_notifications n JOIN dialog_threads t ON t.id=n.thread_id WHERE n.user=? ORDER BY n.id DESC LIMIT ?').all(by,limit)};},
  readAll(by){user(by);db.prepare('UPDATE dialog_notifications SET read_at=? WHERE user=? AND read_at IS NULL').run(now(),by);}
 };
}
