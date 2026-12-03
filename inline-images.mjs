import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {basename,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {grantedScopes} from './zoho.mjs';

export const MAX_IMAGE_BYTES=20*1024*1024;
const fail=(message,code='ZOHO_IMAGE_ERROR')=>Object.assign(new Error(message),{code});
export const escapeHtml=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const decodeEntities=value=>String(value).replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,entity=>{
 const named={'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>'};if(named[entity.toLowerCase()])return named[entity.toLowerCase()];const code=entity[2].toLowerCase()==='x'?parseInt(entity.slice(3,-1),16):Number(entity.slice(2,-1));return code>=0&&code<=0x10ffff?String.fromCodePoint(code):entity;
});
const parseJson=text=>JSON.parse(text,(key,value,context)=>typeof value==='number'&&!Number.isSafeInteger(value)&&/(?:^|_)id$/.test(key)?context?.source||String(value):value);
export function imageType(bytes){
 const b=Buffer.from(bytes);
 if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {mime:'image/png',ext:'.png'};
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return {mime:'image/jpeg',ext:'.jpg'};
 if(/^GIF8[79]a/.test(b.subarray(0,6).toString('ascii')))return {mime:'image/gif',ext:'.gif'};
 if(b.length>=12&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return {mime:'image/webp',ext:'.webp'};
 if(b.length>=14&&b.subarray(0,2).toString()==='BM')return {mime:'image/bmp',ext:'.bmp'};
 if(b.length>=4&&['49492a00','4d4d002a'].includes(b.subarray(0,4).toString('hex')))return {mime:'image/tiff',ext:'.tiff'};
 throw fail('The response/file is not a supported image (PNG, JPEG, GIF, WebP, BMP or TIFF).');
}
export function inlineUrl(value,origin,api=false){
 const home=new URL(origin);const url=new URL(decodeEntities(value),home);
 if(url.protocol!=='https:'||url.origin!==home.origin||url.username||url.password||!/^\/viewInlineAttachment(?:ForApi)?\/image$/.test(url.pathname))throw fail('Use an inline image URL from the same Zoho data center.');
 const file=url.searchParams.get('file');if(!file?.startsWith('projects-')||file.length>4096||/[\u0000-\u001f]/.test(file))throw fail('The inline image file key is missing or invalid.');
 const result=new URL(api?'/viewInlineAttachmentForApi/image':'/viewInlineAttachment/image',home);result.searchParams.set('file',file);return result.href;
}
export function extractInlineImages(html,origin){
 const images=new Map();const tags=String(html||'').match(/<img\b[^>]*>/gi)||[];
 for(const tag of tags){const src=tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);if(!src)continue;try{const url=inlineUrl(src[1]??src[2]??src[3],origin);images.set(new URL(url).searchParams.get('file'),{url});}catch{/* Other embedded image sources are outside this API. */}}
 return [...images.values()];
}
export function commentHtml(text,images,origin){
 if(!Array.isArray(images)||!images.length)throw fail('At least one uploaded image is required.');
 const body=String(text||'').split(/\r?\n\r?\n/).filter(Boolean).map(p=>'<p>'+escapeHtml(p).replace(/\r?\n/g,'<br>')+'</p>').join('');
 return body+images.map(i=>'<p><img src="'+escapeHtml(inlineUrl(i.url,origin))+'" alt="'+escapeHtml(i.name||'Image')+'" style="max-width:100%"></p>').join('');
}
export function uploadedImage(data,origin){
 const payload=data.data||data,item=Array.isArray(payload)?payload[0]:payload,attachment=item?.['inline-attachments']||item?.inline_attachment||item,image=Array.isArray(attachment)?attachment[0]:attachment;
 if(!image?.url)throw fail('Zoho did not return an inline image URL. Response fields: '+Object.keys(item||{}).join(',')+'.');
 return {file_id:image.file_id===undefined?null:String(image.file_id),name:image.name||'Image',content_type:image.content_type||null,url:inlineUrl(image.url,origin),download_url:inlineUrl(image.url,origin,true)};
}
export class InlineImages {
 constructor(zoho,{maxBytes=MAX_IMAGE_BYTES}={}){this.zoho=zoho;this.origin=new URL(zoho.base).origin;this.maxBytes=maxBytes;}
 requireScope(scope){if(!grantedScopes(this.zoho.tokens).includes(scope))throw fail('Enable images in the local Zoho connection and authorize the additional access ('+scope+').','ZOHO_IMAGE_AUTH_REQUIRED');}
 async request(url,{method='GET',body,scope,retry=true}={}){
  const target=new URL(url);if(target.origin!==this.origin||target.protocol!=='https:')throw fail('Refusing to send Zoho authorization outside its configured data center.');
  if(!this.zoho.tokens?.access_token||!this.zoho.tokens.expiresAt||Date.now()>this.zoho.tokens.expiresAt-60000)await this.zoho.refresh();
  if(scope)this.requireScope(scope);
  let response;try{response=await this.zoho.fetcher(target,{method,body,headers:{Authorization:'Zoho-oauthtoken '+this.zoho.tokens.access_token},redirect:'manual',signal:AbortSignal.timeout(60000)});}catch{throw fail(method==='GET'?'Zoho image download failed. Retry after checking the connection.':'The image upload result is unknown. Check recent upload receipts before retrying.','ZOHO_IMAGE_NETWORK_ERROR');}
  if(response.status>=300&&response.status<400)throw fail('Zoho redirected the image request. Authorization was not forwarded.');
  if(!response.ok){const problem=await response.json().catch(()=>({}));const title=String(problem.error?.title||problem.error?.code||problem.code||'');
   if(/SCOPE|PERMISSION|ACCESS_DENIED/i.test(title)||response.status===403)throw fail('Zoho requires additional image access. Enable images and authorize again.','ZOHO_IMAGE_AUTH_REQUIRED');
   if(response.status===401&&retry){await this.zoho.refresh();return this.request(url,{method,body,scope,retry:false});}
   if(response.status===429)throw fail('Zoho request limit reached. Retry after its cooldown.','ZOHO_RATE_LIMIT');
   throw fail('Zoho image API returned HTTP '+response.status+'.');
  }
  return response;
 }
 async upload(file,{responseFile}={}){
  const info=await stat(file);if(!info.isFile()||info.size===0||info.size>this.maxBytes)throw fail('Choose a nonempty image of at most '+Math.floor(this.maxBytes/1024/1024)+' MB.');
  const bytes=await readFile(file);if(bytes.length>this.maxBytes)throw fail('Image exceeds the size limit.');const type=imageType(bytes),name=basename(file);
  const form=new FormData();form.append('img_file',new Blob([bytes],{type:type.mime}),name);
  const portal=String(this.zoho.tokens?.portalId||this.zoho.c.portalId||'');if(!/^\d+$/.test(portal))throw fail('Verify the CEG portal in the local Zoho connection first.');
  const response=await this.request(this.zoho.base+'/portal/'+portal+'/inline-attachments',{method:'POST',body:form,scope:'ZohoProjects.portals.CREATE'});
  const text=await response.text();if(responseFile){await mkdir(dirname(responseFile),{recursive:true});await writeFile(responseFile,text,{flag:'wx'});}
  const image=uploadedImage(parseJson(text),this.origin);
  return {...image,content_type:image.content_type||type.mime,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),uploaded_at:new Date().toISOString()};
 }
 async download(url,file){
  const response=await this.request(inlineUrl(url,this.origin,true),{scope:'ZohoProjects.documents.READ'});
  if(Number(response.headers.get('content-length')||0)>this.maxBytes)throw fail('Downloaded image exceeds the size limit.');
  const parts=[];let size=0;const reader=response.body.getReader();try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>this.maxBytes)throw fail('Downloaded image exceeds the size limit.');parts.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  const bytes=Buffer.concat(parts),type=imageType(bytes);await mkdir(dirname(file),{recursive:true});await writeFile(file,bytes,{flag:'wx'});
  return {path:file,bytes:bytes.length,content_type:type.mime,sha256:createHash('sha256').update(bytes).digest('hex'),url:inlineUrl(url,this.origin),downloaded_at:new Date().toISOString()};
 }
 async recordImages({projectId,kind,recordId,comments=true}){
  if(!/^\d+$/.test(String(projectId))||!/^\d+$/.test(String(recordId))||!['task','issue'].includes(kind))throw fail('Specify a numeric project ID and task or issue ID.');
  const portal=String(this.zoho.tokens?.portalId||this.zoho.c.portalId||'');if(!/^\d+$/.test(portal))throw fail('Verify the portal first.');
  const endpoint=this.zoho.base+`/portal/${portal}/projects/${projectId}/${kind==='task'?'tasks':'issues'}/${recordId}`;
  const scope=kind==='task'?'ZohoProjects.tasks.READ':'ZohoProjects.bugs.READ';const get=async url=>parseJson(await (await this.request(url,{scope})).text());
  const data=await get(endpoint),payload=data.data||data,record=Array.isArray(payload)?payload[0]:payload.task||payload.issue||payload.tasks?.[0]||payload.issues?.[0]||payload.result?.[0]||payload;
  if(!record||String(record.id)!==String(recordId))throw fail('Zoho did not return the requested task/issue record.');
  const found=extractInlineImages(record.description||'',this.origin).map(image=>({...image,source:'description'}));
  if(comments){let previous=null;for(let page=1;page<=1000;page++){
   const d=await get(endpoint+'/comments?page='+page+'&per_page=100');const rows=Array.isArray(d)?d:d.comments||d.result||[];if(!Array.isArray(rows))throw fail('Unexpected comment response.');
   const signature=rows.map(c=>c.id).join(',');if(rows.length&&signature===previous)throw fail('Repeated comment page; download stopped.');previous=signature;
   for(const c of rows)for(const image of extractInlineImages(c.comment||c.content||'',this.origin))found.push({...image,source:'comment',comment_id:String(c.id)});
   if(d.page_info?.has_next_page===false||(!d.page_info&&rows.length<100))break;if(page===1000)throw fail('Comment pagination limit reached.');
  }}
  return {project_id:String(projectId),kind,record_id:String(recordId),record_name:record.name||record.title||null,images:found};
 }
}
