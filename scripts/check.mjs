// One command that must pass before any update reaches production (npm run check; also run by GitHub CI):
// 1. every script parses, 2. all tests pass, 3. no private data or real-looking secret is tracked by git,
// 4. dependencies have no known vulnerabilities (the app currently has none: it uses only Node's built-in modules).
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url)),problems=[];
const step=(name,fn)=>{process.stdout.write(`• ${name} … `);try{const note=fn();console.log(note||'ok');}catch(e){console.log('FAILED');problems.push(`${name}: ${e.message}`);}};
const walk=dir=>readdirSync(dir).flatMap(n=>{const p=join(dir,n);if(['node_modules','data','.git'].includes(n))return [];return statSync(p).isDirectory()?walk(p):[p];});
const sources=walk(root).filter(f=>/\.(mjs|js)$/.test(f));
step(`Syntax of ${sources.length} scripts`,()=>{const bad=sources.filter(f=>spawnSync(process.execPath,['--check',f]).status!==0).map(f=>relative(root,f));if(bad.length)throw Error(bad.join(', '));});
// The same tests run twice: on SQLite (today's single PC) and on PostgreSQL (PGlite, as on the server).
// A file pattern, not the folder: Node 24 reads "tests/" as one file and fails.
for(const [name,db] of [['Tests on SQLite',''],['Tests on PostgreSQL','pglite']])step(name,()=>{const r=spawnSync(process.execPath,['--test','tests/*.test.mjs'],{cwd:root,encoding:'utf8',env:{...process.env,CEG_TEST_DB:db}});const summary=(r.stdout.match(/^ℹ (tests|pass|fail) \d+/gm)||[]).join(', ').replace(/ℹ /g,'');if(r.status!==0){console.log('\n'+r.stdout.split('\n').filter(l=>/not ok|Error|actual|expected/.test(l)).slice(0,20).join('\n'));throw Error(summary||'tests did not run');}return summary;});
step('No private files or secrets in git',()=>{
 let tracked;try{tracked=execFileSync('git',['ls-files'],{cwd:root,encoding:'utf8'}).split('\n').filter(Boolean);}catch{return 'skipped (no git)';}
 const privateFiles=tracked.filter(f=>/^data\/|config\.local\.json$|\.dpapi$|\.sqlite(-wal|-shm)?$|(^|\/)\.env(\.|$)/.test(f));if(privateFiles.length)throw Error('tracked: '+privateFiles.join(', '));
 // Zoho tokens look like 1000.<32 hex>.<32 hex>; GitHub tokens start with ghp_/github_pat_; private keys have a PEM header.
 const pattern=/1000\.[0-9a-f]{32}\.[0-9a-f]{32}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|sk-[A-Za-z0-9]{32,}/;
 const hits=tracked.filter(f=>existsSync(join(root,f))&&statSync(join(root,f)).size<2e6&&pattern.test(readFileSync(join(root,f),'utf8'))).filter(f=>f!=='scripts/check.mjs');
 if(hits.length)throw Error('possible secret in '+hits.join(', '));
});
step('Dependency vulnerabilities',()=>{
 const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8')),deps={...pkg.dependencies,...pkg.devDependencies};
 if(!Object.keys(deps).length)return 'none (no third-party packages)';
 const r=spawnSync(process.platform==='win32'?'npm.cmd':'npm',['audit','--audit-level=high'],{cwd:root,encoding:'utf8',shell:process.platform==='win32'});
 if(r.status!==0)throw Error(r.stdout.split('\n').slice(-8).join(' '));
});
if(problems.length){console.error('\nCheck failed:\n- '+problems.join('\n- '));process.exit(1);}
console.log('\nAll checks passed.');
