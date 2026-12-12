// Pinned tabs: each person keeps their own buttons in the left rail for tabs of the element window they use every day
// (26545 · Mark list, 26545 · Plan, a sheet…). Shared by the server (checks the saved setting) and the browser (draws
// the buttons). Saved as the setting "pins": a list of {code, tab, name?}; name is a sheet's name at the moment of pinning.
export const PIN_TABS={elements:'Mark list',categories:'Production',plates:'Plates',plan:'Plan'};
export const MAX_PINS=12;
const SHEET=/^sheet:(\d{1,9})$/;

export function validTab(tab){return Object.hasOwn(PIN_TABS,tab)||SHEET.test(String(tab));}
export const pinKey=p=>p.code+'|'+p.tab;

// The saved list, checked: known tabs only, project codes as short text, no repeats, at most MAX_PINS.
export function cleanPins(value){
 if(value==null)return [];
 if(!Array.isArray(value))throw new Error('Pins must be a list.');
 const out=[],seen=new Set();
 for(const p of value){
  if(!p||typeof p!=='object')throw new Error('A pin must be an object.');
  const code=String(p.code??'').trim(),tab=String(p.tab??'');
  if(!/^[\w.-]{1,32}$/.test(code))throw new Error('A pin needs a project code.');
  if(!validTab(tab))throw new Error('Unknown tab in a pin.');
  const pin={code,tab};if(SHEET.test(tab)&&p.name)pin.name=String(p.name).slice(0,60);
  if(seen.has(pinKey(pin)))continue;seen.add(pinKey(pin));out.push(pin);
 }
 if(out.length>MAX_PINS)throw new Error(`At most ${MAX_PINS} pinned tabs.`);
 return out;
}

export function hasPin(list,pin){return (list||[]).some(p=>pinKey(p)===pinKey(pin));}
// Pinned → unpinned; unpinned → added at the end (the oldest is not dropped: past MAX_PINS it says so).
export function togglePin(list,pin){
 const now=list||[];
 if(hasPin(now,pin))return now.filter(p=>pinKey(p)!==pinKey(pin));
 if(now.length>=MAX_PINS)throw new Error(`At most ${MAX_PINS} pinned tabs — unpin one first (right-click it in the left bar).`);
 return [...now,pin];
}
// Dragged pin `from` dropped on pin `to`: before it, or after it when dropped on its lower half.
export function movePin(list,from,to,after=false){
 if(from===to)return list;
 const moving=list.find(p=>pinKey(p)===from);if(!moving)return list;
 const rest=list.filter(p=>pinKey(p)!==from);let i=rest.findIndex(p=>pinKey(p)===to);if(i<0)return list;
 if(after)i++;rest.splice(i,0,moving);return rest;
}
export function pinLabel(p){return p.code+' · '+(PIN_TABS[p.tab]||(p.name?'Sheet '+p.name:'Sheet'));}
// Pins of projects this person can see (a project they lost access to just does not show).
export function visiblePins(list,projects){const codes=new Set((projects||[]).map(p=>String(p.code)));return (list||[]).filter(p=>codes.has(p.code));}
