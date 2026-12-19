// Daily Work Log: for one employee and month – shift type and hours (shift / client / internal / OT) per day,
// what was done, what was submitted, where it was saved (folder) and its Drive link.
import { api, esc, icon, avatar, qs, qsa, toast, fail, formModal, confirmDialog, fmtMonth, fmtDate, todayISO, badge, emptyState, lockedState, exportExcel } from '../ui.js';
import { donut } from '../charts.js';
import { store } from '../store.js';
import { openAttendanceForm } from './attendance.js';

export const SHIFT_COLOR = { General: '#4353FF', Morning: '#F59E0B', Evening: '#7C3AED', Night: '#1E2A5A', 'Half Day': '#E8590C', 'Not set': '#A0A6BC' };
const SHIFT_ICON = { General: 'sun', Morning: 'sunrise', Evening: 'sunset', Night: 'moon', 'Half Day': 'clock', 'Not set': 'clock' };
const HCOL = { client: '#4353FF', internal: '#7C3AED', ot: '#E8590C' };
const STATUS_TONE = { Completed: 'green', 'In Progress': 'blue', 'Not Started': 'grey', 'On Hold': 'amber' };
const n1 = (v) => v == null ? '—' : Number.isInteger(v) ? v : Math.round(v * 10) / 10;
export const shiftBadge = (s) => s ? `<span class="shift-badge" style="--c:${SHIFT_COLOR[s] || '#A0A6BC'}">${icon(SHIFT_ICON[s] || 'clock')}${esc(s)}</span>` : '';

export function openWorkForm({ empId, date, entry, tasks = [], onSaved }) {
  const lead = store.isLead;
  formModal({
    title: entry ? 'Edit work entry' : 'Log work', subtitle: 'What was done, how long, and where the output is saved.', size: 'wide', submit: entry ? 'Save' : 'Add entry',
    values: entry ? { ...entry, submitted: !!entry.submitted } : { date: date || todayISO(), hour_type: 'Internal', status: 'Completed', employee_id: empId },
    fields: [
      ...(lead && !entry ? [{ name: 'employee_id', label: 'Employee', type: 'select', options: store.empOptions(), required: true }] : []),
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'status', label: 'Status', type: 'select', options: store.enums.workStatus.map(s => [s, s]), empty: false },
      { name: 'description', label: 'Work done', type: 'textarea', rows: 2, full: true, required: true, placeholder: 'e.g. Edited the dental service reel – colour grading and subtitles' },
      { name: 'client', label: 'Client / project', placeholder: 'e.g. Dental clinic, Ignite 2K27' },
      { name: 'task_id', label: 'Linked task (optional)', type: 'select', options: tasks.map(t => [t.id, t.title]), empty: '— None —' },
      { name: 'hour_type', label: 'Hours are', type: 'select', options: [['Client', 'Client hours'], ['Internal', 'Internal hours']], empty: false },
      { name: 'hours', label: 'Hours spent', type: 'number', step: '0.25', min: 0, max: 24, placeholder: 'e.g. 3.5' },
      { name: 'submitted', label: 'Submitted / delivered', type: 'checkbox', full: true, hint: 'Tick when the output has been handed over or uploaded' },
      { name: 'output', label: 'Submitted file / output', placeholder: 'e.g. Service Reel.mp4' },
      { name: 'folder', label: 'Saved in folder', placeholder: 'e.g. Marketing › Reels › December' },
      { name: 'drive_link', label: 'Drive folder link', type: 'url', full: true, placeholder: 'https://drive.google.com/drive/folders/…' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2, full: true },
    ],
    onSubmit: async (v) => {
      v.submitted = !!v.submitted; if (!v.employee_id) v.employee_id = empId;
      if (entry) await api(`/worklogs/${entry.id}`, { method: 'PUT', body: v }); else await api('/worklogs', { method: 'POST', body: v });
      toast(v.submitted ? 'Work submitted' : 'Work logged'); onSaved && onSaved();
    },
  });
}

// stacked daily bars: client / internal / OT per day of the month, shift hours as a marker line
function dailyChart(el, days, month) {
  const [y, m] = month.split('-').map(Number); const n = new Date(y, m, 0).getDate();
  const by = Object.fromEntries(days.map(d => [d.date, d]));
  const vals = Array.from({ length: n }, (_, i) => { const key = `${month}-${String(i + 1).padStart(2, '0')}`; const d = by[key]; return { key, i, client: d?.hours.client || 0, internal: d?.hours.internal || 0, ot: d?.hours.ot || 0, shift: d?.hours.shift || 0, st: d?.attendance?.status, sh: d?.attendance?.shift }; });
  const max = Math.max(8, ...vals.map(v => Math.max(v.client + v.internal + v.ot, v.shift)));
  const W = 760, H = 220, P = { l: 30, r: 8, t: 10, b: 26 }; const bw = (W - P.l - P.r) / n; const sy = (v) => (H - P.b) - v / max * (H - P.t - P.b);
  let svg = '';
  for (let g = 0; g <= max; g += max > 12 ? 4 : 2) svg += `<line x1="${P.l}" x2="${W - P.r}" y1="${sy(g)}" y2="${sy(g)}" stroke="#EEF0F5"/><text x="${P.l - 6}" y="${sy(g) + 4}" text-anchor="end" font-size="10" fill="#9AA0B4">${g}</text>`;
  vals.forEach(v => {
    const x = P.l + v.i * bw + bw * 0.18, w = bw * 0.64; let base = 0;
    const dow = new Date(y, m - 1, v.i + 1).getDay();
    if (dow === 0) svg += `<rect x="${P.l + v.i * bw}" y="${P.t}" width="${bw}" height="${H - P.t - P.b}" fill="#F7F8FB"/>`;
    for (const k of ['client', 'internal', 'ot']) { if (!v[k]) continue; const h = v[k] / max * (H - P.t - P.b); svg += `<rect class="sbar" style="animation-delay:${v.i * 18}ms" x="${x}" y="${sy(base + v[k])}" width="${w}" height="${h}" rx="2" fill="${HCOL[k]}"><title>${fmtDate(v.key)} · ${k === 'ot' ? 'OT' : k[0].toUpperCase() + k.slice(1)}: ${v[k]} h</title></rect>`; base += v[k]; }
    if (v.shift) svg += `<line class="sline" x1="${x - 2}" x2="${x + w + 2}" y1="${sy(v.shift)}" y2="${sy(v.shift)}" stroke="#12A150" stroke-width="2.5" stroke-linecap="round"><title>${fmtDate(v.key)} · ${v.sh || v.st || ''} shift: ${v.shift} h</title></line>`;
    if (v.st && ['Leave', 'Absent'].includes(v.st)) svg += `<circle cx="${x + w / 2}" cy="${sy(0) - 5}" r="3" fill="${v.st === 'Leave' ? '#A855F7' : '#E5484D'}"><title>${fmtDate(v.key)} · ${v.st}</title></circle>`;
    if ((v.i + 1) % (n > 28 ? 2 : 1) === 1 || v.i + 1 === n) svg += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#9AA0B4">${v.i + 1}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="daily-svg">${svg}</svg>
    <div class="row wrap tiny" style="gap:14px;justify-content:center;margin-top:6px">${[['Client hours', HCOL.client], ['Internal hours', HCOL.internal], ['OT hours', HCOL.ot]].map(([l, c]) => `<span class="row" style="gap:5px"><span style="width:10px;height:10px;border-radius:3px;background:${c}"></span>${l}</span>`).join('')}
      <span class="row" style="gap:5px"><span style="width:14px;height:3px;border-radius:2px;background:#12A150"></span>Shift hours</span><span class="row" style="gap:5px"><span style="width:7px;height:7px;border-radius:50%;background:#A855F7"></span>Leave</span><span class="row" style="gap:5px"><span style="width:7px;height:7px;border-radius:50%;background:#E5484D"></span>Absent</span></div>`;
}

export default async function ({ el, store, query }) {
  const lead = store.isLead; const me = store.me;
  let empId = Number(query.emp) || me.employee_id || store.employees[0]?.id;
  let month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : todayISO().slice(0, 7);
  if (!lead && !me.employee_id) { el.innerHTML = `<div class="card">${lockedState('Work logs belong to team members.')}</div>`; return; }

  async function draw() {
    history.replaceState(null, '', `#/worklog?emp=${empId}&month=${month}`);
    let d; try { d = await api(`/worklogs?employee_id=${empId}&month=${month}`); } catch (e) { el.innerHTML = `<div class="card">${lockedState(e.message)}</div>`; return; }
    const S = d.summary; const types = Object.entries(S.shiftTypes).filter(([, v]) => v);
    const totalShiftTypes = types.reduce((a, [, v]) => a + v, 0);
    el.innerHTML = `
    <div class="wl-head card">
      <div class="row" style="gap:14px;flex:1;min-width:240px">${avatar(d.employee.full_name, d.employee.photo, 'lg')}<div><h2>${esc(d.employee.full_name)}</h2><div class="muted small">${esc(d.employee.designation || '')} · ${esc(d.employee.emp_code)} · Daily work log</div></div></div>
      <div class="row wrap" style="gap:8px">
        ${lead ? `<div class="seg" id="empSeg">${store.employees.map(e => `<button data-emp="${e.id}" class="${e.id === empId ? 'on' : ''}">${esc(e.full_name.split(' ')[0])}</button>`).join('')}</div>` : ''}
        <input class="input sm" type="month" id="wlMonth" value="${month}" style="width:auto">
        <button class="btn sm" id="wlXls">${icon('download')} Excel</button>
        ${lead ? `<a class="btn sm" href="#/import?type=worklog">${icon('sheet')} Import</a>` : ''}
        <button class="btn sm primary" id="wlAdd">${icon('plus')} Log work</button></div></div>

    <div class="grid wl-stats">
      ${[['Total shifts', S.shifts, 'layers', '#4353FF', `${n1(S.days)} attendance days`], ['Shift hours', n1(S.shiftHours), 'clock', '#12A150', `${S.marked} days marked`], ['Client hours', n1(S.clientHours), 'briefcase', HCOL.client, 'billable / client work'], ['Internal hours', n1(S.internalHours), 'home', HCOL.internal, 'in-house work'], ['OT hours', n1(S.otHours), 'zap', HCOL.ot, 'overtime'], ['Work entries', S.workEntries, 'list', '#0EA5E9', `${S.completedEntries} completed`], ['Submitted', S.submitted, 'upload', '#12A150', 'outputs delivered']]
        .map(([l, v, ic, c, sub]) => `<div class="card wl-stat" style="--c:${c}"><div class="wl-ic">${icon(ic)}</div><b>${v}</b><span>${l}</span><em>${sub}</em></div>`).join('')}
    </div>

    <div class="grid wl-charts">
      <div class="card"><div class="card-h"><div><h2>Day by day · ${fmtMonth(month)}</h2><div class="muted">Client, internal and OT hours per day · green line = shift hours</div></div></div><div id="wlDaily"></div></div>
      <div class="card"><div class="card-h"><div><h2>Hours split</h2><div class="muted">Where the time went</div></div></div><div id="wlDonut"></div>
        <h3 style="margin:16px 0 8px">Shift types</h3>
        ${totalShiftTypes ? `<div class="shift-bar">${types.map(([k, v]) => `<span style="flex:${v};background:${SHIFT_COLOR[k]}" title="${esc(k)}: ${v}"></span>`).join('')}</div>
          <div class="grid g-2" style="gap:6px;margin-top:10px">${types.map(([k, v]) => `<div class="row between small">${shiftBadge(k)}<b>${v}</b></div>`).join('')}</div>` : '<div class="muted small">No shifts recorded this month.</div>'}
      </div>
    </div>

    <div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Daily timeline</h2><div class="muted">Each day’s shift, hours and the work done – with submissions, folders and Drive links</div></div>
      ${d.months.length ? `<div class="row wrap" style="gap:6px">${d.months.slice(0, 6).map(m => `<button class="btn xs ${m === month ? 'primary' : ''}" data-month="${m}">${fmtMonth(m)}</button>`).join('')}</div>` : ''}</div>
      <div class="wl-timeline">${d.days.length ? d.days.map(day => dayCard(day)).join('') : emptyState(`Nothing logged for ${fmtMonth(month)} yet. Use “Log work” to add today’s work.`, 'list')}</div></div>`;

    dailyChart(qs('#wlDaily', el), d.days, month);
    const parts = [['Client', S.clientHours, HCOL.client], ['Internal', S.internalHours, HCOL.internal], ['OT', S.otHours, HCOL.ot]].filter(p => p[1]);
    const totalH = parts.reduce((a, p) => a + p[1], 0);
    donut(qs('#wlDonut', el), { items: parts.map(([label, value, color]) => ({ label: label + ' hours', value, color })), size: 170, thickness: 22, center: `${n1(totalH)} h`, sub: totalH ? 'logged' : 'no hours yet' });
    qs('#wlDonut', el).insertAdjacentHTML('beforeend', `<div class="row wrap" style="gap:12px;justify-content:center;margin-top:8px">${[['Client', S.clientHours, HCOL.client], ['Internal', S.internalHours, HCOL.internal], ['OT', S.otHours, HCOL.ot]].map(([l, v, c]) => `<span class="tiny row" style="gap:5px"><span style="width:9px;height:9px;border-radius:3px;background:${c}"></span>${l} <b>${n1(v)} h</b></span>`).join('')}</div>`);

    qs('#wlMonth', el).onchange = (e) => { if (e.target.value) { month = e.target.value; draw(); } };
    qsa('[data-month]', el).forEach(b => b.onclick = () => { month = b.dataset.month; draw(); });
    qsa('[data-emp]', el).forEach(b => b.onclick = () => { empId = Number(b.dataset.emp); draw(); });
    qs('#wlAdd', el).onclick = () => openWorkForm({ empId, tasks: d.tasks, onSaved: draw });
    qsa('[data-addday]', el).forEach(b => b.onclick = () => openWorkForm({ empId, date: b.dataset.addday, tasks: d.tasks, onSaved: draw }));
    qsa('[data-edit]', el).forEach(b => b.onclick = () => { const entry = d.days.flatMap(x => x.logs).find(l => l.id === Number(b.dataset.edit)); openWorkForm({ empId, entry, tasks: d.tasks, onSaved: draw }); });
    qsa('[data-del]', el).forEach(b => b.onclick = async () => { if (!await confirmDialog('Delete this work entry?', { ok: 'Delete' })) return; await api(`/worklogs/${b.dataset.del}`, { method: 'DELETE' }).catch(fail); draw(); });
    qsa('[data-att]', el).forEach(b => b.onclick = () => { const day = d.days.find(x => x.date === b.dataset.att); openAttendanceForm(empId, b.dataset.att, day?.attendance, draw); });
    qs('#wlXls', el).onclick = () => exportExcel(`work-log-${d.employee.full_name}-${month}`, [
      { name: 'Days', header: ['Date', 'Status', 'Shift', 'Shift hours', 'Client hours', 'Internal hours', 'OT hours', 'Entries'], rows: d.days.slice().reverse().map(x => [x.date, x.attendance?.status || '', x.attendance?.shift || '', x.hours.shift, x.hours.client, x.hours.internal, x.hours.ot, x.logs.length]) },
      { name: 'Work entries', header: ['Date', 'Work done', 'Client / project', 'Client or internal', 'Hours', 'Status', 'Submitted', 'Output', 'Folder', 'Drive link', 'Notes'], rows: d.days.slice().reverse().flatMap(x => x.logs.map(l => [l.date, l.description, l.client || '', l.hour_type, l.hours ?? '', l.status, l.submitted ? 'Yes' : 'No', l.output || '', l.folder || '', l.drive_link || '', l.notes || ''])) },
    ]);
  }

  function dayCard(day) {
    const a = day.attendance; const h = day.hours; const dt = new Date(day.date + 'T00:00');
    const off = a && ['Leave', 'Absent'].includes(a.status);
    return `<div class="wl-day ${off ? 'off' : ''}">
      <div class="wl-date"><b>${dt.getDate()}</b><span>${dt.toLocaleDateString(undefined, { weekday: 'short' })}</span><em>${dt.toLocaleDateString(undefined, { month: 'short' })}</em></div>
      <div class="wl-body">
        <div class="row wrap between" style="gap:8px">
          <div class="row wrap" style="gap:6px">${a ? `${shiftBadge(a.shift || (off ? null : 'Not set'))}${badge(a.status, { Present: 'green', 'Half Day': 'amber', 'Work From Home': 'blue', Leave: 'violet', Absent: 'red' }[a.status], true)}` : '<span class="badge">Attendance not marked</span>'}
            ${a?.check_in ? `<span class="tiny muted">${esc(a.check_in)}–${esc(a.check_out || '…')}</span>` : ''}</div>
          <div class="row wrap" style="gap:6px">${[['Shift', h.shift, '#12A150'], ['Client', h.client, HCOL.client], ['Internal', h.internal, HCOL.internal], ['OT', h.ot, HCOL.ot]].filter(([, v]) => v).map(([l, v, c]) => `<span class="h-chip" style="--c:${c}">${l} <b>${n1(v)} h</b></span>`).join('')}
            ${lead ? `<button class="btn xs ghost" data-att="${day.date}" title="Edit shift & hours">${icon('clock')}</button>` : ''}<button class="btn xs" data-addday="${day.date}">${icon('plus')} Work</button></div></div>
        ${day.logs.length ? `<div class="wl-entries">${day.logs.map(l => `<div class="wl-entry">
          <div class="row between top" style="gap:8px"><div style="min-width:0;flex:1"><div class="strong small">${esc(l.description)}</div>
            <div class="row wrap tiny muted" style="gap:8px;margin-top:3px">${l.client ? `<span>${icon('briefcase')} ${esc(l.client)}</span>` : ''}<span class="ht ${l.hour_type === 'Client' ? 'c' : 'i'}">${esc(l.hour_type)}${l.hours != null ? ` · ${n1(l.hours)} h` : ''}</span>${l.task_title ? `<span>${icon('checkSquare')} ${esc(l.task_title)}</span>` : ''}</div></div>
            <div class="row" style="gap:4px">${badge(l.status, STATUS_TONE[l.status], true)}${l.submitted ? `<span class="badge b-green">${icon('upload')} Submitted</span>` : ''}<button class="btn xs ghost" data-edit="${l.id}" title="Edit">${icon('edit')}</button><button class="btn xs ghost" data-del="${l.id}" title="Delete">${icon('trash')}</button></div></div>
          ${l.output || l.folder || l.drive_link ? `<div class="wl-out">${l.output ? `<span>${icon('file')} ${esc(l.output)}</span>` : ''}${l.folder ? `<span>${icon('folder')} ${esc(l.folder)}</span>` : ''}${l.drive_link ? `<a href="${esc(l.drive_link)}" target="_blank" rel="noopener noreferrer" class="drive-btn">${icon('link')} Open Drive folder</a>` : ''}</div>` : ''}
          ${l.notes ? `<div class="tiny muted" style="margin-top:4px">${esc(l.notes)}</div>` : ''}</div>`).join('')}</div>` : `<div class="tiny muted" style="margin-top:8px">${off ? 'On ' + esc(a.status.toLowerCase()) : 'No work entries for this day.'}</div>`}
      </div></div>`;
  }

  await draw();
}
