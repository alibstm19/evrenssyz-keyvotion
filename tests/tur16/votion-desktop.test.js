'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { detectAction } = require('../../src/main/services/voice');
const { createVotionActions } = require('../../src/main/services/votion-actions');
test('Votion routes Turkish desktop requests to bounded actions', () => {
  const cases = [ ['İndirilenler klasörünü aç', 'openFolder', 'root', 'downloads'], ['wifi ayarlarını aç', 'openSettings', 'setting', 'wifi'], ['mikrofon ayarlarını aç', 'openSettings', 'setting', 'microphone'], ['ekibi göster', 'navigate', 'screen', 'team'], ['hafızayı aç', 'navigate', 'screen', 'memory'], ['Belgeler’de rapor ara', 'searchFiles', 'query', 'rapor'], ['bilgisayar bilgisi', 'systemInfo'], ['beni gezdir', 'tour'], ['https://example.com aç', 'openUrl', 'url', 'https://example.com'] ];
  for (const [text, kind, key, value] of cases) { const action = detectAction(text); assert.equal(action?.kind, kind, text); if (key) assert.equal(action[key], value, text); }
  assert.equal(detectAction('not defterini açma'), null);
});
test('Votion searches without following symlinks and reports real shell failures', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-votion-desktop-')); const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-votion-outside-'));
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(dir, 'Rapor.txt'), 'test'); fs.writeFileSync(path.join(outside, 'Rapor-secret.txt'), 'private');
  try { fs.symlinkSync(outside, path.join(dir, 'link'), process.platform === 'win32' ? 'junction' : 'dir'); } catch { /* CI Windows may deny symlinks */ }
  const opened = []; const svc = createVotionActions({ baseDir: dir, getProjectDir: () => dir, shellApi: { openExternal: async url => opened.push(url), openPath: async () => 'failed' } });
  const result = await svc.run({ action: 'searchFiles', query: 'rapor' });
  assert.equal(result.ok, true); assert.deepEqual(result.data.results.map(r => r.name), ['Rapor.txt']);
  assert.equal((await svc.run({ action: 'openFolder', root: 'project' })).ok, false);
  assert.equal((await svc.run({ action: 'openUrl', url: 'file:///etc/passwd' })).ok, false);
  assert.equal((await svc.run({ action: 'openUrl', url: 'https://user:pass@example.com' })).ok, false);
  assert.equal((await svc.run({ action: 'openUrl', url: 'https://example.com' })).ok, true);
  assert.deepEqual(opened, ['https://example.com/']);
  assert.equal((await svc.run({ action: 'systemInfo' })).data.memoryGB > 0, true);
  if (fs.existsSync(path.join(dir, 'link'))) assert.equal((await svc.run({ action: 'listFiles', path: path.join(dir, 'link') })).ok, false);
});
