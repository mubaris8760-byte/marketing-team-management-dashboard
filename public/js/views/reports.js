import { api, esc, icon, qs, qsa, fmtMonth, fmtShort, avatar, progress, kpi, animateCounts, exportExcel, printPDF, STATUS_COLOR, STAGE_HEX, PROJECT_COLOR, badge } from '../ui.js';
import { barChart, lineChart, donut, hbars, legend, SERIES } from '../charts.js';
import { channelAnalytics } from './channels.js';

const STATUS_HEX = { 'Not Started': '#C3C7D4', 'In Progress': '#4353FF', 'Pending Review': '#7C3AED', 'Revision Required': '#F59E0B', 'Completed': '#12A150' };

export default async function ({ el, store, query }) {
  let months = Number(query.months) || 6;
  async function draw() {
    const r = await api('/reports?months=' + months);
    const colors = r.members.map((_, i) => SERIES[i === 1 ? 4 : i]);
    const totalTasks = r.statusDist.reduce((a, x) => a + x.n, 0); const done = r.statusDist.find(x => x.status === 'Completed')?.n || 0;
    const projDone = r.projects.filter(p => p.status === 'Completed').length;
    const published = r.contentByPlatform.reduce((a, x) => a + x.published, 0);
    const att = r.members.flatMap(m => m.attendance || []).filter(x => x != null); const attAvg = att.length ? Math.round(att.reduce((a, b) => a + b, 0) / att.length) : null;
    el.innerHTML = `
    <div class="toolbar"><div style="flex:1"><h2>Department reports & analytics</h2><div class="muted small">Interactive charts – hover for details. Export as Excel or print to PDF.</div></div>
      <div class="seg">${[3, 6, 12].map(n => `<button class="${months === n ? 'on' : ''}" data-m="${n}">${n} months</button>`).join('')}</div>
      <button class="btn sm" id="xls">${icon('download')} Excel</button><button class="btn sm primary" id="pdf">${icon('printer')} PDF</button></div>
    <div id="chBox" style="margin-bottom:18px"></div>
    <div class="grid g-4">
      ${kpi({ label: 'Task completion rate', value: (totalTasks ? Math.round(done / totalTasks * 100) : 0) + '%', icon: 'checkSquare', foot: `${done} of ${totalTasks} tasks`, variant: 'primary' })}
      ${kpi({ label: 'Project completion rate', value: (r.projects.length ? Math.round(projDone / r.projects.length * 100) : 0) + '%', icon: 'folder', foot: `${projDone} of ${r.projects.length} projects` })}
      ${kpi({ label: 'Content published', value: published, icon: 'megaphone', foot: 'All platforms' })}
      ${kpi({ label: 'Avg attendance', value: attAvg == null ? '—' : attAvg + '%', icon: 'clock', foot: store.isLead ? 'Across the team' : 'Your attendance' })}
    </div>
    <div class="grid g-2" style="margin-top:18px">
      <div class="card"><div class="card-h"><div><h2>Individual productivity</h2><div class="muted">Tasks completed per member per month</div></div>${legend(r.members.map((m, i) => [m.full_name, colors[i]]))}</div><div id="c1"></div></div>
      <div class="card"><div class="card-h"><div><h2>Department productivity</h2><div class="muted">Monthly task completion vs. tasks due</div></div>${legend([['Completed', '#4353FF'], ['Due', '#C7CBF8'], ['Published content', '#12A150']])}</div><div id="c2"></div></div>
      <div class="card"><div class="card-h"><div><h2>Weekly progress</h2><div class="muted">Last 8 weeks – tasks created vs completed</div></div>${legend([['Completed', '#4353FF'], ['Created', '#F59E0B']])}</div><div id="c3"></div></div>
      <div class="card"><div class="card-h"><div><h2>Quarterly comparison</h2><div class="muted">Tasks completed and content published</div></div>${legend([['Tasks completed', '#4353FF'], ['Published', '#12A150']])}</div><div id="c4"></div></div>
    </div>
    <div class="grid g-3" style="margin-top:18px">
      <div class="card"><div class="card-h"><div><h2>Task distribution</h2><div class="muted">By status</div></div></div><div id="c5"></div><div style="margin-top:12px">${legend(r.statusDist.map(s => [`${s.status} (${s.n})`, STATUS_HEX[s.status]]))}</div></div>
      <div class="card"><div class="card-h"><div><h2>Workload distribution</h2><div class="muted">Open vs completed per member</div></div></div><div id="c6"></div></div>
      <div class="card"><div class="card-h"><div><h2>Content publishing</h2><div class="muted">Published / planned by platform</div></div></div><div id="c7"></div></div>
    </div>
    <div class="grid g-2" style="margin-top:18px">
      <div class="card"><div class="card-h"><div><h2>Campaign performance</h2><div class="muted">Progress, tasks and content per project</div></div></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Campaign / project</th><th>Status</th><th>Tasks</th><th>Content</th><th>Progress</th></tr></thead><tbody>
        ${r.campaigns.map(c => `<tr><td><b>${esc(c.name)}</b></td><td>${badge(c.status, PROJECT_COLOR[c.status], true)}</td><td>${c.tasks_done}/${c.tasks}</td><td>${c.content_published}/${c.content_total}</td><td style="min-width:120px"><div class="row">${progress(c.progress)}<b class="small">${c.progress}%</b></div></td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><div class="card-h"><div><h2>Activities by category</h2><div class="muted">Task volume per marketing activity</div></div></div><div id="c8"></div></div>
    </div>
    ${r.members.some(m => m.attendance) ? `<div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Attendance report</h2><div class="muted">Monthly attendance %</div></div>${legend(r.members.filter(m => m.attendance).map((m, i) => [m.full_name, colors[r.members.indexOf(m)]]))}</div><div id="c9"></div></div>` : ''}`;

    animateCounts(el);
    channelAnalytics(qs('#chBox', el), { lead: store.isLead });
    const L = r.months.map(m => fmtMonth(m));
    lineChart(qs('#c1', el), { labels: L, series: r.members.map((m, i) => ({ name: m.full_name, color: colors[i], values: m.monthly.map(x => x.completed) })), area: false });
    barChart(qs('#c2', el), { labels: L, series: [{ name: 'Due', color: '#C7CBF8', values: r.department.map(x => x.due) }, { name: 'Completed', color: '#4353FF', values: r.department.map(x => x.completed) }, { name: 'Published', color: '#12A150', values: r.department.map(x => x.published) }] });
    lineChart(qs('#c3', el), { labels: r.weekly.map(w => fmtShort(w.start)), series: [{ name: 'Completed', color: '#4353FF', values: r.weekly.map(w => w.completed) }, { name: 'Created', color: '#F59E0B', values: r.weekly.map(w => w.created) }] });
    barChart(qs('#c4', el), { labels: r.quarterly.map(q => q.quarter), series: [{ name: 'Tasks completed', color: '#4353FF', values: r.quarterly.map(q => q.completed) }, { name: 'Published', color: '#12A150', values: r.quarterly.map(q => q.published) }] });
    donut(qs('#c5', el), { items: r.statusDist.map(s => ({ label: s.status, value: s.n, color: STATUS_HEX[s.status] })), center: totalTasks, sub: 'tasks' });
    barChart(qs('#c6', el), { labels: r.members.map(m => m.full_name.split(' ')[0]), series: [{ name: 'Completed', color: '#12A150', values: r.members.map(m => m.stats.completed) }, { name: 'Open', color: '#F59E0B', values: r.members.map(m => m.stats.pending) }], stacked: true, height: 260 });
    hbars(qs('#c7', el), { items: r.contentByPlatform.map(p => ({ label: p.platform, value: p.total, sub: `${p.published} published / ${p.total}`, color: '#4353FF' })) });
    hbars(qs('#c8', el), { items: r.categories.map(c => ({ label: c.name, value: c.total, sub: `${c.done}/${c.total} done`, color: c.color })) });
    qs('#c9', el) && lineChart(qs('#c9', el), { labels: L, series: r.members.filter(m => m.attendance).map(m => ({ name: m.full_name, color: colors[r.members.indexOf(m)], values: m.attendance })), area: false, unit: '%', max: 100, height: 200 });

    qsa('[data-m]', el).forEach(b => b.onclick = () => { months = Number(b.dataset.m); draw(); });
    qs('#pdf', el).onclick = () => printPDF(`Marketing Department report – last ${months} months`);
    qs('#xls', el).onclick = () => exportExcel(`department-report-${months}m`, [
      { name: 'Members', header: ['Employee', 'Employee ID', 'Designation', 'Grade', 'Assigned', 'Completed', 'Pending', 'Overdue', 'On-time %', 'Productivity %', 'Published', 'Projects', 'Revisions'], rows: r.members.map(m => { const s = m.stats; return [m.full_name, m.emp_code, m.designation, m.grade, s.assigned, s.completed, s.pending, s.overdue, s.onTimeRate, s.productivity, s.published, s.projects, s.revisions]; }) },
      { name: 'Monthly', header: ['Month', 'Tasks due', 'Tasks completed', 'Tasks created', 'Content published'], rows: r.department.map(d => [d.month, d.due, d.completed, d.created, d.published]) },
      { name: 'Quarterly', header: ['Quarter', 'Tasks completed', 'Content published'], rows: r.quarterly.map(q => [q.quarter, q.completed, q.published]) },
      { name: 'Weekly', header: ['Week start', 'Week end', 'Created', 'Completed'], rows: r.weekly.map(w => [w.start, w.end, w.created, w.completed]) },
      { name: 'Campaigns', header: ['Project', 'Status', 'Progress %', 'Tasks', 'Tasks done', 'Content', 'Published'], rows: r.campaigns.map(c => [c.name, c.status, c.progress, c.tasks, c.tasks_done, c.content_total, c.content_published]) },
      { name: 'Content', header: ['Platform', 'Total', 'Published'], rows: r.contentByPlatform.map(p => [p.platform, p.total, p.published]) },
      ...(r.members.some(m => m.attendance) ? [{ name: 'Attendance %', header: ['Employee', ...r.months], rows: r.members.filter(m => m.attendance).map(m => [m.full_name, ...m.attendance.map(x => x ?? '')]) }] : []),
    ]);
  }
  await draw();
}
