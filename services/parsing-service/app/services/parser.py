"""Resume Parsing Engine — NLP-powered orchestrator.

Pipeline: File Download → Text Extraction → Section Classification →
          Contact/Skill/Experience/Education/Certification/Project Extraction →
          Database Persistence.

Uses spaCy for NER and sentence segmentation, pdfplumber/python-docx for
text extraction, and a comprehensive skill taxonomy (500+ skills).
"""

import json
import os
import re
import logging
from datetime import datetime

import httpx
import psycopg2

from app.extractors.text_extractor import extract_text
from app.extractors.section_classifier import classify_sections
from app.extractors.contact_extractor import extract_contacts
from app.extractors.skill_extractor import extract_skills, categorize_skills
from app.extractors.experience_extractor import extract_experience
from app.extractors.education_extractor import extract_education
from app.extractors.certification_extractor import extract_certifications
from app.extractors.project_extractor import extract_projects

logger = logging.getLogger("parser")

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
)
from datetime import date
RESUME_SERVICE_URL = os.getenv("RESUME_SERVICE_URL", "http://resume-service:4004")
API_GATEWAY_URL = os.getenv("API_GATEWAY_URL", "http://api-gateway:4000")
AI_SERVICE_URL = os.getenv("AI_SERVICE_URL", "http://ai-services:8000")

# ──────────── spaCy lazy loading ────────────
_nlp = None


def _get_nlp():
    """Lazy-load spaCy model to avoid slow startup."""
    global _nlp
    if _nlp is None:
        try:
            import spacy
            _nlp = spacy.load("en_core_web_sm")
            logger.info("spaCy en_core_web_sm loaded successfully")
        except Exception:
            logger.warning("spaCy model not available, running without NLP")
            _nlp = False  # sentinel: tried and failed
    return _nlp if _nlp is not False else None


# ──────────── Main parsing pipeline ────────────


def parse_resume(content: bytes, filename: str) -> dict:
    """Full resume parsing pipeline.

    Args:
        content: Raw file bytes.
        filename: Original filename (for extension detection).

    Returns:
        Comprehensive parsed result dict.
    """
    nlp = _get_nlp()

    # Step 1: Text extraction
    raw_text = extract_text(content, filename)
    if not raw_text or len(raw_text.strip()) < 20:
        logger.warning(f"Text extraction produced insufficient text for {filename}")
        return _empty_result(raw_text)

    # Step 2: Section classification
    sections = classify_sections(raw_text)
    logger.info(f"Identified sections: {list(sections.keys())}")

    # Step 3: Contact extraction
    contacts = extract_contacts(
        raw_text,
        header_text=sections.get("header", ""),
        nlp=nlp,
    )

    # Step 4: Skill extraction
    skills = extract_skills(
        raw_text,
        skills_section=sections.get("skills", ""),
        nlp=nlp,
    )
    skills_categorized = categorize_skills(skills)

    # Step 5: Experience extraction
    experience = extract_experience(
        raw_text,
        experience_section=sections.get("experience", ""),
    )

    # Step 6: Education extraction
    education = extract_education(
        raw_text,
        education_section=sections.get("education", ""),
    )

    # Step 7: Certification extraction
    certifications = extract_certifications(
        raw_text,
        cert_section=sections.get("certifications", ""),
    )

    # Step 8: Project extraction
    projects = extract_projects(
        raw_text,
        projects_section=sections.get("projects", ""),
    )

    # Step 9: Build summary/headline
    headline = _build_headline(contacts, experience, skills)
    summary_text = sections.get("summary", "")
    if not summary_text and raw_text:
        summary_text = raw_text[:300].strip()

    return {
        "rawText": raw_text,
        "sections": list(sections.keys()),
        "contact": contacts,
        "skills": skills,
        "skillsByCategory": skills_categorized,
        "experience": experience["entries"],
        "totalYearsExperience": experience["total_years"],
        "education": education,
        "certifications": certifications,
        "projects": projects,
        "headline": headline,
        "summary": summary_text,
        "careerGaps": experience.get("career_gaps", []),
        "skillsWithExperience": _estimate_skill_experience(skills, experience["entries"]),
        "metadata": {
            "parsedAt": datetime.utcnow().isoformat(),
            "textLength": len(raw_text),
            "sectionsFound": len(sections),
            "skillsCount": len(skills),
            "experienceCount": len(experience["entries"]),
            "educationCount": len(education),
            "certificationsCount": len(certifications),
            "projectsCount": len(projects),
            "nlpAvailable": nlp is not None,
        },
    }


def _estimate_skill_experience(skills: list[dict], experience_entries: list[dict]) -> list[dict]:
    """Estimate years of experience for each skill by cross-referencing descriptions.

    Heuristic: if a skill is mentioned in an experience entry's description,
    the duration of that job is added to the skill's total experience.
    """
    skill_exp: dict[str, float] = {s["name"]: 0.0 for s in skills}
    today = date.today()

    for entry in experience_entries:
        start = _parse_date(entry.get("startDate"))
        end = _parse_date(entry.get("endDate"))
        if not end and entry.get("isCurrent"):
            end = today

        if not start or not end:
            continue

        months = (end.year - start.year) * 12 + (end.month - start.month)
        job_years = max(0, months) / 12.0

        desc = (entry.get("description") or "").lower()
        title = (entry.get("title") or "").lower()
        content = f"{title} {desc}"

        for skill in skills:
            name = skill["name"].lower()
            # Simple check: is skill name in description?
            # We use a word boundary check for better accuracy
            pattern = rf"\b{re.escape(name)}\b"
            if re.search(pattern, content):
                skill_exp[skill["name"]] += job_years

    # Build final list
    results = []
    for skill in skills:
        name = skill["name"]
        years = round(skill_exp.get(name, 0.0), 1)
        results.append({
            "name": name,
            "category": skill["category"],
            "years": years,
            "confidence": skill["confidence"]
        })

    return sorted(results, key=lambda x: -x["years"])


def _empty_result(raw_text: str = "") -> dict:
    """Return an empty parsed result structure."""
    return {
        "rawText": raw_text,
        "sections": [],
        "contact": {"name": None, "email": None, "phone": None, "location": None, "linkedin": None, "github": None},
        "skills": [],
        "skillsByCategory": {},
        "experience": [],
        "totalYearsExperience": 0,
        "education": [],
        "certifications": [],
        "projects": [],
        "headline": None,
        "summary": None,
        "metadata": {"parsedAt": datetime.utcnow().isoformat(), "textLength": len(raw_text)},
    }


def _build_headline(contacts: dict, experience: dict, skills: list[dict]) -> str | None:
    """Generate a headline from parsed data."""
    parts = []

    # Use current job title if available
    if experience.get("entries"):
        for entry in experience["entries"]:
            if entry.get("isCurrent") and entry.get("title"):
                parts.append(entry["title"])
                if entry.get("company"):
                    parts.append(f"at {entry['company']}")
                break

    # Top skills
    if skills:
        top = [s["name"] for s in skills[:3]]
        if parts:
            parts.append(f"| {', '.join(top)}")
        else:
            parts.append(", ".join(top))

    return " ".join(parts) if parts else None


# ──────────── Database persistence ────────────


def persist_parsed_data(resume_id: str, candidate_id: str, parsed: dict):
    """Persist all extracted data to the database.

    Writes to: candidate_resumes, resume_parsing_results, candidate_skills,
    candidate_experience, candidate_education, candidate_certifications,
    candidate_profiles, candidates.
    """
    conn = None
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()

        raw_text = parsed.get("rawText", "")
        contact = parsed.get("contact", {})
        skills = parsed.get("skills", [])
        experience_entries = parsed.get("experience", [])
        education_entries = parsed.get("education", [])
        certifications = parsed.get("certifications", [])
        metadata = parsed.get("metadata", {})

        # 1. Update candidate_resumes with raw text + parsed JSON
        cur.execute(
            """UPDATE candidate_resumes
               SET raw_text = %s, parsed_data = %s
               WHERE id = %s""",
            (raw_text, json.dumps(parsed, default=str), resume_id),
        )

        # 2. Upsert resume_parsing_results
        cur.execute(
            """INSERT INTO resume_parsing_results
               (resume_id, parsed_text, skills_extracted, experience_years,
                education_summary, metadata, parsed_at)
               VALUES (%s, %s, %s, %s, %s, %s, NOW())
               ON CONFLICT (resume_id) DO UPDATE SET
                 parsed_text = EXCLUDED.parsed_text,
                 skills_extracted = EXCLUDED.skills_extracted,
                 experience_years = EXCLUDED.experience_years,
                 education_summary = EXCLUDED.education_summary,
                 metadata = EXCLUDED.metadata,
                 parsed_at = NOW()""",
            (
                resume_id,
                raw_text,
                json.dumps([s["name"] for s in skills]),
                parsed.get("totalYearsExperience", 0),
                json.dumps(education_entries, default=str),
                json.dumps(metadata, default=str),
            ),
        )

        # 3. Upsert skills
        for skill in skills:
            skill_name = skill["name"].strip()
            if not skill_name:
                continue
            cur.execute(
                """INSERT INTO skills (name)
                   VALUES (%s)
                   ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
                   RETURNING id""",
                (skill_name,),
            )
            skill_id = cur.fetchone()[0]
            cur.execute(
                """INSERT INTO candidate_skills (candidate_id, skill_id, source)
                   VALUES (%s, %s, 'parsed')
                   ON CONFLICT (candidate_id, skill_id) DO NOTHING""",
                (candidate_id, skill_id),
            )

        # 4. Clear old parsed experience/education before re-inserting
        cur.execute(
            "DELETE FROM candidate_experience WHERE candidate_id = %s AND source = 'parsed'",
            (candidate_id,),
        )
        for exp in experience_entries:
            cur.execute(
                """INSERT INTO candidate_experience
                   (candidate_id, company_name, title, start_date, end_date, description, source)
                   VALUES (%s, %s, %s, %s, %s, %s, 'parsed')""",
                (
                    candidate_id,
                    exp.get("company") or "Unknown",
                    exp.get("title") or "Unknown",
                    exp.get("startDate"),
                    exp.get("endDate"),
                    exp.get("description"),
                ),
            )

        # 5. Education
        cur.execute(
            "DELETE FROM candidate_education WHERE candidate_id = %s AND source = 'parsed'",
            (candidate_id,),
        )
        for edu in education_entries:
            cur.execute(
                """INSERT INTO candidate_education
                   (candidate_id, institution, degree, field_of_study, start_date, end_date, source)
                   VALUES (%s, %s, %s, %s, %s, %s, 'parsed')""",
                (
                    candidate_id,
                    edu.get("institution") or "Unknown",
                    edu.get("degree"),
                    edu.get("fieldOfStudy"),
                    edu.get("startDate"),
                    edu.get("endDate"),
                ),
            )

        # 6. Certifications
        for cert in certifications:
            cur.execute(
                """INSERT INTO candidate_certifications
                   (candidate_id, name, issuer, issued_date, expiry_date, credential_url)
                   VALUES (%s, %s, %s, %s, %s, %s)
                   ON CONFLICT DO NOTHING""",
                (
                    candidate_id,
                    cert.get("name"),
                    cert.get("issuer"),
                    cert.get("issuedDate"),
                    cert.get("expiryDate"),
                    None,  # credential_url — extractor returns an ID string, not a URL
                ),
            )

        # 7. Update candidate_profiles (extended profile)
        total_years = parsed.get("totalYearsExperience", 0)
        current_company = None
        current_role = None
        for exp in experience_entries:
            if exp.get("isCurrent"):
                current_company = exp.get("company")
                current_role = exp.get("title")
                break

        cur.execute(
            """INSERT INTO candidate_profiles
               (candidate_id, summary, years_experience, current_company, "current_role")
               VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (candidate_id) DO UPDATE SET
                 summary = COALESCE(EXCLUDED.summary, candidate_profiles.summary),
                 years_experience = EXCLUDED.years_experience,
                 current_company = COALESCE(EXCLUDED.current_company, candidate_profiles.current_company),
                 "current_role" = COALESCE(EXCLUDED."current_role", candidate_profiles."current_role"),
                 updated_at = NOW()""",
            (
                candidate_id,
                parsed.get("summary"),
                total_years if total_years > 0 else None,
                current_company,
                current_role,
            ),
        )

        # 8. Update candidate headline/summary/location
        headline = parsed.get("headline")
        summary = parsed.get("summary")
        location = contact.get("location")
        linkedin = contact.get("linkedin")

        set_parts = ["updated_at = NOW()"]
        params: list = []
        if headline:
            set_parts.append("headline = COALESCE(NULLIF(headline, ''), %s)")
            params.append(headline)
        if summary:
            set_parts.append("summary = COALESCE(NULLIF(summary, ''), %s)")
            params.append(summary)
        if location:
            set_parts.append("location = COALESCE(NULLIF(location, ''), %s)")
            params.append(location)
        if linkedin:
            set_parts.append("linkedin_url = COALESCE(NULLIF(linkedin_url, ''), %s)")
            params.append(linkedin)

        if len(params) > 0:
            params.append(candidate_id)
            cur.execute(
                f"UPDATE candidates SET {', '.join(set_parts)} WHERE id = %s",
                params,
            )

        conn.commit()
        cur.close()
        logger.info(
            f"Persisted parsed data for resume {resume_id}: "
            f"{len(skills)} skills, {len(experience_entries)} exp, "
            f"{len(education_entries)} edu, {len(certifications)} certs"
        )
    except Exception:
        if conn:
            conn.rollback()
        logger.exception(f"Failed to persist parsed data for resume {resume_id}")
    finally:
        if conn:
            conn.close()


def _parse_date(date_str: str | None) -> date | None:
    """Parse a date string like '2020-06-01' into a date object."""
    if not date_str:
        return None
    try:
        parts = date_str.split("-")
        return date(int(parts[0]), int(parts[1]), int(parts[2]))
    except (ValueError, IndexError):
        return None


# ──────────── Download & parse entry points ────────────


async def fetch_and_parse_resume(resume_id: str, candidate_id: str, file_url: str, job_id: str | None = None):
    """Download a resume file and run the full parsing pipeline."""
    # Try resume-service first, fallback to api-gateway
    urls_to_try = [
        f"{RESUME_SERVICE_URL}{file_url}",
        f"{API_GATEWAY_URL}{file_url}",
    ]

    content: bytes | None = None
    for download_url in urls_to_try:
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                resp = await client.get(download_url)
                if resp.status_code == 200:
                    content = resp.content
                    break
        except Exception:
            logger.warning(f"Failed to download from {download_url}")
            continue

    if content is None:
        logger.error(f"Could not download resume file: {file_url}")
        persist_parsed_data(resume_id, candidate_id, _empty_result())
        return _empty_result()

    # Determine filename from URL
    filename = file_url.split("/")[-1] if "/" in file_url else file_url

    # Run parsing pipeline
    parsed = parse_resume(content, filename)

    # Persist results
    persist_parsed_data(resume_id, candidate_id, parsed)

    # Step 10: Trigger AI Matching if jobId is provided
    if job_id:
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.post(
                    f"{AI_SERVICE_URL}/match/",
                    json={"candidateId": candidate_id, "jobId": job_id},
                )
                logger.info(f"Triggered AI matching for candidate {candidate_id} and job {job_id}")
        except Exception:
            logger.warning(f"Failed to trigger AI matching for job {job_id}", exc_info=True)

    logger.info(
        f"Resume {resume_id} parsed: {parsed['metadata'].get('skillsCount', 0)} skills, "
        f"{parsed['metadata'].get('experienceCount', 0)} experience entries"
    )

    return parsed


async def process_resume_event(data: dict):
    """Handle a resume.uploaded Redis event."""
    resume_id = data.get("resumeId")
    candidate_id = data.get("candidateId")
    file_url = data.get("fileUrl")
    job_id = data.get("jobId")
    if resume_id and candidate_id and file_url:
        await fetch_and_parse_resume(resume_id, candidate_id, file_url, job_id)
    else:
        logger.warning(f"Invalid resume event data: {data}")
