import { api, esc, icon, avatar, qs, qsa, formModal, toast, fail, timeAgo, fmtDate, emptyState, confirmDialog, todayISO, debounce } from '../ui.js';

const TABS = [['discussion', 'Team Discussion', 'message'], ['announcements', 'Announcements', 'megaphone'], ['updates', 'Daily Work Updates', 'edit'], ['deadlines', 'Shared Deadlines', 'calendar'], ['activity', 'Activity Log', 'activity']];

export default async function ({ el, query, store, route }) {
  let tab = TABS.find(t => t[0] === query.tab) ? query.tab : 'discussion';
  let timer;
  el.innerHTML = `<div class="tabs" role="tablist">${TABS.map(([k, l, ic]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${icon(ic)}${l}</button>`).join('')}</div><div id="body"></div>`;
  qsa('[data-tab]', el).forEach(b => b.onclick = () => { tab = b.dataset.tab; qsa('[data-tab]', el).forEach(x => x.classList.toggle('on', x === b)); history.replaceState(null, '', `#/communication?tab=${tab}`); draw(); });
  const body = qs('#body', el);

  async function draw() {
    clearInterval(timer);
    if (tab === 'discussion') {
      const channels = [['general', 'General'], ...store.projects.map(p => [`project-${p.id}`, p.name])];
      let ch = 'general';
      body.innerHTML = `<div class="grid" style="grid-template-columns:240px minmax(0,1fr)" id="dwrap"><div class="card" style="padding:10px"><div class="nav-group" style="padding-top:4px">Channels</div><nav class="nav">${channels.map(([k, l]) => `<a href="javascript:void 0" data-ch="${k}" class="${k === ch ? 'active' : ''}"># <span class="ellipsis">${esc(l)}</span></a>`).join('')}</nav></div>
        <div class="card chat"><div class="chat-list" id="msgs"></div><div class="row"><input class="input" id="msg" placeholder="Message the team… use @username to mention"><button class="btn primary" id="send">${icon('send')} Send</button></div></div></div>`;
      if (window.innerWidth < 800) qs('#dwrap', body).style.gridTemplateColumns = '1fr';
      const load = async () => {
        const list = await api('/messages?channel=' + ch); const box = qs('#msgs', body); if (!box) return;
        const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
        box.innerHTML = list.map(m => `<div class="msg ${m.user_id === store.me.id ? 'me' : ''}">${avatar(m.display_name, m.photo, 'sm')}<div><div class="who">${esc(m.display_name)}${m.role === 'lead' ? ' · Lead' : ''} · ${timeAgo(m.created_at)}</div><div class="bubble">${esc(m.body).replace(/@([a-z0-9._-]+)/gi, '<b>@$1</b>')}</div></div></div>`).join('') || emptyState('No messages yet – say hello 👋', 'message');
        if (atBottom || !box.dataset.init) { box.scrollTop = box.scrollHeight; box.dataset.init = 1; }
      };
      qsa('[data-ch]', body).forEach(a => a.onclick = () => { ch = a.dataset.ch; qsa('[data-ch]', body).forEach(x => x.classList.toggle('active', x === a)); qs('#msgs', body).dataset.init = ''; load(); });
      const send = async () => { const v = qs('#msg', body).value.trim(); if (!v) return; try { await api('/messages', { method: 'POST', body: { channel: ch, body: v } }); qs('#msg', body).value = ''; load(); } catch (e) { fail(e); } };
      qs('#send', body).onclick = send; qs('#msg', body).onkeydown = e => { if (e.key === 'Enter') send(); };
      await load(); timer = setInterval(load, 8000);
    }
    if (tab === 'announcements') {
      const list = await api('/announcements');
      body.innerHTML = `<div class="toolbar"><div style="flex:1" class="muted small">Department-wide announcements${store.isLead ? '' : ' from the Lead'}.</div>${store.isLead ? `<button class="btn primary" id="new">${icon('plus')} New announcement</button>` : ''}</div>
        ${list.map(a => `<div class="card" style="margin-bottom:12px"><div class="row between"><div class="row">${avatar(a.display_name, a.photo, 'sm')}<div><b>${esc(a.display_name)}</b><div class="tiny muted">${timeAgo(a.created_at)}</div></div></div><div class="row">${a.pinned ? `<span class="badge b-blue">${icon('pin')} Pinned</span>` : ''}${store.isLead ? `<button class="btn xs ghost" data-del="${a.id}">${icon('trash')}</button>` : ''}</div></div>
          <h3 style="margin-top:12px">${esc(a.title)}</h3><div class="muted" style="margin-top:4px;white-space:pre-wrap">${esc(a.body || '')}</div></div>`).join('') || `<div class="card">${emptyState('No announcements', 'megaphone')}</div>`}`;
      qs('#new', body) && (qs('#new', body).onclick = () => formModal({ title: 'New announcement', fields: [{ name: 'title', label: 'Title', required: true, full: true }, { name: 'body', label: 'Message', type: 'textarea', full: true, rows: 5 }, { name: 'pinned', label: 'Pin to the top of the dashboard', type: 'checkbox', full: true }], submit: 'Publish', onSubmit: async (v) => { await api('/announcements', { method: 'POST', body: v }); toast('Announcement published – team notified'); draw(); } }));
      qsa('[data-del]', body).forEach(b => b.onclick = async () => { if (await confirmDialog('Delete this announcement?', { ok: 'Delete' })) { await api(`/announcements/${b.dataset.del}`, { method: 'DELETE' }).catch(fail); draw(); } });
    }
    if (tab === 'updates') {
      const list = await api('/updates'); const t = todayISO(); const mineToday = list.find(u => u.user_id === store.me.id && u.date === t);
      const byDate = {}; list.forEach(u => (byDate[u.date] ||= []).push(u));
      body.innerHTML = `<div class="grid g-main"><div>${Object.entries(byDate).map(([d, us]) => `<div class="card" style="margin-bottom:14px"><h3 style="margin-bottom:10px">${d === t ? 'Today' : fmtDate(d)}</h3>${us.map(u => `<div class="feed-item">${avatar(u.display_name, u.photo, 'sm')}<div style="flex:1"><div class="small"><b>${esc(u.display_name)}</b> <span class="muted">· ${esc(u.designation || '')} · ${timeAgo(u.created_at)}</span></div>
          <div class="small" style="margin-top:4px"><b style="color:var(--success)">Done:</b> ${esc(u.done)}</div>${u.next ? `<div class="small"><b style="color:var(--primary)">Next:</b> ${esc(u.next)}</div>` : ''}${u.blockers ? `<div class="small"><b style="color:var(--danger)">Blockers:</b> ${esc(u.blockers)}</div>` : ''}</div></div>`).join('')}</div>`).join('') || `<div class="card">${emptyState('No updates yet', 'edit')}</div>`}</div>
        <div class="card" style="align-self:start"><h3>Post today’s update</h3><div class="muted small" style="margin-bottom:12px">${mineToday ? 'You already posted today – you can add another.' : 'Keep the team in sync.'}</div>
          <form class="stack" id="uf"><div class="field"><label>What did you work on?</label><textarea class="input" name="done" rows="3" required></textarea></div><div class="field"><label>What’s next?</label><textarea class="input" name="next" rows="2"></textarea></div><div class="field"><label>Any blockers?</label><input class="input" name="blockers"></div><button class="btn primary">${icon('send')} Post update</button></form></div></div>`;
      qs('#uf', body).onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); try { await api('/updates', { method: 'POST', body: Object.fromEntries(f) }); toast('Update posted'); draw(); } catch (x) { fail(x); } };
    }
    if (tab === 'deadlines') {
      const [tasks, content] = await Promise.all([api('/tasks'), api('/content')]); const t = todayISO();
      const items = [...tasks.filter(x => x.status !== 'Completed' && x.due_date).map(x => ({ kind: 'Task', title: x.title, date: x.due_date, who: x.assignee, href: `#/tasks/${x.id}`, status: x.status })),
        ...content.filter(x => x.stage !== 'Published' && x.publish_date).map(x => ({ kind: 'Content', title: x.title, date: x.publish_date, who: x.assignee, href: `#/calendar?item=${x.id}`, status: x.stage })),
        ...store.projects.filter(p => !['Completed', 'Cancelled'].includes(p.status)).map(p => ({ kind: 'Project', title: p.name, date: null, href: `#/projects/${p.id}`, status: p.status }))].filter(x => x.date).sort((a, b) => a.date.localeCompare(b.date));
      const groups = [['Overdue', items.filter(x => x.date < t)], ['Today', items.filter(x => x.date === t)], ['This week', items.filter(x => x.date > t && (new Date(x.date) - new Date(t)) / 864e5 <= 7)], ['Later', items.filter(x => (new Date(x.date) - new Date(t)) / 864e5 > 7)]];
      body.innerHTML = `<div class="grid g-4">${groups.map(([g, list]) => `<div class="card"><div class="row between" style="margin-bottom:10px"><h3 style="${g === 'Overdue' ? 'color:var(--danger)' : ''}">${g}</h3><span class="badge">${list.length}</span></div>${list.map(x => `<a href="${x.href}" style="display:block;padding:9px 0;border-bottom:1px dashed var(--border);color:inherit"><div class="row between"><b class="small ellipsis">${esc(x.title)}</b><span class="badge ${x.kind === 'Task' ? 'b-blue' : 'b-violet'}">${x.kind}</span></div><div class="tiny muted">${fmtDate(x.date)} · ${esc(x.who || '—')} · ${esc(x.status)}</div></a>`).join('') || '<div class="muted small">Nothing here</div>'}</div>`).join('')}</div>`;
    }
    if (tab === 'activity') {
      const list = await api('/activity?limit=300'); let q = '';
      body.innerHTML = `<div class="card"><div class="toolbar"><div class="search">${icon('search')}<input class="input" id="aq" placeholder="Filter activity (e.g. approved, AHALYA, project)…"></div></div><div id="al"></div></div>`;
      const AIC = { create: 'plus', update: 'edit', delete: 'trash', approve: 'thumbs', assign: 'user', status: 'refresh', comment: 'message', upload: 'upload', login: 'login', checkin: 'clock', checkout: 'clock', progress: 'trending', backup: 'database' };
      const drawList = () => { qs('#al', body).innerHTML = list.filter(a => !q || `${a.display_name} ${a.summary} ${a.action}`.toLowerCase().includes(q)).map(a => `<div class="feed-item"><span class="kpi-icon" style="width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:var(--surface-2);border:1px solid var(--border)">${icon(AIC[a.action] || 'activity')}</span><div style="flex:1"><div class="small"><b>${esc(a.display_name || 'System')}</b> ${esc(a.summary)}</div><div class="when">${new Date(a.created_at.replace(' ', 'T') + 'Z').toLocaleString()}</div></div></div>`).join('') || emptyState('No matching activity'); };
      qs('#aq', body).oninput = debounce(e => { q = e.target.value.toLowerCase(); drawList(); }); drawList();
    }
  }
  await draw();
  return { destroy: () => clearInterval(timer) };
}
