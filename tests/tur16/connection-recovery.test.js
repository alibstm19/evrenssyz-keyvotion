'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const os=require('node:os');
const {createPresetsService}=require('../../src/main/services/presets');
const {resolveMcpLaunch}=require('../../src/main/services/mcp-launch');
const {createProvidersService}=require('../../src/main/services/providers');
const {createChatService}=require('../../src/main/services/chat');
const {createLocalEngine}=require('../../src/main/services/local-engine');
const {createHttpClient}=require('../../src/main/services/http-client');
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kv-recovery-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
test('GitHub has a real credential path when OAuth is unavailable; secrets stay out of results',async()=>{
 let saved;const svc=createPresetsService({oauth:{configured:()=>false},integrations:{save:p=>{saved=p;return{id:'gh-test'};}}});
 const preset=svc.list().find(p=>p.id==='int-github');assert.equal(preset.authMode,'token');assert.equal(preset.fields[0].required,true);assert.ok(preset.fields[0].url.includes('github.com/settings'));
 assert.throws(()=>svc.apply({presetId:preset.id,values:{}}),/Zorunlu/);
 const secret='test-only-personal-credential';const result=await svc.apply({presetId:preset.id,values:{token:secret}});assert.equal(result.accountId,'gh-test');assert.equal(saved.token,secret);assert.equal(JSON.stringify(result).includes(secret),false);
});
test('MCP connect is actually attempted and a failed startup is not presented as ready',async()=>{
 let attempted=0;const svc=createPresetsService({mcpCatalog:require('../../src/main/services/mcp-catalog.json'),mcpRegistry:{add:()=>({id:'filesystem'}),connect:async()=>{attempted++;throw Error('Node.js eksik');}}});
 const result=await svc.apply({presetId:'mcp-filesystem',values:{}});assert.equal(attempted,1);assert.equal(result.ready,false);assert.equal(result.setupError,'Node.js eksik');
});
test('Windows npx starts the Node CLI without a command shell and preserves arguments',t=>{
 const dir=temp(t);fs.mkdirSync(path.join(dir,'node_modules/npm/bin'),{recursive:true});fs.writeFileSync(path.join(dir,'npx.cmd'),'wrapper');fs.writeFileSync(path.join(dir,'node.exe'),'fixture');fs.writeFileSync(path.join(dir,'node_modules/npm/bin/npx-cli.js'),'fixture');
 const args=['-y','@example/server','a&b'];const result=resolveMcpLaunch('npx',args,{platform:'win32',env:{PATH:dir}});
 assert.equal(result.command,path.join(dir,'node.exe'));assert.deepEqual(result.args,[path.join(dir,'node_modules/npm/bin/npx-cli.js'),...args]);
 assert.throws(()=>resolveMcpLaunch('npx',{},{platform:'win32',env:{PATH:path.join(dir,'missing')}}),/Node.js/);
});
test('provider timeout is reported as timeout, and an aborted request is not retried',async t=>{
 let calls=0;const dir=temp(t);const service=createProvidersService({baseDir:dir,http:{requestExternal:async()=>{calls++;return{ok:false,status:null,network:true,reason:'timeout'};}}});
 const provider=service.save({name:'Local fixture',baseURL:'http://127.0.0.1:9',models:['auto']}).data.provider;
 const timeout=await service.runRequest(provider.id,{pathName:'/chat/completions',timeoutMs:1000});assert.equal(timeout.error.code,'E_TIMEOUT');
 const abort=new AbortController();abort.abort();const cancelled=await service.runRequest(provider.id,{pathName:'/chat/completions',signal:abort.signal});assert.equal(cancelled.error.code,'E_CONFLICT');assert.equal(calls,1);
});
test('a normal chat request can be cancelled and its late answer does not reappear',async t=>{
 let started=false;const providers={list:()=>({ok:true,data:{providers:[]}}),defaultProvider:()=>({id:'test',models:['auto']}),runRequest:(id,request)=>new Promise(resolve=>{started=true;request.signal.addEventListener('abort',()=>resolve({ok:false,error:{code:'E_TIMEOUT'}}));})};
 const chat=createChatService({baseDir:temp(t),providers});const id=chat.create({role:'DEV'}).data.conversation.id;
 const pending=chat.send({conversationId:id,text:'Bir soru'});assert.equal(started,true);
 const stop=await chat.send({conversationId:id,workAction:'cancel-chat'});assert.equal(stop.ok,true);assert.equal((await pending).error.code,'E_CONFLICT');assert.equal(chat.get({id}).data.messages.length,1);
});
test('Turkish project names pass through the real HTTP/SSE directory boundary',async t=>{
 const dir=path.join(temp(t),'İşler-çağrı');fs.mkdirSync(dir);const engine=createLocalEngine({baseDir:dir,getProjectDir:()=>dir,providers:{list:()=>({data:{providers:[]}})}});
 const state=await engine.start({port:0,host:'127.0.0.1',password:'test-only-directory-credential'});t.after(()=>engine.stop());
 const client=createHttpClient({getConfig:()=>({baseUrl:`http://127.0.0.1:${state.port}`,projectDir:dir}),getPassword:()=>state.password});
 const made=await client.post('/api/session',{body:{title:'Türkçe proje'}});assert.equal(made.ok,true);assert.equal(made.data.data.location.directory,dir);assert.equal((await client.get('/api/session')).data.data.length,1);
});
