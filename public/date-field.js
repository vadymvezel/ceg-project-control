// One date format and one language everywhere.
// Native date inputs show the browser's own placeholder ("дд.мм.рррр", "mm/dd/yyyy"...). This keeps the native
// picker and value handling, but displays the chosen date as "21 Nov 2026" in every field.
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const humanDate=value=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value||'');return m?`${Number(m[3])} ${months[Number(m[2])-1]} ${m[1]}`:'';};
const descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');

function enhance(input){
 if(input.dataset.dateField)return;input.dataset.dateField='1';
 const wrap=document.createElement('span');wrap.className='datefield';
 const text=document.createElement('span');text.className='datefield-text';text.setAttribute('aria-hidden','true');
 input.before(wrap);wrap.append(input,text);
 const update=()=>{const label=humanDate(input.value);text.textContent=label||'Select date';text.classList.toggle("is-empty",!label);};
 Object.defineProperty(input,'value',{configurable:true,get(){return descriptor.get.call(this);},set(next){descriptor.set.call(this,next);update();}});
 input.addEventListener('input',update);input.addEventListener('change',update);
 // Clicking anywhere on the field opens the picker (the native text is visually hidden).
 input.addEventListener('click',()=>{try{input.showPicker?.();}catch{}});
 update();
}
const scan=root=>root.querySelectorAll?.('input[type="date"]:not([data-date-field])').forEach(enhance);
scan(document);
new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes){if(node.nodeType!==1)continue;if(node.matches?.('input[type="date"]'))enhance(node);else scan(node);}}).observe(document.documentElement,{childList:true,subtree:true});
