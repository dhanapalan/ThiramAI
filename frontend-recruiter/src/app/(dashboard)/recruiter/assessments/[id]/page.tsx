"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

interface TestCase {
  input: string;
  expected_output: string;
  is_hidden: boolean;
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

interface Session {
  id: string;
  candidate_id: string;
  candidate_name: string;
  candidate_email: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  total_score: number | null;
  max_score: number | null;
  invite_token: string;
}

interface Submission {
  id: string;
  candidate_id: string;
  candidate_name: string;
  candidate_email: string;
  question_id: string;
  language: string;
  score: number;
  status: string;
  created_at: string;
}

interface TestDetail {
  id: string;
  title: string;
  description: string;
  time_limit: number;
  is_active: boolean;
  job_id: string | null;
  questions: Question[];
  sessions: Session[];
}

type Tab = "questions" | "submissions" | "invite";

const diffColor: Record<string, string> = {
  easy: "bg-green-50 text-green-700",
  medium: "bg-yellow-50 text-yellow-700",
  hard: "bg-red-50 text-red-700",
};

export default function AssessmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [test, setTest] = useState<TestDetail | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("questions");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteCandidateId, setInviteCandidateId] = useState("");
  const [inviteResult, setInviteResult] = useState<{ token: string } | null>(null);
  const [inviting, setInviting] = useState(false);

  const fetchTest = useCallback(() => {
    api
      .get<TestDetail>(`/coding/tests/${id}`)
      .then(setTest)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    fetchTest();
  }, [fetchTest]);

  useEffect(() => {
    if (tab === "submissions") {
      api.get<Submission[]>(`/coding/tests/${id}/submissions`).then(setSubmissions).catch(() => {});
    }
  }, [tab, id]);

  const handleInvite = async () => {
    if (!inviteCandidateId) return;
    setInviting(true);
    try {
      const res = await api.post<{ session_id: string; invite_token: string }>(
        `/coding/tests/${id}/invite`,
        { candidate_id: inviteCandidateId }
      );
      setInviteResult({ token: res.invite_token });
      fetchTest();
    } catch {
      setInviteResult(null);
    } finally {
      setInviting(false);
    }
  };

  const toggleActive = async () => {
    if (!test) return;
    await api.put(`/coding/tests/${id}`, { is_active: !test.is_active });
    fetchTest();
  };

  const tabCls = (t: Tab) =>
    `rounded-lg px-4 py-2 text-sm font-medium ${
      tab === t ? "bg-white text-blue-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
    }`;

  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;
  if (!test) return <p className="text-sm text-red-500">Assessment not found.</p>;

  const totalMax = test.questions.reduce((s, q) => s + q.max_score, 0);

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "engineer", "admin"]}>
      <button
        onClick={() => router.push("/recruiter/assessments")}
        className="mb-4 text-sm text-gray-500 hover:text-gray-700"
      >
        ← Back to Assessments
      </button>

      {/* Header */}
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold">{test.title}</h1>
          <p className="mt-1 text-sm text-gray-500">{test.description}</p>
          <div className="mt-2 flex gap-3 text-xs text-gray-500">
            <span>{test.questions.length} questions</span>
            <span>•</span>
            <span>{test.time_limit} min</span>
            <span>•</span>
            <span>{totalMax} pts max</span>
          </div>
        </div>
        <button
          onClick={toggleActive}
          className={`rounded-lg px-4 py-2 text-sm font-medium ${
            test.is_active
              ? "bg-gray-100 text-gray-700 hover:bg-gray-200"
              : "bg-green-600 text-white hover:bg-green-700"
          }`}
        >
          {test.is_active ? "Deactivate" : "Activate"}
        </button>
      </div>

      {/* Tab bar */}
      <div className="mb-6 flex gap-1 rounded-lg bg-gray-100 p-1">
        <button className={tabCls("questions")} onClick={() => setTab("questions")}>
          Questions ({test.questions.length})
        </button>
        <button className={tabCls("submissions")} onClick={() => setTab("submissions")}>
          Submissions
        </button>
        <button className={tabCls("invite")} onClick={() => setTab("invite")}>
          Invite Candidate
        </button>
      </div>

      {/* Questions tab */}
      {tab === "questions" && (
        <div className="space-y-4">
          {test.questions
            .sort((a, b) => a.position - b.position)
            .map((q, i) => (
              <div key={q.id} className="rounded-xl border border-gray-200 bg-white p-5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold text-gray-700">Q{i + 1}</span>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${diffColor[q.difficulty] ?? ""}`}>
                      {q.difficulty}
                    </span>
                    <span className="text-xs text-gray-400">{q.max_score} pts</span>
                  </div>
                </div>
                <p className="mb-3 whitespace-pre-wrap text-sm text-gray-700">
                  {q.problem_statement}
                </p>
                <div className="mb-2 flex flex-wrap gap-1">
                  {q.language_support.map((l) => (
                    <span key={l} className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
                      {l}
                    </span>
                  ))}
                </div>
                <p className="text-xs text-gray-400">
                  {q.test_cases.length} test cases ({q.test_cases.filter((t) => t.is_hidden).length} hidden)
                </p>
              </div>
            ))}

          <button
            onClick={() => router.push(`/recruiter/assessments/${id}/add-question`)}
            className="w-full rounded-lg border-2 border-dashed border-gray-300 py-3 text-sm text-gray-500 hover:border-blue-400 hover:text-blue-600"
          >
            + Add Question
          </button>
        </div>
      )}

      {/* Submissions tab */}
      {tab === "submissions" && (
        <div>
          {/* Session overview */}
          <h3 className="mb-3 text-sm font-semibold text-gray-700">Sessions</h3>
          {test.sessions.length === 0 ? (
            <p className="mb-6 text-sm text-gray-400">No sessions yet.</p>
          ) : (
            <div className="mb-6 overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Candidate</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Score</th>
                    <th className="px-4 py-3">Started</th>
                    <th className="px-4 py-3">Finished</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {test.sessions.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-800">{s.candidate_name}</p>
                        <p className="text-xs text-gray-400">{s.candidate_email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                            s.status === "finished"
                              ? "bg-green-50 text-green-700"
                              : s.status === "in_progress"
                              ? "bg-blue-50 text-blue-700"
                              : "bg-gray-100 text-gray-600"
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {s.total_score != null ? `${s.total_score} / ${s.max_score}` : "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                        {s.started_at ? new Date(s.started_at).toLocaleString() : "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                        {s.finished_at ? new Date(s.finished_at).toLocaleString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Per-question submissions */}
          <h3 className="mb-3 text-sm font-semibold text-gray-700">Question Submissions</h3>
          {submissions.length === 0 ? (
            <p className="text-sm text-gray-400">No submissions yet.</p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Candidate</th>
                    <th className="px-4 py-3">Language</th>
                    <th className="px-4 py-3">Score</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Submitted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-800">{s.candidate_name}</p>
                      </td>
                      <td className="px-4 py-3 text-gray-500">{s.language}</td>
                      <td className="px-4 py-3">{s.score}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                            s.status === "submitted"
                              ? "bg-green-50 text-green-700"
                              : "bg-gray-100 text-gray-600"
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                        {new Date(s.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Invite tab */}
      {tab === "invite" && (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h3 className="mb-4 text-sm font-semibold text-gray-700">Invite a Candidate</h3>
          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Candidate ID
              </label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                value={inviteCandidateId}
                onChange={(e) => setInviteCandidateId(e.target.value)}
                placeholder="Enter candidate UUID"
              />
            </div>
          </div>
          <button
            onClick={handleInvite}
            disabled={inviting || !inviteCandidateId}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {inviting ? "Inviting…" : "Send Invite"}
          </button>

          {inviteResult && (
            <div className="mt-4 rounded-lg bg-green-50 p-4">
              <p className="text-sm font-medium text-green-800">Invite created!</p>
              <p className="mt-1 text-xs text-green-700">Token:</p>
              <code className="mt-1 block break-all rounded bg-white px-2 py-1 text-xs">
                {inviteResult.token}
              </code>
              <p className="mt-2 text-xs text-gray-500">
                Share this link with the candidate:
              </p>
              <code className="mt-1 block break-all rounded bg-white px-2 py-1 text-xs">
                {typeof window !== "undefined" ? window.location.origin.replace("3001", "3000") : ""}/assessments/take?token={inviteResult.token}
              </code>
            </div>
          )}

          {/* Existing invites */}
          {test.sessions.length > 0 && (
            <div className="mt-6">
              <h4 className="mb-2 text-sm font-medium text-gray-600">Existing Invites</h4>
              <div className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {test.sessions.map((s) => (
                  <div key={s.id} className="flex items-center justify-between px-4 py-2 text-sm">
                    <div>
                      <span className="font-medium text-gray-700">{s.candidate_name}</span>
                      <span className="ml-2 text-xs text-gray-400">{s.candidate_email}</span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        s.status === "finished"
                          ? "bg-green-50 text-green-700"
                          : s.status === "in_progress"
                          ? "bg-blue-50 text-blue-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </RoleGuard>
  );
}
