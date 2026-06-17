"use client";

import { useEffect, useState, useRef, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { candidateApi } from "@/lib/api";
import { useProctoring } from "@/hooks/use-proctoring";
import dynamic from "next/dynamic";

const MonacoEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.default), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-gray-400">Loading editor…</div>,
});

interface TestCase {
  input: string;
  expected_output: string;
}

interface Submission {
  id: string;
  question_id: string;
  code: string;
  language: string;
  score: number;
  status: string;
}

interface Question {
  id: string;
  problem_statement: string;
  difficulty: string;
  language_support: string[];
  starter_code: Record<string, string>;
  test_cases: TestCase[];
  max_score: number;
  position: number;
}

interface SessionData {
  session_id: string;
  test_title: string;
  test_description: string;
  time_limit: number;
  remaining_seconds: number;
  questions: Question[];
  existing_submissions: Submission[];
}

interface RunResult {
  stdout: string;
  stderr: string;
  status: string;
  time: string;
  memory: number;
}

interface TestResult {
  input: string;
  expected: string;
  actual: string;
  passed: boolean;
  hidden?: boolean;
}

interface SubmitResult {
  submission_id: string;
  score: number;
  max_score: number;
  results: TestResult[];
}

const LANG_DISPLAY: Record<string, string> = {
  python: "Python",
  javascript: "JavaScript",
  java: "Java",
  cpp: "C++",
  go: "Go",
};

const MONACO_LANG: Record<string, string> = {
  python: "python",
  javascript: "javascript",
  java: "java",
  cpp: "cpp",
  go: "go",
};

function CodingEnvironmentInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [currentQ, setCurrentQ] = useState(0);
  const [language, setLanguage] = useState("");
  const [codes, setCodes] = useState<Record<string, Record<string, string>>>({});
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [runOutput, setRunOutput] = useState<RunResult | null>(null);
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [tab, setTab] = useState<"problem" | "results">("problem");
  const [finished, setFinished] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Proctoring ──
  const proctoring = useProctoring({
    sessionId: session?.session_id ?? "",
    sessionType: "coding",
    enabled: !!session && !finished,
  });

  // Start or resume session
  useEffect(() => {
    if (!token) return;
    candidateApi
      .post<SessionData>("/candidate-coding/candidate/start", { invite_token: token })
      .then((data) => {
        setSession(data);
        setRemainingSec(data.remaining_seconds);

        // Restore existing code from submissions
        const existingSubs = data.existing_submissions ?? [];
        const restored: Record<string, Record<string, string>> = {};
        for (const q of (data.questions ?? [])) {
          restored[q.id] = {};
          for (const lang of (q.language_support ?? [])) {
            restored[q.id][lang] = q.starter_code?.[lang] ?? "";
          }
          // Overwrite with existing submission code
          const sub = existingSubs.find((s) => s.question_id === q.id);
          if (sub) {
            restored[q.id][sub.language] = sub.code;
          }
        }
        setCodes(restored);

        // Default language
        if ((data.questions ?? []).length > 0) {
          const q = data.questions[0];
          const sub = existingSubs.find((s) => s.question_id === q.id);
          setLanguage(sub?.language ?? (q.language_support ?? [])[0] ?? "python");
        }
      })
      .catch(() => setError("Failed to start assessment. Your invite may be invalid or expired."))
      .finally(() => setLoading(false));
  }, [token]);

  // Countdown timer
  useEffect(() => {
    if (!session || finished) return;
    timerRef.current = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          handleFinish();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [session, finished]);

  const question = session?.questions[currentQ];

  const currentCode = question ? (codes[question.id]?.[language] ?? "") : "";

  const setCode = useCallback(
    (val: string | undefined) => {
      if (!question || val === undefined) return;
      setCodes((prev) => ({
        ...prev,
        [question.id]: { ...(prev[question.id] ?? {}), [language]: val },
      }));
    },
    [question, language]
  );

  const handleRun = async () => {
    if (!question || !session) return;
    setRunning(true);
    setRunOutput(null);
    setSubmitResult(null);
    setTab("results");
    try {
      const res = await candidateApi.post<RunResult>("/candidate-coding/execute/candidate-run", {
        session_id: session.session_id,
        question_id: question.id,
        code: currentCode,
        language,
        stdin: question.test_cases[0]?.input ?? "",
      });
      setRunOutput(res);
    } catch {
      setRunOutput({ stdout: "", stderr: "Execution failed", status: "Error", time: "0", memory: 0 });
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = async () => {
    if (!question || !session) return;
    setSubmitting(true);
    setRunOutput(null);
    setSubmitResult(null);
    setTab("results");
    try {
      const res = await candidateApi.post<SubmitResult>(
        "/candidate-coding/execute/candidate-submit",
        {
          session_id: session.session_id,
          question_id: question.id,
          code: currentCode,
          language,
        }
      );
      setSubmitResult(res);
    } catch {
      setSubmitResult(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinish = async () => {
    if (!session || finished) return;
    setFinishing(true);
    try {
      await candidateApi.post("/candidate-coding/candidate/finish", {
        session_id: session.session_id,
      });
      setFinished(true);
      if (timerRef.current) clearInterval(timerRef.current);
      proctoring.stopProctoring();
    } catch {
      // already finished
      setFinished(true);
    } finally {
      setFinishing(false);
    }
  };

  const switchQuestion = (idx: number) => {
    setCurrentQ(idx);
    setRunOutput(null);
    setSubmitResult(null);
    setTab("problem");
    if (session) {
      const q = session.questions[idx];
      const sub = session.existing_submissions.find((s) => s.question_id === q.id);
      setLanguage(sub?.language ?? q.language_support[0] ?? language);
    }
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const diffColor: Record<string, string> = {
    easy: "bg-green-50 text-green-700",
    medium: "bg-yellow-50 text-yellow-700",
    hard: "bg-red-50 text-red-700",
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <p className="text-sm text-gray-500">Loading assessment…</p>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="text-center">
          <p className="text-sm text-red-600">{error || "Session not found"}</p>
          <a href="/assessments" className="mt-2 inline-block text-sm text-blue-600 hover:underline">
            Back to assessments
          </a>
        </div>
      </div>
    );
  }

  if (finished) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
            <span className="text-2xl">✓</span>
          </div>
          <h2 className="text-lg font-semibold text-gray-800">Assessment Complete</h2>
          <p className="mt-2 text-sm text-gray-500">Your submissions have been recorded.</p>
          <a
            href="/assessments"
            className="mt-4 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Back to Assessments
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-gray-50">
      {/* Top bar */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-2">
        <div className="flex items-center gap-4">
          <h1 className="text-sm font-semibold text-gray-800">{session.test_title}</h1>
          <div className="flex gap-1">
            {session.questions.map((q, i) => (
              <button
                key={q.id}
                onClick={() => switchQuestion(i)}
                className={`rounded px-2 py-1 text-xs font-medium ${
                  i === currentQ
                    ? "bg-blue-100 text-blue-700"
                    : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                }`}
              >
                Q{i + 1}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div
            className={`rounded-lg px-3 py-1 text-sm font-mono font-medium ${
              remainingSec < 300 ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-700"
            }`}
          >
            {formatTime(remainingSec)}
          </div>
          <button
            onClick={handleFinish}
            disabled={finishing}
            className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            {finishing ? "Finishing…" : "Finish Test"}
          </button>
        </div>
      </div>

      {/* Main content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left panel — problem / results */}
        <div className="flex w-[420px] flex-col border-r border-gray-200 bg-white">
          <div className="flex border-b border-gray-200">
            <button
              onClick={() => setTab("problem")}
              className={`flex-1 px-4 py-2 text-sm font-medium ${
                tab === "problem"
                  ? "border-b-2 border-blue-600 text-blue-700"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Problem
            </button>
            <button
              onClick={() => setTab("results")}
              className={`flex-1 px-4 py-2 text-sm font-medium ${
                tab === "results"
                  ? "border-b-2 border-blue-600 text-blue-700"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Results
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {tab === "problem" && question && (
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-gray-800">
                    Question {currentQ + 1}
                  </h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      diffColor[question.difficulty] ?? ""
                    }`}
                  >
                    {question.difficulty}
                  </span>
                  <span className="text-xs text-gray-400">{question.max_score} pts</span>
                </div>
                <div className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">
                  {question.problem_statement}
                </div>

                {question.test_cases.length > 0 && (
                  <div className="mt-4">
                    <h3 className="mb-2 text-xs font-semibold uppercase text-gray-500">
                      Sample Test Cases
                    </h3>
                    {question.test_cases.map((tc, i) => (
                      <div key={i} className="mb-3 rounded-lg bg-gray-50 p-3">
                        <div className="mb-1">
                          <span className="text-xs font-medium text-gray-500">Input:</span>
                          <pre className="mt-0.5 whitespace-pre-wrap font-mono text-xs text-gray-700">
                            {tc.input}
                          </pre>
                        </div>
                        <div>
                          <span className="text-xs font-medium text-gray-500">
                            Expected Output:
                          </span>
                          <pre className="mt-0.5 whitespace-pre-wrap font-mono text-xs text-gray-700">
                            {tc.expected_output}
                          </pre>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "results" && (
              <div>
                {running && <p className="text-sm text-gray-500">Running…</p>}
                {submitting && <p className="text-sm text-gray-500">Submitting…</p>}

                {runOutput && (
                  <div>
                    <h3 className="mb-2 text-xs font-semibold uppercase text-gray-500">
                      Execution Result
                    </h3>
                    <div className="mb-2 flex gap-2 text-xs">
                      <span
                        className={`rounded-full px-2 py-0.5 font-medium ${
                          runOutput.status === "Accepted"
                            ? "bg-green-50 text-green-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {runOutput.status}
                      </span>
                      <span className="text-gray-400">{runOutput.time}s</span>
                      <span className="text-gray-400">{runOutput.memory} KB</span>
                    </div>
                    {runOutput.stdout && (
                      <div className="mb-2">
                        <p className="text-xs font-medium text-gray-500">Output:</p>
                        <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-gray-900 p-3 font-mono text-xs text-green-400">
                          {runOutput.stdout}
                        </pre>
                      </div>
                    )}
                    {runOutput.stderr && (
                      <div>
                        <p className="text-xs font-medium text-gray-500">Error:</p>
                        <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-gray-900 p-3 font-mono text-xs text-red-400">
                          {runOutput.stderr}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {submitResult && (
                  <div>
                    <h3 className="mb-2 text-xs font-semibold uppercase text-gray-500">
                      Submission Result
                    </h3>
                    <div className="mb-3 rounded-lg bg-blue-50 p-3">
                      <p className="text-sm font-semibold text-blue-800">
                        Score: {submitResult.score} / {submitResult.max_score}
                      </p>
                      <p className="text-xs text-blue-600">
                        {submitResult.results.filter((r) => r.passed).length} /{" "}
                        {submitResult.results.length} test cases passed
                      </p>
                    </div>
                    <div className="space-y-2">
                      {submitResult.results.map((r, i) => (
                        <div
                          key={i}
                          className={`rounded-lg p-3 ${
                            r.passed ? "bg-green-50" : "bg-red-50"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium">
                              Test Case {i + 1}
                              {r.hidden && " (Hidden)"}
                            </span>
                            <span
                              className={`text-xs font-medium ${
                                r.passed ? "text-green-700" : "text-red-700"
                              }`}
                            >
                              {r.passed ? "Passed" : "Failed"}
                            </span>
                          </div>
                          {!r.hidden && (
                            <div className="mt-1 text-xs text-gray-600">
                              <p>Input: {r.input}</p>
                              <p>Expected: {r.expected}</p>
                              {!r.passed && <p>Got: {r.actual}</p>}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!running && !submitting && !runOutput && !submitResult && (
                  <p className="text-sm text-gray-400">
                    Run or submit your code to see results here.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right panel — editor */}
        <div className="flex flex-1 flex-col">
          {/* Editor toolbar */}
          <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-2">
            <select
              aria-label="Select language"
              className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {question?.language_support.map((l) => (
                <option key={l} value={l}>
                  {LANG_DISPLAY[l] ?? l}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <button
                onClick={handleRun}
                disabled={running || submitting}
                className="rounded-lg border border-gray-300 px-4 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {running ? "Running…" : "▶ Run"}
              </button>
              <button
                onClick={handleSubmit}
                disabled={running || submitting}
                className="rounded-lg bg-green-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
              >
                {submitting ? "Submitting…" : "Submit"}
              </button>
            </div>
          </div>

          {/* Monaco Editor */}
          <div className="flex-1">
            <MonacoEditor
              height="100%"
              language={MONACO_LANG[language] ?? "plaintext"}
              value={currentCode}
              onChange={setCode}
              theme="vs-dark"
              options={{
                fontSize: 14,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 4,
                wordWrap: "on",
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function TakeAssessmentPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center">
          <p className="text-sm text-gray-500">Loading…</p>
        </div>
      }
    >
      <CodingEnvironmentInner />
    </Suspense>
  );
}
