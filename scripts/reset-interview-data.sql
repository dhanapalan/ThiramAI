-- ============================================================================
-- DEV-ONLY: Reset all interview / AI-voice-interview test data
-- ============================================================================
-- Wipes every interview, interview session, AI voice session, recording,
-- proctoring record, evaluation, and related log/invitation row so that
-- testing/UAT can start from a clean slate. Candidates, jobs, applications,
-- companies, and users are left untouched.
--
-- Run with:
--   docker compose exec postgres psql -U <user> -d <db> -f scripts/reset-interview-data.sql
-- or paste into psql.
--
-- Wrapped in a transaction — review the row counts at the end before
-- COMMIT-ing if you want to double-check before it's permanent.
-- ============================================================================

BEGIN;

-- ── 1. Recordings & their chunks tied to interview sessions ──
DELETE FROM recording_chunks
WHERE recording_id IN (
  SELECT id FROM session_recordings
  WHERE session_id IN (
    SELECT id FROM interview_sessions
    WHERE interview_id IN (SELECT id FROM interviews)
  )
);

DELETE FROM session_recordings
WHERE session_id IN (
  SELECT id FROM interview_sessions
  WHERE interview_id IN (SELECT id FROM interviews)
);

-- ── 2. Final evaluations & answer evaluations (linked to interviews or AI voice sessions) ──
DELETE FROM answer_evaluations
WHERE final_eval_id IN (
  SELECT id FROM candidate_final_evaluations
  WHERE interview_id IN (SELECT id FROM interviews)
     OR ai_session_id IN (SELECT id FROM ai_voice_sessions)
)
OR ai_session_id IN (SELECT id FROM ai_voice_sessions);

DELETE FROM candidate_final_evaluations
WHERE interview_id IN (SELECT id FROM interviews)
   OR ai_session_id IN (SELECT id FROM ai_voice_sessions);

-- ── 3. AI voice interview sessions ──
DELETE FROM ai_voice_sessions;

-- ── 4. AI interview invitations (standalone AI-interview invite links) ──
-- Self-referencing column (rescheduled_from) — clear it first to avoid FK issues.
UPDATE ai_interview_invitations SET rescheduled_from = NULL WHERE rescheduled_from IS NOT NULL;
DELETE FROM ai_interview_invitations;

-- ── 5. Interview slots — unlink from interviews (keep slot/availability config) ──
-- If you also want to wipe slot definitions entirely, uncomment the next line instead:
-- DELETE FROM interview_slots;
UPDATE interview_slots SET interview_id = NULL, resulting_interview_id = NULL, status = 'available'
WHERE interview_id IS NOT NULL OR resulting_interview_id IS NOT NULL;

-- ── 6. Workflow logs referencing interviews ──
DELETE FROM workflow_logs WHERE entity_type IN ('interview', 'ai_interview');

-- ── 7. Root: interviews ──
-- Cascades automatically to: interview_panels, interview_feedback,
-- interview_sessions (-> session_participants, telemetry_events,
-- proctoring_flags, risk_scores, extension_sessions), interview_invitations,
-- interview_reschedules, ai_interview_scores, ai_interview_summary.
DELETE FROM interviews;

-- ── Sanity check: everything below should read 0 ──
SELECT
  (SELECT COUNT(*) FROM interviews)                  AS interviews,
  (SELECT COUNT(*) FROM interview_sessions)          AS interview_sessions,
  (SELECT COUNT(*) FROM interview_panels)            AS interview_panels,
  (SELECT COUNT(*) FROM interview_feedback)          AS interview_feedback,
  (SELECT COUNT(*) FROM interview_invitations)       AS interview_invitations,
  (SELECT COUNT(*) FROM interview_reschedules)       AS interview_reschedules,
  (SELECT COUNT(*) FROM ai_voice_sessions)           AS ai_voice_sessions,
  (SELECT COUNT(*) FROM ai_interview_invitations)    AS ai_interview_invitations,
  (SELECT COUNT(*) FROM candidate_final_evaluations) AS final_evaluations,
  (SELECT COUNT(*) FROM session_recordings)          AS session_recordings;

-- Review the counts above, then:
COMMIT;
-- (or ROLLBACK; if something looks wrong)
