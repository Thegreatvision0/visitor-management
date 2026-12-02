// Working-set mode (large databases): SNAPSHOT_FULL_LIMIT=10 makes the 60 sample members behave like 3 lakh.
// API: snapshot is partial with counts; member search pages and scopes; member details; report periods. Browser: Member Master pages, search, view, reports.
import { MongoMemoryServer } from 'mongodb-memory-server';
import { chromium } from 'playwright-core';
const SERVER = new URL('../server/', import.meta.url).href;
const { default: mongoose } = await import(SERVER + 'node_modules/mongoose/index.js');
process.env.JWT_SECRET = 'test'; process.env.SNAPSHOT_FULL_LIMIT = '10';
const { createApp, bootstrapData } = await import(SERVER + 'src/index.js');
const mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri()); await bootstrapData();
const srv = createApp().listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const api = async (tok, path) => { const r = await fetch(base + '/api' + path, { headers: { authorization: 'Bearer ' + tok } }); return { s: r.status, j: await r.json() }; };
const login = async u => (await (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'Noormahal@123' }) })).json()).token;
try {
  const A = await login('admin'), CO = await login('coord.ludhiana'), SU = await login('supervisor.security');
  const s = (await api(A, '/snapshot')).j;
  ok(s.partial === true && s.counts.members === 60, `admin snapshot is a working set with counts (${s.members.length} of ${s.counts.members} members sent)`);
  ok(s.members.length < 60 && s.regs.every(r => ['Draft', 'Submitted', 'Approved', 'Checked In'].includes(r.status) || (r.departure || '') >= new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10) || (r.actualOut || '') >= new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10) || (r.exts || []).some(x => x.status === 'Pending') || (r.approvedTo || '') >= new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10)), 'only open / recent requests and their members are sent');
  ok(Object.values(s.counts.membersByBranch).reduce((a, b) => a + b, 0) === 60, 'members per branch counted on the server');
  const p1 = (await api(A, '/members/search?size=25&page=1&sort=new')).j, p3 = (await api(A, '/members/search?size=25&page=3&sort=new')).j;
  ok(p1.total === 60 && p1.rows.length === 25 && p3.rows.length === 10 && !p1.rows.some(m => p3.rows.find(x => x.id === m.id)), 'member search pages 25 + 25 + 10');
  ok(p1.rows[0].id > p1.rows.at(-1).id, 'newest members first');
  const one = p1.rows[0], byName = (await api(A, '/members/search?q=' + encodeURIComponent(one.name.split(' ')[0].toLowerCase()))).j;
  ok(byName.rows.some(m => m.id === one.id), 'search by part of the name, any case');
  ok((await api(A, '/members/search?q=' + one.mobile.slice(-6))).j.rows.some(m => m.id === one.id), 'search by mobile digits');
  ok((await api(A, '/members/search?q=' + one.id)).j.rows[0].id === one.id, 'search by member ID');
  const res = (await api(A, '/members/search?status=Resident&size=100')).j;
  ok(res.rows.every(m => res.regs.some(r => r.memberId === m.id && r.status === 'Checked In')), `status filter Resident (${res.total})`);
  const co = (await api(CO, '/members/search?size=100')).j, coSnap = (await api(CO, '/snapshot')).j;
  ok(co.total > 0 && co.total < 60 && co.rows.every(m => coSnap.family.includes(m.branchId)), `coordinator search limited to own branch family (${co.total})`);
  const other = p1.rows.concat(p3.rows).find(m => !coSnap.family.includes(m.branchId));
  ok((await api(CO, `/members/${other.id}/details`)).s === 403, 'coordinator cannot open another branch\'s member');
  const su = (await api(SU, '/members/search?size=100')).j;
  ok(su.rows.every(m => /X/.test(m.mobile)), 'department head gets masked mobiles in search');
  const det = (await api(A, `/members/${one.id}/details`)).j;
  ok(det.members[0].id === one.id && Array.isArray(det.regs), 'member details with requests');
  const rg = (await api(A, '/regs/range?from=2020-01-01&to=2035-12-31')).j;
  ok(rg.regs.length >= s.regs.length && rg.members.length > 0, `report period returns ${rg.regs.length} requests`);
  ok((await api(A, '/regs/range?from=2030-01-01&to=2020-01-01')).s === 400, 'invalid period refused');
  ok((await api(A, '/regs/' + s.regs[0].id)).j.regs[0].id === s.regs[0].id, 'one request by id');
  // the shared working set is rebuilt after any change: a new request shows up in the very next snapshot
  const free = p1.rows.concat(p3.rows).find(m => !s.regs.some(r => r.memberId === m.id && ['Draft', 'Submitted', 'Approved', 'Checked In'].includes(r.status)));
  const nr = await (await fetch(base + '/api/regs', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + A }, body: JSON.stringify({ memberId: free.id, branchId: free.branchId, arrival: '2034-02-01', departure: '2034-02-03', purpose: 'Sewa', mode: 'submit' }) })).json();
  const s2 = (await api(A, '/snapshot')).j;
  ok(!!nr.id && s2.regs.some(r => r.id === nr.id) && s2.members.some(m => m.id === free.id), 'a new request appears in the next snapshot (cache follows every change)');
  // browser
  process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || new URL('./.browsers', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(base + '/'); await p.fill('input[autocomplete=username]', 'admin'); await p.fill('input[type=password]', 'Noormahal@123'); await p.click('button:has-text("Sign in")'); await p.waitForSelector('#side nav');
  await p.goto(base + '/dashboard'); await p.waitForSelector('main .ph');
  ok((await p.textContent('main')).includes('60'), 'dashboard shows the server total of 60 members');
  await p.goto(base + '/members'); await p.waitForSelector('text=/60 member\\(s\\)/');
  ok(await p.locator('main tbody tr').count() === 50 && await p.locator('button:has-text("Next 50")').count() === 1, 'Member Master shows 50 of 60 with a Next button');
  await p.click('button:has-text("Next 50")'); await p.waitForSelector('text=/showing 51–60/');
  await p.waitForFunction(() => document.querySelectorAll('main tbody tr').length === 10, null, { timeout: 5000 }).catch(() => {});
  const n2 = await p.locator('main tbody tr').count(); ok(n2 === 10, 'page 2 shows the last 10 (' + n2 + ')');
  await p.fill('main .filters input', one.name.split(' ')[0]); await p.waitForTimeout(700);
  ok(await p.locator(`main tbody tr:has-text("${one.id}")`).count() === 1, 'server search from the filter box');
  await p.locator(`main tbody tr:has-text("${one.id}") button:has-text("View")`).click(); await p.waitForSelector('.mdl');
  ok((await p.textContent('.mdl')).includes(one.id), 'member opens with its details');
  await p.keyboard.press('Escape');
  await p.fill('input[type=search][aria-label=Search]', one.mobile.slice(-6)); await p.waitForTimeout(900);
  ok((await p.textContent('#gsearch-list').catch(() => '')).includes(one.name), 'global search finds a member through the server');
  await p.goto(base + '/reports'); await p.waitForSelector('main .ph'); await p.waitForTimeout(800);
  ok(!errs.length, 'no browser errors: ' + errs.join(' | '));
  await b.close();
} catch (e) { console.error(e); fails++; }
srv.close(); await mongoose.disconnect(); await mongo.stop();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
