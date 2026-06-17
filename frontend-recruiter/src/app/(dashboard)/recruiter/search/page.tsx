"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

/* ───────── Types ───────── */
interface SearchCandidate {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  headline: string | null;
  location: string | null;
  status: string;
  yearsExperience: number | null;
  currentRole: string | null;
  currentCompany: string | null;
  expectedSalary: number | null;
  skills: string[];
  latestEducation: string | null;
  relevance: number;
  createdAt: string;
}

interface SearchResult {
  candidates: SearchCandidate[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface Filters {
  q: string;
  skills: string;
  minExperience: string;
  maxExperience: string;
  location: string;
  education: string;
  minSalary: string;
  maxSalary: string;
  status: string;
  sort: string;
}

const EMPTY_FILTERS: Filters = {
  q: "",
  skills: "",
  minExperience: "",
  maxExperience: "",
  location: "",
  education: "",
  minSalary: "",
  maxSalary: "",
  status: "",
  sort: "relevance",
};

const STATUS_OPTIONS = ["", "new", "active", "passive", "blacklisted", "archived"];
const SORT_OPTIONS = [
  { value: "relevance", label: "Relevance" },
  { value: "name", label: "Name A–Z" },
  { value: "experience", label: "Experience (high → low)" },
  { value: "recent", label: "Most recent" },
];

/* ───────── Component ───────── */
export default function CandidateSearchPage() {
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [skillSuggestions, setSkillSuggestions] = useState<string[]>([]);
  const [locationSuggestions, setLocationSuggestions] = useState<string[]>([]);
  const [showSkillDropdown, setShowSkillDropdown] = useState(false);
  const [showLocationDropdown, setShowLocationDropdown] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  /* ── Build search query string ── */
  const buildQuery = useCallback(
    (pg: number) => {
      const params = new URLSearchParams();
      if (filters.q) params.set("q", filters.q);
      if (filters.skills) params.set("skills", filters.skills);
      if (filters.minExperience) params.set("minExperience", filters.minExperience);
      if (filters.maxExperience) params.set("maxExperience", filters.maxExperience);
      if (filters.location) params.set("location", filters.location);
      if (filters.education) params.set("education", filters.education);
      if (filters.minSalary) params.set("minSalary", filters.minSalary);
      if (filters.maxSalary) params.set("maxSalary", filters.maxSalary);
      if (filters.status) params.set("status", filters.status);
      if (filters.sort) params.set("sort", filters.sort);
      params.set("page", String(pg));
      params.set("limit", "20");
      return params.toString();
    },
    [filters]
  );

  /* ── Execute search ── */
  const doSearch = useCallback(
    async (pg: number = 1) => {
      setLoading(true);
      try {
        const data = await api.get<SearchResult>(`/candidates/search?${buildQuery(pg)}`);
        setResult(data);
        setPage(pg);
      } catch {
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [buildQuery]
  );

  /* ── Auto-search on mount ── */
  useEffect(() => {
    doSearch(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Skill autocomplete ── */
  const fetchSkillSuggestions = (q: string) => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      if (!q) { setSkillSuggestions([]); return; }
      try {
        const data = await api.get<string[]>(`/candidates/search/skills?q=${encodeURIComponent(q)}`);
        setSkillSuggestions(data);
        setShowSkillDropdown(true);
      } catch {
        setSkillSuggestions([]);
      }
    }, 250);
  };

  /* ── Location autocomplete ── */
  const fetchLocationSuggestions = (q: string) => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      if (!q) { setLocationSuggestions([]); return; }
      try {
        const data = await api.get<string[]>(`/candidates/search/locations?q=${encodeURIComponent(q)}`);
        setLocationSuggestions(data);
        setShowLocationDropdown(true);
      } catch {
        setLocationSuggestions([]);
      }
    }, 250);
  };

  const setFilter = (key: keyof Filters, val: string) =>
    setFilters((f) => ({ ...f, [key]: val }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doSearch(1);
  };

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setResult(null);
  };

  const statusColor: Record<string, string> = {
    new: "bg-blue-50 text-blue-700",
    active: "bg-green-50 text-green-700",
    passive: "bg-yellow-50 text-yellow-700",
    blacklisted: "bg-red-50 text-red-700",
    archived: "bg-gray-100 text-gray-600",
  };

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin", "cxo"]}>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-semibold">Candidate Search</h1>
        {result && (
          <span className="text-sm text-gray-500">
            {result.pagination.total} candidate{result.pagination.total !== 1 ? "s" : ""} found
          </span>
        )}
      </div>

      {/* ── Search Form ── */}
      <form onSubmit={handleSubmit} className="mb-6 space-y-4">
        {/* Top search bar */}
        <div className="flex gap-3">
          <input
            type="text"
            placeholder="Search by name, email, headline, summary..."
            value={filters.q}
            onChange={(e) => setFilter("q", e.target.value)}
            className="flex-1 rounded-lg border border-gray-300 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? "Searching..." : "Search"}
          </button>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Reset
          </button>
        </div>

        {/* Filters grid */}
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-medium text-gray-900">Filters</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* Skills */}
            <div className="relative">
              <label className="mb-1 block text-xs font-medium text-gray-600">Skills</label>
              <input
                type="text"
                placeholder="e.g. React, Python, AWS"
                value={filters.skills}
                onChange={(e) => {
                  setFilter("skills", e.target.value);
                  const last = e.target.value.split(",").pop()?.trim() || "";
                  fetchSkillSuggestions(last);
                }}
                onFocus={() => showSkillDropdown && setShowSkillDropdown(true)}
                onBlur={() => setTimeout(() => setShowSkillDropdown(false), 200)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
              {showSkillDropdown && skillSuggestions.length > 0 && (
                <ul className="absolute z-10 mt-1 max-h-40 w-full overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg">
                  {skillSuggestions.map((s) => (
                    <li
                      key={s}
                      className="cursor-pointer px-3 py-1.5 text-sm hover:bg-blue-50"
                      onMouseDown={() => {
                        const parts = filters.skills.split(",").map((p) => p.trim()).filter(Boolean);
                        parts.pop();
                        parts.push(s);
                        setFilter("skills", parts.join(", "));
                        setShowSkillDropdown(false);
                      }}
                    >
                      {s}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Experience range */}
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Experience (years)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="Min"
                  value={filters.minExperience}
                  onChange={(e) => setFilter("minExperience", e.target.value)}
                  className="w-1/2 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="Max"
                  value={filters.maxExperience}
                  onChange={(e) => setFilter("maxExperience", e.target.value)}
                  className="w-1/2 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Location */}
            <div className="relative">
              <label className="mb-1 block text-xs font-medium text-gray-600">Location</label>
              <input
                type="text"
                placeholder="e.g. San Francisco"
                value={filters.location}
                onChange={(e) => {
                  setFilter("location", e.target.value);
                  fetchLocationSuggestions(e.target.value);
                }}
                onFocus={() => showLocationDropdown && setShowLocationDropdown(true)}
                onBlur={() => setTimeout(() => setShowLocationDropdown(false), 200)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
              {showLocationDropdown && locationSuggestions.length > 0 && (
                <ul className="absolute z-10 mt-1 max-h-40 w-full overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg">
                  {locationSuggestions.map((loc) => (
                    <li
                      key={loc}
                      className="cursor-pointer px-3 py-1.5 text-sm hover:bg-blue-50"
                      onMouseDown={() => {
                        setFilter("location", loc);
                        setShowLocationDropdown(false);
                      }}
                    >
                      {loc}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Education */}
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Education</label>
              <input
                type="text"
                placeholder="e.g. Computer Science, MIT"
                value={filters.education}
                onChange={(e) => setFilter("education", e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>

            {/* Salary range */}
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Salary Expectation</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0"
                  step="1000"
                  placeholder="Min"
                  value={filters.minSalary}
                  onChange={(e) => setFilter("minSalary", e.target.value)}
                  className="w-1/2 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
                <input
                  type="number"
                  min="0"
                  step="1000"
                  placeholder="Max"
                  value={filters.maxSalary}
                  onChange={(e) => setFilter("maxSalary", e.target.value)}
                  className="w-1/2 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Status */}
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Status</label>
              <select
                title="Candidate status"
                value={filters.status}
                onChange={(e) => setFilter("status", e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s || "All statuses"}
                  </option>
                ))}
              </select>
            </div>

            {/* Sort */}
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Sort by</label>
              <select
                title="Sort order"
                value={filters.sort}
                onChange={(e) => setFilter("sort", e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </form>

      {/* ── Results ── */}
      {loading ? (
        <p className="text-sm text-gray-500">Searching...</p>
      ) : result && result.candidates.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-12 text-center">
          <p className="text-gray-500">No candidates match your search criteria.</p>
          <p className="mt-1 text-sm text-gray-400">Try adjusting your filters or broadening the search query.</p>
        </div>
      ) : result ? (
        <>
          <div className="space-y-3">
            {result.candidates.map((c) => (
              <div
                key={c.id}
                onClick={() => router.push(`/recruiter/candidates/${c.id}`)}
                className="cursor-pointer rounded-xl border border-gray-200 bg-white p-4 transition-shadow hover:shadow-md"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3">
                      <h3 className="text-sm font-semibold text-gray-900">
                        {c.firstName} {c.lastName}
                      </h3>
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                          statusColor[c.status] ?? "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                    {c.headline && (
                      <p className="mt-0.5 text-sm text-gray-600">{c.headline}</p>
                    )}
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
                      <span>{c.email}</span>
                      {c.location && <span>📍 {c.location}</span>}
                      {c.yearsExperience != null && (
                        <span>{c.yearsExperience} yrs experience</span>
                      )}
                      {c.currentRole && c.currentCompany && (
                        <span>
                          {c.currentRole} at {c.currentCompany}
                        </span>
                      )}
                      {c.expectedSalary != null && (
                        <span>
                          💰 ${c.expectedSalary.toLocaleString()}
                        </span>
                      )}
                      {c.latestEducation && <span>🎓 {c.latestEducation}</span>}
                    </div>
                  </div>
                  {c.relevance > 0 && (
                    <span className="ml-3 shrink-0 rounded bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700">
                      {(c.relevance * 100).toFixed(0)}% match
                    </span>
                  )}
                </div>

                {/* Skills chips */}
                {c.skills.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {c.skills.slice(0, 10).map((skill) => (
                      <span
                        key={skill}
                        className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700"
                      >
                        {skill}
                      </span>
                    ))}
                    {c.skills.length > 10 && (
                      <span className="text-xs text-gray-400">
                        +{c.skills.length - 10} more
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Pagination */}
          {result.pagination.totalPages > 1 && (
            <div className="mt-6 flex items-center justify-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => doSearch(page - 1)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-40 hover:bg-gray-50"
              >
                ← Previous
              </button>
              <span className="text-sm text-gray-600">
                Page {page} of {result.pagination.totalPages}
              </span>
              <button
                disabled={page >= result.pagination.totalPages}
                onClick={() => doSearch(page + 1)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-40 hover:bg-gray-50"
              >
                Next →
              </button>
            </div>
          )}
        </>
      ) : null}
    </RoleGuard>
  );
}
