// Reads and records the audit of a mark in a running CEG One, signed in as the Windows user who runs it (only an Admin
// may record). It can only add an audit: GET /mark-history, POST /audit-record.
//   node scripts/audit.mjs show   --url https://… --code 26545 --mark C52-3076
//   node scripts/audit.mjs record --url https://… --code 26545 --mark C52-3076 --file audit.json
// audit.json: {"after":0,"file":"1-Columns/Drawn/C52-3076.pdf","items":[{"id":7,"ok":true,"reply":""}],"add":[{"text":"…","place":"Title block"}]}
// after = the number of the last check shown (0 = none yet); items = a verdict for every remark that is not closed.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
const {values:o,positionals:[action]}=parseArgs({allowPositionals:true,options:{url:{type:'string'},code:{type:'string'},mark:{type:'string'},file:{type:'string'},insecure:{type:'boolean'}}});
if(!['show','record'].includes(action)||!o.url||!o.code||!o.mark||(action==='record'&&!o.file)){console.error('Usage: node scripts/audit.mjs show|record --url <address> --code <project> --mark <mark> [--file audit.json] [--insecure]');process.exit(2);}
const origin=new URL(o.url).origin;
// curl signs in with Windows (Negotiate), which Node's fetch cannot. The body and the token go in on stdin, not in the
// command line.
const call=(path,data,token)=>{
 const config=[`url = ${JSON.stringify(origin+path)}`,...(data?['header = "Content-Type: application/json"',`header = ${JSON.stringify('Origin: '+origin)}`,`header = ${JSON.stringify('X-CEG-Token: '+token)}`,`data-binary = ${JSON.stringify(JSON.stringify(data))}`]:[])].join('\n');
 const out=execFileSync('curl',['-sS','--negotiate','-u',':',...(o.insecure?['-k']:[]),'-w','\n%{http_code}','-K','-'],{input:config,encoding:'utf8',maxBuffer:5e7}),cut=out.lastIndexOf('\n'),status=Number(out.slice(cut+1));
 let r;try{r=JSON.parse(out.slice(0,cut));}catch{throw Error(`CEG One answered ${status}, not data (is it updating?)`);}
 if(status!==200)throw Error(`${status}: ${r.error}`);return r;};
const show=a=>console.log(JSON.stringify(a,null,1));
try{
 if(action==='show'){const h=call(`/api/element-files/mark-history?code=${encodeURIComponent(o.code)}&mark=${encodeURIComponent(o.mark)}`);
  show({mark:h.mark,category:h.category,controlNos:h.controlNos,status:h.status,pdfs:h.steps.map(s=>`${s.label} ${s.day} ${s.file}`),audit:h.audit});}
 else{const a=JSON.parse(readFileSync(o.file,'utf8')),s=call('/api/state');
  show(call('/api/element-files/audit-record',{after:a.after,file:a.file,items:a.items,add:a.add,code:o.code,mark:o.mark},s.csrf));}
}catch(e){console.error(e.message);process.exit(1);}
