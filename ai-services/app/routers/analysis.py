import os
import json
import logging
from typing import Optional, List
from datetime import datetime

import httpx
import psycopg2
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger("analysis")

router = APIRouter()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
)

LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_API_URL = os.getenv(
    "LLM_API_URL", "https://api.openai.com/v1/chat/completions"
)
LLM_MODEL = os.getenv("LLM_MODEL", "gpt-3.5-turbo")

# ──────────── Models ────────────

class AnalysisRequest(BaseModel):
    interview_id: str
    transcript: str
    candidate_id: Optional[str] = None

class EvaluationScores(BaseModel):
    communication: float
    technical: float
    confidence: float
    problem_solving: float
    overall: float

class AnalysisResponse(BaseModel):
    interview_id: str
    scores: EvaluationScores
    summary: str
    strengths: List[str]
    weaknesses: List[str]
    recommendation: str

# ──────────── Core Logic ────────────

def save_to_db(resp: AnalysisResponse, candidate_id: Optional[str] = None):
    """Save evaluation results to the database."""
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()

        # We'll try to insert into both schemas to be safe, or just the one that works.
        # Primary target: ai_interview_scores (26-ai-interview-evaluation.sql pattern)
        # Note: If candidate_id is missing, we might need to fetch it from the interviews table.
        
        c_id = candidate_id
        if not c_id:
            cur.execute("SELECT candidate_id FROM interviews WHERE id = %s", (resp.interview_id,))
            row = cur.fetchone()
            if row:
                c_id = row[0]

        # Insert scores
        cur.execute(
            """INSERT INTO ai_interview_scores 
               (interview_session_id, candidate_id, communication_score, technical_score, 
                confidence_score, problem_solving_score, evaluated_at, details)
               VALUES (%s, %s, %s, %s, %s, %s, NOW(), %s)
               ON CONFLICT DO NOTHING""",
            (resp.interview_id, c_id, resp.scores.communication, resp.scores.technical,
             resp.scores.confidence, resp.scores.problem_solving, json.dumps({
                 "overall": resp.scores.overall,
                 "recommendation": resp.recommendation
             }))
        )

        # Insert summary
        cur.execute(
            """INSERT INTO ai_interview_summary 
               (interview_session_id, candidate_id, overall_score, summary_text, evaluated_at, details)
               VALUES (%s, %s, %s, %s, NOW(), %s)
               ON CONFLICT DO NOTHING""",
            (resp.interview_id, c_id, resp.scores.overall, resp.summary, json.dumps({
                "strengths": resp.strengths,
                "weaknesses": resp.weaknesses,
                "recommendation": resp.recommendation
            }))
        )

        conn.commit()
        cur.close()
        conn.close()
    except Exception as e:
        logger.error(f"Failed to save analysis to DB: {e}")
        # We don't raise here to allow returning the response even if DB fails

async def generate_evaluation_with_llm(transcript: str) -> dict:
    """Call LLM to evaluate the transcript."""
    system_prompt = """You are an expert technical recruiter and interviewer. 
Analyze the following interview transcript and provide a detailed evaluation.

Return a JSON object with exactly these fields:
{
  "scores": {
    "communication": 0-10,
    "technical": 0-10,
    "confidence": 0-10,
    "problem_solving": 0-10,
    "overall": 0-10
  },
  "summary": "Detailed summary of the performance",
  "strengths": ["strength 1", "strength 2", ...],
  "weaknesses": ["weakness 1", "weakness 2", ...],
  "recommendation": "strong_hire" | "hire" | "hold" | "reject"
}

Be objective and justify scores based on transcript evidence.
Return ONLY valid JSON."""

    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                LLM_API_URL,
                headers={
                    "Authorization": f"Bearer {LLM_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": LLM_MODEL,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": f"Transcript:\n{transcript}"},
                    ],
                    "temperature": 0.3,
                },
            )

            if resp.status_code != 200:
                raise HTTPException(status_code=resp.status_code, detail=f"LLM API error: {resp.text}")

            data = resp.json()
            content = data["choices"][0]["message"]["content"].strip()
            
            # Basic JSON cleanup
            if content.startswith("```"):
                content = content.split("\n", 1)[1] if "\n" in content else content[3:]
            if content.endswith("```"):
                content = content[:-3]
            content = content.replace("json", "").strip()
            
            return json.loads(content)
    except Exception as e:
        logger.error(f"LLM evaluation failed: {e}")
        # Fallback empty evaluation
        return {
            "scores": {"communication": 5, "technical": 5, "confidence": 5, "problem_solving": 5, "overall": 5},
            "summary": "Error generating evaluation with AI.",
            "strengths": [], "weaknesses": [], "recommendation": "hold"
        }

@router.post("/", response_model=AnalysisResponse)
async def analyze_interview(req: AnalysisRequest):
    """Analyzes interview transcript and returns evaluation."""
    if not LLM_API_KEY:
        logger.warning("LLM_API_KEY not configured. Returning fallback.")
        eval_data = {
            "scores": {"communication": 0, "technical": 0, "confidence": 0, "problem_solving": 0, "overall": 0},
            "summary": "AI Evaluation disabled (No API Key).",
            "strengths": [], "weaknesses": [], "recommendation": "hold"
        }
    else:
        eval_data = await generate_evaluation_with_llm(req.transcript)

    response = AnalysisResponse(
        interview_id=req.interview_id,
        scores=EvaluationScores(**eval_data["scores"]),
        summary=eval_data["summary"],
        strengths=eval_data["strengths"],
        weaknesses=eval_data["weaknesses"],
        recommendation=eval_data["recommendation"]
    )

    # Save to database in background
    save_to_db(response, req.candidate_id)

    return response
