// Chat like a messenger: reply with a quote, emoji reactions, files of any type, search, pinned and forwarded messages,
// "online" and "…is typing". Direct messages stay private in all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStore,seedPeople} from './fixtures.mjs';
import {createChat,reactions,fileLimits} from '../chat.mjs';

const make=async()=>{const s=await seedPeople(await newStore()),chat=await createChat(s);const general=(await chat.tree('you')).groups[0].children[0].id;return {s,chat,general};};
const b64=text=>Buffer.from(text).toString('base64');
const msg=async(chat,by,id,mid)=>(await chat.messages(by,id)).messages.find(m=>m.id===mid);

test('reply quotes the original message; a reply to another conversation is refused',async()=>{
 const {chat,general}=await make(),other=(await chat.tree('you')).groups[0].children[1].id;
 const first=await chat.send({user:'you',id:general,body:'Are the stairs drawings ready?'});
 const ans=await chat.send({user:'master',id:general,body:'Yes, sent today',replyTo:first.id});
 const m=await msg(chat,'you',general,ans.id);
 assert.deepEqual([m.reply.id,m.reply.author,m.reply.text],[first.id,'you','Are the stairs drawings ready?']);
 await assert.rejects(chat.send({user:'you',id:other,body:'x',replyTo:first.id}),/this conversation/);
 // The original is deleted: the reply stays and says so.
 await chat.deleteMessage({user:'you',id:first.id});
 assert.equal((await msg(chat,'you',general,ans.id)).reply.deleted,true);
});

test('reactions: on and off per person, only the offered emoji, counted per emoji',async()=>{
 const {chat,general}=await make(),{id}=await chat.send({user:'you',id:general,body:'Release 3 is out'});
 assert.equal((await chat.react({user:'master',id,emoji:'👍'})).on,true);
 await chat.react({user:'vadym',id,emoji:'👍'});await chat.react({user:'vadym',id,emoji:'✅'});
 assert.deepEqual((await msg(chat,'you',general,id)).reactions,[{emoji:'👍',users:['master','vadym']},{emoji:'✅',users:['vadym']}]);
 assert.equal((await chat.react({user:'master',id,emoji:'👍'})).on,false,'second click takes it back');
 assert.deepEqual((await msg(chat,'you',general,id)).reactions[0].users,['vadym']);
 await assert.rejects(chat.react({user:'you',id,emoji:'💩'}),/offered/);
 assert.ok(reactions.includes('👍'));
});

test('files of any type: stored with the message, downloaded whole, checked for size and count',async()=>{
 const {chat,general}=await make();
 const r=await chat.send({user:'you',id:general,body:'',files:[{name:'Plan ..\\26520/stairs.dwg',type:'application/acad',data:b64('DWG-CONTENT')},{name:'Rebar.xlsx',type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',data:'data:application/x;base64,'+b64('XLSX')}]});
 const m=await msg(chat,'you',general,r.id);
 assert.deepEqual(m.files.map(f=>[f.name,f.size]),[['Plan .._26520_stairs.dwg',11],['Rebar.xlsx',4]]);
 assert.ok(!('data' in m.files[0]),'the list does not carry the file itself');
 const f=await chat.file('master',m.files[0].id);assert.equal(f.data.toString(),'DWG-CONTENT');
 await assert.rejects(chat.send({user:'you',id:general,files:[{name:'a',data:'not base64!'}]}),/could not be read/);
 await assert.rejects(chat.send({user:'you',id:general,files:Array(fileLimits.count+1).fill({name:'a',data:b64('x')})}),/Up to/);
 const big='A'.repeat(Math.ceil(fileLimits.each*4/3)+8);
 await assert.rejects(chat.send({user:'you',id:general,files:[{name:'huge.pdf',data:big}]}),/larger than 10 MB/);
 // Deleting the message deletes its files and reactions.
 await chat.react({user:'master',id:r.id,emoji:'👀'});await chat.deleteMessage({user:'you',id:r.id});
 await assert.rejects(chat.file('you',m.files[0].id),/not found/);
});

test('files and search in direct messages stay private',async()=>{
 const {chat}=await make(),dm=await chat.dm('you','master');
 const r=await chat.send({user:'you',id:dm.channel.id,body:'salary sheet',files:[{name:'private.pdf',type:'application/pdf',data:b64('P')}]});
 const fid=(await msg(chat,'you',dm.channel.id,r.id)).files[0].id;
 await assert.rejects(chat.file('vadym',fid),/Not your conversation/);
 await assert.rejects(chat.react({user:'vadym',id:r.id,emoji:'👍'}),/Not your conversation/);
 await assert.rejects(chat.forward({user:'vadym',id:r.id,with:'you'}),/Not your conversation/);
 assert.equal((await chat.search('vadym','salary')).results.length,0);
 assert.equal((await chat.search('master','salary')).results.length,1);
 assert.equal((await chat.search('master','private.pdf')).results[0].id,r.id,'file names are searched too');
});

test('search finds words in every channel, newest first, with where it was; % and _ are plain letters',async()=>{
 const {chat,general}=await make(),other=(await chat.tree('you')).groups[0].children[1].id;
 await chat.send({user:'you',id:general,body:'Column C12 corbel clash'});await chat.send({user:'master',id:other,body:'corbel fixed in rev 2'});await chat.send({user:'you',id:general,body:'100% done'});
 const r=await chat.search('vadym','CORBEL');
 assert.deepEqual(r.results.map(x=>x.text),['corbel fixed in rev 2','Column C12 corbel clash']);
 assert.match(r.results[0].where,/CEG-UKRAINE › /);
 assert.equal((await chat.search('you','0%')).results.length,1);assert.equal((await chat.search('you','_')).results.length,0,'too short');
 assert.equal((await chat.search('you','c_l')).results.length,0,'_ is not a wildcard');
});

test('pin and unpin: listed on top of the conversation, logged',async()=>{
 const {s,chat,general}=await make(),{id}=await chat.send({user:'you',id:general,body:'Office closed on Friday'});
 await chat.pin({user:'master',id,pinned:true});
 let d=await chat.messages('you',general);assert.deepEqual(d.pinned.map(p=>[p.id,p.pinned_by,p.text]),[[id,'master','Office closed on Friday']]);
 assert.ok(d.messages.find(m=>m.id===id).pinned_at);
 await chat.pin({user:'you',id,pinned:false});d=await chat.messages('you',general);assert.equal(d.pinned.length,0);
 assert.equal((await s.db.all("SELECT message FROM events WHERE kind='chat' AND message LIKE '%pinned%' ORDER BY id")).length,2);
 // A pinned direct message is logged without its text: the Activity log is not private.
 await chat.dm('you','master');const dm=(await s.db.get("SELECT id FROM chat_channels WHERE kind='dm' AND dm_key=?",'master|you')).id;
 const sent=await chat.send({user:'you',id:dm,body:'My salary question'});await chat.pin({user:'master',id:sent.id,pinned:true});
 const log=(await s.db.all("SELECT message FROM events WHERE kind='chat' AND message LIKE '%pinned%' ORDER BY id")).map(e=>e.message);
 assert.equal(log.some(t=>/salary|Office closed/.test(t)),false,'no message text in the log');assert.match(log.at(-1),/in a direct message/);
 await chat.send({user:'you',id:dm,body:'Task@master check my private numbers'});
 const tasks=(await s.db.all("SELECT message FROM events WHERE kind='chat' AND message LIKE '%task%' ORDER BY id")).map(e=>e.message);
 assert.equal(tasks.some(t=>/private numbers|master\|you/.test(t)),false,'a task in a direct message is logged without its text');assert.match(tasks.at(-1),/created 1 task\(s\) in a direct message/);
});

test('forward to a channel or a person copies text, image and files and names the first author',async()=>{
 const {chat,general}=await make(),other=(await chat.tree('you')).groups[0].children[1].id;
 const src=await chat.send({user:'master',id:general,body:'Embed plate detail',files:[{name:'EP-1.pdf',type:'application/pdf',data:b64('PDF')}]});
 const f=await chat.forward({user:'you',id:src.id,to:other,comment:'FYI'});
 const d=await chat.messages('you',other),copy=d.messages.find(m=>m.id===f.id);
 assert.deepEqual([copy.body,copy.author,copy.forwarded_from,copy.forwardedName,copy.files.map(x=>x.name)],['Embed plate detail','you','master','Master',['EP-1.pdf']]);
 assert.equal(d.messages.at(-2).body,'FYI','the comment comes first');
 const toDm=await chat.forward({user:'vadym',id:f.id,with:'you'});assert.equal(toDm.dm,true);
 assert.equal((await msg(chat,'you',toDm.channel,toDm.id)).forwarded_from,'master','forwarding again keeps the first author');
});

test('online and typing: seen in the last minute; typing only for people in the conversation',async()=>{
 const {chat,general}=await make(),dm=await chat.dm('you','master');
 await chat.tree('master');
 const t=await chat.tree('you');assert.equal(t.dms.find(d=>d.user==='master').online,true);assert.equal(t.dms.find(d=>d.user==='vadym').online,false);
 await chat.typing({user:'master',id:dm.channel.id});await chat.typing({user:'master',id:general});
 const live=await chat.live('you',`${dm.channel.id},${general}`);
 assert.deepEqual(live.typing[dm.channel.id].map(x=>x.id),['master']);assert.ok(live.online.includes('master'));
 assert.deepEqual(Object.keys((await chat.live('vadym',`${dm.channel.id},${general}`)).typing).map(Number),[general],'not in someone else\'s direct message');
 await assert.rejects(chat.typing({user:'vadym',id:dm.channel.id}),/Not your conversation/);
 await chat.send({user:'master',id:dm.channel.id,body:'done'});
 assert.equal((await chat.live('you',String(dm.channel.id))).typing[dm.channel.id],undefined,'sending ends typing');
});

test('message parts in the browser: quote, forwarded, files, reactions, pinned bar, typing; text is escaped',async()=>{
 const {quoteHtml,forwardHtml,filesHtml,reactionsHtml,pinsHtml,typingText,fmtSize,fileIcon}=await import('../public/chat-extras.js');
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 assert.match(quoteHtml({reply:{id:7,authorName:'Vadim',text:'<b>hi</b>'}},esc),/data-jump="7".*Vadim.*&lt;b&gt;hi/);
 assert.match(quoteHtml({reply:{id:7,deleted:true}},esc),/Deleted message/);
 assert.match(forwardHtml({forwarded_from:'ovv',forwardedName:'Vadim'},esc),/Forwarded from <b>Vadim/);
 const files=filesHtml({files:[{id:3,name:'EP-1.pdf',type:'application/pdf',size:2048},{id:4,name:'a.png',type:'image/png',size:10}]},esc);
 assert.match(files,/href="\/api\/chat\/file\?id=3&download=1" download="EP-1.pdf"/);assert.match(files,/<img class="chat-img m-file-img" src="\/api\/chat\/file\?id=4"/);
 const r=reactionsHtml({id:9,reactions:[{emoji:'👍',users:['you','master']}]},'you',id=>id.toUpperCase(),esc);
 assert.match(r,/m-react on.*title="YOU, MASTER".*👍 <b>2<\/b>/);
 assert.match(pinsHtml([{id:1,authorName:'A',text:'x'}],true,esc),/1 pinned.*data-unpin="1"/);assert.equal(pinsHtml([],true,esc),'');
 assert.equal(typingText([{name:'Vadim'}]),'Vadim is typing…');assert.equal(typingText([{name:'A'},{name:'B'},{name:'C'}]),'3 people are typing…');
 assert.deepEqual([fmtSize(900),fmtSize(2048),fmtSize(5*1048576)],['900 B','2 KB','5.0 MB']);assert.equal(fileIcon('Stairs.DWG'),'📐');
});

test('pinned chats are personal, survive as channel:<id> / dm:<user>, and go away with a deleted channel',async()=>{
 const {s,chat,general}=await make();
 assert.deepEqual((await chat.tree('you')).pins,[]);
 await chat.pinChat({user:'you',key:'channel:'+general});await chat.pinChat({user:'you',key:'dm:master'});
 await chat.pinChat({user:'you',key:'dm:master'});// pinning twice keeps one
 assert.deepEqual((await chat.tree('you')).pins.sort(),['channel:'+general,'dm:master'].sort());
 assert.deepEqual((await chat.tree('master')).pins,[],'nobody else sees your pins');
 await chat.pinChat({user:'you',key:'dm:master',pinned:false});
 assert.deepEqual((await chat.tree('you')).pins,['channel:'+general]);
 await assert.rejects(chat.pinChat({user:'you',key:'dm:you'}),/Choose/);
 await assert.rejects(chat.pinChat({user:'you',key:'dm:nobody'}),/Choose/);
 await assert.rejects(chat.pinChat({user:'you',key:'channel:abc'}),/Choose/);
 const dm=await chat.dm('you','master');await assert.rejects(chat.pinChat({user:'you',key:'channel:'+dm.channel.id}),/Choose/);
 assert.ok((await s.db.all("SELECT message FROM events WHERE kind='chat' AND message LIKE '%in their Chat list%' ORDER BY id")).length>=3,'logged');
 await chat.remove({user:'you',id:general});assert.deepEqual((await chat.tree('you')).pins,[]);
});

test('direct messages carry the time of their last message, for the Chat list',async()=>{
 const {chat}=await make(),dm=await chat.dm('you','master');
 assert.equal((await chat.tree('you')).dms.find(d=>d.user==='master').last,null);
 await chat.send({user:'you',id:dm.channel.id,body:'Hi'});
 const d=(await chat.tree('you')).dms.find(d=>d.user==='master');assert.ok(d.last&&!Number.isNaN(Date.parse(d.last)));assert.equal(d.preview,'Hi');
});

test('only the administrator creates and deletes channels; others still write in them and rename them',async()=>{
 const {chat,general}=await make();
 assert.equal((await chat.tree('you')).canManage,true);assert.equal((await chat.tree('master')).canManage,false);
 await assert.rejects(chat.create({by:'master',code:'',names:['Night shift']}),e=>e.status===403&&/administrator/.test(e.message));
 await assert.rejects(chat.remove({user:'master',id:general}),e=>e.status===403);
 const tickets=(await chat.tree('you')).groups.flatMap(g=>g.children).find(c=>c.production);
 if(tickets)await assert.rejects(chat.createProduction({by:'vadym',parentId:tickets.id,names:["DT's"]}),e=>e.status===403);
 await chat.send({user:'master',id:general,body:'Still allowed to write'});
 assert.equal((await chat.rename({user:'master',id:general,name:'Common'})).name,'Common');
 const {created}=await chat.create({by:'you',code:'',names:['Night shift']});
 assert.equal((await chat.remove({user:'you',id:created[0]})).removed.length>=1,true);
});
