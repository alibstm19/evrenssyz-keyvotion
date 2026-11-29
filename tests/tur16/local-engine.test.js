'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLocalEngine } = require('../../src/main/services/local-engine');
const { createServerManager } = require('../../src/main/services/server-manager');
const { createHttpClient } = require('../../src/main/services/http-client');
const { createSettings } = require('../../src/main/services/settings');
const { createEventsService } = require('../../src/main/services/events');
const waitFor = async predicate => { for (let i = 0; i < 100; i++) { if (await predicate()) return; await new Promise(r => setTimeout(r, 20)); } assert.fail('Timed out'); };
async function harness(t, chat) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-local-engine-'));
  const settings = createSettings({ baseDir, defaultProjectDir: baseDir, envPassword: () => undefined });
  const providers = { chat: chat || (async () => ({ ok: true, data: { text: 'Gerçek test yanıtı', usage: { prompt_tokens: 10, completion_tokens: 5 } } })), list: () => ({ ok: true, data: { providers: [] } }) };
  const engine = createLocalEngine({ baseDir, providers, getProjectDir: () => baseDir });
  const result = await engine.start({ port: 0, host: '127.0.0.1', password: 'test-only-runtime-credential' });
  settings.set({ serverURL: `http://127.0.0.1:${result.port}` }); settings.setRuntimePassword(result.password);
  const client = createHttpClient({ getConfig: settings.connection, getPassword: settings.getPassword });
  t.after(async () => { await engine.stop(); fs.rmSync(baseDir, { recursive: true, force: true }); });
  return { engine, client, settings, providers, baseDir, result };
}
test('local engine: real authenticated HTTP, no Origin access, no password on disk', async t => {
  const h = await harness(t);
  const info = await h.client.info(); assert.equal(info.ok, true); assert.equal(info.data.engine, 'keyvotion-local');
  assert.equal((await fetch(`http://127.0.0.1:${h.result.port}/api/info`)).status, 401);
  assert.equal((await fetch(`http://127.0.0.1:${h.result.port}/api/info`, { headers: { authorization: `Basic ${Buffer.from('opencode:' + h.result.password).toString('base64')}`, origin: 'https://example.com' } })).status, 401);
  assert.equal(fs.existsSync(path.join(h.baseDir, 'secrets.bin')), false);
  assert.equal(fs.readFileSync(path.join(h.baseDir, 'config.json'), 'utf8').includes(h.result.password), false);
});
test('local engine: session lifecycle, real provider result, duplicate prompt suppression and restart persistence', async t => {
  let calls = 0; const h = await harness(t, async () => { calls++; return { ok: true, data: { text: 'Tamamlandı' } }; });
  const created = await h.client.post('/api/session', { body: { title: 'Test ajanı' } }); assert.equal(created.ok, true); const id = created.data.data.id;
  const route = `/api/session/${id}`;
  assert.equal((await h.client.post(route + '/prompt', { body: { text: 'Yardım et' }, idempotencyKey: 'once' })).ok, true);
  await waitFor(async () => (await h.client.get(route + '/message')).data.data.length === 2);
  await h.client.post(route + '/prompt', { body: { text: 'Yardım et' }, idempotencyKey: 'once' }); assert.equal(calls, 1);
  assert.equal((await h.client.get(route + '/message')).data.data[1].text, 'Tamamlandı');
  await h.engine.stop();
  const restored = createLocalEngine({ baseDir: h.baseDir, providers: h.providers, getProjectDir: () => h.baseDir });
  const running = await restored.start({ port: 0, host: '127.0.0.1', password: 'new-credential' });
  t.after(() => restored.stop()); h.settings.set({ serverURL: `http://127.0.0.1:${running.port}` }); h.settings.setRuntimePassword('new-credential');
  assert.equal((await h.client.get(route)).data.data.title, 'Test ajanı');
  assert.equal((await h.client.post(route + '/archive', { body: {} })).ok, true);
  assert.equal((await h.client.get('/api/session')).data.data.length, 0);
});
test('local engine: interruption rejects late provider response and keeps failure visible', async t => {
  let finish; const h = await harness(t, () => new Promise(resolve => { finish = resolve; }));
  const id = (await h.client.post('/api/session', { body: { title: 'Stop test' } })).data.data.id;
  await h.client.post(`/api/session/${id}/prompt`, { body: { text: 'Uzun iş' } });
  await h.client.post(`/api/session/${id}/interrupt`, { body: {} });
  finish({ ok: true, data: { text: 'Kabul edilmemeli' } }); await new Promise(r => setTimeout(r, 30));
  assert.equal((await h.client.get(`/api/session/${id}/message`)).data.data.length, 1);
});
test('server manager: configured baseUrl is used and built-in restart recovers without user password', async t => {
  const h = await harness(t); await h.engine.stop();
  const manager = createServerManager({ settings: h.settings, httpClient: h.client, localEngine: h.engine });
  assert.equal(manager._internals.target().port, h.result.port);
  const [first, second] = await Promise.all([manager.start(), manager.start()]); assert.equal(first.ok, true); assert.equal(second.ok, true); assert.equal(first.data.connected, true); assert.equal(first.data.mode, 'builtin');
  await manager.stop(); assert.equal((await manager.status()).data.connected, false);
  assert.equal((await manager.start()).data.connected, true);
});
test('local engine: actual SSE event connection and session events', async t => {
  const h = await harness(t); const received = [];
  const events = createEventsService({ http: h.client, onEvent: packet => received.push(packet.type) });
  t.after(() => events.stop()); events.start();
  await waitFor(() => received.includes('server.connected'));
  await h.client.post('/api/session', { body: { title: 'SSE' } });
  await waitFor(() => received.includes('session.created'));
});
test('automatic team activation creates real sessions and reuses them on retry', async t => {
  const h = await harness(t);
  const { createRoster } = require('../../src/main/services/roster');
  const { createSessionsService } = require('../../src/main/services/sessions');
  const { activateTeam } = require('../../src/main/services/team-activation');
  const roster = createRoster({ getProjectDir: () => h.baseDir, getBackupRoot: () => path.join(h.baseDir, 'backups') });
  assert.equal(roster.applyPlan([{ code: 'LDR', role: 'Lider', responsibility: 'Planla' }, { code: 'DEV', role: 'Geliştirici' }]).ok, true);
  const sessions = createSessionsService({ http: h.client, roster, getProjectDir: () => h.baseDir });
  const first = await activateTeam({ roster, sessions }); assert.equal(first.ok, true, JSON.stringify(first)); assert.equal(first.data.created.length, 2);
  const second = await activateTeam({ roster, sessions }); assert.equal(second.ok, true); assert.equal(second.data.reused.length, 2);
  const list = await sessions.list(); assert.equal(list.data.sessions.length, 2); assert.equal(list.data.counts.missing, 0);
});
