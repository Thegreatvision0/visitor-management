// DEP-001: on Vercel in production with SEED_ON_EMPTY=true, an empty database must NOT be filled with sample data,
// and only the first admin is created. Runs the real Vercel handler against an empty in-memory database.
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import http from 'node:http';
const ROOT = fileURLToPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/');
const { MongoMemoryServer } = createRequire(ROOT + 'tests/package.json')('mongodb-memory-server');
const mongo = await MongoMemoryServer.create();
Object.assign(process.env, { VERCEL: '1', NODE_ENV: 'production', SEED_ON_EMPTY: 'true', MONGODB_URI: mongo.getUri(), JWT_SECRET: 'q'.repeat(48) });
const warns = []; const w = console.warn; console.warn = (...a) => { warns.push(a.join(' ')); w(...a); };
const { default: handler } = await import(pathToFileURL(ROOT + 'server/src/vercel.js').href);
const srv = http.createServer(handler).listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const health = await (await fetch(base + '/api/health')).json();
const { default: mongoose } = await import(pathToFileURL(ROOT + 'server/node_modules/mongoose/index.js').href);
const members = await mongoose.connection.db.collection('members').countDocuments();
const users = (await mongoose.connection.db.collection('users').find({}, { projection: { username: 1 } }).toArray()).map(u => u.username);
const res = { health, members, users, warned: warns.some(x => /SEED_ON_EMPTY/.test(x)) };
console.log(JSON.stringify(res));
console.log(health.ok && members === 0 && users.join() === 'admin' && res.warned ? 'PASS' : 'FAIL');
srv.close(); await mongoose.disconnect(); await mongo.stop(); process.exit(0);
