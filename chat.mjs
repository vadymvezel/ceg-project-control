// Chat: channels per project (a project channel has sub-channels as a branch), workspace channels and direct messages.
// Stored locally in SQLite. People are the same as in Dialogs (people.mjs).
import {createPeople} from './people.mjs';
export const workspaceChannel={name:'CEG-UKRAINE',presets:['General','Tekla','Revit','Design','Info']};
export const projectPresets=['Tickets','Erection','Incoming','Plates'];
// “Tickets” is the production channel: its sub-channels are the precast elements being produced.
export const standardElements=["DT's",'Walls','Ramp walls','Columns','Beams','Spandrels','Slabs','Stairs'];
const isProduction=c=>!!(c&&c.parent_id&&c.production);
const clean=(v,max)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const bad=(m,status=400)=>Object.assign(new Error(m),{status});
export function createChat(store,people=createPeople(store)){
 const {db}=store;
 db.exec(`CREATE TABLE IF NOT EXISTS chat_channels(id INTEGER PRIMARY KEY,parent_id INTEGER,kind TEXT NOT NULL,code TEXT,name TEXT NOT NULL,dm_key TEXT,created_by TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS chat_messages(id INTEGER PRIMARY KEY,channel_id INTEGER NOT NULL,author TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS chat_reads(user TEXT NOT NULL,channel_id INTEGER NOT NULL,last_message_id INTEGER NOT NULL,PRIMARY KEY(user,channel_id));
 CREATE INDEX IF NOT EXISTS chat_messages_channel ON chat_messages(channel_id,id);CREATE INDEX IF NOT EXISTS chat_channels_parent ON chat_channels(parent_id);`);
 for(const col of ['task_id INTEGER','image TEXT','edited_at TEXT']){try{db.exec('ALTER TABLE chat_messages ADD COLUMN '+col);}catch{}}
 // The production channel is remembered by a flag, so renaming “Tickets” (for example to “Production”) keeps its roll-up and element sub-channels.
 try{db.exec('ALTER TABLE chat_channels ADD COLUMN production INTEGER');}catch{}
 db.exec("UPDATE chat_channels SET production=1 WHERE kind='channel' AND parent_id IS NOT NULL AND production IS NULL AND (LOWER(name) IN ('tickets','production') OR id IN (SELECT parent_id FROM chat_channels WHERE parent_id IS NOT NULL AND kind='channel'))");
 db.exec(`CREATE TABLE IF NOT EXISTS chat_tasks(id INTEGER PRIMARY KEY,message_id INTEGER NOT NULL,channel_id INTEGER NOT NULL,author TEXT NOT NULL,assignee TEXT NOT NULL,title TEXT NOT NULL,priority TEXT NOT NULL DEFAULT 'Normal',status TEXT NOT NULL DEFAULT 'Open',due TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS chat_tasks_assignee ON chat_tasks(assignee,status);CREATE INDEX IF NOT EXISTS chat_tasks_message ON chat_tasks(message_id);CREATE INDEX IF NOT EXISTS chat_messages_task ON chat_messages(task_id);`);
 const now=()=>new Date().toISOString(),user=id=>{if(!(seeding&&id==='system')&&!people.has(id))throw bad('Unknown user');return id;};let seeding=false;
 const audit=message=>{store.touch?.();db.prepare("INSERT INTO events(at,mode,code,kind,message) VALUES(?,?,?,?,?)").run(now(),'live',null,'chat',message);};
 const channel=id=>{const c=db.prepare('SELECT * FROM chat_channels WHERE id=?').get(Number(id));if(!c)throw bad('Channel not found',404);return c;};
 const insert=(parent,kind,code,name,by,dm)=>Number(db.prepare('INSERT INTO chat_channels(parent_id,kind,code,name,dm_key,created_by,created_at,production) VALUES(?,?,?,?,?,?,?,?)').run(parent,kind,code,name,dm||null,by,now(),parent&&kind==='channel'&&String(name).toLowerCase()==='tickets'?1:null).lastInsertRowid);
 const projectOf=code=>store.catalog('live').find(p=>p[0]===code);
 const family=id=>{const out=[Number(id)];for(let i=0;i<out.length;i++)for(const r of db.prepare('SELECT id FROM chat_channels WHERE parent_id=?').all(out[i]))out.push(r.id);return out;};
 const groupOf=code=>db.prepare("SELECT * FROM chat_channels WHERE kind='channel' AND parent_id IS NULL AND COALESCE(code,'')=?").get(code||'');
 const markRead=(by,id)=>{const last=db.prepare('SELECT MAX(id) m FROM chat_messages WHERE channel_id=?').get(id).m||0;db.prepare('INSERT INTO chat_reads(user,channel_id,last_message_id) VALUES(?,?,?) ON CONFLICT(user,channel_id) DO UPDATE SET last_message_id=excluded.last_message_id').run(by,id,last);};
 const priorities=['Low','Normal','High','Urgent'],statuses=['Open','Done','Rejected'];
 const userName=id=>people.name(id);
 const access=(by,c)=>{if(c.kind==='dm'&&!c.dm_key.split('|').includes(by))throw bad('Not your conversation',403);};
 const imageOf=v=>{if(!v)return null;const t=String(v);if(t.length>1400000||!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(t))throw bad('The image must be a PNG, JPEG, WebP or GIF under 1 MB');return t;};
 // Task@name inside a message creates a task for that person; the name is the user id or the first name.
 const taskRe=/\bTask\s*@([\p{L}\d._-]+)/giu;
 const resolveUser=n=>{const k=String(n).toLowerCase();return people.list().find(u=>u.id===k||u.name.toLowerCase()===k||u.name.toLowerCase().split(/\s+/).includes(k));};
 const rootOf=c=>{let x=c;while(x.parent_id)x=channel(x.parent_id);return x;};
 const pathOf=c=>{const p=[];for(let x=c;x;x=x.parent_id?channel(x.parent_id):null)p.unshift(x);return p;};
 const decorate=t=>{const c=channel(t.channel_id),chain=pathOf(c),root=chain[0];const dm=c.kind==='dm';return {...t,authorName:userName(t.author),assigneeName:userName(t.assignee),project:dm?'':root.code||'',projectName:dm?'Direct messages':root.name,path:dm?['Direct message']:chain.slice(1).map(x=>x.name),channelName:dm?'Direct message':c.name,hasImage:!!db.prepare('SELECT 1 x FROM chat_messages WHERE id=? AND image IS NOT NULL').get(t.message_id),replies:db.prepare("SELECT COUNT(*) n FROM chat_messages WHERE task_id=? AND body NOT LIKE '⚙%'").get(t.id).n};};
 const msgRow=id=>{const m=db.prepare('SELECT * FROM chat_messages WHERE id=?').get(Number(id));if(!m)throw bad('Message not found',404);return m;};
 const ownMessage=(by,id)=>{user(by);const m=msgRow(id);access(by,channel(m.channel_id));if(m.author!==by)throw bad('You can change only your own messages',403);if(String(m.body).startsWith('⚙'))throw bad('System notes cannot be changed',403);return m;};
 const taskRow=id=>{const t=db.prepare('SELECT * FROM chat_tasks WHERE id=?').get(Number(id));if(!t)throw bad('Task not found',404);return t;};
 const systemNote=(t,by,text)=>db.prepare('INSERT INTO chat_messages(channel_id,author,body,created_at,task_id) VALUES(?,?,?,?,?)').run(t.channel_id,by,'⚙ '+text,now(),t.id);
 function addChannels({by,code='',names=[]}){
  user(by);code=clean(code,40);let group=groupOf(code),created=[],groupId;
  if(code){const p=projectOf(code);if(!p)throw bad('Choose a project from the list');if(!group){groupId=insert(null,'channel',code,`${p[0]} ${p[1]}`,by);created.push(groupId);}}
  else if(!group){groupId=insert(null,'channel','',workspaceChannel.name,by);created.push(groupId);}
  groupId=group?group.id:groupId;
  const have=new Set(db.prepare('SELECT name FROM chat_channels WHERE parent_id=?').all(groupId).map(r=>r.name.toLowerCase()));
  for(const raw of names){const n=clean(raw,40);if(!n)continue;if(have.has(n.toLowerCase()))throw bad(`Channel “${n}” already exists here`);have.add(n.toLowerCase());created.push(insert(groupId,'channel',code,n,by));}
  if(!created.length)throw bad('Nothing to create: add at least one channel');
  audit(`${by} created chat ${created.length} channel(s) for ${code||workspaceChannel.name}`);return {groupId,created};
 }
 // Sub-sub-channels live only under a project's “Tickets” (production) channel, one per element type (DT's, Walls, Columns…).
 function addProduction({by,parentId,names=[]}){
  user(by);const parent=channel(parentId);if(!isProduction(parent)||channel(parent.parent_id).parent_id)throw bad('Sub-channels of this level can only be added to a Tickets channel');
  const have=new Set(db.prepare('SELECT name FROM chat_channels WHERE parent_id=?').all(parent.id).map(r=>r.name.toLowerCase())),created=[];
  for(const raw of names){const n=clean(raw,40);if(!n)continue;if(have.has(n.toLowerCase()))throw bad(`Channel “${n}” already exists here`);have.add(n.toLowerCase());created.push(insert(parent.id,'channel',parent.code,n,by));}
  if(!created.length)throw bad('Nothing to create: choose at least one');audit(`${by} created ${created.length} production channel(s) for ${parent.code}`);return {groupId:parent.id,created};
 }
 // First run: CEG-UKRAINE with its channels and one project (the newest in the system).
 if(!db.prepare("SELECT value FROM meta WHERE key='chat_seeded'").get()){
  seeding=true;try{addChannels({by:'system',code:'',names:['General','Tekla','Revit','Design']});const p=store.catalog('live')[0];if(p)addChannels({by:'system',code:p[0],names:['Tickets','Erection','Incoming']});}catch{}finally{seeding=false;}
  db.prepare("INSERT OR REPLACE INTO meta(key,value) VALUES('chat_seeded','1')").run();
 }
 const unreadSql='(SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id=c.id AND m.author<>? AND m.id>COALESCE((SELECT last_message_id FROM chat_reads r WHERE r.user=? AND r.channel_id=c.id),0))';
 return {
  config:()=>({workspace:workspaceChannel,projectPresets}),
  tree(by){
   user(by);const rows=db.prepare(`SELECT c.id,c.parent_id,c.code,c.name,c.production,${unreadSql} unread FROM chat_channels c WHERE c.kind='channel' ORDER BY c.id`).all(by,by);
   const openTasks=g=>{const ids=family(g.id);return db.prepare(`SELECT COUNT(*) n FROM chat_tasks WHERE status='Open' AND channel_id IN (${ids.map(()=>'?').join(',')})`).get(...ids).n;};
   const groups=rows.filter(r=>!r.parent_id).map(g=>({...g,tasks:openTasks(g),issues:g.code?db.prepare("SELECT COUNT(*) n FROM dialog_threads WHERE code=? AND status<>'Closed'").get(g.code).n:0,children:rows.filter(r=>r.parent_id===g.id).map(c=>({...c,production:isProduction(c),children:rows.filter(x=>x.parent_id===c.id)}))}));
   groups.sort((a,b)=>(a.code?1:0)-(b.code?1:0)||b.code.localeCompare(a.code));
   const dms=people.list().filter(u=>u.id!==by).map(u=>{const key=[by,u.id].sort().join('|'),c=db.prepare(`SELECT c.id,${unreadSql} unread,(SELECT body FROM chat_messages m WHERE m.channel_id=c.id ORDER BY id DESC LIMIT 1) preview FROM chat_channels c WHERE c.kind='dm' AND c.dm_key=?`).get(by,by,key);return {user:u.id,name:u.name,role:u.role,id:c?.id||null,unread:c?.unread||0,preview:c?.preview||''};});
   return {groups,dms};
  },
  messages(by,id){const c=channel(id);user(by);if(c.kind==='dm'&&!c.dm_key.split('|').includes(by))throw bad('Not your conversation',403);markRead(by,c.id);
   const parent=c.parent_id?channel(c.parent_id):null,path=[];for(let x=parent;x;x=x.parent_id?channel(x.parent_id):null)path.unshift(x.name);const rollup=isProduction(c),rows=rollup?db.prepare('SELECT m.*,ch.id source_id,ch.name source_name FROM chat_messages m JOIN chat_channels ch ON ch.id=m.channel_id WHERE m.channel_id=? OR ch.parent_id=? ORDER BY m.id DESC LIMIT 300').all(c.id,c.id).reverse().map(m=>m.source_id===c.id?{...m,source_id:null,source_name:null}:m):db.prepare('SELECT * FROM chat_messages WHERE channel_id=? ORDER BY id DESC LIMIT 300').all(c.id).reverse();
   const ids=rows.map(r=>r.id),tasks=ids.length?db.prepare(`SELECT * FROM chat_tasks WHERE message_id IN (${ids.map(()=>'?').join(',')}) ORDER BY id`).all(...ids).map(decorate):[];
   // Issues made from a chat message by an older build were not linked to it: link them by identical text, same author, within a day.
   try{db.prepare(`UPDATE dialog_threads SET source_message=(SELECT m.id FROM chat_messages m WHERE m.task_id IS NULL AND m.author=dialog_threads.author AND m.body<>'' AND m.body=(SELECT d.body FROM dialog_messages d WHERE d.thread_id=dialog_threads.id ORDER BY d.id LIMIT 1) AND m.created_at<=dialog_threads.created_at AND julianday(dialog_threads.created_at)-julianday(m.created_at)<1 ORDER BY m.id DESC LIMIT 1) WHERE source_message IS NULL`).run();}catch{}
   let refs=[];try{refs=ids.length?db.prepare(`SELECT id,title,status,classification,source_message FROM dialog_threads WHERE source_message IN (${ids.map(()=>'?').join(',')}) ORDER BY id`).all(...ids):[];}catch{}
   const talk={};try{for(const x of refs)talk[x.id]=db.prepare('SELECT id,author,body,image,kind,created_at,edited_at FROM dialog_messages WHERE thread_id=? ORDER BY id').all(x.id).slice(1);}catch{}
   for(const r of rows)r.issues=refs.filter(x=>x.source_message===r.id).map(x=>({id:x.id,title:x.title,status:x.status,classification:x.classification,comments:talk[x.id]||[]}));
   return {channel:c,parent,path,rollup,messages:rows,tasks};},
  dm(by,withUser){user(by);user(withUser);if(by===withUser)throw bad('Choose another person');const key=[by,withUser].sort().join('|');let c=db.prepare("SELECT * FROM chat_channels WHERE kind='dm' AND dm_key=?").get(key);if(!c){insert(null,'dm',null,key,by,key);}return this.messages(by,db.prepare("SELECT id FROM chat_channels WHERE kind='dm' AND dm_key=?").get(key).id);},
  send({user:by,id,body,image}){user(by);const c=channel(id),text=String(body??'').trim().slice(0,4000),img=imageOf(image);if(!text&&!img)throw bad('Write a message first');access(by,c);
   const mid=Number(db.prepare('INSERT INTO chat_messages(channel_id,author,body,created_at,image) VALUES(?,?,?,?,?)').run(c.id,by,text,now(),img).lastInsertRowid);markRead(by,c.id);
   const tasks=[],unknown=[],seen=new Set(),title=text.replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)';
   for(const m of text.matchAll(taskRe)){const u=resolveUser(m[1]);if(!u){unknown.push(m[1]);continue;}if(seen.has(u.id))continue;seen.add(u.id);const at=now();tasks.push(Number(db.prepare('INSERT INTO chat_tasks(message_id,channel_id,author,assignee,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(mid,c.id,by,u.id,title,at,at).lastInsertRowid));}
   if(tasks.length)audit(`${by} created ${tasks.length} task(s) in chat “${c.name}”: ${title.slice(0,80)}`);store.touch?.();return {id:mid,tasks,unknown};},
  taskFromMessage({user:by,id,assignee}){user(by);const m=msgRow(id),c=channel(m.channel_id);access(by,c);if(m.task_id||String(m.body).startsWith('⚙'))throw bad('Choose a normal message');
   const u=resolveUser(assignee);if(!u)throw bad('Choose who gets the task');if(db.prepare('SELECT 1 FROM chat_tasks WHERE message_id=? AND assignee=?').get(m.id,u.id))throw bad(u.name+' already has a task from this message');
   const title=String(m.body).replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)',at=now(),tid=Number(db.prepare('INSERT INTO chat_tasks(message_id,channel_id,author,assignee,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(m.id,c.id,by,u.id,title,at,at).lastInsertRowid);
   audit(`${by} created a task for ${u.id} from a chat message in “${c.name}”`);store.touch?.();return {id:tid};},
  tasks(by,scope='mine'){user(by);const col=scope==='created'?'t.author':'t.assignee',where=scope==='all'?'1=1':col+'=?',args=scope==='all'?[]:[by];
   const rows=db.prepare(`SELECT t.* FROM chat_tasks t JOIN chat_channels c ON c.id=t.channel_id WHERE ${where} AND (c.kind<>'dm' OR c.dm_key LIKE ? OR c.dm_key LIKE ? OR c.dm_key LIKE ?) ORDER BY CASE t.status WHEN 'Open' THEN 0 ELSE 1 END,CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END,t.id DESC LIMIT 500`).all(...args,by+'|%','%|'+by,by).map(decorate);
   return {tasks:rows,counts:{mine:db.prepare("SELECT COUNT(*) n FROM chat_tasks WHERE assignee=? AND status='Open'").get(by).n}};},
  task(by,id){user(by);const t=taskRow(id),c=channel(t.channel_id);access(by,c);return {task:decorate(t),messages:db.prepare('SELECT * FROM chat_messages WHERE task_id=? ORDER BY id').all(t.id),source:db.prepare('SELECT * FROM chat_messages WHERE id=?').get(t.message_id)};},
  updateTask({user:by,id,priority,status,due,title}){user(by);const t=taskRow(id),c=channel(t.channel_id);access(by,c);if(by!==t.author&&by!==t.assignee)throw bad('Only the author or the assignee can change a task',403);
   const sets=[],args=[];
   if(title!==undefined){if(by!==t.author)throw bad('Only the author can edit the task',403);const n=clean(title,300);if(!n)throw bad('Write the task first');if(n!==t.title){sets.push('title=?');args.push(n);}}
   if(priority!==undefined){if(!priorities.includes(priority))throw bad('Unknown priority');if(priority!==t.priority){sets.push('priority=?');args.push(priority);systemNote(t,by,`${userName(by)} set priority to ${priority}`);}}
   if(status!==undefined){if(!statuses.includes(status))throw bad('Unknown status');if(status!==t.status){sets.push('status=?');args.push(status);systemNote(t,by,status==='Open'?`${userName(by)} reopened this task`:`${userName(by)} marked this task ${status==='Done'?'done':'rejected'}`);audit(`${by} set chat task #${t.id} to ${status}`);}}
   if(due!==undefined){const d=due===null||due===''?null:String(due);if(d&&!/^\d{4}-\d{2}-\d{2}$/.test(d))throw bad('Use a date like 2026-12-05');if(d!==t.due){sets.push('due=?');args.push(d);}}
   if(sets.length){db.prepare(`UPDATE chat_tasks SET ${sets.join(',')},updated_at=? WHERE id=?`).run(...args,now(),t.id);store.touch?.();}
   return {task:decorate(taskRow(t.id))};},
  deleteTask({user:by,id}){user(by);const t=taskRow(id),c=channel(t.channel_id);access(by,c);if(by!==t.author)throw bad('Only the author can delete the task',403);
   db.exec('BEGIN');try{db.prepare('DELETE FROM chat_messages WHERE task_id=?').run(t.id);db.prepare('DELETE FROM chat_tasks WHERE id=?').run(t.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
   audit(`${by} deleted chat task #${t.id}: ${t.title.slice(0,80)}`);return {removed:t.id};},
  editMessage({user:by,id,body}){const m=ownMessage(by,id),text=String(body??'').trim().slice(0,4000);if(!text&&!m.image)throw bad('Write a message first');
   db.prepare('UPDATE chat_messages SET body=?,edited_at=? WHERE id=?').run(text,now(),m.id);
   if(!m.task_id){const title=text.replace(taskRe,' ').replace(/\s+/g,' ').trim().slice(0,300)||'(see message)';db.prepare('UPDATE chat_tasks SET title=?,updated_at=? WHERE message_id=?').run(title,now(),m.id);}
   store.touch?.();return {id:m.id};},
  deleteMessage({user:by,id}){const m=ownMessage(by,id);
   db.exec('BEGIN');try{for(const t of db.prepare('SELECT id FROM chat_tasks WHERE message_id=?').all(m.id)){db.prepare('DELETE FROM chat_messages WHERE task_id=?').run(t.id);db.prepare('DELETE FROM chat_tasks WHERE id=?').run(t.id);}db.prepare('DELETE FROM chat_messages WHERE id=?').run(m.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
   audit(`${by} deleted a chat message`);return {removed:m.id};},
  replyTask({user:by,id,body,image}){user(by);const t=taskRow(id),c=channel(t.channel_id);access(by,c);const text=String(body??'').trim().slice(0,4000),img=imageOf(image);if(!text&&!img)throw bad('Write a comment first');
   const mid=Number(db.prepare('INSERT INTO chat_messages(channel_id,author,body,created_at,task_id,image) VALUES(?,?,?,?,?,?)').run(c.id,by,text,now(),t.id,img).lastInsertRowid);store.touch?.();return {id:mid};},
  create:addChannels,createProduction:addProduction,
  info(id){const ids=family(id);return {channels:ids.length,messages:db.prepare(`SELECT COUNT(*) n FROM chat_messages WHERE channel_id IN (${ids.map(()=>'?').join(',')})`).get(...ids).n};},
  rename({user:by,id,name}){user(by);const c=channel(id);if(c.kind!=='channel')throw bad('Only channels can be renamed');const n=clean(name,c.parent_id?40:80);if(!n)throw bad('Write a name first');
   const clash=db.prepare("SELECT id FROM chat_channels WHERE kind='channel' AND id<>? AND COALESCE(parent_id,0)=? AND LOWER(name)=LOWER(?)").get(c.id,c.parent_id||0,n);if(clash)throw bad(`“${n}” already exists here`);
   db.prepare('UPDATE chat_channels SET name=? WHERE id=?').run(n,c.id);audit(`${by} renamed chat channel “${c.name}” to “${n}”`);return {id:c.id,name:n};},
  remove({user:by,id}){user(by);const c=channel(id);if(c.kind!=='channel')throw bad('Only channels can be deleted');const ids=family(c.id),q=ids.map(()=>'?').join(','),count=this.info(c.id);
   db.exec('BEGIN');try{db.prepare(`DELETE FROM chat_tasks WHERE channel_id IN (${q})`).run(...ids);db.prepare(`DELETE FROM chat_messages WHERE channel_id IN (${q})`).run(...ids);db.prepare(`DELETE FROM chat_reads WHERE channel_id IN (${q})`).run(...ids);db.prepare(`DELETE FROM chat_channels WHERE id IN (${q})`).run(...ids);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
   audit(`${by} deleted chat channel “${c.name}” (${count.channels} channel(s), ${count.messages} message(s))`);return {removed:ids,...count};},
  standardElements:()=>standardElements
 };
}
