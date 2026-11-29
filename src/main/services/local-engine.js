'use strict';
/** Bundled Keyvotion session engine. No external executable or download required.
 * Implements the console's 2.2 protocol, not an OpenCode coding agent.
 * Only loopback, per-run Basic auth, no CORS, bounded bodies/history, no key storage.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, randomBytes, timingSafeEqual } = require('node:crypto');

function createLocalEngine({ baseDir, providers, getProjectDir }) {
  const file = path.join(baseDir, 'engine', 'sessions.json');
  let sessions = [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(raw)) sessions = raw.filter(s => s && typeof s.id === 'string' && Array.isArray(s.messages)).slice(-500);
  } catch { /* fresh installation */ }
  let server = null;
  let heartbeat = null;
  let secret = '';
  let address = null;
  let startup = null;
  const streams = new Set();
  const jobs = new Map();
  const activities = new Map();
  const dedupe = new Map();
  const sameProject = (s, directory) => s.location?.directory === directory;
  const publicSession = s => { const { messages, ...meta } = s; return { ...meta, task: activities.get(s.id)?.title || null, stage: activities.get(s.id)?.stage || null }; };
  function persist() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(sessions), { mode: 0o600 });
    fs.renameSync(temp, file);
  }
  function event(type, sessionID) {
    const chunk = `event: ${type}\ndata: ${JSON.stringify({ sessionID })}\n\n`;
    for (const stream of streams) if (!stream.destroyed) stream.write(chunk);
  }
  function message(session, role, text) {
    const item = { id: randomUUID(), role, text: String(text).slice(0, 24000), time: { created: Date.now() } };
    session.messages.push(item);
    session.messages = session.messages.slice(-100);
    session.time.updated = Date.now();
    return item;
  }
  async function complete(session, text, job) {
    try {
      const history = session.messages.slice(-20).map(m => ({ role: m.role, content: m.text }));
      const res = await providers.chat({
        messages: [{ role: 'system', content: `Keyvotion yerel ekip motorundasın. Rolün: ${session.title}. İstenen işi açıkça yanıtla. Yalnız sohbet ve planlama yapabilirsin; dosya değiştirdiğini, komut çalıştırdığını veya başka ajanlara iş gönderdiğini iddia etme. Yapılmamış işleri yapılmış gibi raporlama.` }, ...history],
        ...(session.model?.providerID ? { providerId: session.model.providerID, model: session.model.id } : {}),
        timeoutMs: 90000
      });
      if (job.cancelled || jobs.get(session.id) !== job) return;
      if (!res?.ok) {
        message(session, 'assistant', `İşlem tamamlanamadı: ${res?.error?.message || 'Model yanıt vermedi.'}`);
        session.outcome = 'failed';
        event('session.execution.failed', session.id);
      } else {
        message(session, 'assistant', res.data.text);
        session.outcome = 'completed';
        if (res.data.usage) {
          session.tokens = { input: res.data.usage.prompt_tokens || 0, output: res.data.usage.completion_tokens || 0 };
        }
        event('session.text.ended', session.id);
        event('session.execution.succeeded', session.id);
      }
    } catch {
      if (!job.cancelled && jobs.get(session.id) === job) {
        message(session, 'assistant', 'Model çağrısı tamamlanamadı. Sağlayıcı bağlantısını kontrol edip yeniden dene.');
        session.outcome = 'failed'; event('session.execution.failed', session.id);
      }
    } finally {
      if (jobs.get(session.id) === job) {
        jobs.delete(session.id); session.time.idle = Date.now();
        try { persist(); } catch { /* request handler reports disk failures on next write */ }
        event('session.idle', session.id);
      }
    }
  }
  async function bodyOf(req) {
    const chunks = []; let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 32768) throw Object.assign(new Error('İstek çok büyük.'), { status: 413 });
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks).toString('utf8');
    try { return body ? JSON.parse(body) : {}; } catch { throw Object.assign(new Error('Geçersiz JSON.'), { status: 400 }); }
  }
  async function handle(req, res) {
    const send = (status, data) => { if (!res.destroyed) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(data)); } };
    const expected = Buffer.from(`Basic ${Buffer.from(`opencode:${secret}`).toString('base64')}`);
    const supplied = Buffer.from(req.headers.authorization || '');
    if (req.headers.origin || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) { send(401, { error: 'Yetkisiz istek.' }); return; }
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const route = url.pathname;
      const method = req.method;
      const rawDirectory = String(req.headers['x-opencode-directory'] || getProjectDir());
      const directory = req.headers['x-keyvotion-directory-encoding'] === 'uri' ? decodeURIComponent(rawDirectory) : rawDirectory;
      if (method === 'GET' && route === '/api/info') { send(200, { version: '2.2.0', engine: 'keyvotion-local', engineVersion: '1.0.0', capabilities: ['sessions', 'chat', 'events'], limitations: ['no-autonomous-file-or-shell-tools'] }); return; }
      if (method === 'GET' && route === '/api/event') {
        if (streams.size >= 8) { send(429, { error: 'Çok fazla olay bağlantısı.' }); return; }
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write('event: server.connected\ndata: {}\n\n'); streams.add(res);
        req.once('close', () => streams.delete(res)); return;
      }
      if (method === 'GET' && route === '/api/session/active') { send(200, { data: Object.fromEntries([...new Set([...jobs.keys(), ...activities.keys()])].filter(id => sessions.some(s => s.id === id && sameProject(s, directory))).map(id => [id, true])) }); return; }
      if (method === 'GET' && route === '/api/model') {
        const result = providers.list();
        const data = (result.data?.providers || []).filter(p => p.enabled !== false).flatMap(p => (p.models || []).map(m => ({ id: typeof m === 'string' ? m : m.id, name: typeof m === 'string' ? m : m.name, providerID: p.id })));
        send(200, { data }); return;
      }
      if (route === '/api/session' && method === 'GET') { send(200, { data: sessions.filter(s => !s.archived && sameProject(s, directory)).map(publicSession) }); return; }
      if (route === '/api/session' && method === 'POST') {
        const p = await bodyOf(req);
        if (typeof p.title !== 'string' || !p.title.trim() || p.title.length > 200) { send(400, { error: 'Başlık gerekli; en fazla 200 karakter.' }); return; }
        if (sessions.length >= 500) { send(409, { error: 'Yerel seans sınırına ulaşıldı.' }); return; }
        const s = { id: randomUUID(), title: p.title.trim(), agent: typeof p.agent === 'string' ? p.agent.slice(0, 80) : null, model: p.model && typeof p.model === 'object' ? { providerID: String(p.model.providerID || '').slice(0, 120), id: String(p.model.id || '').slice(0, 200) } : {}, location: { directory }, time: { created: Date.now(), updated: Date.now() }, messages: [], outcome: null };
        sessions.push(s); persist(); event('session.created', s.id); send(200, { data: publicSession(s) }); return;
      }
      const match = /^\/api\/session\/([^/]+)(?:\/(message|prompt|interrupt|archive|model))?$/.exec(route);
      if (!match) { send(404, { error: 'Bu işlem yerel motorda desteklenmiyor.' }); return; }
      const session = sessions.find(s => s.id === decodeURIComponent(match[1]) && sameProject(s, directory));
      if (!session) { send(404, { error: 'Seans bulunamadı.' }); return; }
      const operation = match[2];
      if (method === 'GET' && !operation) { send(200, { data: publicSession(session) }); return; }
      if (method === 'GET' && operation === 'message') { send(200, { data: session.messages.slice(-Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20))) }); return; }
      if (method !== 'POST') { send(405, { error: 'Yöntem desteklenmiyor.' }); return; }
      const p = await bodyOf(req);
      if (operation === 'prompt') {
        if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > 8000) { send(400, { error: 'Mesaj boş veya çok uzun.' }); return; }
        const key = req.headers['x-idempotency-key'];
        const scope = key ? `${session.id}:${key}` : null;
        if (scope && dedupe.has(scope)) { send(200, { accepted: true, duplicate: true }); return; }
        if (jobs.has(session.id)) { send(409, { error: 'Ajan meşgul. Yanıtı bekle veya durdur.' }); return; }
        message(session, 'user', p.text); persist();
        const job = { cancelled: false }; jobs.set(session.id, job);
        if (scope) { dedupe.set(scope, Date.now()); if (dedupe.size > 1000) dedupe.delete(dedupe.keys().next().value); }
        event('session.execution.started', session.id); send(202, { accepted: true });
        void complete(session, p.text, job); return;
      }
      if (operation === 'interrupt') {
        const job = jobs.get(session.id); if (job) job.cancelled = true;
        jobs.delete(session.id); session.time.idle = Date.now(); persist(); event('session.execution.interrupted', session.id); event('session.idle', session.id); send(200, { interrupted: true, note: 'Bekleyen model isteği sağlayıcıda tamamlanabilir; sonucu kabul edilmez.' }); return;
      }
      if (operation === 'archive') {
        const job = jobs.get(session.id); if (job) job.cancelled = true; jobs.delete(session.id);
        session.archived = true; persist(); event('session.archived', session.id); send(200, { archived: true }); return;
      }
      if (operation === 'model') {
        if (jobs.has(session.id)) { send(409, { error: 'Ajan meşgul.' }); return; }
        if (typeof p.providerID !== 'string' || typeof p.modelID !== 'string') { send(400, { error: 'Model ve sağlayıcı gerekli.' }); return; }
        session.model = { providerID: p.providerID.slice(0, 120), id: p.modelID.slice(0, 200) }; persist(); event('session.model.selected', session.id); send(200, { data: publicSession(session) }); return;
      }
      send(404, { error: 'İşlem desteklenmiyor.' });
    } catch (error) { send(error.status || 500, { error: error.status ? error.message : 'Yerel motor isteği tamamlayamadı.' }); }
  }
  function start({ port, host, password }) {
    if (server?.listening) return Promise.resolve(address);
    if (startup) return startup;
    startup = new Promise((resolve, reject) => {
      if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) { reject(new Error('Yerel motor yalnız bu bilgisayarda açılır.')); return; }
      secret = password || randomBytes(32).toString('base64url');
      const instance = http.createServer((req, res) => { void handle(req, res); });
      instance.requestTimeout = 15000; instance.headersTimeout = 10000;
      instance.once('error', reject);
      instance.listen(port, host === '[::1]' ? '::1' : host, () => {
        instance.removeListener('error', reject); instance.on('error', () => {});
        server = instance; address = { port: instance.address().port, host, password: secret };
        heartbeat = setInterval(() => { for (const stream of streams) stream.write(': heartbeat\n\n'); }, 15000); heartbeat.unref?.();
        resolve(address);
      });
    }).finally(() => { startup = null; });
    return startup;
  }
  async function stop() {
    if (startup) { try { await startup; } catch { /* failed startup */ } }
    for (const job of jobs.values()) job.cancelled = true; jobs.clear();
    clearInterval(heartbeat); heartbeat = null;
    for (const stream of streams) stream.end(); streams.clear();
    const instance = server; server = null; address = null;
    if (instance) await new Promise(resolve => { instance.close(resolve); instance.closeAllConnections?.(); });
    secret = '';
  }
  return { start, stop, activity: (id, value) => { if (value) activities.set(id, value); else activities.delete(id); event(value ? 'session.execution.started' : 'session.idle', id); }, isRunning: () => Boolean(server?.listening) };
}
module.exports = { createLocalEngine };
