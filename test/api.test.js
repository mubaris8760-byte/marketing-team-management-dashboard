// End-to-end API tests against a throwaway database
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-test-'));
const { server } = require('../server');
let base;
test.before(() => new Promise(r => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => server.close());

async function login(username) {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'Welcome@123' }) });
  assert.equal(r.status, 200); const cookie = r.headers.get('set-cookie').split(';')[0];
  return async (p, opts = {}) => { const res = await fetch(base + '/api' + p, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: opts.body ? JSON.stringify(opts.body) : undefined }); return { status: res.status, data: await res.json() }; };
}

test('seeded real team structure', async () => {
  const lead = await login('hisham');
  const { data } = await lead('/bootstrap');
  const byName = Object.fromEntries(data.employees.map(e => [e.full_name, e]));
  assert.equal(byName['AHALYA'].designation, 'Content Writer'); assert.equal(byName['AHALYA'].grade, 'F2');
  assert.equal(byName['ABHINAND'].designation, 'Graphic Designer'); assert.equal(byName['ABHINAND'].grade, 'E4');
  assert.equal(byName['MUBARIS CK'].designation, 'Video Editor'); assert.equal(byName['MUBARIS CK'].grade, 'E1');
  assert.equal(byName['MUBARIS CK'].dob, null); // personal details not invented
  assert.equal(data.users.find(u => u.role === 'lead').display_name, 'HISHAM SATHAR');
  assert.equal(data.employees.length, 3);
});

test('employee search by name, partial name and ID', async () => {
  const lead = await login('hisham');
  assert.equal((await lead('/employees/search?q=mubaris')).data[0].full_name, 'MUBARIS CK');
  assert.equal((await lead('/employees/search?q=MR001')).data[0].full_name, 'MUBARIS CK');
  assert.equal((await lead('/employees/search?q=ahal')).data[0].full_name, 'AHALYA');
  assert.equal((await lead('/employees/search?q=zzz')).data.length, 0);
});

test('privacy: members see only public data of others and no salary', async () => {
  const lead = await login('hisham'); const ah = await login('ahalya');
  const emps = (await lead('/employees')).data; const mub = emps.find(e => e.emp_code === 'MR001'); const ahE = emps.find(e => e.full_name === 'AHALYA');
  await lead(`/employees/${mub.id}`, { method: 'PUT', body: { phone: '+91 98765 43210' } });
  assert.equal((await lead('/payroll', { method: 'PUT', body: { employee_id: mub.id, month: '2026-12', basic: 30000, allowances: 2000, deductions: 500 } })).data.net, 31500);
  const other = (await ah(`/employees/${mub.id}/profile`)).data;
  assert.equal(other.employee.phone, undefined); assert.equal(other.salary, undefined); assert.equal(other.attendance, undefined);
  const own = (await ah(`/employees/${ahE.id}/profile`)).data; assert.ok(own.access.private); assert.ok(Array.isArray(own.salary));
  assert.equal((await ah('/payroll', { method: 'PUT', body: { employee_id: ahE.id, month: '2026-12', basic: 99999 } })).status, 403);
  assert.equal((await ah('/payroll')).data.rows.length, 1); // own only
  const audit = (await lead('/audit?scope=salary')).data; assert.ok(audit.length >= 1);
  const pub = (await ah('/activity')).data; assert.ok(!JSON.stringify(pub).includes('31500')); // amounts never in public log
});

test('task workflow: assign → review → revision → approve', async () => {
  const lead = await login('hisham'); const mub = await login('mubaris');
  const me = (await mub('/me')).data;
  const { data: { id } } = await lead('/tasks', { method: 'POST', body: { title: 'Test reel', assignee_id: me.employee_id, priority: 'High', due_date: '2026-12-31' } });
  assert.equal((await mub(`/tasks/${id}`, { method: 'PUT', body: { status: 'Completed' } })).status, 200);
  assert.equal((await mub(`/tasks/${id}`)).data.status, 'Pending Review'); // members cannot self-complete
  assert.equal((await mub(`/tasks/${id}`, { method: 'PUT', body: { priority: 'Low' } })).status, 200);
  assert.equal((await mub(`/tasks/${id}`)).data.priority, 'High'); // priority is the Lead's call
  await lead(`/tasks/${id}`, { method: 'PUT', body: { status: 'Revision Required', revision_note: 'Shorten intro' } });
  assert.equal((await mub(`/tasks/${id}`)).data.revision_count, 1);
  await lead(`/tasks/${id}`, { method: 'PUT', body: { status: 'Completed' } });
  const t = (await lead(`/tasks/${id}`)).data; assert.equal(t.status, 'Completed'); assert.ok(t.completion_date); assert.ok(t.history.length >= 3);
  const ab = await login('abhinand'); assert.equal((await ab(`/tasks/${id}`, { method: 'PUT', body: { progress: 10 } })).status, 403);
  const n = (await mub('/notifications')).data; assert.ok(n.some(x => /approved/i.test(x.body)));
});

test('content approval workflow', async () => {
  const lead = await login('hisham'); const ah = await login('ahalya');
  const { data: { id } } = await ah('/content', { method: 'POST', body: { title: 'Blog', stage: 'Published' } });
  assert.equal((await ah(`/content/${id}`)).data.stage, 'Review');
  assert.equal((await ah(`/content/${id}`, { method: 'PUT', body: { stage: 'Approved' } })).status, 400);
  await lead(`/content/${id}`, { method: 'PUT', body: { stage: 'Approved' } });
  assert.equal((await ah(`/content/${id}`, { method: 'PUT', body: { stage: 'Published' } })).status, 200);
});

test('grade change, promotion history and attendance', async () => {
  const lead = await login('hisham'); const mub = await login('mubaris');
  const e = (await lead('/employees/search?q=MR001')).data[0];
  assert.equal((await mub(`/employees/${e.id}/grade`, { method: 'POST', body: { new_grade: 'E2' } })).status, 403);
  await lead('/promotions', { method: 'POST', body: { employee_id: e.id, new_designation: 'Senior Video Editor', new_grade: 'E2', promotion_date: '2026-12-01', performance_remarks: 'Great work' } });
  const p = (await mub(`/employees/${e.id}/profile`)).data;
  assert.equal(p.employee.designation, 'Senior Video Editor'); assert.equal(p.employee.grade, 'E2');
  assert.equal(p.promotions[0].prev_designation, 'Video Editor'); assert.equal(p.gradeHistory[0].old_grade, 'E1');
  assert.equal((await lead('/attendance', { method: 'PUT', body: { employee_id: e.id, date: '2026-12-01', status: 'Present', check_in: '09:50', check_out: '18:20' } })).status, 200);
  const s = (await mub('/attendance?month=2026-12')).data.employees[0].summary;
  assert.equal(s.present, 1); assert.equal(s.late, 1); assert.equal(s.totalHours, 8.5);
  assert.equal((await mub('/attendance', { method: 'PUT', body: { employee_id: e.id, date: '2026-12-02', status: 'Present' } })).status, 403);
});

test('validation and auth', async () => {
  const r = await fetch(base + '/api/tasks'); assert.equal(r.status, 401);
  const lead = await login('hisham');
  assert.equal((await lead('/tasks', { method: 'POST', body: { title: '' } })).status, 400);
  assert.equal((await lead('/tasks', { method: 'POST', body: { title: 'x', start_date: '2026-12-10', due_date: '2026-12-01' } })).status, 400);
  assert.equal((await lead('/employees', { method: 'POST', body: { full_name: 'X', email: 'bad' } })).status, 400);
  const csrf = await fetch(base + '/api/logout', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' }); assert.equal(csrf.status, 415);
});

// ---------------- Excel import ----------------
const b64 = (f) => 'data:application/octet-stream;base64,' + fs.readFileSync(path.join(__dirname, f)).toString('base64');
function autoMap(fields, headers) {
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9%]/g, ''); const m = {};
  for (const f of fields) { const cands = [f.key, f.label, ...f.aliases].map(norm); const h = headers.find(h => cands.includes(norm(h))); if (h) m[f.key] = h; }
  return m;
}
async function importFile(api, type, file) {
  const types = (await api('/import/types')).data; const def = types.find(t => t.key === type);
  const sheets = (await api('/import/preview', { method: 'POST', body: { filename: file, data: b64(file) } })).data;
  const s = sheets[0]; const map = autoMap(def.fields, s.headers);
  const rows = s.rows.map((r, i) => { const o = { _row: s.headerRow + 1 + i }; for (const [k, h] of Object.entries(map)) o[k] = r[s.headers.indexOf(h)]; return o; });
  return { map, res: await api('/import/run', { method: 'POST', body: { type, rows, source: file } }) };
}

test('import tasks from a real Excel tracker (title row, messy headers, mixed dates)', async () => {
  const lead = await login('hisham');
  const { map, res } = await importFile(lead, 'tasks', 'fixture-tasks.xlsx');
  assert.equal(map.title, 'Task Name'); assert.equal(map.assignee, 'Assigned To'); assert.equal(map.due_date, 'Deadline');
  assert.equal(res.status, 200); assert.equal(res.data.created, 3); assert.equal(res.data.errors.length, 1);
  assert.match(res.data.errors[0].message, /Unknown employee/); assert.equal(res.data.errors[0].row, 6);
  const tasks = (await lead('/tasks')).data;
  const reel = tasks.find(t => t.title === 'Diwali reel edit');
  assert.equal(reel.assignee, 'MUBARIS CK'); assert.equal(reel.due_date, '2026-12-12'); assert.equal(reel.status, 'In Progress'); assert.equal(reel.progress, 60); assert.equal(reel.project_name, 'Festive Campaign');
  assert.equal(tasks.find(t => t.title === 'Festive poster').status, 'Completed');
  assert.equal(tasks.find(t => t.title === 'Caption set').assignee, 'AHALYA');
  const again = await importFile(lead, 'tasks', 'fixture-tasks.xlsx'); // re-import must not duplicate
  assert.equal(again.res.data.created, 0);
  assert.equal((await lead('/tasks')).data.filter(t => t.title === 'Diwali reel edit').length, 1);
});

test('import attendance with Excel times and leave codes', async () => {
  const lead = await login('hisham');
  const { res } = await importFile(lead, 'attendance', 'fixture-attendance.xlsx');
  assert.equal(res.data.created + res.data.updated, 3, JSON.stringify(res.data.errors)); assert.equal(res.data.errors.length, 0);
  const att = (await lead('/attendance?month=2026-12')).data.employees;
  const rec = (name, d) => att.find(e => e.full_name === name).summary.records.find(r => r.date === d);
  assert.equal(rec('MUBARIS CK', '2026-12-01').check_in, '09:40');
  assert.equal(rec('AHALYA', '2026-12-02').status, 'Work From Home'); assert.equal(rec('AHALYA', '2026-12-02').check_out, '18:00');
  assert.equal(rec('ABHINAND', '2026-12-02').status, 'Leave');
});

test('import permissions, templates and xlsx export', async () => {
  const mub = await login('mubaris');
  assert.equal((await mub('/import/run', { method: 'POST', body: { type: 'tasks', rows: [{ title: 'x' }] } })).status, 403);
  const lead = await login('hisham'); const cookie = await (async () => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'hisham', password: 'Welcome@123' }) }); return r.headers.get('set-cookie').split(';')[0]; })();
  const t = await fetch(base + '/api/import/template/attendance', { headers: { cookie } }); assert.equal(t.status, 200);
  const { readWorkbook } = require('../lib/xlsx'); const wb = readWorkbook(Buffer.from(await t.arrayBuffer()), 't.xlsx');
  assert.equal(wb[0].rows[0][0], 'Employee (name or ID)');
  const x = await fetch(base + '/api/export/xlsx', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: 'a', sheets: [{ name: 'S', header: ['A'], rows: [[1], ['b']] }] }) });
  assert.deepEqual(readWorkbook(Buffer.from(await x.arrayBuffer()), 'a.xlsx')[0].rows, [['A'], [1], ['b']]);
  const sal = await lead('/import/run', { method: 'POST', body: { type: 'salary', rows: [{ _row: 2, employee: 'MR001', month: 'Jan 2027', basic: '₹25,000', deductions: '500' }] } });
  assert.equal(sal.data.created, 1);
});
