"use client";

import { useEffect, useState } from "react";
import { candidateApi } from "@/lib/api";
import { useCandidateAuth } from "@/lib/auth";
import Link from "next/link";

interface DashboardStats {
  totalApplications: number;
  activeApplications: number;
  upcomingInterviews: number;
  pendingAssessments: number;
}

export default function DashboardPage() {
  const { candidate } = useCandidateAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);

  useEffect(() => {
    Promise.allSettled([
      candidateApi.get<{ applications: { status: string }[] }>("/candidate/applications"),
      candidateApi.get<{ interviews: { status: string }[] }>("/candidate/interviews"),
      candidateApi.get<{ sessions: { status: string }[] }>("/candidate-coding/candidate/sessions"),
    ]).then(([appsRes, interviewsRes, assessRes]) => {
      const apps = appsRes.status === "fulfilled" ? (appsRes.value as any) : [];
      const interviews = interviewsRes.status === "fulfilled" ? (interviewsRes.value as any) : [];
      const assessments = assessRes.status === "fulfilled" ? (assessRes.value as any) : [];

      const appsArr = Array.isArray(apps) ? apps : apps.applications ?? [];
      const interviewsArr = Array.isArray(interviews) ? interviews : interviews.interviews ?? [];
      const assessArr = Array.isArray(assessments) ? assessments : assessments.sessions ?? [];

      setStats({
        totalApplications: appsArr.length,
        activeApplications: appsArr.filter((a: any) =>
          ["applied", "screening", "interviewing"].includes(a.status)
        ).length,
        upcomingInterviews: interviewsArr.filter((i: any) =>
          i.status === "scheduled" || i.status === "pending"
        ).length,
        pendingAssessments: assessArr.filter((s: any) =>
          s.status === "invited" || s.status === "in_progress"
        ).length,
      });
    });
  }, []);

  const quickLinks = [
    { href: "/jobs", label: "Browse Jobs", desc: "Find new opportunities", color: "bg-blue-50 border-blue-200 text-blue-700" },
    { href: "/applications", label: "My Applications", desc: "Track application status", color: "bg-purple-50 border-purple-200 text-purple-700" },
    { href: "/interviews", label: "Interviews", desc: "View scheduled interviews", color: "bg-green-50 border-green-200 text-green-700" },
    { href: "/assessments", label: "Assessments", desc: "Complete coding tests", color: "bg-orange-50 border-orange-200 text-orange-700" },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">
          Welcome back{candidate ? `, ${candidate.firstName}` : ""}
        </h1>
        <p className="mt-1 text-sm text-gray-500">Here's an overview of your job search activity.</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { label: "Total Applications", value: stats?.totalApplications ?? "—", href: "/applications" },
          { label: "Active Applications", value: stats?.activeApplications ?? "—", href: "/applications" },
          { label: "Upcoming Interviews", value: stats?.upcomingInterviews ?? "—", href: "/interviews" },
          { label: "Pending Assessments", value: stats?.pendingAssessments ?? "—", href: "/assessments" },
        ].map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="rounded-xl border border-gray-200 bg-white p-5 hover:border-blue-300 hover:shadow-sm transition-all"
          >
            <p className="text-2xl font-bold text-gray-900">{s.value}</p>
            <p className="mt-1 text-xs text-gray-500">{s.label}</p>
          </Link>
        ))}
      </div>

      {/* Quick links */}
      <div>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-gray-400">Quick Access</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {quickLinks.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`rounded-xl border p-4 transition-opacity hover:opacity-80 ${l.color}`}
            >
              <p className="font-semibold text-sm">{l.label}</p>
              <p className="mt-0.5 text-xs opacity-75">{l.desc}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
