"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";

interface Job {
  id: string;
  title: string;
  department: string | null;
  location: string | null;
  status: string;
  applicants: number;
  createdAt: string;
}

export default function JobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    api
      .get<Job[]>("/jobs")
      .then(setJobs)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const open = jobs.filter((j) => j.status === "open").length;
  const closed = jobs.filter((j) => j.status === "closed").length;

  const statusColor: Record<string, string> = {
    open: "bg-green-50 text-green-700",
    closed: "bg-gray-100 text-gray-600",
    draft: "bg-yellow-50 text-yellow-700",
    paused: "bg-orange-50 text-orange-700",
  };

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Jobs</h1>
        <a
          href="/recruiter/jobs/create"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          + Create with AI
        </a>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total Jobs" value={jobs.length} />
        <StatCard label="Open" value={open} />
        <StatCard label="Closed" value={closed} />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : jobs.length === 0 ? (
        <p className="text-sm text-gray-400">No jobs created yet.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Applicants</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {jobs.map((j) => (
                <tr
                  key={j.id}
                  className="cursor-pointer hover:bg-gray-50"
                  onClick={() => router.push(`/recruiter/jobs/${j.id}`)}
                >
                  <td className="px-4 py-3 font-medium text-blue-600">{j.title}</td>
                  <td className="px-4 py-3 text-gray-500">{j.department ?? "—"}</td>
                  <td className="px-4 py-3 text-gray-500">{j.location ?? "—"}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        statusColor[j.status] ?? ""
                      }`}
                    >
                      {j.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">{j.applicants}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {new Date(j.createdAt).toLocaleDateString()}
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
