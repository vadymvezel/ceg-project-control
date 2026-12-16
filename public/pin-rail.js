// The pinned tabs in the left bar (public/pins.js): one button per pin, under Team. Click opens the element window on
// that tab (Ctrl + click or the middle button: in a new window); drag to change the order; right-click to unpin. Each person's own, saved as the setting "pins".
import {onNavClick} from './new-window.js';
import {cleanPins,togglePin,movePin,visiblePins,hasPin,pinLabel,pinKey} from './pins.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ICONS={elements:'<path d="M9 7h11M9 12h11M9 17h11"/><path d="M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>',
 categories:'<path d="M5 20V11M10 20V5M15 20v-7M20 20V8"/>',
 plates:'<rect x="5" y="5" width="14" height="14" rx="1.5"/><path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01"/>',
 plan:'<path d="M4 4h16v16H4z"/><path d="M4 12h8V4M12 16h8"/>',
 sheet:'<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M4 14.5h16M10 5v14"/>'};

export function pinButtonsHtml(list){
 return list.map(p=>{const label=pinLabel(p);
  return `<button class="nav pin" draggable="true" data-pin="${esc(pinKey(p))}" aria-label="${esc(label)}"><span class="pin-code">${esc(p.code)}</span><svg class="pin-ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[p.tab]||ICONS.sheet}</svg><span class="nav-label">${esc(label)}</span></button>`;}).join('');
}

export function createPinRail({api,container,projects,open,openApart=()=>{}}){
 let pins=[],loaded=false,dragging=null;
 const save=async(next)=>{const before=pins;pins=next;render();
  try{await api('/api/prefs',{key:'pins',value:pins});}catch(e){pins=before;render();throw e;}};
 function render(){
  const el=container();if(!el)return;const list=visiblePins(pins,projects());
  el.hidden=!list.length;el.innerHTML=pinButtonsHtml(list);
  el.querySelectorAll('[data-pin]').forEach(b=>{const pin=pins.find(p=>pinKey(p)===b.dataset.pin);
   onNavClick(b,()=>{const project=projects().find(x=>String(x.code)===pin.code);if(project)open(project,pin.tab);},()=>openApart(pin));
   b.oncontextmenu=e=>{e.preventDefault();if(confirm(`Unpin “${pinLabel(pin)}” from the left bar?`))save(pins.filter(p=>pinKey(p)!==b.dataset.pin)).catch(err=>alert(err.message));};
   b.ondragstart=e=>{dragging=b.dataset.pin;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',dragging);};
   b.ondragend=()=>{dragging=null;};
   b.ondragover=e=>{if(dragging){e.preventDefault();e.dataTransfer.dropEffect='move';}};
   b.ondrop=e=>{e.preventDefault();if(!dragging)return;const r=b.getBoundingClientRect(),after=e.clientY>r.top+r.height/2;
    const next=movePin(pins,dragging,b.dataset.pin,after);dragging=null;if(next!==pins)save(next).catch(err=>alert(err.message));};});
 }
 return {
  // The saved setting, read once from /api/state (later loads keep what was changed here).
  load(saved){if(!loaded){loaded=true;try{pins=cleanPins(saved);}catch{pins=[];}}render();},
  render,
  has:pin=>hasPin(pins,pin),
  toggle:pin=>save(togglePin(pins,pin)),
  list:()=>pins
 };
}
