// Prints the exact elements behind axe-core accessibility violations (test database only).
import { createRequire } from 'node:module'; import { pathToFileURL, fileURLToPath } from 'node:url'; import fs from 'node:fs';
const ROOT = fileURLToPath(new URL('../', import.meta.url)).replace(/\\/g, '/');
process.env.PLAYWRIGHT_BROWSERS_PATH = ROOT + 'tests/.browsers'; process.env.JWT_SECRET = 'qa-' + 'x'.repeat(40); process.env.TZ = 'Asia/Kolkata';
const { chromium } = createRequire(ROOT + 'tests/package.json')('playwright-core');
const S = pathToFileURL(ROOT + 'server/').href; const { default: mongoose } = await import(S + 'node_modules/mongoose/index.js'); const { createApp } = await import(S + 'src/index.js');
await mongoose.connect('mongodb://127.0.0.1:27017/visitormanagment_test'); const srv = createApp().listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1366, height: 900 }, bypassCSP: true })).newPage();
await p.goto(base + '/'); await p.fill('input[autocomplete=username]', 'admin'); await p.fill('input[type=password]', 'Noormahal@123'); await p.click('button:has-text("Sign in")'); await p.waitForSelector('#side nav');
for (const pg of ['dashboard', 'members', 'visitors']) { await p.goto(base + '/' + pg); await p.waitForSelector('main .ph'); await p.addScriptTag({ content: fs.readFileSync(ROOT + 'qa/node_modules/axe-core/axe.min.js', 'utf8') });
  const v = await p.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map(v => ({ id: v.id, nodes: v.nodes.slice(0, 4).map(n => n.html.slice(0, 110) + ' :: ' + (n.any[0] ? n.any[0].message.slice(0, 110) : '')) })));
  console.log('== ' + pg); v.forEach(x => { console.log(' ' + x.id); x.nodes.forEach(n => console.log('    ' + n)); }); }
await b.close(); srv.close(); await mongoose.disconnect();
