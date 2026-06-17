"use client";

import { useEffect, useState, FormEvent } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

interface FeedbackEntry {
  id: string;
  interviewId: string;
  candidateName: string;
  jobTitle: string;
  rating: number;
  notes: string;
  submittedAt: string;
}

export default function FeedbackPage() {
  const [feedbacks, setFeedbacks] = useState<FeedbackEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [interviewId, setInterviewId] = useState("");
  const [rating, setRating] = useState(3);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    api
      .get<FeedbackEntry[]>("/interviews/my/feedback")
      .then(setFeedbacks)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post(`/interviews/${encodeURIComponent(interviewId)}/feedback`, { rating, notes });
      setShowForm(false);
      setInterviewId("");
      setRating(3);
      setNotes("");
      load();
    } catch {
      /* handled by api client */
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <RoleGuard roles={["engineer"]}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Feedback</h1>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          {showForm ? "Cancel" : "+ Submit Feedback"}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={submit}
          className="mb-8 rounded-xl border border-gray-200 bg-white p-6 space-y-4"
        >
          <div>
            <label className="mb-1 block text-sm font-medium">Interview ID</label>
            <input
              value={interviewId}
              onChange={(e) => setInterviewId(e.target.value)}
              required
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Rating (1-5)</label>
            <select
              value={rating}
              onChange={(e) => setRating(Number(e.target.value))}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            >
              {[1, 2, 3, 4, 5].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              required
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? "Submitting…" : "Submit"}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : feedbacks.length === 0 ? (
        <p className="text-sm text-gray-400">No feedback submitted yet.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Rating</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3">Submitted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {feedbacks.map((f) => (
                <tr key={f.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium">{f.candidateName}</td>
                  <td className="px-4 py-3 text-gray-500">{f.jobTitle}</td>
                  <td className="px-4 py-3">{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</td>
                  <td className="max-w-xs truncate px-4 py-3 text-gray-500">{f.notes}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {new Date(f.submittedAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </RoleGuard>
  );
}
