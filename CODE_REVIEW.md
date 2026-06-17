# Hiring Platform — Codebase Review

Date: 2026-06-13 (remediation pass applied same day — see "Remediation Summary" at the end)

## Overview

The platform is a microservices-based hiring/interview system with three Next.js portals (frontend-admin, frontend-recruiter, frontend-candidate), a central Express api-gateway, ~10 domain microservices (Node + 2 Python/FastAPI), a Postgres + Redis data layer, plus a desktop kiosk app and a Chrome extension for interview lockdown/proctoring.

## Architecture

All three portals talk only to `api-gateway` (`NEXT_PUBLIC_API_URL=http://localhost:4000/api`). The gateway handles auth, RBAC, candidates, jobs, BGV, billing, analytics, and platform-config itself, and proxies the rest (company, resume, pipeline/offers, parsing, interviews/WebRTC, notifications, AI, proctoring, coding-assessment, recordings) to their respective services via `http-proxy-middleware`.

Notable issues:

- **Inconsistent service placement.** api-gateway, interview-service, ai-services, proctoring-services, and recording-service sit at repo root, while functionally similar domain services (company/job/candidate/resume/pipeline/notification/parsing/coding-assessment) sit under `services/`. The split doesn't map to a clear "core vs. domain" boundary.
- **`shared/` is only used by 5 of ~12 backend services** (the JS ones under `services/`: candidate, company, job, resume, pipeline). api-gateway, interview-service, ai-services, proctoring-services, recording-service, parsing-service, notification-service, and coding-assessment-service each duplicate their own DB pool, logger, and auth middleware — risk of drift, especially for JWT verification logic which now exists in at least 3 separate implementations.
- **Shared monolithic schema.** A single Postgres database (`thiram_ai`, note: README/shared config say `hiring_platform` — naming mismatch) is built from 48 sequential SQL files almost all owned by `api-gateway/db/`, and every service connects to it directly. This is a "distributed monolith" pattern — schema changes in one file can silently affect multiple services with no clear ownership.
- **chrome-extension and desktop-app are not in docker-compose** — they're standalone client artifacts, not part of the deployed stack.
- **judge0** is commented out in compose, but coding-assessment-service still defaults `JUDGE0_URL` to `localhost:2358`, which won't resolve in containers — looks like an incomplete removal/migration.
- **frontend-admin (port 3002) has no nginx server block** — unlike candidate (80) and recruiter (8080), it's only reachable via its direct Docker port, not the reverse proxy.
- parsing-service is exposed on host port 4005 despite being internal-only.

## Security

**High severity**

1. **ai-services, proctoring-services, interview-service, and coding-assessment-service are exposed directly on host ports with no service-level authentication.** The gateway enforces JWT/RBAC, but these services have no equivalent check (no internal shared-secret/API-key pattern) — anyone with network access can hit AI scoring, proctoring ingestion, or interview/coding endpoints directly, bypassing gateway auth entirely.
2. **Permissive CORS fallback to `*` with `credentials: true`** in `interview-service/src/index.ts:44` and `services/coding-assessment-service/src/index.ts:26` if `ALLOWED_ORIGINS` is unset — contrast with api-gateway, which fails closed. `ai-services/app/main.py:25-29` also defaults to `allow_origins="*"` with all methods/headers allowed.
3. **Access/refresh tokens stored in `localStorage`** across all three portals (`adminAccessToken`/`adminRefreshToken`, `candidate_token`/`candidate_refresh`, recruiter equivalents) — XSS-exploitable; httpOnly cookies would be safer.

**Medium**

4. `api-gateway/src/routes/bulk-candidates.ts:28-31` — bulk CSV/ZIP upload has no `fileFilter` on multer (up to 50MB, any type), unlike the magic-byte validation (`fileValidation.ts`) used for normal resume uploads. Permission-gated and writes use UUID filenames, so impact is limited but still a gap.
5. `frontend-candidate/package.json` declares `"next": "^16.1.7"` — Next 16 doesn't correspond to a current stable release; likely a typo or unpinned pre-release. Worth checking the lockfile.

**Positives**

- `api-gateway/src/middleware/auth.ts` is a solid, centralized implementation: scoped JWT issuer/audience, Redis-backed logout blacklist, `requireRole`/`requirePermission`/`requireSelfOr`/`requireCompanyAccess`, refuses to start without `JWT_SECRET`.
- No hardcoded secrets found; `.env` is correctly gitignored.
- BGV webhook uses HMAC-SHA256 with `timingSafeEqual` — correct pattern.
- File-upload magic-byte validation exists and is solid where applied, just inconsistently (see #4).

## Code Quality & Consistency

- **Layered pattern (`controllers → services → repositories → routes → models`) is consistent across job-service, candidate-service, company-service**, but **resume-service breaks it** — no `repositories/`/`models/`, controller calls a flat storage service directly, mixing data access and business logic.
- **No shared custom error class or centralized error middleware** anywhere — every route handler repeats try/catch/log/500 boilerplate, and each service improvises its own error-detection convention (string match on `err.message === "FORBIDDEN"`, ad hoc `err.statusCode`, raw Postgres error codes like `23505`).
- **TypeScript is inconsistent**: api-gateway, interview-service, recording-service, notification-service, coding-assessment-service are TS (strict mode on); job-service, candidate-service, company-service, resume-service, parsing-service, pipeline-service are plain JS.
- **Each portal reinvents its own API client** (`src/lib/api.ts` in each of the three frontends) — near-identical `ApiError` class and token-refresh-on-401 logic, but with different localStorage key names and FormData/redirect handling. This should be a shared package.
- **Duplication between `shared/` (JS) and api-gateway (TS)**: two independent JWT middleware implementations, two separate Postgres pool configs (api-gateway's omits pool-size/timeout tuning). Resume-upload handling is near-duplicated between job-service and resume-service.
- **Linting/formatting is unenforced almost everywhere** — only frontend-recruiter has an `.eslintrc.json`; no Prettier config for the Node services or `shared/`, no ruff/black config for the Python services. Module-path style is also inconsistent (some files use the absolute Docker path `/app/shared/...`, siblings use relative paths).
- **Testing is heavily skewed**: api-gateway has a real Jest suite (7 API test files + unit tests/mocks); recording-service has 3 test files; frontend-candidate has exactly 1. **job-service, candidate-service, company-service, resume-service, frontend-admin, and frontend-recruiter have zero automated tests**, despite a 25KB manual TEST_STRATEGY.md.

## Bugs & Incomplete Features

- **chrome-extension was initially flagged as "unbuilt scaffolding" — this was wrong.** A closer pass found `src/background/service-worker.ts` (150 lines), `src/content/content-script.ts` (177 lines), `src/popup/popup.ts` + `popup.html`, and jest tests under `src/__tests__/` all fully implemented: lockdown session tracking, violation detection/batching to `/api/candidate-proctoring/events/batch`, keyboard/devtools/fullscreen guards, etc. The api-gateway route (`/api/candidate-proctoring`, `api-gateway/src/index.ts:218`) and the matching `POST /events/batch` handler in `proctoring-services/app/routers/proctoring.py:175` both exist, so the extension's backend integration is real. The only genuinely missing pieces were the `icons/icon{16,32,48,128}.png` files referenced by `manifest.json` — these have been generated (see Remediation Summary).
- **desktop-app is a real, working minimal implementation** — Electron kiosk shell with single-instance lock, deep-link handling, locked-down window/shortcuts, and a background-process scanner for Discord/Zoom/Teams/OBS/AnyDesk/TeamViewer/Skype.
- Domain services (coding-assessment, pipeline, notification, ai-services, proctoring-services) were spot-checked and appear functionally complete — real DB queries, Judge0 integration, scoring logic, PDF/offer flows, no mock/stub responses found.
- `tests/e2e/{admin,candidate,recruiter}` exist with real Playwright specs; the tautological assertion in `tests/e2e/recruiter/03-pipeline.spec.ts:35` has been fixed (see Remediation Summary).
- `api-gateway/src/routes/admin.ts:109` had a comment noting an evaluations query was a "placeholder" — resolved (see Remediation Summary).
- `database_backup.sql` at repo root is 0 bytes, untracked by git — could not be deleted from this session due to filesystem permissions; flagged for the user to delete manually.
- Almost no TODO/FIXME/stub markers found overall — the codebase is otherwise unusually clean of debt markers.

## Suggested Priorities

1. Add service-to-service auth (shared secret / mTLS / gateway-only network) so ai-services, proctoring-services, interview-service, and coding-assessment-service can't be called directly, bypassing the gateway.
2. ~~Fix the CORS fail-open defaults in interview-service, coding-assessment-service, and ai-services.~~ Done — see Remediation Summary.
3. Consolidate the duplicated JWT/auth middleware and DB pool setup into one shared implementation, and decide whether `shared/` should be the standard for all services or retired.
4. Extract a single shared frontend API client package for the three portals, with one token-storage convention (and consider moving off localStorage for tokens).
5. Add automated tests for the zero-coverage services (job/candidate/company/resume-service, frontend-admin/recruiter) before relying further on the manual TEST_STRATEGY.md.
6. ~~Decide the fate of chrome-extension (build it out or remove it) and resolve the judge0/JUDGE0_URL inconsistency.~~ Done — see Remediation Summary.

## Remediation Summary (2026-06-13)

The following fixes were applied after this review:

1. **Tautological e2e test** — `tests/e2e/recruiter/03-pipeline.spec.ts` now actually navigates to `/recruiter/pipeline` and asserts the page loads (not a login redirect) instead of `expect(found || true).toBe(true)`.
2. **CORS fail-open defaults** — `interview-service`, `coding-assessment-service`, and `ai-services` now fail closed (`origin: false`) when `ALLOWED_ORIGINS` is unset, matching api-gateway's pattern. `ai-services` was also missing `ALLOWED_ORIGINS` entirely in `docker-compose.yml`; added.
3. **bulk-candidates upload hardening** — `api-gateway/src/routes/bulk-candidates.ts` now has a multer `fileFilter` (extension + MIME allowlist for CSV/ZIP fields), a `validateBulkUpload` middleware doing post-upload magic-byte checks (rejecting disguised binaries), file-size limits, and a router-level error handler for multer errors.
4. **frontend-candidate Next.js version** — investigated `"next": "^16.1.7"`; confirmed it's a real, installed version (not a typo), so left as-is. It remains a cross-portal version inconsistency vs. frontend-admin/recruiter's Next 14.2 — worth aligning eventually but not a bug.
5. **judge0/JUDGE0_URL** — `docker-compose.yml` now includes a fully self-contained Judge0 deployment (`judge0`, `judge0-workers`, `judge0-db`, `judge0-redis`), and `coding-assessment-service`'s `JUDGE0_URL` points at the in-network `judge0` service. `.env.example` and `WORKFLOW.md` updated accordingly.
6. **admin.ts evaluations placeholder** — `total_evaluations` and `evaluationsByRecommendation` in `/admin/stats` now query the real `candidate_final_evaluations` table (added by `api-gateway/db/32-final-evaluation.sql`), using `COALESCE(override_recommendation, recommendation)`.
7. **database_backup.sql** — added `database_backup.sql`, `*-backup.sql`, `*.sql.gz` to `.gitignore` to prevent future accidental commits. The existing 0-byte file itself could not be removed from this session (filesystem permissions) — delete it manually.
8. **chrome-extension** — corrected the prior "unbuilt scaffolding" assessment (the extension was already fully implemented) and generated the four missing icon files (`icons/icon16.png`, `icon32.png`, `icon48.png`, `icon128.png`) referenced by `manifest.json`. Note: `npm install` for this package could not be verified in this session due to a host-filesystem (virtiofs) issue causing `ENOTEMPTY` errors on rename during install — this is an environment quirk, not a code issue; run `npm install && npm run build` locally to confirm the webpack build.
