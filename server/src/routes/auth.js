import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/index.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { HttpError, fail, log } from '../lib/core.js';
import { clientIp, loginBlocked, loginFailed, loginOk, isProd, demoPassword, passwordProblem } from '../lib/security.js';
import { isDemo } from '../lib/config.js';

const r = Router();

r.post('/login', async (req, res) => {
  const username = String((req.body || {}).username || '').trim().toLowerCase(), password = String((req.body || {}).password || '');
  const ip = clientIp(req), wait = await loginBlocked(ip, username);
  if (wait) throw new HttpError(429, `Too many failed sign-in attempts. Please try again in ${wait} minute${wait > 1 ? 's' : ''}.`);
  const u = username && await User.findOne({ username });
  if (!u || !u.passwordHash || !(await bcrypt.compare(password, u.passwordHash))) {
    await loginFailed(ip, username); console.warn(`Failed sign-in for "${username}" from ${ip}`);
    throw new HttpError(401, 'Wrong username or password.');
  }
  await loginOk(ip, username);
  /* on the live system the well-known demo password is only accepted once, for the first super admin, who must replace it at once;
     any other account still on it (e.g. a leftover sample account) is refused, or whoever signs in first could take it over */
  if (isProd() && !isDemo() && password === demoPassword()) {
    if (u.username !== 'admin') { await log({ name: 'Security' }, `Refused sign-in to ${u.username}: still on the demo password`); throw new HttpError(403, 'This account still has the demo password and is disabled. Ask the super admin to set a new password for it.'); }
    if (!u.mustChangePassword) { u.mustChangePassword = true; await u.save(); }
  }
  res.json({ token: signToken(u), mustChangePassword: !!u.mustChangePassword });
});

r.use(authenticate);

r.get('/me', (req, res) => { const { pages, _id, ...u } = req.user; res.json(u); });

r.post('/password', async (req, res) => {
  const { current = '', next = '' } = req.body || {};
  const bad = passwordProblem(next); if (bad) fail(bad);
  if (String(next) === String(current)) fail('Choose a password different from the current one.');
  const u = await User.findById(req.user.id);
  if (!(await bcrypt.compare(String(current), u.passwordHash || ''))) fail('The current password is not correct.');
  u.passwordHash = await bcrypt.hash(String(next), 10); u.mustChangePassword = false; await u.save();
  await log(req.user, 'Changed own password');
  res.json({ ok: true });
});

export default r;
