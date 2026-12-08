// The app's manifest (public/manifest.webmanifest) with its PNG icons embedded as data: addresses. On the office server
// IIS answers 401 to a request without the Windows sign-in, so icons fetched on their own may not arrive and Windows
// then draws the letter C on the shortcut; inside the manifest they come with the one request that is signed in.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
export function buildManifest(folder){
 const m=JSON.parse(readFileSync(join(folder,'manifest.webmanifest'),'utf8'));
 m.icons=m.icons.map(icon=>icon.type==='image/png'&&/^\/[\w.-]+\.png$/.test(icon.src)?{...icon,src:'data:image/png;base64,'+readFileSync(join(folder,icon.src.slice(1))).toString('base64'),purpose:icon.purpose||'any'}:icon);
 return JSON.stringify(m);
}
