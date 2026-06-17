"""Candidate Matching & Ranking Router.

Endpoints
─────────
POST /match/                      Trigger async scoring for one candidate–job pair
POST /match/bulk/{job_id}         Score & rank all candidates for a job
GET  /match/{job_id}/rankings     Return ranked candidates for a job
GET  /match/score/{candidate_id}/{job_id}  Get stored score for a pair
"""

import os
import json
import logging
from typing import Optional

import redis as redis_lib
import psycopg2
import anthropic
from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel

from app.services.scoring_engine import score_candidate_for_job

logger = logging.getLogger("matching")

router = APIRouter()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
)
REDIS_URL         = os.getenv("REDIS_URL", "redis://redis:6379")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
CLAUDE_MODEL      = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-6")

# Redis publisher (separate connection from any subscriber)
_redis: redis_lib.Redis | None = None

def _get_redis() -> redis_lib.Redis | None:
    global _redis
    if _redis is None:
        try:
            _redis = redis_lib.from_url(REDIS_URL, decode_responses=True)
        except Exception:
            logger.warning("Redis unavailable — workflow events will not be published")
    return _redis

def _publish_scored_event(
    candidate_id: str,
    job_id: str,
    overall_score: float,
    shortlisted: bool,
    shortlist_reason: str,
    strengths: str = "",
    recommendation: str = "",
) -> None:
    """Publish candidate.scored to Redis so the notification-service can act on it."""
    r = _get_redis()
    if r is None:
        return
    try:
        payload = json.dumps({
            "candidateId":     candidate_id,
            "jobId":           job_id,
            "overallScore":    overall_score,
            "shortlisted":     shortlisted,
            "shortlistReason": shortlist_reason,
            "strengths":       strengths,
            "recommendation":  recommendation,
        })
        r.publish("candidate.scored", payload)
        logger.info(f"Published candidate.scored for {candidate_id} (shortlisted={shortlisted})")
    except Exception:
        logger.exception("Failed to publish candidate.scored event")


# ─────────────────────────────────────────────────────────────────────────────
# Pydantic schemas
# ─────────────────────────────────────────────────────────────────────────────

class MatchRequest(BaseModel):
    candidateId: str
    jobId: str


class BulkMatchResponse(BaseModel):
    jobId:        str
    totalScored:  int
    shortlisted:  int
    status:       str = "processing"


# ─────────────────────────────────────────────────────────────────────────────
# Claude holistic analysis (runs AFTER deterministic scoring)
# ─────────────────────────────────────────────────────────────────────────────

async def _claude_holistic_analysis(
    job_title: str,
    job_description: str,
    candidate_summary: str,
    engine_scores: dict,
) -> dict:
    """Ask Claude to review the deterministic scores and provide a richer analysis.

    Returns a dict with: adjusted_score, strengths, gaps, recommendation, confidence.
    Falls back gracefully if the API is unavailable.
    """
    if not ANTHROPIC_API_KEY:
        return {
            "adjusted_score": engine_scores["overall_score"],
            "strengths":       "AI analysis unavailable (no API key).",
            "gaps":            "",
            "recommendation":  "Review manually.",
            "confidence":      "low",
        }

    breakdown = engine_scores.get("breakdown", {})
    missing   = breakdown.get("missing_required", [])
    matched   = [s for s in breakdown.get("matched_skills", []) if s["status"] != "missing"]

    prompt = f"""You are a senior technical recruiter evaluating a candidate for a role.

JOB: {job_title}
DESCRIPTION (excerpt): {job_description[:1500]}

CANDIDATE SUMMARY: {candidate_summary or "Not provided"}

DETERMINISTIC SCORES (from skill taxonomy matching):
  • Skill score:      {engine_scores.get("semantic_score", 0):.1f}/100
  • Experience score: {engine_scores.get("experience_score", 0):.1f}/100
  • Education score:  {engine_scores.get("education_score", 0):.1f}/100
  • Overall:          {engine_scores.get("overall_score", 0):.1f}/100

MATCHED SKILLS: {", ".join(s["skill"] for s in matched) or "None"}
MISSING REQUIRED SKILLS: {", ".join(missing) or "None"}

Your task:
1. Validate the deterministic scores using your understanding of the role.
2. Adjust the overall score by at most ±10 points if you see clear over- or under-scoring.
3. List the candidate's top 3 strengths for THIS role.
4. List the top 2 gaps or risks.
5. Give a hiring recommendation: shortlist / review / reject.
6. Rate your confidence: high / medium / low.

Return ONLY valid JSON (no markdown):
{{
  "adjusted_score": <number 0-100>,
  "strengths": "<comma-separated list>",
  "gaps": "<comma-separated list>",
  "recommendation": "shortlist|review|reject",
  "confidence": "high|medium|low",
  "rationale": "<1-2 sentences>"
}}"""

    try:
        client = anthropic.AsyncAnthropic(api_key=ANTHROPIC_API_KEY)
        message = await client.messages.create(
            model=CLAUDE_MODEL,
            max_tokens=512,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = message.content[0].text.strip()
        if "```" in raw:
            raw = raw.split("```")[1].split("```")[0].strip()
            if raw.startswith("json"):
                raw = raw[4:].strip()
        data = json.loads(raw)
        # Clamp adjusted_score to ±10 from engine overall
        engine_overall = engine_scores["overall_score"]
        adj = float(data.get("adjusted_score", engine_overall))
        data["adjusted_score"] = round(
            max(engine_overall - 10, min(engine_overall + 10, adj)), 2
        )
        return data
    except Exception:
        logger.exception("Claude holistic analysis failed")
        return {
            "adjusted_score": engine_scores["overall_score"],
            "strengths":       "Analysis failed.",
            "gaps":            "",
            "recommendation":  "review",
            "confidence":      "low",
        }


# ─────────────────────────────────────────────────────────────────────────────
# DB helpers
# ─────────────────────────────────────────────────────────────────────────────

def _fetch_job(cur, job_id: str) -> dict | None:
    cur.execute(
        "SELECT title, description FROM jobs WHERE id = %s",
        (job_id,),
    )
    row = cur.fetchone()
    return {"title": row[0], "description": row[1] or ""} if row else None


def _fetch_candidate_summary(cur, candidate_id: str) -> str:
    cur.execute(
        """SELECT COALESCE(cp.summary, LEFT(cr.raw_text, 500))
           FROM candidate_profiles cp
           LEFT JOIN candidate_resumes cr
             ON cr.candidate_id = cp.candidate_id AND cr.is_primary = true
           WHERE cp.candidate_id = %s
           LIMIT 1""",
        (candidate_id,),
    )
    row = cur.fetchone()
    if row:
        return (row[0] or "")
    # Fallback: try raw_text from any resume
    cur.execute(
        "SELECT LEFT(raw_text, 500) FROM candidate_resumes WHERE candidate_id = %s AND raw_text IS NOT NULL LIMIT 1",
        (candidate_id,),
    )
    row = cur.fetchone()
    return (row[0] or "") if row else ""


def _fetch_all_candidates_for_job(cur, job_id: str) -> list[str]:
    """Return candidate IDs who have applied for this job."""
    cur.execute(
        "SELECT DISTINCT candidate_id FROM applications WHERE job_id = %s",
        (job_id,),
    )
    return [str(row[0]) for row in cur.fetchall()]


def _save_score(
    cur,
    candidate_id: str,
    job_id: str,
    engine_result,
    claude_result: dict,
) -> None:
    final_score = claude_result.get("adjusted_score", engine_result.overall_score)

    # Re-evaluate shortlist against threshold after Claude adjustment
    conn2 = psycopg2.connect(DATABASE_URL)
    cur2 = conn2.cursor()
    cur2.execute(
        "SELECT shortlist_threshold, reject_threshold FROM job_scoring_config WHERE job_id = %s",
        (job_id,),
    )
    cfg_row = cur2.fetchone()
    cur2.close()
    conn2.close()

    shortlist_threshold = float(cfg_row[0]) if cfg_row else 70.0
    reject_threshold    = float(cfg_row[1]) if cfg_row else 40.0
    shortlisted         = final_score >= shortlist_threshold

    reason = claude_result.get("rationale") or engine_result.shortlist_reason

    breakdown = {
        **engine_result.breakdown,
        "claude_analysis": {
            "strengths":       claude_result.get("strengths"),
            "gaps":            claude_result.get("gaps"),
            "recommendation":  claude_result.get("recommendation"),
            "confidence":      claude_result.get("confidence"),
            "rationale":       claude_result.get("rationale"),
        },
    }

    dimension_scores = json.dumps({
        "skill_score":      engine_result.skill_score,
        "experience_score": engine_result.experience_score,
    }, default=str)

    cur.execute(
        """INSERT INTO candidate_job_scores
               (candidate_id, job_id, education_score, semantic_score,
                overall_score, shortlisted, shortlist_reason,
                score_breakdown, dimension_scores, scored_by, recommendation, updated_at)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NOW())
           ON CONFLICT (candidate_id, job_id) DO UPDATE SET
               education_score  = EXCLUDED.education_score,
               semantic_score   = EXCLUDED.semantic_score,
               overall_score    = EXCLUDED.overall_score,
               shortlisted      = EXCLUDED.shortlisted,
               shortlist_reason = EXCLUDED.shortlist_reason,
               score_breakdown  = EXCLUDED.score_breakdown,
               dimension_scores = EXCLUDED.dimension_scores,
               scored_by        = EXCLUDED.scored_by,
               recommendation   = EXCLUDED.recommendation,
               updated_at       = NOW()""",
        (
            candidate_id,
            job_id,
            engine_result.education_score,
            engine_result.semantic_score,
            final_score,
            shortlisted,
            reason,
            json.dumps(breakdown, default=str),
            dimension_scores,
            "claude",
            claude_result.get("recommendation", "review"),
        ),
    )


def _update_rankings(cur, job_id: str) -> None:
    """Recompute rankings for all scored candidates for a job."""
    cur.execute(
        """SELECT candidate_id, overall_score
           FROM candidate_job_scores
           WHERE job_id = %s
           ORDER BY overall_score DESC""",
        (job_id,),
    )
    rows = cur.fetchall()
    for rank, (candidate_id, score) in enumerate(rows, start=1):
        cur.execute(
            """INSERT INTO candidate_rankings (job_id, candidate_id, rank, score, ranked_at)
               VALUES (%s,%s,%s,%s,NOW())
               ON CONFLICT (job_id, candidate_id) DO UPDATE SET
                 rank = EXCLUDED.rank,
                 score = EXCLUDED.score,
                 ranked_at = NOW()""",
            (job_id, candidate_id, rank, score),
        )


# ─────────────────────────────────────────────────────────────────────────────
# Core scoring task
# ─────────────────────────────────────────────────────────────────────────────

async def _run_scoring(candidate_id: str, job_id: str) -> None:
    """Full scoring pipeline: engine → Claude → save → rank."""
    conn = None
    try:
        # ── Fetch job ────────────────────────────────────────────────────────
        conn = psycopg2.connect(DATABASE_URL)
        cur  = conn.cursor()
        job  = _fetch_job(cur, job_id)
        if not job:
            logger.error(f"Job {job_id} not found")
            return

        candidate_summary = _fetch_candidate_summary(cur, candidate_id)
        cur.close()
        conn.close()
        conn = None

        # ── Deterministic scoring engine ─────────────────────────────────────
        engine_result = await score_candidate_for_job(
            candidate_id,
            job_id,
            job["description"],
            DATABASE_URL,
        )

        # ── Claude holistic analysis ─────────────────────────────────────────
        claude_result = await _claude_holistic_analysis(
            job_title=job["title"],
            job_description=job["description"],
            candidate_summary=candidate_summary,
            engine_scores={
                "overall_score":    engine_result.overall_score,
                "semantic_score":   engine_result.semantic_score,
                "experience_score": engine_result.experience_score,
                "education_score":  engine_result.education_score,
                "breakdown":        engine_result.breakdown,
            },
        )

        # ── Persist ──────────────────────────────────────────────────────────
        conn = psycopg2.connect(DATABASE_URL)
        cur  = conn.cursor()
        _save_score(cur, candidate_id, job_id, engine_result, claude_result)
        _update_rankings(cur, job_id)
        conn.commit()
        cur.close()

        final_score  = claude_result.get("adjusted_score", engine_result.overall_score)
        is_shortlist = final_score >= (engine_result.breakdown.get("thresholds", {}).get("shortlist", 70))

        logger.info(
            f"Scored candidate {candidate_id} for job {job_id}: "
            f"{final_score:.1f} "
            f"({'shortlisted' if is_shortlist else 'not shortlisted'})"
        )

        # ── Publish workflow event → notification-service ────────────────────
        _publish_scored_event(
            candidate_id=candidate_id,
            job_id=job_id,
            overall_score=final_score,
            shortlisted=is_shortlist,
            shortlist_reason=engine_result.shortlist_reason,
            strengths=claude_result.get("strengths", ""),
            recommendation=claude_result.get("recommendation", ""),
        )

    except Exception:
        logger.exception(f"Scoring failed for candidate {candidate_id}, job {job_id}")
        if conn:
            conn.rollback()
    finally:
        if conn:
            conn.close()


# ─────────────────────────────────────────────────────────────────────────────
# Endpoints
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/", summary="Trigger scoring for one candidate–job pair")
async def score_candidate(req: MatchRequest, background_tasks: BackgroundTasks):
    """Queue async scoring for a single candidate against a single job."""
    background_tasks.add_task(_run_scoring, req.candidateId, req.jobId)
    return {
        "status":      "processing",
        "candidateId": req.candidateId,
        "jobId":       req.jobId,
    }


@router.post("/bulk/{job_id}", summary="Score and rank ALL candidates for a job")
async def bulk_score(job_id: str, background_tasks: BackgroundTasks):
    """Score every applicant for a job and update the rankings table.

    Runs asynchronously; poll GET /{job_id}/rankings for results.
    """
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur  = conn.cursor()
        # Verify job exists
        cur.execute("SELECT id FROM jobs WHERE id = %s", (job_id,))
        if not cur.fetchone():
            cur.close()
            conn.close()
            raise HTTPException(status_code=404, detail="Job not found")

        candidate_ids = _fetch_all_candidates_for_job(cur, job_id)
        cur.close()
        conn.close()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

    if not candidate_ids:
        return BulkMatchResponse(
            jobId=job_id, totalScored=0, shortlisted=0, status="no_candidates"
        )

    for cid in candidate_ids:
        background_tasks.add_task(_run_scoring, cid, job_id)

    return BulkMatchResponse(
        jobId=job_id,
        totalScored=len(candidate_ids),
        shortlisted=0,   # updated asynchronously
        status="processing",
    )


@router.get("/{job_id}/rankings", summary="Get ranked candidate list for a job")
async def get_rankings(
    job_id: str,
    limit: int = 50,
    shortlisted_only: bool = False,
):
    """Return candidates ranked by overall score for a job.

    Query params:
      limit            (default 50)
      shortlisted_only (default false) — only return shortlisted candidates
    """
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur  = conn.cursor()

        shortlist_filter = "AND cjs.shortlisted = true" if shortlisted_only else ""

        cur.execute(
            f"""SELECT
                  c.id,
                  c.first_name || ' ' || c.last_name  AS name,
                  c.email,
                  cr.rank,
                  cjs.overall_score,
                  cjs.dimension_scores,
                  cjs.semantic_score,
                  cjs.education_score,
                  cjs.shortlisted,
                  cjs.shortlist_reason,
                  cjs.score_breakdown,
                  cjs.updated_at
                FROM candidate_rankings cr
                JOIN candidates c     ON c.id = cr.candidate_id
                JOIN candidate_job_scores cjs
                  ON cjs.candidate_id = cr.candidate_id AND cjs.job_id = cr.job_id
                WHERE cr.job_id = %s
                  {shortlist_filter}
                ORDER BY cr.rank ASC
                LIMIT %s""",
            (job_id, limit),
        )
        rows = cur.fetchall()
        cur.close()
        conn.close()

        return {
            "jobId": job_id,
            "count": len(rows),
            "rankings": [
                {
                    "candidateId":     str(row[0]),
                    "name":            row[1],
                    "email":           row[2],
                    "rank":            row[3],
                    "overallScore":    float(row[4]),
                    "skillScore":      float((row[5] or {}).get("skill_score", 0)),
                    "semanticScore":   float(row[6]) if row[6] else 0.0,
                    "experienceScore": float((row[5] or {}).get("experience_score", 0)),
                    "educationScore":  float(row[7]) if row[7] else 0.0,
                    "shortlisted":     row[8],
                    "shortlistReason": row[9],
                    "breakdown":       row[10],
                    "scoredAt":        row[11].isoformat() if row[11] else None,
                }
                for row in rows
            ],
        }

    except Exception as exc:
        logger.exception(f"Failed to fetch rankings for job {job_id}")
        raise HTTPException(status_code=500, detail=str(exc))


@router.get(
    "/score/{candidate_id}/{job_id}",
    summary="Get stored score for a candidate–job pair",
)
async def get_score(candidate_id: str, job_id: str):
    """Retrieve the stored scoring result for a specific candidate–job pair."""
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur  = conn.cursor()
        cur.execute(
            """SELECT overall_score, semantic_score, education_score,
                      shortlisted, shortlist_reason,
                      score_breakdown, dimension_scores, scored_by,
                      recommendation, updated_at
               FROM candidate_job_scores
               WHERE candidate_id = %s AND job_id = %s""",
            (candidate_id, job_id),
        )
        row = cur.fetchone()
        cur.close()
        conn.close()

        if not row:
            raise HTTPException(status_code=404, detail="Score not found. Trigger /match/ first.")

        dim = row[6] or {}
        return {
            "candidateId":     candidate_id,
            "jobId":           job_id,
            "overallScore":    float(row[0]),
            "skillScore":      float(dim.get("skill_score", 0)),
            "semanticScore":   float(row[1]) if row[1] else 0.0,
            "experienceScore": float(dim.get("experience_score", 0)),
            "educationScore":  float(row[2]) if row[2] else 0.0,
            "shortlisted":     row[3],
            "shortlistReason": row[4],
            "breakdown":       row[5],
            "scoredBy":        row[7],
            "recommendation":  row[8],
            "scoredAt":        row[9].isoformat() if row[9] else None,
        }

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Failed to fetch score")
        raise HTTPException(status_code=500, detail=str(exc))
