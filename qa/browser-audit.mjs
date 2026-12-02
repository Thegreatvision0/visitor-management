// QA browser audit: responsive layouts, cross-browser, accessibility (axe-core), keyboard basics.
// Uses its own local test database "visitormanagment_test" (sample data only, recreated on every run) — never real data.
// Needs a built client (npm run build) and local MongoDB on 127.0.0.1:27017. Output: qa/reports/browser-audit.jsonl + qa/reports/screens/.
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import fs from 'node:fs';
const ROOT = fileURLToPath(new URL('../', import.meta.url)).replace(/\\/g, '/');
const TEST_DB = 'mongodb://127.0.0.1:27017/visitormanagment_test';
process.env.PLAYWRIGHT_BROWSERS_PATH = ROOT + 'tests/.browsers';
process.env.JWT_SECRET = 'qa-browser-' + 'x'.repeat(40); process.env.TZ = 'Asia/Kolkata'; process.env.SEED_ON_EMPTY = 'true';
const { chromium, firefox, webkit } = createRequire(ROOT + 'tests/package.json')('playwright-core');
const SERVER = pathToFileURL(ROOT + 'server/').href;
const { default: mongoose } = await import(SERVER + 'node_modules/mongoose/index.js');
const { createApp, bootstrapData } = await import(SERVER + 'src/index.js');
await mongoose.connect(TEST_DB);
if (!mongoose.connection.name.endsWith('_test')) throw new Error('Refusing to wipe a database that is not a _test database');
await mongoose.connection.dropDatabase(); await bootstrapData(); // fresh sample data every run
const srv = createApp().listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const SHOTS = ROOT + 'qa/reports/screens/'; fs.mkdirSync(SHOTS, { recursive: true });
const AXE = fs.readFileSync(ROOT + 'qa/node_modules/axe-core/axe.min.js', 'utf8');

const out = []; let n = 0;
const T = (cat, feature, scenario, expected, actual, pass, sev = 'Medium', fix = '') => {
  const rec = { id: 'UI-' + String(++n).padStart(3, '0'), cat, feature, scenario, expected, actual: String(actual).slice(0, 260), status: pass === null ? 'BLOCKED' : pass ? 'PASS' : 'FAIL', sev: pass ? '' : sev, fix: pass ? '' : fix };
  out.push(rec); console.log(JSON.stringify(rec));
};
const PAGES = ['dashboard', 'members', 'branches', 'prereg', 'approvals', 'reception', 'accommodation', 'departments', 'longterm', 'visitors', 'reports', 'admin'];
async function signIn(p, user = 'admin') {
  await p.goto(base + '/'); await p.fill('input[autocomplete=username]', user); await p.fill('input[type=password]', 'Noormahal@123');
  await p.click('button:has-text("Sign in")'); await p.waitForSelector('#side nav', { timeout: 20000 });
}
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// a guest link to test the public page
const inviteTok = await (async () => {
  const lg = await (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'reception', password: 'Noormahal@123' }) })).json();
  const r = await (await fetch(base + '/api/visits', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + lg.token }, body: JSON.stringify({ guestName: 'QA Guest' }) })).json();
  return r.token;
})();

// ---------- responsive: phone / tablet / desktop, every page ----------
const b = await chromium.launch({ headless: true });
for (const [label, vp] of [['Phone 375×812', { width: 375, height: 812 }], ['Tablet 768×1024', { width: 768, height: 1024 }], ['Desktop 1366×900', { width: 1366, height: 900 }]]) {
  const ctx = await b.newContext({ viewport: vp, isMobile: vp.width < 800, hasTouch: vp.width < 800 }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await signIn(p);
  const bad = [], slow = [];
  for (const pg of PAGES) {
    const t0 = Date.now(); await p.goto(base + '/' + pg); await p.waitForSelector('main .ph', { timeout: 15000 }).catch(() => bad.push(pg + ' (no heading)'));
    const ms = Date.now() - t0; if (ms > 3000) slow.push(`${pg} ${ms}ms`);
    const o = await overflow(p); if (o > 1) bad.push(`${pg} +${o}px wide`);
    if (['dashboard', 'members', 'accommodation', 'visitors'].includes(pg)) await p.screenshot({ path: `${SHOTS}${label.split(' ')[0].toLowerCase()}-${pg}.png` });
  }
  T('Responsive', 'All 12 pages', `${label}: pages load, no sideways scrolling`, 'no horizontal overflow, heading shown', bad.length ? bad.join('; ') : 'all 12 pages OK', !bad.length, 'Medium', 'Fix the overflowing layout (tables/forms) at this width');
  T('Error handling', 'JavaScript errors', `${label}: browser errors while visiting all pages`, '0 errors', errs.length ? errs.slice(0, 3).join(' | ') : '0', !errs.length, 'High', 'Fix the script error');
  T('Performance', 'Page navigation', `${label}: each page shows within 3 s (local)`, '< 3000 ms', slow.length ? slow.join(', ') : 'all < 3 s', !slow.length, 'Low');
  // guest page on this device
  const gp = await ctx.newPage(); await gp.goto(base + '/guest/' + inviteTok); await gp.waitForSelector('form, input', { timeout: 15000 }).catch(() => {});
  const go = await overflow(gp); await gp.screenshot({ path: `${SHOTS}${label.split(' ')[0].toLowerCase()}-guest-page.png`, fullPage: true });
  T('Responsive', 'Guest registration page', `${label}: public guest form fits the screen`, 'no horizontal overflow', go > 1 ? `+${go}px` : 'fits', go <= 1, 'High', 'Guests use phones — fix the layout');
  await ctx.close();
}

// ---------- phone: navigation menu usable ----------
{
  const ctx = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); await signIn(p);
  const navVisible = await p.locator('#side nav').isVisible();
  const toggle = p.locator('button[aria-label*="menu" i], .burger, #menuBtn, button.menu').first();
  const hasToggle = await toggle.count() > 0;
  T('Responsive', 'Phone navigation', 'menu reachable on a 375 px phone', 'sidebar visible or a menu button', navVisible ? 'sidebar visible' : hasToggle ? 'menu button present' : 'no menu found', navVisible || hasToggle, 'High');
  await ctx.close();
}

// ---------- cross-browser ----------
for (const [name, bt] of [['Chromium (Chrome/Edge)', chromium], ['Firefox', firefox], ['WebKit (Safari)', webkit]]) {
  let br; try { br = await bt.launch({ headless: true }); } catch (e) { T('Cross-browser', name, 'launch browser', 'launches', e.message.split('\n')[0], null); continue; }
  const p = await (await br.newContext({ viewport: { width: 1280, height: 850 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  try {
    await signIn(p);
    const fails = [];
    for (const pg of ['dashboard', 'members', 'prereg', 'accommodation', 'visitors', 'reports']) { await p.goto(base + '/' + pg); if (!(await p.waitForSelector('main .ph', { timeout: 15000 }).then(() => 1).catch(() => 0))) fails.push(pg); }
    await p.goto(base + '/members'); await p.waitForSelector('main .ph');
    const rows = await p.locator('main table tbody tr').count();
    await p.goto(base + '/guest/' + inviteTok); const guestOk = await p.waitForSelector('input', { timeout: 15000 }).then(() => 1).catch(() => 0);
    await p.screenshot({ path: `${SHOTS}browser-${name.split(' ')[0].toLowerCase()}-guest.png` });
    T('Cross-browser', name, 'sign in, open 6 main pages, member table, guest page', 'all work, 0 JS errors', `pages failed: ${fails.join(',') || 'none'}; member rows ${rows}; guest page ${guestOk ? 'ok' : 'FAILED'}; JS errors ${errs.length}${errs[0] ? ' (' + errs[0].slice(0, 80) + ')' : ''}`, !fails.length && rows > 0 && guestOk && !errs.length, 'High', 'Fix browser-specific issue');
  } catch (e) { T('Cross-browser', name, 'sign in and browse', 'works', 'error: ' + e.message.split('\n')[0], false, 'High'); }
  await br.close();
}

// ---------- accessibility (axe-core, WCAG 2.1 A/AA) ----------
{
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, bypassCSP: true }) /* test browser only: lets axe-core be injected */; const p = await ctx.newPage();
  const axe = async label => {
    await p.addScriptTag({ content: AXE });
    const r = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help })));
    const serious = r.filter(v => ['critical', 'serious'].includes(v.impact));
    T('Accessibility', label, `axe-core WCAG 2.1 AA scan: ${label}`, '0 critical/serious violations', r.length ? r.map(v => `${v.impact}: ${v.id} ×${v.n}`).join('; ') : 'no violations', !serious.length, label.startsWith('Guest') && serious.length ? 'High' : 'Medium' /* guests use the public page; the others are staff screens */, serious.map(v => v.help).join(' / '));
  };
  await p.goto(base + '/'); await p.waitForSelector('input[autocomplete=username]'); await axe('Login page');
  // keyboard: Tab reaches the username field and Enter submits
  await p.keyboard.press('Tab'); const focused = await p.evaluate(() => document.activeElement && (document.activeElement.getAttribute('autocomplete') || document.activeElement.tagName));
  T('Accessibility', 'Keyboard', 'Tab from page start lands on a form field / control', 'focusable control', focused, !!focused && focused !== 'BODY', 'Medium');
  await p.fill('input[autocomplete=username]', 'admin'); await p.fill('input[type=password]', 'Noormahal@123'); await p.press('input[type=password]', 'Enter');
  const entered = await p.waitForSelector('#side nav', { timeout: 15000 }).then(() => true).catch(() => false);
  T('Accessibility', 'Keyboard', 'Enter key submits the sign-in form', 'signed in', entered ? 'signed in' : 'not signed in', entered, 'Medium');
  for (const pg of ['dashboard', 'members', 'visitors']) { await p.goto(base + '/' + pg); await p.waitForSelector('main .ph'); await axe(pg[0].toUpperCase() + pg.slice(1) + ' page'); }
  await p.goto(base + '/guest/' + inviteTok); await p.waitForSelector('input'); await axe('Guest registration page');
  await ctx.close();
}

// ---------- UI error handling ----------
{
  const p = await (await b.newContext()).newPage();
  await p.goto(base + '/'); await p.fill('input[autocomplete=username]', 'admin'); await p.fill('input[type=password]', 'wrong'); await p.click('button:has-text("Sign in")');
  const msg = await p.waitForSelector('text=Wrong username or password', { timeout: 10000 }).then(() => true).catch(() => false);
  T('Error handling', 'Login screen', 'wrong password shows a clear message', 'message shown', msg ? 'shown' : 'not shown', msg, 'Medium');
  await p.goto(base + '/guest/not-a-valid-token-123456'); const gm = await p.waitForSelector('text=/not valid/i', { timeout: 10000 }).then(() => true).catch(() => false);
  T('Error handling', 'Guest page', 'invalid guest link shows a friendly message', 'message shown', gm ? 'shown' : 'not shown', gm, 'Medium');
  await p.goto(base + '/no-such-page'); const redirected = await p.waitForURL(/dashboard|\/$/, { timeout: 8000 }).then(() => true).catch(() => false) || await p.locator('input[autocomplete=username]').count() > 0;
  T('Error handling', 'Unknown address', 'unknown page address', 'redirects to dashboard / sign-in', p.url().replace(base, ''), redirected, 'Low');
}

await b.close();
console.log('SUMMARY', JSON.stringify({ total: out.length, pass: out.filter(r => r.status === 'PASS').length, fail: out.filter(r => r.status === 'FAIL').length, blocked: out.filter(r => r.status === 'BLOCKED').length }));
srv.close(); await mongoose.disconnect(); process.exit(0);
