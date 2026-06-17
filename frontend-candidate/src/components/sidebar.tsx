"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useCandidateAuth } from "@/lib/auth";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/profile", label: "My Profile" },
  { href: "/jobs", label: "Browse Jobs" },
  { href: "/applications", label: "Applications" },
  { href: "/interviews", label: "Interviews" },
  { href: "/notifications", label: "Notifications" },
  { href: "/assessments", label: "Assessments" },
  { href: "/results", label: "Results" },
];

export function CandidateSidebar() {
  const pathname = usePathname();
  const { candidate, logout } = useCandidateAuth();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const fetchUnread = () => {
      const token = localStorage.getItem("candidate_token");
      if (!token) return;
      const base = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
      fetch(`${base}/candidate/notifications?unread=true`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setUnread(data.unreadCount ?? 0);
        })
        .catch(() => {});
    };
    fetchUnread();
    const id = setInterval(fetchUnread, 60_000);
    return () => clearInterval(id);
  }, []);

  return (
    <aside className="flex h-screen w-56 flex-col border-r border-gray-200 bg-white">
      <div className="border-b border-gray-200 px-4 py-3">
        <img
          src="/logo.svg"
          alt="ThiramAI"
          className="h-8 w-auto object-contain"
        />
      </div>

      <nav className="flex-1 space-y-1 px-2 py-4">
        {NAV.map((n) => {
          const active = pathname.startsWith(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              className={`flex items-center rounded-lg px-3 py-2 text-sm font-medium ${
                active
                  ? "bg-blue-50 text-blue-700"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              <span className="flex-1">{n.label}</span>
              {n.href === "/notifications" && unread > 0 && (
                <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {candidate && (
        <div className="border-t border-gray-200 px-4 py-3">
          <p className="truncate text-sm font-medium">
            {candidate.firstName} {candidate.lastName}
          </p>
          <p className="truncate text-xs text-gray-400">{candidate.email}</p>
          <button
            type="button"
            onClick={logout}
            className="mt-2 text-xs text-red-500 hover:underline"
          >
            Sign out
          </button>
        </div>
      )}
    </aside>
  );
}
