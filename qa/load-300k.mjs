// Load test: 10k → 50k → 1 lakh → 3 lakh members (synthetic, fake names/mobiles) in the local TEST database only.
// Measures sign-in, the full snapshot every page loads, writes, scoped users, concurrency, DB size, and the browser.
// Run: node --max-old-space-size=12000 qa/load-300k.mjs > qa/reports/load-300k.jsonl
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
const ROOT = fileURLToPath(new URL('../', import.meta.url)).replace(/\\/g, '/');
const TEST_DB = 'mongodb://127.0.0.1:27017/visitormanagment_test';
process.env.JWT_SECRET = 'qa-load-' + 'x'.repeat(40); process.env.TZ = 'Asia/Kolkata'; process.env.SEED_ON_EMPTY = 'true';
process.env.PLAYWRIGHT_BROWSERS_PATH = ROOT + 'tests/.browsers';
const { chromium } = createRequire(ROOT + 'tests/package.json')('playwright-core');
const SERVER = pathToFileURL(ROOT + 'server/').href;
const { default: mongoose } = await import(SERVER + 'node_modules/mongoose/index.js');
const { createApp, bootstrapData } = await import(SERVER + 'src/index.js');
const M = await import(SERVER + 'src/models/index.js');
await mongoose.connect(TEST_DB);
if (!mongoose.connection.name.endsWith('_test')) throw new Error('not a _test database');
await mongoose.connection.dropDatabase(); await bootstrapData();
const srv = createApp().listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const say = o => console.log(JSON.stringify(o));
const call = async (tok, method, path, body) => { const t0 = performance.now(); const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); const buf = Buffer.from(await r.arrayBuffer()); return { s: r.status, ms: performance.now() - t0, bytes: buf.length, buf }; };
const login = async u => JSON.parse((await call(null, 'POST', '/api/auth/login', { username: u, password: 'Noormahal@123' })).buf).token;

const branches = (await M.Branch.find().lean()).map(b => b._id);
const coordBranch = (await M.User.findOne({ username: 'coord.ludhiana' }).lean()).branchId;
const FIRST = ['Rajesh', 'Sunita', 'Amit', 'Pooja', 'Harpreet', 'Gurpreet', 'Neha', 'Vikas', 'Simran', 'Manjit', 'Kuldeep', 'Jasleen', 'Ravi', 'Anita', 'Sandeep', 'Kavita', 'Deepak', 'Seema', 'Arjun', 'Meena'];
const LAST = ['Kumar', 'Sharma', 'Singh', 'Kaur', 'Verma', 'Gupta', 'Arora', 'Chopra', 'Malhotra', 'Bansal', 'Mehta', 'Joshi'];
/* realistic request mix: arrivals spread evenly over the last 3 years and the next 30 days (≈90 a day at 1 lakh requests);
   past stays are closed (Checked Out 92 %, Rejected 4 %, Cancelled 4 %), current ones Checked In, upcoming ones Draft / Submitted / Approved */
const TODAY = new Date().toISOString().slice(0, 10), dayAdd = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
const regFor = (k, memberId, br) => {
  const arrival = dayAdd(TODAY, (k * 7919) % 1125 - 1095), departure = dayAdd(arrival, 3), r = k % 100;
  const status = arrival > TODAY ? (r < 10 ? 'Draft' : r < 40 ? 'Submitted' : 'Approved') : departure >= TODAY ? 'Checked In' : r < 92 ? 'Checked Out' : r < 96 ? 'Rejected' : 'Cancelled';
  const approved = ['Approved', 'Checked In', 'Checked Out'].includes(status);
  const history = [{ at: dayAdd(arrival, -10) + 'T10:00', by: 'Coordinator', text: 'Draft created' }, { at: dayAdd(arrival, -9) + 'T11:00', by: 'Coordinator', text: 'Submitted for approval' },
    ...(approved ? [{ at: dayAdd(arrival, -7) + 'T12:00', by: 'Manager', text: 'Approved' }] : []), ...(['Checked In', 'Checked Out'].includes(status) ? [{ at: arrival + 'T09:30', by: 'Reception', text: 'Checked in' }] : []),
    ...(status === 'Checked Out' ? [{ at: departure + 'T16:00', by: 'Reception', text: 'Checked out' }] : [])];
  return { _id: 'LR' + pad(k, 7), memberId, branchId: br, source: 'Pre-registration', purpose: 'Sewa', type: 'Short-Term', status, arrival, departure, createdOn: dayAdd(arrival, -10), history, exts: [], remarks: '',
    ...(approved ? { approvedFrom: arrival, approvedTo: departure, approvedType: 'Short-Term', approvedBy: 'Manager' } : {}),
    ...(['Checked In', 'Checked Out'].includes(status) ? { actualIn: arrival + 'T09:30' } : {}), ...(status === 'Checked Out' ? { actualOut: departure + 'T16:00' } : {}) };
};
const pad = (n, w) => String(n).padStart(w, '0');
let made = 0, madeRegs = 0;
async function grow(toMembers) {
  const t0 = Date.now();
  while (made < toMembers) {
    const n = Math.min(10000, toMembers - made), mem = [], regs = [];
    for (let k = 0; k < n; k++) {
      const i = made + k, br = i % 7 === 0 ? coordBranch : branches[i % branches.length];
      mem.push({ _id: 'LM' + pad(i, 7), name: `${FIRST[i % 20]} ${LAST[(i * 7) % 12]}`, mobile: '9' + pad(100000000 + i, 9).slice(-9), gender: i % 2 ? 'Female' : 'Male', state: 'Punjab', district: 'Jalandhar', branchId: br, type: 'Sewadar', createdOn: '2025-01-01' });
      if (i % 3 === 0) { // one request per 3 members
        regs.push(regFor(madeRegs, 'LM' + pad(i, 7), br));
        madeRegs++;
      }
    }
    await M.Member.collection.insertMany(mem, { ordered: false });
    if (regs.length) await M.Registration.collection.insertMany(regs, { ordered: false });
    made += n;
  }
  return Date.now() - t0;
}
const stats = async () => { const s = await mongoose.connection.db.stats(); return { dataMB: +(s.dataSize / 1048576).toFixed(1), storageMB: +(s.storageSize / 1048576).toFixed(1), indexMB: +(s.indexSize / 1048576).toFixed(1) }; };
async function conc(tok, path, n) { const t0 = performance.now(); const rs = await Promise.all(Array.from({ length: n }, () => call(tok, 'GET', path).catch(e => ({ s: 0, ms: 0, err: e.message })))); return { n, wallMs: Math.round(performance.now() - t0), maxMs: Math.round(Math.max(...rs.map(r => r.ms))), errors: rs.filter(r => r.s !== 200).length }; }

for (const tier of [10000, 50000, 100000, 300000]) {
  const insertMs = await grow(tier);
  const A = await login('admin'), CO = await login('coord.ludhiana'), R = await login('reception');
  /* the members above were written straight into MongoDB; one normal write through the app (as real use would) moves the data revision,
     so the server rebuilds its cached working set before it is measured */
  const warm = await call(A, 'POST', '/api/members', { name: 'Revision Bump ' + ['One', 'Two', 'Three', 'Four'][[10000, 50000, 100000, 300000].indexOf(tier)], mobile: '7' + pad(tier, 9).slice(-9), dob: '1985-03-09', gender: 'Female', type: 'Short-Term', branchId: branches[1], state: 'Punjab', district: 'Jalandhar', address: 'Main Road, Nurmahal', emName: 'Ravi Kumar', emPhone: '6' + pad(tier + 3, 9).slice(-9), emRel: 'Brother' });
  if (warm.s !== 200) throw new Error('revision bump failed: ' + warm.buf);
  const rec = { tier, members: await M.Member.estimatedDocumentCount(), regs: await M.Registration.estimatedDocumentCount(), insertMs, db: await stats() };
  global.gc && global.gc(); const heap0 = process.memoryUsage().heapUsed;
  const tl = performance.now(); await login('manager'); rec.loginMs = Math.round(performance.now() - tl);
  try {
    const s1 = await call(A, 'GET', '/api/snapshot'); rec.snapAdmin = { s: s1.s, ms: Math.round(s1.ms), MB: +(s1.bytes / 1048576).toFixed(2), gzipMB: s1.s === 200 ? +(zlib.gzipSync(s1.buf, { level: 6 }).length / 1048576).toFixed(2) : null };
    rec.heapDuringMB = Math.round((process.memoryUsage().heapUsed - heap0) / 1048576);
    const s2 = await call(CO, 'GET', '/api/snapshot'); rec.snapCoordinator = { s: s2.s, ms: Math.round(s2.ms), MB: +(s2.bytes / 1048576).toFixed(2) };
    const s3 = await call(R, 'GET', '/api/snapshot'); rec.snapReception = { s: s3.s, ms: Math.round(s3.ms), MB: +(s3.bytes / 1048576).toFixed(2) };
    rec.conc5 = await conc(A, '/api/snapshot', 5);
    rec.conc20 = await conc(A, '/api/snapshot', 20);
    rec.conc100 = await conc(A, '/api/snapshot', 100);
    rec.partial = JSON.parse(s1.buf).partial === true;
    const ms = await call(A, 'GET', '/api/members/search?q=kuldeep&size=50'); rec.memberSearch = { s: ms.s, ms: Math.round(ms.ms), KB: Math.round(ms.bytes / 1024), total: JSON.parse(ms.buf).total };
    const mp = await call(A, 'GET', '/api/members/search?size=50&page=2000&sort=new'); rec.memberPageDeep = { s: mp.s, ms: Math.round(mp.ms), KB: Math.round(mp.bytes / 1024) };
    const md = await call(A, 'GET', '/api/members/LM' + pad(tier - 3, 7) + '/details'); rec.memberDetails = { s: md.s, ms: Math.round(md.ms), KB: Math.round(md.bytes / 1024) };
    const rg = await call(A, 'GET', `/api/regs/range?from=${dayAdd(TODAY, -30)}&to=${TODAY}`); rec.reportMonth = { s: rg.s, ms: Math.round(rg.ms), MB: +(rg.bytes / 1048576).toFixed(2), regs: rg.s === 200 ? JSON.parse(rg.buf).regs.length : null };
    rec.searchConc100 = await conc(A, '/api/members/search?q=sharma&size=50', 100);
  } catch (e) { rec.snapshotError = e.message; }
  const rv = await call(A, 'GET', '/api/rev'); rec.revMs = Math.round(rv.ms);
  const cm = await call(A, 'POST', '/api/members', { name: 'Load Probe ' + ['One', 'Two', 'Three', 'Four'][[10000, 50000, 100000, 300000].indexOf(tier)], mobile: '8' + pad(tier, 9).slice(-9), dob: '1990-05-17', gender: 'Male', type: 'Short-Term', branchId: branches[0], state: 'Punjab', district: 'Jalandhar', address: 'Main Road, Nurmahal', emName: 'Ravi Kumar', emPhone: '9' + pad(tier + 7, 9).slice(-9), emRel: 'Brother' }); rec.createMemberMs = Math.round(cm.ms); rec.createMemberStatus = cm.s;
  const cr = await call(A, 'POST', '/api/regs', { memberId: 'LM' + pad(tier - 2, 7), branchId: branches[(tier - 2) % branches.length], arrival: '2033-01-01', departure: '2033-01-03', purpose: 'Sewa', mode: 'submit' }); rec.createRequestMs = Math.round(cr.ms); rec.createRequestStatus = cr.s;
  rec.rssMB = Math.round(process.memoryUsage().rss / 1048576);
  // browser: sign in and open the dashboard and members page
  if (tier >= 50000) {
    const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('crash', () => errs.push('PAGE CRASHED'));
    try {
      await p.goto(base + '/'); await p.fill('input[autocomplete=username]', 'admin'); await p.fill('input[type=password]', 'Noormahal@123');
      const t0 = Date.now(); await p.click('button:has-text("Sign in")'); await p.waitForSelector('main .ph', { timeout: 180000 }); rec.browserDashboardMs = Date.now() - t0;
      const t1 = Date.now(); await p.goto(base + '/members'); await p.waitForSelector('main table tbody tr', { timeout: 180000 }); rec.browserMembersMs = Date.now() - t1;
      const t2 = Date.now(); await p.fill('main input[type=search], main input[placeholder*="earch"]', 'Kuldeep').catch(() => {}); await p.waitForTimeout(300); rec.browserFilterMs = Date.now() - t2;
      rec.browserHeapMB = Math.round((await p.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0)) / 1048576);
    } catch (e) { rec.browserError = e.message.split('\n')[0]; }
    rec.browserErrors = errs.slice(0, 2); await b.close();
  }
  say(rec);
}
srv.close(); await mongoose.disconnect(); process.exit(0);
