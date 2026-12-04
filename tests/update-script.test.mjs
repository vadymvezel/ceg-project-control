// update.ps1 must never start production as the person running the update: without the CEG One service (or the
// scheduled task on the director's PC) it stops with an error before anything is stopped, copied or switched.
// Runs in a throwaway clone; skipped where a real service or task exists, so it can never touch a running production.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const repo=fileURLToPath(new URL('..',import.meta.url));
const ps=args=>spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',...args],{encoding:'utf8',windowsHide:true,timeout:120000});
const realApp=()=>ps(['-Command',"if((Get-Service -Name CEGOne -ErrorAction SilentlyContinue) -or (Get-Service -DisplayName 'CEG One' -ErrorAction SilentlyContinue)){'yes'}else{'no'}"]).stdout.trim()==='yes';

test('update.ps1 refuses production without the service, before changing anything',{skip:process.platform!=='win32'||realApp()?'needs Windows and no installed CEG One service':false},()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceg-update-')),clone=join(dir,'app');
 const git=(...args)=>{const r=spawnSync('git',['-c','user.name=test','-c','user.email=test@example.invalid',...args],{cwd:clone,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 try{
  assert.equal(spawnSync('git',['clone','--quiet',repo,clone],{encoding:'utf8'}).status,0);
  // The working copy of update.ps1 (what is being tested), committed in the clone so the folder is clean.
  copyFileSync(join(repo,'update.ps1'),join(clone,'update.ps1'));git('add','update.ps1');git('commit','--quiet','--allow-empty','-m','test');
  const head=git('rev-parse','HEAD');
  const r=ps(['-File',join(clone,'update.ps1'),'-Ref','HEAD~1','-ServiceName','CEGOneMissingForTest','-TaskName','CEG One missing task for test']);
  assert.notEqual(r.status,0);
  assert.match(r.stdout+r.stderr,/Neither the Windows service/);
  assert.equal(git('rev-parse','HEAD'),head,'the code was not switched');
  assert.doesNotMatch(r.stdout,/Database copy:/,'no database copy was made');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
