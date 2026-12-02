// QA audit harness: security, authz, input, DB integrity, error handling, backup/restore, perf.
// Runs the real app against an in-memory MongoDB with sample data only. Prints JSON lines: {id,cat,feature,scenario,expected,actual,status}.
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../', import.meta.url)).replace(/\\/g, '/');
const req = createRequire(ROOT + 'tests/package.json');
const { MongoMemoryServer } = req('mongodb-memory-server');
const SERVER = pathToFileURL(ROOT + 'server/').href;
const { default: mongoose } = await import(SERVER + 'node_modules/mongoose/index.js');
const { default: jwt } = await import(SERVER + 'node_modules/jsonwebtoken/index.js');
process.env.JWT_SECRET = 'audit-secret-' + 'x'.repeat(40); process.env.TZ = 'Asia/Kolkata';
const { createApp, bootstrapData } = await import(SERVER + 'src/index.js');
const mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri()); await bootstrapData();
const srv = createApp().listen(0); const base = `http://127.0.0.1:${srv.address().port}`;

const out = []; let n = 0;
const T = (cat, feature, scenario, expected, actual, pass, sev = 'Medium', fix = '') => {
  const rec = { id: 'API-' + String(++n).padStart(3, '0'), cat, feature, scenario, expected, actual: String(actual).slice(0, 220), status: pass === null ? 'BLOCKED' : pass ? 'PASS' : 'FAIL', sev: pass ? '' : sev, fix: pass ? '' : fix };
  out.push(rec); console.log(JSON.stringify(rec));
};
const call = async (tok, method, path, body, raw) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
  let j; const t = await r.text(); try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, j, h: r.headers };
};
const login = async (u, p = 'Noormahal@123') => (await call(null, 'POST', '/api/auth/login', { username: u, password: p })).j.token;
const E = x => typeof x.j === 'object' ? (x.j.error || JSON.stringify(x.j).slice(0, 120)) : String(x.j).slice(0, 120);

// ---------- unit tests of shared helpers ----------
const SH = pathToFileURL(ROOT + 'shared/').href;
const text = await import(SH + 'text.js'), C = await import(SH + 'constants.js'), Dt = await import(SH + 'dates.js');
const U = (f, sc, exp, act) => T('Unit', f, sc, JSON.stringify(exp), JSON.stringify(act), JSON.stringify(exp) === JSON.stringify(act), 'Low', 'Fix the helper');
U('text.personName', 'tidies case and spaces', 'Rajesh Kumar', text.personName('  rAJESH   kumar '));
U('constants.isMobile', 'valid 10-digit Indian mobile', true, !!C.isMobile('9876543210'));
U('constants.isMobile', 'rejects 9 digits', false, !!C.isMobile('987654321'));
U('constants.isMobile', 'rejects letters', false, !!C.isMobile('98765abcde'));
U('constants.vehicleNo', 'normalises vehicle number', 'PB10AB1234', C.vehicleNo('pb 10 ab-1234').replace(/\s/g, ''));
U('dates.addDays', 'month rollover', '2026-02-01', Dt.addDays('2026-01-31', 1));
U('dates.addDays', 'leap year', '2028-02-29', Dt.addDays('2028-02-28', 1));
U('constants.maskMobile', 'masks the middle digits', true, !String(C.maskMobile('9876543210')).includes('76543'));

// ---------- authentication ----------
const A = await login('admin'), R = await login('reception'), CO = await login('coord.ludhiana'), CA = await login('coord.amritsar'), V = await login('viewer'), AC = await login('accom'), SU = await login('supervisor.security'), M = await login('manager');
T('Auth', 'Login', 'all 8 sample roles can sign in with valid credentials', '8 tokens', [A, R, CO, CA, V, AC, SU, M].filter(Boolean).length + ' tokens', [A, R, CO, CA, V, AC, SU, M].every(Boolean), 'High');
let x = await call(null, 'POST', '/api/auth/login', { username: 'admin', password: 'wrong' });
T('Auth', 'Login', 'wrong password', '401, generic message', `${x.s} ${E(x)}`, x.s === 401 && /Wrong username or password/.test(E(x)), 'High');
x = await call(null, 'POST', '/api/auth/login', { username: 'nobody_here', password: 'x' });
T('Auth', 'Login', 'unknown username gives the same message (no user enumeration)', '401 same text', `${x.s} ${E(x)}`, x.s === 401 && /Wrong username or password/.test(E(x)), 'Medium');
x = await call(null, 'POST', '/api/auth/login', {});
T('Auth', 'Login', 'empty body', '401/400, no crash', `${x.s} ${E(x)}`, [400, 401].includes(x.s), 'Medium');
x = await call(null, 'POST', '/api/auth/login', { username: 'ADMIN ', password: 'Noormahal@123' });
T('Auth', 'Login', 'username is case/space-insensitive', '200', x.s, x.s === 200, 'Low');
x = await call(null, 'POST', '/api/auth/login', { username: { $ne: '' }, password: { $ne: '' } });
T('Security', 'Login (NoSQL injection)', 'operator objects instead of strings', '401, not signed in', `${x.s} ${E(x)}`, x.s === 401 && !x.j.token, 'Critical', 'Coerce inputs to strings');
x = await call(null, 'POST', '/api/auth/login', { username: 'admin', password: { $gt: '' } });
T('Security', 'Login (NoSQL injection)', 'password as operator object', '401', `${x.s} ${E(x)}`, x.s === 401 && !x.j.token, 'Critical');
// rate limit
let last; for (let i = 0; i < 9; i++) last = await call(null, 'POST', '/api/auth/login', { username: 'viewer', password: 'bad' + i });
T('Security', 'Login rate limit', '9 wrong passwords for one user from one IP', '429 on the 9th', `${last.s} ${E(last)}`, last.s === 429, 'High', 'Keep the limiter');
x = await call(null, 'POST', '/api/auth/login', { username: 'viewer', password: 'Noormahal@123' });
T('Security', 'Login rate limit', 'correct password while locked out is still refused', '429', x.s, x.s === 429, 'Medium');
// tokens
x = await call(null, 'GET', '/api/snapshot');
T('Auth', 'Session', 'API without token', '401', x.s, x.s === 401, 'Critical');
x = await call('garbage.token.here', 'GET', '/api/snapshot');
T('Auth', 'Session', 'malformed token', '401', x.s, x.s === 401, 'Critical');
const forged = jwt.sign({ sub: 'u1' }, 'wrong-secret');
x = await call(forged, 'GET', '/api/snapshot');
T('Security', 'JWT', 'token signed with another secret (forged admin)', '401', x.s, x.s === 401, 'Critical');
const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url') + '.' + Buffer.from('{"sub":"u1"}').toString('base64url') + '.';
x = await call(none, 'GET', '/api/snapshot');
T('Security', 'JWT', 'alg:none unsigned token', '401', x.s, x.s === 401, 'Critical');
const expired = jwt.sign({ sub: 'u1', exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET);
x = await call(expired, 'GET', '/api/snapshot');
T('Auth', 'Session', 'expired token', '401', x.s, x.s === 401, 'High');
// password policy
const tmp = (await call(A, 'POST', '/api/admin/users', { name: 'Audit Temp', username: 'audit.temp', password: 'Temp#Pass1', role: 'viewer' }));
T('Functional', 'Admin → create user', 'super admin creates a user', '200', `${tmp.s} ${E(tmp)}`, tmp.s === 200, 'High');
let TT = await login('audit.temp', 'Temp#Pass1');
x = await call(TT, 'GET', '/api/snapshot');
T('Auth', 'Temporary password', 'new user must change password before using the app', '403', `${x.s} ${E(x)}`, x.s === 403, 'High');
x = await call(TT, 'POST', '/api/auth/password', { current: 'Temp#Pass1', next: 'short' });
T('Auth', 'Password policy', 'new password under 8 characters', '400', `${x.s} ${E(x)}`, x.s === 400, 'Medium');
x = await call(TT, 'POST', '/api/auth/password', { current: 'wrong', next: 'LongEnough#1' });
T('Auth', 'Password change', 'wrong current password', '400', `${x.s} ${E(x)}`, x.s === 400, 'High');
x = await call(TT, 'POST', '/api/auth/password', { current: 'Temp#Pass1', next: '12345678' });
T('Security', 'Password policy', 'weak 8-digit password "12345678" accepted?', 'rejected (complexity rule)', `${x.s} ${E(x)}`, x.s === 400, 'Medium', 'Require letters + digits, or block common passwords');
x = await call(A, 'POST', '/api/admin/users', { name: 'Dup', username: 'audit.temp', password: 'Temp#Pass1', role: 'viewer' });
T('Database', 'Users', 'duplicate username', '400', `${x.s} ${E(x)}`, x.s === 400, 'High');

// ---------- authorization (roles) ----------
const deny = async (tok, who, method, path, body, what, sev = 'Critical') => { const r = await call(tok, method, path, body); T('Authorization', what, `${who}: ${method} ${path}`, '403', `${r.s} ${E(r)}`, r.s === 403, sev, 'Add/keep the role guard'); };
await deny(R, 'reception', 'GET', '/api/admin/export', undefined, 'Full data export');
await deny(R, 'reception', 'POST', '/api/admin/import', { members: [] }, 'Backup import (replace all data)');
await deny(M, 'manager', 'POST', '/api/admin/users', { name: 'X', username: 'evil', password: 'Temp#Pass1', role: 'superadmin' }, 'Create super admin');
await deny(V, 'viewer', 'POST', '/api/members', { name: 'Viewer Writes', mobile: '9811111111' }, 'Viewer creates member', 'High');
await deny(R, 'reception', 'POST', '/api/admin/clear-all', {}, 'Delete everything');
await deny(CO, 'coordinator', 'POST', '/api/accommodation/sites', { name: 'X' }, 'Coordinator edits accommodation', 'High');
await deny(V, 'viewer', 'POST', '/api/regs', { memberId: 'x', mode: 'submit' }, 'Viewer creates request', 'High');
await deny(SU, 'supervisor', 'PUT', '/api/admin/perms', {}, 'Change role permissions');
// coordinator scope
const snapA = (await call(A, 'GET', '/api/snapshot')).j, snapCO = (await call(CO, 'GET', '/api/snapshot')).j;
const coUser = snapA.users ? snapA.users.find(u => u.username === 'coord.ludhiana') : null;
const keys = Object.keys(snapA);
const memA = snapA.members || [], memCO = snapCO.members || [];
T('Authorization', 'Branch scope', 'coordinator snapshot contains fewer members than admin (own branch only)', 'fewer', `${memCO.length} vs ${memA.length}`, memCO.length < memA.length, 'High', 'Filter snapshot by branch');
const otherReg = (snapA.regs || []).find(g => !(snapCO.regs || []).some(y => y.id === g.id));
if (otherReg) { const r2 = await call(CO, 'POST', `/api/regs/${otherReg.id}/withdraw`, {}); T('Authorization', 'Branch scope (IDOR)', 'coordinator acts on another branch\'s request by id', '403/404', `${r2.s} ${E(r2)}`, [403, 404].includes(r2.s), 'Critical', 'assertRegScope on every route'); }
else T('Authorization', 'Branch scope (IDOR)', 'coordinator acts on another branch\'s request', '403/404', 'no other-branch request in sample', null);
T('Security', 'Snapshot data exposure', 'snapshot sent to reception has no password hashes', 'no passwordHash', JSON.stringify((await call(R, 'GET', '/api/snapshot')).j).includes('passwordHash') ? 'passwordHash present' : 'none', !JSON.stringify((await call(R, 'GET', '/api/snapshot')).j).includes('passwordHash'), 'Critical');
T('Security', 'Snapshot data exposure', 'admin snapshot has no password hashes', 'none', JSON.stringify(snapA).includes('passwordHash') ? 'present' : 'none', !JSON.stringify(snapA).includes('passwordHash'), 'Critical');
const rs = (await call(R, 'GET', '/api/snapshot')).j;
const mk = (rs.members || []).find(m => m.mobile);
T('Authorization', 'Mobile numbers', 'reception (has "See mobile numbers") sees full mobiles', '10 digits', mk ? mk.mobile.replace(/\d{6}(\d{4})$/, 'XXXXXX$1') : 'no member', mk ? /^\d{10}$/.test(mk.mobile) : null, 'Low');
const ss = (await call(SU, 'GET', '/api/snapshot')).j, mk3 = (ss.members || []).find(m => m.mobile);
T('Security', 'Mobile masking', 'department head (no "See mobile numbers") gets masked or no mobiles', 'masked / absent', mk3 ? mk3.mobile : 'no members sent', !mk3 || !/^\d{10}$/.test(mk3.mobile), 'Medium', 'Keep maskMobiles on');

// ---------- input validation / malicious input ----------
const xss = '<img src=x onerror=alert(1)>';
x = await call(A, 'POST', '/api/members', { name: xss, mobile: '9800000001', gender: 'Male', branchId: (snapA.branches || [])[0] && snapA.branches[0].id });
const stored = x.s === 200 ? JSON.stringify((await call(A, 'GET', '/api/snapshot')).j.members.find(m => m.mobile && m.mobile.endsWith('0001')) || {}) : '';
T('Security', 'Stored XSS (member name)', 'HTML/script in member name', 'rejected or stored as plain text (React escapes; CSP blocks inline)', `${x.s} ${E(x)} ${stored.slice(0, 80)}`, x.s === 400 || !/onerror=alert/.test(stored), 'Medium');
x = await call(A, 'POST', '/api/members', { name: 'Op Inject', mobile: { $gt: '' }, gender: 'Male' });
T('Security', 'NoSQL injection (member mobile)', 'operator object as mobile', '400, not 500', `${x.s} ${E(x)}`, x.s === 400, 'High', 'Reject non-string fields');
x = await call(A, 'POST', '/api/regs', { memberId: { $ne: null }, branchId: 'x', arrival: '2030-01-01', departure: '2030-01-02', purpose: 'x', mode: 'submit' });
T('Security', 'NoSQL injection (request memberId)', 'operator object as memberId', '400, not 500 / not matched', `${x.s} ${E(x)}`, x.s === 400, 'High', 'Cast ids to strings before queries');
x = await call(A, 'PUT', '/api/members/' + encodeURIComponent('{"$ne":null}'), { name: 'X' });
T('Error handling', 'Bad id in URL', 'PUT member with junk id', '404/400', `${x.s} ${E(x)}`, [400, 404].includes(x.s), 'Medium');
x = await call(A, 'POST', '/api/members', undefined, '{bad json');
T('Error handling', 'Malformed JSON', 'syntax error in request body', '400', `${x.s} ${E(x)}`, x.s === 400, 'Medium', 'Map body-parser SyntaxError to 400');
x = await call(A, 'POST', '/api/members', undefined, JSON.stringify({ name: 'a'.repeat(3 * 1024 * 1024) }));
T('Error handling', 'Oversized body', '3 MB body', '413', `${x.s} ${E(x)}`, x.s === 413, 'Medium');
x = await call(A, 'GET', '/api/does-not-exist');
T('Error handling', 'Unknown API route', 'GET /api/does-not-exist', '404 JSON', `${x.s} ${E(x)}`, x.s === 404, 'Low');
x = await call(A, 'POST', '/api/members', { name: '', mobile: '' });
T('Functional', 'Member form', 'empty required fields', '400 with message', `${x.s} ${E(x)}`, x.s === 400, 'Medium');
x = await call(A, 'POST', '/api/members', { name: 'Bad Mobile', mobile: '12345', gender: 'Male' });
T('Functional', 'Member form', 'invalid mobile number', '400', `${x.s} ${E(x)}`, x.s === 400, 'Medium');
const regM = memA.find(m => !m.archived);
x = await call(A, 'POST', '/api/regs', { memberId: regM && regM.id, branchId: regM && regM.branchId, arrival: '2030-01-10', departure: '2030-01-05', purpose: 'Sewa', mode: 'submit' });
T('Functional', 'Request form', 'departure before arrival', '400', `${x.s} ${E(x)}`, x.s === 400, 'Medium');
x = await call(A, 'POST', '/api/regs', { memberId: regM && regM.id, branchId: regM && regM.branchId, arrival: 'not-a-date', departure: '2030-01-05', purpose: 'Sewa', mode: 'submit' });
T('Functional', 'Request form', 'garbage date', '400', `${x.s} ${E(x)}`, x.s === 400, 'Medium');

// ---------- database integrity ----------
const d1 = await call(A, 'POST', '/api/regs', { memberId: regM.id, branchId: regM.branchId, arrival: '2031-03-01', departure: '2031-03-05', purpose: 'Sewa', mode: 'submit' });
const d2 = await call(A, 'POST', '/api/regs', { memberId: regM.id, branchId: regM.branchId, arrival: '2031-03-03', departure: '2031-03-07', purpose: 'Sewa', mode: 'submit' });
T('Database', 'Overlapping requests', 'same member, overlapping dates submitted twice', 'second refused', `${d1.s} / ${d2.s} ${E(d2)}`, d1.s === 200 && d2.s === 400, 'High', 'Keep memberClash check');
// concurrent bed booking: two approved regs, same bed, at the same time
const bedsFree = (snapA.beds || []).filter(b => !b.cleaning);
const mems = memA.filter(m => !m.archived && m.id !== regM.id).slice(0, 2);
const mk2 = async m => { const r1 = await call(A, 'POST', '/api/regs', { memberId: m.id, branchId: m.branchId, arrival: '2032-05-01', departure: '2032-05-03', purpose: 'Sewa', mode: 'submit' }); if (r1.s !== 200) return null; const ap = await call(A, 'POST', `/api/regs/${r1.j.id}/approve`, { from: '2032-05-01', to: '2032-05-03' }); return ap.s === 200 ? r1.j.id : r1.j.id + '(approve ' + ap.s + ' ' + E(ap) + ')'; };
const ids = [await mk2(mems[0]), await mk2(mems[1])];
if (ids.every(i => i && !i.includes('(')) && bedsFree[0]) {
  const bid = bedsFree[0].id;
  const [b1, b2] = await Promise.all(ids.map(id => call(A, 'POST', `/api/regs/${id}/bed`, { bedId: bid, from: '2032-05-01', to: '2032-05-02' })));
  T('Database', 'Bed double-booking (race)', 'two people booked on the same bed for the same dates at the same instant', 'exactly one succeeds', `${b1.s} ${E(b1).slice(0, 50)} | ${b2.s} ${E(b2).slice(0, 60)}`, [b1.s, b2.s].filter(s => s === 200).length === 1, 'Critical', 'Keep bedlock + serial writes');
} else T('Database', 'Bed double-booking (race)', 'two simultaneous bookings of one bed', 'exactly one succeeds', 'setup failed: ' + JSON.stringify(ids), null);

// ---------- public guest link ----------
const inv = await call(R, 'POST', '/api/visits', { guestName: 'Audit Guest', guestMobile: '9876500000' });
const tok = inv.j && inv.j.token;
x = await call(null, 'GET', '/api/public/visits/' + (tok || 'none'));
T('API', 'Guest link (public)', 'valid token opens without sign-in', '200', `${inv.s}/${x.s}`, x.s === 200, 'High');
T('Security', 'Guest link (public)', 'public view hides internal notes / other visits', 'no hostId/history/note', Object.keys(x.j || {}).join(','), x.s === 200 && !('history' in x.j) && !('note' in x.j) && !('hostId' in x.j), 'High');
x = await call(null, 'GET', '/api/public/visits/' + 'A'.repeat(22));
T('Security', 'Guest link (public)', 'guessed token', '404', x.s, x.s === 404, 'High');
T('Security', 'Guest link (public)', 'token length / randomness', '>= 20 url-safe chars', tok ? tok.length + ' chars' : 'none', !!tok && tok.length >= 20, 'High');
x = await call(null, 'POST', '/api/public/visits/' + tok, { name: '<script>x</script>', mobile: '98', date: '2000-01-01' });
T('Functional', 'Guest form', 'invalid mobile / past date / script in name', '400', `${x.s} ${E(x)}`, x.s === 400, 'Medium');
let gl; for (let i = 0; i < 21; i++) gl = await call(null, 'POST', '/api/public/visits/' + tok, { name: 'Flood' });
T('Security', 'Guest form rate limit', '21 posts in 15 min from one IP', '429', gl.s, gl.s === 429, 'Medium');

// ---------- backup & recovery ----------
const before = (await call(A, 'GET', '/api/admin/export')).j;
/* audit log and notifications grow with the wipe/import itself, so they are not compared */
const count = o => Object.fromEntries(Object.entries(o).filter(([k, v]) => Array.isArray(v) && !/^log$|audit|notif/i.test(k)).map(([k, v]) => [k, v.length]));
const c0 = count(before);
const tools = await call(A, 'PUT', '/api/admin/data-tools', { on: true, confirm: 'DELETE' });
const wipe = await call(A, 'POST', '/api/admin/clear-all', { confirm: 'DELETE' });
const mid = count((await call(A, 'GET', '/api/admin/export')).j);
const imp = await call(A, 'POST', '/api/admin/import', before);
const c1 = count((await call(A, 'GET', '/api/admin/export')).j);
const A2 = await login('admin');
T('Backup/Recovery', 'Export → wipe → import', 'full export, delete everything, re-import the export', 'counts identical after restore', `wipe ${wipe.s} (${E(wipe).slice(0, 40)}), members ${c0.members}→${mid.members}→${c1.members}, regs ${c0.regs}→${c1.regs}, import ${imp.s}`, imp.s === 200 && JSON.stringify(c0) === JSON.stringify(c1), "Critical", "Fix import/export round trip");
T("Backup/Recovery", "Count diff", "collections whose counts differ after restore", "none", Object.keys(c0).filter(k => c0[k] !== c1[k]).map(k => k + " " + c0[k] + "→" + c1[k]).join(", ") || "none", Object.keys(c0).every(k => c0[k] === c1[k]), "Critical");
T('Backup/Recovery', 'Login after restore', 'admin can still sign in after restore', 'token', A2 ? 'ok' : 'no token', !!A2, 'Critical');
x = await call(A, 'POST', '/api/admin/import', { members: 'not-an-array' });
const after = count((await call(A, 'GET', '/api/admin/export')).j);
T('Backup/Recovery', 'Import validation', 'malformed backup file is refused and data kept', '400 and counts unchanged', `${x.s} ${E(x)} members ${after.members}`, x.s === 400 && after.members === c1.members, 'High', 'Validate backup shape before replaceAll');

// ---------- performance (local) ----------
const lat = async (tok, path, nReq, conc) => {
  const times = []; let errs = 0; const t0 = Date.now(); let i = 0;
  await Promise.all(Array.from({ length: conc }, async () => { while (i < nReq) { i++; const s = performance.now(); const r = await fetch(base + path, { headers: tok ? { authorization: 'Bearer ' + tok } : {} }); await r.arrayBuffer(); if (r.status !== 200) errs++; times.push(performance.now() - s); } }));
  times.sort((a, b) => a - b); const p = q => times[Math.min(times.length - 1, Math.floor(q * times.length))].toFixed(0);
  return { rps: (nReq / ((Date.now() - t0) / 1000)).toFixed(0), p50: p(.5), p95: p(.95), max: times.at(-1).toFixed(0), errs };
};
const P = (sc, r, limit) => T('Performance', sc.split(':')[0], sc, `p95 < ${limit} ms, 0 errors`, `${r.rps} req/s, p50 ${r.p50} ms, p95 ${r.p95} ms, max ${r.max} ms, errors ${r.errs}`, Number(r.p95) < limit && r.errs === 0, 'Medium', 'Profile the slow endpoint');
P('Health: 500 req, 20 concurrent', await lat(null, '/api/health', 500, 20), 200);
P('Snapshot (admin, full data): 200 req, 10 concurrent', await lat(A2, '/api/snapshot', 200, 10), 1500);
P('Snapshot load: 400 req, 50 concurrent (stress)', await lat(A2, '/api/snapshot', 400, 50), 4000);
const mem = process.memoryUsage().rss / 1048576;
T('Performance', 'Memory', 'process memory after load test (test harness + server in one process)', 'reported', mem.toFixed(0) + ' MB RSS (includes the test client holding 600 snapshot responses)', true);
const snapSize = JSON.stringify((await call(A2, 'GET', '/api/snapshot')).j).length;
T('Performance', 'Payload size', 'snapshot size with sample data', 'reported', (snapSize / 1024).toFixed(0) + ' KB (grows with all members/requests — sent on every refresh)', true);

console.log('SUMMARY', JSON.stringify({ total: out.length, pass: out.filter(r => r.status === 'PASS').length, fail: out.filter(r => r.status === 'FAIL').length, blocked: out.filter(r => r.status === 'BLOCKED').length }));
srv.close(); await mongoose.disconnect(); await mongo.stop(); process.exit(0);
