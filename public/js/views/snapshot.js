// Dashboard "Employee snapshot": type a name or Employee ID → that person's attendance, OT, targets,
// completed / in-progress / pending work, deadlines and projects on one screen.
import { api, esc, icon, avatar, gradeBadge, badge, statusBadge, priorityBadge, progress, dueLabel, fmtDate, fmtMonth, qs, qsa, debounce, lockedState, emptyState, PROJECT_COLOR } from '../ui.js';
import { donut } from '../charts.js';
import { openTask } from './shared.js';
import { SHIFT_COLOR, shiftBadge } from './worklog.js';

const tone = (v) => v == null ? '' : v >= 90 ? 'green' : v >= 70 ? 'blue' : v >= 50 ? 'amber' : 'red';
const COL = { green: '#12A150', blue: '#4353FF', amber: '#F59E0B', red: '#E5484D', '': '#C7CBF8' };
const fmtN = (n) => n == null ? '—' : Number.isInteger(n) ? n : n.toFixed(1);

export function lookupHTML(store) {
  return `<div class="hero-search dash-lookup" style="margin-top:18px">
    <div class="row between wrap"><div><h2>Employee snapshot</h2><p>Type an employee’s <b>name</b> or <b>Employee ID</b> to see their attendance, OT hours, targets and work status.</p></div>
      <div class="row lk-chips">${store.employees.filter(e => !['Inactive', 'Resigned'].includes(e.employment_status)).map(e => `<button class="lk-chip" data-pick="${e.id}">${avatar(e.full_name, e.photo, 'sm')}<span>${esc(e.full_name)}</span></button>`).join('')}</div></div>
    <div class="search" id="lkBox">${icon('search')}<input class="input" id="lkIn" placeholder="Enter Employee Name or Employee ID..." autocomplete="off" aria-label="Find an employee" role="combobox" aria-expanded="false">
      <div class="actions"><button class="btn sm ghost hidden" id="lkClear">${icon('x')} Clear</button><button class="btn sm primary" id="lkGo">Show</button></div><div id="lkSug"></div></div>
  </div><div id="snapshot"></div>`;
}

export function mountLookup(el, store, initial) {
  const input = qs('#lkIn', el), box = qs('#lkSug', el), clear = qs('#lkClear', el), out = qs('#snapshot', el);
  let results = [], sel = 0, current = null, month = initial?.month || null;
  const find = (q) => { q = q.toLowerCase(); return store.employees.filter(e => e.full_name.toLowerCase().includes(q) || (e.emp_code || '').toLowerCase().includes(q)).sort((a, b) => (a.full_name.toLowerCase().startsWith(q) || (a.emp_code || '').toLowerCase() === q ? -1 : 0) - (b.full_name.toLowerCase().startsWith(q) || (b.emp_code || '').toLowerCase() === q ? -1 : 0)); };
  const hl = (t, q) => { const i = (t || '').toLowerCase().indexOf(q.toLowerCase()); return i < 0 || !q ? esc(t || '') : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length)); };
  const drawSug = () => {
    const q = input.value.trim(); clear.classList.toggle('hidden', !q && !current);
    if (!q || (current && store.emp(current)?.full_name === q)) { box.innerHTML = ''; input.setAttribute('aria-expanded', 'false'); return; }
    input.setAttribute('aria-expanded', 'true');
    box.innerHTML = `<div class="suggest" role="listbox">${results.length ? results.map((r, i) => `<div class="s-item ${i === sel ? 'on' : ''}" data-id="${r.id}" role="option">${avatar(r.full_name, r.photo, 'sm')}<div style="flex:1"><b>${hl(r.full_name, q)}</b><div class="tiny muted">${hl(r.emp_code, q)} · ${esc(r.designation || '')}</div></div>${gradeBadge(r.grade)}</div>`).join('')
      : `<div class="s-none">${icon('alert')} No employee found. Please check the name or Employee ID.</div>`}</div>`;
    qsa('.s-item', box).forEach(it => it.onmousedown = (e) => { e.preventDefault(); show(Number(it.dataset.id)); });
  };
  const submit = () => { const q = input.value.trim(); if (!q) return; results = find(q); if (results.length) show(results[sel]?.id ?? results[0].id); else { sel = 0; drawSug(); out.innerHTML = ''; } };
  input.addEventListener('input', debounce(() => { results = find(input.value.trim()); sel = 0; drawSug(); }, 80));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); drawSug(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); drawSug(); }
    else if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') reset();
  });
  input.addEventListener('blur', () => setTimeout(() => { box.innerHTML = ''; }, 150));
  const reset = () => { input.value = ''; results = []; current = null; month = null; out.innerHTML = ''; drawSug(); history.replaceState(null, '', '#/'); qsa('.lk-chip', el).forEach(c => c.classList.remove('on')); };
  clear.onclick = () => { reset(); input.focus(); };
  qs('#lkGo', el).onclick = submit;
  qsa('[data-pick]', el).forEach(b => b.onclick = () => show(Number(b.dataset.pick)));

  async function show(id, keepMonth = false) {
    if (!keepMonth && id !== current) month = null;
    current = id; const e = store.emp(id); input.value = e?.full_name || ''; results = []; drawSug();
    qsa('.lk-chip', el).forEach(c => c.classList.toggle('on', Number(c.dataset.pick) === id));
    history.replaceState(null, '', `#/?emp=${id}${month ? `&month=${month}` : ''}`);
    out.innerHTML = `<div class="card" style="margin-top:18px"><div class="skeleton" style="height:180px"></div></div>`;
    let s; try { s = await api(`/employees/${id}/snapshot${month ? `?month=${month}` : ''}`); } catch (err) { out.innerHTML = `<div class="card" style="margin-top:18px">${emptyState(err.message, 'alert')}</div>`; return; }
    month = s.month; render(s);
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function taskList(list, empty, mode) {
    return list.length ? list.map(t => `<div class="snap-row" data-task="${t.id}"><div style="min-width:0;flex:1"><div class="strong small ellipsis">${esc(t.title)}</div>
      <div class="tiny muted">${[t.project_name, mode === 'done' ? (t.completion_date ? 'Completed ' + fmtDate(t.completion_date) : 'Completed') : t.start_date ? 'Started ' + fmtDate(t.start_date) : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
      <div class="nowrap">${mode === 'due' ? dueLabel(t.due_date) : mode === 'done' ? badge('Done', 'green', true) : statusBadge(t.status)}</div></div>`).join('') : `<div class="muted small" style="padding:10px 0">${empty}</div>`;
  }

  function render(s) {
    const e = s.employee, T = s.tasks, A = s.attendance, K = s.kpi;
    const months = A?.months || [];
    out.innerHTML = `<div class="snapshot">
      <div class="card snap-head">
        <div class="row" style="gap:16px;flex:1;min-width:260px">${avatar(e.full_name, e.photo, 'xl')}<div><div class="row wrap" style="gap:8px"><h2 style="font-size:22px">${esc(e.full_name)}</h2>${gradeBadge(e.grade)}${badge(e.employment_status || 'Active', e.employment_status === 'Active' || !e.employment_status ? 'green' : 'grey', true)}</div>
          <div class="muted">${esc(e.designation || '')} · <b>${esc(e.emp_code)}</b> · ${esc(e.department || 'Marketing')}</div><div class="tiny muted" style="margin-top:4px">Reports to ${esc(e.reporting_manager || '—')}${e.joining_date ? ` · Joined ${fmtDate(e.joining_date)}` : ''}</div></div></div>
        <div class="row wrap" style="gap:8px">${s.access.private ? `<label class="small muted">Month</label><input class="input sm" type="month" id="snapMonth" value="${s.month}" style="width:auto">` : ''}
          <a class="btn sm primary" href="#/employees/${e.id}">${icon('user')} Full profile</a><button class="btn sm ghost" id="snapClose" title="Close">${icon('x')}</button></div></div>

      <div class="grid g-6 snap-stats">
        ${[['Total tasks', T.total, '', 'checkSquare'], ['Completed', T.completed, 'green', 'check'], ['In progress', T.inProgress, 'blue', 'activity'], ['Pending (not started)', T.notStarted, 'amber', 'clock'], ['In review / revision', T.review + T.revision, 'violet', 'eye'], ['Overdue', T.overdue, 'red', 'alert']]
          .map(([l, v, c, ic]) => `<div class="card snap-stat ${c}"><div class="ss-ic">${icon(ic)}</div><b data-count="${v}">${v}</b><span>${l}</span></div>`).join('')}
      </div>

      <div class="grid g-3" style="margin-top:18px">
        <div class="card"><div class="card-h"><div><h2>Attendance</h2><div class="muted">${A ? fmtMonth(s.month) : 'Private'}</div></div>${A ? `<div class="row" style="gap:4px"><a class="btn xs" href="#/worklog?emp=${e.id}&month=${s.month}">Work log</a><a class="btn xs" href="#/attendance?month=${s.month}&emp=${e.id}">Calendar</a></div>` : ''}</div>
          ${!A ? lockedState('Attendance is visible only to the employee and the Lead.') : !A.marked ? `<div class="empty" style="padding:16px">${icon('clock')}<div class="small">No attendance recorded for ${fmtMonth(s.month)}.</div>${months.length ? `<div class="row wrap" style="gap:6px;justify-content:center;margin-top:8px">${months.slice(0, 4).map(m => `<button class="btn xs" data-month="${m}">${fmtMonth(m)}</button>`).join('')}</div>` : ''}</div>`
          : `<div class="att-hero six"><div><b>${A.shifts}</b><span>Total shifts</span></div><div class="g"><b>${fmtN(A.totalHours)}</b><span>Shift hours</span></div><div class="ot"><b>${fmtN(A.otHours)}</b><span>OT hours</span></div>
              <div class="cl"><b>${fmtN(A.clientHours)}</b><span>Client hours</span></div><div class="in"><b>${fmtN(A.internalHours)}</b><span>Internal hours</span></div><div class="dy"><b>${fmtN(A.days)}</b><span>Attendance days</span></div></div>
            ${Object.values(A.shiftTypes || {}).some(Boolean) ? `<div class="shift-bar" style="margin:4px 0 8px">${Object.entries(A.shiftTypes).filter(([, v]) => v).map(([k, v]) => `<span style="flex:${v};background:${SHIFT_COLOR[k]}" title="${esc(k)}: ${v}"></span>`).join('')}</div>
              <div class="row wrap" style="gap:6px;margin-bottom:10px">${Object.entries(A.shiftTypes).filter(([, v]) => v).map(([k, v]) => `${shiftBadge(k)}<b class="small" style="margin-right:6px">${v}</b>`).join('')}</div>` : ''}
            <div class="grid g-3 att-mini">${[['Present', A.present, 'green'], ['Half day', A.halfDay, 'amber'], ['WFH', A.wfh, 'blue'], ['Leave', A.leave, 'violet'], ['Absent', A.absent, 'red'], ['Submitted', A.submitted ?? 0, '']].map(([l, v, c]) => `<div class="stat-mini ${c}"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
            <div style="margin-top:12px"><div class="row between small"><span class="muted">Attendance rate (${A.marked} days marked)</span><b>${A.percentage ?? '—'}%</b></div><div style="margin-top:6px">${progress(A.percentage || 0, 'green')}</div></div>`}
        </div>

        <div class="card"><div class="card-h"><div><h2>Targets</h2><div class="muted">${K ? `Marketing KPIs · ${fmtMonth(s.month)}` : 'Private'}</div></div>${K ? `<a class="btn xs" href="#/${s.access.lead ? 'performance' : `employees/${e.id}?tab=performance`}">Scorecard</a>` : ''}</div>
          ${!K ? lockedState('Targets are visible only to the employee and the Lead.') : !K.items.length ? emptyState('No targets set yet', 'target')
          : `<div class="row" style="gap:14px;margin-bottom:10px"><div class="kpi-ring sm-ring">${ringSvg(K.total)}<div><b>${K.total == null ? '—' : K.total + '%'}</b><span>weighted</span></div></div><div class="small muted">${K.scored} of ${K.items.length} KPIs scored this month${K.total == null && s.access.lead ? '<br>Enter scores on the Performance page.' : ''}</div></div>
            <div class="snap-kpis">${K.items.map(k => `<div class="snap-kpi"><div class="row between"><span class="small strong ellipsis" title="${esc(k.name)}">${esc(k.name)}</span><span class="tiny muted nowrap">${k.weight}%</span></div>
              <div class="row between tiny muted"><span class="ellipsis" title="${esc(k.target || '')}">Target: ${esc(k.target || '—')}</span><b style="color:${COL[tone(k.score)]}">${k.score == null ? '—' : k.score + '%'}</b></div>
              <div class="progress thin"><span style="width:${k.score || 0}%;background:${COL[tone(k.score)]}"></span></div></div>`).join('')}</div>`}
        </div>

        <div class="card"><div class="card-h"><div><h2>Work status</h2><div class="muted">All assigned tasks</div></div></div>
          <div id="snapDonut"></div>
          <div class="grid g-2" style="gap:8px;margin-top:12px"><div class="stat-mini green"><b>${T.completedThisMonth}</b><span>Completed in ${fmtMonth(s.month).split(' ')[0]}</span></div><div class="stat-mini blue"><b>${T.onTimeRate}%</b><span>On-time rate</span></div>
            <div class="stat-mini"><b>${s.content.published}</b><span>Content published</span></div><div class="stat-mini"><b>${s.projects.active}</b><span>Active projects</span></div></div>
        </div>
      </div>

      <div class="grid g-3" style="margin-top:18px">
        <div class="card"><div class="card-h"><div><h2>Upcoming deadlines</h2><div class="muted">${T.pending} open tasks</div></div></div>${taskList(T.deadlines, 'No open tasks with a deadline.', 'due')}</div>
        <div class="card"><div class="card-h"><div><h2>Working on now</h2><div class="muted">In progress, review or revision</div></div></div>${taskList(T.working, 'Nothing in progress right now.', 'status')}
          ${T.notStartedList.length ? `<div class="tiny muted" style="margin:12px 0 2px;text-transform:uppercase;letter-spacing:.05em">Pending – not started</div>${taskList(T.notStartedList, '', 'status')}` : ''}</div>
        <div class="card"><div class="card-h"><div><h2>Recently completed</h2><div class="muted">${T.completed} completed in total</div></div><a class="btn xs" href="#/employees/${e.id}?tab=tasks">All tasks</a></div>${taskList(T.recent, 'No completed tasks yet.', 'done')}</div>
      </div>

      ${s.worklog ? `<div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Daily work log</h2><div class="muted">Latest entries – what was done, submitted files, folders and Drive links</div></div><a class="btn sm primary" href="#/worklog?emp=${e.id}&month=${s.month}">${icon('list')} Open work log</a></div>
        ${s.worklog.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Work done</th><th>Hours</th><th>Status</th><th>Submitted file</th><th>Folder</th><th>Drive</th></tr></thead><tbody>${s.worklog.map(l => `<tr>
          <td class="nowrap small">${fmtDate(l.date)}</td><td class="small strong" style="white-space:pre-line">${esc(l.description)}${l.client ? `<div class="tiny muted">${esc(l.client)}</div>` : ''}</td>
          <td class="small nowrap"><span class="ht ${l.hour_type === 'Client' ? 'c' : 'i'}">${esc(l.hour_type)}</span>${l.hours != null ? ` ${fmtN(l.hours)} h` : ''}</td>
          <td>${badge(l.status, { Completed: 'green', 'In Progress': 'blue', 'On Hold': 'amber' }[l.status] || 'grey', true)}${l.submitted ? ` <span class="badge b-green">${icon('upload')}</span>` : ''}</td>
          <td class="small">${esc(l.output || '—')}</td><td class="small">${esc(l.folder || '—')}</td>
          <td>${l.drive_link ? `<a class="drive-btn" href="${esc(l.drive_link)}" target="_blank" rel="noopener noreferrer">${icon('link')} Open</a>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No work logged yet', 'list')}</div>` : ''}

      <div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Projects</h2><div class="muted">${s.projects.total} projects · ${s.projects.active} active · ${s.projects.completed} completed</div></div></div>
        ${s.projects.list.length ? `<div class="grid g-3" style="gap:12px">${s.projects.list.map(p => `<a class="snap-proj" href="#/projects/${p.id}"><div class="row between"><b class="small ellipsis">${esc(p.name)}</b>${badge(p.status, PROJECT_COLOR[p.status], true)}</div>
          <div class="row" style="margin-top:8px"><div style="flex:1">${progress(p.progress)}</div><span class="small strong">${p.progress}%</span></div><div class="tiny muted" style="margin-top:6px">${p.deadline ? 'Deadline ' + fmtDate(p.deadline) : 'No deadline'}</div></a>`).join('')}</div>` : emptyState('Not part of any project yet', 'folder')}</div>
    </div>`;

    const parts = [['Completed', T.completed, '#12A150'], ['In progress', T.inProgress, '#4353FF'], ['Review / revision', T.review + T.revision, '#7C3AED'], ['Not started', T.notStarted, '#F59E0B']].filter(x => x[1]);
    donut(qs('#snapDonut', out), { items: parts.map(([label, value, color]) => ({ label, value, color })), size: 170, thickness: 22, center: `${T.total ? Math.round(T.completed / T.total * 100) : 0}%`, sub: 'completed' });
    qs('#snapDonut', out).insertAdjacentHTML('beforeend', `<div class="row wrap" style="gap:10px;justify-content:center;margin-top:8px">${parts.map(([l, v, c]) => `<span class="tiny row" style="gap:5px"><span style="width:9px;height:9px;border-radius:3px;background:${c}"></span>${l} <b>${v}</b></span>`).join('')}</div>`);
    qs('#snapClose', out).onclick = () => reset();
    qs('#snapMonth', out) && (qs('#snapMonth', out).onchange = (ev) => { if (ev.target.value) { month = ev.target.value; show(current, true); } });
    qsa('[data-month]', out).forEach(b => b.onclick = () => { month = b.dataset.month; show(current, true); });
    qsa('[data-task]', out).forEach(r => r.onclick = () => openTask(r.dataset.task, () => show(current, true)));
  }

  if (initial?.emp && store.emp(initial.emp)) show(Number(initial.emp), !!month);
}

function ringSvg(v) {
  const r = 30, C = 2 * Math.PI * r, len = v == null ? 0 : C * Math.min(100, v) / 100;
  return `<svg viewBox="0 0 76 76"><circle r="${r}" cx="38" cy="38" fill="none" stroke="#EEF0F5" stroke-width="8"/><circle r="${r}" cx="38" cy="38" fill="none" stroke="${COL[tone(v)]}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${len} ${C}" transform="rotate(-90 38 38)"><animate attributeName="stroke-dasharray" from="0 ${C}" to="${len} ${C}" dur="1s" fill="freeze"/></circle></svg>`;
}
