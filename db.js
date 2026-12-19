// Database layer: schema, migrations and first-run seed.
// Uses Node's built-in SQLite (node:sqlite) – persistent file at data/marketing.db
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'marketing.db');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'backups'), { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  emp_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  photo TEXT, dob TEXT, phone TEXT, email TEXT, address TEXT, emergency_contact TEXT,
  joining_date TEXT, department TEXT DEFAULT 'Marketing',
  designation TEXT, grade TEXT, employment_status TEXT DEFAULT 'Active',
  employment_type TEXT, work_schedule TEXT, reporting_manager TEXT,
  leave_allotment INTEGER,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  designation TEXT,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('lead','member')),
  employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  perm_salary INTEGER DEFAULT 0,
  photo TEXT,
  must_change_password INTEGER DEFAULT 1,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS grades (
  code TEXT PRIMARY KEY, label TEXT, sort INTEGER DEFAULT 0, description TEXT
);
CREATE TABLE IF NOT EXISTS grade_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  old_grade TEXT, new_grade TEXT, change_date TEXT, remarks TEXT,
  changed_by INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  prev_designation TEXT, new_designation TEXT, prev_grade TEXT, new_grade TEXT,
  promotion_date TEXT, salary_revision TEXT, performance_remarks TEXT, notes TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Present','Absent','Half Day','Work From Home','Leave')),
  check_in TEXT, check_out TEXT, late INTEGER DEFAULT 0, notes TEXT,
  updated_by INTEGER REFERENCES users(id), updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (employee_id, date)
);
CREATE TABLE IF NOT EXISTS salary_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  basic REAL DEFAULT 0, allowances REAL DEFAULT 0, incentives REAL DEFAULT 0, deductions REAL DEFAULT 0,
  net REAL DEFAULT 0, payment_status TEXT DEFAULT 'Pending', payment_date TEXT, notes TEXT,
  updated_by INTEGER REFERENCES users(id), updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (employee_id, month)
);
CREATE TABLE IF NOT EXISTS salary_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  revision_date TEXT, old_basic REAL, new_basic REAL, reason TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, color TEXT, icon TEXT,
  custom INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, owner_id INTEGER REFERENCES users(id),
  members TEXT DEFAULT '[]', start_date TEXT, deadline TEXT, completion_date TEXT, budget REAL,
  progress INTEGER DEFAULT 0, auto_progress INTEGER DEFAULT 1,
  status TEXT DEFAULT 'Planning', notes TEXT, demo INTEGER DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, description TEXT,
  assignee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id),
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  priority TEXT DEFAULT 'Medium', start_date TEXT, due_date TEXT,
  status TEXT DEFAULT 'Not Started', progress INTEGER DEFAULT 0,
  links TEXT, notes TEXT, completion_date TEXT, approved_by INTEGER REFERENCES users(id),
  revision_count INTEGER DEFAULT 0, demo INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL,
  user_id INTEGER REFERENCES users(id), body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL,
  filename TEXT NOT NULL, stored TEXT NOT NULL, mime TEXT, size INTEGER,
  uploaded_by INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS content (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, platform TEXT, content_type TEXT,
  assignee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  campaign TEXT, publish_date TEXT, caption TEXT, script TEXT, reference_links TEXT,
  stage TEXT DEFAULT 'Idea', approved_by INTEGER REFERENCES users(id), demo INTEGER DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id),
  title TEXT NOT NULL, body TEXT, pinned INTEGER DEFAULT 0, demo INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL DEFAULT 'general',
  user_id INTEGER REFERENCES users(id), body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS daily_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id),
  date TEXT NOT NULL, done TEXT, next TEXT, blockers TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  period TEXT NOT NULL, period_type TEXT DEFAULT 'Monthly',
  quality INTEGER, collaboration INTEGER, timeliness INTEGER, creativity INTEGER,
  strengths TEXT, improvements TEXT, feedback TEXT, goals TEXT,
  employee_ack INTEGER DEFAULT 0, employee_response TEXT,
  reviewer_id INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL, link TEXT, kind TEXT DEFAULT 'info', read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL, entity_type TEXT, entity_id INTEGER, summary TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id),
  scope TEXT NOT NULL,            -- salary | grade | promotion | profile | access
  employee_id INTEGER, action TEXT NOT NULL, before_json TEXT, after_json TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings ( key TEXT PRIMARY KEY, value TEXT );
CREATE TABLE IF NOT EXISTS work_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  client TEXT,
  hour_type TEXT DEFAULT 'Internal' CHECK (hour_type IN ('Client','Internal')),
  hours REAL,
  status TEXT DEFAULT 'Completed' CHECK (status IN ('Not Started','In Progress','Completed','On Hold')),
  submitted INTEGER DEFAULT 0,
  output TEXT, folder TEXT, drive_link TEXT,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  notes TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_worklogs ON work_logs(employee_id, date);
-- Department channel analytics: one figure per month per channel (Website, LinkedIn, Instagram…), as kept in the team's Analytics sheet
CREATE TABLE IF NOT EXISTS channel_stats (id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL, channel TEXT NOT NULL, metric TEXT NOT NULL DEFAULT '', value REAL NOT NULL, updated_by INTEGER REFERENCES users(id), updated_at TEXT DEFAULT (datetime('now')), UNIQUE(month, channel, metric));
CREATE TABLE IF NOT EXISTS kpis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  name TEXT NOT NULL, target TEXT, weight REAL DEFAULT 0, sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (employee_id, name)
);
CREATE TABLE IF NOT EXISTS kpi_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kpi_id INTEGER NOT NULL REFERENCES kpis(id) ON DELETE CASCADE,
  month TEXT NOT NULL, score REAL, note TEXT,
  updated_by INTEGER REFERENCES users(id), updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (kpi_id, month)
);
CREATE TABLE IF NOT EXISTS import_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL, url TEXT NOT NULL,
  sheet TEXT, mapping TEXT NOT NULL, auto_sync INTEGER DEFAULT 0, last_sync TEXT, last_result TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_att_emp ON attendance(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_comments ON comments(entity_type, entity_id);
`);
// upgrades for data folders created by earlier versions
for (const [table, col, type] of [['attendance', 'hours', 'REAL'], ['attendance', 'ot_hours', 'REAL'], ['attendance', 'shift', 'TEXT'], ['attendance', 'client_hours', 'REAL'], ['attendance', 'internal_hours', 'REAL']]) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}
function verifyPassword(password, hash, salt) {
  const h = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === h.length && crypto.timingSafeEqual(h, expected);
}

const DEFAULT_PASSWORD = 'Welcome@123';

function isoDate(d) { return d.toISOString().slice(0, 10); }
function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); }

function seed() {
  const has = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (has) return false;

  const tx = (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
  tx(() => {
    // Configurable grade scale (editable in Settings)
    const g = db.prepare('INSERT INTO grades (code,label,sort,description) VALUES (?,?,?,?)');
    [['E1', 'Executive 1', 1], ['E2', 'Executive 2', 2], ['E3', 'Executive 3', 3], ['E4', 'Executive 4', 4], ['E5', 'Executive 5', 5],
     ['F1', 'Senior 1', 6], ['F2', 'Senior 2', 7], ['F3', 'Senior 3', 8]]
      .forEach(([c, l, s]) => g.run(c, l, s, ''));

    // Marketing activity categories (custom categories can be added in the app)
    const cat = db.prepare('INSERT INTO categories (name,color,icon,custom) VALUES (?,?,?,0)');
    [['Social Media Management', '#4F5BF5', 'share'], ['Instagram Reels', '#E1306C', 'reel'], ['Instagram Posts', '#C13584', 'image'],
     ['YouTube Videos', '#FF3B30', 'play'], ['LinkedIn Marketing', '#0A66C2', 'briefcase'], ['Graphic Designing', '#8B5CF6', 'pen'],
     ['Video Editing', '#F59E0B', 'film'], ['Motion Graphics', '#EC4899', 'spark'], ['Service Promotional Videos', '#10B981', 'megaphone'],
     ['Corporate Branding', '#0EA5E9', 'star'], ['Event Promotions', '#F97316', 'calendar'], ['Website Management', '#14B8A6', 'globe'],
     ['SEO Activities', '#22C55E', 'search'], ['Digital Marketing Campaigns', '#6366F1', 'target'], ['Creative Content Development', '#A855F7', 'edit']]
      .forEach(r => cat.run(...r));

    // Real employees – only the facts that were provided. Personal details stay blank until entered.
    const emp = db.prepare(`INSERT INTO employees (emp_code, full_name, department, designation, grade, employment_status, reporting_manager)
                            VALUES (?,?,?,?,?,?,?)`);
    const ahalya = emp.run('MR002', 'AHALYA', 'Marketing', 'Content Writer', 'F2', 'Active', 'HISHAM SATHAR').lastInsertRowid;
    const abhinand = emp.run('MR003', 'ABHINAND', 'Marketing', 'Graphic Designer', 'E4', 'Active', 'HISHAM SATHAR').lastInsertRowid;
    const mubaris = emp.run('MR001', 'MUBARIS CK', 'Marketing', 'Video Editor', 'E1', 'Active', 'HISHAM SATHAR').lastInsertRowid;

    const u = db.prepare(`INSERT INTO users (username, display_name, designation, pass_hash, salt, role, employee_id, perm_salary)
                          VALUES (?,?,?,?,?,?,?,?)`);
    const mk = (un, name, des, role, empId, sal) => { const { hash, salt } = hashPassword(DEFAULT_PASSWORD); return u.run(un, name, des, hash, salt, role, empId, sal).lastInsertRowid; };
    // The lead is a separate role, not an employee profile. Salary access is a separate permission (see manage.js).
    const lead = mk('hisham', 'HISHAM SATHAR', 'Marketing Department Team Lead', 'lead', null, 1);
    const uA = mk('ahalya', 'AHALYA', 'Content Writer', 'member', ahalya, 0);
    const uB = mk('abhinand', 'ABHINAND', 'Graphic Designer', 'member', abhinand, 0);
    const uM = mk('mubaris', 'MUBARIS CK', 'Video Editor', 'member', mubaris, 0);

    const s = db.prepare('INSERT INTO settings (key,value) VALUES (?,?)');
    s.run('department_name', 'Marketing Department');
    s.run('work_start', '09:30');
    s.run('late_grace_minutes', '10');

    // ---- Demonstration work items (flagged demo=1, removable from Settings) ----
    const catId = (n) => db.prepare('SELECT id FROM categories WHERE name=?').get(n).id;
    const p = db.prepare(`INSERT INTO projects (name, description, owner_id, members, start_date, deadline, status, notes, demo, created_by)
                          VALUES (?,?,?,?,?,?,?,?,1,?)`);
    const p1 = p.run('Q1 Brand Awareness Campaign', 'Multi-platform awareness push across Instagram, LinkedIn and YouTube.', lead,
      JSON.stringify([ahalya, abhinand, mubaris]), addDays(-20), addDays(25), 'In Progress', 'Demo project – replace with real work.', lead).lastInsertRowid;
    const p2 = p.run('Service Explainer Video Series', 'Three short explainer videos for core services.', lead,
      JSON.stringify([ahalya, mubaris]), addDays(-10), addDays(40), 'In Progress', '', lead).lastInsertRowid;
    const p3 = p.run('Website Content Refresh', 'Rewrite service pages and improve on-page SEO.', lead,
      JSON.stringify([ahalya, abhinand]), addDays(-35), addDays(-2), 'Completed', '', lead).lastInsertRowid;

    const t = db.prepare(`INSERT INTO tasks (title, description, assignee_id, created_by, project_id, category_id, priority, start_date, due_date, status, progress, completion_date, demo)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`);
    const T = (title, a, proj, c, pr, st, due, status, prog, done) => t.run(title, '', a, lead, proj, catId(c), pr, addDays(st), addDays(due), status, prog, done == null ? null : addDays(done));
    T('Instagram captions – launch week', ahalya, p1, 'Social Media Management', 'High', -6, 2, 'In Progress', 60, null);
    T('Explainer video script #1', ahalya, p2, 'Creative Content Development', 'High', -8, -1, 'Pending Review', 90, null);
    T('Service page copy – Consulting', ahalya, p3, 'Website Management', 'Medium', -30, -6, 'Completed', 100, -7);
    T('Blog: 5 trends in our industry', ahalya, null, 'SEO Activities', 'Low', -2, 9, 'Not Started', 0, null);
    T('Campaign key visual', abhinand, p1, 'Graphic Designing', 'High', -12, -3, 'Completed', 100, -4);
    T('LinkedIn carousel set (6 slides)', abhinand, p1, 'LinkedIn Marketing', 'Medium', -3, 4, 'In Progress', 40, null);
    T('Event poster & banner', abhinand, null, 'Event Promotions', 'Medium', -5, -2, 'Revision Required', 70, null);
    T('Website hero illustrations', abhinand, p3, 'Corporate Branding', 'Low', -28, -8, 'Completed', 100, -9);
    T('Instagram Reel – behind the scenes', mubaris, p1, 'Instagram Reels', 'High', -4, 1, 'In Progress', 50, null);
    T('Explainer video #1 edit & colour grade', mubaris, p2, 'Video Editing', 'High', -1, 12, 'Not Started', 0, null);
    T('YouTube channel intro (motion graphics)', mubaris, p1, 'Motion Graphics', 'Medium', -15, -5, 'Completed', 100, -3);
    T('Service promo video – 30s cut', mubaris, null, 'Service Promotional Videos', 'Medium', -9, -4, 'In Progress', 30, null);

    const c = db.prepare(`INSERT INTO content (title, platform, content_type, assignee_id, project_id, publish_date, caption, stage, demo, created_by)
                          VALUES (?,?,?,?,?,?,?,?,1,?)`);
    c.run('Launch teaser reel', 'Instagram', 'Reel', mubaris, p1, addDays(2), 'Something new is coming… 👀', 'Production', lead);
    c.run('Why choose us – carousel', 'LinkedIn', 'Carousel', abhinand, p1, addDays(5), '', 'Planning', lead);
    c.run('Explainer video #1', 'YouTube', 'Video', mubaris, p2, addDays(14), '', 'Idea', lead);
    c.run('Industry trends blog', 'Website', 'Blog', ahalya, null, addDays(9), '', 'Review', lead);
    c.run('Team culture post', 'Instagram', 'Post', abhinand, null, addDays(-3), 'Meet the people behind the work.', 'Published', lead);
    c.run('Client success story', 'LinkedIn', 'Post', ahalya, null, addDays(-8), '', 'Published', lead);
    c.run('Weekend offer story', 'Instagram', 'Story', abhinand, p1, addDays(0), '', 'Scheduled', lead);

    db.prepare('INSERT INTO announcements (user_id,title,body,pinned,demo) VALUES (?,?,?,1,1)')
      .run(lead, 'Welcome to the Marketing Department dashboard', 'Projects, tasks and content shown on first run are demonstration items. Remove them from Settings → Data once real work is entered. Please change your password on first login.');

    db.prepare('INSERT INTO activity_log (user_id, action, entity_type, summary) VALUES (?,?,?,?)').run(lead, 'system', 'system', 'Department workspace created');
  });
  return true;
}

seed();

module.exports = { db, DB_FILE, DATA_DIR, hashPassword, verifyPassword, DEFAULT_PASSWORD };
