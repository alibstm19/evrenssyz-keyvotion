'use strict';

/**
 * Yerel OpenCode sunucusu yoneticisi (T6-6).
 *
 * SORUN: Konsol "cevrim disi" gorunuyordu; kullanici nedenini ve nasil
 * duzeltecegini bilmiyordu. Kok neden: sunucu adresi sabit (127.0.0.1:51764),
 * surec ayakta degilse hicbir geri bildirim yoktu.
 *
 * COZUM: Durum gercekten OLCULUR (port + /api/info), surec baslatilabilir
 * (opencode serve), ve her durumda kullaniciya ne oldugu yazilir.
 *
 * KURALLAR
 *  - Ag cagrisi yapmaz: http-client (API-01) uzerinden gider.
 *  - Parola diske yazilmaz; SettingsService.getPassword() (DPAPI) kullanilir.
 *  - Baslatma icin onay (confirmToken) gerekir; API-51a.
 */

const net = require('node:net');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { CODES, ok, fail } = require('../../shared/errors');

const DEFAULT_PORT = 51764;
const DEFAULT_HOST = '127.0.0.1';

/** Portu dinleyen bir sey var mi? (hizli, ag cagrisi degil) */
function portOpen(port, host, timeoutMs) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch { /* yok */ }
      resolve(value);
    };
    socket.setTimeout(timeoutMs || 900, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.connect(port, host === '[::1]' ? '::1' : host);
  });
}

function parseTarget(serverURL) {
  const raw = typeof serverURL === 'string' && serverURL.trim() ? serverURL.trim() : `http://${DEFAULT_HOST}:${DEFAULT_PORT}`;
  try {
    const u = new URL(raw);
    return {
      url: `${u.protocol}//${u.host}`,
      host: u.hostname || DEFAULT_HOST,
      port: Number(u.port) || DEFAULT_PORT
    };
  } catch {
    return { url: `http://${DEFAULT_HOST}:${DEFAULT_PORT}`, host: DEFAULT_HOST, port: DEFAULT_PORT };
  }
}

/**
 * @param {{baseDir:string, httpClient:object, settings:object, audit?:object, opencodeBin?:string|null}} options
 */
function isLocalTarget(host) {
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host);
}

function createServerManager(options) {
  const httpClient = options.httpClient;
  const settings = options.settings;
  const audit = options.audit || { append() {} };
  const opencodeBin = options.opencodeBin || null;
  const localEngine = options.localEngine || null;

  /** Bizim baslattigimiz surec (yalniz bu sureci durdururuz — yabanci surece dokunmayiz). */
  let child = null;
  let startedAt = null;
  let lastError = null;
  let lastCheck = null;
  let starting = null;
  let stopping = null;
  let shuttingDown = false;

  function target() {
    const cfg = settings && settings.connection ? settings.connection() : null;
    return parseTarget(cfg && (cfg.serverURL || cfg.baseUrl));
  }

  function password() {
    try {
      return settings && settings.getPassword ? settings.getPassword() : null;
    } catch {
      return null;
    }
  }

  function childAlive() {
    return Boolean(child && child.exitCode === null && !child.killed);
  }

  /**
   * Gercek durum: { mode, running, connected, port, url, latencyMs, error }
   * mode: 'ours' | 'external' | 'stopped'
   */
  async function status(input) {
    const force = Boolean(input && input.probe);
    const t = target();
    const open = await portOpen(t.port, t.host);
    const pwd = password();

    const base = {
      mode: open ? (localEngine?.isRunning() ? 'builtin' : childAlive() ? 'ours' : 'external') : 'stopped',
      engine: localEngine?.isRunning() ? 'keyvotion-local' : 'opencode',
      running: open,
      port: t.port,
      host: t.host,
      url: t.url,
      pid: childAlive() ? child.pid : null,
      startedAt,
      hasPassword: Boolean(pwd),
      canStart: Boolean(opencodeBin || localEngine) && isLocalTarget(t.host),
      opencodeBin,
      checkedAt: new Date().toISOString(),
      error: lastError
    };

    if (!open) {
      /* E_OFFLINE tek basina yetmez: kullanici nedeni ve cozumu gormeli. */
      const fix = !isLocalTarget(t.host) ? 'Uzak sunucuyu bulunduğu bilgisayarda başlatın.'
        : opencodeBin ? 'Sunucuyu başlat düğmesini kullanabilirsiniz.'
          : 'OpenCode bulunamadı. Kuruluysa opencode.exe dosyasını PATH’e ekleyip konsolu yeniden açın.';
      lastCheck = {
        ...base,
        connected: false,
        latencyMs: null,
        error: lastError || 'E_OFFLINE',
        hint: `Sunucu çalışmıyor: ${t.host}:${t.port} portunda dinleyen süreç yok. ${fix}`
      };
      return ok(lastCheck);
    }

    if (!pwd) {
      lastCheck = {
        ...base,
        connected: false,
        latencyMs: null,
        error: 'E_SECRET_MISSING',
        hint: 'Sunucu ayakta ama parola kayıtlı değil. Ayarlar → Bağlantı bölümüne sunucu parolasını girin.'
      };
      return ok(lastCheck);
    }

    if (!force && lastCheck && lastCheck.connected && Date.now() - Date.parse(lastCheck.checkedAt) < 4000) {
      return ok(lastCheck);
    }

    const started = Date.now();
    let res;
    try {
      res = await httpClient.info();
    } catch (error) {
      res = fail(CODES.INTERNAL, 'Sunucuya ulaşılamadı.', { detail: { code: String(error && error.message) } });
    }
    const latencyMs = Date.now() - started;

    if (res && res.ok) {
      lastCheck = { ...base, connected: true, latencyMs, error: null, version: (res.data && res.data.version) || null };
    } else {
      const code = (res && res.error && res.error.code) || 'E_OFFLINE';
      lastCheck = {
        ...base,
        connected: false,
        latencyMs,
        error: code,
        errorDetail: (res && res.error && res.error.detail) || null,
        hint: code === 'E_UNAUTHORIZED'
          ? 'Parola sunucunun parolasıyla eşleşmiyor. Ayarlar → Bağlantı’dan güncelleyin.'
          : code === 'E_SECRET_MISSING'
            ? 'Parola kayıtlı değil.'
            : 'Sunucu yanıt vermedi; süreç kapalı olabilir.'
      };
    }
    return ok(lastCheck);
  }

  async function startBuiltin(t, port) {
    if (localEngine.isRunning()) await localEngine.stop();
    try {
      const pwd = randomBytes(32).toString('base64url');
      const result = await localEngine.start({ port, host: t.host, password: pwd });
      const url = `http://${t.host === '::1' ? '[::1]' : t.host}:${result.port}`;
      if (url !== t.url) {
        const saved = settings.set({ serverURL: url });
        if (!saved.ok) { await localEngine.stop(); return saved; }
      }
      settings.setRuntimePassword(pwd);
      startedAt = new Date().toISOString(); lastError = null; lastCheck = null;
      const st = await status({ probe: true });
      audit.append({ op: 'server.start', code: st.data.connected ? CODES.OK : CODES.OFFLINE, target: 'keyvotion-local' });
      return ok({ ...st.data, started: true, engine: 'keyvotion-local' });
    } catch (error) {
      if (error.code === 'EADDRINUSE' && port !== 0) return startBuiltin(t, 0);
      lastError = error.code || 'E_START_FAILED';
      return fail(CODES.INTERNAL, 'Yerel motor başlatılamadı.', { detail: { code: lastError } });
    }
  }

  /** opencode serve baslatir (yalnizca opencodeBin biliniyorsa). */
  function start() {
    if (shuttingDown || stopping) return Promise.resolve(fail(CODES.CONFLICT, 'Sunucu kapanıyor.'));
    if (!starting) {
      starting = startProcess().finally(() => { starting = null; });
    }
    return starting;
  }

  async function startProcess() {
    if (childAlive()) {
      const st = await status({ probe: true });
      return ok({ ...st.data, alreadyRunning: true });
    }
    const t = target();
    const open = await portOpen(t.port, t.host);
    if (shuttingDown) return fail(CODES.CONFLICT, 'Konsol kapanıyor.');
    if (open) {
      const st = await status({ probe: true });
      if (st.data.connected || !localEngine || !isLocalTarget(t.host)) return ok({ ...st.data, alreadyRunning: true, external: true });
      return startBuiltin(t, 0);
    }
    if (!isLocalTarget(t.host)) {
      return fail(CODES.FORBIDDEN, 'Konsol yalnız yerel adreste OpenCode başlatır. Uzak sunucu ayrı başlatılmalı.');
    }
    if (localEngine) return startBuiltin(t, t.port);
    if (!opencodeBin) {
      return fail(CODES.NOT_FOUND, 'opencode çalıştırılabilir dosyası bulunamadı; sunucuyu elle başlatın.', {
        detail: { hint: 'Ayarlar → Bağlantı bölümündeki yolu kontrol edin.' }
      });
    }

    lastError = null;
    startedAt = new Date().toISOString();
    /* opencode serve her açılışta yeni bir parola üretip stdout'a yazar:
       "server password <token>". Parolayı yakalayıp DPAPI kasasına yazarız;
       böylece kullanıcı hiçbir zaman parolayı elle girmez (T6-6). */
    const managedPassword = randomBytes(32).toString('base64url');
    settings.setRuntimePassword?.(managedPassword);
    let captured = null;
    let output = '';
    const scanPassword = (chunk) => {
      if (captured) return;
      output = (output + chunk).slice(-8192);
      /* Satır TAMAMLANMADAN eşleşme kabul edilmez: parça parça gelen
         tamponda yarım token yakalanırsa parola yanlış olur. */
      const m = /server password\s+([A-Za-z0-9_-]{16,})\s*\n/.exec(output);
      if (!m) return;
      captured = m[1];
      try {
        if (settings && typeof settings.setRuntimePassword === 'function') settings.setRuntimePassword(captured);
        else if (settings && typeof settings.setPassword === 'function') settings.setPassword(captured);
      } catch { /* kasa yazılamazsa bağlantı elle kurulur */ }
    };

    try {
      child = spawn(opencodeBin, ['serve', '--hostname', t.host === '[::1]' ? '::1' : t.host, '--port', String(t.port)], {
        cwd: options.projectDir || process.cwd(),
        env: { ...process.env, OPENCODE_SERVER_PASSWORD: managedPassword },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
    } catch (error) {
      child = null;
      startedAt = null;
      lastError = String((error && error.message) || 'spawn-failed');
      return fail(CODES.INTERNAL, 'Sunucu başlatılamadı.', { detail: { code: lastError } });
    }

    if (child.stdout) child.stdout.on('data', (d) => scanPassword(d.toString('utf8')));
    if (child.stderr) child.stderr.on('data', (d) => scanPassword(d.toString('utf8')));

    const processHandle = child;
    const clearProcess = () => {
      if (child === processHandle) { child = null; startedAt = null; }
    };
    child.once('exit', (code) => {
      lastError = code ? `process-exit:${code}` : null;
      clearProcess();
    });
    child.once('error', (error) => {
      lastError = String((error && error.code) || 'process-error');
      clearProcess();
    });

    /* Acilana kadar bekle (en fazla ~8 sn). */
    for (let i = 0; i < 16; i += 1) {
      await new Promise((r) => setTimeout(r, 500));
      if (shuttingDown || child !== processHandle) {
        return fail(CODES.INTERNAL, 'OpenCode süreci başlamadan kapandı.', { detail: { code: lastError } });
      }
      if (await portOpen(t.port, t.host, 400)) {
        /* opencode "listening" satırını paroladan ÖNCE yazar; parolanın
           tampona düşmesi için kısa bir pencere bırak. */
        for (let j = 0; j < 10 && !captured; j += 1) {
          await new Promise((r) => setTimeout(r, 150));
        }
        const st = await status({ probe: true });
        audit.append({ op: 'server.start', code: CODES.OK, target: `${t.host}:${t.port}`, extra: { pid: child && child.pid, secretCaptured: Boolean(captured) } });
        return ok({
          ...st.data,
          started: true,
          passwordCaptured: Boolean(captured),
          debug: {
            childPid: child && child.pid,
            childExit: child ? child.exitCode : null,
            outputBytes: output.length,
            lastError
          }
        });
      }
    }

    if (child === processHandle && childAlive()) {
      try { processHandle.kill(); } catch { /* status reports subsequent state */ }
    }
    lastError = lastError || 'E_START_TIMEOUT';
    audit.append({ op: 'server.start', code: CODES.INTERNAL, target: `${t.host}:${t.port}`, extra: { error: lastError } });
    return fail(CODES.TIMEOUT, 'Sunucu zamanında açılmadı.', { detail: { code: lastError } });
  }

  /** Yalnizca bizim baslattigimiz sureci durdurur. */
  function stop() {
    if (!stopping) {
      stopping = stopProcess().finally(() => { stopping = null; });
    }
    return stopping;
  }

  async function stopProcess() {
    if (starting) await starting;
    const t = target();
    if (localEngine?.isRunning()) {
      await localEngine.stop(); settings.setRuntimePassword(null);
      startedAt = null; lastCheck = null;
      const st = await status({ probe: true });
      return ok({ ...st.data, stopped: true });
    }
    if (!childAlive()) {
      const st = await status({ probe: true });
      return ok({ ...st.data, stopped: false, note: 'Bu konsolun başlattığı bir süreç yok; yabancı süreç durdurulmaz.' });
    }
    const pid = child.pid;
    try {
      child.kill();
    } catch (error) {
      return fail(CODES.INTERNAL, 'Sunucu durdurulamadı.', { detail: { code: String((error && error.message) || 'kill-failed') } });
    }
    child = null;
    startedAt = null;

    /* Portun gercekten kapandigini dogrula. */
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      if (!(await portOpen(t.port, t.host, 300))) {
        audit.append({ op: 'server.stop', code: CODES.OK, target: `${t.host}:${t.port}`, extra: { pid } });
        const st = await status();
        return ok({ ...st.data, stopped: true, pid });
      }
    }
    return fail(CODES.TIMEOUT, 'Sunucu durduruldu ama port hâlâ dinliyor.', { detail: { port: t.port } });
  }

  function shutdown() {
    shuttingDown = true;
    if (localEngine) void localEngine.stop();
    if (childAlive()) {
      try { child.kill(); } catch { /* process may have stopped */ }
    }
  }

  return {
    status, start, stop, shutdown,
    _internals: { portOpen, parseTarget, target, childAlive }
  };
}

module.exports = { createServerManager, parseTarget, portOpen, DEFAULT_PORT };
