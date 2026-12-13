// What to pop up for a person: new Issues notifications (the bell: mentions, assignments, replies…), new direct messages
// in Chat and Chat messages that mention @them. The browser asks every 15 seconds with the cursor of its last answer;
// the first call only returns the cursor, so opening the app does not replay old messages.
const preview=text=>String(text||'').replace(/!\[[^\]]*\]\([^)]*\)/g,'[image]').replace(/\s+/g,' ').trim().slice(0,140);
const escapeRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

// Notices that are not chat messages (person_notices): a pop-up only. kind 'ticket': modeller assigned or taken off.
export function createNotices(store){
 const {db}=store;
 return {async add({to,by=null,kind,title,body='',code=null}){
  if(!to||!kind||!title)return;
  await db.run('INSERT INTO person_notices("user",kind,title,body,by_user,code,created_at) VALUES(?,?,?,?,?,?,?)',to,kind,String(title).slice(0,200),String(body).slice(0,1000),by,code,new Date().toISOString());}};
}

// canOpen(person, channelId): false for a chat the person is not a member of (its @mentions do not reach them).
export function createNotifyFeed(store,people,canOpen=async()=>true){
 const {db}=store;
 const maxId=async table=>Number((await db.get(`SELECT MAX(id) m FROM ${table}`))?.m||0);
 // me: the person's handle; cursor: {d, c} from the previous answer; chat: false when the Chat tab is closed for them.
 return async function feed(me,cursor,{chat=true}={}){
  const d=Number(cursor?.d),c=Number(cursor?.c);
  const lastNotice=async()=>Number((await db.get('SELECT MAX(id) m FROM person_notices WHERE "user"=?',me))?.m||0);
  if(!Number.isInteger(d)||!Number.isInteger(c)||d<0||c<0)return {cursor:{d:await maxId('dialog_notifications'),c:await maxId('chat_messages'),n:await lastNotice()},items:[]};
  // A browser from before notices sends no n: start from now, so old ones are not replayed.
  let n=Number(cursor?.n);if(!Number.isInteger(n)||n<0)n=await lastNotice();
  const items=[],names=new Map(),nameOf=async id=>{if(!names.has(id))names.set(id,await people.name(id));return names.get(id);};
  // The sender's profile photo, for the picture of the Windows notification (null = the CEG One logo).
  const photos=new Map(),photoOf=async id=>{if(!id)return null;if(!photos.has(id)){const p=await people.get?.(id);photos.set(id,p?.avatar?`/api/avatar?id=${encodeURIComponent(p.id)}&v=${encodeURIComponent(p.avatar)}`:null);}return photos.get(id);};
  const issues=await db.all('SELECT n.id,n.reason,n.thread_id,n.created_at,t.title,t.code,m.author,m.body FROM dialog_notifications n JOIN dialog_threads t ON t.id=n.thread_id LEFT JOIN dialog_messages m ON m.id=n.message_id WHERE n."user"=? AND n.id>? AND n.read_at IS NULL ORDER BY n.id LIMIT 20',me,d);
  for(const n of issues)items.push({key:'d'+n.id,kind:'issue',reason:n.reason,from:n.author?await nameOf(n.author):null,photo:await photoOf(n.author),title:`${n.code?n.code+' · ':''}${n.title||'Issue'}`,text:preview(n.body),at:n.created_at,open:{issue:n.thread_id}});
  const nextD=Math.max(d,(await db.get('SELECT MAX(id) m FROM dialog_notifications WHERE "user"=?',me))?.m||0);
  let nextN=n;
  for(const x of await db.all('SELECT id,kind,title,body,by_user,code,created_at FROM person_notices WHERE "user"=? AND id>? ORDER BY id LIMIT 50',me,n)){
   nextN=Math.max(nextN,Number(x.id));
   items.push({key:'n'+x.id,kind:'notice',reason:x.kind,from:x.by_user?await nameOf(x.by_user):null,photo:await photoOf(x.by_user),title:x.title,text:preview(x.body),at:x.created_at,open:x.kind==='ticket'?{tickets:true}:x.kind==='timesheet'?{timesheet:true}:null});}
  let nextC=c;
  if(chat){
   // @me by id or chosen handle, or @all (everyone in a channel).
   const self=await people.get?.(me),names=[...new Set([me,self?.handle||me,'all'])].map(escapeRe).join('|');
   const mention=new RegExp(`(^|[^a-z0-9_])@(${names})(?![a-z0-9_])`,'i');
   const rows=await db.all('SELECT m.id,m.channel_id,m.author,m.body,m.created_at,m.source,c.kind,c.dm_key,c.name,c.code FROM chat_messages m JOIN chat_channels c ON c.id=m.channel_id WHERE m.id>? ORDER BY m.id LIMIT 200',c);
   for(const m of rows){
    nextC=Math.max(nextC,m.id);if(m.author===me||m.source)continue;
    // A group conversation tells its members of every message, like a direct message.
    if(m.kind==='group'){if(String(m.body).startsWith('⚙')||!await canOpen(me,m.channel_id))continue;
     items.push({key:'c'+m.id,kind:'dm',from:await nameOf(m.author),photo:await photoOf(m.author),title:m.name,text:preview(m.body),at:m.created_at,open:{chat:{type:'channel',id:m.channel_id}}});continue;}
    const dm=m.kind==='dm'&&String(m.dm_key||'').split('|').includes(me);
    if(!dm&&!(m.kind!=='dm'&&mention.test(m.body)))continue;
    if(!dm&&!await canOpen(me,m.channel_id))continue;
    const from=await nameOf(m.author);
    items.push({key:'c'+m.id,kind:dm?'dm':'mention',from,photo:await photoOf(m.author),title:dm?'Direct message':`#${m.name}${m.code?' · '+m.code:''}`,text:preview(m.body),at:m.created_at,open:{chat:dm?{type:'dm',with:m.author}:{type:'channel',id:m.channel_id}}});
   }
  }else nextC=Math.max(c,await maxId('chat_messages'));
  return {cursor:{d:nextD,c:nextC,n:nextN},items};
 };
}
