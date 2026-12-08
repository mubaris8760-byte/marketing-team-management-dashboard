import { api, esc, icon, avatar, qs, qsa, debounce, statusBadge, priorityBadge, dueLabel, progress, dataTable, toast, fail, exportExcel, todayISO, daysUntil } from '../ui.js';
import { openTask, openTaskForm, taskCard } from './shared.js';

export default async function ({ el, param, query, store, route }) {
  const lead = store.isLead; const me = store.me;
  const state = { view: localStorage.getItem('taskView') || 'board', q: '', assignee: query.assignee || '', status: '', priority: '', project: query.project || '', category: query.category || '', due: query.filter || '', mine: !lead && !query.all };
  let tasks = [];

  el.innerHTML = `
  <div class="toolbar">
    <div class="search">${icon('search')}<input class="input" id="q" placeholder="Search tasks, descriptions, notes…"></div>
    <div class="seg" id="viewSeg"><button data-v="board">${icon('kanban')} Board</button><button data-v="list">${icon('list')} List</button></div>
    <button class="btn sm" id="xls">${icon('download')} Export</button>
    ${lead ? `<a class="btn sm" href="#/import?type=tasks">${icon('sheet')} Import Excel</a>` : ''}
    <button class="btn primary" id="newTask">${icon('plus')} New task</button>
  </div>
  <div class="toolbar">
    ${!lead ? `<label class="check"><input type="checkbox" id="mine" ${state.mine ? 'checked' : ''}> My tasks only</label>` : ''}
    <select class="input sm" id="fAssignee" style="width:auto"><option value="">All members</option>${store.employees.map(e => `<option value="${e.id}">${esc(e.full_name)}</option>`).join('')}</select>
    <select class="input sm" id="fStatus" style="width:auto"><option value="">All statuses</option>${store.enums.taskStatus.map(s => `<option>${s}</option>`).join('')}</select>
    <select class="input sm" id="fPriority" style="width:auto"><option value="">All priorities</option>${store.enums.priority.map(s => `<option>${s}</option>`).join('')}</select>
    <select class="input sm" id="fProject" style="width:auto"><option value="">All projects</option>${store.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
    <select class="input sm" id="fCategory" style="width:auto"><option value="">All activities</option>${store.categories.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
    <select class="input sm" id="fDue" style="width:auto"><option value="">Any deadline</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Next 7 days</option><option value="none">No due date</option></select>
    <button class="btn sm ghost" id="reset">${icon('x')} Reset</button>
    <span class="muted small" id="count" style="margin-left:auto"></span>
  </div>
  <div id="taskArea"></div>`;

  const bind = (id, key) => { const n = qs(id, el); n.value = state[key]; n.onchange = () => { state[key] = n.value; draw(); }; };
  bind('#fAssignee', 'assignee'); bind('#fStatus', 'status'); bind('#fPriority', 'priority'); bind('#fProject', 'project'); bind('#fCategory', 'category'); bind('#fDue', 'due');
  qs('#q', el).oninput = debounce((e) => { state.q = e.target.value.toLowerCase(); draw(); }, 150);
  qs('#mine', el) && (qs('#mine', el).onchange = (e) => { state.mine = e.target.checked; draw(); });
  qs('#reset', el).onclick = () => { Object.assign(state, { q: '', assignee: '', status: '', priority: '', project: '', category: '', due: '' }); qs('#q', el).value = ''; ['#fAssignee', '#fStatus', '#fPriority', '#fProject', '#fCategory', '#fDue'].forEach(s => qs(s, el).value = ''); draw(); };
  qsa('#viewSeg button', el).forEach(b => b.onclick = () => { state.view = b.dataset.v; localStorage.setItem('taskView', state.view); draw(); });
  qs('#newTask', el).onclick = () => openTaskForm(null, { project_id: state.project, category_id: state.category }, load);

  function filtered() {
    const t = todayISO();
    return tasks.filter(x => {
      if (state.mine && x.assignee_id !== me.employee_id) return false;
      if (state.assignee && String(x.assignee_id) !== state.assignee) return false;
      if (state.status && x.status !== state.status) return false;
      if (state.priority && x.priority !== state.priority) return false;
      if (state.project && String(x.project_id) !== state.project) return false;
      if (state.category && String(x.category_id) !== state.category) return false;
      if (state.due) { const d = x.due_date; const open = x.status !== 'Completed';
        if (state.due === 'overdue' && !(open && d && d < t)) return false;
        if (state.due === 'today' && d !== t) return false;
        if (state.due === 'upcoming' && !(open && d && daysUntil(d) >= 0 && daysUntil(d) <= 7)) return false;
        if (state.due === 'none' && d) return false; }
      if (state.q && ![x.title, x.description, x.notes, x.assignee, x.project_name, x.category_name].some(v => (v || '').toLowerCase().includes(state.q))) return false;
      return true;
    });
  }

  function draw() {
    qsa('#viewSeg button', el).forEach(b => b.classList.toggle('on', b.dataset.v === state.view));
    const rows = filtered(); qs('#count', el).textContent = `${rows.length} of ${tasks.length} tasks`;
    const area = qs('#taskArea', el);
    if (state.view === 'board') {
      area.innerHTML = `<div class="board">${store.enums.taskStatus.map(s => { const col = rows.filter(r => r.status === s); return `<div class="column" data-col="${s}"><div class="column-h"><span class="row" style="gap:8px">${statusBadge(s)}</span><span class="muted">${col.length}</span></div>${col.map(taskCard).join('') || '<div class="muted small" style="text-align:center;padding:20px 0">Drop tasks here</div>'}</div>`; }).join('')}</div>
        <div class="muted small" style="margin-top:8px">${icon('info')} Drag cards between columns to change status. ${lead ? 'Move to Completed to approve.' : 'Completion is approved by the Lead – dropping on Completed sends the task for review.'}</div>`;
      qsa('.tcard', area).forEach(c => {
        c.onclick = () => openTask(c.dataset.task, load);
        c.ondragstart = (e) => { e.dataTransfer.setData('text/plain', c.dataset.task); c.classList.add('dragging'); };
        c.ondragend = () => c.classList.remove('dragging');
      });
      qsa('.column', area).forEach(col => {
        col.ondragover = (e) => { e.preventDefault(); col.classList.add('drop'); };
        col.ondragleave = () => col.classList.remove('drop');
        col.ondrop = async (e) => {
          e.preventDefault(); col.classList.remove('drop'); const id = Number(e.dataTransfer.getData('text/plain')); const t = tasks.find(x => x.id === id);
          if (!t || t.status === col.dataset.col) return;
          try { await api(`/tasks/${id}`, { method: 'PUT', body: { status: col.dataset.col } }); toast(!lead && col.dataset.col === 'Completed' ? 'Sent to the Lead for review' : `Moved to ${col.dataset.col}`); load(); } catch (ex) { fail(ex); }
        };
      });
    } else {
      dataTable(area, {
        rows, onRow: (t) => openTask(t.id, load), sortKey: 'due_date', empty: 'No tasks match your filters.',
        cols: [
          { key: 'title', label: 'Task', render: t => `<b>${esc(t.title)}</b><div class="tiny muted">${esc(t.category_name || '')}${t.comment_count ? ` · ${t.comment_count} comments` : ''}</div>` },
          { key: 'assignee', label: 'Assigned', render: t => `<div class="row">${avatar(t.assignee || '?', t.assignee_photo, 'xs')}<span class="small">${esc(t.assignee || 'Unassigned')}</span></div>` },
          { key: 'project_name', label: 'Project', render: t => `<span class="small">${esc(t.project_name || '—')}</span>` },
          { key: 'priority', label: 'Priority', sort: t => ({ High: 0, Medium: 1, Low: 2 }[t.priority]), render: t => priorityBadge(t.priority) },
          { key: 'status', label: 'Status', sort: t => store.enums.taskStatus.indexOf(t.status), render: t => statusBadge(t.status) },
          { key: 'progress', label: 'Progress', render: t => `<div style="min-width:90px">${progress(t.progress)}</div>` },
          { key: 'due_date', label: 'Due', render: t => `<span class="nowrap small">${dueLabel(t.due_date, t.status === 'Completed')}</span>` },
          { key: 'created_by_name', label: 'Created by', render: t => `<span class="small muted">${esc(t.created_by_name || '')}</span>` },
        ],
      });
    }
  }
  qs('#xls', el).onclick = () => exportExcel('tasks', [{ name: 'Tasks', header: ['ID', 'Title', 'Description', 'Assigned', 'Created by', 'Project', 'Activity', 'Priority', 'Start', 'Due', 'Status', 'Progress %', 'Completed on', 'Revisions', 'Links', 'Notes'], rows: filtered().map(t => [t.id, t.title, t.description, t.assignee, t.created_by_name, t.project_name, t.category_name, t.priority, t.start_date, t.due_date, t.status, t.progress, t.completion_date, t.revision_count, t.links, t.notes]) }]);

  async function load() { tasks = await api('/tasks'); draw(); }
  await load();
  if (param) openTask(param, load);
}
