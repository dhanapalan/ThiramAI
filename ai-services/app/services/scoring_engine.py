"""Candidate Scoring Engine — deterministic + semantic scoring pipeline.

Scoring dimensions
──────────────────
  skill_score      (default 50 %) — weighted semantic skill match vs job_skills
  experience_score (default 30 %) — candidate years vs required years
  education_score  (default 20 %) — highest degree level vs industry baseline

Final score = skill_weight * skill_score
            + experience_weight * experience_score
            + education_weight * education_score

Shortlisting
────────────
  final_score >= shortlist_threshold  →  shortlisted = True
  final_score <= reject_threshold     →  status hint = 'auto_reject'
  otherwise                           →  status hint = 'review'
"""

import re
import logging
from dataclasses import dataclass, field

import psycopg2

from app.services.semantic_matcher import best_match_score

logger = logging.getLogger("scoring-engine")

# ─────────────────────────────────────────────────────────────────────────────
# Configuration defaults (overridden by job_scoring_config rows)
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class ScoringConfig:
    skill_weight:        float = 0.50
    experience_weight:   float = 0.30
    education_weight:    float = 0.20
    shortlist_threshold: float = 70.0
    reject_threshold:    float = 40.0
    required_years:      float | None = None
    auto_shortlist:      bool = False
    auto_reject:         bool = False


# ─────────────────────────────────────────────────────────────────────────────
# Education level scoring (0–100)
# ─────────────────────────────────────────────────────────────────────────────

DEGREE_SCORE: dict[str, float] = {
    "phd":                    100.0,
    "doctorate":              100.0,
    "mba":                     90.0,
    "master's":                85.0,
    "master of science":       85.0,
    "master of arts":          85.0,
    "master of technology":    85.0,
    "master of engineering":   85.0,
    "postgraduate":            80.0,
    "bachelor's":              70.0,
    "bachelor of science":     70.0,
    "bachelor of arts":        70.0,
    "bachelor of technology":  70.0,
    "bachelor of engineering": 70.0,
    "bachelor of commerce":    70.0,
    "undergraduate":           65.0,
    "graduate":                65.0,
    "associate's":             55.0,
    "diploma":                 50.0,
    "certificate":             45.0,
    "high school":             35.0,
}

# ─────────────────────────────────────────────────────────────────────────────
# Experience scoring
# ─────────────────────────────────────────────────────────────────────────────

# Common patterns used to extract required years from a job description
_EXP_PATTERNS = [
    re.compile(r"(\d+)\+?\s*(?:to|-)\s*(\d+)\s*years?", re.IGNORECASE),
    re.compile(r"(\d+)\+\s*years?", re.IGNORECASE),
    re.compile(r"(\d+)\s*years?\s*(?:of\s+)?(?:experience|exp)", re.IGNORECASE),
    re.compile(r"minimum\s+(\d+)\s*years?", re.IGNORECASE),
    re.compile(r"at\s+least\s+(\d+)\s*years?", re.IGNORECASE),
]


def _extract_required_years(job_description: str) -> float | None:
    """Extract minimum required years of experience from a job description."""
    if not job_description:
        return None
    for pattern in _EXP_PATTERNS:
        m = pattern.search(job_description)
        if m:
            groups = [g for g in m.groups() if g is not None]
            # For ranges, use the lower bound
            return float(groups[0])
    return None


def _experience_score(candidate_years: float, required_years: float | None) -> float:
    """Score 0–100 based on how well candidate years meet the requirement."""
    if required_years is None or required_years <= 0:
        # No explicit requirement — a candidate with any experience scores well
        if candidate_years >= 2:
            return 90.0
        elif candidate_years >= 1:
            return 75.0
        return 60.0

    ratio = candidate_years / required_years
    if ratio >= 2.0:
        return 100.0
    elif ratio >= 1.0:
        # 100 % to 125 % — linear boost for excess experience (capped)
        return min(100.0, 75.0 + (ratio - 1.0) * 25.0)
    elif ratio >= 0.75:
        # Close to requirement
        return 60.0 + (ratio - 0.75) * 60.0
    elif ratio >= 0.5:
        return 40.0 + (ratio - 0.5) * 80.0
    else:
        return ratio * 80.0


# ─────────────────────────────────────────────────────────────────────────────
# Education scoring
# ─────────────────────────────────────────────────────────────────────────────

def _education_score(education_entries: list[dict]) -> float:
    """Return score 0–100 for the highest education level in the candidate's history."""
    if not education_entries:
        return 50.0  # neutral — no info available

    best = 0.0
    for edu in education_entries:
        degree = (edu.get("degree") or "").lower().strip()
        score = DEGREE_SCORE.get(degree, 50.0)
        if score > best:
            best = score
    return best


# ─────────────────────────────────────────────────────────────────────────────
# DB helpers
# ─────────────────────────────────────────────────────────────────────────────

def _load_config(cur, job_id: str) -> ScoringConfig:
    """Load per-job scoring config, falling back to defaults."""
    cur.execute(
        """SELECT skill_weight, experience_weight, education_weight,
                  shortlist_threshold, reject_threshold, required_years,
                  auto_shortlist, auto_reject
           FROM job_scoring_config
           WHERE job_id = %s""",
        (job_id,),
    )
    row = cur.fetchone()
    if not row:
        return ScoringConfig()
    return ScoringConfig(
        skill_weight=float(row[0]),
        experience_weight=float(row[1]),
        education_weight=float(row[2]),
        shortlist_threshold=float(row[3]),
        reject_threshold=float(row[4]),
        required_years=float(row[5]) if row[5] is not None else None,
        auto_shortlist=bool(row[6]),
        auto_reject=bool(row[7]),
    )


def _load_job_skills(cur, job_id: str) -> list[dict]:
    """Load job required skills with weights and required flag."""
    cur.execute(
        """SELECT s.name, js.required, js.weight, js.level
           FROM job_skills js
           JOIN skills s ON s.id = js.skill_id
           WHERE js.job_id = %s""",
        (job_id,),
    )
    rows = cur.fetchall()
    return [
        {"name": row[0], "required": row[1], "weight": float(row[2]), "level": row[3]}
        for row in rows
    ]


def _load_candidate_skills(cur, candidate_id: str) -> list[dict]:
    """Load candidate skills from candidate_skills table."""
    cur.execute(
        """SELECT s.name, cs.years
           FROM candidate_skills cs
           JOIN skills s ON s.id = cs.skill_id
           WHERE cs.candidate_id = %s""",
        (candidate_id,),
    )
    rows = cur.fetchall()
    return [{"name": row[0], "years": row[1]} for row in rows]


def _load_candidate_profile(cur, candidate_id: str) -> dict:
    """Load candidate profile and education."""
    # Profile
    cur.execute(
        """SELECT cp.years_experience, cp."current_role",
                  cr.parsed_data
           FROM candidate_profiles cp
           LEFT JOIN candidate_resumes cr
             ON cr.candidate_id = cp.candidate_id AND cr.is_primary = true
           WHERE cp.candidate_id = %s
           LIMIT 1""",
        (candidate_id,),
    )
    row = cur.fetchone()
    years_exp = 0.0
    parsed_data = {}
    if row:
        years_exp = float(row[0]) if row[0] else 0.0
        parsed_data = row[2] or {}

    # Education from parsed resume data
    education = parsed_data.get("education", [])
    if not education:
        # Fallback: candidate_education table
        cur.execute(
            "SELECT degree FROM candidate_education WHERE candidate_id = %s",
            (candidate_id,),
        )
        education = [{"degree": r[0]} for r in cur.fetchall()]

    return {"years_experience": years_exp, "education": education}


# ─────────────────────────────────────────────────────────────────────────────
# Core scoring function
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class ScoreResult:
    skill_score:       float
    experience_score:  float
    education_score:   float
    semantic_score:    float          # skill_score computed with semantic matching
    overall_score:     float
    shortlisted:       bool
    shortlist_reason:  str
    breakdown:         dict = field(default_factory=dict)


async def score_candidate_for_job(
    candidate_id: str,
    job_id: str,
    job_description: str,
    database_url: str,
) -> ScoreResult:
    """Full scoring pipeline for one candidate–job pair.

    Returns a ScoreResult with all dimension scores and shortlist decision.
    """
    conn = psycopg2.connect(database_url)
    cur = conn.cursor()

    try:
        cfg = _load_config(cur, job_id)
        job_skills = _load_job_skills(cur, job_id)
        candidate_skills = _load_candidate_skills(cur, candidate_id)
        profile = _load_candidate_profile(cur, candidate_id)
    finally:
        cur.close()
        conn.close()

    candidate_skill_names = [s["name"] for s in candidate_skills]

    # ── Skill scoring ────────────────────────────────────────────────────────
    matched_skills: list[dict] = []
    missing_required: list[str] = []
    total_weight = sum(s["weight"] for s in job_skills) or 1.0

    exact_weighted_sum = 0.0
    semantic_weighted_sum = 0.0

    for js in job_skills:
        # Exact / synonym match (Tier 1+2+3)
        from app.services.semantic_matcher import _canonical, _same_group

        jc = _canonical(js["name"])
        candidate_canonicals = [_canonical(n) for n in candidate_skill_names]

        exact_match = jc in candidate_canonicals
        exact_score = 1.0 if exact_match else 0.0

        # Semantic match (all tiers including Claude)
        semantic_score = await best_match_score(js["name"], candidate_skill_names)

        exact_weighted_sum += exact_score * js["weight"]
        semantic_weighted_sum += semantic_score * js["weight"]

        status = (
            "exact"    if exact_match else
            "semantic" if semantic_score >= 0.5 else
            "missing"
        )
        matched_skills.append({
            "skill":          js["name"],
            "required":       js["required"],
            "weight":         js["weight"],
            "exact_match":    exact_match,
            "semantic_score": round(semantic_score, 3),
            "status":         status,
        })

        if js["required"] and semantic_score < 0.5:
            missing_required.append(js["name"])

    # Raw scores (0–100)
    exact_skill_score    = (exact_weighted_sum    / total_weight) * 100
    semantic_skill_score = (semantic_weighted_sum / total_weight) * 100

    # Apply required-skill cap: missing required skills cap the skill score
    if missing_required:
        required_skills  = [s for s in job_skills if s["required"]]
        required_matched = len(required_skills) - len(missing_required)
        hit_rate         = required_matched / len(required_skills) if required_skills else 1.0
        # Cap: 0 % required hit → max 40; 100 % → no cap
        cap = 40.0 + hit_rate * 60.0
        semantic_skill_score = min(semantic_skill_score, cap)
        exact_skill_score    = min(exact_skill_score,    cap)

    # ── Experience scoring ───────────────────────────────────────────────────
    required_years = cfg.required_years or _extract_required_years(job_description)
    exp_score = _experience_score(profile["years_experience"], required_years)

    # ── Education scoring ────────────────────────────────────────────────────
    edu_score = _education_score(profile["education"])

    # ── Final weighted score ─────────────────────────────────────────────────
    overall = (
        cfg.skill_weight       * semantic_skill_score
        + cfg.experience_weight * exp_score
        + cfg.education_weight  * edu_score
    )
    overall = round(min(100.0, max(0.0, overall)), 2)

    # ── Shortlist decision ───────────────────────────────────────────────────
    if overall >= cfg.shortlist_threshold:
        shortlisted = True
        reason = f"Score {overall:.1f} ≥ shortlist threshold {cfg.shortlist_threshold}"
    elif overall <= cfg.reject_threshold:
        shortlisted = False
        reason = f"Score {overall:.1f} ≤ reject threshold {cfg.reject_threshold}"
    else:
        shortlisted = False
        reason = f"Score {overall:.1f} in review band ({cfg.reject_threshold}–{cfg.shortlist_threshold})"

    breakdown = {
        "skill_score_exact":    round(exact_skill_score,    2),
        "skill_score_semantic": round(semantic_skill_score, 2),
        "experience_score":     round(exp_score,            2),
        "education_score":      round(edu_score,            2),
        "required_years_needed":required_years,
        "candidate_years":      profile["years_experience"],
        "missing_required":     missing_required,
        "matched_skills":       matched_skills,
        "weights": {
            "skill":      cfg.skill_weight,
            "experience": cfg.experience_weight,
            "education":  cfg.education_weight,
        },
        "thresholds": {
            "shortlist": cfg.shortlist_threshold,
            "reject":    cfg.reject_threshold,
        },
    }

    return ScoreResult(
        skill_score=round(exact_skill_score,    2),
        experience_score=round(exp_score,       2),
        education_score=round(edu_score,        2),
        semantic_score=round(semantic_skill_score, 2),
        overall_score=overall,
        shortlisted=shortlisted,
        shortlist_reason=reason,
        breakdown=breakdown,
    )
