"use client";

import { useEffect, useState, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Plan {
  id: string;
  name: string;
  display_name: string;
  price_monthly: string;
  price_yearly: string;
  max_active_jobs: number;
  max_users: number;
  max_ai_calls_month: number;
  max_bgv_month: number;
  features: string[];
  sort_order: number;
}

interface Subscription {
  sub_id: string;
  plan_name: string;
  display_name: string;
  status: string;
  billing_cycle: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  cancel_at_period_end: boolean;
  current_period_start: string | null;
  current_period_end: string | null;
  trial_end: string | null;
  price_monthly: string;
  price_yearly: string;
  max_active_jobs: number;
  max_users: number;
  max_ai_calls_month: number;
  max_bgv_month: number;
  features: string[];
}

interface Usage {
  activeJobs: number;
  activeUsers: number;
  aiCallsMonth: number;
  bgvChecksMonth: number;
  period: string;
}

interface Invoice {
  id: string;
  stripe_invoice_id: string | null;
  amount_cents: number;
  currency: string;
  status: string;
  description: string | null;
  pdf_url: string | null;
  hosted_url: string | null;
  period_start: string | null;
  period_end: string | null;
  paid_at: string | null;
  created_at: string;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function UsageBar({
  label, used, limit,
}: { label: string; used: number; limit: number }) {
  const unlimited = limit === -1;
  const pct = unlimited ? 0 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
  const color = unlimited
    ? "bg-green-400"
    : pct >= 90 ? "bg-red-400"
    : pct >= 70 ? "bg-yellow-400"
    : "bg-indigo-500";

  return (
    <div>
      <div className="flex justify-between text-xs text-gray-600 mb-1">
        <span>{label}</span>
        <span className="font-medium">
          {used} / {unlimited ? "∞" : limit}
          {!unlimited && <span className="text-gray-400 ml-1">({pct}%)</span>}
        </span>
      </div>
      {!unlimited && (
        <div className="h-1.5 rounded-full bg-gray-100">
          <div className={`h-1.5 rounded-full ${color} transition-all`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

const STATUS_BADGE: Record<string, string> = {
  active:   "bg-green-100 text-green-700",
  trialing: "bg-blue-100 text-blue-700",
  past_due: "bg-red-100 text-red-700",
  canceled: "bg-gray-100 text-gray-500",
  unpaid:   "bg-red-100 text-red-700",
  paused:   "bg-yellow-100 text-yellow-700",
};

const INV_BADGE: Record<string, string> = {
  paid:   "bg-green-100 text-green-700",
  open:   "bg-yellow-100 text-yellow-700",
  void:   "bg-gray-100 text-gray-500",
  draft:  "bg-gray-100 text-gray-500",
  uncollectible: "bg-red-100 text-red-700",
};

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function BillingPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("manage_billing");
  const canView   = hasPermission("view_billing") || canManage;

  const searchParams = useSearchParams();
  const checkoutResult = searchParams.get("checkout");

  const [plans, setPlans]           = useState<Plan[]>([]);
  const [sub, setSub]               = useState<Subscription | null>(null);
  const [usage, setUsage]           = useState<Usage | null>(null);
  const [invoices, setInvoices]     = useState<Invoice[]>([]);
  const [loading, setLoading]       = useState(true);
  const [actionLoading, setActionLoading] = useState("");
  const [billingCycle, setBillingCycle]   = useState<"monthly" | "yearly">("monthly");
  const [tab, setTab]               = useState<"overview" | "plans" | "invoices">("overview");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [plansData, subData, invData] = await Promise.all([
        api.get<{ plans: Plan[] }>("/billing/plans"),
        canView ? api.get<{ subscription: Subscription; usage: Usage }>("/billing/subscription") : null,
        canView ? api.get<{ invoices: Invoice[] }>("/billing/invoices") : null,
      ]);
      setPlans(plansData.plans);
      if (subData) { setSub(subData.subscription); setUsage(subData.usage); }
      if (invData) setInvoices(invData.invoices);
    } catch { /* silent */ } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleCheckout = async (planName: string) => {
    setActionLoading(`checkout-${planName}`);
    try {
      const data = await api.post<{ url: string }>("/billing/checkout", { planName, billingCycle });
      window.location.href = data.url;
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to start checkout");
    } finally {
      setActionLoading("");
    }
  };

  const handlePortal = async () => {
    setActionLoading("portal");
    try {
      const data = await api.post<{ url: string }>("/billing/portal", {});
      window.location.href = data.url;
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to open billing portal");
    } finally {
      setActionLoading("");
    }
  };

  const handleCancel = async () => {
    if (!confirm("Are you sure? Your subscription will remain active until the end of the current period.")) return;
    setActionLoading("cancel");
    try {
      await api.post("/billing/cancel", {});
      await fetchData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to cancel subscription");
    } finally {
      setActionLoading("");
    }
  };

  const handleReactivate = async () => {
    setActionLoading("reactivate");
    try {
      await api.post("/billing/reactivate", {});
      await fetchData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to reactivate subscription");
    } finally {
      setActionLoading("");
    }
  };

  const stripeConfigured = Boolean(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);

  if (!canView) {
    return (
      <div className="p-6 text-center text-gray-500 text-sm">
        You don&apos;t have permission to view billing information.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Billing & Subscription</h1>
          <p className="text-sm text-gray-500 mt-0.5">Manage your plan, usage, and invoices</p>
        </div>
        {canManage && sub?.stripe_customer_id && (
          <button type="button" onClick={handlePortal}
            disabled={actionLoading === "portal"}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-50">
            {actionLoading === "portal" ? "Opening…" : "Manage in Stripe"}
          </button>
        )}
      </div>

      {/* Checkout result banner */}
      {checkoutResult === "success" && (
        <div className="rounded-xl bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
          Payment successful! Your plan has been updated.
        </div>
      )}
      {checkoutResult === "canceled" && (
        <div className="rounded-xl bg-yellow-50 border border-yellow-200 px-4 py-3 text-sm text-yellow-800">
          Checkout was cancelled. No changes were made.
        </div>
      )}

      {/* Current Plan + Usage */}
      {sub && usage && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Plan card */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wide font-medium">Current Plan</p>
                <p className="text-2xl font-bold text-gray-900 mt-1">{sub.display_name}</p>
                <p className="text-sm text-gray-500 mt-0.5 capitalize">{sub.billing_cycle} billing</p>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_BADGE[sub.status] ?? "bg-gray-100 text-gray-600"}`}>
                {sub.status.replace("_", " ")}
              </span>
            </div>

            {sub.current_period_end && (
              <p className="mt-4 text-xs text-gray-400">
                {sub.cancel_at_period_end
                  ? `Cancels on ${new Date(sub.current_period_end).toLocaleDateString()}`
                  : `Renews on ${new Date(sub.current_period_end).toLocaleDateString()}`}
              </p>
            )}
            {sub.trial_end && new Date(sub.trial_end) > new Date() && (
              <p className="mt-1 text-xs text-blue-600">
                Trial ends {new Date(sub.trial_end).toLocaleDateString()}
              </p>
            )}

            {canManage && (
              <div className="mt-4 flex gap-2">
                {sub.cancel_at_period_end ? (
                  <button type="button" onClick={handleReactivate}
                    disabled={actionLoading === "reactivate"}
                    className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50">
                    {actionLoading === "reactivate" ? "…" : "Reactivate"}
                  </button>
                ) : sub.plan_name !== "free" && (
                  <button type="button" onClick={handleCancel}
                    disabled={actionLoading === "cancel"}
                    className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">
                    {actionLoading === "cancel" ? "…" : "Cancel Plan"}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Usage */}
          <div className="lg:col-span-2 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-xs text-gray-500 uppercase tracking-wide font-medium mb-4">
              Usage — {usage.period}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <UsageBar label="Active Jobs"       used={usage.activeJobs}     limit={sub.max_active_jobs} />
              <UsageBar label="Team Members"      used={usage.activeUsers}    limit={sub.max_users} />
              <UsageBar label="AI Calls (month)"  used={usage.aiCallsMonth}   limit={sub.max_ai_calls_month} />
              <UsageBar label="BGV Checks (month)" used={usage.bgvChecksMonth} limit={sub.max_bgv_month} />
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="flex gap-6">
          {(["overview", "plans", "invoices"] as const).map(t => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={`pb-3 text-sm font-medium border-b-2 capitalize transition-colors ${
                tab === t
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}>
              {t}
            </button>
          ))}
        </nav>
      </div>

      {loading ? (
        <div className="flex h-32 items-center justify-center text-gray-400">Loading…</div>
      ) : (
        <>
          {/* ── Overview tab ── */}
          {tab === "overview" && sub && (
            <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-gray-700 mb-4">Plan Entitlements</h2>
              <ul className="space-y-2">
                {(sub.features ?? []).map((f: string) => (
                  <li key={f} className="flex items-center gap-2 text-sm text-gray-700">
                    <span className="text-green-500 font-bold">✓</span> {f}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* ── Plans tab ── */}
          {tab === "plans" && (
            <div className="space-y-4">
              {canManage && (
                <div className="flex items-center gap-3">
                  <span className="text-sm text-gray-600">Billing cycle:</span>
                  <div className="flex rounded-lg border border-gray-300 overflow-hidden">
                    <button type="button"
                      onClick={() => setBillingCycle("monthly")}
                      className={`px-4 py-1.5 text-sm font-medium ${billingCycle === "monthly" ? "bg-indigo-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                      Monthly
                    </button>
                    <button type="button"
                      onClick={() => setBillingCycle("yearly")}
                      className={`px-4 py-1.5 text-sm font-medium ${billingCycle === "yearly" ? "bg-indigo-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                      Yearly <span className="text-xs text-green-500 font-semibold ml-1">–17%</span>
                    </button>
                  </div>
                </div>
              )}

              {!stripeConfigured && canManage && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">
                  Stripe is not configured. Set <code className="bg-amber-100 px-1 rounded">NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY</code> and <code className="bg-amber-100 px-1 rounded">STRIPE_SECRET_KEY</code> to enable payments.
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {plans.map(plan => {
                  const isCurrent = sub?.plan_name === plan.name;
                  const price = billingCycle === "yearly"
                    ? (parseFloat(plan.price_yearly) / 12).toFixed(0)
                    : parseFloat(plan.price_monthly).toFixed(0);
                  const isFree = plan.name === "free";

                  return (
                    <div key={plan.id} className={`rounded-xl border p-5 ${
                      isCurrent ? "border-indigo-400 bg-indigo-50" : "border-gray-200 bg-white"
                    } shadow-sm flex flex-col`}>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="font-bold text-gray-900">{plan.display_name}</h3>
                        {isCurrent && (
                          <span className="text-xs bg-indigo-600 text-white rounded-full px-2 py-0.5">Current</span>
                        )}
                      </div>
                      <div className="mb-4">
                        {isFree ? (
                          <p className="text-3xl font-bold text-gray-900">Free</p>
                        ) : (
                          <p className="text-3xl font-bold text-gray-900">
                            ${price}<span className="text-sm font-normal text-gray-500">/mo</span>
                          </p>
                        )}
                        {!isFree && billingCycle === "yearly" && (
                          <p className="text-xs text-gray-400 mt-0.5">
                            ${plan.price_yearly}/year, billed annually
                          </p>
                        )}
                      </div>

                      <ul className="space-y-1.5 flex-1 mb-4">
                        {(plan.features ?? []).map((f: string) => (
                          <li key={f} className="text-xs text-gray-600 flex items-start gap-1.5">
                            <span className="text-green-500 mt-0.5">✓</span> {f}
                          </li>
                        ))}
                      </ul>

                      {canManage && !isCurrent && !isFree && (
                        <button type="button"
                          onClick={() => handleCheckout(plan.name)}
                          disabled={!!actionLoading || !stripeConfigured}
                          className="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
                          {actionLoading === `checkout-${plan.name}` ? "Redirecting…" : "Upgrade"}
                        </button>
                      )}
                      {isFree && !isCurrent && (
                        <p className="text-xs text-gray-400 text-center">Downgrade via cancellation</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── Invoices tab ── */}
          {tab === "invoices" && (
            <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
              {invoices.length === 0 ? (
                <div className="flex h-32 items-center justify-center text-sm text-gray-400">
                  No invoices yet.
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-200 bg-gray-50">
                    <tr>
                      {["Date", "Description", "Amount", "Period", "Status", ""].map(h => (
                        <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {invoices.map(inv => (
                      <tr key={inv.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-gray-600 text-xs whitespace-nowrap">
                          {new Date(inv.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-gray-700 max-w-xs truncate">
                          {inv.description ?? "—"}
                        </td>
                        <td className="px-4 py-3 font-medium text-gray-900">
                          ${(inv.amount_cents / 100).toFixed(2)} {inv.currency.toUpperCase()}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-400">
                          {inv.period_start && inv.period_end
                            ? `${new Date(inv.period_start).toLocaleDateString()} – ${new Date(inv.period_end).toLocaleDateString()}`
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${INV_BADGE[inv.status] ?? "bg-gray-100 text-gray-600"}`}>
                            {inv.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex gap-2">
                            {inv.pdf_url && (
                              <a href={inv.pdf_url} target="_blank" rel="noopener noreferrer"
                                className="text-xs text-indigo-600 hover:underline">PDF</a>
                            )}
                            {inv.hosted_url && (
                              <a href={inv.hosted_url} target="_blank" rel="noopener noreferrer"
                                className="text-xs text-gray-500 hover:underline">View</a>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
