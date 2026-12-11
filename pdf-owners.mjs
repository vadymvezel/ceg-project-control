// Who saved a drawing PDF: the Windows owner of the file on the projects share ("CEG-UKR\OSM"). Only read, never
// changed. A modeller who prints a mark into ~Production owns that PDF; moving it (in CEG One or in Explorer on the same
// share) keeps the owner, copying it makes the copier the owner. Used to show who drew a mark that nobody was assigned.
import {spawn} from 'node:child_process';

// "CEG-UKR\OSM" → "ceg-ukr\osm"; groups and system accounts (BUILTIN\Administrators, NT AUTHORITY\SYSTEM) → "".
export function ownerLogin(owner){
 const m=/^([^\\\s]+)\\([^\\]+)$/.exec(String(owner||'').trim());if(!m)return '';
 if(/^(builtin|nt authority|nt service)$/i.test(m[1])||/^(administrators|system|domain admins|users|everyone)$/i.test(m[2]))return '';
 return `${m[1]}\\${m[2]}`.toLowerCase();
}

// Owners of the files, by full path, read in one PowerShell (the Windows API Node does not have). Off Windows: none.
const script=`[Console]::InputEncoding=[Text.Encoding]::UTF8;[Console]::OutputEncoding=[Text.Encoding]::UTF8;$o=@{};
foreach($p in ([Console]::In.ReadToEnd() -split '\\r?\\n')){if(!$p){continue};try{$o[$p]=[IO.File]::GetAccessControl($p,[Security.AccessControl.AccessControlSections]::Owner).GetOwner([Security.Principal.NTAccount]).Value}catch{}}
$o|ConvertTo-Json -Compress`;
export function powershellOwners(paths,{timeout=120000}={}){
 if(process.platform!=='win32'||!paths.length)return Promise.resolve({});
 return new Promise(done=>{let out='';const ps=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true});
  const timer=setTimeout(()=>ps.kill(),timeout);ps.stdout.setEncoding('utf8');ps.stdout.on('data',d=>out+=d);ps.on('error',()=>{clearTimeout(timer);done({});});
  ps.on('close',()=>{clearTimeout(timer);try{const v=JSON.parse(out.replace(/^﻿/,'')||'{}');done(v&&typeof v==='object'?v:{});}catch{done({});}});
  ps.stdin.end(paths.filter(p=>!/[\r\n]/.test(p)).join('\n'));});
}

// A reader that remembers each file's owner by path and time, so only new or changed PDFs are asked again. The first
// read of a big project may take longer than a page should wait: after `wait` ms what is known so far is returned and
// the rest is there on the next look.
export function createOwnerReader({read=powershellOwners,wait=4000}={}){
 const known=new Map();let running=null;
 return async function owners(files){ // files: [{full, modified}] → {full: "ceg-ukr\\osm" or ""}
  const key=f=>f.full+'|'+(f.modified||'');
  const missing=files.filter(f=>!known.has(key(f)));
  if(missing.length&&!running){running=(async()=>{try{const got=await read(missing.map(f=>f.full));for(const f of missing)known.set(key(f),ownerLogin(got[f.full]));}catch{}finally{running=null;}})();}
  if(running)await Promise.race([running,new Promise(r=>setTimeout(r,wait).unref?.())]);
  return Object.fromEntries(files.filter(f=>known.has(key(f))).map(f=>[f.full,known.get(key(f))]));
 };
}
