# Hiring Platform — Workflow & Architecture Document

> Generated: 2026-03-18
> Covers: All three portals (Super Admin, Recruiter, Candidate) + API Gateway

---

## Table of Contents

1. [System Architecture](#1-system-architecture)
2. [Portal Overview](#2-portal-overview)
3. [Authentication & Roles](#3-authentication--roles)
4. [Super Admin Portal Workflows](#4-super-admin-portal-workflows)
5. [Recruiter Portal Workflows](#5-recruiter-portal-workflows)
6. [Candidate Portal Workflows](#6-candidate-portal-workflows)
7. [Cross-Portal Workflows](#7-cross-portal-workflows)
8. [API Reference Summary](#8-api-reference-summary)
9. [Environment Variables](#9-environment-variables)
10. [Validation Report](#10-validation-report)

---

## 1. System Architecture

```
                        ┌────────────────────────────────────────────────┐
                        │              nginx Reverse Proxy               │
                        │   Port 80 → Candidate   Port 8080 → Recruiter  │
                        └──────────────┬─────────────────────────────────┘
                                       │
                        ┌──────────────▼──────────────┐
                        │        API Gateway :4000    │
                        │   Express + JWT + RBAC      │
                        │   Rate limiting · CORS      │
                        └──┬──────┬──────┬──────┬──────┘
                           │      │      │      │
              ┌────────────┘      │      │      └─────────────────┐
              ▼                   ▼      ▼                        ▼
   ┌──────────────────┐  ┌──────────┐  ┌──────────────┐  ┌──────────────┐
   │ Interview Service│  │AI Service│  │  Proctoring  │  │  Pipeline /  │
   │   :5000 (WS)     │  │  :8000   │  │  Service     │  │  Notification│
   │  Voice AI · STT  │  │  Claude  │  │  :8001       │  │  :4006/:4007 │
   └──────────────────┘  └──────────┘  └──────────────┘  └──────────────┘
              │                   │                                │
              └───────────────────┴────────────────────────────────┘
                                       │
                        ┌──────────────▼──────────────┐
                        │    PostgreSQL :5432         │
                        │    Redis :6379              │
                        └─────────────────────────────┘
```

### Services

| Service | Port | Purpose |
|---|---|---|
| API Gateway | 4000 | Auth, RBAC, request routing, BGV, analytics, billing |
| Interview Service | 5001 | WebSocket sessions, voice AI, STT/TTS |
| AI Services | 8000 | JD generation, candidate ranking, evaluation |
| Proctoring Services | 8001 | Proctoring event capture & trust scoring |
| Pipeline Service | 4006 | Pipeline stages, offer generation, PDF |
| Notification Service | 4007 | Email (SMTP + BullMQ), Pusher real-time |
| Coding Assessment | 4008 | Test management, code execution (Judge0) |
| PostgreSQL | 5432 | Primary datastore |
| Redis | 6379 | Queue backend (BullMQ), session cache |
| nginx | 80, 8080 | Reverse proxy, WebSocket upgrade |
| Gotenberg | 3003 | DOCX→PDF conversion |

---

## 2. Portal Overview

| Portal | URL | Users |
|---|---|---|
| **Candidate** | `http://localhost:3000` (port 80 via nginx) | Job applicants |
| **Recruiter** | `http://localhost:3001` (port 8080 via nginx) | Recruiters, HR, Managers, Engineers, Agency, BGV partners |
| **Super Admin** | `http://localhost:3002` | Platform administrators only |

### Frontend Tech Stack
- Next.js 14 (App Router) · TypeScript · Tailwind CSS
- Client-side JWT auth with automatic refresh
- Role-based route guards (`RoleGuard`, `AdminGuard`)

---

## 3. Authentication & Roles

### 3.1 Staff Authentication (Recruiter & Admin portals)

```
POST /api/auth/login  →  { accessToken, refreshToken, user }
POST /api/auth/refresh  →  { accessToken, refreshToken }
GET  /api/auth/me  →  { id, email, roles[], permissions[] }
POST /api/auth/logout
```

Token storage:
- **Recruiter portal**: `accessToken` / `refreshToken` in `localStorage`
- **Admin portal**: `adminAccessToken` / `adminRefreshToken` in `localStorage`

### 3.2 Candidate Authentication (OTP-based)

```
POST /api/candidate-auth/signup   →  creates candidate record
POST /api/candidate-auth/login    →  sends OTP to email
POST /api/candidate-auth/verify-otp  →  { accessToken, refreshToken }
POST /api/candidate-auth/refresh
POST /api/candidate-auth/logout
```

Token storage: `candidate_token` / `candidate_refresh` in `localStorage`

### 3.3 Roles & Permissions Matrix

| Role | Key Permissions |
|---|---|
| `admin` | All permissions (platform-level) |
| `manager` | All company-level: users, jobs, candidates, interviews, reports, billing |
| `recruiter` | Jobs, candidates, interviews, pipeline, offers, BGV, reports |
| `hr` | Jobs (edit), candidates, interviews, reports, view billing |
| `engineer` | Conduct interviews, view candidates, AI results |
| `cxo` | View jobs, candidates, interviews, reports, AI results |
| `bgv_partner` | `view_bgv_requests`, `submit_bgv_report` |
| `agency` | `view_assigned_jobs`, `manage_agency_candidates` |
| `external_interviewer` | `conduct_external_interview`, `view_assigned_interviews` |
| `candidate` | Apply to jobs, view interviews |

### 3.4 Invitation Flow (Staff Onboarding)

```
Recruiter/Admin                        Invitee
      │                                    │
      ├─ POST /api/invitations/send ──────→│ Email with /invite?token=...
      │  { email, roleId, companyId }      │
      │                                    ├─ GET /api/invitations/:token
      │                                    │  (validates token, returns role info)
      │                                    │
      │                                    ├─ POST /api/invitations/:token/accept
      │                                    │  { firstName, lastName, password }
      │                                    │
      │←──────── User created, JWT ────────┘
```

---

## 4. Super Admin Portal Workflows

**URL**: `http://localhost:3002`
**Guard**: `AdminGuard` — requires `roles.includes("admin")`

### 4.1 Pages & Routes

| Route | Page | API Calls |
|---|---|---|
| `/dashboard` | Platform Dashboard | `GET /admin/stats`, `GET /admin/audit?limit=10` |
| `/companies` | Company List | `GET /admin/companies`, `POST /admin/companies`, `PATCH /admin/companies/:id` |
| `/companies/:id` | Company Detail | `GET /admin/companies/:id`, `PATCH /admin/companies/:id` |
| `/subscriptions` | Subscription Overview | Static info page |
| `/users` | All Users | `GET /admin/users`, `PATCH /admin/users/:id` |
| `/roles` | Roles & Permissions | `GET /roles`, `GET /roles/:id`, `POST /roles` |
| `/security` | Security & Audit | `GET /admin/audit` |
| `/ai-models` | AI Model Config | `GET /config/ai-models`, `PUT /config/ai-models/:id` |
| `/feature-flags` | Feature Flags | `GET /config/feature-flags`, `PUT /config/feature-flags/:id` |
| `/logs` | System Logs | `GET /admin/audit` |
| `/analytics` | Usage Analytics | `GET /admin/stats` |

### 4.2 Company Onboarding Workflow

```
Admin creates company  →  POST /admin/companies
   { name, slug, domain, industry }
       ↓
Company record created → free subscription auto-assigned
       ↓
Admin invites first Manager → POST /invitations/send
   { email, roleId: manager, companyId }
       ↓
Manager accepts invite → sets up team, jobs, etc.
```

### 4.3 Platform Stats Available

`GET /api/admin/stats` returns:
- `overview`: total/active companies, users, candidates, jobs (open/total), applications (total + 30d), interviews (total/completed), total hired
- `applicationsByStatus`: per-stage counts
- `candidateTrend`: daily new candidates (last 30 days)
- `evaluationsByRecommendation`: AI recommendation distribution

---

## 5. Recruiter Portal Workflows

**URL**: `http://localhost:3001`
**Guard**: `RoleGuard` — any staff role

### 5.1 Job Creation Workflow

```
Recruiter                              AI Service
    │                                      │
    ├─ Navigate to /recruiter/jobs/create  │
    ├─ Enter job prompt / requirements     │
    ├─ POST /api/jd/generate ─────────────→│ Claude generates JD
    │←─────── Generated JD ────────────────┤
    │                                      │
    ├─ Review / edit JD in editor          │
    ├─ POST /api/jobs/from-jd              │
    │  { title, description, skills[] }    │
    │←─── Job created (status: draft) ─────┤
    │                                      │
    ├─ Add skills, location, salary        │
    ├─ POST /api/jobs/:id/publish          │
    │←─── Job status: open ────────────────┤
```

**Pages**: `/recruiter/jobs` → `/recruiter/jobs/create` → `/recruiter/jobs/:id`

### 5.2 Candidate Sourcing & Application Workflow

```
Candidate applies → POST /api/candidate/apply  { jobId }
                           ↓
Application created (status: applied)
                           ↓
Resume parsed automatically (BullMQ queue)
  → POST /api/resumes (upload)
  → AI extracts skills, experience
                           ↓
Recruiter views: GET /api/candidates?jobId=...
  → AI ranking score appears per candidate
                           ↓
Recruiter reviews candidate: GET /api/candidates/:id
  → View resume, skills match, AI score
                           ↓
Move pipeline: PATCH /api/pipeline/:candidateId/stage
  { status: "screening" | "interview" | "offer" | "hired" | "rejected" }
```

**Pages**: `/recruiter/candidates` → `/recruiter/candidates/:id` → `/recruiter/candidates/:id/:jobId/evaluation`

### 5.3 Interview Scheduling Workflow

```
Recruiter                    Candidate                 Interview Service
    │                            │                          │
    ├─ POST /api/interviews ──────────────────────────────→ │
    │  { candidateId, jobId,     │                          │
    │    scheduledAt, type,      │                          │
    │    panelMembers[] }        │                          │
    │←─ Interview created ──────────────────────────────── │
    │                            │                          │
    │  Email sent to candidate ──→ Notification             │
    │  (notification-service)    │                          │
    │                            │                          │
    │  Candidate confirms slot   │                          │
    │  (schedule/:inviteToken)   │                          │
    │                            │                          │
    ├─── On interview day ──────────────────────────────── │
    ├─ POST /api/sessions/:id/start                         │
    │←─ { roomId, token } ──────────────────────────────── │
    │                            │                          │
    ├─ Join room ────────────────├─ Join room ──────────────┤
    │  /interview/room/:roomId   │  /interviews/:roomId     │
    │                            │                          │
    │  Live AI analysis (sidebar)│  Voice AI Q&A            │
    │  Proctoring active         │  Proctoring monitoring   │
    │                            │                          │
    ├─ PATCH /api/interviews/:id { status: "completed" }    │
    │                            │                          │
    │  Submit feedback ──────────→ POST /api/interviews/:id/feedback
```

**Pages**: `/recruiter/interviews` → `/recruiter/interviews/:id` → `/interview/room/:roomId`

### 5.4 AI Voice Interview Workflow

```
Candidate in room
    │
    ├─ POST /api/voice-interview/questions  { sessionId, jobId }
    │←─ { questions[] }  (AI-generated for the role)
    │
    ├─ Candidate answers (audio captured)
    ├─ POST /api/voice-interview/stt  { audio }
    │←─ { transcript }
    │
    ├─ POST /api/voice-interview/evaluate  { questionId, transcript }
    │←─ { score, feedback }
    │
    ├─ POST /api/voice-interview/tts  { text }
    │←─ { audioBuffer }  (next question spoken aloud)
    │
    └─ POST /api/voice-interview/report  { sessionId }
       ←─ Final AI evaluation report saved
```

### 5.5 Coding Assessment Workflow

```
Recruiter creates test → POST /api/coding/tests  { title, duration }
    ↓
Add questions → POST /api/coding/tests/:id/questions
    ↓
Invite candidate → POST /api/coding/tests/:id/invite  { candidateId }
    ↓                Email with assessment token
Candidate takes test → /assessments/take?token=...
    ↓
Code submitted → Judge0 execution
    ↓
Results scored → visible in /recruiter/assessments/:id
```

**Pages**: `/recruiter/assessments` → `/recruiter/assessments/create` → `/recruiter/assessments/:id` → `/recruiter/assessments/:id/add-question`

### 5.6 Proctoring Workflow

```
Assessment starts → Proctoring session created
    ↓
Candidate's webcam / screen monitored
ProctoringBar visible to candidate
    ↓
Events captured:
  - Tab switch / window blur
  - Face detection (absent / multiple)
  - Audio events
    ↓
POST /api/candidate-proctoring/events  { type, severity, metadata }
    ↓
Trust score computed (0–100)
    ↓
Recruiter reviews → /recruiter/proctoring/:id
  - Event timeline
  - Trust score breakdown
  - Flag/unflag events
```

### 5.7 Offer Management Workflow

```
Recruiter                        Candidate
    │                                │
    ├─ POST /api/pipeline/offers ────→ Offer created (status: draft)
    │  { candidateId, jobId,         │
    │    salary, startDate, etc. }   │
    │                                │
    ├─ GET /api/pipeline/offers/:id/pdf  Download draft PDF
    │                                │
    ├─ PATCH /api/offers/:id/send    │
    │  { expiresInDays, notes }      │
    │←─ { signingUrl, offer }        │
    │                                │
    │  Email sent ───────────────────→ "You have an offer"
    │  (notification-service)        │
    │                                │
    │                                ├─ Open /offers/:token
    │                                ├─ View offer details + PDF
    │                                │
    │                                ├─ Type signature name
    │                                ├─ POST /api/offers/sign/:token
    │                                │  { action: "accept", signatureName }
    │                                │←─ Offer status: accepted
    │                                │
    │←─ Offer updated ───────────────┤
    │  (pipeline shows: hired)       │
```

**Pages**: `/recruiter/offers` (list + send modal + copy signing link)

### 5.8 Background Verification Workflow

```
Recruiter                    BGV Partner               Vendor API
    │                            │                         │
    ├─ POST /api/bgv             │                         │
    │  { candidateId, type }     │                         │
    │←─ BGV request (pending)    │                         │
    │                            │                         │
    ├─ PATCH /api/bgv/:id/assign │                         │
    │  { assignedTo: userId }    │                         │
    │                            │                         │
    ├─ PATCH /api/bgv/:id/initiate                         │
    │───────────────────────────────────────────────────→  │
    │  (calls vendor REST API)   │  status: in_progress    │
    │←─ { vendorRef }            │                         │
    │                            │                         │
    │ Vendor webhook ─────────────────────────────────────→│
    │  POST /api/bgv/webhook/:vendorKey                    │
    │  HMAC-SHA256 verified                                │
    │  status mapped → our enum                            │
    │                            │                         │
    │                            ├─ View assigned requests  │
    │                            │  /bgv/requests          │
    │                            │                         │
    │                            ├─ PATCH /api/bgv/:id/status
    │                            ├─ POST /api/bgv/:id/report
    │                            │  { reportUrl }          │
    │                            │←─ status: completed     │
    │←─ Notified ────────────────┤                         │
```

**Pages**: `/bgv/requests` (list) → `/bgv/requests/:id` (detail + actions)

### 5.9 Analytics & Reports Workflow

```
GET /api/analytics/overview         → 6 KPI cards
GET /api/analytics/funnel           → Application stage funnel
GET /api/analytics/time-to-hire     → Avg/median days, by job, monthly trend
GET /api/analytics/source-of-hire   → Applications + hires by source channel
GET /api/analytics/scorecards       → Per-interviewer scores

Export:
GET /api/analytics/export/csv?report=funnel|time-to-hire|source-of-hire|scorecards
GET /api/analytics/export/pdf?report=funnel|time-to-hire|scorecards
```

**Page**: `/recruiter/reports` — Tabs: Funnel · Time-to-Hire · Source of Hire · Scorecards

### 5.10 Billing & Subscription Workflow

```
GET  /api/billing/plans             → Plan catalogue (Free/Starter/Pro/Enterprise)
GET  /api/billing/subscription      → Current plan + live usage meters
GET  /api/billing/invoices          → Invoice history

Upgrade (Stripe required):
POST /api/billing/checkout  { planName, billingCycle }
 →  Returns Stripe Checkout URL → redirect browser

Manage (Stripe required):
POST /api/billing/portal
 →  Returns Stripe Customer Portal URL → redirect browser

Cancel / Reactivate:
POST /api/billing/cancel      → Sets cancel_at_period_end = true
POST /api/billing/reactivate  → Clears cancel_at_period_end

Stripe Webhooks:
POST /api/billing/webhook  (raw body, HMAC verified)
  customer.subscription.created/updated  → sync plan + dates
  customer.subscription.deleted          → downgrade to Free
  invoice.paid                           → record invoice
  invoice.payment_failed                 → mark past_due
```

**Usage Meters** (live, from DB):
- Active jobs count (`jobs WHERE status='open'`)
- Active users (`users WHERE status='active'`)
- AI calls this month (`usage_records WHERE metric='ai_call'`)
- BGV checks this month (`usage_records WHERE metric='bgv_check'`)

**Page**: `/billing` — Tabs: Overview · Plans · Invoices

---

## 6. Candidate Portal Workflows

**URL**: `http://localhost:3000`
**Guard**: OTP auth — `candidate_token` in localStorage

### 6.1 Pages & Routes

| Route | Page | API Calls |
|---|---|---|
| `/login` | OTP Login | `POST /candidate-auth/login`, `POST /candidate-auth/verify-otp` |
| `/jobs` | Browse Jobs | `GET /candidate/jobs` |
| `/applications` | My Applications | `GET /candidate/applications` |
| `/interviews` | My Interviews | `GET /candidate/interviews` |
| `/interviews/:roomId` | Interview Room | WebSocket + voice AI |
| `/interviews/schedule/:inviteToken` | Schedule from Invite | `GET /interviews/invite/:token`, `POST /interviews/schedule` |
| `/assessments` | My Assessments | `GET /candidate-coding/candidate/sessions` |
| `/assessments/take` | Take Assessment | `GET /candidate-coding/sessions/:id` |
| `/profile` | My Profile | `GET /candidate/profile`, `PATCH /candidate/profile` |
| `/notifications` | Notifications | `GET /candidate/notifications` |
| `/results` | Results | `GET /candidate/results` |
| `/offers/:token` | View & Sign Offer | `GET /api/offers/sign/:token` (public) |

### 6.2 Job Application Workflow

```
Candidate                              API Gateway
    │                                      │
    ├─ Browse /jobs ──────────────────────→ GET /candidate/jobs
    │←─ Open job listings ─────────────────┤
    │                                      │
    ├─ Click "Apply" ─────────────────────→ POST /candidate/apply
    │  { jobId }                           │
    │←─ Application created ───────────────┤
    │                                      │
    │  Resume upload (optional) ──────────→ POST /candidate/resumes
    │                                      │  (multipart/form-data)
    │                                      │  BullMQ → parsing → AI ranking
    │                                      │
    ├─ View status at /applications        │
    │←─ GET /candidate/applications ───────┤
    │  { status: applied → screening → interview → offer → hired }
```

### 6.3 Offer Signing Workflow (Public — no auth required)

```
Candidate receives email with link: /offers/:token

    ├─ GET /api/offers/sign/:token   (public endpoint)
    │←─ Offer details (salary, start date, expiry)
    │
    ├─ Download PDF: GET /api/offers/sign/:token/pdf
    │
    ├─ If expired → status banner: "This offer has expired"
    ├─ If accepted/declined → status banner only
    │
    ├─ Accept flow:
    │   Type full name in signature field
    │   POST /api/offers/sign/:token  { action: "accept", signatureName }
    │←─ Offer status: accepted
    │
    ├─ Decline flow:
    │   Click Decline → confirmation step
    │   POST /api/offers/sign/:token  { action: "decline" }
    │←─ Offer status: declined
```

### 6.4 Interview Room (Candidate side)

```
Candidate joins: /interviews/:roomId
    │
    ├─ GET /api/candidate/interviews/room/:roomId
    │←─ { sessionToken, config }
    │
    ├─ WebSocket connection to interview-service:5000
    │
    ├─ Voice interview panel active:
    │   VoiceInterviewPanel.tsx
    │   LiveTelemetryPanel.tsx
    │
    ├─ ProctoringBar.tsx monitors:
    │   - Camera feed (face detection)
    │   - Tab focus events
    │   POST /api/candidate-proctoring/events
    │
    ├─ AI asks questions via TTS audio
    ├─ Candidate answers → STT transcript
    ├─ AI evaluates each answer
    │
    └─ Session ends → results at /results
```

---

## 7. Cross-Portal Workflows

### 7.1 End-to-End Hiring Funnel

```
[CANDIDATE PORTAL]          [RECRUITER PORTAL]           [ADMIN PORTAL]
      │                            │                           │
  Signup / Login              Plan & publish job         Monitor platform
      │                            │                           │
  Browse & apply ──────────→ Application received           View stats
      │                            │                           │
  Resume uploaded ─────────→ AI parsing + ranking            │
      │                            │                           │
  Assessment invite ←──────  Schedule assessment             │
  Take coded test ──────────→ Results + proctoring report    │
      │                            │                           │
  Interview invite ←────────  Schedule interview             │
  Join interview room ──────→ Live panel + AI analysis       │
      │                            │                           │
  Receive offer email ←─────  Generate + send offer          │
  Sign offer ───────────────→ Offer accepted → Hired         │
      │                            │                           │
  BGV initiated ←───────────  BGV request created         Billing tracked
  BGV completed ────────────→ Report submitted               │
      │                            │                           │
                             Analytics updated ──────────→ Platform KPIs
```

### 7.2 Notification Triggers

| Event | Recipient | Channel |
|---|---|---|
| Application received | Recruiter | Internal dashboard |
| Interview scheduled | Candidate | Email |
| Offer sent | Candidate | Email (with signing link) |
| Offer accepted/declined | Recruiter | Dashboard notification |
| BGV completed/failed | Recruiter | Dashboard notification |
| Invoice paid | Admin/Manager | Email |
| Invoice payment failed | Admin/Manager | Email |

### 7.3 Real-time Events (Pusher)

Pusher channels are used for real-time updates in:
- Live interview analysis sidebar
- Notification badge count in candidate sidebar
- Proctoring alerts

---

## 8. API Reference Summary

### Public Endpoints (no auth)

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/login` | Staff login |
| POST | `/api/auth/refresh` | Refresh access token |
| POST | `/api/candidate-auth/signup` | Candidate registration |
| POST | `/api/candidate-auth/login` | Send OTP |
| POST | `/api/candidate-auth/verify-otp` | Verify OTP → tokens |
| GET | `/api/offers/sign/:token` | View offer (public) |
| POST | `/api/offers/sign/:token` | Accept/decline offer |
| GET | `/api/offers/sign/:token/pdf` | Download offer PDF |
| POST | `/api/bgv/webhook/:vendorKey` | BGV vendor webhook (HMAC) |
| POST | `/api/billing/webhook` | Stripe webhook (HMAC) |
| GET | `/api/billing/plans` | Public plan catalogue |
| GET | `/health` | API Gateway health check |

### Authenticated — Recruiter/HR/Manager

| Method | Path | Permission |
|---|---|---|
| GET/POST | `/api/jobs` | `view_jobs` / `create_job` |
| GET/PATCH | `/api/candidates` | `view_candidates` |
| GET/POST | `/api/interviews` | `schedule_interview` / `view_interviews` |
| GET/PATCH | `/api/pipeline` | `view_pipeline` / `manage_pipeline` |
| GET/POST | `/api/bgv` | `manage_bgv` / `view_bgv_requests` |
| GET | `/api/analytics/*` | `view_reports` |
| GET | `/api/analytics/export/*` | `export_reports` |
| GET | `/api/billing/subscription` | `view_billing` |
| POST | `/api/billing/checkout` | `manage_billing` |

### Authenticated — Admin

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/stats` | Platform-wide KPIs |
| GET/PATCH | `/api/admin/companies` | All tenants |
| GET/PATCH | `/api/admin/users` | All users |
| GET | `/api/admin/audit` | Audit log |
| GET | `/api/admin/queue-health` | BullMQ queue stats |
| GET/PUT | `/api/config/feature-flags` | Feature flag management |
| GET/PUT | `/api/config/ai-models` | AI model configuration |

---

## 9. Environment Variables

### Required for all environments

```bash
# Database
POSTGRES_USER=postgres
POSTGRES_PASSWORD=changeme
POSTGRES_DB=hiring_platform

# Redis
REDIS_URL=redis://redis:6379

# JWT
JWT_SECRET=<64-char random hex>

# CORS
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001,http://localhost:3002

# Frontend URLs
NEXT_PUBLIC_API_URL=http://localhost:4000/api
NEXT_PUBLIC_SOCKET_URL=http://localhost:5001
CANDIDATE_APP_URL=http://localhost:3000
```

### Required for AI features

```bash
ANTHROPIC_API_KEY=sk-ant-...       # Claude (JD gen, evaluation)
OPENAI_API_KEY=sk-...              # STT/TTS fallback
ELEVENLABS_API_KEY=...             # TTS voice synthesis
LLM_MODEL=gpt-4o-mini
```

### Required for Email

```bash
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=your-username
SMTP_PASS=your-password
EMAIL_FROM=noreply@hiringplatform.com
```

### Required for Real-time (Pusher)

```bash
PUSHER_APP_ID=...
PUSHER_KEY=...
PUSHER_SECRET=...
PUSHER_CLUSTER=ap2
```

### Optional / Feature-specific

```bash
# Stripe (Billing)
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...

# BGV Vendor
BGV_VENDOR_URL=https://api.vendor.com
BGV_VENDOR_API_KEY=...
BGV_WEBHOOK_SECRET=...
```

### Start with Docker Compose

```bash
cp .env.example .env
# Fill in required values above
docker compose up --build
```

This starts the core stack (frontends, api-gateway, all domain services, Postgres, Redis, nginx). Three optional pieces are gated behind Compose **profiles** so they're not started unless needed:

| Profile | Adds | When you need it |
|---|---|---|
| `coding` | `judge0`, `judge0-workers`, `judge0-db`, `judge0-redis`, `coding-assessment-service` | Coding assessments (Judge0 requires `privileged: true` containers + its own Postgres/Redis) |
| `s3` | `minio` | Only if `STORAGE_DRIVER=s3` for recordings (default `local` writes to a volume, no MinIO needed) |
| `pdf` | `converter` (Gotenberg) | Resume PDF conversion in resume-service |

Enable one or more with `--profile`, e.g.:

```bash
docker compose --profile coding --profile pdf up --build
# or enable everything:
docker compose --profile coding --profile s3 --profile pdf up --build
```

---

## 10. Validation Report

### Portal Validation Status

#### Super Admin Portal (`frontend-admin`) ✅

| Check | Status | Notes |
|---|---|---|
| Auth (`auth.tsx`) | ✅ | Exists — uses `adminAccessToken` keys, enforces `admin` role on login |
| Dashboard stats | ✅ Fixed | Now calls `GET /admin/stats` (real data) |
| Analytics page | ✅ Fixed | Now calls `GET /admin/stats` (real data + `<progress>` bars) |
| Company list | ✅ | `GET /admin/companies` — create + toggle active |
| Company detail | ✅ | `GET /admin/companies/:id` page exists |
| Users page | ✅ | `GET /admin/users` with search + enable/disable |
| Roles page | ✅ | `GET /roles`, expand to view permissions, create role |
| AI Models | ✅ | `GET /config/ai-models`, toggle active |
| Feature Flags | ✅ | `GET /config/feature-flags`, toggle enabled |
| Audit / Logs | ✅ | `GET /admin/audit` |
| Subscription page | ✅ Fixed | Real per-company plan data from `company_subscriptions`, with plan-change action |

#### Recruiter Portal (`frontend-recruiter`) ✅

| Check | Status | Notes |
|---|---|---|
| Auth (`auth.tsx`) | ✅ | Exists — standard JWT |
| Job management | ✅ | Full CRUD + AI generation |
| Candidate search | ✅ | `search_candidates` permission gated |
| Pipeline | ✅ | Stage movement + AI ranking |
| Interviews | ✅ | Schedule, live room, reschedule, cancel |
| Assessments | ✅ | Create, add questions, invite candidate |
| Proctoring | ✅ | Event review, trust score |
| Offers | ✅ | Send + signing link + revoke |
| BGV requests | ✅ | Full workflow — create, assign, initiate, report |
| Analytics/Reports | ✅ | 4 real data tabs + CSV/PDF export |
| Billing | ✅ | Plan + usage + invoices + Stripe integration |
| Sidebar nav | ✅ | All links map to existing pages |

#### Candidate Portal (`frontend-candidate`) ✅

| Check | Status | Notes |
|---|---|---|
| Auth (`auth.tsx`) | ✅ | OTP-based auth |
| Job browsing | ✅ | Browse + apply |
| Applications | ✅ | Status tracking |
| Interviews | ✅ | List + room join + schedule from invite |
| Assessments | ✅ | List + take test |
| Profile | ✅ | Edit + resume upload |
| Notifications | ✅ | List + mark read (30s polling) |
| Results | ✅ | Interview/assessment results |
| Offer signing | ✅ | Public token-based — accept/decline + PDF |
| Sidebar nav | ✅ | All links map to existing pages |

### Known Limitations (Non-blocking)

| Item | Notes |
|---|---|
| Stripe billing | Gracefully disabled when `STRIPE_SECRET_KEY` not set — shows plan info only |
| BGV vendor | Gracefully skipped when `BGV_VENDOR_URL` not set — manual status updates still work |
| Admin subscriptions page | Now shows real per-company plan/billing data from `company_subscriptions` (admin can change plans) |
| Service health in admin dashboard | Static "Healthy" indicators — not live-pinging services |
| Coding assessment (Judge0) | Runs in `docker-compose.yml` as `judge0`/`judge0-workers` with their own dedicated `judge0-db`/`judge0-redis`, behind the `coding` Compose profile (see §9) |
| Email delivery | Requires valid SMTP credentials — Pusher for real-time notifications |

### DB Migration Order (36 files)

```
00-rbac → 01-seed → 02-session → 03-rbac-ext → 04-jobs-apps →
05-job-mgmt → 06-candidate-mgmt → 07-pipeline → 08-interview-init →
09-company-settings → 10-job-ext → 11-candidate-ext → 12-app-history →
13-ai-matching → 14-interview-scheduling → 15-video-interview →
16-coding → 17-proctoring → 18-ai-evaluation → 19-offers →
20-notifications → 21-analytics → 22-candidate-search →
23-interview-calendar → 24-coding-ext → 25-proctoring-ext →
26-ai-interview-eval → 27-platform-config →
28a-company-subscriptions, 28b-scoring-config →
29a-company-onboarding, 29b-workflow-log →
30-interview-slots → 31-ai-voice-sessions → 32-final-evaluation →
33-offer-signing → 34-bgv-extensions → 35-analytics-source →
36-billing
```

### Permissions Defined Across Migrations

| Migration | Permissions Added |
|---|---|
| 00-rbac / 01-seed | Core: `create_job`, `view_candidates`, `schedule_interview`, `view_reports`, `export_reports`, etc. |
| 03-rbac-extensions | `view_assigned_jobs`, `manage_agency_candidates`, `conduct_external_interview`, `view_assigned_interviews` |
| 07-candidate-pipeline | `manage_pipeline`, `view_pipeline` |
| 22-candidate-search | `search_candidates` |
| 36-billing | `manage_billing`, `view_billing`, `manage_bgv`, `view_bgv_requests`, `submit_bgv_report` |
