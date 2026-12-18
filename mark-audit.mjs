// Audit of marks: a check of the drawing (done outside the app, recorded with scripts/audit.mjs by an Admin) leaves
// numbered remarks; the employee ticks what is fixed, the next audit confirms or returns it. The rules are in
// public/mark-audit.js. It changes nothing else: not the status of the mark, the planning or the PDFs.
import {markKey} from './drawings.mjs';
import {auditState,checkAudit,openCount,fixedCount} from './public/mark-audit.js';
const bad=(message,status=400)=>Object.assign(Error(message),{status});

export function createMarkAudit(store){
 const {db}=store,now=()=>new Date().toISOString();
 const shape=r=>({id:r.id,text:r.text,place:r.place,done:!!r.done,doneBy:r.done_by,doneName:r.done_name||r.done_by,doneAt:r.done_at,note:r.note,ok:!!r.ok,okAt:r.ok_at,reply:r.reply,returned:!!r.returned,version:r.version});
 const itemsOf=async(code,key)=>(await db.all('SELECT i.*,p.name AS done_name FROM mark_audit_items i LEFT JOIN people p ON p.id=i.done_by WHERE i.code=? AND i.mark_key=? ORDER BY i.id',code,key)).map(shape);
 const checksOf=async(code,key)=>(await db.all('SELECT check_no,file,at FROM mark_audit_checks WHERE code=? AND mark_key=? ORDER BY check_no',code,key)).map(r=>({no:r.check_no,file:r.file,at:r.at}));
 const api={
  // Every audited mark of a project with its open remarks, for the ⚠ in the list.
  async project(code){const marks={};
   for(const c of await db.all('SELECT mark,mark_key,check_no FROM mark_audit_checks WHERE code=? ORDER BY id',code))marks[c.mark_key]={mark:c.mark,check:c.check_no,total:0,open:0,fixed:0};
   for(const r of await db.all('SELECT mark_key,done,ok FROM mark_audit_items WHERE code=? ORDER BY id',code)){const m=marks[r.mark_key];if(m){m.total++;m.open+=openCount([{done:!!r.done,ok:!!r.ok}]);m.fixed+=fixedCount([{done:!!r.done,ok:!!r.ok}]);}}
   return Object.fromEntries(Object.values(marks).map(({mark,...m})=>[mark,m]));},
  async mark(code,mark){const key=markKey(mark);return {checks:await checksOf(code,key),items:await itemsOf(code,key)};},
  // The employee's tick: fixed, or (note) why it is not a mistake. A closed remark stays closed.
  async tick({by,code,id,done,note='',version}){
   return db.tx(async()=>{const r=await db.get('SELECT * FROM mark_audit_items WHERE id=? AND code=?',Number(id)||0,String(code||''));if(!r)throw bad('This remark is gone — reopen the mark',404);
    if(auditState(shape(r))==='closed')throw bad('The audit has closed this remark',409);
    if(Number(version)!==r.version)throw bad('Someone else changed this remark — reopen the mark to see it',409);
    if(typeof done!=='boolean')throw bad('done must be true or false');const why=done?String(note??'').trim().slice(0,500):'';
    await db.run('UPDATE mark_audit_items SET done=?,done_by=?,done_at=?,note=?,version=version+1 WHERE id=?',done?1:0,done?by:'',done?now():'',why,r.id);
    await store.log('live',r.code,'audit',`${by} ${done?'ticked':'unticked'} audit remark #${r.id} on ${r.mark}${why?`: ${why}`:''}`);store.touch?.();return api.mark(r.code,r.mark);});},
  // One audit of a mark. mark: as the element list writes it. after: the number of the last check the auditor saw.
  async record({by,code,mark,after,...input}){const key=markKey(mark);if(!key)throw bad('Choose a mark');
   return db.tx(async()=>{const items=await itemsOf(code,key),last=(await checksOf(code,key)).at(-1)?.no||0;
    if(Number(after)!==last)throw bad(`The last audit of ${mark} is check ${last} — read it first`,409);
    let a;try{a=checkAudit(input,items);}catch(e){throw bad(e.message);}
    const at=now(),no=last+1,byId=new Map(items.map(i=>[i.id,i]));
    await db.run('INSERT INTO mark_audit_checks(code,mark,mark_key,check_no,file,at,recorded_by) VALUES(?,?,?,?,?,?,?)',code,mark,key,no,a.file,at,by);
    for(const v of a.verdicts){const was=byId.get(v.id);
     if(v.ok)await db.run('UPDATE mark_audit_items SET ok=1,ok_at=?,returned=0,reply=?,version=version+1 WHERE id=?',at,v.reply,v.id);
     // Still there: the employee's tick comes off, so the remark is theirs again; their reason stays to be read.
     else await db.run("UPDATE mark_audit_items SET ok=0,ok_at='',done=0,done_by='',done_at='',returned=?,reply=?,version=version+1 WHERE id=?",was.done||was.ok||was.returned?1:0,v.reply,v.id);}
    for(const i of a.add)await db.run('INSERT INTO mark_audit_items(code,mark,mark_key,text,place,created_at,version) VALUES(?,?,?,?,?,?,1)',code,mark,key,i.text,i.place,at);
    const all=await itemsOf(code,key);
    await store.log('live',code,'audit',`${by} recorded audit check ${no} of ${mark}: ${JSON.stringify({file:a.file,verdicts:a.verdicts,added:a.add,open:openCount(all)})}`);store.touch?.();return api.mark(code,mark);});}
 };
 return api;
}
