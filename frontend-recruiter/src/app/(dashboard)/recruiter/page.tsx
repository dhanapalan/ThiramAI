"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Briefcase,
  Users,
  KanbanSquare,
  CalendarClock,
  FileSignature,
  BarChart3,
  BookOpen,
  Sparkles,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";
import { useAuth } from "@/lib/auth";

interface QuickLink {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  permissions?: string[];
  accent?: boolean;
}

const QUICK_LINKS: QuickLink[] = [
  { label: "Jobs", description: "Manage open roles and requisitions", href: "/recruiter/jobs", icon: Briefcase, permissions: ["view_jobs"] },
  { label: "Create Job with AI", description: "Generate a job post and screening criteria", href: "/recruiter/jobs/create", icon: Sparkles, permissions: ["create_job"], accent: true },
  { label: "Candidates", description: "Review applicants and resumes", href: "/recruiter/candidates", icon: Users, permissions: ["view_candidates"] },
  { label: "Pipeline", description: "Track candidates through hiring stages", href: "/recruiter/pipeline", icon: KanbanSquare, permissions: ["view_pipeline"] },
  { label: "Interviews", description: "Schedule and run interviews", href: "/recruiter/interviews", icon: CalendarClock, permissions: ["schedule_interview", "view_interviews"] },
  { label: "Offers", description: "Manage and send offer letters", href: "/recruiter/offers", icon: FileSignature, permissions: ["view_pipeline"] },
  { label: "Reports", description: "Hiring funnel and team analytics", href: "/recruiter/reports", icon: BarChart3, permissions: ["view_reports"] },
  { label: "Question Bank", description: "Maintain reusable interview questions", href: "/recruiter/question-bank", icon: BookOpen, permissions: ["create_job", "manage_assessments"] },
];

export default function RecruiterDashboardPage() {
  const { user, hasPermission } = useAuth();
  const [stats, setStats] = useState({ jobs: 0, candidates: 0, upcomingInterviews: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.allSettled([
      api.get<unknown[]>("/jobs"),
      api.get<unknown[]>("/candidates?limit=100"),
      api.get<{ total: number }>("/interviews?status=scheduled&limit=1"),
    ])
      .then(([jobs, candidates, interviews]) => {
        setStats({
          jobs: jobs.status === "fulfilled" && Array.isArray(jobs.value) ? jobs.value.length : 0,
          candidates: candidates.status === "fulfilled" && Array.isArray(candidates.value) ? candidates.value.length : 0,
          upcomingInterviews: interviews.status === "fulfilled" ? interviews.value.total ?? 0 : 0,
        });
      })
      .finally(() => setLoading(false));
  }, []);

  const links = QUICK_LINKS.filter(
    (l) => !l.permissions || l.permissions.some((p) => hasPermission(p))
  );

  const greetingName = user?.firstName ?? user?.email?.split("@")[0] ?? "there";

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "engineer", "admin"]}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-900">Welcome back, {greetingName}</h1>
        <p className="mt-1 text-sm text-gray-500">
          Here&apos;s a quick overview of your hiring workspace.
        </p>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Active Jobs" value={loading ? "…" : stats.jobs} />
        <StatCard label="Candidates" value={loading ? "…" : stats.candidates} sub="recent" />
        <StatCard label="Upcoming Interviews" value={loading ? "…" : stats.upcomingInterviews} />
      </div>

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-400">
        Quick access
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {links.map((link) => {
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`group flex items-start gap-3 rounded-xl border p-4 transition-colors ${
                link.accent
                  ? "border-violet-200 bg-gradient-to-br from-violet-50 to-blue-50 hover:from-violet-100 hover:to-blue-100"
                  : "border-gray-200 bg-white hover:border-blue-200 hover:bg-blue-50/40"
              }`}
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                  link.accent ? "bg-violet-600 text-white" : "bg-gray-100 text-gray-600"
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900">
                  {link.label}
                  {link.accent && (
                    <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      AI
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-gray-500">{link.description}</p>
              </div>
              <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-400" />
            </Link>
          );
        })}
      </div>
    </RoleGuard>
  );
}
