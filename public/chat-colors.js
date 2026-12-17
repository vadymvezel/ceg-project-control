// The colour of the icon in a chat's header: a hue for each project, a tone for the part of the work (Erection light, Production deep).
// Hues go round the colour circle by the golden angle in the order of the project numbers, so neighbours differ clearly and
// a new project (a higher number) does not change the colours of the others. null = not a project chat.
export function projectHue(code,codes=[]){
 if(!code)return null;const list=[...new Set(codes.map(String))].sort((a,b)=>a.localeCompare(b,'en-GB',{numeric:true})),at=list.indexOf(String(code));
 const n=at>=0?at:[...String(code)].reduce((t,ch)=>(t*31+ch.charCodeAt(0))%9973,7);
 return Math.round(n*137.508%360);
}
// path = the names of the channels above it, name = its own: the first Erection or Production (Tickets) on the way down counts.
export function chatPart({path=[],name='',production=false}={}){
 for(const x of [...path.slice(1),...(path.length?[name]:[])]){if(/\berection\b/i.test(x))return 'erection';if(/\b(production|tickets)\b/i.test(x))return 'production';}
 return production?'production':'project';
}
