const {spawn}=require('node:child_process'); const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path'); const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..','..');
const output=path.join(root,'work','workflow-smoke'); fs.mkdirSync(output,{recursive:true});
const {freePort,getJson}=require(root+'/tools/verify/lib/cdp');
(async()=>{
 const http=require('node:http'); let releasePlan=null; let holdPlan=true; const calls=[];
 const fake=http.createServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;const body=text?JSON.parse(text):{};calls.push(req.url);
   const respond=data=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(data));};
   if(req.url.endsWith('/images/generations')){respond({data:[{b64_json:fs.readFileSync(path.join(root,'src/assets/icon.png')).toString('base64')}]});return;}
   const plan=body.messages?.[0]?.content?.startsWith('Proje yöneticisisin');
   const answer=()=>respond({choices:[{message:{content:plan?'İsteği planla, çıktıyı üret ve dosyayı kontrol et.':JSON.stringify({summary:'Başlangıç sitesi hazır.',files:[{path:'index.html',content:'<!doctype html><html lang="tr"><title>Test</title><h1>Gerçek çıktı</h1></html>'}]})}}]});
   if(plan && holdPlan){releasePlan=()=>{holdPlan=false;answer();};return;} answer();
 });await new Promise(r=>fake.listen(0,'127.0.0.1',r));
 const providerPort=fake.address().port;
 const port=await freePort(); const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kv36-ui-'));
 fs.mkdirSync(path.join(profile,'project'),{recursive:true});
 fs.writeFileSync(path.join(profile,'config.json'),JSON.stringify({projectDir:path.join(profile,'project')}));
 const child=spawn(root+'/src/node_modules/electron/dist/'+(process.platform==='win32'?'electron.exe':'electron'),['--no-sandbox','--ozone-platform=headless','--disable-gpu','--password-store=basic','--remote-debugging-port='+port,'--user-data-dir='+profile,root+'/src'],{stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',d=>{stderr+=d});
 let socket;try {
 let tab; for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,200)); try{tab=(await getJson(port,'/json/list')).find(x=>x.type==='page');if(tab)break}catch{}}
 if(!tab)throw new Error('No tab '+stderr.slice(-2000));
 socket=new WebSocket(tab.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();const errors=[];
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){pending.get(m.id)?.(m);pending.delete(m.id)} if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text+' '+m.params.exceptionDetails.exception?.description)};
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,m=>m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result));socket.send(JSON.stringify({id:n,method,params}))});
 const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value};
 await cdp('Runtime.enable'); await cdp('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});await new Promise(r=>setTimeout(r,2000));
 let connected = false;
 for (let attempt = 0; attempt < 50; attempt++) {
   if (await evaluate(`Boolean(window.keyvotion && document.querySelector('[data-action="onboard-skip"]'))`)) {
     const state = await evaluate('window.keyvotion.server.status()'); if (state.data?.connected) { connected = true; break; }
   }
   await new Promise(resolve => setTimeout(resolve, 200));
 }
 assert.equal(await evaluate(`document.querySelector('[data-crash-root]').hidden`), true);
 assert.equal(connected,true,'Local engine did not auto-connect');
 await evaluate(`document.querySelector('[data-action="onboard-skip"]').click()`);await new Promise(r=>setTimeout(r,500));
 const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
 const poll=async(fn,label)=>{for(let i=0;i<150;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+label)};
 const saved=await evaluate(`window.keyvotion.provider.save({provider:{name:'Isolated test model',baseURL:'http://127.0.0.1:${providerPort}',models:['auto','gpt-image-test']},confirmToken:crypto.randomUUID()})`);assert.equal(saved.ok,true);
 await click('[data-nav-item="chat"]');await click('[data-action="chat-new"]');await new Promise(r=>setTimeout(r,300));
 const send=async text=>{await evaluate(`document.querySelector('[data-field="chat-text"]').value=${JSON.stringify(text)}; document.querySelector('[data-action="chat-send"]').click()`)};
 await send('Benim için küçük bir web sitesi hazırla');
 await poll(()=>releasePlan!==null,'planning request');
 await poll(()=>evaluate(`Boolean(document.querySelector('[data-work-center="chat"] [data-work-state="running"]'))`),'visible running work');
 await send('ne oldu');
 await poll(()=>evaluate(`document.querySelector('[data-chat-thread]').innerText.includes('adım tamamlandı')`),'follow-up while job running');
 await click('[data-nav-item="team"]');
 const team=await evaluate('window.keyvotion.team.list()');assert.ok(team.data.counts.busy>=1,'No actual busy team member');
 fs.writeFileSync(path.join(output,'running.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
 releasePlan();
 await poll(()=>evaluate(`Boolean(document.querySelector('[data-work-center="team"] [data-work-state="completed"]'))`),'completed work');
 const runs=(await evaluate('window.keyvotion.chat.get({workList:true})')).data.runs; const run=runs[0];
 assert.equal(run.state,'completed');assert.ok(fs.readFileSync(run.artifacts[0].path,'utf8').includes('Gerçek çıktı'));
 const board=await evaluate('window.keyvotion.board.read()');assert.equal(board.data.rows.find(row=>row.id===run.taskId).status,'bitti');
 const reports=await evaluate('window.keyvotion.reports.list()');assert.ok(reports.data.reports.some(report=>report.taskId===run.taskId));
 // A second job: stop it while the provider is pending, then resume from durable state.
 holdPlan=true;releasePlan=null;await click('[data-nav-item="chat"]');await click('[data-action="chat-new"]');await new Promise(r=>setTimeout(r,200));
 await send('İkinci bir tanıtım sayfası yap');await poll(()=>releasePlan!==null,'second planning request');
 let latest=(await evaluate('window.keyvotion.chat.get({workList:true})')).data.runs.at(-1);
 const cancelled=await evaluate(`window.keyvotion.chat.send({conversationId:${JSON.stringify(latest.conversationId)},text:'durdur',workAction:'cancel',confirmToken:crypto.randomUUID()})`);assert.equal(cancelled.data.work.state,'cancelled');
 releasePlan();await new Promise(r=>setTimeout(r,200));
 const resumed=await evaluate(`window.keyvotion.chat.send({conversationId:${JSON.stringify(latest.conversationId)},text:'devam et',workAction:'resume',confirmToken:crypto.randomUUID()})`);assert.equal(resumed.ok,true);
 await poll(async()=>((await evaluate('window.keyvotion.chat.get({workList:true})')).data.runs.at(-1).state==='completed'),'resume');
 // Actual HTTP image adapter writes a real PNG response into the project.
 await click('[data-action="chat-new"]');await new Promise(r=>setTimeout(r,200));await send('Ağaçta oturan bir maymun görseli üret');
 await poll(async()=>((await evaluate('window.keyvotion.chat.get({workList:true})')).data.runs.at(-1).kind==='image'),'image job');
 await poll(async()=>((await evaluate('window.keyvotion.chat.get({workList:true})')).data.runs.at(-1).state==='completed'),'image output');
 const image=(await evaluate('window.keyvotion.chat.get({workList:true})')).data.runs.at(-1).artifacts[0];assert.ok(image.name.endsWith('.png'));assert.ok(calls.some(url=>url.endsWith('/images/generations')));
 await click('[data-nav-item="reports"]');await new Promise(r=>setTimeout(r,500));
 fs.writeFileSync(path.join(output,'results.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
 await click('[data-nav-item="connect"]');await poll(()=>evaluate(`Boolean(document.querySelector('[data-preset-item][data-preset-id="int-github"]'))`),'connection gallery');
 await click('[data-preset-item][data-preset-id="int-github"]');
 assert.equal(await evaluate(`document.querySelector('[data-preset-input="token"]').type`),'password');
 assert.equal(await evaluate(`document.querySelector('[data-preset-connect]').disabled`),false);
 console.log('PASS actual Electron: durable dispatch, live agent busy state, follow-up during provider request, generated files, board/report result, cancel/resume, HTTP image generation, GitHub credential setup');
 console.log('errors',errors); assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({passed:true,checks:8,platform:process.platform},null,2));
 fs.writeFileSync(path.join(output,'final.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
 }finally{socket?.close();child.kill();fake.closeAllConnections();fake.close();}
})().catch(e=>{console.error(e);process.exit(1)});
