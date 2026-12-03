import { aggregate,minutes } from './zoho.mjs';
export function validateSnapshot(snapshot) {
 if(snapshot.schemaVersion!==1||snapshot.source?.kind!=='chatgpt-zoho-import'||!snapshot.source.allPagesRead||!snapshot.source.taskTimeLogsOnly)throw new Error('A complete, labelled Zoho connector snapshot is required');
 if(!/^\d{5}$/.test(snapshot.code)||!/^\d+$/.test(snapshot.project?.id)||snapshot.source.projectId!==snapshot.project.id||snapshot.mapping?.zohoId!==snapshot.project.id)throw new Error('Snapshot project identity mismatch');
 if(!snapshot.project.name.startsWith(snapshot.code+' '))throw new Error('Snapshot project code mismatch');
 for(const key of ['tasks','logs','lists']){
  const rows=snapshot[key];if(!Array.isArray(rows)||new Set(rows.map(row=>String(row.id))).size!==rows.length)throw new Error(`Invalid or duplicate ${key}`);
  if(rows.some(row=>!/^\d+$/.test(String(row.id))||row.project?.id!==snapshot.project.id))throw new Error(`Wrong project in ${key}`);
 }
 if(snapshot.tasks.length!==snapshot.verification?.taskCount||snapshot.logs.length!==snapshot.verification?.logCount)throw new Error('Snapshot record count mismatch');
 const total=snapshot.logs.reduce((n,log)=>n+minutes(log.log_hour),0);
 if(total!==snapshot.verification.reportedTotalMinutes)throw new Error('Time Log total does not match the Zoho report');
 const windows=snapshot.source.windows;if(!Array.isArray(windows)||!windows.length)throw new Error('Missing Time Log coverage proof');
 let cursor=snapshot.source.period.from;
 for(const window of windows){
  if(window.start!==cursor||window.end<window.start)throw new Error('Gap or overlap in Time Log coverage');
  const rows=snapshot.logs.filter(log=>log.date>=window.start&&log.date<=window.end);
  if(rows.length!==window.records||rows.reduce((n,log)=>n+minutes(log.log_hour),0)!==window.totalMinutes)throw new Error('Time Log window failed reconciliation');
  const next=new Date(window.end+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);cursor=next.toISOString().slice(0,10);
 }
 if(windows.at(-1).end!==snapshot.source.period.to||snapshot.logs.some(log=>log.module_detail?.type!=='task'||log.date<snapshot.source.period.from||log.date>snapshot.source.period.to))throw new Error('Time Log period or module mismatch');
 if(!Number.isFinite(Date.parse(snapshot.source.importedAt)))throw new Error('Invalid source timestamp');
 return {totalMinutes:total,tasks:snapshot.tasks.length,timeLogs:snapshot.logs.length};
}
export async function importSnapshot(store,snapshot,sha256=null) {
 const proof=validateSnapshot(snapshot),manualBefore=JSON.stringify(await store.manual('live',snapshot.code));
 const summary={...aggregate(snapshot.tasks,snapshot.logs,snapshot.lists,snapshot.mapping),client:snapshot.project.client_company?.name||null,team:snapshot.project.project_group?.name||snapshot.mapping.team||null,start:snapshot.project.start_date||null,zohoFinish:snapshot.project.end_date||null,zohoId:snapshot.project.id,lastFull:snapshot.source.importedAt,sourceKind:'chatgpt-zoho-import',sourcePeriod:snapshot.source.period,sourceCounts:{tasks:proof.tasks,timeLogs:proof.timeLogs},sourceProof:{totalMinutes:proof.totalMinutes,windows:snapshot.source.windows,sha256}};
 await store.registerProjects([snapshot.project]);
 await store.commitSync(snapshot.code,{summary,tasks:snapshot.tasks,logs:snapshot.logs,lists:snapshot.lists,full:true},snapshot.source.importedAt);
 if(JSON.stringify(await store.manual('live',snapshot.code))!==manualBefore)throw new Error('Manual data changed during snapshot import');
 return {code:snapshot.code,...proof,tickets:summary.tickets,coverage:summary.ticketCoverage,manualDataPreserved:true,sourceKind:summary.sourceKind};
}
