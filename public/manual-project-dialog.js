// The "＋ Project" window of Project overview: add a project that is not in Zoho, or change / remove one added by hand.
// The server checks the same rules (public/manual-project.js) and writes every change to the Activity log.
import {cleanManualProject,MANUAL_TEAMS} from './manual-project.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function createManualProjectDialog({api,onSaved,toast}){
 let dialog=null;
 function ensure(){
  if(dialog)return dialog;
  dialog=document.createElement('dialog');dialog.className='manual-project-dialog';dialog.setAttribute('aria-labelledby','mpTitle');
  document.body.append(dialog);return dialog;
 }
 // project: null = a new one; otherwise the project row of /api/state (with manualProject).
 return function open(project=null){
  const d=ensure(),edit=!!project,mp=project?.manualProject;
  d.innerHTML=`<form method="dialog" class="mp-form"><div class="dialoghead"><div><span class="eyebrow">${edit?'ADDED BY HAND':'NOT IN ZOHO'}</span><h2 id="mpTitle">${edit?'Project '+esc(project.code):'Add a project'}</h2></div><button type="button" class="close mp-close" aria-label="Close">×</button></div>
   <div class="dialogbody"><p class="mp-note">${edit?`Added by ${esc(mp?.createdBy||'')}. When this number appears in Zoho, the Zoho project is shown instead.`:'For a project that is not in Zoho Projects yet. It shows in Project overview, Team, Calendar, Chat and the element window like any other. When the same number appears in Zoho later, the Zoho project takes its place.'}</p>
   ${edit?'':'<label class="field mp-pick"><span>From the projects folder on the server</span><select name="folder" aria-describedby="mpPickNote"><option value="">Reading the folders…</option></select><small id="mpPickNote" class="mp-pick-note">Choose one: its number and name are filled in. Or type them below.</small></label>'}
   <label class="field"><span>Project number</span><input name="code" inputmode="numeric" maxlength="5" placeholder="26601" value="${esc(project?.code||'')}" ${edit?'readonly':''} required></label>
   <label class="field"><span>Name</span><input name="name" maxlength="120" placeholder="Riverside Parking Garage" value="${esc(project?.name||'')}" required></label>
   <label class="field"><span>Client</span><input name="client" maxlength="120" value="${esc(project?.auto?.client||'')}"></label>
   <label class="field"><span>Team</span><select name="team">${MANUAL_TEAMS.map(t=>`<option value="${t}"${(mp?.team||'')===t?' selected':''}>${t||'None'}</option>`).join('')}</select></label>
   <p class="mp-error" role="alert" hidden></p></div>
   <div class="dialogfoot">${edit?'<button type="button" class="button mp-archive">Remove from the list</button>':''}<span class="mp-space"></span><button type="button" class="button mp-cancel">Cancel</button><button type="submit" class="primary">${edit?'Save':'Add project'}</button></div></form>`;
  const form=d.querySelector('form'),err=d.querySelector('.mp-error'),show=m=>{err.textContent=m;err.hidden=!m;};
  // The project folders on the server not in the list yet: choosing one fills the number and the name.
  if(!edit){const pick=form.elements.folder;
   api('/api/projects/folders').then(list=>{pick.innerHTML=list.length?'<option value="">— choose a project folder —</option>'+list.map(f=>`<option value="${esc(f.code)}" data-name="${esc(f.name)}">${esc(f.code)} · ${esc(f.name)}</option>`).join(''):'<option value="">Every project folder is already in the list</option>';pick.disabled=!list.length;})
    .catch(()=>{pick.innerHTML='<option value="">The project folders could not be read</option>';pick.disabled=true;});
   pick.onchange=()=>{const o=pick.selectedOptions[0];if(!pick.value)return;form.elements.code.value=pick.value;form.elements.name.value=o.dataset.name||'';form.elements.client.focus();};}
  d.querySelector('.mp-close').onclick=d.querySelector('.mp-cancel').onclick=()=>d.close();
  form.onsubmit=async e=>{e.preventDefault();show('');const f=Object.fromEntries(new FormData(form));delete f.folder;
   let value;try{value=cleanManualProject(f);}catch(x){show(x.message);return;}
   const btn=form.querySelector('[type=submit]');btn.disabled=true;
   try{await api(edit?'/api/projects/manual/update':'/api/projects/manual',edit?{...value,version:mp.version}:value);d.close();toast?.(edit?'Project saved':`Project ${value.code} added`);await onSaved?.(value.code);}
   catch(x){show(x.message);}finally{btn.disabled=false;}};
  d.querySelector('.mp-archive')?.addEventListener('click',async()=>{
   if(!confirm(`Remove project ${project.code} ${project.name} from the list? Its fields, notes, Team planning and files are kept, and come back if it is added again with the same number.`))return;
   try{await api('/api/projects/manual/archive',{code:project.code,version:mp.version});d.close();toast?.('Project removed from the list');await onSaved?.(null);}catch(x){show(x.message);}});
  d.showModal();(edit?form.elements.name:form.elements.folder).focus();
 };
}
