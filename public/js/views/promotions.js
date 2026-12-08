import { api, esc, icon, avatar, gradeBadge, qs, qsa, formModal, toast, fail, fmtDate, timeAgo, emptyState, confirmDialog, lockedState, exportExcel } from '../ui.js';
import { store } from '../store.js';

export function openGradeForm(e, onSaved) {
  formModal({
    title: `Change grade · ${e.full_name}`, subtitle: `Current grade: ${e.grade || '—'} · recorded in grade history & audit log`, size: 'narrow', submit: 'Update grade',
    fields: [{ name: 'new_grade', label: 'New grade', type: 'select', options: store.gradeOptions().filter(([c]) => c !== e.grade), required: true, full: true }, { name: 'change_date', label: 'Effective date', type: 'date', value: new Date().toISOString().slice(0, 10), full: true }, { name: 'remarks', label: 'Remarks', type: 'textarea', full: true, rows: 3 }],
    onSubmit: async (v) => { await api(`/employees/${e.id}/grade`, { method: 'POST', body: v }); toast('Grade updated'); onSaved && onSaved(); },
  });
}
export function openPromotionForm(e, onSaved) {
  formModal({
    title: e ? `Record promotion · ${e.full_name}` : 'Record promotion', subtitle: 'Updates designation and grade, and keeps the full career history', size: 'wide', submit: 'Record promotion',
    values: { employee_id: e?.id, prev_designation: e?.designation, prev_grade: e?.grade, promotion_date: new Date().toISOString().slice(0, 10) },
    fields: [
      { name: 'employee_id', label: 'Employee', type: 'select', options: store.empOptions(), required: true, disabled: !!e },
      { name: 'promotion_date', label: 'Promotion date', type: 'date', required: true },
      { name: 'prev_designation', label: 'Previous designation', readonly: true, hint: 'Taken from the current profile' },
      { name: 'new_designation', label: 'New designation', required: true },
      { name: 'prev_grade', label: 'Previous grade', readonly: true },
      { name: 'new_grade', label: 'New grade', type: 'select', options: store.gradeOptions(), empty: '— Keep current grade —' },
      ...(store.me.perm_salary ? [{ name: 'salary_revision', label: 'Salary revision', placeholder: 'e.g. Basic revised from X to Y', full: true, hint: 'Confidential – visible only to salary-authorized users.' }] : []),
      { name: 'performance_remarks', label: 'Performance remarks', type: 'textarea', full: true, rows: 2 },
      { name: 'notes', label: 'Promotion notes', type: 'textarea', full: true, rows: 2 },
    ],
    onMount: (m) => { const sel = qs('[name=employee_id]', m.el); sel.onchange = () => { const x = store.emp(sel.value); qs('[name=prev_designation]', m.el).value = x?.designation || ''; qs('[name=prev_grade]', m.el).value = x?.grade || ''; }; },
    onSubmit: async (v) => { if (e) v.employee_id = e.id; await api('/promotions', { method: 'POST', body: v }); toast('Promotion recorded 🎉'); await store.refresh(); onSaved && onSaved(); },
  });
}

export default async function ({ el, store, route }) {
  const lead = store.isLead;
  const [d, audit] = await Promise.all([api('/promotions'), lead ? api('/audit') : []]);
  const emps = store.employees;
  el.innerHTML = `
  <div class="grid g-3" style="margin-bottom:18px">${emps.map(e => { const gi = store.grades.findIndex(g => g.code === e.grade); return `<a class="card" href="#/employees/${e.id}?tab=grade" style="color:inherit">
    <div class="row">${avatar(e.full_name, e.photo, 'lg')}<div style="flex:1"><h3>${esc(e.full_name)}</h3><div class="small muted">${esc(e.designation || '')} · ${esc(e.emp_code)}</div></div>${gradeBadge(e.grade)}</div>
    <div class="row" style="gap:4px;margin-top:14px">${store.grades.map((g, i) => `<div title="${esc(g.code)}" style="flex:1;height:6px;border-radius:99px;background:${i <= gi ? 'var(--primary)' : '#EEF0F5'}"></div>`).join('')}</div>
    <div class="tiny muted" style="margin-top:6px">Grade ${gi + 1} of ${store.grades.length} on the department scale</div></a>`; }).join('')}</div>
  <div class="grid g-main">
    <div class="card"><div class="card-h"><div><h2>Promotion history</h2><div class="muted">${lead ? 'All employees' : 'Your career history'}</div></div>
      <div class="row">${lead ? `<button class="btn primary sm" id="promo">${icon('award')} Record promotion</button>` : ''}<button class="btn sm" id="xls">${icon('download')}</button></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Employee</th><th>Designation change</th><th>Grade</th><th>Date</th><th>Salary revision</th><th>Remarks</th></tr></thead><tbody>
      ${d.promotions.map(p => `<tr><td><div class="row">${avatar(p.full_name, p.photo, 'xs')}<b>${esc(p.full_name)}</b></div></td><td>${esc(p.prev_designation || '—')} → <b>${esc(p.new_designation)}</b></td><td class="nowrap">${gradeBadge(p.prev_grade)} → ${gradeBadge(p.new_grade)}</td><td class="nowrap">${fmtDate(p.promotion_date)}</td><td>${esc(p.salary_revision || '—')}</td><td class="small">${esc(p.performance_remarks || '')}${p.notes ? `<div class="muted">${esc(p.notes)}</div>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${emptyState('No promotions recorded yet', 'award')}</td></tr>`}</tbody></table></div></div>
    <div class="card"><div class="card-h"><div><h2>Grade change history</h2><div class="muted">With dates and remarks</div></div></div>
      ${d.grades.length ? `<div class="timeline">${d.grades.map(g => `<div class="tl-item"><b>${esc(g.full_name)}</b> <span class="row" style="display:inline-flex">${gradeBadge(g.old_grade)} ${icon('chevR')} ${gradeBadge(g.new_grade)}</span><div class="small muted">${fmtDate(g.change_date)} · ${esc(g.by_name || '')}</div>${g.remarks ? `<div class="small">${esc(g.remarks)}</div>` : ''}</div>`).join('')}</div>` : emptyState('No grade changes yet', 'star')}</div>
  </div>
  <div class="grid g-2" style="margin-top:18px">
    <div class="card"><div class="card-h"><div><h2>Grade scale</h2><div class="muted">Configurable department grades</div></div>${lead ? `<button class="btn sm" id="addGrade">${icon('plus')} Add grade</button>` : ''}</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Code</th><th>Label</th><th>Order</th><th>Employees</th>${lead ? '<th></th>' : ''}</tr></thead><tbody>
      ${store.grades.map(g => `<tr><td>${gradeBadge(g.code)}</td><td>${esc(g.label || '')}<div class="tiny muted">${esc(g.description || '')}</div></td><td>${g.sort}</td><td>${emps.filter(e => e.grade === g.code).map(e => esc(e.full_name)).join(', ') || '—'}</td>${lead ? `<td class="nowrap"><button class="btn xs" data-eg="${esc(g.code)}">${icon('edit')}</button> <button class="btn xs danger" data-dg="${esc(g.code)}">${icon('trash')}</button></td>` : ''}</tr>`).join('')}</tbody></table></div></div>
    <div class="card"><div class="card-h"><div><h2>Career audit log</h2><div class="muted">Grade, promotion and profile changes</div></div></div>
      ${!lead ? lockedState('The audit log is available to the Department Lead.') : audit.filter(a => a.scope !== 'salary').slice(0, 25).map(a => `<div class="feed-item small"><div><b>${esc(a.display_name)}</b> · ${esc(a.scope)} ${esc(a.action)}${a.full_name ? ` · <b>${esc(a.full_name)}</b>` : ''}<div class="when">${timeAgo(a.created_at)}</div></div></div>`).join('') || emptyState('No changes yet')}</div>
  </div>`;
  qs('#promo', el) && (qs('#promo', el).onclick = () => openPromotionForm(null, () => route()));
  qs('#xls', el).onclick = () => exportExcel('promotion-history', [{ name: 'Promotions', header: ['Employee', 'Employee ID', 'Previous designation', 'New designation', 'Previous grade', 'New grade', 'Date', 'Salary revision', 'Remarks', 'Notes'], rows: d.promotions.map(p => [p.full_name, p.emp_code, p.prev_designation, p.new_designation, p.prev_grade, p.new_grade, p.promotion_date, p.salary_revision, p.performance_remarks, p.notes]) }, { name: 'Grade changes', header: ['Employee', 'From', 'To', 'Date', 'Remarks'], rows: d.grades.map(g => [g.full_name, g.old_grade, g.new_grade, g.change_date, g.remarks]) }]);
  const gradeForm = (g) => formModal({ title: g ? `Edit grade ${g.code}` : 'Add grade', size: 'narrow', values: g || { sort: store.grades.length + 1 }, fields: [{ name: 'code', label: 'Code', required: true, readonly: !!g, placeholder: 'e.g. E5' }, { name: 'label', label: 'Label' }, { name: 'sort', label: 'Order', type: 'number' }, { name: 'description', label: 'Description', full: true }], onSubmit: async (v) => { await api('/grades', { method: 'POST', body: v }); await store.refresh(); toast('Grade saved'); route(); } });
  qs('#addGrade', el) && (qs('#addGrade', el).onclick = () => gradeForm());
  qsa('[data-eg]', el).forEach(b => b.onclick = () => gradeForm(store.grades.find(g => g.code === b.dataset.eg)));
  qsa('[data-dg]', el).forEach(b => b.onclick = async () => { if (!await confirmDialog(`Remove grade ${b.dataset.dg}?`, { ok: 'Remove' })) return; try { await api('/grades/' + encodeURIComponent(b.dataset.dg), { method: 'DELETE' }); await store.refresh(); route(); } catch (e) { fail(e); } });
}
