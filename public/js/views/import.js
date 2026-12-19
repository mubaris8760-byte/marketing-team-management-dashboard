// Excel & Google Sheets: upload or link a spreadsheet, map its columns, import, and keep linked sheets in sync
import { api, esc, icon, qs, qsa, toast, fail, readFile, lockedState, emptyState, timeAgo, confirmDialog } from '../ui.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9%]/g, '');
function autoMap(fields, headers) {
  const used = new Set(); const map = {};
  for (const pass of ['exact', 'contains']) for (const f of fields) {
    if (map[f.key]) continue; const cands = [f.key, f.label, ...f.aliases].map(norm).filter(Boolean);
    const h = headers.find(h => !used.has(h) && (pass === 'exact' ? cands.includes(norm(h)) : cands.some(c => c.length > 3 && (norm(h).includes(c) || c.includes(norm(h)) && norm(h).length > 3))));
    if (h) { map[f.key] = h; used.add(h); }
  }
  return map;
}
const show = (v) => v === '' || v == null ? '<span class="muted">—</span>' : esc(typeof v === 'number' && v > 20000 && v < 80000 ? `${v} (Excel date)` : typeof v === 'number' && v > 0 && v < 1 ? `${v.toFixed(3)} (time/%)` : v);

export default async function ({ el, store, query, route }) {
  if (!store.isLead && !store.me.perm_salary) { el.innerHTML = `<div class="card">${lockedState('Spreadsheet import is managed by the Department Lead. Ask Hisham to import your sheet, or use the Excel buttons on each page to export data.')}</div>`; return; }
  const [types, sources] = await Promise.all([api('/import/types'), api('/import/sources')]);
  const st = { type: types.find(t => t.key === query.type)?.key || types[0].key, mode: 'file', sheets: null, sheet: 0, map: {}, source: '', url: '', file: '' };
  const def = () => types.find(t => t.key === st.type);

  el.innerHTML = `
  <div class="hero-search import-hero">
    <div class="row between wrap" style="position:relative;z-index:1"><div><h2>Connect your Excel & Google Sheets</h2><p>Bring existing trackers into the dashboard – tasks, content calendar, attendance, employee details, projects${types.some(t => t.key === 'salary') ? ' and salary' : ''}. Columns are matched automatically and re-importing updates rows instead of duplicating them.</p></div>
      <div class="row import-steps">${['Choose data', 'Upload or link', 'Check columns', 'Import'].map((s, i) => `<div class="istep" data-step="${i + 1}"><b>${i + 1}</b><span>${s}</span></div>`).join('')}</div></div>
  </div>
  <div class="grid g-main">
    <div class="stack" id="wizard"></div>
    <div class="stack">
      <div class="card"><div class="card-h"><div><h2>Linked sheets</h2><div class="muted">Google Sheets / OneDrive links kept in sync</div></div></div><div id="srcList"></div></div>
      <div class="card"><h3 style="margin-bottom:8px">Tips</h3><ul class="small muted" style="padding-left:18px;margin:0;display:grid;gap:6px">
        <li>Employees can be written as <b>name</b> (AHALYA, Mubaris…) or <b>Employee ID</b> (MR001).</li>
        <li>Dates like <b>01/12/2026</b>, <b>1-Dec-2026</b> or real Excel dates all work (day first).</li>
        <li>Status words like <b>done, WIP, todo, P, A, WFH, CL</b> are understood.</li>
        <li>A title row above the headers is fine – the header row is detected.</li>
        <li>For Google Sheets: <b>Share → Anyone with the link → Viewer</b>, then paste the link.</li>
        <li>Old <b>.xls</b> files: open in Excel and <b>Save As .xlsx</b> first.</li></ul></div>
    </div>
  </div>`;

  const wiz = qs('#wizard', el);
  function steps(n) { qsa('.istep', el).forEach(s => s.classList.toggle('on', Number(s.dataset.step) <= n)); }

  function drawStart() {
    steps(st.sheets ? 3 : 1);
    wiz.innerHTML = `
    <div class="card"><div class="card-h"><div><h2>1 · What are you importing?</h2><div class="muted">Pick the kind of data in your sheet</div></div></div>
      <div class="grid g-3 type-grid">${types.map(t => `<button class="type-card ${t.key === st.type ? 'on' : ''}" data-type="${t.key}">${icon(t.icon)}<b>${esc(t.label)}</b><span class="tiny muted">${t.fields.filter(f => f.required).map(f => f.label).join(', ')} required</span></button>`).join('')}</div>
      <div class="row" style="margin-top:14px"><a class="btn sm" href="/api/import/template/${st.type}">${icon('download')} Download ${esc(def().label)} Excel template</a><span class="small muted">Fill it in, or use your own sheet – columns don’t need to match exactly.</span></div></div>
    <div class="card"><div class="card-h"><div><h2>2 · Your spreadsheet</h2><div class="muted">Upload a file or connect a live link</div></div>
      <div class="seg"><button data-mode="file" class="${st.mode === 'file' ? 'on' : ''}">${icon('upload')} Upload file</button><button data-mode="link" class="${st.mode === 'link' ? 'on' : ''}">${icon('link')} Google Sheets link</button></div></div>
      ${st.mode === 'file' ? `<label class="dropzone" id="drop"><input type="file" id="fileIn" accept=".xlsx,.xlsm,.csv,.tsv,.txt,.xml,.xls" hidden>
          <div class="dz-icon">${icon('sheet')}</div><b>Drop your Excel file here</b><span class="muted small">or click to browse · .xlsx, .csv, XML spreadsheet · up to 15 MB</span>${st.file ? `<span class="badge b-green dot" style="margin-top:6px">${esc(st.file)}</span>` : ''}</label>`
        : `<div class="row"><input class="input" id="urlIn" placeholder="https://docs.google.com/spreadsheets/d/…" value="${esc(st.url)}"><button class="btn primary" id="fetchBtn">${icon('cloud')} Fetch sheet</button></div>
          <div class="small muted" style="margin-top:8px">Works with Google Sheets, OneDrive/SharePoint Excel links and direct .xlsx/.csv links. The sheet must be shared as “Anyone with the link can view”.</div>
          <div class="alert warn" style="margin-top:10px">${icon('shield')}<div class="small">Avoid linking sheets with salary or personal data publicly – upload those as files instead.</div></div>`}
      <div id="loading" class="hidden" style="margin-top:12px"><div class="skeleton" style="height:48px"></div></div></div>
    <div id="mapArea"></div>`;
    qsa('[data-type]', wiz).forEach(b => b.onclick = () => { st.type = b.dataset.type; st.map = st.sheets ? autoMap(def().fields, st.sheets[st.sheet].headers) : {}; drawStart(); });
    qsa('[data-mode]', wiz).forEach(b => b.onclick = () => { st.mode = b.dataset.mode; drawStart(); });
    const drop = qs('#drop', wiz);
    if (drop) {
      const take = async (f) => { if (!f) return; if (f.size > 15 * 1024 * 1024) return fail(new Error('File is larger than 15 MB.')); st.file = f.name; st.source = f.name; st.url = ''; await load({ filename: f.name, data: await readFile(f) }); };
      qs('#fileIn', wiz).onchange = (e) => take(e.target.files[0]);
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); };
    }
    const fb = qs('#fetchBtn', wiz);
    if (fb) { const go = () => { st.url = qs('#urlIn', wiz).value.trim(); st.source = 'linked sheet'; st.file = ''; load({ url: st.url }); }; fb.onclick = go; qs('#urlIn', wiz).onkeydown = (e) => { if (e.key === 'Enter') go(); }; }
    if (st.sheets) drawMap();
  }

  async function load(body) {
    qs('#loading', wiz)?.classList.remove('hidden');
    try { st.sheets = await api('/import/preview', { method: 'POST', body }); pickSheet(0); steps(3); drawStart(); qs('#mapArea', wiz).scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    catch (e) { fail(e); } finally { qs('#loading', wiz)?.classList.add('hidden'); }
  }

  // a recognised layout (work log, attendance panel, KPI sheet) selects the right data type by itself
  function pickSheet(i) {
    st.sheet = i; const dt = st.sheets[i].detected?.type;
    if (dt && types.some(t => t.key === dt)) st.type = dt;
    st.map = autoMap(def().fields, st.sheets[i].headers);
  }
  function mappedRows() {
    const s = st.sheets[st.sheet];
    return s.rows.map((r, i) => { const o = { _row: s.rowNums?.[i] ?? s.headerRow + 1 + i }; for (const [k, h] of Object.entries(st.map)) if (h) o[k] = r[s.headers.indexOf(h)]; return o; });
  }

  function drawMap() {
    const s = st.sheets[st.sheet]; const d = def(); const first = s.rows[0] || [];
    const missing = d.fields.filter(f => f.required && !st.map[f.key] && !(st.type === 'employees' && f.key === 'full_name' && st.map.emp_code));
    const prev = mappedRows().slice(0, 5); const cols = d.fields.filter(f => st.map[f.key]);
    qs('#mapArea', wiz).innerHTML = `<div class="card"><div class="card-h"><div><h2>3 · Check the columns</h2><div class="muted">${s.total} data rows found · header on row ${s.headerRow}</div></div>
      ${st.sheets.length > 1 ? `<select class="input sm" id="sheetSel" style="width:auto">${st.sheets.map((x, i) => `<option value="${i}" ${i === st.sheet ? 'selected' : ''}>${esc(x.name)} (${x.total})</option>`).join('')}</select>` : `<span class="badge">${icon('sheet')} ${esc(s.name)}</span>`}</div>
      ${s.detected ? `<div class="detect-banner">${icon('sparkle')}<div><b>${esc(s.detected.title)}</b><div class="small">${esc(s.detected.summary)}</div>
        ${s.detected.warnings?.length ? `<details style="margin-top:8px"><summary class="small strong" style="color:var(--warning);cursor:pointer">${s.detected.warnings.length} thing${s.detected.warnings.length > 1 ? 's' : ''} to check in your sheet</summary><ul class="small" style="margin:6px 0 0;padding-left:18px">${s.detected.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul><div class="tiny muted" style="margin-top:4px">Apart from the date order noted above, rows are imported as written – fix the sheet and import again to correct them.</div></details>` : ''}</div></div>` : ''}
      ${!s.detected && s.notice ? `<div class="detect-banner">${icon('calendar')}<div><b>Dates checked</b><div class="small">${esc(s.notice)}</div></div></div>` : ''}
      <div class="table-wrap"><table class="table"><thead><tr><th>Dashboard field</th><th>Column in your sheet</th><th>First row value</th></tr></thead><tbody>
      ${d.fields.map(f => `<tr><td><b>${esc(f.label)}</b>${f.required ? ' <span style="color:var(--danger)">*</span>' : ''}</td>
        <td><select class="input sm map-sel ${st.map[f.key] ? 'mapped' : ''}" data-f="${f.key}"><option value="">— Don’t import —</option>${s.headers.map(h => `<option ${st.map[f.key] === h ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td>
        <td class="small">${st.map[f.key] ? show(first[s.headers.indexOf(st.map[f.key])]) : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>
      ${missing.length ? `<div class="alert warn" style="margin-top:12px">${icon('alert')}<div>Choose a column for: <b>${missing.map(f => esc(f.label)).join(', ')}</b></div></div>` : ''}
      <h3 style="margin:18px 0 8px">Preview</h3>
      <div class="table-wrap"><table class="table"><thead><tr><th>Row</th>${cols.map(f => `<th>${esc(f.label)}</th>`).join('')}</tr></thead><tbody>${prev.map(r => `<tr><td class="muted">${r._row}</td>${cols.map(f => `<td class="small">${show(r[f.key])}</td>`).join('')}</tr>`).join('') || `<tr><td>${emptyState('No rows')}</td></tr>`}</tbody></table></div></div>
    <div class="card"><div class="card-h"><div><h2>4 · Import</h2><div class="muted">Existing records are matched and updated – nothing is duplicated</div></div></div>
      ${st.url ? `<div class="row wrap" style="gap:18px;margin-bottom:14px"><label class="check"><input type="checkbox" id="saveConn" checked> Save this link as a connected sheet</label><label class="check"><input type="checkbox" id="autoSync"> Auto-sync every hour</label><input class="input sm" id="connName" style="max-width:260px" placeholder="Connection name" value="${esc(d.label + ' sheet')}"></div>` : ''}
      <button class="btn primary" id="runBtn" ${missing.length ? 'disabled' : ''} style="height:46px;padding:0 22px">${icon('upload')} Import ${s.total} rows as ${esc(d.label.toLowerCase())}</button>
      <div id="result" style="margin-top:14px"></div></div>`;
    qs('#sheetSel', wiz) && (qs('#sheetSel', wiz).onchange = (e) => { pickSheet(Number(e.target.value)); drawStart(); });
    qsa('.map-sel', wiz).forEach(sel => sel.onchange = () => { st.map[sel.dataset.f] = sel.value; drawMap(); });
    qs('#runBtn', wiz).onclick = async () => {
      const btn = qs('#runBtn', wiz); btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Importing…`; steps(4);
      try {
        const res = (await api('/import/run', { method: 'POST', body: { type: st.type, rows: mappedRows(), source: st.source || 'a spreadsheet' } }));
        if (st.url && qs('#saveConn', wiz)?.checked) await api('/import/sources', { method: 'POST', body: { name: qs('#connName', wiz).value, type: st.type, url: st.url, sheet: s.name, mapping: st.map, auto_sync: qs('#autoSync', wiz).checked, result: res } });
        renderResult(qs('#result', wiz), res); if (res.created + res.updated) { toast(`Imported: ${res.created} new, ${res.updated} updated`); }
        await store.refresh(); drawSources();
      } catch (e) { fail(e); } finally { btn.disabled = false; btn.innerHTML = `${icon('refresh')} Import again`; }
    };
  }

  function renderResult(box, r) {
    if (r.error) { box.innerHTML = `<div class="alert danger">${icon('alert')}<div>${esc(r.error)}</div></div>`; return; }
    box.innerHTML = `<div class="grid g-4" style="gap:10px"><div class="stat-mini green"><b>${r.created}</b><span>New</span></div><div class="stat-mini blue"><b>${r.updated}</b><span>Updated</span></div><div class="stat-mini"><b>${r.skipped}</b><span>Unchanged</span></div><div class="stat-mini red"><b>${r.errors.length}</b><span>Need fixing</span></div></div>
      ${r.errors.length ? `<div style="margin-top:12px;max-height:240px;overflow:auto">${r.errors.map(e => `<div class="row small" style="padding:6px 0;border-bottom:1px dashed var(--border)"><span class="badge b-red">Row ${e.row}</span>${esc(e.message)}</div>`).join('')}</div><div class="small muted" style="margin-top:6px">Fix these rows in your sheet and import again – rows already imported won’t be duplicated.</div>` : `<div class="alert info" style="margin-top:12px">${icon('check')}<div>All rows imported successfully. <a href="#/${({ tasks: 'tasks', content: 'calendar', attendance: 'attendance', employees: 'employees', projects: 'projects', salary: 'payroll', kpi: 'performance', worklog: 'worklog', analytics: 'reports' })[st.type]}">View them →</a></div></div>`}`;
  }

  async function drawSources() {
    const list = await api('/import/sources'); const box = qs('#srcList', el);
    box.innerHTML = list.length ? list.map(s => { const r = s.last_result; return `<div class="src-item"><div class="row between"><div class="row"><span class="ci-sm">${icon('cloud')}</span><div><b class="small">${esc(s.name)}</b><div class="tiny muted">${esc(types.find(t => t.key === s.type)?.label || s.type)} · ${s.last_sync ? 'synced ' + timeAgo(s.last_sync) : 'never synced'}</div></div></div>
      <div class="row" style="gap:4px"><button class="btn xs primary" data-sync="${s.id}" title="Sync now">${icon('sync')}</button><button class="btn xs ghost" data-del="${s.id}" title="Remove">${icon('trash')}</button></div></div>
      <div class="row between tiny" style="margin-top:6px"><label class="check tiny"><input type="checkbox" data-auto="${s.id}" ${s.auto_sync ? 'checked' : ''}> Auto-sync hourly</label>${r ? (r.error ? `<span style="color:var(--danger)">${esc(r.error.slice(0, 60))}</span>` : `<span class="muted">${r.created} new · ${r.updated} upd · ${r.errors.length} issues</span>`) : ''}</div></div>`; }).join('')
      : `<div class="empty" style="padding:20px">${icon('cloud')}<div class="small">No linked sheets yet. Paste a Google Sheets link in step 2 to keep it in sync.</div></div>`;
    qsa('[data-sync]', box).forEach(b => b.onclick = async () => { b.classList.add('spin'); try { const r = await api(`/import/sources/${b.dataset.sync}/sync`, { method: 'POST', body: {} }); toast(`Synced: ${r.created} new, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} issues` : ''}`); await store.refresh(); } catch (e) { fail(e); } drawSources(); });
    qsa('[data-del]', box).forEach(b => b.onclick = async () => { if (!await confirmDialog('Disconnect this sheet? Data already imported stays in the dashboard.', { ok: 'Disconnect' })) return; await api(`/import/sources/${b.dataset.del}`, { method: 'DELETE' }).catch(fail); drawSources(); });
    qsa('[data-auto]', box).forEach(c => c.onchange = async () => { await api(`/import/sources/${c.dataset.auto}`, { method: 'PUT', body: { auto_sync: c.checked } }).catch(fail); toast(c.checked ? 'Auto-sync on' : 'Auto-sync off'); });
  }

  drawStart(); drawSources();
}
