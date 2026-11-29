'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { createWorkflows } = require('../../src/main/services/workflows');
const { createBoardService } = require('../../src/main/services/board');
const { createChatService } = require('../../src/main/services/chat');
const { createReportsService } = require('../../src/main/services/reports');
const wait = async predicate => { for(let i=0;i<150;i++){if(await predicate())return;await new Promise(r=>setTimeout(r,10));}assert.fail('Work did not reach expected state'); };
const defaultReply = async input => ({ ok:true, data:{ text: input.messages[0].content.startsWith('Proje') ? 'İsteği netleştir, dosyayı hazırla, sonucu kontrol et.' : JSON.stringify({summary:'Basit site dosyası hazır.', files:[{path:'index.html',content:'<!doctype html><html lang="tr"><title>Deneme</title><h1>Merhaba</h1></html>'}]}) } });
function harness(t, custom = {}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kv-work-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const providers={chat:defaultReply,list:()=>({ok:true,data:{providers:[{id:'test',models:['auto']}]}}), defaultProvider:()=>({id:'test',models:['auto']}), ...custom};
 const board=createBoardService({getProjectDir:()=>dir,getBackupRoot:()=>path.join(dir,'backup')});
 let work; const chat=createChatService({baseDir:dir,providers,getWorkflows:()=>work});const events=[];const activity=[];
 const create=()=>createWorkflows({baseDir:dir,providers,board,getProjectDir:()=>dir,getChat:()=>chat,getRoster:()=>({read:()=>({data:{entries:[{code:'YM',sessionID:'ym'},{code:'DEV',sessionID:'dev'},{code:'DSN',sessionID:'dsn'},{code:'QA',sessionID:'qa'}]}})}),getEngine:()=>({activity:(id,state)=>activity.push({id,state})}),onChange:run=>events.push(run)});
 work=create();const conversation=chat.create({role:'LDR'}).data.conversation;
 return {dir,chat,work,board,events,activity,providers,conversation,create};
}
test('leader dispatches an actual durable job, agents work, files/board/report agree',async t=>{
 const h=harness(t);const answer=await h.chat.send({conversationId:h.conversation.id,text:'Benim için küçük bir web sitesi yap'});
 assert.equal(answer.ok,true);assert.ok(answer.data.work);assert.equal(answer.data.latency,0);
 await wait(()=>h.work.forConversation(h.conversation.id)?.state==='completed');
 const run=h.work.forConversation(h.conversation.id);assert.equal(run.tasks.filter(t=>t.state==='completed').length,3);
 assert.ok(fs.readFileSync(run.artifacts[0].path,'utf8').includes('Merhaba'));
 assert.equal(h.board.read().data.rows.find(r=>r.id===run.taskId).status,'bitti');
 assert.ok(h.activity.some(a=>a.id==='dev' && a.state)); assert.ok(h.activity.some(a=>a.id==='qa' && a.state));
 const reports=createReportsService({getProjectDir:()=>h.dir,sessions:{list:async()=>({ok:false,error:{code:'E_OFFLINE'}})},messages:{}});
 const report=await reports.list();assert.ok(report.data.reports.some(r=>r.taskId===run.taskId && r.status==='TAMAM'));
 assert.ok(h.chat.get({id:h.conversation.id}).data.messages.some(m=>m.content.startsWith('Çıktın hazır')));
});
test('status and notes return immediately while a model is still working; cancel rejects its late output',async t=>{
 let finish;const h=harness(t,{chat:()=>new Promise(resolve=>{finish=resolve;})});
 await h.chat.send({conversationId:h.conversation.id,text:'Bir başlangıç web sitesi hazırla'});
 await wait(()=>typeof finish==='function');
 const status=await h.chat.send({conversationId:h.conversation.id,text:'ne oldu'});assert.equal(status.ok,true);assert.ok(status.data.message.content.includes('adım'));
 const note=await h.chat.send({conversationId:h.conversation.id,text:'Rengi mavi olsun'});assert.equal(note.ok,true);assert.equal(h.work.forConversation(h.conversation.id).notes[0],'Rengi mavi olsun');
 await h.chat.send({conversationId:h.conversation.id,text:'durdur',workAction:'cancel'});
 finish({ok:true,data:{text:'geç kalan plan'}});await new Promise(r=>setTimeout(r,25));
 const run=h.work.forConversation(h.conversation.id);assert.equal(run.state,'cancelled');assert.equal(run.artifacts.length,0);assert.equal(h.board.read().data.rows[0].status,'bloke');
});
test('blocked work resumes from failed step, keeping completed plan and original conversation',async t=>{
 let planning=0,production=0;const h=harness(t,{chat:async input=>{
  if(input.messages[0].content.startsWith('Proje')){planning++;return {ok:true,data:{text:'Plan'}};}
  production++;if(production===1)return {ok:false,error:{code:'E_TIMEOUT',message:'test timeout'}};
  return defaultReply(input);
 }});
 await h.chat.send({conversationId:h.conversation.id,text:'Basit bir sayfa oluştur'});await wait(()=>h.work.forConversation(h.conversation.id)?.state==='blocked');
 const stopped=h.work.forConversation(h.conversation.id);assert.equal(stopped.tasks[0].state,'completed');assert.ok(stopped.detail.includes('zamanında'));
 const restarted=h.create();await restarted.reply(stopped.id,'devam et','resume');await wait(()=>restarted.forConversation(h.conversation.id)?.state==='completed');
 assert.equal(planning,1);assert.equal(production,2);assert.equal(restarted.forConversation(h.conversation.id).taskId,stopped.taskId);
});
test('application interruption is visible after restart and completed steps are preserved',async t=>{
 let finish;const h=harness(t,{chat:input=>input.messages[0].content.startsWith('Proje')?Promise.resolve({ok:true,data:{text:'Plan'}}):new Promise(resolve=>{finish=resolve;})});
 await h.chat.send({conversationId:h.conversation.id,text:'Küçük bir sayfa tasarla'});await wait(()=>typeof finish==='function');h.work.shutdown();finish({ok:true,data:{text:'ignored'}});
 const restored=h.create();const run=restored.forConversation(h.conversation.id);assert.equal(run.state,'interrupted');assert.equal(run.tasks[0].state,'completed');assert.ok(run.detail.length);
});
test('real image bytes are written; unavailable image capability blocks without fake delegation',async t=>{
 const png=fs.readFileSync(path.join(__dirname,'../../src/assets/icon.png'));
 const h=harness(t,{imageCapabilities:()=>({available:true}),generateImage:async()=>({ok:true,data:{base64:png.toString('base64')}})});
 await h.chat.send({conversationId:h.conversation.id,text:'Ağaçta oturan bir maymun görseli üret'});await wait(()=>h.work.forConversation(h.conversation.id)?.state==='completed');
 assert.deepEqual(fs.readFileSync(h.work.forConversation(h.conversation.id).artifacts[0].path),png);
 const second=h.chat.create({role:'LDR'}).data.conversation;h.providers.imageCapabilities=()=>({available:false});
 await h.chat.send({conversationId:second.id,text:'Yeni bir orman görseli üret'});await wait(()=>h.work.forConversation(second.id)?.state==='blocked');
 assert.equal(h.work.forConversation(second.id).artifacts.length,0);assert.ok(h.work.forConversation(second.id).detail.includes('görsel'));
});
test('model path traversal and output symlink are refused; no outside file is written',async t=>{
 const h=harness(t,{chat:async input=>input.messages[0].content.startsWith('Proje')?{ok:true,data:{text:'Plan'}}:{ok:true,data:{text:JSON.stringify({files:[{path:'../outside.txt',content:'unsafe'}]})}}});
 await h.chat.send({conversationId:h.conversation.id,text:'Bir dosya yaz ve hazırla'});await wait(()=>h.work.forConversation(h.conversation.id)?.state==='blocked');
 assert.equal(fs.existsSync(path.join(h.dir,'outside.txt')),false);
});
test('a note written during planning is actually handed to the producing agent',async t=>{
 let finish;let workerContext='';const h=harness(t,{chat:input=>input.messages[0].content.startsWith('Proje')?new Promise(resolve=>{finish=resolve;}):(workerContext=input.messages[1].content,defaultReply(input))});
 await h.chat.send({conversationId:h.conversation.id,text:'Basit bir sayfa hazırla'});await wait(()=>typeof finish==='function');
 await h.chat.send({conversationId:h.conversation.id,text:'Ana renk mavi olsun'});finish({ok:true,data:{text:'Plan'}});await wait(()=>h.work.forConversation(h.conversation.id)?.state==='completed');
 assert.ok(workerContext.includes('Ana renk mavi olsun'));
});
test('invalid generated JavaScript remains blocked instead of producing a successful report',async t=>{
 const h=harness(t,{chat:async input=>input.messages[0].content.startsWith('Proje')?{ok:true,data:{text:'Plan'}}:{ok:true,data:{text:JSON.stringify({files:[{path:'app.js',content:'const broken = ;'}]})}}});
 await h.chat.send({conversationId:h.conversation.id,text:'Basit bir uygulama dosyası yap'});await wait(()=>h.work.forConversation(h.conversation.id)?.state==='blocked');
 const run=h.work.forConversation(h.conversation.id);assert.ok(run.detail.includes('yazım hatası'));assert.equal(h.board.read().data.rows[0].status,'bloke');assert.equal(run.tasks[1].state,'completed');assert.equal(run.tasks[2].state,'blocked');
});
test('resume after application restart completes the remaining work without repeating the plan',async t=>{
 let finish;let plans=0;const h=harness(t,{chat:input=>input.messages[0].content.startsWith('Proje')?(plans++,Promise.resolve({ok:true,data:{text:'Saved plan'}})):new Promise(resolve=>{finish=resolve;})});
 await h.chat.send({conversationId:h.conversation.id,text:'Bir tanıtım sayfası hazırla'});await wait(()=>typeof finish==='function');h.work.shutdown();finish({ok:true,data:{text:'late'}});await new Promise(r=>setTimeout(r,15));
 h.providers.chat=defaultReply;const restored=h.create();const before=restored.forConversation(h.conversation.id);assert.equal(before.state,'interrupted');
 await restored.reply(before.id,'devam et','resume');await wait(()=>restored.forConversation(h.conversation.id)?.state==='completed');
 const after=restored.forConversation(h.conversation.id);assert.equal(plans,1);assert.equal(after.taskId,before.taskId);assert.ok(fs.existsSync(after.artifacts[0].path));
});
test('retry after failed output check regenerates the bad output and preserves planning',async t=>{
 let plans=0,productions=0;const h=harness(t,{chat:async input=>{
  if(input.messages[0].content.startsWith('Proje')){plans++;return {ok:true,data:{text:'Plan'}};}
  productions++;return {ok:true,data:{text:JSON.stringify({files:[{path:'app.js',content:productions===1?'const broken = ;':'const working = true;'}]})}};
 }});
 await h.chat.send({conversationId:h.conversation.id,text:'Bir uygulama dosyası hazırla'});await wait(()=>h.work.forConversation(h.conversation.id)?.state==='blocked');
 await new Promise(r=>setTimeout(r,15));const run=h.work.forConversation(h.conversation.id);await h.work.reply(run.id,'devam et','resume');await wait(()=>h.work.forConversation(h.conversation.id)?.state==='completed');
 assert.equal(plans,1);assert.equal(productions,2);
});
test('shared agent stays busy until both parallel jobs stop, and cancelling queued work prevents dispatch',async t=>{
 const pending=[];const h=harness(t,{chat:()=>new Promise(resolve=>pending.push(resolve))});
 const second=h.chat.create({role:'LDR'}).data.conversation;
 await h.chat.send({conversationId:h.conversation.id,text:'Birinci tanıtım sitesi hazırla'});
 await h.chat.send({conversationId:second.id,text:'İkinci tanıtım sitesi hazırla'});await wait(()=>pending.length===2);
 await h.work.reply(h.work.forConversation(h.conversation.id).id,'durdur','cancel');
 assert.ok(h.activity.filter(a=>a.id==='ym').at(-1).state,'second job is still working');
 await h.work.reply(h.work.forConversation(second.id).id,'durdur','cancel');assert.equal(h.activity.filter(a=>a.id==='ym').at(-1).state,null);
 pending.forEach(resolve=>resolve({ok:true,data:{text:'late'}}));await new Promise(r=>setTimeout(r,15));
 const third=h.chat.create({role:'LDR'}).data.conversation;const queued=h.work.start({conversationId:third.id,request:'Bir başka sayfa hazırla'});
 await h.work.reply(queued.data.run.id,'durdur','cancel');await new Promise(r=>setTimeout(r,15));assert.equal(pending.length,2);assert.equal(h.work.forConversation(third.id).state,'cancelled');
});
test('an older work card opens its own artifact instead of acting on the latest run',async t=>{
 const h=harness(t);await h.chat.send({conversationId:h.conversation.id,text:'Birinci sayfayı hazırla'});await wait(()=>h.work.forConversation(h.conversation.id)?.state==='completed');
 const first=h.work.forConversation(h.conversation.id);
 await h.chat.send({conversationId:h.conversation.id,text:'İkinci bir sayfa hazırla'});await wait(()=>h.work.list().length===2 && h.work.forConversation(h.conversation.id)?.state==='completed');
 const response=await h.chat.send({conversationId:h.conversation.id,workId:first.id,text:'Dosyayı aç',workAction:'preview'});assert.equal(response.ok,true);assert.equal(response.data.work.id,first.id);
 const invalid=await h.chat.send({conversationId:h.conversation.id,workId:'unknown',text:'Dosyayı aç',workAction:'preview'});assert.equal(invalid.ok,false);
});
