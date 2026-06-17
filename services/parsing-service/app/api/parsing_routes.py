import os
import json
import logging
from typing import Optional

import psycopg2
from fastapi import APIRouter, BackgroundTasks, UploadFile, File, Form, HTTPException
from pydantic import BaseModel

from app.services.parser import fetch_and_parse_resume, parse_resume as run_parse_pipeline

logger = logging.getLogger("parsing-routes")
router = APIRouter()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
)


class ParseRequest(BaseModel):
    resumeId: str
    candidateId: str
    fileUrl: str
    jobId: Optional[str] = None


# ─── POST /parse/resume — trigger parsing via file URL (event-driven) ───
@router.post("/resume")
async def parse_resume_url(req: ParseRequest, background_tasks: BackgroundTasks):
    """Trigger parsing of an uploaded resume by URL. Heavy work runs in background."""
    background_tasks.add_task(
        fetch_and_parse_resume, req.resumeId, req.candidateId, req.fileUrl, req.jobId
    )
    return {
        "resumeId": req.resumeId,
        "candidateId": req.candidateId,
        "status": "processing",
    }


# ─── POST /parse/upload — direct file upload for parsing ───
@router.post("/upload")
async def parse_resume_upload(
    file: UploadFile = File(...),
    resumeId: str = Form(default=""),
    candidateId: str = Form(default=""),
):
    """Parse a resume from a direct file upload (synchronous response)."""
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")

    filename = file.filename or "resume.pdf"
    parsed = run_parse_pipeline(content, filename)

    return {
        "resumeId": resumeId or None,
        "candidateId": candidateId or None,
        "status": "completed",
        "result": parsed,
    }


# ─── GET /parse/results/{resume_id} — get parsed results ───
@router.get("/results/{resume_id}")
async def get_parse_results(resume_id: str):
    """Return the full parsed data for a resume."""
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()

        # Get from resume_parsing_results (structured)
        cur.execute(
            """SELECT rp.parsed_text, rp.skills_extracted, rp.experience_years,
                      rp.education_summary, rp.metadata, rp.parsed_at,
                      cr.parsed_data, cr.file_name, cr.candidate_id
               FROM resume_parsing_results rp
               JOIN candidate_resumes cr ON cr.id = rp.resume_id
               WHERE rp.resume_id = %s""",
            (resume_id,),
        )
        row = cur.fetchone()

        if not row:
            # Fallback: check candidate_resumes directly
            cur.execute(
                "SELECT parsed_data, raw_text, file_name, candidate_id FROM candidate_resumes WHERE id = %s",
                (resume_id,),
            )
            cr_row = cur.fetchone()
            cur.close()
            conn.close()

            if not cr_row:
                raise HTTPException(status_code=404, detail="Resume not found")

            return {
                "resumeId": resume_id,
                "parsedData": cr_row[0],
                "rawTextLength": len(cr_row[1]) if cr_row[1] else 0,
                "fileName": cr_row[2],
                "candidateId": str(cr_row[3]) if cr_row[3] else None,
                "source": "candidate_resumes",
            }

        cur.close()
        conn.close()

        return {
            "resumeId": resume_id,
            "candidateId": str(row[8]) if row[8] else None,
            "fileName": row[7],
            "parsedText": row[0][:500] if row[0] else None,  # preview only
            "textLength": len(row[0]) if row[0] else 0,
            "skillsExtracted": row[1],
            "experienceYears": float(row[2]) if row[2] else 0,
            "educationSummary": row[3],
            "metadata": row[4],
            "parsedAt": row[5].isoformat() if row[5] else None,
            "fullParsedData": row[6],
            "source": "resume_parsing_results",
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception(f"Failed to fetch results for resume {resume_id}")
        raise HTTPException(status_code=500, detail="Internal server error")


# ─── GET /parse/candidate/{candidate_id} — all parsed data for a candidate ───
@router.get("/candidate/{candidate_id}")
async def get_candidate_parsed_data(candidate_id: str):
    """Return all parsed resume data for a candidate."""
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()

        # Skills
        cur.execute(
            """SELECT s.name, cs.years, cs.source
               FROM candidate_skills cs
               JOIN skills s ON s.id = cs.skill_id
               WHERE cs.candidate_id = %s""",
            (candidate_id,),
        )
        skills = [{"name": r[0], "years": r[1], "source": r[2]} for r in cur.fetchall()]

        # Experience
        cur.execute(
            """SELECT company_name, title, start_date, end_date, description, source
               FROM candidate_experience
               WHERE candidate_id = %s
               ORDER BY start_date DESC NULLS LAST""",
            (candidate_id,),
        )
        experience = [
            {
                "company": r[0], "title": r[1],
                "startDate": r[2].isoformat() if r[2] else None,
                "endDate": r[3].isoformat() if r[3] else None,
                "description": r[4], "source": r[5],
            }
            for r in cur.fetchall()
        ]

        # Education
        cur.execute(
            """SELECT institution, degree, field_of_study, start_date, end_date, source
               FROM candidate_education
               WHERE candidate_id = %s
               ORDER BY end_date DESC NULLS LAST""",
            (candidate_id,),
        )
        education = [
            {
                "institution": r[0], "degree": r[1], "fieldOfStudy": r[2],
                "startDate": r[3].isoformat() if r[3] else None,
                "endDate": r[4].isoformat() if r[4] else None,
                "source": r[5],
            }
            for r in cur.fetchall()
        ]

        # Certifications
        cur.execute(
            """SELECT name, issuer, issued_date, expiry_date, credential_url
               FROM candidate_certifications
               WHERE candidate_id = %s""",
            (candidate_id,),
        )
        certifications = [
            {
                "name": r[0], "issuer": r[1],
                "issuedDate": r[2].isoformat() if r[2] else None,
                "expiryDate": r[3].isoformat() if r[3] else None,
                "credentialUrl": r[4],
            }
            for r in cur.fetchall()
        ]

        # Profile
        cur.execute(
            """SELECT summary, years_experience, current_company, "current_role"
               FROM candidate_profiles
               WHERE candidate_id = %s""",
            (candidate_id,),
        )
        profile_row = cur.fetchone()
        profile = None
        if profile_row:
            profile = {
                "summary": profile_row[0],
                "yearsExperience": float(profile_row[1]) if profile_row[1] else None,
                "currentCompany": profile_row[2],
                "currentRole": profile_row[3],
            }

        cur.close()
        conn.close()

        return {
            "candidateId": candidate_id,
            "profile": profile,
            "skills": skills,
            "experience": experience,
            "education": education,
            "certifications": certifications,
        }
    except Exception:
        logger.exception(f"Failed to fetch candidate data for {candidate_id}")
        raise HTTPException(status_code=500, detail="Internal server error")
