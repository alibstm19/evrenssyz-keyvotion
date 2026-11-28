/* Only visible product films play. Hidden screens release the decoder. */
export function mountPromoFilms() {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function eligible(video) {
    return !document.hidden && !reducedMotion.matches && video.dataset.userPaused !== 'true';
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const video = entry.target;
      if (entry.isIntersecting && eligible(video)) {
        video.muted = true;
        video.play().catch(() => { video.controls = true; });
      } else video.pause();
    }
  }, { threshold: 0.25 });

  function observe() {
    for (const video of document.querySelectorAll('video[data-promo]')) {
      if (video.dataset.observed) continue;
      video.removeAttribute('autoplay');
      video.dataset.observed = 'true';
      video.defaultMuted = true;
      video.muted = true;
      observer.observe(video);
      video.addEventListener('error', () => {
        const section = video.closest('[data-promo-region]');
        if (section) section.hidden = true;
      });
    }
  }

  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const videos = node.matches('video[data-promo]') ? [node] : node.querySelectorAll('video[data-promo]');
        for (const video of videos) {
          video.pause();
          observer.unobserve(video);
        }
      }
    }
    observe();
  });
  mutations.observe(document.body, { childList: true, subtree: true });

  function resumeVisible() {
    for (const video of document.querySelectorAll('video[data-promo]')) {
      video.pause();
      observer.unobserve(video);
      observer.observe(video);
    }
  }
  document.addEventListener('visibilitychange', resumeVisible);
  reducedMotion.addEventListener('change', resumeVisible);
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-promo-toggle]');
    if (!button) return;
    const video = button.closest('[data-promo-region]')?.querySelector('video');
    if (!video) return;
    const paused = video.dataset.userPaused !== 'true';
    video.dataset.userPaused = String(paused);
    button.textContent = paused ? 'Tanıtımı sürdür' : 'Tanıtımı duraklat';
    button.setAttribute('aria-pressed', String(paused));
    if (paused) video.pause();
    else {
      video.muted = true;
      video.play().catch(() => { video.controls = true; });
    }
  });
  observe();
}
