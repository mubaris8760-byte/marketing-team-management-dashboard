import { api, esc, icon, avatar, qs, qsa, formModal, toast, fail, ATT_COLOR, ATT_SHORT, iso, todayISO, fmtDate, fmtMonth, exportExcel, exportCSV, printPDF, emptyState } from '../ui.js';
import { legend } from '../charts.js';
import { store } from '../store.js';

export function monthNav(month) {
  return `<div class="row" style="gap:6px"><button class="icon-btn" data-mnav="-1" aria-label="Previous month">${icon('chevL')}</button><b style="min-width:120px;text-align:center">${fmtMonth(month)}</b><button class="icon-btn" data-mnav="1" aria-label="Next month">${icon('chevR')}</button></div>`;
}
export function shiftMonth(month, d) { const [y, m] = month.split('-').map(Number); const n = new Date(y, m - 1 + d, 1); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; }

export function summaryStats(s) {
  return `<div class="grid g-4" style="grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px">
    <div class="stat-mini blue"><b>${s.percentage == null ? '—' : s.percentage + '%'}</b><span>Attendance</span></div>
    <div class="stat-mini green"><b>${s.present}</b><span>Present</span></div>
    <div class="stat-mini red"><b>${s.absent}</b><span>Absent</span></div>
    <div class="stat-mini amber"><b>${s.halfDay}</b><span>Half day</span></div>
    <div class="stat-mini"><b style="color:#0284C7">${s.wfh}</b><span>Work from home</span></div>
    <div class="stat-mini"><b style="color:var(--violet)">${s.leave}</b><span>Leave</span></div>
    <div class="stat-mini amber"><b>${s.late}</b><span>Late arrivals</span></div>
    <div class="stat-mini"><b>${s.totalHours}</b><span>Hours worked</span></div>
    <div class="stat-mini"><b style="color:#E8590C">${s.otHours ?? 0}</b><span>OT hours</span></div>
    <div class="stat-mini"><b style="color:#4353FF">${s.clientHours ?? 0}</b><span>Client hours</span></div>
    <div class="stat-mini"><b style="color:#7C3AED">${s.internalHours ?? 0}</b><span>Internal hours</span></div>
    <div class="stat-mini"><b>${s.shifts ?? 0}</b><span>Total shifts</span></div>
    <div class="stat-mini"><b>${s.leaveBalance == null ? '—' : s.leaveBalance}</b><span>Leave balance${s.leaveAllotment == null ? ' (set allotment)' : ` of ${s.leaveAllotment}`}</span></div>
  </div>`;
}

// Monthly attendance calendar for one employee
const SHIFT_DOT = { General: '#4353FF', Morning: '#D97706', Evening: '#7C3AED', Night: '#1E2A5A', 'Half Day': '#E8590C' };
export function attendanceCalendar(el, { empId, summary, month, editable, onChange }) {
  const [y, m] = month.split('-').map(Number); const first = new Date(y, m - 1, 1); const days = new Date(y, m, 0).getDate();
  const offset = (first.getDay() + 6) % 7; const byDate = Object.fromEntries(summary.records.map(r => [r.date, r])); const t = todayISO();
  let cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < offset; i++) cells += '<div class="day out"></div>';
  for (let d = 1; d <= days; d++) {
    const ds = iso(new Date(y, m - 1, d)); const r = byDate[ds]; const c = r ? ATT_COLOR[r.status] : null;
    cells += `<div class="day ${ds === t ? 'today' : ''}" data-date="${ds}" title="${r ? esc(r.status) : 'Not marked'}" style="${editable ? '' : 'cursor:default'}">
      <div class="dnum"><span>${d}</span>${r?.late ? '<span class="tiny" style="color:var(--warning)">Late</span>' : ''}</div>
      ${r ? `${r.check_in ? `<div class="tm">${esc(r.check_in)}–${esc(r.check_out || '…')}</div>` : r.hours != null ? `<div class="tm">${r.hours} h${r.ot_hours ? ` · OT ${r.ot_hours}` : ''}</div>` : ''}${r.shift ? `<div class="tm" style="color:${SHIFT_DOT[r.shift] || 'inherit'};font-weight:600">● ${esc(r.shift)}</div>` : ''}<div class="st" style="background:${c}1F;color:${c}">${ATT_SHORT[r.status]}</div>` : ''}</div>`;
  }
  el.innerHTML = `<div class="cal att-cal">${cells}</div><div style="margin-top:12px">${legend(Object.entries(ATT_COLOR))}</div>`;
  if (editable) qsa('[data-date]', el).forEach(c => c.onclick = () => openAttendanceForm(empId, c.dataset.date, byDate[c.dataset.date], onChange));
}

export function openAttendanceForm(empId, date, rec, onSaved) {
  const e = store.emp(empId);
  formModal({
    title: `Attendance · ${e?.full_name || ''}`, subtitle: fmtDate(date), size: 'narrow', submit: 'Save',
    values: rec || { status: 'Present', shift: 'General', check_in: store.settings.work_start || '09:30', check_out: '18:30' },
    fields: [
      { name: 'status', label: 'Status', type: 'select', options: store.enums.attendance.map(s => [s, s]), empty: false },
      { name: 'shift', label: 'Shift', type: 'select', options: store.enums.shift.map(s => [s, s]), empty: '— Select shift —' },
      { name: 'check_in', label: 'Check-in time', type: 'time' }, { name: 'check_out', label: 'Check-out time', type: 'time' },
      { name: 'hours', label: 'Shift hours', type: 'number', step: '0.25', placeholder: 'e.g. 7', hint: 'Blank = from check-in/out' }, { name: 'ot_hours', label: 'OT hours', type: 'number', step: '0.25', placeholder: 'e.g. 1.5' },
      { name: 'client_hours', label: 'Client hours', type: 'number', step: '0.25', placeholder: 'e.g. 5', hint: 'Blank = total of the day’s client work entries' }, { name: 'internal_hours', label: 'Internal hours', type: 'number', step: '0.25', placeholder: 'e.g. 2', hint: 'Blank = total of internal work entries' },
      { name: 'notes', label: 'Notes', full: true },
    ],
    extra: rec ? `<div class="full"><button type="button" class="btn sm danger" id="clr">${icon('trash')} Clear this day</button></div>` : '',
    onMount: (m) => { const b = qs('#clr', m.el); if (b) b.onclick = async () => { await api('/attendance', { method: 'PUT', body: { employee_id: empId, date, clear: true } }).catch(fail); m.close(); onSaved && onSaved(); }; },
    onSubmit: async (v) => { if (['Absent', 'Leave'].includes(v.status)) { v.check_in = ''; v.check_out = ''; } await api('/attendance', { method: 'PUT', body: { ...v, employee_id: empId, date } }); toast('Attendance saved'); onSaved && onSaved(); },
  });
}

export default async function ({ el, store, query, route }) {
  let month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : todayISO().slice(0, 7);
  let sel = Number(query.emp) || null;
  const lead = store.isLead;

  async function draw() {
    const data = await api('/attendance?month=' + month);
    if (!sel || !data.employees.find(e => e.id === sel)) sel = data.employees[0]?.id;
    const cur = data.employees.find(e => e.id === sel); const today = todayISO();
    const todayRec = (e) => e.summary.records.find(r => r.date === today);
    el.innerHTML = `
    <div class="toolbar"><div style="flex:1"><h2>${lead ? 'Department attendance' : 'My attendance'}</h2><div class="muted small">${lead ? 'Click a day on the calendar to mark or edit attendance.' : 'Your personal attendance record (read-only). Use Check in / Check out on the dashboard.'}</div></div>
      ${monthNav(month)}
      ${lead ? `<a class="btn sm" href="#/import?type=attendance">${icon('sheet')} Import Excel</a>` : ''}
      ${lead ? `<button class="btn sm" id="bulk">${icon('checkSquare')} Mark all present today</button>` : ''}
      <button class="btn sm" id="xls">${icon('download')} Excel</button><button class="btn sm" id="pdf">${icon('printer')} PDF</button></div>
    ${lead ? `<div class="card" style="margin-bottom:18px"><div class="card-h"><div><h2>Today · ${fmtDate(today)}</h2></div></div>
      <div class="grid g-3">${data.employees.map(e => { const r = todayRec(e); const c = r ? ATT_COLOR[r.status] : '#8A8FA3'; return `<div class="row" style="padding:12px;border:1px solid var(--border);border-radius:12px">${avatar(e.full_name, e.photo, 'sm')}<div style="flex:1"><b class="small">${esc(e.full_name)}</b><div class="tiny muted">${r ? `In ${esc(r.check_in || '—')} · Out ${esc(r.check_out || '—')}` : 'Not marked'}</div></div><span class="badge" style="background:${c}1F;color:${c}">${r ? esc(r.status) : 'Unmarked'}</span><button class="btn xs" data-mark="${e.id}">${icon('edit')}</button></div>`; }).join('')}</div></div>` : ''}
    <div class="grid g-main">
      <div class="card"><div class="card-h"><div><h2>${esc(cur?.full_name || '')}</h2><div class="muted">${esc(cur?.emp_code || '')} · Monthly attendance calendar</div></div>
        ${data.employees.length > 1 ? `<div class="seg">${data.employees.map(e => `<button class="${e.id === sel ? 'on' : ''}" data-emp="${e.id}">${esc(e.full_name.split(' ')[0])}</button>`).join('')}</div>` : ''}</div>
        <div id="cal"></div></div>
      <div class="card"><div class="card-h"><div><h2>Monthly summary</h2><div class="muted">${fmtMonth(month)}</div></div></div>${cur ? summaryStats(cur.summary) : emptyState('No employee')}</div>
    </div>
    <div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Monthly report</h2><div class="muted">All visible employees · ${fmtMonth(month)}</div></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Employee</th><th>Attendance %</th><th>Present</th><th>WFH</th><th>Half day</th><th>Absent</th><th>Leave</th><th>Late</th><th>Hours</th><th>Leave balance</th></tr></thead>
      <tbody>${data.employees.map(e => { const s = e.summary; return `<tr><td><div class="row">${avatar(e.full_name, e.photo, 'xs')} <b>${esc(e.full_name)}</b></div></td><td><b>${s.percentage == null ? '—' : s.percentage + '%'}</b></td><td>${s.present}</td><td>${s.wfh}</td><td>${s.halfDay}</td><td>${s.absent}</td><td>${s.leave}</td><td>${s.late}</td><td>${s.totalHours}</td><td>${s.leaveBalance ?? '—'}</td></tr>`; }).join('')}</tbody></table></div></div>`;

    if (cur) attendanceCalendar(qs('#cal', el), { empId: cur.id, summary: cur.summary, month, editable: lead, onChange: draw });
    qsa('[data-mnav]', el).forEach(b => b.onclick = () => { month = shiftMonth(month, Number(b.dataset.mnav)); draw(); });
    qsa('[data-emp]', el).forEach(b => b.onclick = () => { sel = Number(b.dataset.emp); draw(); });
    qsa('[data-mark]', el).forEach(b => b.onclick = () => { const e = data.employees.find(x => x.id === Number(b.dataset.mark)); openAttendanceForm(e.id, today, todayRec(e), draw); });
    qs('#bulk', el) && (qs('#bulk', el).onclick = async () => { await api('/attendance/bulk', { method: 'POST', body: { date: today, status: 'Present' } }).catch(fail); toast('Unmarked employees set to Present'); draw(); });
    qs('#xls', el).onclick = () => exportExcel(`attendance-${month}`, [
      { name: 'Summary', header: ['Employee ID', 'Employee', 'Attendance %', 'Present', 'WFH', 'Half day', 'Absent', 'Leave', 'Late', 'Hours', 'Leave balance'], rows: data.employees.map(e => { const s = e.summary; return [e.emp_code, e.full_name, s.percentage ?? '', s.present, s.wfh, s.halfDay, s.absent, s.leave, s.late, s.totalHours, s.leaveBalance ?? '']; }) },
      { name: 'Daily records', header: ['Employee', 'Date', 'Status', 'Shift', 'Check-in', 'Check-out', 'Shift hours', 'OT hours', 'Client hours', 'Internal hours', 'Late', 'Notes'], rows: data.employees.flatMap(e => e.summary.records.map(r => [e.full_name, r.date, r.status, r.shift || '', r.check_in || '', r.check_out || '', r.hours ?? '', r.ot_hours ?? '', r.client_hours ?? '', r.internal_hours ?? '', r.late ? 'Yes' : 'No', r.notes || ''])) },
    ]);
    qs('#pdf', el).onclick = () => printPDF(`Attendance report – ${fmtMonth(month)}`);
  }
  await draw();
}
