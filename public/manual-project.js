// A project added by hand, because it is not (yet) in Zoho Projects. Shared by the server (checks what is saved) and the
// browser (checks the form before sending). The code is the five-digit project number, as on the projects share.
export const MANUAL_TEAMS=['','Revit','Tekla'];

export function cleanManualProject(v){
 if(!v||typeof v!=='object')throw new Error('Project details are missing.');
 const code=String(v.code??'').trim(),name=String(v.name??'').trim().replace(/\s+/g,' '),client=String(v.client??'').trim().replace(/\s+/g,' '),team=String(v.team??'');
 if(!/^\d{5}$/.test(code))throw new Error('The project number must be five digits, such as 26601.');
 if(!name)throw new Error('Give the project a name.');
 if(name.length>120)throw new Error('The name is too long (at most 120 characters).');
 if(client.length>120)throw new Error('The client is too long (at most 120 characters).');
 if(!MANUAL_TEAMS.includes(team))throw new Error('Team must be Revit, Tekla or none.');
 return {code,name:name.replace(new RegExp('^'+code+'[\\s-]*'),'')||name,client,team};
}
