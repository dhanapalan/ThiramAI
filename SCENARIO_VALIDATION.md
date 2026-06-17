# Scenario Validation & Docker Services Audit

Date: 2026-06-13

This document validates that each portal feature is wired end-to-end (UI → api-gateway → microservice/DB → real query, not a mock/stub), and assesses whether the 25-service `docker-compose.yml` is right-sized.

---

## 1. frontend-admin — scenario validation

| Feature | Status | Evidence |
|---|---|---|
| Dashboard | ✅ Fully wired | `/admin/stats`, `/admin/audit`, `/admin/queue-health`, `/config/ai-models` — all real SQL/Redis (companies, users, candidates, jobs, applications, interviews, candidate_final_evaluations). |
| Companies | ✅ Full CRUD | `companies.ts` (list/create/patch) + `admin.ts` company detail (joins companies/users/jobs, dynamic UPDATE across ~18 columns), incl. audit_log entries. |
| Users | ⚠️ Partial | List + status toggle (`PATCH /users/:id`) are real. No create/delete from the Users list (delete exists only via Company detail view). |
| Roles | ⚠️ Partial | Create/list/detail real (`roles.ts`, real INSERT + permission assignment + audit log). **No edit or delete** for roles in route or UI. |
| Job Categories | ✅ Full CRUD | `admin.ts` GET/POST/PUT/DELETE against `job_prompt_categories` (table defined in `38-job-prompt-categories.sql`), incl. unique-slug conflict handling. |
| Subscriptions | ❌ **Not wired** | `subscriptions/page.tsx` is **static JSX** — a hardcoded array of plan tiers, no `api.*` calls at all. `billing.ts` and `28-company-subscriptions.sql` exist but aren't used by this page. |
| Analytics | ⚠️ Partial | Reuses `/admin/stats` (real aggregations) — functional but no dedicated analytics endpoint, no filters/drill-down. |
| AI Models | ⚠️ Partial | Real enable/disable toggle against `ai_models` table (`27-platform-config.sql`). No add/remove model. |
| Feature Flags | ⚠️ Partial | Same pattern as AI Models — real toggle against `feature_flags`, no create/delete. |
| Security / Logs | ⚠️ Partial | Both read from `/audit` (real `audit_log` query). Security page's "Active Sessions" is a static placeholder (`—`), no session-management endpoint. |

**Admin portal takeaway:** Companies and Job Categories are production-grade. Everything else is genuinely DB-backed but several screens are read-only or missing edit/delete actions, and **Subscriptions is entirely a mock screen** — the highest-priority gap if billing/plan management is in scope.

---

## 2. frontend-recruiter — scenario validation

All ~20 feature areas (jobs, candidates, pipeline, interviews, assessments, question banks, offers, proctoring, search, reports, settings, agency candidates/jobs, engineer feedback/interviews, external interviews, BGV requests, billing, interview room, embedded admin) verified **✅ fully wired** — every screen traces to a real SQL query or a genuinely-implemented proxied microservice:

- **Jobs/Candidates/Pipeline** — full CRUD via `jobs.ts`, `candidates.ts`, `pipeline.ts` (drag-drop stage moves, notes, overrides).
- **Interviews / live room** — proxied to interview-service; real Socket.IO server + WebRTC signaling (`signaling.ts`), not stubbed.
- **Assessments / question bank** — proxied to coding-assessment-service; full CRUD incl. bulk question import, real Judge0 client (`judge0.ts`).
- **Offers** — proxied to pipeline-service (PDF/email generation).
- **Proctoring** — proxied to proctoring-services; real weighted risk-scoring engine (tab switches, face-not-detected, etc.).
- **Search** — real SQL filtering/autocomplete endpoints.
- **Reports** — 7 real analytics endpoints incl. CSV/PDF export.
- **BGV** — 9-route router incl. vendor webhook ingestion (real external integration pattern).
- **Billing** — real Stripe SDK (`import Stripe from "stripe"`), checkout/portal/webhook all implemented.
- **Embedded admin** (audit/companies/queue/settings/users) — 714-line `admin.ts` router, all real.

**Recruiter portal takeaway:** This is the most mature portal — no mock/stub findings across any of the ~20 areas.

---

## 3. frontend-candidate — scenario validation

All ~12 feature areas verified **✅ fully wired**:

- **Dashboard/Jobs/Applications/Results/Notifications/Profile** — real joins against `applications`, `jobs`, `companies`, `candidate_pipeline`, `interviews`, `ai_voice_sessions`, `notifications`, candidate skill/experience/education/resume tables.
- **Interview room** — real Socket.IO + WebRTC signaling to interview-service (join-room, offer/answer/ICE, recording, proctoring monitor).
- **Schedule / invite token flow** — `SELECT ... FOR UPDATE` transactional slot booking (interview-service `slots.ts`).
- **Assessments / take flow** — real session lookup/creation + Judge0 integration via coding-assessment-service.
- **AI-interview-start (pre-auth)** — JWT-verified invite/respond/slots/book flow against `ai_interview_invitations`/`interview_slots`.
- **Offers (token-based signing)** — proxies to pipeline-service `offer.controller.js` → real `UPDATE offers SET offer_status=..., signed_at=NOW()...` on `signing_token`.

**Candidate portal takeaway:** No mock pages found — every screen is genuinely backed.

---

## 4. Overall scenario findings

Only **2 real gaps** across all 3 portals (~42 feature areas total):

1. **frontend-admin → Subscriptions is a static mockup** (no API calls at all). If plan/subscription management is a real requirement, this needs to be built against the existing `billing.ts` + `28-company-subscriptions.sql`.
2. **frontend-admin → Roles has no edit/delete**, and **Users list has no create/delete** (workarounds exist via Company-detail view, but not from the natural entry points).

Everything else — including the higher-risk integrations (Stripe billing, Judge0 code execution, Socket.IO/WebRTC interviews, BGV vendor webhooks, AI proctoring risk scoring, AI interview invites, offer-signing) — is real, DB-backed, and not mocked.

---

## 5. Docker Compose services audit — is 25 services necessary?

### Inventory (25 services, grouped)

| Group | Services | Count |
|---|---|---|
| Infrastructure | postgres, redis, nginx, minio | 4 |
| Frontends | frontend-candidate, frontend-recruiter, frontend-admin | 3 |
| Gateway | api-gateway | 1 |
| Domain microservices (Node/Python) | company-service, job-service, candidate-service, resume-service, parsing-service, pipeline-service, interview-service, notification-service, ai-services, proctoring-services, coding-assessment-service, recording-service | 12 |
| Code execution sandbox | judge0, judge0-workers, judge0-db, judge0-redis | 4 |
| Document conversion | converter (Gotenberg) | 1 |

### Assessment

**Genuinely justified as separate services:**
- `postgres`, `redis`, `nginx`, `frontend-*`, `api-gateway` — standard, no change needed.
- `interview-service` — real-time Socket.IO/WebRTC + AI voice; benefits from independent scaling and its own healthcheck/restart profile.
- `ai-services` (Python/FastAPI) and `proctoring-services` (Python/FastAPI) — different language runtime than the Node services, legitimately separate.
- `coding-assessment-service` + Judge0 stack — Judge0 *requires* `privileged: true` containers for sandboxed code execution and ships with its own Postgres/Redis by upstream design (isolation for security — you don't want untrusted code execution sharing a DB/queue with the main app). This 4-container block is heavy but not really "extra" — it's the cost of safely running arbitrary candidate code.
- `recording-service` + `minio` — S3-compatible storage for interview recordings; reasonable to keep separate from the main DB-backed services since it's storage-heavy and could move to real S3 in prod (minio is the local-dev stand-in).

**Questionable / candidates for consolidation:**
- **company-service (1017 lines), job-service (541), candidate-service (333), resume-service (256), pipeline-service (841), notification-service (1752)** — six small/medium Node services that all share the *same* Postgres instance, the *same* Redis, near-identical Dockerfiles/env vars, and are all proxied through api-gateway with no independent scaling or differing tech stack. Combined they're ~3,700 lines — smaller than api-gateway itself. Splitting these into separate containers buys microservice *isolation* but at real cost: 6x build/deploy pipelines, 6x healthchecks, 6x cold-start overhead, and (per the earlier code review) duplicated JWT middleware/DB pool setup across all of them. For a team this size and a single shared DB, a **modular monolith** (one Node service with `company/`, `job/`, `candidate/`, `resume/`, `pipeline/`, `notification/` as internal modules behind the existing route boundaries) would cut ~5 containers with minimal architectural loss — you can always extract one back out later if it needs independent scaling.
- **`parsing-service`** — initially looked empty (a Node/TS line-count check returned 0), but it's actually a substantial **Python/FastAPI** service (2,371 lines) with dedicated extractors for contact info, education, experience, skills, certifications, and projects, plus a 529-line `parser.py`. This is a real, independently-justified service — correction to the earlier note, no action needed.
- **`converter` (Gotenberg)** — only one call site (`resume-service/src/controllers/resume.controller.js`, for PDF conversion). A full Gotenberg container (itself wraps Chromium/LibreOffice) for a single conversion path is heavy; consider a lighter PDF lib (e.g., `pdf-lib`/`puppeteer` already likely available) or gating this behind a Compose profile so it's optional.
- **`minio`** — only needed if `STORAGE_DRIVER=s3`; default is `local` (writes to `/data/recordings` volume). Could be moved behind a Compose profile (`--profile s3`) so default `docker compose up` doesn't start it.

### Recommendation

The **count itself (25) isn't wrong for the feature set** — real-time interviews, sandboxed code execution, AI proctoring, AI resume parsing, and BGV/billing integrations legitimately pull in extra runtimes (several are different language stacks: Python for ai-services/proctoring-services/parsing-service, Judge0 as a third-party image). But roughly **5 containers are avoidable overhead** without losing functionality:

1. Use Compose **profiles** to make `judge0`/`judge0-workers`/`judge0-db`/`judge0-redis` (coding assessments — only needed if that feature is enabled) and `minio` (only if `STORAGE_DRIVER=s3`; default is local disk) opt-in — `docker compose up` for core flows becomes ~20 containers instead of 25, and the judge0 stack's `privileged: true` requirement (a real security consideration) is only incurred when actually testing coding assessments.
2. `converter` (Gotenberg) has a single call site for resume PDF conversion — consider a lighter in-process PDF library to drop this container, or fold it into the same opt-in profile as judge0/minio.
3. Medium-term: consider merging company/job/candidate/resume/pipeline/notification services (6 small/medium Node services, ~3,700 lines combined, sharing one Postgres/Redis, near-identical Dockerfiles) into one "core" service with internal module boundaries — this removes the duplicated JWT/DB-pool setup flagged in the earlier code review and cuts up to 5 containers, while keeping the option to re-extract any one of them later if it needs independent scaling. This is more invasive than #1/#2 and should be weighed against team workflow (independent deploys) before doing it.
