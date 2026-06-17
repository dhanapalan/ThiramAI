# Hiring Platform — User Guide

> Who is this for? Anyone using the platform — Recruiters, Hiring Managers, Candidates, BGV Partners, and Platform Admins.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Super Admin — What You Can Do](#2-super-admin--what-you-can-do)
3. [Recruiter / HR / Manager — What You Can Do](#3-recruiter--hr--manager--what-you-can-do)
4. [Candidate — What You Can Do](#4-candidate--what-you-can-do)
5. [BGV Partner — What You Can Do](#5-bgv-partner--what-you-can-do)
6. [Engineer / External Interviewer — What You Can Do](#6-engineer--external-interviewer--what-you-can-do)
7. [End-to-End Hiring Journey](#7-end-to-end-hiring-journey)

---

## 1. Getting Started

### Which portal do I use?

| I am a… | Portal URL | How I sign in |
|---|---|---|
| **Candidate** | `http://localhost:3000` | Email OTP (no password needed) |
| **Recruiter / HR / Manager / Engineer** | `http://localhost:3001` | Email + Password |
| **Platform Admin** | `http://localhost:3002` | Email + Password (admin account only) |

---

### Signing In — Recruiter / HR / Manager / Engineer

1. Go to `http://localhost:3001`
2. Enter your work email and password
3. You are taken to your home dashboard
4. Only the menu items you have permission to use will appear in the sidebar

> First time? Your manager or admin sends you an **invitation email**. Click the link in the email, set your name and password, and you are in.

---

### Signing In — Candidate

1. Go to `http://localhost:3000`
2. Enter your email address
3. A one-time code is sent to your inbox
4. Enter the code — you are signed in (no password to remember)

---

## 2. Super Admin — What You Can Do

> Super Admins manage the entire platform across all companies.

---

### Create a New Company (Tenant)

1. Go to **Companies** in the left menu
2. Click **New Company**
3. Fill in the company name, URL slug, domain, and industry
4. Click **Create** — the company is set up with a free plan automatically

---

### Invite a Company's First Manager

1. Go to **Companies**, find the company
2. Click the company name to open its details
3. Send an invitation email to the manager with the **Manager** role selected
4. The manager receives an email, clicks the link, sets their password, and can start hiring

---

### Manage All Users

1. Go to **Users** in the left menu
2. Search by name or email
3. Click **Disable** or **Enable** next to any user to toggle their access
4. Roles are assigned through the invitation process or by the company's manager

---

### Manage Roles & Permissions

1. Go to **Roles & Permissions**
2. Click any role to see which permissions it has
3. Click **New Role** to create a custom role for a specific job function
4. Assign permissions by selecting from the list

---

### Configure AI Models

1. Go to **AI Models**
2. Toggle any model **On** or **Off** to enable or disable it platform-wide
3. The active model is used for job description generation, candidate evaluation, and interview analysis

---

### Turn Features On / Off

1. Go to **Feature Flags**
2. Use the toggle next to any feature to turn it on or off for all companies
3. Useful for rolling out new features gradually

---

### View Platform Analytics

1. Go to **Usage Analytics**
2. See platform-wide numbers: total companies, users, candidates, jobs, applications, interviews, and hires
3. View the breakdown of applications by hiring stage
4. See how many new candidates joined each day over the last 30 days

---

### Read the Audit Log

1. Go to **Security** or **System Logs**
2. Every action taken on the platform is recorded here — who did what and when
3. Filter by date or action type to investigate any event

---

## 3. Recruiter / HR / Manager — What You Can Do

---

### Post a New Job

1. Go to **Jobs** → **Create Job (AI)**
2. Describe the role in plain English (e.g. "Senior React developer, 5 years experience, remote")
3. Click **Generate** — the AI writes a full job description for you
4. Review and edit the description, add required skills, salary range, and location
5. Click **Save as Draft** to save it, or **Publish** to make it live immediately
6. Published jobs are visible to candidates on the candidate portal

> You can also view all jobs at **Jobs**, see how many applicants each has, and pause or close a job at any time.

---

### Review Candidates

1. Go to **Candidates**
2. Filter by job to see all applicants for that role
3. Each candidate shows an **AI ranking score** — how well their resume matches the job
4. Click a candidate's name to see their full profile: resume, skills, work history, AI score breakdown
5. Click **Evaluation** to see a detailed AI analysis of the candidate vs. the job

---

### Search for Candidates

1. Go to **Candidate Search**
2. Type keywords, skills, or job titles
3. Filter by location, experience level, or status
4. Click any candidate to view their profile

---

### Move a Candidate Through the Pipeline

1. Go to **Pipeline** (Kanban-style board)
2. Drag and drop a candidate card from one column to the next:
   **Applied → Screening → Interview → Offer → Hired** (or Rejected)
3. The candidate is notified when their status changes

---

### Schedule an Interview

1. Open a candidate's profile or go to **Interviews** → **Schedule**
2. Select the candidate, job, date, time, and interview type (video / in-person / phone)
3. Add panel members (colleagues who will join the interview)
4. Click **Schedule** — the candidate automatically receives an invitation email with a link to confirm the time slot
5. On the interview day, click **Join Room** to enter the video interview session

---

### Conduct a Live Interview

1. Click **Join Room** on the interview day
2. The room opens with:
   - Video feed with the candidate
   - **Live AI analysis panel** on the side showing real-time scores for communication, technical knowledge, and confidence
   - AI-suggested follow-up questions based on the candidate's answers
3. After the interview, mark it as **Completed** and submit your feedback scores

---

### Run a Coding Assessment

1. Go to **Assessments** → **Create Assessment**
2. Give the test a title and set a time limit
3. Add coding questions (write your own or use the question bank)
4. Open the assessment and click **Invite Candidate** — they receive an email with a private link
5. The candidate takes the test; their code is automatically run and scored
6. Go back to the assessment to see each submission, the code written, test case results, and score
7. View the **Proctoring report** to see if any suspicious activity was flagged during the test

---

### Review Proctoring Reports

1. Go to **Proctoring**
2. Select a session to open the full report
3. See the trust score (0–100) and a timeline of events:
   - Tab switches / window focus lost
   - Face not detected or multiple faces
   - Unusual audio activity
4. Flag or dismiss any event, and leave a note for your team

---

### Manage Offers

#### Send an Offer
1. Go to **Offers** and click **New Offer** (or generate from the candidate's pipeline card)
2. Fill in salary, start date, bonus, equity, and any notes
3. Preview the PDF offer letter
4. Click **Send Offer** — choose an expiry (e.g. 7 days) and click **Send**
5. A unique signing link is generated and emailed to the candidate
6. Copy the link yourself using the **Copy Link** button to share it directly

#### Track Offer Status
- The offer list shows each offer's status: **Draft → Sent → Accepted / Declined / Expired / Revoked**
- When the candidate accepts, the status updates to **Accepted** and the candidate moves to **Hired** in the pipeline
- If needed, click **Revoke** to cancel a sent offer before it is signed

---

### Request a Background Verification (BGV)

1. Go to **Verification Requests** → **New BGV Request**
2. Enter the candidate's ID, select the check type (Identity / Education / Employment / Criminal / Reference), and add any notes
3. Click **Create** — the request is assigned a status of **Pending**
4. Click the request to open it:
   - **Assign** it to a BGV partner (team member)
   - Click **Initiate with Vendor** to send it to the verification vendor (if configured)
5. Once the BGV partner submits a report, you are notified and can view the report link

---

### View Reports & Analytics

1. Go to **Reports**
2. Use the date range filter to look at a specific period
3. Switch between four tabs:

   | Tab | What it shows |
   |---|---|
   | **Funnel** | How many candidates are at each hiring stage, with drop-off rates |
   | **Time-to-Hire** | Average and median days to hire, by job and by month |
   | **Source of Hire** | Which channels (job boards, referrals, direct) bring the most hires |
   | **Scorecards** | Per-interviewer average scores and recommend / reject counts |

4. Click **Export CSV** or **Export PDF** to download any report

---

### Manage Billing & Subscription

1. Go to **Billing** in the left menu
2. The top section shows your **current plan** and live **usage meters**:
   - Active jobs used vs. your plan limit
   - Team members vs. limit
   - AI calls this month vs. limit
   - BGV checks this month vs. limit
3. Click the **Plans** tab to compare Free / Starter / Pro / Enterprise
4. Click **Upgrade** on any plan to go to the secure payment page (Stripe)
5. Click **Invoices** tab to see all past invoices and download PDFs
6. To manage your payment method or cancel, click **Manage in Stripe**

---

## 4. Candidate — What You Can Do

---

### Browse & Apply for Jobs

1. Go to **Jobs** in your sidebar
2. Browse open positions — search by title, location, or keyword
3. Click any job to read the full description, required skills, and salary range
4. Click **Apply** to submit your application instantly
5. Upload your resume (PDF or Word) — the AI will parse it and match your skills to the job

---

### Track Your Applications

1. Go to **Applications**
2. See every job you applied to and the current status:
   - **Applied** → your application was received
   - **Screening** → the recruiter is reviewing your profile
   - **Interview** → you have been selected for an interview
   - **Offer** → an offer is on the way
   - **Hired** → congratulations!
   - **Rejected** → not selected this time

---

### Schedule Your Interview

When a recruiter schedules an interview, you receive an **invitation email**.

1. Click the link in the email — it takes you to the scheduling page
2. Confirm the proposed time slot or request a change
3. The interview is added to your **Interviews** page

---

### Join an Interview

1. Go to **Interviews**
2. On the day of your interview, click **Join**
3. The video room opens in your browser — no app download needed
4. A voice AI may ask you questions during the interview:
   - Listen carefully — questions are read aloud
   - Answer verbally — your speech is transcribed automatically
   - The AI gives real-time feedback, but the final decision is always made by a human

> A small **proctoring bar** appears at the top of your screen during assessments and interviews. This lets the recruiter know you are actively participating. Keep your camera on and stay on the page.

---

### Take a Coding Assessment

1. Go to **Assessments**
2. You will see any tests assigned to you with a status of **Invited**
3. Click **Start** — you are taken into the coding environment
4. Read each question, write your solution in the code editor, and click **Run** to test it
5. When done, click **Submit** — your code is scored automatically
6. Check your results in the **Results** page after the recruiter reviews your submission

---

### View Your Results

1. Go to **Results**
2. See the outcome of each completed interview and assessment:
   - Overall score
   - Feedback from the panel
   - AI evaluation summary (if applicable)

---

### Sign Your Offer Letter

When you receive a job offer, you get an email with a private link.

1. Click the link in the email (no login required)
2. Read your full offer letter — salary, start date, bonus, and terms
3. Click **Download PDF** to save a copy for your records
4. **To accept**: type your full name in the signature field and click **Accept Offer**
5. **To decline**: click **Decline** and confirm — this cannot be undone

> The offer link expires on the date shown. Accept or decline before it expires.

---

### Update Your Profile

1. Go to **Profile**
2. Update your personal details: name, phone, location, summary
3. Add or edit your skills, work experience, and education
4. Upload a new resume — it replaces the previous one

---

### Notifications

1. Go to **Notifications** (or check the badge in the sidebar)
2. All updates appear here: interview invites, assessment reminders, offer notifications
3. Click **Mark all as read** to clear the badge

---

## 5. BGV Partner — What You Can Do

> BGV Partners handle background verification checks assigned to them by recruiters.

---

### View Your Assigned Checks

1. Log in to the **Recruiter portal** with your BGV partner account
2. Go to **Verification Requests** in the sidebar
3. You see only the checks assigned to you

---

### Work a Verification Request

1. Click any request to open the detail page
2. Read the check type and any notes left by the recruiter
3. Conduct the verification according to your process

---

### Update the Status

1. In the request detail, use the **Update Status** dropdown:
   - **In Progress** — you have started the verification
   - **Completed** — the check is finished
   - **Failed** — the check could not be completed
2. Add a note explaining any updates
3. Click **Update**

---

### Submit the Report

1. Once verification is complete, paste the report URL into the **Submit Report URL** field
2. Add a brief summary in the notes field
3. Click **Submit Report** — the status automatically changes to **Completed** and the recruiter is notified

---

## 6. Engineer / External Interviewer — What You Can Do

> Engineers and External Interviewers are added to interview panels by recruiters.

---

### View Your Assigned Interviews

- **Engineers**: Go to **My Interviews** in the sidebar
- **External Interviewers**: Go to **Assigned Interviews** in the sidebar
- Both pages show interviews where you are a panel member, along with the date, time, and candidate name

---

### Join an Interview

1. On the interview day, click **Join Room**
2. The video room opens in your browser
3. Participate in the interview as normal
4. The AI analysis panel is visible in the sidebar — use it to guide your questions

---

### Submit Feedback

1. After the interview ends, go to **Feedback** (Engineers) or the interview detail page
2. Rate the candidate on:
   - Technical skills (0–10)
   - Communication (0–10)
   - Problem solving (0–10)
3. Choose a recommendation: **Strong Yes / Yes / Maybe / No / Strong No**
4. Add written comments
5. Click **Submit** — your feedback is saved and visible to the recruiter

---

## 7. End-to-End Hiring Journey

This is how a complete hire looks from all sides:

---

```
RECRUITER                     CANDIDATE                    BGV PARTNER
─────────────                 ─────────────                ────────────

1. Post a job
   (AI writes the JD)

                              2. Candidate signs up
                                 and applies

3. Resume auto-parsed
   AI ranks the candidate

4. Move candidate
   to Screening

5. Schedule coding
   assessment
                              6. Candidate takes
                                 the test

7. Review test results
   + proctoring report

8. Schedule interview
                              9. Candidate confirms
                                 the time slot

10. Interview day
    Join video room
    AI analysis sidebar
                              10. Candidate joins
                                  Voice AI questions
                                  + proctoring active

11. Submit panel feedback

12. Move candidate to Offer

13. Generate offer letter
    Send with signing link
                              14. Candidate opens
                                  offer email
                                  Reviews + signs

15. Offer accepted →
    Candidate marked Hired

16. Create BGV request
    Assign to BGV partner
                                                           17. Partner receives
                                                               assigned check

                                                           18. Conducts verification
                                                               Updates status
                                                               Submits report URL

19. BGV report received
    Hiring complete ✓

20. Analytics updated
    Time-to-hire recorded
    Source-of-hire logged
```

---

### Key Statuses at a Glance

**Application Status**

| Status | Meaning |
|---|---|
| Applied | Received — awaiting review |
| Screening | Recruiter is reviewing the profile |
| Interview | Selected for interview |
| Offer | Offer letter sent |
| Hired | Accepted the offer |
| Rejected | Not selected |
| Withdrawn | Candidate withdrew the application |

**Offer Status**

| Status | Meaning |
|---|---|
| Draft | Created but not yet sent |
| Sent | Emailed to candidate — awaiting signature |
| Accepted | Candidate signed |
| Declined | Candidate declined |
| Expired | Signing deadline passed |
| Revoked | Recruiter cancelled before signing |

**BGV Request Status**

| Status | Meaning |
|---|---|
| Pending | Created — not yet started |
| In Progress | Verification underway |
| Completed | Report submitted and accepted |
| Failed | Verification could not be completed |

**Subscription Plans**

| Plan | Best for |
|---|---|
| Free | Small teams, up to 3 open jobs |
| Starter | Growing teams — 10 jobs, 15 members |
| Pro | Scaling companies — 50 jobs, 50 members |
| Enterprise | Unlimited jobs, users, and AI usage |
