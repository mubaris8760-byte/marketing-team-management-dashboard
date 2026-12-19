// Channel analytics: monthly figures per channel (Website, LinkedIn, Instagram, Facebook…) from the department's Analytics sheet.
import { api, esc, icon, qs, qsa, fmtMonth, toast, formModal } from '../ui.js';
import { lineChart, hbars, legend } from '../charts.js';

const KNOWN = { website: '#4353FF', linkedin: '#0A66C2', instagram: '#D6336C', facebook: '#1877F2', youtube: '#E5484D', twitter: '#14161F', x: '#14161F', whatsapp: '#12A150', threads: '#475467', pinterest: '#BD081C', google: '#F59E0B' };
const EXTRA = ['#7C3AED', '#F59E0B', '#0EA5E9', '#12A150', '#EC4899', '#475467'];
export const chColor = (ch, i) => KNOWN[String(ch).toLowerCase().replace(/[^a-z]/g, '')] || EXTRA[i % EXTRA.length];
const fmt = (n) => n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 });
const pct = (a, b) => (a == null || b == null || b === 0) ? null : (a - b) / b * 100;
const delta = (p, big = false) => p == null ? `<span class="ch-delta flat">—</span>` : `<span class="ch-delta ${p > 0.05 ? 'up' : p < -0.05 ? 'down' : 'flat'}${big ? ' big' : ''}">${p > 0.05 ? '▲' : p < -0.05 ? '▼' : '•'} ${Math.abs(p) >= 100 ? Math.round(Math.abs(p)) : Math.abs(p).toFixed(1)}%</span>`;
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const addMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

function countUp(root) {
  qsa('[data-chcount]', root).forEach(el => {
    const target = Number(el.dataset.chcount); if (!Number.isFinite(target) || !target) return; const t0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - t0) / 800); el.textContent = fmt(p < 1 ? Math.round(target * (1 - Math.pow(1 - p, 3))) : target); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
function spark(values, color) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null); if (pts.length < 2) return '';
  const W = 120, H = 34, max = Math.max(...pts.map(p => p[1])), min = Math.min(...pts.map(p => p[1])), n = values.length - 1 || 1;
  const xy = pts.map(([i, v]) => [i / n * W, H - 3 - (max === min ? 0.5 : (v - min) / (max - min)) * (H - 6)]);
  const d = xy.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const gid = 'sp' + Math.random().toString(36).slice(2, 8);
  return `<svg class="ch-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} L${xy[xy.length - 1][0].toFixed(1)},${H} L${xy[0][0].toFixed(1)},${H} Z" fill="url(#${gid})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${xy[xy.length - 1][0].toFixed(1)}" cy="${xy[xy.length - 1][1].toFixed(1)}" r="3" fill="${color}"/></svg>`;
}

// box: element to fill; opts.compact = tiles only (dashboard); opts.lead = can edit
export async function channelAnalytics(box, { lead = false, compact = false } = {}) {
  let range = 12, mode = 'actual';
  const data = await api('/channel-stats');
  const draw = () => {
    if (!data.rows.length) {
      if (compact) { box.innerHTML = ''; return; }
      box.innerHTML = `<div class="card ch-card"><div class="card-h"><div><h2>${icon('trending')} Channel analytics</h2><div class="muted">Monthly figures for Website, LinkedIn, Instagram, Facebook…</div></div></div>
        <div class="empty" style="padding:26px">${icon('chart')}<div class="strong">No channel figures yet</div><div class="small muted">${lead ? 'Import the department Analytics sheet in Excel & Sheets, or enter a month’s figures here.' : 'The Department Lead adds these from the Analytics sheet.'}</div>
        ${lead ? `<div class="row" style="justify-content:center;margin-top:12px"><a class="btn sm" href="#/import">${icon('upload')} Import sheet</a><button class="btn sm primary" data-chedit>${icon('plus')} Enter a month</button></div>` : ''}</div></div>`;
      bind(); return;
    }
    const metric = data.metrics.includes('') ? '' : data.metrics[0];
    const rows = data.rows.filter(r => r.metric === metric);
    const allMonths = [...new Set(rows.map(r => r.month))].sort();
    const months = allMonths.slice(-range);
    const chans = data.channels.filter(c => rows.some(r => r.channel === c));
    const val = (c, m) => rows.find(r => r.channel === c && r.month === m)?.value ?? null;
    const series = chans.map((c, i) => ({ c, color: chColor(c, i), values: months.map(m => val(c, m)) }));
    const tiles = series.map(({ c, color, values }) => {
      const idx = values.map((v, i) => v != null ? i : -1).filter(i => i >= 0); const li = idx[idx.length - 1], pi = idx[idx.length - 2];
      const last = values[li], prev = pi != null ? values[pi] : null; const best = Math.max(...values.filter(v => v != null)); const bestM = months[values.indexOf(best)];
      const first = values[idx[0]];
      return `<div class="ch-tile" style="--c:${color}">
        <div class="row between"><div class="ch-name"><i></i>${esc(c)}</div>${delta(pct(last, prev))}</div>
        <div class="ch-val" data-chcount="${last}">${fmt(last)}</div>
        <div class="tiny muted">${fmtMonth(months[li])}${prev != null ? ` · prev ${fmt(prev)}` : ''}</div>
        ${spark(values, color)}
        <div class="row between tiny"><span class="muted">Best ${fmtMonth(bestM)}</span><b>${fmt(best)}</b></div>
        ${idx.length > 1 ? `<div class="row between tiny"><span class="muted">Since ${fmtMonth(months[idx[0]])}</span>${delta(pct(last, first))}</div>` : ''}
      </div>`;
    }).join('');
    const head = `<div class="card-h"><div><h2>${icon('trending')} Channel analytics</h2><div class="muted">Department figures per month · ${fmtMonth(months[0])} – ${fmtMonth(months[months.length - 1])}${metric ? ` · ${esc(metric)}` : ''}</div></div>
      <div class="row">${compact ? `<a class="btn sm" href="#/reports">${icon('chart')} Full report</a>` : `${allMonths.length > 6 ? `<div class="seg">${[6, 12, 24].filter(n => n <= Math.max(12, allMonths.length)).map(n => `<button class="${range === n ? 'on' : ''}" data-range="${n}">${n} mo</button>`).join('')}</div>` : ''}`}
      ${lead ? `<button class="btn sm primary" data-chedit>${icon('edit')} Update month</button>` : ''}</div></div>`;
    if (compact) { box.innerHTML = `<div class="card ch-card" style="margin-top:18px">${head}<div class="ch-tiles">${tiles}</div></div>`; countUp(box); bind(); return; }
    const growth = series.map(({ c, color, values }) => { const v = values.filter(x => x != null); return { label: c, color, value: v.length > 1 && v[0] ? Math.round((v[v.length - 1] - v[0]) / v[0] * 100) : 0, sub: v.length > 1 && v[0] ? `${fmt(v[0])} → ${fmt(v[v.length - 1])} · ${v[v.length - 1] >= v[0] ? '+' : '−'}${Math.abs(Math.round((v[v.length - 1] - v[0]) / v[0] * 100)).toLocaleString('en-IN')}%` : '' }; });
    box.innerHTML = `<div class="card ch-card">${head}
      <div class="ch-tiles">${tiles}</div>
      <div class="grid g-main" style="margin-top:16px">
        <div><div class="row between wrap" style="margin-bottom:6px;gap:8px"><div><b class="small">Monthly trend</b><div class="tiny muted">${mode === 'index' ? 'Each channel’s first month = 100, so growth compares fairly across channels' : 'Actual figures'}</div></div><div class="seg">${[['actual', 'Actual'], ['index', 'Growth index']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-mode="${k}">${l}</button>`).join('')}</div></div>${legend(series.map(s => [s.c, s.color]))}<div id="chLine"></div></div>
        <div><b class="small">Growth over the period</b><div class="tiny muted" style="margin-bottom:8px">First month with figures → latest</div><div id="chGrowth"></div></div>
      </div>
      <details class="ch-table" ${months.length <= 12 ? 'open' : ''}><summary class="small strong">Month by month</summary>
        <div class="table-wrap"><table class="table"><thead><tr><th>Month</th>${chans.map((c, i) => `<th style="text-align:right"><span class="ch-dot" style="background:${chColor(c, i)}"></span>${esc(c)}</th>`).join('')}</tr></thead><tbody>
        ${months.slice().reverse().map(m => `<tr><td class="strong nowrap">${fmtMonth(m)}</td>${chans.map(c => { const v = val(c, m), p = val(c, addMonth(m, -1)); return `<td style="text-align:right" class="nowrap">${v == null ? '<span class="muted">—</span>' : `<b>${fmt(v)}</b> ${delta(pct(v, p))}`}</td>`; }).join('')}</tr>`).join('')}
        </tbody></table></div></details>
    </div>`;
    const base = (vals) => vals.find(v => v != null && v > 0);
    lineChart(qs('#chLine', box), { labels: months.map(fmtMonth), series: series.map(s => ({ name: s.c, color: s.color, values: s.values.map(v => v == null ? null : mode === 'index' ? Math.round(v / (base(s.values) || 1) * 100) : v) })), area: false, height: 250 });
    hbars(qs('#chGrowth', box), { items: growth.sort((a, b) => b.value - a.value).map(g => ({ ...g, value: Math.max(0, g.value) })), unit: '%' });
    countUp(box); bind();
  };
  function bind() {
    qsa('[data-range]', box).forEach(b => b.onclick = () => { range = Number(b.dataset.range); draw(); });
    qsa('[data-mode]', box).forEach(b => b.onclick = () => { mode = b.dataset.mode; draw(); });
    qsa('[data-chedit]', box).forEach(b => b.onclick = () => editMonth());
  }
  function editMonth() {
    const chans = data.channels.length ? data.channels : ['Website', 'LinkedIn', 'Instagram', 'Facebook'];
    const metric = data.metrics.includes('') || !data.metrics.length ? '' : data.metrics[0];
    const months = [...new Set(data.rows.map(r => r.month))].sort(); const last = months[months.length - 1];
    const start = last && last < thisMonth() ? addMonth(last, 1) : thisMonth();
    const valuesFor = (m) => Object.fromEntries(chans.map((c, i) => [`ch_${i}`, data.rows.find(r => r.month === m && r.channel === c && r.metric === metric)?.value ?? '']));
    formModal({
      title: 'Update channel figures', subtitle: 'One figure per channel for the month. Leave a box empty to remove that figure.', submit: 'Save month',
      values: { month: start, ...valuesFor(start) },
      fields: [
        { name: 'month', label: 'Month', type: 'month', required: true, full: true },
        ...chans.map((c, i) => ({ name: `ch_${i}`, label: c, type: 'number', min: 0, step: 'any', placeholder: 'e.g. 1200' })),
        { name: 'new_channel', label: 'Add another channel (optional)', placeholder: 'e.g. YouTube' },
        { name: 'new_value', label: 'Its figure', type: 'number', min: 0, step: 'any' },
      ],
      onMount: (m) => { const mi = qs('[name="month"]', m.el); mi.addEventListener('change', () => { const v = valuesFor(mi.value); for (const [k, x] of Object.entries(v)) qs(`[name="${k}"]`, m.el).value = x; }); },
      onSubmit: async (v) => {
        const values = Object.fromEntries(chans.map((c, i) => [c, v[`ch_${i}`]]));
        if (v.new_channel?.trim()) values[v.new_channel.trim()] = v.new_value;
        const r = await api('/channel-stats', { method: 'PUT', body: { month: v.month, metric, values } });
        toast(r.changed ? `Saved ${fmtMonth(v.month)}` : 'No changes');
        Object.assign(data, await api('/channel-stats')); draw();
      },
    });
  }
  draw();
}
