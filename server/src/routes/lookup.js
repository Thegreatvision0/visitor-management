/* Server-side lists for large databases (snapshot in working-set mode, see services/data.js):
   member search with paging, one member's full record, requests in a date range (reports), one request by id.
   Same scope rules as the snapshot: coordinators see their branch family, department heads their department's members,
   mobile numbers masked for roles without "See mobile numbers". */
import { Router } from 'express';
import { Member, Registration, Allocation, Duty, Attendance } from '../models/index.js';
import { need } from '../middleware/auth.js';
import { out, fail, notFound, forbidden } from '../lib/core.js';
import { scopeRegIds, getReg, assertRegScope } from '../services/domain.js';
import { branchFamily } from '../services/notify.js';
import { maskMembers } from '../services/data.js';

const r = Router();
const strip = list => list.map(out);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const attRows = rows => Object.fromEntries(rows.map(a => [a.date + '|' + a.regId, { status: a.status, deptId: a.deptId || null }]));
/** Members this user may look up: a Mongo filter, or null for everyone. */
async function memberScope(user) {
  if (user.role === 'coordinator') return { branchId: { $in: await branchFamily(user.branchId) } };
  if (user.role === 'supervisor') { const ids = await scopeRegIds(user); return { _id: { $in: (await Registration.find({ _id: { $in: ids } }, { memberId: 1 }).lean()).map(g => g.memberId) } }; }
  return null;
}
/** Requests (scoped) of these members, with their allocations, duties and attendance — what the browser needs to show them. */
async function around(user, memberIds, regFilter = {}) {
  const ids = await scopeRegIds(user);
  const regs = await Registration.find({ ...regFilter, memberId: { $in: memberIds }, ...(ids ? { _id: { $in: ids } } : {}) }).lean();
  const byReg = { regId: { $in: regs.map(g => g._id) } };
  const [allocs, duties, att] = await Promise.all([Allocation.find(byReg).lean(), Duty.find(byReg).lean(), Attendance.find(byReg).lean()]);
  return { regs: strip(regs), allocs: strip(allocs), duties: strip(duties), att: attRows(att) };
}
const LOOKUP = need(['members', 'prereg', 'reception', 'approvals', 'dashboard', 'branches', 'reports'], 'v');

/** GET /api/members/search?q=&state=&branch=&type=&status=Resident|Not arrived|Departed&view=archived&page=1&size=50&sort=name|id|new */
r.get('/members/search', LOOKUP, async (req, res) => {
  const { q = '', state = '', branch = '', type = '', status = '', view = '', sort = 'name' } = req.query;
  const size = Math.min(100, Math.max(1, Number(req.query.size) || 50)), page = Math.max(1, Number(req.query.page) || 1);
  const scope = await memberScope(req.user), and = [view === 'archived' ? { archived: { $ne: null } } : { archived: null }];
  if (scope) and.push(scope);
  const t = String(q).trim();
  if (t) {
    const digits = t.replace(/\D/g, '');
    and.push({ $or: [{ _id: new RegExp('^' + esc(t.toUpperCase())) }, { name: new RegExp(esc(t), 'i') }, ...(digits.length >= 3 ? [{ mobile: new RegExp(esc(digits)) }] : [])] });
  }
  if (state) and.push({ state: String(state) });
  if (branch) and.push({ branchId: String(branch) });
  if (type) and.push({ type: String(type) });
  /* the same three states as the Status column (residency): checked in now, checked out, or not arrived yet */
  if (status === 'Resident') and.push({ _id: { $in: await Registration.distinct('memberId', { status: 'Checked In' }) } });
  else if (status === 'Departed') and.push({ _id: { $in: await Registration.distinct('memberId', { status: 'Checked Out', memberId: { $nin: await Registration.distinct('memberId', { status: 'Checked In' }) } }) } });
  else if (status === 'Not arrived') and.push({ _id: { $nin: await Registration.distinct('memberId', { status: { $in: ['Checked In', 'Checked Out'] } }) } });
  else if (status) fail('Unknown status filter.');
  const filter = { $and: and }, order = sort === 'id' ? { _id: 1 } : sort === 'new' ? { _id: -1 } : { name: 1, _id: 1 };
  const [total, rows] = await Promise.all([Member.countDocuments(filter), Member.find(filter).sort(order).skip((page - 1) * size).limit(size).lean()]);
  res.json({ total, page, size, rows: strip(maskMembers(req.user, rows)), ...(await around(req.user, rows.map(m => m._id))) });
});

/** GET /api/members/:id/details — the member, every request (in scope) and their allocations, duties, attendance. */
r.get('/members/:id/details', LOOKUP, async (req, res) => {
  const m = await Member.findById(req.params.id).lean(); if (!m) notFound('Member');
  const scope = await memberScope(req.user);
  if (scope && !(await Member.exists({ $and: [{ _id: m._id }, scope] }))) forbidden('This member is outside your branch or department.');
  res.json({ members: strip(maskMembers(req.user, [m])), ...(await around(req.user, [m._id])) });
});

/** GET /api/regs/range?from=YYYY-MM-DD&to=YYYY-MM-DD — requests whose stay touches the period (reports). */
r.get('/regs/range', need(['reports', 'dashboard'], 'v'), async (req, res) => {
  const D = /^\d{4}-\d{2}-\d{2}$/, from = String(req.query.from || ''), to = String(req.query.to || '');
  if (!D.test(from) || !D.test(to) || to < from) fail('Choose a valid period (from – to).');
  const ids = await scopeRegIds(req.user);
  const filter = { arrival: { $lte: to }, $or: [{ departure: { $gte: from } }, { approvedTo: { $gte: from } }, { actualOut: { $gte: from } }], ...(ids ? { _id: { $in: ids } } : {}) };
  const n = await Registration.countDocuments(filter);
  if (n > 30000) fail(`This period has ${n.toLocaleString('en-IN')} requests — choose a shorter period (at most 30,000).`);
  const regs = await Registration.find(filter).lean(), memberIds = [...new Set(regs.map(g => g.memberId))];
  const byReg = { regId: { $in: regs.map(g => g._id) } };
  const [members, allocs, duties] = await Promise.all([Member.find({ _id: { $in: memberIds } }).lean(), Allocation.find(byReg).lean(), Duty.find(byReg).lean()]);
  res.json({ regs: strip(regs), members: strip(maskMembers(req.user, members)), allocs: strip(allocs), duties: strip(duties) });
});

/** GET /api/regs/:id — one request (e.g. found by global search) with its member. */
r.get('/regs/:id', LOOKUP, async (req, res) => {
  const g = await getReg(req.params.id); await assertRegScope(req.user, g);
  const m = await Member.findById(g.memberId).lean();
  res.json({ members: m ? strip(maskMembers(req.user, [m])) : [], ...(await around(req.user, [g.memberId], { _id: g._id })) });
});

export default r;
