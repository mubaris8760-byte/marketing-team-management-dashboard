// App shell: auth, layout, router, notifications
import { api, esc, icon, avatar, qs, qsa, toast, fail, timeAgo, formModal, modal, pickFile, readFile } from './ui.js';
import { store } from './store.js';
import { startMotion, ringBell } from './motion.js';

const VIEWS = {
  dashboard: () => import('./views/dashboard.js'),
  employees: () => import('./views/employees.js'),
  profile: () => import('./views/profile.js'),
  tasks: () => import('./views/tasks.js'),
  worklog: () => import('./views/worklog.js'),
  projects: () => import('./views/projects.js'),
  activities: () => import('./views/activities.js'),
  calendar: () => import('./views/calendar.js'),
  attendance: () => import('./views/attendance.js'),
  performance: () => import('./views/performance.js'),
  payroll: () => import('./views/payroll.js'),
  promotions: () => import('./views/promotions.js'),
  reports: () => import('./views/reports.js'),
  communication: () => import('./views/communication.js'),
  settings: () => import('./views/settings.js'),
  import: () => import('./views/import.js'),
};
const NAV = [
  ['Main', [['dashboard', 'Dashboard', 'dashboard'], ['employees', 'Employee Management', 'users'], ['tasks', 'Task Management', 'checkSquare'], ['worklog', 'Daily Work Log', 'list'], ['projects', 'Projects', 'folder'], ['activities', 'Marketing Activities', 'megaphone'], ['calendar', 'Content Calendar', 'calendar']]],
  ['People', [['attendance', 'Attendance', 'clock'], ['performance', 'Performance', 'trending'], ['payroll', 'Salary & Payroll', 'wallet', 'salary'], ['promotions', 'Promotion & Grades', 'award']]],
  ['Insights', [['reports', 'Reports & Analytics', 'chart'], ['communication', 'Team Communication', 'message'], ['import', 'Excel & Sheets', 'sheet'], ['settings', 'Settings', 'settings']]],
];
const TITLES = { dashboard: 'Department Overview', employees: 'Employee Management', profile: 'Employee Profile', tasks: 'Task Management', worklog: 'Daily Work Log', projects: 'Projects', activities: 'Marketing Activities', calendar: 'Content Calendar', attendance: 'Attendance', performance: 'Performance', payroll: 'Salary & Payroll', promotions: 'Promotion & Grades', reports: 'Reports & Analytics', communication: 'Team Communication', settings: 'Settings', import: 'Excel & Google Sheets' };

const root = document.getElementById('app');

// ---------- login ----------
function renderLogin() {
  document.title = 'Sign in · Marketing Department';
  root.innerHTML = `<div class="login">
    <div class="login-art"><div class="brand" style="color:#fff">${brandLogo()}<div>MarketHub<small style="color:#9AA0BF">Marketing Department</small></div></div>
      <div><h1>Run the whole marketing department from one place.</h1><p>Projects, tasks, content approvals, attendance, performance and career growth – with role-based privacy for confidential HR data.</p></div>
      <div class="float-chips" aria-hidden="true">
        <div class="chip c1">${icon('checkSquare')} Reel approved <b>✓</b></div>
        <div class="chip c2">${icon('trending')} Productivity <b>+18%</b></div>
        <div class="chip c3">${icon('calendar')} 12 posts scheduled</div>
        <div class="chip c4">${icon('clock')} Attendance <b>96%</b></div>
        <div class="orbit"><span></span><span></span><span></span></div>
      </div>
      <div class="small" style="color:#8C92B4">Secure sign-in · Role-based access · Audit history</div></div>
    <div class="login-form"><form id="loginForm" autocomplete="on">
      <div class="brand" style="padding:0 0 20px">${brandLogo()}<div>MarketHub<small>Marketing Department</small></div></div>
      <h1 style="margin-bottom:4px">Welcome back</h1><p class="muted" style="margin-top:0">Sign in with your department account.</p>
      <div class="field" style="margin-top:20px"><label for="u">Username</label><input class="input" id="u" name="username" autocomplete="username" required></div>
      <div class="field" style="margin-top:14px"><label for="p">Password</label><input class="input" id="p" name="password" type="password" autocomplete="current-password" required></div>
      <div class="alert danger hidden" id="loginErr" style="margin-top:14px"></div>
      <button class="btn primary" style="width:100%;margin-top:18px;height:44px">${icon('login')} Sign in</button>
      <div class="muted small" style="margin-top:22px">First-time accounts</div>
      <div class="quick-users">${[['hisham', 'HISHAM SATHAR', 'Team Lead'], ['ahalya', 'AHALYA', 'Content Writer'], ['abhinand', 'ABHINAND', 'Graphic Designer'], ['mubaris', 'MUBARIS CK', 'Video Editor']].map(([u, n, d]) => `<button type="button" data-u="${u}">${avatar(n, null, 'xs')}<span><b>${esc(n)}</b><br><span class="muted">${d}</span></span></button>`).join('')}</div>
      <div class="muted tiny" style="margin-top:10px">Initial password: <code>Welcome@123</code> – you’ll be asked to change it.</div>
    </form></div></div>`;
  qsa('[data-u]').forEach(b => b.onclick = () => { qs('#u').value = b.dataset.u; qs('#p').focus(); });
  qs('#loginForm').onsubmit = async (e) => {
    e.preventDefault(); const err = qs('#loginErr'); err.classList.add('hidden');
    try { await api('/login', { method: 'POST', body: { username: qs('#u').value, password: qs('#p').value } }); await start(); }
    catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  };
}
const brandLogo = () => `<span class="brand-logo">${icon('megaphone')}</span>`;

// ---------- shell ----------
function renderShell() {
  const me = store.me; const lead = store.users.find(u => u.role === 'lead');
  root.innerHTML = `<div class="app">
    <aside class="sidebar" id="sidebar">
      <div class="brand">${brandLogo()}<div>MarketHub<small>${esc(store.settings.department_name || 'Marketing Department')}</small></div></div>
      <nav class="nav">${NAV.map(([g, items]) => `<div class="nav-group">${g}</div>` + items.map(([k, l, ic, flag]) => `<a href="#/${k === 'dashboard' ? '' : k}" data-nav="${k}">${icon(ic)}<span>${l}</span>${flag === 'salary' && !me.perm_salary ? `<span class="lock">${icon('lock')}</span>` : ''}</a>`).join('')).join('')}</nav>
      <div class="sidebar-card" style="margin-top:20px">
        <div class="tiny" style="text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Team Lead</div>
        <div class="lead-row">${avatar(lead?.display_name, lead?.photo, 'sm')}<div><div class="strong" style="font-size:13px">${esc(lead?.display_name || '—')}</div><div class="tiny">${esc(lead?.designation || '')}</div></div></div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-toggle" id="menuBtn" aria-label="Menu">${icon('menu')}</button>
        <div class="title"><h1 id="pageTitle"></h1><div class="muted" id="pageSub">${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div></div>
        <div class="spacer"></div>
        <div style="position:relative"><button class="icon-btn" id="bellBtn" aria-label="Notifications">${icon('bell')}<span class="dot ${store.unread ? '' : 'hidden'}" id="bellDot">${store.unread}</span></button><div id="notifMenu"></div></div>
        <div style="position:relative"><div class="user-chip" id="userChip">${avatar(me.display_name, me.photo, 'sm')}<div class="col" style="gap:0"><span class="strong">${esc(me.display_name)}</span><span class="tiny">${me.role === 'lead' ? 'Department Lead' : esc(me.designation || 'Team Member')}</span></div>${icon('chevD')}</div><div id="userMenu"></div></div>
      </header>
      <div class="print-title"></div>
      <main class="content" id="view"></main>
    </div></div>`;
  qs('#menuBtn').onclick = () => qs('#sidebar').classList.toggle('open');
  qs('#bellBtn').onclick = toggleNotifications;
  qs('#userChip').onclick = toggleUserMenu;
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#bellBtn, #notifMenu')) qs('#notifMenu') && (qs('#notifMenu').innerHTML = '');
    if (!e.target.closest('#userChip, #userMenu')) qs('#userMenu') && (qs('#userMenu').innerHTML = '');
    if (!e.target.closest('#sidebar, #menuBtn')) qs('#sidebar')?.classList.remove('open');
  });
}

async function toggleNotifications() {
  const box = qs('#notifMenu'); if (box.innerHTML) { box.innerHTML = ''; return; }
  const list = await api('/notifications').catch(() => []);
  const ic = { task: 'checkSquare', approval: 'thumbs', success: 'award', warning: 'alert', announcement: 'megaphone', info: 'bell' };
  box.innerHTML = `<div class="dropdown"><div class="row between" style="padding:14px 16px;border-bottom:1px solid var(--border)"><h3>Notifications</h3><button class="btn xs ghost" id="readAll">Mark all read</button></div>
    <div style="max-height:420px;overflow:auto">${list.length ? list.map(n => `<div class="notif ${n.read ? '' : 'unread'}" data-id="${n.id}" data-link="${esc(n.link || '')}"><span class="ic">${icon(ic[n.kind] || 'bell')}</span><div><div style="font-size:13px">${esc(n.body)}</div><div class="tiny muted">${timeAgo(n.created_at)}</div></div></div>`).join('') : '<div class="empty">You’re all caught up</div>'}</div></div>`;
  qs('#readAll', box).onclick = async () => { await api('/notifications/read', { method: 'POST', body: {} }); setUnread(0); box.innerHTML = ''; };
  qsa('.notif', box).forEach(n => n.onclick = async () => { await api('/notifications/read', { method: 'POST', body: { id: Number(n.dataset.id) } }); if (n.classList.contains('unread')) setUnread(store.unread - 1); box.innerHTML = ''; if (n.dataset.link) location.hash = n.dataset.link.slice(1); });
}
function setUnread(n) { if (n > store.unread) ringBell(); store.unread = Math.max(0, n); const d = qs('#bellDot'); if (d) { d.textContent = store.unread; d.classList.toggle('hidden', !store.unread); } }

function toggleUserMenu() {
  const box = qs('#userMenu'); if (box.innerHTML) { box.innerHTML = ''; return; }
  const me = store.me;
  box.innerHTML = `<div class="dropdown" style="min-width:240px;padding:6px">
    ${me.employee_id ? `<a class="notif" href="#/employees/${me.employee_id}">${icon('user')} My profile</a>` : ''}
    <div class="notif" id="mPhoto">${icon('camera')} Change photo</div>
    <div class="notif" id="mPw">${icon('lock')} Change password</div>
    <div class="notif" id="mOut" style="color:var(--danger)">${icon('logout')} Sign out</div></div>`;
  qs('#mPw').onclick = () => { box.innerHTML = ''; changePassword(); };
  qs('#mOut').onclick = async () => { await api('/logout', { method: 'POST', body: {} }); location.hash = ''; renderLogin(); };
  qs('#mPhoto').onclick = async () => {
    box.innerHTML = ''; const f = await pickFile('image/*'); if (!f) return;
    try { const r = await api('/me/photo', { method: 'POST', body: { filename: f.name, data: await readFile(f) } }); store.me.photo = r.photo; toast('Photo updated'); await store.refresh(); renderShell(); route(); } catch (e) { fail(e); }
  };
}
function changePassword(force = false) {
  formModal({
    title: force ? 'Set a new password' : 'Change password', subtitle: force ? 'For security, please replace the initial password before continuing.' : '',
    fields: [{ name: 'current', label: 'Current password', type: 'password', required: true, full: true }, { name: 'next', label: 'New password', type: 'password', required: true, full: true, hint: 'At least 8 characters with letters and numbers.' }, { name: 'confirm', label: 'Confirm new password', type: 'password', required: true, full: true }],
    submit: 'Update password', size: 'narrow',
    onSubmit: async (v) => { if (v.next !== v.confirm) throw new Error('Passwords do not match.'); await api('/me/password', { method: 'POST', body: v }); store.me.must_change_password = 0; toast('Password updated'); },
  });
}

// ---------- router ----------
let current = null;
export async function route() {
  const hash = location.hash.replace(/^#\/?/, ''); const [pathPart, qstr] = hash.split('?');
  const parts = pathPart.split('/').filter(Boolean); const query = Object.fromEntries(new URLSearchParams(qstr || ''));
  let name = parts[0] || 'dashboard'; let param = parts[1];
  if (name === 'employees' && param) name = 'profile';
  if (!VIEWS[name]) name = 'dashboard';
  qsa('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === name || (name === 'profile' && a.dataset.nav === 'employees')));
  const pt = qs('#pageTitle'); pt.textContent = TITLES[name]; pt.classList.remove('title-in'); void pt.offsetWidth; pt.classList.add('title-in'); document.title = `${TITLES[name]} · MarketHub`;
  const view = qs('#view');
  if (current?.destroy) current.destroy();
  view.innerHTML = '<div class="grid g-4">' + '<div class="skeleton" style="height:130px"></div>'.repeat(4) + '</div><div class="skeleton" style="height:320px;margin-top:18px"></div>';
  try {
    const mod = await VIEWS[name]();
    view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
    current = (await mod.default({ el: view, param, query, store, route })) || null;
  } catch (e) { console.error(e); view.innerHTML = `<div class="card"><div class="alert danger">${icon('alert')} <div>${esc(e.message)}</div></div></div>`; }
  window.scrollTo({ top: 0 });
}

async function start() {
  try { await store.refresh(); } catch { return renderLogin(); }
  renderShell(); startMotion(); await route();
  if (store.me.must_change_password) changePassword(true);
}
window.addEventListener('hashchange', () => { if (store.me) route(); });
window.addEventListener('auth:expired', () => { store.me = null; renderLogin(); });
// poll notifications every 60s
setInterval(async () => { if (!store.me) return; try { const n = await api('/notifications'); setUnread(n.filter(x => !x.read).length); } catch { } }, 60000);
start();
