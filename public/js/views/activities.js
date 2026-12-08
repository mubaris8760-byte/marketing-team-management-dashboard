import { api, esc, icon, qs, qsa, formModal, toast, fail, progress, confirmDialog, statusBadge, dueLabel, avatar, emptyState } from '../ui.js';
import { openTask, openTaskForm } from './shared.js';

// Default activity focus per designation (suggestions, not restrictions)
const FOCUS = {
  'Content Writer': ['Social media captions', 'Blog writing', 'Website content', 'Video scripts', 'Marketing copy', 'Campaign content'],
  'Graphic Designer': ['Social media creatives', 'Posters and banners', 'Corporate designs', 'Event graphics', 'Branding materials', 'Marketing creatives'],
  'Video Editor': ['Promotional videos', 'Instagram Reels', 'YouTube videos', 'Motion graphics', 'Logo animations', 'Kinetic typography', 'Animated explainers', 'Corporate videos', 'Service explainer videos', 'Video colour grading'],
};
const ICONS = { share: 'share', reel: 'reel', image: 'image', play: 'play', briefcase: 'briefcase', pen: 'pen', film: 'film', spark: 'spark', megaphone: 'megaphone', star: 'star', calendar: 'calendar', globe: 'globe', search: 'search', target: 'target', edit: 'edit', tag: 'tag' };

export default async function ({ el, param, store, route }) {
  const [cats, tasks] = await Promise.all([api('/categories'), api('/tasks')]);
  const lead = store.isLead;
  if (param) {
    const c = cats.find(x => x.id === Number(param)); if (!c) { el.innerHTML = emptyState('Category not found'); return; }
    const rows = tasks.filter(t => t.category_id === c.id);
    el.innerHTML = `<a class="btn sm" href="#/activities" style="margin-bottom:14px">${icon('arrowL')} All activities</a>
      <div class="card"><div class="card-h"><div class="row"><span class="kpi-icon" style="width:44px;height:44px;border-radius:12px;display:grid;place-items:center;background:${c.color}1A;color:${c.color}">${icon(ICONS[c.icon] || 'tag')}</span><div><h2>${esc(c.name)}</h2><div class="muted">${c.done_count}/${c.task_count} tasks completed</div></div></div>
      <div class="row"><a class="btn sm" href="#/tasks?category=${c.id}">${icon('kanban')} Open on board</a><button class="btn primary sm" id="add">${icon('plus')} Add task</button></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Task</th><th>Assigned</th><th>Status</th><th>Progress</th><th>Due</th></tr></thead><tbody>
      ${rows.map(t => `<tr class="click" data-task="${t.id}"><td><b>${esc(t.title)}</b><div class="tiny muted">${esc(t.project_name || '')}</div></td><td><div class="row">${avatar(t.assignee || '?', t.assignee_photo, 'xs')}<span class="small">${esc(t.assignee || '—')}</span></div></td><td>${statusBadge(t.status)}</td><td style="min-width:100px">${progress(t.progress)}</td><td class="small nowrap">${dueLabel(t.due_date, t.status === 'Completed')}</td></tr>`).join('') || `<tr><td colspan="5">${emptyState('No tasks in this category yet')}</td></tr>`}</tbody></table></div></div>`;
    qsa('[data-task]', el).forEach(r => r.onclick = () => openTask(r.dataset.task, () => route()));
    qs('#add', el).onclick = () => openTaskForm(null, { category_id: c.id }, () => route());
    return;
  }
  el.innerHTML = `
  <div class="toolbar"><div style="flex:1"><h2>Marketing activities</h2><div class="muted small">Dedicated workstreams across the department. Click a category to see its tasks.</div></div>
    <button class="btn primary" id="addCat">${icon('plus')} Custom category</button></div>
  <div class="grid g-3">${cats.map(c => { const pct = c.task_count ? Math.round(c.done_count / c.task_count * 100) : 0; const open = c.task_count - c.done_count; return `<div class="card cat-tile" data-cat="${c.id}">
    <span class="ci" style="background:${c.color}1A;color:${c.color}">${icon(ICONS[c.icon] || 'tag')}</span>
    <div style="flex:1;min-width:0"><div class="row between"><b class="ellipsis">${esc(c.name)}</b>${c.custom && lead ? `<button class="btn xs ghost" data-del="${c.id}" title="Remove">${icon('trash')}</button>` : c.custom ? '<span class="badge">Custom</span>' : ''}</div>
      <div class="tiny muted">${c.task_count} tasks · ${open} open</div><div style="margin-top:8px">${progress(pct)}</div></div></div>`; }).join('')}</div>
  <div class="card" style="margin-top:18px"><div class="card-h"><div><h2>Default focus by designation</h2><div class="muted">Used as default task categories when assigning work – every member can collaborate across categories.</div></div></div>
    <div class="grid g-3">${store.employees.map(e => `<div style="padding:14px;border:1px solid var(--border);border-radius:14px"><div class="row" style="margin-bottom:10px">${avatar(e.full_name, e.photo, 'sm')}<div><b>${esc(e.full_name)}</b><div class="tiny muted">${esc(e.designation || '')}</div></div></div>
      <div class="row wrap" style="gap:6px">${(FOCUS[e.designation] || ['Cross-functional work']).map(f => `<span class="badge b-blue">${esc(f)}</span>`).join('')}</div>
      <button class="btn sm" style="margin-top:12px;width:100%" data-assign="${e.id}">${icon('plus')} ${lead ? 'Assign task' : 'View tasks'}</button></div>`).join('')}</div></div>`;
  qsa('[data-cat]', el).forEach(c => c.onclick = (e) => { if (e.target.closest('[data-del]')) return; location.hash = `/activities/${c.dataset.cat}`; });
  qsa('[data-del]', el).forEach(b => b.onclick = async () => { if (!await confirmDialog('Remove this custom category? Tasks keep their data but lose the category.', { ok: 'Remove' })) return; try { await api(`/categories/${b.dataset.del}`, { method: 'DELETE' }); await store.refresh(); route(); } catch (e) { fail(e); } });
  qsa('[data-assign]', el).forEach(b => b.onclick = () => lead ? openTaskForm(null, { assignee_id: b.dataset.assign }, () => route()) : (location.hash = `/tasks?assignee=${b.dataset.assign}&all=1`));
  qs('#addCat', el).onclick = () => formModal({ title: 'Custom category', size: 'narrow', fields: [{ name: 'name', label: 'Category name', required: true, full: true }, { name: 'color', label: 'Colour', type: 'color', value: '#4353FF', full: true }], onSubmit: async (v) => { await api('/categories', { method: 'POST', body: v }); await store.refresh(); toast('Category added'); route(); } });
}
