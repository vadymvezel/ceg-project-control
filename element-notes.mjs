// Notes of a mark as messages: each one stays with its author and time, nothing is written over. The last one is also kept
// in element_notes (what the list shows, and what an older version of the app reads). On hold writes its reason here,
// releasing writes a line by itself.
const bad=(message,status=400)=>Object.assign(Error(message),{status});
export const NOTE_MAX=2000;

export async function addNote(db,{code,element,body,by,at,kind='note'}){
 const id=await db.insert('INSERT INTO element_note_log(code,element,kind,body,author,created_at) VALUES(?,?,?,?,?,?)',code,element,kind,body,by,at);
 await keepLast(db,code,element);return id;}
async function keepLast(db,code,element){
 const r=await db.get('SELECT body,author,created_at FROM element_note_log WHERE code=? AND element=? AND removed_at IS NULL ORDER BY id DESC LIMIT 1',code,element);
 if(!r)return db.run('DELETE FROM element_notes WHERE code=? AND element=?',code,element);
 return db.run('INSERT INTO element_notes(code,element,note,updated_by,updated_at,version) VALUES(?,?,?,?,?,1) ON CONFLICT(code,element) DO UPDATE SET note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at,version=element_notes.version+1',code,element,r.body,r.author,r.created_at);}

// {mark: {note, by, byName, at, list}}: the last note and all of them, oldest first. mine: the reader wrote it.
export async function notesOf(db,code,{reader='',name=id=>id}={}){
 const out={},names=new Map(),nameOf=async id=>{if(!names.has(id))names.set(id,await name(id));return names.get(id);};
 for(const r of await db.all('SELECT id,element,kind,body,author,created_at FROM element_note_log WHERE code=? AND removed_at IS NULL ORDER BY id',code)){
  const n={id:r.id,kind:r.kind,text:r.body,by:r.author,byName:await nameOf(r.author),at:r.created_at,mine:r.kind==='note'&&r.author===reader},o=out[r.element]??={list:[]};
  o.list.push(n);Object.assign(o,{note:n.text,by:n.by,byName:n.byName,at:n.at});}
 return out;}

// Only the author takes a note back; the reasons of On hold stay.
export async function removeNote(db,{code,id,by,at}){
 const r=await db.get('SELECT * FROM element_note_log WHERE id=? AND code=?',Number(id)||0,code);if(!r||r.removed_at)throw bad('This note is gone already',404);
 if(r.kind!=='note'||r.author!==by)throw bad('Only the author can delete a note',403);
 await db.run('UPDATE element_note_log SET removed_by=?,removed_at=? WHERE id=?',by,at,r.id);await keepLast(db,code,r.element);return r;}

// On hold set (with its reason) or released on control numbers: one note on each mark.
// changed: [{element, mark}], element = the control number or "mark:<mark>".
export async function holdNotes(db,{code,changed,on,reason,by,at}){
 const marks=new Map();for(const c of changed){const mark=c.mark||(c.element.startsWith('mark:')?c.element.slice(5):'');if(!mark)continue;if(!marks.has(mark))marks.set(mark,[]);if(!c.element.startsWith('mark:'))marks.get(mark).push(c.element);}
 for(const [element,numbers] of marks){const which=numbers.slice(0,5).join(', ')+(numbers.length>5?` +${numbers.length-5} more`:'');
  await addNote(db,{code,element,kind:on?'hold':'release',by,at,body:[on?'⏸ On hold':'▶ Off hold',on?reason:'',which].filter(Boolean).join(' · ')});}}
