"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { candidateApi } from "@/lib/api";
import { StatCard } from "@/components/stat-card";

interface Interview {
  id: string;
  jobTitle: string;
  company: string;
  scheduledAt: string;
  status: string;
  type: string;
  sessionLink: string | null;
}

interface SchedulingInvitation {
  id: string;
  jobTitle: string;
  companyName: string;
  status: string;
  inviteToken: string;
  expiresAt: string;
}

export default function InterviewsPage() {
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [invitations, setInvitations] = useState<SchedulingInvitation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      candidateApi.get<Interview[]>("/candidate/interviews").catch(() => []),
      candidateApi
        .get<SchedulingInvitation[]>("/candidate/schedule/invitations")
        .catch(() => []),
    ]).then(([ivs, invs]) => {
      setInterviews(ivs);
      setInvitations(
        invs.filter((i) => ["pending", "slots_offered"].includes(i.status))
      );
    }).finally(() => setLoading(false));
  }, []);

  const upcoming = interviews.filter((i) => i.status === "scheduled").length;

  const statusColor: Record<string, string> = {
    scheduled: "bg-blue-50 text-blue-700",
    in_progress: "bg-yellow-50 text-yellow-700",
    completed: "bg-green-50 text-green-700",
    cancelled: "bg-red-50 text-red-700",
  };

  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">My Interviews</h1>

      {/* ── Pending scheduling invitations banner ── */}
      {invitations.length > 0 && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="mb-3 text-sm font-semibold text-amber-800">
            {invitations.length === 1
              ? "You have 1 pending interview scheduling request"
              : `You have ${invitations.length} pending interview scheduling requests`}
          </p>
          <ul className="space-y-2">
            {invitations.map((inv) => (
              <li
                key={inv.id}
                className="flex items-center justify-between rounded-lg border border-amber-100 bg-white px-4 py-2 text-sm"
              >
                <span>
                  <span className="font-medium">{inv.jobTitle}</span>
                  {inv.companyName && (
                    <span className="ml-1 text-gray-500">· {inv.companyName}</span>
                  )}
                  <span className="ml-2 text-xs text-gray-400">
                    Expires {new Date(inv.expiresAt).toLocaleDateString()}
                  </span>
                </span>
                <Link
                  href={`/interviews/schedule/${inv.inviteToken}`}
                  className="ml-4 rounded-md bg-amber-500 px-3 py-1 text-xs font-medium text-white hover:bg-amber-600"
                >
                  {inv.status === "slots_offered" ? "Pick a slot" : "View request"}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total" value={interviews.length} />
        <StatCard label="Upcoming" value={upcoming} />
        <StatCard
          label="Completed"
          value={interviews.filter((i) => i.status === "completed").length}
        />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : interviews.length === 0 ? (
        <p className="text-sm text-gray-400">No interviews scheduled.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Scheduled</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {interviews.map((i) => (
                <tr key={i.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium">{i.jobTitle}</td>
                  <td className="px-4 py-3 text-gray-500">{i.company}</td>
                  <td className="px-4 py-3 text-gray-500">{i.type}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {i.scheduledAt ? new Date(i.scheduledAt).toLocaleString() : "—"}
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
                        href={i.sessionLink ? `/interviews/${i.sessionLink}` : "#"}
                        className="text-sm font-medium text-blue-600 hover:underline"
                      >
                        Join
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
    </>
  );
}
