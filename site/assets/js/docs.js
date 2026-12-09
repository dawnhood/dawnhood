/* DAWNHOOD: docs (+ docs/verify), the token page and the 404: section scroll-spy, mobile section menu, entrance, supply from config. */
(() => {
  'use strict';
  const start = () => {
    const H = window.HD; if (!H) return setTimeout(start, 30);
    const { $, $$ } = H;

    /* scroll-spy: highlight the section in view in the left nav and the mobile menu */
    const secs = $$('.art section[id]');
    const links = $$('.dside a[href^="#"], .dmenu a[href^="#"]');
    if (secs.length && links.length) {
      // the active section = the last one whose top has passed the sticky line (so an anchor jump lands on the right one)
      const LINE = 130; let raf = 0;
      const paint = () => {
        raf = 0; let cur = secs[0];
        secs.forEach((s) => { const m = parseFloat(getComputedStyle(s).scrollMarginTop) || LINE; if (s.getBoundingClientRect().top <= Math.max(m + 12, LINE, window.innerHeight * 0.35)) cur = s; });
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = secs[secs.length - 1];
        links.forEach((a) => a.classList.toggle('is-on', a.getAttribute('href') === '#' + cur.id));
      };
      const kick = () => { if (!raf) raf = requestAnimationFrame(paint); };
      window.addEventListener('scroll', kick, { passive: true }); window.addEventListener('resize', kick);
      window.addEventListener('hashchange', () => { kick(); setTimeout(kick, 120); setTimeout(kick, 500); });
      links.forEach((a) => a.addEventListener('click', () => { setTimeout(kick, 60); setTimeout(kick, 600); }));
      paint(); setTimeout(kick, 300);
    }
    /* entrance (token page, 404) */
    if (!H.REDUCE && window.gsap && $('[data-hero]')) window.gsap.from('[data-hero]', { y: 24, opacity: 0, duration: 1.1, ease: 'expo.out', stagger: 0.07, delay: 0.05, clearProps: 'transform,opacity' });
    /* the mobile section menu closes after a pick */
    const dm = $('.dmenu'); if (dm) dm.addEventListener('click', (e) => { if (e.target.closest('a')) dm.open = false; });
    /* supply from config */
    $$('[data-supply]').forEach((el) => { if (H.CFG.supply) el.textContent = H.CFG.supply; });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
