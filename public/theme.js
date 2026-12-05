// Colour theme of CEG One: Light, Dark or Hybrid (dark frame, light chat cards). Loaded in <head> before the page is
// drawn, so the chosen theme never flickers. The choice is kept in this browser (localStorage), like the other view settings.
(function(){
 var KEY='ceg.theme',THEMES=['light','dark','hybrid'];
 function chosen(){try{var t=localStorage.getItem(KEY);return THEMES.indexOf(t)>=0?t:'hybrid';}catch(e){return 'hybrid';}}
 function apply(t){
  document.documentElement.setAttribute('data-theme',t);
  var buttons=document.querySelectorAll('[data-theme-pick]');
  for(var i=0;i<buttons.length;i++){var on=buttons[i].getAttribute('data-theme-pick')===t;buttons[i].classList.toggle('selected',on);buttons[i].setAttribute('aria-pressed',String(on));}
 }
 apply(chosen());
 document.addEventListener('DOMContentLoaded',function(){
  apply(chosen());
  document.addEventListener('click',function(e){
   var b=e.target.closest&&e.target.closest('[data-theme-pick]');if(!b)return;
   var t=b.getAttribute('data-theme-pick');try{localStorage.setItem(KEY,t);}catch(x){}apply(t);
  });
  // The glowing lines of the Chat side panel brighten where the mouse is (decoration only).
  document.addEventListener('pointermove',function(e){
   var p=e.target.closest&&e.target.closest('.chat-nav');if(!p)return;var r=p.getBoundingClientRect();
   p.style.setProperty('--beam-x',((e.clientX-r.left)/r.width*100).toFixed(1)+'%');p.style.setProperty('--beam-y',((e.clientY-r.top)/r.height*100).toFixed(1)+'%');
  });
  // The profile menu in the header closes on a click elsewhere or Esc.
  document.addEventListener('click',function(e){var m=document.getElementById('userChip');if(m&&m.open&&!m.contains(e.target))m.open=false;});
  document.addEventListener('keydown',function(e){var m=document.getElementById('userChip');if(e.key==='Escape'&&m&&m.open){m.open=false;m.querySelector('summary').focus();}});
 });
})();
