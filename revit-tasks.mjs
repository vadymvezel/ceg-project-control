// Tasks for a person's own Revit. A button in CEG One leaves a task for whoever pressed it; the CEG plugin in their Revit
// (pyRevit) asks for it with their Windows sign-in, takes it, does it in the open model and answers. The first kind:
// update the plates of a structure to the versions of the plates list (from the Audit of plate versions, mark-plates.mjs).
// CEG One never changes a model itself, and the task says nothing to anyone else: only its owner reads, takes or closes it.
// Whether it really worked shows by itself: the Audit clears when Revit saves the PLATES VERSION file again.
// The rules of the states are in public/mark-audit.js (revitState), shared with the card.
import {markKey} from './drawings.mjs';
import {revitState,REVIT_ACTIVE} from './public/mark-audit.js';
const bad=(message,status=400)=>Object.assign(Error(message),{status});
const clip=(v,n)=>String(v??'').trim().slice(0,n);

export function createRevitTasks(store,{now=()=>new Date()}={}){
 const {db}=store,stamp=()=>now().toISOString();
 const shape=r=>{const p=(()=>{try{return JSON.parse(r.payload_json);}catch{return {};}})();
  const t={id:r.id,kind:r.kind,code:r.code,mark:r.mark,...p,state:r.state,message:r.message,createdAt:r.created_at,takenAt:r.taken_at,doneAt:r.done_at};
  return {...t,state:revitState(t,now())};};
 const own=async(by,id)=>{const r=await db.get('SELECT * FROM revit_tasks WHERE id=? AND person=?',Number(id)||0,String(by||''));if(!r)throw bad('This Revit task is not yours or is gone',404);return r;};
 const api={
  // plates: [{plate, from, to, count}] of one structure. The task before it for the same mark, if still open, is replaced.
  async platesTask({by,code,project='',mark,folder='',file='',plates}){const key=markKey(mark);if(!by)throw bad('Sign in first');if(!key)throw bad('Choose a mark');
   const list=(Array.isArray(plates)?plates:[]).slice(0,200).map(p=>({plate:clip(p?.plate,80),from:clip(p?.from,20),to:clip(p?.to,20),count:Number(p?.count)||null})).filter(p=>p.plate&&p.to);
   if(!list.length)throw bad('Every plate of this mark is in the version of the plates list: nothing to update');
   return db.tx(async()=>{const at=stamp();
    for(const r of await db.all("SELECT * FROM revit_tasks WHERE person=? AND code=? AND mark_key=? AND state IN ('waiting','taken') ORDER BY id",by,code,key))
     await db.run("UPDATE revit_tasks SET state='cancelled',done_at=?,message=? WHERE id=?",at,'Replaced by a newer task',r.id);
    const payload={project:clip(project,200),folder:clip(folder,500),file:clip(file,200),plates:list};
    const id=await db.insert('INSERT INTO revit_tasks(person,kind,code,mark,mark_key,payload_json,state,created_at) VALUES(?,?,?,?,?,?,?,?)',by,'plates',code,mark,key,JSON.stringify(payload),'waiting',at);
    await store.log('live',code,'revit',`${by} sent Revit task #${id} to update plates of ${mark}: ${list.map(p=>`${p.plate} ${p.from||'-'}→${p.to}`).join(', ')}`);
    return shape(await db.get('SELECT * FROM revit_tasks WHERE id=?',id));});},
  // The oldest task waiting for this person; nothing is changed (the plugin takes it with take).
  async next(by){for(const r of await db.all("SELECT * FROM revit_tasks WHERE person=? AND state='waiting' ORDER BY id",String(by||''))){const t=shape(r);if(t.state==='waiting')return t;}return null;},
  // One Revit takes it; a second Revit of the same person gets 409.
  async take({by,id}){return db.tx(async()=>{const r=await own(by,id),t=shape(r);if(t.state!=='waiting')throw bad(`This Revit task is ${t.state}, not waiting`,409);
   await db.run("UPDATE revit_tasks SET state='taken',taken_at=? WHERE id=?",stamp(),r.id);await store.log('live',r.code,'revit',`${by}'s Revit took task #${r.id} (${r.mark})`);
   return shape(await db.get('SELECT * FROM revit_tasks WHERE id=?',r.id));});},
  // What Revit did: ok, and a short message (what it changed, or why it could not).
  async done({by,id,ok,message=''}){if(typeof ok!=='boolean')throw bad('ok must be true or false');
   return db.tx(async()=>{const r=await own(by,id),t=shape(r);if(!REVIT_ACTIVE.includes(r.state)||t.state==='expired')throw bad(`This Revit task is ${t.state}`,409);
    const text=clip(message,500);await db.run('UPDATE revit_tasks SET state=?,message=?,done_at=? WHERE id=?',ok?'done':'failed',text,stamp(),r.id);
    await store.log('live',r.code,'revit',`${by}'s Revit ${ok?'did':'could not do'} task #${r.id} (${r.mark})${text?`: ${text}`:''}`);
    return shape(await db.get('SELECT * FROM revit_tasks WHERE id=?',r.id));});},
  async cancel({by,id}){return db.tx(async()=>{const r=await own(by,id);if(!REVIT_ACTIVE.includes(r.state))throw bad(`This Revit task is ${r.state}`,409);
   await db.run("UPDATE revit_tasks SET state='cancelled',done_at=?,message=? WHERE id=?",stamp(),'Cancelled in CEG One',r.id);await store.log('live',r.code,'revit',`${by} cancelled Revit task #${r.id} (${r.mark})`);
   return shape(await db.get('SELECT * FROM revit_tasks WHERE id=?',r.id));});},
  async get({by,id}){return shape(await own(by,id));},
  // The person's last task on a mark, for its card.
  async latest(by,code,mark){const r=await db.get('SELECT * FROM revit_tasks WHERE person=? AND code=? AND mark_key=? ORDER BY id DESC LIMIT 1',String(by||''),String(code||''),markKey(mark));return r?shape(r):null;}
 };
 return api;
}
