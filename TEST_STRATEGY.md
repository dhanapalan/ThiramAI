# Manual Test Strategy — Hiring Platform

> **Purpose:** End-to-end manual validation of every major workflow.
> **Environment:** All Docker services running locally.
> **Base URLs:** Candidate → http://localhost:3000 | Recruiter → http://localhost:3001 | API → http://localhost:4000

---

## Table of Contents

1. [Environment Setup & Health Check](#1-environment-setup--health-check)
2. [Authentication Flows](#2-authentication-flows)
3. [Recruiter — Job & Candidate Management](#3-recruiter--job--candidate-management)
4. [Candidate Portal](#4-candidate-portal)
5. [AI Interview Room (Core Flow)](#5-ai-interview-room-core-flow)
6. [Proctoring System](#6-proctoring-system)
7. [Room Scan (360° Scan)](#7-room-scan-360-scan)
8. [Session Recording](#8-session-recording)
9. [Browser Lockdown (Chrome Extension)](#9-browser-lockdown-chrome-extension)
10. [Coding Assessment](#10-coding-assessment)
11. [Proctoring Risk Dashboard (Recruiter View)](#11-proctoring-risk-dashboard-recruiter-view)
12. [Recording Playback (Recruiter View)](#12-recording-playback-recruiter-view)
13. [Notifications](#13-notifications)
14. [API Gateway — Rate Limiting & Auth Guard](#14-api-gateway--rate-limiting--auth-guard)
15. [Edge Cases & Failure Scenarios](#15-edge-cases--failure-scenarios)

---

## 1. Environment Setup & Health Check

### 1.1 Start all services

```bash
cd "c:\Users\Dhanapalan C\hiring-platform"
docker compose up -d
```

Wait ~30 seconds for all services to initialise.

### 1.2 Verify every service is healthy

Run this — all should show `Up` or `healthy`:

```bash
docker compose ps
```

Expected statuses:

| Service | Port | Expected |
|---|---|---|
| postgres | 5432 | Up (healthy) |
| redis | 6379 | Up |
| api-gateway | 4000 | Up (healthy) |
| company-service | 4001 | Up |
| job-service | 4002 | Up |
| candidate-service | 4003 | Up |
| resume-service | 4004 | Up |
| parsing-service | 4005 | Up |
| pipeline-service | 4006 | Up |
| notification-service | 4007 | Up (healthy) |
| coding-assessment-service | 4008 | Up |
| recording-service | 4009 | Up |
| ai-services | 8000 | Up (healthy) |
| interview-service | 5000 | Up |
| proctoring-services | 8001 | Up |
| frontend-candidate | 3000 | Up |
| frontend-recruiter | 3001 | Up |
| nginx | 80 | Up |
| minio | 9000 | Up |

### 1.3 Health endpoint checks

Open each URL in your browser or run with curl:

```bash
curl http://localhost:4000/health
# Expected: {"status":"ok","service":"api-gateway"}

curl http://localhost:4009/health
# Expected: {"status":"ok"}

curl http://localhost:8001/health
# Expected: {"status":"ok","service":"proctoring-services"}

curl http://localhost:8000/health
# Expected: {"status":"ok"} or similar
```

### 1.4 Database connectivity

```bash
docker exec -it talentsecure-postgres psql -U postgres -d hiring_platform -c "\dt" | head -20
```

Expected: List of tables (users, companies, jobs, candidates, interview_sessions, etc.)

---

## 2. Authentication Flows

### 2.1 Recruiter Registration & Login

**URL:** http://localhost:3001

| Step | Action | Expected Result |
|---|---|---|
| 1 | Go to http://localhost:3001/register | Registration form loads |
| 2 | Fill: Company Name, Your Name, Email, Password | Form accepts input |
| 3 | Submit | Account created, redirected to dashboard or email verification |
| 4 | Go to http://localhost:3001/login | Login page loads |
| 5 | Enter registered email + password | JWT token stored, redirect to `/dashboard` |
| 6 | Refresh the page | Session persists (token still valid) |
| 7 | Click Logout | Token cleared, redirected to login |

**Verify via API:**
```bash
curl -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"your@email.com","password":"yourpassword"}'
# Expected: {"token":"eyJ...","user":{...}}
```

### 2.2 Candidate OTP Login

**URL:** http://localhost:3000

| Step | Action | Expected Result |
|---|---|---|
| 1 | Go to http://localhost:3000/login | Candidate login page loads |
| 2 | Enter email address | OTP request sent |
| 3 | Check email inbox for OTP | 6-digit code received |
| 4 | Enter OTP | Login success, redirect to candidate dashboard |
| 5 | `localStorage.getItem('candidate_token')` in browser console | JWT token present |

### 2.3 Invalid Credentials

| Step | Action | Expected Result |
|---|---|---|
| 1 | POST to `/api/auth/login` with wrong password | HTTP 401, `{"error":"Invalid credentials"}` |
| 2 | POST to `/api/auth/login` with missing fields | HTTP 422 or 400 |
| 3 | Call any protected endpoint without token | HTTP 401 |
| 4 | Call with expired/invalid JWT | HTTP 401 |

---

## 3. Recruiter — Job & Candidate Management

### 3.1 Create a Job Posting

**URL:** http://localhost:3001 (logged in as recruiter)

| Step | Action | Expected Result |
|---|---|---|
| 1 | Navigate to Jobs → Create New Job | Job creation form loads |
| 2 | Fill: Title, Department, Location, Description, Requirements | Form accepts all fields |
| 3 | Click "Enhance with AI" (JD enhancement) | AI rewrites description (uses `/api/jd`) |
| 4 | Save as Draft | Job saved with status = `draft` |
| 5 | Publish the job | Status changes to `active`, visible in job board |
| 6 | Navigate to job details | All fields displayed correctly |

**Verify via API:**
```bash
curl http://localhost:4000/api/jobs \
  -H "Authorization: Bearer <recruiter_token>"
# Expected: Array of jobs including newly created one
```

### 3.2 Add a Candidate

| Step | Action | Expected Result |
|---|---|---|
| 1 | Navigate to Candidates → Add Candidate | Candidate form loads |
| 2 | Fill: Name, Email, Phone | Form accepts input |
| 3 | Upload a PDF resume | Resume uploaded, parsed by parsing-service |
| 4 | Check parsed data | Skills, experience auto-filled from resume |
| 5 | Save candidate | Candidate appears in candidate list |
| 6 | Assign candidate to a job | Candidate linked to job application |

### 3.3 Pipeline Stage Movement

| Step | Action | Expected Result |
|---|---|---|
| 1 | Open a candidate's pipeline view | Stages: Applied → Screening → Interview → Offer |
| 2 | Move candidate to "Interview" stage | Stage updated, notification sent |
| 3 | Check candidate received notification email | Email arrives in candidate inbox |

---

## 4. Candidate Portal

### 4.1 Dashboard

**URL:** http://localhost:3000/dashboard (logged in as candidate)

| Step | Action | Expected Result |
|---|---|---|
| 1 | Open dashboard | Applications list visible |
| 2 | Browse Jobs | Active job postings shown |
| 3 | Apply for a job | Application created, status = `applied` |
| 4 | Check application status | Shows current pipeline stage |
| 5 | Open Notifications | Any recruiter actions visible |

### 4.2 Schedule an Interview

| Step | Action | Expected Result |
|---|---|---|
| 1 | Click interview invitation link from email (or `/interviews/schedule/[token]`) | Scheduling page loads |
| 2 | Select available time slot | Slot selected, highlighted |
| 3 | Confirm booking | Interview created, confirmation shown |
| 4 | Check `/interviews` page | Interview listed with room link |

---

## 5. AI Interview Room (Core Flow)

This is the most critical workflow to validate end-to-end.

### 5.1 Prerequisites

- Recruiter has created an AI interview and invited the candidate
- Candidate is logged in
- Browser is Chrome (recommended) with camera + microphone permission

### 5.2 Enter the Interview Room

**URL:** http://localhost:3000/interviews/[roomId]

| Step | Action | Expected Result |
|---|---|---|
| 1 | Navigate to interview room URL | Room page loads |
| 2 | Camera/mic permission prompt appears | Grant permission |
| 3 | Webcam preview appears in video element | Live video feed visible (not black) |
| 4 | Room Scan modal appears | 360° room scan overlay shown |

### 5.3 360° Room Scan (pre-interview gate)

| Step | Action | Expected Result |
|---|---|---|
| 1 | Room scan modal is shown | "Scan your room" instructions visible |
| 2 | Click "Start Scan" | Timer starts, camera active |
| 3 | Pan camera around the room for 20+ seconds | Coverage % increases |
| 4 | Click "Stop Scan" | Processing phase shown briefly |
| 5 | If scan > 15s and no phone detected | Phase → `approved`, modal closes |
| 6 | Main interview room now visible | Proctoring active, recording started |

### 5.4 AI Interview Question Flow

| Step | Action | Expected Result |
|---|---|---|
| 1 | First question appears (text + audio) | Question spoken by AI voice |
| 2 | Click "Start Answer" / speak | Microphone active |
| 3 | Complete answer, click "Submit" | Answer submitted to server |
| 4 | Server returns next question | New question displayed and spoken |
| 5 | Repeat for all questions (e.g. 5 questions) | Each answer recorded |
| 6 | After final question | "Interview Complete" message shown |
| 7 | Check question counter | Shows "Q 2/5", "Q 3/5" etc. (not stuck at Q 1/1) |

> **Critical check:** Questions must advance server-side. The counter must go from Q 1 → Q 2 → Q 3 etc.

### 5.5 Leave / End Interview

| Step | Action | Expected Result |
|---|---|---|
| 1 | Click "Leave" button | Confirmation prompt (optional) |
| 2 | Confirm leave | Recording finalized, proctoring stopped |
| 3 | Redirect to `/interviews` or dashboard | Interview shows status `completed` |

---

## 6. Proctoring System

All proctoring events are sent to `http://localhost:4000/api/candidate-proctoring/proctoring/events`.

### 6.1 Tab Switch Detection

| Step | Action | Expected Result |
|---|---|---|
| 1 | Start an active interview session | Proctoring running |
| 2 | Press Ctrl+T or click another browser tab | Tab switch detected |
| 3 | Return to interview tab | No event (returns are not flagged) |
| 4 | Check proctoring API | `tab_switch` event count = 1 |

**Verify:**
```bash
curl "http://localhost:4000/api/proctoring/status/<session_id>?session_type=interview" \
  -H "Authorization: Bearer <recruiter_token>"
# Expected: event_counts.tab_switch >= 1
```

### 6.2 Copy/Paste Detection

| Step | Action | Expected Result |
|---|---|---|
| 1 | During active interview, press Ctrl+C | `copy_paste` event with `action=copy` queued |
| 2 | Press Ctrl+V | `copy_paste` event with `action=paste` queued |
| 3 | Wait 5 seconds (batch flush interval) | Events sent to proctoring API |

### 6.3 Fullscreen Exit Detection

| Step | Action | Expected Result |
|---|---|---|
| 1 | Click "Enter Fullscreen" button in interview room | Browser goes fullscreen |
| 2 | Press Escape or F11 to exit fullscreen | `fullscreen_exit` event queued |
| 3 | Check event_counts | `fullscreen_exit` count = 1 |

### 6.4 Face Detection

| Step | Action | Expected Result |
|---|---|---|
| 1 | Cover the camera with your hand | `face_not_detected` event queued after 2-3 seconds |
| 2 | Uncover camera | Face detection resumes |
| 3 | Hold a second person's face in front of camera | `multiple_faces` event detected |

### 6.5 Extension Handshake

| Step | Action | Expected Result |
|---|---|---|
| 1 | Load interview room **without** Chrome extension installed | After 10s, `extension_not_present` event queued (non-blocking) |
| 2 | Load interview room **with** extension installed and active | `extension_connected` event queued immediately |

### 6.6 Batch Flush

| Step | Action | Expected Result |
|---|---|---|
| 1 | Trigger 3 different events (tab switch, copy, fullscreen exit) | Events accumulate locally |
| 2 | Wait 5 seconds | Single batch POST to `/events/batch` with all 3 events |
| 3 | Network tab in DevTools | Request body: `{"events":[...]}` with 3 items |

---

## 7. Room Scan (360° Scan)

### 7.1 Normal Approved Scan

| Step | Action | Expected Result |
|---|---|---|
| 1 | Start room scan | Phase = `scanning`, timer starts |
| 2 | Slowly pan camera for 25+ seconds | Coverage % climbs toward 100% |
| 3 | Stop scan | Phase → `processing` → `uploading` → `approved` |
| 4 | Modal closes | Main interview room visible |

### 7.2 Too-Short Scan (< 15 seconds)

| Step | Action | Expected Result |
|---|---|---|
| 1 | Start scan | Scanning phase |
| 2 | Stop immediately (< 15s) | Phase → `flagged`, flag = "Scan too short" |
| 3 | "Retake" button visible | Click retake |
| 4 | Phase resets to `setup` | Can start again |

### 7.3 Phone Detection

| Step | Action | Expected Result |
|---|---|---|
| 1 | Start scan | Scanning phase |
| 2 | Hold a mobile phone in front of camera | COCO-SSD detects "cell phone" |
| 3 | Stop scan after 20s | Phase → `flagged`, flag = "Phone detected" |

### 7.4 Skip Scan

| Step | Action | Expected Result |
|---|---|---|
| 1 | Click "Skip" on room scan modal | `skipScan()` called |
| 2 | Phase → `approved` | Flag = "Skipped" recorded |
| 3 | Main interview room accessible | Interview proceeds |

### 7.5 Upload Verification

After a completed scan, verify the recording was uploaded:

```bash
curl http://localhost:4009/health
# Recording service should be running

# Check minio for the uploaded file
docker exec hiring-platform-minio-1 \
  mc ls local/recordings/ 2>/dev/null || \
  ls "c:\Users\Dhanapalan C\hiring-platform\recordings-data" 2>/dev/null
```

---

## 8. Session Recording

### 8.1 Recording Starts Automatically

| Step | Action | Expected Result |
|---|---|---|
| 1 | Enter interview room (after room scan) | Recording indicator appears (red pulse dot in header) |
| 2 | Check `isRecording` state | Red dot present → recording active |
| 3 | Speak for 30+ seconds | First chunk uploaded automatically |
| 4 | Check recording-service logs | `POST /upload/chunk` logged every 30s |

```bash
docker logs hiring-platform-recording-service-1 --tail 20
# Expected: "Chunk uploaded", "chunk_index: 0", "chunk_index: 1" etc.
```

### 8.2 Chunk Upload with Retry

| Step | Action | Expected Result |
|---|---|---|
| 1 | While recording, temporarily stop recording-service | `docker stop hiring-platform-recording-service-1` |
| 2 | Wait for a chunk upload attempt | Upload retries (3 attempts, 1s/2s/4s backoff) |
| 3 | Restart service | `docker start hiring-platform-recording-service-1` |
| 4 | Recording continues | Subsequent chunks upload successfully |

### 8.3 Finalize Recording

| Step | Action | Expected Result |
|---|---|---|
| 1 | End interview (click Leave or voice flow completes) | `POST /upload/finalize` called |
| 2 | Check recording-service logs | `"Recording finalized"`, session status → `stitching` |
| 3 | Wait 10-30s for FFmpeg stitching | Status → `ready` |
| 4 | Verify MP4 produced | File exists in storage |

```bash
# Check DB status
docker exec talentsecure-postgres psql -U postgres -d hiring_platform \
  -c "SELECT id, status, file_size_bytes FROM session_recordings ORDER BY created_at DESC LIMIT 5;"
```

Expected: Status column shows `ready` and `file_size_bytes > 0`.

---

## 9. Browser Lockdown (Chrome Extension)

### 9.1 Install the Extension

```bash
# Build the extension first
cd "c:\Users\Dhanapalan C\hiring-platform\chrome-extension"
npm install && npm run build
```

1. Open Chrome → `chrome://extensions`
2. Enable "Developer mode" (top right toggle)
3. Click "Load unpacked" → select `chrome-extension/dist` folder
4. "Thiram Interview Lockdown" appears in extension list

### 9.2 Extension Handshake

| Step | Action | Expected Result |
|---|---|---|
| 1 | Load interview room with extension installed | Extension posts `THIRAM_LOCKDOWN_ACK` |
| 2 | Check browser console | `extension_connected` event logged |
| 3 | Check proctoring events | `extension_connected` event in DB within 5s |

### 9.3 Tab Monitoring

| Step | Action | Expected Result |
|---|---|---|
| 1 | With extension active during interview, open new tab | Extension detects tab change |
| 2 | Check extension popup | Shows "Violation detected" or similar |
| 3 | Proctoring events | `tab_switch` event recorded via extension |

### 9.4 Keyboard Blocking

| Step | Action | Expected Result |
|---|---|---|
| 1 | During interview with extension, press Ctrl+C | Key event intercepted |
| 2 | Press Ctrl+Shift+I (DevTools) | DevTools blocked or violation recorded |

---

## 10. Coding Assessment

### 10.1 Recruiter Creates Assessment

| Step | Action | Expected Result |
|---|---|---|
| 1 | In recruiter portal, go to Assessments | Assessment list shown |
| 2 | Create new assessment | Form with language selection, time limit, questions |
| 3 | Add a coding problem (title, description, test cases) | Problem saved |
| 4 | Link assessment to a job | Assessment attached to job pipeline |

### 10.2 Candidate Takes Assessment

**URL:** http://localhost:3000/assessments/take

| Step | Action | Expected Result |
|---|---|---|
| 1 | Candidate sees assigned assessment | Title, time limit, language shown |
| 2 | Click "Start" | Timer begins, code editor loads (Monaco) |
| 3 | Write code in editor | Syntax highlighting, auto-complete works |
| 4 | Click "Run" | Code executes against sample test cases |
| 5 | Check output | Pass/fail shown per test case |
| 6 | Click "Submit" | Final submission recorded, timer stops |

### 10.3 Proctoring During Assessment

| Step | Action | Expected Result |
|---|---|---|
| 1 | Switch tab during assessment | `tab_switch` event fired (same as interview) |
| 2 | Copy text from editor | `copy_paste` event fired |
| 3 | Type extremely fast (paste large code block) | `typing_burst` event potentially fired |

---

## 11. Proctoring Risk Dashboard (Recruiter View)

### 11.1 View Session Risk Score

After a candidate completes an interview:

**URL:** http://localhost:3001 → Candidates → [Candidate] → Interview → Proctoring

| Step | Action | Expected Result |
|---|---|---|
| 1 | Open candidate's interview proctoring view | Risk score shown (0–100) |
| 2 | Check risk status | One of: `clean` / `suspicious` / `flagged` / `blocked` |
| 3 | View risk breakdown | Per-signal table (tab_switch: 2×5.0 = 10pts, etc.) |
| 4 | View flags list | Each flag with severity (low/medium/high/critical) and timestamp |
| 5 | View timeline | Chronological list of all events |

**Verify directly via API:**
```bash
# Get session_id from interview session
curl "http://localhost:4000/api/proctoring/status/<session_id>?session_type=interview" \
  -H "Authorization: Bearer <recruiter_token>"
```

Expected response structure:
```json
{
  "session_id": "...",
  "risk_score": 25.0,
  "risk_status": "suspicious",
  "event_counts": { "tab_switch": 3, "copy_paste": 1 },
  "flags": [...],
  "risk_breakdown": [
    { "signal": "tab_switch", "count": 3, "weight": 5.0, "subtotal": 15.0 },
    { "signal": "copy_paste", "count": 1, "weight": 3.0, "subtotal": 3.0 }
  ]
}
```

### 11.2 Risk Score Thresholds

Trigger enough events to test each threshold:

| Trigger | Score Range | Expected Status |
|---|---|---|
| 0–2 events | 0–14.9 | `clean` |
| 3 tab switches | 15.0 | `suspicious` |
| 6 tab switches | 30.0 | `flagged` |
| 10 tab switches | 50.0 | `blocked` |
| deepfake_detected | +20 pts | Jumps to `blocked` immediately |

---

## 12. Recording Playback (Recruiter View)

| Step | Action | Expected Result |
|---|---|---|
| 1 | Open candidate interview in recruiter portal | "Play Recording" button present |
| 2 | Click Play | Video player loads MP4 |
| 3 | Check video quality | Clear video, no corruption |
| 4 | Scrub through video | Seeking works smoothly (faststart flag enables this) |
| 5 | Check duration matches interview length | ±10 seconds accuracy |

**Verify recording exists:**
```bash
curl "http://localhost:4009/recordings/<recording_id>/status" \
  -H "Authorization: Bearer <recruiter_token>"
# Expected: {"status":"ready","storageKey":"recordings/.../output.mp4","fileSizeBytes":...}
```

---

## 13. Notifications

### 13.1 Email Notifications

| Trigger | Expected Email |
|---|---|
| Candidate applies to job | Recruiter receives "New Application" email |
| Recruiter moves candidate to interview | Candidate receives "Interview Scheduled" email |
| Interview completed | Recruiter receives "Interview Completed" email |
| Offer sent | Candidate receives offer email with signing link |

**Check notification service:**
```bash
docker logs hiring-platform-notification-service-1 --tail 30
# Look for "Email sent to:" log lines
```

### 13.2 In-App Notifications

| Step | Action | Expected Result |
|---|---|---|
| 1 | Recruiter performs an action (moves pipeline) | Candidate notification badge increments |
| 2 | Candidate opens `/notifications` | Notification listed with timestamp |
| 3 | Mark as read | Badge clears |

---

## 14. API Gateway — Rate Limiting & Auth Guard

### 14.1 Auth Rate Limiting

```bash
# Spam the login endpoint — should be blocked after 20 attempts in 15 min
for i in $(seq 1 25); do
  curl -s -o /dev/null -w "%{http_code}\n" \
    -X POST http://localhost:4000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"test@test.com","password":"wrong"}'
done
# Expected: First 20 return 401, requests 21+ return 429 Too Many Requests
```

### 14.2 RBAC Permission Guard

```bash
# Candidate token trying to access recruiter endpoint
curl http://localhost:4000/api/jobs \
  -H "Authorization: Bearer <candidate_token>"
# Expected: 403 Forbidden

# Recruiter token accessing candidate portal
curl http://localhost:4000/api/candidate/applications \
  -H "Authorization: Bearer <recruiter_token>"
# Expected: 403 Forbidden
```

### 14.3 Missing Token

```bash
curl http://localhost:4000/api/jobs
# Expected: 401 Unauthorized
```

---

## 15. Edge Cases & Failure Scenarios

### 15.1 No Camera Available

| Step | Action | Expected Result |
|---|---|---|
| 1 | Deny camera permission when entering interview room | Error message shown |
| 2 | Proctoring continues without video | Text-based proctoring still active (tab switch, copy detection) |
| 3 | Room scan shows error | Graceful error, option to skip |

### 15.2 Network Drop During Recording

| Step | Action | Expected Result |
|---|---|---|
| 1 | Start recording | Recording active |
| 2 | Disconnect network (turn off WiFi briefly) | Chunk upload fails |
| 3 | Reconnect network | Retry logic kicks in (up to 3 attempts) |
| 4 | Recording continues | Subsequent chunks upload normally |

### 15.3 Recording Service Down

| Step | Action | Expected Result |
|---|---|---|
| 1 | Stop recording-service: `docker stop hiring-platform-recording-service-1` | |
| 2 | Enter interview room | Recording init fails silently |
| 3 | Interview proceeds normally | No crash — recording errors are non-blocking |
| 4 | Restart recording-service | `docker start hiring-platform-recording-service-1` |

### 15.4 Proctoring Service Down

| Step | Action | Expected Result |
|---|---|---|
| 1 | Stop proctoring: `docker stop hiring-platform-proctoring-services-1` | |
| 2 | Trigger events in interview (tab switch, copy) | Events queue locally in browser |
| 3 | Interview continues uninterrupted | `fetch` calls fail silently (try/catch) |
| 4 | Restart proctoring service | Future events resume sending |

### 15.5 Concurrent Interviews

| Step | Action | Expected Result |
|---|---|---|
| 1 | Open 2 different candidate accounts in separate browsers | Each has a different session |
| 2 | Both enter interview rooms simultaneously | Each has independent proctoring |
| 3 | Check proctoring events | Events not mixed between sessions |

### 15.6 Offer Signing (Public Token)

| Step | Action | Expected Result |
|---|---|---|
| 1 | Recruiter sends offer to candidate | Candidate receives email with unique link |
| 2 | Candidate opens `/offers/[token]` | Offer document displayed (no login required) |
| 3 | Candidate signs | Signature recorded, recruiter notified |
| 4 | Reuse same token | Token expired — 403 or "already signed" message |

---

## Quick Smoke Test Checklist

Run this after every deployment to confirm nothing is broken:

```
[ ] docker compose ps — all services Up
[ ] GET /health on api-gateway → 200 ok
[ ] GET /health on recording-service → 200 ok
[ ] GET /health on proctoring-services → 200 ok
[ ] Candidate login with OTP → success
[ ] Recruiter login → success
[ ] Interview room loads with webcam preview (not black)
[ ] Room scan: 20s scan → approved
[ ] First question displays and advances to Q 2 (not stuck at Q 1/1)
[ ] Tab switch → event appears in proctoring status API
[ ] Recording red dot appears in interview header
[ ] POST /upload/chunk logged in recording-service
[ ] After interview: recording-service logs show "finalized"
[ ] DB: session_recordings.status = 'ready'
```

---

## Useful Debug Commands

```bash
# Tail all service logs simultaneously
docker compose logs -f --tail=20

# Tail a specific service
docker logs -f hiring-platform-recording-service-1
docker logs -f hiring-platform-proctoring-services-1
docker logs -f hiring-platform-api-gateway-1

# Check Redis proctoring event counters
docker exec hiring-platform-redis-1 redis-cli KEYS "proctor:*"
docker exec hiring-platform-redis-1 redis-cli GET "proctor:<session_id>:tab_switch"

# Check recording DB state
docker exec talentsecure-postgres psql -U postgres -d hiring_platform \
  -c "SELECT id, status, chunk_count, file_size_bytes FROM session_recordings ORDER BY created_at DESC LIMIT 10;"

# Check proctoring risk scores
docker exec talentsecure-postgres psql -U postgres -d hiring_platform \
  -c "SELECT session_id, score, status, calculated_at FROM risk_scores ORDER BY calculated_at DESC LIMIT 10;"

# Restart a single service without full restart
docker compose restart recording-service
docker compose restart proctoring-services
```
