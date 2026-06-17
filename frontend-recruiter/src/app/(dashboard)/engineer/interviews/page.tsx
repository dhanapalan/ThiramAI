"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";

interface Interview {
  id: string;
  candidateName: string;
  jobTitle: string;
  scheduledAt: string;
  status: string;
  type: string;
  sessionLink: string | null;
}

export default function EngineerInterviewsPage() {
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<Interview[]>("/interviews/my")
      .then(setInterviews)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const upcoming = interviews.filter((i) => i.status === "scheduled").length;

  const statusColor: Record<string, string> = {
    scheduled: "bg-blue-50 text-blue-700",
    in_progress: "bg-yellow-50 text-yellow-700",
    completed: "bg-green-50 text-green-700",
    cancelled: "bg-red-50 text-red-700",
  };

  return (
    <RoleGuard roles={["engineer"]}>
      <h1 className="mb-6 text-xl font-semibold">My Interviews</h1>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total Assigned" value={interviews.length} />
        <StatCard label="Upcoming" value={upcoming} />
        <StatCard
          label="Completed"
          value={interviews.filter((i) => i.status === "completed").length}
        />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : interviews.length === 0 ? (
        <p className="text-sm text-gray-400">No interviews assigned to you.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Scheduled</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {interviews.map((i) => (
                <tr key={i.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium">{i.candidateName}</td>
                  <td className="px-4 py-3 text-gray-500">{i.jobTitle}</td>
                  <td className="px-4 py-3 text-gray-500">{i.type}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {new Date(i.scheduledAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        statusColor[i.status] ?? ""
                      }`}
                    >
                      {i.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {i.status === "scheduled" || i.status === "in_progress" ? (
                      <a
                        href={i.sessionLink ?? "#"}
                        className="text-sm font-medium text-blue-600 hover:underline"
                      >
                        Join Session
                      </a>
                    ) : (
                      <span className="text-gray-400">—</span>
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
