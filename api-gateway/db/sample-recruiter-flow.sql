-- =====================================================================
--  SAMPLE DATA: Full Recruiter Flow — ACME Inc
--  Run: docker exec -i hiring-platform-postgres-1 \
--         psql -U postgres -d thiram_ai < db/sample-recruiter-flow.sql
-- =====================================================================

-- Store reusable IDs as session variables
\set company_id '51fae47e-e0e3-4989-a10b-8f5e06d92647'
\set recruiter_id 'fc00a4f1-6c2b-44e5-907e-582088af3e01'
\set hr_id 'dd019cf8-4518-4fd0-a7af-a6f96e878c8e'
\set manager_id 'dabe537b-a365-48e1-834c-f3700f04b016'

-- ─────────────────────────────────────────────────────────────────────
-- STEP 1 ▸ Pipeline Stages (company-scoped)
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 1: Creating pipeline stages for ACME Inc ---'

INSERT INTO pipeline_stages (id, company_id, name, display, position, color) VALUES
  ('a0000001-0000-0000-0000-000000000001', :'company_id', 'applied',     'Applied',      0, '#6b7280'),
  ('a0000001-0000-0000-0000-000000000002', :'company_id', 'screening',   'Screening',    1, '#f59e0b'),
  ('a0000001-0000-0000-0000-000000000003', :'company_id', 'interview',   'Interview',    2, '#3b82f6'),
  ('a0000001-0000-0000-0000-000000000004', :'company_id', 'assessment',  'Assessment',   3, '#8b5cf6'),
  ('a0000001-0000-0000-0000-000000000005', :'company_id', 'offer',       'Offer',        4, '#10b981'),
  ('a0000001-0000-0000-0000-000000000006', :'company_id', 'hired',       'Hired',        5, '#22c55e'),
  ('a0000001-0000-0000-0000-000000000007', :'company_id', 'rejected',    'Rejected',     6, '#ef4444')
ON CONFLICT (company_id, name) DO NOTHING;

\echo 'Pipeline stages: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 2 ▸ Job — Senior React Developer
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 2: Creating job posting ---'

INSERT INTO jobs (id, company_id, title, description, department, location, employment_type,
                  salary_min, salary_max, status, created_by, published_at)
VALUES (
  'b0000002-0000-0000-0000-000000000001',
  :'company_id',
  'Senior React Developer',
  E'## About the Role\n\nWe are looking for a Senior React Developer to join our product team. '
  'You will work on building modern, scalable web applications used by thousands of users daily.\n\n'
  '## Responsibilities\n- Design and implement complex UI components using React 18+\n'
  '- Lead frontend architecture decisions\n- Conduct code reviews and mentor junior developers\n'
  '- Collaborate closely with designers and backend engineers\n\n'
  '## Requirements\n- 5+ years of experience with React\n- Strong knowledge of TypeScript\n'
  '- Experience with state management (Redux, Zustand, or Jotai)\n'
  '- Familiarity with Next.js and SSR patterns\n- Experience with testing (Jest, Cypress)\n\n'
  '## Nice to Have\n- GraphQL / Apollo experience\n- AWS or GCP cloud experience\n'
  '- Contributions to open-source projects',
  'Engineering',
  'Chennai / Remote',
  'full-time',
  1200000.00,
  1800000.00,
  'open',
  :'recruiter_id',
  NOW()
) ON CONFLICT DO NOTHING;

-- Skills for the job
INSERT INTO skills (id, name) VALUES
  ('c0000003-0000-0000-0000-000000000001', 'React'),
  ('c0000003-0000-0000-0000-000000000002', 'TypeScript'),
  ('c0000003-0000-0000-0000-000000000003', 'Next.js'),
  ('c0000003-0000-0000-0000-000000000004', 'Redux'),
  ('c0000003-0000-0000-0000-000000000005', 'Jest'),
  ('c0000003-0000-0000-0000-000000000006', 'Node.js'),
  ('c0000003-0000-0000-0000-000000000007', 'PostgreSQL'),
  ('c0000003-0000-0000-0000-000000000008', 'AWS'),
  ('c0000003-0000-0000-0000-000000000009', 'GraphQL')
ON CONFLICT (name) DO NOTHING;

INSERT INTO job_skills (job_id, skill_id) VALUES
  ('b0000002-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000001'),
  ('b0000002-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000002'),
  ('b0000002-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000003'),
  ('b0000002-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000004'),
  ('b0000002-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000005')
ON CONFLICT DO NOTHING;

\echo 'Job + skills: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 3 ▸ Candidates (3 applicants with different profiles)
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 3: Creating candidates ---'

INSERT INTO candidates (id, email, phone, first_name, last_name, status, headline, summary, location, linkedin_url) VALUES
  (
    'd0000004-0000-0000-0000-000000000001',
    'arjun.kumar@gmail.com',
    '+91 9876543001',
    'Arjun', 'Kumar',
    'active',
    'Senior Frontend Engineer · React · TypeScript · 6 yrs',
    'Passionate frontend engineer with 6 years building SaaS products. Led UI teams at two startups. '
    'Expert in React 18, TypeScript, and design systems. Open to senior and lead roles.',
    'Chennai, India',
    'https://linkedin.com/in/arjunkumar'
  ),
  (
    'd0000004-0000-0000-0000-000000000002',
    'priya.sharma@outlook.com',
    '+91 9876543002',
    'Priya', 'Sharma',
    'active',
    'React Developer · 4 yrs · Next.js · GraphQL',
    'Frontend developer with 4 years of experience. Strong in component design and performance optimisation. '
    'Currently at a mid-stage fintech startup.',
    'Bangalore, India',
    'https://linkedin.com/in/priyasharma'
  ),
  (
    'd0000004-0000-0000-0000-000000000003',
    'rahul.nair@yahoo.com',
    '+91 9876543003',
    'Rahul', 'Nair',
    'new',
    'Full-Stack Developer · React · Node.js · 2 yrs',
    'Full-stack developer with 2 years experience. Comfortable with React and Node.js. '
    'Looking to transition into a frontend-focused role.',
    'Hyderabad, India',
    NULL
  )
ON CONFLICT (email) DO NOTHING;

-- Skills
INSERT INTO candidate_skills (candidate_id, skill_id, years, source) VALUES
  -- Arjun: strong match
  ('d0000004-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000001', 6, 'resume'),
  ('d0000004-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000002', 5, 'resume'),
  ('d0000004-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000003', 4, 'resume'),
  ('d0000004-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000004', 4, 'resume'),
  ('d0000004-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000005', 3, 'resume'),
  ('d0000004-0000-0000-0000-000000000001', 'c0000003-0000-0000-0000-000000000009', 2, 'resume'),
  -- Priya: good match
  ('d0000004-0000-0000-0000-000000000002', 'c0000003-0000-0000-0000-000000000001', 4, 'resume'),
  ('d0000004-0000-0000-0000-000000000002', 'c0000003-0000-0000-0000-000000000002', 3, 'resume'),
  ('d0000004-0000-0000-0000-000000000002', 'c0000003-0000-0000-0000-000000000003', 2, 'resume'),
  ('d0000004-0000-0000-0000-000000000002', 'c0000003-0000-0000-0000-000000000009', 2, 'resume'),
  -- Rahul: partial match
  ('d0000004-0000-0000-0000-000000000003', 'c0000003-0000-0000-0000-000000000001', 2, 'resume'),
  ('d0000004-0000-0000-0000-000000000003', 'c0000003-0000-0000-0000-000000000006', 2, 'resume'),
  ('d0000004-0000-0000-0000-000000000003', 'c0000003-0000-0000-0000-000000000007', 1, 'resume')
ON CONFLICT DO NOTHING;

-- Work experience
INSERT INTO candidate_experience (id, candidate_id, company_name, title, start_date, end_date, description, source) VALUES
  -- Arjun
  ('e0000005-0000-0000-0000-000000000001', 'd0000004-0000-0000-0000-000000000001',
   'Zoho Corporation', 'Senior Frontend Engineer', '2021-06-01', NULL,
   'Lead a team of 4 frontend engineers. Built the new generation UI for CRM product using React 18 and TypeScript. Reduced bundle size by 40%.', 'resume'),
  ('e0000005-0000-0000-0000-000000000002', 'd0000004-0000-0000-0000-000000000001',
   'Freshworks', 'Frontend Engineer', '2018-07-01', '2021-05-31',
   'Built core CRM widgets and design system components. Introduced unit testing with Jest.', 'resume'),
  -- Priya
  ('e0000005-0000-0000-0000-000000000003', 'd0000004-0000-0000-0000-000000000002',
   'Razorpay', 'React Developer', '2020-08-01', NULL,
   'Built payment checkout UIs and internal dashboards. Worked on migrating legacy Angular codebase to React + Next.js.', 'resume'),
  ('e0000005-0000-0000-0000-000000000004', 'd0000004-0000-0000-0000-000000000002',
   'Mphasis', 'UI Developer', '2019-06-01', '2020-07-31',
   'Frontend development using React and Redux for banking client projects.', 'resume'),
  -- Rahul
  ('e0000005-0000-0000-0000-000000000005', 'd0000004-0000-0000-0000-000000000003',
   'Infosys', 'Software Engineer', '2022-01-01', NULL,
   'Full-stack development using React (frontend) and Node.js/Express (backend). Working on internal HR tools.', 'resume')
ON CONFLICT DO NOTHING;

-- Education
INSERT INTO candidate_education (id, candidate_id, institution, degree, field_of_study, start_date, end_date, source) VALUES
  ('f0000006-0000-0000-0000-000000000001', 'd0000004-0000-0000-0000-000000000001',
   'Anna University', 'B.E.', 'Computer Science and Engineering', '2014-07-01', '2018-05-31', 'resume'),
  ('f0000006-0000-0000-0000-000000000002', 'd0000004-0000-0000-0000-000000000002',
   'PES University', 'B.Tech', 'Information Technology', '2015-07-01', '2019-05-31', 'resume'),
  ('f0000006-0000-0000-0000-000000000003', 'd0000004-0000-0000-0000-000000000003',
   'JNTU Hyderabad', 'B.Tech', 'Computer Science', '2018-07-01', '2022-05-31', 'resume')
ON CONFLICT DO NOTHING;

\echo 'Candidates + skills + experience + education: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 4 ▸ Applications + AI Scores
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 4: Creating applications and AI scores ---'

INSERT INTO applications (id, candidate_id, job_id, status, applied_at) VALUES
  ('07000007-0000-0000-0000-000000000001',
   'd0000004-0000-0000-0000-000000000001',
   'b0000002-0000-0000-0000-000000000001',
   'interviewing',
   NOW() - INTERVAL '10 days'),
  ('07000007-0000-0000-0000-000000000002',
   'd0000004-0000-0000-0000-000000000002',
   'b0000002-0000-0000-0000-000000000001',
   'screening',
   NOW() - INTERVAL '8 days'),
  ('07000007-0000-0000-0000-000000000003',
   'd0000004-0000-0000-0000-000000000003',
   'b0000002-0000-0000-0000-000000000001',
   'applied',
   NOW() - INTERVAL '3 days')
ON CONFLICT (candidate_id, job_id) DO NOTHING;

-- AI resume scores
INSERT INTO candidate_job_scores
  (candidate_id, job_id, overall_score, education_score, semantic_score,
   shortlisted, recommendation, scored_by, score_breakdown, dimension_scores, rank)
VALUES
  -- Arjun: strong hire
  ('d0000004-0000-0000-0000-000000000001',
   'b0000002-0000-0000-0000-000000000001',
   87.50, 82.00, 91.00,
   TRUE, 'strong_hire', 'engine',
   '{"skill_match": 90, "experience_depth": 88, "education_fit": 82, "seniority_match": 94}',
   '{"technical": 89, "communication": 85, "leadership": 88}',
   1),
  -- Priya: hire
  ('d0000004-0000-0000-0000-000000000002',
   'b0000002-0000-0000-0000-000000000001',
   71.00, 75.00, 68.00,
   TRUE, 'hire', 'engine',
   '{"skill_match": 75, "experience_depth": 70, "education_fit": 75, "seniority_match": 65}',
   '{"technical": 72, "communication": 70, "leadership": 60}',
   2),
  -- Rahul: hold
  ('d0000004-0000-0000-0000-000000000003',
   'b0000002-0000-0000-0000-000000000001',
   42.00, 60.00, 38.00,
   FALSE, 'hold', 'engine',
   '{"skill_match": 45, "experience_depth": 35, "education_fit": 60, "seniority_match": 30}',
   '{"technical": 45, "communication": 40, "leadership": 25}',
   3)
ON CONFLICT (candidate_id, job_id) DO NOTHING;

\echo 'Applications + AI scores: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 5 ▸ Pipeline Placement
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 5: Placing candidates in pipeline stages ---'

INSERT INTO candidate_pipeline (id, application_id, stage_id, entered_at) VALUES
  -- Arjun → Interview stage
  ('08000008-0000-0000-0000-000000000001',
   '07000007-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000003',
   NOW() - INTERVAL '5 days'),
  -- Priya → Screening stage
  ('08000008-0000-0000-0000-000000000002',
   '07000007-0000-0000-0000-000000000002',
   'a0000001-0000-0000-0000-000000000002',
   NOW() - INTERVAL '6 days'),
  -- Rahul → Applied stage
  ('08000008-0000-0000-0000-000000000003',
   '07000007-0000-0000-0000-000000000003',
   'a0000001-0000-0000-0000-000000000001',
   NOW() - INTERVAL '3 days')
ON CONFLICT (application_id) DO NOTHING;

-- Pipeline history for Arjun (Applied → Screening → Interview)
INSERT INTO pipeline_history (application_id, from_stage_id, to_stage_id, changed_by, notes) VALUES
  ('07000007-0000-0000-0000-000000000001',
   NULL,
   'a0000001-0000-0000-0000-000000000001',
   :'recruiter_id',
   'Application received'),
  ('07000007-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000002',
   :'recruiter_id',
   'Strong AI score — moved to screening'),
  ('07000007-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000002',
   'a0000001-0000-0000-0000-000000000003',
   :'recruiter_id',
   'Phone screening passed — scheduled technical interview');

\echo 'Pipeline placement + history: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 6 ▸ Interviews
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 6: Scheduling interviews ---'

-- Technical interview for Arjun (upcoming)
INSERT INTO interviews
  (id, title, status, candidate_email, recruiter_email, scheduled_at,
   job_id, candidate_id, company_id, duration, interview_type, created_by, application_id)
VALUES (
  '0a000009-0000-0000-0000-000000000001',
  'Senior React Developer — Technical Round',
  'scheduled',
  'arjun.kumar@gmail.com',
  'ryan.recruiter@acme.inc',
  NOW() + INTERVAL '2 days',
  'b0000002-0000-0000-0000-000000000001',
  'd0000004-0000-0000-0000-000000000001',
  :'company_id',
  90,
  'video',
  :'recruiter_id',
  '07000007-0000-0000-0000-000000000001'
) ON CONFLICT DO NOTHING;

-- Completed phone screening for Priya
INSERT INTO interviews
  (id, title, status, candidate_email, recruiter_email, scheduled_at,
   job_id, candidate_id, company_id, duration, interview_type, created_by, application_id)
VALUES (
  '0a000009-0000-0000-0000-000000000002',
  'Senior React Developer — Phone Screening',
  'completed',
  'priya.sharma@outlook.com',
  'ryan.recruiter@acme.inc',
  NOW() - INTERVAL '4 days',
  'b0000002-0000-0000-0000-000000000001',
  'd0000004-0000-0000-0000-000000000002',
  :'company_id',
  30,
  'video',
  :'recruiter_id',
  '07000007-0000-0000-0000-000000000002'
) ON CONFLICT DO NOTHING;

\echo 'Interviews: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 7 ▸ Interview Panels + Feedback
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 7: Panel members and feedback ---'

-- Panel for Arjun's upcoming interview
INSERT INTO interview_panels (interview_id, interviewer_id, role, is_lead) VALUES
  ('0a000009-0000-0000-0000-000000000001', :'recruiter_id', 'interviewer', TRUE),
  ('0a000009-0000-0000-0000-000000000001', :'manager_id',   'interviewer', FALSE)
ON CONFLICT DO NOTHING;

-- Panel for Priya's completed screening
INSERT INTO interview_panels (interview_id, interviewer_id, role, is_lead) VALUES
  ('0a000009-0000-0000-0000-000000000002', :'recruiter_id', 'interviewer', TRUE)
ON CONFLICT DO NOTHING;

-- Feedback for Priya's completed screening
INSERT INTO interview_feedback
  (interview_id, interviewer_id, technical_score, communication_score, problem_solving_score, recommendation, comments)
VALUES (
  '0a000009-0000-0000-0000-000000000002',
  :'recruiter_id',
  7.5, 8.0, 7.0,
  'hire',
  'Priya demonstrated solid React knowledge and good communication. Mentioned Next.js experience which aligns well. '
  'Recommend advancing to technical round. She asked good questions about the team structure.'
) ON CONFLICT DO NOTHING;

\echo 'Interview panels + feedback: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 8 ▸ Coding Assessment
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 8: Creating coding assessment ---'

INSERT INTO coding_tests (id, job_id, company_id, title, description, time_limit, is_active, created_by) VALUES
  (
    '0b000010-0000-0000-0000-000000000001',
    'b0000002-0000-0000-0000-000000000001',
    :'company_id',
    'React Senior Developer Assessment',
    'A 90-minute coding test covering React component design, performance patterns, and TypeScript skills.',
    5400,
    TRUE,
    :'recruiter_id'
  ) ON CONFLICT DO NOTHING;

INSERT INTO coding_questions
  (id, test_id, problem_statement, difficulty, language_support, starter_code, test_cases, max_score, position)
VALUES
  (
    '0c000011-0000-0000-0000-000000000001',
    '0b000010-0000-0000-0000-000000000001',
    E'## Debounced Search Input\n\nImplement a React component `DebouncedSearch` that:\n'
    '1. Renders an `<input>` element\n'
    '2. Debounces the onChange event by 300ms before calling the `onSearch(value: string)` prop\n'
    '3. Shows a loading spinner while debounce is in progress\n'
    '4. Clears the debounce timer on unmount\n\n'
    '**Bonus:** Allow the debounce delay to be configurable via a `delay` prop (default: 300ms)',
    'medium',
    ARRAY['javascript', 'typescript'],
    '{"javascript": "import React, { useState, useEffect, useRef } from ''react'';\n\nfunction DebouncedSearch({ onSearch, delay = 300 }) {\n  // Your implementation here\n}\n\nexport default DebouncedSearch;",
     "typescript": "import React, { useState, useEffect, useRef } from ''react'';\n\ninterface Props {\n  onSearch: (value: string) => void;\n  delay?: number;\n}\n\nconst DebouncedSearch: React.FC<Props> = ({ onSearch, delay = 300 }) => {\n  // Your implementation here\n};\n\nexport default DebouncedSearch;"}',
    '[
      {"input": "type fast", "expected": "fires once after 300ms", "is_hidden": false},
      {"input": "unmount mid-type", "expected": "no memory leak, no stale call", "is_hidden": true}
    ]',
    50,
    0
  ),
  (
    '0c000011-0000-0000-0000-000000000002',
    '0b000010-0000-0000-0000-000000000001',
    E'## Flatten Nested Array\n\nWrite a function `flattenDeep(arr: any[]): any[]` that recursively flattens '
    'a nested array of any depth.\n\n**Example:**\n```\nflattenDeep([1, [2, [3, [4]], 5]]) => [1, 2, 3, 4, 5]\n```\n\n'
    'Do not use `Array.prototype.flat()` or `Array.prototype.flatMap()`.',
    'easy',
    ARRAY['javascript', 'typescript', 'python'],
    '{"javascript": "function flattenDeep(arr) {\n  // Your implementation\n}\n\nmodule.exports = flattenDeep;",
     "python": "def flatten_deep(arr):\n    # Your implementation\n    pass"}',
    '[
      {"input": "[1, [2, [3]]]", "expected": "[1, 2, 3]", "is_hidden": false},
      {"input": "[1, [2, [3, [4, [5]]]]]", "expected": "[1, 2, 3, 4, 5]", "is_hidden": false},
      {"input": "[]", "expected": "[]", "is_hidden": false},
      {"input": "[[[[1]]]]", "expected": "[1]", "is_hidden": true}
    ]',
    30,
    1
  ),
  (
    '0c000011-0000-0000-0000-000000000003',
    '0b000010-0000-0000-0000-000000000001',
    E'## Memoize Function\n\nImplement a `memoize(fn)` higher-order function that caches the result '
    'of `fn` for previously seen arguments.\n\n**Requirements:**\n'
    '- Cache key must handle multiple arguments\n'
    '- Primitive arguments only (no object arguments needed)\n\n'
    '**Example:**\n```js\nconst slowAdd = (a, b) => a + b;\nconst fastAdd = memoize(slowAdd);\nfastAdd(1, 2); // computed\nfastAdd(1, 2); // from cache\n```',
    'medium',
    ARRAY['javascript', 'typescript'],
    '{"javascript": "function memoize(fn) {\n  // Your implementation\n}\n\nmodule.exports = memoize;"}',
    '[
      {"input": "memoize(add)(1,2)", "expected": "3", "is_hidden": false},
      {"input": "same call twice", "expected": "cached result", "is_hidden": false},
      {"input": "different args", "expected": "different cache slots", "is_hidden": true}
    ]',
    20,
    2
  )
ON CONFLICT DO NOTHING;

\echo 'Coding assessment + 3 questions: OK'


-- ─────────────────────────────────────────────────────────────────────
-- STEP 9 ▸ Offer for Top Candidate (Arjun — draft)
-- ─────────────────────────────────────────────────────────────────────
\echo '--- STEP 9: Creating offer (draft) for Arjun ---'

INSERT INTO offers
  (id, candidate_id, job_id, salary, bonus, equity, start_date, offer_status, created_by, notes)
VALUES (
  '0d000012-0000-0000-0000-000000000001',
  'd0000004-0000-0000-0000-000000000001',
  'b0000002-0000-0000-0000-000000000001',
  1600000.00,
  120000.00,
  '0.05% ESOP vesting over 4 years',
  '2026-04-15',
  'draft',
  :'recruiter_id',
  'Offer prepared post technical round. Arjun requested relocation assistance — to be discussed separately.'
) ON CONFLICT DO NOTHING;

\echo 'Offer (draft): OK'


-- ─────────────────────────────────────────────────────────────────────
-- SUMMARY
-- ─────────────────────────────────────────────────────────────────────
\echo ''
\echo '========================================='
\echo ' SAMPLE DATA LOADED SUCCESSFULLY'
\echo '========================================='
\echo ' Company   : ACME Inc'
\echo ' Job       : Senior React Developer (open)'
\echo ' Candidates: Arjun Kumar (Interview), Priya Sharma (Screening), Rahul Nair (Applied)'
\echo ' Pipeline  : 7 stages created'
\echo ' Interviews: 2 (1 upcoming, 1 completed with feedback)'
\echo ' Assessment: 1 test, 3 questions'
\echo ' Offer     : 1 draft for Arjun'
\echo '========================================='
