// Reusable UI components & helpers (string-template based, no framework)

// ---------- API ----------
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null; try { data = await res.json(); } catch { }
  if (res.status === 401 && path !== '/login') { window.dispatchEvent(new Event('auth:expired')); }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

// ---------- escaping / formatting ----------
export const esc = (s) => s == null ? '' : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fmtDate = (s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => { if (!s) return '—'; const d = new Date(s.length === 10 ? s + 'T00:00:00' : s.replace(' ', 'T') + (s.includes('T') || s.length === 10 ? '' : 'Z')); return isNaN(d) ? s : d.toLocaleDateString(undefined, opts); };
export const fmtShort = (s) => fmtDate(s, { day: 'numeric', month: 'short' });
export const fmtMonth = (m) => { if (!m) return ''; const [y, mo] = m.split('-'); return new Date(+y, +mo - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };
export const fmtMoney = (n) => n == null ? '—' : Number(n).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export function timeAgo(s) {
  if (!s) return ''; const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); const sec = (Date.now() - d) / 1000;
  if (sec < 60) return 'just now'; if (sec < 3600) return Math.floor(sec / 60) + 'm ago'; if (sec < 86400) return Math.floor(sec / 3600) + 'h ago';
  if (sec < 604800) return Math.floor(sec / 86400) + 'd ago'; return fmtDate(d.toISOString().slice(0, 10));
}
export const daysUntil = (s) => { if (!s) return null; const a = new Date(todayISO() + 'T00:00:00'), b = new Date(s + 'T00:00:00'); return Math.round((b - a) / 864e5); };
export function dueLabel(s, done) {
  if (!s) return '<span class="muted">No due date</span>'; if (done) return esc(fmtShort(s));
  const d = daysUntil(s);
  if (d < 0) return `<span class="overdue">${Math.abs(d)}d overdue</span>`;
  if (d === 0) return '<span class="overdue" style="color:var(--warning)!important">Due today</span>';
  if (d <= 3) return `<span style="color:var(--warning);font-weight:600">In ${d}d</span>`;
  return esc(fmtShort(s));
}
export const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- icons (lucide-style paths) ----------
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>', checkSquare: '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  trending: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  wallet: '<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>',
  award: '<circle cx="12" cy="8" r="6"/><path d="M15.48 12.89 17 22l-5-3-5 3 1.52-9.11"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>', upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  paperclip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', star: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v7M12 7v4M16 7v9"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>', chevD: '<path d="m6 9 6 6 6-6"/>', arrowL: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.18"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  pen: '<path d="m12 19 7-7 3 3-7 7-3-3z"/><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="m2 2 7.586 7.586"/><circle cx="11" cy="11" r="2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  play: '<path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/>',
  reel: '<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M2 8h20M8 2l3 6M14 2l3 6"/><path d="m10 12 5 3-5 3z"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/>',
  spark: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  sunrise: '<path d="M12 2v8M4.93 10.93l1.41 1.41M2 18h2M20 18h2M19.07 10.93l-1.41 1.41M22 22H2M8 6l4-4 4 4M16 18a4 4 0 0 0-8 0"/>',
  sunset: '<path d="M12 10V2M4.93 10.93l1.41 1.41M2 18h2M20 18h2M19.07 10.93l-1.41 1.41M22 22H2M16 6l-4 4-4-4M16 18a4 4 0 0 0-8 0"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  sparkle: '<path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/><path d="M19 3v4M17 5h4"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>', tag: '<path d="M12 2H2v10l9.29 9.29a1 1 0 0 0 1.41 0l8.59-8.59a1 1 0 0 0 0-1.41z"/><path d="M7 7h.01"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>', send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', pin: '<path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  sheet: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>', sync: '<path d="M21 12a9 9 0 0 0-15-6.7L3 8"/><path d="M3 3v5h5M3 12a9 9 0 0 0 15 6.7l3-2.7"/><path d="M16 16h5v5"/>',
  printer: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  file: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>', crown: '<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>', refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7l10-5z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>', thumbs: '<path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
};
export const icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.info}</svg>`;

// ---------- small components ----------
const PALETTE = ['#4353FF', '#7C3AED', '#E1306C', '#0EA5E9', '#12A150', '#F59E0B', '#EC4899', '#14B8A6'];
export const initials = (n = '') => n.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0]).join('').toUpperCase() || '?';
export function avatar(name, photo, size = '') {
  const color = PALETTE[[...String(name || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
  return `<span class="avatar ${size}" style="background:${color}" title="${esc(name)}">${photo ? `<img src="${esc(photo)}" alt="${esc(name)}" loading="lazy">` : esc(initials(name))}</span>`;
}
export const badge = (text, color = 'grey', dot = false) => `<span class="badge b-${color} ${dot ? 'dot' : ''}">${esc(text)}</span>`;
export const gradeBadge = (g) => g ? `<span class="grade" title="Grade ${esc(g)}">${esc(g)}</span>` : '<span class="muted small">No grade</span>';
export function progress(pct, cls = '') { const p = Math.max(0, Math.min(100, Math.round(pct || 0))); const c = cls || (p >= 80 ? 'green' : p >= 40 ? '' : p > 0 ? 'amber' : ''); return `<div class="progress ${c}"><span style="width:${p}%"></span></div>`; }

export const STATUS_COLOR = { 'Not Started': 'grey', 'In Progress': 'blue', 'Pending Review': 'violet', 'Revision Required': 'amber', 'Completed': 'green' };
export const PRIORITY_COLOR = { High: 'red', Medium: 'amber', Low: 'sky' };
export const STAGE_COLOR = { Idea: 'grey', Planning: 'sky', Production: 'blue', Review: 'violet', Approved: 'amber', Scheduled: 'dark', Published: 'green' };
export const STAGE_HEX = { Idea: '#8A8FA3', Planning: '#0EA5E9', Production: '#4353FF', Review: '#7C3AED', Approved: '#D97706', Scheduled: '#14161F', Published: '#12A150' };
export const PROJECT_COLOR = { Planning: 'sky', 'In Progress': 'blue', 'On Hold': 'amber', Completed: 'green', Cancelled: 'grey' };
export const ATT_COLOR = { Present: '#12A150', Absent: '#E5484D', 'Half Day': '#D97706', 'Work From Home': '#0EA5E9', Leave: '#7C3AED' };
export const ATT_SHORT = { Present: 'P', Absent: 'A', 'Half Day': 'HD', 'Work From Home': 'WFH', Leave: 'L' };
export const statusBadge = (s) => badge(s, STATUS_COLOR[s] || 'grey', true);
export const priorityBadge = (p) => badge(p, PRIORITY_COLOR[p] || 'grey');
export const stageBadge = (s) => badge(s, STAGE_COLOR[s] || 'grey', true);

export function kpi({ label, value, icon: ic, foot = '', variant = '', trend = '', href = '' }) {
  return `<div class="card kpi ${variant} ${href ? 'link' : ''}" ${href ? `data-href="${href}"` : ''}>
    <div class="kpi-icon">${icon(ic)}</div>${trend ? `<div class="trend">${trend}</div>` : ''}
    <div class="kpi-label">${esc(label)}</div><div class="kpi-value" data-count="${typeof value === 'number' ? value : (/^\d+%$/.test(String(value)) ? parseInt(value) : '')}" ${/^\d+%$/.test(String(value)) ? 'data-suffix="%"' : ''}>${esc(value)}</div>
    ${foot ? `<div class="kpi-foot">${foot}</div>` : ''}</div>`;
}
export function animateCounts(root) {
  qsa('[data-count]', root).forEach(el => {
    const target = Number(el.dataset.count); if (!el.dataset.count || !Number.isFinite(target) || target === 0) return;
    const suffix = el.textContent.replace(/[\d,.\s-]/g, ''); const start = performance.now();
    const step = (t) => { const p = Math.min(1, (t - start) / 700); el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))) + suffix; if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
export const emptyState = (text, ic = 'layers') => `<div class="empty">${icon(ic)}<div>${esc(text)}</div></div>`;
export const lockedState = (text = 'This information is confidential and restricted to authorized users.') => `<div class="locked">${icon('lock')}<div class="strong">Restricted</div><div class="small">${esc(text)}</div></div>`;

// ---------- toast ----------
export function toast(msg, type = 'success') {
  let box = qs('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = `toast ${type}`; t.setAttribute('role', 'status');
  t.innerHTML = `${icon(type === 'error' ? 'alert' : 'check')}<span>${esc(msg)}</span>`; box.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3200);
}
export const fail = (e) => toast(e.message || String(e), 'error');

// ---------- modal ----------
export function modal({ title, subtitle = '', body = '', footer = '', size = '', onMount, onClose } = {}) {
  const ov = document.createElement('div'); ov.className = 'overlay';
  ov.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-h"><div><h2>${esc(title)}</h2>${subtitle ? `<div class="muted small">${subtitle}</div>` : ''}</div>
    <button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="modal-b">${body}</div>${footer ? `<div class="modal-f">${footer}</div>` : ''}</div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  qsa('[data-close]', ov).forEach(b => b.addEventListener('click', close));
  const m = { el: ov, close, body: qs('.modal-b', ov) };
  onMount && onMount(m);
  setTimeout(() => qs('input:not([type=hidden]):not([readonly]), textarea, select', qs('.modal-b', ov))?.focus(), 50);
  return m;
}
export function confirmDialog(message, { title = 'Are you sure?', ok = 'Confirm', danger = true } = {}) {
  return new Promise(resolve => {
    let done = false;
    const m = modal({
      title, size: 'narrow', body: `<p style="margin:0">${esc(message)}</p>`,
      footer: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger solid' : 'primary'}" data-ok>${esc(ok)}</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    qs('[data-ok]', m.el).onclick = () => { done = true; m.close(); resolve(true); };
  });
}

// ---------- forms ----------
// field spec: { name, label, type:'text'|'textarea'|'select'|'date'|'number'|'time'|'email'|'month'|'checkbox'|'multi', options:[[v,l]], required, full, hint, value, placeholder }
export function formFields(fields, values = {}) {
  return fields.map(f => {
    if (f.section) return `<div class="form-section">${esc(f.section)}</div>`;
    const v = values[f.name] ?? f.value ?? '';
    const req = f.required ? 'required' : ''; const id = 'f_' + f.name;
    const common = `id="${id}" name="${f.name}" ${req} ${f.disabled ? 'disabled' : ''} ${f.readonly ? 'readonly' : ''} placeholder="${esc(f.placeholder || '')}"`;
    let ctl;
    if (f.type === 'textarea') ctl = `<textarea class="input" ${common} rows="${f.rows || 4}">${esc(v)}</textarea>`;
    else if (f.type === 'select') ctl = `<select class="input" ${common}>${(f.empty !== false ? `<option value="">${esc(f.empty || '— Select —')}</option>` : '')}${f.options.map(([ov, ol]) => `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>`;
    else if (f.type === 'checkbox') return `<div class="field ${f.full ? 'full' : ''}"><label class="check"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
    else if (f.type === 'multi') { const sel = (Array.isArray(v) ? v : []).map(String); ctl = `<div class="row wrap" style="gap:12px">${f.options.map(([ov, ol]) => `<label class="check"><input type="checkbox" name="${f.name}" value="${esc(ov)}" ${sel.includes(String(ov)) ? 'checked' : ''}> ${esc(ol)}</label>`).join('')}</div>`; }
    else ctl = `<input class="input" type="${f.type || 'text'}" ${common} value="${esc(v)}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step ? `step="${f.step}"` : ''}>`;
    return `<div class="field ${f.full ? 'full' : ''}"><label for="${id}">${esc(f.label)}${f.required ? ' <span style="color:var(--danger)">*</span>' : ''}</label>${ctl}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  }).join('');
}
export function readForm(root) {
  const out = {};
  qsa('input, select, textarea', root).forEach(el => {
    if (!el.name) return;
    if (el.type === 'checkbox') { if (el.value && el.value !== 'on') { (out[el.name] ||= []); if (el.checked) out[el.name].push(el.value); } else out[el.name] = el.checked; }
    else if (el.type === 'file') return; else out[el.name] = el.value;
  });
  return out;
}
// Open a modal form; onSubmit(values) may throw to show error; returns promise
export function formModal({ title, subtitle, fields, values, submit = 'Save', size = '', extra = '', onSubmit, onMount }) {
  const m = modal({
    title, subtitle, size,
    body: `<form class="form-grid" novalidate>${formFields(fields, values)}${extra}</form><div class="alert danger hidden" style="margin-top:14px" data-err></div>`,
    footer: `<button class="btn" data-close type="button">Cancel</button><button class="btn primary" data-submit>${icon('check')} ${esc(submit)}</button>`,
    onMount,
  });
  const form = qs('form', m.el); const err = qs('[data-err]', m.el); const btn = qs('[data-submit]', m.el);
  const go = async (e) => {
    e?.preventDefault(); err.classList.add('hidden');
    const missing = qsa('[required]', form).find(el => !el.value.trim());
    if (missing) { err.textContent = `${qs(`label[for="${missing.id}"]`, form)?.textContent.replace('*', '').trim() || 'A field'} is required.`; err.classList.remove('hidden'); missing.focus(); return; }
    btn.disabled = true;
    try { await onSubmit(readForm(form), m); m.close(); } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); } finally { btn.disabled = false; }
  };
  btn.addEventListener('click', go); form.addEventListener('submit', go);
  return m;
}
export function readFile(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
}
export function pickFile(accept = '') {
  return new Promise(resolve => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => resolve(i.files[0] || null); i.click(); });
}

// ---------- data table with sort ----------
// cols: [{ key, label, render(row), sort: (row)=>value | false, cls }]
export function dataTable(el, { cols, rows, onRow, empty = 'Nothing to show yet.', sortKey, sortDir = 'asc' }) {
  const state = { key: sortKey, dir: sortDir };
  const draw = () => {
    let data = [...rows];
    const col = cols.find(c => c.key === state.key);
    if (col) { const get = typeof col.sort === 'function' ? col.sort : (r) => r[col.key]; data.sort((a, b) => { const x = get(a), y = get(b); const r = x == null ? 1 : y == null ? -1 : (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })); return state.dir === 'asc' ? r : -r; }); }
    el.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr>${cols.map(c => `<th class="${c.sort === false ? '' : 'sortable'} ${state.key === c.key ? 'sorted' : ''} ${c.cls || ''}" data-k="${c.key}">${esc(c.label)}${c.sort === false ? '' : `<span class="arrow">${state.key === c.key ? (state.dir === 'asc' ? '↑' : '↓') : '↕'}</span>`}</th>`).join('')}</tr></thead>
      <tbody>${data.length ? data.map((r, i) => `<tr class="${onRow ? 'click' : ''}" data-i="${rows.indexOf(r)}">${cols.map(c => `<td class="${c.cls || ''}">${c.render ? c.render(r) : esc(r[c.key] ?? '—')}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}">${emptyState(empty)}</td></tr>`}</tbody></table></div>`;
    qsa('th.sortable', el).forEach(th => th.onclick = () => { if (state.key === th.dataset.k) state.dir = state.dir === 'asc' ? 'desc' : 'asc'; else { state.key = th.dataset.k; state.dir = 'asc'; } draw(); });
    if (onRow) qsa('tbody tr[data-i]', el).forEach(tr => tr.addEventListener('click', (e) => { if (e.target.closest('button, a, select, input')) return; onRow(rows[tr.dataset.i]); }));
  };
  draw();
  return { redraw: draw };
}

// ---------- exports (Excel / CSV / PDF) ----------
export async function exportExcel(filename, sheets) {
  // sheets: [{ name, header: [], rows: [[]] }] -> real .xlsx generated by the server
  try {
    const res = await fetch('/api/export/xlsx', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename, sheets }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Export failed');
    const blob = await res.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename.replace(/\.xlsx?$/i, '') + '.xlsx';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Excel file downloaded');
  } catch (e) { toast(e.message, 'error'); }
}
export function exportCSV(filename, header, rows) {
  const c = (v) => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  download(filename, '﻿' + [header, ...rows].map(r => r.map(c).join(',')).join('\r\n'), 'text/csv');
}
export function download(name, content, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export function printPDF(title) { const t = qs('.print-title'); if (t) t.innerHTML = `<h1>${esc(title)}</h1><div class="muted">Generated ${new Date().toLocaleString()}</div>`; window.print(); }
