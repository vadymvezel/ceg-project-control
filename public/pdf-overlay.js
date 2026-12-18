// Two drawing PDFs of a mark laid over each other (for example Drawn and the UKR / USA redmarks, or an older and a newer
// version). Pages are drawn by pdf.js (Mozilla, served from our own server: /vendor/…) and compared pixel by pixel:
// red = only in A, blue = only in B, black = in both. A second mode puts B over A with a transparency slider.
// Mark up: clouds, boxes, arrows and text drawn on a layer over the page, sent with a comment (@name tags someone)
// as a picture to the element's chat. Nothing is changed in the files; they are only read.
import {attachMentions} from './mention.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
let pdfjs=null;
async function loadPdfjs(){
 if(!pdfjs){pdfjs=await import('/vendor/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.mjs';}
 return pdfjs;
}
// Pixels of a page as gray (0 = ink, 255 = paper) and the two pages composed: r = B, g = b = A, so a line only in A
// is red, only in B cyan-blue, in both black. Shared with the tests.
export function composeOverlay(a,b,width,height,out){
 for(let i=0,n=width*height*4;i<n;i+=4){const la=(a[i]+a[i+1]+a[i+2])/3,lb=(b[i]+b[i+1]+b[i+2])/3;out[i]=lb;out[i+1]=la;out[i+2]=la;out[i+3]=255;}
 return out;
}
// A revision cloud round a box: half circles along each side, bulging outwards, clockwise from the top left corner.
// Angles are canvas angles (y down). Shared with the tests.
export function cloudArcs(x,y,w,h,size=16){
 const left=Math.min(x,x+w),top=Math.min(y,y+h),W=Math.abs(w),H=Math.abs(h),arcs=[];
 const side=(len,at,start,end)=>{const n=Math.max(1,Math.round(len/size)),r=len/n/2;for(let i=0;i<n;i++)arcs.push({...at(r*(2*i+1)),r,start,end});};
 side(W,d=>({x:left+d,y:top}),Math.PI,2*Math.PI);
 side(H,d=>({x:left+W,y:top+d}),-Math.PI/2,Math.PI/2);
 side(W,d=>({x:left+W-d,y:top+H}),0,Math.PI);
 side(H,d=>({x:left,y:top+H-d}),Math.PI/2,3*Math.PI/2);
 return arcs;
}
// The area of the page the markups cover, with a margin, in pixels and inside the page; null with no markups.
// Shapes keep their points as fractions of the page (0…1), so they stay in place when the zoom changes.
export function markupBounds(shapes,width,height,pad=0){
 const xs=[],ys=[];for(const s of shapes||[]){xs.push(s.x1,s.x2??s.x1);ys.push(s.y1,s.y2??s.y1);if(s.type==='text'){xs.push(s.x1+(s.w||0.15));ys.push(s.y1+(s.h||0.02));}}
 if(!xs.length)return null;
 const x=Math.max(0,Math.floor(Math.min(...xs)*width-pad)),y=Math.max(0,Math.floor(Math.min(...ys)*height-pad));
 const x2=Math.min(width,Math.ceil(Math.max(...xs)*width+pad)),y2=Math.min(height,Math.ceil(Math.max(...ys)*height+pad));
 return {x,y,w:Math.max(1,x2-x),h:Math.max(1,y2-y)};
}
// Handles of a markup in pixels: the corners of a box or cloud, both ends of an arrow, the lower right corner of a text
// (dragging it makes the letters bigger or smaller).
export function shapeHandles(s,W,H){
 const x1=s.x1*W,y1=s.y1*H,x2=(s.x2??s.x1)*W,y2=(s.y2??s.y1)*H;
 if(s.type==='arrow')return [{key:'x1y1',x:x1,y:y1},{key:'x2y2',x:x2,y:y2}];
 if(s.type==='rect'||s.type==='cloud')return [{key:'x1y1',x:x1,y:y1},{key:'x2y1',x:x2,y:y1},{key:'x2y2',x:x2,y:y2},{key:'x1y2',x:x1,y:y2}];
 return s.type==='text'&&s.w&&s.h?[{key:'size',x:x1+s.w*W,y:y1+s.h*H}]:[];
}
const segmentDistance=(px,py,ax,ay,bx,by)=>{const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/l)):0;return Math.hypot(px-(ax+t*dx),py-(ay+t*dy));};
// The markup under a point (pixels), topmost first: a handle of the selected one, else the outline of a box or cloud or
// the line of an arrow within tol, or anywhere on a text. The inside of a box is free, so marks drawn in it can be picked.
// Returns {index, part} (part 'move' or a handle key such as 'x2y1') or null. Shared with the tests.
export function hitMarkup(shapes,px,py,W,H,{selected=-1,tol=8}={}){
 const sel=shapes[selected];
 if(sel)for(const h of shapeHandles(sel,W,H))if(Math.abs(px-h.x)<=tol+4&&Math.abs(py-h.y)<=tol+4)return {index:selected,part:h.key};
 for(let i=shapes.length-1;i>=0;i--){
  const s=shapes[i],x1=s.x1*W,y1=s.y1*H,x2=(s.x2??s.x1)*W,y2=(s.y2??s.y1)*H;
  if(s.type==='text'){if(px>=x1-4&&px<=x1+(s.w||0)*W&&py>=y1-4&&py<=y1+(s.h||0)*H)return {index:i,part:'move'};continue;}
  if(s.type==='arrow'){if(segmentDistance(px,py,x1,y1,x2,y2)<=tol)return {index:i,part:'move'};continue;}
  const l=Math.min(x1,x2),r=Math.max(x1,x2),t=Math.min(y1,y2),b=Math.max(y1,y2),grow=s.type==='cloud'?tol+Math.max(10,W*0.014)/2:tol;
  const outer=px>=l-grow&&px<=r+grow&&py>=t-grow&&py<=b+grow,inner=px>l+grow&&px<r-grow&&py>t+grow&&py<b-grow;
  if(outer&&!inner)return {index:i,part:'move'};
 }
 return null;
}
// A markup moved by (dx, dy), or with one handle moved by it (fractions of the page); the size handle of a text scales
// its letters by how much taller the text gets. Shared with the tests.
export function dragShape(s,part,dx,dy){
 const o={...s};
 if(part==='move'){o.x1+=dx;o.y1+=dy;if(o.x2!=null){o.x2+=dx;o.y2+=dy;}return o;}
 if(part==='size'){o.size=Math.round(Math.min(6,Math.max(0.4,(s.size||1)*(s.h?(s.h+dy)/s.h:1)))*100)/100;return o;}
 const hx=part.slice(0,2),hy=part.slice(2);o[hx]=s[hx]+dx;o[hy]=s[hy]+dy;return o;
}
// The files of the A / B lists, grouped by stage: the folders all of them share (the category folder, e.g.
// "3-Columns 48x48") are left out, what is left names the group ("Drawn / UPDATED", "UKR Redmarks", "In USA"), and each
// file keeps its index in files. → [{label, items:[{index, file}]}], groups in the order of their first file.
export function fileGroups(files){
 const parts=files.map(f=>String(f.dir||'').split('/').map(x=>x.trim()).filter(Boolean));let common=0;
 if(files.length>1)while(parts.every(p=>p.length>common+0&&p[common]===parts[0][common])&&parts.every(p=>p.length>common+1))common++;
 const groups=new Map();
 files.forEach((file,index)=>{const rest=parts[index].slice(common),label=rest.join(' / ')||parts[index].slice(-1)[0]||'~Production';
  if(!groups.has(label))groups.set(label,{label,items:[]});groups.get(label).items.push({index,file});});
 return [...groups.values()];
}
// The file A opens on: the drawing printed last, i.e. the newest file (files are oldest first) not in a Redmarks folder
// (UKR Redmarks, Redmarks); when every file is a redmark, the newest one.
export function startFile(files){const red=f=>/red\s*-?\s*marks?/i.test(f.dir||'');for(let i=files.length-1;i>=0;i--)if(!red(files[i]))return i;return Math.max(0,files.length-1);}
// The page after a step of the arrows (delta −1 / +1), kept within 1 … count (count unknown yet: no upper end).
export function stepPage(current,delta,count){const n=Math.max(1,Math.round(Number(current)||1)+delta);return count>0?Math.min(n,count):n;}
export function createPdfOverlay({formatDate=x=>x,api=null}={}){
 const dialog=document.createElement('dialog');dialog.className='overlay-dialog';dialog.setAttribute('aria-label','Overlay PDFs');
 dialog.innerHTML=`<div class="dialoghead"><div><div class="eyebrow" data-ov-mark></div><h2 data-ov-title>Overlay PDFs</h2></div><button type="button" class="close" data-ov-close aria-label="Close the viewer">×</button></div>
  <div class="overlay-tools"><label>A <span class="ov-stage" data-ov-a-stage></span> <select data-ov-a></select></label><label data-ov-b-label>B <span class="ov-stage" data-ov-b-stage></span> <select data-ov-b></select></label>
   <span class="ov-pager"><button type="button" class="tool-button" data-ov-step="-1" title="Previous page (← or Page Up)" aria-label="Previous page">‹</button><label>Page <input type="number" min="1" value="1" data-ov-page></label><button type="button" class="tool-button" data-ov-step="1" title="Next page (→ or Page Down)" aria-label="Next page">›</button></span><span data-ov-pages class="muted"></span>
   <label>View <select data-ov-mode><option value="diff">Overlay: red = only A, blue = only B</option><option value="fade">B over A (slider)</option><option value="a">Only A</option><option value="b">Only B</option></select></label>
   <label data-ov-fade-label hidden>B <input type="range" min="0" max="100" value="50" data-ov-fade></label>
   <label>Zoom <select data-ov-zoom><option value="fit">Fit width</option><option value="1">100%</option><option value="2">200%</option><option value="3">300%</option><option value="custom" hidden>—</option></select></label>
   <label title="Move B to line it up with A (pixels)">Shift B <input type="number" value="0" step="1" data-ov-dx aria-label="Shift B right"> <input type="number" value="0" step="1" data-ov-dy aria-label="Shift B down"></label>
   ${api?'<button type="button" class="tool-button" data-mk-toggle aria-pressed="false">✎ Mark up</button>':''}</div>
  <div class="markup-bar" data-mk-bar hidden>
   <div class="markup-tools" role="toolbar" aria-label="Markup tools">
    <button type="button" class="tool-button" data-mk-tool="select" title="Pick a markup: drag it to move, drag a corner or an end to resize, Delete removes it. Markups can also be picked with the other tools">↖ Select</button>
    <button type="button" class="tool-button" data-mk-tool="cloud" title="Revision cloud: drag a box">☁ Cloud</button>
    <button type="button" class="tool-button" data-mk-tool="rect" title="Box: drag">▭ Box</button>
    <button type="button" class="tool-button" data-mk-tool="arrow" title="Arrow: drag from the tail to the point">➚ Arrow</button>
    <button type="button" class="tool-button" data-mk-tool="text" title="Text: click where it goes">T Text</button>
    <select data-mk-color aria-label="Colour"><option value="#e0201b">Red</option><option value="#1565d8">Blue</option><option value="#13893a">Green</option><option value="#c2189b">Magenta</option></select>
    <select data-mk-size aria-label="Size: line thickness or letter size" title="Size: line thickness, letter size"><option value="0.6">Small</option><option value="1" selected>Medium</option><option value="1.6">Large</option><option value="2.4">Extra large</option></select>
    <button type="button" class="tool-button" data-mk-delete title="Remove the picked markup (Delete)" disabled>🗑 Delete</button>
    <button type="button" class="tool-button" data-mk-undo title="Undo the last change">↶ Undo</button>
    <button type="button" class="tool-button" data-mk-clear>Clear</button></div>
   <div class="markup-send"><textarea rows="2" maxlength="3000" data-mk-text placeholder="Comment — type @ to tag someone, Task @name gives them a task" aria-label="Comment to the chat"></textarea>
    <button type="button" class="primary small" data-mk-send>Send to chat</button></div>
   <span class="muted" data-mk-status></span></div>
  <p class="overlay-legend" data-ov-legend><span class="ov-red">■ only in A</span> <span class="ov-blue">■ only in B</span> <span>■ in both</span> <span class="muted" data-ov-status></span></p>
  <div class="overlay-view" title="Mouse wheel: zoom in and out at the pointer · drag (or middle button): move the drawing"><div class="overlay-stage"><canvas data-ov-canvas></canvas><canvas class="markup-layer" data-mk-layer></canvas></div></div>
  <div class="overlay-pager"><button type="button" class="tool-button" data-ov-step="-1" aria-label="Previous page">‹ Previous</button><span>Page <b data-ov-page-now>1</b> of <span data-ov-page-count>—</span></span><button type="button" class="tool-button" data-ov-step="1" aria-label="Next page">Next ›</button></div>`;
 document.body.append(dialog);
 const $=s=>dialog.querySelector(s),canvas=$('[data-ov-canvas]'),layer=$('[data-mk-layer]'),view=$('.overlay-view'),status=$('[data-ov-status]'),mkStatus=$('[data-mk-status]'),text=$('[data-mk-text]');
 let lastScale=1,customScale=null,pendingScale=null,zoomTimer=null;
 let files=[],docs=new Map(),turn=0,ctx0={mark:'',code:'',category:''},shapes=[],tool='',current=null,people=null;
 $('[data-ov-close]').onclick=()=>dialog.close();
 const doc=async href=>{if(!docs.has(href)){const lib=await loadPdfjs();docs.set(href,lib.getDocument({url:href,isEvalSupported:false,standardFontDataUrl:'/vendor/standard_fonts/'}).promise);}return docs.get(href);};
 // One page drawn at a scale into a white canvas of the given size. A page drawn once is kept (the last few), so going
 // back to it is instant; a drawing still running when another page is asked for is stopped (tasks), so quick clicks on
 // the arrows do not pile up drawings and leave the viewer hanging on "Drawing…".
 const drawn=new Map(),tasks=new Set(),KEEP=12;
 const stopDrawing=()=>{for(const t of tasks)t.cancel();tasks.clear();};
 async function pageCanvas(href,number,scale,live=()=>true){const d=await doc(href),n=Math.min(Math.max(1,number),d.numPages),id=href+'#'+n+'@'+scale.toFixed(4);
  if(drawn.has(id)){const hit=drawn.get(id);drawn.delete(id);drawn.set(id,hit);return hit;}
  const page=await d.getPage(n),vp=page.getViewport({scale});if(!live())throw Object.assign(Error('Another page was asked for'),{name:'RenderingCancelledException'});
  const c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
  const task=page.render({canvasContext:ctx,viewport:vp});tasks.add(task);try{await task.promise;}finally{tasks.delete(task);}
  const out={canvas:c,pages:d.numPages,base:page.getViewport({scale:1})};drawn.set(id,out);while(drawn.size>KEEP)drawn.delete(drawn.keys().next().value);return out;}
 async function draw(){
  commitText();stopDrawing();const my=++turn,a=files[$('[data-ov-a]').value],b=files[$('[data-ov-b]').value];
  for(const k of ['a','b'])$(`[data-ov-${k}-stage]`).textContent=groupOf.get(Number($(`[data-ov-${k}]`).value))||'';
  if(!a||!b)return;
  status.textContent='Drawing…';
  try{
   const number=Number($('[data-ov-page]').value)||1,zoom=$('[data-ov-zoom]').value,first=await doc(a.href),p1=await first.getPage(Math.min(number,first.numPages)),w1=p1.getViewport({scale:1}).width;
   const scale=customScale??(zoom==='fit'?Math.max(0.5,Math.min(4,(view.clientWidth-24)/w1)):Number(zoom==='custom'?1:zoom)*1.5);lastScale=scale;
   const zs=$('[data-ov-zoom]');if(customScale){zs.querySelector('[value="custom"]').textContent=Math.round(scale/1.5*100)+'%';zs.value='custom';}
   const mode=$('[data-ov-mode]').value,only=mode==='a'||mode==='b';
   const [pa,pb]=await Promise.all([pageCanvas(a.href,number,scale,()=>my===turn),only&&a===b?null:pageCanvas(b.href,number,scale,()=>my===turn)]);if(my!==turn)return;
   const B=pb||pa;
   $('[data-ov-pages]').textContent=a===b?`${pa.pages} page(s)`:`A: ${pa.pages} page(s) · B: ${B.pages} page(s)`;
   pageCount=Math.max(pa.pages,B.pages);showPager(number);
   const width=Math.max(pa.canvas.width,B.canvas.width),height=Math.max(pa.canvas.height,B.canvas.height),dx=Number($('[data-ov-dx]').value)||0,dy=Number($('[data-ov-dy]').value)||0;
   canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');
   const plain=(src,x=0,y=0)=>{const c=document.createElement('canvas');c.width=width;c.height=height;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,width,height);g.drawImage(src,x,y);return g.getImageData(0,0,width,height);};
   $('[data-ov-fade-label]').hidden=mode!=='fade';
   if(mode==='diff'){const A=plain(pa.canvas),Bd=plain(B.canvas,dx,dy),out=ctx.createImageData(width,height);composeOverlay(A.data,Bd.data,width,height,out.data);ctx.putImageData(out,0,0);}
   else if(mode==='fade'){ctx.putImageData(plain(pa.canvas),0,0);ctx.globalAlpha=Number($('[data-ov-fade]').value)/100;ctx.drawImage(B.canvas,dx,dy);ctx.globalAlpha=1;}
   else ctx.putImageData(mode==='a'?plain(pa.canvas):plain(B.canvas,dx,dy),0,0);
   const sizes=Math.round(pa.base.width)!==Math.round(B.base.width)||Math.round(pa.base.height)!==Math.round(B.base.height);
   status.textContent=sizes?'The two pages have different sizes — they are lined up at the top left; use Shift B if needed.':'';
   layer.width=width;layer.height=height;for(const c of [canvas,layer]){c.style.width=width+'px';c.style.height=height+'px';}paint();
  }catch(e){if(my===turn&&e?.name!=='RenderingCancelledException')status.textContent='Could not draw the PDFs: '+e.message;}
 }
 for(const s of ['[data-ov-a]','[data-ov-b]','[data-ov-page]','[data-ov-mode]','[data-ov-zoom]','[data-ov-dx]','[data-ov-dy]'])$(s).onchange=draw;
 // Pages: the arrows at the top and in the bar under the drawing, or ← → / Page Up, Page Down (not while typing or
 // while a markup is picked). The bar says which page of how many.
 let pageCount=0,groupOf=new Map();
 const showPager=n=>{const c=Math.max(1,Math.min(Number(n)||1,pageCount||Infinity));$('[data-ov-page-now]').textContent=c;$('[data-ov-page-count]').textContent=pageCount||'—';
  dialog.querySelectorAll('[data-ov-step]').forEach(b=>b.disabled=b.dataset.ovStep<0?c<=1:!!pageCount&&c>=pageCount);};
 const goPage=delta=>{const input=$('[data-ov-page]'),n=stepPage(input.value,delta,pageCount);if(n===Number(input.value))return;input.value=String(n);showPager(n);draw();};
 dialog.querySelectorAll('[data-ov-step]').forEach(b=>b.onclick=()=>goPage(Number(b.dataset.ovStep)));
 dialog.addEventListener('keydown',e=>{if(selected>=0||e.altKey||e.ctrlKey||e.metaKey||/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName))return;
  const d={ArrowLeft:-1,PageUp:-1,ArrowRight:1,PageDown:1}[e.key];if(d){e.preventDefault();goPage(d);}});
 $('[data-ov-zoom]').onchange=()=>{customScale=null;pendingScale=null;draw();};
 // Mouse wheel: zoom at the pointer. The page is stretched at once and drawn sharp at the new size when the wheel rests.
 view.addEventListener('wheel',e=>{if(!canvas.width)return;e.preventDefault();
  const target=Math.max(0.3,Math.min(12,(pendingScale??lastScale)*(e.deltaY<0?1.15:1/1.15)));pendingScale=target;
  const rect=view.getBoundingClientRect(),ox=e.clientX-rect.left,oy=e.clientY-rect.top,oldW=canvas.getBoundingClientRect().width||canvas.width;
  const w=canvas.width*target/lastScale,h=canvas.height*target/lastScale,k=w/oldW,cx=view.scrollLeft+ox,cy=view.scrollTop+oy;
  for(const c of [canvas,layer]){c.style.width=w+'px';c.style.height=h+'px';}
  view.scrollLeft=cx*k-ox;view.scrollTop=cy*k-oy;
  clearTimeout(zoomTimer);zoomTimer=setTimeout(()=>{customScale=pendingScale;pendingScale=null;draw();},250);},{passive:false});
 // Drag the drawing to move it (left button when no markup tool is on; the middle button always).
 view.addEventListener('pointerdown',e=>{if(!(e.button===1||(e.button===0&&!tool)))return;if(e.target.closest('textarea,input,button,select'))return;
  e.preventDefault();const sx=e.clientX,sy=e.clientY,l=view.scrollLeft,t=view.scrollTop;view.classList.add('panning');
  const mv=ev=>{view.scrollLeft=l-(ev.clientX-sx);view.scrollTop=t-(ev.clientY-sy);},up=()=>{view.classList.remove('panning');window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);});
 $('[data-ov-fade]').oninput=draw;
 $('[data-ov-mode]').addEventListener('change',()=>{$('[data-ov-legend]').hidden=$('[data-ov-mode]').value!=='diff'&&!status.textContent;});

 // Markups: drawn on the layer over the page; points are fractions of the page. They stay live while editing: any one
 // can be picked (with every tool), moved, resized by its corners or ends, recoloured or deleted; Undo goes back a step.
 let selected=-1,drag=null,history=[];
 const save=()=>{history.push(JSON.stringify(shapes));if(history.length>100)history.shift();};
 function paint(showSelection=true){
  const g=layer.getContext('2d'),W=layer.width,H=layer.height,lw=Math.max(2,W*0.0022);g.clearRect(0,0,W,H);
  for(const s of current?[...shapes,current]:shapes){
   const k=s.size||1;g.strokeStyle=g.fillStyle=s.color;g.lineWidth=lw*k;g.lineCap=g.lineJoin='round';
   const x1=s.x1*W,y1=s.y1*H,x2=(s.x2??s.x1)*W,y2=(s.y2??s.y1)*H;
   if(s.type==='rect')g.strokeRect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1));
   else if(s.type==='cloud'){g.beginPath();for(const a of cloudArcs(x1,y1,x2-x1,y2-y1,Math.max(10,W*0.014)*Math.max(1,k)))g.arc(a.x,a.y,a.r,a.start,a.end);g.stroke();}
   else if(s.type==='arrow'){const ang=Math.atan2(y2-y1,x2-x1),head=Math.max(10,W*0.012)*Math.max(1,k*0.8);g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();
    g.beginPath();g.moveTo(x2,y2);g.lineTo(x2-head*Math.cos(ang-0.45),y2-head*Math.sin(ang-0.45));g.lineTo(x2-head*Math.cos(ang+0.45),y2-head*Math.sin(ang+0.45));g.closePath();g.fill();}
   else if(s.type==='text'){const size=textSize()*k,lines=String(s.text).split('\n'),line=size*1.25;g.font=textFont(size);g.textBaseline='top';
    const w=Math.max(...lines.map(l=>g.measureText(l).width));s.w=(w+6)/W;s.h=(lines.length*line+4)/H;
    g.fillStyle='rgba(255,255,255,.85)';g.fillRect(x1-3,y1-2,w+6,lines.length*line+4);g.fillStyle=s.color;lines.forEach((l,i)=>g.fillText(l,x1,y1+i*line));g.textBaseline='alphabetic';}
  }
  const s=shapes[selected];
  if(showSelection&&s){
   const b=markupBounds([s],W,H,6);g.save();g.setLineDash([5,4]);g.lineWidth=1.5;g.strokeStyle='#0b6fa5';g.strokeRect(b.x+0.5,b.y+0.5,b.w-1,b.h-1);g.restore();
   for(const h of shapeHandles(s,W,H)){g.fillStyle='#fff';g.strokeStyle='#0b6fa5';g.lineWidth=1.5;g.fillRect(h.x-6,h.y-6,12,12);g.strokeRect(h.x-6,h.y-6,12,12);}
  }
  const del=$('[data-mk-delete]');if(del)del.disabled=!s;
 }
 const textSize=()=>Math.max(12,layer.width*0.014),textFont=size=>`bold ${size}px Segoe UI, Arial, sans-serif`;
 const point=e=>{const r=layer.getBoundingClientRect();return {x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};};
 function setTool(t){tool=t;dialog.querySelectorAll('[data-mk-tool]').forEach(b=>{const on=b.dataset.mkTool===tool;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  layer.classList.toggle('drawing',!!tool&&tool!=='select');layer.classList.toggle('selecting',tool==='select');}
 dialog.querySelectorAll('[data-mk-tool]').forEach(b=>b.onclick=()=>setTool(tool===b.dataset.mkTool&&tool!=='select'?'select':b.dataset.mkTool));
 const colorSelect=$('[data-mk-color]');
 const sizeSelect=$('[data-mk-size]'),sizeOf=()=>Number(sizeSelect.value)||1;
 function select(i){selected=i;if(shapes[i]){colorSelect.value=shapes[i].color;const k=shapes[i].size||1,opt=[...sizeSelect.options].find(o=>Number(o.value)===k);if(opt)sizeSelect.value=opt.value;}paint();}
 sizeSelect.onchange=()=>{const s=shapes[selected];if(s&&(s.size||1)!==sizeOf()){save();s.size=sizeOf();paint();}};
 colorSelect.onchange=()=>{const s=shapes[selected];if(s&&s.color!==colorSelect.value){save();s.color=colorSelect.value;paint();}};
 function removeSelected(){if(!shapes[selected])return;save();shapes.splice(selected,1);selected=-1;paint();}
 // Text is typed right on the drawing, as in a PDF editor: a box at the click, in the chosen colour and the size it will
 // have. Enter or a click elsewhere places it, Shift+Enter starts a new line, Esc drops it. Clicking a placed text with
 // the Text tool (or double-clicking it) edits it.
 let entry=null;
 function editText(x,y,color,value,original=null,k=sizeOf()){
  const box=document.createElement('textarea'),size=textSize()*k;box.className='text-entry';box.value=value;box.setAttribute('aria-label','Text on the drawing');box.maxLength=300;
  box.style.left=x*layer.width-3+'px';box.style.top=y*layer.height-2+'px';box.style.font=textFont(size);box.style.lineHeight=size*1.25+'px';box.style.color=color;
  const fit=()=>{const g=layer.getContext('2d');g.font=textFont(size);const lines=box.value.split('\n');box.style.width=Math.max(size*6,...lines.map(l=>g.measureText(l).width))+size+'px';box.style.height=lines.length*size*1.25+8+'px';};
  box.oninput=fit;fit();
  box.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();commitText();}else if(e.key==='Escape'){e.preventDefault();entry=null;box.remove();if(original){history.pop();shapes.splice(original.at,0,original.shape);paint();}}};
  box.onblur=()=>commitText();
  layer.parentElement.append(box);entry={box,x,y,color,original,k};setTimeout(()=>box.focus(),0);
 }
 function commitText(){if(!entry)return;const {box,x,y,color,original,k}=entry;entry=null;const text=box.value.replace(/\s+$/,'').slice(0,300);box.remove();
  if(!original&&text.trim())save();
  if(text.trim()){const at=original?original.at:shapes.length;shapes.splice(at,0,{type:'text',x1:x,y1:y,text,color,size:k});selected=at;}
  paint();}
 function openText(i){const t=shapes[i];save();shapes.splice(i,1);selected=-1;paint();editText(t.x1,t.y1,t.color,t.text,{at:i,shape:t},t.size||1);}
 layer.addEventListener('pointerdown',e=>{if(!tool)return;e.preventDefault();const p=point(e),W=layer.width,H=layer.height,color=colorSelect.value;
  const hit=hitMarkup(shapes,p.x*W,p.y*H,W,H,{selected});
  if(tool==='text'&&!(hit&&hit.part!=='move')){commitText();if(hit&&shapes[hit.index].type==='text')openText(hit.index);else{selected=-1;paint();editText(p.x,p.y,color,'');}return;}
  commitText();
  if(hit){if(e.detail===2&&shapes[hit.index].type==='text'){openText(hit.index);return;}
   select(hit.index);drag={...hit,start:p,orig:{...shapes[hit.index]},moved:false};layer.setPointerCapture(e.pointerId);return;}
  if(tool==='select'){select(-1);return;}
  selected=-1;current={type:tool,x1:p.x,y1:p.y,x2:p.x,y2:p.y,color,size:sizeOf()};layer.setPointerCapture(e.pointerId);paint();});
 layer.addEventListener('pointermove',e=>{const p=point(e);
  if(drag){const dx=p.x-drag.start.x,dy=p.y-drag.start.y;if(!drag.moved){if(Math.abs(dx)*layer.width+Math.abs(dy)*layer.height<3)return;save();drag.moved=true;}
   shapes[drag.index]=dragShape(drag.orig,drag.part,dx,dy);paint();return;}
  if(current){current.x2=p.x;current.y2=p.y;paint();return;}
  if(!tool)return;const hit=hitMarkup(shapes,p.x*layer.width,p.y*layer.height,layer.width,layer.height,{selected});
  layer.style.cursor=!hit?'':hit.part==='move'?(tool==='text'&&shapes[hit.index].type==='text'?'text':'move'):(hit.part==='x1y1'||hit.part==='x2y2'||hit.part==='size'?'nwse-resize':'nesw-resize');});
 const finish=()=>{if(drag){drag=null;return;}if(!current)return;const s=current;current=null;
  if(Math.abs(s.x2-s.x1)+Math.abs(s.y2-s.y1)>0.004){save();shapes.push(s);selected=shapes.length-1;}paint();};
 layer.addEventListener('pointerup',finish);layer.addEventListener('pointercancel',finish);
 dialog.addEventListener('keydown',e=>{if(selected<0||/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName))return;
  if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();removeSelected();}
  else if(e.key==='Escape'){e.preventDefault();select(-1);}});
 $('[data-mk-delete]').onclick=removeSelected;
 $('[data-mk-undo]').onclick=()=>{commitText();if(!history.length)return;shapes=JSON.parse(history.pop());selected=-1;paint();};
 $('[data-mk-clear]').onclick=()=>{if(shapes.length&&!window.confirm('Remove all markups?'))return;if(shapes.length)save();shapes=[];selected=-1;paint();};
 function showMarkup(on){const bar=$('[data-mk-bar]');if(!bar)return;bar.hidden=!on;$('[data-mk-toggle]')?.setAttribute('aria-pressed',String(on));$('[data-mk-toggle]')?.classList.toggle('on',on);
  if(on&&!people&&api){people=[];api('/api/dialogs/users').then(list=>{people=list.filter(u=>!u.me).map(u=>({handle:u.handle||u.id,name:u.name}));}).catch(()=>{});}
  setTool(on?'select':'');}
 $('[data-mk-toggle]')&&($('[data-mk-toggle]').onclick=()=>showMarkup($('[data-mk-bar]').hidden));
 if(api)attachMentions(text,{people:()=>people||[],channel:()=>true});

 // The marked area (or, with no markups, what is on screen) as a picture under the chat's size limit.
 function snapshot(){
  const W=canvas.width,H=canvas.height,pad=Math.round(W*0.04);
  let box=markupBounds(shapes,W,H,pad);
  if(!box){const x=Math.max(0,view.scrollLeft-12),y=Math.max(0,view.scrollTop-12);box={x,y,w:Math.max(1,Math.min(W-x,view.clientWidth)),h:Math.max(1,Math.min(H-y,view.clientHeight))};}
  for(let side=1800;side>=400;side=Math.round(side*0.75)){
   paint(false);const k=Math.min(1,side/Math.max(box.w,box.h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(box.w*k));c.height=Math.max(1,Math.round(box.h*k));
   const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(canvas,box.x,box.y,box.w,box.h,0,0,c.width,c.height);g.drawImage(layer,box.x,box.y,box.w,box.h,0,0,c.width,c.height);
   paint();for(const url of [c.toDataURL('image/png'),c.toDataURL('image/jpeg',0.85)])if(url.length<1300000)return url;
  }
  throw new Error('The picture is too large; zoom out or mark a smaller area.');
 }
 $('[data-mk-send]')&&($('[data-mk-send]').onclick=async()=>{
  commitText();const words=text.value.trim();if(!shapes.length&&!words){mkStatus.textContent='Draw a markup or write a comment first.';return;}
  const btn=$('[data-mk-send]'),mode=$('[data-ov-mode]').value,a=files[$('[data-ov-a]').value],b=files[$('[data-ov-b]').value];
  const pdf=mode==='a'||a===b?a.path:mode==='b'?b.path:`${a.path} vs ${b.path}`;
  btn.disabled=true;mkStatus.textContent='Sending…';
  try{const r=await api('/api/chat/element-comment',{code:ctx0.code,element:ctx0.mark,category:ctx0.category,body:words,image:snapshot(),pdf});
   shapes=[];history=[];selected=-1;text.value='';paint();mkStatus.textContent=`Sent to chat “${r?.channel||''}”.`;}
  catch(e){mkStatus.textContent='Not sent: '+e.message;}
  finally{btn.disabled=false;}
 });
 // files: [{path, name, dir, label, modified, href}] — the PDFs of one mark (main drawings and redmarks).
 // markup: open on one drawing with the markup tools shown.
 return function open({mark,code='',category='',markup=false,files:list}){
  stopDrawing();drawn.clear();for(const p of docs.values())p.then(d=>d.destroy()).catch(()=>{});// the PDFs of the last mark are let go
  files=[...list].sort((x,y)=>String(x.modified||'').localeCompare(String(y.modified||'')));docs=new Map();ctx0={mark,code,category};shapes=[];history=[];selected=-1;drag=null;current=null;text.value='';mkStatus.textContent='';
  $('[data-ov-mark]').textContent=mark+(markup?' / MARK UP':' / PDF OVERLAY');$('[data-ov-title]').textContent=markup?'Mark up and send to chat':'Overlay PDFs';
  groupOf=new Map();const options=fileGroups(files).map(g=>`<optgroup label="${escape(g.label)}">${g.items.map(({index,file:f})=>{groupOf.set(index,g.label);return `<option value="${index}" title="${escape((f.dir||'~Production')+' / '+f.name)}">${escape(f.name)}${f.modified?' · '+escape(formatDate(f.modified)):''}</option>`;}).join('')}</optgroup>`).join('');
  $('[data-ov-a]').innerHTML=options;$('[data-ov-b]').innerHTML=options;
  // A: the drawing printed last (the newest file that is not a redmark), else the newest file; B: the newest other file
  // (usually the last redmarks, to see what changed after them). In markup mode only A is shown.
  const a=startFile(files),b=files.length-1===a?Math.max(0,a-1):files.length-1;
  $('[data-ov-a]').value=String(a);$('[data-ov-b]').value=String(b);$('[data-ov-page]').value='1';pageCount=0;showPager(1);$('[data-ov-dx]').value='0';$('[data-ov-dy]').value='0';
  $('[data-ov-mode]').value=markup||files.length<2?'a':'diff';$('[data-ov-legend]').hidden=$('[data-ov-mode]').value!=='diff';$('[data-ov-fade-label]').hidden=true;
  showMarkup(markup);
  customScale=null;pendingScale=null;if($('[data-ov-zoom]').value==='custom')$('[data-ov-zoom]').value='fit';
  if(!dialog.open)dialog.showModal();draw();
 };
}
