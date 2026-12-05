// Team assignments → a direct message in Chat to the person planned, from whoever changed the plan: project, work,
// dates and load. The person in Team is a Zoho name; it is matched to a CEG One user by the name Chat shows for them
// (the full name set in Users & access, or the Windows name), case and spaces ignored. Nobody matched = no message.
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const day=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||''));return m?`${m[3]} ${months[Number(m[2])-1]} ${m[1]}`:String(s||'');};
const period=a=>a.start===a.end?day(a.start):`${day(a.start)} – ${day(a.end)}`;
const load=a=>`load ${Number(a.load)}%${Number(a.load)<100?` (${Math.round(a.load*8)/100} h a day)`:''}`;
const key=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();

// The person a Team name belongs to, or null.
export function personForTeamName(list,name){const k=key(name);return k?list.find(p=>key(p.name)===k)||null:null;}

// projects: Team projects [{code,name,works:[{key,name}]}]. before/after: assignments ({person,code,workKey,start,end,
// load,note,check}) or null. Returns [{person, text}] — one message per Team person affected; nothing if the change
// does not concern them (for example only the version moved).
export function assignmentMessages({before,after,projects}){
 const what=a=>{const p=projects.find(x=>x.code===a.code),w=p?.works.find(x=>x.key===a.workKey);return `${a.code}${p?.name?' · '+p.name:''} — ${w?.name||a.workKey}${a.check?' (checking)':''}`;};
 const detail=a=>`${period(a)} · ${load(a)}${a.note?`\nNote: ${a.note}`:''}`;
 const same=(a,b)=>['code','workKey','start','end','load','note','check'].every(k=>String(a[k]??'')===String(b[k]??''));
 const out=[];
 if(before&&after&&key(before.person)===key(after.person)){
  if(same(before,after))return out;
  const moved=before.code!==after.code||before.workKey!==after.workKey;
  out.push({person:after.person,text:`✏️ Assignment changed: ${what(after)}\n${detail(after)}\nWas: ${moved?what(before)+', ':''}${period(before)} · ${load(before)}`});
  return out;
 }
 if(before)out.push({person:before.person,text:`✖ Assignment removed: ${what(before)}\n${period(before)} · ${load(before)}`});
 if(after)out.push({person:after.person,text:`📌 New assignment: ${what(after)}\n${detail(after)}`});
 return out;
}

// Dragging a bar saves on every release, so changes to one assignment are collected for delayMs and sent as one
// message: the state before the first change against the latest one (added then removed in that time = nothing).
// Held in memory: a restart inside that minute drops the message, never the plan.
export function createAssignmentNotifier({people,chat,delayMs=60000}){
 const pending=new Map();
 async function fire(id){const p=pending.get(id);if(!p)return null;pending.delete(id);clearTimeout(p.timer);
  try{return await notifyAssignment({people,chat,by:p.by,before:p.before,after:p.after,projects:p.projects});}catch(e){console.error('Assignment message failed: '+e.message);return null;}}
 return {
  // Returns the CEG One person the message will go to ({name}) or {missing:true} when the Team name has no user.
  async queue({by,id,before,after,projects}){
   const old=pending.get(id);
   if(old){clearTimeout(old.timer);old.after=after;old.by=by;old.projects=projects;}
   else pending.set(id,{by,before,after,projects});
   const p=pending.get(id);p.timer=setTimeout(()=>fire(id),delayMs);p.timer.unref?.();
   const list=await people.list(),who=personForTeamName(list,(after||before).person);
   return who?{name:who.name,self:who.id===by}:{missing:true};
  },
  flush:async()=>{const out=[];for(const id of [...pending.keys()])out.push(await fire(id));return out;}
 };
}

// Sends the messages; returns who got one and which Team names have no CEG One user. Never throws for one person.
export async function notifyAssignment({people,chat,by,before,after,projects}){
 const list=await people.list(),sent=[],missing=[];
 for(const m of assignmentMessages({before,after,projects})){
  const p=personForTeamName(list,m.person);
  if(!p){missing.push(m.person);continue;}
  if(p.id===by)continue;
  try{const dm=await chat.dm(by,p.id);await chat.send({user:by,id:dm.channel.id,body:m.text});sent.push(p.name);}
  catch(e){console.error('Assignment message to '+p.id+' failed: '+e.message);}
 }
 return {sent,missing};
}
