import { api, esc, icon, avatar, gradeBadge, qs, qsa, formModal, toast, fmtMoney, fmtMonth, fmtDate, todayISO, badge, lockedState, exportExcel, printPDF, timeAgo } from '../ui.js';
import { monthNav, shiftMonth } from './attendance.js';
import { store } from '../store.js';

const PAY_COLOR = { Pending: 'amber', Processing: 'blue', Paid: 'green', 'On Hold': 'red' };
export const payBadge = (s) => badge(s || 'Pending', PAY_COLOR[s] || 'grey', true);

export function openSalaryForm(emp, month, rec, onSaved) {
  const base = rec || {};
  formModal({
    title: `Salary · ${emp.full_name}`, subtitle: `${fmtMonth(month)} · Confidential – changes are audited`, submit: 'Save record',
    values: { ...base, month },
    fields: [
      { name: 'month', label: 'Month', type: 'month', required: true },
      { name: 'payment_status', label: 'Payment status', type: 'select', options: store.enums.payment.map(s => [s, s]), empty: false },
      { name: 'basic', label: 'Basic salary', type: 'number', min: 0, step: '0.01', required: true },
      { name: 'allowances', label: 'Allowances', type: 'number', min: 0, step: '0.01' },
      { name: 'incentives', label: 'Incentives', type: 'number', min: 0, step: '0.01' },
      { name: 'deductions', label: 'Deductions', type: 'number', min: 0, step: '0.01' },
      { name: 'payment_date', label: 'Payment date', type: 'date' },
      { name: 'revision_reason', label: 'Revision reason (if basic changed)' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, rows: 2 },
    ],
    extra: `<div class="full card" style="background:var(--surface-2);box-shadow:none;padding:14px"><div class="row between"><span class="muted">Monthly net salary</span><b style="font-size:22px" id="netPrev">—</b></div></div>`,
    onMount: (m) => { const f = qs('form', m.el); const calc = () => { const g = (n) => Number(f.elements[n].value) || 0; qs('#netPrev', m.el).textContent = fmtMoney(g('basic') + g('allowances') + g('incentives') - g('deductions')); }; f.addEventListener('input', calc); calc(); },
    onSubmit: async (v) => { await api('/payroll', { method: 'PUT', body: { ...v, employee_id: emp.id } }); toast('Salary record saved'); onSaved && onSaved(); },
  });
}
export function openRevisionForm(emp, onSaved) {
  formModal({
    title: `Salary revision · ${emp.full_name}`, size: 'narrow', submit: 'Record revision',
    fields: [{ name: 'revision_date', label: 'Revision date', type: 'date', required: true, value: todayISO() }, { name: 'old_basic', label: 'Previous basic', type: 'number', min: 0 }, { name: 'new_basic', label: 'New basic', type: 'number', min: 0, required: true }, { name: 'reason', label: 'Reason', full: true }],
    onSubmit: async (v) => { await api('/payroll/revision', { method: 'POST', body: { ...v, employee_id: emp.id } }); toast('Revision recorded'); onSaved && onSaved(); },
  });
}

export default async function ({ el, store, query }) {
  let month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : todayISO().slice(0, 7);
  if (!store.me.perm_salary && !store.me.employee_id) { el.innerHTML = `<div class="card">${lockedState('Salary and payroll records are visible only to salary-authorized users. Ask an administrator to grant salary access (see README → manage.js).')}</div>`; return; }

  async function draw() {
    const d = await api('/payroll?month=' + month);
    const rows = d.rows; const recs = rows.map(r => r.record).filter(Boolean);
    const sum = (k) => recs.reduce((a, r) => a + (r[k] || 0), 0);
    const audit = d.canEdit ? await api('/audit?scope=salary') : [];
    el.innerHTML = `
    <div class="alert info" style="margin-bottom:16px">${icon('shield')}<div><b>Confidential.</b> ${d.canEdit ? 'You are salary-authorized. Every change is written to the salary audit history.' : 'You can view only your own salary records. Salary data never appears on the public dashboard.'}</div></div>
    <div class="toolbar"><div style="flex:1"><h2>Payroll · ${fmtMonth(month)}</h2></div>${monthNav(month)}
      <button class="btn sm" id="xls">${icon('download')} Excel</button><button class="btn sm" id="pdf">${icon('printer')} PDF</button>${d.canEdit ? `<a class="btn sm" href="#/import?type=salary">${icon('sheet')} Import Excel</a>` : ''}</div>
    ${d.canEdit ? `<div class="grid g-4" style="margin-bottom:18px">
      ${[['Total basic', sum('basic'), 'wallet'], ['Allowances + incentives', sum('allowances') + sum('incentives'), 'plus'], ['Deductions', sum('deductions'), 'alert'], ['Total net payroll', sum('net'), 'chart']].map(([l, v, ic], i) => `<div class="card kpi ${i === 3 ? 'primary' : ''}"><div class="kpi-icon">${icon(ic)}</div><div class="kpi-label">${l}</div><div class="kpi-value">${fmtMoney(v)}</div><div class="kpi-foot">${recs.length}/${rows.length} records entered</div></div>`).join('')}</div>` : ''}
    <div class="card"><div class="card-h"><div><h2>Salary records</h2><div class="muted">Basic + allowances + incentives − deductions = net</div></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Employee</th><th>Basic</th><th>Allowances</th><th>Incentives</th><th>Deductions</th><th>Net salary</th><th>Payment</th><th>Paid on</th>${d.canEdit ? '<th></th>' : ''}</tr></thead>
      <tbody>${rows.map(r => { const s = r.record; return `<tr><td><div class="row">${avatar(r.full_name, r.photo, 'sm')}<div><b>${esc(r.full_name)}</b><div class="tiny muted">${esc(r.emp_code)} · ${esc(r.designation || '')}</div></div></div></td>
        ${s ? `<td>${fmtMoney(s.basic)}</td><td>${fmtMoney(s.allowances)}</td><td>${fmtMoney(s.incentives)}</td><td style="color:var(--danger)">${s.deductions ? '−' + fmtMoney(s.deductions) : '0'}</td><td><b>${fmtMoney(s.net)}</b></td><td>${payBadge(s.payment_status)}</td><td>${fmtDate(s.payment_date)}</td>`
          : `<td colspan="7" class="muted">No record for this month${r.latest ? ` · last: ${fmtMonth(r.latest.month)} (net ${fmtMoney(r.latest.net)})` : ' · not yet entered'}</td>`}
        ${d.canEdit ? `<td class="nowrap"><button class="btn xs primary" data-edit="${r.id}">${s ? icon('edit') + ' Edit' : icon('plus') + ' Add'}</button> <button class="btn xs" data-rev="${r.id}">Revision</button></td>` : ''}</tr>`; }).join('')}</tbody></table></div></div>
    ${d.canEdit ? `<div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Salary audit history</h2><div class="muted">Who changed what, and when</div></div></div>
      ${audit.length ? audit.slice(0, 30).map(a => `<div class="feed-item small"><div style="flex:1"><b>${esc(a.display_name)}</b> ${esc(a.action)} salary record for <b>${esc(a.full_name || '')}</b>${a.after_json ? ` <span class="muted">→ ${esc(summ(a.after_json))}</span>` : ''}<div class="when">${timeAgo(a.created_at)}</div></div></div>`).join('') : '<div class="muted small">No salary changes yet.</div>'}</div>` : ''}`;

    qsa('[data-mnav]', el).forEach(b => b.onclick = () => { month = shiftMonth(month, Number(b.dataset.mnav)); draw(); });
    qsa('[data-edit]', el).forEach(b => b.onclick = () => { const r = rows.find(x => x.id === Number(b.dataset.edit)); openSalaryForm(r, month, r.record || (r.latest ? { ...r.latest, payment_status: 'Pending', payment_date: '' } : null), draw); });
    qsa('[data-rev]', el).forEach(b => b.onclick = () => openRevisionForm(rows.find(x => x.id === Number(b.dataset.rev)), draw));
    qs('#xls', el).onclick = () => exportExcel(`payroll-${month}`, [{ name: 'Payroll', header: ['Employee ID', 'Employee', 'Month', 'Basic', 'Allowances', 'Incentives', 'Deductions', 'Net', 'Payment status', 'Payment date'], rows: rows.map(r => { const s = r.record || {}; return [r.emp_code, r.full_name, month, s.basic ?? '', s.allowances ?? '', s.incentives ?? '', s.deductions ?? '', s.net ?? '', s.payment_status ?? '', s.payment_date ?? '']; }) }]);
    qs('#pdf', el).onclick = () => printPDF(`Payroll – ${fmtMonth(month)} (Confidential)`);
  }
  const summ = (j) => { try { const o = JSON.parse(j); return Object.entries(o).filter(([k]) => ['month', 'net', 'payment_status', 'new_basic', 'revision_date'].includes(k)).map(([k, v]) => `${k.replace('_', ' ')}: ${v}`).join(', '); } catch { return ''; } };
  await draw();
}
