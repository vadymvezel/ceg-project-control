export function snapshotFixture(){
 const project={id:'10',name:'26520 Example project',start_date:'2026-11-01',project_group:{name:'Revit'}};
 const list={id:'20',name:'26520_Walls',milestone:{id:'60',name:'Production'},project:{id:'10'}},plates={...list,id:'21',name:'26520_Plates'},erection={...list,id:'22',name:'26520_Foundation',milestone:{id:'61',name:'Erection'}};
 const task=(id,name,status,depth=0,parent=null,tasklist=list)=>({id,name,status:{id:status,name:status==='8'?'JOB USE':'Status '+status},depth,project:{id:'10'},tasklist:{id:tasklist.id,name:tasklist.name},milestone:tasklist.milestone,...(parent?{parental_info:{parent_task_id:parent,root_task_id:parent==='31'?'30':parent}}:{})});
 const tasks=[task('30','26520_AWP-001','8'),task('31','26520_WP-001_DRAWING','2',1,'30'),task('32','26520_WP-001_CHECK','3',1,'30'),task('33','Deep additional DRAWING','2',2,'31'),task('40','26520_DT-002','9'),task('41','26520_DT-002_DRAWING','1',1,'40'),task('42','26520_DT-002CHECK','4',1,'40'),task('50','26520_PLATES','9',0,null,plates),task('70','26520_Foundation_Modelling','1',0,null,erection)];
 const logs=[['100','31','01:30'],['101','32','00:30'],['102','70','02:00']].map(([id,taskId,hours])=>({id,project:{id:'10'},date:'2026-11-16',module_detail:{id:taskId,type:'task'},owner:{zpuid:'1000'},log_hour:hours}));
 const mapping={zohoId:'10',team:'Revit',milestones:{'60':'production','61':'erection'},ticketTasklistIds:['20'],ticketIdentity:'root-task',ticketSteps:{drawn:{suffixes:['_DRAWING'],statusIds:['2']},checked:{suffixes:['_CHECK','CHECK'],statusIds:['3','4']}},ticketRootStatuses:{jobUse:['8']},ticketCheckStatuses:{ukr:['3'],usa:['4']}};
 return {schemaVersion:1,code:'26520',project,mapping,tasks,logs,lists:[list,plates,erection],verification:{taskCount:tasks.length,logCount:3,reportedTotalMinutes:240},source:{kind:'chatgpt-zoho-import',portalId:'123',portalName:'cegukraine',projectId:'10',importedAt:'2026-11-17T12:00:00.000Z',allPagesRead:true,taskTimeLogsOnly:true,period:{from:'2026-11-01',to:'2026-11-17'},windows:[{start:'2026-11-01',end:'2026-11-17',pages:1,records:3,totalMinutes:240}]}};
}

// The database the store tests run on. `npm test` uses SQLite; `npm run test:pg` sets CEG_TEST_DB=pglite and runs
// the same tests on PostgreSQL (PGlite, in memory), so every query is proven on both databases.
import {createStore} from '../store.mjs';
export const testDatabase=()=>process.env.CEG_TEST_DB==='pglite'?'pglite:memory':':memory:';
export const onPostgres=process.env.CEG_TEST_DB==='pglite';
export const newStore=()=>createStore(testDatabase());
// A database kept in a folder, for tests that close and reopen it.
export const folderDatabase=dir=>onPostgres?'pglite:'+dir.replaceAll('\\','/')+'/pg':dir+'/test.sqlite';

// Three people for Chat and Dialogs tests (@you, @master, @vadym), as if they had signed in.
import {createPeople} from '../people.mjs';
export async function seedPeople(store){const p=createPeople(store);for(const name of ['You','Master','Vadym'])await p.ensure({account:'test:'+name,name,role:name==='You'?'Admin':'Planner'});return store;}
