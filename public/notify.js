// Pop-up notifications: a card at the right of the screen for each new Issues notification, direct message or @mention,
// and, while the person is not looking at CEG One (another program in front, a background tab, the window minimised),
// a Windows notification once they allow it. A bell with a slash next to the Issues bell turns them on at any time.
// Cards stay until read or closed while the page is hidden; on screen they fade after 10 seconds unless the mouse is on them.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reasons={mention:'mentioned you',assigned:'assigned an issue to you',reply:'replied',status:'changed an issue',solution:'proposed a solution'};
const headline=i=>i.kind==='notice'?(i.from?`${i.from} · CEG One`:'CEG One'):i.kind==='dm'?`${i.from} wrote to you`:i.kind==='mention'?`${i.from} mentioned you`:`${i.from||'Someone'} ${reasons[i.reason]||i.reason||'updated an issue'}`;
// Text of a Windows notification, short and easy to read: who and where in the title, the message itself below it.
// Direct message: "Vadim" / the message. Mention: "Vadim · #Erection · 26535" / the message.
// Issue: "Vadim replied · 26535 · Title" / the message.
export function windowsText(i){
 if(i.kind==='notice')return {title:i.title,body:[i.from?'From '+i.from:'',i.text].filter(Boolean).join(' · ')};
 if(i.kind==='dm')return {title:i.from||'Direct message',body:i.text||'Direct message'};
 if(i.kind==='mention')return {title:`${i.from||'Someone'} · ${i.title}`,body:i.text||'mentioned you'};
 return {title:`${headline(i)} · ${i.title}`,body:i.text||''};
}
const ASK_KEY='ceg.notify.asked',SECONDS=10,MAX_CARDS=4;
// Whether Windows notifications can be shown: unsupported (no Notification API), insecure (not https or this PC),
// or the browser's permission: granted, denied or default (not asked yet).
export function windowsState(win){
 if(!win||!('Notification' in win))return 'unsupported';
 if(!win.isSecureContext)return 'insecure';
 return win.Notification.permission;
}
// The person is not looking at CEG One: hidden tab or minimised window, or another program (or browser window) in
// front. document.hidden alone stays false while the window is merely behind another program.
export const away=doc=>!!doc.hidden||!(doc.hasFocus?.()??true);
const switchText={
 default:'Turn on Windows notifications',
 denied:'Windows notifications are blocked for this site. Click the padlock left of the address, set Notifications to Allow, then reload the page.',
 insecure:'Windows notifications need the https address of CEG One (or this PC).'
};

// quiet(): the person chose Do not disturb, so no pop-ups (the messages still wait in Chat and the bell).
export function createNotifier({api,onOpen,intervalMs=15000,quiet=()=>false}){
 const stack=document.createElement('div');stack.className='notify-stack';stack.setAttribute('aria-live','polite');document.body.append(stack);
 const system=()=>['granted','denied','default'].includes(windowsState(window));
 // Bell with a slash next to the Issues bell, only while Windows notifications are off.
 const toggle=document.createElement('button');toggle.type='button';toggle.className='notify-switch';toggle.textContent='🔕';
 toggle.onclick=async()=>{
  const s=windowsState(window);
  if(s==='default'){localStorage.setItem(ASK_KEY,'1');stack.querySelector('.notify-offer')?.remove();try{await Notification.requestPermission();}catch{}refresh();if(windowsState(window)==='granted')info('Windows notifications are on','You will get one when a message for you arrives while CEG One is not in front.');}
  else info('Windows notifications are off',switchText[s]||'This browser cannot show Windows notifications.');
 };
 function refresh(){const s=windowsState(window);toggle.hidden=s==='granted'||s==='unsupported';toggle.title=switchText[s]||'';toggle.setAttribute('aria-label',toggle.title||'Windows notifications');}
 function info(title,text){const el=document.createElement('div');el.className='notify-card notify-info';el.innerHTML=`<div class="notify-open"><b>${esc(title)}</b><small>${esc(text)}</small></div><button type="button" class="notify-close" aria-label="Close">×</button>`;el.querySelector('.notify-close').onclick=()=>remove(el);stack.prepend(el);arm(el);}
 let cursor=null,timer=null;
 function remove(card){card.classList.add('leaving');setTimeout(()=>card.remove(),250);}
 function arm(card){
  // The countdown runs only while the page is visible and the mouse is not on the card.
  clearTimeout(card.timer);if(away(document)||card.matches(':hover'))return;card.timer=setTimeout(()=>remove(card),SECONDS*1000);
 }
 function card(i){
  const el=document.createElement('div');el.className=`notify-card notify-${i.kind}`;el.setAttribute('role','status');
  el.innerHTML=`<button type="button" class="notify-open"><b>${esc(headline(i))}</b><span>${esc(i.title)}</span>${i.text?`<small>${esc(i.text)}</small>`:''}</button><button type="button" class="notify-close" aria-label="Close">×</button>`;
  el.querySelector('.notify-open').onclick=()=>{remove(el);onOpen(i.open);};
  el.querySelector('.notify-close').onclick=()=>remove(el);
  el.onmouseenter=()=>clearTimeout(el.timer);el.onmouseleave=()=>arm(el);
  stack.prepend(el);while(stack.children.length>MAX_CARDS)stack.lastElementChild.remove();arm(el);
 }
 function windows(i){
  if(!away(document)||windowsState(window)!=='granted')return;
  // Windows draws the notification itself (colours, font, "via Microsoft Edge"); we choose only the words and the picture.
  const t=windowsText(i);
  try{const n=new Notification(t.title,{body:t.body,tag:'ceg-'+i.key,icon:i.photo||'/ceg-one-192.png'});n.onclick=()=>{window.focus();n.close();onOpen(i.open);};}catch{}
 }
 // One-time offer to turn on Windows notifications (the browser only asks after a click).
 function offer(){
  if(!system()||Notification.permission!=='default'||localStorage.getItem(ASK_KEY))return;
  const el=document.createElement('div');el.className='notify-card notify-offer';
  el.innerHTML='<div class="notify-open"><b>Notifications in Windows</b><small>Get a Windows notification about messages for you while you work in other programs. You can also turn them on later with 🔕 at the top.</small><span class="notify-actions"><button type="button" class="primary" data-yes>Turn on</button><button type="button" class="button" data-no>Not now</button></span></div>';
  el.querySelector('[data-yes]').onclick=async()=>{localStorage.setItem(ASK_KEY,'1');remove(el);try{await Notification.requestPermission();}catch{}refresh();};
  el.querySelector('[data-no]').onclick=()=>{localStorage.setItem(ASK_KEY,'1');remove(el);};
  stack.append(el);
 }
 async function poll(){
  try{
   const r=await api('/api/notify'+(cursor?`?d=${cursor.d}&c=${cursor.c}${cursor.n!=null?`&n=${cursor.n}`:''}`:''));cursor=r.cursor;
   if(!quiet())for(const i of r.items){card(i);windows(i);}
  }catch{}
 }
 const back=()=>{if(!away(document)){[...stack.querySelectorAll('.notify-card:not(.notify-offer)')].forEach(arm);poll();}refresh();};
 document.addEventListener('visibilitychange',back);window.addEventListener('focus',back);
 return {
  async start(){document.querySelector('.header-right')?.prepend(toggle);refresh();await poll();offer();clearInterval(timer);timer=setInterval(poll,intervalMs);}
 };
}
