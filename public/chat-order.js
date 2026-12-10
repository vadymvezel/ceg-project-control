// The order of the Channels tab that each person sets for themself by dragging: projects (and the company chat) at the
// top, the channels inside each one, and the Pinned list. Kept as the "chatOrder" setting: {root:[ids], <parent id>:[ids],
// pins:[keys]}. A channel the order does not name (new since) keeps its place after the named ones. Shared by the server
// (it checks the setting) and the browser.
export const maxOrderLists=300,maxOrderItems=500;
const listKey=k=>/^(root|pins|\d{1,12})$/.test(String(k));
// The setting as it may be stored, or a plain message why not.
export function cleanOrder(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('The channel order must be a list per place.');
 const keys=Object.keys(value);if(keys.length>maxOrderLists)throw new Error('Too many places in the channel order.');
 const out={};
 for(const k of keys){if(!listKey(k))throw new Error('Unknown place in the channel order.');const list=value[k];
  if(!Array.isArray(list)||list.length>maxOrderItems)throw new Error('The channel order must be a list per place.');
  out[k]=[...new Set(list.map(x=>String(x)).filter(x=>/^[\w:.@-]{1,80}$/.test(x)))];}
 return out;
}
// items in the person's order: those named in order first, as named; the others after, as they came.
export function applyOrder(items,order,idOf=x=>x.id){
 const at=new Map((order||[]).map((id,i)=>[String(id),i]));
 return (items||[]).map((x,i)=>({x,i,o:at.has(String(idOf(x)))?at.get(String(idOf(x))):Infinity})).sort((a,b)=>a.o-b.o||a.i-b.i).map(e=>e.x);
}
// The new order of one place after dragging id onto target (before it, or after it): ids is the order shown now.
export function moveInOrder(ids,id,target,after=false){
 const list=(ids||[]).map(String).filter(x=>x!==String(id)),at=list.indexOf(String(target));
 if(at<0||String(id)===String(target))return (ids||[]).map(String);
 list.splice(after?at+1:at,0,String(id));return list;
}
