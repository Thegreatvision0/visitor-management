/* Whole-database operations: snapshot for the browser, backup export / import, sample reset, demo users. */
import bcrypt from 'bcryptjs';
import { DATA_MODELS, Attendance, AuditLog, Settings, User, Registration, Member, Allocation, Duty, Branch, Department } from '../models/index.js';
import { getSettings, syncCounters, out, fail, getRev, dataToolsOn } from '../lib/core.js';
import { defaultLists, resolveRoles, resolveVisitCaps, STATES_DEF, OFFICES_DEF, maskMobile } from '../../../shared/constants.js';
import { scopeRegIds } from './domain.js';
import { branchFamily, notificationsFor } from './notify.js';
import { DEMO_USERS, DEMO_EXTRA_USERS } from './sample.js';
import { isDemo, features, feature } from '../lib/config.js';
import { personName, placeName, cleanText } from '../../../shared/text.js';
import { today, addDays } from '../../../shared/dates.js';

const strip = list => list.map(out);
const toDocs = list => (list || []).map(({ id, ...rest }) => ({ _id: id, ...rest }));
const attMap = rows => { const m = {}; rows.forEach(a => { m[a.date + '|' + a.regId] = { status: a.status, deptId: a.deptId || null }; }); return m; };
const publicUser = u => ({ id: u._id, name: u.name, username: u.username, role: u.role, branchId: u.branchId || '', deptId: u.deptId || '', visitCaps: u.visitCaps || [] });

/** Everything the signed-in user may see, in the shape the React app works with. */
export async function snapshot(user) {
  const ids = await scopeRegIds(user);
  /* Up to SNAPSHOT_FULL_LIMIT members (default 5,000) the browser gets every member and request it may see.
     Above that (load test: 3 lakh members = 90 MB per sign-in) it gets a WORKING SET — open requests, those ended in the last
     3 days, their members — plus counts and daily arrivals; lists, search, member details and reports then ask the server (routes/lookup.js). */
  const fam = user.role === 'coordinator' ? await branchFamily(user.branchId) : null;
  const memberScope = fam ? { branchId: { $in: fam } } : {};
  const partial = user.role !== 'supervisor' && (fam ? await Member.countDocuments(memberScope) : await Member.estimatedDocumentCount()) > fullLimit();
  let regs, members, ws = null, byReg = ids ? { regId: { $in: ids } } : {};
  if (partial) {
    /* everyone with the same scope gets the same working set until the data changes: built once, shared (also by sign-ins arriving together) */
    const rev0 = await getRev();
    ws = await sharedWorkingSet(rev0, ids);
    ({ regs, members } = ws);
  } else {
    regs = await Registration.find(ids ? { _id: { $in: ids } } : {}).lean();
    if (user.role === 'coordinator') members = await Member.find({ $or: [{ branchId: { $in: fam } }, { _id: { $in: regs.map(r => r.memberId) } }] }).lean();
    else if (user.role === 'supervisor') members = await Member.find({ _id: { $in: regs.map(r => r.memberId) } }).lean();
    else members = await Member.find().lean();
  }
  const counts = partial ? await scopeCounts(memberScope, ids, await getRev()) : undefined;
  /* independent queries run together: on a hosted database every round trip costs time */
  const showLog = !['coordinator', 'supervisor'].includes(user.role);
  const none = Promise.resolve(null);
  const [allocs0, duties0, att0, branches, depts, sites, buildings, rooms, beds, s, logRows, userRows, family, visits, notifications, rev] = await Promise.all([
    ws ? none : Allocation.find(byReg).lean(), ws ? none : Duty.find(byReg).lean(), ws ? none : Attendance.find(byReg).lean(),
    Branch.find().lean(), Department.find().lean(),
    DATA_MODELS.sites.find().lean(), DATA_MODELS.buildings.find().lean(), DATA_MODELS.rooms.find().lean(), DATA_MODELS.beds.find().lean(),
    getSettings(),
    showLog ? AuditLog.find().sort({ at: -1, _id: -1 }).limit(user.role === 'superadmin' ? 200 : 8).lean() : [],
    user.role === 'superadmin' ? User.find().lean() : [],
    user.role === 'coordinator' ? branchFamily(user.branchId) : null,
    visitsFor(user), notificationsFor(user), getRev()
  ]);
  const allocs = ws ? ws.allocs : strip(allocs0), duties = ws ? ws.duties : strip(duties0), att = ws ? ws.att : attMap(att0);
  /* roles without "See mobile numbers" get 98XXXXX280; Reveal (logged) shows one member's numbers */
  members = maskMembers(user, members);
  return {
    regs: ws ? regs : strip(regs), members: ws ? members : strip(members), allocs, duties, att,
    branches: strip(branches), depts: strip(depts), sites: strip(sites), buildings: strip(buildings), rooms: strip(rooms), beds: strip(beds),
    lists: s.lists, tomb: s.tomb || {}, roles: resolveRoles(s.perms), log: logRows.map(({ _id, ...l }) => l), users: userRows.map(publicUser),
    myPages: user.pages, vcaps: user.vcaps || [], // this user's effective page access and guest visit permissions
    visitCaps: user.role === 'superadmin' ? resolveVisitCaps(s.visitCaps) : undefined,
    family, visits,
    publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''), // address guests use for registration links
    notifications, rev,
    dataTools: user.role === 'superadmin' ? dataToolsOn(s) : undefined,
    partial, counts, // working-set mode for large databases (see above)
    demo: isDemo(), features: features() // DEMO ribbon and feature switches
  };
}

/** Members above which the snapshot switches to the working set. */
export const fullLimit = () => Number(process.env.SNAPSHOT_FULL_LIMIT) || 5000;
/** Requests still in play: open, waiting on an extension, or ended in the last 3 days (the dashboard trend comes from daily counts). */
export const workingSet = () => { const cut = addDays(today(), -3); return { $or: [{ status: { $in: ['Draft', 'Submitted', 'Approved', 'Checked In'] } }, { 'exts.status': 'Pending' }, { departure: { $gte: cut } }, { approvedTo: { $gte: cut } }, { actualOut: { $gte: cut } }] }; };
/* The working set, light (Vercel caps a response at 4.5 MB): no photos, and requests keep only their last history line
   (submission time kept); opening a member or a request fetches the full record (routes/lookup.js).
   Cached per data revision + scope, so concurrent sign-ins share one build; any change makes a new revision. */
const wsCache = new Map();
const trimReg = g => { const h = g.history || []; if (h.length < 2) return g; const sub = g.submittedOn || (h.filter(x => /submitted|sent for approval|back to pending/i.test(x.text)).pop() || {}).at; return { ...g, ...(sub ? { submittedOn: sub } : {}), history: h.slice(-1), trimmed: true }; };
function sharedWorkingSet(rev, ids) {
  const key = rev + '|' + today() + '|' + (ids ? ids.join(',') : 'all');
  const hit = wsCache.get(key);
  if (!hit || Date.now() - hit.at > 60000) { // and never older than a minute
    if (wsCache.size > 20) wsCache.clear();
    const build = (async () => {
      const regs = await Registration.find({ $and: [workingSet(), ...(ids ? [{ _id: { $in: ids } }] : [])] }).lean();
      const byReg = { regId: { $in: regs.map(r => r._id) } };
      const [members, allocs, duties, att] = await Promise.all([Member.find({ _id: { $in: [...new Set(regs.map(r => r.memberId))] } }).lean(), Allocation.find(byReg).lean(), Duty.find(byReg).lean(), Attendance.find(byReg).lean()]);
      return { regs: strip(regs.map(trimReg)), members: strip(members.map(({ photo, ...m }) => (photo ? { ...m, hasPhoto: true } : m))), allocs: strip(allocs), duties: strip(duties), att: attMap(att) };
    })();
    build.catch(() => wsCache.delete(key));
    wsCache.set(key, { at: Date.now(), build });
  }
  return wsCache.get(key).build;
}
/** Roles without "See mobile numbers" get 98XXXXX280; Reveal (logged) shows one member's numbers. */
export const maskMembers = (user, list) => feature('maskMobiles') && !user.pages.mobiles ? list.map(m => ({ ...m, mobile: maskMobile(m.mobile), emPhone: maskMobile(m.emPhone), masked: true })) : list;
/** Totals the browser cannot count itself in working-set mode (Dashboard, Member Master, Branches, Admin). */
const countCache = new Map(); // same data revision + same scope → same totals (recounted after any change)
async function scopeCounts(memberScope, ids, rev) {
  const key = rev + '|' + JSON.stringify(memberScope) + '|' + (ids ? ids.length : 'all');
  if (countCache.has(key)) return countCache.get(key);
  if (countCache.size > 50) countCache.clear();
  const value = await countNow(memberScope, ids); countCache.set(key, value); return value;
}
async function countNow(memberScope, ids) {
  const since = addDays(today(), -31), scoped = ids ? { _id: { $in: ids } } : {};
  const perDay = field => Registration.aggregate([{ $match: { ...scoped, [field]: { $gte: since } } }, { $group: { _id: { $substrBytes: ['$' + field, 0, 10] }, n: { $sum: 1 } } }]);
  const [members, archived, regs, byBranch, ins, outs] = await Promise.all([
    Member.countDocuments({ ...memberScope, archived: null }), Member.countDocuments({ ...memberScope, archived: { $ne: null } }),
    Registration.countDocuments(ids ? { _id: { $in: ids } } : {}),
    Member.aggregate([{ $match: { ...memberScope, archived: null } }, { $group: { _id: '$branchId', n: { $sum: 1 } } }]),
    perDay('actualIn'), perDay('actualOut')
  ]);
  const byDay = rows => Object.fromEntries(rows.map(x => [x._id, x.n]));
  return { members, archived, regs, membersByBranch: Object.fromEntries(byBranch.map(b => [b._id, b.n])), arrivals: byDay(ins), departures: byDay(outs) }; // arrivals / departures per day, last 31 days
}

/** Guest visits this user may see. The guest link (token) only goes to the host and management. */
async function visitsFor(user) {
  if (!user.pages.visitors) return [];
  /* 'all' (and Main Office / gate) see every visit; an in-charge sees their department's; everyone sees the guests they invited */
  const c = user.vcaps || [], all = ['all', 'office', 'gate'].some(x => c.includes(x));
  const q = all ? {} : c.includes('incharge') && user.deptId ? { $or: [{ deptId: user.deptId }, { hostId: user.id }] } : { hostId: user.id };
  const mgmt = ['superadmin', 'manager'].includes(user.role);
  return (await DATA_MODELS.visits.find(q).sort({ date: -1, time: -1 }).limit(2000).lean())
    .map(({ _id, token, ...v }) => ({ id: _id, ...v, token: mgmt || v.hostId === user.id ? token : undefined }));
}

/** Full backup in the prototype's JSON format (v: 1), so old browser backups and new ones are interchangeable. */
export async function exportAll() {
  const D = { v: 1 };
  for (const [k, M] of Object.entries(DATA_MODELS)) D[k] = strip(await M.find().lean());
  D.att = attMap(await Attendance.find().lean());
  const s = await getSettings();
  Object.assign(D, { lists: s.lists, perms: s.perms, tomb: s.tomb || {} });
  D.log = (await AuditLog.find().sort({ at: -1, _id: -1 }).limit(200).lean()).map(({ _id, ...l }) => l);
  D.users = (await User.find().lean()).map(publicUser); // no password hashes
  return D;
}

/** Replace all sewadar data with `D` (backup format). Sign-in users are kept; links to removed branches / departments are cleared. */
export async function replaceAll(D) {
  if (!D || D.v !== 1 || !Array.isArray(D.members) || !Array.isArray(D.regs) || !Array.isArray(D.beds) || !Array.isArray(D.branches)) fail('Not a valid backup file.');
  for (const [k, M] of Object.entries(DATA_MODELS)) { await M.deleteMany({}); const docs = toDocs(D[k]); if (docs.length) await M.insertMany(docs); }
  await Attendance.deleteMany({});
  const att = Object.entries(D.att || {}).map(([key, v]) => { const [date, regId] = key.split('|'); return { date, regId, status: v.status, deptId: v.deptId || null }; });
  if (att.length) await Attendance.insertMany(att);
  await AuditLog.deleteMany({});
  if (Array.isArray(D.log) && D.log.length) await AuditLog.insertMany(D.log.slice(0, 200).map(l => ({ at: l.at, by: l.by, text: l.text })));
  /* lists: fill anything an older file lacks, and keep every state a branch uses */
  const lists = D.lists && D.lists.states ? D.lists : defaultLists();
  (D.branches || []).forEach(b => { if (b.state && !lists.states.includes(b.state)) lists.states.push(b.state); });
  const keep = await Settings.findById('app').lean(); // the go-live switch is not part of the data
  await Settings.replaceOne({ _id: 'app' }, { _id: 'app', lists, perms: D.perms || null, tomb: D.tomb || {}, dataTools: keep ? keep.dataTools : null }, { upsert: true });
  const brIds = new Set((D.branches || []).map(b => b.id)), dpIds = new Set((D.depts || []).map(x => x.id));
  for (const u of await User.find()) {
    let ch = false;
    if (u.branchId && !brIds.has(u.branchId)) { u.branchId = ''; ch = true; }
    if (u.deptId && !dpIds.has(u.deptId)) { u.deptId = ''; ch = true; }
    if (ch) await u.save();
  }
  await ensureAllStates();
  await syncCounters();
}

/** Add any Indian state / UT missing from the saved states list (kept in front of 'Other'). */
export async function ensureAllStates() {
  const s = await getSettings(), cur = s.lists.states.slice();
  if (!s.lists.offices || !s.lists.offices.length) await Settings.updateOne({ _id: 'app' }, { $set: { 'lists.offices': OFFICES_DEF.slice() } }); // meeting offices for guest visits
  const missing = STATES_DEF.filter(x => !cur.includes(x));
  if (!missing.length) return;
  const i = cur.indexOf('Other'), next = i >= 0 ? [...cur.slice(0, i), ...missing.filter(x => x !== 'Other'), ...cur.slice(i)] : [...cur, ...missing];
  await Settings.updateOne({ _id: 'app' }, { $set: { 'lists.states': next } });
}

/** Create the demo sign-in accounts when no user exists yet. */
export async function ensureDemoUsers() {
  if (await User.countDocuments()) return false;
  const hash = await bcrypt.hash(process.env.SEED_PASSWORD || 'Noormahal@123', 10);
  /* a live system gets only the first super admin (who must change the password at first sign-in); the other sample accounts are for demos and development */
  const live = process.env.NODE_ENV === 'production' && !isDemo();
  for (const u of isDemo() ? DEMO_USERS.concat(DEMO_EXTRA_USERS) : live ? DEMO_USERS.filter(x => x.username === 'admin') : DEMO_USERS) {
    const br = u.branchName ? await Branch.findOne({ name: u.branchName }).lean() : null;
    const dp = u.deptName ? await Department.findOne({ name: u.deptName }).lean() : null;
    await User.create({ _id: u.id, name: u.name, username: u.username, passwordHash: hash, role: u.role, branchId: br ? br._id : '', deptId: dp ? dp._id : '' });
  }
  await syncCounters();
  return true;
}

/** One-off clean-up of existing records (Admin → Data clean-up): the same rules new entries get when saved. */
export async function normalizeAll() {
  const n = { members: 0, branches: 0, users: 0, departments: 0 };
  const tidy = async (Model, key, fields) => {
    for (const d of await Model.find()) {
      let ch = false;
      for (const [f, fn] of fields) { if (d[f] == null) continue; const x = fn(d[f]); if (x !== d[f]) { d[f] = x; ch = true; } }
      if (ch) { await d.save(); n[key]++; }
    }
  };
  await tidy(Member, 'members', [['name', personName], ['emName', personName], ['district', placeName], ['address', cleanText]]);
  await tidy(Branch, 'branches', [['name', cleanText], ['district', placeName], ['coordinator', personName], ['address', cleanText]]);
  await tidy(User, 'users', [['name', personName]]);
  await tidy(Department, 'departments', [['name', cleanText], ['supervisor', personName]]);
  return { ...n, total: n.members + n.branches + n.users + n.departments };
}

export const isEmpty = async () => !(await Member.exists({})) && !(await Branch.exists({})) && !(await DATA_MODELS.beds.exists({}));
