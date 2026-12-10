export function createConnectionPanel({api,load,toast,formatDate}){
 const $=selector=>document.querySelector(selector);let current;
 const labels={not_configured:'Client details needed',ready:'Ready to authorize',authorizing:'Waiting for Zoho authorization',checking:'Checking portal and projects…',syncing:'Updating projects…',connected:'Connected · automatic updates on',reconnect_required:'Authorization needs renewal',needs_attention:'Connection needs attention'};
 const action=async(button,work)=>{button.disabled=true;try{await work();}catch(error){toast(error.message);}finally{button.disabled=false;await load().catch(()=>{});}};
 $('#oauthClientForm').onsubmit=event=>{event.preventDefault();action($('#saveClient'),async()=>{await api('/api/connection/config',{clientId:$('#oauthClientId').value,clientSecret:$('#oauthClientSecret').value});$('#oauthClientId').value='';$('#oauthClientSecret').value='';toast('Client details saved securely on this Windows account.');});};
 $('#connect').onclick=()=>action($('#connect'),async()=>{const response=await api('/api/oauth/start',{});location.assign(response.url);});
 $('#enableCliq').onclick=()=>action($('#enableCliq'),async()=>{const response=await api('/api/oauth/start',{cliq:true});location.assign(response.url);});
 $('#enableImages').onclick=()=>action($('#enableImages'),async()=>{const response=await api('/api/oauth/start',{images:true});location.assign(response.url);});
 $('#testConnection').onclick=()=>action($('#testConnection'),async()=>{const response=await api('/api/connection/test',{});toast(`Access verified: ${response.projects.length} pilot projects in ${response.portalName}.`);});
 $('#fullSync').onclick=()=>action($('#fullSync'),async()=>{const result=await api('/api/sync?mode=live',{full:true});toast(`Updated ${result.ok}/${result.total} projects. Manual fields were preserved.`);});
 $('#disconnect').onclick=()=>action($('#disconnect'),async()=>{await api('/api/disconnect',{});toast('Disconnected. Project data, dates and notes stay on this computer.');});
 $('#copyRedirect').onclick=()=>navigator.clipboard.writeText(current.redirectUri).then(()=>toast('Redirect URI copied.')).catch(()=>toast('Select and copy the redirect URI shown below.'));
 // Project folders for drawing PDFs (Admin): one path per line, each shown as found or not reachable from the server.
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let folders=null,foldersLoading=false,foldersTried=false;
 const sources={saved:['Saved here','live'],server:['Set on the server','amber'],default:['Default','amber']};
 function showFolders(f){folders=f;const [label,tone]=sources[f.source]||[f.source,'amber'];$('#foldersSource').textContent=label;$('#foldersSource').className='badge '+tone;
  $('#foldersState').innerHTML=f.folders.map(x=>`<li class="${x.ok?'ok':'bad'}"><b>${x.ok?'✓':'✗'}</b> ${esc(x.path)} <span class="muted">${x.ok?'found':'not reachable from the server'}</span></li>`).join('')||'<li class="bad">No folders set.</li>';
  $('#foldersText').value=f.folders.map(x=>x.path).join('\n');const fixed=f.source==='server';$('#foldersText').disabled=fixed;$('#saveFolders').disabled=fixed;
  $('#foldersSaved').textContent=fixed?'Fixed by CEG_DRAWINGS_ROOT in the server settings; change it there.':f.updatedBy?`Saved by ${f.updatedBy} · ${formatDate(f.updatedAt)}`:'Not saved yet: the default is used.';}
 async function loadFolders(){if(foldersLoading)return;foldersLoading=true;try{showFolders(await api('/api/element-files/project-folders'));}catch(error){$('#foldersSaved').textContent=error.message;}finally{foldersLoading=false;}}
 $('#foldersForm').onsubmit=event=>{event.preventDefault();const b=$('#saveFolders');b.disabled=true;
  api('/api/element-files/project-folders',{folders:$('#foldersText').value.split('\n'),version:folders?.version||0}).then(f=>{showFolders(f);toast('Project folders saved.');})
   .catch(error=>{toast(error.message);if(/reload/i.test(error.message))loadFolders();}).finally(()=>{b.disabled=folders?.source==='server';});};
 $('#checkFolders').onclick=()=>loadFolders();
 return function render(info){
  if(!info)return;current=info;if(!folders&&!foldersTried){foldersTried=true;loadFolders();}
  $('#connectionState').textContent=labels[info.status]||info.status;$('#connectionState').className='badge '+(info.connected&&!info.lastError?'live':'amber');
  $('#oauthStatus').textContent=info.lastError||(info.connected?'Zoho access is verified. Projects update automatically while this application is running.':info.configured?'Your client details are saved. Authorize this application to start automatic updates.':'Create a client once, save its details below, then authorize your Zoho account.');
  $('#oauthConsole').href=info.consoleUrl;$('#oauthHomepage').textContent=info.homepage;$('#oauthRedirect').textContent=info.redirectUri;
  $('#savedClient').textContent=info.configured?`Saved client · …${info.clientIdHint} · encrypted with Windows DPAPI`:'No client details saved yet';
  $('#clientFields').disabled=info.hasRefreshToken||info.busy||info.checking;$('#saveClient').disabled=info.hasRefreshToken||info.busy||info.checking;
  $('#oauthClientId').required=!info.configured;$('#oauthClientSecret').required=!info.configured;
  $('#connect').disabled=!info.configured||info.busy||info.checking;$('#connect').textContent=info.connected?'Authorize again ↗':'Connect Zoho ↗';
  $('#enableCliq').disabled=!info.configured||info.busy||info.checking;$('#enableCliq').textContent=info.cliq?.authorized?'Renew Cliq access ↗':'Allow reading Cliq ↗';$('#cliqAccess').textContent=info.cliq?.authorized?'Cliq reading allowed (read only): the administrator can move old Cliq channels into Chat from a project chat’s ⋯ menu.':'Allow CEG One to read Zoho Cliq (channels, messages and files, read only) to move old conversations into Chat. Zoho will ask you to authorize the additional access.';
  $('#enableImages').disabled=!info.configured||info.busy||info.checking;$('#enableImages').textContent=info.images?.authorized?'Renew image access ↗':'Enable images ↗';$('#imageAccess').textContent=info.images?.authorized?'Image access enabled: reading and uploading images for task and issue comments.':'Enable access to read and upload images for task and issue comments. Zoho will ask you to authorize the additional access.';
  $('#testConnection').disabled=!info.hasRefreshToken||info.busy||info.checking;$('#fullSync').disabled=!info.connected||info.busy||info.checking;$('#disconnect').disabled=!info.hasRefreshToken||info.busy||info.checking;
  $('#connectionLast').textContent=info.lastSuccessfulSyncAt?formatDate(info.lastSuccessfulSyncAt):'No live update yet';$('#connectionNext').textContent=info.connected&&info.nextSyncAt?formatDate(info.nextSyncAt):'After authorization';
  $('#connectionInterval').textContent=`Every ${info.syncMinutes} minutes`;$('#connectionPortal').textContent=`${info.portalName} · ${info.region.toUpperCase()}`;
 };
}
