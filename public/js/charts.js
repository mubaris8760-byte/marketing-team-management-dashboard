// Lightweight interactive SVG charts (bar, grouped bar, line/area, donut, ring, h-bars)
import { esc } from './ui.js';

export const SERIES = ['#4353FF', '#C7CBF8', '#12A150', '#F59E0B', '#7C3AED', '#0EA5E9', '#E5484D', '#EC4899'];

function attachTips(el) {
  const tip = document.createElement('div'); tip.className = 'tip'; el.appendChild(tip);
  el.querySelectorAll('[data-tip]').forEach(n => {
    n.addEventListener('mouseenter', () => { tip.innerHTML = n.dataset.tip; tip.classList.add('on'); });
    n.addEventListener('mousemove', (e) => { const r = el.getBoundingClientRect(); tip.style.left = (e.clientX - r.left) + 'px'; tip.style.top = (e.clientY - r.top - 6) + 'px'; });
    n.addEventListener('mouseleave', () => tip.classList.remove('on'));
  });
}
const niceMax = (v) => { if (v <= 4) return 4; const p = Math.pow(10, Math.floor(Math.log10(v))); const m = v / p; return (m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
export function legend(items) { return `<div class="legend">${items.map(([l, c]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join('')}</div>`; }

// labels: [...], series: [{ name, color, values: [] }]
export function barChart(el, { labels, series, height = 240, stacked = false, unit = '' }) {
  const W = 640, H = height, pad = { l: 34, r: 8, t: 12, b: 28 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(1, ...labels.map((_, i) => stacked ? series.reduce((a, s) => a + (s.values[i] || 0), 0) : Math.max(...series.map(s => s.values[i] || 0)))));
  const gw = iw / labels.length; const n = stacked ? 1 : series.length; const bw = Math.min(26, (gw * 0.62) / n);
  let bars = '';
  labels.forEach((lab, i) => {
    let acc = 0;
    series.forEach((s, j) => {
      const v = s.values[i] || 0; const h = (v / max) * ih;
      const x = pad.l + gw * i + (gw - bw * n - (n - 1) * 4) / 2 + (stacked ? 0 : j * (bw + 4));
      const y = pad.t + ih - h - (stacked ? acc : 0); if (stacked) acc += h;
      bars += `<rect class="bar" x="${x}" y="${y}" width="${bw}" height="${Math.max(h, v ? 2 : 0)}" rx="${Math.min(6, bw / 2)}" fill="${s.color}" data-tip="<b>${esc(lab)}</b><br>${esc(s.name)}: ${v}${unit}"><animate attributeName="height" from="0" to="${Math.max(h, v ? 2 : 0)}" dur=".6s" fill="freeze"/><animate attributeName="y" from="${pad.t + ih - (stacked ? acc - h : 0)}" to="${y}" dur=".6s" fill="freeze"/></rect>`;
    });
  });
  const ticks = [0, .25, .5, .75, 1].map(f => { const y = pad.t + ih - f * ih; return `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" stroke="#EEF0F5" stroke-dasharray="${f ? '4 4' : ''}"/><text x="${pad.l - 8}" y="${y + 4}" text-anchor="end">${Math.round(max * f)}</text>`; }).join('');
  const xl = labels.map((l, i) => `<text x="${pad.l + gw * i + gw / 2}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`).join('');
  el.classList.add('chart'); el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img">${ticks}${bars}${xl}</svg>`;
  attachTips(el);
}

export function lineChart(el, { labels, series, height = 240, area = true, unit = '', max: fixedMax }) {
  const W = 640, H = height, pad = { l: 34, r: 12, t: 14, b: 28 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const max = fixedMax || niceMax(Math.max(1, ...series.flatMap(s => s.values.filter(v => v != null))));
  const X = (i) => pad.l + (labels.length === 1 ? iw / 2 : (iw * i) / (labels.length - 1)); const Y = (v) => pad.t + ih - (v / max) * ih;
  const ticks = [0, .25, .5, .75, 1].map(f => { const y = pad.t + ih - f * ih; return `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" stroke="#EEF0F5" stroke-dasharray="${f ? '4 4' : ''}"/><text x="${pad.l - 8}" y="${y + 4}" text-anchor="end">${Math.round(max * f)}</text>`; }).join('');
  let paths = '';
  series.forEach((s, k) => {
    const pts = s.values.map((v, i) => v == null ? null : [X(i), Y(v)]).filter(Boolean); if (!pts.length) return;
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const id = 'g' + Math.random().toString(36).slice(2, 8);
    if (area && k === 0) paths += `<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".22"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs><path d="${d} L${pts.at(-1)[0]} ${pad.t + ih} L${pts[0][0]} ${pad.t + ih} Z" fill="url(#${id})"/>`;
    paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="5 5"' : ''} pathLength="1" style="stroke-dasharray:${s.dash ? '' : '1'};stroke-dashoffset:${s.dash ? 0 : 1};animation:${s.dash ? 'none' : 'draw .9s ease forwards'}"/>`;
    s.values.forEach((v, i) => { if (v == null) return; paths += `<circle cx="${X(i)}" cy="${Y(v)}" r="4" fill="#fff" stroke="${s.color}" stroke-width="2.5" data-tip="<b>${esc(labels[i])}</b><br>${esc(s.name)}: ${v}${unit}"/><circle cx="${X(i)}" cy="${Y(v)}" r="12" fill="transparent" data-tip="<b>${esc(labels[i])}</b><br>${esc(s.name)}: ${v}${unit}"/>`; });
  });
  const xl = labels.map((l, i) => `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`).join('');
  el.classList.add('chart'); el.innerHTML = `<style>@keyframes draw{to{stroke-dashoffset:0}}</style><svg viewBox="0 0 ${W} ${H}" role="img">${ticks}${paths}${xl}</svg>`;
  attachTips(el);
}

// items: [{ label, value, color }]
export function donut(el, { items, size = 200, thickness = 26, center = '', sub = '' }) {
  const total = items.reduce((a, i) => a + i.value, 0); const r = (size - thickness) / 2; const C = 2 * Math.PI * r; let off = 0;
  const arcs = total ? items.filter(i => i.value).map(i => { const len = (i.value / total) * C; const s = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${i.color}" stroke-width="${thickness}" stroke-dasharray="${Math.max(0, len - 3)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size / 2} ${size / 2})" stroke-linecap="butt" class="bar" data-tip="<b>${esc(i.label)}</b>: ${i.value} (${Math.round(i.value / total * 100)}%)"><animate attributeName="stroke-dasharray" from="0 ${C}" to="${Math.max(0, len - 3)} ${C}" dur=".9s" begin="${(off / C * 0.6).toFixed(2)}s" fill="freeze" calcMode="spline" keySplines=".2 .8 .2 1" keyTimes="0;1"/></circle>`; off += len; return s; }).join('')
    : `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="#EEF0F5" stroke-width="${thickness}"/>`;
  el.classList.add('chart'); el.innerHTML = `<div class="ring-wrap"><svg viewBox="0 0 ${size} ${size}" style="max-width:${size}px">${arcs}</svg><div class="ring-center"><b>${esc(center)}</b><span class="muted small">${esc(sub)}</span></div></div>`;
  attachTips(el);
}

// concentric rings like the reference "Product Statistic" card: items [{label,value(0-100),color}]
export function rings(el, { items, size = 220, center = '', sub = '' }) {
  const th = 12, gap = 7; let svg = '';
  items.forEach((it, k) => {
    const r = size / 2 - th / 2 - k * (th + gap); const C = 2 * Math.PI * r; const len = C * 0.75 * Math.min(1, (it.value || 0) / 100);
    svg += `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="#EEF0F5" stroke-width="${th}" stroke-dasharray="${C * 0.75} ${C}" transform="rotate(135 ${size / 2} ${size / 2})" stroke-linecap="round"/>`;
    svg += `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${it.color}" stroke-width="${th}" stroke-dasharray="${len} ${C}" transform="rotate(135 ${size / 2} ${size / 2})" stroke-linecap="round" class="bar" data-tip="<b>${esc(it.label)}</b>: ${it.value}%"><animate attributeName="stroke-dasharray" from="0 ${C}" to="${len} ${C}" dur=".9s" fill="freeze"/></circle>`;
  });
  el.classList.add('chart'); el.innerHTML = `<div class="ring-wrap"><svg viewBox="0 0 ${size} ${size}" style="max-width:${size}px">${svg}</svg><div class="ring-center"><b>${esc(center)}</b><span class="muted small">${esc(sub)}</span></div></div>`;
  attachTips(el);
}

// items: [{ label, value, max?, color, sub }]
export function hbars(el, { items, unit = '', max }) {
  const m = max || Math.max(1, ...items.map(i => i.value));
  el.innerHTML = items.map(i => `<div style="margin-bottom:12px"><div class="row between small"><span class="strong">${esc(i.label)}</span><span class="muted">${i.sub ?? i.value + unit}</span></div>
    <div class="progress" style="margin-top:6px"><span style="width:${(i.value / m) * 100}%;background:${i.color || 'var(--primary)'}"></span></div></div>`).join('') || '<div class="empty">No data yet</div>';
}
