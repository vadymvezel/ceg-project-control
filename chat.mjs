// Chat: channels per project (a project channel has sub-channels as a branch), workspace channels and direct messages.
// People are the same as in Dialogs (people.mjs). Tables: schema.mjs.
import {addNote,notesOf,removeNote,NOTE_MAX} from './element-notes.mjs';
import {createPeople} from './people.mjs';
import {matchElementCategories} from './public/project-data.js';
// "@Full Name" picked in a message box is kept as "@handle" (mentions, notifications and Task@ read handles).
import {namesToHandles} from './public/mention.js';
export const workspaceChannel={name:'CEG-UKRAINE',presets:['General','Tekla','Revit','Design','Info']};
// Roles a member can have in a project chat; the administrator may also write another one.
// BIM Support: may also add the Plates Excel of the project (server.mjs, /plates-upload), whatever their own access.
export const platesRole='BIM Support';
export const memberRoles=['Project leader','Modeller','Detailer',platesRole,'Project coordinator','Checker'];
const MAX_ROLES=2;
// chat_members.role holds a JSON list of up to two roles (a plain text from before is one role).
const rolesOf=text=>{const t=String(text||'').trim();if(!t)return [];if(t.startsWith('[')){try{const a=JSON.parse(t);if(Array.isArray(a))return a.map(String).filter(Boolean);}catch{}}return [t];};
export const projectPresets=['Incoming','Erection','Plates','Tickets'];
// Order of a project chat's channels: Incoming, Erection, Plates, then Production (Tickets), then any others as created.
export const projectChannelRank=(name,production=false)=>{const n=String(name||'').trim().toLowerCase(),i=['incoming','erection','plates'].indexOf(n);return i>=0?i:production||n==='production'||n==='tickets'?3:4;};
// “Tickets” is the production channel: its sub-channels are the precast elements being produced.
export const standardElements=["DT's",'Walls','Ramp walls','Columns','Beams','Spandrels','Slabs','Stairs'];
const isProduction=c=>!!(c&&c.parent_id&&c.production);
const clean=(v,max)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const bad=(m,status=400)=>Object.assign(new Error(m),{status});
const marks=n=>Array(n).fill('?').join(',');
// Messenger features: the reactions offered, file limits and how long "online" and "typing…" last.
export const reactions=['👍','❤️','😂','✅','👀','🙏','🔥','😮'];
export const fileLimits={count:5,each:10*1024*1024,total:20*1024*1024};
const ONLINE_MS=70000,TYPING_MS=6000;
const fileName=v=>String(v??'').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g,'_').replace(/^[.\s]+/,'').trim().slice(0,120)||'file';
function filesOf(list){
 if(list==null)return [];if(!Array.isArray(list))throw bad('Files must be a list');if(list.length>fileLimits.count)throw bad(`Up to ${fileLimits.count} files in one message`);
 let total=0;return list.map(f=>{const raw=String(f?.data??'').replace(/^data:[^,]*;base64,/,'');if(!raw||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))throw bad('A file could not be read');
  const size=Math.floor(raw.length*3/4)-(raw.endsWith('==')?2:raw.endsWith('=')?1:0);if(size>fileLimits.each)throw bad(`“${fileName(f.name)}” is larger than 10 MB`);total+=size;if(total>fileLimits.total)throw bad('Files in one message must be under 20 MB together');
  return {name:fileName(f.name),type:String(f?.type||'').slice(0,100).replace(/[^\w.+/-]/g,'')||'application/octet-stream',size,data:raw};});
}
const snippet=t=>String(t??'').replace(/^⚙\s*/,'').replace(/\s+/g,' ').trim().slice(0,160);
export async function createChat(store,people=createPeople(store)){
 const {db}=store;
 let seeding=false;
 const now=()=>new Date().toISOString(),user=async id=>{if(!(seeding&&id==='system')&&!await people.has(id))throw bad('Unknown user');return id;};
 const audit=message=>{store.touch?.();return store.log('live',null,'chat',message);};
 const channel=async id=>{const c=await db.get('SELECT * FROM chat_channels WHERE id=?',Number(id));if(!c)throw bad('Channel not found',404);return c;};
 const insert=(parent,kind,code,name,by,dm)=>db.insert('INSERT INTO chat_channels(parent_id,kind,code,name,dm_key,created_by,created_at,production) VALUES(?,?,?,?,?,?,?,?)',parent,kind,code,name,dm||null,by,now(),parent&&kind==='channel'&&String(name).toLowerCase()==='tickets'?1:null);
 const projectOf=async code=>(await store.catalog('live')).find(p=>p[0]===code);
 const family=async id=>{const out=[Number(id)];for(let i=0;i<out.length;i++)for(const r of await db.all('SELECT id FROM chat_channels WHERE parent_id=?',out[i]))out.push(r.id);return out;};
 const groupOf=code=>db.get("SELECT * FROM chat_channels WHERE kind='channel' AND parent_id IS NULL AND COALESCE(code,'')=?",code||'');
 const markRead=async(by,id)=>{const last=(await db.get('SELECT MAX(id) m FROM chat_messages WHERE channel_id=?',id)).m||0;await db.run('INSERT INTO chat_reads("user",channel_id,last_message_id) VALUES(?,?,?) ON CONFLICT("user",channel_id) DO UPDATE SET last_message_id=excluded.last_message_id',by,id,last);};
 const priorities=['Low','Normal','High','Urgent'],statuses=['Open','Done','Rejected'];
 const userName=id=>people.name(id);
 // Members: a chat (a project or the workspace, with all its channels) with members is seen only by them and the
 // administrator. A project chat without members is seen only by the administrator; the workspace chat (CEG-UKRAINE)
 // without members is open to everyone who has the Chat tab.
 const rootOf=async c=>{let x=c;while(x.parent_id)x=await channel(x.parent_id);return x;};
 // Members with names and roles, for the line under a chat's name that everyone in it sees.
 const teamOf=async rootId=>Promise.all((await db.all('SELECT "user",role FROM chat_members WHERE channel_id=? ORDER BY "user"',rootId)).map(async r=>({id:r.user,name:await userName(r.user),roles:rolesOf(r.role)})));
 const membersOf=async rootId=>(await db.all('SELECT "user" FROM chat_members WHERE channel_id=? ORDER BY "user"',rootId)).map(r=>r.user);
 // Root channel ids a person may not open (none for the administrator).
 const closedFor=async by=>{const out=new Set();if(await isManager(by))return out;const per=new Map();
  for(const r of await db.all('SELECT channel_id,"user" FROM chat_members ORDER BY channel_id'))(per.get(r.channel_id)||per.set(r.channel_id,new Set()).get(r.channel_id)).add(r.user);
  for(const r of await db.all("SELECT id,code FROM chat_channels WHERE kind='channel' AND parent_id IS NULL ORDER BY id")){const users=per.get(r.id);if(users?!users.has(by):!!r.code)out.add(r.id);}
  return out;};
 const access=async(by,c)=>{if(c.kind==='dm'){if(!c.dm_key.split('|').includes(by))throw bad('Not your conversation',403);return;}
  if(c.kind==='group'){if(!await db.get('SELECT 1 x FROM chat_members WHERE channel_id=? AND "user"=?',c.id,by))throw bad('Not your conversation',403);return;}
  if((await closedFor(by)).has((await rootOf(c)).id))throw bad('You are not a member of this chat. The administrator adds members.',403);};
 const imageOf=v=>{if(!v)return null;const t=String(v);if(t.length>1400000||!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(t))throw bad('The image must be a PNG, JPEG, WebP or GIF under 1 MB');return t;};
 // Task@name inside a message creates a task for that person; the name is the user id or the first name.
 const taskRe=/\bTask\s*@([\p{L}\d._-]+)/giu;
 const resolveUser=async n=>{const k=String(n).toLowerCase();return (await people.list()).find(u=>u.id===k||u.handle===k||u.name.toLowerCase()===k||u.name.toLowerCase().split(/\s+/).includes(k));};
 // The tasks of one message (inside its transaction): one per person named with Task@, unknown names returned.
 // How the events log names a conversation. The log is read by everyone with the Activity tab, so it never quotes
 // the text of a message, and a direct message or private conversation is not named by its people's words.
 const logWhere=c=>c.kind==='dm'?'a direct message':c.kind==='group'?'a private conversation':'chat “'+c.name+'”';
 const makeTasks=async(by,c,mid,text,found)=>{
  const tasks=[],unknown=[],seen=new Set(),title=text.replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)';
  for(const [name,u] of found){if(!u){unknown.push(name);continue;}if(seen.has(u.id))continue;seen.add(u.id);const at=now();tasks.push(await db.insert('INSERT INTO chat_tasks(message_id,channel_id,author,assignee,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',mid,c.id,by,u.id,title,at,at));}
  if(tasks.length)await audit(`${by} created ${tasks.length} task(s) in ${logWhere(c)}`);return {tasks,unknown};};
 const pathOf=async c=>{const p=[];for(let x=c;x;x=x.parent_id?await channel(x.parent_id):null)p.unshift(x);return p;};
 const decorate=async t=>{const c=await channel(t.channel_id),chain=await pathOf(c),root=chain[0];const dm=c.kind==='dm';
  return {...t,authorName:await userName(t.author),assigneeName:await userName(t.assignee),project:dm?'':root.code||'',projectName:dm?'Direct messages':root.name,path:dm?['Direct message']:chain.slice(1).map(x=>x.name),channelName:dm?'Direct message':c.name,hasImage:!!(await db.get('SELECT 1 x FROM chat_messages WHERE id=? AND image IS NOT NULL',t.message_id)),replies:(await db.get("SELECT COUNT(*) n FROM chat_messages WHERE task_id=? AND body NOT LIKE '⚙%'",t.id)).n};};
 const decorateAll=async rows=>{const out=[];for(const r of rows)out.push(await decorate(r));return out;};
 const msgRow=async id=>{const m=await db.get('SELECT * FROM chat_messages WHERE id=?',Number(id));if(!m)throw bad('Message not found',404);return m;};
 const ownMessage=async(by,id)=>{await user(by);const m=await msgRow(id);await access(by,await channel(m.channel_id));if(m.author!==by)throw bad('You can change only your own messages',403);if(String(m.body).startsWith('⚙'))throw bad('System notes cannot be changed',403);return m;};
 const taskRow=async id=>{const t=await db.get('SELECT * FROM chat_tasks WHERE id=?',Number(id));if(!t)throw bad('Task not found',404);return t;};
 // Who is online and who is typing: kept in memory only (it is gone after a restart, which is fine for this).
 const seen=new Map(),typingNow=new Map();
 const touch=by=>{seen.set(by,Date.now());people.beat?.(by,true)?.catch?.(()=>{});};
 const visibleTo=async(by,id)=>{const c=await channel(id);await access(by,c);return c;};
 // Reply quotes, reactions, files and the forwarded-from name for the messages being shown.
 async function enrich(rows){
  if(!rows.length)return rows;const ids=rows.map(r=>r.id),q=marks(ids.length);
  const reacts=await db.all(`SELECT message_id,emoji,"user",created_at FROM chat_reactions WHERE message_id IN (${q}) ORDER BY created_at,"user"`,...ids);
  const files=await db.all(`SELECT id,message_id,name,type,size FROM chat_files WHERE message_id IN (${q}) ORDER BY id`,...ids);
  const want=[...new Set(rows.map(r=>r.reply_to).filter(Boolean))],have=new Map(rows.map(r=>[r.id,r]));
  const missing=want.filter(id=>!have.has(id)),more=missing.length?await db.all(`SELECT id,author,body,image FROM chat_messages WHERE id IN (${marks(missing.length)}) ORDER BY id`,...missing):[];
  for(const m of more)have.set(m.id,m);
  const quoteFiles=want.length?await db.all(`SELECT message_id,name FROM chat_files WHERE message_id IN (${marks(want.length)}) ORDER BY id`,...want):[];
  for(const r of rows){
   const mine=reacts.filter(x=>x.message_id===r.id),order=[...new Set(mine.map(x=>x.emoji))];
   r.reactions=order.map(e=>({emoji:e,users:mine.filter(x=>x.emoji===e).map(x=>x.user)}));
   r.files=files.filter(f=>f.message_id===r.id).map(({message_id,...f})=>f);
   if(r.reply_to){const o=have.get(r.reply_to);r.reply=o?{id:o.id,author:o.author,authorName:await userName(o.author),text:snippet(o.body),image:!!o.image,file:quoteFiles.find(f=>f.message_id===o.id)?.name||null}:{id:r.reply_to,deleted:true};}
   if(r.forwarded_from)r.forwardedName=await userName(r.forwarded_from);
  }
  return rows;
 }
 const dropMessages=async ids=>{if(!ids.length)return;const q=marks(ids.length);await db.run(`DELETE FROM chat_reactions WHERE message_id IN (${q})`,...ids);await db.run(`DELETE FROM chat_files WHERE message_id IN (${q})`,...ids);};
 const systemNote=(t,by,text)=>db.run('INSERT INTO chat_messages(channel_id,author,body,created_at,task_id) VALUES(?,?,?,?,?)',t.channel_id,by,'⚙ '+text,now(),t.id);
 // Only the administrator (the accounts set in the server settings, CEG_ADMIN_ACCOUNTS; on a single computer its owner)
 // creates and deletes channels. Everyone else writes in them, renames them and pins them.
 const isManager=async by=>(seeding&&by==='system')||(await people.list()).find(u=>u.id===by)?.role==='Admin';
 // Known people for a group conversation, without duplicates and (when given) without the one who starts it.
 const groupPeople=async(by,list)=>{if(!Array.isArray(list))throw bad('Choose the people');const known=new Set((await people.list()).map(u=>u.id)),out=[];
  for(const raw of list){const u=String(raw);if(!known.has(u))throw bad('Unknown person: '+u);if(u!==by&&!out.includes(u))out.push(u);}if(out.length>50)throw bad('Up to 50 people in one conversation');return out;};
 const manager=async by=>{await user(by);if(!await isManager(by))throw bad('Only the administrator can create or delete channels',403);return by;};
 async function addChannels({by,code='',names=[]}){
  await manager(by);code=clean(code,40);
  return db.tx(async()=>{
   let group=await groupOf(code),created=[],groupId;
   if(code){const p=await projectOf(code);if(!p)throw bad('Choose a project from the list');if(!group){groupId=await insert(null,'channel',code,`${p[0]} ${p[1]}`,by);created.push(groupId);}}
   else if(!group){groupId=await insert(null,'channel','',workspaceChannel.name,by);created.push(groupId);}
   groupId=group?group.id:groupId;
   const have=new Set((await db.all('SELECT name FROM chat_channels WHERE parent_id=?',groupId)).map(r=>r.name.toLowerCase()));
   for(const raw of names){const n=clean(raw,40);if(!n)continue;if(have.has(n.toLowerCase()))throw bad(`Channel “${n}” already exists here`);have.add(n.toLowerCase());created.push(await insert(groupId,'channel',code,n,by));}
   if(!created.length)throw bad('Nothing to create: add at least one channel');
   await audit(`${by} created chat ${created.length} channel(s) for ${code||workspaceChannel.name}`);return {groupId,created};
  });
 }
 // Sub-sub-channels live only under a project's “Tickets” (production) channel, one per element type (DT's, Walls, Columns…).
 async function addProduction({by,parentId,names=[]}){
  await manager(by);const parent=await channel(parentId);if(!isProduction(parent)||(await channel(parent.parent_id)).parent_id)throw bad('Sub-channels of this level can only be added to a Tickets channel');
  return db.tx(async()=>{
   const have=new Set((await db.all('SELECT name FROM chat_channels WHERE parent_id=?',parent.id)).map(r=>r.name.toLowerCase())),created=[];
   for(const raw of names){const n=clean(raw,40);if(!n)continue;if(have.has(n.toLowerCase()))throw bad(`Channel “${n}” already exists here`);have.add(n.toLowerCase());created.push(await insert(parent.id,'channel',parent.code,n,by));}
   if(!created.length)throw bad('Nothing to create: choose at least one');await audit(`${by} created ${created.length} production channel(s) for ${parent.code}`);return {groupId:parent.id,created};
  });
 }
 // First run: CEG-UKRAINE with its channels and one project (the newest in the system).
 if(!await store.meta('chat_seeded')){
  seeding=true;try{await addChannels({by:'system',code:'',names:['General','Tekla','Revit','Design']});const p=(await store.catalog('live'))[0];if(p)await addChannels({by:'system',code:p[0],names:['Tickets','Erection','Incoming']});}catch{}finally{seeding=false;}
  await store.setMeta('chat_seeded','1');
 }
 const unreadSql='(SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id=c.id AND m.author<>? AND m.id>COALESCE((SELECT last_message_id FROM chat_reads r WHERE r."user"=? AND r.channel_id=c.id),0))';
 const api={
  config:()=>({workspace:workspaceChannel,projectPresets,reactions,fileLimits}),
  async tree(by){
   await user(by);touch(by);const rows=await db.all(`SELECT c.id,c.parent_id,c.code,c.name,c.production,${unreadSql} unread FROM chat_channels c WHERE c.kind='channel' ORDER BY c.id`,by,by);
   const openTasks=async g=>{const ids=await family(g.id);return (await db.get(`SELECT COUNT(*) n FROM chat_tasks WHERE status='Open' AND channel_id IN (${marks(ids.length)})`,...ids)).n;};
   const groups=[],closed=await closedFor(by);
   for(const g of rows.filter(r=>!r.parent_id&&!closed.has(r.id)))groups.push({...g,members:await membersOf(g.id),team:await teamOf(g.id),tasks:await openTasks(g),issues:g.code?(await db.get("SELECT COUNT(*) n FROM dialog_threads WHERE code=? AND status<>'Closed'",g.code)).n:0,children:rows.filter(r=>r.parent_id===g.id).map(c=>({...c,production:isProduction(c),children:rows.filter(x=>x.parent_id===c.id)})).sort((a,b)=>g.code?projectChannelRank(a.name,a.production)-projectChannelRank(b.name,b.production)||a.id-b.id:a.id-b.id)});
   groups.sort((a,b)=>(a.code?1:0)-(b.code?1:0)||b.code.localeCompare(a.code));
   const dms=[];
   for(const u of (await people.list()).filter(u=>u.id!==by)){const key=[by,u.id].sort().join('|'),c=await db.get(`SELECT c.id,${unreadSql} unread,(SELECT body FROM chat_messages m WHERE m.channel_id=c.id ORDER BY id DESC LIMIT 1) preview,(SELECT MAX(created_at) FROM chat_messages m WHERE m.channel_id=c.id) last FROM chat_channels c WHERE c.kind='dm' AND c.dm_key=?`,by,by,key);dms.push({user:u.id,name:u.name,role:u.role,online:Date.now()-(seen.get(u.id)||0)<ONLINE_MS,id:c?.id||null,unread:c?.unread||0,preview:c?.preview||'',last:c?.last||null});}
   const pins=(await db.all('SELECT chat_key FROM chat_pinned WHERE "user"=? ORDER BY created_at,chat_key',by)).map(r=>r.chat_key);
   // Group conversations the person is in, with who else is in them.
   const chats=[];for(const g of await db.all(`SELECT c.id,c.name,c.created_by,${unreadSql} unread,(SELECT body FROM chat_messages m WHERE m.channel_id=c.id ORDER BY id DESC LIMIT 1) preview,(SELECT MAX(created_at) FROM chat_messages m WHERE m.channel_id=c.id) last FROM chat_channels c WHERE c.kind='group' AND EXISTS(SELECT 1 FROM chat_members cm WHERE cm.channel_id=c.id AND cm."user"=?) ORDER BY c.id`,by,by,by))
    chats.push({...g,preview:g.preview||'',members:await membersOf(g.id)});
   return {groups,dms,chats,pins,canManage:await isManager(by)};
  },
  async messages(by,id){const c=await channel(id);await user(by);await access(by,c);await markRead(by,c.id);
   const parent=c.parent_id?await channel(c.parent_id):null,path=[];for(let x=parent;x;x=x.parent_id?await channel(x.parent_id):null)path.unshift(x.name);const rollup=isProduction(c);
   const rows=rollup?(await db.all('SELECT m.*,ch.id source_id,ch.name source_name FROM chat_messages m JOIN chat_channels ch ON ch.id=m.channel_id WHERE m.channel_id=? OR ch.parent_id=? ORDER BY m.created_at DESC,m.id DESC LIMIT 300',c.id,c.id)).reverse().map(m=>m.source_id===c.id?{...m,source_id:null,source_name:null}:m):(await db.all('SELECT * FROM chat_messages WHERE channel_id=? ORDER BY created_at DESC,id DESC LIMIT 300',c.id)).reverse();
   const ids=rows.map(r=>r.id),tasks=ids.length?await decorateAll(await db.all(`SELECT * FROM chat_tasks WHERE message_id IN (${marks(ids.length)}) ORDER BY id`,...ids)):[];
   const refs=ids.length?await db.all(`SELECT id,title,status,classification,source_message FROM dialog_threads WHERE source_message IN (${marks(ids.length)}) ORDER BY id`,...ids):[];
   const talk={};for(const x of refs)talk[x.id]=(await db.all('SELECT id,author,body,image,kind,created_at,edited_at FROM dialog_messages WHERE thread_id=? ORDER BY id',x.id)).slice(1);
   for(const r of rows)r.issues=refs.filter(x=>x.source_message===r.id).map(x=>({id:x.id,title:x.title,status:x.status,classification:x.classification,comments:talk[x.id]||[]}));
   // Read ticks on your own messages: who else has opened the conversation since the message was sent.
   const mine=rows.filter(r=>r.author===by),chans=[...new Set(mine.map(r=>r.channel_id))];
   const reads=chans.length?await db.all(`SELECT "user",channel_id,last_message_id FROM chat_reads WHERE channel_id IN (${marks(chans.length)}) AND "user"<>? ORDER BY "user"`,...chans,by):[];
   for(const r of mine)r.readBy=reads.filter(x=>x.channel_id===r.channel_id&&x.last_message_id>=r.id).map(x=>x.user);
   await enrich(rows);touch(by);
   const fam=rollup?await family(c.id):[c.id],pinned=await db.all(`SELECT id,channel_id,author,body,image,created_at,pinned_at,pinned_by FROM chat_messages WHERE channel_id IN (${marks(fam.length)}) AND pinned_at IS NOT NULL AND task_id IS NULL ORDER BY pinned_at DESC`,...fam);
   for(const p of pinned){p.authorName=await userName(p.author);p.text=snippet(p.body);delete p.body;p.image=!!p.image;}
   return {channel:c,parent,path,rollup,messages:rows,tasks,pinned};},
  async dm(by,withUser){await user(by);await user(withUser);if(by===withUser)throw bad('Choose another person');const key=[by,withUser].sort().join('|');
   await db.tx(async()=>{if(!await db.get("SELECT 1 x FROM chat_channels WHERE kind='dm' AND dm_key=?",key))await insert(null,'dm',null,key,by,key);});
   return api.messages(by,(await db.get("SELECT id FROM chat_channels WHERE kind='dm' AND dm_key=?",key)).id);},
  async send({user:by,id,body,image,replyTo,files}){await user(by);const c=await channel(id),text=namesToHandles(String(body??'').trim(),await people.list()).slice(0,4000),img=imageOf(image),att=filesOf(files);if(!text&&!img&&!att.length)throw bad('Write a message first');await access(by,c);
   // A reply quotes a message of the same conversation (or, in Tickets, of one of its element channels).
   let reply=null;if(replyTo){const o=await msgRow(replyTo),fam=isProduction(c)?await family(c.id):[c.id],up=c.parent_id?await channel(c.parent_id):null;
    if(!(fam.includes(o.channel_id)||(isProduction(up)&&o.channel_id===up.id))||o.task_id)throw bad('You can reply only to a message of this conversation');reply=o.id;}
   const found=[];for(const m of text.matchAll(taskRe))found.push([m[1],await resolveUser(m[1])]);
   typingNow.get(c.id)?.delete(by);touch(by);
   return db.tx(async()=>{
    const mid=await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at,image,reply_to) VALUES(?,?,?,?,?,?)',c.id,by,text,now(),img,reply);await markRead(by,c.id);
    for(const f of att)await db.insert('INSERT INTO chat_files(message_id,name,type,size,data,created_at) VALUES(?,?,?,?,?,?)',mid,f.name,f.type,f.size,f.data,now());
    const {tasks,unknown}=await makeTasks(by,c,mid,text,found);store.touch?.();return {id:mid,tasks,unknown};
   });},
  async taskFromMessage({user:by,id,assignee}){await user(by);const m=await msgRow(id),c=await channel(m.channel_id);await access(by,c);if(m.task_id||String(m.body).startsWith('⚙'))throw bad('Choose a normal message');
   const u=await resolveUser(assignee);if(!u)throw bad('Choose who gets the task');if(await db.get('SELECT 1 x FROM chat_tasks WHERE message_id=? AND assignee=?',m.id,u.id))throw bad(u.name+' already has a task from this message');
   const title=String(m.body).replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)',at=now(),tid=await db.insert('INSERT INTO chat_tasks(message_id,channel_id,author,assignee,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',m.id,c.id,by,u.id,title,at,at);
   await audit(`${by} created a task for ${u.id} from a chat message in ${logWhere(c)}`);store.touch?.();return {id:tid};},
  async tasks(by,scope='mine'){await user(by);const col=scope==='created'?'t.author':'t.assignee',where=scope==='all'?'1=1':col+'=?',args=scope==='all'?[]:[by];
   const closed=await closedFor(by),all=await db.all(`SELECT t.* FROM chat_tasks t JOIN chat_channels c ON c.id=t.channel_id WHERE ${where} AND (c.kind<>'dm' OR c.dm_key LIKE ? OR c.dm_key LIKE ? OR c.dm_key LIKE ?) AND (c.kind<>'group' OR EXISTS(SELECT 1 FROM chat_members cm WHERE cm.channel_id=c.id AND cm."user"=?)) ORDER BY CASE t.status WHEN 'Open' THEN 0 ELSE 1 END,CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END,t.id DESC LIMIT 500`,...args,by+'|%','%|'+by,by,by);
   const open=[];for(const t of all)if(!closed.size||!closed.has((await rootOf(await channel(t.channel_id))).id))open.push(t);
   const rows=await decorateAll(open);
   return {tasks:rows,counts:{mine:(await db.get("SELECT COUNT(*) n FROM chat_tasks WHERE assignee=? AND status='Open'",by)).n}};},
  async task(by,id){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);await access(by,c);return {task:await decorate(t),messages:await db.all('SELECT * FROM chat_messages WHERE task_id=? ORDER BY id',t.id),source:await db.get('SELECT * FROM chat_messages WHERE id=?',t.message_id)};},
  async updateTask({user:by,id,priority,status,due,title}){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);await access(by,c);if(by!==t.author&&by!==t.assignee)throw bad('Only the author or the assignee can change a task',403);
   const name=await userName(by);
   await db.tx(async()=>{
    const sets=[],args=[];
    if(title!==undefined){if(by!==t.author)throw bad('Only the author can edit the task',403);const n=clean(title,300);if(!n)throw bad('Write the task first');if(n!==t.title){sets.push('title=?');args.push(n);}}
    if(priority!==undefined){if(!priorities.includes(priority))throw bad('Unknown priority');if(priority!==t.priority){sets.push('priority=?');args.push(priority);await systemNote(t,by,`${name} set priority to ${priority}`);}}
    if(status!==undefined){if(!statuses.includes(status))throw bad('Unknown status');if(status!==t.status){sets.push('status=?');args.push(status);await systemNote(t,by,status==='Open'?`${name} reopened this task`:`${name} marked this task ${status==='Done'?'done':'rejected'}`);await audit(`${by} set chat task #${t.id} to ${status}`);}}
    if(due!==undefined){const d=due===null||due===''?null:String(due);if(d&&!/^\d{4}-\d{2}-\d{2}$/.test(d))throw bad('Use a date like 2026-12-05');if(d!==t.due){sets.push('due=?');args.push(d);}}
    if(sets.length){await db.run(`UPDATE chat_tasks SET ${sets.join(',')},updated_at=? WHERE id=?`,...args,now(),t.id);store.touch?.();}
   });
   return {task:await decorate(await taskRow(t.id))};},
  async deleteTask({user:by,id}){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);await access(by,c);if(by!==t.author)throw bad('Only the author can delete the task',403);
   await db.tx(async()=>{await dropMessages((await db.all('SELECT id FROM chat_messages WHERE task_id=? ORDER BY id',t.id)).map(r=>r.id));await db.run('DELETE FROM chat_messages WHERE task_id=?',t.id);await db.run('DELETE FROM chat_tasks WHERE id=?',t.id);await audit(`${by} deleted chat task #${t.id}: ${t.title.slice(0,80)}`);});
   return {removed:t.id};},
  async editMessage({user:by,id,body}){const m=await ownMessage(by,id),text=namesToHandles(String(body??'').trim(),await people.list()).slice(0,4000);if(!text&&!m.image&&!await db.get('SELECT 1 x FROM chat_files WHERE message_id=?',m.id))throw bad('Write a message first');
   await db.tx(async()=>{await db.run('UPDATE chat_messages SET body=?,edited_at=? WHERE id=?',text,now(),m.id);
    if(!m.task_id){const title=text.replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)';await db.run('UPDATE chat_tasks SET title=?,updated_at=? WHERE message_id=?',title,now(),m.id);}});
   store.touch?.();return {id:m.id};},
  async deleteMessage({user:by,id}){const m=await ownMessage(by,id);
   await db.tx(async()=>{for(const t of await db.all('SELECT id FROM chat_tasks WHERE message_id=?',m.id)){await dropMessages((await db.all('SELECT id FROM chat_messages WHERE task_id=? ORDER BY id',t.id)).map(r=>r.id));await db.run('DELETE FROM chat_messages WHERE task_id=?',t.id);await db.run('DELETE FROM chat_tasks WHERE id=?',t.id);}await dropMessages([m.id]);await db.run('DELETE FROM chat_messages WHERE id=?',m.id);await audit(`${by} deleted a chat message`);});
   return {removed:m.id};},
  async replyTask({user:by,id,body,image}){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);await access(by,c);const text=namesToHandles(String(body??'').trim(),await people.list()).slice(0,4000),img=imageOf(image);if(!text&&!img)throw bad('Write a comment first');
   const mid=await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at,task_id,image) VALUES(?,?,?,?,?,?)',c.id,by,text,now(),t.id,img);store.touch?.();return {id:mid};},
  // A reaction is on or off per person and emoji: a second click takes it back.
  async react({user:by,id,emoji}){await user(by);const m=await msgRow(id);await visibleTo(by,m.channel_id);if(!reactions.includes(emoji))throw bad('Choose one of the offered reactions');if(String(m.body).startsWith('⚙'))throw bad('System notes take no reactions');
   const on=await db.get('SELECT 1 x FROM chat_reactions WHERE message_id=? AND "user"=? AND emoji=?',m.id,by,emoji);
   if(on)await db.run('DELETE FROM chat_reactions WHERE message_id=? AND "user"=? AND emoji=?',m.id,by,emoji);
   else await db.run('INSERT INTO chat_reactions(message_id,"user",emoji,created_at) VALUES(?,?,?,?) ON CONFLICT(message_id,"user",emoji) DO NOTHING',m.id,by,emoji,now());
   store.touch?.();return {id:m.id,emoji,on:!on};},
  // Pinned messages show at the top of the conversation for everyone in it; anyone in it can pin or unpin.
  async pin({user:by,id,pinned=true}){await user(by);const m=await msgRow(id),c=await visibleTo(by,m.channel_id);if(m.task_id||String(m.body).startsWith('⚙'))throw bad('Choose a normal message');
   await db.run('UPDATE chat_messages SET pinned_at=?,pinned_by=? WHERE id=?',pinned?now():null,pinned?by:null,m.id);
   await audit(`${by} ${pinned?'pinned':'unpinned'} message #${m.id} in ${logWhere(c)}`);return {id:m.id,pinned:!!pinned};},
  // Forward: a copy (text, image, files) goes to another channel or person, marked with who wrote it first.
  async forward({user:by,id,to,with:withUser,comment}){await user(by);const m=await msgRow(id);await visibleTo(by,m.channel_id);if(m.task_id||String(m.body).startsWith('⚙'))throw bad('Choose a normal message');
   let target;if(withUser){await user(withUser);if(withUser===by)throw bad('Choose another person');const key=[by,withUser].sort().join('|');
    await db.tx(async()=>{if(!await db.get("SELECT 1 x FROM chat_channels WHERE kind='dm' AND dm_key=?",key))await insert(null,'dm',null,key,by,key);});target=await db.get("SELECT * FROM chat_channels WHERE kind='dm' AND dm_key=?",key);}
   else target=await visibleTo(by,to);
   const note=String(comment??'').trim().slice(0,4000);
   const mid=await db.tx(async()=>{
    if(note)await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at) VALUES(?,?,?,?)',target.id,by,note,now());
    const nid=await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at,image,forwarded_from) VALUES(?,?,?,?,?,?)',target.id,by,m.body,now(),m.image,m.forwarded_from||m.author);
    for(const f of await db.all('SELECT name,type,size,data FROM chat_files WHERE message_id=? ORDER BY id',m.id))await db.insert('INSERT INTO chat_files(message_id,name,type,size,data,created_at) VALUES(?,?,?,?,?,?)',nid,f.name,f.type,f.size,f.data,now());
    await markRead(by,target.id);await audit(`${by} forwarded a chat message to “${target.kind==='dm'?'direct message':target.name}”`);return nid;});
   return {id:mid,channel:target.id,dm:target.kind==='dm'};},
  // A file attached to a message, for downloading; only for people who can see the conversation.
  async file(by,id){await user(by);const f=await db.get('SELECT * FROM chat_files WHERE id=?',Number(id));if(!f)throw bad('File not found',404);const m=await msgRow(f.message_id);await visibleTo(by,m.channel_id);return {name:f.name,type:f.type,size:f.size,data:Buffer.from(f.data,'base64')};},
  // Search the text and file names of messages in every channel and in your own direct messages.
  async search(by,query){await user(by);const q=String(query??'').trim().slice(0,100);if(q.length<2)return {query:q,results:[]};
   const like='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%';
   const rows=await db.all(`SELECT m.id,m.channel_id,m.author,m.body,m.created_at,m.image,c.kind,c.name,c.dm_key FROM chat_messages m JOIN chat_channels c ON c.id=m.channel_id
    WHERE m.task_id IS NULL AND m.body NOT LIKE '⚙%' AND (c.kind<>'dm' OR c.dm_key LIKE ? OR c.dm_key LIKE ?) AND (c.kind<>'group' OR EXISTS(SELECT 1 FROM chat_members cm WHERE cm.channel_id=c.id AND cm."user"=?))
    AND (LOWER(m.body) LIKE LOWER(?) ESCAPE '!' OR EXISTS(SELECT 1 FROM chat_files f WHERE f.message_id=m.id AND LOWER(f.name) LIKE LOWER(?) ESCAPE '!'))
    ORDER BY m.id DESC LIMIT 60`,by+'|%','%|'+by,by,like,like);
   const out=[],closed=await closedFor(by);for(const r of rows){const c=await channel(r.channel_id),dm=r.kind==='dm',other=dm?r.dm_key.split('|').find(x=>x!==by):null;
    if(!dm&&r.kind!=='group'&&closed.has((await rootOf(c)).id))continue;
    out.push({id:r.id,channel:r.channel_id,dm,with:other,author:r.author,authorName:await userName(r.author),created_at:r.created_at,text:String(r.body).slice(0,400),image:!!r.image,
     files:(await db.all('SELECT name FROM chat_files WHERE message_id=? ORDER BY id',r.id)).map(f=>f.name),where:dm?await userName(other):(await pathOf(c)).map(x=>x.name).join(' › ')});}
   return {query:q,results:out};},
  // "…is typing" and "online": the browser reports typing while a person writes, and asks for both every few seconds.
  // Pin or unpin a whole conversation in your own Pins list (channel:<id> or dm:<user>); nobody else sees it.
  async pinChat({user:by,key,pinned=true}){await user(by);const k=String(key||''),m=/^(channel):(\d+)$|^(dm):(.+)$/.exec(k);if(!m)throw bad('Choose a channel or a person');
   let label;if(m[1]){const c=await visibleTo(by,Number(m[2]));if(c.kind!=='channel'&&c.kind!=='group')throw bad('Choose a channel or a person');label=(c.kind==='group'?'conversation “':'channel “')+c.name+'”';}else{if(m[4]===by||!(await people.list()).some(u=>u.id===m[4]))throw bad('Choose a channel or a person');label='direct messages with '+m[4];}
   if(pinned)await db.run('INSERT INTO chat_pinned("user",chat_key,created_at) VALUES(?,?,?) ON CONFLICT("user",chat_key) DO NOTHING',by,k,now());else await db.run('DELETE FROM chat_pinned WHERE "user"=? AND chat_key=?',by,k);
   await audit(`${by} ${pinned?'pinned':'unpinned'} ${label} in their Chat list`);return {key:k,pinned:!!pinned};},
  async typing({user:by,id}){await user(by);const c=await visibleTo(by,id);touch(by);if(!typingNow.has(c.id))typingNow.set(c.id,new Map());typingNow.get(c.id).set(by,Date.now());return {ok:true};},
  async live(by,ids){await user(by);touch(by);const t=Date.now(),typing={};
   for(const raw of String(ids||'').split(',').slice(0,6)){const id=Number(raw);if(!id)continue;try{await visibleTo(by,id);}catch{continue;}
    const who=[...(typingNow.get(id)||new Map()).entries()].filter(([u,at])=>u!==by&&t-at<TYPING_MS).map(([u])=>u);if(who.length)typing[id]=await Promise.all(who.map(async u=>({id:u,name:await userName(u)})));}
   // presence: each person's status, own text and when they were last seen (Invisible = offline); online = the green ones.
   const presence=people.presence?await people.presence():{};
   const online=[...new Set([...seen.entries()].filter(([u,at])=>t-at<ONLINE_MS).map(([u])=>u).filter(u=>!presence[u]||presence[u].state!=='offline'||!people.presence).concat(Object.keys(presence).filter(u=>presence[u].state!=='offline')))].filter(u=>u!==by).sort();
   return {online,typing,presence};},
  create:addChannels,createProduction:addProduction,
  // Old messages moved from another chat (Zoho Cliq): the administrator only. Each row keeps its author and date and
  // its source id, so the same message is never added twice; no Task@ is read, no notification goes out, and people who
  // had read the channel to the end stay read (the old messages are not "new" to them).
  async importMessages({user:by,id,rows}){await manager(by);const c=await channel(id);if(c.kind!=='channel')throw bad('Choose a channel');if(!Array.isArray(rows))throw bad('Nothing to import');
   const known=new Set((await people.list()).map(u=>u.id));for(const r of rows)if(!known.has(String(r.author)))throw bad('Unknown author: '+r.author);
   return db.tx(async()=>{const before=(await db.get('SELECT MAX(id) m FROM chat_messages WHERE channel_id=?',c.id)).m||0;let added=0,skipped=0;
    for(const r of rows){const src=String(r.source||'').slice(0,120);if(!src)throw bad('Each message needs its source');if(await db.get('SELECT 1 x FROM chat_messages WHERE source=?',src)){skipped++;continue;}
     const at=new Date(r.created_at);if(Number.isNaN(at.getTime()))throw bad('A message has no valid date');
     const mid=await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at,image,source) VALUES(?,?,?,?,?,?)',c.id,String(r.author),String(r.body??'').slice(0,4000),at.toISOString(),r.image?imageOf(r.image):null,src);
     for(const f of filesOf(r.files||[]))await db.insert('INSERT INTO chat_files(message_id,name,type,size,data,created_at) VALUES(?,?,?,?,?,?)',mid,f.name,f.type,f.size,f.data,at.toISOString());added++;}
    const after=(await db.get('SELECT MAX(id) m FROM chat_messages WHERE channel_id=?',c.id)).m||0;
    if(added)await db.run('UPDATE chat_reads SET last_message_id=? WHERE channel_id=? AND last_message_id>=?',after,c.id,before);
    if(added)await audit(`${by} imported ${added} old message(s) into chat “${c.name}” (${skipped} already there)`);store.touch?.();return {id:c.id,added,skipped};});},
  // A conversation of a few people that anybody starts: only its members see it, and any member adds or removes people,
  // renames it or leaves it. One other person is a direct message instead (dm). No name: the first names of the people.
  async createGroup({user:by,name,members}){await user(by);const others=await groupPeople(by,members);
   if(!others.length)throw bad('Choose at least one person');
   const all=[by,...others],n=clean(name,80)||(await Promise.all(all.map(async u=>String(await userName(u)).split(/\s+/)[0]))).join(', ').slice(0,80);
   const id=await db.tx(async()=>{const id=await insert(null,'group',null,n,by);const at=now();
    for(const u of all)await db.run('INSERT INTO chat_members(channel_id,"user",added_by,added_at,role) VALUES(?,?,?,?,?) ON CONFLICT(channel_id,"user") DO NOTHING',id,u,by,at,null);
    await audit(`${by} started group conversation “${n}” with ${others.join(', ')}`);return id;});
   return {id,name:n,members:[...all].sort()};},
  // members: the whole new list. Leaving out yourself is leaving the conversation.
  async setGroupMembers({user:by,id,members}){await user(by);const c=await channel(id);if(c.kind!=='group')throw bad('Choose a group conversation');await access(by,c);
   const want=new Set(await groupPeople(null,members));const before=await membersOf(c.id);
   if(!want.size)throw bad('A conversation needs at least one person');const added=[...want].filter(u=>!before.includes(u)),removed=before.filter(u=>!want.has(u));
   await db.tx(async()=>{const at=now();for(const u of removed)await db.run('DELETE FROM chat_members WHERE channel_id=? AND "user"=?',c.id,u);
    for(const u of added)await db.run('INSERT INTO chat_members(channel_id,"user",added_by,added_at,role) VALUES(?,?,?,?,?) ON CONFLICT(channel_id,"user") DO NOTHING',c.id,u,by,at,null);
    if(added.length||removed.length)await audit(`${by} changed the people of group conversation “${c.name}”${added.length?' (added '+added.join(', ')+')':''}${removed.length?' (removed '+removed.join(', ')+')':''}`);});
   return {id:c.id,members:[...want].sort(),added,removed};},
  async leaveGroup({user:by,id}){await user(by);const c=await channel(id);if(c.kind!=='group')throw bad('Choose a group conversation');await access(by,c);
   await db.run('DELETE FROM chat_members WHERE channel_id=? AND "user"=?',c.id,by);await db.run('DELETE FROM chat_pinned WHERE "user"=? AND chat_key=?',by,'channel:'+c.id);
   await audit(`${by} left group conversation “${c.name}”`);return {id:c.id,left:true};},
  async canOpen(by,id){try{await access(by,await channel(id));return true;}catch{return false;}},
  // Members of a project chat (or the workspace chat): only the administrator sets them. An empty list leaves a project
  // chat to the administrator alone and opens the workspace chat to everyone.
  // The people of a project's chat (members of its top channel), for the lists of people in that project's windows.
  // [] when the project has no chat or its chat has no members yet.
  // Projects whose chat the person is a member of (Timesheet offers only these).
  async projectsOf(person){return (await db.all(`SELECT DISTINCT c.code FROM chat_channels c JOIN chat_members m ON m.channel_id=c.id WHERE c.parent_id IS NULL AND c.kind='channel' AND c.code IS NOT NULL AND m."user"=? ORDER BY c.code`,String(person||''))).map(r=>r.code).filter(Boolean);},
  async projectMembers(code){const root=await db.get("SELECT id FROM chat_channels WHERE code=? AND parent_id IS NULL AND kind='channel' ORDER BY id",String(code||''));return root?membersOf(root.id):[];},
  // The roles of one person in a project (set by the administrator in Chat → Members).
  async projectRoles(code,person){const r=await db.get("SELECT m.role FROM chat_members m JOIN chat_channels c ON c.id=m.channel_id WHERE c.code=? AND c.parent_id IS NULL AND c.kind='channel' AND m.\"user\"=? ORDER BY c.id",String(code||''),String(person||''));return rolesOf(r?.role);},
  async members(by,id){await user(by);const c=await channel(id);if(c.kind!=='channel')throw bad('Choose a chat');const root=await rootOf(c);await access(by,root);
   const rows=await db.all('SELECT "user",role FROM chat_members WHERE channel_id=? ORDER BY "user"',root.id);
   return {id:root.id,name:root.name,code:root.code||'',roles:memberRoles,maxRoles:MAX_ROLES,members:await Promise.all(rows.map(async r=>{const list=rolesOf(r.role);return {id:r.user,name:await userName(r.user),roles:list,role:list.join(' · ')};})),canManage:await isManager(by)};},
  // members: person ids, or [{id, roles:[…]}] (or {id, role}) — up to two roles each, from memberRoles or the
  // administrator's own words (up to 40 characters each).
  async setMembers({user:by,id,members}){await manager(by);const c=await channel(id);if(c.kind!=='channel'||c.parent_id)throw bad('Members are set on a project chat or the workspace chat');
   if(!Array.isArray(members))throw bad('Members must be a list');const known=new Set((await people.list()).map(u=>u.id)),roles=new Map();
   for(const m of members){const o=typeof m==='object'&&m?m:{id:m},u=String(o.id),raw=Array.isArray(o.roles)?o.roles:[o.role];
    const list=[...new Set(raw.map(r=>clean(r,40)).filter(Boolean))];if(list.length>MAX_ROLES)throw bad(`Up to ${MAX_ROLES} roles for one person`);
    if(!roles.has(u)||list.length)roles.set(u,list);}
   const next=[...roles.keys()].sort(),unknown=next.filter(u=>!known.has(u));if(unknown.length)throw bad('Unknown person: '+unknown.join(', '));
   const stored=u=>roles.get(u).length?JSON.stringify(roles.get(u)):null;
   return db.tx(async()=>{const old=new Map((await db.all('SELECT "user",role FROM chat_members WHERE channel_id=? ORDER BY "user"',c.id)).map(r=>[r.user,rolesOf(r.role).join('\n')])),before=[...old.keys()];
    const added=next.filter(u=>!old.has(u)),removed=before.filter(u=>!roles.has(u)),changed=next.filter(u=>old.has(u)&&old.get(u)!==roles.get(u).join('\n')),at=now();
    for(const u of removed)await db.run('DELETE FROM chat_members WHERE channel_id=? AND "user"=?',c.id,u);
    for(const u of added)await db.run('INSERT INTO chat_members(channel_id,"user",added_by,added_at,role) VALUES(?,?,?,?,?) ON CONFLICT(channel_id,"user") DO NOTHING',c.id,u,by,at,stored(u));
    for(const u of changed)await db.run('UPDATE chat_members SET role=? WHERE channel_id=? AND "user"=?',stored(u),c.id,u);
    const who=u=>u+(roles.get(u).length?' ('+roles.get(u).join(', ')+')':'');
    if(added.length||removed.length||changed.length)await audit(`${by} set the members of chat “${c.name}”: ${next.length?next.map(who).join(', '):c.code?'administrator only':'everyone'}${added.length?' (added '+added.join(', ')+')':''}${removed.length?' (removed '+removed.join(', ')+')':''}${changed.length?' (role changed: '+changed.map(who).join(', ')+')':''}`);
    return {id:c.id,members:next,roles:Object.fromEntries(roles),added,removed,changed};});},
  async info(id){const ids=await family(id);return {channels:ids.length,messages:(await db.get(`SELECT COUNT(*) n FROM chat_messages WHERE channel_id IN (${marks(ids.length)})`,...ids)).n};},
  async rename({user:by,id,name}){await user(by);const c=await channel(id);await access(by,c);if(c.kind==='group'){const n=clean(name,80);if(!n)throw bad('Write a name first');await db.run('UPDATE chat_channels SET name=? WHERE id=?',n,c.id);await audit(`${by} renamed group conversation “${c.name}” to “${n}”`);return {id:c.id,name:n};}
   if(c.kind!=='channel')throw bad('Only channels can be renamed');const n=clean(name,c.parent_id?40:80);if(!n)throw bad('Write a name first');
   const clash=await db.get("SELECT id FROM chat_channels WHERE kind='channel' AND id<>? AND COALESCE(parent_id,0)=? AND LOWER(name)=LOWER(?)",c.id,c.parent_id||0,n);if(clash)throw bad(`“${n}” already exists here`);
   await db.run('UPDATE chat_channels SET name=? WHERE id=?',n,c.id);await audit(`${by} renamed chat channel “${c.name}” to “${n}”`);return {id:c.id,name:n};},
  async remove({user:by,id}){await manager(by);const c=await channel(id);if(c.kind!=='channel')throw bad('Only channels can be deleted');const ids=await family(c.id),q=marks(ids.length),count=await api.info(c.id);
   await db.tx(async()=>{await dropMessages((await db.all(`SELECT id FROM chat_messages WHERE channel_id IN (${q}) ORDER BY id`,...ids)).map(r=>r.id));await db.run(`DELETE FROM chat_tasks WHERE channel_id IN (${q})`,...ids);await db.run(`DELETE FROM chat_messages WHERE channel_id IN (${q})`,...ids);await db.run(`DELETE FROM chat_reads WHERE channel_id IN (${q})`,...ids);await db.run(`DELETE FROM chat_pinned WHERE chat_key IN (${q})`,...ids.map(x=>'channel:'+x));await db.run(`DELETE FROM chat_channels WHERE id IN (${q})`,...ids);
    await audit(`${by} deleted chat channel “${c.name}” (${count.channels} channel(s), ${count.messages} message(s))`);});
   return {removed:ids,...count};},
  standardElements:()=>standardElements,
  // Element specification: every chat comment (oldest first, the whole text) and the note of every mark of a project.
  async elementNotes(by,code){await user(by);const c=clean(code,20);
   const notes=await notesOf(db,c,{reader:by,name:userName}),comments={};
   const rows=await db.all("SELECT m.id,m.channel_id,m.element,m.author,m.body,m.created_at FROM chat_messages m JOIN chat_channels ch ON ch.id=m.channel_id WHERE ch.kind='channel' AND ch.code=? AND m.element IS NOT NULL ORDER BY m.id",c);
   const group=await groupOf(c),hidden=group&&(await closedFor(by)).has(group.id);
   // A comment on a group of marks (Type → Mark in the list) is one message kept on every mark of it ("A|B|C").
   for(const r of hidden?[]:rows){const item={id:r.id,channelId:r.channel_id,text:String(r.body??'').replace(/^\[[^\]]*\]\s*/,''),by:r.author,byName:await userName(r.author),at:r.created_at};
    for(const m of String(r.element).split('|'))if(m)(comments[m]??=[]).push(item);}
   return {notes,comments};},
  // A comment on a mark goes to the chat: the element channel of its category under Production, else Production, else the project.
  // A markup from the PDF viewer comes with a picture of the marked area (image) and the drawing it was made on (pdf).
  // elements (instead of element): the marks of a group, one comment for all of them; label names the group ("Type PG-02").
  // Task@name in the comment makes a task, as in Chat.
  async elementComment({user:by,code,element,elements,label,category,body,image,pdf}){await user(by);const c=clean(code,20),img=imageOf(image),file=clean(pdf,300);
   const many=Array.isArray(elements)?[...new Set(elements.map(e=>clean(e,60).replace(/\|/g,'')).filter(Boolean))].slice(0,500):null;
   const mark=many?many.join('|'):clean(element,60),title=many&&many.length>1?`${clean(label,80)||'Group'}: ${many.slice(0,8).join(', ')}${many.length>8?` +${many.length-8} more`:''}`:mark;
   const text=(namesToHandles(String(body??'').trim(),await people.list()).slice(0,3500)+(file?`\nPDF: ${file}`:'')).trim();
   if(!mark)throw bad('Choose an element');if(!text&&!img)throw bad('Write a comment first');const group=await groupOf(c);if(!group||!c)throw bad('This project has no chat yet',404);await access(by,group);
   const prod=(await db.all("SELECT * FROM chat_channels WHERE kind='channel' AND parent_id=? AND production=1 ORDER BY id",group.id))[0];
   const subs=prod?await db.all("SELECT * FROM chat_channels WHERE kind='channel' AND parent_id=? ORDER BY id",prod.id):[];
   // Plates go to the project's Plates channel (beside Production), when it has one.
   const platesCh=/^plates?$/i.test(String(category??'').trim())?(await db.all("SELECT * FROM chat_channels WHERE kind='channel' AND parent_id=? ORDER BY id",group.id)).find(s=>/^plates?$/i.test(String(s.name).trim())):null;
   const hit=matchElementCategories(subs.map(s=>({id:s.id,name:s.name})),category)[0],target=platesCh||subs.find(s=>s.id===hit)||prod||group;
   const found=[];for(const m of text.matchAll(taskRe))found.push([m[1],await resolveUser(m[1])]);
   touch(by);const r=await db.tx(async()=>{const body=`[${title}] ${text||'(markup)'}`,id=await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at,element,image) VALUES(?,?,?,?,?,?)',target.id,by,body,now(),mark,img);await markRead(by,target.id);
    return {id,...await makeTasks(by,target,id,body,found)};});
   await audit(`${by} commented on ${c} ${title} in chat “${target.name}”`);store.touch?.();return {id:r.id,channelId:target.id,channel:target.name,tasks:r.tasks,unknown:r.unknown};},
  // A note stays on the mark (not in the chat), as a message of its own: the ones before it are kept (element-notes.mjs).
  async elementNote({user:by,code,element,note}){await user(by);const c=clean(code,20),mark=clean(element,60),text=String(note??'').trim().slice(0,NOTE_MAX);if(!c||!mark)throw bad('Choose an element');if(!text)throw bad('Write a note first');
   return db.tx(async()=>{const id=await addNote(db,{code:c,element:mark,body:text,by,at:now()});await audit(`${by} added a note on ${c} ${mark}: ${snippet(text).slice(0,80)}`);return {id,element:mark,note:text};});},
  async deleteElementNote({user:by,code,id}){await user(by);const c=clean(code,20);
   return db.tx(async()=>{const r=await removeNote(db,{code:c,id,by,at:now()});await audit(`${by} deleted their note on ${c} ${r.element} (was: ${snippet(r.body).slice(0,80)})`);return {removed:r.id};});}
 };
 return api;
}
