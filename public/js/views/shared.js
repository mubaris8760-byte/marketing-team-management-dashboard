// Shared dialogs reused across views: task create/edit/detail, content item, comments, attachments
import { api, esc, icon, modal, formModal, toast, fail, qs, qsa, avatar, statusBadge, priorityBadge, stageBadge, fmtDate, timeAgo, dueLabel, progress, readFile, pickFile, confirmDialog, todayISO } from '../ui.js';
import { store } from '../store.js';

const linkify = (s) => esc(s || '').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');

export function taskFields(t = {}) {
  const lead = store.isLead; const mineNew = !t.id && !lead;
  return [
    { name: 'title', label: 'Task title', required: true, full: true, placeholder: 'e.g. Instagram reel for product launch' },
    { name: 'description', label: 'Description', type: 'textarea', full: true, rows: 3 },
    { name: 'assignee_id', label: 'Assigned employee', type: 'select', options: store.empOptions(), required: lead, disabled: mineNew, hint: mineNew ? 'Team members create tasks for themselves; the Lead assigns tasks to others.' : 'Default categories follow designations, but any member can be assigned (cross-functional).' },
    { name: 'category_id', label: 'Marketing activity', type: 'select', options: store.catOptions() },
    { name: 'project_id', label: 'Project / Campaign', type: 'select', options: store.projectOptions(), empty: '— None —' },
    { name: 'priority', label: 'Priority', type: 'select', options: store.enums.priority.map(p => [p, p]), empty: false, disabled: t.id && !lead },
    { name: 'start_date', label: 'Start date', type: 'date' },
    { name: 'due_date', label: 'Due date', type: 'date' },
    { name: 'status', label: 'Status', type: 'select', options: store.enums.taskStatus.filter(s => lead || !['Revision Required', 'Completed'].includes(s)).map(s => [s, s]), empty: false },
    { name: 'progress', label: 'Progress (%)', type: 'number', min: 0, max: 100 },
    { name: 'links', label: 'Reference links', type: 'textarea', full: true, rows: 2, placeholder: 'One link per line' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true, rows: 2 },
  ];
}

export function openTaskForm(t = null, defaults = {}, onSaved) {
  const v = t ? { ...t } : { priority: 'Medium', status: 'Not Started', progress: 0, start_date: todayISO(), assignee_id: store.isLead ? '' : store.me.employee_id, ...defaults };
  formModal({
    title: t ? 'Edit task' : 'Create task', size: 'wide', fields: taskFields(t || {}), values: v, submit: t ? 'Save changes' : 'Create task',
    onSubmit: async (vals) => {
      if (!store.isLead && !t) vals.assignee_id = store.me.employee_id;
      if (t) { await api(`/tasks/${t.id}`, { method: 'PUT', body: vals }); toast('Task updated'); }
      else { await api('/tasks', { method: 'POST', body: vals }); toast(store.isLead ? 'Task created & assigned' : 'Task created'); }
      onSaved && onSaved();
    },
  });
}

export async function openTask(id, onChange) {
  let t; try { t = await api(`/tasks/${id}`); } catch (e) { return fail(e); }
  const me = store.me; const lead = store.isLead; const mine = t.assignee_id && t.assignee_id === me.employee_id;
  const canEdit = lead || mine || t.created_by === me.id;
  const steps = ['Not Started', 'In Progress', 'Pending Review', 'Completed'];
  const actions = [];
  if (mine && ['Not Started', 'Revision Required'].includes(t.status)) actions.push(`<button class="btn primary sm" data-st="In Progress">${icon('play')} Start work</button>`);
  if (mine && ['In Progress', 'Revision Required'].includes(t.status)) actions.push(`<button class="btn sm" data-st="Pending Review" style="border-color:var(--violet);color:var(--violet)">${icon('send')} Request review</button>`);
  if (lead && t.status === 'Pending Review') actions.push(`<button class="btn success sm" data-st="Completed">${icon('check')} Approve</button><button class="btn sm" data-revise style="color:var(--warning)">${icon('refresh')} Request revision</button>`);
  if (lead && !['Completed', 'Pending Review'].includes(t.status)) actions.push(`<button class="btn sm" data-st="Completed">${icon('check')} Mark completed</button>`);

  const m = modal({
    title: t.title, size: 'wide',
    subtitle: `${statusBadge(t.status)} ${priorityBadge(t.priority)} ${t.category_name ? `<span class="badge" style="background:${t.category_color}1A;color:${t.category_color}">${esc(t.category_name)}</span>` : ''}`,
    body: `<div class="grid g-main" style="gap:24px">
      <div class="stack">
        <div class="pipeline">${steps.map((s, i) => { const idx = steps.indexOf(t.status === 'Revision Required' ? 'In Progress' : t.status); return `<div class="ps ${i < idx ? 'done' : i === idx ? 'cur' : ''}">${s}</div>`; }).join('')}</div>
        ${t.status === 'Revision Required' ? `<div class="alert warn">${icon('refresh')}<div>Revision requested by the Lead. See the comments below for details.</div></div>` : ''}
        ${actions.length ? `<div class="row wrap">${actions.join('')}</div>` : ''}
        <div><h3 style="margin-bottom:6px">Description</h3><div class="muted">${t.description ? linkify(t.description) : 'No description.'}</div></div>
        ${t.links ? `<div><h3 style="margin-bottom:6px">Reference links</h3><div>${linkify(t.links)}</div></div>` : ''}
        ${t.notes ? `<div><h3 style="margin-bottom:6px">Notes</h3><div class="muted">${linkify(t.notes)}</div></div>` : ''}
        ${canEdit ? `<div><div class="row between"><h3>Progress</h3><b id="pv">${t.progress}%</b></div><input type="range" min="0" max="100" step="5" value="${t.progress}" id="prog" style="width:100%;accent-color:var(--primary)" ${t.status === 'Completed' ? 'disabled' : ''}></div>` : `<div>${progress(t.progress)}</div>`}
        <div><div class="row between"><h3>Deliverables & attachments</h3>${canEdit ? `<button class="btn xs" id="upl">${icon('upload')} Upload</button>` : ''}</div>
          <div id="files" style="margin-top:8px">${t.files.length ? t.files.map(f => fileRow(f)).join('') : '<div class="muted small">No files uploaded yet.</div>'}</div></div>
        <div><h3>Comments & updates</h3>
          <div style="margin-top:10px">${t.comments.map(c => `<div class="feed-item">${avatar(c.display_name, c.photo, 'sm')}<div><div class="small"><b>${esc(c.display_name)}</b> <span class="muted">· ${timeAgo(c.created_at)}</span></div><div>${linkify(c.body)}</div></div></div>`).join('') || '<div class="muted small">No comments yet.</div>'}</div>
          <div class="row" style="margin-top:10px"><input class="input" id="cmt" placeholder="Write a comment or update…"><button class="btn primary" id="cmtBtn">${icon('send')}</button></div></div>
      </div>
      <div class="stack">
        <div class="card" style="background:var(--surface-2);box-shadow:none">
          <dl class="dl" style="grid-template-columns:1fr">
            <div><dt>Assigned to</dt><dd class="row">${t.assignee ? avatar(t.assignee, t.assignee_photo, 'xs') + ' ' + esc(t.assignee) : 'Unassigned'}</dd></div>
            <div><dt>Project</dt><dd>${t.project_name ? `<a href="#/projects/${t.project_id}">${esc(t.project_name)}</a>` : '—'}</dd></div>
            <div><dt>Start → Due</dt><dd>${fmtDate(t.start_date)} → ${fmtDate(t.due_date)}</dd></div>
            <div><dt>Deadline</dt><dd>${dueLabel(t.due_date, t.status === 'Completed')}</dd></div>
            <div><dt>Created by</dt><dd>${esc(t.created_by_name || '—')}</dd></div>
            ${t.completion_date ? `<div><dt>Completed</dt><dd>${fmtDate(t.completion_date)}${t.approved_by_name ? ` · approved by ${esc(t.approved_by_name)}` : ''}</dd></div>` : ''}
            ${t.revision_count ? `<div><dt>Revisions</dt><dd>${t.revision_count}</dd></div>` : ''}
          </dl></div>
        <div><h3 style="margin-bottom:8px">Activity history</h3>${t.history.slice(0, 12).map(h => `<div class="feed-item small"><div><b>${esc(h.display_name || 'System')}</b> ${esc(h.summary)}<div class="when">${timeAgo(h.created_at)}</div></div></div>`).join('') || '<div class="muted small">No history.</div>'}</div>
      </div></div>`,
    footer: `${lead || t.created_by === me.id ? `<button class="btn danger" id="del" style="margin-right:auto">${icon('trash')} Delete</button>` : ''}<button class="btn" data-close>Close</button>${canEdit ? `<button class="btn primary" id="edit">${icon('edit')} Edit task</button>` : ''}`,
  });
  const refresh = () => { m.close(); onChange && onChange(); openTask(id, onChange); };
  const setStatus = async (status, extra = {}) => { try { await api(`/tasks/${id}`, { method: 'PUT', body: { status, ...extra } }); toast(status === 'Completed' ? (lead ? 'Task approved' : 'Sent for review') : `Status: ${status}`); refresh(); } catch (e) { fail(e); } };
  qsa('[data-st]', m.el).forEach(b => b.onclick = () => setStatus(b.dataset.st));
  qs('[data-revise]', m.el) && (qs('[data-revise]', m.el).onclick = () => formModal({ title: 'Request revision', size: 'narrow', fields: [{ name: 'note', label: 'What needs to change?', type: 'textarea', required: true, full: true }], submit: 'Send', onSubmit: async (v) => { await api(`/tasks/${id}`, { method: 'PUT', body: { status: 'Revision Required', revision_note: v.note } }); toast('Revision requested'); refresh(); } }));
  const prog = qs('#prog', m.el); if (prog) { prog.oninput = () => qs('#pv', m.el).textContent = prog.value + '%'; prog.onchange = async () => { try { await api(`/tasks/${id}`, { method: 'PUT', body: { progress: Number(prog.value), ...(t.status === 'Not Started' && prog.value > 0 ? { status: 'In Progress' } : {}) } }); toast('Progress updated'); onChange && onChange(); } catch (e) { fail(e); } }; }
  const send = async () => { const v = qs('#cmt', m.el).value.trim(); if (!v) return; try { await api(`/tasks/${id}/comments`, { method: 'POST', body: { body: v } }); refresh(); } catch (e) { fail(e); } };
  qs('#cmtBtn', m.el).onclick = send; qs('#cmt', m.el).onkeydown = (e) => { if (e.key === 'Enter') send(); };
  qs('#edit', m.el) && (qs('#edit', m.el).onclick = () => { m.close(); openTaskForm(t, {}, () => { onChange && onChange(); openTask(id, onChange); }); });
  qs('#del', m.el) && (qs('#del', m.el).onclick = async () => { if (!await confirmDialog(`Delete “${t.title}”? This cannot be undone.`, { ok: 'Delete task' })) return; try { await api(`/tasks/${id}`, { method: 'DELETE' }); toast('Task deleted'); m.close(); onChange && onChange(); } catch (e) { fail(e); } });
  qs('#upl', m.el) && (qs('#upl', m.el).onclick = () => uploadTo('task', id, refresh));
  bindFileDelete(m.el, refresh);
}

export const fileRow = (f) => `<div class="row between" style="padding:6px 0;border-bottom:1px dashed var(--border)"><a href="${f.url || '/uploads/' + esc(f.stored)}" target="_blank" class="row small">${icon('paperclip')} ${esc(f.filename)}</a><span class="row tiny muted">${(f.size / 1024).toFixed(0)} KB · ${timeAgo(f.created_at)}${(store.isLead || f.uploaded_by === store.me.id) ? ` <button class="btn xs ghost" data-delfile="${f.id}" aria-label="Remove file">${icon('x')}</button>` : ''}</span></div>`;
export function bindFileDelete(root, after) { qsa('[data-delfile]', root).forEach(b => b.onclick = async () => { if (!await confirmDialog('Remove this file?', { ok: 'Remove' })) return; try { await api(`/attachments/${b.dataset.delfile}`, { method: 'DELETE' }); after(); } catch (e) { fail(e); } }); }
export async function uploadTo(entity_type, entity_id, after) {
  const f = await pickFile(); if (!f) return;
  if (f.size > 10 * 1024 * 1024) return fail(new Error('Files must be 10 MB or smaller.'));
  try { await api('/upload', { method: 'POST', body: { entity_type, entity_id, filename: f.name, data: await readFile(f) } }); toast('File uploaded'); after(); } catch (e) { fail(e); }
}

// ---------- content items ----------
export const PLATFORMS = ['Instagram', 'YouTube', 'LinkedIn', 'Facebook', 'X / Twitter', 'Website', 'Blog', 'Email', 'WhatsApp', 'Print', 'Event'];
export const CONTENT_TYPES = ['Reel', 'Post', 'Carousel', 'Story', 'Video', 'Short', 'Blog', 'Article', 'Poster', 'Banner', 'Newsletter', 'Ad', 'Motion Graphic', 'Logo Animation', 'Kinetic Typography', 'Animated Explainer', 'Lower Thirds', 'Animated Infographic', 'Title Sequence', '3D Animation'];
export function openContentForm(c = null, defaults = {}, onSaved) {
  const lead = store.isLead;
  const approved = c && ['Approved', 'Scheduled', 'Published'].includes(c.stage);
  const stages = store.enums.stage.filter(s => lead || s !== 'Approved' || c?.stage === 'Approved').filter(s => lead || approved || !['Scheduled', 'Published'].includes(s));
  formModal({
    title: c ? 'Edit content' : 'Plan new content', size: 'wide', submit: c ? 'Save' : 'Add to calendar',
    values: c || { stage: 'Idea', ...defaults },
    fields: [
      { name: 'title', label: 'Content title', required: true, full: true },
      { name: 'platform', label: 'Platform', type: 'select', options: PLATFORMS.map(p => [p, p]) },
      { name: 'content_type', label: 'Content type', type: 'select', options: CONTENT_TYPES.map(p => [p, p]) },
      { name: 'assignee_id', label: 'Assigned member', type: 'select', options: store.empOptions() },
      { name: 'publish_date', label: 'Publishing date', type: 'date' },
      { name: 'project_id', label: 'Campaign / Project', type: 'select', options: store.projectOptions(), empty: '— None —' },
      { name: 'stage', label: 'Workflow stage', type: 'select', options: stages.map(s => [s, s]), empty: false, hint: lead ? 'Idea → Planning → Production → Review → Approved → Scheduled → Published' : 'Move to Review when ready – the Lead approves content.' },
      { name: 'caption', label: 'Caption', type: 'textarea', full: true, rows: 3 },
      { name: 'script', label: 'Script', type: 'textarea', full: true, rows: 4 },
      { name: 'reference_links', label: 'Reference files / media links', type: 'textarea', full: true, rows: 2 },
    ],
    onSubmit: async (v) => { if (c) await api(`/content/${c.id}`, { method: 'PUT', body: v }); else await api('/content', { method: 'POST', body: v }); toast(c ? 'Content updated' : 'Added to calendar'); onSaved && onSaved(); },
  });
}
export async function openContent(id, onChange) {
  let c; try { c = await api(`/content/${id}`); } catch (e) { return fail(e); }
  const lead = store.isLead; const stages = store.enums.stage; const idx = stages.indexOf(c.stage);
  const canEdit = lead || c.created_by === store.me.id || c.assignee_id === store.me.employee_id;
  const next = stages[idx + 1];
  const canAdvance = next && canEdit && (lead || (next !== 'Approved'));
  const m = modal({
    title: c.title, size: 'wide', subtitle: `${stageBadge(c.stage)} ${c.platform ? `<span class="badge b-blue">${esc(c.platform)}</span>` : ''} ${c.content_type ? `<span class="badge">${esc(c.content_type)}</span>` : ''}`,
    body: `<div class="stack">
      <div class="pipeline">${stages.map((s, i) => `<div class="ps ${i < idx ? 'done' : i === idx ? 'cur' : ''}" ${canEdit ? `data-stage="${s}"` : ''} title="Move to ${s}">${s}</div>`).join('')}</div>
      ${c.stage === 'Review' && lead ? `<div class="alert info">${icon('thumbs')}<div>This item is waiting for your approval.</div></div>` : ''}
      <dl class="dl"><div><dt>Assigned</dt><dd>${esc(c.assignee || '—')}</dd></div><div><dt>Publishing date</dt><dd>${fmtDate(c.publish_date)}</dd></div><div><dt>Campaign</dt><dd>${esc(c.campaign || '') || (c.project_id ? esc(store.projects.find(p => p.id === c.project_id)?.name || '') : '—')}</dd></div><div><dt>Approved by</dt><dd>${esc(c.approved_by_name || '—')}</dd></div></dl>
      <div><h3>Caption</h3><div class="muted" style="margin-top:4px">${linkify(c.caption) || '—'}</div></div>
      <div><h3>Script</h3><div class="muted" style="margin-top:4px;white-space:pre-wrap">${esc(c.script || '—')}</div></div>
      <div><h3>Reference media</h3><div style="margin-top:4px">${linkify(c.reference_links) || '<span class="muted">—</span>'}</div>
        <div style="margin-top:8px">${c.files.map(fileRow).join('')}</div>${canEdit ? `<button class="btn xs" id="upl" style="margin-top:8px">${icon('upload')} Upload reference file</button>` : ''}</div>
    </div>`,
    footer: `${lead || c.created_by === store.me.id ? `<button class="btn danger" id="del" style="margin-right:auto">${icon('trash')}</button>` : ''}
      ${lead && c.stage === 'Review' ? `<button class="btn" id="back" style="color:var(--warning)">${icon('refresh')} Send back to Production</button><button class="btn success" data-go="Approved">${icon('check')} Approve</button>` : canAdvance ? `<button class="btn primary" data-go="${next}">Move to ${next} ${icon('chevR')}</button>` : ''}
      ${canEdit ? `<button class="btn" id="edit">${icon('edit')} Edit</button>` : ''}`,
  });
  const refresh = () => { m.close(); onChange && onChange(); openContent(id, onChange); };
  const go = async (stage) => { try { await api(`/content/${id}`, { method: 'PUT', body: { stage } }); toast(`Moved to ${stage}`); refresh(); } catch (e) { fail(e); } };
  qsa('[data-go]', m.el).forEach(b => b.onclick = () => go(b.dataset.go));
  qsa('[data-stage]', m.el).forEach(b => b.onclick = () => b.dataset.stage !== c.stage && go(b.dataset.stage));
  qs('#back', m.el) && (qs('#back', m.el).onclick = () => go('Production'));
  qs('#edit', m.el) && (qs('#edit', m.el).onclick = () => { m.close(); openContentForm(c, {}, onChange); });
  qs('#upl', m.el) && (qs('#upl', m.el).onclick = () => uploadTo('content', id, refresh));
  qs('#del', m.el) && (qs('#del', m.el).onclick = async () => { if (!await confirmDialog('Remove this content item?', { ok: 'Remove' })) return; await api(`/content/${id}`, { method: 'DELETE' }).catch(fail); m.close(); onChange && onChange(); });
  bindFileDelete(m.el, refresh);
}

export function taskCard(t) {
  const done = t.status === 'Completed';
  return `<div class="tcard" draggable="true" data-task="${t.id}">
    <div class="row between">${priorityBadge(t.priority)}${t.category_name ? `<span class="tiny ellipsis" style="color:${t.category_color};font-weight:600;max-width:60%">${esc(t.category_name)}</span>` : ''}</div>
    <div class="t-title">${esc(t.title)}</div>
    ${t.project_name ? `<div class="tiny muted ellipsis" style="margin:-4px 0 8px">${icon('folder')} ${esc(t.project_name)}</div>` : ''}
    ${!done && t.progress ? `<div style="margin-bottom:10px">${progress(t.progress)}</div>` : ''}
    <div class="t-foot"><span class="row" style="gap:6px">${avatar(t.assignee || '?', t.assignee_photo, 'xs')}<span class="ellipsis" style="max-width:90px">${esc(t.assignee || 'Unassigned')}</span></span>
    <span class="row" style="gap:8px">${t.comment_count ? `<span class="row" style="gap:3px">${icon('message')}${t.comment_count}</span>` : ''}${dueLabel(t.due_date, done)}</span></div></div>`;
}
