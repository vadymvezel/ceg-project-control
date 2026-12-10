// Settings each person keeps for themself, such as how Project overview is sorted and filtered. They are not project
// data, so they are not written to the events log. One JSON value per person and key, at most 16 KB.
import {cleanOrder} from './public/chat-order.js';
// overview: Project overview's view; chatOrder: the order of the Channels tab of Chat (public/chat-order.js).
const KEYS=new Set(['overview','chatOrder']),MAX=16384;
const bad=message=>Object.assign(Error(message),{status:400});

export function createPrefs(store){
 const {db}=store;
 return {
  // Every setting of one person: {overview:{…}}. A value that cannot be read is left out.
  async get(user){
   const out={};
   for(const r of await db.all('SELECT pref_key,json FROM user_prefs WHERE "user"=? ORDER BY pref_key',String(user))){try{out[r.pref_key]=JSON.parse(r.json);}catch{}}
   return out;
  },
  async set(user,key,value){
   if(!KEYS.has(key))throw bad('Unknown setting.');
   if(key==='chatOrder'){try{value=cleanOrder(value);}catch(e){throw bad(e.message);}}
   const json=JSON.stringify(value??null);if(json.length>MAX)throw bad('These settings are too large to keep.');
   await db.run('INSERT INTO user_prefs("user",pref_key,json,updated_at) VALUES(?,?,?,?) ON CONFLICT("user",pref_key) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at',String(user),key,json,new Date().toISOString());
   return {key,saved:true};
  }
 };
}
