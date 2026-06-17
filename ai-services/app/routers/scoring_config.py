"""Scoring Config Router — per-job threshold & weight management.

Endpoints
─────────
GET  /match/config/{job_id}   Get scoring config for a job (returns defaults if none set)
PUT  /match/config/{job_id}   Create or update scoring config for a job
DELETE /match/config/{job_id} Reset to defaults (deletes custom config)
"""

import os
import logging

import psycopg2
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, field_validator, model_validator

logger = logging.getLogger("scoring-config")

router = APIRouter()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
)

# ─────────────────────────────────────────────────────────────────────────────
# Default config (used when no row exists in job_scoring_config)
# ─────────────────────────────────────────────────────────────────────────────

_DEFAULTS = {
    "skill_weight":         0.50,
    "experience_weight":    0.30,
    "education_weight":     0.20,
    "shortlist_threshold":  70.0,
    "reject_threshold":     40.0,
    "required_years":       None,
    "auto_shortlist":       False,
    "auto_reject":          False,
}


# ─────────────────────────────────────────────────────────────────────────────
# Pydantic schema
# ─────────────────────────────────────────────────────────────────────────────

class ScoringConfigRequest(BaseModel):
    """All fields are optional — only supplied fields are updated."""
    skill_weight:        float | None = None
    experience_weight:   float | None = None
    education_weight:    float | None = None
    shortlist_threshold: float | None = None
    reject_threshold:    float | None = None
    required_years:      float | None = None
    auto_shortlist:      bool  | None = None
    auto_reject:         bool  | None = None

    @field_validator("skill_weight", "experience_weight", "education_weight",
                     mode="before")
    @classmethod
    def weight_range(cls, v):
        if v is not None and not (0.0 < v <= 1.0):
            raise ValueError("Weights must be between 0.01 and 1.0")
        return v

    @field_validator("shortlist_threshold", "reject_threshold", mode="before")
    @classmethod
    def threshold_range(cls, v):
        if v is not None and not (0 <= v <= 100):
            raise ValueError("Thresholds must be between 0 and 100")
        return v

    @model_validator(mode="after")
    def thresholds_ordered(self):
        st = self.shortlist_threshold
        rt = self.reject_threshold
        if st is not None and rt is not None and st <= rt:
            raise ValueError("shortlist_threshold must be greater than reject_threshold")
        return self

    @model_validator(mode="after")
    def weights_sum_to_one(self):
        sw = self.skill_weight
        ew = self.experience_weight
        edw = self.education_weight
        provided = [v for v in (sw, ew, edw) if v is not None]
        if len(provided) == 3:
            total = round(sw + ew + edw, 2)
            if total != 1.00:
                raise ValueError(
                    f"skill_weight + experience_weight + education_weight must equal 1.0 (got {total})"
                )
        return self


# ─────────────────────────────────────────────────────────────────────────────
# Endpoints
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/config/{job_id}", summary="Get scoring config for a job")
async def get_config(job_id: str):
    """Return the scoring configuration for a job.

    If no custom config exists, returns the system defaults.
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

        cur.execute(
            """SELECT skill_weight, experience_weight, education_weight,
                      shortlist_threshold, reject_threshold, required_years,
                      auto_shortlist, auto_reject, created_at, updated_at
               FROM job_scoring_config
               WHERE job_id = %s""",
            (job_id,),
        )
        row = cur.fetchone()
        cur.close()
        conn.close()

        if not row:
            return {
                "jobId":   job_id,
                "custom":  False,
                "config":  _DEFAULTS,
            }

        return {
            "jobId":  job_id,
            "custom": True,
            "config": {
                "skill_weight":         float(row[0]),
                "experience_weight":    float(row[1]),
                "education_weight":     float(row[2]),
                "shortlist_threshold":  float(row[3]),
                "reject_threshold":     float(row[4]),
                "required_years":       float(row[5]) if row[5] else None,
                "auto_shortlist":       row[6],
                "auto_reject":          row[7],
                "created_at":           row[8].isoformat() if row[8] else None,
                "updated_at":           row[9].isoformat() if row[9] else None,
            },
        }

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(f"Failed to get config for job {job_id}")
        raise HTTPException(status_code=500, detail=str(exc))


@router.put("/config/{job_id}", summary="Create or update scoring config for a job")
async def upsert_config(job_id: str, body: ScoringConfigRequest):
    """Set scoring thresholds and dimension weights for a specific job.

    If a config already exists, only the supplied fields are updated.
    If no config exists, it is created with the supplied fields merged with defaults.

    Example — set a high bar and enable auto-shortlisting:
    ```json
    {
      "shortlist_threshold": 80,
      "reject_threshold":    50,
      "auto_shortlist":      true
    }
    ```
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

        # Load existing or defaults
        cur.execute(
            """SELECT skill_weight, experience_weight, education_weight,
                      shortlist_threshold, reject_threshold, required_years,
                      auto_shortlist, auto_reject
               FROM job_scoring_config WHERE job_id = %s""",
            (job_id,),
        )
        existing = cur.fetchone()

        if existing:
            current = {
                "skill_weight":        float(existing[0]),
                "experience_weight":   float(existing[1]),
                "education_weight":    float(existing[2]),
                "shortlist_threshold": float(existing[3]),
                "reject_threshold":    float(existing[4]),
                "required_years":      float(existing[5]) if existing[5] else None,
                "auto_shortlist":      existing[6],
                "auto_reject":         existing[7],
            }
        else:
            current = dict(_DEFAULTS)

        # Merge supplied values
        supplied = body.model_dump(exclude_none=True)
        current.update(supplied)

        # Validate that weights still sum to 1.0 after merge
        total_w = round(
            current["skill_weight"] + current["experience_weight"] + current["education_weight"],
            2,
        )
        if total_w != 1.00:
            cur.close()
            conn.close()
            raise HTTPException(
                status_code=422,
                detail=(
                    f"After merging, weights sum to {total_w}, not 1.0. "
                    "Supply all three weights together or adjust individually."
                ),
            )

        cur.execute(
            """INSERT INTO job_scoring_config
                   (job_id, skill_weight, experience_weight, education_weight,
                    shortlist_threshold, reject_threshold, required_years,
                    auto_shortlist, auto_reject)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (job_id) DO UPDATE SET
                   skill_weight        = EXCLUDED.skill_weight,
                   experience_weight   = EXCLUDED.experience_weight,
                   education_weight    = EXCLUDED.education_weight,
                   shortlist_threshold = EXCLUDED.shortlist_threshold,
                   reject_threshold    = EXCLUDED.reject_threshold,
                   required_years      = EXCLUDED.required_years,
                   auto_shortlist      = EXCLUDED.auto_shortlist,
                   auto_reject         = EXCLUDED.auto_reject,
                   updated_at          = NOW()""",
            (
                job_id,
                current["skill_weight"],
                current["experience_weight"],
                current["education_weight"],
                current["shortlist_threshold"],
                current["reject_threshold"],
                current["required_years"],
                current["auto_shortlist"],
                current["auto_reject"],
            ),
        )
        conn.commit()
        cur.close()
        conn.close()

        return {"jobId": job_id, "config": current, "status": "saved"}

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(f"Failed to upsert config for job {job_id}")
        raise HTTPException(status_code=500, detail=str(exc))


@router.delete("/config/{job_id}", summary="Reset job scoring config to defaults")
async def delete_config(job_id: str):
    """Delete the custom scoring config for a job, reverting to system defaults."""
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur  = conn.cursor()
        cur.execute("DELETE FROM job_scoring_config WHERE job_id = %s", (job_id,))
        deleted = cur.rowcount
        conn.commit()
        cur.close()
        conn.close()
        return {
            "jobId":  job_id,
            "status": "reset_to_defaults" if deleted else "no_custom_config",
        }
    except Exception as exc:
        logger.exception(f"Failed to delete config for job {job_id}")
        raise HTTPException(status_code=500, detail=str(exc))
