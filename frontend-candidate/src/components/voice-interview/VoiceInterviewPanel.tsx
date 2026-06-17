"use client";

/**
 * VoiceInterviewPanel
 *
 * Self-contained AI Voice Interview panel. Supports two modes:
 *   - Vapi mode  : live voice conversation via @vapi-ai/web (requires NEXT_PUBLIC_VAPI_PUBLIC_KEY)
 *   - Mock mode  : text-based Q&A with OpenAI TTS/STT fallback
 *
 * Fixes vs original VoiceAI-Demo InterviewPanel:
 *  1. evaluateAnswer() passes role, skills, experience, conversationHistory
 *  2. STT uses the real Whisper endpoint (via voiceInterviewService.transcribeAudio)
 *  3. Auto-termination effects use refs for non-reactive state to avoid stale closures
 *  4. Deepfake display removed – liveness comes from the platform's useProctoring hook
 *  5. No duplicate face/voice/tab proctoring – proctoring prop carries existing hook state
 *  6. No /answer or /finish stub calls
 *
 * Proctoring is intentionally NOT duplicated here – the parent page already
 * runs useProctoring and passes the state in via the `proctoring` prop.
 */

import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
} from "react";
import dynamic from "next/dynamic";
import {
  generateQuestions,
  evaluateAnswer,
  generateReport,
  transcribeAudio,
  speakText,
  startSession,
  submitSessionAnswer,
  ConversationTurn,
  SessionStartResult,
} from "@/services/voiceInterviewService";

// Dynamically import Vapi to avoid SSR issues
const loadVapi = () => import("@vapi-ai/web").then((m) => m.default);

const VAPI_KEY = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY ?? "";
const MAX_QUESTIONS = Number(process.env.NEXT_PUBLIC_MAX_QUESTIONS ?? "3");

// ── Types ─────────────────────────────────────────────────────────────────────

export interface CandidateProfile {
  name: string;
  email: string;
  role: string;
  skills: string;
  experience: string;
}

export interface InterviewReport {
  technical: number;
  communication: number;
  confidence: number;
  resumeScore: number;
  strengths: string;
  weaknesses: string;
  recommendation: string;
  answers: ConversationTurn[];
  completionRate: number;
  // Proctoring summary flags (populated from the proctoring prop)
  tabSwitchCount?: number;
  gazeViolationCount?: number;
  secondarySpeakerCount?: number;
}

interface VoiceInterviewPanelProps {
  token: string;
  candidateId?: string;
  jobId?: string;
  interviewId?: string;
  vapiKey?: string;
  profile: CandidateProfile;
  resumeScore?: number;
  proctoring: { eventCounts: Record<string, number> };
  onFinish: (report: InterviewReport) => void;
}

type CallStatus = "inactive" | "starting" | "active" | "finishing";

interface TranscriptEntry {
  role: "ai" | "user";
  text: string;
}

// ── Component ──────────────────────────────────────────────────────────────────

export function VoiceInterviewPanel({
  token,
  candidateId = "",
  jobId = "",
  interviewId = "",
  vapiKey = "",
  profile,
  resumeScore = 0,
  proctoring,
  onFinish,
}: VoiceInterviewPanelProps) {
  // Whether a real (non-placeholder) Vapi public key is configured. If not,
  // the interview always runs in text mode — surfaced to the candidate via
  // the banner below instead of silently degrading.
  const activeVapiKey = vapiKey || VAPI_KEY;
  const isRealVapiKey =
    !!activeVapiKey && !activeVapiKey.startsWith("your-") && activeVapiKey.length > 20;

  const [callStatus, setCallStatus] = useState<CallStatus>("inactive");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [mockMode, setMockMode] = useState(false);
  // Explains *why* the interview is running in text mode, shown as a banner.
  // null = voice mode is fine / not yet determined.
  const [voiceUnavailableReason, setVoiceUnavailableReason] = useState<string | null>(
    isRealVapiKey ? null : "Voice interview mode isn't configured for this session, so it will run in text mode — type your answers below."
  );
  const [effectiveMaxQuestions, setEffectiveMaxQuestions] = useState(MAX_QUESTIONS);
  const effectiveMaxQRef = useRef(MAX_QUESTIONS);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [userInput, setUserInput] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [statusMsg, setStatusMsg] = useState("");
  const [isRecording, setIsRecording] = useState(false);

  // Use refs for values used inside effects that shouldn't re-trigger them
  const callStatusRef = useRef<CallStatus>("inactive");
  const answersRef = useRef<ConversationTurn[]>([]);
  const questionIndexRef = useRef(0);
  const questionsRef = useRef<string[]>([]);
  const vapiRef = useRef<InstanceType<Awaited<ReturnType<typeof loadVapi>>> | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  // Keep refs in sync
  useEffect(() => { callStatusRef.current = callStatus; }, [callStatus]);
  useEffect(() => { questionIndexRef.current = questionIndex; }, [questionIndex]);
  useEffect(() => { questionsRef.current = questions; }, [questions]);
  useEffect(() => { sessionIdRef.current = sessionId; }, [sessionId]);

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  // ── Helpers ────────────────────────────────────────────────────────────────

  const appendTranscript = useCallback((role: "ai" | "user", text: string) => {
    setTranscript((prev) => [...prev, { role, text }]);
  }, []);

  const buildReport = useCallback(
    (answers: ConversationTurn[]): InterviewReport => {
      const total = answers.length;
      if (total === 0) {
        return {
          technical: 0, communication: 0, confidence: 0,
          resumeScore, strengths: "N/A", weaknesses: "No answers recorded.",
          recommendation: "No Hire", answers: [],
          completionRate: 0,
        };
      }
      const avgTech = Math.round(answers.reduce((s, a) => s + a.technical, 0) / total);
      const avgComm = Math.round(answers.reduce((s, a) => s + (a.communication ?? 0), 0) / total);
      const avgConf = Math.round(answers.reduce((s, a) => s + (a.confidence ?? 0), 0) / total);
      const avg = Math.round((avgTech + avgComm + avgConf) / 3);
      return {
        technical: avgTech, communication: avgComm, confidence: avgConf,
        resumeScore,
        strengths: avg >= 75 ? "Strong technical knowledge and clear communication." : "Shows foundational knowledge.",
        weaknesses: avg >= 75 ? "Could elaborate more on edge cases." : "Needs more depth and concrete examples.",
        recommendation: avg >= 80 ? "Strong Hire" : avg >= 65 ? "Hire" : avg >= 50 ? "Further Review" : "No Hire",
        answers,
        completionRate: Math.round((total / effectiveMaxQRef.current) * 100),
        tabSwitchCount: proctoring.eventCounts["tab_switch"] ?? 0,
        gazeViolationCount: proctoring.eventCounts["eye_off_screen"] ?? 0,
        secondarySpeakerCount: proctoring.eventCounts["secondary_speaker"] ?? 0,
      };
    },
    [resumeScore, proctoring.eventCounts]
  );

  const finishInterview = useCallback(
    async (answers: ConversationTurn[]) => {
      if (callStatusRef.current === "finishing") return;
      setCallStatus("finishing");
      setStatusMsg("Generating your report…");

      let report: InterviewReport;
      try {
        if (answers.length === 0) throw new Error("no answers");
        const aiReport = await generateReport(
          profile.role,
          profile.experience,
          profile.skills,
          answers,
          resumeScore
        );
        report = {
          ...aiReport,
          completionRate: Math.round((answers.length / effectiveMaxQRef.current) * 100),
          tabSwitchCount: proctoring.eventCounts["tab_switch"] ?? 0,
          gazeViolationCount: proctoring.eventCounts["eye_off_screen"] ?? 0,
          secondarySpeakerCount: proctoring.eventCounts["secondary_speaker"] ?? 0,
        };
      } catch {
        report = buildReport(answers);
      }

      // Stop Vapi if running
      vapiRef.current?.stop();

      setCallStatus("inactive");
      onFinish(report);
    },
    [profile, resumeScore, proctoring.eventCounts, buildReport, onFinish]
  );

  // ── Mock mode: ask question → wait for answer → evaluate ──────────────────

  const askNextQuestion = useCallback(
    async (index: number, qs: string[]) => {
      if (index >= qs.length || index >= effectiveMaxQRef.current) {
        await finishInterview(answersRef.current);
        return;
      }
      const q = qs[index];
      appendTranscript("ai", q);
      setIsSpeaking(true);
      try {
        await speakText(q);
      } finally {
        setIsSpeaking(false);
        setIsListening(true);
      }
    },
    [appendTranscript, finishInterview]
  );

  const submitAnswer = useCallback(
    async (answerText: string) => {
      if (!answerText.trim() || callStatusRef.current !== "active") return;

      const index = questionIndexRef.current;
      const qs = questionsRef.current;
      const currentQ = qs[index];
      if (!currentQ) return;

      appendTranscript("user", answerText);
      setIsListening(false);
      setUserInput("");
      setStatusMsg("Evaluating…");

      const turn: ConversationTurn = {
        question: currentQ,
        answer: answerText,
        technical: 50,
        communication: 50,
        confidence: 50,
        feedback: "",
      };

      // Use server-side session if we have a sessionId — this gives us the
      // real next question and evaluation from the backend.
      if (sessionIdRef.current) {
        try {
          const result = await submitSessionAnswer(sessionIdRef.current, answerText);
          turn.technical = result.evaluation.technical;
          turn.communication = result.evaluation.communication;
          turn.confidence = result.evaluation.confidence;
          turn.feedback = result.evaluation.feedback;

          answersRef.current = [...answersRef.current, turn];
          setStatusMsg("");

          if (result.isComplete || !result.nextQuestion) {
            await finishInterview(answersRef.current);
            return;
          }

          // Append server's next question and advance index
          const nextQ = result.nextQuestion.text;
          const newQs = [...qs];
          if (index + 1 >= newQs.length) {
            newQs.push(nextQ);
          } else {
            newQs[index + 1] = nextQ;
          }
          setQuestions(newQs);
          questionsRef.current = newQs;

          const nextIndex = index + 1;
          setQuestionIndex(nextIndex);
          questionIndexRef.current = nextIndex;
          await askNextQuestion(nextIndex, newQs);
          return;
        } catch {
          // Fall through to local evaluation if server call fails
        }
      }

      // Local fallback: evaluate standalone and use pre-loaded question list
      let result;
      try {
        result = await evaluateAnswer(answerText, answerText, {
          role: profile.role,
          skills: profile.skills,
          experience: profile.experience,
          conversationHistory: answersRef.current,
        });
      } catch {
        result = { technical: 50, communication: 50, confidence: 50, feedback: "", followUpQuestion: null };
      }

      turn.technical = result.technical;
      turn.communication = result.communication;
      turn.confidence = result.confidence;
      turn.feedback = result.feedback;
      answersRef.current = [...answersRef.current, turn];
      setStatusMsg("");

      const totalAnswered = answersRef.current.length;
      if (result.followUpQuestion && totalAnswered < effectiveMaxQRef.current) {
        const newQs = [...qs];
        newQs.splice(index + 1, 0, result.followUpQuestion);
        setQuestions(newQs);
        questionsRef.current = newQs;
      }

      const nextIndex = index + 1;
      setQuestionIndex(nextIndex);
      questionIndexRef.current = nextIndex;

      if (totalAnswered >= effectiveMaxQRef.current) {
        await finishInterview(answersRef.current);
      } else {
        await askNextQuestion(nextIndex, questionsRef.current);
      }
    },
    [profile, appendTranscript, askNextQuestion, finishInterview]
  );

  // ── Audio recording for STT ────────────────────────────────────────────────

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        try {
          const text = await transcribeAudio(blob);
          if (text.trim()) await submitAnswer(text);
        } catch {
          setStatusMsg("Could not transcribe audio. Please type your answer.");
        }
        setIsRecording(false);
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setIsRecording(true);
    } catch {
      setStatusMsg("Microphone access denied. Please type your answer.");
    }
  }, [submitAnswer]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
  }, []);

  // ── Start interview ────────────────────────────────────────────────────────

  const startInterview = useCallback(async () => {
    setCallStatus("starting");
    setStatusMsg("Initializing session…");
    answersRef.current = [];

    let sessionData: SessionStartResult;
    let qs: string[] = [];
    try {
      // Start a real server-side session (IDs come from interview room context)
      sessionData = await startSession({
        candidateId,
        jobId,
        interviewId,
        maxQuestions: effectiveMaxQRef.current,
      });

      // Server drives the question count — use totalQuestions from the session.
      // effectiveMaxQ tracks how many questions the server will ask.
      const mq = sessionData.totalQuestions || sessionData.maxQuestions || MAX_QUESTIONS;
      setEffectiveMaxQuestions(mq);
      effectiveMaxQRef.current = mq;

      setSessionId(sessionData.sessionId);
      sessionIdRef.current = sessionData.sessionId;

      // Pre-populate with ALL questions the server returned.
      // The server path in submitAnswer will override each slot with adaptive
      // follow-ups as they come in. Having all questions here ensures the
      // local-fallback path (if submitSessionAnswer ever throws) can still
      // advance through the full list instead of finishing after Q1.
      const firstQ = sessionData.firstQuestion?.text || "Tell me about yourself.";
      if (Array.isArray(sessionData.questions) && sessionData.questions.length > 0) {
        qs = sessionData.questions.map((q: any) =>
          typeof q === "string" ? q : (q.text as string) || firstQ
        );
      } else {
        qs = [firstQ];
      }

      setQuestions(qs);
      questionsRef.current = qs;

      // ── Resume rehydration ────────────────────────────────────────────
      // If the server found an existing active session (e.g. the candidate
      // refreshed the page mid-interview), rebuild the transcript and answer
      // history so the panel picks up where it left off instead of restarting.
      let startIndex = 0;
      if (sessionData.resumed && Array.isArray(sessionData.answers) && sessionData.answers.length > 0) {
        const priorAnswers: ConversationTurn[] = sessionData.answers.map((a) => ({
          question: a.question,
          answer: a.answer,
          technical: a.technical ?? 50,
          communication: a.communication ?? 50,
          confidence: a.confidence ?? 50,
          feedback: a.feedback ?? "",
        }));
        answersRef.current = priorAnswers;

        const priorTranscript: TranscriptEntry[] = [];
        priorAnswers.forEach((a) => {
          priorTranscript.push({ role: "ai", text: a.question });
          priorTranscript.push({ role: "user", text: a.answer });
        });
        setTranscript(priorTranscript);

        startIndex = Math.min(
          sessionData.currentIndex ?? priorAnswers.length,
          Math.max(qs.length - 1, 0)
        );
        setStatusMsg("Resuming your interview…");
      }

      setQuestionIndex(startIndex);
      questionIndexRef.current = startIndex;
    } catch (err) {
      console.error("Failed to start AI session", err);
      setStatusMsg("Failed to initialize session. Using local fallback.");
      // Fallback logic
      const qs = ["Tell me about yourself.", "What are your key strengths?", "Describe a challenging project."];
      setQuestions(qs);
      questionsRef.current = qs;
      setMockMode(true);
      setCallStatus("active");
      setVoiceUnavailableReason("We couldn't reach the interview server, so this is running in offline text mode — type your answers below.");
      
      // Fallback Greeting
      const greeting = `Welcome! I'm your AI interviewer. Let's begin with a few questions.`;
      appendTranscript("ai", greeting);
      try { await speakText(greeting); } catch {}
      
      await askNextQuestion(0, qs);
      return;
    }

    // Try Vapi voice mode — only if key looks real (not a placeholder)
    if (isRealVapiKey) {
      try {
        const Vapi = await loadVapi();
        const vapi = new Vapi(activeVapiKey);
        vapiRef.current = vapi;

        // Set a longer timeout (10s) for Vapi to connect before falling back to manual text mode
        let vapiCallStarted = false;
        const vapiTimeout = setTimeout(async () => {
          if (!vapiCallStarted && callStatusRef.current === "starting") {
            console.warn("Vapi connection timeout - falling back to Text Mode");
            vapiRef.current?.stop();
            setMockMode(true);
            setCallStatus("active");
            setStatusMsg("");
            setVoiceUnavailableReason("We couldn't establish a voice connection in time, so this interview will continue in text mode — type your answers below.");

            // Speak opening in Mock Mode fallback (skip if resuming — the
            // candidate already heard the opening before the refresh)
            if (sessionData.opening && !sessionData.resumed) {
              appendTranscript("ai", sessionData.opening);
              setIsSpeaking(true);
              try { await speakText(sessionData.opening); } catch {}
              setIsSpeaking(false);
            }

            askNextQuestion(questionIndexRef.current, questionsRef.current);
          }
        }, 10000);

        vapi.on("call-start", () => {
          vapiCallStarted = true;
          clearTimeout(vapiTimeout);
          setCallStatus("active");
          setStatusMsg("");
        });
        vapi.on("speech-start", () => setIsSpeaking(true));
        vapi.on("speech-end", () => setIsSpeaking(false));
        vapi.on("message", (msg: any) => {
          if (msg.type === "transcript" && msg.transcriptType === "final") {
            appendTranscript(msg.role === "user" ? "user" : "ai", msg.transcript ?? "");
          }
        });
        vapi.on("call-end", async () => {
          clearTimeout(vapiTimeout);
          if (callStatusRef.current === "active") {
            await finishInterview(answersRef.current);
          }
        });
        vapi.on("error", (err) => {
          clearTimeout(vapiTimeout);
          console.error("Vapi error", err);
          setMockMode(true);
          setCallStatus("active");
          setStatusMsg("");
          setVoiceUnavailableReason("A voice connection error occurred, so this interview will continue in text mode — type your answers below.");
          askNextQuestion(questionIndexRef.current, questionsRef.current);
        });

        await vapi.start({
          transcriber: { provider: "deepgram", model: "nova-2", language: "en-US" },
          assistant: {
            // On resume, skip the original greeting and pick up where the
            // candidate left off instead of repeating the opening.
            firstMessage: sessionData.resumed && startIndex > 0
              ? `Welcome back — let's continue with your interview.`
              : sessionData.opening, // <--- Speak greeting automatically
            model: {
              provider: "openai",
              model: "gpt-4o",
              messages: [
                {
                  role: "system",
                  content: `You are an AI interviewer conducting a ${profile.role} interview for ${profile.name}.
                  SESSION_ID: ${sessionIdRef.current}

                  OPENING: ${sessionData.opening}

                  QUESTION_COUNT: ${qs.length}
                  ALL_QUESTIONS (ask every one of these, in order, before ending the call):
                  ${qs.map((q, i) => `${i + 1}. ${q}`).join("\n")}

                  INSTRUCTIONS:
                  1. The call will start with your OPENING (firstMessage).
                  2. Then, immediately ask question 1 from ALL_QUESTIONS.
                  3. Be professional, encouraging, and stay on topic.
                  4. After the candidate answers a question, briefly acknowledge it, then move on to the NEXT question in ALL_QUESTIONS — do not skip ahead and do not repeat a question. You may ask one short follow-up before moving on if it's truly needed.
                  5. Do NOT end the call after only one or two questions. You must ask all ${qs.length} questions in ALL_QUESTIONS before wrapping up, even if earlier answers seemed to "cover" the role.
                  6. Only after the candidate has answered all ${qs.length} questions should you thank ${profile.name} and end the call.
                  ${sessionData.resumed && startIndex > 0 ? `
                  RESUME CONTEXT: This candidate's session was interrupted (e.g. a page refresh) and is now resuming.
                  They have ALREADY answered questions 1-${startIndex} from ALL_QUESTIONS. Do NOT re-ask those or
                  repeat the OPENING greeting. Briefly welcome them back, then continue directly with question
                  ${startIndex + 1} from ALL_QUESTIONS.
                  ` : ""}
                  `,
                },
              ],
            },
            voice: { provider: "openai", voiceId: "shimmer" },
            metadata: {
              sessionId: sessionIdRef.current || undefined,
            },
          },
        } as any);
        return;
      } catch (err) {
        console.error("Vapi start failed", err);
      }
    }

    // Mock mode fallback if no Vapi key provided at all
    setMockMode(true);
    setCallStatus("active");
    setStatusMsg("");

    if (sessionData.opening && !sessionData.resumed) {
      appendTranscript("ai", sessionData.opening);
      setIsSpeaking(true);
      try { await speakText(sessionData.opening); } catch {}
      setIsSpeaking(false);
    }

    await askNextQuestion(questionIndexRef.current, questionsRef.current);
  }, [profile, candidateId, jobId, interviewId, vapiKey, appendTranscript, askNextQuestion, finishInterview]);

  // ── End interview early ────────────────────────────────────────────────────

  const endEarly = useCallback(async () => {
    if (callStatusRef.current === "finishing") return;
    vapiRef.current?.stop();
    await finishInterview(answersRef.current);
  }, [finishInterview]);

  // ── Cleanup on unmount ─────────────────────────────────────────────────────

  useEffect(() => {
    return () => {
      vapiRef.current?.stop();
      if (mediaRecorderRef.current?.state === "recording") {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  // ── Render ─────────────────────────────────────────────────────────────────

  const isActive = callStatus === "active";
  const isLoading = callStatus === "starting" || callStatus === "finishing";

  return (
    <div className="flex h-full gap-4 overflow-hidden">
      {/* Main interview area */}
      <div className="flex flex-1 flex-col gap-4 overflow-hidden">
        {/* Voice mode unavailable banner */}
        {voiceUnavailableReason && (callStatus === "inactive" || mockMode) && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-700/40 bg-amber-900/20 px-4 py-2.5 text-xs text-amber-200">
            <span className="mt-0.5">ℹ️</span>
            <span>{voiceUnavailableReason}</span>
          </div>
        )}

        {/* Status bar */}
        <div className="flex items-center justify-between rounded-xl border border-gray-700 bg-gray-800 px-4 py-2">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                isActive ? "animate-pulse bg-emerald-400" : isLoading ? "animate-pulse bg-amber-400" : "bg-gray-500"
              }`}
            />
            <span className="text-sm font-semibold text-white">
              {callStatus === "inactive"
                ? "Ready to Start"
                : callStatus === "starting"
                ? "Preparing Interview…"
                : callStatus === "finishing"
                ? "Generating Report…"
                : mockMode
                ? "AI Interview (Text Mode)"
                : "AI Interview (Voice Mode)"}
            </span>
          </div>
          {isActive && (
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span>
                Q {questionIndex + 1} / {effectiveMaxQuestions}
              </span>
              <button
                onClick={endEarly}
                className="rounded-lg bg-red-700 px-3 py-1 text-xs font-semibold text-white hover:bg-red-600"
              >
                End Interview
              </button>
            </div>
          )}
        </div>

        {/* Transcript */}
        <div className="flex-1 overflow-y-auto rounded-xl border border-gray-700 bg-gray-900 p-4">
          {transcript.length === 0 && !isLoading && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-gray-400">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
              </svg>
              <p className="text-sm font-medium">Your AI interview will appear here</p>
            </div>
          )}
          {isLoading && transcript.length === 0 && (
            <div className="flex h-full items-center justify-center">
              <div className="text-center text-gray-400">
                <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-gray-600 border-t-indigo-400" />
                <p className="text-sm">{statusMsg}</p>
              </div>
            </div>
          )}
          {transcript.map((entry, i) => (
            <div
              key={i}
              className={`mb-3 flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm ${
                  entry.role === "ai"
                    ? "rounded-tl-sm bg-indigo-700/70 text-white"
                    : "rounded-tr-sm bg-gray-700 text-gray-100"
                }`}
              >
                <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-widest opacity-60">
                  {entry.role === "ai" ? "AI Interviewer" : "You"}
                </span>
                {entry.text}
              </div>
            </div>
          ))}
          {isSpeaking && (
            <div className="mb-3 flex justify-start">
              <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm bg-indigo-700/50 px-4 py-2.5">
                {[0, 0.2, 0.4].map((d) => (
                  <span
                    key={d}
                    className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-300"
                    style={{ animationDelay: `${d}s` }}
                  />
                ))}
              </div>
            </div>
          )}
          {statusMsg && !isSpeaking && (
            <p className="text-center text-xs text-gray-500 italic">{statusMsg}</p>
          )}
          <div ref={transcriptEndRef} />
        </div>

        {/* Controls */}
        <div className="rounded-xl border border-gray-700 bg-gray-800 p-3">
          {callStatus === "inactive" && (
            <button
              onClick={startInterview}
              className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white transition hover:bg-indigo-500 active:scale-95"
            >
              Start AI Interview
            </button>
          )}

          {isActive && mockMode && (
            <div className="flex gap-2">
              <input
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submitAnswer(userInput);
                  }
                }}
                placeholder="Type your answer…"
                disabled={isSpeaking || isRecording}
                className="flex-1 rounded-xl border border-gray-600 bg-gray-700 px-4 py-2.5 text-sm text-white placeholder-gray-400 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
              />
              {/* Voice record button */}
              <button
                onClick={isRecording ? stopRecording : startRecording}
                disabled={isSpeaking}
                className={`rounded-xl px-3 py-2.5 text-sm font-semibold text-white transition ${
                  isRecording
                    ? "animate-pulse bg-red-600 hover:bg-red-500"
                    : "bg-gray-600 hover:bg-gray-500"
                } disabled:opacity-50`}
                title={isRecording ? "Stop recording" : "Record voice answer"}
              >
                {isRecording ? "⏹" : "🎤"}
              </button>
              <button
                onClick={() => submitAnswer(userInput)}
                disabled={!userInput.trim() || isSpeaking || isRecording}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                Send
              </button>
            </div>
          )}

          {isActive && !mockMode && (
            <p className="text-center text-xs text-gray-400">
              🎙️ Voice mode active — speak naturally to answer questions
            </p>
          )}

          {isLoading && (
            <div className="flex items-center justify-center gap-2 text-sm text-gray-400">
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-gray-600 border-t-indigo-400" />
              {statusMsg}
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
