import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync,unlinkSync} from 'node:fs';
import {dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';

export function windowsProtect(text,unprotect=false){
 if(process.platform!=='win32')throw new Error('Secure credentials require Windows on this computer.');
 const script=`Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd(); ${unprotect?"$b=[Convert]::FromBase64String($s); $v=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Text.Encoding]::UTF8.GetString($v))":"$b=[Text.Encoding]::UTF8.GetBytes($s); $v=[Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($v))"}`;
 try{return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{input:text,encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:15000}).trim();}
 catch{throw new Error('Windows could not unlock the saved credentials. Use the same Windows account or reconnect Zoho.');}
}

export function atomicWrite(file,text){
 mkdirSync(dirname(file),{recursive:true});const temporary=file+'.'+randomUUID()+'.tmp';
 try{writeFileSync(temporary,text,{mode:0o600});renameSync(temporary,file);}finally{if(existsSync(temporary))unlinkSync(temporary);}
}

// Which database this environment uses: CEG_DATABASE_URL, else the encrypted <dataDir>/database-url.dpapi
// (written by scripts/set-database-url.mjs), else the SQLite file. The URL holds a password, so it never goes in source.
export function databaseTarget({dataDir,sqliteFile,env=process.env,crypt=windowsProtect}){
 if(env.CEG_DATABASE_URL)return env.CEG_DATABASE_URL;
 const file=dataDir+'/database-url.dpapi';
 if(existsSync(file))return protectedStore(file,crypt).read()?.url||sqliteFile;
 return sqliteFile;
}

export function protectedStore(file,crypt=windowsProtect){
 return {
  read(){return existsSync(file)?JSON.parse(crypt(readFileSync(file,'utf8'),true)):null;},
  write(value){atomicWrite(file,crypt(JSON.stringify(value)));},
  remove(){if(existsSync(file))unlinkSync(file);}
 };
}
