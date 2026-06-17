"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

interface OfferData {
  id: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  salary: number;
  bonus: number;
  equity: string | null;
  start_date: string;
  offer_status: string;
  expires_at: string | null;
  signed_at: string | null;
  signature_name: string | null;
  notes: string | null;
}

type PageState = "loading" | "ready" | "signing" | "done" | "error";

function StatusBanner({ status, signedAt, signatureName }: {
  status: string;
  signedAt: string | null;
  signatureName: string | null;
}) {
  const map: Record<string, { bg: string; text: string; msg: string }> = {
    accepted: { bg: "bg-green-50 border-green-200", text: "text-green-800", msg: "You have accepted this offer." },
    declined: { bg: "bg-red-50 border-red-200",   text: "text-red-800",   msg: "You have declined this offer." },
    revoked:  { bg: "bg-orange-50 border-orange-200", text: "text-orange-800", msg: "This offer has been revoked by the recruiter." },
    expired:  { bg: "bg-yellow-50 border-yellow-200", text: "text-yellow-800", msg: "This offer has expired." },
  };
  const style = map[status];
  if (!style) return null;
  return (
    <div className={`rounded-xl border px-5 py-4 ${style.bg}`}>
      <p className={`font-semibold ${style.text}`}>{style.msg}</p>
      {signedAt && (
        <p className={`mt-1 text-sm ${style.text}`}>
          Signed by <em>{signatureName}</em> on {new Date(signedAt).toLocaleString()}
        </p>
      )}
    </div>
  );
}

export default function OfferSigningPage() {
  const { token } = useParams<{ token: string }>();
  const [offer, setOffer]         = useState<OfferData | null>(null);
  const [pageState, setPageState] = useState<PageState>("loading");
  const [errorMsg, setErrorMsg]   = useState("");
  const [action, setAction]       = useState<"accept" | "decline" | null>(null);
  const [sigName, setSigName]     = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [declineConfirm, setDeclineConfirm] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE}/offers/sign/${token}`)
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error ?? "Offer not found");
        }
        return res.json() as Promise<OfferData>;
      })
      .then((data) => {
        setOffer(data);
        setPageState("ready");
      })
      .catch((err: unknown) => {
        setErrorMsg(err instanceof Error ? err.message : "Failed to load offer");
        setPageState("error");
      });
  }, [token]);

  const daysUntilExpiry = () => {
    if (!offer?.expires_at) return null;
    const diff = new Date(offer.expires_at).getTime() - Date.now();
    return Math.max(0, Math.ceil(diff / 86_400_000));
  };

  const submitSignature = async () => {
    if (!action) return;
    if (action === "accept" && !sigName.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/offers/sign/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, signatureName: sigName.trim() || undefined }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? "Failed to sign offer");
      }
      // Refresh offer data
      const updated = await fetch(`${API_BASE}/offers/sign/${token}`).then((r) => r.json()) as OfferData;
      setOffer(updated);
      setPageState("done");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (pageState === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  if (pageState === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm text-center">
          <p className="text-4xl mb-4">🔗</p>
          <h1 className="text-xl font-bold text-gray-900 mb-2">Link not found</h1>
          <p className="text-sm text-gray-500">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!offer) return null;

  const isSigned = ["accepted", "declined", "revoked", "expired"].includes(offer.offer_status);
  const days = daysUntilExpiry();

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-4">
      <div className="mx-auto max-w-2xl space-y-6">

        {/* Brand */}
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">T</div>
          <span className="text-sm font-semibold text-gray-700">ThiramAI</span>
        </div>

        {/* Offer card */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
          <div className="bg-blue-600 px-6 py-5">
            <p className="text-xs font-medium text-blue-200 uppercase tracking-widest mb-1">Job Offer Letter</p>
            <h1 className="text-2xl font-bold text-white">{offer.jobTitle}</h1>
            <p className="text-blue-200 text-sm mt-1">
              Prepared for {offer.candidateName} · {offer.candidateEmail}
            </p>
          </div>

          <div className="px-6 py-6 space-y-6">
            {/* Status banners */}
            <StatusBanner status={offer.offer_status} signedAt={offer.signed_at} signatureName={offer.signature_name} />

            {/* Expiry warning */}
            {offer.offer_status === "sent" && days !== null && (
              <div className={`rounded-lg border px-4 py-3 text-sm ${
                days <= 2
                  ? "bg-red-50 border-red-200 text-red-700"
                  : "bg-amber-50 border-amber-200 text-amber-700"
              }`}>
                {days === 0
                  ? "This offer expires today."
                  : `This offer expires in ${days} day${days === 1 ? "" : "s"} — ${new Date(offer.expires_at!).toLocaleDateString()}.`}
              </div>
            )}

            {/* Notes from recruiter */}
            {offer.notes && (
              <div className="rounded-lg bg-blue-50 border border-blue-100 px-4 py-3 text-sm text-blue-800">
                <p className="font-medium mb-1">Message from recruiter:</p>
                <p>{offer.notes}</p>
              </div>
            )}

            {/* Compensation details */}
            <div>
              <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wider mb-3">Compensation</h2>
              <dl className="grid grid-cols-2 gap-4">
                {[
                  { label: "Annual Salary", value: `$${Number(offer.salary).toLocaleString()}` },
                  { label: "Sign-on Bonus", value: offer.bonus > 0 ? `$${Number(offer.bonus).toLocaleString()}` : "—" },
                  { label: "Equity", value: offer.equity || "—" },
                  { label: "Start Date", value: offer.start_date ? new Date(offer.start_date).toLocaleDateString() : "—" },
                ].map(({ label, value }) => (
                  <div key={label} className="rounded-xl bg-gray-50 px-4 py-3">
                    <dt className="text-xs text-gray-500 mb-0.5">{label}</dt>
                    <dd className="text-base font-semibold text-gray-900">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* PDF download */}
            <a
              href={`${API_BASE}/offers/sign/${token}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-sm text-indigo-600 hover:underline"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Download Offer PDF
            </a>

            {/* Signing section */}
            {!isSigned && (
              <div className="border-t border-gray-100 pt-6 space-y-4">
                <h2 className="text-sm font-semibold text-gray-700">Your Response</h2>

                {/* Accept flow */}
                {action === "accept" && (
                  <div className="space-y-3">
                    <p className="text-sm text-gray-600">
                      By typing your name below you confirm that you accept this offer and agree to its terms.
                    </p>
                    <div>
                      <label htmlFor="signame" className="text-xs font-medium text-gray-600">
                        Type your full name to sign *
                      </label>
                      <input
                        id="signame"
                        type="text"
                        value={sigName}
                        onChange={(e) => setSigName(e.target.value)}
                        placeholder="Your full name"
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setAction(null)}
                        className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={submitSignature}
                        disabled={!sigName.trim() || submitting}
                        className="flex-1 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                      >
                        {submitting ? "Submitting…" : "Accept Offer"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Decline flow */}
                {action === "decline" && (
                  <div className="space-y-3">
                    {!declineConfirm ? (
                      <>
                        <p className="text-sm text-gray-600">
                          Are you sure you want to decline this offer? This action cannot be undone.
                        </p>
                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => setAction(null)}
                            className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
                          >
                            Back
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeclineConfirm(true)}
                            className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                          >
                            Yes, decline
                          </button>
                        </div>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={submitSignature}
                        disabled={submitting}
                        className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {submitting ? "Submitting…" : "Confirm Decline"}
                      </button>
                    )}
                  </div>
                )}

                {/* Initial choice */}
                {action === null && (
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => { setAction("accept"); setSigName(""); }}
                      className="flex-1 rounded-xl bg-green-600 px-4 py-3 text-sm font-semibold text-white hover:bg-green-700 shadow-sm"
                    >
                      Accept Offer
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAction("decline"); setDeclineConfirm(false); }}
                      className="flex-1 rounded-xl border border-red-300 px-4 py-3 text-sm font-semibold text-red-600 hover:bg-red-50"
                    >
                      Decline
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <p className="text-sm text-red-600">{errorMsg}</p>
                )}
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-xs text-gray-400">
          ThiramAI · Confidential offer document
        </p>
      </div>
    </div>
  );
}
