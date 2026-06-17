import os, json, re
from typing import Optional
import anthropic
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

router = APIRouter()

def get_claude():
    key = os.getenv("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(503, "ANTHROPIC_API_KEY not configured")
    return anthropic.Anthropic(api_key=key)

# ── Request / Response models ──────────────────────────────────────────────────

class QuestionRequest(BaseModel):
    role: str
    job_description: Optional[str] = None
    resume_text: Optional[str] = None
    skills: Optional[str] = None
    experience: Optional[str] = None
    candidate_name: Optional[str] = None # Added for personalization
    num_questions: int = 7

class Question(BaseModel):
    id: str
    text: str
    category: str          # technical | behavioral | situational | cultural
    difficulty: str        # easy | medium | hard
    intent: str
    evaluation_rubric: str
    follow_up_weak: Optional[str] = None   # follow-up if answer is shallow
    follow_up_strong: Optional[str] = None # follow-up if answer is excellent

class QuestionBank(BaseModel):
    questions: list[Question]
    opening: str    # A warm, personalized greeting using the CANDIDATE NAME if provided.
    closing: str    # A professional closing statement thanking them for their time.

class EvalRequest(BaseModel):
    question: str
    answer: str
    category: str
    evaluation_rubric: str
    role: str
    conversation_history: list[dict] = []  # [{question, answer, technical, communication, confidence}]

class EvalResult(BaseModel):
    technical: int        # 0-100
    communication: int    # 0-100
    confidence: int       # 0-100
    depth: int            # 0-100 — how deep/detailed the answer was
    feedback: str         # 1-2 sentence constructive feedback
    follow_up_question: Optional[str] = None  # adaptive follow-up
    answer_quality: str   # "strong" | "adequate" | "shallow" | "off-topic"

class TranscriptAnalysisRequest(BaseModel):
    role: str
    questions: list[dict] = []  # [{id, text, category, evaluation_rubric}]
    transcript: str

class TranscriptAnswer(BaseModel):
    question: str
    answer: str
    technical: int
    communication: int
    confidence: int
    feedback: str

class TranscriptAnalysisResult(BaseModel):
    answers: list[TranscriptAnswer]

class ReportRequest(BaseModel):
    role: str
    experience: Optional[str] = None
    skills: Optional[str] = None
    answers: list[dict] = []  # list of {question, answer, technical, communication, confidence, feedback}
    transcript: Optional[str] = None # Full transcript from Vapi or similar
    resume_score: Optional[int] = None
    proctoring_flags: Optional[dict] = None

class ReportResult(BaseModel):
    technical: int
    communication: int
    confidence: int
    resume_score: int
    overall_score: int
    strengths: str
    weaknesses: str
    areas_for_improvement: list[str]
    recommendation: str   # "Strong Hire" | "Hire" | "Lean Hire" | "Further Review" | "No Hire"
    hiring_rationale: str # 2-3 sentence rationale

# ── POST /voice/questions ──────────────────────────────────────────────────────

@router.post("/questions", response_model=QuestionBank)
async def generate_questions(req: QuestionRequest):
    """
    Claude generates a structured, adaptive question bank based on the candidate's
    resume and the job description. Returns rich question objects with evaluation
    rubrics and adaptive follow-up triggers.
    """
    claude = get_claude()

    # Build context sections
    resume_section = f"\n\nCANDIDATE RESUME:\n{req.resume_text[:4000]}" if req.resume_text else ""
    jd_section = f"\n\nJOB DESCRIPTION:\n{req.job_description[:3000]}" if req.job_description else ""
    skills_section = f"\n\nKEY SKILLS: {req.skills}" if req.skills else ""
    exp_section = f"\nEXPERIENCE LEVEL: {req.experience}" if req.experience else ""
    name_section = f"\nCANDIDATE NAME: {req.candidate_name}" if req.candidate_name else ""

    prompt = f"""You are an expert technical interviewer preparing for a {req.role} interview.{exp_section}{skills_section}{name_section}{resume_section}{jd_section}

Generate exactly {req.num_questions} interview questions. Mix categories:
- 40% technical (test actual skills depth from the resume and JD)
- 30% behavioral (STAR-format past experiences)
- 20% situational (hypothetical problem-solving)
- 10% cultural (values, motivation, growth mindset)

IMPORTANT: Make questions specific to THIS candidate's resume and THIS job — not generic. Reference actual technologies, projects, or experiences visible in the resume.

Return a JSON object with exactly this structure:
{{
  "opening": "...",
  "closing": "...",
  "questions": [
    {{ "id": "q1", "text": "...", "category": "...", "difficulty": "...", "intent": "...", "evaluation_rubric": "...", "follow_up_weak": "...", "follow_up_strong": "..." }},
    {{ "id": "q2", "text": "...", "category": "...", "difficulty": "...", "intent": "...", "evaluation_rubric": "...", "follow_up_weak": "...", "follow_up_strong": "..." }},
    "... and so on for all {req.num_questions} questions"
  ]
}}

Do not use placeholder text. All questions must be specific and ready to ask."""

    try:
        msg = claude.messages.create(
            model="claude-3-opus-20240229",
            max_tokens=6000,
            messages=[{"role": "user", "content": prompt}]
        )
        text = msg.content[0].text.strip()

        # Extract JSON — find the outermost {...} block
        json_match = re.search(r'(?s)\{.*\}', text)
        if not json_match:
            raise ValueError("No JSON found in response")
        data = json.loads(json_match.group())

        # Validate and normalise questions
        questions = []
        for i, q in enumerate(data.get("questions", [])[:req.num_questions]):
            text_val = q.get("text") or q.get("question") or q.get("question_text")
            if not text_val:
                continue
            questions.append(Question(
                id=q.get("id", f"q{i+1}"),
                text=text_val,
                category=q.get("category", "technical"),
                difficulty=q.get("difficulty", "medium"),
                intent=q.get("intent", ""),
                evaluation_rubric=q.get("evaluation_rubric", ""),
                follow_up_weak=q.get("follow_up_weak"),
                follow_up_strong=q.get("follow_up_strong"),
            ))

        # If Claude returned fewer usable questions than requested (e.g. the
        # response was truncated or some entries were malformed), fall back
        # to the built-in question bank entirely. A short question bank here
        # would otherwise cause the interview to end after just 1-2 questions
        # even though max_questions is higher.
        if len(questions) < req.num_questions:
            print(f"Claude returned {len(questions)}/{req.num_questions} usable questions, using fallback")
            return _fallback_questions(req.role, req.num_questions)

        return QuestionBank(
            questions=questions,
            opening=data.get("opening", f"Welcome! Let's begin your {req.role} interview."),
            closing=data.get("closing", "Thank you for your time today."),
        )

    except Exception as e:
        # Fallback: return generic questions so the interview can still proceed
        print(f"Error in generate_questions: {e}")
        fallback = _fallback_questions(req.role, req.num_questions)
        return fallback


@router.post("/evaluate", response_model=EvalResult)
async def evaluate_answer(req: EvalRequest):
    """
    Claude evaluates a single answer across 4 dimensions, provides constructive
    feedback, and generates an adaptive follow-up question.
    """
    claude = get_claude()

    history_text = ""
    if req.conversation_history:
        recent = req.conversation_history[-3:]
        history_text = "\n\nPREVIOUS CONVERSATION:\n" + "\n".join(
            f"Q: {h['question']}\nA: {h['answer']}\nScores: Technical={h.get('technical', '?')}, Communication={h.get('communication', '?')}"
            for h in recent
        )

    prompt = f"""You are evaluating an interview answer for a {req.role} position.

QUESTION: {req.question}
CATEGORY: {req.category}
WHAT TO EVALUATE: {req.evaluation_rubric}
{history_text}

CANDIDATE'S ANSWER: {req.answer[:2500]}

Score the answer on 4 dimensions (0–100 each):
- technical: Correctness, depth, and relevance of technical content
- communication: Clarity, structure, and conciseness of explanation
- confidence: Conviction, directness, and professionalism of delivery
- depth: How specific and detailed vs vague and generic the answer is

Then:
1. Write 1–2 sentences of specific, constructive feedback referencing what they said
2. Determine answer_quality: "strong" (>75 avg), "adequate" (50-75), "shallow" (<50 or vague), "off-topic"
3. Generate a follow_up_question:
   - If "strong": Go deeper ("Great. Now how would you handle X at scale / in a different scenario?")
   - If "adequate": Probe a specific part ("Can you elaborate on the X you mentioned?")
   - If "shallow": Clarify ("That's a good start. Can you walk me through a specific example?")
   - If "off-topic": Redirect ("Let me ask that in a different way...")

Return ONLY JSON: {{"technical": int, "communication": int, "confidence": int, "depth": int, "feedback": "str", "follow_up_question": "str", "answer_quality": "str"}}"""

    try:
        msg = claude.messages.create(
            model="claude-3-5-sonnet-20240620",
            max_tokens=600,
            messages=[{"role": "user", "content": prompt}]
        )
        text = msg.content[0].text.strip()
        json_match = re.search(r'\{[\s\S]*\}', text)
        if not json_match:
            raise ValueError("No JSON")
        data = json.loads(json_match.group())

        def clamp(v, lo=0, hi=100):
            return max(lo, min(hi, int(v or 0)))

        return EvalResult(
            technical=clamp(data.get("technical", 50)),
            communication=clamp(data.get("communication", 50)),
            confidence=clamp(data.get("confidence", 50)),
            depth=clamp(data.get("depth", 50)),
            feedback=data.get("feedback", "Evaluation complete."),
            follow_up_question=data.get("follow_up_question"),
            answer_quality=data.get("answer_quality", "adequate"),
        )
    except Exception:
        # Heuristic fallback
        words = req.answer.strip().split()
        wc = len(words)
        has_example = bool(re.search(r'example|project|built|implemented|used|when i', req.answer, re.I))
        score = min(70, 35 + (wc // 10) + (20 if has_example else 0))
        return EvalResult(
            technical=score, communication=score, confidence=score, depth=score,
            feedback="Consider providing a specific example with measurable outcomes.",
            follow_up_question="Can you walk me through a concrete example of that?",
            answer_quality="adequate" if score >= 50 else "shallow",
        )


@router.post("/analyze-transcript", response_model=TranscriptAnalysisResult)
async def analyze_transcript(req: TranscriptAnalysisRequest):
    """
    For voice sessions conducted entirely through Vapi, the candidate's answers
    never flow through /voice/evaluate (there is no per-question /answer call —
    the whole conversation happens inside the Vapi call). This endpoint
    reconstructs a per-question answers/scores breakdown from the raw call
    transcript so Vapi-mode sessions end up with the same `answers` shape
    (and avg technical/communication/confidence) as text-mode sessions.
    """
    if not req.transcript or not req.questions:
        return TranscriptAnalysisResult(answers=[])

    def clamp(v, lo=0, hi=100):
        return max(lo, min(hi, int(v or 0)))

    def heuristic_fallback() -> "TranscriptAnalysisResult":
        # Pair questions positionally with candidate turns in the transcript.
        lines = [l.strip() for l in req.transcript.splitlines() if l.strip()]
        user_lines = [
            re.sub(r'^(user|candidate)\s*[:\-]\s*', '', l, flags=re.I)
            for l in lines if re.match(r'^(user|candidate)\s*[:\-]', l, re.I)
        ]
        answers = []
        for i, q in enumerate(req.questions):
            if i >= len(user_lines) or not user_lines[i]:
                continue
            ans_text = user_lines[i]
            wc = len(ans_text.split())
            score = min(70, 35 + (wc // 10))
            answers.append(TranscriptAnswer(
                question=q.get("text", ""),
                answer=ans_text,
                technical=score, communication=score, confidence=score,
                feedback="Auto-extracted from call transcript.",
            ))
        return TranscriptAnalysisResult(answers=answers)

    try:
        claude = get_claude()
    except HTTPException:
        return heuristic_fallback()

    questions_text = "\n".join(
        f"{i+1}. [{q.get('category', 'general')}] {q.get('text', '')} "
        f"(Evaluate: {q.get('evaluation_rubric', '')})"
        for i, q in enumerate(req.questions)
    )

    prompt = f"""You are analyzing a transcript of a voice interview for a {req.role} position.

QUESTIONS THE INTERVIEWER WAS ASKED TO COVER:
{questions_text}

FULL CALL TRANSCRIPT:
{req.transcript[:12000]}

For each question above that the candidate actually answered in the transcript, extract:
- The candidate's answer, summarized in their own words (condense if long, but keep specifics)
- technical (0-100), communication (0-100), confidence (0-100) scores
- 1 sentence of constructive feedback

If a question was not asked or not answered in the transcript, omit it from the results entirely.

Return ONLY a JSON array, e.g.:
[{{"question": "<question text>", "answer": "<candidate's answer>", "technical": int, "communication": int, "confidence": int, "feedback": "str"}}]"""

    try:
        msg = claude.messages.create(
            model="claude-3-5-sonnet-20240620",
            max_tokens=3000,
            messages=[{"role": "user", "content": prompt}]
        )
        text = msg.content[0].text.strip()
        json_match = re.search(r'\[[\s\S]*\]', text)
        if not json_match:
            raise ValueError("No JSON array found in response")
        data = json.loads(json_match.group())

        answers = []
        for a in data:
            if not a.get("question") or not a.get("answer"):
                continue
            answers.append(TranscriptAnswer(
                question=a["question"],
                answer=a["answer"],
                technical=clamp(a.get("technical", 50)),
                communication=clamp(a.get("communication", 50)),
                confidence=clamp(a.get("confidence", 50)),
                feedback=a.get("feedback", ""),
            ))

        if not answers:
            return heuristic_fallback()

        return TranscriptAnalysisResult(answers=answers)

    except Exception as e:
        print(f"Error in analyze_transcript: {e}")
        return heuristic_fallback()


@router.post("/report", response_model=ReportResult)
async def generate_report(req: ReportRequest):
    """
    Claude generates a holistic hiring report after all questions are answered.
    """
    claude = get_claude()

    if not req.answers and not req.transcript:
        raise HTTPException(400, "answers or transcript required")

    avg_tech, avg_comm, avg_conf = 0, 0, 0
    answers_text = ""

    if req.answers:
        total = len(req.answers)
        avg_tech = round(sum(a.get("technical", 0) for a in req.answers) / total)
        avg_comm = round(sum(a.get("communication", 0) for a in req.answers) / total)
        avg_conf = round(sum(a.get("confidence", 0) for a in req.answers) / total)

        answers_text = "\n\nQ&A HISTORY:\n" + "\n\n".join(
            f"Q{i+1} [{a.get('category', 'general')}]: {a['question']}\n"
            f"Answer: {a['answer'][:600]}\n"
            f"Scores: T={a.get('technical','?')} C={a.get('communication','?')} Conf={a.get('confidence','?')}\n"
            f"Feedback: {a.get('feedback', 'N/A')}"
            for i, a in enumerate(req.answers)
        )

    transcript_section = f"\n\nFULL TRANSCRIPT:\n{req.transcript}" if req.transcript else ""

    proctoring_note = ""
    if req.proctoring_flags:
        tab_sw = req.proctoring_flags.get("tab_switch", 0)
        gaze = req.proctoring_flags.get("eye_off_screen", 0)
        secondary = req.proctoring_flags.get("secondary_speaker", 0)
        if any([tab_sw > 2, gaze > 5, secondary > 0]):
            proctoring_note = f"\nNOTE — Integrity flags detected: tab switches={tab_sw}, gaze violations={gaze}, secondary speaker events={secondary}. Factor this into the recommendation."

    prompt = f"""You are a senior hiring manager writing a final interview assessment report.

CANDIDATE: {req.role} role candidate
EXPERIENCE: {req.experience or 'Not specified'}
SKILLS: {req.skills or 'Not specified'}
RESUME MATCH SCORE: {req.resume_score or 'N/A'}%
{proctoring_note}

INTERVIEW PERFORMANCE (averages):
Technical: {avg_tech}/100 | Communication: {avg_comm}/100 | Confidence: {avg_conf}/100

{answers_text}{transcript_section}

Write a professional hiring assessment. Be specific — reference actual answers, not generic observations.

Return ONLY JSON:
{{
  "overall_score": <weighted average: technical*0.5 + communication*0.3 + confidence*0.2, 0-100>,
  "strengths": "<2-3 sentences on what impressed you, with specific references>",
  "weaknesses": "<2-3 sentences on genuine gaps observed>",
  "areas_for_improvement": ["<area 1>", "<area 2>", "<area 3>"],
  "recommendation": "Strong Hire|Hire|Lean Hire|Further Review|No Hire",
  "hiring_rationale": "<2-3 sentence rationale for the recommendation that a recruiter would present to a hiring committee>"
}}"""

    try:
        msg = claude.messages.create(
            model="claude-3-opus-20240229",
            max_tokens=800,
            messages=[{"role": "user", "content": prompt}]
        )
        text = msg.content[0].text.strip()
        json_match = re.search(r'\{[\s\S]*\}', text)
        if not json_match:
            raise ValueError("No JSON")
        data = json.loads(json_match.group())

        def clamp(v, lo=0, hi=100):
            return max(lo, min(hi, int(v or 0)))

        overall = clamp(data.get("overall_score", round(avg_tech * 0.5 + avg_comm * 0.3 + avg_conf * 0.2)))

        rec_map = {"Strong Hire": 85, "Hire": 70, "Lean Hire": 60, "Further Review": 50}
        if not data.get("recommendation") in ["Strong Hire", "Hire", "Lean Hire", "Further Review", "No Hire"]:
            data["recommendation"] = next(
                (r for r, t in rec_map.items() if overall >= t), "No Hire"
            )

        return ReportResult(
            technical=avg_tech, communication=avg_comm, confidence=avg_conf,
            resume_score=req.resume_score or 0,
            overall_score=overall,
            strengths=data.get("strengths", ""),
            weaknesses=data.get("weaknesses", ""),
            areas_for_improvement=data.get("areas_for_improvement", []),
            recommendation=data["recommendation"],
            hiring_rationale=data.get("hiring_rationale", ""),
        )

    except Exception:
        overall = round(avg_tech * 0.5 + avg_comm * 0.3 + avg_conf * 0.2)
        rec = "Strong Hire" if overall >= 80 else "Hire" if overall >= 65 else "Further Review" if overall >= 50 else "No Hire"
        return ReportResult(
            technical=avg_tech, communication=avg_comm, confidence=avg_conf,
            resume_score=req.resume_score or 0,
            overall_score=overall,
            strengths="Demonstrated solid foundational knowledge throughout the interview.",
            weaknesses="Some answers lacked specific examples and measurable outcomes.",
            areas_for_improvement=["Provide more concrete examples", "Quantify impact of past work", "Deepen technical depth"],
            recommendation=rec,
            hiring_rationale=f"Candidate scored {overall}/100 overall. {'Meets the bar for the role.' if overall >= 65 else 'Does not yet meet the bar for this role.'}",
        )


def _fallback_questions(role: str, n: int) -> QuestionBank:
    templates = [
        ("Tell me about your background and what drew you to the {role} field.", "behavioral", "easy"),
        ("Walk me through the most complex project you've built. What was your specific contribution?", "technical", "medium"),
        ("Describe a situation where you had to debug a critical production issue. How did you approach it?", "situational", "hard"),
        ("How do you stay current with new technologies and industry trends in {role}?", "cultural", "easy"),
        ("Tell me about a time you disagreed with a technical decision. How did you handle it?", "behavioral", "medium"),
        ("If you had to design a system that handles 1 million requests per day, how would you start?", "situational", "hard"),
        ("What do you consider your strongest technical skill, and can you give me a specific example?", "technical", "medium"),
    ]
    questions = []
    for i, (text, cat, diff) in enumerate(templates[:n]):
        questions.append(Question(
            id=f"q{i+1}", text=text.format(role=role), category=cat, difficulty=diff,
            intent="Assess candidate's experience and capabilities",
            evaluation_rubric="Look for: specificity, measurable outcomes, clear reasoning",
        ))
    return QuestionBank(
        questions=questions,
        opening=f"Welcome! Let's begin your {role} interview. I'll ask you a series of questions — feel free to think out loud.",
        closing="Thank you for your time. You'll hear back from our team shortly.",
    )
