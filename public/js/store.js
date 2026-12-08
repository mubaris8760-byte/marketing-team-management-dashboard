// Shared lookup data (users, employees, categories, grades, projects) loaded once and refreshed after edits
import { api } from './ui.js';

export const store = {
  me: null, users: [], employees: [], categories: [], grades: [], projects: [], settings: {}, enums: {}, unread: 0,
  async refresh() { Object.assign(this, await api('/bootstrap')); return this; },
  get isLead() { return this.me?.role === 'lead'; },
  emp(id) { return this.employees.find(e => e.id === Number(id)); },
  user(id) { return this.users.find(u => u.id === Number(id)); },
  cat(id) { return this.categories.find(c => c.id === Number(id)); },
  empOptions() { return this.employees.filter(e => !['Inactive', 'Resigned'].includes(e.employment_status)).map(e => [e.id, `${e.full_name} – ${e.designation || ''}`]); },
  projectOptions() { return this.projects.map(p => [p.id, p.name]); },
  catOptions() { return this.categories.map(c => [c.id, c.name]); },
  gradeOptions() { return this.grades.map(g => [g.code, `${g.code}${g.label ? ' – ' + g.label : ''}`]); },
};
