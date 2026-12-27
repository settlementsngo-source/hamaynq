/* The moving picture behind the heading of the English and Russian home pages (en/, ru/).
   The same code runs on the Armenian home page from script.js; keep the two in step. */
/* Home: the picture behind the heading. After the page has loaded, a silent looping video replaces the
   photo (AV1 1920×1080 on computers that play it, H.264 otherwise; a 1.1 MB version on phones). It has no sound, no controls and cannot be paused from the page.
   With "reduce motion" the still photo stays; with data saver or a 2G connection the photo stays with a
   slow zoom. Depth: the picture moves slower than the page when scrolling and leans toward the pointer. */
(() => {
  const hh = document.querySelector('.hh[data-video]');
  const layer = hh && hh.querySelector('.hh-layer');
  if (!layer || !window.matchMedia) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const conn = navigator.connection || {};
  const light = !!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '');
  const phone = window.matchMedia('(max-width: 640px)').matches;
  const fine = window.matchMedia('(pointer: fine)').matches;
  const base = phone ? 1.06 : 1.04;
  if (light) hh.classList.add('still');
  const addVideo = () => {
    if (light || layer.querySelector('video')) return;
    const v = document.createElement('video');
    v.className = 'hh-video';
    v.muted = true; v.defaultMuted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.preload = 'auto';
    ['muted', 'loop', 'autoplay', 'playsinline', 'disablepictureinpicture', 'disableremoteplayback'].forEach((a) => v.setAttribute(a, ''));
    v.setAttribute('aria-hidden', 'true'); v.tabIndex = -1;
    const go = () => { const p = v.play(); if (p) p.catch(() => {}); };
    /* computers: AV1 (sharper for its size) where the browser plays it, otherwise H.264; phones: the light H.264 */
    const av1 = !phone && hh.dataset.videoAv1 && v.canPlayType('video/mp4; codecs="av01.0.08M.08"') === 'probably';
    v.src = phone && hh.dataset.videoSm ? hh.dataset.videoSm : av1 ? hh.dataset.videoAv1 : hh.dataset.video;
    v.addEventListener('loadeddata', () => v.classList.add('on'), { once: true });
    v.addEventListener('error', () => {
      if (v.src.endsWith(hh.dataset.videoAv1 || '\u0000')) { v.src = hh.dataset.video; v.load(); go(); return; }
      v.remove(); hh.classList.add('still');
    });
    layer.appendChild(v);
    go();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  };
  if (document.readyState === 'complete') addVideo(); else window.addEventListener('load', addVideo, { once: true });

  let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
  const draw = () => {
    raf = 0;
    cx += (tx - cx) * 0.06; cy += (ty - cy) * 0.06;
    const r = hh.getBoundingClientRect();
    if (r.bottom > 0) {
      const py = Math.max(0, -r.top) * (phone ? 0.2 : 0.3);
      layer.style.transform = `translate3d(0, ${py.toFixed(1)}px, 0) rotateX(${(cy * -1).toFixed(2)}deg) rotateY(${(cx * 1.5).toFixed(2)}deg) scale(${base})`;
      if (fine) { hh.style.setProperty('--tx', `${(cx * -6).toFixed(1)}px`); hh.style.setProperty('--ty', `${(cy * -4).toFixed(1)}px`); }
    }
    if (Math.abs(tx - cx) > 0.002 || Math.abs(ty - cy) > 0.002) raf = requestAnimationFrame(draw);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  window.addEventListener('scroll', kick, { passive: true });
  if (fine) {
    hh.addEventListener('pointermove', (e) => { const r = hh.getBoundingClientRect(); tx = (e.clientX - r.left) / r.width - 0.5; ty = (e.clientY - r.top) / r.height - 0.5; kick(); });
    hh.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
  }
  kick();
})();
