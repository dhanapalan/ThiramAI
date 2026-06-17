-- ─────────────────────────────────────────────────────────────────────────────
-- Auto-complete / no-show workflow for interviews
-- ─────────────────────────────────────────────────────────────────────────────
-- interviews.status is a free-form VARCHAR, so it already accepts 'no_show'
-- without a schema change. interview_sessions.status, however, is a Postgres
-- ENUM (session_status) that only allows scheduled/in_progress/completed/cancelled.
-- Add 'no_show' so the auto-resolution scheduler can record sessions where
-- nobody joined once the scheduled window has elapsed.

ALTER TYPE session_status ADD VALUE IF NOT EXISTS 'no_show';
