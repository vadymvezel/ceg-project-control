// Pop-up notifications: a card at the right of the screen for each new Issues notification, direct message or @mention,
// and, while CEG One is in a background tab or the browser is minimised, a Windows notification (once the person allows it).
// Cards stay until read or closed while the page is hidden; on screen they fade after 10 seconds unless the mouse is on them.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reasons={mention:'mentioned you',assigned:'assigned an issue to you',reply:'replied',status:'changed an issue',solution:'proposed a solution'};
const headline=i=>i.kind==='dm'?`${i.from} wrote to you`:i.kind==='mention'?`${i.from} mentioned you`:`${i.from||'Someone'} ${reasons[i.reason]||i.reason||'updated an issue'}`;
const ASK_KEY='ceg.notify.asked',SECONDS=10,MAX_CARDS=4;

export function createNotifier({api,onOpen,intervalMs=15000}){
 const stack=document.createElement('div');stack.className='notify-stack';stack.setAttribute('aria-live','polite');document.body.append(stack);
 const system=()=>'Notification' in window&&window.isSecureContext;
 let cursor=null,timer=null;
 function remove(card){card.classList.add('leaving');setTimeout(()=>card.remove(),250);}
 function arm(card){
  // The countdown runs only while the page is visible and the mouse is not on the card.
  clearTimeout(card.timer);if(document.hidden||card.matches(':hover'))return;card.timer=setTimeout(()=>remove(card),SECONDS*1000);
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
  if(!document.hidden||!system()||Notification.permission!=='granted')return;
  try{const n=new Notification(headline(i),{body:[i.title,i.text].filter(Boolean).join('\n'),tag:'ceg-'+i.key,icon:'/ceg-one-mark.svg'});n.onclick=()=>{window.focus();n.close();onOpen(i.open);};}catch{}
 }
 // One-time offer to turn on Windows notifications (the browser only asks after a click).
 function offer(){
  if(!system()||Notification.permission!=='default'||localStorage.getItem(ASK_KEY))return;
  const el=document.createElement('div');el.className='notify-card notify-offer';
  el.innerHTML='<div class="notify-open"><b>Notifications in Windows</b><small>Get a Windows notification about messages for you while CEG One is in the background.</small><span class="notify-actions"><button type="button" class="primary" data-yes>Turn on</button><button type="button" class="button" data-no>Not now</button></span></div>';
  el.querySelector('[data-yes]').onclick=async()=>{localStorage.setItem(ASK_KEY,'1');remove(el);try{await Notification.requestPermission();}catch{}};
  el.querySelector('[data-no]').onclick=()=>{localStorage.setItem(ASK_KEY,'1');remove(el);};
  stack.append(el);
 }
 async function poll(){
  try{
   const r=await api('/api/notify'+(cursor?`?d=${cursor.d}&c=${cursor.c}`:''));cursor=r.cursor;
   for(const i of r.items){card(i);windows(i);}
  }catch{}
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){[...stack.querySelectorAll('.notify-card:not(.notify-offer)')].forEach(arm);poll();}});
 return {
  async start(){await poll();offer();clearInterval(timer);timer=setInterval(poll,intervalMs);}
 };
}
