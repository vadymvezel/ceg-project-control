// The director's supplied portfolio. Crossed-out MDC02, MDC03 and JFK are excluded.
export const portfolioCodes=['26545','26520','22565','25596','25563','25562','26535','26529','25566','26526','26516','26556','24576','25599','26537','26501','26536','25597','26519','25549','26566','25541','26575'];
const label=value=>String(value||'').replace(/^\d{5}[\s_-]*/,'').trim().toLowerCase();
export function portfolioMapping(project,lists,tasks,existing={},workflow={}){
 const milestones={...existing.milestones},tasklists={...existing.tasklists};
 for(const list of lists){const kind=label(list.milestone?.name);if(['erection','production','checking'].includes(kind)&&list.milestone?.id)milestones[String(list.milestone.id)]=kind;}
 const roots=new Map(tasks.filter(task=>task.depth===0||(task.depth==null&&!task.parental_info?.parent_task_id)).map(task=>[String(task.id),task]));
 const elementLists=new Set(existing.ticketTasklistIds||[]);
 for(const task of tasks){
  const parent=roots.get(String(task.parental_info?.parent_task_id));if(!parent||!/(?:_DRAWING|_CHECK|CHECK)$/i.test(task.name.trim()))continue;
  const list=lists.find(item=>String(item.id)===String(parent.tasklist?.id));
  if(!list||milestones[String(list.milestone?.id)]!=='production'||/\bmasters?\b/i.test(list.name)||label(list.name)==='plates')continue;
  elementLists.add(String(list.id));
 }
 const dates=[existing.logStartDate,project.start_date,project.created_time].filter(Boolean).map(date=>date.slice(0,10)).filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
 return {...existing,zohoId:String(project.id),team:project.project_group?.name||existing.team||null,milestones,tasklists,logStartDate:dates[0],ticketIdentity:'root-task',ticketTasklistIds:[...elementLists],ticketSteps:existing.ticketSteps||workflow.ticketSteps,ticketRootStatuses:existing.ticketRootStatuses||workflow.ticketRootStatuses,ticketCheckStatuses:existing.ticketCheckStatuses||workflow.ticketCheckStatuses};
}
