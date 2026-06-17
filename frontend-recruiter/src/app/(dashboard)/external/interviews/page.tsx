"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";

interface AssignedInterview {
  id: string;
  candidateName: string;
  jobTitle: string;
  company: string;
  scheduledAt: string;
  status: string;
  sessionLink: string | null;
}

export default function ExternalInterviewsPage() {
  const [interviews, setInterviews] = useState<AssignedInterview[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<AssignedInterview[]>("/interviews/assigned")
      .then(setInterviews)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const upcoming = interviews.filter((i) => i.status === "scheduled").length;
  const completed = interviews.filter((i) => i.status === "completed").length;

  return (
    <RoleGuard roles={["external_interviewer"]}>
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Assigned Interviews</h1>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total Assigned" value={interviews.length} />
        <StatCard label="Upcoming" value={upcoming} />
        <StatCard label="Completed" value={completed} />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : interviews.length === 0 ? (
        <p className="text-sm text-gray-500">No interviews assigned yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Scheduled</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {interviews.map((iv) => (
                <tr key={iv.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">{iv.candidateName}</td>
                  <td className="px-4 py-3 text-gray-600">{iv.jobTitle}</td>
                  <td className="px-4 py-3 text-gray-600">{iv.company}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {new Date(iv.scheduledAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        iv.status === "scheduled"
                          ? "bg-blue-100 text-blue-700"
                          : iv.status === "completed"
                          ? "bg-green-100 text-green-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {iv.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {iv.status === "scheduled" && iv.sessionLink && (
                      <a
                        href={iv.sessionLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        Join
                      </a>
                    )}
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
