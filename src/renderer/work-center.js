/** Shared live work view; reads durable state instead of interpreting model claims. */
export function mountWorkCenter(ctx) {
  let signature = ''; let busy = false; let timer = null;
  const labels = { queued: 'Sırada', running: 'Çalışıyor', completed: 'Çıktı hazır', blocked: 'İlgi gerekiyor', cancelled: 'Durduruldu', interrupted: 'Devam edilebilir' };
  const roles = { LDR: 'Lider', YM: 'Proje yöneticisi', DEV: 'Geliştirici', DSN: 'Tasarımcı', QA: 'Kontrol' };
  const make = ctx.el;
  async function action(run, workAction) {
    const response = await ctx.call(ctx.KV.chat.send, { conversationId: run.conversationId, workId: run.id, text: workAction === 'cancel' ? 'Çalışmayı durdur' : workAction === 'reveal' ? 'Çıktı klasörünü aç' : workAction === 'preview' ? 'Çıktıyı aç' : 'Çalışmaya devam et', workAction, confirmToken: ctx.makeConfirmToken() });
    if (!response.ok) ctx.toast(response.error?.message || 'İşlem tamamlanamadı.', 'warning');
    signature = ''; await refresh();
  }
  function render(runs) {
    const hosts = [...document.querySelectorAll('[data-work-center]')];
    for (const host of hosts) {
      const chatOnly = host.dataset.workCenter === 'chat';
      const shown = (chatOnly ? runs.filter(r => r.conversationId === ctx.store.chat.id) : runs).slice(-6).reverse();
      host.hidden = !shown.length;
      if (!shown.length) { host.replaceChildren(); continue; }
      host.replaceChildren(make('div', { class: 'kv-work__heading' }, [make('h2', { text: chatOnly ? 'Bu konuşmanın çalışması' : 'Güncel çalışmalar' }), make('span', { class: 'kv-muted', text: 'İş sürerken lidere yazabilir, sekmeler arasında gezebilirsin.' })]), ...shown.map(run => {
        const button = (text, callback, primary = false) => make('button', { type: 'button', class: 'kv-button kv-button--sm' + (primary ? '' : ' kv-button--ghost'), text, onclick: callback });
        const controls = [button('Konuşmayı aç', () => { ctx.go('chat'); ctx.openChat(run.conversationId); })];
        if (['queued', 'running'].includes(run.state)) controls.push(button('Durdur', () => action(run, 'cancel')));
        if (['blocked', 'cancelled', 'interrupted'].includes(run.state)) controls.push(button('Devam et', () => action(run, 'resume'), true));
        if (run.artifacts?.length) controls.push(button('Çıktıyı aç', () => action(run, 'preview'), true), button('Çıktı klasörü', () => action(run, 'reveal')));
        const card = make('article', { class: 'kv-work__card', 'data-work-id': run.id, 'data-work-state': run.state }, [
          make('div', { class: 'kv-work__title' }, [make('h3', { text: run.title }), make('strong', { text: labels[run.state] || run.state })]),
          make('p', { class: 'kv-work__detail', role: 'status', text: run.detail }),
          make('ol', { class: 'kv-work__steps' }, run.tasks.map(t => make('li', { 'data-state': t.state, text: `${t.state === 'completed' ? '✓' : t.state === 'running' ? '●' : '○'} ${t.label} · ${roles[t.role] || t.role}` }))),
          make('div', { class: 'kv-work__controls' }, controls)
        ]);
        if (run.artifacts?.length) card.append(make('ul', { class: 'kv-work__outputs' }, run.artifacts.map(a => make('li', { text: `${a.name} · ${Math.ceil(a.bytes / 1024)} KB` }))));
        if (run.messages?.length) card.append(make('details', { class: 'kv-work__handoffs' }, [make('summary', { text: 'Ekipteki iş akışını gör' }), ...run.messages.map(m => make('p', { text: `${roles[m.from] || m.from} → ${roles[m.to] || m.to}: ${m.text}` }))]));
        if (run.id !== shown[0].id && !['running', 'queued'].includes(run.state)) return make('details', { class: 'kv-work__past' }, [make('summary', { text: `${run.title} · ${labels[run.state] || run.state}` }), card]);
        return card;
      }));
    }
  }
  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const response = await ctx.call(ctx.KV.chat.get, { workList: true });
      if (!response.ok || !Array.isArray(response.data?.runs)) return;
      const runs = response.data.runs;
      const next = JSON.stringify([ctx.store.screen, ctx.store.chat.id, runs]);
      if (next !== signature) { signature = next; render(runs); }
    } finally { busy = false; }
  }
  timer = setInterval(refresh, 3000);
  window.addEventListener('beforeunload', () => clearInterval(timer), { once: true });
  document.addEventListener('visibilitychange', refresh);
  void refresh();
  return { refresh };
}
