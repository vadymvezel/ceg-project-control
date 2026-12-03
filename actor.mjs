// Who is making the current request. The server runs each request inside runAs(user, …), so the audit log
// (store.log → events.actor) records the signed-in person without passing the user through every function.
import {AsyncLocalStorage} from 'node:async_hooks';
const current=new AsyncLocalStorage();
export const runAs=(actor,fn)=>current.run(actor||null,fn);
// "Name <email>" for the log; null on the single-PC version without sign-in.
export const currentActor=()=>{const a=current.getStore();return a?(a.email?`${a.name} <${a.email}>`:a.name):null;};
export const currentUser=()=>current.getStore()||null;
