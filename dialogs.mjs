// Dialogs: per-project problems, input data and comments with @mentions and notifications.
// People come from people.mjs: whoever signed in (server) or the local user (single PC). Tables: schema.mjs.
import {createPeople} from './people.mjs';
import {namesToHandles} from './public/mention.js';
export const dialogKinds=['problem','input','comment'];
export const dialogStatuses=['Open','OVV to check','Sent to CEG-TX','Sent to A/E/GC','Closed'];
// Same picklist as the Classification field of Zoho Projects issues (the project-specific values, without Zoho's defaults).
export const dialogClassifications=['Architectural','STRUCTURAL','MEP','ELEVATOR','Embeds & inserts','Precast','Eng: connections','Eng: design','STEEL','MODEL'];
const IMG=/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const imageOf=v=>{if(!v)return null;const t=String(v);if(t.length>1400000||!IMG.test(t))throw bad('The image must be a PNG, JPEG, WebP or GIF under 1 MB');return t;};
const clean=(v,max)=>String(v??'').trim().slice(0,max);
const bad=(m,status=400)=>Object.assign(new Error(m),{status});
// known: a Set of @handles or a function telling whether a handle is a person.
export function mentionsOf(text,known){const has=typeof known==='function'?known:id=>known.has(id);return [...new Set([...String(text).matchAll(/@([a-z]+)\b/gi)].map(m=>m[1].toLowerCase()).filter(id=>has(id)))];}
export function createDialogs(store,people=createPeople(store)){
 const {db}=store;
 const now=()=>new Date().toISOString(),user=async id=>{if(!await people.has(id))throw bad('Unknown user');return id;};
 const audit=(code,message)=>{store.touch?.();return store.log('live',code,'dialog',message);};
 const notify=(to,thread,messageId,reason,at)=>db.run('INSERT INTO dialog_notifications("user",thread_id,message_id,reason,created_at) VALUES(?,?,?,?,?)',to,thread,messageId,reason,at);
 async function notifyAbout(thread,message,by,text,extra={}){
  const known=new Map((await people.list()).flatMap(p=>[[p.id,p.id],[p.handle,p.id]])),sent=new Map();for(const id of mentionsOf(text,known).map(h=>known.get(h)))if(id!==by)sent.set(id,'mention');
  if(extra.assigned&&extra.assigned!==by)sent.set(extra.assigned,'assigned');
  for(const id of [thread.author,thread.assignee])if(id&&id!==by&&!sent.has(id))sent.set(id,extra.status?'status':extra.solution?'solution':'reply');
  const at=now();for(const [to,reason] of sent)await notify(to,thread.id,message,reason,at);
 }
 const row=async id=>{const t=await db.get('SELECT * FROM dialog_threads WHERE id=?',Number(id));if(!t)throw Object.assign(new Error('Dialog not found'),{status:404});return t;};
 const markRead=async(by,threadId)=>{const last=(await db.get('SELECT MAX(id) m FROM dialog_messages WHERE thread_id=?',threadId)).m||0;await db.run('INSERT INTO dialog_reads("user",thread_id,last_message_id) VALUES(?,?,?) ON CONFLICT("user",thread_id) DO UPDATE SET last_message_id=excluded.last_message_id',by,threadId,last);await db.run('UPDATE dialog_notifications SET read_at=? WHERE "user"=? AND thread_id=? AND read_at IS NULL',now(),by,threadId);};
 const ownMessage=async(by,id)=>{await user(by);const m=await db.get('SELECT * FROM dialog_messages WHERE id=?',Number(id));if(!m)throw bad('Message not found',404);if(m.author!==by)throw bad('You can change only your own messages',403);if(String(m.body).startsWith('⚙'))throw bad('System notes cannot be changed',403);return m;};
 return {
  users:()=>people.list(),
  config:()=>({statuses:dialogStatuses,classifications:dialogClassifications}),
  async list({user:by,code,kind,status,q,mine,classification}){
   await user(by);const where=[],args=[];if(code){where.push('t.code=?');args.push(code);}if(dialogKinds.includes(kind)){where.push('t.kind=?');args.push(kind);}if(dialogStatuses.includes(status)){where.push('t.status=?');args.push(status);}if(dialogClassifications.includes(classification)){where.push('t.classification=?');args.push(classification);}
   if(mine==='1'){where.push('(t.assignee=? OR t.author=?)');args.push(by,by);}if(q){where.push("(LOWER(t.title) LIKE LOWER(?) OR EXISTS(SELECT 1 FROM dialog_messages m WHERE m.thread_id=t.id AND LOWER(m.body) LIKE LOWER(?)))");args.push('%'+q+'%','%'+q+'%');}
   return db.all(`SELECT t.*,(SELECT COUNT(*) FROM dialog_messages m WHERE m.thread_id=t.id) messages,(SELECT body FROM dialog_messages m WHERE m.thread_id=t.id ORDER BY id DESC LIMIT 1) preview,(SELECT COUNT(*) FROM dialog_messages m WHERE m.thread_id=t.id AND m.author<>? AND m.id>COALESCE((SELECT last_message_id FROM dialog_reads r WHERE r."user"=? AND r.thread_id=t.id),0)) unread FROM dialog_threads t ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY t.updated_at DESC LIMIT 300`,by,by,...args);
  },
  async create(b){
   const by=await user(b.user),kind=clean(b.kind,20),title=clean(b.title,160),text=clean(namesToHandles(b.body??'',await people.list()),4000),cls=clean(b.classification,40),img=imageOf(b.image);
   if(!dialogKinds.includes(kind))throw bad('Unknown dialog type');if(!title)throw bad('Give the dialog a title');if(!clean(b.code,40))throw bad('Choose a project');if(!dialogClassifications.includes(cls))throw bad('Choose a classification');
   const assignee=b.assignee?await user(b.assignee):null;
   return db.tx(async()=>{
    const at=now(),id=await db.insert('INSERT INTO dialog_threads(code,kind,title,status,assignee,package,revision,author,created_at,updated_at,classification,location,product,source_message) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',clean(b.code,40),kind,title,'Open',assignee,clean(b.package,40)||null,kind==='input'?clean(b.revision,20)||null:null,by,at,at,cls,clean(b.location,200)||null,clean(b.product,200)||null,Number(b.sourceMessage)||null);
    const t=await row(id);let first=null;if(text||img)first=await db.insert('INSERT INTO dialog_messages(thread_id,author,body,created_at,image) VALUES(?,?,?,?,?)',id,by,text,at,img);
    await notifyAbout(t,first,by,title+' '+text,{assigned:assignee});await markRead(by,id);await audit(t.code,`${by}: new ${kind} “${title}”`);return t;
   });
  },
  async thread(id,by){const t=await row(id);await user(by);await markRead(by,t.id);return {thread:t,messages:await db.all('SELECT * FROM dialog_messages WHERE thread_id=? ORDER BY id',t.id)};},
  async reply({user:by,id,body,image,kind}){
   await user(by);const t=await row(id),text=clean(namesToHandles(body??'',await people.list()),4000),img=imageOf(image);if(!text&&!img)throw bad('Write a message first');
   return db.tx(async()=>{const at=now(),mid=await db.insert('INSERT INTO dialog_messages(thread_id,author,body,created_at,image,kind) VALUES(?,?,?,?,?,?)',t.id,by,text,at,img,kind==='solution'?'solution':null);
    await db.run('UPDATE dialog_threads SET updated_at=? WHERE id=?',at,t.id);await notifyAbout(t,mid,by,text,{solution:kind==='solution'});await markRead(by,t.id);await audit(t.code,`${by} replied in “${t.title}”`);return {id:mid};});
  },
  async update({user:by,id,status,assignee,classification,title,location,product}){
   await user(by);const t=await row(id);let next=t.status,to=t.assignee,note=[],cls=t.classification,name=t.title;
   let loc=t.location,prod=t.product;
   if(location!==undefined||product!==undefined){if(by!==t.author)throw bad('Only the author can edit these fields',403);if(location!==undefined){loc=clean(location,200)||null;if(loc!==t.location)note.push('location edited');}if(product!==undefined){prod=clean(product,200)||null;if(prod!==t.product)note.push('product edited');}}
   if(title!==undefined){if(by!==t.author)throw bad('Only the author can edit the issue title',403);name=clean(title,160);if(!name)throw bad('Give the issue a title');if(name!==t.title)note.push('title edited');}
   if(classification!==undefined){if(!dialogClassifications.includes(classification))throw bad('Unknown classification');cls=classification;if(cls!==t.classification)note.push('classification '+(t.classification||'—')+' → '+cls);}
   if(status!==undefined){if(!dialogStatuses.includes(status))throw bad('Unknown status');next=status;if(status!==t.status)note.push('status '+t.status+' → '+status);}
   if(assignee!==undefined){to=assignee?await user(assignee):null;if(to!==t.assignee)note.push('assignee '+(t.assignee||'—')+' → '+(to||'—'));}
   if(!note.length)return t;
   return db.tx(async()=>{const at=now();await db.run('UPDATE dialog_threads SET status=?,assignee=?,classification=?,title=?,location=?,product=?,updated_at=? WHERE id=?',next,to,cls,name,loc,prod,at,t.id);
    const mid=await db.insert('INSERT INTO dialog_messages(thread_id,author,body,created_at) VALUES(?,?,?,?)',t.id,by,'⚙ '+note.join(' · '),at);
    await notifyAbout({...t,assignee:to},mid,by,'',{assigned:to!==t.assignee?to:null,status:next!==t.status});await markRead(by,t.id);await audit(t.code,`${by}: ${note.join(', ')} in “${t.title}”`);return row(t.id);});
  },
  async editMessage({user:by,id,body}){const m=await ownMessage(by,id);
   const text=clean(namesToHandles(body??'',await people.list()),4000);if(!text&&!m.image)throw bad('Write a message first');await db.run('UPDATE dialog_messages SET body=?,edited_at=? WHERE id=?',text,now(),m.id);store.touch?.();return {id:m.id};},
  async deleteMessage({user:by,id}){const m=await ownMessage(by,id);
   await db.tx(async()=>{await db.run('DELETE FROM dialog_notifications WHERE message_id=?',m.id);await db.run('DELETE FROM dialog_messages WHERE id=?',m.id);});store.touch?.();return {removed:m.id};},
  async remove({user:by,id}){await user(by);const t=await row(id);if(by!==t.author)throw bad('Only the author can delete the issue',403);
   await db.tx(async()=>{await db.run('DELETE FROM dialog_notifications WHERE thread_id=?',t.id);await db.run('DELETE FROM dialog_reads WHERE thread_id=?',t.id);await db.run('DELETE FROM dialog_messages WHERE thread_id=?',t.id);await db.run('DELETE FROM dialog_threads WHERE id=?',t.id);await audit(t.code,`${by} deleted ${t.kind} “${t.title}”`);});
   return {removed:t.id};},
  async notifications(by,limit=40){await user(by);return {unread:(await db.get('SELECT COUNT(*) n FROM dialog_notifications WHERE "user"=? AND read_at IS NULL',by)).n,items:await db.all('SELECT n.*,t.title,t.code,t.kind,(SELECT author FROM dialog_messages m WHERE m.id=n.message_id) from_user FROM dialog_notifications n JOIN dialog_threads t ON t.id=n.thread_id WHERE n."user"=? ORDER BY n.id DESC LIMIT ?',by,limit)};},
  async readAll(by){await user(by);await db.run('UPDATE dialog_notifications SET read_at=? WHERE "user"=? AND read_at IS NULL',now(),by);}
 };
}
