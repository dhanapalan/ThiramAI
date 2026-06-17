/**
 * Voice Interview AI Routes
 *
 * Provides AI-powered interview features:
 *  POST /voice-interview/questions     – Generate role-specific questions
 *  POST /voice-interview/evaluate      – Evaluate answer + adaptive follow-up
 *  POST /voice-interview/report        – Generate final interview report
 *  POST /voice-interview/resume-score  – AI resume screening
 *  POST /voice-interview/tts           – Text-to-speech (OpenAI TTS)
 *  POST /voice-interview/stt           – Speech-to-text (OpenAI Whisper)
 *
 * Fixes applied vs. original VoiceAI-Demo:
 *  1. /questions   – Prompt no longer contradicts json_object response_format
 *  2. /evaluate    – Accepts and uses role, skills, experience, conversationHistory
 *  3. /stt         – Real Whisper endpoint (not a hardcoded stub)
 *  4. No /answer or /finish stub routes
 *  5. All input lengths are capped before being sent to OpenAI
 */

import { Router, Request, Response, NextFunction } from "express";
import OpenAI from "openai";
import multer from "multer";
import { db, redis } from "../index";
import { authenticate } from "../middleware/auth";

export const voiceInterviewRouter = Router();

function canAccessVoiceSession(req: Request, sessionCandidateId: string | null | undefined): boolean {
  const user = req.user;
  if (!user) return false;
  if (user.candidateId) return user.candidateId === sessionCandidateId;
  return true;
}

async function loadVoiceSession(req: Request, res: Response, next: NextFunction) {
  try {
    const { rows: [session] } = await db.query(
      `SELECT * FROM ai_voice_sessions WHERE id = $1`,
      [req.params.id]
    );

    if (!session) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    if (!canAccessVoiceSession(req, session.candidate_id)) {
      res.status(403).json({ error: "You are not allowed to access this session" });
      return;
    }

    (req as Request & { voiceSession?: any }).voiceSession = session;
    next();
  } catch (err) {
    console.error("[voice-session] Failed to load session:", err);
    res.status(500).json({ error: "Failed to load session" });
  }
}

// ── OpenAI client (lazy – only initialised when needed) ──────────────────────
function getOpenAI(): OpenAI {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not set");
  }
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

// ── Multer for audio uploads (STT) ───────────────────────────────────────────
const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB – Whisper limit
});

// ── Helpers ───────────────────────────────────────────────────────────────────
const cap = (s: unknown, max = 20_000): string =>
  String(s ?? "").substring(0, max);

const clamp = (n: number, lo = 0, hi = 100) =>
  Math.max(lo, Math.min(hi, Math.round(n)));

// Fallback question banks used when OpenAI is unavailable
const QUESTION_BANKS: Record<string, string[]> = {
  "Software Engineer": [
    "Walk me through your experience designing and building software systems.",
    "How do you approach writing clean, maintainable code?",
    "Describe a complex bug you debugged and how you resolved it.",
    "What is your experience with version control and CI/CD pipelines?",
    "How do you handle code reviews and technical disagreements with teammates?",
  ],
  "Frontend Developer": [
    "What frontend frameworks have you worked with and which do you prefer?",
    "How do you ensure responsive design and cross-browser compatibility?",
    "Describe your approach to state management in complex UIs.",
    "How do you optimise frontend performance and loading times?",
    "Walk me through how you handle accessibility in your projects.",
  ],
  "Backend Developer": [
    "Describe your experience building RESTful APIs or microservices.",
    "How do you handle database design and optimisation?",
    "What strategies do you use for error handling and logging?",
    "Explain your approach to authentication and authorisation.",
    "How do you ensure scalability and reliability in backend systems?",
  ],
  "QA Analyst": [
    "What is your approach to creating a comprehensive test strategy?",
    "Describe your experience with automated vs manual testing.",
    "How do you validate data pipelines and ETL processes?",
    "What tools and frameworks do you use for test automation?",
    "Describe a critical bug you caught and how you identified it.",
  ],
  "Data Scientist": [
    "Walk me through your experience with machine learning models.",
    "How do you handle data cleaning and feature engineering?",
    "Describe a data analysis project and the insights you derived.",
    "What tools and libraries do you commonly use for data science?",
    "How do you evaluate and validate your models?",
  ],
  "Product Manager": [
    "How do you prioritise features and manage a product roadmap?",
    "Describe your experience gathering and synthesising user feedback.",
    "How do you measure product success and define KPIs?",
    "Walk me through a product launch you managed end-to-end.",
    "How do you handle stakeholder conflicts and competing priorities?",
  ],
};

// ── POST /voice-interview/questions ──────────────────────────────────────────
// Fix: prompt phrasing is now consistent with json_object response_format
voiceInterviewRouter.post("/questions", async (req: Request, res: Response) => {
  const { role, experience, skills } = req.body as {
    role?: string;
    experience?: string;
    skills?: string | string[];
  };

  if (!role) {
    return res.status(400).json({ error: "Missing role" });
  }

  const skillsList = Array.isArray(skills)
    ? skills.join(", ")
    : skills || "general skills";
  const exp = experience || "unspecified";

  try {
    const openai = getOpenAI();

    // Fix: prompt instructs GPT to use the key "questions" – consistent with
    // json_object format (a bare array is not valid in json_object mode).
    const prompt = `You are an expert technical interviewer. Generate exactly 5 concise, conversational interview questions for a ${cap(role, 200)} candidate with ${cap(exp, 100)} experience and skills in ${cap(skillsList, 500)}.

Return a JSON object with this exact structure:
{ "questions": ["<question 1>", "<question 2>", "<question 3>", "<question 4>", "<question 5>"] }`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "user", content: prompt }],
      max_tokens: 400,
      temperature: 0.7,
      response_format: { type: "json_object" },
    });

    const parsed = JSON.parse(completion.choices[0].message.content ?? "{}");
    const questions: unknown = parsed.questions;

    if (Array.isArray(questions) && questions.length > 0) {
      return res.json({ questions });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("AI question generation failed, using defaults:", msg);
  }

  // Fallback: role-specific static bank
  const fallback =
    QUESTION_BANKS[role] || QUESTION_BANKS["Software Engineer"];
  res.json({ questions: fallback });
});

// ── POST /voice-interview/evaluate ───────────────────────────────────────────
// Fix: role, skills, experience, conversationHistory are all used in the prompt
voiceInterviewRouter.post("/evaluate", async (req: Request, res: Response) => {
  const {
    question,
    answer,
    role,
    skills,
    experience,
    conversationHistory,
  } = req.body as {
    question?: string;
    answer?: string;
    role?: string;
    skills?: string;
    experience?: string;
    conversationHistory?: Array<{
      question: string;
      answer: string;
      technical: number;
    }>;
  };

  if (!question || !answer) {
    return res.status(400).json({ error: "Missing question or answer" });
  }

  const roleName = cap(role || "the position", 200);
  const skillsList = cap(skills || "general skills", 500);
  const exp = cap(experience || "unspecified", 100);

  // Build conversation context for adaptive follow-up generation
  let historyContext = "";
  if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
    historyContext = conversationHistory
      .slice(-5) // last 5 turns only – keeps the prompt concise
      .map(
        (qa, i) =>
          `Q${i + 1}: ${cap(qa.question, 300)}\nA${i + 1}: ${cap(qa.answer, 500)} (Technical: ${qa.technical}/100)`
      )
      .join("\n\n");
  }

  try {
    const openai = getOpenAI();

    const prompt = `You are an expert technical interviewer for a ${roleName} role (skills: ${skillsList}, experience: ${exp}).

${historyContext ? `Previous conversation:\n${historyContext}\n\n` : ""}Current Question: "${cap(question, 500)}"
Candidate Answer: "${cap(answer, 2000)}"

Do TWO things:

1. Evaluate the answer on three dimensions (0–100 each):
   - technical: How technically correct, deep, and relevant is the answer?
   - communication: How clearly and effectively did the candidate communicate?
   - confidence: How confident, structured, and professional was the response?
   Provide brief 1–2 sentence feedback.

2. Generate a follow-up question that:
   - Digs deeper into what the candidate just said
   - Escalates difficulty if the answer was strong, or clarifies if it was weak
   - Stays relevant to the ${roleName} role

Respond ONLY with JSON: { "technical": number, "communication": number, "confidence": number, "feedback": "string", "followUpQuestion": "string" }`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "user", content: prompt }],
      max_tokens: 400,
      temperature: 0.5,
      response_format: { type: "json_object" },
    });

    const result = JSON.parse(
      completion.choices[0].message.content ?? "{}"
    ) as {
      technical?: number;
      communication?: number;
      confidence?: number;
      feedback?: string;
      followUpQuestion?: string;
    };

    return res.json({
      technical: clamp(result.technical ?? 0),
      communication: clamp(result.communication ?? 0),
      confidence: clamp(result.confidence ?? 0),
      feedback: result.feedback || "Evaluation complete.",
      followUpQuestion: result.followUpQuestion ?? null,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("AI evaluation failed:", msg);
  }

  // Heuristic fallback
  const words = answer.trim().split(/\s+/);
  const wc = words.length;
  const hasDetail = wc > 20;
  const hasExamples =
    /example|instance|project|built|implemented|used|created/i.test(answer);
  const hasStructure =
    /first|second|then|finally|additionally|because|therefore/i.test(answer);

  const technical = clamp(
    40 + (hasDetail ? 20 : 0) + (hasExamples ? 20 : 0) + Math.min(20, wc)
  );
  const communication = clamp(
    40 + (hasStructure ? 25 : 0) + (hasDetail ? 15 : 0) + Math.min(20, wc)
  );
  const confidence = clamp(
    45 +
      (wc > 30 ? 20 : 0) +
      (hasExamples ? 15 : 0) +
      Math.min(20, Math.floor(wc / 2))
  );

  const fallbackFollowUps = [
    "Can you elaborate on the technical approach you just described?",
    "What specific challenges did you face, and how did you resolve them?",
    "How would you handle that differently if you had to scale it 10×?",
    "What trade-offs did you consider in that approach?",
    "Can you walk me through a specific example with more technical detail?",
  ];
  const idx = (conversationHistory?.length ?? 0) % fallbackFollowUps.length;

  res.json({
    technical,
    communication,
    confidence,
    feedback: hasDetail
      ? "Answer provides reasonable detail. Strengthen with more specific examples."
      : "Answer is brief. More detail and examples would improve the response.",
    followUpQuestion: fallbackFollowUps[idx],
  });
});

// ── Helper: Finalize Session ────────────────────────────────────────────────
export async function finalizeSession(sessionId: string, data: {
  role: string,
  answers: any[],
  transcript?: string,
  resumeScore?: number,
  experience?: string,
  skills?: string,
  // The session's generated question bank. Only needed for Vapi-mode sessions
  // (where `answers` arrives empty) so the transcript can be mapped back onto
  // the questions that were asked.
  questions?: any[]
}) {
  const { role, experience, skills, resumeScore, transcript, questions } = data;
  let answers = data.answers;

  // ── Backfill answers/scores from transcript for Vapi (voice-only) sessions ──
  // Vapi conversations bypass /session/:id/answer, so `answers` arrives here
  // as []. Reconstruct per-question answers + scores from the call transcript
  // so the recruiter-facing report/transcript view aren't empty or zeroed out,
  // and persist them onto the session row (answers, avg scores, current_index).
  let derivedAvgTech: number | null = null;
  let derivedAvgComm: number | null = null;
  let derivedAvgConf: number | null = null;

  if ((!answers || answers.length === 0) && transcript && questions && questions.length > 0) {
    try {
      const analysis = await callAiServices<{ answers: any[] }>("/voice/analyze-transcript", {
        role, questions, transcript,
      });
      if (analysis.answers && analysis.answers.length > 0) {
        answers = analysis.answers;
        derivedAvgTech = Math.round(answers.reduce((s, a) => s + (a.technical || 0), 0) / answers.length);
        derivedAvgComm = Math.round(answers.reduce((s, a) => s + (a.communication || 0), 0) / answers.length);
        derivedAvgConf = Math.round(answers.reduce((s, a) => s + (a.confidence || 0), 0) / answers.length);

        await db.query(
          `UPDATE ai_voice_sessions
           SET answers = $1::jsonb,
               avg_technical = $2,
               avg_communication = $3,
               avg_confidence = $4,
               current_index = $5,
               updated_at = NOW()
           WHERE id = $6`,
          [JSON.stringify(answers), derivedAvgTech, derivedAvgComm, derivedAvgConf, answers.length, sessionId]
        );
      }
    } catch (err) {
      console.error("Failed to backfill answers from transcript", err);
    }
  }

  // Call Claude or OpenAI for final report
  let report;
  try {
    // We'll use the existing logic but call ai-services if possible
    report = await callAiServices<any>("/voice/report", {
      role,
      experience,
      skills,
      answers,
      transcript,
      resume_score: resumeScore
    });
  } catch (err) {
    console.error("Failed to generate report from ai-services, using local fallback", err);
    // Local fallback logic (already exists in the original /report route).
    // Guard against an empty `answers` array (e.g. Vapi session with no
    // transcript to backfill from) so this doesn't divide by zero -> NaN.
    const safeAnswers = answers && answers.length > 0 ? answers : [];
    const avgTech = derivedAvgTech ?? (safeAnswers.length
      ? Math.round(safeAnswers.reduce((s, a) => s + (a.technical || 0), 0) / safeAnswers.length) : 0);
    const avgComm = derivedAvgComm ?? (safeAnswers.length
      ? Math.round(safeAnswers.reduce((s, a) => s + (a.communication || 0), 0) / safeAnswers.length) : 0);
    const avgConf = derivedAvgConf ?? (safeAnswers.length
      ? Math.round(safeAnswers.reduce((s, a) => s + (a.confidence || 0), 0) / safeAnswers.length) : 0);
    // Standardized fallback shape — matches the ReportResult returned by
    // ai-services' /voice/report (see /voice-interview/session/:id/finish
    // fallback for the same shape) so the recruiter UI renders consistently
    // regardless of which path produced the report.
    const overall = Math.round((avgTech + avgComm + avgConf) / 3);
    const recommendation = overall >= 80 ? "Strong Hire" : overall >= 65 ? "Hire" : overall >= 50 ? "Further Review" : "No Hire";
    report = {
      technical: avgTech,
      communication: avgComm,
      confidence: avgConf,
      resume_score: resumeScore || 0,
      strengths: "Interview completed.",
      weaknesses: "See detailed breakdown.",
      areas_for_improvement: [],
      recommendation,
      overall_score: overall,
      hiring_rationale: `Candidate scored ${overall}/100 overall. ${overall >= 65 ? "Meets the bar for the role." : "Does not yet meet the bar for this role."}`,
    };
  }

  // Persist to DB
  await db.query(
    `UPDATE ai_voice_sessions
     SET status = 'completed',
         report = COALESCE(report, '{}'::jsonb) || $1::jsonb,
         completed_at = NOW(),
         updated_at = NOW()
     WHERE id = $2`,
    [JSON.stringify(report), sessionId]
  );

  return report;
}

// ── POST /voice-interview/report ─────────────────────────────────────────────
voiceInterviewRouter.post("/report", async (req: Request, res: Response) => {
  const { sessionId, role, experience, skills, answers, resumeScore, transcript } = req.body as {
    sessionId?: string;
    role?: string;
    experience?: string;
    skills?: string;
    answers?: any[];
    resumeScore?: number;
    transcript?: string;
  };

  if (!role || !Array.isArray(answers) || answers.length === 0) {
    return res.status(400).json({ error: "Missing role or answers" });
  }

  try {
    const report = await finalizeSession(sessionId || "manual", {
      role, experience, skills, answers, resumeScore, transcript
    });
    res.json(report);
  } catch (err) {
    console.error("Report finalization failed:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /voice-interview/resume-score ───────────────────────────────────────
voiceInterviewRouter.post(
  "/resume-score",
  async (req: Request, res: Response) => {
    const { profile, resumeText } = req.body as {
      profile?: { role?: string; skills?: string; experience?: string };
      resumeText?: string;
    };

    if (!resumeText || !profile?.role) {
      return res
        .status(400)
        .json({ error: "Missing profile.role or resumeText" });
    }

    try {
      const openai = getOpenAI();

      const skillsList = (profile.skills || "")
        .split(/[|,;/]/)
        .map((s) => s.trim())
        .filter(Boolean);

      const prompt = `You are a resume screening expert. Score how well this resume matches the target job profile.

SCORING RULES:
- For each required skill, check if the resume mentions it (or a synonym). Count matched vs total.
- Skill match: 60% of score. Role relevance: 25%. Experience level match: 15%.
- 70–100 if most required skills are demonstrated. 40–69 if roughly half match. Below 30 only if completely unrelated.

TARGET PROFILE:
- Role: ${cap(profile.role, 200)}
- Required Skills: ${skillsList.join(", ")}
- Expected Experience: ${cap(profile.experience || "Not specified", 100)}

RESUME TEXT:
${cap(resumeText, 6000)}

Respond ONLY with JSON: { "score": <0–100>, "matched_skills": ["..."], "missing_skills": ["..."], "justification": "<1 sentence>" }`;

      const completion = await openai.chat.completions.create({
        model: "gpt-4.1-nano",
        messages: [
          {
            role: "system",
            content:
              "You are an expert resume screener. Be fair and accurate.",
          },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
      });

      const result = JSON.parse(
        completion.choices[0].message.content ?? "{}"
      ) as {
        score?: number;
        matched_skills?: string[];
        missing_skills?: string[];
        justification?: string;
      };

      result.score = clamp(result.score ?? 0);
      return res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Resume score failed:", msg);
      return res.status(500).json({ error: "Failed to score resume" });
    }
  }
);

// ── POST /voice-interview/tts ─────────────────────────────────────────────────
voiceInterviewRouter.post("/tts", async (req: Request, res: Response) => {
  const { text, voice, provider, voiceId, stability, similarityBoost } = req.body as {
    text?: string;
    voice?: string;
    provider?: string;
    voiceId?: string;
    stability?: number;
    similarityBoost?: number;
  };
  if (!text) {
    return res.status(400).json({ error: "Missing text" });
  }

  // If provider is "elevenlabs" and the API key is set, use ElevenLabs
  if (provider === "elevenlabs" && process.env.ELEVENLABS_API_KEY) {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    const vid = voiceId || process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";

    try {
      const upstream = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${vid}`,
        {
          method: "POST",
          headers: {
            "xi-api-key": apiKey,
            "Content-Type": "application/json",
            Accept: "audio/mpeg",
          },
          body: JSON.stringify({
            text: cap(text, 4096),
            model_id: "eleven_turbo_v2_5",
            voice_settings: {
              stability: stability ?? 0.5,
              similarity_boost: similarityBoost ?? 0.8,
              style: 0.2,
              use_speaker_boost: true,
            },
          }),
        }
      );

      if (!upstream.ok) {
        const err = await upstream.text();
        console.error("ElevenLabs TTS error:", err);
        return res.status(502).json({ error: "ElevenLabs TTS failed", fallback: "openai" });
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.set({ "Content-Type": "audio/mpeg", "Content-Length": buffer.length });
      return res.send(buffer);
    } catch (err) {
      console.error("ElevenLabs TTS error:", err);
      // Fall through to OpenAI
    }
  }

  // Default: OpenAI TTS
  try {
    const openai = getOpenAI();

    const mp3 = await openai.audio.speech.create({
      model: "tts-1",
      voice: (voice as "nova") || "nova",
      input: cap(text, 4096),
      speed: 1.0,
    });

    const buffer = Buffer.from(await mp3.arrayBuffer());
    res.set({ "Content-Type": "audio/mpeg", "Content-Length": buffer.length });
    return res.send(buffer);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("TTS failed:", msg);
  }

  // Fallback: tell frontend to use browser SpeechSynthesis
  res.status(503).json({ error: "TTS unavailable", fallback: "browser" });
});

// ── POST /voice-interview/tts/elevenlabs ─────────────────────────────────────
voiceInterviewRouter.post("/tts/elevenlabs", async (req: Request, res: Response) => {
  const { text, voiceId, stability, similarityBoost } = req.body as {
    text?: string;
    voiceId?: string;
    stability?: number;
    similarityBoost?: number;
  };

  if (!text) return res.status(400).json({ error: "Missing text" });

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "ElevenLabs not configured", fallback: "openai" });

  // Default voice: "Rachel" — warm, professional female voice
  const vid = voiceId || process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";

  try {
    const upstream = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${vid}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: cap(text, 4096),
          model_id: "eleven_turbo_v2_5",
          voice_settings: {
            stability: stability ?? 0.5,
            similarity_boost: similarityBoost ?? 0.8,
            style: 0.2,
            use_speaker_boost: true,
          },
        }),
      }
    );

    if (!upstream.ok) {
      const err = await upstream.text();
      console.error("ElevenLabs TTS error:", err);
      return res.status(502).json({ error: "ElevenLabs TTS failed", fallback: "openai" });
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.set({ "Content-Type": "audio/mpeg", "Content-Length": buffer.length });
    return res.send(buffer);
  } catch (err) {
    console.error("ElevenLabs TTS error:", err);
    return res.status(503).json({ error: "ElevenLabs TTS unavailable", fallback: "openai" });
  }
});

// ── POST /voice-interview/stt ─────────────────────────────────────────────────
// Fix: uses real OpenAI Whisper – not a hardcoded stub
voiceInterviewRouter.post(
  "/stt",
  audioUpload.single("audio"),
  async (req: Request, res: Response) => {
    if (!req.file) {
      return res.status(400).json({ error: "No audio file uploaded" });
    }

    try {
      const openai = getOpenAI();

      const audioFile = new File([req.file.buffer], "recording.webm", {
        type: req.file.mimetype || "audio/webm",
      });

      const transcription = await openai.audio.transcriptions.create({
        model: "whisper-1",
        file: audioFile,
        language: "en",
      });

      return res.json({ transcript: transcription.text, language: "en" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Whisper STT failed:", msg);
    }

    res.status(503).json({ error: "STT unavailable", fallback: "browser" });
  }
);

// ── Helper: call ai-services ──────────────────────────────────────────────────
const AI_SERVICES_URL = process.env.AI_SERVICES_URL || "http://ai-services:8000";

export async function callAiServices<T>(path: string, body: unknown): Promise<T> {
  const url = `${AI_SERVICES_URL}${path}`;
  console.log(`[ai-services] Calling ${url}...`);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    console.error(`[ai-services] Error: ${path} returned ${res.status}`);
    throw new Error(`ai-services ${path} returned ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// ── POST /voice-interview/claude-questions ────────────────────────────────────
// Proxies to ai-services /voice/questions (Claude-powered structured question bank).
voiceInterviewRouter.post("/claude-questions", async (req: Request, res: Response) => {
  try {
    const data = await callAiServices("/voice/questions", req.body);
    res.json(data);
  } catch (err) {
    console.error("Claude questions proxy error:", err);
    res.status(503).json({ error: "Question generation unavailable" });
  }
});

// ── POST /voice-interview/session/start ──────────────────────────────────────
// Creates a new AI interview session. Calls Claude to generate questions.
voiceInterviewRouter.post("/session/start", authenticate, async (req: Request, res: Response) => {
  let {
    candidateId, jobId, companyId, interviewId, roomId,
    resumeText, jobDescription, skills, experience, maxQuestions,
  } = req.body as {
    candidateId?: string;
    jobId?: string;
    companyId?: string;
    interviewId?: string;
    roomId?: string;
    resumeText?: string;
    jobDescription?: string;
    skills?: string;
    experience?: string;
    maxQuestions?: number;
  };

  if (req.user?.candidateId) {
    candidateId = req.user.candidateId;
  }

  // If interviewId is provided, look up missing IDs from the interview record
  if (interviewId && (!candidateId || !jobId || !companyId)) {
    const { rows: iRows } = await db.query(
      `SELECT candidate_id, job_id, company_id FROM interviews WHERE id = $1`,
      [interviewId]
    );
    if (iRows.length > 0) {
      candidateId = candidateId || iRows[0].candidate_id;
      jobId = jobId || iRows[0].job_id;
      companyId = companyId || iRows[0].company_id;
    }
  }

  if (!candidateId || !jobId || !companyId) {
    return res.status(400).json({ error: "candidateId, jobId, companyId required (or provide interviewId)" });
  }

  // ── Resume check ───────────────────────────────────────────────────────
  // If an active session already exists for this candidate + interview (e.g.
  // the candidate refreshed the page or the connection dropped mid-interview),
  // resume it instead of generating a brand-new question bank and inserting a
  // duplicate row. The frontend uses `resumed`, `currentIndex`, and `answers`
  // to rehydrate the panel and continue from where the candidate left off.
  if (interviewId) {
    const { rows: existingRows } = await db.query(
      `SELECT id, status, current_index, max_questions, questions, answers,
              opening_text, closing_text
       FROM ai_voice_sessions
       WHERE interview_id = $1 AND candidate_id = $2 AND status = 'active'
       ORDER BY created_at DESC
       LIMIT 1`,
      [interviewId, candidateId]
    );
    if (existingRows.length > 0) {
      const existing = existingRows[0];
      const existingQuestions = (existing.questions as any[]) || [];
      return res.status(200).json({
        sessionId: existing.id,
        opening: existing.opening_text,
        closing: existing.closing_text,
        firstQuestion: existingQuestions[existing.current_index] || existingQuestions[0],
        questions: existingQuestions,
        totalQuestions: existingQuestions.length,
        maxQuestions: existing.max_questions,
        status: existing.status,
        resumed: true,
        currentIndex: existing.current_index,
        answers: existing.answers,
      });
    }
  }

  // Read company Voice AI settings for defaults
  if (!maxQuestions) {
    const { rows: settingsRows } = await db.query(
      `SELECT ai_settings FROM company_settings WHERE company_id = $1`,
      [companyId]
    ).catch(() => ({ rows: [] as any[] }));
    const aiSettings = settingsRows[0]?.ai_settings ?? {};
    const voiceAi = aiSettings.voiceAi ?? {};
    maxQuestions = voiceAi.maxQuestions ?? 7;
  }

  // Safety: Ensure at least a reasonable number of questions if misconfigured
  if (!maxQuestions || maxQuestions < 3) {
    maxQuestions = 7;
  }

  // Fetch resume + JD from DB if not provided
  let resume = resumeText;
  let jd = jobDescription;

  if (!resume) {
    const { rows } = await db.query(
      `SELECT cp.summary, ce.company_name, ce.title, ce.description
       FROM candidate_profiles cp
       LEFT JOIN candidate_experience ce ON ce.candidate_id = cp.candidate_id
       WHERE cp.candidate_id = $1
       LIMIT 5`,
      [candidateId]
    );
    if (rows.length > 0) {
      resume = rows.map((r: any) =>
        `${r.title || ''} at ${r.company_name || ''}: ${r.description || ''}`.trim()
      ).filter(Boolean).join("\n");
    }
  }

  if (!jd) {
    const { rows } = await db.query(
      `SELECT description FROM jobs WHERE id = $1`, [jobId]
    );
    if (rows.length > 0) jd = (rows[0].description || '').trim();
  }

  // Get role from job and candidate name
  const { rows: jobRows } = await db.query(`SELECT title FROM jobs WHERE id = $1`, [jobId]);
  const role = jobRows[0]?.title || "Professional";

  const { rows: candRows } = await db.query(`SELECT first_name, last_name FROM candidates WHERE id = $1`, [candidateId]);
  const candidateName = candRows[0] ? `${candRows[0].first_name} ${candRows[0].last_name}`.trim() : null;

  // Call Claude question generator — fall back to built-in bank if AI is unavailable
  let questionBank: { questions: unknown[]; opening: string; closing: string };
  const buildFallback = () => {
    const fallbackQs = (QUESTION_BANKS[role] || QUESTION_BANKS["Software Engineer"])
      .slice(0, maxQuestions || 7)
      .map((text: string, i: number) => ({
        id: `fallback-${i}`,
        text,
        category: "general",
        difficulty: "medium",
        intent: "assess",
        evaluation_rubric: "clarity, depth, relevance",
      }));
    return {
      questions: fallbackQs,
      opening: `Welcome to your ${role} interview. I'll ask you a few questions to assess your skills. Let's begin.`,
      closing: "Thank you for your time. We'll be in touch shortly.",
    };
  };
  try {
    questionBank = await callAiServices("/voice/questions", {
      role,
      job_description: jd,
      resume_text: resume,
      skills,
      experience,
      candidate_name: candidateName,
      num_questions: maxQuestions || 7,
    });
    // Safety: if ai-services returned fewer questions than requested (empty,
    // truncated, or partially malformed response), use the built-in fallback.
    // A short question bank would otherwise cause the interview (and, in Vapi
    // mode, the assistant's ALL_QUESTIONS list) to run out after just 1-2
    // questions even though maxQuestions is higher.
    const requested = maxQuestions || 7;
    if (!Array.isArray(questionBank.questions) || questionBank.questions.length < requested) {
      console.warn(
        `ai-services returned ${Array.isArray(questionBank.questions) ? questionBank.questions.length : 0}/${requested} questions, using built-in fallback`
      );
      questionBank = buildFallback();
    }
  } catch (err) {
    console.error("Claude question generation failed, using built-in fallback:", err);
    questionBank = buildFallback();
  }

  // Persist session
  let session: any;
  try {
    const { rows: [inserted] } = await db.query(
      `INSERT INTO ai_voice_sessions
         (candidate_id, job_id, company_id, interview_id, room_id,
          questions, opening_text, closing_text, max_questions, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active')
       RETURNING id, status, current_index, max_questions`,
      [
        candidateId, jobId, companyId,
        interviewId || null, roomId || null,
        JSON.stringify(questionBank.questions),
        questionBank.opening, questionBank.closing,
        maxQuestions || 7,
      ]
    );
    if (!inserted) throw new Error("INSERT returned no rows");
    session = inserted;
  } catch (err) {
    console.error("Failed to persist voice session:", err);
    return res.status(500).json({ error: "Failed to create interview session" });
  }

  // Publish to Redis so signaling.ts can notify recruiter observers (non-fatal)
  try {
    await redis.publish("ai.session.update", JSON.stringify({
      sessionId: session.id,
      roomId,
      event: "session_started",
      currentIndex: 0,
      status: "active",
    }));
  } catch (redisErr) {
    console.warn("Redis publish failed for session_started (non-fatal):", redisErr);
  }

  res.status(201).json({
    sessionId: session.id,
    opening: questionBank.opening,
    firstQuestion: (questionBank.questions as any[])[0],
    questions: questionBank.questions, // Return all questions
    totalQuestions: (questionBank.questions as any[]).length,
    maxQuestions: session.max_questions,
    status: "active",
  });
});

// ── POST /voice-interview/session/:id/answer ─────────────────────────────────
// Stores an answer, evaluates it with Claude, returns next question (or closing).
voiceInterviewRouter.post("/session/:id/answer", authenticate, loadVoiceSession, async (req: Request, res: Response) => {
  const { id: sessionId } = req.params;
  const { answer, proctoringFlags } = req.body as {
    answer: string;
    proctoringFlags?: Record<string, number>;
  };

  if (!answer?.trim()) return res.status(400).json({ error: "answer required" });

  try {
    const session = (req as Request & { voiceSession?: any }).voiceSession;
    if (session.status !== "active") {
      return res.status(409).json({ error: `Session is ${session.status}` });
    }

    const questions: any[] = Array.isArray(session.questions) ? session.questions : [];
    const currentIndex: number = Number(session.current_index) || 0;

    if (currentIndex >= questions.length || currentIndex >= session.max_questions) {
      return res.status(409).json({ error: "All questions answered" });
    }

    const currentQ = questions[currentIndex];
    const answers: any[] = Array.isArray(session.answers) ? session.answers : [];

    // Evaluate with Claude
    let evalResult: {
      technical: number; communication: number; confidence: number; depth: number;
      feedback: string; follow_up_question: string | null; answer_quality: string;
    };
    try {
      evalResult = await callAiServices("/voice/evaluate", {
        question: currentQ.text,
        answer,
        category: currentQ.category,
        evaluation_rubric: currentQ.evaluation_rubric,
        role: session.role || "Professional",
        conversation_history: answers.map((a: any) => ({
          question: a.question,
          answer: a.answer,
          technical: a.technical,
          communication: a.communication,
          confidence: a.confidence,
        })),
      });
    } catch {
      evalResult = {
        technical: 55, communication: 55, confidence: 55, depth: 55,
        feedback: "Answer received.",
        follow_up_question: null,
        answer_quality: "adequate",
      };
    }

    // Determine next question: adaptive follow-up or next in bank
    const nextIndex = currentIndex + 1;
    let nextQuestion: any = null;
    let followUpUsed = false;

    if (nextIndex < session.max_questions) {
      // Use adaptive follow-up if answer quality warrants it
      if (evalResult.answer_quality === "strong" && currentQ.follow_up_strong) {
        nextQuestion = {
          id: `${currentQ.id}_followup`,
          text: currentQ.follow_up_strong,
          category: currentQ.category,
          difficulty: "hard",
          intent: "Probe depth after strong answer",
          evaluation_rubric: currentQ.evaluation_rubric,
        };
        followUpUsed = true;
      } else if (evalResult.answer_quality === "shallow" && currentQ.follow_up_weak) {
        nextQuestion = {
          id: `${currentQ.id}_clarify`,
          text: currentQ.follow_up_weak,
          category: currentQ.category,
          difficulty: "easy",
          intent: "Clarify shallow answer",
          evaluation_rubric: currentQ.evaluation_rubric,
        };
        followUpUsed = true;
      } else if (questions[nextIndex]) {
        nextQuestion = questions[nextIndex];
      } else {
        // Defensive fallback: the question bank ran out before max_questions
        // was reached (e.g. fewer questions were generated than requested).
        // Pull a generic question from the built-in pool rather than ending
        // the interview early.
        const pool = QUESTION_BANKS["Software Engineer"];
        const usedTexts = new Set(questions.map((q: any) => q.text));
        let candidate = pool.find((text) => !usedTexts.has(text));

        if (!candidate) {
          // Every pool question has already been used (max_questions exceeds
          // the unique pool size). Repeating a question verbatim would
          // confuse the candidate and waste a turn, so synthesize a
          // "go deeper" follow-up variant of a pool question instead —
          // guaranteed unique against usedTexts.
          const base = pool[nextIndex % pool.length];
          let variant = `Let's go a bit deeper — ${base}`;
          let suffix = 2;
          while (usedTexts.has(variant)) {
            variant = `Let's go a bit deeper (part ${suffix}) — ${base}`;
            suffix += 1;
          }
          candidate = variant;
        }

        nextQuestion = {
          id: `fallback_${nextIndex}`,
          text: candidate,
          category: "general",
          difficulty: "medium",
          intent: "Assess general fit and depth",
          evaluation_rubric: "clarity, depth, relevance",
        };
      }
    }

    // Build answer record
    const answerRecord = {
      question: currentQ.text,
      answer,
      category: currentQ.category,
      technical: evalResult.technical,
      communication: evalResult.communication,
      confidence: evalResult.confidence,
      depth: evalResult.depth,
      feedback: evalResult.feedback,
      answer_quality: evalResult.answer_quality,
      follow_up_used: followUpUsed,
      answered_at: new Date().toISOString(),
    };

    const newAnswers = [...answers, answerRecord];

    // Recalculate running averages
    const avgTech = Math.round(newAnswers.reduce((s: number, a: any) => s + a.technical, 0) / newAnswers.length);
    const avgComm = Math.round(newAnswers.reduce((s: number, a: any) => s + a.communication, 0) / newAnswers.length);
    const avgConf = Math.round(newAnswers.reduce((s: number, a: any) => s + a.confidence, 0) / newAnswers.length);

    const isComplete = !nextQuestion || nextIndex >= session.max_questions;

    // Insert follow-up / fallback question into the questions array if it
    // wasn't already present at nextIndex, so the session record stays
    // consistent with what's actually being asked.
    let updatedQuestions = questions;
    if (nextQuestion && questions[nextIndex] !== nextQuestion) {
      updatedQuestions = [...questions];
      updatedQuestions.splice(nextIndex, 0, nextQuestion);
    }

    // Update session
    await db.query(
      `UPDATE ai_voice_sessions
       SET answers = $1, current_index = $2, questions = $3,
           avg_technical = $4, avg_communication = $5, avg_confidence = $6,
           status = $7, proctoring_flags = proctoring_flags || $8,
           updated_at = NOW()
       WHERE id = $9`,
      [
        JSON.stringify(newAnswers),
        nextIndex,
        JSON.stringify(updatedQuestions),
        avgTech, avgComm, avgConf,
        isComplete ? "completed" : "active",
        JSON.stringify(proctoringFlags || {}),
        sessionId,
      ]
    );

    // Broadcast state update to room observers via Redis
    try {
      await redis.publish("ai.session.update", JSON.stringify({
        sessionId,
        roomId: session.room_id,
        event: isComplete ? "session_completed" : "answer_submitted",
        currentIndex: nextIndex,
        answersCount: newAnswers.length,
        avgScores: { technical: avgTech, communication: avgComm, confidence: avgConf },
        lastAnswerQuality: evalResult.answer_quality,
      }));
    } catch {
      // Non-fatal — Redis publish failure should not break the response
    }

    const response: Record<string, unknown> = {
      evaluation: {
        technical: evalResult.technical,
        communication: evalResult.communication,
        confidence: evalResult.confidence,
        feedback: evalResult.feedback,
        answerQuality: evalResult.answer_quality,
      },
      answersCount: newAnswers.length,
      isComplete,
    };

    if (!isComplete && nextQuestion) {
      response.nextQuestion = nextQuestion;
      response.currentIndex = nextIndex;
    } else {
      response.closing = session.closing_text;
    }

    res.json(response);
  } catch (err) {
    console.error("[session/answer] Unhandled error:", err);
    res.status(500).json({ error: "Failed to process answer" });
  }
});

// ── GET /voice-interview/sessions/by-candidate/:candidateId ─────────────────
// Lists all AI voice sessions for a candidate (most recent first). Used by the
// recruiter candidate profile so interview results show up automatically
// without needing to know/paste a session UUID.
voiceInterviewRouter.get("/sessions/by-candidate/:candidateId", authenticate, async (req: Request, res: Response) => {
  try {
    if (!canAccessVoiceSession(req, req.params.candidateId)) {
      return res.status(403).json({ error: "You are not allowed to access these sessions" });
    }

    const { rows } = await db.query(
      `SELECT avs.id, avs.interview_id, avs.job_id, avs.status, avs.current_index,
              avs.max_questions, avs.avg_technical, avs.avg_communication, avs.avg_confidence,
              avs.started_at, avs.completed_at, j.title AS job_title
       FROM ai_voice_sessions avs
       LEFT JOIN jobs j ON j.id = avs.job_id
       WHERE avs.candidate_id = $1
       ORDER BY avs.created_at DESC`,
      [req.params.candidateId]
    );

    res.json({ sessions: rows });
  } catch (err) {
    console.error("[sessions/by-candidate] Failed to list sessions:", err);
    res.status(500).json({ error: "Failed to list sessions" });
  }
});

// ── GET /voice-interview/session/by-interview/:interviewId ──────────────────
// Looks up the most recent AI voice session for a given interview. Used by
// recruiter-facing screens so results can be shown automatically without
// requiring the recruiter to paste a session UUID.
voiceInterviewRouter.get("/session/by-interview/:interviewId", authenticate, async (req: Request, res: Response) => {
  try {
    const { rows: [session] } = await db.query(
      `SELECT * FROM ai_voice_sessions WHERE interview_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [req.params.interviewId]
    );

    if (!session) return res.status(404).json({ error: "No AI voice session found for this interview" });

    if (!canAccessVoiceSession(req, session.candidate_id)) {
      return res.status(403).json({ error: "You are not allowed to access this session" });
    }

    res.json({
      id: session.id,
      candidate_id: session.candidate_id,
      job_id: session.job_id,
      interview_id: session.interview_id,
      status: session.status,
      current_index: session.current_index,
      max_questions: session.max_questions,
      questions: session.questions,
      answers: session.answers,
      avg_technical: session.avg_technical,
      avg_communication: session.avg_communication,
      avg_confidence: session.avg_confidence,
      opening_text: session.opening_text,
      closing_text: session.closing_text,
      report: session.report,
      started_at: session.started_at,
      completed_at: session.completed_at,
    });
  } catch (err) {
    console.error("[session/by-interview] Failed to load session:", err);
    res.status(500).json({ error: "Failed to load session" });
  }
});

// ── GET /voice-interview/session/:id ─────────────────────────────────────────
// Returns current session state (for resume after page refresh).
voiceInterviewRouter.get("/session/:id", authenticate, loadVoiceSession, async (req: Request, res: Response) => {
  const session = (req as Request & { voiceSession?: any }).voiceSession;
  res.json({
    id: session.id,
    candidate_id: session.candidate_id,
    job_id: session.job_id,
    status: session.status,
    current_index: session.current_index,
    max_questions: session.max_questions,
    questions: session.questions,
    answers: session.answers,
    avg_technical: session.avg_technical,
    avg_communication: session.avg_communication,
    avg_confidence: session.avg_confidence,
    opening_text: session.opening_text,
    closing_text: session.closing_text,
    report: session.report,
    started_at: session.started_at,
    completed_at: session.completed_at,
  });
});

// ── POST /voice-interview/session/:id/finish ──────────────────────────────────
// Finalises the session: generates Claude holistic report, saves to DB, publishes Redis event.
voiceInterviewRouter.post("/session/:id/finish", authenticate, loadVoiceSession, async (req: Request, res: Response) => {
  const { id: sessionId } = req.params;
  const { proctoringFlags } = req.body as { proctoringFlags?: Record<string, number> };

  const session = (req as Request & { voiceSession?: any }).voiceSession;

  // Get role from job
  const { rows: [job] } = await db.query(`SELECT title FROM jobs WHERE id = $1`, [session.job_id]);
  const role = job?.title || "Professional";

  let report: unknown;
  try {
    report = await callAiServices("/voice/report", {
      role,
      answers: session.answers,
      resume_score: null,
      proctoring_flags: proctoringFlags || session.proctoring_flags,
    });
  } catch {
    // Standardized fallback shape — must match the ReportResult returned by
    // ai-services' /voice/report so the recruiter UI can render either
    // path identically: {technical, communication, confidence, resume_score,
    // overall_score, strengths, weaknesses, areas_for_improvement,
    // recommendation, hiring_rationale}.
    const answers: any[] = session.answers;
    const total = answers.length;
    if (total === 0) {
      report = {
        technical: 0, communication: 0, confidence: 0, resume_score: 0,
        overall_score: 0, recommendation: "No Hire",
        strengths: "N/A", weaknesses: "No answers recorded.", areas_for_improvement: [],
        hiring_rationale: "No answers were recorded for this session, so no assessment could be made.",
      };
    } else {
      const overall = Math.round(session.avg_technical * 0.5 + session.avg_communication * 0.3 + session.avg_confidence * 0.2);
      const recommendation = overall >= 80 ? "Strong Hire" : overall >= 65 ? "Hire" : overall >= 50 ? "Further Review" : "No Hire";
      report = {
        technical: session.avg_technical, communication: session.avg_communication, confidence: session.avg_confidence,
        resume_score: 0,
        overall_score: overall,
        recommendation,
        strengths: "Showed consistent performance.", weaknesses: "Some answers lacked depth.", areas_for_improvement: [],
        hiring_rationale: `Candidate scored ${overall}/100 overall. ${overall >= 65 ? "Meets the bar for the role." : "Does not yet meet the bar for this role."}`,
      };
    }
  }

  await db.query(
    `UPDATE ai_voice_sessions
     SET status = 'completed', report = $1, completed_at = NOW(),
         proctoring_flags = proctoring_flags || $2, updated_at = NOW()
     WHERE id = $3`,
    [JSON.stringify(report), JSON.stringify(proctoringFlags || {}), sessionId]
  );

  // Publish completion event for recruiter dashboard
  await redis.publish("ai.session.update", JSON.stringify({
    sessionId,
    roomId: session.room_id,
    event: "session_completed",
    report,
  }));

  res.json({ sessionId, report, status: "completed" });
});
