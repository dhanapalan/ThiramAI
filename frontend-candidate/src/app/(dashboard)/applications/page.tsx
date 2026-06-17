"use client";

import { useEffect, useState } from "react";
import { candidateApi } from "@/lib/api";
import { StatCard } from "@/components/stat-card";

interface Application {
  id: string;
  jobTitle: string;
  company: string;
  status: string;
  appliedAt: string;
}

export default function ApplicationsPage() {
  const [apps, setApps] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    candidateApi
      .get<Application[]>("/candidate/applications")
      .then(setApps)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const statusColor: Record<string, string> = {
    applied: "bg-blue-50 text-blue-700",
    screening: "bg-yellow-50 text-yellow-700",
    interviewing: "bg-purple-50 text-purple-700",
    offered: "bg-green-50 text-green-700",
    rejected: "bg-red-50 text-red-700",
    withdrawn: "bg-gray-100 text-gray-600",
  };

  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">My Applications</h1>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total" value={apps.length} />
        <StatCard
          label="In Progress"
          value={apps.filter((a) => !["rejected", "withdrawn"].includes(a.status)).length}
        />
        <StatCard
          label="Offered"
          value={apps.filter((a) => a.status === "offered").length}
        />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : apps.length === 0 ? (
        <p className="text-sm text-gray-400">You haven&apos;t applied to any jobs yet.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Applied</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {apps.map((a) => (
                <tr key={a.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium">{a.jobTitle}</td>
                  <td className="px-4 py-3 text-gray-500">{a.company}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        statusColor[a.status] ?? ""
                      }`}
                    >
                      {a.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {new Date(a.appliedAt).toLocaleDateString()}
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
