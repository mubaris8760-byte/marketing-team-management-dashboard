import { api, esc, icon, avatar, badge, progress, qs, qsa, debounce, formModal, toast, fail, fmtDate, timeAgo, dueLabel, statusBadge, stageBadge, emptyState, confirmDialog, PROJECT_COLOR, exportExcel } from '../ui.js';
import { openTask, openTaskForm, openContent, fileRow, uploadTo, bindFileDelete } from './shared.js';

function projectForm(store, p, onSaved) {
  formModal({
    title: p ? 'Edit project' : 'New project', size: 'wide', submit: p ? 'Save' : 'Create project',
    values: p ? { ...p, members: JSON.parse(p.members || '[]') } : { status: 'Planning', auto_progress: true, owner_id: store.me.id, members: [] },
    fields: [
      { name: 'name', label: 'Project name', required: true, full: true },
      { name: 'description', label: 'Project description', type: 'textarea', full: true, rows: 3 },
      { name: 'owner_id', label: 'Project owner', type: 'select', options: store.users.map(u => [u.id, u.display_name]) },
      { name: 'status', label: 'Status', type: 'select', options: store.enums.projectStatus.map(s => [s, s]), empty: false },
      { name: 'members', label: 'Assigned members', type: 'multi', options: store.employees.map(e => [e.id, e.full_name]), full: true },
      { name: 'start_date', label: 'Start date', type: 'date' }, { name: 'deadline', label: 'Deadline', type: 'date' },
      { name: 'budget', label: 'Budget (optional)', type: 'number', min: 0 }, { name: 'completion_date', label: 'Completion date', type: 'date' },
      { name: 'auto_progress', label: 'Calculate progress automatically from related tasks', type: 'checkbox', full: true },
      { name: 'progress', label: 'Manual progress (%)', type: 'number', min: 0, max: 100, hint: 'Used when automatic progress is off.' },
      { name: 'notes', label: 'Project notes', type: 'textarea', full: true, rows: 2 },
    ],
    onSubmit: async (v) => { if (p) await api(`/projects/${p.id}`, { method: 'PUT', body: v }); else await api('/projects', { method: 'POST', body: v }); await store.refresh(); toast(p ? 'Project updated' : 'Project created'); onSaved && onSaved(); },
  });
}

export default async function ({ el, param, store, route }) {
  const lead = store.isLead;
  if (param) return detail({ el, id: param, store, route });
  let list = await api('/projects'); let q = '', st = '';
  el.innerHTML = `<div class="toolbar"><div class="search">${icon('search')}<input class="input" id="q" placeholder="Search projects…"></div>
    <select class="input sm" id="st" style="width:auto"><option value="">All statuses</option>${store.enums.projectStatus.map(s => `<option>${s}</option>`).join('')}</select>
    <button class="btn sm" id="xls">${icon('download')} Export</button>${lead ? `<a class="btn sm" href="#/import?type=projects">${icon('sheet')} Import Excel</a>` : ''}${lead ? `<button class="btn primary" id="newP">${icon('plus')} New project</button>` : ''}</div>
    <div class="grid g-3" id="grid"></div>`;
  const draw = () => {
    const rows = list.filter(p => (!st || p.status === st) && (!q || (p.name + ' ' + (p.description || '')).toLowerCase().includes(q)));
    qs('#grid', el).innerHTML = rows.map(p => { const m = JSON.parse(p.members || '[]').map(id => store.emp(id)).filter(Boolean); return `<a class="card cat-tile" href="#/projects/${p.id}" style="display:block;color:inherit">
      <div class="row between"><span class="badge b-blue">${icon('folder')} Project</span>${badge(p.status, PROJECT_COLOR[p.status], true)}</div>
      <h3 style="margin:12px 0 4px">${esc(p.name)}</h3><div class="small muted" style="min-height:40px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(p.description || 'No description')}</div>
      <div class="row" style="margin-top:14px"><div style="flex:1">${progress(p.progress)}</div><b class="small">${p.progress}%</b></div>
      <div class="row between" style="margin-top:14px"><div class="avatars">${m.map(e => avatar(e.full_name, e.photo, 'sm')).join('')}</div><div class="tiny muted">${p.done_count}/${p.task_count} tasks · ${p.deadline ? dueLabel(p.deadline, p.status === 'Completed') : 'No deadline'}</div></div></a>`; }).join('') || `<div class="card" style="grid-column:1/-1">${emptyState('No projects found', 'folder')}</div>`;
  };
  qs('#q', el).oninput = debounce(e => { q = e.target.value.toLowerCase(); draw(); });
  qs('#st', el).onchange = e => { st = e.target.value; draw(); };
  qs('#newP', el) && (qs('#newP', el).onclick = () => projectForm(store, null, () => route()));
  qs('#xls', el).onclick = () => exportExcel('projects', [{ name: 'Projects', header: ['Project', 'Description', 'Owner', 'Members', 'Start', 'Deadline', 'Completed', 'Budget', 'Progress %', 'Status', 'Tasks', 'Tasks done', 'Notes'], rows: list.map(p => [p.name, p.description, p.owner_name, JSON.parse(p.members).map(id => store.emp(id)?.full_name).join(', '), p.start_date, p.deadline, p.completion_date, p.budget ?? '', p.progress, p.status, p.task_count, p.done_count, p.notes]) }]);
  draw();
}

async function detail({ el, id, store, route }) {
  let p; try { p = await api(`/projects/${id}`); } catch (e) { el.innerHTML = `<div class="card">${emptyState('Project not found')}</div>`; return; }
  const lead = store.isLead; const members = JSON.parse(p.members || '[]').map(i => store.emp(i)).filter(Boolean);
  const reload = () => route();
  el.innerHTML = `<a class="btn sm" href="#/projects" style="margin-bottom:14px">${icon('arrowL')} All projects</a>
  <div class="grid g-main">
    <div class="stack">
      <div class="card"><div class="row between wrap"><div><div class="row wrap"><h1>${esc(p.name)}</h1>${badge(p.status, PROJECT_COLOR[p.status], true)}</div><div class="muted" style="margin-top:6px">${esc(p.description || '')}</div></div>
        ${lead ? `<div class="row"><button class="btn sm" id="edit">${icon('edit')} Edit</button><button class="btn sm danger" id="del">${icon('trash')}</button></div>` : ''}</div>
        <div class="row" style="margin-top:18px;gap:12px"><div style="flex:1">${progress(p.progress)}</div><b>${p.progress}%</b></div>
        <dl class="dl" style="margin-top:18px"><div><dt>Owner</dt><dd>${esc(p.owner_name || '—')}</dd></div><div><dt>Start date</dt><dd>${fmtDate(p.start_date)}</dd></div><div><dt>Deadline</dt><dd>${fmtDate(p.deadline)} <span class="small">${p.deadline ? dueLabel(p.deadline, p.status === 'Completed') : ''}</span></dd></div><div><dt>Completion date</dt><dd>${fmtDate(p.completion_date)}</dd></div>${p.budget != null ? `<div><dt>Budget</dt><dd>${Number(p.budget).toLocaleString()}</dd></div>` : ''}<div><dt>Progress mode</dt><dd>${p.auto_progress ? 'Automatic (from tasks)' : 'Manual'}</dd></div></dl>
        ${p.notes ? `<div class="divider"></div><h3>Project notes</h3><div class="muted small" style="margin-top:4px">${esc(p.notes)}</div>` : ''}</div>
      <div class="card"><div class="card-h"><div><h2>Related tasks</h2><div class="muted">${p.tasks.filter(t => t.status === 'Completed').length}/${p.tasks.length} completed</div></div><button class="btn primary sm" id="addTask">${icon('plus')} Add task</button></div>
        <div class="table-wrap"><table class="table"><tbody>${p.tasks.map(t => `<tr class="click" data-task="${t.id}"><td><b>${esc(t.title)}</b></td><td class="small">${esc(t.assignee || '—')}</td><td>${statusBadge(t.status)}</td><td class="small nowrap">${dueLabel(t.due_date, t.status === 'Completed')}</td></tr>`).join('') || `<tr><td>${emptyState('No tasks linked yet')}</td></tr>`}</tbody></table></div></div>
      <div class="card"><div class="card-h"><h2>Campaign content</h2></div>${p.content.map(c => `<div class="row between click" data-content="${c.id}" style="padding:8px 0;border-bottom:1px dashed var(--border);cursor:pointer"><div><b class="small">${esc(c.title)}</b><div class="tiny muted">${esc(c.platform || '')} · ${fmtDate(c.publish_date)}</div></div>${stageBadge(c.stage)}</div>`).join('') || '<div class="muted small">No content linked to this project.</div>'}</div>
    </div>
    <div class="stack">
      <div class="card"><h3 style="margin-bottom:12px">Assigned members</h3>${members.map(e => `<a href="#/employees/${e.id}" class="row" style="padding:6px 0;color:inherit">${avatar(e.full_name, e.photo, 'sm')}<div><b class="small">${esc(e.full_name)}</b><div class="tiny muted">${esc(e.designation || '')}</div></div></a>`).join('') || '<div class="muted small">No members</div>'}</div>
      <div class="card"><div class="row between"><h3>Project files</h3><button class="btn xs" id="upl">${icon('upload')} Upload</button></div><div style="margin-top:8px">${p.files.map(fileRow).join('') || '<div class="muted small">No files yet.</div>'}</div></div>
      <div class="card"><h3 style="margin-bottom:10px">Project discussion</h3>
        <div style="max-height:360px;overflow:auto">${p.comments.map(c => `<div class="feed-item">${avatar(c.display_name, c.photo, 'sm')}<div><div class="small"><b>${esc(c.display_name)}</b> <span class="muted">· ${timeAgo(c.created_at)}</span></div><div class="small">${esc(c.body)}</div></div></div>`).join('') || '<div class="muted small">Start the discussion.</div>'}</div>
        <div class="row" style="margin-top:10px"><input class="input" id="cmt" placeholder="Write a comment…"><button class="btn primary" id="send">${icon('send')}</button></div></div>
    </div></div>`;
  qsa('[data-task]', el).forEach(r => r.onclick = () => openTask(r.dataset.task, reload));
  qsa('[data-content]', el).forEach(r => r.onclick = () => openContent(r.dataset.content, reload));
  qs('#addTask', el).onclick = () => openTaskForm(null, { project_id: p.id }, reload);
  qs('#edit', el) && (qs('#edit', el).onclick = () => projectForm(store, p, reload));
  qs('#del', el) && (qs('#del', el).onclick = async () => { if (!await confirmDialog(`Delete project “${p.name}”? Tasks will be kept but unlinked.`, { ok: 'Delete' })) return; await api(`/projects/${p.id}`, { method: 'DELETE' }).catch(fail); await store.refresh(); location.hash = '/projects'; });
  qs('#upl', el).onclick = () => uploadTo('project', p.id, reload);
  bindFileDelete(el, reload);
  const send = async () => { const v = qs('#cmt', el).value.trim(); if (!v) return; try { await api(`/projects/${p.id}/comments`, { method: 'POST', body: { body: v } }); reload(); } catch (e) { fail(e); } };
  qs('#send', el).onclick = send; qs('#cmt', el).onkeydown = e => { if (e.key === 'Enter') send(); };
}
