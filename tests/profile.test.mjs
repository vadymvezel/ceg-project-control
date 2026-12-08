// Profile: each person's photo and chat status (Available, Away, Busy, Do not disturb, Invisible, own text), "last seen"
// and Idle; the app manifest carries its icons so the shortcut does not get the letter C.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore} from './fixtures.mjs';
import {createPeople,presenceOf,ONLINE_MS,AVATAR_MAX} from '../people.mjs';
import {requiredRole} from '../auth.mjs';
import {buildManifest} from '../manifest.mjs';

const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(40,1)]);
const dataUrl=(bytes,type='png')=>`data:image/${type};base64,${bytes.toString('base64')}`;

test('a person sets and removes their own photo; only real PNG, JPEG or WebP, not too large',async()=>{
 const s=await newStore(),people=createPeople(s),me=await people.ensure({account:'w:olena',name:'Olena Kovalenko'});
 assert.equal(me.avatar,null);
 const r=await people.setAvatar(me.id,dataUrl(png));assert.ok(r.avatar);
 const a=await people.avatar(me.id);assert.equal(a.type,'image/png');assert.deepEqual(a.bytes,png);
 assert.equal((await people.list()).find(p=>p.id===me.id).avatar,r.avatar,'lists carry the version, not the picture');
 assert.equal('avatar' in (await s.db.get('SELECT * FROM people WHERE id=?',me.id)),true);
 await assert.rejects(people.setAvatar(me.id,dataUrl(Buffer.from('<svg onload=alert(1)>'),'png')),/not a PNG/,'the bytes are checked, not the name');
 await assert.rejects(people.setAvatar(me.id,'data:image/svg+xml;base64,PHN2Zz4='),/PNG, JPEG or WebP/);
 await assert.rejects(people.setAvatar(me.id,dataUrl(Buffer.concat([png,Buffer.alloc(AVATAR_MAX)]))),/too large/);
 await people.setAvatar(me.id,null);assert.equal(await people.avatar(me.id),null);assert.equal((await people.get(me.id)).avatar,null);
 const log=(await s.db.all("SELECT message FROM events WHERE kind='people' ORDER BY id")).map(r=>r.message);
 assert.deepEqual(log,['Olena Kovalenko changed their profile photo','Olena Kovalenko removed their profile photo']);
});

test('status: chosen by the person, Idle without input, last seen when the app is closed, Invisible looks offline',async()=>{
 const s=await newStore(),people=createPeople(s),me=await people.ensure({account:'w:ivan',name:'Ivan Petrenko'});
 assert.equal((await people.get(me.id)).presence.state,'offline','never seen');
 await people.beat(me.id,true);assert.equal((await people.get(me.id)).presence.state,'available');
 await people.beat(me.id,false);assert.equal((await people.get(me.id)).presence.state,'idle','no mouse or keyboard for 5 min');
 await people.setStatus(me.id,{status:'busy',text:'  On site\nuntil 15:00 '});
 assert.deepEqual((await people.get(me.id)).presence,{...(await people.get(me.id)).presence,state:'busy',text:'On site until 15:00'});
 assert.deepEqual(await people.myStatus(me.id),{status:'busy',statusText:'On site until 15:00'});
 await people.setStatus(me.id,{status:'invisible'});
 assert.deepEqual((await people.get(me.id)).presence,{state:'offline',text:'',seen:null},'others see nothing');
 assert.equal((await people.myStatus(me.id)).status,'invisible','the person still sees their choice');
 await assert.rejects(people.setStatus(me.id,{status:'gone'}),/Unknown status/);
 assert.ok((await s.db.get('SELECT last_seen FROM people WHERE id=?',me.id)).last_seen,'last seen is kept for after a restart');
 const now=Date.parse('2026-12-08T12:00:00Z');
 assert.equal(presenceOf({seen:'2026-12-08T11:00:00Z'},now).state,'offline');
 assert.equal(presenceOf({seen:'2026-12-08T11:00:00Z'},now).seen,'2026-12-08T11:00:00.000Z','last seen an hour ago');
 assert.equal(presenceOf({status:'dnd',beat:{seen:now-ONLINE_MS+1000,active:true}},now).state,'dnd');
 assert.equal(presenceOf({status:'away',beat:{seen:now-ONLINE_MS-1,active:true}},now).state,'offline','away but the app is closed');
});

test('every role keeps its own photo and status',()=>{
 for(const p of ['/api/profile/avatar','/api/profile/status','/api/profile/presence'])assert.equal(requiredRole('POST',p),'Viewer',p);
});

test('the manifest carries its PNG icons, so a shortcut gets the CEG One icon behind the Windows sign-in',()=>{
 const m=JSON.parse(buildManifest(new URL('../public',import.meta.url).pathname.replace(/^\/([A-Z]:)/i,'$1')));
 const pngs=m.icons.filter(i=>i.type==='image/png');
 assert.deepEqual(pngs.map(i=>i.sizes),['192x192','512x512']);
 for(const i of pngs)assert.match(i.src,/^data:image\/png;base64,iVBORw0KGgo/);
 assert.equal(m.name,'CEG One');
});
