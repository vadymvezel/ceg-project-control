// Reads an .xlsx / .xlsm workbook with Node's own zlib (no third-party package): every sheet as rows of cell text.
// Values are what Excel shows last saved (formula results are read from the stored value, not recalculated).
import {inflateRawSync} from 'node:zlib';

const fail=message=>Object.assign(new Error(message),{status:400});
const unescape=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&amp;/g,'&');

// The files inside the zip, by name. Only stored (0) and deflated (8) entries, which is all Excel writes.
export function unzip(buf){
 if(!Buffer.isBuffer(buf)||buf.length<22)throw fail('That is not an Excel file.');
 if(buf.readUInt32LE(0)!==0x04034b50)throw fail(buf.readUInt32LE(0)===0xe011cfd0?'This is an old .xls workbook. Save it as .xlsx in Excel and add it again.':'That is not an Excel .xlsx / .xlsm file.');
 const from=Math.max(0,buf.length-65557);let eocd=-1;for(let i=buf.length-22;i>=from;i--)if(buf.readUInt32LE(i)===0x06054b50){eocd=i;break;}
 if(eocd<0)throw fail('The Excel file is damaged (no zip directory).');
 const count=buf.readUInt16LE(eocd+10);let p=buf.readUInt32LE(eocd+16);const files=new Map();
 for(let i=0;i<count;i++){
  if(buf.readUInt32LE(p)!==0x02014b50)throw fail('The Excel file is damaged (zip directory).');
  const method=buf.readUInt16LE(p+10),csize=buf.readUInt32LE(p+20),nlen=buf.readUInt16LE(p+28),xlen=buf.readUInt16LE(p+30),clen=buf.readUInt16LE(p+32),local=buf.readUInt32LE(p+42);
  const name=buf.toString('utf8',p+46,p+46+nlen);p+=46+nlen+xlen+clen;
  const start=local+30+buf.readUInt16LE(local+26)+buf.readUInt16LE(local+28),data=buf.subarray(start,start+csize);
  files.set(name,()=>method===0?data:method===8?inflateRawSync(data):(()=>{throw fail('The Excel file uses an unsupported compression.');})());
 }
 return files;
}

const colIndex=ref=>{let n=0;for(const ch of ref.replace(/\d+$/,''))n=n*26+ch.charCodeAt(0)-64;return n-1;};

// [{name, rows:[[text…]…]}] in the workbook's sheet order.
export function readWorkbook(buf){
 const files=unzip(buf),text=name=>{const f=files.get(name);return f?f().toString('utf8'):null;};
 const wb=text('xl/workbook.xml');if(!wb)throw fail('That is not an Excel workbook (no xl/workbook.xml).');
 const rels=text('xl/_rels/workbook.xml.rels')||'',target={};
 for(const m of rels.matchAll(/<Relationship\b[^>]*>/g)){const id=/\bId="([^"]+)"/.exec(m[0])?.[1],t=/\bTarget="([^"]+)"/.exec(m[0])?.[1];if(id&&t)target[id]=t.startsWith('/')?t.slice(1):'xl/'+t.replace(/^\.\//,'');}
 const shared=[...(text('xl/sharedStrings.xml')||'').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m=>unescape([...m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g,'').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join('')));
 const sheets=[];
 for(const m of wb.matchAll(/<sheet\b[^>]*>/g)){
  const name=unescape(/\bname="([^"]*)"/.exec(m[0])?.[1]||''),rid=/\br:id="([^"]+)"/.exec(m[0])?.[1],xml=rid&&target[rid]?text(target[rid]):null;if(!xml)continue;
  const rows=[];
  for(const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)){
   const at=Number(/\br="(\d+)"/.exec(r[1])?.[1]||rows.length+1)-1,row=[];
   for(const c of (r[2]||'').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
    const ref=/\br="([A-Z]+\d+)"/.exec(c[1])?.[1],type=/\bt="([^"]+)"/.exec(c[1])?.[1],inner=c[2]||'';
    const v=/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];let value='';
    if(type==='s')value=shared[Number(v)]??'';else if(type==='inlineStr')value=unescape([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join(''));
    else if(type==='b')value=v==='1'?'TRUE':v==='0'?'FALSE':'';else if(v!=null)value=unescape(v);
    row[ref?colIndex(ref):row.length]=value;
   }
   rows[at]=Array.from(row,x=>x??'');
  }
  sheets.push({name,rows:Array.from(rows,x=>x??[])});
 }
 if(!sheets.length)throw fail('This workbook has no sheets.');
 return sheets;
}
