// PDF overlay: two pages compared pixel by pixel — red = only in A, blue = only in B, black = in both, white = paper.
import test from 'node:test';
import assert from 'node:assert/strict';
import {composeOverlay,cloudArcs,markupBounds,hitMarkup,dragShape,shapeHandles} from '../public/pdf-overlay.js';

test('overlay colours: only A is red, only B is blue, both black, paper white',()=>{
 const px=(...v)=>Uint8ClampedArray.from(v.flatMap(x=>[x,x,x,255]));
 const a=px(0,0,255,255),b=px(0,255,0,255),out=composeOverlay(a,b,4,1,new Uint8ClampedArray(16));
 assert.deepEqual([...out.slice(0,3)],[0,0,0],'in both');assert.deepEqual([...out.slice(4,7)],[255,0,0],'only A');
 assert.deepEqual([...out.slice(8,11)],[0,255,255],'only B');assert.deepEqual([...out.slice(12,15)],[255,255,255],'paper');
});

test('a revision cloud runs round the box in half circles, bulging outwards on each side',()=>{
 const arcs=cloudArcs(10,20,100,40,20);
 assert.equal(arcs.length,5+2+5+2,'about one bump per 20 px of each side');
 assert.deepEqual([arcs[0].x,arcs[0].y,arcs[0].r],[20,20,10],'first bump at the top left');
 assert.ok(arcs.slice(0,5).every(a=>a.y===20&&a.start===Math.PI),'top side bulges up');
 assert.ok(arcs.slice(5,7).every(a=>a.x===110&&a.start===-Math.PI/2),'right side bulges right');
 assert.deepEqual(cloudArcs(110,60,-100,-40,20).map(a=>a.x),arcs.map(a=>a.x),'dragged backwards gives the same cloud');
});

test('the picture covers the markups with a margin, stays inside the page, and is null without markups',()=>{
 assert.equal(markupBounds([],1000,800),null);
 assert.deepEqual(markupBounds([{type:'rect',x1:0.2,y1:0.5,x2:0.1,y2:0.25}],1000,800,20),{x:80,y:180,w:140,h:240});
 assert.deepEqual(markupBounds([{type:'arrow',x1:0,y1:0,x2:1,y2:1}],1000,800,50),{x:0,y:0,w:1000,h:800},'clamped to the page');
 const t=markupBounds([{type:'text',x1:0.5,y1:0.5,w:0.1,h:0.0625}],1000,800);assert.deepEqual([t.x,t.y,t.w,t.h],[500,400,100,50],'text: from its top left, its width and height (several lines)');
});

test('markups stay live: a box is picked on its outline (its inside stays free), an arrow on its line, a text anywhere on it; topmost first',()=>{
 const W=1000,H=1000,shapes=[{type:'rect',x1:0.1,y1:0.1,x2:0.5,y2:0.5},{type:'arrow',x1:0.2,y1:0.2,x2:0.4,y2:0.4},{type:'text',x1:0.7,y1:0.7,w:0.1,h:0.03,text:'A'}];
 assert.deepEqual(hitMarkup(shapes,100,300,W,H),{index:0,part:'move'},'left side of the box');
 assert.deepEqual(hitMarkup(shapes,305,300,W,H),{index:1,part:'move'},'the arrow inside the box');
 assert.equal(hitMarkup(shapes,250,400,W,H),null,'empty inside of the box');
 assert.deepEqual(hitMarkup(shapes,750,715,W,H),{index:2,part:'move'},'on the text');
 assert.deepEqual(hitMarkup(shapes,503,497,W,H,{selected:0}),{index:0,part:'x2y2'},'a corner handle of the picked box');
 assert.deepEqual(hitMarkup(shapes,503,497,W,H),{index:0,part:'move'},'not picked: the corner just moves it');
 assert.deepEqual(shapeHandles(shapes[1],W,H).map(h=>h.key),['x1y1','x2y2']);assert.deepEqual(shapeHandles(shapes[2],W,H).map(h=>[h.key,h.x,h.y]),[['size',800,730]],'a text has a size handle at its lower right corner');
});

test('dragging moves a markup whole, or one corner / end of it',()=>{
 const box={type:'rect',x1:0.1,y1:0.1,x2:0.5,y2:0.5,color:'#e0201b'};
 assert.deepEqual(dragShape(box,'move',0.1,0.2),{...box,x1:0.2,y1:0.30000000000000004,x2:0.6,y2:0.7});
 assert.deepEqual(dragShape(box,'x2y1',0.1,-0.05),{...box,x2:0.6,y1:0.05});
 const t={type:'text',x1:0.3,y1:0.3,text:'A'};assert.deepEqual(dragShape(t,'move',0.1,0),{...t,x1:0.4});
 assert.equal(box.x1,0.1,'the original is not changed');
 const word={type:'text',x1:0.3,y1:0.3,h:0.02,text:'A'};assert.equal(dragShape(word,'size',0.5,0.02).size,2,'twice as tall: letters twice as big');
 assert.equal(dragShape({...word,size:2},'size',0,-0.019).size,0.4,'never smaller than 0.4');assert.equal(dragShape(word,'size',0,1).size,6,'nor bigger than 6');
});

test('the A / B lists leave out the category folder and group the files by stage',async()=>{
 const {fileGroups}=await import('../public/pdf-overlay.js');
 const files=[{dir:'3-Columns 48x48/Drawn/UKR Redmarks',name:'C48-1112G_OVP.pdf'},{dir:'3-Columns 48x48/Redmarks',name:'C48-1112G-KRM.pdf'},
  {dir:'3-Columns 48x48/Drawn/UKR Redmarks',name:'C48-1112G_OVP(2).pdf'},{dir:'3-Columns 48x48/In USA',name:'C48-1112G.pdf'},{dir:'3-Columns 48x48/Drawn/UPDATED',name:'C48-1112G.pdf'}];
 assert.deepEqual(fileGroups(files).map(g=>[g.label,g.items.map(i=>i.index)]),[['Drawn / UKR Redmarks',[0,2]],['Redmarks',[1]],['In USA',[3]],['Drawn / UPDATED',[4]]]);
 assert.deepEqual(fileGroups([{dir:'Walls/Drawn',name:'a.pdf'},{dir:'Walls/Drawn',name:'b.pdf'}]).map(g=>g.label),['Drawn'],'one folder left is still named');
 assert.deepEqual(fileGroups([{dir:'',name:'a.pdf'}]).map(g=>g.label),['~Production']);
});

test('the page arrows stay within the pages of the drawings',async()=>{
 const {stepPage}=await import('../public/pdf-overlay.js');
 assert.equal(stepPage(1,-1,7),1);assert.equal(stepPage(2,1,7),3);assert.equal(stepPage(7,1,7),7);assert.equal(stepPage('',1,0),2,'pages not known yet');
 const src=await (await import('node:fs/promises')).readFile(new URL('../public/pdf-overlay.js',import.meta.url),'utf8');
 assert.match(src,/class="overlay-pager"/,'a bar under the drawing');assert.match(src,/ArrowLeft:-1,PageUp:-1,ArrowRight:1,PageDown:1/);
});

test('A opens on the drawing printed last, not on a later redmark',async()=>{
 const {startFile}=await import('../public/pdf-overlay.js');
 const d='3-Columns 48x48';// oldest first, as the viewer sorts them
 const files=[{dir:d+'/Drawn/UKR Redmarks'},{dir:d+'/Redmarks'},{dir:d+'/In USA'},{dir:d+'/Redmarks'},{dir:d+'/Drawn/UPDATED'}];
 assert.equal(startFile(files),4);
 assert.equal(startFile([...files.slice(0,4)]),2,'a redmark after the last print does not win');
 assert.equal(startFile([{dir:d+'/Redmarks'},{dir:d+'/Drawn/UKR Redmarks'}]),1,'only redmarks: the newest');
 assert.equal(startFile([]),0);
});

test('a page change stops the drawing still running and drawn pages are kept',async()=>{
 const src=await (await import('node:fs/promises')).readFile(new URL('../public/pdf-overlay.js',import.meta.url),'utf8');
 assert.match(src,/commitText\(\);stopDrawing\(\);const my=\+\+turn/,'each draw stops the one before');
 assert.match(src,/tasks\.add\(task\);try\{await task\.promise;\}finally\{tasks\.delete\(task\);\}/);
 assert.match(src,/e\?\.name!=='RenderingCancelledException'/,'a stopped drawing is not an error');
 assert.match(src,/while\(drawn\.size>KEEP\)/,'only the last pages are kept');
 assert.match(src,/p\.then\(d=>d\.destroy\(\)\)/,'the PDFs of the last mark are let go');
});
