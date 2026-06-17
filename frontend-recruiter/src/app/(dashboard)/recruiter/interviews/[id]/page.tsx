"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { RescheduleModal } from "@/components/reschedule-modal";

interface PanelMember {
  id: string;
  interviewerId: string;
  name: string;
  email: string;
  role: string;
  isLead: boolean;
}

interface Feedback {
  id: string;
  interviewerId: string;
  name: string;
  technicalScore: number;
  communicationScore: number;
  problemSolvingScore: number;
  recommendation: string;
  comments: string;
  submittedAt: string;
}

interface Invitation {
  id: string;
  invitee_email: string;
  invitee_role: string;
  inviteeName: string | null;
  status: string;
  responded_at: string | null;
}

interface AiVoiceAnswer {
  question: string;
  answer: string;
  technical: number;
  communication: number;
  confidence: number;
  feedback?: string;
}

interface AiVoiceReport {
  overall_score?: number;
  recommendation?: string;
  strengths?: string;
  weaknesses?: string;
  technical?: number;
  communication?: number;
  confidence?: number;
  areas_for_improvement?: string[];
  hiring_rationale?: string;
}

interface AiVoiceSession {
  id: string;
  status: string;
  currentIndex: number;
  maxQuestions: number;
  avgTechnical: number;
  avgCommunication: number;
  avgConfidence: number;
  report: AiVoiceReport | null;
  answers: AiVoiceAnswer[] | null;
  startedAt: string;
  completedAt: string | null;
}

interface InterviewDetail {
  id: string;
  title: string;
  status: string;
  scheduled_at: string;
  duration: number;
  interview_type: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  roomId: string | null;
  sessionStatus: string | null;
  panel: PanelMember[] | null;
  feedback: Feedback[] | null;
  aiVoiceSession?: AiVoiceSession | null;
}

export default function InterviewDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [interview, setInterview] = useState<InterviewDetail | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [showReschedule, setShowReschedule] = useState(false);

  const load = useCallback(async () => {
    try {
      const [iv, inv] = await Promise.all([
        api.get<InterviewDetail>(`/interviews/${id}`),
        api.get<Invitation[]>(`/interviews/${id}/invitations`),
      ]);
      setInterview(iv);
      setInvitations(inv);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const cancelInterview = async () => {
    if (!confirm("Cancel this interview?")) return;
    try {
      await api.patch(`/interviews/${id}/cancel`, { reason: "Cancelled" });
      load();
    } catch { /* */ }
  };

  const statusColor: Record<string, string> = {
    scheduled: "bg-blue-50 text-blue-700",
    in_progress: "bg-yellow-50 text-yellow-700",
    completed: "bg-green-50 text-green-700",
    cancelled: "bg-red-50 text-red-700",
  };

  const invStatusColor: Record<string, string> = {
    pending: "text-yellow-600",
    accepted: "text-green-600",
    declined: "text-red-600",
    tentative: "text-gray-600",
  };

  const recColor: Record<string, string> = {
    strong_hire: "bg-green-100 text-green-800",
    hire: "bg-green-50 text-green-700",
    hold: "bg-yellow-50 text-yellow-700",
    reject: "bg-red-50 text-red-700",
  };

  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;
  if (!interview) return <p className="text-sm text-red-500">Interview not found.</p>;

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <button onClick={() => router.back()} className="mb-2 text-sm text-blue-600 hover:underline">
            &larr; Back
          </button>
          <h1 className="text-xl font-semibold">{interview.title}</h1>
        </div>
        <div className="flex gap-2">
          {interview.status === "scheduled" && (
            <>
              <button
                onClick={() => setShowReschedule(true)}
                className="rounded-lg border border-orange-300 px-4 py-2 text-sm font-medium text-orange-600 hover:bg-orange-50"
              >
                Reschedule
              </button>
              <button
                onClick={cancelInterview}
                className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
              >
                Cancel
              </button>
            </>
          )}
          {interview.roomId && (interview.status === "scheduled" || interview.status === "in_progress") && (
            <a
              href={`/interview/room/${interview.roomId}`}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              Join Session
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Details card */}
        <div className="rounded-xl border border-gray-200 bg-white p-5 lg:col-span-2">
          <h2 className="mb-4 text-sm font-semibold uppercase text-gray-500">Interview Details</h2>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-gray-400">Candidate</span>
              <p className="font-medium">{interview.candidateName}</p>
              <p className="text-xs text-gray-400">{interview.candidateEmail}</p>
            </div>
            <div>
              <span className="text-gray-400">Job</span>
              <p className="font-medium">{interview.jobTitle}</p>
            </div>
            <div>
              <span className="text-gray-400">Scheduled</span>
              <p className="font-medium">{new Date(interview.scheduled_at).toLocaleString()}</p>
            </div>
            <div>
              <span className="text-gray-400">Duration</span>
              <p className="font-medium">{interview.duration} minutes</p>
            </div>
            <div>
              <span className="text-gray-400">Type</span>
              <p className="font-medium capitalize">{interview.interview_type.replace("_", " ")}</p>
            </div>
            <div>
              <span className="text-gray-400">Status</span>
              <p>
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[interview.status] ?? ""}`}>
                  {interview.status.replace("_", " ")}
                </span>
              </p>
            </div>
            {interview.roomId && (
              <div className="col-span-2">
                <span className="text-gray-400">Room ID</span>
                <p className="font-mono text-xs">{interview.roomId}</p>
              </div>
            )}
          </div>
        </div>

        {/* Panel card */}
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="mb-4 text-sm font-semibold uppercase text-gray-500">Interview Panel</h2>
          {interview.panel && interview.panel.length > 0 ? (
            <div className="space-y-3">
              {interview.panel.map((p) => (
                <div key={p.interviewerId} className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-gray-400">{p.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">{p.role}</span>
                    {p.isLead && (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">Lead</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-400">No panel members assigned.</p>
          )}
        </div>
      </div>

      {/* Invitations */}
      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
        <h2 className="mb-4 text-sm font-semibold uppercase text-gray-500">Invitations</h2>
        {invitations.length > 0 ? (
          <div className="space-y-2">
            {invitations.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between rounded-lg bg-gray-50 px-4 py-2">
                <div>
                  <span className="text-sm font-medium">{inv.inviteeName || inv.invitee_email}</span>
                  <span className="ml-2 text-xs text-gray-400">{inv.invitee_role}</span>
                </div>
                <span className={`text-sm font-medium ${invStatusColor[inv.status] ?? ""}`}>
                  {inv.status}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-400">No invitations sent.</p>
        )}
      </div>

      {/* Feedback */}
      {interview.feedback && interview.feedback.length > 0 && (
        <div className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="mb-4 text-sm font-semibold uppercase text-gray-500">Feedback</h2>
          <div className="space-y-4">
            {interview.feedback.map((f) => (
              <div key={f.id} className="rounded-lg border border-gray-100 p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-medium">{f.name}</span>
                  {f.recommendation && (
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${recColor[f.recommendation] ?? ""}`}>
                      {f.recommendation.replace("_", " ")}
                    </span>
                  )}
                </div>
                <div className="mb-2 grid grid-cols-3 gap-4 text-sm">
                  <div>
                    <span className="text-gray-400">Technical</span>
                    <p className="font-medium">{f.technicalScore}/10</p>
                  </div>
                  <div>
                    <span className="text-gray-400">Communication</span>
                    <p className="font-medium">{f.communicationScore}/10</p>
                  </div>
                  <div>
                    <span className="text-gray-400">Problem Solving</span>
                    <p className="font-medium">{f.problemSolvingScore}/10</p>
                  </div>
                </div>
                {f.comments && <p className="text-sm text-gray-600">{f.comments}</p>}
                <p className="mt-1 text-xs text-gray-400">{new Date(f.submittedAt).toLocaleString()}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI Voice Interview Results */}
      {interview.aiVoiceSession && (
        <div className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase text-gray-500">AI Voice Interview Results</h2>
            <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
              interview.aiVoiceSession.status === "completed" ? "bg-green-50 text-green-700" : "bg-yellow-50 text-yellow-700"
            }`}>
              {interview.aiVoiceSession.status.replace("_", " ")}
            </span>
          </div>

          <div className="mb-4 grid grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-gray-400">Technical</span>
              <p className="font-medium">{Math.round(interview.aiVoiceSession.avgTechnical ?? 0)}/100</p>
            </div>
            <div>
              <span className="text-gray-400">Communication</span>
              <p className="font-medium">{Math.round(interview.aiVoiceSession.avgCommunication ?? 0)}/100</p>
            </div>
            <div>
              <span className="text-gray-400">Confidence</span>
              <p className="font-medium">{Math.round(interview.aiVoiceSession.avgConfidence ?? 0)}/100</p>
            </div>
          </div>

          <p className="mb-4 text-xs text-gray-400">
            Answered {interview.aiVoiceSession.currentIndex} of {interview.aiVoiceSession.maxQuestions} questions
            {interview.aiVoiceSession.completedAt && ` · Completed ${new Date(interview.aiVoiceSession.completedAt).toLocaleString()}`}
          </p>

          {interview.aiVoiceSession.report && (
            <div className="mb-4 rounded-lg border border-gray-100 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-medium">AI Assessment</span>
                {interview.aiVoiceSession.report.recommendation && (
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${recColor[interview.aiVoiceSession.report.recommendation.toLowerCase().replace(/\s+/g, "_")] ?? "bg-gray-100 text-gray-700"}`}>
                    {interview.aiVoiceSession.report.recommendation}
                  </span>
                )}
              </div>
              {typeof interview.aiVoiceSession.report.overall_score === "number" && (
                <p className="mb-2 text-sm">Overall score: <span className="font-medium">{interview.aiVoiceSession.report.overall_score}/100</span></p>
              )}
              {interview.aiVoiceSession.report.strengths && (
                <p className="mb-1 text-sm text-gray-600"><span className="font-medium text-gray-700">Strengths:</span> {interview.aiVoiceSession.report.strengths}</p>
              )}
              {interview.aiVoiceSession.report.weaknesses && (
                <p className="text-sm text-gray-600"><span className="font-medium text-gray-700">Weaknesses:</span> {interview.aiVoiceSession.report.weaknesses}</p>
              )}
              {interview.aiVoiceSession.report.areas_for_improvement && interview.aiVoiceSession.report.areas_for_improvement.length > 0 && (
                <p className="mt-1 text-sm text-gray-600">
                  <span className="font-medium text-gray-700">Areas for improvement:</span>{" "}
                  {interview.aiVoiceSession.report.areas_for_improvement.join(", ")}
                </p>
              )}
              {interview.aiVoiceSession.report.hiring_rationale && (
                <p className="mt-2 text-sm text-gray-600"><span className="font-medium text-gray-700">Rationale:</span> {interview.aiVoiceSession.report.hiring_rationale}</p>
              )}
            </div>
          )}

          {interview.aiVoiceSession.answers && interview.aiVoiceSession.answers.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm font-medium text-blue-600">
                View transcript ({interview.aiVoiceSession.answers.length} answers)
              </summary>
              <div className="mt-3 space-y-3">
                {interview.aiVoiceSession.answers.map((a, idx) => (
                  <div key={idx} className="rounded-lg bg-gray-50 p-3">
                    <p className="text-sm font-medium text-gray-700">Q{idx + 1}: {a.question}</p>
                    <p className="mt-1 text-sm text-gray-600">{a.answer}</p>
                    <p className="mt-1 text-xs text-gray-400">
                      Technical {a.technical} · Communication {a.communication} · Confidence {a.confidence}
                    </p>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {showReschedule && (
        <RescheduleModal
          open={true}
          interviewId={interview.id}
          currentSchedule={interview.scheduled_at}
          onClose={() => setShowReschedule(false)}
          onRescheduled={load}
        />
      )}
    </RoleGuard>
  );
}
