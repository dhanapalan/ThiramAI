"""
Phase 6 — AI Evaluation Engine

Endpoints:
  POST /eval/answer          — evaluate one Q&A: correctness, depth, clarity
  POST /eval/composite       — weighted composite: resume + interview → final_score
  POST /eval/recommend       — Claude Hire/Hold/Reject recommendation engine
  POST /eval/pipeline        — full pipeline: answer eval → composite → recommend → save
"""

import os
import json
import re
import logging
from typing import Optional
from datetime import datetime, timezone

import anthropic
import psycopg2
import psycopg2.extras
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()
logger = logging.getLogger("evaluation")


# ── Anthropic client ─────────────────────────────────────────────────────────

def get_claude():
    key = os.getenv("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(503, "ANTHROPIC_API_KEY not configured")
    return anthropic.Anthropic(api_key=key)


def get_db():
    return psycopg2.connect(
        os.getenv("DATABASE_URL", "postgresql://postgres:postgres@postgres:5432/hiring_platform")
    )


# ── Request / Response models ────────────────────────────────────────────────

class AnswerEvalRequest(BaseModel):
    question: str
    answer: str
    category: str = "general"               # technical | behavioral | situational | cultural
    role: str = "Professional"
    expected_competencies: Optional[str] = None  # What a strong answer should cover
    conversation_context: list[dict] = []        # Prior Q&A for context

class AnswerEvalResult(BaseModel):
    correctness: int   # 0-100: factual accuracy and technical correctness
    depth: int         # 0-100: thoroughness, specificity, use of examples
    clarity: int       # 0-100: structure, conciseness, communication quality
    overall: int       # weighted average: correctness*0.4 + depth*0.35 + clarity*0.25
    feedback: str      # 2-3 sentence constructive feedback
    red_flags: list[str] = []  # specific concerns (e.g. "Factual error about X")
    strengths_noted: list[str] = []  # specific positives

class CompositeScoreRequest(BaseModel):
    candidate_id: str
    job_id: str
    resume_score: float = Field(..., ge=0, le=100)
    interview_technical: float = Field(0, ge=0, le=100)
    interview_communication: float = Field(0, ge=0, le=100)
    interview_confidence: float = Field(0, ge=0, le=100)
    answer_correctness: float = Field(0, ge=0, le=100)
    answer_depth: float = Field(0, ge=0, le=100)
    answer_clarity: float = Field(0, ge=0, le=100)
    resume_weight: float = Field(0.40, ge=0, le=1)
    interview_weight: float = Field(0.60, ge=0, le=1)

class CompositeScoreResult(BaseModel):
    interview_score: float   # weighted average of interview dimensions
    final_score: float       # resume * weight + interview * weight
    score_breakdown: dict

class RecommendRequest(BaseModel):
    candidate_id: str
    job_id: str
    role: str
    final_score: float
    resume_score: float
    interview_score: float
    technical_score: float = 0
    communication_score: float = 0
    confidence_score: float = 0
    answer_correctness: float = 0
    answer_depth: float = 0
    answer_clarity: float = 0
    answer_highlights: list[dict] = []  # [{question, answer, overall, feedback, red_flags}]
    proctoring_flags: dict = {}
    experience_years: Optional[float] = None
    required_years: Optional[float] = None
    missing_required_skills: list[str] = []

class RecommendResult(BaseModel):
    recommendation: str       # "hire" | "hold" | "reject"
    recommendation_label: str # "Strong Hire" | "Hire" | "Hold" | "Reject" | "Strong Reject"
    final_score: float
    reasoning: str
    strengths: list[str]
    concerns: list[str]
    suggested_next_step: str
    confidence: str           # "high" | "medium" | "low" — how confident Claude is

class PipelineRequest(BaseModel):
    candidate_id: str
    job_id: str
    application_id: Optional[str] = None
    interview_id: Optional[str] = None
    ai_session_id: Optional[str] = None
    role: Optional[str] = None
    resume_weight: float = 0.40
    interview_weight: float = 0.60


# ── POST /eval/answer ─────────────────────────────────────────────────────────

@router.post("/answer", response_model=AnswerEvalResult)
async def evaluate_answer(req: AnswerEvalRequest):
    """
    Evaluate a single Q&A across three dimensions:
    - Correctness: factual accuracy and technical validity
    - Depth: thoroughness, examples, specificity
    - Clarity: structure, conciseness, communication quality
    """
    claude = get_claude()

    context_text = ""
    if req.conversation_context:
        context_text = "\n\nCONVERSATION CONTEXT (previous exchanges):\n" + "\n".join(
            f"Q: {c['question']}\nA: {c['answer']}"
            for c in req.conversation_context[-3:]
        )

    competency_text = f"\n\nEXPECTED COMPETENCIES: {req.expected_competencies}" if req.expected_competencies else ""

    prompt = f"""You are an expert technical interviewer evaluating a candidate's answer for a {req.role} role.
{competency_text}{context_text}

QUESTION [{req.category.upper()}]: {req.question}

CANDIDATE'S ANSWER: {req.answer[:3000]}

Evaluate this answer on THREE dimensions (score 0-100 each):

1. CORRECTNESS (0-100): Is the answer factually accurate? Are technical claims correct?
   - 90-100: Completely accurate, no errors
   - 70-89: Mostly correct, minor inaccuracies
   - 50-69: Partially correct, some significant errors or gaps
   - 30-49: Several factual errors or fundamental misunderstandings
   - 0-29: Incorrect or completely off-topic

2. DEPTH (0-100): How thorough, specific, and substantive is the answer?
   - 90-100: Exceptional detail, concrete examples, measurable outcomes, considers edge cases
   - 70-89: Good depth with relevant examples
   - 50-69: Adequate but somewhat surface-level
   - 30-49: Too vague or generic, lacks examples
   - 0-29: One-liner or completely superficial

3. CLARITY (0-100): How well-structured and clearly communicated is the answer?
   - 90-100: Perfectly structured, easy to follow, exactly right length
   - 70-89: Clear and well-organized
   - 50-69: Understandable but could be clearer
   - 30-49: Hard to follow or disorganized
   - 0-29: Unclear or incoherent

Then:
- Write 2-3 sentences of specific feedback referencing what the candidate actually said
- List any RED FLAGS (factual errors, concerning patterns, evasiveness, copied phrases)
- List 1-2 notable STRENGTHS if present

Return ONLY JSON:
{{
  "correctness": <int>,
  "depth": <int>,
  "clarity": <int>,
  "feedback": "<2-3 sentences>",
  "red_flags": ["<flag>", ...],
  "strengths_noted": ["<strength>", ...]
}}"""

    try:
        msg = claude.messages.create(
            model="claude-3-5-sonnet-20240620",
            max_tokens=600,
            messages=[{"role": "user", "content": prompt}]
        )
        text = msg.content[0].text.strip()
        m = re.search(r'\{[\s\S]*\}', text)
        if not m:
            raise ValueError("No JSON in response")
        data = json.loads(m.group())

        def clamp(v):
            return max(0, min(100, int(v or 0)))

        correctness = clamp(data.get("correctness", 50))
        depth = clamp(data.get("depth", 50))
        clarity = clamp(data.get("clarity", 50))
        overall = round(correctness * 0.4 + depth * 0.35 + clarity * 0.25)

        return AnswerEvalResult(
            correctness=correctness,
            depth=depth,
            clarity=clarity,
            overall=overall,
            feedback=data.get("feedback", "Evaluation complete."),
            red_flags=data.get("red_flags", []),
            strengths_noted=data.get("strengths_noted", []),
        )

    except Exception as e:
        logger.warning(f"Claude answer eval failed: {e}")
        # Heuristic fallback
        words = req.answer.strip().split()
        wc = len(words)
        has_example = bool(re.search(r'example|project|built|implemented|when i|specifically', req.answer, re.I))
        has_structure = bool(re.search(r'first|second|then|finally|because|therefore|however', req.answer, re.I))
        correctness = min(75, 40 + (15 if wc > 30 else 0) + (20 if has_example else 0))
        depth = min(80, 35 + (25 if has_example else 0) + (15 if wc > 50 else 0))
        clarity = min(75, 40 + (20 if has_structure else 0) + (15 if 20 <= wc <= 200 else 0))
        overall = round(correctness * 0.4 + depth * 0.35 + clarity * 0.25)
        return AnswerEvalResult(
            correctness=correctness, depth=depth, clarity=clarity, overall=overall,
            feedback="Consider providing more concrete examples with measurable outcomes.",
        )


# ── POST /eval/composite ──────────────────────────────────────────────────────

@router.post("/composite", response_model=CompositeScoreResult)
async def compute_composite(req: CompositeScoreRequest):
    """
    Combine resume match score and interview scores into a single final score.

    interview_score = technical*0.45 + communication*0.30 + confidence*0.15 + answer_quality*0.10
    final_score     = resume_score * resume_weight + interview_score * interview_weight
    """
    # Interview score: weighted average of all interview dimensions
    answer_quality = round(req.answer_correctness * 0.4 + req.answer_depth * 0.35 + req.answer_clarity * 0.25)

    interview_score = round(
        req.interview_technical   * 0.45 +
        req.interview_communication * 0.30 +
        req.interview_confidence  * 0.15 +
        answer_quality            * 0.10,
        2
    )

    # Validate weights sum to 1.0 (normalise if not)
    total_weight = req.resume_weight + req.interview_weight
    rw = req.resume_weight / total_weight
    iw = req.interview_weight / total_weight

    final_score = round(req.resume_score * rw + interview_score * iw, 2)
    final_score = max(0, min(100, final_score))

    return CompositeScoreResult(
        interview_score=interview_score,
        final_score=final_score,
        score_breakdown={
            "resume_score": req.resume_score,
            "resume_weight": round(rw, 2),
            "interview_score": interview_score,
            "interview_weight": round(iw, 2),
            "interview_breakdown": {
                "technical": req.interview_technical,
                "communication": req.interview_communication,
                "confidence": req.interview_confidence,
                "answer_quality": answer_quality,
                "answer_correctness": req.answer_correctness,
                "answer_depth": req.answer_depth,
                "answer_clarity": req.answer_clarity,
            }
        }
    )


# ── POST /eval/recommend ──────────────────────────────────────────────────────

@router.post("/recommend", response_model=RecommendResult)
async def generate_recommendation(req: RecommendRequest):
    """
    Claude holistically reviews ALL signals and outputs Hire / Hold / Reject
    with full reasoning, strengths, concerns, and a suggested next step.
    """
    claude = get_claude()

    # Build proctoring note
    proctoring_note = ""
    if req.proctoring_flags:
        tab_sw = req.proctoring_flags.get("tab_switch", 0)
        gaze = req.proctoring_flags.get("eye_off_screen", 0)
        secondary = req.proctoring_flags.get("secondary_speaker", 0)
        phone = req.proctoring_flags.get("phone_detected", 0)
        flags = []
        if tab_sw > 3: flags.append(f"tab switching ({tab_sw}x)")
        if gaze > 8: flags.append(f"extended gaze away ({gaze} events)")
        if secondary > 0: flags.append(f"secondary speaker detected ({secondary}x)")
        if phone > 0: flags.append(f"phone detected ({phone}x)")
        if flags:
            proctoring_note = f"\n\nINTEGRITY FLAGS: {', '.join(flags)}. Factor this seriously into the recommendation."

    # Build experience note
    exp_note = ""
    if req.experience_years is not None and req.required_years is not None:
        delta = req.experience_years - req.required_years
        if delta < -2:
            exp_note = f"\n\nEXPERIENCE GAP: Candidate has {req.experience_years}y vs {req.required_years}y required (shortfall of {abs(delta):.1f}y)."
        elif delta > 3:
            exp_note = f"\n\nOVER-QUALIFIED: {req.experience_years}y experience vs {req.required_years}y required."

    # Build missing skills note
    skills_note = ""
    if req.missing_required_skills:
        skills_note = f"\n\nMISSING REQUIRED SKILLS: {', '.join(req.missing_required_skills[:8])}"

    # Build answer highlights text (top 3 answers by overall score)
    highlights_text = ""
    if req.answer_highlights:
        sorted_answers = sorted(req.answer_highlights, key=lambda x: x.get("overall", 0), reverse=True)
        highlights_text = "\n\nNOTABLE ANSWERS:\n" + "\n\n".join(
            f"Q: {a['question'][:200]}\nA: {str(a['answer'])[:400]}\nScore: {a.get('overall', '?')}/100 | Feedback: {a.get('feedback', 'N/A')}"
            + (f"\nRed flags: {', '.join(a['red_flags'])}" if a.get('red_flags') else "")
            for a in sorted_answers[:3]
        )

    prompt = f"""You are a senior hiring committee member making a final Hire/Hold/Reject decision for a {req.role} candidate.

SCORING SUMMARY:
- Final Composite Score: {req.final_score:.1f}/100
- Resume Match Score:    {req.resume_score:.1f}/100
- Interview Score:       {req.interview_score:.1f}/100
  - Technical:           {req.technical_score:.1f}/100
  - Communication:       {req.communication_score:.1f}/100
  - Confidence:          {req.confidence_score:.1f}/100
- Answer Quality:
  - Correctness:         {req.answer_correctness:.1f}/100
  - Depth:               {req.answer_depth:.1f}/100
  - Clarity:             {req.answer_clarity:.1f}/100
{exp_note}{skills_note}{proctoring_note}{highlights_text}

DECISION FRAMEWORK:
- HIRE if: final_score >= 70 AND no serious integrity flags AND no critical skill gaps
  (Strong Hire if >= 85)
- HOLD if: final_score 55-69 OR mixed signals (strong technical but weak communication, etc.)
  needs another interview, panel review, or specific assessment
- REJECT if: final_score < 55 OR serious integrity violations OR multiple missing required skills

Be decisive. "Hold" is for genuine borderline cases - not a hedge.

Return ONLY JSON:
{{
  "recommendation": "hire|hold|reject",
  "recommendation_label": "Strong Hire|Hire|Hold|Reject|Strong Reject",
  "reasoning": "<2-3 paragraph cohesive rationale a recruiter would present to the hiring committee>",
  "strengths": ["<strength 1>", "<strength 2>", "<strength 3>"],
  "concerns": ["<concern 1>", "<concern 2>"],
  "suggested_next_step": "<one specific action: e.g. 'Schedule technical panel interview focusing on system design', 'Send offer letter', 'Send polite rejection'>",
  "confidence": "high|medium|low"
}}"""

    try:
        msg = claude.messages.create(
            model="claude-3-opus-20240229",
            max_tokens=1000,
            messages=[{"role": "user", "content": prompt}]
        )
        text = msg.content[0].text.strip()
        m = re.search(r'\{[\s\S]*\}', text)
        if not m:
            raise ValueError("No JSON")
        data = json.loads(m.group())

        # Validate recommendation value
        rec = data.get("recommendation", "hold").lower()
        if rec not in ("hire", "hold", "reject"):
            rec = "hold"

        # Validate label
        label = data.get("recommendation_label", "Hold")
        valid_labels = {"Strong Hire", "Hire", "Hold", "Reject", "Strong Reject"}
        if label not in valid_labels:
            label_map = {"hire": "Hire", "hold": "Hold", "reject": "Reject"}
            label = label_map.get(rec, "Hold")

        return RecommendResult(
            recommendation=rec,
            recommendation_label=label,
            final_score=req.final_score,
            reasoning=data.get("reasoning", ""),
            strengths=data.get("strengths", []),
            concerns=data.get("concerns", []),
            suggested_next_step=data.get("suggested_next_step", ""),
            confidence=data.get("confidence", "medium"),
        )

    except Exception as e:
        logger.warning(f"Claude recommend failed: {e}")
        # Deterministic fallback
        if req.final_score >= 80:
            rec, label, step = "hire", "Strong Hire", "Proceed to offer stage"
        elif req.final_score >= 68:
            rec, label, step = "hire", "Hire", "Move to offer approval"
        elif req.final_score >= 55:
            rec, label, step = "hold", "Hold", "Schedule a second-round technical interview"
        else:
            rec, label, step = "reject", "Reject", "Send a respectful rejection"

        return RecommendResult(
            recommendation=rec,
            recommendation_label=label,
            final_score=req.final_score,
            reasoning=f"Based on a final composite score of {req.final_score:.1f}/100, the candidate {rec}s the threshold for this role.",
            strengths=[f"Interview score: {req.interview_score:.0f}/100", f"Resume match: {req.resume_score:.0f}/100"],
            concerns=[] if rec == "hire" else ["Score below target threshold"],
            suggested_next_step=step,
            confidence="high" if abs(req.final_score - 65) > 15 else "low",
        )


# ── POST /eval/pipeline ───────────────────────────────────────────────────────

@router.post("/pipeline")
async def run_full_pipeline(req: PipelineRequest):
    """
    End-to-end evaluation pipeline:
    1. Load resume score from candidate_job_scores
    2. Load interview scores from ai_voice_sessions (Phase 5) or ai_interview_scores
    3. Evaluate each answer (correctness/depth/clarity)
    4. Compute composite score
    5. Run Claude recommendation engine
    6. Save to candidate_final_evaluations + answer_evaluations
    Returns the full evaluation result.
    """
    db = get_db()
    try:
        with db.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:

            # ── 1. Load resume score ──────────────────────────────────────────
            cur.execute("""
                SELECT overall_score, skill_score, experience_score, education_score
                FROM candidate_job_scores
                WHERE candidate_id = %s AND job_id = %s
            """, (req.candidate_id, req.job_id))
            resume_row = cur.fetchone()
            resume_score = float(resume_row["overall_score"]) if resume_row else 0.0

            # ── 2. Load job info ──────────────────────────────────────────────
            cur.execute("SELECT title, description, requirements FROM jobs WHERE id = %s", (req.job_id,))
            job = cur.fetchone()
            role = req.role or (job["title"] if job else "Professional")

            # ── 3. Load interview scores ──────────────────────────────────────
            answers = []
            avg_technical = 0.0
            avg_communication = 0.0
            avg_confidence = 0.0
            proctoring_flags = {}
            session_id = req.ai_session_id

            if session_id:
                cur.execute("""
                    SELECT answers, avg_technical, avg_communication, avg_confidence, proctoring_flags
                    FROM ai_voice_sessions WHERE id = %s
                """, (session_id,))
                sess = cur.fetchone()
                if sess:
                    answers = sess["answers"] or []
                    avg_technical = float(sess["avg_technical"] or 0)
                    avg_communication = float(sess["avg_communication"] or 0)
                    avg_confidence = float(sess["avg_confidence"] or 0)
                    proctoring_flags = sess["proctoring_flags"] or {}
            elif req.interview_id:
                # Fallback to ai_interview_scores
                cur.execute("""
                    SELECT technical_score, communication_score, confidence_score, overall_score
                    FROM ai_interview_scores WHERE interview_id = %s
                """, (req.interview_id,))
                sc = cur.fetchone()
                if sc:
                    avg_technical = float(sc.get("technical_score") or 0)
                    avg_communication = float(sc.get("communication_score") or 0)
                    avg_confidence = float(sc.get("confidence_score") or 0)

            # ── 4. Per-answer evaluation ──────────────────────────────────────
            answer_eval_records = []
            total_correctness = total_depth = total_clarity = 0.0
            all_red_flags = []

            for idx, ans in enumerate(answers[:10]):  # cap at 10
                q_text = ans.get("question", "")
                a_text = ans.get("answer", "")
                category = ans.get("category", "general")

                if not q_text or not a_text:
                    continue

                # Call Claude evaluator
                try:
                    eval_req = AnswerEvalRequest(
                        question=q_text, answer=a_text, category=category, role=role
                    )
                    eval_result = await evaluate_answer(eval_req)
                except Exception:
                    eval_result = AnswerEvalResult(
                        correctness=50, depth=50, clarity=50, overall=50,
                        feedback="Auto-evaluated."
                    )

                total_correctness += eval_result.correctness
                total_depth += eval_result.depth
                total_clarity += eval_result.clarity
                all_red_flags.extend(eval_result.red_flags)

                answer_eval_records.append({
                    "index": idx,
                    "question": q_text,
                    "answer": a_text,
                    "category": category,
                    "correctness": eval_result.correctness,
                    "depth": eval_result.depth,
                    "clarity": eval_result.clarity,
                    "overall": eval_result.overall,
                    "feedback": eval_result.feedback,
                    "red_flags": eval_result.red_flags,
                    "strengths_noted": eval_result.strengths_noted,
                })

            n_answers = len(answer_eval_records)
            avg_correctness = round(total_correctness / n_answers, 2) if n_answers else 0
            avg_depth = round(total_depth / n_answers, 2) if n_answers else 0
            avg_clarity = round(total_clarity / n_answers, 2) if n_answers else 0

            # ── 5. Composite score ────────────────────────────────────────────
            composite_req = CompositeScoreRequest(
                candidate_id=req.candidate_id,
                job_id=req.job_id,
                resume_score=resume_score,
                interview_technical=avg_technical,
                interview_communication=avg_communication,
                interview_confidence=avg_confidence,
                answer_correctness=avg_correctness,
                answer_depth=avg_depth,
                answer_clarity=avg_clarity,
                resume_weight=req.resume_weight,
                interview_weight=req.interview_weight,
            )
            composite = await compute_composite(composite_req)

            # ── 6. Recommendation ─────────────────────────────────────────────
            # Top 3 answer highlights for Claude context
            sorted_answers = sorted(answer_eval_records, key=lambda x: x["overall"], reverse=True)
            highlights = [
                {
                    "question": a["question"],
                    "answer": a["answer"][:500],
                    "overall": a["overall"],
                    "feedback": a["feedback"],
                    "red_flags": a["red_flags"],
                }
                for a in sorted_answers[:3]
            ]

            rec_req = RecommendRequest(
                candidate_id=req.candidate_id,
                job_id=req.job_id,
                role=role,
                final_score=composite.final_score,
                resume_score=resume_score,
                interview_score=composite.interview_score,
                technical_score=avg_technical,
                communication_score=avg_communication,
                confidence_score=avg_confidence,
                answer_correctness=avg_correctness,
                answer_depth=avg_depth,
                answer_clarity=avg_clarity,
                answer_highlights=highlights,
                proctoring_flags=proctoring_flags,
            )
            rec = await generate_recommendation(rec_req)

            # ── 7. Persist to DB ──────────────────────────────────────────────
            answer_eval_summary = {
                "correctness": avg_correctness,
                "depth": avg_depth,
                "clarity": avg_clarity,
                "overall": round(avg_correctness * 0.4 + avg_depth * 0.35 + avg_clarity * 0.25, 2),
                "red_flags_count": len(all_red_flags),
                "answers_evaluated": n_answers,
            }

            cur.execute("""
                INSERT INTO candidate_final_evaluations
                    (candidate_id, job_id, application_id, interview_id, ai_session_id,
                     resume_score, interview_score, technical_score, communication_score,
                     confidence_score, answer_evaluation, resume_weight, interview_weight,
                     final_score, recommendation, recommendation_label, reasoning,
                     strengths, concerns, suggested_next_step, proctoring_flags)
                VALUES
                    (%s, %s, %s, %s, %s,
                     %s, %s, %s, %s,
                     %s, %s, %s, %s,
                     %s, %s, %s, %s,
                     %s, %s, %s, %s)
                ON CONFLICT (candidate_id, job_id) DO UPDATE SET
                    application_id = EXCLUDED.application_id,
                    interview_id = EXCLUDED.interview_id,
                    ai_session_id = EXCLUDED.ai_session_id,
                    resume_score = EXCLUDED.resume_score,
                    interview_score = EXCLUDED.interview_score,
                    technical_score = EXCLUDED.technical_score,
                    communication_score = EXCLUDED.communication_score,
                    confidence_score = EXCLUDED.confidence_score,
                    answer_evaluation = EXCLUDED.answer_evaluation,
                    resume_weight = EXCLUDED.resume_weight,
                    interview_weight = EXCLUDED.interview_weight,
                    final_score = EXCLUDED.final_score,
                    recommendation = EXCLUDED.recommendation,
                    recommendation_label = EXCLUDED.recommendation_label,
                    reasoning = EXCLUDED.reasoning,
                    strengths = EXCLUDED.strengths,
                    concerns = EXCLUDED.concerns,
                    suggested_next_step = EXCLUDED.suggested_next_step,
                    proctoring_flags = EXCLUDED.proctoring_flags,
                    evaluated_at = NOW(),
                    updated_at = NOW()
                RETURNING id
            """, (
                req.candidate_id, req.job_id, req.application_id, req.interview_id, req.ai_session_id,
                resume_score, composite.interview_score, avg_technical, avg_communication,
                avg_confidence, json.dumps(answer_eval_summary), req.resume_weight, req.interview_weight,
                composite.final_score, rec.recommendation, rec.recommendation_label, rec.reasoning,
                json.dumps(rec.strengths), json.dumps(rec.concerns), rec.suggested_next_step,
                json.dumps(proctoring_flags),
            ))
            final_eval_id = cur.fetchone()["id"]

            # Save per-answer breakdown
            for ae in answer_eval_records:
                cur.execute("""
                    INSERT INTO answer_evaluations
                        (final_eval_id, ai_session_id, question_index, question_text,
                         answer_text, category, correctness, depth, clarity, overall,
                         feedback, red_flags)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """, (
                    final_eval_id, req.ai_session_id, ae["index"], ae["question"],
                    ae["answer"], ae["category"],
                    ae["correctness"], ae["depth"], ae["clarity"], ae["overall"],
                    ae["feedback"], json.dumps(ae["red_flags"]),
                ))

            db.commit()

            # ── 8. Update application status ──────────────────────────────────
            if req.application_id:
                status_map = {"hire": "offer", "hold": "review", "reject": "rejected"}
                new_status = status_map.get(rec.recommendation, "review")
                cur.execute("""
                    UPDATE applications SET status = %s, updated_at = NOW()
                    WHERE id = %s AND status NOT IN ('withdrawn','offer','hired')
                """, (new_status, req.application_id))
                db.commit()

            return {
                "final_eval_id": str(final_eval_id),
                "candidate_id": req.candidate_id,
                "job_id": req.job_id,
                "scores": {
                    "resume_score": resume_score,
                    "interview_score": composite.interview_score,
                    "final_score": composite.final_score,
                    "technical": avg_technical,
                    "communication": avg_communication,
                    "confidence": avg_confidence,
                    "answer_correctness": avg_correctness,
                    "answer_depth": avg_depth,
                    "answer_clarity": avg_clarity,
                },
                "recommendation": rec.recommendation,
                "recommendation_label": rec.recommendation_label,
                "reasoning": rec.reasoning,
                "strengths": rec.strengths,
                "concerns": rec.concerns,
                "suggested_next_step": rec.suggested_next_step,
                "confidence": rec.confidence,
                "answer_evaluations": answer_eval_records,
                "score_breakdown": composite.score_breakdown,
            }

    except Exception as e:
        db.rollback()
        logger.error(f"Pipeline failed: {e}", exc_info=True)
        raise HTTPException(500, f"Evaluation pipeline failed: {str(e)}")
    finally:
        db.close()
