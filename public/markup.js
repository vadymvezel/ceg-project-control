// Picture viewer with markup: a screen someone sent in Chat opens full screen (small pictures enlarged up to 3×) with a toolbar (pen, line, arrow, box,
// text, colour, thickness, undo). With a comment it is sent straight back to the same chat as a reply.
// The drawing is kept as a list of shapes over the picture, so Undo removes the last one; nothing changes the original.
import {attachMentions} from './mention.js';
// No inline styles in markup (CSP): sizes and positions are set through el.style in code.

export const markupColors=['#e53935','#fdd835','#43a047','#1e88e5','#111111','#ffffff'];
export const markupTools=[['pen','✎','Pen'],['line','╱','Line'],['arrow','↗','Arrow'],['rect','▭','Box'],['text','T','Text']];

// Draws one shape on a 2D context. unit = line width for "medium" on this picture.
export function drawShape(g,s,unit){
 g.save();g.strokeStyle=g.fillStyle=s.color;g.lineWidth=unit*s.size;g.lineCap=g.lineJoin='round';
 if(s.tool==='pen'){g.beginPath();s.pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();}
 else if(s.tool==='line'||s.tool==='arrow'){
  g.beginPath();g.moveTo(s.a[0],s.a[1]);g.lineTo(s.b[0],s.b[1]);g.stroke();
  if(s.tool==='arrow'){const ang=Math.atan2(s.b[1]-s.a[1],s.b[0]-s.a[0]),L=Math.max(10,unit*s.size*4.5);
   g.beginPath();g.moveTo(s.b[0],s.b[1]);g.lineTo(s.b[0]-L*Math.cos(ang-0.45),s.b[1]-L*Math.sin(ang-0.45));g.lineTo(s.b[0]-L*Math.cos(ang+0.45),s.b[1]-L*Math.sin(ang+0.45));g.closePath();g.fill();}
 }
 else if(s.tool==='rect'){g.strokeRect(Math.min(s.a[0],s.b[0]),Math.min(s.a[1],s.b[1]),Math.abs(s.b[0]-s.a[0]),Math.abs(s.b[1]-s.a[1]));}
 else if(s.tool==='text'){
  const px=Math.round(unit*s.size*7+8);g.font=`600 ${px}px "Segoe UI", Arial, sans-serif`;g.textBaseline='top';
  // A light or dark outline keeps the text readable on any drawing.
  g.lineWidth=Math.max(2,px/7);g.strokeStyle=s.color==='#ffffff'||s.color==='#fdd835'?'rgba(0,0,0,.75)':'rgba(255,255,255,.9)';
  String(s.text).split('\n').forEach((line,i)=>{g.strokeText(line,s.a[0],s.a[1]+i*px*1.2);g.fillText(line,s.a[0],s.a[1]+i*px*1.2);});
 }
 g.restore();
}
// The marked picture as a JPEG data URL under the chat limit (longest side ≤ 1600 px, ≤ 1.3 MB).
export function exportMarked(img,shapes,doc=document){
 const k=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),w=Math.round(img.naturalWidth*k),h=Math.round(img.naturalHeight*k);
 const c=doc.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(img,0,0,w,h);
 g.scale(k,k);const unit=unitOf(img.naturalWidth,img.naturalHeight);for(const s of shapes)drawShape(g,s,unit);
 let q=.88,u=c.toDataURL('image/jpeg',q);while(u.length>1300000&&q>.4){q-=.12;u=c.toDataURL('image/jpeg',q);}
 if(u.length>1300000)throw Error('The marked picture is too large to send.');return u;
}
// Medium line width in picture pixels: about 1/900 of the longer side, so marks look the same on small and large screens.
export const unitOf=(w,h)=>Math.max(0.6,Math.max(w,h)/900);

// Opens the viewer. send(comment, image) posts the reply; without send the picture can only be marked and copied.
export function openMarkup(src,{send=null,title='Picture',people=null}={}){
 document.querySelector('.mk-viewer')?.remove();
 const box=document.createElement('div');box.className='mk-viewer';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label',title);
 box.innerHTML=`<div class="mk-bar" role="toolbar" aria-label="Markup tools">
  <span class="mk-group">${markupTools.map(([k,icon,label])=>`<button type="button" class="mk-tool" data-tool="${k}" title="${label}" aria-label="${label}">${icon}</button>`).join('')}</span>
  <span class="mk-group">${markupColors.map(c=>`<button type="button" class="mk-color" data-color="${c}" title="Colour" aria-label="Colour ${c}"></button>`).join('')}</span>
  <span class="mk-group">${[[1,'Thin'],[2,'Medium'],[3.5,'Thick']].map(([v,l])=>`<button type="button" class="mk-size" data-size="${v}" title="${l}" aria-label="${l}"><i></i></button>`).join('')}</span>
  <span class="mk-group"><button type="button" class="mk-btn" data-undo title="Undo (Ctrl+Z)">↶ Undo</button><button type="button" class="mk-btn" data-clear title="Remove all marks">Clear</button></span>
  <span class="mk-spacer"></span><button type="button" class="mk-x" data-close aria-label="Close" title="Close (Esc)">×</button></div>
  <div class="mk-stage"><canvas class="mk-canvas" aria-label="Picture with your marks"></canvas><textarea class="mk-text" hidden rows="1" placeholder="Type, Enter to place" aria-label="Text on the picture"></textarea></div>
  ${send?`<form class="mk-send"><input class="mk-comment" maxlength="2000" placeholder="Comment for the chat (optional)" aria-label="Comment"><button type="submit" class="primary mk-go" disabled>Send to chat</button><span class="mk-hint">Draw on the picture, then send it back as a reply.</span></form>`:''}`;
 document.body.append(box);
 const cv=box.querySelector('canvas'),g=cv.getContext('2d'),txt=box.querySelector('.mk-text'),img=new Image();
 let tool='arrow',color=markupColors[0],size=2,shapes=[],cur=null,unit=2,scale=1;
 const sel=()=>{box.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===tool));box.querySelectorAll('[data-color]').forEach(b=>b.classList.toggle('on',b.dataset.color===color));box.querySelectorAll('[data-size]').forEach(b=>b.classList.toggle('on',Number(b.dataset.size)===size));cv.dataset.tool=tool;};
 box.querySelectorAll('[data-color]').forEach(b=>{b.style.background=b.dataset.color;});
 box.querySelectorAll('[data-size] i').forEach(i=>{const v=Number(i.parentElement.dataset.size);i.style.width=i.style.height=Math.round(4+v*3)+'px';});
 const fit=()=>{const st=box.querySelector('.mk-stage').getBoundingClientRect(),k=Math.min(3,(st.width-16)/img.naturalWidth,(st.height-16)/img.naturalHeight);scale=k;cv.style.width=Math.round(img.naturalWidth*k)+'px';cv.style.height=Math.round(img.naturalHeight*k)+'px';};
 const redraw=()=>{g.clearRect(0,0,cv.width,cv.height);g.drawImage(img,0,0);for(const s of shapes)drawShape(g,s,unit);if(cur)drawShape(g,cur,unit);const go=box.querySelector('.mk-go');if(go)go.disabled=!shapes.length&&!box.querySelector('.mk-comment').value.trim();};
 img.onload=()=>{cv.width=img.naturalWidth;cv.height=img.naturalHeight;unit=unitOf(cv.width,cv.height);fit();redraw();};img.src=src;
 const at=e=>{const r=cv.getBoundingClientRect();return [Math.round((e.clientX-r.left)/scale),Math.round((e.clientY-r.top)/scale)];};
 function placeText(){const t=txt.value.trim();if(t&&txt.dataset.x)shapes.push({tool:'text',color,size,a:[Number(txt.dataset.x),Number(txt.dataset.y)],text:t});txt.hidden=true;txt.value='';delete txt.dataset.x;redraw();}
 cv.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;e.preventDefault();const p=at(e);
  if(tool==='text'){if(!txt.hidden)placeText();const r=cv.getBoundingClientRect(),st=box.querySelector('.mk-stage').getBoundingClientRect();txt.dataset.x=p[0];txt.dataset.y=p[1];txt.hidden=false;txt.style.left=(e.clientX-st.left)+'px';txt.style.top=(e.clientY-st.top)+'px';txt.style.color=color;txt.style.fontSize=Math.max(12,Math.round((unit*size*7+8)*scale))+'px';void r;setTimeout(()=>txt.focus(),0);return;}
  cv.setPointerCapture(e.pointerId);cur=tool==='pen'?{tool,color,size,pts:[p]}:{tool,color,size,a:p,b:p};redraw();
 });
 // Keep the text box focused: a click on the canvas must not move the focus away from it.
 cv.addEventListener('mousedown',e=>e.preventDefault());
 cv.addEventListener('click',()=>{if(!txt.hidden)txt.focus();});
 cv.addEventListener('pointermove',e=>{if(!cur)return;const p=at(e);if(cur.tool==='pen')cur.pts.push(p);else cur.b=p;redraw();});
 const end=()=>{if(!cur)return;const s=cur;cur=null;const tiny=s.tool==='pen'?s.pts.length<2:Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])<3;if(!tiny)shapes.push(s);redraw();};
 cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);
 txt.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();placeText();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();txt.hidden=true;txt.value='';}});
 txt.addEventListener('blur',()=>setTimeout(()=>{if(!txt.hidden)placeText();},120));
 box.querySelector('.mk-bar').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.tool){if(!txt.hidden)placeText();tool=b.dataset.tool;}else if(b.dataset.color){color=b.dataset.color;}else if(b.dataset.size){size=Number(b.dataset.size);}
  else if('undo' in b.dataset){shapes.pop();redraw();}else if('clear' in b.dataset){if(shapes.length&&confirm('Remove all your marks?')){shapes=[];redraw();}}else if('close' in b.dataset){close();}sel();});
 const comment=box.querySelector('.mk-comment');comment?.addEventListener('input',redraw);if(comment&&people)attachMentions(comment,{people,channel:()=>true});
 box.querySelector('.mk-send')?.addEventListener('submit',async e=>{e.preventDefault();if(!txt.hidden)placeText();const go=box.querySelector('.mk-go');go.disabled=true;go.textContent='Sending…';
  try{await send(comment.value.trim(),shapes.length?exportMarked(img,shapes):null);box.remove();cleanup();}catch(err){go.disabled=false;go.textContent='Send to chat';alert(err.message);}});
 const key=e=>{if(e.key==='Escape'&&txt.hidden){close();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&txt.hidden&&document.activeElement!==comment){e.preventDefault();shapes.pop();redraw();}};
 const cleanup=()=>{document.removeEventListener('keydown',key);window.removeEventListener('resize',onResize);};
 function close(){if(shapes.length&&!confirm('Close without sending your marks?'))return;box.remove();cleanup();}
 const onResize=()=>{if(img.naturalWidth)fit();};
 box.addEventListener('pointerdown',e=>{if(e.target===box||e.target.classList.contains('mk-stage'))close();});
 document.addEventListener('keydown',key);window.addEventListener('resize',onResize);sel();
 box.querySelector(`[data-tool="${tool}"]`).focus();
 return {close};
}
