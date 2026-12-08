#!/usr/bin/env node
// Server-side administration. Salary authorization is intentionally NOT grantable from the web UI.
//   node manage.js users
//   node manage.js salary-access <username> on|off
//   node manage.js reset-password <username> <newPassword>
//   node manage.js backup
//   node manage.js restore <path-to-backup.db>     (stop the server first)
const fs = require('fs');
const path = require('path');
const [cmd, a, b] = process.argv.slice(2);
const usage = () => { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 8).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(1); };

if (cmd === 'restore') {
  if (!a || !fs.existsSync(a)) { console.error('Backup file not found:', a); process.exit(1); }
  const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
  const target = path.join(DATA_DIR, 'marketing.db');
  if (fs.existsSync(target)) { const safe = path.join(DATA_DIR, 'backups', `pre-restore-${Date.now()}.db`); fs.mkdirSync(path.dirname(safe), { recursive: true }); fs.copyFileSync(target, safe); console.log('Current database saved to', safe); }
  ['-wal', '-shm'].forEach(s => { try { fs.unlinkSync(target + s); } catch { } });
  fs.copyFileSync(a, target); console.log('Restored', a, '→', target); process.exit(0);
}

const { db, hashPassword } = require('./db');
const user = (u) => db.prepare('SELECT * FROM users WHERE lower(username)=lower(?)').get(u || '') || (console.error('No such user:', u), process.exit(1));
const audit = (u, action, after) => db.prepare("INSERT INTO audit_log (user_id, scope, employee_id, action, after_json) VALUES (NULL,'access',?,?,?)").run(u.employee_id, action, JSON.stringify(after));

switch (cmd) {
  case 'users':
    console.table(db.prepare('SELECT id, username, display_name, role, employee_id, perm_salary AS salary_access, active FROM users').all()); break;
  case 'salary-access': {
    const u = user(a); if (!['on', 'off'].includes(b)) usage();
    db.prepare('UPDATE users SET perm_salary=? WHERE id=?').run(b === 'on' ? 1 : 0, u.id);
    audit(u, 'salary-access-' + b, { username: u.username }); console.log(`Salary access for ${u.username}: ${b.toUpperCase()}`); break;
  }
  case 'reset-password': {
    const u = user(a); if (!b || b.length < 8) { console.error('Password must be at least 8 characters'); process.exit(1); }
    const { hash, salt } = hashPassword(b); db.prepare('UPDATE users SET pass_hash=?, salt=?, must_change_password=1 WHERE id=?').run(hash, salt, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); audit(u, 'password-reset-cli', { username: u.username }); console.log('Password reset for', u.username); break;
  }
  case 'backup': { const { makeBackup } = require('./server'); console.log('Backup created:', makeBackup('cli')); process.exit(0); }
  default: usage();
}
