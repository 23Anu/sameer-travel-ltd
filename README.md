# Sameer Travel Staff Portal

The current staff interface is served by a small Node.js API and a persistent SQLite database. The existing mobile UI markup and styling are preserved; its forms and screens now read and write through `/api`.

## Local requirements

- Node.js 22.13 or newer (Node 24 is available in this workspace).
- No npm packages or network install are required. SQLite comes from Node's built-in `node:sqlite` module.

## First-time setup

Run these commands from the project folder. Create the first admin and enter real company records before opening the app:

```powershell
node scripts/bootstrap.mjs setup-admin
node scripts/bootstrap.mjs add-branch
node scripts/bootstrap.mjs add-school
node scripts/bootstrap.mjs add-bus
node scripts/bootstrap.mjs add-route
node scripts/bootstrap.mjs set-geofence
node scripts/bootstrap.mjs add-staff
npm start
```

Open `http://127.0.0.1:4173` for the staff app and `http://127.0.0.1:4173/office.html` for the separate office/supervisor panel. Office sign-in uses an account mobile number and password; permissions come from its stored role. There are no default passwords or invented staff records. Repeat `add-staff` for each real account. Use `node scripts/bootstrap.mjs list` to review configured records; it never displays password hashes. Use `reset-password` to revoke old sessions and set a replacement password.

For the local sample workbook, import its rows with:

```powershell
python scripts/import-sample-roster.py C:\Users\Anuj\Downloads\staff_roster_sample.xlsx
```

The importer skips Teacher rows, imports the remaining staff, creates the 10 school, route and bus records, and assigns staff using the workbook's School ID. It imports 75 non-teacher rows with the supplied school counts (not exactly 10 staff each). `Admin Staff` is set as read-only `office_staff`; Supervisor retains review access. All imported sample accounts use `LocalDemo-2026!` for this loopback-only demo. Change passwords before any real use; do not expose this sample database publicly.

The app will not accept an attendance check-in until a school latitude, longitude, and radius are configured. Location and camera are requested only when staff taps Check In. Attendance captures GPS, checks the configured radius on the server, stores a selfie, and enters the supervisor review queue. A rejected or pending attendance record is not counted as paid attendance.

## What is connected

- Password-based staff sign-in, role derived from the account record, expiring HttpOnly session cookie, logout, and login throttling.
- Attendance calendar backed by the database; geofenced selfie check-in, GPS check-out, review status, and audit events.
- Leave balance, date overlap and balance checks, persisted requests, cancellation while pending, and supervisor approve/reject actions.
- Salary estimate derived from configured monthly salary, approved attendance, leave, advances, deductions, and bonuses. Admin API can create a payroll draft and lock it after pending attendance is cleared. CSV export is available.
- Profile, assigned school/route/bus, document metadata/download, and persisted notifications.
- Separate office panel for the Supervisor queue, staff look-up, attendance/leave decisions and, for admins, fleet documents/reminders, school geofences and payroll. Main Admin can draft, adjust, CSV-export, and lock payroll; Branch Admin can review/export; Supervisor has attendance, leave and staff access.
- Protected API routes for attendance review/manual entries, leave decisions, document uploads/downloads, bus fuel/maintenance/EMI reminders, geofence settings, payroll, audit history and notifications.

## API and data

The API is implemented in `server.mjs`; table definitions are in `schema.sql`. Primary endpoints are `/api/auth/login`, `/api/me`, `/api/home`, `/api/attendance`, `/api/leaves`, `/api/salary`, `/api/notifications`, and the protected `/api/manage/*` endpoints. Manager endpoints require a real Supervisor, Branch Admin, or Main Admin account session. Provision managers with `add-staff` and the appropriate role.

SQLite is stored in the ignored `data/stfms.sqlite` folder by default. Set `STFMS_DATA_DIR` to choose another data directory. Back up the database and uploaded attendance photos/documents together. The server binds to localhost by default; use a TLS reverse proxy and a private host before allowing access outside this machine.

## Client inputs still needed before live use

This workspace contains the prototype, not the client’s staff roster, salary rules, approved leave policy, school coordinates, or production hosting credentials. Enter/import verified client values before use. The current salary estimate uses a simple month-day pro-rata calculation; confirm the company’s payroll/working-day rules before treating figures as payroll. Keep selfie and identity-document retention/access policy restricted to authorized management.

In-app notifications are persisted; external SMS and push delivery are not configured. Route maps link to the assigned school coordinates; a third-party fleet map/live tracking service is not connected. Salary slips are downloadable PDF statements after Main Admin locks payroll; PDF payslips are not independently bank-verified.

## Hosting recommendation

For the current single-server SQLite build and staff in India, use one Ubuntu Linux instance in AWS Lightsail Mumbai, with HTTPS through Caddy or Nginx, a domain, and encrypted off-server backups. Start with the 2 GB / 60 GB plan shown at USD $12/month on the current Lightsail price list; tax, domain, backup snapshots and any extra storage/transfer are separate. This is a simple pilot deployment, not a high-availability architecture. Keep the Node service bound to `127.0.0.1` behind the TLS proxy, and set `STFMS_DATA_DIR` to a persistent disk path. Before the client relies on it for payroll, switch to managed PostgreSQL plus object storage for photos/documents and formalize backups/retention.

The uploaded `staff_roster_sample.xlsx` is a template/sample workbook. Its `Staff_Roster`, `Schools_Buses`, and `Summary` sheets show the fields needed for staff, school coordinates/geofence, route, bus and salary setup. No rows from it were inserted into the database. Replace it with Sameer Travel’s verified roster and confirm that its sample values are not real staff data before provisioning accounts.

