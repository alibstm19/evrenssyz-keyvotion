'use strict';
/** Durable leader → manager → specialist → reviewer work. Only real tool results count. */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ok, fail, CODES } = require('../../shared/errors');
const ACTIVE = new Set(['queued', 'running']);
const terminal = new Set(['completed', 'blocked', 'cancelled', 'interrupted']);
const fold = text => String(text || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
function isWorkRequest(text) {
  const q = fold(text);
  if (/^(merhaba|selam|tesekkur|bekliyorum|durum|ne oldu|neler yapabil|sana bir gorev verecegim)/.test(q)) return false;
  return q.length > 12 && /yap|yaz|olustur|uret|hazirla|gelistir|duzelt|tasarla|kurmani|ciz|arastir|analiz et|incele|yaptir/.test(q);
}
function jsonAnswer(text) {
  const value = String(text || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  try { return JSON.parse(value); } catch { throw new Error('Modelin çıktısı dosyaya dönüştürülemedi. Yeniden deneyebilirsin.'); }
}
function friendlyError(error) {
  const e = error?.error || error || {};
  const code = e.code || '';
  if (code === 'E_RATE_LIMIT' || e.status === 429) return 'Model sağlayıcısı şu anda istek sınırına takıldı. Çalışma kaydedildi; bir süre sonra Devam et ile yeniden deneyebilirsin.';
  if (/TIMEOUT/.test(code)) return 'Model zamanında yanıt vermedi. Tamamlanan adımlar korundu; Devam et ile yeniden deneyebilirsin.';
  if (/SECRET|UNAUTHORIZED/.test(code)) return 'Model bağlantısının anahtarı veya izni eksik. Sağlayıcılar’dan bağlantıyı test et, ardından çalışmaya devam et.';
  return String(e.message || 'İşlem tamamlanamadı. Bağlantını kontrol edip yeniden deneyebilirsin.').slice(0, 500);
}
function createWorkflows(options) {
  const { baseDir, providers, getProjectDir, board, getChat, getRoster, getEngine, onChange = () => {} } = options;
  const file = path.join(baseDir, 'workflows.json');
  let runs = [];
  try { const data = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(data)) runs = data.slice(-100); } catch { /* fresh */ }
  const executing = new Map();
  const generations = new Map();
  const assigned = new Map();
  const controllers = new Map();
  let stopped = false;
  function save() { fs.mkdirSync(baseDir, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(runs, null, 2)); fs.renameSync(file + '.tmp', file); }
  for (const run of runs) if (ACTIVE.has(run.state)) { run.state = 'interrupted'; run.detail = 'Uygulama kapandığı için çalışma durdu. Tamamlanan adımlar korundu; Devam et ile sürdür.'; for (const task of run.tasks || []) if (task.state === 'running') task.state = 'queued'; }
  if (runs.length) save();
  function publicRun(run) { return run ? JSON.parse(JSON.stringify(run)) : null; }
  function changed(run, text, announce = true) {
    run.updatedAt = new Date().toISOString(); if (text) run.detail = text;
    save(); if (text && announce) getChat()?.append(run.conversationId, text, { workId: run.id, state: run.state });
    onChange(publicRun(run));
  }
  function forConversation(id) { return publicRun(runs.filter(r => r.conversationId === id && r.projectDir === getProjectDir()).at(-1)); }
  function summary(run) {
    const done = run.tasks.filter(t => t.state === 'completed').length;
    const task = run.tasks.find(t => t.state === 'running');
    return `${run.detail || 'Çalışma kaydedildi.'}${task ? ` Şu an ${task.label.toLocaleLowerCase('tr-TR')}.` : ''} ${done}/${run.tasks.length} adım tamamlandı.`;
  }
  function activity(run, task, running) {
    const entries = run.members || getRoster()?.read()?.data?.entries || [];
    const entry = entries.find(e => e.code === task.role);
    if (entry?.sessionID) {
      const jobs = assigned.get(entry.sessionID) || new Map();
      if (running) jobs.set(run.id, { title: run.title, stage: task.label }); else jobs.delete(run.id);
      if (jobs.size) assigned.set(entry.sessionID, jobs); else assigned.delete(entry.sessionID);
      getEngine()?.activity?.(entry.sessionID, [...jobs.values()].at(-1) || null);
    }
  }
  function boardUpdate(run, status, owner) {
    const { createBoardService } = require('./board');
    const scoped = createBoardService({ getProjectDir: () => run.projectDir, getBackupRoot: () => path.join(run.projectDir, 'work', 'backup') });
    const result = scoped.write({ id: run.taskId, title: run.title, owner: owner || 'LDR', status, evidence: run.detail.replace(/[|\r\n]+/g, ' ').slice(0, 180) });
    if (!result.ok) run.boardWarning = 'Pano güncellenemedi; çalışma kaydı korunuyor.';
  }
  function report(run) {
    const dir = path.join(run.projectDir, '.team', 'log', 'raporlar'); fs.mkdirSync(dir, { recursive: true });
    const status = run.state === 'completed' ? 'TAMAM' : 'BLOKE';
    const result = run.artifacts.map(a => a.relative).join(', ') || 'yok';
    fs.writeFileSync(path.join(dir, `${run.taskId}-${run.id}.md`), `# RAPOR ${run.taskId}\n\nRol: LDR\nDurum: ${status}\nÖzet: ${run.detail}\nKanıt: ${run.artifacts.length ? 'Kaydedilen çıktı dosyaları: ' + result : 'Henüz bir çıktı dosyası üretilmedi.'}\nDeğişen dosyalar: ${result}\nRisk: ${run.state === 'completed' ? 'Dosyalar üretildi. Çalıştırma, yayınlama veya canlı hizmet testi yapılmadı.' : 'İş tamamlanmadı. Son durum çalışma kaydında saklı.'}\n`, 'utf8');
  }
  async function model(run, task, system, text) {
    const roster = run.members || getRoster()?.read()?.data?.entries || [];
    const member = roster.find(e => e.code === task.role);
    const hint = member?.model?.split('/').slice(1).join('/');
    const controller = new AbortController(); controllers.set(run.id, controller);
    const request = providers.chat({ signal: controller.signal, providerId: run.providerId || undefined, model: hint || run.model || undefined, messages: [{ role: 'system', content: system + ' Türkçe ve günlük bir dille yaz. Kullanıcıya teknik protokol, rol kodu veya test sayıları anlatma. Yapmadığın işlemi yaptığını söyleme.' }, { role: 'user', content: text.slice(0, 24000) }], maxTokens: 7000, timeoutMs: 60000 });
    let timeout;
    const res = await Promise.race([request, new Promise(resolve => { timeout = setTimeout(() => { controller.abort(); resolve(fail(CODES.TIMEOUT, 'Model zamanında yanıt vermedi.')); }, 65000); })]).finally(() => { clearTimeout(timeout); if (controllers.get(run.id) === controller) controllers.delete(run.id); });
    if (!res?.ok) throw res;
    return res.data.text;
  }
  function outputDirectory(run, suffix = '') {
    let dir = fs.realpathSync(run.projectDir);
    for (const name of ['Keyvotion-Ciktilari', run.id, ...(suffix ? [suffix] : [])]) {
      dir = path.join(dir, name);
      if (fs.existsSync(dir)) { if (fs.lstatSync(dir).isSymbolicLink() || !fs.statSync(dir).isDirectory()) throw new Error('Çıktı klasörü güvenli değil.'); }
      else fs.mkdirSync(dir);
    }
    return dir;
  }
  function writeFiles(run, files) {
    if (!Array.isArray(files) || !files.length || files.length > 10) throw new Error('Model kullanılabilir bir dosya çıktısı vermedi. İş tamamlanmış sayılmadı.');
    const root = outputDirectory(run, 'uretim-' + randomUUID().slice(0, 8));
    const validated = files.map(item => {
      const name = String(item.path || '').replace(/\\/g, '/');
      if (!name || name.startsWith('/') || name.includes(':') || name.split('/').some(s => !s || s === '..' || s.startsWith('.')) || !/\.(html|css|js|mjs|json|md|txt|svg|csv|py|tsx|ts|jsx)$/i.test(name)) throw new Error('Model güvenli bir çıktı dosyası adı vermedi.');
      if (typeof item.content !== 'string' || !item.content.trim() || Buffer.byteLength(item.content) > 250000) throw new Error('Çıktı dosyası boş veya çok büyük.');
      return { name, content: item.content };
    });
    fs.mkdirSync(root, { recursive: true });
    const realProject = fs.realpathSync(run.projectDir);
    const realRoot = fs.realpathSync(root);
    if (path.relative(realProject, realRoot).startsWith('..') || path.isAbsolute(path.relative(realProject, realRoot))) throw new Error('Çıktı klasörü proje dışında.');
    const outputs = [];
    for (const item of validated) {
      const target = path.join(root, item.name); fs.mkdirSync(path.dirname(target), { recursive: true });
      // A run folder is private to the job. Reject links before every write.
      let parent = path.dirname(target);
      while (parent !== realProject && parent !== path.dirname(parent)) { if (fs.lstatSync(parent).isSymbolicLink()) throw new Error('Çıktı yolunda sembolik bağlantı var.'); parent = path.dirname(parent); }
      fs.writeFileSync(target, item.content, { flag: 'wx' });
      outputs.push({ name: item.name, relative: path.relative(run.projectDir, target), path: target, bytes: fs.statSync(target).size });
    }
    return outputs;
  }
  async function execute(run) {
    if (stopped || run.state !== 'queued') return;
    const generation = (generations.get(run.id) || 0) + 1; generations.set(run.id, generation);
    const current = () => !stopped && generations.get(run.id) === generation && run.state === 'running';
    run.state = 'running'; changed(run, 'Çalışmayı başlattım. Adımlar ve sonuçlar burada güncellenecek.');
    let heartbeat;
    try {
      if (run.projectDir !== getProjectDir()) throw new Error('Bu çalışmanın projesine geçip Devam et ile sürdür.');
      if (options.ensureTeam) await options.ensureTeam();
      run.members = getRoster()?.read()?.data?.entries || [];
      if (run.kind === 'image' && providers.imageCapabilities && !providers.imageCapabilities(run.providerId).available) throw new Error('Bağlı sağlayıcıda görsel üretim modeli yok. Sağlayıcılar’dan görsel destekli bir model ekle; sonra Devam et. Henüz görsel üretilmedi.');
      for (const task of run.tasks) {
        if (task.state === 'completed') continue;
        if (!current()) return;
        task.state = 'running'; task.startedAt = new Date().toISOString(); activity(run, task, true);
        changed(run, task.label + '…'); boardUpdate(run, 'devam', task.role);
        heartbeat = setInterval(() => { if (current()) { run.detail = `${task.label} · ${Math.round((Date.now() - Date.parse(task.startedAt)) / 1000)} saniyedir sürüyor. Modelin yanıtı bekleniyor; bana durumunu sorabilirsin.`; changed(run, null, false); } }, 10000); heartbeat.unref?.();
        let output;
        try {
          const context = `${run.request}\nKullanıcının ek notları: ${run.notes.join('\n')}\nYönetici planı: ${run.plan || ''}`;
          if (task.id === 'plan') {
            output = await model(run, task, 'Proje yöneticisisin. İsteği yapacak uzmana 4 maddelik kısa bir çalışma planı ver. İşi bizzat yapmış veya başka birine zaten atamış gibi yazma.', context);
            if (current()) run.plan = output;
          } else if (task.id === 'produce' && run.kind === 'image') {
            const controller = new AbortController(); controllers.set(run.id, controller);
            const res = await providers.generateImage({ providerId: run.providerId, prompt: context, signal: controller.signal }).finally(() => { if (controllers.get(run.id) === controller) controllers.delete(run.id); });
            if (!res?.ok) throw res;
            if (current()) {
              const bytes = Buffer.from(res.data.base64, 'base64');
              const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
              const jpeg = bytes[0] === 255 && bytes[1] === 216;
              if ((!png && !jpeg) || bytes.length < 100 || bytes.length > 25000000) throw new Error('Görsel servisi geçerli bir PNG/JPEG döndürmedi.');
              const dir = outputDirectory(run);
              const dest = path.join(dir, 'gorsel-' + randomUUID().slice(0, 8) + '.' + (png ? 'png' : 'jpg')); fs.writeFileSync(dest, bytes, { flag: 'wx' });
              run.artifacts = [{ name: path.basename(dest), path: dest, relative: path.relative(run.projectDir, dest), bytes: bytes.length }];
              output = 'İstenen görsel üretildi ve dosyaya kaydedildi.';
            }
          } else if (task.id === 'produce') {
            const raw = await model(run, task, 'İstenen işi yapan uzmansın. Sadece JSON döndür: {"summary":"kullanıcıya kısa açıklama","files":[{"path":"index.html veya sonuc.md","content":"dosyanın eksiksiz içeriği"}]}. Web sitesi istenirse çalışan bir başlangıç sitesi için HTML/CSS/JS üret. Metin/araştırma istenirse sonuc.md üret; internet araştırması yapmış gibi kaynak veya güncel gerçek uydurma. En fazla 8 dosya. Sır, bağımlılık kurulumu, shell çalıştırma veya yayın yapma. Çıktı dosyaları uygulama tarafından yeni bir klasöre kaydedilecek.', context);
            if (current()) { const result = jsonAnswer(raw); run.artifacts = writeFiles(run, result.files); output = String(result.summary || 'Çıktı dosyaları hazır.'); }
          } else {
            const missing = run.artifacts.some(a => !fs.existsSync(a.path) || fs.statSync(a.path).size !== a.bytes);
            if (missing || !run.artifacts.length) throw new Error('Çıktı doğrulanamadı. Dosya bulunamadığı için iş tamamlandı sayılmadı.');
            for (const artifact of run.artifacts) {
              if (/\.(json|js|mjs)$/i.test(artifact.name)) {
                const content = fs.readFileSync(artifact.path, 'utf8');
                try {
                  if (/\.json$/i.test(artifact.name)) JSON.parse(content);
                  else if (!/^\s*(?:import|export)\s/m.test(content)) new (require('node:vm').Script)(content, { filename: artifact.name });
                } catch { throw new Error(`${artifact.name} dosyasında bir yazım hatası bulundu. Çıktı kaydedildi ama iş tamamlanmış sayılmadı.`); }
              }
            }
            output = `Çıktıyı kontrol ettim: ${run.artifacts.length} dosya kaydedildi ve okunabiliyor. ${run.kind === 'image' ? 'Görsel dosyasının biçimi doğrulandı.' : 'Dosyalar çalıştırılmadı; kullanım testi veya yayın yapıldığı iddia edilmiyor.'}`;
          }
        } finally { clearInterval(heartbeat); activity(run, task, false); }
        if (!current()) return;
        task.state = 'completed'; task.finishedAt = new Date().toISOString(); task.summary = String(output || '').slice(0, 1500);
        run.messages.push({ from: task.role, to: task.id === 'produce' ? 'QA' : task.id === 'plan' ? (run.kind === 'image' ? 'DSN' : 'DEV') : 'LDR', text: task.summary, at: task.finishedAt });
        changed(run, task.id === 'plan' ? 'Plan hazır. Uzman şimdi çıktıyı hazırlıyor.' : task.id === 'produce' ? 'Üretim bitti. Şimdi kaydedilen dosyaları kontrol ediyorum.' : output);
      }
      if (!current()) return;
      run.state = 'completed'; changed(run, `Çıktın hazır: ${run.artifacts.map(a => a.name).join(', ')}. Dosyaları çalışma kartından açabilirsin.${run.kind !== 'image' ? ' Dosyaların çalıştırma veya yayın testi yapılmadı.' : ''}`);
      boardUpdate(run, 'bitti'); report(run);
    } catch (error) {
      if (!current()) return;
      run.state = 'blocked'; const task = run.tasks.find(t => t.state === 'running'); if (task) task.state = 'blocked';
      changed(run, friendlyError(error)); boardUpdate(run, 'bloke'); report(run);
    } finally { clearInterval(heartbeat); executing.delete(run.id); }
  }
  function schedule(run) { if (!executing.has(run.id)) { const promise = new Promise(resolve => setImmediate(resolve)).then(() => execute(run)); executing.set(run.id, promise); promise.catch(() => { run.state = 'blocked'; run.detail = 'Çalışma kaydı güncellenemedi. Proje klasörünün yazma iznini kontrol et.'; onChange(publicRun(run)); }); } }
  function start(input) {
    if (runs.some(r => r.conversationId === input.conversationId && ACTIVE.has(r.state))) return fail(CODES.CONFLICT, 'Bu konuşmada bir çalışma zaten devam ediyor.');
    if (runs.filter(r => ACTIVE.has(r.state)).length >= 2) return fail(CODES.CONFLICT, 'İki çalışma sürüyor. Biri tamamlanınca yeni bir iş başlatabilirsin.');
    const kind = /gorsel|resim|fotograf|illustrasyon/.test(fold(input.request)) ? 'image' : 'files';
    const allocated = board.allocate({ title: input.request.slice(0, 100), owner: 'YM' }); if (!allocated.ok) return allocated;
    const run = { id: 'run-' + randomUUID(), conversationId: input.conversationId, projectDir: getProjectDir(), providerId: input.providerId || null, model: input.model || '', title: input.request.slice(0, 120), request: input.request, kind, taskId: allocated.data.row.id, state: 'queued', detail: 'İsteğin çalışma sırasına alındı.', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), notes: [], messages: [{ from: 'LDR', to: 'YM', text: input.request, at: new Date().toISOString() }], artifacts: [], tasks: [{ id: 'plan', role: 'YM', label: 'İsteğini planlıyorum', state: 'queued' }, { id: 'produce', role: kind === 'image' ? 'DSN' : 'DEV', label: kind === 'image' ? 'Görselini üretiyorum' : 'Çıktını hazırlıyorum', state: 'queued' }, { id: 'verify', role: 'QA', label: 'Çıktıyı kontrol ediyorum', state: 'queued' }] };
    runs.push(run); if (runs.length > 100) runs.splice(runs.findIndex(r => terminal.has(r.state)), 1);
    changed(run, null, false); schedule(run); return ok({ run: publicRun(run), text: 'İsteğini kaydettim. Planlama, üretim ve kontrol adımlarını burada takip edebilirsin. İş sürerken bana yazabilirsin.' });
  }
  async function reply(id, text, action) {
    const run = runs.find(r => r.id === id && r.projectDir === getProjectDir()); if (!run) return fail(CODES.NOT_FOUND, 'Çalışma bulunamadı.');
    if (action === 'preview') {
      const artifact = run.artifacts.find(a => /\.(png|jpg|jpeg|html|txt|md)$/i.test(a.name));
      if (!artifact || !fs.existsSync(artifact.path)) return fail(CODES.NOT_FOUND, 'Açılabilecek bir çıktı bulunamadı; klasörü açabilirsin.');
      const relative = path.relative(fs.realpathSync(run.projectDir), fs.realpathSync(artifact.path));
      if (relative.startsWith('..') || path.isAbsolute(relative)) return fail(CODES.FORBIDDEN, 'Çıktı proje dışında.');
      const error = await options.previewPath?.(artifact.path);
      if (error) return fail(CODES.INTERNAL, 'Dosya açılamadı; çıktı klasöründen açabilirsin.');
      return ok({ run: publicRun(run), text: 'Çıktıyı bilgisayarındaki varsayılan uygulamayla açtım.' });
    }
    if (action === 'reveal') {
      const artifact = run.artifacts[0]; if (!artifact || !fs.existsSync(artifact.path)) return fail(CODES.NOT_FOUND, 'Çıktı dosyası bulunamadı.');
      const relative = path.relative(fs.realpathSync(run.projectDir), fs.realpathSync(artifact.path));
      if (relative.startsWith('..') || path.isAbsolute(relative)) return fail(CODES.FORBIDDEN, 'Çıktı proje dışında.');
      options.revealPath?.(artifact.path); return ok({ run: publicRun(run), text: 'Çıktının bulunduğu klasörü açtım.' });
    }
    if (run.state === 'completed' && (action === 'cancel' || /^(dur|durdur|iptal)(\s|$)/.test(fold(text)))) return ok({ run: publicRun(run), text: 'Bu çalışma zaten tamamlandı. Çıktı dosyaların korunuyor.' });
    if (action === 'cancel' || /^(dur|durdur|iptal)(\s|$)/.test(fold(text))) {
      generations.set(run.id, (generations.get(run.id) || 0) + 1); controllers.get(run.id)?.abort(); run.state = 'cancelled';
      for (const task of run.tasks) if (task.state === 'running') { activity(run, task, false); task.state = 'queued'; }
      changed(run, 'Çalışma durduruldu. Tamamlanan adımlar korundu. Sağlayıcıda başlamış bir isteğin ücretini geri alamam.'); boardUpdate(run, 'bloke'); report(run);
    } else if (action === 'resume' || /^(devam et|yeniden dene)/.test(fold(text))) {
      if (run.state === 'completed') return ok({ run: publicRun(run), text: summary(run) });
      if (executing.has(run.id)) return ok({ run: publicRun(run), text: 'Önceki isteğin kapanmasını bekliyorum. Biraz sonra Devam et ile yeniden dene.' });
      if (runs.filter(r => r.id !== run.id && ACTIVE.has(r.state)).length >= 2) return fail(CODES.CONFLICT, 'İki çalışma sürüyor. Biri tamamlanınca devam edebilirsin.');
      if (run.tasks.some(t => t.id === 'verify' && t.state === 'blocked')) {
        const producer = run.tasks.find(t => t.id === 'produce');
        if (producer) producer.state = 'queued';
        run.notes.push('Önceki çıktı kontrolü başarısız oldu: ' + run.detail + ' Dosyaları düzelterek yeniden üret.');
      }
      for (const task of run.tasks) if (task.state === 'blocked') task.state = 'queued';
      run.state = 'queued'; changed(run, 'Tamamlanan adımları koruyarak devam edeceğim.'); schedule(run);
    } else if (text && !/^(durum|ne oldu|nereye|hangi asama|bekliyorum|ne yapi|bitti mi)/.test(fold(text))) {
      run.notes.push(String(text).slice(0, 2000)); run.notes = run.notes.slice(-12); changed(run, null, false);
      return ok({ run: publicRun(run), text: `${summary(run)} Notunu kaydettim; sonraki aşamada kullanacağım. Başlamış model isteği bu notla değişmez.` });
    }
    return ok({ run: publicRun(run), text: summary(run) });
  }
  function shutdown() { stopped = true; for (const controller of controllers.values()) controller.abort(); for (const run of runs) if (ACTIVE.has(run.state)) { run.state = 'interrupted'; run.detail = 'Uygulama kapandı. Tamamlanan adımlar korundu.'; for (const task of run.tasks) if (task.state === 'running') activity(run, task, false); try { boardUpdate(run, 'bloke'); report(run); } catch { /* local work state is still saved below */ } } save(); }
  return { start, reply, forConversation, list: () => runs.filter(r => r.projectDir === getProjectDir()).map(publicRun), shutdown, isWorkRequest };
}
module.exports = { createWorkflows, isWorkRequest, friendlyError };
