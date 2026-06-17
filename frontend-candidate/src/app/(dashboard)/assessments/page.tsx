"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { candidateApi } from "@/lib/api";

interface Session {
  id: string;
  test_id: string;
  test_title: string;
  test_description: string;
  time_limit: number;
  company_name: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  total_score: number | null;
  max_score: number | null;
  invite_token: string;
}

const statusColor: Record<string, string> = {
  invited: "bg-blue-50 text-blue-700",
  in_progress: "bg-yellow-50 text-yellow-700",
  finished: "bg-green-50 text-green-700",
  timed_out: "bg-red-50 text-red-700",
};

export default function CandidateAssessmentsPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    candidateApi
      .get<Session[]>("/candidate-coding/candidate/sessions")
      .then(setSessions)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleStart = (session: Session) => {
    router.push(`/assessments/take?token=${session.invite_token}`);
  };

  return (
    <div>
      <h1 className="mb-6 text-xl font-semibold text-gray-900">Coding Assessments</h1>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-gray-400">No coding assessments assigned yet.</p>
      ) : (
        <div className="space-y-4">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-5"
            >
              <div>
                <h3 className="font-medium text-gray-800">{s.test_title}</h3>
                <p className="mt-1 text-sm text-gray-500">{s.company_name}</p>
                <div className="mt-2 flex gap-3 text-xs text-gray-400">
                  <span>{s.time_limit} min</span>
                  {s.total_score != null && (
                    <>
                      <span>•</span>
                      <span>
                        Score: {s.total_score}/{s.max_score}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    statusColor[s.status] ?? "bg-gray-100 text-gray-600"
                  }`}
                >
                  {s.status.replace("_", " ")}
                </span>
                {(s.status === "invited" || s.status === "in_progress") && (
                  <button
                    onClick={() => handleStart(s)}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    {s.status === "in_progress" ? "Resume" : "Start"}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
