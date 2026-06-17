"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";

interface NavGroup {
  heading: string;
  items: { label: string; href: string; icon: string }[];
}

const NAV: NavGroup[] = [
  {
    heading: "Overview",
    items: [
      { label: "Platform Dashboard", href: "/dashboard", icon: "📊" },
    ],
  },
  {
    heading: "Tenants",
    items: [
      { label: "Companies", href: "/companies", icon: "🏢" },
      { label: "Subscriptions", href: "/subscriptions", icon: "💳" },
    ],
  },
  {
    heading: "Users & Security",
    items: [
      { label: "All Users", href: "/users", icon: "👥" },
      { label: "Roles & Permissions", href: "/roles", icon: "🔑" },
      { label: "Security", href: "/security", icon: "🛡️" },
    ],
  },
  {
    heading: "Configuration",
    items: [
      { label: "Job Stream Types", href: "/job-categories", icon: "📂" },
    ],
  },
  {
    heading: "AI Platform",
    items: [
      { label: "AI Models", href: "/ai-models", icon: "🤖" },
      { label: "Feature Flags", href: "/feature-flags", icon: "🚩" },
    ],
  },
  {
    heading: "Monitoring",
    items: [
      { label: "System Logs", href: "/logs", icon: "📋" },
      { label: "Usage Analytics", href: "/analytics", icon: "📈" },
    ],
  },
];

export function Sidebar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();

  if (!user) return null;

  return (
    <aside className="relative z-20 flex h-screen w-64 flex-col border-r border-white/10 bg-black/20 backdrop-blur-2xl">
      {/* Brand */}
      <div className="flex flex-col gap-1 border-b border-white/5 px-6 py-5">
        <img
          src="/logo.png"
          alt="ThiramAI"
          className="h-9 w-auto object-contain brightness-0 invert"
          onError={(e) => {
            const el = e.currentTarget;
            el.style.display = "none";
            const fallback = el.nextElementSibling as HTMLElement | null;
            if (fallback) fallback.style.display = "flex";
          }}
        />
        <div className="hidden items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-sm font-bold text-white shadow-lg shadow-violet-500/20">
            T
          </div>
          <p className="text-sm font-bold tracking-tight text-white">ThiramAI</p>
        </div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-violet-400/80">Super Admin</p>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-4 py-6 scrollbar-hide">
        {NAV.map((group) => (
          <div key={group.heading} className="mb-6">
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-wider text-gray-500/80">
              {group.heading}
            </p>
            {group.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`group relative mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-300 ${
                    active
                      ? "bg-white/10 text-white shadow-inner"
                      : "text-gray-400 hover:bg-white/5 hover:text-gray-200"
                  }`}
                >
                  {/* Active highlight bar */}
                  {active && (
                    <span className="absolute left-0 top-1/2 -ml-4 h-1/2 w-1 -translate-y-1/2 rounded-r-full bg-violet-500" />
                  )}
                  
                  <span className={`text-lg transition-transform duration-300 ${active ? "scale-110" : "group-hover:scale-110 group-hover:text-indigo-400"}`}>
                    {item.icon}
                  </span>
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* User footer */}
      <div className="border-t border-white/5 bg-white/[0.02] px-6 py-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="truncate text-sm font-semibold text-white">
              {user.firstName ?? user.email}
            </p>
            <p className="text-xs text-indigo-400">Platform Admin</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="mt-3 w-full rounded-lg bg-white/5 py-2 text-xs font-semibold text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
        >
          Sign out
        </button>
      </div>
    </aside>
  );
}
