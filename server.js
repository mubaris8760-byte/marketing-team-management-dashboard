// Marketing Department Management System – HTTP server (zero external dependencies)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, DB_FILE, DATA_DIR, hashPassword, verifyPassword } = require('./db');
const XLSX = require('./lib/xlsx');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const SESSION_HOURS = 12;
const MAX_BODY = 12 * 1024 * 1024;

// ---------- helpers ----------
const q = (sql, ...a) => db.prepare(sql).all(...a);
const one = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const today = () => new Date().toISOString().slice(0, 10);
const nowTime = () => new Date().toTimeString().slice(0, 5);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => { throw new HttpError(400, m); };
const forbid = (m = 'You do not have permission for this action.') => { throw new HttpError(403, m); };
const notFound = (m = 'Not found') => { throw new HttpError(404, m); };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const ENUMS = {
  priority: ['High', 'Medium', 'Low'],
  taskStatus: ['Not Started', 'In Progress', 'Pending Review', 'Revision Required', 'Completed'],
  attendance: ['Present', 'Absent', 'Half Day', 'Work From Home', 'Leave'],
  shift: ['General', 'Morning', 'Evening', 'Night', 'Half Day'],
  workStatus: ['Not Started', 'In Progress', 'Completed', 'On Hold'],
  hourType: ['Client', 'Internal'],
  stage: ['Idea', 'Planning', 'Production', 'Review', 'Approved', 'Scheduled', 'Published'],
  projectStatus: ['Planning', 'In Progress', 'On Hold', 'Completed', 'Cancelled'],
  payment: ['Pending', 'Processing', 'Paid', 'On Hold'],
  empStatus: ['Active', 'Probation', 'On Leave', 'Notice Period', 'Resigned', 'Inactive'],
};
function str(v, max = 5000) { if (v == null) return null; v = String(v).trim(); return v === '' ? null : v.slice(0, max); }
function date(v, field) { v = str(v, 10); if (v && !DATE_RE.test(v)) bad(`${field} must be a valid date (YYYY-MM-DD).`); return v; }
function time(v, field) { v = str(v, 5); if (v && !TIME_RE.test(v)) bad(`${field} must be a time (HH:MM).`); return v; }
function num(v, field) { if (v == null || v === '') return 0; const n = Number(v); if (!Number.isFinite(n) || n < 0) bad(`${field} must be a positive number.`); return Math.round(n * 100) / 100; }
function oneOf(v, list, field, dflt) { if (v == null || v === '') return dflt; if (!list.includes(v)) bad(`${field} must be one of: ${list.join(', ')}`); return v; }
function intOrNull(v) { if (v == null || v === '') return null; const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; }

let MUTE = false; // set during bulk imports to avoid flooding the activity log & notifications
function logActivity(user, action, entity_type, entity_id, summary) {
  if (MUTE) return;
  run('INSERT INTO activity_log (user_id, action, entity_type, entity_id, summary) VALUES (?,?,?,?,?)', user?.id ?? null, action, entity_type, entity_id ?? null, summary);
}
function audit(user, scope, employee_id, action, before, after) {
  run('INSERT INTO audit_log (user_id, scope, employee_id, action, before_json, after_json) VALUES (?,?,?,?,?,?)',
    user.id, scope, employee_id, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null);
}
function notify(userIds, body, link, kind = 'info') {
  if (MUTE) return;
  const st = db.prepare('INSERT INTO notifications (user_id, body, link, kind) VALUES (?,?,?,?)');
  [...new Set(userIds.filter(Boolean))].forEach(id => st.run(id, body, link || null, kind));
}
const userForEmployee = (empId) => one('SELECT id FROM users WHERE employee_id=? AND active=1', empId)?.id;
const leadIds = () => q("SELECT id FROM users WHERE role='lead' AND active=1").map(r => r.id);
const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

// ---------- permissions ----------
const isLead = (u) => u.role === 'lead';
const canSeePrivate = (u, empId) => isLead(u) || u.employee_id === Number(empId);
const canSeeSalary = (u, empId) => !!u.perm_salary || u.employee_id === Number(empId);
const canEditSalary = (u) => !!u.perm_salary;
const needLead = (u) => { if (!isLead(u)) forbid('Only the Marketing Department Lead can do this.'); };

const PUBLIC_EMP = ['id', 'emp_code', 'full_name', 'photo', 'department', 'designation', 'grade', 'employment_status'];
function shapeEmployee(e, u) {
  if (!e) return e;
  if (canSeePrivate(u, e.id)) return { ...e, _private: true };
  const o = {}; PUBLIC_EMP.forEach(k => (o[k] = e[k])); return o;
}

// ---------- sessions ----------
function parseCookies(req) {
  const out = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function getUser(req) {
  const tok = parseCookies(req).sid; if (!tok) return null;
  const s = one('SELECT * FROM sessions WHERE token=?', tok);
  if (!s || s.expires < Date.now()) { if (s) run('DELETE FROM sessions WHERE token=?', tok); return null; }
  return one('SELECT id, username, display_name, designation, role, employee_id, perm_salary, photo, must_change_password FROM users WHERE id=? AND active=1', s.user_id) || null;
}

// ---------- domain computations ----------
function taskStats(empId) {
  const rows = q('SELECT status, due_date, completion_date, revision_count FROM tasks WHERE assignee_id=?', empId);
  const t = today();
  const completed = rows.filter(r => r.status === 'Completed');
  const onTime = completed.filter(r => !r.due_date || (r.completion_date && r.completion_date <= r.due_date)).length;
  const pending = rows.length - completed.length;
  const overdue = rows.filter(r => r.status !== 'Completed' && r.due_date && r.due_date < t).length;
  const inProgress = rows.filter(r => r.status === 'In Progress' || r.status === 'Pending Review').length;
  const revisions = rows.reduce((a, r) => a + (r.revision_count || 0), 0);
  const published = one("SELECT COUNT(*) c FROM content WHERE assignee_id=? AND stage='Published'", empId).c;
  const projects = q('SELECT members FROM projects').filter(p => JSON.parse(p.members || '[]').includes(empId)).length;
  return {
    assigned: rows.length, completed: completed.length, pending, overdue, inProgress, revisions, published, projects,
    productivity: rows.length ? Math.round(completed.length / rows.length * 100) : 0,
    onTimeRate: completed.length ? Math.round(onTime / completed.length * 100) : 0,
    workload: pending >= 6 ? 'High' : pending >= 3 ? 'Moderate' : 'Light',
  };
}
function attendanceSummary(empId, month) {
  const rows = q('SELECT * FROM attendance WHERE employee_id=? AND substr(date,1,7)=? ORDER BY date', empId, month);
  const c = (s) => rows.filter(r => r.status === s).length;
  const hours = rows.reduce((a, r) => a + (r.hours != null ? r.hours : workHours(r)), 0);
  const ot = rows.reduce((a, r) => a + (r.ot_hours || 0), 0);
  const hb = hoursBreakdown(empId, month, rows);
  const present = c('Present') + c('Work From Home') + c('Half Day') * 0.5;
  const marked = rows.length;
  const year = month.slice(0, 4);
  const leavesYear = one("SELECT COUNT(*) c FROM attendance WHERE employee_id=? AND status='Leave' AND substr(date,1,4)=?", empId, year).c;
  const allot = one('SELECT leave_allotment FROM employees WHERE id=?', empId)?.leave_allotment;
  return {
    month, records: rows, present: c('Present'), absent: c('Absent'), halfDay: c('Half Day'), wfh: c('Work From Home'), leave: c('Leave'),
    late: rows.filter(r => r.late).length, totalHours: Math.round(hours * 10) / 10, otHours: Math.round(ot * 10) / 10, marked,
    days: present, shifts: rows.filter(r => r.status !== 'Absent' && r.status !== 'Leave').length,
    shiftTypes: hb.shiftTypes, clientHours: hb.client, internalHours: hb.internal, workEntries: hb.entries, submitted: hb.submitted,
    percentage: marked ? Math.round(present / marked * 100) : null,
    leaveTakenYear: leavesYear, leaveAllotment: allot, leaveBalance: allot == null ? null : allot - leavesYear,
  };
}
// Client / internal hours for a day come from the attendance record if entered there, otherwise from that day's work-log entries
function dayHours(att, logs) {
  const sum = (t) => logs.filter(l => l.hour_type === t).reduce((a, l) => a + (l.hours || 0), 0);
  const client = att?.client_hours != null ? att.client_hours : sum('Client');
  const internal = att?.internal_hours != null ? att.internal_hours : sum('Internal');
  const shiftH = att ? (att.hours != null ? att.hours : workHours(att) || (client + internal) || 0) : 0;
  return { client, internal, ot: att?.ot_hours || 0, shift: shiftH };
}
function hoursBreakdown(empId, month, attRows) {
  attRows = attRows || q('SELECT * FROM attendance WHERE employee_id=? AND substr(date,1,7)=?', empId, month);
  const logs = q('SELECT date, hours, hour_type, submitted FROM work_logs WHERE employee_id=? AND substr(date,1,7)=?', empId, month);
  const dates = [...new Set([...attRows.map(r => r.date), ...logs.map(l => l.date)])];
  let client = 0, internal = 0;
  for (const d of dates) { const h = dayHours(attRows.find(r => r.date === d), logs.filter(l => l.date === d)); client += h.client; internal += h.internal; }
  const shiftTypes = Object.fromEntries(ENUMS.shift.map(s => [s, 0])); let notSet = 0;
  attRows.filter(r => !['Absent', 'Leave'].includes(r.status)).forEach(r => { const s = r.shift || (r.status === 'Half Day' ? 'Half Day' : null); if (s) shiftTypes[s]++; else notSet++; });
  if (notSet) shiftTypes['Not set'] = notSet;
  const r1 = (n) => Math.round(n * 10) / 10;
  return { client: r1(client), internal: r1(internal), shiftTypes, entries: logs.length, submitted: logs.filter(l => l.submitted).length };
}
function workHours(r) {
  if (!r.check_in || !r.check_out) return 0;
  const [a, b] = [r.check_in, r.check_out].map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
  return Math.max(0, (b - a) / 60);
}
function isLate(checkIn) {
  if (!checkIn) return 0;
  const start = one("SELECT value FROM settings WHERE key='work_start'")?.value || '09:30';
  const grace = Number(one("SELECT value FROM settings WHERE key='late_grace_minutes'")?.value || 0);
  const m = (t) => { const [h, mm] = t.split(':').map(Number); return h * 60 + mm; };
  return m(checkIn) > m(start) + grace ? 1 : 0;
}
function refreshProjectProgress(projectId) {
  if (!projectId) return;
  const p = one('SELECT auto_progress FROM projects WHERE id=?', projectId);
  if (!p || !p.auto_progress) return;
  const r = one("SELECT COUNT(*) n, SUM(CASE WHEN status='Completed' THEN 1 ELSE 0 END) d FROM tasks WHERE project_id=?", projectId);
  if (r.n) run("UPDATE projects SET progress=?, updated_at=datetime('now') WHERE id=?", Math.round(r.d / r.n * 100), projectId);
}

// ---------- router ----------
const routes = [];
const route = (method, pattern, handler, opts = {}) => {
  const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, opts });
};

// --- auth ---
const loginAttempts = new Map();
// Who is calling: through a tunnel or proxy on this computer (Cloudflare Tunnel etc.) the socket is local,
// and the visitor's address comes in a forwarding header. "remote" = from outside the office network.
const PRIVATE_IP = /^(::1$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd][0-9a-f]{2}:|fe80:)/i;
function clientInfo(req) {
  const sock = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''); const local = /^(::1|127\.)/.test(sock);
  const fwd = local ? String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0]).trim().replace(/^::ffff:/, '') : '';
  const ip = fwd || sock; return { ip, remote: !PRIVATE_IP.test(ip), https: local && /https/i.test(String(req.headers['x-forwarded-proto'] || '')) || !!req.headers['cf-connecting-ip'] };
}
route('POST', '/api/login', ({ body, res, req }) => {
  const who = clientInfo(req); const ip = who.ip; const a = loginAttempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60e3) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 10) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
  const u = one('SELECT * FROM users WHERE lower(username)=lower(?) AND active=1', str(body.username) || '');
  if (!u || !verifyPassword(String(body.password || ''), u.pass_hash, u.salt)) { a.n++; loginAttempts.set(ip, a); throw new HttpError(401, 'Invalid username or password.'); }
  loginAttempts.delete(ip);
  if (who.remote && u.must_change_password) throw new HttpError(403, 'For security, this account still has its first password. Sign in once on the office network and set a new password – after that you can sign in from anywhere.');
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions (token, user_id, expires) VALUES (?,?,?)', token, u.id, Date.now() + SESSION_HOURS * 3600e3);
  run('DELETE FROM sessions WHERE expires < ?', Date.now());
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_HOURS * 3600}${who.https ? '; Secure' : ''}`);
  logActivity(u, 'login', 'user', u.id, `${u.display_name} signed in`);
  return { ok: true };
}, { public: true });
route('POST', '/api/logout', ({ req, res }) => {
  const tok = parseCookies(req).sid; if (tok) run('DELETE FROM sessions WHERE token=?', tok);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return { ok: true };
}, { public: true });
route('GET', '/api/me', ({ user }) => user);
route('POST', '/api/me/password', ({ user, body }) => {
  const u = one('SELECT * FROM users WHERE id=?', user.id);
  if (!verifyPassword(String(body.current || ''), u.pass_hash, u.salt)) bad('Current password is incorrect.');
  const np = String(body.next || '');
  if (np.length < 8 || !/[A-Za-z]/.test(np) || !/\d/.test(np)) bad('New password must be at least 8 characters with letters and numbers.');
  const { hash, salt } = hashPassword(np);
  run('UPDATE users SET pass_hash=?, salt=?, must_change_password=0 WHERE id=?', hash, salt, user.id);
  logActivity(user, 'update', 'user', user.id, 'changed their password');
  return { ok: true };
});

// --- bootstrap (lookup data used across the UI) ---
route('GET', '/api/bootstrap', ({ user }) => ({
  me: user,
  users: q('SELECT id, username, display_name, designation, role, employee_id, photo FROM users WHERE active=1 ORDER BY role, id'),
  employees: q('SELECT * FROM employees ORDER BY full_name').map(e => shapeEmployee(e, user)),
  categories: q('SELECT * FROM categories ORDER BY custom, name'),
  grades: q('SELECT * FROM grades ORDER BY sort, code'),
  projects: q('SELECT id, name, status FROM projects ORDER BY name'),
  settings: Object.fromEntries(q('SELECT key, value FROM settings').map(r => [r.key, r.value])),
  enums: ENUMS,
  unread: one('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0', user.id).c,
}));

// --- dashboard ---
route('GET', '/api/dashboard', ({ user }) => {
  const t = today(); const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const scope = isLead(user) ? '' : ' AND assignee_id=' + Number(user.employee_id || 0);
  const tc = (w) => one(`SELECT COUNT(*) c FROM tasks WHERE 1=1 ${scope} ${w}`).c;
  const emps = q('SELECT id FROM employees WHERE employment_status != \'Inactive\' AND employment_status != \'Resigned\'');
  const att = q('SELECT status FROM attendance WHERE date=?', t);
  const month = t.slice(0, 7);
  const monthTasks = q(`SELECT status, completion_date FROM tasks WHERE (substr(due_date,1,7)=? OR substr(completion_date,1,7)=?) ${scope}`, month, month);
  const projects = q('SELECT id, name, progress, status, deadline FROM projects ORDER BY CASE status WHEN \'In Progress\' THEN 0 WHEN \'Planning\' THEN 1 ELSE 2 END, deadline');
  const active = projects.filter(p => !['Completed', 'Cancelled'].includes(p.status));
  return {
    kpis: {
      members: emps.length,
      totalProjects: projects.length,
      activeProjects: active.length,
      completedProjects: projects.filter(p => p.status === 'Completed').length,
      totalTasks: tc(''),
      completedTasks: tc("AND status='Completed'"),
      pendingTasks: tc("AND status!='Completed'"),
      overdueTasks: tc(`AND status!='Completed' AND due_date < '${t}'`),
      upcoming: tc(`AND status!='Completed' AND due_date BETWEEN '${t}' AND '${in7}'`),
      attendanceToday: { marked: att.length, present: att.filter(a => ['Present', 'Work From Home', 'Half Day'].includes(a.status)).length, total: emps.length },
      monthPerformance: monthTasks.length ? Math.round(monthTasks.filter(x => x.status === 'Completed').length / monthTasks.length * 100) : 0,
      overallProgress: active.length ? Math.round(active.reduce((a, p) => a + p.progress, 0) / active.length) : 0,
    },
    projects: projects.slice(0, 6),
    deadlines: q(`SELECT t.id, t.title, t.due_date, t.priority, t.status, e.full_name assignee FROM tasks t LEFT JOIN employees e ON e.id=t.assignee_id
                  WHERE t.status!='Completed' AND t.due_date IS NOT NULL ${scope.replace('assignee_id', 't.assignee_id')} ORDER BY t.due_date LIMIT 8`),
    team: q('SELECT * FROM employees ORDER BY id').map(e => ({ ...shapeEmployee(e, user), stats: taskStats(e.id) })),
    activity: q('SELECT a.*, u.display_name FROM activity_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 10'),
    announcements: q('SELECT a.*, u.display_name FROM announcements a LEFT JOIN users u ON u.id=a.user_id ORDER BY pinned DESC, id DESC LIMIT 3'),
  };
});

// --- employees ---
route('GET', '/api/employees', ({ user }) => q('SELECT * FROM employees ORDER BY full_name').map(e => ({ ...shapeEmployee(e, user), stats: taskStats(e.id) })));
route('GET', '/api/employees/search', ({ user, query }) => {
  const s = String(query.q || '').trim().toLowerCase(); if (!s) return [];
  return q('SELECT id, emp_code, full_name, photo, designation, grade FROM employees WHERE lower(full_name) LIKE ? OR lower(emp_code) LIKE ? ORDER BY CASE WHEN lower(emp_code)=? OR lower(full_name)=? THEN 0 ELSE 1 END, full_name LIMIT 8',
    `%${s}%`, `%${s}%`, s, s);
});
const EMP_FIELDS = ['emp_code', 'full_name', 'dob', 'phone', 'email', 'address', 'emergency_contact', 'joining_date', 'department', 'designation', 'employment_status', 'employment_type', 'work_schedule', 'reporting_manager', 'leave_allotment'];
const SELF_FIELDS = ['phone', 'email', 'address', 'emergency_contact', 'dob'];
function cleanEmployee(b) {
  const o = {};
  for (const k of EMP_FIELDS) if (k in b) o[k] = str(b[k], 500);
  ['dob', 'joining_date'].forEach(k => k in o && (o[k] = date(o[k], k.replace('_', ' '))));
  if ('email' in o && o.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email)) bad('Email address is not valid.');
  if ('phone' in o && o.phone && !/^[+\d][\d\s\-()]{5,19}$/.test(o.phone)) bad('Phone number is not valid.');
  if ('emp_code' in o && (!o.emp_code || !/^[A-Za-z0-9\-_]{2,20}$/.test(o.emp_code))) bad('Employee ID must be 2–20 letters/numbers.');
  if ('full_name' in o && !o.full_name) bad('Full name is required.');
  if ('employment_status' in o && o.employment_status) oneOf(o.employment_status, ENUMS.empStatus, 'Employment status');
  if ('leave_allotment' in o) o.leave_allotment = o.leave_allotment == null ? null : Math.max(0, parseInt(o.leave_allotment, 10) || 0);
  return o;
}
route('POST', '/api/employees', ({ user, body }) => {
  needLead(user);
  const o = cleanEmployee(body);
  if (!o.full_name) bad('Full name is required.');
  if (!o.emp_code) { const n = one('SELECT COUNT(*) c FROM employees').c + 1; o.emp_code = 'MR' + String(n).padStart(3, '0'); while (one('SELECT 1 FROM employees WHERE emp_code=?', o.emp_code)) o.emp_code = 'MR' + String(Math.floor(Math.random() * 900) + 100); }
  if (one('SELECT 1 FROM employees WHERE lower(emp_code)=lower(?)', o.emp_code)) bad('That Employee ID is already in use.');
  const grade = str(body.grade); if (grade && !one('SELECT 1 FROM grades WHERE code=?', grade)) bad('Unknown grade.');
  o.grade = grade; o.department = o.department || 'Marketing';
  const keys = Object.keys(o);
  const id = run(`INSERT INTO employees (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map(k => o[k])).lastInsertRowid;
  // Optional login account for the new employee
  if (body.username) {
    const un = str(body.username, 40);
    if (!/^[a-z0-9._-]{3,40}$/i.test(un)) bad('Username must be 3–40 letters, numbers, dot, dash or underscore.');
    if (one('SELECT 1 FROM users WHERE lower(username)=lower(?)', un)) bad('Username already exists.');
    const { hash, salt } = hashPassword(String(body.password || 'Welcome@123'));
    run('INSERT INTO users (username, display_name, designation, pass_hash, salt, role, employee_id) VALUES (?,?,?,?,?,?,?)', un, o.full_name, o.designation, hash, salt, 'member', id);
  }
  audit(user, 'profile', id, 'create', null, o);
  logActivity(user, 'create', 'employee', id, `registered employee ${o.full_name} (${o.emp_code})`);
  return { id };
});
route('PUT', '/api/employees/:id', ({ user, params, body }) => {
  const id = Number(params.id); const e = one('SELECT * FROM employees WHERE id=?', id) || notFound();
  let o = cleanEmployee(body);
  if (!isLead(user)) {
    if (user.employee_id !== id) forbid();
    o = Object.fromEntries(Object.entries(o).filter(([k]) => SELF_FIELDS.includes(k)));
  }
  if (o.emp_code && one('SELECT 1 FROM employees WHERE lower(emp_code)=lower(?) AND id!=?', o.emp_code, id)) bad('That Employee ID is already in use.');
  const keys = Object.keys(o); if (!keys.length) return { ok: true };
  run(`UPDATE employees SET ${keys.map(k => k + '=?').join(',')}, updated_at=datetime('now') WHERE id=?`, ...keys.map(k => o[k]), id);
  if (o.full_name || o.designation) run('UPDATE users SET display_name=COALESCE(?,display_name), designation=COALESCE(?,designation) WHERE employee_id=?', o.full_name || null, o.designation || null, id);
  const before = Object.fromEntries(keys.map(k => [k, e[k]]));
  audit(user, 'profile', id, 'update', before, o);
  logActivity(user, 'update', 'employee', id, `updated profile of ${e.full_name}`);
  return { ok: true };
});
route('DELETE', '/api/employees/:id', ({ user, params }) => {
  needLead(user); const e = one('SELECT * FROM employees WHERE id=?', params.id) || notFound();
  // Records are retained: employee is deactivated rather than deleted.
  run("UPDATE employees SET employment_status='Inactive', updated_at=datetime('now') WHERE id=?", e.id);
  run('UPDATE users SET active=0 WHERE employee_id=?', e.id);
  audit(user, 'profile', e.id, 'deactivate', { employment_status: e.employment_status }, { employment_status: 'Inactive' });
  logActivity(user, 'update', 'employee', e.id, `deactivated ${e.full_name}`);
  return { ok: true };
});
route('GET', '/api/employees/:id/profile', ({ user, params, query }) => {
  const id = Number(params.id); const e = one('SELECT * FROM employees WHERE id=?', id) || notFound('No employee found. Please check the name or Employee ID.');
  const priv = canSeePrivate(user, id); const sal = canSeeSalary(user, id);
  const month = MONTH_RE.test(query.month || '') ? query.month : today().slice(0, 7);
  const out = {
    employee: shapeEmployee(e, user), access: { private: priv, salary: sal, editSalary: canEditSalary(user), lead: isLead(user), self: user.employee_id === id },
    stats: taskStats(id),
    tasks: q('SELECT t.*, p.name project_name, c.name category_name FROM tasks t LEFT JOIN projects p ON p.id=t.project_id LEFT JOIN categories c ON c.id=t.category_id WHERE t.assignee_id=? ORDER BY CASE WHEN t.status=\'Completed\' THEN 1 ELSE 0 END, t.due_date', id),
    projects: q('SELECT * FROM projects ORDER BY deadline').filter(p => JSON.parse(p.members || '[]').includes(id)),
    monthly: monthlyReport(id, 6),
  };
  if (priv) {
    out.attendance = attendanceSummary(id, month);
    out.promotions = q('SELECT p.*, u.display_name by_name FROM promotions p LEFT JOIN users u ON u.id=p.created_by WHERE p.employee_id=? ORDER BY p.promotion_date DESC, p.id DESC', id);
    out.gradeHistory = q('SELECT g.*, u.display_name by_name FROM grade_history g LEFT JOIN users u ON u.id=g.changed_by WHERE g.employee_id=? ORDER BY g.change_date DESC, g.id DESC', id);
    out.reviews = q('SELECT r.*, u.display_name reviewer FROM reviews r LEFT JOIN users u ON u.id=r.reviewer_id WHERE r.employee_id=? ORDER BY r.period DESC, r.id DESC', id);
    out.notes = q("SELECT c.*, u.display_name FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE c.entity_type='employee' AND c.entity_id=? ORDER BY c.id DESC", id);
  }
  if (sal) {
    out.salary = q('SELECT * FROM salary_records WHERE employee_id=? ORDER BY month DESC', id);
    out.salaryRevisions = q('SELECT * FROM salary_revisions WHERE employee_id=? ORDER BY revision_date DESC, id DESC', id);
  }
  return out;
});
// One-screen summary of a single employee for the dashboard search
route('GET', '/api/employees/:id/snapshot', ({ user, params, query }) => {
  const id = Number(params.id); const e = one('SELECT * FROM employees WHERE id=?', id) || notFound('No employee found. Please check the name or Employee ID.');
  const priv = canSeePrivate(user, id); const t = today();
  // month: chosen, else this month, else the latest month that has attendance
  let month = MONTH_RE.test(query.month || '') ? query.month : null;
  const attMonths = q('SELECT DISTINCT substr(date,1,7) m FROM attendance WHERE employee_id=? ORDER BY m DESC', id).map(r => r.m);
  if (!month) month = attMonths.includes(t.slice(0, 7)) || !attMonths.length ? t.slice(0, 7) : attMonths[0];
  const tasks = q('SELECT t.id, t.title, t.status, t.priority, t.start_date, t.due_date, t.completion_date, t.progress, p.name project_name FROM tasks t LEFT JOIN projects p ON p.id=t.project_id WHERE t.assignee_id=?', id);
  const by = (s) => tasks.filter(x => x.status === s);
  const open = tasks.filter(x => x.status !== 'Completed');
  const pick = (r) => ({ id: r.id, title: r.title, status: r.status, priority: r.priority, due_date: r.due_date, start_date: r.start_date, completion_date: r.completion_date, project_name: r.project_name, progress: r.progress });
  const projects = q('SELECT id, name, status, progress, deadline, members FROM projects ORDER BY deadline').filter(p => JSON.parse(p.members || '[]').includes(id)).map(({ members, ...p }) => p);
  const out = {
    employee: shapeEmployee(e, user), access: { private: priv, lead: isLead(user), self: user.employee_id === id }, month,
    tasks: {
      total: tasks.length, completed: by('Completed').length, inProgress: by('In Progress').length, notStarted: by('Not Started').length,
      review: by('Pending Review').length, revision: by('Revision Required').length, pending: open.length,
      overdue: open.filter(x => x.due_date && x.due_date < t).length,
      completedThisMonth: tasks.filter(x => x.status === 'Completed' && (x.completion_date || '').startsWith(month)).length,
      onTimeRate: taskStats(id).onTimeRate,
      deadlines: open.filter(x => x.due_date).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 6).map(pick),
      working: open.filter(x => ['In Progress', 'Pending Review', 'Revision Required'].includes(x.status)).sort((a, b) => (b.start_date || '').localeCompare(a.start_date || '')).slice(0, 6).map(pick),
      notStartedList: by('Not Started').slice(0, 6).map(pick),
      recent: by('Completed').sort((a, b) => (b.completion_date || '').localeCompare(a.completion_date || '')).slice(0, 6).map(pick),
    },
    projects: { total: projects.length, active: projects.filter(p => !['Completed', 'Cancelled'].includes(p.status)).length, completed: projects.filter(p => p.status === 'Completed').length, list: projects.slice(0, 6) },
    content: { published: one("SELECT COUNT(*) c FROM content WHERE assignee_id=? AND stage='Published'", id).c, inPipeline: one("SELECT COUNT(*) c FROM content WHERE assignee_id=? AND stage NOT IN ('Published')", id).c },
  };
  if (priv) {
    const a = attendanceSummary(id, month); delete a.records;
    out.attendance = { ...a, months: attMonths.slice(0, 12) };
    out.kpi = kpiCard(id, month);
    out.worklog = q('SELECT id, date, description, client, hour_type, hours, status, submitted, output, folder, drive_link FROM work_logs WHERE employee_id=? ORDER BY date DESC, id DESC LIMIT 8', id);
  }
  return out;
});
function monthlyReport(empId, months) {
  const out = []; const d = new Date(); d.setDate(1);
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1); const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    const done = one("SELECT COUNT(*) c FROM tasks WHERE assignee_id=? AND status='Completed' AND substr(completion_date,1,7)=?", empId, key).c;
    const due = one('SELECT COUNT(*) c FROM tasks WHERE assignee_id=? AND substr(due_date,1,7)=?', empId, key).c;
    const pub = one("SELECT COUNT(*) c FROM content WHERE assignee_id=? AND stage='Published' AND substr(publish_date,1,7)=?", empId, key).c;
    out.push({ month: key, completed: done, due, published: pub });
  }
  return out;
}
route('POST', '/api/employees/:id/notes', ({ user, params, body }) => {
  const id = Number(params.id); if (!canSeePrivate(user, id)) forbid();
  const b = str(body.body, 4000) || bad('Note cannot be empty.');
  run("INSERT INTO comments (entity_type, entity_id, user_id, body) VALUES ('employee',?,?,?)", id, user.id, b);
  if (isLead(user)) notify([userForEmployee(id)], `${user.display_name} added feedback to your profile`, `#/employees/${id}?tab=notes`);
  return { ok: true };
});
route('POST', '/api/employees/:id/photo', ({ user, params, body }) => {
  const id = Number(params.id); if (!isLead(user) && user.employee_id !== id) forbid();
  const f = saveUpload(body, user, 'employee', id, true);
  run("UPDATE employees SET photo=?, updated_at=datetime('now') WHERE id=?", f.url, id);
  run('UPDATE users SET photo=? WHERE employee_id=?', f.url, id);
  logActivity(user, 'update', 'employee', id, 'updated a profile photo');
  return { photo: f.url };
});
route('POST', '/api/me/photo', ({ user, body }) => {
  const f = saveUpload(body, user, 'user', user.id, true);
  run('UPDATE users SET photo=? WHERE id=?', f.url, user.id);
  if (user.employee_id) run('UPDATE employees SET photo=? WHERE id=?', f.url, user.employee_id);
  return { photo: f.url };
});

// --- grades & promotions ---
route('GET', '/api/grades', () => q('SELECT * FROM grades ORDER BY sort, code'));
route('POST', '/api/grades', ({ user, body }) => {
  needLead(user); const code = str(body.code, 10) || bad('Grade code is required.');
  if (!/^[A-Za-z0-9\-]{1,10}$/.test(code)) bad('Grade code must be short letters/numbers (e.g. E5).');
  run('INSERT INTO grades (code,label,sort,description) VALUES (?,?,?,?) ON CONFLICT(code) DO UPDATE SET label=excluded.label, sort=excluded.sort, description=excluded.description',
    code, str(body.label, 60), intOrNull(body.sort) ?? 0, str(body.description, 300));
  audit(user, 'grade', null, 'configure', null, { code, label: body.label }); return { ok: true };
});
route('DELETE', '/api/grades/:code', ({ user, params }) => {
  needLead(user); const code = decodeURIComponent(params.code);
  if (one('SELECT 1 FROM employees WHERE grade=?', code)) bad('This grade is assigned to an employee and cannot be removed.');
  run('DELETE FROM grades WHERE code=?', code); audit(user, 'grade', null, 'remove', { code }, null); return { ok: true };
});
route('POST', '/api/employees/:id/grade', ({ user, params, body }) => {
  needLead(user); const id = Number(params.id); const e = one('SELECT * FROM employees WHERE id=?', id) || notFound();
  const g = str(body.new_grade) || bad('Select a grade.'); if (!one('SELECT 1 FROM grades WHERE code=?', g)) bad('Unknown grade.');
  if (g === e.grade) bad('Employee already has this grade.');
  const d = date(body.change_date, 'Date') || today();
  tx(() => {
    run('INSERT INTO grade_history (employee_id, old_grade, new_grade, change_date, remarks, changed_by) VALUES (?,?,?,?,?,?)', id, e.grade, g, d, str(body.remarks, 1000), user.id);
    run("UPDATE employees SET grade=?, updated_at=datetime('now') WHERE id=?", g, id);
  });
  audit(user, 'grade', id, 'change', { grade: e.grade }, { grade: g, date: d, remarks: body.remarks });
  logActivity(user, 'update', 'employee', id, `changed grade of ${e.full_name} from ${e.grade || '—'} to ${g}`);
  notify([userForEmployee(id)], `Your grade was updated to ${g}`, `#/employees/${id}?tab=grade`, 'success');
  return { ok: true };
});
route('GET', '/api/promotions', ({ user }) => {
  const rows = q('SELECT p.*, e.full_name, e.emp_code, e.photo, u.display_name by_name FROM promotions p JOIN employees e ON e.id=p.employee_id LEFT JOIN users u ON u.id=p.created_by ORDER BY promotion_date DESC, p.id DESC');
  const grades = q('SELECT g.*, e.full_name, e.emp_code, u.display_name by_name FROM grade_history g JOIN employees e ON e.id=g.employee_id LEFT JOIN users u ON u.id=g.changed_by ORDER BY change_date DESC, g.id DESC');
  const f = (r) => canSeePrivate(user, r.employee_id);
  return { promotions: rows.filter(f).map(r => canSeeSalary(user, r.employee_id) ? r : { ...r, salary_revision: r.salary_revision ? '— restricted —' : null }), grades: grades.filter(f) };
});
route('POST', '/api/promotions', ({ user, body }) => {
  needLead(user); const id = intOrNull(body.employee_id); const e = one('SELECT * FROM employees WHERE id=?', id) || bad('Select an employee.');
  const newDes = str(body.new_designation, 120) || bad('New designation is required.');
  const newGrade = str(body.new_grade); if (newGrade && !one('SELECT 1 FROM grades WHERE code=?', newGrade)) bad('Unknown grade.');
  const d = date(body.promotion_date, 'Promotion date') || bad('Promotion date is required.');
  const salRev = str(body.salary_revision, 200);
  if (salRev && !canEditSalary(user)) bad('Salary revision can only be recorded by a salary-authorized user. Leave it blank.');
  tx(() => {
    run(`INSERT INTO promotions (employee_id, prev_designation, new_designation, prev_grade, new_grade, promotion_date, salary_revision, performance_remarks, notes, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?)`, id, e.designation, newDes, e.grade, newGrade || e.grade, d, salRev, str(body.performance_remarks, 2000), str(body.notes, 2000), user.id);
    run("UPDATE employees SET designation=?, grade=COALESCE(?, grade), updated_at=datetime('now') WHERE id=?", newDes, newGrade, id);
    run('UPDATE users SET designation=? WHERE employee_id=?', newDes, id);
    if (newGrade && newGrade !== e.grade) run('INSERT INTO grade_history (employee_id, old_grade, new_grade, change_date, remarks, changed_by) VALUES (?,?,?,?,?,?)', id, e.grade, newGrade, d, 'Promotion', user.id);
  });
  audit(user, 'promotion', id, 'promote', { designation: e.designation, grade: e.grade }, { designation: newDes, grade: newGrade, date: d });
  logActivity(user, 'create', 'promotion', id, `recorded promotion for ${e.full_name}: ${e.designation || '—'} → ${newDes}`);
  notify([userForEmployee(id)], `Congratulations! Promotion recorded: ${newDes}`, `#/employees/${id}?tab=promotion`, 'success');
  return { ok: true };
});

// --- attendance ---
route('GET', '/api/attendance', ({ user, query }) => {
  const month = MONTH_RE.test(query.month || '') ? query.month : today().slice(0, 7);
  const emps = q('SELECT id, emp_code, full_name, photo, designation FROM employees ORDER BY id').filter(e => canSeePrivate(user, e.id));
  return { month, employees: emps.map(e => ({ ...e, summary: attendanceSummary(e.id, month) })) };
});
route('PUT', '/api/attendance', ({ user, body }) => {
  needLead(user);
  const empId = intOrNull(body.employee_id); one('SELECT 1 FROM employees WHERE id=?', empId) || bad('Select an employee.');
  const d = date(body.date, 'Date') || bad('Date is required.');
  if (body.clear) { run('DELETE FROM attendance WHERE employee_id=? AND date=?', empId, d); return { ok: true }; }
  const status = oneOf(body.status, ENUMS.attendance, 'Status') || bad('Status is required.');
  const ci = time(body.check_in, 'Check-in'); const co = time(body.check_out, 'Check-out');
  if (ci && co && co < ci) bad('Check-out must be after check-in.');
  const shift = oneOf(body.shift, ENUMS.shift, 'Shift');
  const st2 = status === 'Present' && shift === 'Half Day' ? 'Half Day' : status;
  const hrs = (v, f) => { if (v == null || v === '') return null; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 24) bad(`${f} must be between 0 and 24.`); return Math.round(n * 100) / 100; };
  const off = ['Absent', 'Leave'].includes(st2);
  run(`INSERT INTO attendance (employee_id, date, status, shift, check_in, check_out, late, notes, hours, ot_hours, client_hours, internal_hours, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(employee_id, date) DO UPDATE SET status=excluded.status, shift=excluded.shift, check_in=excluded.check_in, check_out=excluded.check_out, late=excluded.late, notes=excluded.notes, hours=excluded.hours, ot_hours=excluded.ot_hours, client_hours=excluded.client_hours, internal_hours=excluded.internal_hours, updated_by=excluded.updated_by, updated_at=datetime('now')`,
    empId, d, st2, off ? null : (shift || (st2 === 'Half Day' ? 'Half Day' : null)), ci, co, isLate(ci), str(body.notes, 500), hrs(body.hours, 'Hours worked'), hrs(body.ot_hours, 'OT hours'), hrs(body.client_hours, 'Client hours'), hrs(body.internal_hours, 'Internal hours'), user.id);
  logActivity(user, 'update', 'attendance', empId, `marked attendance (${st2}${shift ? ', ' + shift + ' shift' : ''}) for ${one('SELECT full_name FROM employees WHERE id=?', empId).full_name} on ${d}`);
  return { ok: true };
});
route('POST', '/api/attendance/bulk', ({ user, body }) => {
  needLead(user); const d = date(body.date, 'Date') || today(); const status = oneOf(body.status, ENUMS.attendance, 'Status', 'Present');
  const ids = q('SELECT id FROM employees WHERE employment_status NOT IN (\'Inactive\',\'Resigned\')').map(r => r.id);
  ids.forEach(id => run('INSERT OR IGNORE INTO attendance (employee_id, date, status, updated_by) VALUES (?,?,?,?)', id, d, status, user.id));
  logActivity(user, 'update', 'attendance', null, `bulk-marked unmarked employees as ${status} for ${d}`);
  return { ok: true };
});
route('POST', '/api/attendance/check', ({ user, body }) => {
  if (!user.employee_id) bad('Your account is not linked to an employee profile.');
  const d = today(); const t = nowTime(); const ex = one('SELECT * FROM attendance WHERE employee_id=? AND date=?', user.employee_id, d);
  if (body.type === 'in') {
    if (ex?.check_in) bad('You have already checked in today.');
    const status = body.wfh ? 'Work From Home' : 'Present';
    run(`INSERT INTO attendance (employee_id, date, status, check_in, late, updated_by) VALUES (?,?,?,?,?,?)
         ON CONFLICT(employee_id,date) DO UPDATE SET check_in=excluded.check_in, late=excluded.late, status=excluded.status`, user.employee_id, d, status, t, isLate(t), user.id);
    logActivity(user, 'checkin', 'attendance', user.employee_id, `checked in at ${t}${body.wfh ? ' (WFH)' : ''}`);
  } else {
    if (!ex?.check_in) bad('Check in first.'); if (ex.check_out) bad('You have already checked out today.');
    run('UPDATE attendance SET check_out=? WHERE id=?', t, ex.id);
    logActivity(user, 'checkout', 'attendance', user.employee_id, `checked out at ${t}`);
  }
  return { ok: true, time: t };
});
route('GET', '/api/attendance/today', ({ user }) => user.employee_id ? one('SELECT * FROM attendance WHERE employee_id=? AND date=?', user.employee_id, today()) || null : null);

// --- salary & payroll (restricted) ---
route('GET', '/api/payroll', ({ user, query }) => {
  const month = MONTH_RE.test(query.month || '') ? query.month : today().slice(0, 7);
  const emps = q('SELECT id, emp_code, full_name, photo, designation, grade FROM employees ORDER BY id').filter(e => canSeeSalary(user, e.id));
  return {
    month, canEdit: canEditSalary(user),
    rows: emps.map(e => ({ ...e, record: one('SELECT * FROM salary_records WHERE employee_id=? AND month=?', e.id, month) || null, latest: one('SELECT * FROM salary_records WHERE employee_id=? ORDER BY month DESC LIMIT 1', e.id) || null })),
  };
});
route('PUT', '/api/payroll', ({ user, body }) => {
  if (!canEditSalary(user)) forbid('Salary records can only be modified by salary-authorized users.');
  const empId = intOrNull(body.employee_id); const e = one('SELECT * FROM employees WHERE id=?', empId) || bad('Select an employee.');
  const month = str(body.month, 7); if (!MONTH_RE.test(month || '')) bad('Month is required (YYYY-MM).');
  const r = { basic: num(body.basic, 'Basic salary'), allowances: num(body.allowances, 'Allowances'), incentives: num(body.incentives, 'Incentives'), deductions: num(body.deductions, 'Deductions') };
  r.net = Math.round((r.basic + r.allowances + r.incentives - r.deductions) * 100) / 100;
  const ps = oneOf(body.payment_status, ENUMS.payment, 'Payment status', 'Pending'); const pd = date(body.payment_date, 'Payment date');
  const before = one('SELECT * FROM salary_records WHERE employee_id=? AND month=?', empId, month);
  tx(() => {
    run(`INSERT INTO salary_records (employee_id, month, basic, allowances, incentives, deductions, net, payment_status, payment_date, notes, updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(employee_id, month) DO UPDATE SET basic=excluded.basic, allowances=excluded.allowances, incentives=excluded.incentives,
         deductions=excluded.deductions, net=excluded.net, payment_status=excluded.payment_status, payment_date=excluded.payment_date, notes=excluded.notes, updated_by=excluded.updated_by, updated_at=datetime('now')`,
      empId, month, r.basic, r.allowances, r.incentives, r.deductions, r.net, ps, pd, str(body.notes, 500), user.id);
    const prev = one('SELECT basic FROM salary_records WHERE employee_id=? AND month<? ORDER BY month DESC LIMIT 1', empId, month);
    if (prev && prev.basic !== r.basic && (!before || before.basic !== r.basic))
      run('INSERT INTO salary_revisions (employee_id, revision_date, old_basic, new_basic, reason, created_by) VALUES (?,?,?,?,?,?)', empId, month + '-01', prev.basic, r.basic, str(body.revision_reason, 300) || 'Basic salary changed in payroll', user.id);
  });
  audit(user, 'salary', empId, before ? 'update' : 'create', before, { month, ...r, payment_status: ps, payment_date: pd });
  logActivity(user, 'update', 'payroll', empId, `updated a payroll record for ${e.full_name} (${month})`); // no amounts in public log
  return { ok: true, net: r.net };
});
route('POST', '/api/payroll/revision', ({ user, body }) => {
  if (!canEditSalary(user)) forbid('Salary records can only be modified by salary-authorized users.');
  const empId = intOrNull(body.employee_id); one('SELECT 1 FROM employees WHERE id=?', empId) || bad('Select an employee.');
  const d = date(body.revision_date, 'Revision date') || bad('Revision date is required.');
  const o = { old_basic: num(body.old_basic, 'Previous basic'), new_basic: num(body.new_basic, 'New basic') };
  run('INSERT INTO salary_revisions (employee_id, revision_date, old_basic, new_basic, reason, created_by) VALUES (?,?,?,?,?,?)', empId, d, o.old_basic, o.new_basic, str(body.reason, 300), user.id);
  audit(user, 'salary', empId, 'revision', null, { ...o, revision_date: d, reason: body.reason });
  return { ok: true };
});
route('GET', '/api/audit', ({ user, query }) => {
  if (!isLead(user) && !canEditSalary(user)) forbid();
  const scopes = []; if (isLead(user)) scopes.push('grade', 'promotion', 'profile', 'access'); if (canEditSalary(user)) scopes.push('salary');
  const rows = q(`SELECT a.*, u.display_name, e.full_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN employees e ON e.id=a.employee_id
                  WHERE scope IN (${scopes.map(() => '?').join(',')}) ORDER BY a.id DESC LIMIT 300`, ...scopes);
  return query.scope ? rows.filter(r => r.scope === query.scope) : rows;
});

// --- categories ---
route('GET', '/api/categories', () => q(`SELECT c.*, (SELECT COUNT(*) FROM tasks t WHERE t.category_id=c.id) task_count,
  (SELECT COUNT(*) FROM tasks t WHERE t.category_id=c.id AND t.status='Completed') done_count FROM categories c ORDER BY custom, name`));
route('POST', '/api/categories', ({ user, body }) => {
  const name = str(body.name, 60) || bad('Category name is required.');
  if (one('SELECT 1 FROM categories WHERE lower(name)=lower(?)', name)) bad('Category already exists.');
  const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#4F5BF5';
  const id = run('INSERT INTO categories (name, color, icon, custom) VALUES (?,?,?,1)', name, color, 'tag').lastInsertRowid;
  logActivity(user, 'create', 'category', id, `added marketing category “${name}”`); return { id };
});
route('DELETE', '/api/categories/:id', ({ user, params }) => {
  needLead(user); const c = one('SELECT * FROM categories WHERE id=?', params.id) || notFound();
  if (!c.custom) bad('Built-in categories cannot be removed.');
  run('DELETE FROM categories WHERE id=?', c.id); logActivity(user, 'delete', 'category', c.id, `removed category “${c.name}”`); return { ok: true };
});

// --- projects ---
function cleanProject(b) {
  const o = {
    name: str(b.name, 150), description: str(b.description, 4000), owner_id: intOrNull(b.owner_id),
    members: JSON.stringify((Array.isArray(b.members) ? b.members : []).map(Number).filter(n => one('SELECT 1 FROM employees WHERE id=?', n))),
    start_date: date(b.start_date, 'Start date'), deadline: date(b.deadline, 'Deadline'), completion_date: date(b.completion_date, 'Completion date'),
    budget: b.budget === '' || b.budget == null ? null : num(b.budget, 'Budget'),
    auto_progress: b.auto_progress ? 1 : 0, progress: Math.min(100, Math.max(0, parseInt(b.progress, 10) || 0)),
    status: oneOf(b.status, ENUMS.projectStatus, 'Status', 'Planning'), notes: str(b.notes, 4000),
  };
  if (!o.name) bad('Project name is required.');
  if (o.start_date && o.deadline && o.deadline < o.start_date) bad('Deadline must be after the start date.');
  if (o.status === 'Completed') { o.progress = 100; o.completion_date = o.completion_date || today(); }
  return o;
}
route('GET', '/api/projects', () => q(`SELECT p.*, u.display_name owner_name,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) task_count, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.status='Completed') done_count
  FROM projects p LEFT JOIN users u ON u.id=p.owner_id ORDER BY CASE p.status WHEN 'In Progress' THEN 0 WHEN 'Planning' THEN 1 WHEN 'On Hold' THEN 2 ELSE 3 END, p.deadline`));
route('GET', '/api/projects/:id', ({ params }) => {
  const p = one('SELECT p.*, u.display_name owner_name FROM projects p LEFT JOIN users u ON u.id=p.owner_id WHERE p.id=?', params.id) || notFound();
  return {
    ...p, tasks: q('SELECT t.*, e.full_name assignee FROM tasks t LEFT JOIN employees e ON e.id=t.assignee_id WHERE project_id=? ORDER BY due_date', p.id),
    content: q('SELECT * FROM content WHERE project_id=? ORDER BY publish_date', p.id),
    comments: q("SELECT c.*, u.display_name, u.photo FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE entity_type='project' AND entity_id=? ORDER BY c.id", p.id),
    files: q("SELECT * FROM attachments WHERE entity_type='project' AND entity_id=? ORDER BY id DESC", p.id),
  };
});
route('POST', '/api/projects', ({ user, body }) => {
  needLead(user); const o = cleanProject(body); o.owner_id = o.owner_id || user.id; o.created_by = user.id;
  const k = Object.keys(o); const id = run(`INSERT INTO projects (${k}) VALUES (${k.map(() => '?')})`, ...k.map(x => o[x])).lastInsertRowid;
  logActivity(user, 'create', 'project', id, `created project “${o.name}”`);
  notify(JSON.parse(o.members).map(userForEmployee), `You were added to project “${o.name}”`, `#/projects/${id}`);
  return { id };
});
route('PUT', '/api/projects/:id', ({ user, params, body }) => {
  needLead(user); const p = one('SELECT * FROM projects WHERE id=?', params.id) || notFound(); const o = cleanProject({ ...p, members: JSON.parse(p.members), ...body });
  const k = Object.keys(o); run(`UPDATE projects SET ${k.map(x => x + '=?')}, updated_at=datetime('now') WHERE id=?`, ...k.map(x => o[x]), p.id);
  refreshProjectProgress(p.id);
  logActivity(user, 'update', 'project', p.id, `updated project “${o.name}”${o.status !== p.status ? ` → ${o.status}` : ''}`);
  return { ok: true };
});
route('DELETE', '/api/projects/:id', ({ user, params }) => {
  needLead(user); const p = one('SELECT * FROM projects WHERE id=?', params.id) || notFound();
  run('DELETE FROM projects WHERE id=?', p.id); logActivity(user, 'delete', 'project', p.id, `deleted project “${p.name}”`); return { ok: true };
});
route('POST', '/api/projects/:id/comments', ({ user, params, body }) => {
  const p = one('SELECT * FROM projects WHERE id=?', params.id) || notFound(); const b = str(body.body, 4000) || bad('Comment cannot be empty.');
  run("INSERT INTO comments (entity_type, entity_id, user_id, body) VALUES ('project',?,?,?)", p.id, user.id, b);
  notify([...JSON.parse(p.members).map(userForEmployee), ...leadIds()].filter(id => id !== user.id), `${user.display_name} commented on “${p.name}”`, `#/projects/${p.id}`);
  logActivity(user, 'comment', 'project', p.id, `commented on project “${p.name}”`); return { ok: true };
});

// --- tasks ---
const taskSelect = `SELECT t.*, e.full_name assignee, e.photo assignee_photo, p.name project_name, c.name category_name, c.color category_color, u.display_name created_by_name, a.display_name approved_by_name,
  (SELECT COUNT(*) FROM comments cm WHERE cm.entity_type='task' AND cm.entity_id=t.id) comment_count
  FROM tasks t LEFT JOIN employees e ON e.id=t.assignee_id LEFT JOIN projects p ON p.id=t.project_id LEFT JOIN categories c ON c.id=t.category_id
  LEFT JOIN users u ON u.id=t.created_by LEFT JOIN users a ON a.id=t.approved_by`;
route('GET', '/api/tasks', () => q(taskSelect + ' ORDER BY t.id DESC'));
route('GET', '/api/tasks/:id', ({ params }) => {
  const t = one(taskSelect + ' WHERE t.id=?', params.id) || notFound();
  return {
    ...t, comments: q("SELECT c.*, u.display_name, u.photo FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE entity_type='task' AND entity_id=? ORDER BY c.id", t.id),
    files: q("SELECT a.*, u.display_name FROM attachments a LEFT JOIN users u ON u.id=a.uploaded_by WHERE entity_type='task' AND entity_id=? ORDER BY a.id DESC", t.id),
    history: q("SELECT a.*, u.display_name FROM activity_log a LEFT JOIN users u ON u.id=a.user_id WHERE entity_type='task' AND entity_id=? ORDER BY a.id DESC", t.id),
  };
});
function cleanTask(b, existing) {
  const o = {};
  if ('title' in b) o.title = str(b.title, 200) || bad('Task title is required.');
  if ('description' in b) o.description = str(b.description, 8000);
  if ('assignee_id' in b) { o.assignee_id = intOrNull(b.assignee_id); if (o.assignee_id && !one('SELECT 1 FROM employees WHERE id=?', o.assignee_id)) bad('Unknown employee.'); }
  if ('project_id' in b) o.project_id = intOrNull(b.project_id);
  if ('category_id' in b) o.category_id = intOrNull(b.category_id);
  if ('priority' in b) o.priority = oneOf(b.priority, ENUMS.priority, 'Priority', 'Medium');
  if ('start_date' in b) o.start_date = date(b.start_date, 'Start date');
  if ('due_date' in b) o.due_date = date(b.due_date, 'Due date');
  if ('status' in b) o.status = oneOf(b.status, ENUMS.taskStatus, 'Status', 'Not Started');
  if ('progress' in b) o.progress = Math.min(100, Math.max(0, parseInt(b.progress, 10) || 0));
  if ('links' in b) o.links = str(b.links, 4000);
  if ('notes' in b) o.notes = str(b.notes, 8000);
  const sd = o.start_date ?? existing?.start_date, dd = o.due_date ?? existing?.due_date;
  if (sd && dd && dd < sd) bad('Due date must be on or after the start date.');
  return o;
}
route('POST', '/api/tasks', ({ user, body }) => {
  const o = cleanTask({ status: 'Not Started', priority: 'Medium', ...body });
  if (!o.title) bad('Task title is required.');
  if (!isLead(user)) { // members may create tasks for themselves; lead assigns to anyone
    if (o.assignee_id && o.assignee_id !== user.employee_id) forbid('Only the Lead can assign tasks to other members.');
    o.assignee_id = user.employee_id; if (o.status === 'Completed') o.status = 'Pending Review';
  }
  if (o.status === 'Completed') { o.completion_date = today(); o.progress = 100; o.approved_by = user.id; }
  o.created_by = user.id;
  const k = Object.keys(o); const id = run(`INSERT INTO tasks (${k}) VALUES (${k.map(() => '?')})`, ...k.map(x => o[x])).lastInsertRowid;
  const who = o.assignee_id ? one('SELECT full_name FROM employees WHERE id=?', o.assignee_id).full_name : 'unassigned';
  logActivity(user, 'create', 'task', id, `created task “${o.title}” and assigned to ${who}`);
  const au = userForEmployee(o.assignee_id); if (au && au !== user.id) notify([au], `New task assigned: “${o.title}”${o.due_date ? ` (due ${o.due_date})` : ''}`, `#/tasks/${id}`, 'task');
  refreshProjectProgress(o.project_id);
  return { id };
});
route('PUT', '/api/tasks/:id', ({ user, params, body }) => {
  const t = one('SELECT * FROM tasks WHERE id=?', params.id) || notFound();
  const mine = t.assignee_id && t.assignee_id === user.employee_id;
  let o = cleanTask(body, t);
  if (!isLead(user)) {
    if (!mine && t.created_by !== user.id) forbid('You can only update tasks assigned to you.');
    // members update progress/status/notes/links; reassignment & priority are Lead decisions
    const allowed = t.created_by === user.id ? ['title', 'description', 'project_id', 'category_id', 'start_date', 'due_date', 'status', 'progress', 'links', 'notes'] : ['status', 'progress', 'links', 'notes'];
    o = Object.fromEntries(Object.entries(o).filter(([k]) => allowed.includes(k)));
    if (o.status === 'Completed') o.status = 'Pending Review'; // completion requires Lead approval
    if (o.status === 'Revision Required') bad('Only the Lead can request revisions.');
  }
  if (o.status && o.status !== t.status) {
    if (o.status === 'Completed') { o.completion_date = today(); o.progress = 100; o.approved_by = user.id; }
    else { o.completion_date = null; o.approved_by = null; }
    if (o.status === 'Revision Required') o.revision_count = (t.revision_count || 0) + 1;
    if (o.status === 'Pending Review') o.progress = Math.max(o.progress ?? t.progress, 90);
  }
  const k = Object.keys(o); if (!k.length) return { ok: true };
  run(`UPDATE tasks SET ${k.map(x => x + '=?')}, updated_at=datetime('now') WHERE id=?`, ...k.map(x => o[x]), t.id);
  const title = o.title || t.title;
  // activity + notifications
  if (o.status && o.status !== t.status) {
    logActivity(user, o.status === 'Completed' ? 'approve' : 'status', 'task', t.id, `moved “${title}” from ${t.status} to ${o.status}`);
    const au = userForEmployee(t.assignee_id);
    if (o.status === 'Pending Review') notify(leadIds().filter(i => i !== user.id), `Review requested: “${title}”`, `#/tasks/${t.id}`, 'approval');
    if (o.status === 'Completed' && au && au !== user.id) notify([au], `Task approved: “${title}” 🎉`, `#/tasks/${t.id}`, 'success');
    if (o.status === 'Revision Required' && au) notify([au], `Revision requested on “${title}”${body.revision_note ? ': ' + String(body.revision_note).slice(0, 140) : ''}`, `#/tasks/${t.id}`, 'warning');
    if (body.revision_note) run("INSERT INTO comments (entity_type, entity_id, user_id, body) VALUES ('task',?,?,?)", t.id, user.id, 'Revision requested: ' + str(body.revision_note, 2000));
  }
  if ('assignee_id' in o && o.assignee_id !== t.assignee_id) {
    const who = o.assignee_id ? one('SELECT full_name FROM employees WHERE id=?', o.assignee_id).full_name : 'nobody';
    logActivity(user, 'assign', 'task', t.id, `reassigned “${title}” to ${who}`);
    const au = userForEmployee(o.assignee_id); if (au && au !== user.id) notify([au], `Task assigned to you: “${title}”`, `#/tasks/${t.id}`, 'task');
  }
  const other = k.filter(x => !['status', 'assignee_id', 'completion_date', 'approved_by', 'revision_count', 'progress'].includes(x));
  if (other.length) logActivity(user, 'update', 'task', t.id, `edited “${title}” (${other.join(', ').replace(/_/g, ' ')})`);
  else if ('progress' in o && o.progress !== t.progress && !o.status) logActivity(user, 'progress', 'task', t.id, `updated progress of “${title}” to ${o.progress}%`);
  refreshProjectProgress(t.project_id); if (o.project_id && o.project_id !== t.project_id) refreshProjectProgress(o.project_id);
  return { ok: true };
});
route('DELETE', '/api/tasks/:id', ({ user, params }) => {
  const t = one('SELECT * FROM tasks WHERE id=?', params.id) || notFound();
  if (!isLead(user) && t.created_by !== user.id) forbid('Only the Lead or the task creator can delete a task.');
  run('DELETE FROM tasks WHERE id=?', t.id); run("DELETE FROM comments WHERE entity_type='task' AND entity_id=?", t.id);
  logActivity(user, 'delete', 'task', t.id, `deleted task “${t.title}”`); refreshProjectProgress(t.project_id); return { ok: true };
});
route('POST', '/api/tasks/:id/comments', ({ user, params, body }) => {
  const t = one('SELECT * FROM tasks WHERE id=?', params.id) || notFound(); const b = str(body.body, 4000) || bad('Comment cannot be empty.');
  run("INSERT INTO comments (entity_type, entity_id, user_id, body) VALUES ('task',?,?,?)", t.id, user.id, b);
  logActivity(user, 'comment', 'task', t.id, `commented on “${t.title}”`);
  notify([userForEmployee(t.assignee_id), t.created_by, ...leadIds()].filter(i => i && i !== user.id), `${user.display_name} commented on “${t.title}”`, `#/tasks/${t.id}`);
  return { ok: true };
});

// --- content calendar ---
function cleanContent(b) {
  const o = {
    title: str(b.title, 200), platform: str(b.platform, 60), content_type: str(b.content_type, 60), assignee_id: intOrNull(b.assignee_id),
    project_id: intOrNull(b.project_id), campaign: str(b.campaign, 150), publish_date: date(b.publish_date, 'Publishing date'),
    caption: str(b.caption, 8000), script: str(b.script, 20000), reference_links: str(b.reference_links, 4000), stage: oneOf(b.stage, ENUMS.stage, 'Stage', 'Idea'),
  };
  if (!o.title) bad('Content title is required.'); return o;
}
const APPROVAL_STAGES = ['Approved', 'Scheduled', 'Published'];
route('GET', '/api/content', () => q('SELECT c.*, e.full_name assignee, e.photo assignee_photo, p.name project_name, a.display_name approved_by_name FROM content c LEFT JOIN employees e ON e.id=c.assignee_id LEFT JOIN projects p ON p.id=c.project_id LEFT JOIN users a ON a.id=c.approved_by ORDER BY publish_date'));
route('GET', '/api/content/:id', ({ params }) => {
  const c = one('SELECT c.*, e.full_name assignee, a.display_name approved_by_name FROM content c LEFT JOIN employees e ON e.id=c.assignee_id LEFT JOIN users a ON a.id=c.approved_by WHERE c.id=?', params.id) || notFound();
  return { ...c, files: q("SELECT * FROM attachments WHERE entity_type='content' AND entity_id=? ORDER BY id DESC", c.id), comments: q("SELECT c.*, u.display_name FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE entity_type='content' AND entity_id=? ORDER BY c.id", c.id) };
});
route('POST', '/api/content', ({ user, body }) => {
  const o = cleanContent(body);
  if (!isLead(user) && APPROVAL_STAGES.includes(o.stage)) o.stage = 'Review';
  if (APPROVAL_STAGES.includes(o.stage)) o.approved_by = user.id;
  o.created_by = user.id; const k = Object.keys(o);
  const id = run(`INSERT INTO content (${k}) VALUES (${k.map(() => '?')})`, ...k.map(x => o[x])).lastInsertRowid;
  logActivity(user, 'create', 'content', id, `added “${o.title}” to the content calendar`);
  if (o.stage === 'Review') notify(leadIds().filter(i => i !== user.id), `Content awaiting approval: “${o.title}”`, `#/calendar?item=${id}`, 'approval');
  return { id };
});
route('PUT', '/api/content/:id', ({ user, params, body }) => {
  const c = one('SELECT * FROM content WHERE id=?', params.id) || notFound(); const o = cleanContent({ ...c, ...body });
  if (!isLead(user)) {
    const prevApproved = APPROVAL_STAGES.includes(c.stage);
    // members may move approved items to Scheduled/Published, but cannot approve
    if (o.stage === 'Approved' && c.stage !== 'Approved') bad('Only the Lead can approve content.');
    if (['Scheduled', 'Published'].includes(o.stage) && !prevApproved) bad('Content must be approved by the Lead before scheduling or publishing.');
  }
  if (o.stage === 'Approved' && c.stage !== 'Approved') o.approved_by = user.id;
  const k = Object.keys(o); run(`UPDATE content SET ${k.map(x => x + '=?')}, updated_at=datetime('now') WHERE id=?`, ...k.map(x => o[x]), c.id);
  if (o.stage !== c.stage) {
    logActivity(user, o.stage === 'Approved' ? 'approve' : 'status', 'content', c.id, `moved content “${o.title}” from ${c.stage} to ${o.stage}`);
    if (o.stage === 'Review') notify(leadIds().filter(i => i !== user.id), `Content awaiting approval: “${o.title}”`, `#/calendar?item=${c.id}`, 'approval');
    if (o.stage === 'Approved') notify([userForEmployee(o.assignee_id)].filter(i => i !== user.id), `Content approved: “${o.title}”`, `#/calendar?item=${c.id}`, 'success');
  } else logActivity(user, 'update', 'content', c.id, `edited content “${o.title}”`);
  return { ok: true };
});
route('DELETE', '/api/content/:id', ({ user, params }) => {
  const c = one('SELECT * FROM content WHERE id=?', params.id) || notFound();
  if (!isLead(user) && c.created_by !== user.id) forbid();
  run('DELETE FROM content WHERE id=?', c.id); logActivity(user, 'delete', 'content', c.id, `removed content “${c.title}”`); return { ok: true };
});

// --- uploads ---
const ALLOWED_EXT = /\.(png|jpe?g|gif|webp|svg|pdf|docx?|xlsx?|pptx?|txt|csv|mp4|mov|mp3|wav|zip|psd|ai)$/i;
function saveUpload(body, user, entity_type, entity_id, imageOnly = false) {
  const name = path.basename(String(body.filename || 'file')).replace(/[^\w.\- ]/g, '_').slice(0, 120);
  if (!ALLOWED_EXT.test(name)) bad('This file type is not allowed.');
  if (imageOnly && !/\.(png|jpe?g|gif|webp)$/i.test(name)) bad('Profile photos must be PNG, JPG, GIF or WebP.');
  const m = /^data:([^;]*);base64,(.*)$/s.exec(String(body.data || '')); if (!m) bad('Invalid file data.');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > 10 * 1024 * 1024) bad('Files must be 10 MB or smaller.');
  const stored = crypto.randomBytes(12).toString('hex') + path.extname(name).toLowerCase();
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
  const id = run('INSERT INTO attachments (entity_type, entity_id, filename, stored, mime, size, uploaded_by) VALUES (?,?,?,?,?,?,?)', entity_type, entity_id, name, stored, m[1], buf.length, user.id).lastInsertRowid;
  return { id, url: '/uploads/' + stored, filename: name };
}
route('POST', '/api/upload', ({ user, body }) => {
  const et = oneOf(body.entity_type, ['task', 'project', 'content'], 'Entity'); const eid = intOrNull(body.entity_id) || bad('Missing entity.');
  const f = saveUpload(body, user, et, eid);
  logActivity(user, 'upload', et, eid, `uploaded “${f.filename}”`);
  if (et === 'task') { const t = one('SELECT title FROM tasks WHERE id=?', eid); notify(leadIds().filter(i => i !== user.id), `${user.display_name} uploaded a deliverable to “${t?.title}”`, `#/tasks/${eid}`); }
  return f;
});
route('DELETE', '/api/attachments/:id', ({ user, params }) => {
  const a = one('SELECT * FROM attachments WHERE id=?', params.id) || notFound();
  if (!isLead(user) && a.uploaded_by !== user.id) forbid();
  run('DELETE FROM attachments WHERE id=?', a.id); try { fs.unlinkSync(path.join(UPLOAD_DIR, a.stored)); } catch { }
  return { ok: true };
});

// --- communication ---
route('GET', '/api/announcements', () => q('SELECT a.*, u.display_name, u.photo FROM announcements a LEFT JOIN users u ON u.id=a.user_id ORDER BY pinned DESC, id DESC'));
route('POST', '/api/announcements', ({ user, body }) => {
  needLead(user); const t = str(body.title, 200) || bad('Title is required.');
  const id = run('INSERT INTO announcements (user_id, title, body, pinned) VALUES (?,?,?,?)', user.id, t, str(body.body, 8000), body.pinned ? 1 : 0).lastInsertRowid;
  notify(q('SELECT id FROM users WHERE active=1 AND id!=?', user.id).map(r => r.id), `📣 ${t}`, '#/communication', 'announcement');
  logActivity(user, 'create', 'announcement', id, `posted announcement “${t}”`); return { id };
});
route('DELETE', '/api/announcements/:id', ({ user, params }) => { needLead(user); run('DELETE FROM announcements WHERE id=?', params.id); return { ok: true }; });
route('GET', '/api/messages', ({ query }) => q('SELECT m.*, u.display_name, u.photo, u.role FROM messages m LEFT JOIN users u ON u.id=m.user_id WHERE channel=? ORDER BY m.id DESC LIMIT 200', String(query.channel || 'general')).reverse());
route('POST', '/api/messages', ({ user, body }) => {
  const b = str(body.body, 4000) || bad('Message cannot be empty.'); const ch = /^[a-z0-9:_-]{1,40}$/.test(body.channel || '') ? body.channel : 'general';
  const id = run('INSERT INTO messages (channel, user_id, body) VALUES (?,?,?)', ch, user.id, b).lastInsertRowid;
  (b.match(/@([a-z0-9._-]+)/gi) || []).forEach(m => { const u = one('SELECT id FROM users WHERE lower(username)=lower(?)', m.slice(1)); if (u && u.id !== user.id) notify([u.id], `${user.display_name} mentioned you in #${ch}`, '#/communication'); });
  return { id };
});
route('GET', '/api/updates', () => q('SELECT d.*, u.display_name, u.photo, u.designation FROM daily_updates d LEFT JOIN users u ON u.id=d.user_id ORDER BY date DESC, id DESC LIMIT 100'));
route('POST', '/api/updates', ({ user, body }) => {
  const done = str(body.done, 4000) || bad('Tell the team what you worked on.');
  const id = run('INSERT INTO daily_updates (user_id, date, done, next, blockers) VALUES (?,?,?,?,?)', user.id, date(body.date, 'Date') || today(), done, str(body.next, 4000), str(body.blockers, 2000)).lastInsertRowid;
  logActivity(user, 'create', 'update', id, 'posted a daily work update');
  if (str(body.blockers)) notify(leadIds().filter(i => i !== user.id), `${user.display_name} reported a blocker`, '#/communication?tab=updates', 'warning');
  return { id };
});
route('GET', '/api/notifications', ({ user }) => q('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50', user.id));
route('POST', '/api/notifications/read', ({ user, body }) => { if (body.id) run('UPDATE notifications SET read=1 WHERE id=? AND user_id=?', body.id, user.id); else run('UPDATE notifications SET read=1 WHERE user_id=?', user.id); return { ok: true }; });
route('GET', '/api/activity', ({ query }) => {
  const lim = Math.min(500, Number(query.limit) || 100);
  return q('SELECT a.*, u.display_name, u.photo FROM activity_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT ?', lim);
});

// --- Daily work log: what was done each day, hours (client / internal), submission, folder and Drive link ---
// Members log their own work; the Lead sees and edits everyone's. Others cannot see it.
const urlOrNull = (v) => { v = str(v, 1000); if (v && !/^https?:\/\/\S+$/i.test(v)) bad('Drive link must be a full link starting with https://'); return v; };
function readLog(user, body, existing) {
  const empId = existing ? existing.employee_id : (isLead(user) ? intOrNull(body.employee_id) : user.employee_id);
  if (!empId || !one('SELECT 1 FROM employees WHERE id=?', empId)) bad('Select an employee.');
  if (!canSeePrivate(user, empId)) forbid();
  const v = (k, fn) => body[k] !== undefined ? fn(body[k]) : existing?.[k] ?? null;
  const hours = v('hours', (x) => { if (x == null || x === '') return null; const n = Number(x); if (!Number.isFinite(n) || n < 0 || n > 24) bad('Hours must be between 0 and 24.'); return Math.round(n * 100) / 100; });
  const out = {
    employee_id: empId, date: v('date', (x) => date(x, 'Date')) || bad('Date is required.'),
    description: v('description', (x) => str(x, 2000)) || bad('Describe the work done.'),
    client: v('client', (x) => str(x, 200)), hour_type: v('hour_type', (x) => oneOf(x, ENUMS.hourType, 'Hour type')) || 'Internal', hours,
    status: v('status', (x) => oneOf(x, ENUMS.workStatus, 'Status')) || 'Completed',
    submitted: v('submitted', (x) => x === true || x === 1 || x === '1' || x === 'on' || x === 'true' ? 1 : 0) ?? 0,
    output: v('output', (x) => str(x, 500)), folder: v('folder', (x) => str(x, 500)), drive_link: v('drive_link', urlOrNull),
    task_id: v('task_id', intOrNull), notes: v('notes', (x) => str(x, 2000)),
  };
  if (out.task_id && !one('SELECT 1 FROM tasks WHERE id=?', out.task_id)) out.task_id = null;
  return out;
}
// ---------- Channel analytics (department-level, monthly figures per channel) ----------
// Marketing reach is department information, not personal data: every signed-in user can see it; only the Lead changes it.
route('GET', '/api/channel-stats', () => {
  const rows = q('SELECT month, channel, metric, value FROM channel_stats ORDER BY month, channel');
  const order = q('SELECT channel, MIN(id) first FROM channel_stats GROUP BY channel ORDER BY first').map(r => r.channel);
  return { rows, channels: order, months: [...new Set(rows.map(r => r.month))].sort(), metrics: [...new Set(rows.map(r => r.metric))] };
});
// Save one month: { month: 'YYYY-MM', metric, values: { Website: 120, Instagram: '' } } – an empty value removes that figure.
route('PUT', '/api/channel-stats', ({ user, body }) => {
  needLead(user);
  const month = MONTH_RE.test(body.month || '') ? body.month : bad('Choose a month.');
  const metric = str(body.metric, 80) || ''; const values = body.values && typeof body.values === 'object' ? body.values : bad('No values to save.');
  let changed = 0;
  for (const [ch, raw] of Object.entries(values)) {
    const channel = str(ch, 60); if (!channel) continue;
    if (raw == null || String(raw).trim() === '') { changed += run('DELETE FROM channel_stats WHERE month=? AND channel=? AND metric=?', month, channel, metric).changes; continue; }
    const value = Number(String(raw).replace(/[,\s]/g, '')); if (!Number.isFinite(value) || value < 0) bad(`${channel}: enter a number.`);
    const cur = one('SELECT value FROM channel_stats WHERE month=? AND channel=? AND metric=?', month, channel, metric);
    if (cur && cur.value === value) continue;
    run(`INSERT INTO channel_stats (month, channel, metric, value, updated_by) VALUES (?,?,?,?,?) ON CONFLICT(month, channel, metric) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=datetime('now')`, month, channel, metric, value, user.id);
    changed++;
  }
  if (changed) logActivity(user, 'update', 'system', null, `updated channel analytics for ${month}`);
  return { ok: true, changed };
});
route('DELETE', '/api/channel-stats/:channel', ({ user, params }) => {
  needLead(user); const n = run('DELETE FROM channel_stats WHERE channel=?', params.channel).changes;
  logActivity(user, 'delete', 'system', null, `removed channel “${params.channel}” from analytics`); return { ok: true, removed: n };
});
route('GET', '/api/worklogs', ({ user, query }) => {
  const empId = Number(query.employee_id) || user.employee_id || bad('Select an employee.');
  if (!canSeePrivate(user, empId)) forbid('Work logs are visible only to the employee and the Lead.');
  const e = one('SELECT id, emp_code, full_name, photo, designation FROM employees WHERE id=?', empId) || notFound();
  const month = MONTH_RE.test(query.month || '') ? query.month : today().slice(0, 7);
  const att = q('SELECT * FROM attendance WHERE employee_id=? AND substr(date,1,7)=? ORDER BY date', empId, month);
  const logs = q('SELECT w.*, t.title task_title FROM work_logs w LEFT JOIN tasks t ON t.id=w.task_id WHERE w.employee_id=? AND substr(w.date,1,7)=? ORDER BY w.date DESC, w.id', empId, month);
  const dates = [...new Set([...att.map(r => r.date), ...logs.map(l => l.date)])].sort().reverse();
  const days = dates.map(d => { const a = att.find(r => r.date === d) || null; const l = logs.filter(x => x.date === d); return { date: d, attendance: a && { status: a.status, shift: a.shift, check_in: a.check_in, check_out: a.check_out, hours: a.hours, ot_hours: a.ot_hours, client_hours: a.client_hours, internal_hours: a.internal_hours, notes: a.notes }, logs: l, hours: dayHours(a, l) }; });
  const s = attendanceSummary(empId, month); delete s.records;
  return { employee: e, month, days, summary: { ...s, shiftHours: Math.round(days.reduce((a, d) => a + d.hours.shift, 0) * 10) / 10, completedEntries: logs.filter(l => l.status === 'Completed').length },
    months: q("SELECT DISTINCT m FROM (SELECT substr(date,1,7) m FROM attendance WHERE employee_id=? UNION SELECT substr(date,1,7) FROM work_logs WHERE employee_id=?) ORDER BY m DESC", empId, empId).map(r => r.m).slice(0, 18),
    tasks: q("SELECT id, title FROM tasks WHERE assignee_id=? AND status != 'Completed' ORDER BY due_date", empId) };
});
route('POST', '/api/worklogs', ({ user, body }) => {
  const w = readLog(user, body);
  const id = run(`INSERT INTO work_logs (employee_id, date, description, client, hour_type, hours, status, submitted, output, folder, drive_link, task_id, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    w.employee_id, w.date, w.description, w.client, w.hour_type, w.hours, w.status, w.submitted, w.output, w.folder, w.drive_link, w.task_id, w.notes, user.id).lastInsertRowid;
  logActivity(user, 'create', 'worklog', id, `logged work for ${w.date}: ${w.description.slice(0, 80)}${w.submitted ? ' (submitted)' : ''}`);
  if (!isLead(user) && w.submitted) notify(leadIds(), `${user.display_name} submitted: ${w.description.slice(0, 80)}`, `#/worklog?emp=${w.employee_id}&month=${w.date.slice(0, 7)}`);
  return { id };
});
route('PUT', '/api/worklogs/:id', ({ user, params, body }) => {
  const ex = one('SELECT * FROM work_logs WHERE id=?', params.id) || notFound(); const w = readLog(user, body, ex);
  run(`UPDATE work_logs SET date=?, description=?, client=?, hour_type=?, hours=?, status=?, submitted=?, output=?, folder=?, drive_link=?, task_id=?, notes=?, updated_at=datetime('now') WHERE id=?`,
    w.date, w.description, w.client, w.hour_type, w.hours, w.status, w.submitted, w.output, w.folder, w.drive_link, w.task_id, w.notes, ex.id);
  return { ok: true };
});
route('DELETE', '/api/worklogs/:id', ({ user, params }) => {
  const ex = one('SELECT * FROM work_logs WHERE id=?', params.id) || notFound(); if (!canSeePrivate(user, ex.employee_id)) forbid();
  run('DELETE FROM work_logs WHERE id=?', ex.id); logActivity(user, 'delete', 'worklog', ex.id, `removed a work-log entry for ${ex.date}`); return { ok: true };
});

// --- KPI scorecards (monthly targets per member) ---
// Visible to the Lead and to the employee themself; only the Lead sets targets and scores.
function kpiCard(empId, month) {
  const kpis = q('SELECT id, name, target, weight, sort FROM kpis WHERE employee_id=? ORDER BY sort, id', empId);
  const sc = Object.fromEntries(q('SELECT s.kpi_id, s.score, s.note FROM kpi_scores s JOIN kpis k ON k.id=s.kpi_id WHERE k.employee_id=? AND s.month=?', empId, month).map(x => [x.kpi_id, x]));
  const items = kpis.map(k => ({ ...k, score: sc[k.id]?.score ?? null, note: sc[k.id]?.note ?? null }));
  const scored = items.filter(i => i.score != null); const w = scored.reduce((a, i) => a + (i.weight || 0), 0);
  const total = !scored.length ? null : Math.round(w ? scored.reduce((a, i) => a + i.score * (i.weight || 0), 0) / w : scored.reduce((a, i) => a + i.score, 0) / scored.length);
  const history = q('SELECT s.month, SUM(s.score * k.weight) / NULLIF(SUM(k.weight), 0) w, AVG(s.score) a FROM kpi_scores s JOIN kpis k ON k.id=s.kpi_id WHERE k.employee_id=? AND s.score IS NOT NULL GROUP BY s.month ORDER BY s.month', empId).map(h => ({ month: h.month, total: Math.round(h.w ?? h.a) }));
  return { employee_id: empId, month, items, total, scored: scored.length, weightTotal: Math.round(kpis.reduce((a, k) => a + (k.weight || 0), 0)), history };
}
const kpiWeight = (v) => { if (v == null || v === '') return 0; const n = Number(String(v).replace('%', '')); if (!Number.isFinite(n) || n < 0 || n > 100) bad('Weight must be between 0 and 100 (%).'); return n; };
route('GET', '/api/kpis', ({ user, query }) => {
  const month = MONTH_RE.test(query.month || '') ? query.month : new Date().toISOString().slice(0, 7);
  const emps = q("SELECT id, full_name, photo, designation, grade FROM employees WHERE IFNULL(employment_status,'Active') != 'Exited' ORDER BY id").filter(e => (!query.employee_id || e.id === Number(query.employee_id)) && canSeePrivate(user, e.id));
  return emps.map(e => ({ ...e, ...kpiCard(e.id, month) }));
});
route('POST', '/api/kpis', ({ user, body }) => {
  needLead(user); const empId = intOrNull(body.employee_id); one('SELECT 1 FROM employees WHERE id=?', empId) || bad('Select an employee.');
  const name = str(body.name, 200) || bad('KPI name is required.');
  if (one('SELECT 1 FROM kpis WHERE employee_id=? AND lower(name)=lower(?)', empId, name)) bad('This employee already has a KPI with that name.');
  const sort = (one('SELECT MAX(sort) m FROM kpis WHERE employee_id=?', empId)?.m ?? 0) + 1;
  const id = run('INSERT INTO kpis (employee_id, name, target, weight, sort) VALUES (?,?,?,?,?)', empId, name, str(body.target, 300), kpiWeight(body.weight), sort).lastInsertRowid;
  logActivity(user, 'create', 'kpi', id, `added KPI “${name}” for ${one('SELECT full_name FROM employees WHERE id=?', empId).full_name}`); return { id };
});
route('PUT', '/api/kpis/:id', ({ user, params, body }) => {
  needLead(user); const k = one('SELECT * FROM kpis WHERE id=?', params.id) || notFound();
  const name = body.name !== undefined ? (str(body.name, 200) || bad('KPI name is required.')) : k.name;
  run('UPDATE kpis SET name=?, target=?, weight=? WHERE id=?', name, body.target !== undefined ? str(body.target, 300) : k.target, body.weight !== undefined ? kpiWeight(body.weight) : k.weight, k.id);
  return { ok: true };
});
route('DELETE', '/api/kpis/:id', ({ user, params }) => {
  needLead(user); const k = one('SELECT * FROM kpis WHERE id=?', params.id) || notFound();
  run('DELETE FROM kpis WHERE id=?', k.id); logActivity(user, 'delete', 'kpi', k.id, `removed KPI “${k.name}”`); return { ok: true };
});
route('PUT', '/api/kpis-scores', ({ user, body }) => {
  needLead(user); const empId = intOrNull(body.employee_id); const month = MONTH_RE.test(body.month || '') ? body.month : bad('Month must be YYYY-MM.');
  const emp = one('SELECT id, full_name FROM employees WHERE id=?', empId) || bad('Select an employee.');
  let n = 0;
  for (const s of (Array.isArray(body.scores) ? body.scores : [])) {
    const k = one('SELECT id FROM kpis WHERE id=? AND employee_id=?', intOrNull(s.kpi_id), empId); if (!k) continue;
    if (s.score === '' || s.score == null) { run('DELETE FROM kpi_scores WHERE kpi_id=? AND month=?', k.id, month); continue; }
    const v = Number(String(s.score).replace('%', '')); if (!Number.isFinite(v) || v < 0 || v > 100) bad('Scores are % achieved, between 0 and 100.');
    run(`INSERT INTO kpi_scores (kpi_id, month, score, note, updated_by) VALUES (?,?,?,?,?) ON CONFLICT(kpi_id, month) DO UPDATE SET score=excluded.score, note=excluded.note, updated_by=excluded.updated_by, updated_at=datetime('now')`, k.id, month, v, str(s.note, 500), user.id); n++;
  }
  notify([userForEmployee(empId)], `Your KPI scorecard for ${month} was updated`, `#/employees/${empId}?tab=performance`, 'info');
  logActivity(user, 'update', 'kpi', empId, `scored ${n} KPIs for ${emp.full_name} (${month})`);
  return kpiCard(empId, month);
});

// --- performance reviews ---
route('GET', '/api/reviews', ({ user }) => q('SELECT r.*, e.full_name, e.photo, u.display_name reviewer FROM reviews r JOIN employees e ON e.id=r.employee_id LEFT JOIN users u ON u.id=r.reviewer_id ORDER BY period DESC, r.id DESC').filter(r => canSeePrivate(user, r.employee_id)));
route('POST', '/api/reviews', ({ user, body }) => {
  needLead(user); const empId = intOrNull(body.employee_id); one('SELECT 1 FROM employees WHERE id=?', empId) || bad('Select an employee.');
  const period = str(body.period, 10) || bad('Review period is required.');
  if (!/^\d{4}-(0[1-9]|1[0-2]|Q[1-4])$/.test(period)) bad('Period must be YYYY-MM (monthly) or YYYY-Q1..Q4 (quarterly).');
  const sc = (v) => { const n = intOrNull(v); if (n != null && (n < 1 || n > 5)) bad('Ratings must be 1–5.'); return n; };
  const id = run(`INSERT INTO reviews (employee_id, period, period_type, quality, collaboration, timeliness, creativity, strengths, improvements, feedback, goals, reviewer_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    empId, period, period.includes('Q') ? 'Quarterly' : 'Monthly', sc(body.quality), sc(body.collaboration), sc(body.timeliness), sc(body.creativity),
    str(body.strengths, 4000), str(body.improvements, 4000), str(body.feedback, 8000), str(body.goals, 4000), user.id).lastInsertRowid;
  notify([userForEmployee(empId)], `New performance feedback for ${period} is available`, `#/employees/${empId}?tab=performance`, 'info');
  logActivity(user, 'create', 'review', id, `shared ${period} performance feedback with ${one('SELECT full_name FROM employees WHERE id=?', empId).full_name}`);
  return { id };
});
route('POST', '/api/reviews/:id/ack', ({ user, params, body }) => {
  const r = one('SELECT * FROM reviews WHERE id=?', params.id) || notFound(); if (user.employee_id !== r.employee_id) forbid();
  run('UPDATE reviews SET employee_ack=1, employee_response=? WHERE id=?', str(body.response, 4000), r.id);
  notify(leadIds(), `${user.display_name} acknowledged their ${r.period} feedback`, `#/employees/${r.employee_id}?tab=performance`); return { ok: true };
});

// --- reports ---
route('GET', '/api/reports', ({ user, query }) => {
  const months = Math.min(12, Math.max(3, Number(query.months) || 6));
  const emps = q('SELECT id, full_name, emp_code, designation, grade, photo FROM employees ORDER BY id');
  const keys = []; const d = new Date(); for (let i = months - 1; i >= 0; i--) { const m = new Date(d.getFullYear(), d.getMonth() - i, 1); keys.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`); }
  const quarters = [...new Set(keys.map(k => `${k.slice(0, 4)}-Q${Math.ceil(Number(k.slice(5)) / 3)}`))];
  const weeks = []; for (let i = 7; i >= 0; i--) { const s = new Date(); s.setDate(s.getDate() - s.getDay() + 1 - i * 7); const e = new Date(s); e.setDate(s.getDate() + 6); weeks.push([s.toISOString().slice(0, 10), e.toISOString().slice(0, 10)]); }
  const priv = (id) => canSeePrivate(user, id);
  return {
    months: keys, quarters,
    members: emps.map(e => ({ ...e, stats: taskStats(e.id), monthly: monthlyReport(e.id, months), attendance: priv(e.id) ? keys.map(k => attendanceSummary(e.id, k).percentage) : null })),
    department: keys.map(k => ({ month: k, completed: one("SELECT COUNT(*) c FROM tasks WHERE status='Completed' AND substr(completion_date,1,7)=?", k).c, created: one('SELECT COUNT(*) c FROM tasks WHERE substr(created_at,1,7)=?', k).c, due: one('SELECT COUNT(*) c FROM tasks WHERE substr(due_date,1,7)=?', k).c, published: one("SELECT COUNT(*) c FROM content WHERE stage='Published' AND substr(publish_date,1,7)=?", k).c })),
    quarterly: quarters.map(qr => { const [y, qq] = qr.split('-Q'); const ms = [1, 2, 3].map(i => `${y}-${String((qq - 1) * 3 + i).padStart(2, '0')}`); const inQ = (col) => `substr(${col},1,7) IN (${ms.map(m => `'${m}'`)})`; return { quarter: qr, completed: one(`SELECT COUNT(*) c FROM tasks WHERE status='Completed' AND ${inQ('completion_date')}`).c, published: one(`SELECT COUNT(*) c FROM content WHERE stage='Published' AND ${inQ('publish_date')}`).c }; }),
    weekly: weeks.map(([s, e]) => ({ start: s, end: e, completed: one("SELECT COUNT(*) c FROM tasks WHERE status='Completed' AND completion_date BETWEEN ? AND ?", s, e).c, created: one('SELECT COUNT(*) c FROM tasks WHERE substr(created_at,1,10) BETWEEN ? AND ?', s, e).c })),
    projects: q('SELECT name, status, progress, deadline FROM projects ORDER BY id'),
    contentByPlatform: q("SELECT COALESCE(platform,'Other') platform, COUNT(*) total, SUM(CASE WHEN stage='Published' THEN 1 ELSE 0 END) published FROM content GROUP BY 1 ORDER BY 2 DESC"),
    contentByStage: q('SELECT stage, COUNT(*) n FROM content GROUP BY stage'),
    categories: q("SELECT c.name, c.color, COUNT(t.id) total, SUM(CASE WHEN t.status='Completed' THEN 1 ELSE 0 END) done FROM categories c LEFT JOIN tasks t ON t.category_id=c.id GROUP BY c.id HAVING total>0 ORDER BY total DESC"),
    statusDist: q('SELECT status, COUNT(*) n FROM tasks GROUP BY status'),
    campaigns: q("SELECT p.name, p.progress, p.status, (SELECT COUNT(*) FROM content c WHERE c.project_id=p.id) content_total, (SELECT COUNT(*) FROM content c WHERE c.project_id=p.id AND c.stage='Published') content_published, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) tasks, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.status='Completed') tasks_done FROM projects p ORDER BY p.id"),
  };
});

// --- users & settings ---
route('GET', '/api/users', ({ user }) => { needLead(user); return q('SELECT u.id, u.username, u.display_name, u.designation, u.role, u.employee_id, u.perm_salary, u.active, e.emp_code FROM users u LEFT JOIN employees e ON e.id=u.employee_id ORDER BY u.role, u.id'); });
route('POST', '/api/users/:id/reset', ({ user, params, body }) => {
  needLead(user); const u = one('SELECT * FROM users WHERE id=?', params.id) || notFound();
  const pw = String(body.password || ''); if (pw.length < 8) bad('Temporary password must be at least 8 characters.');
  const { hash, salt } = hashPassword(pw); run('UPDATE users SET pass_hash=?, salt=?, must_change_password=1 WHERE id=?', hash, salt, u.id);
  run('DELETE FROM sessions WHERE user_id=?', u.id);
  audit(user, 'access', u.employee_id, 'password-reset', null, { username: u.username }); return { ok: true };
});
route('PUT', '/api/settings', ({ user, body }) => {
  needLead(user); const allowed = ['department_name', 'work_start', 'late_grace_minutes'];
  for (const k of allowed) if (k in body) {
    if (k === 'work_start' && !TIME_RE.test(body[k])) bad('Work start must be HH:MM.');
    run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(body[k]).slice(0, 100));
  }
  logActivity(user, 'update', 'settings', null, 'updated department settings'); return { ok: true };
});
route('POST', '/api/demo/clear', ({ user }) => {
  needLead(user);
  tx(() => { ['tasks', 'content', 'announcements', 'projects'].forEach(t => run(`DELETE FROM ${t} WHERE demo=1`)); });
  logActivity(user, 'delete', 'system', null, 'removed demonstration data'); return { ok: true };
});

// --- backup & recovery ---
function makeBackup(tag = 'manual') {
  const file = path.join(BACKUP_DIR, `marketing-${new Date().toISOString().replace(/[:.]/g, '-')}-${tag}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const all = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.db')).sort();
  all.slice(0, Math.max(0, all.length - 30)).forEach(f => fs.unlinkSync(path.join(BACKUP_DIR, f))); // keep last 30
  return path.basename(file);
}
route('GET', '/api/backups', ({ user }) => { needLead(user); return fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.db')).sort().reverse().map(f => ({ name: f, size: fs.statSync(path.join(BACKUP_DIR, f)).size })); });
route('POST', '/api/backups', ({ user }) => { needLead(user); const n = makeBackup('manual'); logActivity(user, 'backup', 'system', null, 'created a database backup'); return { name: n }; });
route('GET', '/api/backups/:name', ({ user, params, res }) => {
  needLead(user); const n = path.basename(decodeURIComponent(params.name)); const f = path.join(BACKUP_DIR, n);
  if (!n.endsWith('.db') || !fs.existsSync(f)) notFound();
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${n}"` }); res.end(fs.readFileSync(f)); return undefined;
}, { raw: true });

// ---------- spreadsheet import / export ----------
function callRoute(method, pathname, user, body) { // run an API handler in-process (used by bulk import)
  const r = routes.find(x => x.method === method && x.re.test(pathname)); if (!r) throw new Error('No route ' + pathname);
  const m = r.re.exec(pathname); const params = {}; r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
  return r.handler({ user, params, body: body || {}, query: {}, req: { socket: {} }, res: { setHeader() { } } });
}
const PLATFORMS = ['Instagram', 'YouTube', 'LinkedIn', 'Facebook', 'X / Twitter', 'Website', 'Blog', 'Email', 'WhatsApp', 'Print', 'Event'];
const importer = require('./lib/importer')({ route, q, one, run, callRoute, logActivity, HttpError, setMute: (v) => { MUTE = v; }, isLead, PLATFORMS });

// ---------- HTTP plumbing ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.json': 'application/json' };
function serveFile(res, file, extraHeaders = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, ...extraHeaders });
    fs.createReadStream(file).pipe(res);
  });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Invalid JSON.')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    if (url.pathname.startsWith('/api/')) {
      // CSRF defence: state-changing requests must be same-origin JSON
      if (req.method !== 'GET' && !(req.headers['content-type'] || '').includes('application/json') && req.headers['x-requested-with'] !== 'fetch') throw new HttpError(415, 'JSON required.');
      const r = routes.find(r => r.method === req.method && r.re.test(url.pathname));
      if (!r) throw new HttpError(404, 'Unknown endpoint');
      const m = r.re.exec(url.pathname); const params = {}; r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      const user = getUser(req);
      if (!r.opts.public && !user) throw new HttpError(401, 'Please sign in.');
      const body = req.method === 'GET' ? {} : await readBody(req);
      const out = await r.handler({ req, res, user, params, body, query: Object.fromEntries(url.searchParams) });
      if (r.opts.raw) return;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(out ?? null));
    }
    if (url.pathname.startsWith('/uploads/')) {
      if (!getUser(req)) { res.writeHead(401); return res.end('Sign in required'); }
      return serveFile(res, path.join(UPLOAD_DIR, path.basename(url.pathname)), { 'Cache-Control': 'private, max-age=3600' });
    }
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^([\\/]\.\.)+/, '');
    if (p === '/' || p === '\\') p = '/index.html';
    const file = path.join(PUBLIC_DIR, p);
    if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
    return serveFile(res, fs.existsSync(file) ? file : path.join(PUBLIC_DIR, 'index.html'), { 'Cache-Control': 'no-cache' });
  } catch (e) {
    const status = e.status || 500; if (status === 500) console.error(e);
    const msg = status === 500 ? (/UNIQUE/.test(e.message) ? 'That value already exists.' : 'Something went wrong on the server.') : e.message;
    if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: msg }));
  }
});

// Keep auto-calculated project progress in sync on start
q('SELECT id FROM projects').forEach(p => refreshProjectProgress(p.id));

// Automatic daily backup (on start + every 24h)
try { makeBackup('auto'); } catch (e) { console.error('Backup failed', e.message); }
setInterval(() => { try { makeBackup('auto'); } catch (e) { console.error('Backup failed', e.message); } }, 24 * 3600e3).unref();

if (require.main === module) server.listen(PORT, () => {
  console.log(`Marketing Department dashboard running at http://localhost:${PORT}`);
  // Addresses other computers and phones on the same Wi-Fi / office network can open
  const lan = Object.values(require('os').networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)).map(a => `http://${a.address}:${PORT}`);
  if (lan.length) console.log(`Team link (same Wi-Fi / office network): ${lan.join('  or  ')}`);
});
module.exports = { server, makeBackup, importer };
