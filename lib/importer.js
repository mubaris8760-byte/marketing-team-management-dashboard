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

  const TASK_STATUS = [['Completed', ['completed', 'complete', 'done', 'finished', 'posted', 'published', 'delivered', 'closed', '100%']], ['Pending Review', ['pending review', 'review', 'for review', 'in review', 'waiting approval', 'approval']], ['Revision Required', ['revision required', 'revision', 'rework', 'changes', 'correction', 'redo']], ['In Progress', ['in progress', 'progress', 'ongoing', 'doing', 'wip', 'working', 'started', 'editing']], ['Not Started', ['not started', 'todo', 'to do', 'pending', 'new', 'open', 'planned', 'yet to start']]];
  const PRIORITY = [['High', ['high', 'h', 'urgent', 'critical', 'top', 'p1', '1']], ['Medium', ['medium', 'm', 'med', 'normal', 'p2', '2']], ['Low', ['low', 'l', 'p3', '3']]];
  const STAGE = [['Published', ['published', 'posted', 'live', 'uploaded', 'done', 'completed']], ['Scheduled', ['scheduled', 'queued']], ['Approved', ['approved', 'ok', 'final']], ['Review', ['review', 'for approval', 'pending approval', 'in review']], ['Production', ['production', 'editing', 'shooting', 'designing', 'writing', 'in progress', 'wip', 'ongoing']], ['Planning', ['planning', 'planned', 'brief', 'script']], ['Idea', ['idea', 'backlog', 'new', 'draft']]];
  const ATT = [['Work From Home', ['wfh', 'work from home', 'remote', 'home']], ['Half Day', ['hd', 'half day', 'half', 'halfday', '0.5', 'h/d']], ['Leave', ['l', 'leave', 'cl', 'sl', 'pl', 'el', 'ml', 'casual leave', 'sick leave', 'holiday', 'off', 'week off', 'wo']], ['Absent', ['a', 'ab', 'absent', '0', 'lop']], ['Present', ['p', 'present', '1', 'yes', 'y', 'x', '✓', 'in', 'office']]];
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
        const ex = one('SELECT id FROM tasks WHERE lower(title)=lower(?) AND IFNULL(assignee_id,0)=IFNULL(?,0) AND (due_date IS ? OR due_date=? OR ? IS NULL)', body.title, body.assignee_id, body.due_date, body.due_date, body.due_date);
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
        ['notes', 'Notes', false, ['notes', 'note', 'reason', 'comment']],
      ],
      example: [['MUBARIS CK', '01/12/2026', 'Present', '09:30', '18:30', ''], ['AHALYA', '01/12/2026', 'WFH', '09:45', '18:00', ''], ['ABHINAND', '01/12/2026', 'Leave', '', '', 'Casual leave']],
      row(user, r) {
        const empId = employee(r.employee); const date = parseDate(r.date, 'Date') || bad('Date is missing');
        const ci = parseTime(r.check_in, 'Check-in'); const co = parseTime(r.check_out, 'Check-out');
        let status = pick(r.status, ATT, ci ? 'Present' : undefined); if (status === undefined) bad(blank(r.status) ? 'Status is missing' : `Status: “${r.status}” not recognised (use P, A, HD, WFH or L)`);
        const ex = one('SELECT * FROM attendance WHERE employee_id=? AND date=?', empId, date);
        if (ex && ex.status === status && (ex.check_in || null) === ci && (ex.check_out || null) === co) return 'skipped';
        callRoute('PUT', '/api/attendance', user, { employee_id: empId, date, status, check_in: ['Absent', 'Leave'].includes(status) ? null : ci, check_out: ['Absent', 'Leave'].includes(status) ? null : co, notes: text(r.notes) });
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
  };
  const allowed = (user, t) => T[t] && (T[t].perm === 'salary' ? !!user.perm_salary : isLead(user));
  const need = (user, t) => { if (!T[t]) bad('Unknown import type.'); if (!allowed(user, t)) throw new HttpError(403, T[t].perm === 'salary' ? 'Salary imports require salary authorization.' : 'Only the Department Lead can import data.'); };

  // ---------- sheet helpers ----------
  function shapeSheets(sheets) {
    return sheets.map(s => {
      const rows = s.rows.filter(r => r && r.some(v => !blank(v)));
      // header = first row (within first 10) with the most text cells
      let hi = 0, best = -1; rows.slice(0, 10).forEach((r, i) => { const n = r.filter(v => typeof v === 'string' && v.trim() && !/^\d+([./-]\d+)*$/.test(v.trim())).length; if (n > best) { best = n; hi = i; } });
      const header = (rows[hi] || []).map((h, i) => blank(h) ? `Column ${i + 1}` : String(h).trim());
      const data = rows.slice(hi + 1).map(r => header.map((_, i) => r[i] ?? ''));
      return { name: s.name, headers: header, rows: data.slice(0, 5000), total: data.length, headerRow: hi + 1 };
    }).filter(s => s.headers.length);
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
    return sheet.rows.map((r, i) => { const o = { _row: sheet.headerRow + 1 + i }; for (const [f, j] of Object.entries(idx)) o[f] = r[j]; return o; });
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
      sheets = XLSX.readWorkbook(buf, String(body.filename || ''));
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
