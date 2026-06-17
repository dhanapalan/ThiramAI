/**
 * Voice Interview Service
 *
 * Fixes vs original VoiceAI-Demo:
 *  1. transcribeAudio() calls /stt (real Whisper) – not the hardcoded stub /transcribe
 *  2. evaluateAnswer() passes role, skills, experience, conversationHistory
 *  3. All requests go through candidateApi so the JWT is included automatically
 *  4. Audio upload (STT) uses a direct fetch with FormData (candidateApi doesn't
 *     handle multipart) but still forwards the Authorization header
 */

import { candidateApi } from "@/lib/api";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ConversationTurn {
  question: string;
  answer: string;
  technical: number;
  communication?: number;
  confidence?: number;
  feedback?: string;
}

export interface EvaluateContext {
  role: string;
  skills: string;
  experience: string;
  conversationHistory: ConversationTurn[];
}

export interface EvaluateResult {
  technical: number;
  communication: number;
  confidence: number;
  feedback: string;
  followUpQuestion: string | null;
}

export interface ReportResult {
  technical: number;
  communication: number;
  confidence: number;
  resumeScore: number;
  strengths: string;
  weaknesses: string;
  recommendation: string;
  answers: ConversationTurn[];
}

export interface ResumeScoreResult {
  score: number;
  matched_skills: string[];
  missing_skills: string[];
  justification: string;
}

// ── API calls ─────────────────────────────────────────────────────────────────

export async function generateQuestions(
  role: string,
  experience: string,
  skills: string
): Promise<string[]> {
  const data = await candidateApi.post<{ questions: string[] }>(
    "/voice-interview/questions",
    { role, experience, skills }
  );
  return data.questions ?? [];
}

// Fix: passes full evaluation context so the backend can generate role-aware
// adaptive follow-up questions and accurate scores.
export async function evaluateAnswer(
  question: string,
  answer: string,
  context: EvaluateContext
): Promise<EvaluateResult> {
  return candidateApi.post<EvaluateResult>("/voice-interview/evaluate", {
    question,
    answer,
    role: context.role,
    skills: context.skills,
    experience: context.experience,
    conversationHistory: context.conversationHistory,
  });
}

export async function generateReport(
  role: string,
  experience: string,
  skills: string,
  answers: ConversationTurn[],
  resumeScore?: number
): Promise<ReportResult> {
  return candidateApi.post<ReportResult>("/voice-interview/report", {
    role,
    experience,
    skills,
    answers,
    resumeScore,
  });
}

export async function scoreResume(
  profile: { role: string; skills: string; experience: string },
  resumeText: string
): Promise<ResumeScoreResult> {
  return candidateApi.post<ResumeScoreResult>("/voice-interview/resume-score", {
    profile,
    resumeText,
  });
}

// Fix: calls /stt (real Whisper endpoint) instead of the hardcoded stub
export async function transcribeAudio(audioBlob: Blob): Promise<string> {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("candidate_token")
      : null;

  const formData = new FormData();
  formData.append("audio", audioBlob, "recording.webm");

  const res = await fetch(`${API_BASE}/voice-interview/stt`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });

  if (!res.ok) {
    throw new Error(`STT request failed: ${res.status}`);
  }

  const data = (await res.json()) as { transcript?: string; error?: string };
  return data.transcript ?? "";
}

// TTS: requests audio/mpeg from the backend; falls back to browser SpeechSynthesis
export async function speakText(
  text: string,
  voice = "nova"
): Promise<void> {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("candidate_token")
      : null;

  try {
    const res = await fetch(`${API_BASE}/voice-interview/tts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ text, voice }),
    });

    if (res.ok && res.headers.get("content-type")?.includes("audio/mpeg")) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      return;
    }
  } catch {
    // Fall through to browser TTS
  }

  // Browser SpeechSynthesis fallback — await so the caller knows when speech ends
  if ("speechSynthesis" in window) {
    // Cancel any queued speech to prevent overlap
    window.speechSynthesis.cancel();
    await new Promise<void>((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "en-US";
      utter.onend = () => resolve();
      utter.onerror = () => resolve(); // Don't block on error
      window.speechSynthesis.speak(utter);
    });
  }
}

// ── Session API (server-side state machine) ────────────────────────────────

export interface QuestionObj {
  id: string;
  text: string;
  category: string;
  difficulty: string;
  intent: string;
  evaluation_rubric: string;
  follow_up_weak?: string;
  follow_up_strong?: string;
}

export interface SessionStartResult {
  sessionId: string;
  opening: string;
  closing?: string;
  firstQuestion: QuestionObj;
  questions?: QuestionObj[]; // Optional fallback
  totalQuestions: number;
  maxQuestions: number;
  status: string;
  // Present when the server found and resumed an existing in-progress session
  // (e.g. after a page refresh) instead of starting a brand-new one.
  resumed?: boolean;
  currentIndex?: number;
  answers?: Array<{
    question: string;
    answer: string;
    technical?: number;
    communication?: number;
    confidence?: number;
    feedback?: string;
  }>;
}

export interface AnswerResult {
  evaluation: {
    technical: number;
    communication: number;
    confidence: number;
    feedback: string;
    answerQuality: string;
  };
  answersCount: number;
  isComplete: boolean;
  nextQuestion?: QuestionObj;
  currentIndex?: number;
  closing?: string;
}

export async function startSession(params: {
  candidateId?: string;
  jobId?: string;
  companyId?: string;
  interviewId?: string;
  roomId?: string;
  skills?: string;
  experience?: string;
  maxQuestions?: number;
}): Promise<SessionStartResult> {
  return candidateApi.post<SessionStartResult>("/voice-interview/session/start", params);
}

export async function submitSessionAnswer(
  sessionId: string,
  answer: string,
  proctoringFlags?: Record<string, number>
): Promise<AnswerResult> {
  return candidateApi.post<AnswerResult>(`/voice-interview/session/${sessionId}/answer`, {
    answer,
    proctoringFlags,
  });
}

export async function getSession(sessionId: string) {
  return candidateApi.get<Record<string, unknown>>(`/voice-interview/session/${sessionId}`);
}

export async function finishSession(
  sessionId: string,
  proctoringFlags?: Record<string, number>
) {
  return candidateApi.post<{ sessionId: string; report: ReportResult; status: string }>(
    `/voice-interview/session/${sessionId}/finish`,
    { proctoringFlags }
  );
}

// Claude-powered question generation (via ai-services, proxied through api-gateway)
export async function generateClaudeQuestions(params: {
  role: string;
  jobDescription?: string;
  resumeText?: string;
  skills?: string;
  experience?: string;
  numQuestions?: number;
}): Promise<{ questions: QuestionObj[]; opening: string; closing: string }> {
  return candidateApi.post("/voice-interview/claude-questions", {
    role: params.role,
    job_description: params.jobDescription,
    resume_text: params.resumeText,
    skills: params.skills,
    experience: params.experience,
    num_questions: params.numQuestions || 7,
  });
}
