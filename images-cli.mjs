import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {config,Zoho,imageScopes,grantedScopes} from './zoho.mjs';
import {protectedStore,atomicWrite} from './secrets.mjs';
import {InlineImages,commentHtml} from './inline-images.mjs';
const root=new URL('./',import.meta.url),dir=fileURLToPath(root);
const {values}=parseArgs({options:{status:{type:'boolean'},upload:{type:'string'},url:{type:'string'},output:{type:'string'},project:{type:'string'},task:{type:'string'},issue:{type:'string'},'text-file':{type:'string'},'image-json':{type:'string'},'skip-comments':{type:'boolean'}}});
try{
 const settings=config(root),client=protectedStore(join(dir,'data/oauth-client.dpapi')).read()||{},vault=protectedStore(join(dir,'data/oauth.dpapi')),tokens=vault.read();Object.assign(settings,{clientId:client.clientId||settings.clientId,clientSecret:client.clientSecret||settings.clientSecret});
 if(values.status){console.log(JSON.stringify({connected:!!tokens?.refresh_token,portal_id:tokens?.portalId||settings.portalId||null,region:settings.region,images_authorized:!!tokens?.refresh_token&&imageScopes.every(s=>grantedScopes(tokens).includes(s)),missing_scopes:imageScopes.filter(s=>!grantedScopes(tokens).includes(s))},null,2));}
 else{
  if(!tokens?.refresh_token)throw Error('Connect Zoho in CEG Project Control first.');
  const zoho=new Zoho(settings,tokens,t=>vault.write(t)),images=new InlineImages(zoho),folder=join(dir,'data/inline-images');await mkdir(folder,{recursive:true});
  if(values.upload){const receipt=join(folder,'upload-'+randomUUID()+'.json');const uploaded=await images.upload(resolve(values.upload),{responseFile:receipt.replace(/\.json$/,'.response.json')});atomicWrite(receipt,JSON.stringify(uploaded,null,2));console.log(JSON.stringify({receipt,...uploaded},null,2));}
  else if(values.url){if(!values.output)throw Error('Specify --output for the downloaded image.');console.log(JSON.stringify(await images.download(values.url,resolve(values.output)),null,2));}
  else if(values.project&&(values.task||values.issue)){
   if(values.task&&values.issue)throw Error('Choose either --task or --issue.');
   const result=await images.recordImages({projectId:values.project,kind:values.task?'task':'issue',recordId:values.task||values.issue,comments:!values['skip-comments']});const target=resolve(values.output||join(folder,'record-'+randomUUID()));await mkdir(target,{recursive:true});
   const downloaded=new Map();for(const image of result.images){if(!downloaded.has(image.url)){const file=join(target,`image-${downloaded.size+1}.bin`);downloaded.set(image.url,await images.download(image.url,file));}Object.assign(image,downloaded.get(image.url));}
   atomicWrite(join(target,'manifest.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({manifest:join(target,'manifest.json'),record_name:result.record_name,images:result.images.length,unique_files:downloaded.size},null,2));
  }else if(values['image-json']&&values['text-file']){
   const uploaded=JSON.parse(await readFile(resolve(values['image-json']),'utf8')),text=await readFile(resolve(values['text-file']),'utf8'),html=commentHtml(text,Array.isArray(uploaded)?uploaded:[uploaded],images.origin);const output=resolve(values.output||join(folder,'comment-'+randomUUID()+'.html'));await mkdir(resolve(output,'..'),{recursive:true});await writeFile(output,html,{flag:'wx'});console.log(JSON.stringify({draft:output,published:false},null,2));
  }else throw Error('Use --status, --upload <file>, --url <url> --output <file>, --project <id> --task/--issue <id>, or --image-json <receipt> --text-file <text>.');
 }
}catch(error){console.error(JSON.stringify({error:error.message,code:error.code||'IMAGE_COMMAND_FAILED'}));process.exitCode=1;}
