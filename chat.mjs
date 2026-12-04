// Chat: channels per project (a project channel has sub-channels as a branch), workspace channels and direct messages.
// People are the same as in Dialogs (people.mjs). Tables: schema.mjs.
import {createPeople} from './people.mjs';
export const workspaceChannel={name:'CEG-UKRAINE',presets:['General','Tekla','Revit','Design','Info']};
export const projectPresets=['Tickets','Erection','Incoming','Plates'];
// “Tickets” is the production channel: its sub-channels are the precast elements being produced.
export const standardElements=["DT's",'Walls','Ramp walls','Columns','Beams','Spandrels','Slabs','Stairs'];
const isProduction=c=>!!(c&&c.parent_id&&c.production);
const clean=(v,max)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const bad=(m,status=400)=>Object.assign(new Error(m),{status});
const marks=n=>Array(n).fill('?').join(',');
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
 const access=(by,c)=>{if(c.kind==='dm'&&!c.dm_key.split('|').includes(by))throw bad('Not your conversation',403);};
 const imageOf=v=>{if(!v)return null;const t=String(v);if(t.length>1400000||!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(t))throw bad('The image must be a PNG, JPEG, WebP or GIF under 1 MB');return t;};
 // Task@name inside a message creates a task for that person; the name is the user id or the first name.
 const taskRe=/\bTask\s*@([\p{L}\d._-]+)/giu;
 const resolveUser=async n=>{const k=String(n).toLowerCase();return (await people.list()).find(u=>u.id===k||u.handle===k||u.name.toLowerCase()===k||u.name.toLowerCase().split(/\s+/).includes(k));};
 const pathOf=async c=>{const p=[];for(let x=c;x;x=x.parent_id?await channel(x.parent_id):null)p.unshift(x);return p;};
 const decorate=async t=>{const c=await channel(t.channel_id),chain=await pathOf(c),root=chain[0];const dm=c.kind==='dm';
  return {...t,authorName:await userName(t.author),assigneeName:await userName(t.assignee),project:dm?'':root.code||'',projectName:dm?'Direct messages':root.name,path:dm?['Direct message']:chain.slice(1).map(x=>x.name),channelName:dm?'Direct message':c.name,hasImage:!!(await db.get('SELECT 1 x FROM chat_messages WHERE id=? AND image IS NOT NULL',t.message_id)),replies:(await db.get("SELECT COUNT(*) n FROM chat_messages WHERE task_id=? AND body NOT LIKE '⚙%'",t.id)).n};};
 const decorateAll=async rows=>{const out=[];for(const r of rows)out.push(await decorate(r));return out;};
 const msgRow=async id=>{const m=await db.get('SELECT * FROM chat_messages WHERE id=?',Number(id));if(!m)throw bad('Message not found',404);return m;};
 const ownMessage=async(by,id)=>{await user(by);const m=await msgRow(id);access(by,await channel(m.channel_id));if(m.author!==by)throw bad('You can change only your own messages',403);if(String(m.body).startsWith('⚙'))throw bad('System notes cannot be changed',403);return m;};
 const taskRow=async id=>{const t=await db.get('SELECT * FROM chat_tasks WHERE id=?',Number(id));if(!t)throw bad('Task not found',404);return t;};
 const systemNote=(t,by,text)=>db.run('INSERT INTO chat_messages(channel_id,author,body,created_at,task_id) VALUES(?,?,?,?,?)',t.channel_id,by,'⚙ '+text,now(),t.id);
 async function addChannels({by,code='',names=[]}){
  await user(by);code=clean(code,40);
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
  await user(by);const parent=await channel(parentId);if(!isProduction(parent)||(await channel(parent.parent_id)).parent_id)throw bad('Sub-channels of this level can only be added to a Tickets channel');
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
  config:()=>({workspace:workspaceChannel,projectPresets}),
  async tree(by){
   await user(by);const rows=await db.all(`SELECT c.id,c.parent_id,c.code,c.name,c.production,${unreadSql} unread FROM chat_channels c WHERE c.kind='channel' ORDER BY c.id`,by,by);
   const openTasks=async g=>{const ids=await family(g.id);return (await db.get(`SELECT COUNT(*) n FROM chat_tasks WHERE status='Open' AND channel_id IN (${marks(ids.length)})`,...ids)).n;};
   const groups=[];
   for(const g of rows.filter(r=>!r.parent_id))groups.push({...g,tasks:await openTasks(g),issues:g.code?(await db.get("SELECT COUNT(*) n FROM dialog_threads WHERE code=? AND status<>'Closed'",g.code)).n:0,children:rows.filter(r=>r.parent_id===g.id).map(c=>({...c,production:isProduction(c),children:rows.filter(x=>x.parent_id===c.id)}))});
   groups.sort((a,b)=>(a.code?1:0)-(b.code?1:0)||b.code.localeCompare(a.code));
   const dms=[];
   for(const u of (await people.list()).filter(u=>u.id!==by)){const key=[by,u.id].sort().join('|'),c=await db.get(`SELECT c.id,${unreadSql} unread,(SELECT body FROM chat_messages m WHERE m.channel_id=c.id ORDER BY id DESC LIMIT 1) preview FROM chat_channels c WHERE c.kind='dm' AND c.dm_key=?`,by,by,key);dms.push({user:u.id,name:u.name,role:u.role,id:c?.id||null,unread:c?.unread||0,preview:c?.preview||''});}
   return {groups,dms};
  },
  async messages(by,id){const c=await channel(id);await user(by);access(by,c);await markRead(by,c.id);
   const parent=c.parent_id?await channel(c.parent_id):null,path=[];for(let x=parent;x;x=x.parent_id?await channel(x.parent_id):null)path.unshift(x.name);const rollup=isProduction(c);
   const rows=rollup?(await db.all('SELECT m.*,ch.id source_id,ch.name source_name FROM chat_messages m JOIN chat_channels ch ON ch.id=m.channel_id WHERE m.channel_id=? OR ch.parent_id=? ORDER BY m.id DESC LIMIT 300',c.id,c.id)).reverse().map(m=>m.source_id===c.id?{...m,source_id:null,source_name:null}:m):(await db.all('SELECT * FROM chat_messages WHERE channel_id=? ORDER BY id DESC LIMIT 300',c.id)).reverse();
   const ids=rows.map(r=>r.id),tasks=ids.length?await decorateAll(await db.all(`SELECT * FROM chat_tasks WHERE message_id IN (${marks(ids.length)}) ORDER BY id`,...ids)):[];
   const refs=ids.length?await db.all(`SELECT id,title,status,classification,source_message FROM dialog_threads WHERE source_message IN (${marks(ids.length)}) ORDER BY id`,...ids):[];
   const talk={};for(const x of refs)talk[x.id]=(await db.all('SELECT id,author,body,image,kind,created_at,edited_at FROM dialog_messages WHERE thread_id=? ORDER BY id',x.id)).slice(1);
   for(const r of rows)r.issues=refs.filter(x=>x.source_message===r.id).map(x=>({id:x.id,title:x.title,status:x.status,classification:x.classification,comments:talk[x.id]||[]}));
   // Read ticks on your own messages: who else has opened the conversation since the message was sent.
   const mine=rows.filter(r=>r.author===by),chans=[...new Set(mine.map(r=>r.channel_id))];
   const reads=chans.length?await db.all(`SELECT "user",channel_id,last_message_id FROM chat_reads WHERE channel_id IN (${marks(chans.length)}) AND "user"<>? ORDER BY "user"`,...chans,by):[];
   for(const r of mine)r.readBy=reads.filter(x=>x.channel_id===r.channel_id&&x.last_message_id>=r.id).map(x=>x.user);
   return {channel:c,parent,path,rollup,messages:rows,tasks};},
  async dm(by,withUser){await user(by);await user(withUser);if(by===withUser)throw bad('Choose another person');const key=[by,withUser].sort().join('|');
   await db.tx(async()=>{if(!await db.get("SELECT 1 x FROM chat_channels WHERE kind='dm' AND dm_key=?",key))await insert(null,'dm',null,key,by,key);});
   return api.messages(by,(await db.get("SELECT id FROM chat_channels WHERE kind='dm' AND dm_key=?",key)).id);},
  async send({user:by,id,body,image}){await user(by);const c=await channel(id),text=String(body??'').trim().slice(0,4000),img=imageOf(image);if(!text&&!img)throw bad('Write a message first');access(by,c);
   const found=[];for(const m of text.matchAll(taskRe))found.push([m[1],await resolveUser(m[1])]);
   return db.tx(async()=>{
    const mid=await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at,image) VALUES(?,?,?,?,?)',c.id,by,text,now(),img);await markRead(by,c.id);
    const tasks=[],unknown=[],seen=new Set(),title=text.replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)';
    for(const [name,u] of found){if(!u){unknown.push(name);continue;}if(seen.has(u.id))continue;seen.add(u.id);const at=now();tasks.push(await db.insert('INSERT INTO chat_tasks(message_id,channel_id,author,assignee,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',mid,c.id,by,u.id,title,at,at));}
    if(tasks.length)await audit(`${by} created ${tasks.length} task(s) in chat “${c.name}”: ${title.slice(0,80)}`);store.touch?.();return {id:mid,tasks,unknown};
   });},
  async taskFromMessage({user:by,id,assignee}){await user(by);const m=await msgRow(id),c=await channel(m.channel_id);access(by,c);if(m.task_id||String(m.body).startsWith('⚙'))throw bad('Choose a normal message');
   const u=await resolveUser(assignee);if(!u)throw bad('Choose who gets the task');if(await db.get('SELECT 1 x FROM chat_tasks WHERE message_id=? AND assignee=?',m.id,u.id))throw bad(u.name+' already has a task from this message');
   const title=String(m.body).replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)',at=now(),tid=await db.insert('INSERT INTO chat_tasks(message_id,channel_id,author,assignee,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',m.id,c.id,by,u.id,title,at,at);
   await audit(`${by} created a task for ${u.id} from a chat message in “${c.name}”`);store.touch?.();return {id:tid};},
  async tasks(by,scope='mine'){await user(by);const col=scope==='created'?'t.author':'t.assignee',where=scope==='all'?'1=1':col+'=?',args=scope==='all'?[]:[by];
   const rows=await decorateAll(await db.all(`SELECT t.* FROM chat_tasks t JOIN chat_channels c ON c.id=t.channel_id WHERE ${where} AND (c.kind<>'dm' OR c.dm_key LIKE ? OR c.dm_key LIKE ? OR c.dm_key LIKE ?) ORDER BY CASE t.status WHEN 'Open' THEN 0 ELSE 1 END,CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END,t.id DESC LIMIT 500`,...args,by+'|%','%|'+by,by));
   return {tasks:rows,counts:{mine:(await db.get("SELECT COUNT(*) n FROM chat_tasks WHERE assignee=? AND status='Open'",by)).n}};},
  async task(by,id){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);access(by,c);return {task:await decorate(t),messages:await db.all('SELECT * FROM chat_messages WHERE task_id=? ORDER BY id',t.id),source:await db.get('SELECT * FROM chat_messages WHERE id=?',t.message_id)};},
  async updateTask({user:by,id,priority,status,due,title}){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);access(by,c);if(by!==t.author&&by!==t.assignee)throw bad('Only the author or the assignee can change a task',403);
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
  async deleteTask({user:by,id}){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);access(by,c);if(by!==t.author)throw bad('Only the author can delete the task',403);
   await db.tx(async()=>{await db.run('DELETE FROM chat_messages WHERE task_id=?',t.id);await db.run('DELETE FROM chat_tasks WHERE id=?',t.id);await audit(`${by} deleted chat task #${t.id}: ${t.title.slice(0,80)}`);});
   return {removed:t.id};},
  async editMessage({user:by,id,body}){const m=await ownMessage(by,id),text=String(body??'').trim().slice(0,4000);if(!text&&!m.image)throw bad('Write a message first');
   await db.tx(async()=>{await db.run('UPDATE chat_messages SET body=?,edited_at=? WHERE id=?',text,now(),m.id);
    if(!m.task_id){const title=text.replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)';await db.run('UPDATE chat_tasks SET title=?,updated_at=? WHERE message_id=?',title,now(),m.id);}});
   store.touch?.();return {id:m.id};},
  async deleteMessage({user:by,id}){const m=await ownMessage(by,id);
   await db.tx(async()=>{for(const t of await db.all('SELECT id FROM chat_tasks WHERE message_id=?',m.id)){await db.run('DELETE FROM chat_messages WHERE task_id=?',t.id);await db.run('DELETE FROM chat_tasks WHERE id=?',t.id);}await db.run('DELETE FROM chat_messages WHERE id=?',m.id);await audit(`${by} deleted a chat message`);});
   return {removed:m.id};},
  async replyTask({user:by,id,body,image}){await user(by);const t=await taskRow(id),c=await channel(t.channel_id);access(by,c);const text=String(body??'').trim().slice(0,4000),img=imageOf(image);if(!text&&!img)throw bad('Write a comment first');
   const mid=await db.insert('INSERT INTO chat_messages(channel_id,author,body,created_at,task_id,image) VALUES(?,?,?,?,?,?)',c.id,by,text,now(),t.id,img);store.touch?.();return {id:mid};},
  create:addChannels,createProduction:addProduction,
  async info(id){const ids=await family(id);return {channels:ids.length,messages:(await db.get(`SELECT COUNT(*) n FROM chat_messages WHERE channel_id IN (${marks(ids.length)})`,...ids)).n};},
  async rename({user:by,id,name}){await user(by);const c=await channel(id);if(c.kind!=='channel')throw bad('Only channels can be renamed');const n=clean(name,c.parent_id?40:80);if(!n)throw bad('Write a name first');
   const clash=await db.get("SELECT id FROM chat_channels WHERE kind='channel' AND id<>? AND COALESCE(parent_id,0)=? AND LOWER(name)=LOWER(?)",c.id,c.parent_id||0,n);if(clash)throw bad(`“${n}” already exists here`);
   await db.run('UPDATE chat_channels SET name=? WHERE id=?',n,c.id);await audit(`${by} renamed chat channel “${c.name}” to “${n}”`);return {id:c.id,name:n};},
  async remove({user:by,id}){await user(by);const c=await channel(id);if(c.kind!=='channel')throw bad('Only channels can be deleted');const ids=await family(c.id),q=marks(ids.length),count=await api.info(c.id);
   await db.tx(async()=>{await db.run(`DELETE FROM chat_tasks WHERE channel_id IN (${q})`,...ids);await db.run(`DELETE FROM chat_messages WHERE channel_id IN (${q})`,...ids);await db.run(`DELETE FROM chat_reads WHERE channel_id IN (${q})`,...ids);await db.run(`DELETE FROM chat_channels WHERE id IN (${q})`,...ids);
    await audit(`${by} deleted chat channel “${c.name}” (${count.channels} channel(s), ${count.messages} message(s))`);});
   return {removed:ids,...count};},
  standardElements:()=>standardElements
 };
 return api;
}
