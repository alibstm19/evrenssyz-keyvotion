const {spawn}=require('node:child_process'); const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path'); const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..','..');
const output=path.join(root,'work','experience-smoke'); fs.mkdirSync(output,{recursive:true});
const {freePort,getJson}=require(root+'/tools/verify/lib/cdp');
(async()=>{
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
 await click('[data-nav-item="guide"]'); await new Promise(r=>setTimeout(r,300));
 assert.equal(await evaluate(`document.querySelectorAll('.kv-learn__topic').length`),12);
 await evaluate(`const search=document.querySelector('[aria-label="Rehberde ara"]'); search.value='telefon'; search.dispatchEvent(new Event('input',{bubbles:true}));`);
 assert.ok(await evaluate(`document.querySelectorAll('.kv-learn__topic').length`)>=1);
 await click('.kv-learn__topic');
 await evaluate(`Array.from(document.querySelectorAll('.kv-learn__buttons button')).find(b=>b.textContent==='Ekranda göster').click()`);
 await new Promise(r=>setTimeout(r,700));
 assert.equal(await evaluate(`document.querySelector('.kv-tour').hidden`),false);
 await click('[data-action="tour-exit"]');
 await click('[data-votion-fab]');
 await evaluate(`document.querySelector('[data-field="votion-text"]').value='bilgisayar bilgisi'; document.querySelector('[data-votion-form]').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
 await new Promise(r=>setTimeout(r,700));
 assert.ok(await evaluate(`document.querySelector('[data-votion-log]').innerText.includes('RAM')`));
 const send=await evaluate(`(()=>{const b=document.querySelector('[data-action="votion-send"]');return {w:b.offsetWidth,h:b.offsetHeight,ws:getComputedStyle(b).whiteSpace}})()`);
 assert.ok(send.w>=76);assert.equal(send.ws,'nowrap');
 fs.writeFileSync(path.join(output,'votion.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
 await click('[data-action="votion-close"]'); await click('[data-nav-item="team"]');
 const layout=await evaluate(`(()=>{const main=document.querySelector('.kv-main').getBoundingClientRect(),rail=document.querySelector('aside[data-rail]').getBoundingClientRect();return {gap:rail.left-main.right,desk:document.querySelector('.kv-desk').getBoundingClientRect().height,screenW:window.innerWidth}})()`);
 console.log('errors-before-layout',errors); console.log('support',await evaluate(`document.querySelector('[data-field=\"votion-support\"]').textContent`)); console.log('layout',layout); assert.ok(layout.gap<24 && layout.gap>=0); assert.ok(layout.desk<600);
 fs.writeFileSync(path.join(output,'team.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
 await click('[data-nav-item="guide"]');
 fs.writeFileSync(path.join(output,'guide.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
 console.log('PASS real Electron: auto-connected local engine, searchable 12-topic guide, contextual tour, Votion system-info action, send label, full-width workspace, compact team desk');
 console.log('errors',errors); assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({passed:true,checks:8,platform:process.platform},null,2));
 fs.writeFileSync(path.join(output,'final.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
 }finally{socket?.close();child.kill();}
})().catch(e=>{console.error(e);process.exit(1)});
