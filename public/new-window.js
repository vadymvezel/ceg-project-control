// Windows of CEG One beside each other (two screens: the Plan on one, Chat on the other). A page, a project window or
// the element window on a tab opens in a browser window of its own, from the ⧉ buttons, or with Ctrl + click or the
// middle mouse button on the left bar. The address says what the window shows, so a reload keeps it:
//  ?tab=team                      a page
//  ?open=26545                    the project window
//  ?open=26545&view=plan&cat=…    the element window on a tab (as in pins.js), in a category
// w=1 marks such a window: the project or element window fills it.
import {validTab} from './pins.js';

export const PAGES=['overview','schedule','team','timesheet','dialogs','news','activity','connection','access'];
const codeOk=c=>/^[\w.-]{1,32}$/.test(c);

export function windowUrl({page='',code='',view='',category=''}={}){
 const q=new URLSearchParams();
 if(code){q.set('open',code);if(view)q.set('view',view);if(view&&category)q.set('cat',category);}
 else if(page&&page!=='overview')q.set('tab',page);
 q.set('w','1');return '/?'+q;
}
// What the address asks for: {own, code, view, category}; wrong values are left out.
export function readWindow(search){
 const q=new URLSearchParams(search),code=q.get('open')||'',view=q.get('view')||'',ok=codeOk(code);
 return {own:q.get('w')==='1',code:ok?code:'',view:ok&&validTab(view)?view:'',category:ok&&validTab(view)?(q.get('cat')||'').slice(0,200):''};
}
// Opens the window, a little smaller than the screen. false when the browser blocked it.
export function openWindow(target,win=window){
 const s=win.screen,w=Math.round(s.availWidth*.85),h=Math.round(s.availHeight*.88);
 const left=(s.availLeft||0)+Math.round((s.availWidth-w)/2),top=(s.availTop||0)+Math.round((s.availHeight-h)/3);
 return !!win.open(windowUrl(target),'_blank',`popup=yes,width=${w},height=${h},left=${left},top=${top}`);
}
// A button of the left bar: a click as before; Ctrl (⌘, Shift) + click or the middle button opens a new window.
export function wantsNew(e){return !!(e.ctrlKey||e.metaKey||e.shiftKey||e.button===1);}
export function onNavClick(el,here,apart){
 el.onclick=e=>wantsNew(e)?apart():here();
 el.onmousedown=e=>{if(e.button===1)e.preventDefault();}; // no scrolling cursor
 el.onauxclick=e=>{if(e.button===1){e.preventDefault();apart();}};
}
