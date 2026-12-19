// Excel / CSV / Google Sheets import & sync.
// Each row is pushed through the same API handlers the UI uses, so validation and permissions are identical.
const XLSX = require('./xlsx');

module.exports = function registerImport({ route, q, one, run, callRoute, logActivity, HttpError, setMute, isLead, PLATFORMS }) {
  const bad = (m) => { throw new HttpError(400, m); };
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const pad = (n) => String(n).padStart(2, '0');
  const blank = (v) => v == null || String(v).trim() === '';

  // ---------- value parsers ----------
  function parseDate(v, label = 'Date') {
    if (blank(v)) return null;
    if (typeof v === 'number') { if (v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5); return d.toISOString().slice(0, 10); } bad(`${label}: “${v}” is not a date`); }
    const s = String(v).trim(); let m;
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) { // Indian format dd/mm/yyyy by default
      let [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]; if (y < 100) y += 2000;
      if (mo > 12 && d <= 12) [d, mo] = [mo, d];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad(mo)}-${pad(d)}`;
    }
    if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]+([a-z]{3,9})[\s\-/.,]+(\d{2,4})/i.exec(s))) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo) { let y = Number(m[3]); if (y < 100) y += 2000; return `${y}-${pad(mo)}-${pad(m[1])}`; } }
    if ((m = /^([a-z]{3,9})[\s\-/.]+(\d{1,2})(?:st|nd|rd|th)?,?[\s\-/.]+(\d{2,4})/i.exec(s)) && MONTHS[m[1].slice(0, 3).toLowerCase()]) { let y = Number(m[3]); if (y < 100) y += 2000; return `${y}-${pad(MONTHS[m[1].slice(0, 3).toLowerCase()])}-${pad(m[2])}`; }
    bad(`${label}: could not read “${s}” as a date (use DD/MM/YYYY or YYYY-MM-DD)`);
  }
  function parseTime(v, label = 'Time') {
    if (blank(v)) return null;
    if (typeof v === 'number') { const frac = v >= 1 ? v - Math.floor(v) : v; const mins = Math.round(frac * 1440); return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`; }
    const m = /(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?/i.exec(String(v).trim()); if (!m) bad(`${label}: could not read “${v}” as a time`);
    let h = Number(m[1]); const mi = Number(m[2] || 0); const ap = (m[3] || '').toLowerCase()[0];
    if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0;
    if (h > 23 || mi > 59) bad(`${label}: “${v}” is not a valid time`); return `${pad(h)}:${pad(mi)}`;
  }
  function parseMonth(v) {
    if (blank(v)) return null;
    if (typeof v === 'number') return parseDate(v, 'Month').slice(0, 7);
    const s = String(v).trim(); let m;
    if ((m = /^(\d{4})[-/.](\d{1,2})$/.exec(s))) return `${m[1]}-${pad(m[2])}`;
    if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(s))) return `${m[2]}-${pad(m[1])}`;
    if ((m = /^([a-z]{3,9})[\s\-/.,']+(\d{2,4})$/i.exec(s)) && MONTHS[m[1].slice(0, 3).toLowerCase()]) { let y = Number(m[2]); if (y < 100) y += 2000; return `${y}-${pad(MONTHS[m[1].slice(0, 3).toLowerCase()])}`; }
    return parseDate(s, 'Month').slice(0, 7);
  }
  const parseNum = (v, label) => { if (blank(v)) return 0; if (typeof v === 'number') return v; const n = Number(String(v).replace(/[₹$€£,\s]|rs\.?|inr/gi, '')); if (!Number.isFinite(n)) bad(`${label}: “${v}” is not a number`); return n; };
  const parsePct = (v) => { if (blank(v)) return undefined; let n = typeof v === 'number' ? v : Number(String(v).replace('%', '').trim()); if (!Number.isFinite(n)) return undefined; if (n > 0 && n <= 1 && (typeof v === 'number')) n *= 100; return Math.round(Math.min(100, Math.max(0, n))); };
  const pick = (v, table, dflt) => { if (blank(v)) return dflt; const s = String(v).trim().toLowerCase(); for (const [out, keys] of table) if (keys.some(k => s === k || (k.length > 3 && s.includes(k)))) return out; return undefined; };

  const TASK_STATUS = [['Completed', ['completed', 'complete', 'done', 'finished', 'posted', 'published', 'delivered', 'closed', '100%']], ['Pending Review', ['pending review', 'review', 'for review', 'in review', 'waiting approval', 'approval']], ['Revision Required', ['revision required', 'revision', 'rework', 'changes', 'correction', 'redo']], ['In Progress', ['in progress', 'progress', 'ongoing', 'doing', 'wip', 'working', 'started', 'editing']], ['Not Started', ['not started', 'not yet commenced', 'not yet started', 'yet to commence', 'todo', 'to do', 'pending', 'new', 'open', 'planned', 'yet to start']]];
  const PRIORITY = [['High', ['high', 'h', 'urgent', 'critical', 'top', 'p1', '1']], ['Medium', ['medium', 'm', 'med', 'normal', 'p2', '2']], ['Low', ['low', 'l', 'p3', '3']]];
  const STAGE = [['Published', ['published', 'posted', 'live', 'uploaded', 'done', 'completed']], ['Scheduled', ['scheduled', 'queued']], ['Approved', ['approved', 'ok', 'final']], ['Review', ['review', 'for approval', 'pending approval', 'in review']], ['Production', ['production', 'editing', 'shooting', 'designing', 'writing', 'in progress', 'wip', 'ongoing']], ['Planning', ['planning', 'planned', 'brief', 'script']], ['Idea', ['idea', 'backlog', 'new', 'draft']]];
  const ATT = [['Work From Home', ['wfh', 'work from home', 'remote', 'home']], ['Half Day', ['hd', 'half day', 'half', 'halfday', '0.5', 'h/d']], ['Leave', ['l', 'leave', 'cl', 'sl', 'pl', 'el', 'ml', 'casual leave', 'sick leave', 'holiday', 'off', 'week off', 'wo']], ['Absent', ['a', 'ab', 'absent', '0', 'lop']], ['Present', ['p', 'present', '1', 'yes', 'y', 'x', '✓', 'in', 'office', 'general', 'general shift', 'day shift', 'night shift', 'shift', 'full day', 'fullday']]];
  const SHIFT = [['Half Day', ['half day', 'halfday', 'half', 'hd', 'h/d']], ['Night', ['night', 'night shift', 'n']], ['Evening', ['evening', 'evening shift', 'second shift', 'pm shift', 'e']], ['Morning', ['morning', 'morning shift', 'first shift', 'am shift', 'm']], ['General', ['general', 'general shift', 'g', 'regular', 'normal', 'day', 'day shift', 'full day', 'fullday']]];
  const WSTATUS = [['Completed', ['completed', 'complete', 'done', 'finished', 'submitted', 'delivered', 'posted']], ['On Hold', ['on hold', 'hold', 'paused']], ['In Progress', ['in progress', 'progress', 'ongoing', 'wip', 'working', 'started', 'editing']], ['Not Started', ['not started', 'not yet commenced', 'not yet started', 'yet to start', 'todo', 'pending']]];
  const PROJ = [['Completed', ['completed', 'done', 'finished', 'closed']], ['On Hold', ['on hold', 'hold', 'paused']], ['Cancelled', ['cancelled', 'canceled', 'dropped']], ['In Progress', ['in progress', 'ongoing', 'active', 'running', 'live']], ['Planning', ['planning', 'planned', 'new', 'not started']]];
  const PAY = [['Paid', ['paid', 'done', 'credited', 'yes', 'completed']], ['Processing', ['processing', 'in process']], ['On Hold', ['on hold', 'hold']], ['Pending', ['pending', 'unpaid', 'due', 'no']]];

  // ---------- lookups ----------
  function employee(v, required = true) {
    if (blank(v)) { if (required) bad('Employee is missing'); return null; }
    const s = String(v).trim().toLowerCase(); const all = q('SELECT id, emp_code, full_name FROM employees');
    let hit = all.find(e => e.emp_code.toLowerCase() === s || e.full_name.toLowerCase() === s);
    if (!hit) { const c = all.filter(e => e.full_name.toLowerCase().startsWith(s) || s.startsWith(e.full_name.toLowerCase().split(' ')[0]) || e.full_name.toLowerCase().includes(s)); if (c.length === 1) hit = c[0]; }
    if (!hit) bad(`Unknown employee “${v}” (use the name or Employee ID)`); return hit.id;
  }
  function project(v, user) {
    if (blank(v)) return null; const s = String(v).trim();
    const hit = one('SELECT id FROM projects WHERE lower(name)=lower(?)', s); if (hit) return hit.id;
    if (!isLead(user)) return null;
    return callRoute('POST', '/api/projects', user, { name: s, status: 'In Progress', auto_progress: true }).id;
  }
  function category(v) {
    if (blank(v)) return null; const s = String(v).trim().toLowerCase(); const all = q('SELECT id, name FROM categories');
    const hit = all.find(c => c.name.toLowerCase() === s) || all.find(c => c.name.toLowerCase().includes(s) || s.includes(c.name.toLowerCase().replace(/s$/, ''))); return hit ? hit.id : null;
  }
  const platform = (v) => { if (blank(v)) return null; const s = String(v).trim().toLowerCase(); return PLATFORMS.find(p => p.toLowerCase() === s || p.toLowerCase().startsWith(s) || (s === 'ig' && p === 'Instagram') || (s === 'yt' && p === 'YouTube') || (s === 'fb' && p === 'Facebook')) || String(v).trim(); };
  const text = (v) => blank(v) ? null : String(v).trim();

  // ---------- import types ----------
  const T = {
    tasks: {
      label: 'Tasks', icon: 'checkSquare', perm: 'lead',
      fields: [
        ['title', 'Task title', true, ['task', 'task name', 'work', 'job', 'activity', 'title', 'deliverable', 'particulars']],
        ['assignee', 'Assigned employee', false, ['assigned to', 'assignee', 'employee', 'member', 'staff', 'owner', 'responsible', 'name', 'done by']],
        ['project', 'Project / Campaign', false, ['project', 'campaign', 'client', 'brand']],
        ['category', 'Marketing activity', false, ['category', 'activity type', 'type', 'work type', 'department']],
        ['priority', 'Priority', false, ['priority', 'urgency', 'importance']],
        ['start_date', 'Start date', false, ['start', 'start date', 'from', 'assigned on', 'assigned date', 'date']],
        ['due_date', 'Due date', false, ['due', 'due date', 'deadline', 'end date', 'to', 'target date', 'submission date']],
        ['status', 'Status', false, ['status', 'stage', 'state', 'progress status']],
        ['progress', 'Progress %', false, ['progress', '%', 'percent', 'completion %']],
        ['completion_date', 'Completed on', false, ['completed on', 'completion date', 'done on', 'finished on', 'delivered on']],
        ['description', 'Description', false, ['description', 'details', 'brief', 'remarks']],
        ['links', 'Reference links', false, ['link', 'links', 'url', 'reference', 'drive link']],
        ['notes', 'Notes', false, ['notes', 'note', 'comment', 'comments']],
      ],
      example: [['Instagram reel – product launch', 'MUBARIS CK', 'Q1 Brand Awareness Campaign', 'Instagram Reels', 'High', '01/12/2026', '10/12/2026', 'In Progress', '50%', '', 'Behind-the-scenes reel', 'https://drive.google.com/…', ''], ['Blog: industry trends', 'AHALYA', '', 'SEO Activities', 'Medium', '02/12/2026', '15/12/2026', 'Not Started', '0', '', '', '', ''], ['Event poster', 'ABHINAND', '', 'Event Promotions', 'Low', '25/11/2026', '30/11/2026', 'Completed', '100', '29/11/2026', '', '', '']],
      row(user, r) {
        const status = pick(r.status, TASK_STATUS, 'Not Started'); if (status === undefined) bad(`Status: “${r.status}” not recognised`);
        const priority = pick(r.priority, PRIORITY, 'Medium'); if (priority === undefined) bad(`Priority: “${r.priority}” not recognised`);
        const body = { title: text(r.title) || bad('Task title is missing'), assignee_id: employee(r.assignee, false), project_id: project(r.project, user), category_id: category(r.category), priority, status, start_date: parseDate(r.start_date, 'Start date'), due_date: parseDate(r.due_date, 'Due date') };
        const p = parsePct(r.progress); if (p !== undefined) body.progress = p;
        for (const k of ['description', 'links', 'notes']) if (!blank(r[k])) body[k] = text(r[k]);
        const done = parseDate(r.completion_date, 'Completed on');
        const ex = one('SELECT id FROM tasks WHERE lower(title)=lower(?) AND IFNULL(assignee_id,0)=IFNULL(?,0) AND (due_date IS ? OR due_date=? OR ? IS NULL) AND (start_date IS ? OR start_date=? OR ? IS NULL)', body.title, body.assignee_id, body.due_date, body.due_date, body.due_date, body.start_date, body.start_date, body.start_date);
        let id, result;
        if (ex) { const cur = one('SELECT * FROM tasks WHERE id=?', ex.id); const upd = Object.fromEntries(Object.entries(body).filter(([k, v]) => v != null && String(v) !== String(cur[k] ?? ''))); if (Object.keys(upd).length) callRoute('PUT', `/api/tasks/${ex.id}`, user, upd); id = ex.id; result = Object.keys(upd).length ? 'updated' : 'skipped'; }
        else { id = callRoute('POST', '/api/tasks', user, body).id; result = 'created'; }
        if (status === 'Completed') run('UPDATE tasks SET completion_date=?, progress=100 WHERE id=?', done || one('SELECT completion_date, due_date FROM tasks WHERE id=?', id).due_date || new Date().toISOString().slice(0, 10), id);
        return result;
      },
    },
    content: {
      label: 'Content calendar', icon: 'calendar', perm: 'lead',
      fields: [
        ['title', 'Content title', true, ['title', 'content', 'topic', 'post', 'content title', 'subject']],
        ['platform', 'Platform', false, ['platform', 'channel', 'social media', 'media']],
        ['content_type', 'Content type', false, ['type', 'content type', 'format', 'post type']],
        ['assignee', 'Assigned member', false, ['assigned to', 'assignee', 'employee', 'member', 'owner', 'responsible', 'designer', 'editor', 'name']],
        ['project', 'Campaign / Project', false, ['campaign', 'project', 'client', 'brand']],
        ['publish_date', 'Publishing date', false, ['date', 'publish date', 'publishing date', 'post date', 'posting date', 'schedule', 'go live']],
        ['stage', 'Status / Stage', false, ['status', 'stage', 'state']],
        ['caption', 'Caption', false, ['caption', 'copy', 'text']],
        ['script', 'Script', false, ['script', 'voice over', 'vo']],
        ['reference_links', 'Reference media', false, ['reference', 'link', 'links', 'url', 'drive link', 'media']],
      ],
      example: [['Launch teaser reel', 'Instagram', 'Reel', 'MUBARIS CK', 'Q1 Brand Awareness Campaign', '10/12/2026', 'Production', 'Something new is coming…', '', 'https://drive.google.com/…'], ['Why choose us – carousel', 'LinkedIn', 'Carousel', 'ABHINAND', '', '13/12/2026', 'Planning', '', '', ''], ['Client success story', 'LinkedIn', 'Post', 'AHALYA', '', '01/12/2026', 'Published', '', '', '']],
      row(user, r) {
        const stage = pick(r.stage, STAGE, 'Idea'); if (stage === undefined) bad(`Stage: “${r.stage}” not recognised`);
        const body = { title: text(r.title) || bad('Content title is missing'), platform: platform(r.platform), content_type: text(r.content_type), assignee_id: employee(r.assignee, false), project_id: project(r.project, user), publish_date: parseDate(r.publish_date, 'Publishing date'), stage };
        for (const k of ['caption', 'script', 'reference_links']) if (!blank(r[k])) body[k] = text(r[k]);
        const ex = one('SELECT * FROM content WHERE lower(title)=lower(?) AND (publish_date IS ? OR publish_date=?)', body.title, body.publish_date, body.publish_date);
        if (ex) { const upd = Object.fromEntries(Object.entries(body).filter(([k, v]) => v != null && String(v) !== String(ex[k] ?? ''))); if (!Object.keys(upd).length) return 'skipped'; callRoute('PUT', `/api/content/${ex.id}`, user, upd); return 'updated'; }
        callRoute('POST', '/api/content', user, body); return 'created';
      },
    },
    attendance: {
      label: 'Attendance', icon: 'clock', perm: 'lead',
      fields: [
        ['employee', 'Employee (name or ID)', true, ['employee', 'name', 'employee name', 'staff', 'member', 'emp id', 'employee id', 'id']],
        ['date', 'Date', true, ['date', 'day', 'attendance date']],
        ['status', 'Status', false, ['status', 'attendance', 'p/a', 'present/absent', 'mark', 'remarks']],
        ['check_in', 'Check-in time', false, ['check in', 'check-in', 'in', 'in time', 'login', 'punch in', 'arrival', 'time in']],
        ['check_out', 'Check-out time', false, ['check out', 'check-out', 'out', 'out time', 'logout', 'punch out', 'departure', 'time out']],
        ['shift', 'Shift', false, ['shift', 'shift type', 'shift details', 'shift detais', 'shift name']],
        ['hours', 'Shift hours', false, ['hours', 'hours worked', 'shift hour', 'shift hours', 'working hours', 'total hours', 'hrs']],
        ['ot_hours', 'OT hours', false, ['ot', 'ot hours', 'ot hour', 'overtime', 'over time', 'extra hours']],
        ['client_hours', 'Client hours', false, ['client hours', 'client hour', 'client', 'billable hours', 'client work']],
        ['internal_hours', 'Internal hours', false, ['internal hours', 'internal hour', 'internal', 'non billable', 'internal work']],
        ['notes', 'Notes', false, ['notes', 'note', 'reason', 'comment']],
      ],
      example: [['MUBARIS CK', '01/12/2026', 'Present', '09:30', '18:30', 8, 1, ''], ['AHALYA', '01/12/2026', 'WFH', '09:45', '18:00', 7, '', ''], ['ABHINAND', '01/12/2026', 'Leave', '', '', '', '', 'Casual leave']],
      row(user, r) {
        const empId = employee(r.employee); const date = parseDate(r.date, 'Date') || bad('Date is missing');
        const ci = parseTime(r.check_in, 'Check-in'); const co = parseTime(r.check_out, 'Check-out');
        const shift = blank(r.shift) ? null : pick(r.shift, SHIFT, null) ?? null;
        const shiftStatus = blank(r.shift) ? undefined : pick(r.shift, ATT, undefined) ?? (shift ? (shift === 'Half Day' ? 'Half Day' : 'Present') : undefined);
        let status = pick(r.status, ATT, ci ? 'Present' : shiftStatus);
        if (status === 'Present' && shift === 'Half Day') status = 'Half Day'; if (status === undefined) bad(blank(r.status) ? 'Status is missing' : `Status: “${r.status}” not recognised (use P, A, HD, WFH or L)`);
        const n = (k, l) => blank(r[k]) ? null : parseNum(r[k], l);
        const hours = n('hours', 'Shift hours'), ot = n('ot_hours', 'OT hours'), cl = n('client_hours', 'Client hours'), inn = n('internal_hours', 'Internal hours');
        const off = ['Absent', 'Leave'].includes(status); const sh = off ? null : (shift || (status === 'Half Day' ? 'Half Day' : null));
        const ex = one('SELECT * FROM attendance WHERE employee_id=? AND date=?', empId, date);
        const keepShift = sh ?? (off ? null : ex?.shift ?? null);
        if (ex && ex.status === status && (ex.shift ?? null) === keepShift && (ex.check_in || null) === ci && (ex.check_out || null) === co && (ex.hours ?? null) === hours && (ex.ot_hours ?? null) === ot && (ex.client_hours ?? null) === cl && (ex.internal_hours ?? null) === inn && (ex.notes || null) === text(r.notes)) return 'skipped';
        callRoute('PUT', '/api/attendance', user, { employee_id: empId, date, status, shift: keepShift, check_in: off ? null : ci, check_out: off ? null : co, hours, ot_hours: ot, client_hours: cl, internal_hours: inn, notes: text(r.notes) });
        return ex ? 'updated' : 'created';
      },
    },
    employees: {
      label: 'Employee details', icon: 'users', perm: 'lead',
      fields: [
        ['full_name', 'Full name', true, ['name', 'full name', 'employee', 'employee name', 'staff name']],
        ['emp_code', 'Employee ID', false, ['employee id', 'emp id', 'id', 'emp code', 'staff id', 'code']],
        ['designation', 'Designation', false, ['designation', 'position', 'role', 'job title', 'title']],
        ['grade', 'Grade', false, ['grade', 'level', 'band']],
        ['department', 'Department', false, ['department', 'dept', 'team']],
        ['dob', 'Date of birth', false, ['dob', 'date of birth', 'birth date', 'birthday']],
        ['phone', 'Phone number', false, ['phone', 'mobile', 'contact', 'contact number', 'phone number', 'whatsapp']],
        ['email', 'Email address', false, ['email', 'e-mail', 'mail', 'email id']],
        ['address', 'Address', false, ['address', 'residence', 'location']],
        ['emergency_contact', 'Emergency contact', false, ['emergency', 'emergency contact', 'guardian']],
        ['joining_date', 'Joining date', false, ['joining date', 'doj', 'date of joining', 'joined', 'join date']],
        ['employment_type', 'Employment type', false, ['employment type', 'type', 'contract']],
        ['employment_status', 'Employment status', false, ['status', 'employment status']],
        ['work_schedule', 'Work schedule', false, ['schedule', 'shift', 'timing', 'work schedule']],
        ['leave_allotment', 'Annual leave days', false, ['leave', 'leaves', 'leave allotment', 'annual leave']],
      ],
      example: [['MUBARIS CK', 'MR001', 'Video Editor', 'E1', 'Marketing', '', '', '', '', '', '', 'Full-time', 'Active', 'Mon–Sat 9:30–6:30', '12']],
      row(user, r) {
        const name = text(r.full_name); const code = text(r.emp_code);
        const ex = (code && one('SELECT * FROM employees WHERE lower(emp_code)=lower(?)', code)) || (name && one('SELECT * FROM employees WHERE lower(full_name)=lower(?)', name));
        if (!ex && !name) bad('Full name is missing');
        const body = {};
        for (const k of ['full_name', 'emp_code', 'designation', 'department', 'phone', 'email', 'address', 'emergency_contact', 'employment_type', 'work_schedule']) if (!blank(r[k])) body[k] = String(r[k]).trim();
        if (!blank(r.employment_status)) body.employment_status = pick(r.employment_status, [['Active', ['active', 'working', 'current']], ['Probation', ['probation', 'trainee']], ['On Leave', ['on leave']], ['Notice Period', ['notice']], ['Resigned', ['resigned', 'left', 'exit']], ['Inactive', ['inactive']]], 'Active') || 'Active';
        if (!blank(r.dob)) body.dob = parseDate(r.dob, 'Date of birth');
        if (!blank(r.joining_date)) body.joining_date = parseDate(r.joining_date, 'Joining date');
        if (!blank(r.leave_allotment)) body.leave_allotment = parseNum(r.leave_allotment, 'Leave days');
        if (typeof body.phone === 'string') body.phone = body.phone.replace(/\.0$/, '');
        const grade = text(r.grade);
        if (!ex) { callRoute('POST', '/api/employees', user, { ...body, grade }); return 'created'; }
        const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => String(v) !== String(ex[k] ?? '')));
        if (Object.keys(changed).length) callRoute('PUT', `/api/employees/${ex.id}`, user, changed);
        if (grade && grade !== ex.grade) callRoute('POST', `/api/employees/${ex.id}/grade`, user, { new_grade: grade, remarks: 'Imported from spreadsheet' });
        return Object.keys(changed).length || (grade && grade !== ex.grade) ? 'updated' : 'skipped';
      },
    },
    projects: {
      label: 'Projects', icon: 'folder', perm: 'lead',
      fields: [
        ['name', 'Project name', true, ['project', 'project name', 'campaign', 'name', 'title', 'client']],
        ['description', 'Description', false, ['description', 'details', 'brief', 'objective']],
        ['members', 'Members (comma separated)', false, ['members', 'team', 'assigned to', 'assignees', 'responsible']],
        ['start_date', 'Start date', false, ['start', 'start date', 'from', 'kick off']],
        ['deadline', 'Deadline', false, ['deadline', 'due', 'due date', 'end date', 'to', 'target']],
        ['status', 'Status', false, ['status', 'stage', 'state']],
        ['progress', 'Progress %', false, ['progress', '%', 'completion']],
        ['budget', 'Budget', false, ['budget', 'cost', 'amount']],
        ['notes', 'Notes', false, ['notes', 'remarks', 'comments']],
      ],
      example: [['Q1 Brand Awareness Campaign', 'Multi-platform awareness push', 'AHALYA, ABHINAND, MUBARIS CK', '01/01/2027', '31/03/2027', 'Planning', '', '50000', '']],
      row(user, r) {
        const status = pick(r.status, PROJ, 'In Progress'); if (status === undefined) bad(`Status: “${r.status}” not recognised`);
        const body = { name: text(r.name) || bad('Project name is missing'), status };
        if (!blank(r.description)) body.description = text(r.description);
        if (!blank(r.notes)) body.notes = text(r.notes);
        if (!blank(r.start_date)) body.start_date = parseDate(r.start_date, 'Start date');
        if (!blank(r.deadline)) body.deadline = parseDate(r.deadline, 'Deadline');
        if (!blank(r.budget)) body.budget = parseNum(r.budget, 'Budget');
        if (!blank(r.members)) body.members = String(r.members).split(/[,;/&\n]+/).map(s => s.trim()).filter(Boolean).map(s => employee(s));
        const p = parsePct(r.progress); if (p !== undefined) { body.progress = p; body.auto_progress = false; }
        const ex = one('SELECT * FROM projects WHERE lower(name)=lower(?)', body.name);
        if (ex) { callRoute('PUT', `/api/projects/${ex.id}`, user, { auto_progress: !!ex.auto_progress && p === undefined, ...body }); return 'updated'; }
        callRoute('POST', '/api/projects', user, { auto_progress: p === undefined, ...body }); return 'created';
      },
    },
    salary: {
      label: 'Salary & payroll', icon: 'wallet', perm: 'salary',
      fields: [
        ['employee', 'Employee (name or ID)', true, ['employee', 'name', 'employee name', 'staff', 'emp id', 'employee id']],
        ['month', 'Month', true, ['month', 'salary month', 'period', 'pay period']],
        ['basic', 'Basic salary', true, ['basic', 'basic salary', 'basic pay', 'salary']],
        ['allowances', 'Allowances', false, ['allowance', 'allowances', 'hra', 'da', 'ta']],
        ['incentives', 'Incentives', false, ['incentive', 'incentives', 'bonus', 'commission']],
        ['deductions', 'Deductions', false, ['deduction', 'deductions', 'pf', 'esi', 'tax', 'tds', 'lop']],
        ['payment_status', 'Payment status', false, ['status', 'payment status', 'paid']],
        ['payment_date', 'Payment date', false, ['payment date', 'paid on', 'credited on', 'date']],
      ],
      example: [['MUBARIS CK', 'Dec 2026', '', '', '', '', 'Pending', '']],
      row(user, r) {
        const empId = employee(r.employee); const month = parseMonth(r.month) || bad('Month is missing');
        if (blank(r.basic)) bad('Basic salary is missing');
        const ps = pick(r.payment_status, PAY, 'Pending');
        const body = { employee_id: empId, month, basic: parseNum(r.basic, 'Basic'), allowances: parseNum(r.allowances, 'Allowances'), incentives: parseNum(r.incentives, 'Incentives'), deductions: parseNum(r.deductions, 'Deductions'), payment_status: ps || 'Pending', payment_date: parseDate(r.payment_date, 'Payment date') };
        const ex = one('SELECT * FROM salary_records WHERE employee_id=? AND month=?', empId, month);
        if (ex && ['basic', 'allowances', 'incentives', 'deductions', 'payment_status', 'payment_date'].every(k => String(ex[k] ?? '') === String(body[k] ?? ''))) return 'skipped';
        callRoute('PUT', '/api/payroll', user, body); return ex ? 'updated' : 'created';
      },
    },
    worklog: {
      label: 'Daily work log', icon: 'list', perm: 'lead',
      fields: [
        ['employee', 'Employee (name or ID)', true, ['employee', 'name', 'member', 'staff', 'assigned to', 'done by']],
        ['date', 'Date', true, ['date', 'assigned date', 'work date', 'day']],
        ['description', 'Work done', true, ['work done', 'assigned work', 'work', 'task', 'activity', 'description', 'details', 'particulars']],
        ['client', 'Client / project', false, ['client', 'project', 'brand', 'campaign']],
        ['hour_type', 'Client or internal', false, ['hour type', 'type', 'billable', 'client/internal']],
        ['hours', 'Hours', false, ['hours', 'hr', 'hrs', 'time spent', 'duration']],
        ['status', 'Status', false, ['status', 'stage', 'state']],
        ['submitted', 'Submitted?', false, ['submitted', 'delivered', 'posted', 'uploaded']],
        ['output', 'Submitted file / output', false, ['output', 'file', 'data', 'deliverable', 'data/link', 'submitted file']],
        ['folder', 'Folder', false, ['folder', 'location', 'saved in', 'path', 'drive folder']],
        ['drive_link', 'Drive link', false, ['drive link', 'link', 'url', 'drive', 'folder link']],
        ['notes', 'Notes / remarks', false, ['notes', 'remarks', 'comment', 'comments']],
      ],
      example: [['MUBARIS CK', '01/12/2026', 'Service reel edit', 'Dental clinic', 'Client', 4, 'Completed', 'Yes', 'Service Reel.mp4', 'Marketing/Reels/December', 'https://drive.google.com/drive/folders/…', ''], ['AHALYA', '01/12/2026', 'Blog draft – industry trends', '', 'Internal', 3, 'In Progress', 'No', '', '', '', '']],
      row(user, r) {
        const empId = employee(r.employee); const date = parseDate(cleanDate(r.date), 'Date') || bad('Date is missing');
        const description = text(r.description) || bad('Work done is missing');
        const status = pick(r.status, WSTATUS, 'Completed'); if (status === undefined) bad(`Status: “${r.status}” not recognised`);
        let link = text(r.drive_link), output = text(r.output);
        if (output && /^https?:\/\//i.test(output) && !link) { link = output; output = null; }
        if (link && !/^https?:\/\//i.test(link)) { output = output ? `${output} · ${link}` : link; link = null; }
        const ht = blank(r.hour_type) ? (blank(r.client) ? 'Internal' : 'Client') : /client|billable|external|yes/i.test(String(r.hour_type)) ? 'Client' : 'Internal';
        const sub = blank(r.submitted) ? (output || link ? 1 : 0) : /^(y|yes|true|1|done|submitted|✓)$/i.test(String(r.submitted).trim()) ? 1 : 0;
        const body = { employee_id: empId, date, description, client: text(r.client), hour_type: ht, hours: blank(r.hours) ? null : parseNum(r.hours, 'Hours'), status, submitted: sub, output, folder: text(r.folder), drive_link: link, notes: text(r.notes) };
        const ex = one('SELECT * FROM work_logs WHERE employee_id=? AND date=? AND lower(description)=lower(?)', empId, date, description);
        if (!ex) { callRoute('POST', '/api/worklogs', user, body); return 'created'; }
        const upd = Object.fromEntries(Object.entries(body).filter(([k, v]) => v != null && String(v) !== String(ex[k] ?? '')));
        if (!Object.keys(upd).length) return 'skipped'; callRoute('PUT', `/api/worklogs/${ex.id}`, user, upd); return 'updated';
      },
    },
    analytics: {
      label: 'Channel analytics (monthly)', icon: 'chart', perm: 'lead',
      fields: [
        ['month', 'Month', true, ['month', 'period']],
        ['channel', 'Channel', true, ['channel', 'platform', 'source', 'medium']],
        ['value', 'Value', true, ['value', 'count', 'figure', 'total', 'reach', 'followers', 'visitors', 'visits', 'views', 'impressions']],
        ['metric', 'Metric (optional)', false, ['metric', 'measure']],
      ],
      example: [['Nov 2026', 'Website', 695, ''], ['Nov 2026', 'Instagram', 23515, ''], ['Oct 2026', 'LinkedIn', 8458, '']],
      row(user, r) {
        const month = parseMonth(r.month) || bad('Month is missing'); const channel = text(r.channel) || bad('Channel is missing');
        if (blank(r.value)) return 'skipped'; const value = parseNum(r.value, 'Value'); const metric = text(r.metric) || '';
        const cur = one('SELECT value FROM channel_stats WHERE month=? AND channel=? AND metric=?', month, channel, metric);
        if (cur && cur.value === value) return 'skipped';
        callRoute('PUT', '/api/channel-stats', user, { month, metric, values: { [channel]: value } });
        return cur ? 'updated' : 'created';
      },
    },
    kpi: {
      label: 'KPI targets', icon: 'target', perm: 'lead',
      fields: [
        ['employee', 'Employee (name or ID)', true, ['employee', 'name', 'member', 'staff', 'owner']],
        ['kpi', 'KPI', true, ['kpi', 'kpi name', 'metric', 'goal', 'key result', 'area']],
        ['target', 'Monthly target', false, ['monthly target', 'target', 'goal value', 'expected']],
        ['weight', 'Weight %', false, ['weight', 'weightage', 'weight %']],
        ['month', 'Month', false, ['month', 'period']],
        ['score', 'Score (% achieved)', false, ['score', 'actual', 'achieved', 'achievement', 'result', 'rating']],
      ],
      example: [['MUBARIS CK', 'Short-form Reels', '6–8 videos', '20%', '', ''], ['MUBARIS CK', 'Short-form Reels', '6–8 videos', '20%', 'Nov 2026', '90%'], ['AHALYA', 'Social Media Content', '18–20 posts', '20%', '', '']],
      row(user, r) {
        const empId = employee(r.employee); const name = text(r.kpi) || bad('KPI is missing'); if (/^total$/i.test(name)) return 'skipped';
        let weight = blank(r.weight) ? null : (typeof r.weight === 'number' ? (r.weight <= 1 ? r.weight * 100 : r.weight) : Number(String(r.weight).replace('%', '').trim()));
        if (weight != null && (!Number.isFinite(weight) || weight < 0 || weight > 100)) bad(`Weight: “${r.weight}” should be a percentage`);
        const target = text(r.target); let result;
        const ex = one('SELECT * FROM kpis WHERE employee_id=? AND lower(name)=lower(?)', empId, name);
        if (!ex) { callRoute('POST', '/api/kpis', user, { employee_id: empId, name, target, weight: weight ?? 0 }); result = 'created'; }
        else if ((target != null && target !== ex.target) || (weight != null && Math.abs(weight - (ex.weight || 0)) > 1e-9)) { callRoute('PUT', `/api/kpis/${ex.id}`, user, { target: target ?? ex.target, weight: weight ?? ex.weight }); result = 'updated'; }
        else result = 'skipped';
        if (!blank(r.score)) {
          const month = parseMonth(r.month) || bad('Month is needed for a score');
          let sc = typeof r.score === 'number' ? (r.score <= 1 ? r.score * 100 : r.score) : Number(String(r.score).replace('%', '').trim());
          if (!Number.isFinite(sc) || sc < 0 || sc > 100) bad(`Score: “${r.score}” should be % achieved (0–100)`);
          const k = one('SELECT id FROM kpis WHERE employee_id=? AND lower(name)=lower(?)', empId, name);
          const cur = one('SELECT score FROM kpi_scores WHERE kpi_id=? AND month=?', k.id, month);
          if (!cur || cur.score !== sc) { run(`INSERT INTO kpi_scores (kpi_id, month, score, updated_by) VALUES (?,?,?,?) ON CONFLICT(kpi_id, month) DO UPDATE SET score=excluded.score, updated_by=excluded.updated_by, updated_at=datetime('now')`, k.id, month, sc, user.id); if (result === 'skipped') result = 'updated'; }
        }
        return result;
      },
    },
  };
  const allowed = (user, t) => T[t] && (T[t].perm === 'salary' ? !!user.perm_salary : isLead(user));
  const need = (user, t) => { if (!T[t]) bad('Unknown import type.'); if (!allowed(user, t)) throw new HttpError(403, T[t].perm === 'salary' ? 'Salary imports require salary authorization.' : 'Only the Department Lead can import data.'); };

  // ---------- sheet helpers ----------
  // ---------- recognisers for common tracker layouts ----------
  // They turn a hand-made sheet into clean rows (one record per row) and keep the original row numbers for error messages.
  const lc = (v) => String(v ?? '').trim().toLowerCase();
  const cleanDate = (v) => typeof v === 'string' ? v.replace(/[^\d/.\-a-z ]/gi, '').replace(/([/.\-])\1+/g, '$1').trim() : v;
  const tryDate = (v) => { if (blank(v)) return null; try { return parseDate(cleanDate(v)); } catch { return null; } };
  const dmy = (iso) => iso ? iso.split('-').reverse().join('/') : '';
  const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
  function employeeFromHint(hint) {
    const h = lc(hint).replace(/[_\-.]+/g, ' '); if (!h) return null;
    const c = q('SELECT full_name FROM employees').filter(e => new RegExp(`\\b${e.full_name.toLowerCase().split(' ')[0].replace(/[^a-z0-9]/g, '')}\\b`).test(h));
    return c.length === 1 ? c[0].full_name : null;
  }
  // 1) Daily work log: date written once per day (blank lines below belong to the same day), month label rows,
  //    the same work logged again until it is marked Completed.
  function workLog(s) {
    const rows = s.rows; const hi = rows.slice(0, 10).findIndex(r => (r || []).some(v => /assigned work|work done|work details|^task|^work$|^activity/i.test(String(v ?? '').trim())) && (r || []).some(v => /date/i.test(String(v ?? ''))));
    if (hi < 0) return null; const H = rows[hi].map(lc); const col = (re, not) => H.findIndex(h => re.test(h) && !(not && not.test(h)));
    const iD = col(/date/, /complet|finish|done|end|due/), iW = col(/work|task|activity|particular/, /date|hour/), iS = col(/status|stage/);
    if (iD < 0 || iW < 0 || iS < 0 || col(/^(assigned to|assignee|employee|member|staff|name)$/) >= 0) return null;
    const body = rows.slice(hi + 1); const withWork = body.filter(r => !blank((r || [])[iW]));
    if (withWork.length < 3 || withWork.filter(r => blank(r[iD])).length / withWork.length < 0.15) return null; // ordinary table: let the normal importer handle it
    const iC = col(/complet|finish|done on|delivered/), iL = col(/link|data|output|file|drive/, /folder/), iR = col(/remark|note|comment/), iH = col(/^hrs?$|hour|time spent/);
    const items = [], open = new Map(), warnings = [], entries = []; let cur = null, prev = null, lines = 0;
    body.forEach((r, k) => {
      r = r || []; const rowNo = hi + 2 + k;
      if (!blank(r[iD])) { const d = tryDate(r[iD]); if (!d) warnings.push(`Row ${rowNo}: couldn’t read the date “${r[iD]}”.`); else { if (prev && Math.abs(dayDiff(d, prev)) > 20) warnings.push(`Row ${rowNo}: date ${String(r[iD]).trim()} jumps from ${dmy(prev)} – is the month correct?`); cur = prev = d; } }
      const work = String(r[iW] ?? '').replace(/\s+/g, ' ').trim(); if (!work) return; lines++;
      const cell = (i) => i >= 0 ? String(r[i] ?? '').trim() : '';
      const same = entries.find(x => x.date === cur && x.work.toLowerCase() === work.toLowerCase());
      if (same) { same.status = String(r[iS] ?? '').trim() || same.status; if (cell(iL)) same.out = cell(iL); if (cell(iR)) same.remarks = cell(iR); }
      else entries.push({ row: rowNo, date: cur, work, status: String(r[iS] ?? '').trim(), hours: iH >= 0 && Number(r[iH]) > 0 ? Number(r[iH]) : '', out: cell(iL), remarks: cell(iR), done: tryDate(r[iC]) });
      const status = String(r[iS] ?? '').trim(); const title = work.replace(/[\s_\-–,]*(completed|done|finished)\s*$/i, '').replace(/[\s,]+$/, '') || work;
      const key = title.toLowerCase().replace(/[^a-z0-9]/g, ''); const isDone = pick(status, TASK_STATUS) === 'Completed';
      let it = open.get(key);
      if (!it) { it = { title, row: rowNo, start: cur, days: [], status: '', done: null, links: [], remarks: [], hours: 0 }; items.push(it); }
      if (cur && !it.days.includes(cur)) it.days.push(cur);
      if (status) it.status = status;
      if (isDone) it.done = tryDate(r[iC]) || cur;
      for (const [i, arr] of [[iL, it.links], [iR, it.remarks]]) { const v = i >= 0 ? String(r[i] ?? '').trim() : ''; if (v && !arr.includes(v)) arr.push(v); }
      if (iH >= 0 && Number(r[iH]) > 0) it.hours += Number(r[iH]);
      if (isDone) open.delete(key); else open.set(key, it);
    });
    if (!items.length) return null;
    const who = employeeFromHint(s.name) || employeeFromHint(s.file);
    const daily = {
      name: `${s.name} · daily entries`, headers: ['Employee', 'Date', 'Work done', 'Status', 'Hours', 'Submitted file / output', 'Drive link', 'Notes / remarks'],
      rows: entries.map(x => { const url = /^https?:\/\//i.test(x.out); return [who || '', dmy(x.date), x.work, x.status, x.hours, url ? '' : x.out, url ? x.out : '', x.remarks]; }), rowNums: entries.map(x => x.row), total: entries.length, headerRow: 1,
      detected: { type: 'worklog', title: 'Daily work log recognised – day-by-day entries', summary: `${entries.length} entries, one per line, each on its own date (blank dates take the date above). Lines with a file in “Data/Link” are marked as submitted. Add Folder / Drive link columns in the sheet to fill those too.${who ? ` Owner: ${who}.` : ''}`, warnings },
    };
    return [{
      name: `${s.name} · work log`, headers: ['Task title', 'Assigned to', 'Start date', 'Status', 'Completed on', 'Output / link', 'Remarks', 'Notes'],
      rows: items.map(it => [it.title, who || '', dmy(it.start), it.status, dmy(it.done), it.links.join(', '), it.remarks.join('; '), [it.days.length > 1 ? `Worked on ${it.days.map(d => dmy(d).slice(0, 5)).join(', ')}` : '', it.hours ? `${it.hours} h logged` : ''].filter(Boolean).join(' · ')]),
      rowNums: items.map(it => it.row),
      detected: { type: 'tasks', title: 'Daily work log recognised – as tasks', summary: `${lines} log lines → ${items.length} tasks. Blank dates take the date above; work logged “In progress” and later “Completed” is joined into one task.${who ? ` Assigned to ${who} (from the sheet name).` : ' Choose who these tasks belong to in “Assigned employee”, or add a name column.'} Also pick “${s.name} · daily entries” in the sheet list to fill the Daily Work Log.`, warnings },
    }, daily];
  }
  // 2) Attendance panel: one row per person, a block of columns per day (Shift details / Shift hour / OT / WFH).
  function attendanceGrid(s) {
    const rows = s.rows; const out = [], nums = [], warnings = []; let blk = null, found = false;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || []; const dates = []; r.forEach((v, j) => { if (!blank(v) && /\d/.test(String(v)) && !/^\d+(\.\d+)?$/.test(String(v).trim())) { const d = tryDate(v); if (d) dates.push([j, d]); } else if (typeof v === 'number' && v > 20000 && v < 80000) dates.push([j, tryDate(v)]); });
      if (dates.length >= 5) {
        found = true; const sub = rows[i + 1] || []; const width = Math.max(1, dates[1][0] - dates[0][0]);
        let nameCol = -1; for (let b = i; b >= Math.max(0, i - 3) && nameCol < 0; b--) nameCol = (rows[b] || []).findIndex(v => /^(employee\s*|staff\s*)?name$/i.test(String(v ?? '').trim()));
        blk = { nameCol, days: dates.map(([j, d]) => { const g = { d, st: j, hr: -1, ot: -1, wfh: -1, cl: -1, inn: -1 }; for (let k = j; k < j + width; k++) { const l = lc(sub[k]); if (/shift\s*det|status|attendance|shift$|shift type/.test(l)) g.st = k; else if (/client/.test(l)) g.cl = k; else if (/internal/.test(l)) g.inn = k; else if (/hour|hrs/.test(l)) g.hr = k; else if (/^ot$|overtime|ot hour/.test(l)) g.ot = k; else if (/wfh|home/.test(l)) g.wfh = k; } return g; }) };
        if (sub.some(v => /shift|hour|ot|wfh/i.test(String(v ?? '')))) i++;
        continue;
      }
      if (!blk || blk.nameCol < 0) continue;
      if (r.some(v => /^(employee\s*|staff\s*)?name$/i.test(String(v ?? '').trim())) || r.filter(v => /^(sun|mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?)(day)?$/i.test(String(v ?? '').trim())).length >= 5) continue; // header rows of the next block
      const name = String(r[blk.nameCol] ?? '').trim(); if (!name) continue;
      for (const g of blk.days) {
        const st = String(r[g.st] ?? '').trim(); const val = (k) => k >= 0 && !blank(r[k]) ? Number(r[k]) : 0; const hr = val(g.hr), ot = val(g.ot), wfh = val(g.wfh);
        if (!st && !hr && !wfh) continue; // nothing recorded for that day – left blank, never assumed
        const raw = (k) => k >= 0 && !blank(r[k]) ? Number(r[k]) : '';
        const isShift = st && pick(st, SHIFT, null);
        out.push([name, dmy(g.d), wfh && !st ? 'WFH' : (isShift ? '' : st) || (hr ? 'Present' : ''), isShift ? st : '', g.hr >= 0 && !blank(r[g.hr]) ? hr : '', ot || '', raw(g.cl), raw(g.inn), wfh ? `WFH ${wfh} h` : '']); nums.push(i + 1);
      }
    }
    if (!found || !out.length) return null;
    return { name: `${s.name} · attendance`, headers: ['Employee', 'Date', 'Status', 'Shift', 'Shift hours', 'OT hours', 'Client hours', 'Internal hours', 'Notes'], rows: out, rowNums: nums,
      detected: { type: 'attendance', title: 'Attendance panel recognised', summary: `Day-by-day grid turned into ${out.length} attendance records (${[...new Set(out.map(r => r[0]))].join(', ') || 'no names'}). Shift type (General / Morning / Evening / Night / Half Day), shift hours, OT, client and internal hours are kept for each day; “Leave” stays Leave. Days left empty in the sheet are not imported.`, warnings } };
  }
  // 3) KPI blocks: a name row, then “KPI | Monthly Target | Weight” and the KPIs until “Total”; month columns (Sep, Oct…) hold scores.
  function kpiBlocks(s) {
    const rows = s.rows; const out = [], nums = []; let months = null, owners = [];
    const now = new Date(); const monthKeys = (row) => { const m = []; (row || []).forEach((v, j) => { const k = lc(v); if (j > 0 && k.length >= 3 && k.length <= 9 && MONTHS[k.slice(0, 3)] && /^[a-z]+$/.test(k)) m.push([j, MONTHS[k.slice(0, 3)]]); }); if (!m.length) return null; let y = m[0][1] <= now.getMonth() + 1 ? now.getFullYear() : now.getFullYear() - 1, last = 0; return m.map(([j, mo]) => { if (mo < last) y++; last = mo; return [j, `${y}-${pad(mo)}`]; }); };
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || []; if (!(lc(r[0]) === 'kpi' || lc(r[0]) === 'kpis') || !/target|goal/.test(lc(r[1]))) continue;
      let o = i - 1; while (o >= 0 && blank((rows[o] || [])[0])) o--; const owner = o >= 0 ? String(rows[o][0]).trim() : '';
      months = monthKeys(r) || monthKeys(rows[o]) || months; owners.push(owner);
      const wCol = r.findIndex(v => /weight/i.test(String(v ?? ''))); const tCol = r.findIndex(v => /target|goal/i.test(String(v ?? '')));
      for (let k = i + 1; k < rows.length; k++) {
        const x = rows[k] || []; const name = String(x[0] ?? '').trim(); if (!name) { if (x.every(blank)) break; continue; } if (/^total$/i.test(name)) break;
        const scores = (months || []).map(([j, m]) => [m, x[j]]).filter(([, v]) => !blank(v));
        const base = [owner, name, x[tCol] ?? '', wCol >= 0 ? x[wCol] ?? '' : ''];
        if (!scores.length) { out.push([...base, '', '']); nums.push(k + 1); } else scores.forEach(([m, v]) => { out.push([...base, m, v]); nums.push(k + 1); });
      }
    }
    if (!out.length) return null;
    return { name: `${s.name} · KPIs`, headers: ['Employee', 'KPI', 'Monthly target', 'Weight', 'Month', 'Score'], rows: out, rowNums: nums,
      detected: { type: 'kpi', title: 'Monthly KPI targets recognised', summary: `${out.length} KPI lines for ${owners.join(', ')}. Targets and weights become each member’s KPI scorecard (Performance page); filled month columns become monthly scores.`, warnings: [] } };
  }
  // 4) Monthly effort sheet (NOV26, DEC26…): a date row with a block per day
  //    (PROJECT/OTHER ACTIVITIES | EFFORT DETAILS | TOTAL EFFORT) and one row per person → Daily Work Log entries.
  const ACTIVITY_LABEL = /^(project|projects|other activit(y|ies)|marketing|internal|client|leave|holiday|week ?off|off|absent|wfh|half ?day)$/i;
  function effortGrid(s) {
    const rows = s.rows; const out = [], nums = [], names = new Set(); let found = false;
    for (let i = 0; i < rows.length; i++) {
      const sub = rows[i + 1] || []; if (!sub.some(v => /effort\s*details/i.test(String(v ?? '')))) continue;
      const r = rows[i] || []; const dates = [];
      r.forEach((v, j) => { const isD = typeof v === 'number' ? v > 20000 && v < 80000 : /\d/.test(String(v ?? '')) && !/^\d+(\.\d+)?$/.test(String(v).trim()); const d = isD ? tryDate(v) : null; if (d) dates.push([j, d]); });
      if (dates.length < 5) continue; found = true;
      const nameCol = r.findIndex(v => /name/i.test(String(v ?? ''))); if (nameCol < 0) continue;
      const width = Math.max(1, dates[1][0] - dates[0][0]);
      const blocks = dates.map(([j, d]) => { const g = { d, act: -1, det: -1, tot: -1 }; for (let k = j; k < j + width; k++) { const l = lc(sub[k]); if (/total\s*effort|hour/.test(l)) g.tot = k; else if (/detail/.test(l)) g.det = k; else if (/project|activit/.test(l)) g.act = k; } return g; });
      for (let k = i + 2; k < rows.length; k++) {
        const x = rows[k] || []; if (x.some(v => /effort\s*details/i.test(String(v ?? '')))) break;
        const name = String(x[nameCol] ?? '').trim(); if (!name || /^name$/i.test(name)) continue;
        for (const g of blocks) {
          const cells = [g.act, g.det, g.tot].filter(c => c >= 0).map(c => x[c]);
          const texts = cells.filter(v => typeof v === 'string' && v.trim() && !/^\d+(\.\d+)?$/.test(v.trim())).map(v => v.trim());
          const label = texts.find(t => ACTIVITY_LABEL.test(t)) || '';
          const desc = texts.filter(t => t !== label).join('\n').split('\n').map(t => t.trim()).filter(Boolean).join('\n');
          if (!desc) continue; // leave or nothing written that day – no entry, never assumed
          const nums2 = cells.map(Number).filter(n => Number.isFinite(n) && n > 0 && n <= 24); const tot = Number(x[g.tot]);
          const hours = Number.isFinite(tot) && tot > 0 && tot <= 24 ? tot : (nums2.length ? Math.max(...nums2) : '');
          out.push([name, dmy(g.d), desc, hours, label && !/^(leave|holiday|off|absent)$/i.test(label) ? `Activity: ${label}` : '']); nums.push(k + 1); names.add(name);
        }
      }
    }
    if (!found || !out.length) return null;
    return { name: `${s.name} · effort log`, headers: ['Employee', 'Date', 'Work done', 'Hours', 'Notes'], rows: out, rowNums: nums,
      detected: { type: 'worklog', title: 'Monthly effort sheet recognised – Daily Work Log', summary: `${out.length} working days with effort details for ${[...names].join(', ')}. Each day becomes a Daily Work Log entry with the work done and its total effort (hours). Leave and empty days are skipped. Re-importing updates entries instead of duplicating them.`, warnings: [] } };
  }
  // 5) Channel analytics: month names down the first column, one column per channel (Website, LinkedIn, Instagram…).
  const FULL_MONTHS = 'january february march april may june july august september october november december sept'.split(' ');
  function monthCell(v) {
    if (typeof v !== 'string') return null; const m = /^\s*([a-z]+)\.?(?:[\s'\-/,]+(\d{2,4}))?\s*$/i.exec(v); if (!m) return null;
    const k = m[1].toLowerCase(); if (k.length < 3 || !MONTHS[k.slice(0, 3)] || !FULL_MONTHS.some(f => f.startsWith(k))) return null;
    let y = m[2] ? Number(m[2]) : null; if (y && y < 100) y += 2000; return { mo: MONTHS[k.slice(0, 3)], y };
  }
  function analyticsGrid(s) {
    const rows = s.rows;
    for (let c = 0; c < 3; c++) {
      const mrows = []; rows.forEach((r, i) => { const m = monthCell((r || [])[c]); if (m) mrows.push([i, m]); }); if (mrows.length < 3) continue;
      let h = mrows[0][0] - 1; while (h >= 0 && (rows[h] || []).slice(c + 1).filter(v => typeof v === 'string' && v.trim() && !/^\d/.test(v.trim())).length < 2) h--; if (h < 0) continue;
      const chans = []; (rows[h] || []).forEach((v, j) => { if (j > c && typeof v === 'string' && v.trim() && !/^\d/.test(v.trim()) && !/^(total|sum|average|avg|%|growth)/i.test(v.trim())) chans.push([j, v.trim()]); });
      if (chans.length < 1) continue;
      const cellsNum = mrows.flatMap(([i]) => chans.map(([j]) => rows[i][j])).filter(v => !blank(v));
      if (!cellsNum.length || cellsNum.filter(v => Number.isFinite(Number(String(v).replace(/[,\s]/g, '')))).length / cellsNum.length < 0.8) continue;
      // months without a year: the last month with figures is taken as the latest one up to this month
      const now = new Date(); const filled = mrows.map(([i]) => chans.some(([j]) => !blank(rows[i][j])));
      const last = filled.lastIndexOf(true) >= 0 ? filled.lastIndexOf(true) : mrows.length - 1; const years = []; let guessed = false;
      let y = mrows[last][1].y || (mrows[last][1].mo <= now.getMonth() + 1 ? now.getFullYear() : now.getFullYear() - 1);
      for (let k = last; k >= 0; k--) { const m = mrows[k][1]; if (k < last && !m.y && m.mo > mrows[k + 1][1].mo) y--; if (!m.y) guessed = true; years[k] = m.y || y; if (m.y) y = m.y; }
      y = years[last]; for (let k = last + 1; k < mrows.length; k++) { const m = mrows[k][1]; if (!m.y && m.mo < mrows[k - 1][1].mo) y++; if (!m.y) guessed = true; years[k] = m.y || y; if (m.y) y = m.y; }
      const out = [], nums = []; const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      mrows.forEach(([i, m], k) => chans.forEach(([j, ch]) => { const v = rows[i][j]; if (blank(v)) return; out.push([`${MN[m.mo - 1]} ${years[k]}`, ch, typeof v === 'number' ? v : Number(String(v).replace(/[,\s]/g, '')), '']); nums.push(i + 1); }));
      if (!out.length) return null;
      const ys = [...new Set(years.filter((_, k) => filled[k]))];
      return { name: `${s.name} · channel analytics`, headers: ['Month', 'Channel', 'Value', 'Metric'], rows: out, rowNums: nums,
        detected: { type: 'analytics', title: 'Channel analytics recognised', summary: `${filled.filter(Boolean).length} months × ${chans.length} channels (${chans.map(x => x[1]).join(', ')}) → ${out.length} monthly figures. They appear under Reports & Analytics → Channel analytics, with month-on-month growth. Empty cells are left out.`,
          warnings: guessed ? [`The months have no year, so they were read as ${ys.join(' – ')}. If that is wrong, write the year in the sheet (for example “January 2026”).`] : [] } };
    }
    return null;
  }
  // Google Sheets set to US format store a day-first date typed as “02/09/2026” as 9 February, while “13/09/2026” stays text.
  // When a sheet has such day-first text dates, each stored date whose day and month could be swapped is read whichever way
  // fits the dates above and below it in the same column (logs run in date order); unambiguous dates are never changed.
  const XL0 = Date.UTC(1899, 11, 30);
  function fixSwappedDates(s) {
    const dayFirstText = (v) => { if (typeof v !== 'string') return false; const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-]+(\d{2,4})/.exec(v); return !!m && +m[1] > 12 && +m[2] <= 12; };
    if (!s.rows.some(r => (r || []).some(dayFirstText))) return 0;
    const width = Math.max(0, ...s.rows.map(r => (r || []).length)); let n = 0;
    for (let j = 0; j < width; j++) {
      const cells = [];
      s.rows.forEach((r, i) => {
        const v = (r || [])[j];
        if (typeof v === 'number' && Number.isInteger(v) && v >= 40000 && v <= 55000) { const t = XL0 + v * 864e5, d = new Date(t), day = d.getUTCDate(), mo = d.getUTCMonth() + 1; cells.push({ i, t, amb: day <= 12 && day !== mo, sw: Date.UTC(d.getUTCFullYear(), day - 1, mo) }); }
        else if (typeof v === 'string' && /\d{1,2}[/.-]\d{1,2}[/.-]+\d{2,4}/.test(v)) { const d = tryDate(v); if (d) cells.push({ i, t: Date.parse(d), amb: false }); }
      });
      if (!cells.some(c => c.amb)) continue;
      let prev = null;
      cells.forEach((c, k) => {
        if (!c.amb) { prev = c.t; return; }
        const next = cells.slice(k + 1).find(x => !x.amb)?.t ?? null;
        if (prev == null && next == null) { prev = c.t; return; }
        const cost = (t) => (prev != null ? Math.abs(t - prev) : 0) + (next != null ? Math.abs(t - next) : 0);
        if (cost(c.sw) < cost(c.t)) { s.rows[c.i][j] = Math.round((c.sw - XL0) / 864e5); c.t = c.sw; n++; }
        prev = c.t;
      });
    }
    return n;
  }
  function shapeSheets(sheets) {
    const special = [], notes = new Map();
    for (const s of sheets) { const n = fixSwappedDates(s); if (n) notes.set(s, `${n} date${n > 1 ? 's were' : ' was'} stored by Google Sheets month-first (e.g. 02/09/2026 read as 9 February). They were read as day/month (2 September), checked against the dates above and below. To stop this, set File → Settings → Locale to India (or United Kingdom) in the Google Sheet.`); }
    for (const s of sheets) for (const fn of [workLog, effortGrid, attendanceGrid, kpiBlocks, analyticsGrid]) { let c = null; try { c = fn(s); } catch (e) { c = null; } if (c) { [].concat(c).forEach(x => { if (notes.has(s)) x.detected.warnings = [notes.get(s), ...x.detected.warnings]; special.push({ ...x, total: x.rows.length, headerRow: 1 }); }); break; } }
    return special.concat(sheets.map(s => {
      const rows = s.rows.filter(r => r && r.some(v => !blank(v)));
      // header = first row (within first 10) with the most text cells
      let hi = 0, best = -1; rows.slice(0, 10).forEach((r, i) => { const n = r.filter(v => typeof v === 'string' && v.trim() && !/^\d+([./-]\d+)*$/.test(v.trim())).length; if (n > best) { best = n; hi = i; } });
      const header = (rows[hi] || []).map((h, i) => blank(h) ? `Column ${i + 1}` : String(h).trim());
      const data = rows.slice(hi + 1).map(r => header.map((_, i) => r[i] ?? ''));
      return { name: s.name, headers: header, rows: data.slice(0, 5000), total: data.length, headerRow: hi + 1, notice: notes.get(s) || null };
    }).filter(s => s.headers.length));
  }
  function googleUrl(url) {
    const m = /docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(url); if (m) return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=xlsx`;
    if (/1drv\.ms|onedrive\.live\.com|sharepoint\.com/.test(url) && !/download=1/.test(url)) return url + (url.includes('?') ? '&' : '?') + 'download=1';
    return url;
  }
  async function fetchWorkbook(url) {
    if (!/^https:\/\//i.test(url || '')) bad('Enter a full https:// link to the spreadsheet.');
    let res; try { res = await fetch(googleUrl(url), { redirect: 'follow', signal: AbortSignal.timeout(30000) }); } catch (e) { bad('Could not reach the link. Check your internet connection.'); }
    if (!res.ok) bad(`The link returned an error (${res.status}). Make sure sharing is set to “Anyone with the link can view”.`);
    const buf = Buffer.from(await res.arrayBuffer()); if (buf.length > 15 * 1024 * 1024) bad('Spreadsheet is larger than 15 MB.');
    if (/text\/html/.test(res.headers.get('content-type') || '') && !(buf[0] === 0x50 && buf[1] === 0x4b)) bad('The link opened a web page instead of the spreadsheet. In Google Sheets click Share → “Anyone with the link” → Viewer, then copy the link again.');
    return XLSX.readWorkbook(buf, (new URL(res.url).pathname.split('/').pop() || 'sheet.xlsx'));
  }
  function rowsFromMapping(sheet, mapping) {
    const idx = Object.fromEntries(Object.entries(mapping).map(([f, h]) => [f, sheet.headers.findIndex(x => x.toLowerCase() === String(h).toLowerCase())]).filter(([, i]) => i >= 0));
    return sheet.rows.map((r, i) => { const o = { _row: sheet.rowNums?.[i] ?? sheet.headerRow + 1 + i }; for (const [f, j] of Object.entries(idx)) o[f] = r[j]; return o; });
  }
  function runImport(user, type, rows, sourceLabel) {
    need(user, type); const def = T[type]; const out = { total: rows.length, created: 0, updated: 0, skipped: 0, errors: [] };
    const required = def.fields.filter(f => f[2]).map(f => f[0]);
    setMute(true);
    try {
      for (const r of rows) {
        if (def.fields.every(([k]) => blank(r[k]))) { out.total--; continue; }
        try {
          const miss = required.find(k => blank(r[k]) && !(type === 'employees' && k === 'full_name' && !blank(r.emp_code)));
          if (miss) bad(`${def.fields.find(f => f[0] === miss)[1]} is missing`);
          out[def.row(user, r)]++;
        } catch (e) { out.errors.push({ row: r._row, message: e.message }); }
      }
    } finally { setMute(false); }
    logActivity(user, 'import', 'system', null, `imported ${def.label.toLowerCase()} from ${sourceLabel}: ${out.created} new, ${out.updated} updated${out.errors.length ? `, ${out.errors.length} rows with problems` : ''}`);
    out.errors = out.errors.slice(0, 200);
    return out;
  }

  // ---------- routes ----------
  route('GET', '/api/import/types', ({ user }) => Object.entries(T).filter(([k]) => allowed(user, k)).map(([k, d]) => ({ key: k, label: d.label, icon: d.icon, fields: d.fields.map(([key, label, required, aliases]) => ({ key, label, required, aliases })) })));
  route('GET', '/api/import/template/:type', ({ user, params, res }) => {
    need(user, params.type); const d = T[params.type];
    const buf = XLSX.writeXlsx([{ name: d.label, header: d.fields.map(f => f[1]), rows: d.example }, { name: 'How to fill', header: ['Column', 'Required', 'Notes'], rows: d.fields.map(([, l, req]) => [l, req ? 'Yes' : 'No', '']).concat([['', '', ''], ['Dates', '', 'DD/MM/YYYY, YYYY-MM-DD or real Excel dates all work'], ['Employees', '', 'Use the name (AHALYA, ABHINAND, MUBARIS CK) or Employee ID'], ['Re-importing', '', 'Rows that already exist are updated, not duplicated']]) }]);
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="markethub-${params.type}-template.xlsx"` }); res.end(buf);
  }, { raw: true });
  route('POST', '/api/import/preview', async ({ user, body }) => {
    if (!isLead(user) && !user.perm_salary) throw new HttpError(403, 'Only the Department Lead can import data.');
    let sheets;
    if (body.url) sheets = await fetchWorkbook(String(body.url).trim());
    else {
      const m = /^data:[^;]*;base64,(.*)$/s.exec(String(body.data || '')); if (!m) bad('Choose a file to upload.');
      const buf = Buffer.from(m[1], 'base64'); if (buf.length > 15 * 1024 * 1024) bad('File is larger than 15 MB.');
      const fname = String(body.filename || ''); sheets = XLSX.readWorkbook(buf, fname);
      // CSV downloads from Google Sheets are named “Workbook - Tab.csv”: use the tab name
      const tab = fname.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').split(/\s+-\s+/).pop().replace(/^[0-9a-f]{8}-/i, '').trim();
      if (sheets.length === 1 && tab) sheets[0].name = tab;
    }
    const out = shapeSheets(sheets); if (!out.length) bad('No data found in this spreadsheet.'); return out;
  });
  route('POST', '/api/import/run', ({ user, body }) => {
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : bad('No rows to import.');
    return runImport(user, String(body.type), rows, String(body.source || 'a spreadsheet').slice(0, 120));
  });
  // Saved connections (Google Sheets / OneDrive / web links)
  route('GET', '/api/import/sources', ({ user }) => { if (!isLead(user)) return []; return q('SELECT s.*, u.display_name created_by_name FROM import_sources s LEFT JOIN users u ON u.id=s.created_by ORDER BY s.id DESC').map(s => ({ ...s, mapping: JSON.parse(s.mapping), last_result: s.last_result ? JSON.parse(s.last_result) : null })); });
  route('POST', '/api/import/sources', ({ user, body }) => {
    need(user, String(body.type)); if (!/^https:\/\//i.test(body.url || '')) bad('A link is required to save a connection.');
    const id = run('INSERT INTO import_sources (name, type, url, sheet, mapping, auto_sync, created_by) VALUES (?,?,?,?,?,?,?)', String(body.name || T[body.type].label).slice(0, 120), body.type, body.url, body.sheet || null, JSON.stringify(body.mapping || {}), body.auto_sync ? 1 : 0, user.id).lastInsertRowid;
    if (body.result) run("UPDATE import_sources SET last_sync=datetime('now'), last_result=? WHERE id=?", JSON.stringify(body.result), id);
    logActivity(user, 'create', 'system', id, `connected a spreadsheet for ${T[body.type].label.toLowerCase()}`); return { id };
  });
  route('PUT', '/api/import/sources/:id', ({ user, params, body }) => { if (!isLead(user)) throw new HttpError(403, 'Only the Lead can change connections.'); run('UPDATE import_sources SET auto_sync=? WHERE id=?', body.auto_sync ? 1 : 0, params.id); return { ok: true }; });
  route('DELETE', '/api/import/sources/:id', ({ user, params }) => { if (!isLead(user)) throw new HttpError(403, 'Only the Lead can remove connections.'); run('DELETE FROM import_sources WHERE id=?', params.id); return { ok: true }; });
  async function syncSource(src, user) {
    try {
      const sheets = shapeSheets(await fetchWorkbook(src.url)); const sheet = sheets.find(s => s.name === src.sheet) || sheets[0];
      const result = runImport(user, src.type, rowsFromMapping(sheet, JSON.parse(src.mapping)), `“${src.name}” (linked sheet)`);
      run("UPDATE import_sources SET last_sync=datetime('now'), last_result=? WHERE id=?", JSON.stringify(result), src.id); return result;
    } catch (e) { const result = { error: e.message }; run("UPDATE import_sources SET last_sync=datetime('now'), last_result=? WHERE id=?", JSON.stringify(result), src.id); throw e; }
  }
  route('POST', '/api/import/sources/:id/sync', async ({ user, params }) => {
    if (!isLead(user)) throw new HttpError(403, 'Only the Lead can sync.'); const src = one('SELECT * FROM import_sources WHERE id=?', params.id) || bad('Connection not found.');
    return syncSource(src, user);
  });
  // Hourly automatic sync for connections with auto-sync on
  setInterval(async () => {
    for (const src of q('SELECT * FROM import_sources WHERE auto_sync=1')) {
      const u = one('SELECT id, username, display_name, role, employee_id, perm_salary FROM users WHERE id=? AND active=1', src.created_by); if (!u) continue;
      try { await syncSource(src, u); } catch (e) { console.error('Auto-sync failed for', src.name, e.message); }
    }
  }, 3600e3).unref();

  // Real .xlsx export used by every "Excel" button in the UI
  route('POST', '/api/export/xlsx', ({ body, res }) => {
    const sheets = (Array.isArray(body.sheets) ? body.sheets : []).slice(0, 20).map(s => ({ name: String(s.name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), header: (s.header || []).map(String), rows: (s.rows || []).slice(0, 20000).map(r => r.map(v => v == null ? '' : v)) }));
    if (!sheets.length) bad('Nothing to export.');
    const name = String(body.filename || 'export').replace(/[^\w.\- ]/g, '_').replace(/\.xlsx?$/i, '') + '.xlsx';
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}"` }); res.end(XLSX.writeXlsx(sheets));
  }, { raw: true });

  return { parseDate, parseTime, parseMonth };
};
