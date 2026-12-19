import { api, esc, icon, qs, qsa, formModal, toast, fail, confirmDialog, lockedState, badge, timeAgo } from '../ui.js';

export default async function ({ el, store, route }) {
  const lead = store.isLead;
  if (!lead) {
    el.innerHTML = `<div class="grid g-2"><div class="card"><h2>My account</h2><dl class="dl" style="margin-top:14px"><div><dt>Name</dt><dd>${esc(store.me.display_name)}</dd></div><div><dt>Username</dt><dd>${esc(store.me.username)}</dd></div><div><dt>Role</dt><dd>Team Member</dd></div><div><dt>Salary access</dt><dd>Own records only</dd></div></dl>
      <div class="row" style="margin-top:18px">${store.me.employee_id ? `<a class="btn" href="#/employees/${store.me.employee_id}">${icon('user')} My profile</a>` : ''}</div></div>
      <div class="card">${lockedState('Department settings, user accounts and backups are managed by the Department Lead.')}</div></div>`;
    return;
  }
  const [users, backups] = await Promise.all([api('/users'), api('/backups')]);
  el.innerHTML = `<div class="grid g-2">
    <div class="card"><div class="card-h"><div><h2>Department settings</h2><div class="muted">Used for attendance and branding</div></div></div>
      <form class="form-grid" id="sf"><div class="field full"><label>Department name</label><input class="input" name="department_name" value="${esc(store.settings.department_name || '')}"></div>
        <div class="field"><label>Work start time</label><input class="input" type="time" name="work_start" value="${esc(store.settings.work_start || '09:30')}"></div>
        <div class="field"><label>Late grace period (minutes)</label><input class="input" type="number" min="0" name="late_grace_minutes" value="${esc(store.settings.late_grace_minutes || '10')}"></div>
        <div class="full"><button class="btn primary">${icon('check')} Save settings</button></div></form></div>
    <div class="card"><div class="card-h"><div><h2>Roles & permissions</h2><div class="muted">Role-based access with separate salary permission</div></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Capability</th><th>Lead</th><th>Member</th></tr></thead><tbody>
      ${[['Department dashboard & all projects', '✓', 'View'], ['Create & assign tasks to anyone', '✓', 'Own tasks'], ['Update task progress, comment, upload', '✓', 'Own tasks'], ['Approve tasks / request revisions', '✓', '—'], ['Approve content', '✓', 'Submit for review'], ['Employee profiles (personal data)', 'All', 'Own only'], ['Attendance', 'Mark & view all', 'Own (check-in/out)'], ['Performance feedback', 'Write', 'View own'], ['Grades & promotions', 'Manage', 'View own'], ['Salary & payroll', 'Only if salary-authorized', 'View own']].map(r => `<tr><td>${r[0]}</td><td><b>${r[1]}</b></td><td class="muted">${r[2]}</td></tr>`).join('')}</tbody></table></div></div>
  </div>
  <div class="card" style="margin-top:18px"><div class="card-h"><div><h2>User accounts</h2><div class="muted">Salary authorization is granted separately from the server (see README – <code>node manage.js salary-access</code>)</div></div></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>User</th><th>Username</th><th>Role</th><th>Employee ID</th><th>Salary access</th><th>Status</th><th></th></tr></thead><tbody>
    ${users.map(u => `<tr><td><b>${esc(u.display_name)}</b><div class="tiny muted">${esc(u.designation || '')}</div></td><td>${esc(u.username)}</td><td>${u.role === 'lead' ? badge('Department Lead', 'dark') : badge('Team Member', 'blue')}</td><td>${esc(u.emp_code || '—')}</td><td>${u.perm_salary ? badge('Authorized', 'green', true) : badge('Own only', 'grey')}</td><td>${u.active ? badge('Active', 'green', true) : badge('Disabled', 'grey')}</td><td><button class="btn xs" data-reset="${u.id}">${icon('lock')} Reset password</button></td></tr>`).join('')}</tbody></table></div></div>
  <div class="grid g-2" style="margin-top:18px">
    <div class="card"><div class="card-h"><div><h2>Backup & recovery</h2><div class="muted">Automatic daily backups · last 30 kept on the server</div></div><button class="btn primary sm" id="bk">${icon('database')} Back up now</button></div>
      <div style="max-height:280px;overflow:auto">${backups.map(b => `<div class="row between" style="padding:8px 0;border-bottom:1px dashed var(--border)"><span class="small">${icon('database')} ${esc(b.name)}</span><span class="row"><span class="tiny muted">${(b.size / 1024).toFixed(0)} KB</span><a class="btn xs" href="/api/backups/${encodeURIComponent(b.name)}">${icon('download')}</a></span></div>`).join('') || '<div class="muted small">No backups yet.</div>'}</div>
      <div class="alert info" style="margin-top:12px">${icon('info')}<div class="small">To restore: stop the server and run <code>node manage.js restore &lt;backup-file&gt;</code>. The current database is backed up first.</div></div></div>
    <div class="card"><div class="card-h"><div><h2>Demonstration data</h2><div class="muted">Sample projects, tasks, content and the welcome announcement</div></div></div>
      <p class="small muted">The three employee profiles, lead account, grades and categories are real records and are not affected. No personal details, salaries or attendance were invented.</p>
      <button class="btn danger" id="demo">${icon('trash')} Remove demo work items</button></div>
  </div>`;
  qs('#sf', el).onsubmit = async (e) => { e.preventDefault(); try { await api('/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); await store.refresh(); toast('Settings saved'); } catch (x) { fail(x); } };
  qs('#bk', el).onclick = async () => { try { await api('/backups', { method: 'POST', body: {} }); toast('Backup created'); route(); } catch (x) { fail(x); } };
  qs('#demo', el).onclick = async () => { if (!await confirmDialog('Remove all demonstration projects, tasks, content and announcements?', { ok: 'Remove demo data' })) return; try { await api('/demo/clear', { method: 'POST', body: {} }); await store.refresh(); toast('Demo data removed'); route(); } catch (x) { fail(x); } };
  qsa('[data-reset]', el).forEach(b => b.onclick = () => formModal({ title: 'Reset password', size: 'narrow', fields: [{ name: 'password', label: 'Temporary password', required: true, full: true, hint: 'The user must change it at next sign-in.' }], onSubmit: async (v) => { await api(`/users/${b.dataset.reset}/reset`, { method: 'POST', body: v }); toast('Password reset'); } }));
}
