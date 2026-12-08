import { api, esc, icon, avatar, gradeBadge, progress, qs, qsa, formModal, toast, fmtMonth, timeAgo, emptyState, exportExcel, printPDF, todayISO } from '../ui.js';
import { barChart, lineChart, legend, SERIES } from '../charts.js';
import { store } from '../store.js';
import { kpiScorecards } from './kpi.js';

const RATINGS = [['quality', 'Quality of work'], ['timeliness', 'Timeliness'], ['collaboration', 'Collaboration'], ['creativity', 'Creativity & initiative']];
const stars = (n) => n ? `<span style="color:#F59E0B;letter-spacing:1px">${'★'.repeat(n)}<span style="color:#E2E4EC">${'★'.repeat(5 - n)}</span></span>` : '<span class="muted">—</span>';

export function openReviewForm(empId, onSaved) {
  const d = new Date(); const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const ro = [['', '—'], ...[1, 2, 3, 4, 5].map(n => [n, `${n} – ${['Needs support', 'Developing', 'Meets expectations', 'Strong', 'Outstanding'][n - 1]}`])];
  formModal({
    title: 'Performance review', subtitle: 'Feedback should support growth – highlight strengths, development areas and clear goals.', size: 'wide', submit: 'Share with employee',
    values: { employee_id: empId, period },
    fields: [
      { name: 'employee_id', label: 'Employee', type: 'select', options: store.empOptions(), required: true, disabled: !!empId },
      { name: 'period', label: 'Period', required: true, hint: 'Monthly: 2026-12 · Quarterly: 2026-Q4' },
      ...RATINGS.map(([k, l]) => ({ name: k, label: l, type: 'select', options: ro.slice(1), empty: '—' })),
      { name: 'strengths', label: 'Strengths', type: 'textarea', full: true, rows: 2 },
      { name: 'improvements', label: 'Development areas', type: 'textarea', full: true, rows: 2 },
      { name: 'feedback', label: 'Overall feedback', type: 'textarea', full: true, rows: 3 },
      { name: 'goals', label: 'Goals for next period', type: 'textarea', full: true, rows: 2 },
    ],
    onSubmit: async (v) => { if (empId) v.employee_id = empId; await api('/reviews', { method: 'POST', body: v }); toast('Feedback shared'); onSaved && onSaved(); },
  });
}
export function reviewCard(r, isSelf) {
  return `<div style="border:1px solid var(--border);border-radius:14px;padding:16px;margin-bottom:12px">
    <div class="row between wrap"><div class="row"><span class="badge b-blue">${esc(r.period_type)} · ${esc(r.period.includes('Q') ? r.period : fmtMonth(r.period))}</span><span class="small muted">by ${esc(r.reviewer || '')} · ${timeAgo(r.created_at)}</span></div>
      ${r.employee_ack ? `<span class="badge b-green dot">Acknowledged</span>` : isSelf ? `<button class="btn xs primary" data-ack="${r.id}">${icon('check')} Acknowledge</button>` : '<span class="badge b-amber dot">Awaiting acknowledgement</span>'}</div>
    <div class="grid g-4" style="margin:12px 0;gap:8px">${RATINGS.map(([k, l]) => `<div><div class="tiny muted">${l}</div>${stars(r[k])}</div>`).join('')}</div>
    ${r.strengths ? `<div class="small"><b style="color:var(--success)">Strengths:</b> ${esc(r.strengths)}</div>` : ''}
    ${r.improvements ? `<div class="small" style="margin-top:4px"><b style="color:var(--warning)">Development areas:</b> ${esc(r.improvements)}</div>` : ''}
    ${r.feedback ? `<div class="small" style="margin-top:4px">${esc(r.feedback)}</div>` : ''}
    ${r.goals ? `<div class="small" style="margin-top:4px"><b style="color:var(--primary)">Goals:</b> ${esc(r.goals)}</div>` : ''}
    ${r.employee_response ? `<div class="small" style="margin-top:8px;padding:8px 10px;background:var(--surface-2);border-radius:8px"><b>Response:</b> ${esc(r.employee_response)}</div>` : ''}</div>`;
}

export default async function ({ el, store, route }) {
  const [rep, reviews] = await Promise.all([api('/reports?months=6'), api('/reviews')]);
  const lead = store.isLead; const members = rep.members;
  const labels = rep.months.map(fmtMonth);
  const colors = members.map((_, i) => SERIES[i === 1 ? 4 : i]);
  const quarterOf = (m) => `${m.slice(0, 4)}-Q${Math.ceil(Number(m.slice(5)) / 3)}`;
  el.innerHTML = `
  <div class="toolbar"><div style="flex:1"><h2>Performance management</h2><div class="muted small">Indicators to support constructive development – not just rankings.</div></div>
    ${lead ? `<button class="btn primary sm" id="newRev">${icon('plus')} Write review</button>` : ''}<button class="btn sm" id="xls">${icon('download')} Excel</button><button class="btn sm" id="pdf">${icon('printer')} PDF</button></div>
  <div class="grid g-3">${members.map(m => { const s = m.stats; const att = m.attendance?.filter(x => x != null); const attAvg = att?.length ? Math.round(att.reduce((a, b) => a + b, 0) / att.length) : null; return `<div class="card">
    <div class="row" style="margin-bottom:14px">${avatar(m.full_name, m.photo, 'lg')}<div style="flex:1"><a href="#/employees/${m.id}?tab=performance"><h3>${esc(m.full_name)}</h3></a><div class="small muted">${esc(m.designation || '')}</div></div>${gradeBadge(m.grade)}</div>
    <div class="grid g-2" style="gap:8px">
      <div class="stat-mini green"><b>${s.completed}</b><span>Completed</span></div><div class="stat-mini amber"><b>${s.pending}</b><span>Pending</span></div>
      <div class="stat-mini blue"><b>${s.onTimeRate}%</b><span>On-time rate</span></div><div class="stat-mini"><b>${s.published}</b><span>Content published</span></div>
      <div class="stat-mini"><b>${s.projects}</b><span>Project contributions</span></div><div class="stat-mini red"><b>${s.revisions}</b><span>Revisions required</span></div></div>
    <div style="margin-top:14px"><div class="row between small"><span class="muted">Productivity</span><b>${s.productivity}%</b></div><div style="margin-top:6px">${progress(s.productivity)}</div></div>
    <div style="margin-top:10px"><div class="row between small"><span class="muted">Attendance (6-mo avg)</span><b>${attAvg == null ? '—' : attAvg + '%'}</b></div><div style="margin-top:6px">${progress(attAvg || 0, 'green')}</div></div></div>`; }).join('')}</div>
  <div id="kpiBox" style="margin-top:22px"></div>
  <div class="grid g-2" style="margin-top:18px">
    <div class="card"><div class="card-h"><div><h2>Monthly productivity</h2><div class="muted">Tasks completed per member</div></div>${legend(members.map((m, i) => [m.full_name, colors[i]]))}</div><div id="mChart"></div></div>
    <div class="card"><div class="card-h"><div><h2>Quarterly comparison</h2><div class="muted">Tasks completed per quarter</div></div></div><div id="qChart"></div></div>
  </div>
  <div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Performance reviews</h2><div class="muted">${lead ? 'Feedback you have shared with the team' : 'Feedback shared with you by the Lead'}</div></div></div>
    ${reviews.length ? reviews.map(r => `<div class="row top" style="gap:12px">${avatar(r.full_name, r.photo, 'sm')}<div style="flex:1"><b>${esc(r.full_name)}</b>${reviewCard(r, r.employee_id === store.me.employee_id)}</div></div>`).join('') : emptyState('No reviews yet', 'star')}</div>`;

  lineChart(qs('#mChart', el), { labels, series: members.map((m, i) => ({ name: m.full_name, color: colors[i], values: m.monthly.map(x => x.completed) })), area: false, height: 220 });
  const qs_ = [...new Set(rep.months.map(quarterOf))];
  barChart(qs('#qChart', el), { labels: qs_, series: members.map((m, i) => ({ name: m.full_name, color: colors[i], values: qs_.map(q => m.monthly.filter(x => quarterOf(x.month) === q).reduce((a, x) => a + x.completed, 0)) })), height: 220 });
  kpiScorecards(qs('#kpiBox', el), { lead });
  qs('#newRev', el) && (qs('#newRev', el).onclick = () => openReviewForm(null, () => route()));
  qsa('[data-ack]', el).forEach(b => b.onclick = () => formModal({ title: 'Acknowledge feedback', size: 'narrow', fields: [{ name: 'response', label: 'Your response (optional)', type: 'textarea', full: true }], submit: 'Acknowledge', onSubmit: async (v) => { await api(`/reviews/${b.dataset.ack}/ack`, { method: 'POST', body: v }); toast('Feedback acknowledged'); route(); } }));
  qs('#xls', el).onclick = () => exportExcel('performance-report', [
    { name: 'Summary', header: ['Employee', 'Designation', 'Grade', 'Assigned', 'Completed', 'Pending', 'Overdue', 'On-time %', 'Productivity %', 'Published', 'Projects', 'Revisions'], rows: members.map(m => { const s = m.stats; return [m.full_name, m.designation, m.grade, s.assigned, s.completed, s.pending, s.overdue, s.onTimeRate, s.productivity, s.published, s.projects, s.revisions]; }) },
    { name: 'Monthly', header: ['Employee', ...rep.months], rows: members.map(m => [m.full_name, ...m.monthly.map(x => x.completed)]) },
    { name: 'Reviews', header: ['Employee', 'Period', 'Quality', 'Timeliness', 'Collaboration', 'Creativity', 'Strengths', 'Development areas', 'Feedback', 'Goals', 'Acknowledged'], rows: reviews.map(r => [r.full_name, r.period, r.quality, r.timeliness, r.collaboration, r.creativity, r.strengths, r.improvements, r.feedback, r.goals, r.employee_ack ? 'Yes' : 'No']) },
  ]);
  qs('#pdf', el).onclick = () => printPDF('Performance report');
}
