import { api, esc, icon, kpi, avatar, gradeBadge, progress, badge, statusBadge, priorityBadge, dueLabel, timeAgo, qs, qsa, animateCounts, PROJECT_COLOR, emptyState, toast, fail } from '../ui.js';
import { barChart, rings, legend } from '../charts.js';
import { openTask, openTaskForm } from './shared.js';
import { lookupHTML, mountLookup } from './snapshot.js';
import { channelAnalytics } from './channels.js';

export default async function ({ el, store, route, query = {} }) {
  const [d, rep, todayAtt] = await Promise.all([api('/dashboard'), api('/reports?months=6'), api('/attendance/today')]);
  const k = d.kpis; const lead = store.isLead; const me = store.me;
  const leadUser = store.users.find(u => u.role === 'lead');
  const attPct = k.attendanceToday.total ? Math.round(k.attendanceToday.present / k.attendanceToday.total * 100) : 0;

  el.innerHTML = `
  ${me.employee_id ? `<div class="card row between wrap" style="margin-bottom:18px;padding:14px 20px">
     <div class="row">${icon('clock')}<div><b>Today’s attendance</b><div class="small muted">${todayAtt ? `${esc(todayAtt.status)} · in ${esc(todayAtt.check_in || '—')} · out ${esc(todayAtt.check_out || '—')}` : 'You have not checked in yet.'}</div></div></div>
     <div class="row">${!todayAtt?.check_in ? `<button class="btn primary sm" data-check="in">${icon('login')} Check in</button><button class="btn sm" data-check="wfh">Check in (WFH)</button>` : !todayAtt.check_out ? `<button class="btn sm" data-check="out">${icon('logout')} Check out</button>` : badge('Day complete', 'green', true)}</div></div>` : ''}
  <div class="grid g-6">
    ${kpi({ label: 'Total Team Members', value: k.members, icon: 'users', foot: '+ 1 Department Lead', variant: 'primary', href: '#/employees' })}
    ${kpi({ label: 'Active Projects', value: k.activeProjects, icon: 'folder', foot: `${k.completedProjects} completed · ${k.totalProjects} total`, href: '#/projects' })}
    ${kpi({ label: lead ? 'Total Tasks' : 'My Tasks', value: k.totalTasks, icon: 'checkSquare', foot: `${k.completedTasks} completed`, href: '#/tasks' })}
    ${kpi({ label: 'Pending Tasks', value: k.pendingTasks, icon: 'layers', foot: 'Not yet completed', href: '#/tasks' })}
    ${kpi({ label: 'Overdue Tasks', value: k.overdueTasks, icon: 'alert', foot: k.overdueTasks ? '<span style="color:var(--danger);font-weight:600">Needs attention</span>' : 'All on track', href: '#/tasks?filter=overdue' })}
    ${kpi({ label: 'Upcoming Deadlines', value: k.upcoming, icon: 'calendar', foot: 'Due in the next 7 days', href: '#/tasks?filter=upcoming' })}
  </div>
  <div id="chDash"></div>
  ${lookupHTML(store)}

  <div class="grid g-main" style="margin-top:18px">
    <div class="card">
      <div class="card-h"><div><h2>Department productivity</h2><div class="muted">Tasks completed vs. tasks due, last 6 months</div></div>
        ${legend([['Due', '#C7CBF8'], ['Completed', '#4353FF']])}</div>
      <div id="prodChart"></div>
    </div>
    <div class="card">
      <div class="card-h"><div><h2>Department health</h2><div class="muted">This month at a glance</div></div></div>
      <div id="healthRings"></div>
      <div style="margin-top:14px" class="stack">
        ${[['Monthly performance', k.monthPerformance, '#4353FF', 'Tasks due/completed this month'], ['Overall project progress', k.overallProgress, '#7C3AED', 'Average across active projects'], ["Today's attendance", attPct, '#12A150', `${k.attendanceToday.present}/${k.attendanceToday.total} present · ${k.attendanceToday.marked} marked`]]
          .map(([l, v, c, s]) => `<div class="row between"><div class="row"><span style="width:10px;height:10px;border-radius:3px;background:${c}"></span><div><div class="strong small">${l}</div><div class="tiny muted">${s}</div></div></div><b>${v}%</b></div>`).join('')}
      </div>
    </div>
  </div>

  <div class="card" style="margin-top:18px">
    <div class="card-h"><div><h2>Team</h2><div class="muted">Lead and team members · workload & productivity</div></div><a class="btn sm" href="#/employees">View directory ${icon('chevR')}</a></div>
    <div class="card lead-banner" style="margin-bottom:14px;padding:16px 18px">${avatar(leadUser?.display_name, leadUser?.photo, 'lg')}
      <div style="flex:1"><div class="row"><h2 style="color:#fff">${esc(leadUser?.display_name)}</h2><span class="badge" style="background:rgba(255,255,255,.18);color:#fff">${icon('crown')} Team Lead</span></div><div class="muted">${esc(leadUser?.designation || '')} · Department Administrator</div></div>
      <div class="row" style="gap:24px;color:#fff"><div><b style="font-size:20px">${k.activeProjects}</b><div class="tiny muted">Active projects</div></div><div><b style="font-size:20px">${k.pendingTasks}</b><div class="tiny muted">Open tasks</div></div></div></div>
    <div class="grid g-3">${d.team.map(e => memberCard(e, store)).join('')}</div>
  </div>

  <div class="grid g-3" style="margin-top:18px">
    <div class="card span-2">
      <div class="card-h"><div><h2>Projects</h2><div class="muted">Progress across department projects</div></div><a class="btn sm" href="#/projects">All projects</a></div>
      ${d.projects.length ? d.projects.map(p => `<a href="#/projects/${p.id}" class="row" style="padding:10px 0;border-bottom:1px dashed var(--border);color:inherit;gap:14px">
        <div style="flex:1;min-width:0"><div class="row between"><b class="ellipsis">${esc(p.name)}</b>${badge(p.status, PROJECT_COLOR[p.status], true)}</div>
        <div class="row" style="margin-top:6px"><div style="flex:1">${progress(p.progress)}</div><span class="small strong" style="width:40px;text-align:right">${p.progress}%</span></div></div>
        <span class="small muted nowrap" style="width:90px;text-align:right">${p.deadline ? dueLabel(p.deadline, p.status === 'Completed') : '—'}</span></a>`).join('') : emptyState('No projects yet', 'folder')}
    </div>
    <div class="card">
      <div class="card-h"><div><h2>Upcoming deadlines</h2><div class="muted">${lead ? 'Department-wide' : 'Your tasks'}</div></div>${lead ? `<button class="btn primary sm" id="newTask">${icon('plus')} Task</button>` : ''}</div>
      ${d.deadlines.length ? d.deadlines.map(t => `<div class="row between" style="padding:9px 0;border-bottom:1px dashed var(--border);cursor:pointer" data-task="${t.id}"><div style="min-width:0"><div class="strong small ellipsis">${esc(t.title)}</div><div class="tiny muted">${esc(t.assignee || 'Unassigned')} · ${esc(t.status)}</div></div><div class="small nowrap">${dueLabel(t.due_date)}</div></div>`).join('') : emptyState('No open deadlines', 'calendar')}
    </div>
  </div>

  <div class="grid g-2" style="margin-top:18px">
    <div class="card"><div class="card-h"><div><h2>Recent activity</h2><div class="muted">Who created, assigned, approved or completed work</div></div><a class="btn sm" href="#/communication?tab=activity">History</a></div>
      ${d.activity.map(a => `<div class="feed-item">${avatar(a.display_name || 'System', null, 'sm')}<div><div class="small"><b>${esc(a.display_name || 'System')}</b> ${esc(a.summary)}</div><div class="when">${timeAgo(a.created_at)}</div></div></div>`).join('') || emptyState('No activity yet', 'activity')}</div>
    <div class="card"><div class="card-h"><div><h2>Announcements</h2><div class="muted">From the department</div></div><a class="btn sm" href="#/communication">Open</a></div>
      ${d.announcements.map(a => `<div style="padding:12px;border-radius:12px;background:var(--surface-2);margin-bottom:10px">${a.pinned ? `<span class="badge b-blue" style="margin-bottom:6px">${icon('pin')} Pinned</span>` : ''}<div class="strong">${esc(a.title)}</div><div class="small muted" style="margin-top:2px">${esc(a.body || '')}</div><div class="tiny muted" style="margin-top:6px">${esc(a.display_name)} · ${timeAgo(a.created_at)}</div></div>`).join('') || emptyState('No announcements', 'megaphone')}</div>
  </div>`;

  animateCounts(el);
  channelAnalytics(qs('#chDash', el), { lead, compact: true }).catch(() => {});
  mountLookup(el, store, { emp: query.emp, month: /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : null });
  barChart(qs('#prodChart', el), { labels: rep.department.map(m => new Date(m.month + '-01').toLocaleDateString(undefined, { month: 'short' })), series: [{ name: 'Due', color: '#C7CBF8', values: rep.department.map(m => m.due) }, { name: 'Completed', color: '#4353FF', values: rep.department.map(m => m.completed) }] });
  rings(qs('#healthRings', el), { items: [{ label: 'Monthly performance', value: k.monthPerformance, color: '#4353FF' }, { label: 'Project progress', value: k.overallProgress, color: '#7C3AED' }, { label: 'Attendance today', value: attPct, color: '#12A150' }], center: k.monthPerformance + '%', sub: 'Performance', size: 200 });

  const reload = () => route();
  qsa('[data-href]', el).forEach(c => c.onclick = () => location.hash = c.dataset.href.slice(1));
  qsa('[data-task]', el).forEach(r => r.onclick = () => openTask(r.dataset.task, reload));
  qsa('[data-emp]', el).forEach(r => r.onclick = () => location.hash = `/employees/${r.dataset.emp}`);
  qs('#newTask', el) && (qs('#newTask', el).onclick = () => openTaskForm(null, {}, reload));
  qsa('[data-check]', el).forEach(b => b.onclick = async () => { try { const t = b.dataset.check; const r = await api('/attendance/check', { method: 'POST', body: { type: t === 'out' ? 'out' : 'in', wfh: t === 'wfh' } }); toast(`${t === 'out' ? 'Checked out' : 'Checked in'} at ${r.time}`); reload(); } catch (e) { fail(e); } });
}

export function memberCard(e, store) {
  const s = e.stats; const wl = { High: 'red', Moderate: 'amber', Light: 'green' }[s.workload];
  return `<div class="card emp-card" data-emp="${e.id}" style="text-align:left;padding:18px">
    <div class="row">${avatar(e.full_name, e.photo, 'lg')}<div style="flex:1;min-width:0"><div class="row between"><h3 class="ellipsis">${esc(e.full_name)}</h3>${gradeBadge(e.grade)}</div>
      <div class="small muted">${esc(e.designation || '')} · ${esc(e.emp_code)}</div><div style="margin-top:4px">${badge(s.workload + ' workload', wl, true)}</div></div></div>
    <div class="meta" style="text-align:center"><div><b>${s.assigned}</b><span>Assigned</span></div><div><b style="color:var(--success)">${s.completed}</b><span>Completed</span></div><div><b style="color:var(--warning)">${s.pending}</b><span>Pending</span></div></div>
    <div style="margin-top:14px"><div class="row between small"><span class="muted">Productivity</span><b>${s.productivity}%</b></div><div style="margin-top:6px">${progress(s.productivity)}</div></div>
  </div>`;
}
