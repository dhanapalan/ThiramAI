"use client";

import { useEffect, useState } from "react";
import { candidateApi, ApiError } from "@/lib/api";

interface Job {
  id: string;
  title: string;
  department: string | null;
  location: string | null;
  employment_type: string | null;
  company_name: string;
  description: string;
  salary_min: number | null;
  salary_max: number | null;
  published_at: string | null;
}

export default function BrowseJobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    candidateApi
      .get<Job[]>("/candidate/jobs")
      .then(setJobs)
      .catch(() => setError("Failed to load jobs"))
      .finally(() => setLoading(false));
  }, []);

  const handleApply = async (jobId: string) => {
    setError("");
    setSuccess("");
    setApplying(jobId);
    try {
      await candidateApi.post("/candidate/apply", { jobId });
      setSuccess("Application submitted successfully!");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to apply");
    } finally {
      setApplying(null);
    }
  };

  const filtered = search
    ? jobs.filter(
        (j) =>
          j.title.toLowerCase().includes(search.toLowerCase()) ||
          j.company_name?.toLowerCase().includes(search.toLowerCase()) ||
          j.department?.toLowerCase().includes(search.toLowerCase()) ||
          j.location?.toLowerCase().includes(search.toLowerCase())
      )
    : jobs;

  if (loading) return <p className="text-sm text-gray-500">Loading jobs…</p>;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Browse Jobs</h1>
          <p className="text-sm text-gray-500">{filtered.length} open positions</p>
        </div>
        <input
          type="text"
          placeholder="Search jobs…"
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
      )}
      {success && (
        <p className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-600">{success}</p>
      )}

      {filtered.length === 0 ? (
        <p className="text-sm text-gray-400">No jobs found.</p>
      ) : (
        <div className="space-y-4">
          {filtered.map((job) => (
            <div
              key={job.id}
              className="rounded-xl border border-gray-200 bg-white p-5"
            >
              <div className="flex items-start justify-between">
                <div
                  className="flex-1 cursor-pointer"
                  onClick={() => setExpandedId(expandedId === job.id ? null : job.id)}
                >
                  <h2 className="text-base font-semibold text-gray-800">{job.title}</h2>
                  <p className="text-sm text-gray-500">
                    {job.company_name}
                    {job.department ? ` · ${job.department}` : ""}
                    {job.location ? ` · ${job.location}` : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {job.employment_type && (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                        {job.employment_type}
                      </span>
                    )}
                    {(job.salary_min || job.salary_max) && (
                      <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                        {job.salary_min?.toLocaleString() ?? "—"} – {job.salary_max?.toLocaleString() ?? "—"}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => handleApply(job.id)}
                  disabled={applying === job.id}
                  className="ml-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {applying === job.id ? "Applying…" : "Apply"}
                </button>
              </div>

              {expandedId === job.id && job.description && (
                <div className="mt-4 border-t border-gray-100 pt-4">
                  <div className="prose prose-sm max-w-none whitespace-pre-wrap text-gray-600">
                    {job.description}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
