"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";

interface Offer {
  id: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  salary: number;
  bonus: number;
  equity: string;
  start_date: string;
  offer_status: string;
  signing_token: string | null;
  expires_at: string | null;
  signed_at: string | null;
  signature_name: string | null;
  notes: string | null;
  created_at: string;
}

const STATUS_STYLE: Record<string, string> = {
  draft:    "bg-gray-100 text-gray-700",
  sent:     "bg-blue-100 text-blue-700",
  accepted: "bg-green-100 text-green-700",
  declined: "bg-red-100 text-red-700",
  revoked:  "bg-orange-100 text-orange-700",
  expired:  "bg-yellow-100 text-yellow-700",
};

export default function OffersPage() {
  const [offers, setOffers]               = useState<Offer[]>([]);
  const [loading, setLoading]             = useState(true);
  const [error, setError]                 = useState("");
  const [sendModal, setSendModal]         = useState<Offer | null>(null);
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [notes, setNotes]                 = useState("");
  const [sending, setSending]             = useState(false);
  const [signingUrl, setSigningUrl]       = useState("");
  const [copied, setCopied]               = useState(false);

  const fetchOffers = useCallback(async () => {
    try {
      const data = await api.get<Offer[]>("/pipeline/offers");
      setOffers(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load offers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchOffers(); }, [fetchOffers]);

  const openSendModal = (offer: Offer) => {
    setSendModal(offer);
    setExpiresInDays(7);
    setNotes("");
    setSigningUrl("");
    setCopied(false);
  };

  const handleSend = async () => {
    if (!sendModal) return;
    setSending(true);
    try {
      const data = await api.patch<Offer & { signingUrl: string }>(
        `/pipeline/offers/${sendModal.id}/send`,
        { expiresInDays, notes }
      );
      setSigningUrl(data.signingUrl);
      await fetchOffers();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to send offer");
    } finally {
      setSending(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (!confirm("Revoke this offer? The candidate will no longer be able to sign it.")) return;
    try {
      await api.patch(`/pipeline/offers/${id}/revoke`, {});
      await fetchOffers();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to revoke offer");
    }
  };

  const copyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Offers</h1>
        <p className="text-sm text-gray-500">Manage offer letters and signing status</p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {loading ? (
        <div className="flex h-32 items-center justify-center text-gray-400">Loading…</div>
      ) : offers.length === 0 ? (
        <div className="flex h-32 flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 text-gray-400">
          No offers yet — generate one from the Pipeline board.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left">
              <tr>
                {["Candidate / Role", "Compensation", "Start Date", "Expires", "Signed", "Status", "Actions"].map((h) => (
                  <th key={h} className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {offers.map((offer) => (
                <tr key={offer.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">{offer.candidateName}</p>
                    <p className="text-xs text-gray-500">{offer.jobTitle}</p>
                    <p className="text-xs text-blue-600">{offer.candidateEmail}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-gray-900">${Number(offer.salary).toLocaleString()}</p>
                    {offer.bonus > 0 && <p className="text-xs text-green-600">+${Number(offer.bonus).toLocaleString()} bonus</p>}
                    {offer.equity && <p className="text-xs text-purple-600">{offer.equity}</p>}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {offer.start_date ? new Date(offer.start_date).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {offer.expires_at ? new Date(offer.expires_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {offer.signed_at ? (
                      <>
                        <p>{new Date(offer.signed_at).toLocaleDateString()}</p>
                        {offer.signature_name && (
                          <p className="italic text-gray-400">"{offer.signature_name}"</p>
                        )}
                      </>
                    ) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[offer.offer_status] ?? "bg-gray-100 text-gray-600"}`}>
                      {offer.offer_status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {offer.offer_status === "draft" && (
                        <button
                          onClick={() => openSendModal(offer)}
                          className="rounded px-2 py-1 text-xs font-medium bg-blue-600 text-white hover:bg-blue-700"
                        >
                          Send
                        </button>
                      )}
                      {offer.offer_status === "sent" && offer.signing_token && (
                        <button
                          onClick={() => copyLink(
                            `${(process.env.NEXT_PUBLIC_CANDIDATE_URL ?? "http://localhost:3000")}/offers/${offer.signing_token}`
                          )}
                          className="rounded px-2 py-1 text-xs font-medium bg-gray-100 text-gray-700 hover:bg-gray-200"
                        >
                          Copy Link
                        </button>
                      )}
                      {["draft", "sent"].includes(offer.offer_status) && (
                        <button
                          onClick={() => handleRevoke(offer.id)}
                          className="rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          Revoke
                        </button>
                      )}
                      <a
                        href={`${apiBase}/pipeline/offers/${offer.id}/download`}
                        download
                        className="rounded px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                      >
                        PDF
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Send Offer Modal */}
      {sendModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="mb-1 text-lg font-bold text-gray-900">Send Offer</h2>
            <p className="mb-4 text-sm text-gray-500">
              {sendModal.candidateName} · {sendModal.jobTitle}
            </p>

            {signingUrl ? (
              <div className="space-y-4">
                <div className="rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
                  Offer sent! An email has been dispatched. Share this link if needed:
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={signingUrl}
                    title="Signing URL"
                    aria-label="Offer signing URL"
                    className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono text-gray-600 bg-gray-50"
                  />
                  <button
                    type="button"
                    onClick={() => copyLink(signingUrl)}
                    className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSendModal(null)}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
                >
                  Close
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-gray-600">Offer expires in</label>
                  <select
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(Number(e.target.value))}
                    aria-label="Offer expiry duration"
                    title="Offer expiry duration"
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  >
                    {[3, 5, 7, 10, 14, 30].map((d) => (
                      <option key={d} value={d}>{d} days</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600">Message to candidate (optional)</label>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    placeholder="Any additional notes or context…"
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setSendModal(null)}
                    className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={sending}
                    className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {sending ? "Sending…" : "Send Offer"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
