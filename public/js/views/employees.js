import { api, esc, icon, avatar, gradeBadge, badge, progress, qs, qsa, debounce, formModal, toast, fail, dataTable, exportExcel } from '../ui.js';
import { memberCard } from './dashboard.js';

export function employeeFields(store, isNew) {
  return [
    { section: 'Personal information' },
    { name: 'full_name', label: 'Full name', required: true },
    { name: 'emp_code', label: 'Employee ID', placeholder: isNew ? 'Auto-generated if blank' : '', hint: 'Unique; can be edited later.' },
    { name: 'dob', label: 'Date of birth', type: 'date' },
    { name: 'phone', label: 'Phone number', type: 'tel' },
    { name: 'email', label: 'Email address', type: 'email' },
    { name: 'emergency_contact', label: 'Emergency contact', placeholder: 'Name – relationship – phone' },
    { name: 'address', label: 'Address', type: 'textarea', full: true, rows: 2 },
    { section: 'Employment information' },
    { name: 'department', label: 'Department', value: 'Marketing' },
    { name: 'designation', label: 'Designation / Current position' },
    ...(isNew ? [{ name: 'grade', label: 'Current grade', type: 'select', options: store.gradeOptions() }] : []),
    { name: 'joining_date', label: 'Joining date', type: 'date' },
    { name: 'employment_status', label: 'Employment status', type: 'select', options: store.enums.empStatus.map(s => [s, s]) },
    { name: 'employment_type', label: 'Employment type', type: 'select', options: ['Full-time', 'Part-time', 'Contract', 'Intern', 'Freelance'].map(s => [s, s]) },
    { name: 'work_schedule', label: 'Work schedule', placeholder: 'e.g. Mon–Sat, 9:30–6:30' },
    { name: 'reporting_manager', label: 'Reporting manager', value: store.users.find(u => u.role === 'lead')?.display_name },
    { name: 'leave_allotment', label: 'Annual leave allotment (days)', type: 'number', min: 0 },
    ...(isNew ? [{ section: 'Login account (optional)' }, { name: 'username', label: 'Username', hint: 'Creates a team-member login.' }, { name: 'password', label: 'Temporary password', type: 'text', value: 'Welcome@123' }] : []),
  ];
}

export default async function ({ el, store, query, route }) {
  const list = await api('/employees');
  const lead = store.isLead; const leadUser = store.users.find(u => u.role === 'lead');

  el.innerHTML = `
  <div class="hero-search">
    <div class="row between wrap"><div><h2>Find an employee</h2><p>Search by full or partial name, or Employee ID. Press <b>Enter</b> to open the profile.</p></div>
      ${lead ? `<div class="row" style="gap:8px;margin-bottom:14px"><button class="btn primary" id="addEmp">${icon('plus')} Register employee</button><a class="btn" href="#/import?type=employees">${icon('sheet')} Import from Excel</a></div>` : ''}</div>
    <div class="search" id="searchBox">
      ${icon('search')}<input class="input" id="empSearch" placeholder="Enter Employee Name or Employee ID..." autocomplete="off" aria-label="Search employees" role="combobox" aria-expanded="false" value="${esc(query.q || '')}">
      <div class="actions"><button class="btn sm ghost hidden" id="clearSearch">${icon('x')} Clear</button><button class="btn sm primary" id="goSearch">Search</button></div>
      <div id="suggest"></div>
    </div>
  </div>

  <div class="card lead-banner" style="margin-bottom:0">${avatar(leadUser?.display_name, leadUser?.photo, 'lg')}
    <div style="flex:1"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.06em">Marketing Department · Team Lead</div><h2 style="color:#fff;font-size:20px">${esc(leadUser?.display_name)}</h2><div class="muted">${esc(leadUser?.designation || '')} · Department Administrator</div></div>
    <span class="badge" style="background:rgba(255,255,255,.18);color:#fff">${icon('crown')} Lead</span></div>
  <div class="org-line"><span></span></div>
  <div class="grid g-3" id="cards">${list.map(e => memberCard(e, store)).join('')}</div>

  <div class="card" style="margin-top:18px">
    <div class="card-h"><div><h2>Employee directory</h2><div class="muted">${lead ? 'Click a row to open the complete individual profile' : 'Basic directory – personal records are visible only to the employee and the Lead'}</div></div>
      ${lead ? `<button class="btn sm" id="exp">${icon('download')} Export</button>` : ''}</div>
    <div id="dirTable"></div>
  </div>`;

  dataTable(qs('#dirTable', el), {
    rows: list, onRow: (e) => location.hash = `/employees/${e.id}`, sortKey: 'emp_code',
    cols: [
      { key: 'full_name', label: 'Employee', render: e => `<div class="row">${avatar(e.full_name, e.photo, 'sm')}<div><b>${esc(e.full_name)}</b><div class="tiny muted">${esc(e.emp_code)}</div></div></div>` },
      { key: 'designation', label: 'Designation' },
      { key: 'grade', label: 'Grade', render: e => gradeBadge(e.grade) },
      { key: 'department', label: 'Department' },
      { key: 'employment_status', label: 'Status', render: e => badge(e.employment_status || '—', e.employment_status === 'Active' ? 'green' : 'grey', true) },
      { key: 'prod', label: 'Productivity', sort: e => e.stats.productivity, render: e => `<div class="row" style="min-width:120px"><div style="flex:1">${progress(e.stats.productivity)}</div><span class="small">${e.stats.productivity}%</span></div>` },
    ],
  });

  qsa('[data-emp]', el).forEach(c => c.onclick = () => location.hash = `/employees/${c.dataset.emp}`);
  qs('#addEmp', el) && (qs('#addEmp', el).onclick = () => formModal({
    title: 'Register employee', subtitle: 'Only enter information that is confirmed – fields can be completed later.', size: 'wide', fields: employeeFields(store, true), values: { department: 'Marketing', employment_status: 'Active' }, submit: 'Register',
    onSubmit: async (v) => { const r = await api('/employees', { method: 'POST', body: v }); toast('Employee registered'); await store.refresh(); location.hash = `/employees/${r.id}`; },
  }));
  qs('#exp', el) && (qs('#exp', el).onclick = () => exportExcel('employee-directory', [{ name: 'Employees', header: ['Employee ID', 'Name', 'Designation', 'Grade', 'Department', 'Status', 'Joining date', 'Email', 'Phone', 'Tasks assigned', 'Completed', 'Productivity %'], rows: list.map(e => [e.emp_code, e.full_name, e.designation, e.grade, e.department, e.employment_status, e.joining_date, e.email, e.phone, e.stats.assigned, e.stats.completed, e.stats.productivity]) }]));

  // ---------- employee search ----------
  const input = qs('#empSearch', el); const box = qs('#suggest', el); const clear = qs('#clearSearch', el);
  let results = []; let sel = 0;
  const hl = (text, q) => { const i = text.toLowerCase().indexOf(q.toLowerCase()); return i < 0 || !q ? esc(text) : esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length)); };
  const draw = () => {
    const q = input.value.trim(); clear.classList.toggle('hidden', !q);
    if (!q) { box.innerHTML = ''; input.setAttribute('aria-expanded', 'false'); return; }
    input.setAttribute('aria-expanded', 'true');
    box.innerHTML = `<div class="suggest" role="listbox">${results.length ? results.map((r, i) => `<div class="s-item ${i === sel ? 'on' : ''}" data-id="${r.id}" role="option">${avatar(r.full_name, r.photo, 'sm')}<div style="flex:1"><b>${hl(r.full_name, q)}</b><div class="tiny muted">${hl(r.emp_code, q)} · ${esc(r.designation || '')}</div></div>${gradeBadge(r.grade)}</div>`).join('')
      : `<div class="s-none">${icon('alert')} No employee found. Please check the name or Employee ID.</div>`}</div>`;
    qsa('.s-item', box).forEach(it => it.onmousedown = (e) => { e.preventDefault(); open(it.dataset.id); });
  };
  const search = debounce(async () => { const q = input.value.trim(); results = q ? await api('/employees/search?q=' + encodeURIComponent(q)).catch(() => []) : []; sel = 0; draw(); }, 120);
  const open = (id) => { location.hash = `/employees/${id}`; };
  const submit = async () => {
    const q = input.value.trim(); if (!q) return;
    results = await api('/employees/search?q=' + encodeURIComponent(q)).catch(() => []);
    if (results.length) open(results[sel]?.id ?? results[0].id); else { sel = 0; draw(); }
  };
  input.addEventListener('input', search);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { input.value = ''; results = []; draw(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (!input.value.trim()) box.innerHTML = ''; }, 150));
  clear.onclick = () => { input.value = ''; results = []; draw(); input.focus(); };
  qs('#goSearch', el).onclick = submit;
  if (input.value) search();
  input.focus();
}
