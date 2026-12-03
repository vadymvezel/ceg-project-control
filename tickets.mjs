const sum=(items,key)=>items.some(item=>item[key]==null)?null:items.reduce((n,item)=>n+Number(item[key]),0);
export function ticketRegister(tasks,lists,mapping={}) {
 const listIds=mapping.ticketTasklistIds||[];
 if(mapping.ticketIdentity!=='root-task'||!listIds.length)return {available:false,reason:'A verified root-task mapping is required.',totals:{total:null,drawn:null,checked:null},items:[],categories:[]};
 const listMap=new Map(lists.map(list=>[String(list.id),list]));
 const roots=tasks.filter(task=>listIds.includes(String(task.tasklist?.id))&&(task.depth===0||(task.depth==null&&!task.parental_info?.parent_task_id)));
 const rootIds=new Set(roots.map(task=>String(task.id))),children=new Map();
 for(const task of tasks){const parent=String(task.parental_info?.parent_task_id||'');if(rootIds.has(parent)){if(!children.has(parent))children.set(parent,[]);children.get(parent).push(task);}}
 const roleTasks=(root,key)=>{const rule=mapping.ticketSteps?.[key];return rule?(children.get(String(root.id))||[]).filter(task=>(rule.suffixes||[]).some(suffix=>task.name.trim().toUpperCase().endsWith(suffix.toUpperCase()))):[];};
 const step=(root,key)=>{const rule=mapping.ticketSteps?.[key];if(!rule?.statusIds?.length)return null;return roleTasks(root,key).some(task=>rule.statusIds.includes(String(task.status?.id)));};
 const check=(root,key)=>{const ids=mapping.ticketCheckStatuses?.[key];if(!ids?.length)return null;return roleTasks(root,'checked').some(task=>ids.includes(String(task.status?.id)));};
 const items=roots.map(root=>({id:String(root.id),name:root.name,categoryId:String(root.tasklist.id),category:(listMap.get(String(root.tasklist.id))?.name||root.tasklist.name||'Unassigned').replace(/^\d{5}_/,''),status:root.status?.name||'Unknown',drawn:step(root,'drawn'),checked:step(root,'checked'),checkedUkr:check(root,'ukr'),checkedUsa:check(root,'usa'),jobUse:mapping.ticketRootStatuses?.jobUse?.length?mapping.ticketRootStatuses.jobUse.includes(String(root.status?.id)):null,updatedAt:root.last_modified_time||null,steps:(children.get(String(root.id))||[]).map(task=>({id:String(task.id),name:task.name,status:task.status?.name||'Unknown'}))}));
 const summarize=rows=>({total:rows.length,drawn:sum(rows,'drawn'),checked:sum(rows,'checked'),checkedUkr:sum(rows,'checkedUkr'),checkedUsa:sum(rows,'checkedUsa'),jobUse:sum(rows,'jobUse'),remaining:sum(rows,'drawn')==null?null:rows.length-sum(rows,'drawn')});
 const categories=[...new Set(items.map(item=>item.categoryId))].map(id=>{const rows=items.filter(item=>item.categoryId===id);return {id,name:rows[0].category,...summarize(rows)};});
 return {available:true,items,categories,totals:summarize(items),coverage:{missingDrawing:roots.filter(root=>!roleTasks(root,'drawn').length).length,missingCheck:roots.filter(root=>!roleTasks(root,'checked').length).length}};
}
