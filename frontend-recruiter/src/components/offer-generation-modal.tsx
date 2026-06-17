"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";

interface OfferGenerationModalProps {
  open: boolean;
  onClose: () => void;
  onGenerated: () => void;
  candidateId: string;
  candidateName: string;
  jobId: string;
  jobTitle: string;
}

export function OfferGenerationModal({
  open,
  onClose,
  onGenerated,
  candidateId,
  candidateName,
  jobId,
  jobTitle,
}: OfferGenerationModalProps) {
  const [salary, setSalary] = useState<number>(0);
  const [bonus, setBonus] = useState<number>(0);
  const [equity, setEquity] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async () => {
    setError("");
    if (!salary || !startDate) {
      setError("Please fill required fields (Salary and Start Date).");
      return;
    }

    setSubmitting(true);
    try {
      await api.post("/pipeline/offers", {
        candidateId,
        jobId,
        salary,
        bonus,
        equity,
        startDate,
      });
      onGenerated();
      onClose();
    } catch (err: any) {
      setError(err.message || "Failed to generate offer");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-2xl font-bold text-gray-900">Generate Offer</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="mb-6 rounded-xl bg-blue-50 p-4 border border-blue-100">
          <div className="text-sm text-blue-800 font-medium">Candidate: {candidateName}</div>
          <div className="text-xs text-blue-600 mt-1">Role: {jobTitle}</div>
        </div>

        {error && (
          <div className="mb-6 rounded-lg bg-red-50 p-3 text-sm text-red-600 border border-red-100">
            {error}
          </div>
        )}

        <div className="space-y-5">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Annual Base Salary (USD) *</label>
            <input
              type="number"
              value={salary}
              onChange={(e) => setSalary(Number(e.target.value))}
              placeholder="e.g. 120000"
              className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Sign-on Bonus (Optional)</label>
            <input
              type="number"
              value={bonus}
              onChange={(e) => setBonus(Number(e.target.value))}
              placeholder="e.g. 5000"
              className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Equity / Stock Options</label>
            <input
              type="text"
              value={equity}
              onChange={(e) => setEquity(e.target.value)}
              placeholder="e.g. 1000 shares / 4 years"
              className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Joining Date *</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all"
            />
          </div>
        </div>

        <div className="mt-8 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-xl border border-gray-200 px-4 py-3 text-sm font-bold text-gray-600 hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="flex-1 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50 shadow-lg shadow-blue-200 transition-all active:scale-[0.98]"
          >
            {submitting ? "Processing..." : "Generate Offer"}
          </button>
        </div>
      </div>
    </div>
  );
}
