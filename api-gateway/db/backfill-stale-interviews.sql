-- ─────────────────────────────────────────────────────────────────────────────
-- One-time backfill: resolve interviews that are already stuck "scheduled" /
-- "in_progress" past their scheduled window, using the same rules as the
-- interview-service auto-resolve scheduler (see interview-service/src/index.ts).
--
-- Run this once against the running database to clean up existing stale rows
-- (e.g. the March 2026 interviews stuck "in progress"). The scheduler will
-- keep things current going forward once interview-service is rebuilt/restarted.
--
-- Usage:
--   docker compose exec -T postgres psql -U <user> -d <database> \
--     -f /path/to/backfill-stale-interviews.sql
-- ─────────────────────────────────────────────────────────────────────────────

-- Sessions stuck scheduled/in_progress whose window has passed (15 min grace)
WITH overdue AS (
  SELECT s.id AS session_id, s.interview_id, i.interview_type
  FROM interview_sessions s
  JOIN interviews i ON i.id = s.interview_id
  WHERE s.status IN ('scheduled', 'in_progress')
    AND i.scheduled_at + (COALESCE(i.duration, 60) + 15) * INTERVAL '1 minute' <= NOW()
),
resolved AS (
  SELECT o.session_id, o.interview_id,
    CASE
      WHEN o.interview_type = 'ai' THEN
        CASE WHEN EXISTS (
          SELECT 1 FROM ai_voice_sessions a
          WHERE a.interview_id = o.interview_id
            AND (a.status IN ('completed','active','paused') OR jsonb_array_length(a.answers) > 0)
        ) THEN 'completed' ELSE 'no_show' END
      ELSE
        CASE WHEN EXISTS (
          SELECT 1 FROM session_participants sp
          WHERE sp.session_id = o.session_id AND sp.joined_at IS NOT NULL
        ) THEN 'completed' ELSE 'no_show' END
    END AS new_status
  FROM overdue o
)
UPDATE interview_sessions s
SET status = r.new_status::session_status, end_time = COALESCE(s.end_time, NOW())
FROM resolved r
WHERE s.id = r.session_id;

WITH overdue AS (
  SELECT s.id AS session_id, s.interview_id, i.interview_type
  FROM interview_sessions s
  JOIN interviews i ON i.id = s.interview_id
  WHERE i.status IN ('scheduled', 'in_progress')
    AND i.scheduled_at + (COALESCE(i.duration, 60) + 15) * INTERVAL '1 minute' <= NOW()
),
resolved AS (
  SELECT o.session_id, o.interview_id,
    CASE
      WHEN o.interview_type = 'ai' THEN
        CASE WHEN EXISTS (
          SELECT 1 FROM ai_voice_sessions a
          WHERE a.interview_id = o.interview_id
            AND (a.status IN ('completed','active','paused') OR jsonb_array_length(a.answers) > 0)
        ) THEN 'completed' ELSE 'no_show' END
      ELSE
        CASE WHEN EXISTS (
          SELECT 1 FROM session_participants sp
          WHERE sp.session_id = o.session_id AND sp.joined_at IS NOT NULL
        ) THEN 'completed' ELSE 'no_show' END
    END AS new_status
  FROM overdue o
)
UPDATE interviews i
SET status = r.new_status, updated_at = NOW()
FROM resolved r
WHERE i.id = r.interview_id;

-- Interviews with no session row at all, past their window
WITH orphaned AS (
  SELECT i.id AS interview_id, i.interview_type
  FROM interviews i
  LEFT JOIN interview_sessions s ON s.interview_id = i.id
  WHERE s.id IS NULL
    AND i.status IN ('scheduled', 'pending', 'in_progress')
    AND i.scheduled_at + (COALESCE(i.duration, 60) + 15) * INTERVAL '1 minute' <= NOW()
),
resolved AS (
  SELECT o.interview_id,
    CASE
      WHEN o.interview_type = 'ai' THEN
        CASE WHEN EXISTS (
          SELECT 1 FROM ai_voice_sessions a
          WHERE a.interview_id = o.interview_id
            AND (a.status = 'completed' OR jsonb_array_length(a.answers) > 0)
        ) THEN 'completed' ELSE 'no_show' END
      ELSE 'no_show'
    END AS new_status
  FROM orphaned o
)
UPDATE interviews i
SET status = r.new_status, updated_at = NOW()
FROM resolved r
WHERE i.id = r.interview_id;
