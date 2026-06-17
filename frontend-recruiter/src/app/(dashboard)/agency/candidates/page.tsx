"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";

interface SubmittedCandidate {
  id: string;
  name: string;
  email: string;
  jobTitle: string;
  submittedAt: string;
  status: string;
}

export default function AgencyCandidatesPage() {
  const [candidates, setCandidates] = useState<SubmittedCandidate[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<SubmittedCandidate[]>("/candidates/submitted")
      .then(setCandidates)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const pending = candidates.filter((c) => c.status === "pending").length;
  const accepted = candidates.filter((c) => c.status === "accepted").length;

  return (
    <RoleGuard roles={["agency"]}>
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Submitted Candidates</h1>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total Submitted" value={candidates.length} />
        <StatCard label="Pending Review" value={pending} />
        <StatCard label="Accepted" value={accepted} />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : candidates.length === 0 ? (
        <p className="text-sm text-gray-500">No candidates submitted yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Submitted</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {candidates.map((c) => (
                <tr key={c.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">{c.name}</td>
                  <td className="px-4 py-3 text-gray-600">{c.email}</td>
                  <td className="px-4 py-3 text-gray-600">{c.jobTitle}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {new Date(c.submittedAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        c.status === "accepted"
                          ? "bg-green-100 text-green-700"
                          : c.status === "rejected"
                          ? "bg-red-100 text-red-700"
                          : "bg-yellow-100 text-yellow-700"
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </RoleGuard>
  );
}
