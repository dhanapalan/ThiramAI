"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ────────────────────────────────────────────────────────────────────

interface CandidateBasic {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
}

interface JobBasic {
  id: string;
  title: string;
}

interface AnswerEvaluationSummary {
  correctness: number;
  depth: number;
  clarity: number;
  overall: number;
  red_flags_count: number;
  answers_evaluated: number;
}

interface AnswerEvaluationItem {
  question_text: string;
  answer_text: string;
  category: string;
  correctness: number;
  depth: number;
  clarity: number;
  overall: number;
  feedback: string;
  red_flags: string[];
}

interface ProctoringFlags {
  tab_switches?: number;
  gaze_violations?: number;
  face_not_detected?: number;
  multiple_faces?: number;
  noise_detected?: number;
  [key: string]: number | undefined;
}

interface Evaluation {
  final_score: number;
  resume_score: number;
  interview_score: number;
  technical_score: number;
  communication_score: number;
  confidence_score: number;
  recommendation: string;
  recommendation_label: string;
  override_recommendation: string | null;
  effective_recommendation: string;
  reasoning: string;
  strengths: string[];
  concerns: string[];
  suggested_next_step: string | null;
  answer_evaluation: AnswerEvaluationSummary | null;
  answer_evaluations: AnswerEvaluationItem[];
  evaluated_at: string;
  proctoring_flags: ProctoringFlags | null;
  overridden_at?: string | null;
  override_reason?: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function scoreColor(score: number) {
  if (score >= 70) return "text-green-700 bg-green-50 border-green-200";
  if (score >= 55) return "text-amber-700 bg-amber-50 border-amber-200";
  return "text-red-700 bg-red-50 border-red-200";
}

function barColor(score: number) {
  if (score >= 70) return "bg-green-500";
  if (score >= 55) return "bg-amber-400";
  return "bg-red-500";
}

// Tailwind width classes for progress bars (5-pt increments)
const W_CLASSES: Record<number, string> = {
  0: "w-0", 5: "w-[5%]", 10: "w-[10%]", 15: "w-[15%]", 20: "w-1/5",
  25: "w-1/4", 30: "w-[30%]", 35: "w-[35%]", 40: "w-2/5", 45: "w-[45%]",
  50: "w-1/2", 55: "w-[55%]", 60: "w-3/5", 65: "w-[65%]", 70: "w-[70%]",
  75: "w-3/4", 80: "w-4/5", 85: "w-[85%]", 90: "w-[90%]", 95: "w-[95%]",
  100: "w-full",
};

function scoreWidth(value: number): string {
  const clamped = Math.min(100, Math.max(0, Math.round(value / 5) * 5));
  return W_CLASSES[clamped] ?? "w-0";
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-gray-500 mb-1">
        <span>{label}</span>
        <span>{value}/100</span>
      </div>
      <div className="h-2 w-full rounded-full bg-gray-100">
        <div
          className={`h-2 rounded-full ${barColor(value)} ${scoreWidth(value)}`}
        />
      </div>
    </div>
  );
}

const recConfig: Record<string, { label: string; color: string; icon: string; bg: string }> = {
  hire: {
    label: "Hire",
    color: "text-green-800 border-green-300",
    bg: "bg-green-50",
    icon: "🟢",
  },
  strong_hire: {
    label: "Strong Hire",
    color: "text-green-800 border-green-300",
    bg: "bg-green-50",
    icon: "🟢",
  },
  hold: {
    label: "Hold",
    color: "text-amber-800 border-amber-300",
    bg: "bg-amber-50",
    icon: "🟡",
  },
  reject: {
    label: "Reject",
    color: "text-red-800 border-red-300",
    bg: "bg-red-50",
    icon: "🔴",
  },
};

function recCfg(rec: string) {
  return (
    recConfig[rec?.toLowerCase()] ?? {
      label: rec ?? "Unknown",
      color: "text-gray-700 border-gray-300",
      bg: "bg-gray-50",
      icon: "⬜",
    }
  );
}

function ScoreCircle({ value, label }: { value: number; label: string }) {
  const cls = scoreColor(value);
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className={`flex h-16 w-16 items-center justify-center rounded-full border-2 text-xl font-bold ${cls}`}
      >
        {value}
      </div>
      <span className="text-xs text-gray-500 text-center">{label}</span>
    </div>
  );
}

function SmallScoreChip({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-500 w-28 shrink-0">{label}</span>
      <div className="flex-1 h-1.5 rounded-full bg-gray-100">
        <div
          className={`h-1.5 rounded-full ${barColor(value)} ${scoreWidth(value)}`}
        />
      </div>
      <span className={`ml-2 text-xs font-semibold ${scoreColor(value).split(" ")[0]}`}>
        {value}
      </span>
    </div>
  );
}

// ─── Answer Card ──────────────────────────────────────────────────────────────

function AnswerCard({ item, index }: { item: AnswerEvaluationItem; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const cfg = recCfg(item.overall >= 70 ? "hire" : item.overall >= 55 ? "hold" : "reject");

  return (
    <div className="rounded-lg border border-gray-200 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-start justify-between gap-3 px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-left"
        aria-expanded={expanded}
      >
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <span className="shrink-0 mt-0.5 text-xs font-mono text-gray-400">
            Q{index + 1}
          </span>
          <span className="text-sm font-medium text-gray-800 line-clamp-2">
            {item.question_text}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-medium ${cfg.bg} ${cfg.color}`}
          >
            {item.category}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-bold ${scoreColor(item.overall)}`}
          >
            {item.overall}
          </span>
          <span className="text-gray-400 text-sm">{expanded ? "▲" : "▼"}</span>
        </div>
      </button>

      {expanded && (
        <div className="px-4 py-4 space-y-4 border-t border-gray-100 bg-white">
          {/* Answer text */}
          <div>
            <p className="text-xs font-semibold text-gray-500 mb-1">Candidate Answer</p>
            <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-lg p-3 border border-gray-100">
              {item.answer_text || "No answer recorded"}
            </p>
          </div>

          {/* Score bars */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-500">Scores</p>
            <ScoreBar label="Correctness" value={item.correctness} />
            <ScoreBar label="Depth" value={item.depth} />
            <ScoreBar label="Clarity" value={item.clarity} />
          </div>

          {/* Feedback */}
          {item.feedback && (
            <div>
              <p className="text-xs font-semibold text-gray-500 mb-1">AI Feedback</p>
              <p className="text-sm text-gray-600 bg-indigo-50 border border-indigo-100 rounded-lg p-3">
                {item.feedback}
              </p>
            </div>
          )}

          {/* Red flags */}
          {item.red_flags && item.red_flags.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-red-600 mb-1">Red Flags</p>
              <div className="flex flex-wrap gap-2">
                {item.red_flags.map((f, i) => (
                  <span
                    key={i}
                    className="inline-block rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs text-red-700"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function EvaluationPage() {
  const { id: candidateId, jobId } = useParams<{ id: string; jobId: string }>();
  const router = useRouter();

  const [candidate, setCandidate] = useState<CandidateBasic | null>(null);
  const [job, setJob] = useState<JobBasic | null>(null);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);

  const [pageLoading, setPageLoading] = useState(true);
  const [evalNotFound, setEvalNotFound] = useState(false);
  const [runningEval, setRunningEval] = useState(false);
  const [runError, setRunError] = useState("");

  // Override state
  const [overrideRec, setOverrideRec] = useState<string>("");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideSaving, setOverrideSaving] = useState(false);
  const [overrideError, setOverrideError] = useState("");
  const [overrideSuccess, setOverrideSuccess] = useState("");

  const loadData = useCallback(async () => {
    setPageLoading(true);
    setEvalNotFound(false);

    try {
      const [cand, j] = await Promise.all([
        api.get<CandidateBasic>(`/candidates/${candidateId}`),
        api.get<JobBasic>(`/jobs/${jobId}`),
      ]);
      setCandidate(cand);
      setJob(j);
    } catch {
      // Non-blocking — continue to try evaluation
    }

    try {
      const ev = await api.get<Evaluation>(`/evaluation/${candidateId}/${jobId}`);
      setEvaluation(ev);
      setOverrideRec(ev.override_recommendation ?? "");
      setOverrideReason(ev.override_reason ?? "");
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 404) {
        setEvalNotFound(true);
      }
    } finally {
      setPageLoading(false);
    }
  }, [candidateId, jobId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRunEvaluation = async () => {
    setRunningEval(true);
    setRunError("");
    try {
      await api.post("/evaluation/run", { candidateId, jobId });
      await loadData();
    } catch {
      setRunError("Failed to run evaluation. Please try again.");
    } finally {
      setRunningEval(false);
    }
  };

  const handleSaveOverride = async () => {
    if (!overrideReason.trim()) {
      setOverrideError("Reason is required when overriding a recommendation.");
      return;
    }
    setOverrideSaving(true);
    setOverrideError("");
    setOverrideSuccess("");
    try {
      await api.patch(`/evaluation/${candidateId}/${jobId}/override`, {
        recommendation: overrideRec,
        reason: overrideReason.trim(),
      });
      setOverrideSuccess("Override saved successfully.");
      await loadData();
      setTimeout(() => setOverrideSuccess(""), 4000);
    } catch {
      setOverrideError("Failed to save override. Please try again.");
    } finally {
      setOverrideSaving(false);
    }
  };

  // ── Loading state
  if (pageLoading) {
    return (
      <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
        <div className="flex items-center justify-center py-24">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="text-sm text-gray-500">Loading evaluation…</p>
          </div>
        </div>
      </RoleGuard>
    );
  }

  const candidateName = candidate
    ? `${candidate.first_name} ${candidate.last_name}`
    : candidateId;

  const jobTitle = job?.title ?? jobId;

  // ── Evaluation not found state
  if (evalNotFound) {
    return (
      <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
        <div className="mx-auto max-w-3xl">
          <NavButtons
            candidateId={candidateId}
            jobId={jobId}
            jobTitle={jobTitle}
            onBack={() => router.push("/recruiter/candidates")}
            onBackToRankings={() =>
              router.push(`/recruiter/candidates?job=${jobId}`)
            }
          />

          <div className="mt-8 rounded-xl border border-gray-200 bg-white p-12 text-center">
            <div className="text-4xl mb-3">📊</div>
            <h2 className="text-lg font-semibold text-gray-900 mb-2">
              No Evaluation Found
            </h2>
            <p className="text-sm text-gray-500 mb-6">
              No AI evaluation has been run for{" "}
              <strong>{candidateName}</strong> against{" "}
              <strong>{jobTitle}</strong> yet.
            </p>
            {runError && (
              <p className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                {runError}
              </p>
            )}
            <button
              type="button"
              onClick={handleRunEvaluation}
              disabled={runningEval}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition"
            >
              {runningEval ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Running Evaluation…
                </>
              ) : (
                "Run AI Evaluation"
              )}
            </button>
          </div>
        </div>
      </RoleGuard>
    );
  }

  if (!evaluation) {
    return (
      <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
        <p className="text-sm text-red-500">Failed to load evaluation data.</p>
      </RoleGuard>
    );
  }

  const ev = evaluation;
  const effRec = ev.effective_recommendation;
  const cfg = recCfg(effRec);

  const procFlags = ev.proctoring_flags ?? {};
  const procEntries = Object.entries(procFlags);

  const procLabelMap: Record<string, string> = {
    tab_switches: "Tab Switches",
    gaze_violations: "Gaze Violations",
    face_not_detected: "Face Not Detected",
    multiple_faces: "Multiple Faces",
    noise_detected: "Noise Detected",
  };

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mx-auto max-w-4xl space-y-6 pb-12">
        {/* ── Nav */}
        <NavButtons
          candidateId={candidateId}
          jobId={jobId}
          jobTitle={jobTitle}
          onBack={() => router.push("/recruiter/candidates")}
          onBackToRankings={() =>
            router.push(`/recruiter/candidates?job=${jobId}`)
          }
        />

        {/* ── Header */}
        <div className="rounded-xl border border-gray-200 bg-white px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1">
                Candidate
              </p>
              <h1 className="text-xl font-bold text-gray-900">{candidateName}</h1>
              {candidate?.email && (
                <p className="text-sm text-gray-500 mt-0.5">{candidate.email}</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1">
                Job
              </p>
              <p className="text-base font-semibold text-gray-800">{jobTitle}</p>
              <p className="text-xs text-gray-400 mt-0.5">
                Evaluated:{" "}
                {new Date(ev.evaluated_at).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </p>
            </div>
          </div>
        </div>

        {/* ── Score Overview */}
        <Section title="Score Overview">
          <div className="flex flex-wrap justify-around gap-4 mb-6">
            <ScoreCircle value={ev.resume_score} label="Resume" />
            <ScoreCircle value={ev.interview_score} label="Interview" />
            <ScoreCircle value={ev.final_score} label="Final Score" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SmallScoreChip label="Technical" value={ev.technical_score} />
            <SmallScoreChip label="Communication" value={ev.communication_score} />
            <SmallScoreChip label="Confidence" value={ev.confidence_score} />
          </div>
        </Section>

        {/* ── Recommendation */}
        <div className={`rounded-xl border-2 ${cfg.color} ${cfg.bg} px-6 py-5`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-2xl">{cfg.icon}</span>
                <span className="text-xl font-bold text-gray-900">
                  {cfg.label}
                </span>
                {ev.recommendation_label && (
                  <span className="text-sm text-gray-600">
                    ({ev.recommendation_label})
                  </span>
                )}
              </div>
              {ev.override_recommendation && (
                <p className="text-xs text-gray-500 mt-0.5">
                  AI recommended:{" "}
                  <strong>{recCfg(ev.recommendation).label}</strong> · Overridden
                  by recruiter
                </p>
              )}
            </div>
            {ev.suggested_next_step && (
              <div className="text-right">
                <p className="text-xs font-semibold text-gray-500 mb-0.5">
                  Suggested Next Step
                </p>
                <p className="text-sm font-medium text-gray-800">
                  {ev.suggested_next_step}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* ── Claude Reasoning */}
        <Section title="Claude Reasoning">
          {ev.reasoning && (
            <div className="mb-5 text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">
              {ev.reasoning}
            </div>
          )}

          {ev.strengths && ev.strengths.length > 0 && (
            <div className="mb-4">
              <p className="text-sm font-semibold text-green-700 mb-2">
                Strengths
              </p>
              <ul className="space-y-1">
                {ev.strengths.map((s, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                    <span className="mt-0.5 text-green-500 shrink-0">✓</span>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ev.concerns && ev.concerns.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-amber-700 mb-2">
                Concerns
              </p>
              <ul className="space-y-1">
                {ev.concerns.map((c, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                    <span className="mt-0.5 text-amber-500 shrink-0">⚠</span>
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!ev.reasoning &&
            (!ev.strengths || ev.strengths.length === 0) &&
            (!ev.concerns || ev.concerns.length === 0) && (
              <p className="text-sm text-gray-400">No reasoning available.</p>
            )}
        </Section>

        {/* ── Answer Breakdown */}
        {ev.answer_evaluations && ev.answer_evaluations.length > 0 && (
          <Section title="Answer Breakdown">
            {ev.answer_evaluation && (
              <div className="mb-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <SummaryTile
                  label="Answers Evaluated"
                  value={String(ev.answer_evaluation.answers_evaluated)}
                />
                <SummaryTile
                  label="Avg Overall"
                  value={String(ev.answer_evaluation.overall)}
                  score={ev.answer_evaluation.overall}
                />
                <SummaryTile
                  label="Avg Correctness"
                  value={String(ev.answer_evaluation.correctness)}
                  score={ev.answer_evaluation.correctness}
                />
                <SummaryTile
                  label="Red Flags"
                  value={String(ev.answer_evaluation.red_flags_count)}
                  danger={ev.answer_evaluation.red_flags_count > 0}
                />
              </div>
            )}
            <div className="space-y-3">
              {ev.answer_evaluations.map((item, i) => (
                <AnswerCard key={i} item={item} index={i} />
              ))}
            </div>
          </Section>
        )}

        {/* ── Proctoring Summary */}
        {procEntries.length > 0 && (
          <Section title="Proctoring Summary">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {procEntries.map(([key, val]) => {
                const isAlert = (val ?? 0) > 0;
                return (
                  <div
                    key={key}
                    className={`rounded-lg border px-4 py-3 ${
                      isAlert
                        ? "border-red-200 bg-red-50"
                        : "border-gray-200 bg-gray-50"
                    }`}
                  >
                    <p
                      className={`text-xs font-medium mb-0.5 ${
                        isAlert ? "text-red-600" : "text-gray-500"
                      }`}
                    >
                      {procLabelMap[key] ?? key.replace(/_/g, " ")}
                    </p>
                    <p
                      className={`text-xl font-bold ${
                        isAlert ? "text-red-700" : "text-gray-700"
                      }`}
                    >
                      {val ?? 0}
                    </p>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {/* ── Recruiter Override */}
        <Section title="Recruiter Override">
          {ev.override_recommendation && ev.overridden_at && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-xs font-semibold text-amber-700 mb-0.5">
                Current Override
              </p>
              <p className="text-sm text-gray-800">
                <strong>{recCfg(ev.override_recommendation).label}</strong>
                {ev.override_reason && ` — "${ev.override_reason}"`}
              </p>
              <p className="text-xs text-gray-400 mt-1">
                Overridden{" "}
                {new Date(ev.overridden_at).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </p>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <p className="text-sm font-medium text-gray-700 mb-2">
                Override AI Recommendation
              </p>
              <div className="flex gap-3">
                {["hire", "hold", "reject"].map((r) => {
                  const c = recCfg(r);
                  const isSelected = overrideRec === r;
                  return (
                    <label
                      key={r}
                      className={`flex items-center gap-2 cursor-pointer rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                        isSelected
                          ? `${c.bg} ${c.color} border-current`
                          : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="override_rec"
                        value={r}
                        checked={isSelected}
                        onChange={() => setOverrideRec(r)}
                        className="sr-only"
                      />
                      {c.icon} {c.label}
                    </label>
                  );
                })}
                {overrideRec && (
                  <button
                    type="button"
                    onClick={() => { setOverrideRec(""); setOverrideReason(""); }}
                    className="text-xs text-gray-400 hover:text-gray-600 underline self-center"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="override-reason"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Reason <span className="text-red-500">*</span>
              </label>
              <textarea
                id="override-reason"
                rows={3}
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Explain why you are overriding the AI recommendation…"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none resize-none"
              />
            </div>

            {overrideError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {overrideError}
              </p>
            )}
            {overrideSuccess && (
              <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
                {overrideSuccess}
              </p>
            )}

            <button
              type="button"
              onClick={handleSaveOverride}
              disabled={overrideSaving || !overrideRec}
              className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
            >
              {overrideSaving ? "Saving…" : "Save Override"}
            </button>
          </div>
        </Section>
      </div>
    </RoleGuard>
  );
}

// ─── Shared sub-components ────────────────────────────────────────────────────

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-6 py-5">
      <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-4">
        {title}
      </h2>
      {children}
    </div>
  );
}

function NavButtons({
  candidateId,
  jobId,
  jobTitle,
  onBack,
  onBackToRankings,
}: {
  candidateId: string;
  jobId: string;
  jobTitle: string;
  onBack: () => void;
  onBackToRankings: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        ← Back to Candidates
      </button>
      <span className="text-gray-300">|</span>
      <button
        type="button"
        onClick={onBackToRankings}
        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        ← Back to Job Rankings ({jobTitle})
      </button>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  score,
  danger,
}: {
  label: string;
  value: string;
  score?: number;
  danger?: boolean;
}) {
  const textColor =
    danger
      ? "text-red-700"
      : score !== undefined
      ? score >= 70
        ? "text-green-700"
        : score >= 55
        ? "text-amber-700"
        : "text-red-700"
      : "text-gray-900";

  const bg =
    danger
      ? "bg-red-50 border-red-200"
      : "bg-gray-50 border-gray-200";

  return (
    <div className={`rounded-lg border px-3 py-2.5 ${bg}`}>
      <p className="text-xs text-gray-500 mb-0.5">{label}</p>
      <p className={`text-lg font-bold ${textColor}`}>{value}</p>
    </div>
  );
}
