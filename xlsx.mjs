// Reads an .xlsx / .xlsm workbook with Node's own zlib (no third-party package): every sheet as rows of cell text.
// Values are what Excel shows last saved (formula results are read from the stored value, not recalculated).
import {inflateRawSync,deflateRawSync,crc32} from 'node:zlib';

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

// Writes a small .xlsx (the timesheet export): sheets of rows whose cells are plain values or {v, s} with a style name
// below; widths: column widths in characters. Numbers stay numbers, so Excel can add them up.
const STYLES={'':0,b:1,head:2,name:3,code:4,cell:5,num:6,vac:7,oth:8,bnum:9};
const stylesXml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
 +'<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0#"/></numFmts>'
 +'<fonts count="3"><font><sz val="10"/><name val="Times New Roman"/></font><font><b/><sz val="10"/><name val="Times New Roman"/></font><font><sz val="10"/><color rgb="FFC00000"/><name val="Times New Roman"/></font></fonts>'
 +'<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
 +['D9D9D9','DCE6F1','D8E4BC','EFEFEF'].map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')+'</fills>'
 +'<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders>'
 +'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10">'
 +'<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
 +'<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
 +'<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
 +'<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
 +'<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
 +'<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
 +'<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
 +'<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
 +'<xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" wrapText="1"/></xf>'
 +'<xf numFmtId="164" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>'
 +'</cellXfs></styleSheet>';
export function writeWorkbook(sheets){
 const esc=t=>String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
 const col=i=>{let s='';i++;while(i){s=String.fromCharCode(65+(i-1)%26)+s;i=Math.floor((i-1)/26);}return s;};
 const cell=(c,ri,ci)=>{const {v,s}=c&&typeof c==='object'?c:{v:c,s:''},st=STYLES[s||'']||0,ref=`${col(ci)}${ri+1}`,sa=st?` s="${st}"`:'';
  if(v===''||v==null)return st?`<c r="${ref}"${sa}/>`:'';
  return typeof v==='number'?`<c r="${ref}"${sa}><v>${v}</v></c>`:`<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;};
 const sheetXml=s=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  +(s.widths?.length?`<cols>${s.widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols>`:'')
  +`<sheetData>${s.rows.map((r,ri)=>`<row r="${ri+1}">${r.map((c,ci)=>cell(c,ri,ci)).join('')}</row>`).join('')}</sheetData></worksheet>`;
 const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const files={
  '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
   +sheets.map((s,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')+'</Types>',
  '_rels/.rels':`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml':`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${sheets.map((s,i)=>`<sheet name="${esc(String(s.name).slice(0,31))}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s,i)=>`<Relationship Id="rId${i+1}" Type="${R}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length+1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml':stylesXml};
 sheets.forEach((s,i)=>{files[`xl/worksheets/sheet${i+1}.xml`]=sheetXml(s);});
 const locals=[],central=[];let offset=0;
 for(const [name,text] of Object.entries(files)){const raw=Buffer.from(text,'utf8'),data=deflateRawSync(raw),n=Buffer.from(name),crc=crc32(raw);
  const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(0x0800,6);h.writeUInt16LE(8,8);h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(raw.length,22);h.writeUInt16LE(n.length,26);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x0800,8);c.writeUInt16LE(8,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
  locals.push(h,n,data);central.push(c,n);offset+=30+n.length+data.length;}
 const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(central.length/2,8);end.writeUInt16LE(central.length/2,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...locals,cd,end]);
}
