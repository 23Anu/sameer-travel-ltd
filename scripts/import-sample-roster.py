import hashlib
import os
import re
import sqlite3
import sys
import uuid
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get('STFMS_DATA_DIR', ROOT / 'data'))
DB_PATH = DATA / 'stfms.sqlite'
SAMPLE_PASSWORD = 'LocalDemo-2026!'

def id_():
    return str(uuid.uuid4())

def clean_mobile(value):
    return re.sub(r'\D', '', str(value or ''))

def main():
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python scripts/import-sample-roster.py <workbook.xlsx>')
    workbook_path = Path(sys.argv[1])
    if not workbook_path.is_file():
        raise SystemExit(f'Workbook not found: {workbook_path}')
    DATA.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH)
    db.execute('PRAGMA foreign_keys=ON')
    db.executescript((ROOT / 'schema.sql').read_text(encoding='utf-8'))
    if db.execute('SELECT COUNT(*) FROM users').fetchone()[0] or db.execute('SELECT COUNT(*) FROM schools').fetchone()[0]:
        raise SystemExit('Database already has staff/schools. Refusing to overwrite or duplicate data.')

    wb = load_workbook(workbook_path, data_only=True, read_only=True)
    if not {'Staff_Roster', 'Schools_Buses'}.issubset(wb.sheetnames):
        raise SystemExit('Expected Staff_Roster and Schools_Buses sheets.')
    school_rows = list(wb['Schools_Buses'].iter_rows(values_only=True))
    staff_rows = list(wb['Staff_Roster'].iter_rows(values_only=True))
    sh = {str(v).strip(): i for i, v in enumerate(school_rows[0])}
    st = {str(v).strip(): i for i, v in enumerate(staff_rows[0])}
    required_s = ['School ID','School Name','Branch','Route ID','Bus Number','Latitude','Longitude','Geofence Radius (m)']
    required_t = ['Staff ID','Name','Mobile','Role','Branch','Route ID','Bus Number','School ID','Monthly Salary (INR)']
    if any(x not in sh for x in required_s) or any(x not in st for x in required_t):
        raise SystemExit('Workbook headers do not match the staff roster template.')

    branches = {}
    schools = {}
    buses = {}
    routes = {}
    support_routes = {}
    for row in school_rows[1:]:
        if not row or not row[sh['School ID']]:
            continue
        school_code = str(row[sh['School ID']]).strip().upper()
        branch_name = str(row[sh['Branch']]).strip()
        if branch_name not in branches:
            branch_id = id_()
            code = re.sub(r'[^A-Z0-9]+', '-', branch_name.upper()).strip('-')[:30]
            db.execute('INSERT INTO branches(id,name,code) VALUES(?,?,?)', (branch_id, branch_name, code))
            branches[branch_name] = branch_id
        school_id, bus_id, route_id = id_(), id_(), id_()
        school_name = str(row[sh['School Name']]).strip()
        bus_registration = str(row[sh['Bus Number']]).strip().upper()
        db.execute('INSERT INTO schools(id,branch_id,name,lat,lng,geofence_radius_m) VALUES(?,?,?,?,?,?)',
                   (school_id, branches[branch_name], school_name, float(row[sh['Latitude']]), float(row[sh['Longitude']]), int(row[sh['Geofence Radius (m)']])))
        db.execute('INSERT INTO buses(id,branch_id,registration) VALUES(?,?,?)', (bus_id, branches[branch_name], bus_registration))
        db.execute('INSERT INTO routes(id,school_id,bus_id,name,shift_start) VALUES(?,?,?,?,?)',
                   (route_id, school_id, bus_id, str(row[sh['Route ID']]).strip(), '06:30'))
        support_id = id_()
        db.execute('INSERT INTO routes(id,school_id,name) VALUES(?,?,?)',
                   (support_id, school_id, f"School Support · {school_code}"))
        schools[school_code] = school_id
        buses[bus_registration] = bus_id
        routes[str(row[sh['Route ID']]).strip()] = (route_id, bus_id, school_code, branch_name)
        support_routes[school_code] = (support_id, None, school_code, branch_name)

    imported, skipped_teachers = [], 0
    role_map = {'driver':'driver', 'bus attendant':'attendant', 'transport supervisor':'supervisor', 'admin staff':'office_staff', 'conductor':'conductor', 'attendant':'attendant', 'supervisor':'supervisor', 'office staff':'office_staff'}
    for row in staff_rows[1:]:
        if not row or not row[st['Staff ID']]:
            continue
        source_role = str(row[st['Role']] or '').strip().lower()
        if source_role == 'teacher':
            skipped_teachers += 1
            continue
        role = role_map.get(source_role)
        if not role:
            raise SystemExit(f"Unsupported role {source_role!r} for {row[st['Staff ID']]}; nothing committed.")
        route_name = str(row[st['Route ID']]).strip()
        school_code_from_row = str(row[st['School ID']]).strip().upper()
        if route_name.upper() in ('N/A', 'NA', 'NONE', ''):
            route_name = None
            route = support_routes.get(school_code_from_row)
        else:
            route = routes.get(route_name)
        if not route:
            raise SystemExit(f"Unknown route {route_name!r} for {row[st['Staff ID']]}; nothing committed.")
        route_id, bus_id, school_code, branch_name = route
        if school_code != str(row[st['School ID']]).strip().upper():
            raise SystemExit(f"School and route mismatch for {row[st['Staff ID']]}; nothing committed.")
        staff_id = str(row[st['Staff ID']]).strip()
        salary = int(float(row[st['Monthly Salary (INR)']] or 0))
        mobile = clean_mobile(row[st['Mobile']])
        salt = os.urandom(16).hex()
        password_hash = hashlib.scrypt(SAMPLE_PASSWORD.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64).hex()
        db.execute('INSERT INTO users(id,full_name,mobile,password_hash,password_salt,role,employee_code,branch_id,route_id,bus_id,monthly_salary) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                   (id_(), str(row[st['Name']]).strip(), mobile, password_hash, salt, role, staff_id,
                    branches[branch_name], route_id, bus_id, salary))
        imported.append((school_code, staff_id, role))
    db.commit()
    print(f'Imported {len(imported)} non-teacher staff across {len(schools)} schools and {len(branches)} branches.')
    print(f'Skipped {skipped_teachers} teacher records.')
    print('School-wise non-teacher staff:')
    for school_code, school_id in schools.items():
        count = sum(1 for x in imported if x[0] == school_code)
        print(f'  {school_code}: {count}')
    print(f'LOCAL DEMO PASSWORD for imported accounts: {SAMPLE_PASSWORD}')
    print('Local demo only. Do not expose this server publicly or reuse this password for real accounts.')
    db.close()

if __name__ == '__main__':
    main()
