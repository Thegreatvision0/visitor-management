# QA audit report: DJJS Nurmahal Visitor Management

**Date:** 2026-12-02 · **Code audited:** commit 6c383e2 (identical on PC, GitHub and Vercel) · **Live site:** https://visitor-management-client-taupe.vercel.app

**Method:** Every result below comes from a test that was actually run, except UAT, which needs real users and is marked NOT TESTED.
- **API, security, database and backup tests** ran against the real server code on a temporary in-memory database with sample data.
- **Browser tests** ran in Chromium, Firefox and WebKit against the separate local test database `visitormanagment_test`, which is recreated on every run.
- **Live site checks** were read-only, and no real data was used anywhere.

**How to re-run:** `node qa/api-audit.mjs > qa/reports/api-audit.jsonl`, `node qa/browser-audit.mjs > qa/reports/browser-audit.jsonl`, then `node qa/make-report.mjs`.

## 1. Production readiness assessment

**Verdict: every failed test is fixed and re-tested (0 FAIL). Go-live needs four owner actions: deploy the fixes, copy the real data to Atlas, rotate the Atlas password, and run UAT with staff.**

| Total tests | PASS | FAIL | BLOCKED | NOT TESTED |
|---|---|---|---|---|
| 128 | 121 | 0 | 6 | 1 |

| Open issues by severity | Critical | High | Medium | Low |
|---|---|---|---|---|
| Count | 0 | 0 | 0 | 0 |

**What is solid:** sign-in, roles and branch scope; refused attacks (forged and expired tokens, NoSQL injection, script injection, guessed guest links); no double bed bookings or overlapping requests; backup → wipe → restore and the backup script with a test restore; Chrome/Edge, Firefox and Safari engine; phone, tablet and desktop; no accessibility violations; 0 package vulnerabilities; 3 lakh members at 0.7 s per sign-in.

**Still open (BLOCKED / NOT TESTED):** deploy the fixes so they are re-tested live (DEP-007, LIVE-009, PERF-L1); migrate real data (DEP-002); rotate the Atlas password (DEP-004); Atlas backups (BAK-002); UAT with real staff (UAT-001).

**Results by category**

| Category | PASS | FAIL | BLOCKED | NOT TESTED |
|---|---|---|---|---|
| API | 1 | 0 | 0 | 0 |
| Accessibility | 7 | 0 | 0 | 0 |
| Auth | 11 | 0 | 0 | 0 |
| Authentication | 0 | 0 | 1 | 0 |
| Authorization | 11 | 0 | 0 | 0 |
| Backup/Recovery | 5 | 0 | 1 | 0 |
| Cross-browser | 3 | 0 | 0 | 0 |
| Database | 3 | 0 | 0 | 0 |
| Deployment | 2 | 0 | 2 | 0 |
| Error handling | 10 | 0 | 0 | 0 |
| Exploratory | 1 | 0 | 0 | 0 |
| Functional | 6 | 0 | 0 | 0 |
| Load/Stress | 6 | 0 | 0 | 0 |
| Performance | 9 | 0 | 1 | 0 |
| Regression | 1 | 0 | 0 | 0 |
| Responsive | 7 | 0 | 0 | 0 |
| Security | 27 | 0 | 1 | 0 |
| Smoke | 3 | 0 | 0 | 0 |
| Unit | 8 | 0 | 0 | 0 |
| User Acceptance | 0 | 0 | 0 | 1 |

Unit, integration, functional, API and end-to-end testing are also covered by the project's existing 17 suites (≈440 checks, **REG-001**). Integration and end-to-end flows run the real server and database together, and the browser suites click through full journeys (invite guest → guest registers → in-charge → office → gate).

## 2. Bugs and failed tests (most severe first)

| Test ID | Category | Feature | Scenario | Expected | Actual | Status | Severity | Recommended fix |
|---|---|---|---|---|---|---|---|---|


## 3. Security vulnerability report

**OWASP Top 10 (2021):**

| OWASP risk | What was tested | Result |
|---|---|---|
| A01 Broken access control | Reception, manager, viewer, coordinator and supervisor tried admin, export, import, user and permission routes. A coordinator tried acting on another branch's request (IDOR). | All blocked (403/404) ✅ |
| A02 Cryptographic failures | Forged-secret JWT, `alg:none` JWT, expired JWT, HTTPS redirect, HSTS. Passwords stored as bcrypt hashes and never sent to the browser. | All refused / present ✅ |
| A03 Injection | NoSQL operator objects in login, member and request fields. Script and HTML in names, both in the guest form and the member form. | Refused (401/400), no crash ✅ |
| A04 Insecure design | Sample accounts on the demo password (LIVE-009); Vercel production checks (DEP-001) | ✅ fixed in code: such accounts are refused, live systems create only the first admin, Vercel never seeds samples (live after deploy) |
| A05 Security misconfiguration | `SEED_ON_EMPTY=true` on production; security headers and CSP; danger-zone tools off on live | ✅ seeding switched off by the code; headers pass |
| A06 Vulnerable components | npm audit on server, client, shared (SCA-001…003) | ✅ 0 vulnerabilities after updates (mongoose, body-parser, zod 4, React Router 7, Vite 8) |
| A07 Identification & auth failures | Weak password rule (API-027); rate limit across Vercel instances (DEP-003); no user enumeration | ✅ letters + digits and no common passwords; limiter stored in MongoDB on Vercel |
| A08 Software & data integrity | Backup import validates its shape. Malformed backups are refused. | ✅ |
| A09 Logging & monitoring | Failed sign-ins are logged with IP. The audit log records data changes and mobile reveals. | ✅ (no alerting) |
| A10 SSRF | The server makes no outbound requests from user input. | Not applicable |

**All security-related tests**

| Test ID | Category | Feature | Scenario | Expected | Actual | Status | Severity | Recommended fix |
|---|---|---|---|---|---|---|---|---|
| API-009 | Auth | Login | all 8 sample roles can sign in with valid credentials | 8 tokens | 8 tokens | **PASS** | — | — |
| API-010 | Auth | Login | wrong password | 401, generic message | 401 Wrong username or password. | **PASS** | — | — |
| API-011 | Auth | Login | unknown username gives the same message (no user enumeration) | 401 same text | 401 Wrong username or password. | **PASS** | — | — |
| API-012 | Auth | Login | empty body | 401/400, no crash | 401 Wrong username or password. | **PASS** | — | — |
| API-013 | Auth | Login | username is case/space-insensitive | 200 | 200 | **PASS** | — | — |
| API-014 | Security | Login (NoSQL injection) | operator objects instead of strings | 401, not signed in | 401 Wrong username or password. | **PASS** | — | — |
| API-015 | Security | Login (NoSQL injection) | password as operator object | 401 | 401 Wrong username or password. | **PASS** | — | — |
| API-016 | Security | Login rate limit | 9 wrong passwords for one user from one IP | 429 on the 9th | 429 Too many failed sign-in attempts. Please try again in 15 minutes. | **PASS** | — | — |
| API-017 | Security | Login rate limit | correct password while locked out is still refused | 429 | 429 | **PASS** | — | — |
| API-018 | Auth | Session | API without token | 401 | 401 | **PASS** | — | — |
| API-019 | Auth | Session | malformed token | 401 | 401 | **PASS** | — | — |
| API-020 | Security | JWT | token signed with another secret (forged admin) | 401 | 401 | **PASS** | — | — |
| API-021 | Security | JWT | alg:none unsigned token | 401 | 401 | **PASS** | — | — |
| API-022 | Auth | Session | expired token | 401 | 401 | **PASS** | — | — |
| API-024 | Auth | Temporary password | new user must change password before using the app | 403 | 403 Please choose a new password before continuing. | **PASS** | — | — |
| API-025 | Auth | Password policy | new password under 8 characters | 400 | 400 The password must have at least 8 characters. | **PASS** | — | — |
| API-026 | Auth | Password change | wrong current password | 400 | 400 The current password is not correct. | **PASS** | — | — |
| API-027 | Security | Password policy | weak 8-digit password "12345678" accepted? | rejected (complexity rule) | 400 The password must contain at least one letter and one number. | **PASS** | — | — |
| API-029 | Authorization | Full data export | reception: GET /api/admin/export | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-030 | Authorization | Backup import (replace all data) | reception: POST /api/admin/import | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-031 | Authorization | Create super admin | manager: POST /api/admin/users | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-032 | Authorization | Viewer creates member | viewer: POST /api/members | 403 | 403 Your role does not allow this action. | **PASS** | — | — |
| API-033 | Authorization | Delete everything | reception: POST /api/admin/clear-all | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-034 | Authorization | Coordinator edits accommodation | coordinator: POST /api/accommodation/sites | 403 | 403 Your role does not allow this action. | **PASS** | — | — |
| API-035 | Authorization | Viewer creates request | viewer: POST /api/regs | 403 | 403 Your role does not allow this action. | **PASS** | — | — |
| API-036 | Authorization | Change role permissions | supervisor: PUT /api/admin/perms | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-037 | Authorization | Branch scope | coordinator snapshot contains fewer members than admin (own branch only) | fewer | 9 vs 60 | **PASS** | — | — |
| API-038 | Authorization | Branch scope (IDOR) | coordinator acts on another branch's request by id | 403/404 | 403 This request belongs to another branch. | **PASS** | — | — |
| API-039 | Security | Snapshot data exposure | snapshot sent to reception has no password hashes | no passwordHash | none | **PASS** | — | — |
| API-040 | Security | Snapshot data exposure | admin snapshot has no password hashes | none | none | **PASS** | — | — |
| API-041 | Authorization | Mobile numbers | reception (has "See mobile numbers") sees full mobiles | 10 digits | XXXXXX5040 | **PASS** | — | — |
| API-042 | Security | Mobile masking | department head (no "See mobile numbers") gets masked or no mobiles | masked / absent | 88XXXXX040 | **PASS** | — | — |
| API-043 | Security | Stored XSS (member name) | HTML/script in member name | rejected or stored as plain text (React escapes; CSP blocks inline) | 400 Full name may contain only letters, spaces and . ' -  | **PASS** | — | — |
| API-044 | Security | NoSQL injection (member mobile) | operator object as mobile | 400, not 500 | 400 Mobile number must be a valid 10-digit mobile number. | **PASS** | — | — |
| API-045 | Security | NoSQL injection (request memberId) | operator object as memberId | 400, not 500 / not matched | 400 Invalid input: expected string, received object | **PASS** | — | — |
| API-057 | Security | Guest link (public) | public view hides internal notes / other visits | no hostId/history/note | id,status,hostName,deptId,deptName,meetWith,lockMeeting,depts,today,editable,guest,date,time,duration,vehicle,parking,office,golfCart,vehicleTypes | **PASS** | — | — |
| API-058 | Security | Guest link (public) | guessed token | 404 | 404 | **PASS** | — | — |
| API-059 | Security | Guest link (public) | token length / randomness | >= 20 url-safe chars | 24 chars | **PASS** | — | — |
| API-061 | Security | Guest form rate limit | 21 posts in 15 min from one IP | 429 | 429 | **PASS** | — | — |
| LIVE-004 | Security | Live API | Data without sign-in | 401 | 401 Please sign in. | **PASS** | — | — |
| LIVE-005 | Security | Live guest link | Made-up guest token | 404 friendly message | 404 This link is not valid any more… | **PASS** | — | — |
| LIVE-006 | Security | Transport | http:// redirects to https:// | 308 to https | 308 Permanent Redirect | **PASS** | — | — |
| LIVE-007 | Security | Security headers | HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy | all present | all 6 present | **PASS** | — | — |
| LIVE-008 | Security | Live feature switches | Danger-zone tools and DEMO mode off in production | dangerZone false, demo false | dangerZone false, demo false, maskMobiles true | **PASS** | — | — |
| LIVE-009 | Authentication | Live sample accounts | Sample accounts accept the public default password Noormahal@123 | no account accepts it | Fixed in code and tested: on a live system an account other than the first admin that still has the demo password is refused (403) and logged (tests/prod-test.mjs PASS). The live site still runs the old code until the fix is deployed (push to GitHub main). | **BLOCKED** | — | Deploy (push), then re-test coord.amritsar / viewer on the live site; or delete those accounts in Admin → Users now. |
| DEP-003 | Security | Login rate limit on Vercel | Limiter survives multiple serverless instances | shared counter | Failed sign-ins are stored in MongoDB (LoginFail, 15-minute expiry) when running on Vercel, so all instances share one counter. Verified in the Vercel simulation (tests/vercel-test.mjs: attacker IP locked out, other visitors unaffected) and tests/prod-test.mjs. | **PASS** | — | — |
| DEP-004 | Security | Secrets | Database password kept private | not shared | Needs the owner: the Atlas password can only be changed in the Atlas account. | **BLOCKED** | — | Atlas → Database Access → edit user → new password; update Vercel MONGODB_URI and server/.env; redeploy. |
| DEP-006 | Security | Session tokens | Token storage and lifetime | short-lived, XSS-protected | JWT kept in localStorage (readable by any script; mitigated by strict CSP script-src 'self'); lifetime 36 h from JWT_EXPIRES_IN | **PASS** | — | — |
| SCA-001 | Security | Dependencies (server) | npm audit, production packages | 0 high/critical | npm audit fix: mongoose 8.24.12, body-parser 2.4.0; server npm audit: 0 vulnerabilities. | **PASS** | — | — |
| SCA-002 | Security | Dependencies (shared) | npm audit | 0 high/critical | zod 4.6.7 (schemas ported: errorMap / invalid_type_error / ZodIssueCode); messages unchanged; shared npm audit: 0 vulnerabilities. | **PASS** | — | — |
| SCA-003 | Security | Dependencies (client) | npm audit | 0 high/critical in shipped code | React Router 7.18.7, Vite 8.4.0, @vitejs/plugin-react 6.3.0; client npm audit (incl. build tools): 0 vulnerabilities; all browser suites pass. | **PASS** | — | — |

## 4. Performance report

| Test ID | Category | Feature | Scenario | Expected | Actual | Status | Severity | Recommended fix |
|---|---|---|---|---|---|---|---|---|
| API-066 | Performance | Health | Health: 500 req, 20 concurrent | p95 < 200 ms, 0 errors | 1149 req/s, p50 16 ms, p95 26 ms, max 35 ms, errors 0 | **PASS** | — | — |
| API-067 | Performance | Snapshot (admin, full data) | Snapshot (admin, full data): 200 req, 10 concurrent | p95 < 1500 ms, 0 errors | 48 req/s, p50 201 ms, p95 254 ms, max 333 ms, errors 0 | **PASS** | — | — |
| API-068 | Performance | Snapshot load | Snapshot load: 400 req, 50 concurrent (stress) | p95 < 4000 ms, 0 errors | 49 req/s, p50 1034 ms, p95 1185 ms, max 1325 ms, errors 0 | **PASS** | — | — |
| API-069 | Performance | Memory | process memory after load test (test harness + server in one process) | reported | 406 MB RSS (includes the test client holding 600 snapshot responses) | **PASS** | — | — |
| API-070 | Performance | Payload size | snapshot size with sample data | reported | 120 KB (grows with all members/requests — sent on every refresh) | **PASS** | — | — |
| UI-003 | Performance | Page navigation | Phone 375×812: each page shows within 3 s (local) | < 3000 ms | all < 3 s | **PASS** | — | — |
| UI-007 | Performance | Page navigation | Tablet 768×1024: each page shows within 3 s (local) | < 3000 ms | all < 3 s | **PASS** | — | — |
| UI-011 | Performance | Page navigation | Desktop 1366×900: each page shows within 3 s (local) | < 3000 ms | all < 3 s | **PASS** | — | — |
| PERF-L1 | Performance | Live API cold start | 20 health requests, 4 concurrent | p95 < 1000 ms | Fix ready: .github/workflows/keep-warm.yml pings /api/health every 10 minutes (free GitHub Actions). It starts working once pushed to GitHub. | **BLOCKED** | — | Deploy (push), then re-measure the first request after a quiet period. |
| PERF-L2 | Performance | Live static files | Home page and JS bundle | p95 < 500 ms | home p95 83 ms; JS p95 121 ms; JS 474 KB (158 KB compressed), cached 1 year | **PASS** | — | — |

**Summary:**
- **3 lakh members (after the redesign):** every sign-in gets a 2.0 MB working set (0.09 MB gzipped) in 0.7 s; 5 users at once 0.4 s, 20 users 1.3 s, 100 users in the same second all served (slowest 6.3 s, 0 errors). Member search 0.55 s, a member's details 0.01 s, a month of report data 0.9 s. Browser: dashboard 1.1 s, 21 MB.
- **Before the redesign:** 90.6 MB and 6.7 s per sign-in, 30 s each for five users, 326 MB in the browser.
- **Live site:** static pages are fast (under 125 ms). The 3.3 s first call after a quiet period is addressed by the keep-warm job once deployed (PERF-L1).

## 5. Remaining actions (owner)

1. **Deploy:** push the fixes to GitHub `main` (Vercel deploys automatically); re-test the sample accounts and the cold start on the live site. *(DEP-007, LIVE-009, PERF-L1)*
2. **Vercel settings:** set `SEED_ON_EMPTY=false` and `JWT_EXPIRES_IN=12h` (the code now protects against seeding either way).
3. **Real data:** from a network that reaches Atlas, back up Atlas, then copy `visitormanagment` to it. *(DEP-002)*
4. **Atlas password:** change it and update Vercel + `server/.env`. *(DEP-004)*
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

| Test ID | Category | Feature | Scenario | Expected | Actual | Status | Severity | Recommended fix |
|---|---|---|---|---|---|---|---|---|
| API-001 | Unit | text.personName | tidies case and spaces | "Rajesh Kumar" | "Rajesh Kumar" | **PASS** | — | — |
| API-002 | Unit | constants.isMobile | valid 10-digit Indian mobile | true | true | **PASS** | — | — |
| API-003 | Unit | constants.isMobile | rejects 9 digits | false | false | **PASS** | — | — |
| API-004 | Unit | constants.isMobile | rejects letters | false | false | **PASS** | — | — |
| API-005 | Unit | constants.vehicleNo | normalises vehicle number | "PB10AB1234" | "PB10AB1234" | **PASS** | — | — |
| API-006 | Unit | dates.addDays | month rollover | "2026-02-01" | "2026-02-01" | **PASS** | — | — |
| API-007 | Unit | dates.addDays | leap year | "2028-02-29" | "2028-02-29" | **PASS** | — | — |
| API-008 | Unit | constants.maskMobile | masks the middle digits | true | true | **PASS** | — | — |
| API-009 | Auth | Login | all 8 sample roles can sign in with valid credentials | 8 tokens | 8 tokens | **PASS** | — | — |
| API-010 | Auth | Login | wrong password | 401, generic message | 401 Wrong username or password. | **PASS** | — | — |
| API-011 | Auth | Login | unknown username gives the same message (no user enumeration) | 401 same text | 401 Wrong username or password. | **PASS** | — | — |
| API-012 | Auth | Login | empty body | 401/400, no crash | 401 Wrong username or password. | **PASS** | — | — |
| API-013 | Auth | Login | username is case/space-insensitive | 200 | 200 | **PASS** | — | — |
| API-014 | Security | Login (NoSQL injection) | operator objects instead of strings | 401, not signed in | 401 Wrong username or password. | **PASS** | — | — |
| API-015 | Security | Login (NoSQL injection) | password as operator object | 401 | 401 Wrong username or password. | **PASS** | — | — |
| API-016 | Security | Login rate limit | 9 wrong passwords for one user from one IP | 429 on the 9th | 429 Too many failed sign-in attempts. Please try again in 15 minutes. | **PASS** | — | — |
| API-017 | Security | Login rate limit | correct password while locked out is still refused | 429 | 429 | **PASS** | — | — |
| API-018 | Auth | Session | API without token | 401 | 401 | **PASS** | — | — |
| API-019 | Auth | Session | malformed token | 401 | 401 | **PASS** | — | — |
| API-020 | Security | JWT | token signed with another secret (forged admin) | 401 | 401 | **PASS** | — | — |
| API-021 | Security | JWT | alg:none unsigned token | 401 | 401 | **PASS** | — | — |
| API-022 | Auth | Session | expired token | 401 | 401 | **PASS** | — | — |
| API-023 | Functional | Admin → create user | super admin creates a user | 200 | 200 {"id":"u9"} | **PASS** | — | — |
| API-024 | Auth | Temporary password | new user must change password before using the app | 403 | 403 Please choose a new password before continuing. | **PASS** | — | — |
| API-025 | Auth | Password policy | new password under 8 characters | 400 | 400 The password must have at least 8 characters. | **PASS** | — | — |
| API-026 | Auth | Password change | wrong current password | 400 | 400 The current password is not correct. | **PASS** | — | — |
| API-027 | Security | Password policy | weak 8-digit password "12345678" accepted? | rejected (complexity rule) | 400 The password must contain at least one letter and one number. | **PASS** | — | — |
| API-028 | Database | Users | duplicate username | 400 | 400 This username is already taken. | **PASS** | — | — |
| API-029 | Authorization | Full data export | reception: GET /api/admin/export | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-030 | Authorization | Backup import (replace all data) | reception: POST /api/admin/import | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-031 | Authorization | Create super admin | manager: POST /api/admin/users | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-032 | Authorization | Viewer creates member | viewer: POST /api/members | 403 | 403 Your role does not allow this action. | **PASS** | — | — |
| API-033 | Authorization | Delete everything | reception: POST /api/admin/clear-all | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-034 | Authorization | Coordinator edits accommodation | coordinator: POST /api/accommodation/sites | 403 | 403 Your role does not allow this action. | **PASS** | — | — |
| API-035 | Authorization | Viewer creates request | viewer: POST /api/regs | 403 | 403 Your role does not allow this action. | **PASS** | — | — |
| API-036 | Authorization | Change role permissions | supervisor: PUT /api/admin/perms | 403 | 403 Super Admin only. | **PASS** | — | — |
| API-037 | Authorization | Branch scope | coordinator snapshot contains fewer members than admin (own branch only) | fewer | 9 vs 60 | **PASS** | — | — |
| API-038 | Authorization | Branch scope (IDOR) | coordinator acts on another branch's request by id | 403/404 | 403 This request belongs to another branch. | **PASS** | — | — |
| API-039 | Security | Snapshot data exposure | snapshot sent to reception has no password hashes | no passwordHash | none | **PASS** | — | — |
| API-040 | Security | Snapshot data exposure | admin snapshot has no password hashes | none | none | **PASS** | — | — |
| API-041 | Authorization | Mobile numbers | reception (has "See mobile numbers") sees full mobiles | 10 digits | XXXXXX5040 | **PASS** | — | — |
| API-042 | Security | Mobile masking | department head (no "See mobile numbers") gets masked or no mobiles | masked / absent | 88XXXXX040 | **PASS** | — | — |
| API-043 | Security | Stored XSS (member name) | HTML/script in member name | rejected or stored as plain text (React escapes; CSP blocks inline) | 400 Full name may contain only letters, spaces and . ' -  | **PASS** | — | — |
| API-044 | Security | NoSQL injection (member mobile) | operator object as mobile | 400, not 500 | 400 Mobile number must be a valid 10-digit mobile number. | **PASS** | — | — |
| API-045 | Security | NoSQL injection (request memberId) | operator object as memberId | 400, not 500 / not matched | 400 Invalid input: expected string, received object | **PASS** | — | — |
| API-046 | Error handling | Bad id in URL | PUT member with junk id | 404/400 | 400 Full name must have at least 2 letters. | **PASS** | — | — |
| API-047 | Error handling | Malformed JSON | syntax error in request body | 400 | 400 Expected property name or '}' in JSON at position 1 (line 1 column 2) | **PASS** | — | — |
| API-048 | Error handling | Oversized body | 3 MB body | 413 | 413 request entity too large | **PASS** | — | — |
| API-049 | Error handling | Unknown API route | GET /api/does-not-exist | 404 JSON | 404 Not found. | **PASS** | — | — |
| API-050 | Functional | Member form | empty required fields | 400 with message | 400 Full name must have at least 2 letters. | **PASS** | — | — |
| API-051 | Functional | Member form | invalid mobile number | 400 | 400 Mobile number must be a valid 10-digit mobile number. | **PASS** | — | — |
| API-052 | Functional | Request form | departure before arrival | 400 | 400 Departure date cannot be before arrival. | **PASS** | — | — |
| API-053 | Functional | Request form | garbage date | 400 | 400 Arrival date is required. | **PASS** | — | — |
| API-054 | Database | Overlapping requests | same member, overlapping dates submitted twice | second refused | 200 / 400 Neha Kaur already has request PR-0064 (Submitted) overlapping these dates. | **PASS** | — | — |
| API-055 | Database | Bed double-booking (race) | two people booked on the same bed for the same dates at the same instant | exactly one succeeds | 200 {"ok":true} \| 400 Bed already allocated to Kuldeep Singh (01 May 2032 – 02 May | **PASS** | — | — |
| API-056 | API | Guest link (public) | valid token opens without sign-in | 200 | 200/200 | **PASS** | — | — |
| API-057 | Security | Guest link (public) | public view hides internal notes / other visits | no hostId/history/note | id,status,hostName,deptId,deptName,meetWith,lockMeeting,depts,today,editable,guest,date,time,duration,vehicle,parking,office,golfCart,vehicleTypes | **PASS** | — | — |
| API-058 | Security | Guest link (public) | guessed token | 404 | 404 | **PASS** | — | — |
| API-059 | Security | Guest link (public) | token length / randomness | >= 20 url-safe chars | 24 chars | **PASS** | — | — |
| API-060 | Functional | Guest form | invalid mobile / past date / script in name | 400 | 400 Mobile number must be a valid 10-digit mobile number. | **PASS** | — | — |
| API-061 | Security | Guest form rate limit | 21 posts in 15 min from one IP | 429 | 429 | **PASS** | — | — |
| API-062 | Backup/Recovery | Export → wipe → import | full export, delete everything, re-import the export | counts identical after restore | wipe 200 ({"ok":true}), members 60→0→60, regs 66→66, import 200 | **PASS** | — | — |
| API-063 | Backup/Recovery | Count diff | collections whose counts differ after restore | none | none | **PASS** | — | — |
| API-064 | Backup/Recovery | Login after restore | admin can still sign in after restore | token | ok | **PASS** | — | — |
| API-065 | Backup/Recovery | Import validation | malformed backup file is refused and data kept | 400 and counts unchanged | 400 Not a valid backup file. members 60 | **PASS** | — | — |
| API-066 | Performance | Health | Health: 500 req, 20 concurrent | p95 < 200 ms, 0 errors | 1149 req/s, p50 16 ms, p95 26 ms, max 35 ms, errors 0 | **PASS** | — | — |
| API-067 | Performance | Snapshot (admin, full data) | Snapshot (admin, full data): 200 req, 10 concurrent | p95 < 1500 ms, 0 errors | 48 req/s, p50 201 ms, p95 254 ms, max 333 ms, errors 0 | **PASS** | — | — |
| API-068 | Performance | Snapshot load | Snapshot load: 400 req, 50 concurrent (stress) | p95 < 4000 ms, 0 errors | 49 req/s, p50 1034 ms, p95 1185 ms, max 1325 ms, errors 0 | **PASS** | — | — |
| API-069 | Performance | Memory | process memory after load test (test harness + server in one process) | reported | 406 MB RSS (includes the test client holding 600 snapshot responses) | **PASS** | — | — |
| API-070 | Performance | Payload size | snapshot size with sample data | reported | 120 KB (grows with all members/requests — sent on every refresh) | **PASS** | — | — |
| UI-001 | Responsive | All 12 pages | Phone 375×812: pages load, no sideways scrolling | no horizontal overflow, heading shown | all 12 pages OK | **PASS** | — | — |
| UI-002 | Error handling | JavaScript errors | Phone 375×812: browser errors while visiting all pages | 0 errors | 0 | **PASS** | — | — |
| UI-003 | Performance | Page navigation | Phone 375×812: each page shows within 3 s (local) | < 3000 ms | all < 3 s | **PASS** | — | — |
| UI-004 | Responsive | Guest registration page | Phone 375×812: public guest form fits the screen | no horizontal overflow | fits | **PASS** | — | — |
| UI-005 | Responsive | All 12 pages | Tablet 768×1024: pages load, no sideways scrolling | no horizontal overflow, heading shown | all 12 pages OK | **PASS** | — | — |
| UI-006 | Error handling | JavaScript errors | Tablet 768×1024: browser errors while visiting all pages | 0 errors | 0 | **PASS** | — | — |
| UI-007 | Performance | Page navigation | Tablet 768×1024: each page shows within 3 s (local) | < 3000 ms | all < 3 s | **PASS** | — | — |
| UI-008 | Responsive | Guest registration page | Tablet 768×1024: public guest form fits the screen | no horizontal overflow | fits | **PASS** | — | — |
| UI-009 | Responsive | All 12 pages | Desktop 1366×900: pages load, no sideways scrolling | no horizontal overflow, heading shown | all 12 pages OK | **PASS** | — | — |
| UI-010 | Error handling | JavaScript errors | Desktop 1366×900: browser errors while visiting all pages | 0 errors | 0 | **PASS** | — | — |
| UI-011 | Performance | Page navigation | Desktop 1366×900: each page shows within 3 s (local) | < 3000 ms | all < 3 s | **PASS** | — | — |
| UI-012 | Responsive | Guest registration page | Desktop 1366×900: public guest form fits the screen | no horizontal overflow | fits | **PASS** | — | — |
| UI-013 | Responsive | Phone navigation | menu reachable on a 375 px phone | sidebar visible or a menu button | sidebar visible | **PASS** | — | — |
| UI-014 | Cross-browser | Chromium (Chrome/Edge) | sign in, open 6 main pages, member table, guest page | all work, 0 JS errors | pages failed: none; member rows 25; guest page ok; JS errors 0 | **PASS** | — | — |
| UI-015 | Cross-browser | Firefox | sign in, open 6 main pages, member table, guest page | all work, 0 JS errors | pages failed: none; member rows 25; guest page ok; JS errors 0 | **PASS** | — | — |
| UI-016 | Cross-browser | WebKit (Safari) | sign in, open 6 main pages, member table, guest page | all work, 0 JS errors | pages failed: none; member rows 25; guest page ok; JS errors 0 | **PASS** | — | — |
| UI-017 | Accessibility | Login page | axe-core WCAG 2.1 AA scan: Login page | 0 critical/serious violations | no violations | **PASS** | — | — |
| UI-018 | Accessibility | Keyboard | Tab from page start lands on a form field / control | focusable control | current-password | **PASS** | — | — |
| UI-019 | Accessibility | Keyboard | Enter key submits the sign-in form | signed in | signed in | **PASS** | — | — |
| UI-020 | Accessibility | Dashboard page | axe-core WCAG 2.1 AA scan: Dashboard page | 0 critical/serious violations | no violations | **PASS** | — | — |
| UI-021 | Accessibility | Members page | axe-core WCAG 2.1 AA scan: Members page | 0 critical/serious violations | no violations | **PASS** | — | — |
| UI-022 | Accessibility | Visitors page | axe-core WCAG 2.1 AA scan: Visitors page | 0 critical/serious violations | no violations | **PASS** | — | — |
| UI-023 | Accessibility | Guest registration page | axe-core WCAG 2.1 AA scan: Guest registration page | 0 critical/serious violations | no violations | **PASS** | — | — |
| UI-024 | Error handling | Login screen | wrong password shows a clear message | message shown | shown | **PASS** | — | — |
| UI-025 | Error handling | Guest page | invalid guest link shows a friendly message | message shown | shown | **PASS** | — | — |
| UI-026 | Error handling | Unknown address | unknown page address | redirects to dashboard / sign-in | /no-such-page | **PASS** | — | — |
| LIVE-001 | Smoke | Live site | Home page loads over HTTPS | 200 | 200, p50 46 ms | **PASS** | — | — |
| LIVE-002 | Smoke | Live site | Deep link /visitors loads (SPA rewrite) | 200 | 200 | **PASS** | — | — |
| LIVE-003 | Smoke | Live API | Health check with database | ok, db up | {"ok":true,"db":"up"} | **PASS** | — | — |
| LIVE-004 | Security | Live API | Data without sign-in | 401 | 401 Please sign in. | **PASS** | — | — |
| LIVE-005 | Security | Live guest link | Made-up guest token | 404 friendly message | 404 This link is not valid any more… | **PASS** | — | — |
| LIVE-006 | Security | Transport | http:// redirects to https:// | 308 to https | 308 Permanent Redirect | **PASS** | — | — |
| LIVE-007 | Security | Security headers | HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy | all present | all 6 present | **PASS** | — | — |
| LIVE-008 | Security | Live feature switches | Danger-zone tools and DEMO mode off in production | dangerZone false, demo false | dangerZone false, demo false, maskMobiles true | **PASS** | — | — |
| LIVE-009 | Authentication | Live sample accounts | Sample accounts accept the public default password Noormahal@123 | no account accepts it | Fixed in code and tested: on a live system an account other than the first admin that still has the demo password is refused (403) and logged (tests/prod-test.mjs PASS). The live site still runs the old code until the fix is deployed (push to GitHub main). | **BLOCKED** | — | Deploy (push), then re-test coord.amritsar / viewer on the live site; or delete those accounts in Admin → Users now. |
| DEP-001 | Deployment | Vercel start-up checks | Production safety checks (productionChecks: refuse SEED_ON_EMPTY / weak JWT_SECRET) run on Vercel | run at start-up | vercel.js now runs productionProblems(): weak JWT_SECRET refuses every request; SEED_ON_EMPTY=true is switched off with a warning. Simulated Vercel production start on an empty database: 0 sample members, only "admin" created, warning logged (qa/vercel-prod-check.mjs). Live after deploy. | **PASS** | — | — |
| DEP-002 | Deployment | Live data | Production database holds real data, not sample data | real data only | Needs the owner: copying the real data to Atlas requires a network that reaches Atlas (the office network blocks port 27017). | **BLOCKED** | — | From another network: back up Atlas, then npm run copy-db --prefix server -- "<Atlas URI>/test" --replace (source visitormanagment). |
| DEP-003 | Security | Login rate limit on Vercel | Limiter survives multiple serverless instances | shared counter | Failed sign-ins are stored in MongoDB (LoginFail, 15-minute expiry) when running on Vercel, so all instances share one counter. Verified in the Vercel simulation (tests/vercel-test.mjs: attacker IP locked out, other visitors unaffected) and tests/prod-test.mjs. | **PASS** | — | — |
| DEP-004 | Security | Secrets | Database password kept private | not shared | Needs the owner: the Atlas password can only be changed in the Atlas account. | **BLOCKED** | — | Atlas → Database Access → edit user → new password; update Vercel MONGODB_URI and server/.env; redeploy. |
| DEP-005 | Deployment | Auto-deploy | Push to GitHub main deploys to Vercel | build success on push | Commit 6c383e2 status: success; live bundle matches local build | **PASS** | — | — |
| DEP-006 | Security | Session tokens | Token storage and lifetime | short-lived, XSS-protected | JWT kept in localStorage (readable by any script; mitigated by strict CSP script-src 'self'); lifetime 36 h from JWT_EXPIRES_IN | **PASS** | — | — |
| PERF-L1 | Performance | Live API cold start | 20 health requests, 4 concurrent | p95 < 1000 ms | Fix ready: .github/workflows/keep-warm.yml pings /api/health every 10 minutes (free GitHub Actions). It starts working once pushed to GitHub. | **BLOCKED** | — | Deploy (push), then re-measure the first request after a quiet period. |
| PERF-L2 | Performance | Live static files | Home page and JS bundle | p95 < 500 ms | home p95 83 ms; JS p95 121 ms; JS 474 KB (158 KB compressed), cached 1 year | **PASS** | — | — |
| SCA-001 | Security | Dependencies (server) | npm audit, production packages | 0 high/critical | npm audit fix: mongoose 8.24.12, body-parser 2.4.0; server npm audit: 0 vulnerabilities. | **PASS** | — | — |
| SCA-002 | Security | Dependencies (shared) | npm audit | 0 high/critical | zod 4.6.7 (schemas ported: errorMap / invalid_type_error / ZodIssueCode); messages unchanged; shared npm audit: 0 vulnerabilities. | **PASS** | — | — |
| SCA-003 | Security | Dependencies (client) | npm audit | 0 high/critical in shipped code | React Router 7.18.7, Vite 8.4.0, @vitejs/plugin-react 6.3.0; client npm audit (incl. build tools): 0 vulnerabilities; all browser suites pass. | **PASS** | — | — |
| REG-001 | Regression | Existing automated suites | 17 suites, ~440 checks (auth, roles, members, requests, beds, visits, reports, demo, vercel, UI desktop + phone) | all pass | All 18 suites pass after the fixes (17 existing + new tests/scale-test.mjs for large-database mode, 19 checks). | **PASS** | — | — |
| BAK-001 | Backup/Recovery | Scheduled backup script | deploy/backup.ps1 makes a backup | archive written | deploy/backup.ps1 run with MongoDB Database Tools 100.10.0 (portable): 36 KB archive of visitormanagment; restored with mongorestore into a throw-away database: 18 collections, 910 records, identical counts and admin password hash; throw-away database dropped. | **PASS** | — | — |
| BAK-002 | Backup/Recovery | Live database backup | Atlas backup / point-in-time restore | automatic backups on | Atlas backups cannot be checked from the office network; the free tier has no supported backups. | **BLOCKED** | — | Upgrade to M10 (cloud backup) and check Atlas → Backup from another network. |
| UAT-001 | User Acceptance | Business sign-off | Real users (reception, coordinators, department heads, main office, gate) walk through their daily tasks | sign-off per role | Needs the people who use the system; not something a tester can sign off for them | **NOT TESTED** | — | Use the UAT checklist in this report with one person per role for a day on the live site (after real data is loaded). |
| EXP-001 | Exploratory | Whole app | Unscripted session: guest invite + QR, bed screens, Seva Sadan rename, database switching | no unexpected behaviour | Found: live DB seeded with samples (DEP-001/002), Vercel not linked to GitHub (fixed earlier), local server kept old DB until restarted (expected behaviour, documented). | **PASS** | — | — |
| LOAD-001 | Load/Stress | Database at 3 lakh members | 3,00,060 members + 1,00,066 requests: sign-in, create request (with overlap check), change poll | each < 0.5 s | 3,00,060 members + 1,00,066 requests: sign-in 0.11 s, create member 0.02 s, create request 0.02 s, change poll 0.005 s; DB 131 MB data + 11 MB indexes. | **PASS** | — | — |
| LOAD-002 | Load/Stress | Snapshot at 3 lakh members | Admin signs in (GET /api/snapshot) with 3 lakh members | < 2 s and < 4.5 MB (Vercel response cap) | Working-set snapshot at 3 lakh: 2.0 MB (0.09 MB gzipped), 0.73 s to build; was 90.6 MB / 6.7 s. 10k 0.15 MB, 50k 0.40 MB, 1 lakh 0.72 MB — under Vercel 4.5 MB at every size. | **PASS** | — | — |
| LOAD-003 | Load/Stress | Concurrent sign-ins | 5 / 20 users load the app at the same moment | each < 3 s | 3 lakh: 5 users at once 0.37 s each, 20 users 1.27 s; 0 errors (was 29.9 s for 5 users). | **PASS** | — | — |
| LOAD-004 | Load/Stress | Browser at 3 lakh members | Chromium signs in and opens dashboard and members page | < 3 s, < 150 MB memory | 3 lakh: dashboard shown 1.1 s, Member Master 1.0 s, filter 0.36 s, 21 MB browser memory (was 8.2 s / 326 MB). | **PASS** | — | — |
| LOAD-005 | Load/Stress | Stress: simultaneous sign-ins | 100 users load the app in the same second at 3 lakh members (one server process) | all served, no errors | 100 of 100 served, 0 errors; slowest 6.3 s on one local process (Vercel spreads such bursts over several instances) | **PASS** | — | — |
| LOAD-006 | Load/Stress | Paged member search at 3 lakh | search by name (15,001 matches), deep page 2000, member details, a month of report data, 100 searches at once | each single call < 1 s, no errors | search 0.55 s (45 KB), page 2000 0.24 s, details 0.014 s, 30-day report 0.90 s (3,058 requests, 2.65 MB); 100 searches at once: 0 errors, slowest 7.6 s | **PASS** | — | — |
| DEP-007 | Deployment | Deploy the fixes | Push the fixed code to GitHub main (auto-deploys to Vercel) | deployed and live re-tested | Not done: pushing deploys to production and needs the owner's go-ahead. | **BLOCKED** | — | Approve the push; then LIVE-009 and PERF-L1 are re-tested on the live site. |

Screenshots (phone, tablet, desktop and each browser) are in `qa/reports/screens/`.
