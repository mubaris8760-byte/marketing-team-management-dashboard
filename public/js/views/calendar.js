import { api, esc, icon, avatar, qs, qsa, iso, todayISO, fmtDate, stageBadge, STAGE_HEX, emptyState, exportExcel } from '../ui.js';
import { legend } from '../charts.js';
import { openContent, openContentForm, PLATFORMS } from './shared.js';

export default async function ({ el, query, store, route }) {
  const state = { view: localStorage.getItem('calView') || 'month', cursor: new Date(), platform: '', member: '', stage: '' };
  let items = [];
  const reload = async () => { items = await api('/content'); draw(); };

  function range() {
    const c = new Date(state.cursor); c.setHours(0, 0, 0, 0);
    if (state.view === 'day') return [c, c];
    if (state.view === 'week') { const s = new Date(c); s.setDate(c.getDate() - ((c.getDay() + 6) % 7)); const e = new Date(s); e.setDate(s.getDate() + 6); return [s, e]; }
    const s = new Date(c.getFullYear(), c.getMonth(), 1); const e = new Date(c.getFullYear(), c.getMonth() + 1, 0);
    const gs = new Date(s); gs.setDate(s.getDate() - ((s.getDay() + 6) % 7)); const ge = new Date(e); ge.setDate(e.getDate() + (6 - ((e.getDay() + 6) % 7)));
    return [gs, ge];
  }
  const filtered = () => items.filter(i => (!state.platform || i.platform === state.platform) && (!state.member || String(i.assignee_id) === state.member) && (!state.stage || i.stage === state.stage));
  const itemChip = (i) => { const c = STAGE_HEX[i.stage]; return `<div class="cal-item" data-item="${i.id}" style="background:${c}14;color:${c}" title="${esc(i.title)} · ${esc(i.platform || '')} · ${esc(i.stage)}">${esc(i.platform ? i.platform.slice(0, 2).toUpperCase() + ' · ' : '')}${esc(i.title)}</div>`; };

  function draw() {
    const [s, e] = range(); const t = todayISO(); const rows = filtered(); const byDay = {};
    rows.forEach(i => { if (i.publish_date) (byDay[i.publish_date] ||= []).push(i); });
    const title = state.view === 'month' ? state.cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : state.view === 'week' ? `${fmtDate(iso(s))} – ${fmtDate(iso(e))}` : state.cursor.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    let grid = '';
    if (state.view === 'day') {
      const list = byDay[iso(s)] || [];
      grid = `<div class="card">${list.length ? list.map(i => `<div class="row between" style="padding:12px 0;border-bottom:1px dashed var(--border);cursor:pointer" data-item="${i.id}"><div class="row">${avatar(i.assignee || '?', i.assignee_photo, 'sm')}<div><b>${esc(i.title)}</b><div class="small muted">${esc(i.platform || '')} · ${esc(i.content_type || '')} · ${esc(i.assignee || 'Unassigned')}</div>${i.caption ? `<div class="small" style="margin-top:4px">${esc(i.caption.slice(0, 140))}</div>` : ''}</div></div>${stageBadge(i.stage)}</div>`).join('') : emptyState('Nothing scheduled for this day', 'calendar')}
        <button class="btn sm" style="margin-top:12px" data-add="${iso(s)}">${icon('plus')} Add content for this day</button></div>`;
    } else {
      const cells = []; for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) cells.push(new Date(d));
      grid = `<div class="cal ${state.view === 'week' ? 'week' : ''}">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<div class="dow">${x}</div>`).join('')}
        ${cells.map(d => { const ds = iso(d); const list = byDay[ds] || []; const out = state.view === 'month' && d.getMonth() !== state.cursor.getMonth(); const max = state.view === 'week' ? 20 : 3;
          return `<div class="day ${out ? 'out' : ''} ${ds === t ? 'today' : ''}"><div class="dnum"><span>${state.view === 'week' ? d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }) : d.getDate()}</span><button class="add" data-add="${ds}" title="Add content">${icon('plus')}</button></div>
            ${list.slice(0, max).map(itemChip).join('')}${list.length > max ? `<div class="tiny muted" style="cursor:pointer" data-day="${ds}">+${list.length - max} more</div>` : ''}</div>`; }).join('')}</div>`;
    }
    const pending = items.filter(i => i.stage === 'Review');
    const upcoming = items.filter(i => i.publish_date >= t && i.stage !== 'Published').sort((a, b) => a.publish_date.localeCompare(b.publish_date)).slice(0, 6);
    el.innerHTML = `
    <div class="toolbar">
      <div class="row"><button class="icon-btn" data-nav="-1">${icon('chevL')}</button><button class="btn sm" data-nav="0">Today</button><button class="icon-btn" data-nav="1">${icon('chevR')}</button><h2 style="margin-left:8px">${esc(title)}</h2></div>
      <span style="flex:1"></span>
      <div class="seg">${['day', 'week', 'month'].map(v => `<button class="${state.view === v ? 'on' : ''}" data-view="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
      <button class="btn sm" id="xls">${icon('download')}</button>
      ${store.isLead ? `<a class="btn sm" href="#/import?type=content">${icon('sheet')} Import Excel</a>` : ''}
      <button class="btn primary" id="add">${icon('plus')} Plan content</button></div>
    <div class="toolbar">
      <select class="input sm" id="fPlat" style="width:auto"><option value="">All platforms</option>${PLATFORMS.map(p => `<option ${state.platform === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
      <select class="input sm" id="fMem" style="width:auto"><option value="">All members</option>${store.employees.map(m => `<option value="${m.id}" ${state.member === String(m.id) ? 'selected' : ''}>${esc(m.full_name)}</option>`).join('')}</select>
      <select class="input sm" id="fStage" style="width:auto"><option value="">All stages</option>${store.enums.stage.map(p => `<option ${state.stage === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
      <span style="flex:1"></span>${legend(Object.entries(STAGE_HEX))}</div>
    <div class="grid" style="grid-template-columns:minmax(0,1fr) 300px" id="calWrap">
      <div>${grid}</div>
      <div class="stack">
        <div class="card"><h3 style="margin-bottom:10px">${store.isLead ? 'Awaiting your approval' : 'In review'} <span class="badge b-violet">${pending.length}</span></h3>${pending.map(i => `<div class="row between" style="padding:8px 0;border-bottom:1px dashed var(--border);cursor:pointer" data-item="${i.id}"><div style="min-width:0"><b class="small ellipsis" style="display:block">${esc(i.title)}</b><div class="tiny muted">${esc(i.assignee || '')} · ${fmtDate(i.publish_date)}</div></div>${icon('chevR')}</div>`).join('') || '<div class="muted small">Nothing waiting.</div>'}</div>
        <div class="card"><h3 style="margin-bottom:10px">Upcoming</h3>${upcoming.map(i => `<div style="padding:8px 0;border-bottom:1px dashed var(--border);cursor:pointer" data-item="${i.id}"><div class="row between"><b class="small ellipsis">${esc(i.title)}</b>${stageBadge(i.stage)}</div><div class="tiny muted">${esc(i.platform || '')} · ${fmtDate(i.publish_date)}</div></div>`).join('') || '<div class="muted small">No upcoming content.</div>'}</div>
        <div class="card"><h3 style="margin-bottom:10px">Workflow</h3><div class="small muted">Idea → Planning → Production → Review → <b style="color:var(--warning)">Approved</b> (Lead) → Scheduled → Published</div></div>
      </div></div>`;
    if (window.innerWidth < 1100) qs('#calWrap', el).style.gridTemplateColumns = '1fr';
    qsa('[data-view]', el).forEach(b => b.onclick = () => { state.view = b.dataset.view; localStorage.setItem('calView', state.view); draw(); });
    qsa('[data-nav]', el).forEach(b => b.onclick = () => { const n = Number(b.dataset.nav); if (!n) state.cursor = new Date(); else if (state.view === 'month') state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth() + n, 1); else state.cursor.setDate(state.cursor.getDate() + n * (state.view === 'week' ? 7 : 1)); draw(); });
    qsa('[data-item]', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); openContent(b.dataset.item, reload); });
    qsa('[data-add]', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); openContentForm(null, { publish_date: b.dataset.add, assignee_id: store.me.employee_id || '' }, reload); });
    qsa('[data-day]', el).forEach(b => b.onclick = () => { state.cursor = new Date(b.dataset.day + 'T00:00:00'); state.view = 'day'; draw(); });
    qs('#add', el).onclick = () => openContentForm(null, { publish_date: todayISO(), assignee_id: store.me.employee_id || '' }, reload);
    qs('#fPlat', el).onchange = (e) => { state.platform = e.target.value; draw(); };
    qs('#fMem', el).onchange = (e) => { state.member = e.target.value; draw(); };
    qs('#fStage', el).onchange = (e) => { state.stage = e.target.value; draw(); };
    qs('#xls', el).onclick = () => exportExcel('content-calendar', [{ name: 'Content', header: ['Title', 'Platform', 'Type', 'Assigned', 'Campaign', 'Publishing date', 'Stage', 'Approved by', 'Caption', 'Script', 'References'], rows: rows.map(i => [i.title, i.platform, i.content_type, i.assignee, i.project_name || i.campaign, i.publish_date, i.stage, i.approved_by_name, i.caption, i.script, i.reference_links]) }]);
  }
  await reload();
  if (query.item) openContent(query.item, reload);
}
