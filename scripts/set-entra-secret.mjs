// Saves the Microsoft Entra client secret encrypted (Windows DPAPI) for the Windows account that runs the app:
//   node scripts/set-entra-secret.mjs [production|test|development]
// then paste the secret and press Enter. The secret is never written in plain text and never goes into git.
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {protectedStore} from '../secrets.mjs';
import {environment} from '../environments.mjs';
const env=environment(process.argv[2]||'production'),root=fileURLToPath(new URL('..',import.meta.url));
const file=join(root,env.dataDir,'entra-client.dpapi');
const rl=createInterface({input:process.stdin,output:process.stdout});
rl.question(`Paste the Entra client secret for ${env.name} and press Enter: `,value=>{
 rl.close();const secret=value.trim();if(secret.length<8){console.error('That does not look like a client secret. Nothing saved.');process.exit(1);}
 protectedStore(file).write({secret,savedAt:new Date().toISOString()});console.log('Saved encrypted to '+file);
});
