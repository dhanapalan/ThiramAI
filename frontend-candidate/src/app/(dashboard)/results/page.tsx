"use client";

import { useEffect, useState } from "react";
import { candidateApi } from "@/lib/api";

interface Result {
  id: string;
  jobTitle: string;
  company: string;
  interviewDate: string;
  outcome: string;
  score: number | null;
  feedback: string | null;
}

export default function ResultsPage() {
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    candidateApi
      .get<Result[]>("/candidate/results")
      .then(setResults)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const outcomeColor: Record<string, string> = {
    passed: "bg-green-50 text-green-700",
    failed: "bg-red-50 text-red-700",
    pending: "bg-yellow-50 text-yellow-700",
  };

  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">Interview Results</h1>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : results.length === 0 ? (
        <p className="text-sm text-gray-400">No results available yet.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Interview Date</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Feedback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {results.map((r) => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium">{r.jobTitle}</td>
                  <td className="px-4 py-3 text-gray-500">{r.company}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {new Date(r.interviewDate).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        outcomeColor[r.outcome] ?? ""
                      }`}
                    >
                      {r.outcome}
                    </span>
                  </td>
                  <td className="px-4 py-3">{r.score ?? "—"}</td>
                  <td className="max-w-xs truncate px-4 py-3 text-gray-400">
                    {r.feedback ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
