// Reading Zoho Cliq, only to move old conversations into CEG One Chat (Admin → Chat → a project → Import from Zoho Cliq).
// Read-only by design: the Cliq scopes asked for are READ scopes, and this module only sends GET requests.
// A read makes a bundle (channels, people, messages, pictures and files) that is kept in the data folder and can be
// downloaded, so the same bundle can be imported into development first and into production after it was checked.
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {grantedScopes,cliqScopes} from './zoho.mjs';

const fail=(message,status=400,code)=>Object.assign(new Error(message),{status,code});
const MAX_FILE=10*1024*1024,MAX_IMAGE=1000*1024;
// Cliq's limits (per user and minute): messages 15, files 20, channels 30. Stay under them.
const SPACING={messages:4500,files:3500,channels:2500};

// Cliq text → plain chat text: {@id} mentions become @handle of the matched person (else @Name), Cliq's markdown escapes
// are removed and a few common :emoji: codes become emoji.
const emoji={smile:'🙂',slightly_smiling_face:'🙂',grinning:'😀',laughing:'😆',joy:'😂',wink:'😉',thumbsup:'👍','+1':'👍',thumbsdown:'👎',ok_hand:'👌',pray:'🙏',clap:'👏',heart:'❤️',fire:'🔥',white_check_mark:'✅',heavy_check_mark:'✔️',x:'❌',warning:'⚠️',eyes:'👀',thinking:'🤔',muscle:'💪',tada:'🎉',rocket:'🚀',sweat_smile:'😅',neutral_face:'😐',confused:'😕',cry:'😢',sunglasses:'😎'};
export function cliqText(raw,{mentions={},handleOf=()=>null}={}){
 let t=String(raw??'');
 t=t.replace(/\{@([A-Za-z0-9_.-]+)\}/g,(m,id)=>{const h=handleOf(id);if(h)return '@'+h;const n=mentions[id]?.name;return n?'@'+n:'@'+id;});
 t=t.replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g,'$1');
 t=t.replace(/:([a-z0-9_+-]+):/g,(m,k)=>emoji[k]||m);
 return t.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}

// A Cliq person → a CEG One person: the same e-mail, the same name (also the one shown in Chat), or the Windows login
// made of "O" and the initials of the first and last name (OVV = Vadym Vezel). null when nothing matches for sure.
export function guessPerson(c,people){
 const low=s=>String(s||'').trim().toLowerCase(),email=low(c.email),name=low(c.name);
 const by=f=>people.filter(f);
 let hit=email?by(p=>low(p.email)===email):[];if(hit.length===1)return {id:hit[0].id,why:'e-mail'};
 hit=by(p=>low(p.name)===name||low(p.display_name)===name);if(hit.length===1)return {id:hit[0].id,why:'name'};
 const parts=name.split(/\s+/).filter(Boolean);
 if(parts.length>=2){const login=('o'+parts[0][0]+parts.at(-1)[0]).toLowerCase();hit=by(p=>{const a=low(p.account).replace(/^.*\\/,'');return a===login||low(p.id)===login;});if(hit.length===1)return {id:hit[0].id,why:'login '+login.toUpperCase()};}
 return null;
}

export class CliqReader{
 constructor(zoho,{wait=ms=>new Promise(r=>setTimeout(r,ms)),spacing=SPACING}={}){this.zoho=zoho;this.wait=wait;this.spacing=spacing;this.next={};
  const region=zoho.c?.region||'eu';this.base=region==='ca'?'https://cliq.zohocloud.ca/api/v2':`https://cliq.zoho.${region}/api/v2`;}
 authorized(){const have=grantedScopes(this.zoho.tokens);return cliqScopes.every(s=>have.includes(s));}
 async get(path,params={},kind='channels',retry=true){
  if(!this.authorized())throw fail('Allow CEG One to read Zoho Cliq first (Zoho connection → Allow reading Cliq).',403,'CLIQ_AUTH_REQUIRED');
  const at=Math.max(Date.now(),this.next[kind]||0);this.next[kind]=at+(this.spacing[kind]||0);if(at>Date.now())await this.wait(at-Date.now());
  if(!this.zoho.tokens?.access_token||!this.zoho.tokens.expiresAt||Date.now()>this.zoho.tokens.expiresAt-60000)await this.zoho.refresh();
  const u=new URL(this.base+path);for(const [k,v] of Object.entries(params))if(v!==undefined&&v!==null&&v!=='')u.searchParams.set(k,String(v));
  const r=await this.zoho.fetcher(u,{method:'GET',headers:{Authorization:'Zoho-oauthtoken '+this.zoho.tokens.access_token},redirect:'manual',signal:AbortSignal.timeout(60000)});
  if(r.status===401&&retry){await this.zoho.refresh();return this.get(path,params,kind,false);}
  if(r.status===429)throw fail('Zoho Cliq request limit reached. Wait 10 minutes and read again.',429,'CLIQ_RATE_LIMIT');
  if(r.status===403)throw fail('Zoho Cliq refused the read. Allow reading Cliq again in the Zoho connection.',403,'CLIQ_AUTH_REQUIRED');
  if(!r.ok)throw fail('Zoho Cliq returned HTTP '+r.status+' for '+path.split('/')[1]+'.',502);
  return r;
 }
 async json(path,params,kind){const r=await this.get(path,params,kind);return r.json();}
 async channels(name){const d=await this.json('/channels',{name,limit:100},'channels');
  return (d.channels||[]).map(c=>({id:String(c.channel_id),chatId:String(c.chat_id),name:String(c.name||'').replace(/^#/,''),team:Object.values(c.teams||{})[0]||'',messages:Number(c.total_message_count)||0,members:Number(c.participant_count)||0}));}
 async members(channelId){const d=await this.json('/channels/'+encodeURIComponent(channelId)+'/members',{},'channels');return (d.members||[]).map(m=>({id:String(m.user_id),name:String(m.name||''),email:String(m.email_id||'')}));}
 // All messages of a chat, oldest first, without duplicates.
 async messages(chatId){
  const out=new Map();let from=0;
  for(let page=0;page<200;page++){
   const d=await this.json('/chats/'+encodeURIComponent(chatId)+'/messages',{limit:100,fromtime:from||undefined},'messages');const rows=d.data||[];
   let newest=from,fresh=0;for(const m of rows){if(!out.has(m.id)){out.set(m.id,m);fresh++;}newest=Math.max(newest,Number(m.time)||0);}
   if(rows.length<100||!fresh||newest<=from)break;from=newest+1;
  }
  return [...out.values()].sort((a,b)=>Number(a.time)-Number(b.time));
 }
 async file(id){const r=await this.get('/files/'+encodeURIComponent(id),{},'files');const buf=Buffer.from(await r.arrayBuffer());return {bytes:buf,type:String(r.headers.get('content-type')||'').split(';')[0]};}
}

// One message → what Chat stores. Skips events (joins, renames) and anything without text, picture or file.
export function messageOf(m){
 const c=m.content||{},type=String(m.type||'');
 if(!['text','file','attachment'].includes(type)&&!c.text&&!c.file)return null;
 const file=c.file?{id:String(c.file.id||''),name:String(c.file.name||'file'),type:String(c.file.type||''),size:Number(c.file.dimensions?.size)||0}:null;
 const text=String(c.text??c.comment??'');if(!text.trim()&&!file)return null;
 return {id:String(m.id),time:Number(m.time),sender:{id:String(m.sender?.id||''),name:String(m.sender?.name||'')},text,mentions:m.mentions||{},file};
}

// Reads the chosen channels into a bundle file in <dataDir>/cliq. progress(text) tells the screen what is happening.
export async function readBundle(reader,channelIds,{dir,progress=()=>{}}){
 const all=await reader.channels(),chosen=channelIds.map(id=>all.find(c=>c.id===String(id))||null);
 if(!chosen.length||chosen.some(c=>!c))throw fail('Choose Cliq channels from the list.');
 const people=new Map(),bundle={source:'zoho-cliq',readAt:new Date().toISOString(),channels:[],people:[]};
 for(const ch of chosen){
  progress(`Reading #${ch.name}: people`);for(const p of await reader.members(ch.id))people.set(p.id,p);
  progress(`Reading #${ch.name}: messages`);const raw=await reader.messages(ch.chatId),messages=[];
  for(const m of raw){const x=messageOf(m);if(!x)continue;if(x.sender.id&&!people.has(x.sender.id))people.set(x.sender.id,{id:x.sender.id,name:x.sender.name,email:''});messages.push(x);}
  let n=0;const files=messages.filter(x=>x.file?.id);
  for(const x of files){n++;progress(`Reading #${ch.name}: file ${n} of ${files.length}`);
   if(x.file.size>MAX_FILE){x.file.skipped='larger than 10 MB';continue;}
   try{const f=await reader.file(x.file.id);if(f.bytes.length>MAX_FILE){x.file.skipped='larger than 10 MB';continue;}x.file.type=x.file.type||f.type;x.file.size=f.bytes.length;x.file.data=f.bytes.toString('base64');}
   catch(e){if(e.code==='CLIQ_RATE_LIMIT'||e.code==='CLIQ_AUTH_REQUIRED')throw e;x.file.skipped=e.message;}}
  bundle.channels.push({...ch,messages});
 }
 bundle.people=[...people.values()];
 await mkdir(dir,{recursive:true});const id=new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomBytes(3).toString('hex');
 await writeFile(join(dir,id+'.json'),JSON.stringify(bundle));return {id,...summary(bundle)};
}
export function summary(b){
 const count=new Map();for(const ch of b.channels)for(const m of ch.messages)count.set(m.sender.id,(count.get(m.sender.id)||0)+1);
 return {readAt:b.readAt,channels:b.channels.map(c=>({id:c.id,name:c.name,team:c.team,messages:c.messages.length,files:c.messages.filter(m=>m.file).length,skipped:c.messages.filter(m=>m.file?.skipped).length,from:c.messages[0]?.time||null,to:c.messages.at(-1)?.time||null})),
  people:b.people.map(p=>({...p,messages:count.get(p.id)||0}))};
}
const bundleId=id=>{const s=String(id||'');if(!/^[\w-]{10,80}$/.test(s))throw fail('Unknown bundle');return s;};
export async function loadBundle(dir,id){try{return JSON.parse(await readFile(join(dir,bundleId(id)+'.json'),'utf8'));}catch(e){if(e.status)throw e;throw fail('Bundle not found',404);}}
export async function saveUploaded(dir,bundle){
 if(bundle?.source!=='zoho-cliq'||!Array.isArray(bundle.channels)||!Array.isArray(bundle.people))throw fail('This is not a Zoho Cliq bundle from CEG One.');
 await mkdir(dir,{recursive:true});const id=new Date().toISOString().replace(/[:.]/g,'-')+'-up-'+randomBytes(3).toString('hex');await writeFile(join(dir,id+'.json'),JSON.stringify(bundle));return {id,...summary(bundle)};
}
export async function listBundles(dir){try{return (await readdir(dir)).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).sort().reverse();}catch{return [];}}

// The rows to import into one CEG One channel: authors mapped, text converted, pictures as the message image (≤ 1 MB),
// other files (and bigger pictures) as attachments. Each keeps its Cliq id in source, so a second import skips it.
export function importRows(channel,peopleMap,handleOf){
 const rows=[],missing=new Set();
 for(const m of channel.messages){
  const author=peopleMap[m.sender.id];if(!author){missing.add(m.sender.name||m.sender.id);continue;}
  let body=cliqText(m.text,{mentions:m.mentions,handleOf:id=>{const p=peopleMap[id];return p?handleOf(p):null;}});
  let image=null,files=[];
  if(m.file){
   if(m.file.data){const t=m.file.type.toLowerCase(),size=m.file.size||Math.floor(m.file.data.length*3/4);
    if(/^image\/(png|jpeg|webp|gif)$/.test(t)&&size<=MAX_IMAGE)image=`data:${t};base64,${m.file.data}`;
    else files.push({name:m.file.name,type:t||'application/octet-stream',size,data:m.file.data});}
   else body=(body?body+'\n':'')+`📎 ${m.file.name} (stayed in Cliq${m.file.skipped?': '+m.file.skipped:''})`;
  }
  rows.push({source:'cliq:'+m.id,author,created_at:new Date(m.time).toISOString(),body,image,files});
 }
 return {rows,missing:[...missing]};
}
