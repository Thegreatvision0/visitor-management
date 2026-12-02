/* Production hardening: security headers, client IP behind Cloudflare Tunnel, sign-in rate limiting, start-up checks. */
import { LoginFail } from '../models/index.js';
import os from 'node:os';

export const isProd = () => process.env.NODE_ENV === 'production';
const isLoopback = ip => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

/** Real client IP. Cloudflare Tunnel (cloudflared) runs on this machine and connects from loopback, adding
    CF-Connecting-IP; that header is trusted only from loopback, so office users cannot spoof it. */
export function clientIp(req) {
  /* on Vercel every request arrives from Vercel's proxy, which sets the visitor's address in x-real-ip */
  if (process.env.VERCEL && req.headers['x-real-ip']) return String(req.headers['x-real-ip']);
  const raw = req.socket.remoteAddress || '';
  const cf = req.headers['cf-connecting-ip'];
  return isLoopback(raw) && cf ? String(cf) : raw.replace('::ffff:', '');
}
/** True when the browser reached us over HTTPS through the tunnel. */
const viaHttps = req => isLoopback(req.socket.remoteAddress || '') && req.headers['x-forwarded-proto'] === 'https';

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "media-src 'self' blob:", "connect-src 'self'", "font-src 'self'", "manifest-src 'self'",
    "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"
  ].join('; '));
  if (viaHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
}

/* ---- sign-in rate limiting ----
   8 failed attempts for the same username from the same IP, or 30 failures from one IP,
   within 15 minutes → that IP must wait. A successful sign-in clears the username's counter.
   One server process keeps the counters in memory; on Vercel several instances run at once,
   so the counters live in MongoDB (LoginFail, removed automatically after 15 minutes). */
const WINDOW = 15 * 60 * 1000, PER_USER = 8, PER_IP = 30;
const shared = () => !!process.env.VERCEL || process.env.LOGIN_LIMIT_STORE === 'db';
const fails = new Map(); // key → [timestamps]
const recent = key => { const now = Date.now(), l = (fails.get(key) || []).filter(t => now - t < WINDOW); fails.set(key, l); return l; };
const times = async key => shared() ? (await LoginFail.find({ key, at: { $gt: new Date(Date.now() - WINDOW) } }, { at: 1 }).lean()).map(f => +f.at) : recent(key);
export async function loginBlocked(ip, username) {
  const a = await times(ip + '|' + username), b = await times(ip);
  if (a.length < PER_USER && b.length < PER_IP) return 0;
  const first = Math.min(...(a.length >= PER_USER ? a : b));
  return Math.max(1, Math.ceil((first + WINDOW - Date.now()) / 60000)); // minutes to wait
}
export async function loginFailed(ip, username) {
  if (shared()) await LoginFail.insertMany([{ key: ip + '|' + username }, { key: ip }]);
  else { recent(ip + '|' + username).push(Date.now()); recent(ip).push(Date.now()); }
}
export async function loginOk(ip, username) { if (shared()) await LoginFail.deleteMany({ key: ip + '|' + username }); else fails.delete(ip + '|' + username); }
setInterval(() => { for (const k of fails.keys()) if (!recent(k).length) fails.delete(k); }, WINDOW).unref();

/** The well-known demo password must never stay in use on a live system. */
export const demoPassword = () => process.env.SEED_PASSWORD || 'Noormahal@123';

/* passwords people pick first and attackers try first */
const COMMON = new Set(['12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', 'password', 'password1', 'password123', 'passw0rd',
  'qwerty123', 'qwertyuiop', 'abc12345', 'abcd1234', 'admin123', 'admin1234', 'welcome1', 'welcome123', 'iloveyou1', 'india123', 'noormahal', 'noormahal123', 'nurmahal123', 'djjs1234']);
/** Why a new password is not acceptable ('' = fine): 8+ characters, a letter and a digit, not a common one, not the demo password on a live system. */
export function passwordProblem(pw) {
  const p = String(pw || '');
  if (p.length < 8) return 'The password must have at least 8 characters.';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'The password must contain at least one letter and one number.';
  if (COMMON.has(p.toLowerCase())) return 'This password is too common — choose another.';
  if (isProd() && p === demoPassword()) return 'This is the demo password — choose your own.';
  return '';
}

/** Unsafe production settings, as messages (empty = fine). */
export function productionProblems() {
  if (!isProd()) return [];
  const problems = [];
  const s = process.env.JWT_SECRET || '';
  if (s.length < 32 || /change-me/i.test(s)) problems.push('JWT_SECRET must be a long random string (32+ characters).');
  if (process.env.SEED_ON_EMPTY !== 'false' && process.env.DEMO_MODE !== 'true') problems.push('Set SEED_ON_EMPTY=false so sample data is never loaded into the live database.');
  return problems;
}
/** Refuse to start in production with an unsafe configuration (own server). Vercel: see vercel.js. */
export function productionChecks() {
  const problems = productionProblems();
  if (problems.length) { console.error('Refusing to start in production:\n - ' + problems.join('\n - ')); process.exit(1); }
}

/** Addresses office users can open, e.g. http://10.40.40.63:5000 */
export function lanUrls(port) {
  return Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254'))
    .map(a => `http://${a.address}:${port}`);
}

/** Simple sliding-window limiter for public endpoints: true when `key` exceeded `max` hits in `windowMs`. */
const hits = new Map();
export function rateLimited(key, max, windowMs) {
  const now = Date.now(), l = (hits.get(key) || []).filter(t => now - t < windowMs);
  l.push(now); hits.set(key, l);
  return l.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, l] of hits) if (!l.some(t => now - t < 3600000)) hits.delete(k); }, 3600000).unref();
