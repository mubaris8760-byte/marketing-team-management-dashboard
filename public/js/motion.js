// Motion graphics layer: staggered reveals, animated progress, 3D tilt, ripples, confetti, celebratory moments.
// Everything is disabled automatically when the user prefers reduced motion.
const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const REVEAL = '.card, .tcard, .stat-mini, .feed-item, .cal .day, .src-item, .type-card, .table tbody tr';
const TILT = '.emp-card, .kpi, .cat-tile, .lead-banner, .type-card';

let io;
function observer() {
  if (io) return io;
  io = new IntersectionObserver((entries) => entries.forEach(en => {
    if (!en.isIntersecting) return; const t = en.target; io.unobserve(t);
    t.classList.add('m-in');
    const done = () => { t.classList.remove('m-reveal', 'm-in'); t.style.removeProperty('--d'); };
    setTimeout(done, 900 + (parseFloat(t.style.getPropertyValue('--d')) || 0));
  }), { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
  return io;
}

// Apply entrance animations to any newly rendered content inside root
export function enhance(root) {
  if (!root || reduce()) return;
  const fresh = [...root.querySelectorAll(REVEAL)].filter(n => !n.dataset.m && !n.closest('.modal'));
  const vh = window.innerHeight; let i = 0;
  fresh.forEach(n => {
    n.dataset.m = '1';
    if (n.closest('.m-reveal')) return; // parent already animating
    const r = n.getBoundingClientRect();
    if (r.top > vh * 1.6) { n.classList.add('m-reveal'); n.style.setProperty('--d', '0ms'); observer().observe(n); return; }
    n.classList.add('m-reveal'); n.style.setProperty('--d', Math.min(i++ * 35, 420) + 'ms'); observer().observe(n);
  });
  // progress bars grow from zero
  root.querySelectorAll('.progress > span:not([data-m])').forEach(s => {
    s.dataset.m = '1'; const w = s.style.width; s.style.width = '0%';
    requestAnimationFrame(() => requestAnimationFrame(() => { s.style.width = w; }));
  });
}

// ---------- global interactions ----------
function tilt(e) {
  const el = e.target.closest?.(TILT); if (!el || reduce()) return;
  const r = el.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - 0.5; const y = (e.clientY - r.top) / r.height - 0.5;
  const max = el.classList.contains('lead-banner') ? 1.5 : 5;
  el.style.transform = `perspective(900px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg) translateY(-3px)`;
  el.style.setProperty('--mx', `${(x + 0.5) * 100}%`); el.style.setProperty('--my', `${(y + 0.5) * 100}%`);
  el.classList.add('tilting');
}
function untilt(e) { const el = e.target.closest?.(TILT); if (el && !el.contains(e.relatedTarget)) { el.style.transform = ''; el.classList.remove('tilting'); } }
function ripple(e) {
  const b = e.target.closest?.('.btn, .seg button, .tabs button, .nav a'); if (!b || reduce() || b.disabled) return;
  const r = b.getBoundingClientRect(); const s = document.createElement('span'); const size = Math.max(r.width, r.height) * 2.2;
  s.className = 'ripple'; s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
  b.appendChild(s); setTimeout(() => s.remove(), 650);
}

// ---------- confetti ----------
export function confetti({ x = 0.5, y = 0.35, count = 140 } = {}) {
  if (reduce()) return;
  const c = document.createElement('canvas'); c.className = 'confetti'; const dpr = window.devicePixelRatio || 1;
  c.width = innerWidth * dpr; c.height = innerHeight * dpr; document.body.appendChild(c); const g = c.getContext('2d'); g.scale(dpr, dpr);
  const colors = ['#4353FF', '#7C3AED', '#12A150', '#F59E0B', '#E1306C', '#0EA5E9', '#FFD43B'];
  const ps = Array.from({ length: count }, () => { const a = Math.random() * Math.PI * 2; const v = 6 + Math.random() * 9; return { x: innerWidth * x, y: innerHeight * y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 7, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: colors[(Math.random() * colors.length) | 0], shape: Math.random() < .3 ? 'circle' : 'rect' }; });
  const start = performance.now();
  (function frame(t) {
    const life = (t - start) / 2200; g.clearRect(0, 0, innerWidth, innerHeight);
    ps.forEach(p => { p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr; g.save(); g.globalAlpha = Math.max(0, 1 - life); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; if (p.shape === 'circle') { g.beginPath(); g.arc(0, 0, p.w / 2, 0, 7); g.fill(); } else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); g.restore(); });
    if (life < 1) requestAnimationFrame(frame); else c.remove();
  })(start);
}

// Celebrate positive moments automatically by watching success toasts
const CELEBRATE = /approved|promotion recorded|published|imported|moved to published|day complete/i;
function watchToasts() {
  const check = (n) => { if (n.classList.contains('success') && CELEBRATE.test(n.textContent) && !/revision|back to/i.test(n.textContent)) confetti({ count: 110 }); };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (!n.classList) return; (n.classList.contains('toast') ? [n] : [...n.querySelectorAll('.toast')]).forEach(check); })))
    .observe(document.body, { childList: true, subtree: true });
}

// Number ticker for any element with [data-count] already handled in ui.js; bell ring on new notifications
export function ringBell() { const b = document.querySelector('#bellBtn'); if (!b || reduce()) return; b.classList.remove('ring'); void b.offsetWidth; b.classList.add('ring'); }

let started = false;
export function startMotion(viewSelector = '#view') {
  if (started) return; started = true;
  document.addEventListener('pointermove', tilt, { passive: true });
  document.addEventListener('pointerout', untilt, { passive: true });
  document.addEventListener('pointerdown', ripple, { passive: true });
  watchToasts();
  // re-apply to anything views redraw later
  const mo = new MutationObserver(() => { clearTimeout(mo.t); mo.t = setTimeout(() => enhance(document.querySelector(viewSelector)), 16); });
  const attach = () => { const v = document.querySelector(viewSelector); if (v && !v.dataset.mo) { v.dataset.mo = '1'; mo.observe(v, { childList: true, subtree: true }); } };
  new MutationObserver(attach).observe(document.getElementById('app'), { childList: true }); attach();
}
