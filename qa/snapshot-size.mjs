// Prints the size of each part of the admin snapshot in the local test database (after a load-test run).
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/');
process.env.JWT_SECRET = 'x'.repeat(40); process.env.TZ = 'Asia/Kolkata';
const S = pathToFileURL(ROOT + 'server/').href;
const { default: mongoose } = await import(S + 'node_modules/mongoose/index.js');
const { snapshot } = await import(S + 'src/services/data.js');
await mongoose.connect('mongodb://127.0.0.1:27017/visitormanagment_test');
const user = { id: 'u1', role: 'superadmin', pages: { mobiles: 'v', visitors: 'e', dashboard: 'e' }, vcaps: ['all'] };
const t0 = Date.now(), s = await snapshot(user), ms = Date.now() - t0;
const kb = v => Math.round(JSON.stringify(v ?? null).length / 1024);
console.log('total', kb(s), 'KB in', ms, 'ms; partial', s.partial);
for (const [k, v] of Object.entries(s).sort((a, b) => kb(b[1]) - kb(a[1])).slice(0, 10)) console.log(k.padEnd(14), String(kb(v)).padStart(6), 'KB', Array.isArray(v) ? v.length + ' items' : typeof v === 'object' && v ? Object.keys(v).length + ' keys' : '');
const r = s.regs.filter(g => !g.trimmed)[0], m = s.members[0];
console.log('one open request', JSON.stringify(r).length, 'B; one member', JSON.stringify(m).length, 'B; trimmed', s.regs.filter(g => g.trimmed).length, 'of', s.regs.length);
await mongoose.disconnect();
