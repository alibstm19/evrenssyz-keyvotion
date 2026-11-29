'use strict';
const { ok, fail, CODES } = require('../../shared/errors');
/** Link saved roster roles to actual sessions; retries reuse existing sessions. */
async function activateTeam({ roster, sessions, codes }) {
  const saved = roster.read();
  if (!saved.ok) return saved;
  const selected = Array.isArray(codes) ? new Set(codes) : null;
  const created = []; const reused = []; const failures = [];
  for (const entry of saved.data.entries) {
    if (selected && !selected.has(entry.code)) continue;
    if (entry.sessionID) {
      const existing = await sessions.get(entry.sessionID);
      if (existing.ok) { reused.push(entry.code); continue; }
      if (existing.error?.code !== CODES.NOT_FOUND) { failures.push({ code: entry.code, message: existing.error?.message || 'Seans doğrulanamadı.' }); continue; }
    }
    const res = await sessions.create({ code: entry.code, role: entry.role, model: entry.model, responsibility: entry.responsibility });
    if (res.ok && res.data.rosterWritten !== false) created.push(entry.code);
    else failures.push({ code: entry.code, message: res.error?.message || res.data?.rosterError?.message || 'Seans kadroya bağlanamadı.' });
  }
  if (failures.length) return fail(CODES.INTERNAL, 'Bazı ajan seansları hazırlanamadı. Yeniden deneme hazır seansları çoğaltmaz.', { detail: { created, reused, failures } });
  return ok({ created, reused, ready: created.length + reused.length });
}
module.exports = { activateTeam };
