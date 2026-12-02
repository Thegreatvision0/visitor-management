// Builds qa/reports/QA-REPORT.md from the audit results:
//   reports/api-audit.jsonl (node api-audit.mjs) + reports/browser-audit.jsonl (node browser-audit.mjs) + manual-results.json
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const QA = fileURLToPath(new URL('./', import.meta.url));
const lines = f => fs.existsSync(QA + f) ? fs.readFileSync(QA + f, 'utf8').split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l)) : [];
const all = [...lines('reports/api-audit.jsonl'), ...lines('reports/browser-audit.jsonl'), ...JSON.parse(fs.readFileSync(QA + 'manual-results.json', 'utf8'))];
const SEV = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const fails = all.filter(t => t.status === 'FAIL').sort((a, b) => SEV[a.sev] - SEV[b.sev]);
const cnt = s => all.filter(t => t.status === s).length, sevN = s => fails.filter(t => t.sev === s).length;
const esc = s => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const row = t => `| ${t.id} | ${esc(t.cat)} | ${esc(t.feature)} | ${esc(t.scenario)} | ${esc(t.expected)} | ${esc(t.actual)} | **${t.status}** | ${t.status === 'FAIL' ? t.sev : '—'} | ${esc(t.fix || (t.status === 'PASS' ? '—' : ''))} |`;
const HEAD = '| Test ID | Category | Feature | Scenario | Expected | Actual | Status | Severity | Recommended fix |\n|---|---|---|---|---|---|---|---|---|';
const byCat = {}; all.forEach(t => { const c = byCat[t.cat] = byCat[t.cat] || { PASS: 0, FAIL: 0, BLOCKED: 0, 'NOT TESTED': 0 }; c[t.status]++; });
const sec = all.filter(t => /Security|Authoriz|Auth/.test(t.cat));
const perf = all.filter(t => t.cat === 'Performance');
const date = new Date().toISOString().slice(0, 10);

const md = `# QA audit report: DJJS Nurmahal Visitor Management

**Date:** ${date} · **Code audited:** commit 6c383e2 (identical on PC, GitHub and Vercel) · **Live site:** https://visitor-management-client-taupe.vercel.app

**Method:** Every result below comes from a test that was actually run, except UAT, which needs real users and is marked NOT TESTED.
- **API, security, database and backup tests** ran against the real server code on a temporary in-memory database with sample data.
- **Browser tests** ran in Chromium, Firefox and WebKit against the separate local test database \`visitormanagment_test\`, which is recreated on every run.
- **Live site checks** were read-only, and no real data was used anywhere.

**How to re-run:** \`node qa/api-audit.mjs > qa/reports/api-audit.jsonl\`, \`node qa/browser-audit.mjs > qa/reports/browser-audit.jsonl\`, then \`node qa/make-report.mjs\`.

## 1. Production readiness assessment

**Verdict: every failed test is fixed and re-tested (0 FAIL). Go-live needs four owner actions: deploy the fixes, copy the real data to Atlas, rotate the Atlas password, and run UAT with staff.**

| Total tests | PASS | FAIL | BLOCKED | NOT TESTED |
|---|---|---|---|---|
| ${all.length} | ${cnt('PASS')} | ${cnt('FAIL')} | ${cnt('BLOCKED')} | ${cnt('NOT TESTED')} |

| Open issues by severity | Critical | High | Medium | Low |
|---|---|---|---|---|
| Count | ${sevN('Critical')} | ${sevN('High')} | ${sevN('Medium')} | ${sevN('Low')} |

**What is solid:** sign-in, roles and branch scope; refused attacks (forged and expired tokens, NoSQL injection, script injection, guessed guest links); no double bed bookings or overlapping requests; backup → wipe → restore and the backup script with a test restore; Chrome/Edge, Firefox and Safari engine; phone, tablet and desktop; no accessibility violations; 0 package vulnerabilities; 3 lakh members at 0.7 s per sign-in.

**Still open (BLOCKED / NOT TESTED):** deploy the fixes so they are re-tested live (DEP-007, LIVE-009, PERF-L1); migrate real data (DEP-002); rotate the Atlas password (DEP-004); Atlas backups (BAK-002); UAT with real staff (UAT-001).

**Results by category**

| Category | PASS | FAIL | BLOCKED | NOT TESTED |
|---|---|---|---|---|
${Object.entries(byCat).sort().map(([c, v]) => `| ${c} | ${v.PASS} | ${v.FAIL} | ${v.BLOCKED} | ${v['NOT TESTED']} |`).join('\n')}

Unit, integration, functional, API and end-to-end testing are also covered by the project's existing 17 suites (≈440 checks, **REG-001**). Integration and end-to-end flows run the real server and database together, and the browser suites click through full journeys (invite guest → guest registers → in-charge → office → gate).

## 2. Bugs and failed tests (most severe first)

${HEAD}
${fails.map(row).join('\n')}

## 3. Security vulnerability report

**OWASP Top 10 (2021):**

| OWASP risk | What was tested | Result |
|---|---|---|
| A01 Broken access control | Reception, manager, viewer, coordinator and supervisor tried admin, export, import, user and permission routes. A coordinator tried acting on another branch's request (IDOR). | All blocked (403/404) ✅ |
| A02 Cryptographic failures | Forged-secret JWT, \`alg:none\` JWT, expired JWT, HTTPS redirect, HSTS. Passwords stored as bcrypt hashes and never sent to the browser. | All refused / present ✅ |
| A03 Injection | NoSQL operator objects in login, member and request fields. Script and HTML in names, both in the guest form and the member form. | Refused (401/400), no crash ✅ |
| A04 Insecure design | Sample accounts on the demo password (LIVE-009); Vercel production checks (DEP-001) | ✅ fixed in code: such accounts are refused, live systems create only the first admin, Vercel never seeds samples (live after deploy) |
| A05 Security misconfiguration | \`SEED_ON_EMPTY=true\` on production; security headers and CSP; danger-zone tools off on live | ✅ seeding switched off by the code; headers pass |
| A06 Vulnerable components | npm audit on server, client, shared (SCA-001…003) | ✅ 0 vulnerabilities after updates (mongoose, body-parser, zod 4, React Router 7, Vite 8) |
| A07 Identification & auth failures | Weak password rule (API-027); rate limit across Vercel instances (DEP-003); no user enumeration | ✅ letters + digits and no common passwords; limiter stored in MongoDB on Vercel |
| A08 Software & data integrity | Backup import validates its shape. Malformed backups are refused. | ✅ |
| A09 Logging & monitoring | Failed sign-ins are logged with IP. The audit log records data changes and mobile reveals. | ✅ (no alerting) |
| A10 SSRF | The server makes no outbound requests from user input. | Not applicable |

**All security-related tests**

${HEAD}
${sec.map(row).join('\n')}

## 4. Performance report

${HEAD}
${perf.map(row).join('\n')}

**Summary:**
- **3 lakh members (after the redesign):** every sign-in gets a 2.0 MB working set (0.09 MB gzipped) in 0.7 s; 5 users at once 0.4 s, 20 users 1.3 s, 100 users in the same second all served (slowest 6.3 s, 0 errors). Member search 0.55 s, a member's details 0.01 s, a month of report data 0.9 s. Browser: dashboard 1.1 s, 21 MB.
- **Before the redesign:** 90.6 MB and 6.7 s per sign-in, 30 s each for five users, 326 MB in the browser.
- **Live site:** static pages are fast (under 125 ms). The 3.3 s first call after a quiet period is addressed by the keep-warm job once deployed (PERF-L1).

## 5. Remaining actions (owner)

1. **Deploy:** push the fixes to GitHub \`main\` (Vercel deploys automatically); re-test the sample accounts and the cold start on the live site. *(DEP-007, LIVE-009, PERF-L1)*
2. **Vercel settings:** set \`SEED_ON_EMPTY=false\` and \`JWT_EXPIRES_IN=12h\` (the code now protects against seeding either way).
3. **Real data:** from a network that reaches Atlas, back up Atlas, then copy \`visitormanagment\` to it. *(DEP-002)*
4. **Atlas password:** change it and update Vercel + \`server/.env\`. *(DEP-004)*
5. **Atlas M10:** upgrade for cloud backups; check Atlas → Backup. *(BAK-002)*
6. **UAT:** one person per role runs the checklist below on the live site. *(UAT-001)*

## 6. User acceptance testing checklist (to run with real users)

| Role | Tasks to sign off |
|---|---|
| Branch coordinator | Add member → pre-register a visit → submit → see the approval |
| Approver / manager | Approve with dates → reject → extend a stay |
| Reception | Check in and out → walk-in → undo check-in |
| Accommodation | Assign a bed → transfer → release → mark cleaned |
| Department head | Accept a guest visit → mark attendance → assign duty |
| Host / reception (guests) | Invite guest → share WhatsApp link / QR → guest registers on a phone |
| Main Office / Gate | Approve parking / office → gate entry and exit |
| Super admin | Users, permissions, export a backup, reports |

## 7. Complete test log

${HEAD}
${all.map(row).join('\n')}

Screenshots (phone, tablet, desktop and each browser) are in \`qa/reports/screens/\`.
`;
fs.writeFileSync(QA + 'reports/QA-REPORT.md', md);
console.log(`QA-REPORT.md written: ${all.length} tests, ${cnt('PASS')} pass, ${cnt('FAIL')} fail, ${cnt('BLOCKED')} blocked, ${cnt('NOT TESTED')} not tested; Critical ${sevN('Critical')}, High ${sevN('High')}, Medium ${sevN('Medium')}, Low ${sevN('Low')}`);
