"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";

interface Test {
  id: string;
  title: string;
  description: string;
  time_limit: number;
  is_active: boolean;
  job_title: string | null;
  question_count: number;
  session_count: number;
  created_at: string;
}

export default function AssessmentsPage() {
  const [tests, setTests] = useState<Test[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    api
      .get<{ tests: Test[] } | Test[]>("/coding/tests")
      .then((res) => setTests(Array.isArray(res) ? res : res.tests ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const active = tests.filter((t) => t.is_active).length;
  const totalSessions = tests.reduce((s, t) => s + (t.session_count || 0), 0);

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "engineer", "admin"]}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Coding Assessments</h1>
        <button
          onClick={() => router.push("/recruiter/assessments/create")}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          + New Test
        </button>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total Tests" value={tests.length} />
        <StatCard label="Active" value={active} />
        <StatCard label="Submissions" value={totalSessions} />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : tests.length === 0 ? (
        <p className="text-sm text-gray-400">No coding tests created yet.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Linked Job</th>
                <th className="px-4 py-3">Questions</th>
                <th className="px-4 py-3">Time Limit</th>
                <th className="px-4 py-3">Sessions</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {tests.map((t) => (
                <tr
                  key={t.id}
                  className="cursor-pointer hover:bg-gray-50"
                  onClick={() => router.push(`/recruiter/assessments/${t.id}`)}
                >
                  <td className="px-4 py-3 font-medium text-blue-600">{t.title}</td>
                  <td className="px-4 py-3 text-gray-500">{t.job_title ?? "—"}</td>
                  <td className="px-4 py-3">{t.question_count}</td>
                  <td className="px-4 py-3">{t.time_limit} min</td>
                  <td className="px-4 py-3">{t.session_count}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        t.is_active
                          ? "bg-green-50 text-green-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {t.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {new Date(t.created_at).toLocaleDateString()}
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
