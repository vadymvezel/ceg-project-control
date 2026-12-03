import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {InlineImages,inlineUrl,extractInlineImages,commentHtml} from '../inline-images.mjs';
import {Zoho,imageScopes,scopes} from '../zoho.mjs';
const origin='https://projects.zoho.eu',url=origin+'/viewInlineAttachment/image?file=projects-test-image';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1UAAAAASUVORK5CYII=','base64');
function adapter(fetcher,scope=imageScopes.join(' ')){return new Zoho({region:'eu',portalId:'123'},{access_token:'private-access',refresh_token:'private-refresh',expiresAt:Date.now()+3600000,scope},()=>{},fetcher);}

test('image URL handling accepts Zoho HTML sources and keeps credentials in the EU data center',()=>{
 assert.equal(inlineUrl('viewInlineAttachment/image?file=projects-test-image',origin,true),origin+'/viewInlineAttachmentForApi/image?file=projects-test-image');
 for(const bad of ['https://evil.example/viewInlineAttachment/image?file=projects-x','https://projects.zoho.com/viewInlineAttachment/image?file=projects-x','https://projects.zoho.eu@evil.example/viewInlineAttachment/image?file=projects-x','/api/v3/portals?file=projects-x','/viewInlineAttachment/image?file=invalid'])assert.throws(()=>inlineUrl(bad,origin));
 const found=extractInlineImages(`<p><img src="${url}&amp;width=500"><img src='${url}'><img src="https://evil.example/steal"></p>`,origin);assert.equal(found.length,1);assert.equal(found[0].url,url);
 const html=commentHtml('<script>alert("x")</script>\nReview & check',[{url,name:'" onclick="bad'}],origin);assert(!html.includes('<script>'));assert(html.includes('&lt;script&gt;'));assert(html.includes('viewInlineAttachment/image'));assert(!html.includes('ForApi'));assert(html.includes('alt="&quot; onclick=&quot;bad"'));
});

test('download uses the support endpoint and OAuth header, preserves exact bytes, and refuses HTML or redirects',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ceg-image-'));try{
  const calls=[];const images=new InlineImages(adapter(async(u,options)=>{calls.push({url:String(u),options});return new Response(png,{headers:{'content-type':'image/png'}});}));
  const file=join(dir,'saved.png'),saved=await images.download(url,file);assert.deepEqual(await readFile(file),png);assert.equal(saved.bytes,png.length);assert.equal(calls[0].url,origin+'/viewInlineAttachmentForApi/image?file=projects-test-image');assert.equal(calls[0].options.headers.Authorization,'Zoho-oauthtoken private-access');assert.equal(calls[0].options.redirect,'manual');
  await assert.rejects(()=>new InlineImages(adapter(async()=>new Response('<html>Sign in</html>'))).download(url,join(dir,'bad.png')),/not a supported image/);
  let requests=0;await assert.rejects(()=>new InlineImages(adapter(async()=>{requests++;return new Response(null,{status:302,headers:{location:'https://evil.example/'}});})).download(url,join(dir,'redirect.png')),/not forwarded/);assert.equal(requests,1);
  await assert.rejects(()=>new InlineImages(adapter(async()=>new Response(png)),{maxBytes:10}).download(url,join(dir,'large.png')),/exceeds/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('upload sends img_file, preserves long IDs, and generates browser-compatible HTML',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ceg-upload-'));try{
  const file=join(dir,'test.png');await writeFile(file,png);let calls=0;
  const images=new InlineImages(adapter(async(u,options)=>{calls++;assert.equal(String(u),origin+'/api/v3/portal/123/inline-attachments');assert.equal(options.method,'POST');const blob=options.body.get('img_file');assert.equal(blob.type,'image/png');assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);return new Response('{"inline-attachments":[{"file_id":217150000009999999,"name":"test.png","url":"viewInlineAttachment/image?file=projects-test-image"}]}');}));
  const uploaded=await images.upload(file);assert.equal(uploaded.file_id,'217150000009999999');assert.equal(uploaded.url,url);assert.equal(uploaded.sha256.length,64);assert.equal(calls,1);
  let unauthenticatedCalls=0;const restricted=new InlineImages(adapter(async()=>{unauthenticatedCalls++;throw Error('Must not upload');},scopes));await assert.rejects(()=>restricted.upload(file),e=>e.code==='ZOHO_IMAGE_AUTH_REQUIRED');assert.equal(unauthenticatedCalls,0);
  const old=new Zoho({region:'eu'},{refresh_token:'old-grant'},()=>assert.fail('Must not replace the old grant'),async()=>new Response('{"access_token":"new-but-no-refresh"}'));await assert.rejects(()=>old.token({grant_type:'authorization_code',code:'once'}),/new authorization/);assert.equal(old.tokens.refresh_token,'old-grant');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('reading issue descriptions and comment pages extracts inline images without publishing',async()=>{
 const calls=[];const images=new InlineImages(adapter(async(u,options)=>{const address=String(u);calls.push({address,method:options.method});if(!address.includes('/comments'))return new Response(JSON.stringify([{id:'33',name:'Example issue',description:`<img src="${url}">`}]));return new Response(JSON.stringify({comments:[{id:'456',comment:`<img src="${url}">`}],page_info:{has_next_page:false}}));},imageScopes.concat('ZohoProjects.bugs.READ').join(' ')));
 const result=await images.recordImages({projectId:'22',kind:'issue',recordId:'33'});assert.equal(result.images.length,2);assert.equal(result.images[1].comment_id,'456');assert(calls.every(c=>c.method==='GET'));
});
