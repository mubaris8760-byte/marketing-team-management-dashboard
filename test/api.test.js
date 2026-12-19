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

// Layouts copied from real department trackers (sample values only)
const csv = (rows) => 'data:text/csv;base64,' + Buffer.from(rows.join('\n')).toString('base64');
const toRows = (s, map) => s.rows.map((r, i) => { const o = { _row: s.rowNums[i] }; s.headers.forEach((h, j) => { if (map[h]) o[map[h]] = r[j]; }); return o; });

test('daily work log: dates filled down, month rows skipped, in-progress + completed joined', async () => {
  const lead = await login('hisham');
  const { data: sheets } = await lead('/import/preview', { method: 'POST', body: { filename: 'Daily Work tracker Marketing - Mubaris.csv', data: csv([
    'No.,Assigned Date,Assigned Work,Status,Hr,Completion Date,Data/Link,Remarks,,,', ',,,,,,,,,,',
    '1,01/09/2026,Promo reel shoot,Completed,,,,,,,', ',,Promo reel edit,IN PROGRESS,,,,,,,',
    ',02/09/2026,Promo reel edit,Completed,,,promo.mp4,,Date,Content,Name', ',,Poster brief,NOT YET COMMENCED,,,,,,Dental,Someone',
    'OCTOBER,,,,,,,,,,', ',02/10//2026,Festival reel_Completed,Completed,,,fest.mp4,,,,', ',,Long edit,IN PROGRESS,,,,,,,',
    ',03/10/2026,Long edit,IN PROGRESS,,,,,,,', ',05/10/2026,Long edit,Completed,,05/10/2026,long.mp4,,,,'
  ]) } });
  const s = sheets[0];
  assert.equal(s.detected.type, 'tasks'); assert.equal(s.name, 'Mubaris · work log');
  assert.equal(s.rows.length, 5, 'five distinct pieces of work');
  const byTitle = Object.fromEntries(s.rows.map(r => [r[0], r]));
  assert.equal(byTitle['Promo reel edit'][2], '01/09/2026'); assert.equal(byTitle['Promo reel edit'][4], '02/09/2026'); assert.equal(byTitle['Promo reel edit'][5], 'promo.mp4');
  assert.equal(byTitle['Long edit'][4], '05/10/2026'); assert.match(byTitle['Long edit'][7], /02\/10, 03\/10, 05\/10/);
  assert.ok(byTitle['Festival reel'], 'trailing “_Completed” is removed from the title'); assert.equal(byTitle['Festival reel'][2], '02/10/2026');
  assert.equal(byTitle['Poster brief'][1], 'MUBARIS CK', 'owner taken from the tab name');
  const rows = toRows(s, { 'Task title': 'title', 'Assigned to': 'assignee', 'Start date': 'start_date', 'Status': 'status', 'Completed on': 'completion_date', 'Output / link': 'links', 'Notes': 'notes' });
  const r1 = (await lead('/import/run', { method: 'POST', body: { type: 'tasks', rows, source: 'log' } })).data;
  assert.equal(r1.created, 5); assert.equal(r1.errors.length, 0);
  const r2 = (await lead('/import/run', { method: 'POST', body: { type: 'tasks', rows, source: 'log' } })).data;
  assert.equal(r2.created + r2.updated, 0, 're-import changes nothing');
  const t = (await lead('/tasks')).data.find(x => x.title === 'Long edit');
  assert.equal(t.status, 'Completed'); assert.equal(t.completion_date, '2026-10-05'); assert.equal(t.start_date, '2026-10-02');
  assert.equal((await lead('/tasks')).data.find(x => x.title === 'Poster brief').status, 'Not Started');
});

test('attendance panel grid: one row per person, four columns per day', async () => {
  const lead = await login('hisham');
  const day = (d) => `${d}/11/2026,,,,`; const hdr = 'Shift Detais,Current Project,Shift Hour,OT,';
  const { data: sheets } = await lead('/import/preview', { method: 'POST', body: { filename: 'Tracker - Attandance Pannel.csv', data: csv([
    'SL NO.,IFO,Name,Core Projects,Total Attendence,Total OT (Hour),' + 'Sunday,,,,Monday,,,,Tuesday,,,,Wednesday,,,,Thursday,,,,Friday,,,',
    ',,,,,,' + [22, 23, 24, 25, 26, 27].map(day).join(''), ',,,,,,' + hdr.repeat(6),
    '1,261,Abhinand PP,Marketing,2.5,1,General,Marketing,7,1,Halfday,Marketing,3.5,,Leave,Marketing,0,,General,Marketing,7,,,,,,,,,',
    'IFO,Name,Core Projects,Total,WFH,OT,Sunday,,,,Monday,,,,Tuesday,,,,Wednesday,,,,Thursday,,,,Friday,,,',
    ',,,,,,' + [22, 23, 24, 25, 26, 27].map(day).join(''), ',,,,,,' + 'Shift Detais,Shift Hour,WFH,OT,'.repeat(6), ',,,0,0,0,,,,,,,,,,,,,,,,,,,,,,,',
  ]) } });
  const s = sheets[0]; assert.equal(s.detected.type, 'attendance');
  assert.deepEqual(s.rows.map(r => [r[0], r[1], r[3] || r[2]]), [['Abhinand PP', '22/11/2026', 'General'], ['Abhinand PP', '23/11/2026', 'Halfday'], ['Abhinand PP', '24/11/2026', 'Leave'], ['Abhinand PP', '25/11/2026', 'General']]);
  assert.equal(s.rows[0][3], 'General'); assert.equal(s.rows[0][4], 7); assert.equal(s.rows[0][5], 1);
  const rows = toRows(s, { Employee: 'employee', Date: 'date', Status: 'status', Shift: 'shift', 'Shift hours': 'hours', 'OT hours': 'ot_hours', 'Client hours': 'client_hours', 'Internal hours': 'internal_hours', Notes: 'notes' });
  const res = (await lead('/import/run', { method: 'POST', body: { type: 'attendance', rows, source: 'panel' } })).data;
  const again = (await lead('/import/run', { method: 'POST', body: { type: 'attendance', rows, source: 'panel' } })).data;
  assert.equal(again.created + again.updated, 0, 're-import is stable');
  assert.equal(res.created, 4); assert.equal(res.errors.length, 0);
  const abh = (await lead('/bootstrap')).data.employees.find(e => e.full_name === 'ABHINAND');
  const recs = (await lead(`/employees/${abh.id}/profile`)).data;
  const att = (await lead(`/attendance?month=2026-11`)).data.employees.find(e => e.id === abh.id).summary;
  assert.equal(att.present, 2); assert.equal(att.halfDay, 1); assert.equal(att.leave, 1); assert.ok(recs);
  assert.equal(att.days, 2.5); assert.equal(att.shifts, 3); assert.equal(att.totalHours, 17.5); assert.equal(att.otHours, 1);
  assert.equal(att.shiftTypes.General, 2); assert.equal(att.shiftTypes['Half Day'], 1);
  // one-screen employee summary used by the dashboard search
  const snap = (await lead(`/employees/${abh.id}/snapshot?month=2026-11`)).data;
  assert.equal(snap.month, '2026-11'); assert.equal(snap.attendance.days, 2.5);
  assert.equal(snap.attendance.otHours, 1); assert.ok(snap.kpi); assert.equal(typeof snap.tasks.inProgress, 'number');
  const ah = await login('ahalya'); const other = (await ah(`/employees/${abh.id}/snapshot`)).data;
  assert.equal(other.attendance, undefined, 'attendance stays private'); assert.equal(other.kpi, undefined);
});

test('monthly KPI targets: blocks per person become private scorecards', async () => {
  const lead = await login('hisham');
  const { data: sheets } = await lead('/import/preview', { method: 'POST', body: { filename: 'Tracker - Monthly Targets.csv', data: csv([
    'Abhinand PP,,,Sep,Oct,Nov', ',,,,,', 'KPI,Monthly Target,Weight,,,', 'Social Media Designs,18–20 designs,60%,,80%,', 'Deadline Adherence,98% on time,40%,,100,', 'Total,,100%,,,', ',,,,,',
    'Ahalya,,,,,', 'KPI,Monthly Target,Weight,,,', 'Articles/Blogs,12-15,100%,,,', 'Total,,100%,,,',
  ]) } });
  const s = sheets[0]; assert.equal(s.detected.type, 'kpi');
  const rows = toRows(s, { Employee: 'employee', KPI: 'kpi', 'Monthly target': 'target', Weight: 'weight', Month: 'month', Score: 'score' });
  const res = (await lead('/import/run', { method: 'POST', body: { type: 'kpi', rows, source: 'targets' } })).data;
  assert.equal(res.errors.length, 0); assert.equal(res.created, 3);
  const year = new Date().getMonth() + 1 >= 9 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const abh = (await lead(`/kpis?month=${year}-10`)).data.find(c => c.full_name === 'ABHINAND');
  assert.equal(abh.items.length, 2); assert.equal(abh.weightTotal, 100); assert.equal(abh.total, 88, '80×60% + 100×40%');
  // privacy: a member sees only their own scorecard and cannot score
  const ah = await login('ahalya');
  const mine = (await ah('/kpis')).data; assert.deepEqual(mine.map(c => c.full_name), ['AHALYA']);
  assert.equal((await ah('/kpis-scores', { method: 'PUT', body: { employee_id: abh.employee_id, month: '2026-10', scores: [] } })).status, 403);
  const saved = (await lead('/kpis-scores', { method: 'PUT', body: { employee_id: mine[0].employee_id, month: '2026-12', scores: [{ kpi_id: mine[0].items[0].id, score: 75 }] } })).data;
  assert.equal(saved.total, 75);
  assert.equal((await lead('/kpis-scores', { method: 'PUT', body: { employee_id: mine[0].employee_id, month: '2026-12', scores: [{ kpi_id: mine[0].items[0].id, score: 140 }] } })).status, 400);
});

test('daily work log: members log their own work with folder and Drive link; hours split client / internal', async () => {
  const lead = await login('hisham'); const mub = await login('mubaris'); const ah = await login('ahalya');
  const me = (await mub('/me')).data; const empId = me.employee_id;
  const add = (body, who = mub) => who('/worklogs', { method: 'POST', body });
  assert.equal((await add({ date: '2026-12-01', description: 'Dental reel edit', client: 'Dental clinic', hour_type: 'Client', hours: 4, status: 'Completed', submitted: true, output: 'dental.mp4', folder: 'Marketing/Reels/Dec', drive_link: 'https://drive.google.com/drive/folders/abc' })).status, 200);
  assert.equal((await add({ date: '2026-12-01', description: 'Team meeting', hour_type: 'Internal', hours: 1.5 })).status, 200);
  assert.equal((await add({ date: '2026-12-01', description: 'x', drive_link: 'not a link' })).status, 400);
  // the Lead marks the shift: Evening, 8 h, 1 h OT
  assert.equal((await lead('/attendance', { method: 'PUT', body: { employee_id: empId, date: '2026-12-01', status: 'Present', shift: 'Evening', hours: 8, ot_hours: 1 } })).status, 200);
  const w = (await mub('/worklogs?month=2026-12')).data;
  const day = w.days.find(d => d.date === '2026-12-01');
  assert.equal(day.attendance.shift, 'Evening'); assert.deepEqual(day.hours, { client: 4, internal: 1.5, ot: 1, shift: 8 });
  assert.equal(w.summary.clientHours, 4); assert.equal(w.summary.internalHours, 1.5); assert.equal(w.summary.shiftTypes.Evening, 1); assert.equal(w.summary.submitted, 1);
  assert.equal(day.logs[0].drive_link, 'https://drive.google.com/drive/folders/abc');
  // privacy: another member cannot read or edit it; Lead can
  assert.equal((await ah(`/worklogs?employee_id=${empId}`)).status, 403);
  assert.equal((await ah(`/worklogs/${day.logs[0].id}`, { method: 'PUT', body: { description: 'hack' } })).status, 403);
  assert.equal((await lead(`/worklogs?employee_id=${empId}&month=2026-12`)).data.days[0].logs.length, 2);
  // a member cannot log work for someone else
  const ahId = (await ah('/me')).data.employee_id;
  await add({ employee_id: ahId, date: '2026-12-02', description: 'sneaky' });
  assert.ok(!(await ah('/worklogs?month=2026-12')).data.days.flatMap(d => d.logs).some(l => l.description === 'sneaky'));
  assert.ok((await mub('/worklogs?month=2026-12')).data.days.flatMap(d => d.logs).some(l => l.description === 'sneaky'), 'saved under their own name instead');
  // Half Day shift turns a Present mark into Half Day
  await lead('/attendance', { method: 'PUT', body: { employee_id: ahId, date: '2026-12-03', status: 'Present', shift: 'Half Day' } });
  assert.equal((await ah('/worklogs?month=2026-12')).data.days.find(d => d.date === '2026-12-03').attendance.status, 'Half Day');
});

test('channel analytics sheet: months × channels, idempotent, members read-only', async () => {
  const lead = await login('hisham');
  const { data: sheets } = await lead('/import/preview', { method: 'POST', body: { filename: 'Tracker - Analytics.csv', data: csv([
    ',Website,Linkedin,Instagram,Facebook', 'January 2026,99,4239,4315,80', 'February 2026,105,5922,5998,156', 'March 2026,132,5407,13091,435', 'April 2026,,,,',
  ]) } });
  const s = sheets[0]; assert.equal(s.detected.type, 'analytics'); assert.equal(s.rows.length, 12, 'empty April left out');
  const rows = toRows(s, { Month: 'month', Channel: 'channel', Value: 'value', Metric: 'metric' });
  assert.equal((await lead('/import/run', { method: 'POST', body: { type: 'analytics', rows, source: 'a' } })).data.created, 12);
  const again = (await lead('/import/run', { method: 'POST', body: { type: 'analytics', rows, source: 'a' } })).data; assert.equal(again.created + again.updated, 0);
  const st = (await lead('/channel-stats')).data;
  assert.deepEqual(st.channels, ['Website', 'Linkedin', 'Instagram', 'Facebook']); assert.deepEqual(st.months, ['2026-01', '2026-02', '2026-03']);
  assert.equal(st.rows.find(r => r.month === '2026-03' && r.channel === 'Instagram').value, 13091);
  // Lead edits a month; an empty box removes the figure
  await lead('/channel-stats', { method: 'PUT', body: { month: '2026-03', values: { Website: '140', Facebook: '' } } });
  const st2 = (await lead('/channel-stats')).data;
  assert.equal(st2.rows.find(r => r.month === '2026-03' && r.channel === 'Website').value, 140); assert.ok(!st2.rows.some(r => r.month === '2026-03' && r.channel === 'Facebook'));
  const ah = await login('ahalya');
  assert.equal((await ah('/channel-stats')).data.rows.length, 11);
  assert.equal((await ah('/channel-stats', { method: 'PUT', body: { month: '2026-04', values: { Website: 1 } } })).status, 403);
});

test('monthly effort sheet and Google Sheets month-first dates', async () => {
  const XLSX = require('../lib/xlsx'); const lead = await login('hisham');
  const xl = (iso) => Math.round((Date.parse(iso) - Date.UTC(1899, 11, 30)) / 864e5);
  // effort sheet: a date row with PROJECT/OTHER ACTIVITIES | EFFORT DETAILS | TOTAL EFFORT per day; text is sometimes typed in the first column
  const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'];
  const effort = { name: 'NOV26', header: ['SL NO', 'IFO', 'NAME', 'MONTHLY TOTAL EFFORT', ...days.flatMap(d => [xl(d), '', ''])], rows: [
    ['', '', '', '', ...days.flatMap(() => ['PROJECT/OTHER ACTIVITIES', 'EFFORT DETAILS', 'TOTAL EFFORT'])],
    [1, 261, 'Mubaris', 21, 'Leave', '', 0, 'Company Trip promo reel', 7, 7, 'Project', 'Reel edit\nColour grading', 3.5, '', '', '', '', '', ''],
  ] };
  // personal work log typed day-first in a US-format Google Sheet: 01/12 and 02/12 were stored as 12 Jan / 12 Feb, 13/12 stayed text
  const log = { name: 'Ahalya', header: ['No.', 'Assigned Date', 'Assigned Work', 'Status', 'Completion Date', 'Data/Link', 'Remarks'], rows: [
    [1, xl('2026-01-12'), 'Blog draft', 'In Progress', '', '', ''], ['', '', 'Caption set', 'Completed', '', '', ''], ['', xl('2026-02-12'), 'Blog draft', 'Completed', xl('2026-02-12'), 'blog.docx', ''],
    ['', '13/12/2026', 'Poster copy', 'Completed', '', '', ''], ['', '', 'Reel script', 'Completed', '', '', ''],
  ] };
  const buf = XLSX.writeXlsx([effort, log]);
  const sheets = (await lead('/import/preview', { method: 'POST', body: { filename: 'tracker.xlsx', data: 'data:x;base64,' + buf.toString('base64') } })).data;
  const ef = sheets.find(s => s.name === 'NOV26 · effort log'); assert.ok(ef, 'effort sheet recognised'); assert.equal(ef.detected.type, 'worklog');
  assert.deepEqual(ef.rows.map(r => [r[1], r[2], r[3]]), [['02/11/2026', 'Company Trip promo reel', 7], ['03/11/2026', 'Reel edit\nColour grading', 3.5]], 'leave day skipped, text found in either column');
  const res = (await lead('/import/run', { method: 'POST', body: { type: 'worklog', rows: toRows(ef, { Employee: 'employee', Date: 'date', 'Work done': 'description', Hours: 'hours', Notes: 'notes' }), source: 'nov' } })).data;
  assert.equal(res.errors.length, 0); assert.equal(res.created, 2);
  const daily = sheets.find(s => s.name === 'Ahalya · daily entries'); assert.ok(daily);
  assert.deepEqual(daily.rows.map(r => r[1]), ['01/12/2026', '01/12/2026', '02/12/2026', '13/12/2026', '13/12/2026'], 'month-first dates read day-first');
  assert.match(daily.detected.warnings[0], /stored by Google Sheets month-first/);
  const plain = sheets.find(s => s.name === 'Ahalya'); assert.match(plain.notice, /month-first/);
});

test('text boxes accept typing: no on-key handler returns false for ordinary keys', () => {
  const dir = path.join(__dirname, '..', 'public', 'js'); const files = [dir, path.join(dir, 'views')].flatMap(d => fs.readdirSync(d).filter(f => f.endsWith('.js')).map(f => path.join(d, f)));
  const bad = files.flatMap(f => fs.readFileSync(f, 'utf8').split('\n').map((l, i) => /on(keydown|keypress|keyup)\s*=\s*\(?\w*\)?\s*=>\s*[^{]*&&/.test(l) ? `${path.basename(f)}:${i + 1}` : null).filter(Boolean));
  assert.deepEqual(bad, [], 'an expression like `e.key === "Enter" && send()` returns false for other keys and blocks typing');
});

test('internet access: first password works only on the office network; lock-out is per visitor', async () => {
  const post = (body, headers = {}) => fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const viaTunnel = (ip) => ({ 'cf-connecting-ip': ip });
  // abhinand still has the initial password
  const r = await post({ username: 'abhinand', password: 'Welcome@123' }, viaTunnel('203.0.113.9'));
  assert.equal(r.status, 403); assert.match((await r.json()).error, /first password/);
  assert.equal((await post({ username: 'abhinand', password: 'Welcome@123' }, viaTunnel('192.168.1.40'))).status, 200, 'office Wi-Fi is fine');
  // after a password change the same account works from outside, with a Secure cookie
  const ab = await login('abhinand'); assert.equal((await ab('/me/password', { method: 'POST', body: { current: 'Welcome@123', next: 'Design2026x' } })).status, 200);
  const ok = await post({ username: 'abhinand', password: 'Design2026x' }, viaTunnel('203.0.113.9')); assert.equal(ok.status, 200); assert.match(ok.headers.get('set-cookie'), /Secure/);
  // ten wrong guesses from one outside visitor do not lock out another
  for (let i = 0; i < 10; i++) await post({ username: 'abhinand', password: 'nope' }, viaTunnel('198.51.100.7'));
  assert.equal((await post({ username: 'abhinand', password: 'nope' }, viaTunnel('198.51.100.7'))).status, 429);
  assert.equal((await post({ username: 'abhinand', password: 'Design2026x' }, viaTunnel('203.0.113.50'))).status, 200);
});
