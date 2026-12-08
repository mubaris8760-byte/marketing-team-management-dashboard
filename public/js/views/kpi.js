// KPI scorecards: monthly targets + weights per member (imported from the "Monthly Targets" sheet or added here).
// The Lead enters each month's score as % achieved; the weighted total is calculated. Members see only their own.
import { api, esc, icon, avatar, qs, qsa, toast, fail, formModal, confirmDialog, fmtMonth, todayISO } from '../ui.js';

const tone = (v) => v == null ? '' : v >= 90 ? 'green' : v >= 70 ? 'blue' : v >= 50 ? 'amber' : 'red';
const COLOR = { green: '#12A150', blue: '#4353FF', amber: '#F59E0B', red: '#E5484D', '': '#C7CBF8' };

function ring(v) {
  const r = 34, C = 2 * Math.PI * r, len = v == null ? 0 : C * Math.min(100, v) / 100;
  return `<div class="kpi-ring"><svg viewBox="0 0 84 84"><circle r="${r}" cx="42" cy="42" fill="none" stroke="#EEF0F5" stroke-width="8"/>
    <circle r="${r}" cx="42" cy="42" fill="none" stroke="${COLOR[tone(v)]}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${len} ${C}" transform="rotate(-90 42 42)"><animate attributeName="stroke-dasharray" from="0 ${C}" to="${len} ${C}" dur="1s" fill="freeze"/></circle></svg>
    <div><b>${v == null ? '—' : v + '%'}</b><span>weighted</span></div></div>`;
}

function card(c, lead) {
  const spark = c.history.slice(-6);
  return `<div class="card kpi-card" data-emp="${c.employee_id}">
    <div class="row between" style="margin-bottom:12px"><div class="row">${avatar(c.full_name, c.photo)}<div><a href="#/employees/${c.employee_id}?tab=performance"><b>${esc(c.full_name)}</b></a><div class="tiny muted">${esc(c.designation || '')} · ${c.items.length} KPIs · weights ${c.weightTotal}%${c.weightTotal && c.weightTotal !== 100 ? ' <span style="color:var(--warning)">(should total 100%)</span>' : ''}</div></div></div>
      ${ring(c.total)}</div>
    ${c.items.length ? `<div class="table-wrap"><table class="table kpi-table"><thead><tr><th>KPI</th><th>Monthly target</th><th style="width:70px">Weight</th><th style="width:${lead ? 104 : 120}px">Score %</th>${lead ? '<th style="width:58px"></th>' : ''}</tr></thead><tbody>
      ${c.items.map(k => `<tr><td class="strong small">${esc(k.name)}</td><td class="small muted">${esc(k.target || '—')}</td><td class="small">${k.weight ?? 0}%</td>
        <td>${lead ? `<div class="row" style="gap:4px"><input class="input sm kpi-in" type="number" min="0" max="100" step="1" data-k="${k.id}" value="${k.score ?? ''}" placeholder="—"><span class="tiny muted">%</span></div>`
          : k.score == null ? '<span class="muted small">Not scored</span>' : `<div class="row" style="gap:8px"><div class="progress" style="flex:1"><span style="width:${k.score}%;background:${COLOR[tone(k.score)]}"></span></div><b class="small">${k.score}%</b></div>`}</td>
        ${lead ? `<td><div class="row" style="gap:2px"><button class="btn xs ghost" data-edit="${k.id}" title="Edit">${icon('edit')}</button><button class="btn xs ghost" data-del="${k.id}" title="Remove">${icon('trash')}</button></div></td>` : ''}</tr>`).join('')}</tbody></table></div>`
      : `<div class="empty" style="padding:18px">${icon('target')}<div class="small">No KPI targets yet.${lead ? ` <a href="#/import?type=kpi">Import your Monthly Targets sheet</a> or add them here.` : ' Your Lead will set them.'}</div></div>`}
    <div class="row between wrap" style="margin-top:12px;gap:8px">
      <div class="row tiny muted" style="gap:10px">${spark.length ? `History: ${spark.map(h => `<span class="badge ${'b-' + tone(h.total)}">${fmtMonth(h.month).slice(0, 3)} ${h.total}%</span>`).join('')}` : `${c.scored}/${c.items.length} scored for ${fmtMonth(c.month)}`}</div>
      ${lead ? `<div class="row" style="gap:6px"><button class="btn sm" data-add="${c.employee_id}">${icon('plus')} KPI</button>${c.items.length ? `<button class="btn sm primary" data-save="${c.employee_id}">${icon('check')} Save scores</button>` : ''}</div>` : ''}</div></div>`;
}

// mount into `box`; options.employeeId limits it to one person (profile tab)
export async function kpiScorecards(box, { lead, employeeId = null, month = todayISO().slice(0, 7) } = {}) {
  const draw = async () => {
    let cards; try { cards = await api(`/kpis?month=${month}${employeeId ? `&employee_id=${employeeId}` : ''}`); } catch (e) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="card-h" style="margin-bottom:12px"><div><h2>KPI scorecards</h2><div class="muted">Monthly targets and weights · ${lead ? 'enter each KPI’s % achieved – the weighted score is calculated for you' : 'your targets and scores for the month'}</div></div>
      <div class="row" style="gap:8px"><input class="input sm" type="month" id="kpiMonth" value="${month}" style="width:auto">${lead && !employeeId ? `<a class="btn sm" href="#/import?type=kpi">${icon('sheet')} Import targets</a>` : ''}</div></div>
      <div class="grid ${employeeId ? '' : 'g-3'} kpi-grid">${cards.map(c => card(c, lead)).join('') || '<div class="muted small">Nothing to show.</div>'}</div>`;
    qs('#kpiMonth', box).onchange = (e) => { if (e.target.value) { month = e.target.value; draw(); } };
    qsa('.kpi-in', box).forEach(i => i.oninput = () => { const v = i.value === '' ? null : Number(i.value); i.className = `input sm kpi-in ${v == null ? '' : 'k-' + tone(v)}`; });
    qsa('.kpi-in', box).forEach(i => i.oninput());
    qsa('[data-save]', box).forEach(b => b.onclick = async () => {
      const cardEl = b.closest('.kpi-card'); const scores = qsa('.kpi-in', cardEl).map(i => ({ kpi_id: Number(i.dataset.k), score: i.value }));
      if (scores.some(s => s.score !== '' && (Number(s.score) < 0 || Number(s.score) > 100))) return fail(new Error('Scores are % achieved, between 0 and 100.'));
      try { const r = await api('/kpis-scores', { method: 'PUT', body: { employee_id: Number(b.dataset.save), month, scores } }); toast(`Scorecard saved – weighted score ${r.total ?? '—'}%`); draw(); } catch (e) { fail(e); }
    });
    const form = (empId, k) => formModal({
      title: k ? 'Edit KPI' : 'Add KPI', size: 'narrow', submit: k ? 'Save' : 'Add KPI', values: k || {},
      fields: [{ name: 'name', label: 'KPI', required: true, full: true, placeholder: 'e.g. Short-form Reels' }, { name: 'target', label: 'Monthly target', full: true, placeholder: 'e.g. 6–8 videos' }, { name: 'weight', label: 'Weight (%)', type: 'number', placeholder: 'e.g. 20' }],
      onSubmit: async (v) => { if (k) await api(`/kpis/${k.id}`, { method: 'PUT', body: v }); else await api('/kpis', { method: 'POST', body: { ...v, employee_id: empId } }); toast(k ? 'KPI updated' : 'KPI added'); draw(); },
    });
    qsa('[data-add]', box).forEach(b => b.onclick = () => form(Number(b.dataset.add)));
    qsa('[data-edit]', box).forEach(b => b.onclick = () => { const c = cards.find(c => c.items.some(i => i.id === Number(b.dataset.edit))); form(c.employee_id, c.items.find(i => i.id === Number(b.dataset.edit))); });
    qsa('[data-del]', box).forEach(b => b.onclick = async () => { if (!await confirmDialog('Remove this KPI and its monthly scores?', { ok: 'Remove' })) return; await api(`/kpis/${b.dataset.del}`, { method: 'DELETE' }).catch(fail); draw(); });
  };
  await draw();
}
