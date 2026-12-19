# MarketHub – Marketing Department Management System

A working management system for **one Marketing Department Lead and three team members**. It covers projects, tasks, the content calendar and approvals, employee and HR records, attendance, salary and payroll, grades and promotions, performance reviews, team communication and analytics.

* **No dependencies.** It needs only Node.js 22.5 or later and uses Node's built-in SQLite. There is nothing to `npm install`.
* **Persistent database.** Data is stored in `data/marketing.db` (SQLite with WAL), not in browser storage.
* **Secure by default.** Passwords are hashed with scrypt. Sessions use HttpOnly SameSite cookies. Uploaded files are only served to signed-in users. Login attempts are rate-limited.

## Quick start

```bash
npm start            # → http://localhost:3000   (PORT=8080 npm start to change)
npm test             # API tests: permissions, workflows, search, validation
```

| Account | Role | Username | First password |
|---|---|---|---|
| HISHAM SATHAR | Marketing Department Team Lead (administrator) | `hisham` | `Welcome@123` |
| AHALYA | Content Writer · Grade F2 · `MR002` | `ahalya` | `Welcome@123` |
| ABHINAND | Graphic Designer · Grade E4 · `MR003` | `abhinand` | `Welcome@123` |
| MUBARIS CK | Video Editor · Grade E1 · `MR001` | `mubaris` | `Welcome@123` |

Each user must change their password at first sign-in. Employee IDs can be edited in the employee's profile.

### What was seeded and what was not
* **Real records:** the lead account, the three employee profiles (exact names, designations and grades), the grade scale (E1–E5, F1–F3, configurable) and the 15 marketing activity categories.
* **Left blank on purpose:** date of birth, phone, email, address, emergency contact, joining date, salaries, attendance and promotions. Enter them in the app.
* **Demo items** (`demo=1`): 3 projects, 12 tasks, 7 content items and 1 announcement. These are there so the dashboard isn't empty. Remove them in **Settings → Demonstration data**.

## Modules (sidebar)
1. **Dashboard**: KPIs (members, projects, tasks, pending, overdue, upcoming, today's attendance, monthly performance, overall progress), charts, team cards with workload and productivity, deadlines, activity and announcements. Members can check in and out here.
2. **Employee Management**: a prominent search for *"Enter Employee Name or Employee ID..."*.
   * Matches full name, partial name or ID, case-insensitively, with suggestions (photo, name, ID) as you type.
   * Arrow keys move through suggestions and **Enter** opens that one profile.
   * If nothing matches it shows *"No employee found. Please check the name or Employee ID."*
   * **Clear** returns to the directory.

   The Lead can register employees, with an optional login.
3. **Individual profile** (`#/employees/:id`) has 10 tabs: Personal details, Attendance (calendar), Salary & Payroll, Performance, Promotion history (timeline), Employee grade, Assigned tasks, Project history, Monthly reports, Notes & feedback. It also supports photo upload and print-to-PDF.
4. **Daily Work Log** (`#/worklog`): one card per day showing the shift (General, Morning, Evening, Night or Half Day), attendance and every work entry.
   * Each entry records what was done, client or internal hours, status, a **Submitted** tick, the output file, the folder it was saved in and the folder's **Google Drive link** (opens with *Open Drive folder*).
   * The page has tiles for total shifts, shift hours, client hours, internal hours, OT hours, work entries and submitted items. It also has a daily stacked chart (client, internal, OT and shift line), an hours-split donut and a shift-mix bar.
   * Members log their own work. The Lead can see everyone, log for anyone and set the shift and hours for a day (clock button).
   * Import with Excel & Sheets, type *Daily work log* (the work-tracker sheet's "· daily entries" tab).
5. **Task Management**: Kanban board (drag and drop) or a sortable list, with search and filters (member, status, priority, project, activity, deadline). Tasks have comments, deliverable uploads, reference links, notes, progress and a per-task activity history.
   * Statuses: Not Started → In Progress → Pending Review → Revision Required → Completed.
   * Members request review. Only the Lead approves or asks for a revision.
6. **Projects**: owner, members, dates, optional budget, automatic or manual progress, status, notes, related tasks, campaign content, files and discussion.
7. **Marketing Activities**: 15 built-in categories plus custom ones. Shows the default focus per designation (writer, designer, editor) without restricting cross-functional assignment.
8. **Content Calendar**: day, week and month views, colour-coded by stage. The workflow is Idea → Planning → Production → Review → **Approved (Lead only)** → Scheduled → Published. Items hold caption, script, references and files.
9. **Attendance**: Present, Absent, Half Day, WFH and Leave, with check-in and check-out times. Hours worked and late arrivals (from the configurable start time and grace period) are calculated automatically. Each day can also record the **shift type**, shift hours, **OT hours**, **client hours** and **internal hours**. If client and internal hours are left blank, they are summed from that day's work-log entries. Includes a monthly calendar, percentages, leave balance and Excel/PDF export.
10. **Performance**: tasks completed and pending, on-time rate, content published, project contributions, revisions, productivity and attendance. Shows monthly and quarterly comparisons. The Lead writes constructive reviews (strengths, development areas, goals) and employees acknowledge and respond.
11. **Salary & Payroll**: basic + allowances + incentives − deductions = net, payment status and date, revision history and a salary audit log.
12. **Promotion & Grades**: promotion timeline (previous and new designation and grade, date, salary revision, remarks, notes), grade change history and a configurable grade scale.
13. **Reports & Analytics**: interactive SVG charts covering individual and department productivity, weekly, monthly and quarterly trends, task distribution, workload, publishing by platform, campaign performance, categories and attendance. Exports to Excel (multi-sheet) and PDF (print).
14. **Team Communication**: discussion channels (general plus one per project, with @mentions), announcements, daily work updates (done, next, blockers), shared deadlines and a searchable activity log.
15. **Settings**: department settings, the permission matrix, user accounts (password reset), backups and demo-data removal.

**Channel analytics** (top of Reports & Analytics, with a compact version on the Dashboard) shows monthly figures per channel from the department's Analytics sheet:
- One tile per channel with the latest figure, the change from the previous month, a sparkline, the best month and growth since the first month.
- A trend chart that switches between actual figures and a **growth index** (first month = 100), so small and large channels compare fairly.
- Growth over the period and a month-by-month table with % change.

Everyone can see it. Only the Lead can import it or use **Update month** to type a month's figures.

Notifications (the bell) cover assignments, review requests, approvals, revisions, comments, mentions, announcements and feedback.

## Employee snapshot (dashboard)

The dashboard opens with the department overview. Below it, type an employee's **name or Employee ID** (or click their chip) to see one person's figures on a single screen:
- **Attendance:** total shifts, shift hours, OT hours, client hours, internal hours, the shift-type mix, attendance days, present, half day, WFH, leave, absent and hours worked.
- **Targets:** marketing KPI targets, weights and the weighted score.
- **Tasks:** total, completed, in progress, pending (not started), in review or revision, and overdue.
- **Work lists:** upcoming deadlines, what they're working on now, and recently completed work.
- **Projects:** the projects they're part of.
- **Daily work log:** the latest entries, with submitted status, folder and Drive link.

Attendance, targets and the work log are shown only to the Lead and to the employee themself. Use the month picker to look at earlier months.

## Excel & Google Sheets

Open **Insights → Excel & Sheets** (Lead only). You can bring in **tasks, the daily work log, content calendar, attendance, KPI targets, channel analytics, employees, projects and salary** (salary needs salary permission).

1. Pick what you are importing. **Download template** gives a ready-made .xlsx with the right columns, but your own sheet works too.
2. Upload a file (**.xlsx, .csv, or XML Spreadsheet**). Old binary **.xls** files must be re-saved as .xlsx. You can also paste a **Google Sheets / OneDrive link**.
   - For a Google Sheet: Share → *Anyone with the link* → Viewer.
3. Check the column matching. Columns are matched automatically, for example "Task Name" goes to Title and "Deadline" goes to Due date. You can change any match.
4. Click **Import**. Rows that can't be read are listed by their row number, and nothing else is affected.

How the data is read:
- **Dates** are read day-first (01/12/2026 = 1 Dec). Formats like 5-Dec-2026 and Excel date cells also work.
- **Month-first dates from Google Sheets.** A Google Sheet set to US format stores a day-first date typed as 02/09/2026 as 9 February, while 13/09/2026 stays text. When a tab contains such day-first text dates, each date whose day and month could be swapped is read whichever way fits the dates above and below it. The preview says how many were read this way. To stop it at the source, set *File → Settings → Locale* to India or United Kingdom.
- **Attendance codes** P, A, WFH, HD, L and CL are understood.
- **Re-importing** the same sheet updates existing rows instead of duplicating them.

**Your own tracker layouts are recognised automatically** (Google Sheets tabs or their CSV downloads):
- **Daily work log** (*No. / Assigned Date / Assigned Work / Status / Completion Date / Data-Link*): lines with a blank date take the date above. Month label rows are skipped. Work logged "IN PROGRESS" and later "Completed" becomes one task with its start and finish dates. The owner comes from the tab name (e.g. *Mubaris*). Dates that jump to another month are listed for checking.
- **Attendance panel** (one row per person, *Shift Details / Shift Hour / OT / WFH* per day): "General" = Present and "Halfday" = Half Day. Hours and OT go into the notes. Empty days are left blank.
- **Monthly effort sheet** (tabs like *NOV26*: a date row with *PROJECT/OTHER ACTIVITIES / EFFORT DETAILS / TOTAL EFFORT* per day, one row per person): each day with written work becomes a **Daily Work Log** entry with its hours. Leave and empty days are skipped. The work text is found whichever of the day's columns it was typed in.
- **Channel analytics** (month names down the first column, one column per channel such as *Website / LinkedIn / Instagram / Facebook*): becomes **Reports & Analytics → Channel analytics**. Months without a year are read as the latest year that fits, and the preview says which.
- **Monthly targets** (a name, then *KPI / Monthly Target / Weight* … *Total*): these become **KPI scorecards** on the Performance page and in each profile. The Lead enters each month's % achieved and the weighted score is calculated. Members see only their own scorecard.

**Connected sheets.** A saved link can be synced again with one click, or automatically every hour.

**Exports.** Every *Excel* button downloads a real formatted .xlsx file.

## Opening it from other computers and phones

The dashboard runs on the computer where it was started. Keep that computer on, with the black window open.
- **Same Wi-Fi / office network:** when it starts, the window shows a **Team link** such as `http://192.168.1.25:3000`. Anyone on the same network can open that link and sign in. The first time, Windows may ask whether to allow Node.js on networks: choose **Private networks → Allow**.
- **From outside the office:** double-click **START-MarketHub-Internet.bat**. It starts the dashboard and Cloudflare's free tunnel, installing the tunnel once with winget if needed, then shows a link like `https://something.trycloudflare.com`.
  - The link works while this computer and both windows stay open.
  - The link changes every time the file is started.
  - For a permanent address, use a named Cloudflare Tunnel with your own domain, or host the app on a server with persistent storage for `data`.
- **Safety online:**
  - An account still on its first password can sign in only from the office network, and must set a new password there first.
  - Wrong-password lock-outs count per visitor.
  - Session cookies are marked Secure over HTTPS.

## Roles and privacy
| | Lead | Member |
|---|---|---|
| Projects, task board, calendar, discussion | Full access | View; work on own tasks |
| Create or assign tasks | Anyone | Self only |
| Approve tasks and content | ✓ | Submit for review |
| Personal HR data, attendance, reviews, career history | All employees | **Own only** |
| Salary | **Only if salary-authorized** | **Own only (read)** |

Other employees' profiles show members only public fields (photo, name, ID, designation, grade, task statistics). Salary amounts never reach the dashboard, activity log, notifications or other members. Every salary, grade, promotion, profile and access change is written to `audit_log`.

**Salary authorization is a separate permission that can only be changed on the server**, not from the web UI:
```bash
node manage.js users
node manage.js salary-access hisham off     # or: on  (the Lead is authorized initially)
node manage.js reset-password ahalya NewPass123
```

## Backup and recovery
* A backup (`data/backups/*.db`) is made automatically on start and every 24 h. The last 30 are kept.
* The Lead can create and download backups in **Settings**. You can also run `npm run backup`.
* To restore, stop the server, then run `node manage.js restore data/backups/<file>.db`. The current database is saved first.
* Back up the `data/` folder (database and uploads) to off-site storage regularly.

## Project layout
```
server.js          HTTP server, auth, permissions, REST API (~60 endpoints)
db.js              schema + first-run seed
manage.js          admin CLI (salary access, password reset, backup/restore)
public/
  index.html, css/app.css      design system (light/grey, blue accent, responsive, print)
  js/ui.js         reusable components: api, modal, forms, table, badges, KPI, exports
  js/charts.js     interactive SVG charts (bar, line, donut, rings, h-bars)
  js/app.js        shell, router, login, notifications
  js/views/*.js    one module per page + shared dialogs
test/api.test.js   end-to-end API tests
```
To add a page, create `public/js/views/<name>.js` that exports `default async ({ el, store, route }) => {}`, then register it in `VIEWS` and `NAV` in `app.js`. To add an endpoint, add a `route('METHOD', '/api/...', handler)` in `server.js`.

## Notes for production
Run it behind HTTPS (for example nginx or Caddy) and add `Secure` to the cookie in `server.js`. Use `DATA_DIR=/var/lib/markethub` to keep data outside the code folder. The app uses Google Fonts (Inter) when online and falls back to system fonts otherwise.
