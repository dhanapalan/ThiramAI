"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import {
  LayoutDashboard,
  Briefcase,
  Sparkles,
  Users,
  KanbanSquare,
  CalendarClock,
  Video,
  ClipboardCheck,
  ShieldAlert,
  FileSignature,
  BarChart3,
  BookOpen,
  CreditCard,
  Settings,
  Building2,
  UserCog,
  ScrollText,
  Activity,
  MessageSquare,
  Send,
  CalendarCheck,
  FileCheck2,
  Search,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Menu,
  X,
  LogOut,
  type LucideIcon,
} from "lucide-react";

// ─────────────────────────────────────────────────────────────────────────
// Navigation model
// ─────────────────────────────────────────────────────────────────────────

interface NavLeaf {
  label: string;
  href: string;
  icon: LucideIcon;
  roles?: string[];
  permissions?: string[];
  accent?: boolean;
  shortcut?: string;
  /** Key into the live badge-count map fetched from the API */
  badgeKey?: "newCandidates" | "upcomingInterviews";
}

interface NavParent {
  label: string;
  icon: LucideIcon;
  roles?: string[];
  permissions?: string[];
  children: NavLeaf[];
}

type NavEntry = NavLeaf | NavParent;

interface NavGroup {
  title?: string;
  items: NavEntry[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/recruiter", icon: LayoutDashboard, shortcut: "D" },
    ],
  },
  {
    title: "Recruitment",
    items: [
      { label: "Jobs", href: "/recruiter/jobs", icon: Briefcase, permissions: ["view_jobs"], shortcut: "J" },
      {
        label: "Create Job",
        href: "/recruiter/jobs/create",
        icon: Sparkles,
        permissions: ["create_job"],
        accent: true,
      },
      { label: "Candidates", href: "/recruiter/candidates", icon: Users, permissions: ["view_candidates"], shortcut: "C", badgeKey: "newCandidates" },
      { label: "Pipeline", href: "/recruiter/pipeline", icon: KanbanSquare, permissions: ["view_pipeline"], shortcut: "P" },
      {
        label: "Interviews",
        icon: CalendarClock,
        children: [
          { label: "All Interviews", href: "/recruiter/interviews", icon: CalendarClock, permissions: ["schedule_interview", "view_interviews"], shortcut: "I", badgeKey: "upcomingInterviews" },
          { label: "Live Interviews", href: "/recruiter/interviews/live", icon: Video, permissions: ["view_interviews", "conduct_interview"] },
          { label: "Assessments", href: "/recruiter/assessments", icon: ClipboardCheck, permissions: ["manage_assessments", "view_assessments"] },
          { label: "Proctoring", href: "/recruiter/proctoring", icon: ShieldAlert, permissions: ["view_proctoring", "manage_proctoring"] },
        ],
      },
    ],
  },
  {
    title: "Evaluation & Closure",
    items: [
      { label: "Offers", href: "/recruiter/offers", icon: FileSignature, permissions: ["view_pipeline"], shortcut: "O" },
      { label: "Reports", href: "/recruiter/reports", icon: BarChart3, permissions: ["view_reports"], shortcut: "R" },
    ],
  },
  {
    title: "Organization",
    items: [
      { label: "Question Bank", href: "/recruiter/question-bank", icon: BookOpen, permissions: ["create_job", "manage_assessments"], shortcut: "Q" },
    ],
  },
  {
    title: "Your Work",
    items: [
      // Engineer
      { label: "My Interviews", href: "/engineer/interviews", icon: CalendarClock, roles: ["engineer"] },
      { label: "Feedback", href: "/engineer/feedback", icon: MessageSquare, roles: ["engineer"] },
      // Agency
      { label: "Assigned Jobs", href: "/agency/jobs", icon: Building2, permissions: ["view_assigned_jobs"] },
      { label: "Submitted Candidates", href: "/agency/candidates", icon: Send, permissions: ["manage_agency_candidates"] },
      // External Interviewer
      { label: "Assigned Interviews", href: "/external/interviews", icon: CalendarCheck, permissions: ["view_assigned_interviews"] },
      // BGV Partner
      { label: "Verification Requests", href: "/bgv/requests", icon: FileCheck2, permissions: ["view_bgv_requests"] },
    ],
  },
  {
    title: "Account",
    items: [
      { label: "Billing", href: "/billing", icon: CreditCard, permissions: ["view_billing", "manage_billing"] },
      { label: "Settings", href: "/recruiter/settings", icon: Settings, permissions: ["view_company"] },
    ],
  },
];

const ADMIN_NAV: NavLeaf[] = [
  { label: "Overview", href: "/admin", icon: LayoutDashboard, roles: ["admin"] },
  { label: "Companies", href: "/admin/companies", icon: Building2, roles: ["admin"] },
  { label: "Users", href: "/admin/users", icon: UserCog, roles: ["admin"] },
  { label: "Audit Log", href: "/admin/audit", icon: ScrollText, roles: ["admin"] },
  { label: "Queue Health", href: "/admin/queue", icon: Activity, roles: ["admin"] },
  { label: "Settings", href: "/admin/settings", icon: Settings, roles: ["admin"] },
];

// Keyboard shortcuts (top-level, single-key, no modifiers — ignored while typing)
function isLeaf(item: NavEntry): item is NavLeaf {
  return "href" in item;
}

export function Sidebar() {
  const { user, hasRole, hasPermission, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [adminOpen, setAdminOpen] = useState(true);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [badgeCounts, setBadgeCounts] = useState<Record<string, number>>({});

  // Restore persisted collapse / admin-section state
  useEffect(() => {
    const storedCollapsed = localStorage.getItem("sidebar:collapsed");
    if (storedCollapsed) setCollapsed(storedCollapsed === "1");
    const storedAdmin = localStorage.getItem("sidebar:adminOpen");
    if (storedAdmin) setAdminOpen(storedAdmin === "1");
  }, []);

  useEffect(() => {
    document.title = user?.companyName ?? "My Company";
  }, [user?.companyName]);

  // Live badge counts (new candidates awaiting review, upcoming interviews)
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    Promise.allSettled([
      api.get<unknown[]>("/candidates?status=applied&limit=100"),
      api.get<{ total: number }>("/interviews?status=scheduled&limit=1"),
    ]).then(([candidates, interviews]) => {
      if (cancelled) return;
      setBadgeCounts({
        newCandidates:
          candidates.status === "fulfilled" && Array.isArray(candidates.value)
            ? candidates.value.length
            : 0,
        upcomingInterviews:
          interviews.status === "fulfilled" ? interviews.value.total ?? 0 : 0,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [user]);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      localStorage.setItem("sidebar:collapsed", prev ? "0" : "1");
      return !prev;
    });
  };

  const toggleAdmin = () => {
    setAdminOpen((prev) => {
      localStorage.setItem("sidebar:adminOpen", prev ? "0" : "1");
      return !prev;
    });
  };

  const canSee = (item: { roles?: string[]; permissions?: string[] }) => {
    if (item.roles && !hasRole(...item.roles)) return false;
    if (item.permissions && !item.permissions.some((p) => hasPermission(p))) return false;
    return true;
  };

  // Resolve visible groups/items based on role + permission
  const visibleGroups = useMemo(() => {
    if (!user) return [];
    return NAV_GROUPS.map((group) => {
      const items = group.items
        .map((item) => {
          if (isLeaf(item)) {
            return canSee(item) ? item : null;
          }
          const children = item.children.filter(canSee);
          if (children.length === 0) return null;
          return { ...item, children };
        })
        .filter((i): i is NavEntry => i !== null);
      return { ...group, items };
    }).filter((group) => group.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Flat list for global search / keyboard shortcuts
  const flatItems = useMemo(() => {
    const out: NavLeaf[] = [];
    for (const group of visibleGroups) {
      for (const item of group.items) {
        if (isLeaf(item)) out.push(item);
        else out.push(...item.children);
      }
    }
    return out;
  }, [visibleGroups]);

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return flatItems.filter((i) => i.label.toLowerCase().includes(q));
  }, [search, flatItems]);

  // Global keyboard shortcuts for top-level workflow items
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTyping =
        tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable;
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toUpperCase();
      const match = flatItems.find((i) => i.shortcut === key);
      if (match) {
        e.preventDefault();
        router.push(match.href);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [flatItems, router]);

  if (!user) return null;

  const isActive = (href: string) =>
    href === "/recruiter"
      ? pathname === "/recruiter"
      : pathname === href || pathname.startsWith(href + "/");

  const roleBadge = user.roles[0] ?? "user";

  const linkBase =
    "group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors";
  const linkInactive =
    "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800";
  const linkActive = "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400";
  const linkAccent =
    "bg-gradient-to-r from-violet-50 to-blue-50 text-violet-700 hover:from-violet-100 hover:to-blue-100 dark:from-violet-500/10 dark:to-blue-500/10 dark:text-violet-300";

  const renderBadge = (count?: number) => {
    if (!count) return null;
    return (
      <span className="ml-auto inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-blue-600 px-1.5 text-[10px] font-semibold text-white">
        {count}
      </span>
    );
  };

  const renderLeaf = (item: NavLeaf, opts?: { nested?: boolean }) => {
    const active = isActive(item.href);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        title={collapsed ? item.label : undefined}
        className={`${linkBase} ${active ? linkActive : item.accent ? linkAccent : linkInactive} ${
          opts?.nested ? "pl-9" : ""
        } ${collapsed ? "justify-center px-2" : ""}`}
      >
        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
        {!collapsed && (
          <>
            <span className="truncate">{item.label}</span>
            {item.accent && (
              <span className="ml-auto rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                AI
              </span>
            )}
            {renderBadge(item.badgeKey ? badgeCounts[item.badgeKey] : undefined)}
            {item.shortcut && !item.accent && (
              <kbd className="ml-auto hidden rounded border border-gray-200 px-1.5 py-0.5 text-[10px] font-medium text-gray-400 group-hover:inline dark:border-gray-700 dark:text-gray-500">
                {item.shortcut}
              </kbd>
            )}
          </>
        )}
      </Link>
    );
  };

  const renderParent = (item: NavParent) => {
    const childActive = item.children.some((c) => isActive(c.href));
    const isOpen = openGroups[item.label] ?? childActive;
    const Icon = item.icon;

    if (collapsed) {
      // In collapsed mode, render children flattened (icons only) with a divider
      return (
        <div key={item.label} className="space-y-0.5">
          {item.children.map((c) => renderLeaf(c))}
        </div>
      );
    }

    return (
      <div key={item.label}>
        <button
          type="button"
          onClick={() => setOpenGroups((prev) => ({ ...prev, [item.label]: !isOpen }))}
          className={`${linkBase} w-full ${childActive ? linkActive : linkInactive}`}
        >
          <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
          <span className="truncate">{item.label}</span>
          <ChevronDown
            className={`ml-auto h-4 w-4 shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          />
        </button>
        <div
          className={`overflow-hidden transition-all duration-200 ${
            isOpen ? "max-h-96 opacity-100" : "max-h-0 opacity-0"
          }`}
        >
          <div className="mt-0.5 space-y-0.5 pb-1">
            {item.children.map((c) => renderLeaf(c, { nested: true }))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Mobile hamburger */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="fixed left-3 top-3 z-30 flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm md:hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
        aria-label="Open navigation"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-screen flex-col border-r border-gray-200 bg-white transition-all duration-200 dark:border-gray-800 dark:bg-gray-950 md:static md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "w-16" : "w-64"}`}
      >
        {/* Mobile close button */}
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 md:hidden dark:hover:bg-gray-800"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Company brand */}
        <div className={`flex items-center gap-3 border-b border-gray-200 px-4 py-3 dark:border-gray-800 ${collapsed ? "justify-center px-2" : ""}`}>
          {user.companyLogoUrl ? (
            <img
              src={user.companyLogoUrl}
              alt={user.companyName ?? "Company"}
              className="h-9 w-9 shrink-0 rounded-lg border border-gray-200 object-contain p-0.5 dark:border-gray-700"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
              {(user.companyName ?? "?").slice(0, 2).toUpperCase()}
            </div>
          )}
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                {user.companyName ?? "My Company"}
              </p>
              <p className="truncate text-[11px] text-gray-400">
                {user.companyName ?? "Workspace"} • {roleBadge}
              </p>
            </div>
          )}
        </div>

        {/* Search */}
        {!collapsed && (
          <div className="border-b border-gray-100 px-3 py-2 dark:border-gray-800">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="w-full rounded-md border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-2 text-xs text-gray-700 placeholder:text-gray-400 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
              />
            </div>
          </div>
        )}

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {searchResults ? (
            <div className="space-y-0.5">
              {searchResults.length === 0 ? (
                <p className="px-3 py-2 text-xs text-gray-400">No matches</p>
              ) : (
                searchResults.map((item) => renderLeaf(item))
              )}
            </div>
          ) : (
            <>
              {visibleGroups.map((group, idx) => (
                <div key={group.title ?? idx} className={idx > 0 ? "mt-4" : ""}>
                  {group.title && !collapsed && (
                    <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">
                      {group.title}
                    </p>
                  )}
                  <div className="space-y-0.5">
                    {group.items.map((item) => (isLeaf(item) ? renderLeaf(item) : renderParent(item)))}
                  </div>
                </div>
              ))}

              {/* Admin section — visible only to platform admins */}
              {hasRole("admin") && (
                <div className="mt-4">
                  {!collapsed ? (
                    <button
                      type="button"
                      onClick={toggleAdmin}
                      className="mb-1 flex w-full items-center justify-between px-3 text-[10px] font-semibold uppercase tracking-widest text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                    >
                      Admin
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${adminOpen ? "rotate-180" : ""}`} />
                    </button>
                  ) : (
                    <div className="mx-3 mb-1 border-t border-gray-200 dark:border-gray-800" />
                  )}
                  <div
                    className={`space-y-0.5 overflow-hidden transition-all duration-200 ${
                      collapsed || adminOpen ? "max-h-[999px] opacity-100" : "max-h-0 opacity-0"
                    }`}
                  >
                    {ADMIN_NAV.map((item) => {
                      const active = isActive(item.href);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          title={collapsed ? item.label : undefined}
                          className={`${linkBase} ${
                            active
                              ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-400"
                              : linkInactive
                          } ${collapsed ? "justify-center px-2" : ""}`}
                        >
                          <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </nav>

        {/* Collapse toggle (desktop only) */}
        <button
          type="button"
          onClick={toggleCollapsed}
          className="hidden items-center justify-center border-t border-gray-100 py-2 text-gray-400 hover:bg-gray-50 hover:text-gray-600 md:flex dark:border-gray-800 dark:hover:bg-gray-900"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>

        {/* User footer */}
        <div className={`border-t border-gray-200 px-4 py-3 dark:border-gray-800 ${collapsed ? "px-2 text-center" : ""}`}>
          {!collapsed ? (
            <>
              <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                {user.firstName ?? user.email}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{roleBadge}</p>
              <button
                type="button"
                onClick={logout}
                className="mt-2 flex items-center gap-1.5 text-xs text-red-600 hover:underline"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={logout}
              title="Sign out"
              className="flex h-8 w-8 items-center justify-center rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
