import { api, esc, icon, avatar, gradeBadge, badge, progress, qs, qsa, formModal, toast, fail, fmtDate, fmtMonth, fmtMoney, timeAgo, statusBadge, priorityBadge, dueLabel, lockedState, emptyState, pickFile, readFile, PROJECT_COLOR, exportExcel, printPDF, todayISO } from '../ui.js';
import { lineChart, barChart, legend } from '../charts.js';
import { employeeFields } from './employees.js';
import { attendanceCalendar, summaryStats, monthNav, shiftMonth } from './attendance.js';
import { openSalaryForm, openRevisionForm, payBadge } from './payroll.js';
import { openPromotionForm, openGradeForm } from './promotions.js';
import { openReviewForm, reviewCard } from './performance.js';
import { kpiScorecards } from './kpi.js';
import { openTask } from './shared.js';

const TABS = [['personal', 'Personal Details', 'user'], ['attendance', 'Attendance', 'clock'], ['salary', 'Salary & Payroll', 'wallet'], ['performance', 'Performance', 'trending'], ['promotion', 'Promotion History', 'award'], ['grade', 'Employee Grade', 'star'], ['tasks', 'Assigned Tasks', 'checkSquare'], ['projects', 'Project History', 'folder'], ['reports', 'Monthly Reports', 'chart'], ['notes', 'Notes & Feedback', 'message']];

export default async function ({ el, param, query, store, route }) {
  let tab = TABS.find(t => t[0] === query.tab) ? query.tab : 'personal';
  let month = todayISO().slice(0, 7);
  let p;
  const load = async () => { p = await api(`/employees/${param}/profile?month=${month}`); };
  try { await load(); } catch (e) {
    el.innerHTML = `<div class="card"><div class="empty">${icon('search')}<h2 style="margin:6px 0">No employee found. Please check the name or Employee ID.</h2><a class="btn" href="#/employees" style="margin-top:12px">${icon('arrowL')} Back to directory</a></div></div>`; return;
  }

  const draw = () => {
    const e = p.employee; const a = p.access; const s = p.stats;
    el.innerHTML = `
    <div class="row between no-print" style="margin-bottom:14px"><a class="btn sm" href="#/employees">${icon('arrowL')} Clear search · Back to directory</a>
      <div class="row"><button class="btn sm" id="pdf">${icon('printer')} Print / PDF</button></div></div>
    <div class="card profile-head">
      <div class="photo-wrap">${avatar(e.full_name, e.photo, 'xl')}${a.lead || a.self ? `<button class="icon-btn" id="photoBtn" title="Upload profile photo" aria-label="Upload profile photo">${icon('camera')}</button>` : ''}</div>
      <div class="info"><div class="row wrap"><h1>${esc(e.full_name)}</h1>${gradeBadge(e.grade)}${badge(e.employment_status || 'Active', e.employment_status === 'Active' ? 'green' : 'grey', true)}</div>
        <div class="muted" style="margin-top:4px">${esc(e.designation || '—')} · ${esc(e.department || 'Marketing')} · <b style="color:var(--text)">${esc(e.emp_code)}</b></div>
        <div class="row wrap" style="margin-top:12px;gap:18px">
          <div><b style="font-size:18px">${s.assigned}</b> <span class="muted small">tasks</span></div><div><b style="font-size:18px;color:var(--success)">${s.completed}</b> <span class="muted small">completed</span></div>
          <div><b style="font-size:18px">${s.productivity}%</b> <span class="muted small">productivity</span></div><div><b style="font-size:18px">${s.onTimeRate}%</b> <span class="muted small">on-time</span></div>
          ${p.attendance ? `<div><b style="font-size:18px">${p.attendance.percentage ?? '—'}${p.attendance.percentage != null ? '%' : ''}</b> <span class="muted small">attendance (${fmtMonth(month)})</span></div>` : ''}</div></div>
      <div class="row wrap no-print" style="align-self:flex-end;gap:8px">
        ${a.lead || a.self ? `<button class="btn sm" id="editBtn">${icon('edit')} Edit ${a.lead ? 'profile' : 'contact details'}</button>` : ''}
        ${a.lead ? `<button class="btn sm" id="gradeBtn">${icon('star')} Change grade</button><button class="btn primary sm" id="promoBtn">${icon('award')} Record promotion</button>` : ''}</div>
    </div>
    ${!a.private ? `<div class="alert info" style="margin-top:14px">${icon('lock')}<div>You are viewing the public part of this profile. Personal, attendance, salary and career records are visible only to ${esc(e.full_name)} and the Department Lead.</div></div>` : ''}
    <div class="tabs no-print" style="margin-top:18px" role="tablist">${TABS.map(([k, l, ic]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}" role="tab">${icon(ic)}${l}</button>`).join('')}</div>
    <div id="tabBody"></div>`;
    qsa('[data-tab]', el).forEach(b => b.onclick = () => { tab = b.dataset.tab; history.replaceState(null, '', `#/employees/${param}?tab=${tab}`); draw(); });
    bindHeader();
    renderTab(qs('#tabBody', el));
  };

  const refresh = async () => { await load(); await store.refresh(); draw(); };
  function bindHeader() {
    const e = p.employee; const a = p.access;
    qs('#pdf', el).onclick = () => printPDF(`Employee profile – ${e.full_name} (${e.emp_code})`);
    qs('#photoBtn', el) && (qs('#photoBtn', el).onclick = async () => { const f = await pickFile('image/*'); if (!f) return; try { await api(`/employees/${e.id}/photo`, { method: 'POST', body: { filename: f.name, data: await readFile(f) } }); toast('Profile photo updated'); refresh(); } catch (x) { fail(x); } });
    qs('#editBtn', el) && (qs('#editBtn', el).onclick = () => {
      const fields = a.lead ? employeeFields(store, false) : employeeFields(store, false).filter(f => !f.name || ['dob', 'phone', 'email', 'address', 'emergency_contact'].includes(f.name)).filter(f => f.name || f.section === 'Personal information');
      formModal({ title: a.lead ? 'Edit employee profile' : 'Update my contact details', size: 'wide', fields, values: e, onSubmit: async (v) => { await api(`/employees/${e.id}`, { method: 'PUT', body: v }); toast('Profile updated'); refresh(); } });
    });
    qs('#gradeBtn', el) && (qs('#gradeBtn', el).onclick = () => openGradeForm(e, refresh));
    qs('#promoBtn', el) && (qs('#promoBtn', el).onclick = () => openPromotionForm(e, refresh));
  }

  function renderTab(body) {
    const e = p.employee; const a = p.access; const s = p.stats;
    const dd = (v) => v == null || v === '' ? '<dd class="blank">Not entered</dd>' : `<dd>${esc(v)}</dd>`;
    switch (tab) {
      case 'personal':
        body.innerHTML = !a.private ? `<div class="card"><dl class="dl"><div><dt>Employee ID</dt>${dd(e.emp_code)}</div><div><dt>Designation</dt>${dd(e.designation)}</div><div><dt>Department</dt>${dd(e.department)}</div><div><dt>Grade</dt><dd>${gradeBadge(e.grade)}</dd></div></dl><div style="margin-top:18px">${lockedState('Personal details are private.')}</div></div>`
          : `<div class="grid g-2"><div class="card"><h2 style="margin-bottom:16px">Personal information</h2><dl class="dl">
            <div><dt>Full name</dt>${dd(e.full_name)}</div><div><dt>Employee ID</dt>${dd(e.emp_code)}</div><div><dt>Date of birth</dt>${dd(e.dob && fmtDate(e.dob))}</div>
            <div><dt>Phone number</dt>${dd(e.phone)}</div><div><dt>Email address</dt>${dd(e.email)}</div><div><dt>Emergency contact</dt>${dd(e.emergency_contact)}</div>
            <div style="grid-column:1/-1"><dt>Address</dt>${dd(e.address)}</div></dl></div>
            <div class="card"><h2 style="margin-bottom:16px">Employment information</h2><dl class="dl">
            <div><dt>Department</dt>${dd(e.department)}</div><div><dt>Designation / Position</dt>${dd(e.designation)}</div><div><dt>Current grade</dt><dd>${gradeBadge(e.grade)}</dd></div>
            <div><dt>Reporting manager</dt>${dd(e.reporting_manager)}</div><div><dt>Employment type</dt>${dd(e.employment_type)}</div><div><dt>Employment status</dt>${dd(e.employment_status)}</div>
            <div><dt>Work schedule</dt>${dd(e.work_schedule)}</div><div><dt>Joining date</dt>${dd(e.joining_date && fmtDate(e.joining_date))}</div><div><dt>Annual leave allotment</dt>${dd(e.leave_allotment)}</div></dl></div></div>`;
        break;
      case 'attendance':
        if (!a.private) { body.innerHTML = `<div class="card">${lockedState('Attendance is visible only to the employee and the Lead.')}</div>`; break; }
        body.innerHTML = `<div class="grid g-main"><div class="card"><div class="card-h"><div><h2>Attendance calendar</h2><div class="muted">${a.lead ? 'Click a day to mark attendance' : 'Read-only'}</div></div>${monthNav(month)}</div><div id="attCal"></div></div>
          <div class="card"><h2 style="margin-bottom:14px">Summary · ${fmtMonth(month)}</h2>${summaryStats(p.attendance)}</div></div>`;
        attendanceCalendar(qs('#attCal', body), { empId: e.id, summary: p.attendance, month, editable: a.lead, onChange: refresh });
        qsa('[data-mnav]', body).forEach(b => b.onclick = async () => { month = shiftMonth(month, Number(b.dataset.mnav)); await load(); draw(); });
        break;
      case 'salary':
        if (!a.salary) { body.innerHTML = `<div class="card">${lockedState('Salary information is confidential and accessible only to salary-authorized users and the employee.')}</div>`; break; }
        const latest = p.salary[0];
        body.innerHTML = `<div class="alert info" style="margin-bottom:16px">${icon('shield')}<div>Confidential salary information${a.editSalary ? ' · all changes are audited' : ' · read-only'}.</div></div>
          <div class="grid g-4" style="margin-bottom:18px">${latest ? [['Basic salary', latest.basic], ['Allowances', latest.allowances], ['Incentives', latest.incentives], ['Monthly net salary', latest.net]].map(([l, v], i) => `<div class="card kpi ${i === 3 ? 'primary' : ''}"><div class="kpi-icon">${icon('wallet')}</div><div class="kpi-label">${l}</div><div class="kpi-value">${fmtMoney(v)}</div><div class="kpi-foot">${fmtMonth(latest.month)}${i === 3 ? ' · ' + esc(latest.payment_status) : ''}</div></div>`).join('') : `<div class="card span-2" style="grid-column:1/-1">${emptyState('No salary records entered yet.', 'wallet')}</div>`}</div>
          <div class="grid g-main"><div class="card"><div class="card-h"><h2>Salary history</h2>${a.editSalary ? `<button class="btn primary sm" id="addSal">${icon('plus')} Add / edit month</button>` : ''}</div>
            <div class="table-wrap"><table class="table"><thead><tr><th>Month</th><th>Basic</th><th>Allow.</th><th>Incent.</th><th>Deduct.</th><th>Net</th><th>Payment</th><th>Paid on</th></tr></thead><tbody>
            ${p.salary.map(r => `<tr ${a.editSalary ? `class="click" data-sal="${r.month}"` : ''}><td><b>${fmtMonth(r.month)}</b></td><td>${fmtMoney(r.basic)}</td><td>${fmtMoney(r.allowances)}</td><td>${fmtMoney(r.incentives)}</td><td>${fmtMoney(r.deductions)}</td><td><b>${fmtMoney(r.net)}</b></td><td>${payBadge(r.payment_status)}</td><td>${fmtDate(r.payment_date)}</td></tr>`).join('') || `<tr><td colspan="8">${emptyState('No records')}</td></tr>`}</tbody></table></div></div>
            <div class="card"><div class="card-h"><h2>Salary revision history</h2>${a.editSalary ? `<button class="btn sm" id="addRev">${icon('plus')}</button>` : ''}</div>
            ${p.salaryRevisions.length ? `<div class="timeline">${p.salaryRevisions.map(r => `<div class="tl-item green"><b>${fmtMoney(r.old_basic)} → ${fmtMoney(r.new_basic)}</b><div class="small muted">${fmtDate(r.revision_date)}${r.reason ? ' · ' + esc(r.reason) : ''}</div></div>`).join('')}</div>` : '<div class="muted small">No revisions recorded.</div>'}</div></div>`;
        qs('#addSal', body) && (qs('#addSal', body).onclick = () => openSalaryForm(e, todayISO().slice(0, 7), latest && latest.month === todayISO().slice(0, 7) ? latest : (latest ? { ...latest, payment_status: 'Pending', payment_date: '' } : null), refresh));
        qsa('[data-sal]', body).forEach(r => r.onclick = () => openSalaryForm(e, r.dataset.sal, p.salary.find(x => x.month === r.dataset.sal), refresh));
        qs('#addRev', body) && (qs('#addRev', body).onclick = () => openRevisionForm(e, refresh));
        break;
      case 'performance':
        body.innerHTML = `<div class="grid g-4" style="margin-bottom:18px">
          ${[['Tasks completed', s.completed, 'green'], ['Tasks pending', s.pending, 'amber'], ['On-time completion', s.onTimeRate + '%', 'blue'], ['Content published', s.published, ''], ['Project contributions', s.projects, ''], ['Revisions required', s.revisions, 'red'], ['Productivity', s.productivity + '%', 'blue'], ['Attendance', p.attendance?.percentage != null ? p.attendance.percentage + '%' : '—', 'green']].map(([l, v, c]) => `<div class="stat-mini ${c}"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
          ${a.private ? '<div id="kpiBox" style="margin-bottom:18px"></div>' : ''}
          <div class="card" style="margin-bottom:18px"><div class="card-h"><div><h2>Monthly productivity</h2><div class="muted">Completed vs due, published content</div></div>${legend([['Completed', '#4353FF'], ['Due', '#C7CBF8'], ['Published', '#12A150']])}</div><div id="perfChart"></div></div>
          <div class="card"><div class="card-h"><div><h2>Performance reviews & feedback</h2><div class="muted">Constructive development – strengths, growth areas and goals</div></div>${a.lead ? `<button class="btn primary sm" id="addRev">${icon('plus')} Write review</button>` : ''}</div>
          ${!a.private ? lockedState('Feedback is shared privately between the employee and the Lead.') : p.reviews.length ? p.reviews.map(r => reviewCard(r, a.self)).join('') : emptyState('No reviews yet', 'star')}</div>`;
        qs('#kpiBox', body) && kpiScorecards(qs('#kpiBox', body), { lead: a.lead, employeeId: e.id });
        lineChart(qs('#perfChart', body), { labels: p.monthly.map(m => fmtMonth(m.month)), series: [{ name: 'Completed', color: '#4353FF', values: p.monthly.map(m => m.completed) }, { name: 'Due', color: '#C7CBF8', values: p.monthly.map(m => m.due), dash: true }, { name: 'Published', color: '#12A150', values: p.monthly.map(m => m.published) }], height: 220 });
        qs('#addRev', body) && (qs('#addRev', body).onclick = () => openReviewForm(e.id, refresh));
        qsa('[data-ack]', body).forEach(b => b.onclick = () => formModal({ title: 'Acknowledge feedback', size: 'narrow', fields: [{ name: 'response', label: 'Your response (optional)', type: 'textarea', full: true }], submit: 'Acknowledge', onSubmit: async (v) => { await api(`/reviews/${b.dataset.ack}/ack`, { method: 'POST', body: v }); toast('Thanks – feedback acknowledged'); refresh(); } }));
        break;
      case 'promotion':
        body.innerHTML = !a.private ? `<div class="card">${lockedState('Career history is private.')}</div>` : `<div class="card"><div class="card-h"><div><h2>Promotion & career history</h2><div class="muted">Complete record of promotions and designation changes</div></div>${a.lead ? `<button class="btn primary sm" id="promo2">${icon('award')} Record promotion</button>` : ''}</div>
          ${p.promotions.length ? `<div class="timeline">${p.promotions.map(r => `<div class="tl-item violet"><div class="row wrap"><b>${esc(r.prev_designation || '—')} → ${esc(r.new_designation)}</b> ${gradeBadge(r.prev_grade)} ${icon('chevR')} ${gradeBadge(r.new_grade)}</div>
            <div class="small muted">${fmtDate(r.promotion_date)} · recorded by ${esc(r.by_name || '—')}</div>
            ${r.salary_revision && a.salary ? `<div class="small" style="margin-top:4px">${icon('wallet')} Salary revision: <b>${esc(r.salary_revision)}</b></div>` : ''}
            ${r.performance_remarks ? `<div class="small" style="margin-top:4px"><b>Performance remarks:</b> ${esc(r.performance_remarks)}</div>` : ''}${r.notes ? `<div class="small muted">${esc(r.notes)}</div>` : ''}</div>`).join('')}
            <div class="tl-item"><b>Current: ${esc(e.designation || '—')}</b> ${gradeBadge(e.grade)}</div></div>` : `<div class="timeline"><div class="tl-item"><b>Current: ${esc(e.designation || '—')}</b> ${gradeBadge(e.grade)}<div class="small muted">No promotions recorded yet.</div></div></div>`}</div>`;
        qs('#promo2', body) && (qs('#promo2', body).onclick = () => openPromotionForm(e, refresh));
        break;
      case 'grade':
        const gr = store.grades; const gi = gr.findIndex(g => g.code === e.grade);
        body.innerHTML = `<div class="grid g-main"><div class="card"><div class="card-h"><div><h2>Current grade</h2><div class="muted">Position on the department grade scale</div></div>${a.lead ? `<button class="btn primary sm" id="grade2">${icon('star')} Change grade</button>` : ''}</div>
          <div class="row" style="gap:16px;margin-bottom:20px"><span class="grade" style="font-size:26px;height:56px;min-width:76px;border-radius:14px">${esc(e.grade || '—')}</span><div><b style="font-size:16px">${esc(gr[gi]?.label || 'Grade not set')}</b><div class="muted small">${esc(gr[gi]?.description || '')}</div></div></div>
          <div class="row wrap" style="gap:6px">${gr.map((g, i) => `<div style="flex:1;min-width:56px;text-align:center"><div style="height:8px;border-radius:99px;background:${i <= gi ? 'var(--primary)' : '#EEF0F5'}"></div><div class="tiny ${g.code === e.grade ? 'strong' : 'muted'}" style="margin-top:6px;${g.code === e.grade ? 'color:var(--primary)' : ''}">${esc(g.code)}</div></div>`).join('')}</div></div>
          <div class="card"><h2 style="margin-bottom:14px">Grade change history</h2>${!a.private ? lockedState() : p.gradeHistory.length ? `<div class="timeline">${p.gradeHistory.map(g => `<div class="tl-item"><div class="row">${gradeBadge(g.old_grade)} ${icon('chevR')} ${gradeBadge(g.new_grade)}</div><div class="small muted">${fmtDate(g.change_date)} · ${esc(g.by_name || '')}</div>${g.remarks ? `<div class="small">${esc(g.remarks)}</div>` : ''}</div>`).join('')}</div>` : '<div class="muted small">No grade changes recorded.</div>'}</div></div>`;
        qs('#grade2', body) && (qs('#grade2', body).onclick = () => openGradeForm(e, refresh));
        break;
      case 'tasks':
        body.innerHTML = `<div class="card"><div class="card-h"><div><h2>Assigned tasks</h2><div class="muted">${s.assigned} total · ${s.completed} completed · ${s.overdue} overdue</div></div></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Task</th><th>Project</th><th>Priority</th><th>Status</th><th>Progress</th><th>Due</th></tr></thead><tbody>
          ${p.tasks.map(t => `<tr class="click" data-task="${t.id}"><td><b>${esc(t.title)}</b><div class="tiny muted">${esc(t.category_name || '')}</div></td><td>${esc(t.project_name || '—')}</td><td>${priorityBadge(t.priority)}</td><td>${statusBadge(t.status)}</td><td style="min-width:110px">${progress(t.progress)}</td><td class="nowrap">${dueLabel(t.due_date, t.status === 'Completed')}</td></tr>`).join('') || `<tr><td colspan="6">${emptyState('No tasks assigned')}</td></tr>`}</tbody></table></div></div>`;
        qsa('[data-task]', body).forEach(r => r.onclick = () => openTask(r.dataset.task, refresh));
        break;
      case 'projects':
        body.innerHTML = `<div class="grid g-2">${p.projects.map(pr => `<a class="card" href="#/projects/${pr.id}" style="color:inherit"><div class="row between"><h3>${esc(pr.name)}</h3>${badge(pr.status, PROJECT_COLOR[pr.status], true)}</div><div class="small muted" style="margin:6px 0 12px">${esc(pr.description || '')}</div><div class="row"><div style="flex:1">${progress(pr.progress)}</div><b class="small">${pr.progress}%</b></div><div class="tiny muted" style="margin-top:8px">${fmtDate(pr.start_date)} → ${fmtDate(pr.deadline)}</div></a>`).join('') || `<div class="card" style="grid-column:1/-1">${emptyState('Not part of any project yet', 'folder')}</div>`}</div>`;
        break;
      case 'reports':
        body.innerHTML = `<div class="card"><div class="card-h"><div><h2>Monthly reports</h2><div class="muted">Last 6 months</div></div><button class="btn sm" id="xls">${icon('download')} Excel</button></div><div id="mChart" style="margin-bottom:16px"></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Month</th><th>Tasks due</th><th>Completed</th><th>Content published</th><th>Completion</th></tr></thead><tbody>
          ${[...p.monthly].reverse().map(m => `<tr><td><b>${fmtMonth(m.month)}</b></td><td>${m.due}</td><td>${m.completed}</td><td>${m.published}</td><td style="min-width:140px">${m.due ? progress(Math.min(100, m.completed / m.due * 100)) : '<span class="muted small">—</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
        barChart(qs('#mChart', body), { labels: p.monthly.map(m => fmtMonth(m.month)), series: [{ name: 'Completed', color: '#4353FF', values: p.monthly.map(m => m.completed) }, { name: 'Published', color: '#12A150', values: p.monthly.map(m => m.published) }], height: 200 });
        qs('#xls', body).onclick = () => exportExcel(`${e.emp_code}-monthly-report`, [{ name: e.full_name, header: ['Month', 'Tasks due', 'Completed', 'Published'], rows: p.monthly.map(m => [m.month, m.due, m.completed, m.published]) }]);
        break;
      case 'notes':
        body.innerHTML = !a.private ? `<div class="card">${lockedState('Notes and feedback are private.')}</div>` : `<div class="card"><div class="card-h"><div><h2>Notes & feedback</h2><div class="muted">Shared between ${esc(e.full_name)} and the Lead</div></div></div>
          <div class="row" style="margin-bottom:14px"><input class="input" id="note" placeholder="${a.lead ? 'Add feedback or a note…' : 'Add a note for the Lead…'}"><button class="btn primary" id="noteBtn">${icon('send')} Add</button></div>
          ${p.notes.map(n => `<div class="feed-item">${avatar(n.display_name, null, 'sm')}<div><div class="small"><b>${esc(n.display_name)}</b> <span class="muted">· ${timeAgo(n.created_at)}</span></div><div>${esc(n.body)}</div></div></div>`).join('') || emptyState('No notes yet', 'message')}</div>`;
        const send = async () => { const v = qs('#note', body).value.trim(); if (!v) return; try { await api(`/employees/${e.id}/notes`, { method: 'POST', body: { body: v } }); refresh(); } catch (x) { fail(x); } };
        qs('#noteBtn', body) && (qs('#noteBtn', body).onclick = send); qs('#note', body) && (qs('#note', body).onkeydown = (ev) => { if (ev.key === 'Enter') send(); });
        break;
    }
  }
  draw();
}
