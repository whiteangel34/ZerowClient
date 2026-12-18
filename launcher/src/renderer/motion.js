'use strict';
/* ZerowClient launcher motion: boot sequence, page cascades, list entrances, ripples,
   card tilt, counting numbers. Pure decoration on top of app.js. */
(function motion() {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- boot
  $$('#nav > button').forEach((b, i) => b.style.setProperty('--i', i));
  document.body.classList.add('zboot');
  setTimeout(() => document.body.classList.remove('zboot'), 2400);

  // light sweep over the logos
  for (const img of $$('.brandlogo')) {
    const w = document.createElement('span');
    w.className = 'zshine';
    img.replaceWith(w); w.appendChild(img);
  }

  // ---------------------------------------------------------------- pages
  function enterPage(page) {
    const el = document.getElementById('page-' + page);
    if (!el) return;
    [...el.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 10)));
    $$('.row, .slider, .engine span', el).forEach((c, j) => c.style.setProperty('--j', Math.min(j, 16)));
    el.classList.remove('zenter');
    void el.offsetWidth;                     // restart the animations
    el.classList.add('zenter');
    clearTimeout(el._zt);
    el._zt = setTimeout(() => el.classList.remove('zenter'), 1600);
  }

  // ---------------------------------------------------------------- lists: only new items animate
  const LISTS = ['#profiles', '#vlist', '#items', '#gpuList', '#accounts', '#crashOut', '#perfOut', '#aiCrashOut', '#aiPerfOut', '#engineLine', '#chat'];
  const keyOf = (n) => n.dataset.id || n.dataset.uuid || n.dataset.v || n.dataset.file || (n.textContent || '').trim().slice(0, 60);
  for (const sel of LISTS) {
    const box = document.querySelector(sel);
    if (!box) continue;
    let known = new Set();
    const scan = () => {
      const now = new Set();
      let k = 0;
      for (const n of box.children) {
        const key = keyOf(n);
        now.add(key);
        if (!known.has(key) && k < 14) {
          n.style.setProperty('--k', k++);
          n.classList.add('zpop');
          n.addEventListener('animationend', () => n.classList.remove('zpop'), { once: true });
        }
      }
      known = now;
    };
    new MutationObserver(scan).observe(box, { childList: true });
    scan();
  }

  // ---------------------------------------------------------------- ripples
  const RIPPLE = 'button, .profile, .acc, .toggle, .vrow, .item, .account-chip';
  document.addEventListener('pointerdown', (e) => {
    if (reduce || e.button !== 0) return;
    const host = e.target.closest(RIPPLE);
    if (!host || host.closest('.winbtns')) return;
    host.classList.add('zrip');
    const r = host.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    const s = document.createElement('span');
    s.className = 'zripple';
    s.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;width:${size}px;height:${size}px`;
    host.appendChild(s);
    s.addEventListener('animationend', () => s.remove(), { once: true });
  }, true);

  // ---------------------------------------------------------------- cursor light + tilt on cards
  document.addEventListener('pointermove', (e) => {
    const c = e.target.closest('.profile, .item, .vrow, .acc');
    if (!c) return;
    const r = c.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    c.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
    c.style.setProperty('--my', (py * 100).toFixed(1) + '%');
    if (c.classList.contains('profile')) {
      c.style.setProperty('--ry', ((px - 0.5) * 8).toFixed(2) + 'deg');
      c.style.setProperty('--rx', ((0.5 - py) * 8).toFixed(2) + 'deg');
    }
  }, { passive: true });

  // ---------------------------------------------------------------- counting numbers
  function num(el, target, { decimals = 0, suffix = '' } = {}) {
    if (!el) return;
    const to = Number(target);
    if (!Number.isFinite(to) || reduce) { el.textContent = target + suffix; return; }
    const from = Number.isFinite(el._zv) ? el._zv : to;
    el._zv = to;
    cancelAnimationFrame(el._zr);
    const t0 = performance.now(), dur = 450;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = (from + (to - from) * e).toFixed(decimals) + suffix;
      if (k < 1) el._zr = requestAnimationFrame(step);
    };
    el._zr = requestAnimationFrame(step);
  }

  // slider values pop when they change
  const bumpObs = new MutationObserver((ms) => {
    for (const m of ms) {
      const b = m.target.nodeType === 1 ? m.target.closest('.shead b') : m.target.parentElement?.closest('.shead b');
      if (!b) continue;
      b.classList.add('zbump');
      clearTimeout(b._zb);
      b._zb = setTimeout(() => b.classList.remove('zbump'), 140);
    }
  });
  bumpObs.observe(document.getElementById('main') || document.body, { subtree: true, childList: true, characterData: true });

  // album cover pops when the song changes
  const cover = document.getElementById('npCover');
  if (cover) new MutationObserver(() => {
    cover.classList.remove('zflip'); void cover.offsetWidth; cover.classList.add('zflip');
  }).observe(cover, { attributes: true, attributeFilter: ['src'] });

  window.ZMotion = { enterPage, num };
})();
