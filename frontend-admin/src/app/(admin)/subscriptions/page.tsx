"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";

interface CompanySubscription {
  company_id: string;
  company_name: string;
  company_slug: string;
  subscription_id: string | null;
  plan: string | null;
  plan_display_name: string | null;
  price_monthly: string | null;
  price_yearly: string | null;
  max_active_jobs: number | null;
  max_users: number | null;
  max_ai_calls_month: number | null;
  max_bgv_month: number | null;
  status: string | null;
  billing_cycle: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  trial_end: string | null;
  cancel_at_period_end: boolean | null;
  stripe_customer_id: string | null;
  active_user_count: number;
  active_job_count: number;
}

interface PlanOption {
  id: string;
  name: string;
  display_name: string;
  price_monthly: string;
  price_yearly: string;
}

const STATUS_OPTIONS = ["active", "trialing", "past_due", "canceled", "unpaid", "paused"];

const statusColor: Record<string, string> = {
  active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  trialing: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  past_due: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  canceled: "bg-red-500/10 text-red-400 border-red-500/20",
  unpaid: "bg-red-500/10 text-red-400 border-red-500/20",
  paused: "bg-gray-500/10 text-gray-400 border-gray-500/20",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString();
}

export default function SubscriptionsPage() {
  const [rows, setRows] = useState<CompanySubscription[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 20;

  const [editing, setEditing] = useState<CompanySubscription | null>(null);
  const [editPlan, setEditPlan] = useState("");
  const [editStatus, setEditStatus] = useState("");
  const [editBillingCycle, setEditBillingCycle] = useState("monthly");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search.trim()) params.set("q", search.trim());
    api
      .get<{ companies: CompanySubscription[]; pagination: { total: number } }>(
        `/admin/subscriptions?${params.toString()}`
      )
      .then((data) => {
        setRows(data.companies ?? []);
        setTotal(data.pagination?.total ?? 0);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    api
      .get<{ plans: PlanOption[] }>("/billing/plans")
      .then((data) => setPlans(data.plans ?? []))
      .catch(() => setPlans([]));
  }, []);

  useEffect(() => {
    if (page === 1) {
      load();
    } else {
      setPage(1);
    }
  }, [search]);

  useEffect(load, [page]);

  const totalPages = Math.ceil(total / limit);

  const openEdit = (row: CompanySubscription) => {
    setEditing(row);
    setEditPlan(row.plan ?? plans[0]?.name ?? "free");
    setEditStatus(row.status ?? "active");
    setEditBillingCycle(row.billing_cycle ?? "monthly");
    setSaveError("");
  };

  const saveEdit = async () => {
    if (!editing) return;
    setSaving(true);
    setSaveError("");
    try {
      await api.patch(`/admin/subscriptions/${editing.company_id}`, {
        plan: editPlan,
        status: editStatus,
        billingCycle: editBillingCycle,
      });
      setEditing(null);
      load();
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "Failed to update subscription");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Subscriptions &amp; Billing</h1>
          <p className="text-sm text-gray-500">
            View and manage each company's plan, billing cycle, and subscription status.
          </p>
        </div>
        <input
          type="text"
          placeholder="Search companies…"
          className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white placeholder-gray-500 backdrop-blur-xl transition-all focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 shadow-inner w-64"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : (
        <>
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 bg-black/20">
                <tr>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Company</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Plan</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Status</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Billing Cycle</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Users / Limit</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Period End / Trial</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {rows.map((row) => (
                  <tr key={row.company_id} className="group transition-colors hover:bg-white/[0.03]">
                    <td className="px-6 py-4 font-semibold text-white">
                      {row.company_name}
                      <div className="text-xs font-normal text-gray-500">{row.company_slug}</div>
                    </td>
                    <td className="px-6 py-4 text-gray-300">
                      {row.plan_display_name || row.plan || "—"}
                      {row.price_monthly !== null && (
                        <div className="text-xs text-gray-500">
                          ${Number(row.price_monthly).toFixed(0)}/mo
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider shadow-sm border ${
                          statusColor[row.status ?? ""] ?? "bg-gray-500/10 text-gray-400 border-gray-500/20"
                        }`}
                      >
                        {row.status ?? "none"}
                      </span>
                      {row.cancel_at_period_end && (
                        <div className="mt-1 text-[10px] uppercase tracking-wide text-amber-400">
                          Cancels at period end
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 text-gray-400">{row.billing_cycle ?? "—"}</td>
                    <td className="px-6 py-4 text-gray-400">
                      {row.active_user_count}
                      {row.max_users !== null && (
                        <span className="text-gray-600"> / {row.max_users === -1 ? "∞" : row.max_users}</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-gray-400">
                      {row.trial_end ? (
                        <span>Trial ends {formatDate(row.trial_end)}</span>
                      ) : (
                        formatDate(row.current_period_end)
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <button
                        onClick={() => openEdit(row)}
                        className="text-sm font-semibold text-violet-400 transition-colors hover:text-violet-300"
                      >
                        Change Plan
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-6 py-8 text-center text-gray-500">
                      No companies found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-4">
              <button
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-gray-300 backdrop-blur-sm transition-all hover:bg-white/10 disabled:opacity-30"
              >
                Previous
              </button>
              <div className="rounded-xl border border-white/5 bg-black/20 px-4 py-2 text-sm font-medium text-gray-400 shadow-inner">
                Page <span className="text-white">{page}</span> of <span className="text-white">{totalPages}</span>
              </div>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-gray-300 backdrop-blur-sm transition-all hover:bg-white/10 disabled:opacity-30"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-gray-800 bg-gray-900 p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-white">Change Plan — {editing.company_name}</h2>
            {saveError && (
              <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{saveError}</p>
            )}
            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-400">Plan</label>
                <select
                  className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                  value={editPlan}
                  onChange={(e) => setEditPlan(e.target.value)}
                  title="Plan"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.display_name} (${Number(p.price_monthly).toFixed(0)}/mo)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-400">Status</label>
                <select
                  className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  title="Status"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-400">Billing Cycle</label>
                <select
                  className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                  value={editBillingCycle}
                  onChange={(e) => setEditBillingCycle(e.target.value)}
                  title="Billing Cycle"
                >
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setEditing(null)}
                className="rounded-lg border border-gray-700 px-4 py-2 text-sm font-medium text-gray-300 hover:bg-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={saveEdit}
                disabled={saving}
                className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mt-10 rounded-xl border border-gray-800 bg-gray-900 p-6">
        <h2 className="text-lg font-semibold text-white">Plan Catalog</h2>
        <p className="mt-1 text-sm text-gray-500">
          The plan tiers below are the live catalog (`subscription_plans`) used for billing limits and Stripe pricing.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {plans.map((plan) => (
            <div key={plan.id} className="flex flex-col rounded-xl border border-gray-800 bg-black/20 p-5">
              <h3 className="text-lg font-semibold text-white">{plan.display_name}</h3>
              <p className="mt-1 text-2xl font-bold text-violet-400">
                ${Number(plan.price_monthly).toFixed(0)}/mo
              </p>
              <p className="mt-1 text-xs text-gray-500">
                or ${Number(plan.price_yearly).toFixed(0)}/yr
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
