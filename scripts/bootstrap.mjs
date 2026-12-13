import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
try{const env=await readFile(path.join(root,'.env'),'utf8');for(const line of env.split(/\r?\n/)){const m=line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);if(m&&!Object.hasOwn(process.env,m[1]))process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,'$2');}}catch{}
const dataDir=process.env.STFMS_DATA_DIR||path.join(root,'data');
await mkdir(dataDir,{recursive:true});
const db=new DatabaseSync(path.join(dataDir,'stfms.sqlite'));
db.exec(await readFile(path.join(root,'schema.sql'),'utf8'));
const run=(sql,...args)=>db.prepare(sql).run(...args), one=(sql,...args)=>db.prepare(sql).get(...args), all=(sql,...args)=>db.prepare(sql).all(...args);
const rl=createInterface({input:stdin,output:stdout});
const ask=async label=>(await rl.question(label)).trim();
async function secret(label){
 if(!stdin.isTTY)return ask(label);
 stdout.write(label);stdin.setRawMode(true);stdin.resume();let value='';
 return new Promise(resolve=>{const done=()=>{stdin.setRawMode(false);stdin.pause();stdin.removeListener('data',onData);stdout.write('\n');resolve(value);};const onData=key=>{if(key[0]===3){stdout.write('\n');process.exit(130);}if(key[0]===13||key[0]===10)return done();if(key[0]===127||key[0]===8){value=value.slice(0,-1);return;}value+=key.toString();};stdin.on('data',onData);});
}
function passwordRecord(password){if(password.length<10)throw Error('Use a password with at least 10 characters.');const salt=randomBytes(16).toString('hex');return {salt,hash:scryptSync(password,salt,64).toString('hex')};}
const id=()=>randomUUID();
const cmd=process.argv[2]||'help';
try{
 if(cmd==='setup-admin'){
  if(one("SELECT id FROM users WHERE role='main_admin'"))throw Error('A Main Admin already exists.');
  const fullName=await ask('Main Admin name: '),email=(await ask('Admin email: ')).toLowerCase(),mobile=(await ask('Mobile (10 digits): ')).replace(/\D/g,''),pw=await secret('New password (10+ chars): '),confirm=await secret('Confirm password: ');
  if(!fullName||!email.includes('@')||!/^[6-9]\d{9}$/.test(mobile))throw Error('Name, valid email and mobile number are required.');if(pw!==confirm)throw Error('Passwords do not match.');const p=passwordRecord(pw);
  run('INSERT INTO users(id,full_name,mobile,email,password_hash,password_salt,role,employee_code) VALUES(?,?,?,?,?,?,?,?)',id(),fullName,mobile,email,p.hash,p.salt,'main_admin','ADMIN-001');console.log('Main Admin created. Keep the login password private.');
 }else if(cmd==='add-branch'){
  const name=await ask('Branch name: '),code=(await ask('Branch code: ')).toUpperCase();if(!name||!code)throw Error('Branch name and code are required.');const key=id();run('INSERT INTO branches(id,name,code) VALUES(?,?,?)',key,name,code);console.log('Branch created:',key);
 }else if(cmd==='add-school'){
  const name=await ask('School name: '),address=await ask('Address (optional): '),branchCode=(await ask('Branch code (optional): ')).toUpperCase();const b=branchCode?one('SELECT id FROM branches WHERE code=?',branchCode):null;if(branchCode&&!b)throw Error('Branch code not found.');const key=id();run('INSERT INTO schools(id,branch_id,name,address) VALUES(?,?,?,?)',key,b?.id||null,name,address||null);console.log('School created:',key,'(geofence not configured yet)');
 }else if(cmd==='add-bus'){
  const registration=(await ask('Registration number: ')).toUpperCase(),model=await ask('Make / model (optional): '),branchCode=(await ask('Branch code (optional): ')).toUpperCase();const b=branchCode?one('SELECT id FROM branches WHERE code=?',branchCode):null;if(branchCode&&!b)throw Error('Branch code not found.');const key=id();run('INSERT INTO buses(id,branch_id,registration,make_model) VALUES(?,?,?,?)',key,b?.id||null,registration,model||null);console.log('Bus created:',key);
 }else if(cmd==='add-route'){
  const name=await ask('Route name: '),schoolName=await ask('School name: '),busReg=(await ask('Bus registration (optional): ')).toUpperCase(),shiftStart=await ask('Shift start HH:MM (optional): ');const school=one('SELECT id FROM schools WHERE name=? COLLATE NOCASE',schoolName),bus=busReg?one('SELECT id FROM buses WHERE registration=? COLLATE NOCASE',busReg):null;if(!school)throw Error('School not found.');if(busReg&&!bus)throw Error('Bus not found.');const key=id();run('INSERT INTO routes(id,school_id,bus_id,name,shift_start) VALUES(?,?,?,?,?)',key,school.id,bus?.id||null,name,shiftStart||null);console.log('Route created:',key);
 }else if(cmd==='set-geofence'){
  const schools=all('SELECT id,name,address FROM schools ORDER BY name');if(!schools.length)throw Error('Add a school first.');schools.forEach((s,i)=>console.log(`${i+1}. ${s.name}${s.address?' · '+s.address:''} [${s.id}]`));const schoolId=await ask('Paste the school ID: '),lat=Number(await ask('Latitude: ')),lng=Number(await ask('Longitude: ')),radius=Number(await ask('Radius in metres (25–2000): '));if(!one('SELECT id FROM schools WHERE id=?',schoolId)||!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lng)||Math.abs(lng)>180||!Number.isInteger(radius)||radius<25||radius>2000)throw Error('School or geofence values are invalid.');run('UPDATE schools SET lat=?,lng=?,geofence_radius_m=? WHERE id=?',lat,lng,radius,schoolId);console.log('Attendance area saved.');
 }else if(cmd==='add-staff'){
  const fullName=await ask('Staff full name: '),mobile=(await ask('Mobile (10 digits): ')).replace(/\D/g,''),role=(await ask('Role: driver / conductor / attendant / supervisor / office_staff / branch_admin: ')).toLowerCase(),employeeCode=await ask('Employee code: '),branchCode=(await ask('Branch code: ')).toUpperCase(),routeName=await ask('Route name (optional): '),monthlySalary=Number(await ask('Monthly salary in rupees: ')),allowance=Number(await ask('Casual leave days per year (default 12): ')||12),pw=await secret('Temporary password (10+ chars): ');
  if(!fullName||!/^[6-9]\d{9}$/.test(mobile)||!['driver','conductor','attendant','supervisor','office_staff','branch_admin'].includes(role)||!employeeCode||!Number.isSafeInteger(monthlySalary)||monthlySalary<0)throw Error('Staff details are invalid.');const branch=one('SELECT id FROM branches WHERE code=?',branchCode);if(!branch)throw Error('Branch not found.');const route=routeName?one('SELECT id,bus_id FROM routes WHERE name=? COLLATE NOCASE',routeName):null;if(routeName&&!route)throw Error('Route not found.');const pass=passwordRecord(pw),key=id();run('INSERT INTO users(id,full_name,mobile,password_hash,password_salt,role,employee_code,branch_id,route_id,bus_id,monthly_salary,casual_leave_allowance) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',key,fullName,mobile,pass.hash,pass.salt,role,employeeCode,branch.id,route?.id||null,route?.bus_id||null,monthlySalary,allowance);console.log(`${role} account created for ${fullName}. Hand the temporary password to the staff member securely.`);
 }else if(cmd==='reset-password'){
  const mobile=(await ask('Account mobile (10 digits): ')).replace(/\D/g,''),u=one('SELECT id,full_name FROM users WHERE mobile=? AND active=1',mobile);if(!u)throw Error('Active account not found.');const pw=await secret('New password (10+ chars): '),confirm=await secret('Confirm password: ');if(pw!==confirm)throw Error('Passwords do not match.');const p=passwordRecord(pw);run('UPDATE users SET password_hash=?,password_salt=? WHERE id=?',p.hash,p.salt,u.id);run('DELETE FROM sessions WHERE user_id=?',u.id);console.log(`Password reset and previous sessions ended for ${u.full_name}.`);
 }else if(cmd==='list'){
  for(const t of ['branches','schools','buses','routes','users']){console.log(`\n${t.toUpperCase()}`);console.table(all(`SELECT * FROM ${t}`).map(x=>{const y={...x};for(const k of ['password_hash','password_salt'])delete y[k];return y;}));}
 }else{
  console.log(`Sameer Travel setup commands (Node 22.13+)
  node scripts/bootstrap.mjs setup-admin
  node scripts/bootstrap.mjs add-branch
  node scripts/bootstrap.mjs add-school
  node scripts/bootstrap.mjs add-bus
  node scripts/bootstrap.mjs add-route
  node scripts/bootstrap.mjs set-geofence
  node scripts/bootstrap.mjs add-staff
  node scripts/bootstrap.mjs reset-password
  node scripts/bootstrap.mjs list`);
 }
}catch(e){console.error('Setup error:',e.message);process.exitCode=1;}finally{rl.close();db.close();}
