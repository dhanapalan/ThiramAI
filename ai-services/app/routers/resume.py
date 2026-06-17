"""AI Services — Resume Router.

Delegates resume parsing to the dedicated parsing-service (port 4005).
Keeps backward-compatible endpoints for the api-gateway integration.
"""

import os
import logging

import httpx
import psycopg2
from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel

logger = logging.getLogger("resume")

router = APIRouter()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
)
PARSING_SERVICE_URL = os.getenv("PARSING_SERVICE_URL", "http://parsing-service:4005")

# ──────────── Models ────────────


class ParseRequest(BaseModel):
    resumeId: str
    candidateId: str
    fileUrl: str
    jobId: str | None = None


# ──────────── Endpoints ────────────


@router.post("/parse")
async def parse_resume(req: ParseRequest, background_tasks: BackgroundTasks):
    """Receive a parse request and delegate to the parsing-service.

    This endpoint is called by the api-gateway when a resume is uploaded.
    The actual NLP parsing is handled by parsing-service (port 4005).
    """
    async def _delegate():
        try:
            payload = {
                "resumeId": req.resumeId,
                "candidateId": req.candidateId,
                "fileUrl": req.fileUrl,
            }
            if req.jobId:
                payload["jobId"] = req.jobId
            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(
                    f"{PARSING_SERVICE_URL}/parse/resume",
                    json=payload,
                )
                if resp.status_code == 200:
                    logger.info(f"Delegated parsing for resume {req.resumeId} to parsing-service")
                else:
                    logger.warning(
                        f"Parsing-service returned {resp.status_code} for resume {req.resumeId}"
                    )
        except Exception:
            logger.exception(f"Failed to delegate parsing for resume {req.resumeId}")

    background_tasks.add_task(_delegate)

    return {
        "resumeId": req.resumeId,
        "candidateId": req.candidateId,
        "status": "processing",
    }


@router.get("/parsed/{resume_id}")
async def get_parsed_resume(resume_id: str):
    """Return the parsed data for a resume.

    Tries the parsing-service first, falls back to direct DB query.
    """
    # Try parsing-service
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(f"{PARSING_SERVICE_URL}/parse/results/{resume_id}")
            if resp.status_code == 200:
                return resp.json()
    except Exception:
        logger.warning("Parsing-service unavailable, falling back to direct DB query")

    # Fallback: direct DB query
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        cur.execute(
            "SELECT parsed_data, raw_text FROM candidate_resumes WHERE id = %s",
            (resume_id,),
        )
        row = cur.fetchone()
        cur.close()
        conn.close()

        if not row:
            return {"error": "Resume not found"}, 404

        return {
            "resumeId": resume_id,
            "parsedData": row[0],
            "rawTextLength": len(row[1]) if row[1] else 0,
        }
    except Exception:
        logger.exception("Failed to fetch parsed resume")
        return {"error": "Internal server error"}, 500
