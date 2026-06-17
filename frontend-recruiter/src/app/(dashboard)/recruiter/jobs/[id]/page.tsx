"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { BulkUploadModal } from "@/components/BulkUploadModal";


/* ─── Types ─── */
interface JobDetail {
  id: string;
  title: string;
  description: string;
  department: string;
  location: string;
  employment_type: string;
  salary_min: number | null;
  salary_max: number | null;
  status: string;
  company_name: string;
  published_at: string | null;
  created_at: string;
}

interface Candidate {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
  appliedAt: string;
  headline?: string;
  matchScore?: number | null;
  rank?: number | null;
  shortlisted?: boolean;
  recommendation?: string;
  hasResume?: boolean;
}


type Tab = "details" | "candidates" | "question-bank";

interface Bank {
  id: string;
  name: string;
  description?: string;
  job_id?: string | null;
  job_title?: string;
  question_count: number;
}

export default function JobDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("details");
  const [showAddCandidate, setShowAddCandidate] = useState(false);
  const [showBulkUpload, setShowBulkUpload] = useState(false);

  const [addForm, setAddForm] = useState({ firstName: "", lastName: "", email: "", phone: "" });
  const [addResume, setAddResume] = useState<File | null>(null);
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState("");
  const addResumeRef = useRef<HTMLInputElement>(null);

  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({ title: "", description: "", department: "", location: "", status: "" });

  // Candidates
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candLoading, setCandLoading] = useState(false);

  // Question Banks
  const [allBanks, setAllBanks] = useState<Bank[]>([]);
  const [qbLoading, setQbLoading] = useState(false);
  const [showNewBank, setShowNewBank] = useState(false);
  const [newBankName, setNewBankName] = useState("");
  const [newBankDesc, setNewBankDesc] = useState("");
  const [savingBank, setSavingBank] = useState(false);
  const [qbError, setQbError] = useState("");

  /* ── Load job ── */
  const loadJob = useCallback(() => {
    setLoading(true);
    api.get<JobDetail>(`/jobs/${id}`)
      .then((data) => {
        setJob(data);
        setForm({ title: data.title || "", description: data.description || "", department: data.department || "", location: data.location || "", status: data.status || "" });
      })
      .catch(() => setError("Job not found"))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(loadJob, [loadJob]);

  /* ── Load candidates ── */
  const loadCandidates = useCallback(() => {
    setCandLoading(true);
    api.get<{ candidates?: Candidate[]; rows?: Candidate[] }>(`/candidates?jobId=${id}`)
      .then((data) => setCandidates(data.candidates || data.rows || (Array.isArray(data) ? data as unknown as Candidate[] : [])))
      .catch(() => setCandidates([]))
      .finally(() => setCandLoading(false));
  }, [id]);

  useEffect(() => { if (tab === "candidates") loadCandidates(); }, [tab, loadCandidates]);

  /* ── Load question banks ── */
  const loadQBanks = useCallback(async () => {
    setQbLoading(true); setQbError("");
    try {
      const all = await api.get<Bank[]>(`/question-banks`);
      setAllBanks(all ?? []);
    } catch { setQbError("Failed to load question banks"); }
    finally { setQbLoading(false); }
  }, [id]);

  useEffect(() => { if (tab === "question-bank") loadQBanks(); }, [tab, loadQBanks]);

  // Auto-refresh candidates every 15s while on the tab — picks up scoring results
  useEffect(() => {
    if (tab !== "candidates") return;
    const interval = setInterval(loadCandidates, 15_000);
    return () => clearInterval(interval);
  }, [tab, loadCandidates]);

  /* ── Add Candidate ── */
  const handleAddCandidate = async () => {
    if (!addForm.firstName.trim() || !addForm.email.trim()) {
      setAddError("First name and email are required.");
      return;
    }
    setAddSaving(true);
    setAddError("");
    try {
      const fd = new FormData();
      fd.append("firstName", addForm.firstName.trim());
      fd.append("lastName", addForm.lastName.trim());
      fd.append("email", addForm.email.trim());
      fd.append("phone", addForm.phone.trim());
      fd.append("jobId", id);
      if (addResume) fd.append("resume", addResume);
      const result = await api.upload<{ resumeQueued: boolean }>(`/candidates`, fd);
      setAddForm({ firstName: "", lastName: "", email: "", phone: "" });
      setAddResume(null);
      setShowAddCandidate(false);
      if (result.resumeQueued) {
        setSuccess("Candidate added. Resume is being parsed and scored — the candidate list will update automatically.");
        setTimeout(() => setSuccess(""), 8000);
      }
      loadCandidates();
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : "Failed to add candidate");
    } finally {
      setAddSaving(false);
    }
  };

  /* ── Save / Status / Delete ── */
  const handleSave = async () => {
    setError(""); setSuccess(""); setSaving(true);
    try { await api.patch(`/jobs/${id}`, form); setSuccess("Job updated successfully"); setEditing(false); loadJob(); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Failed to update"); }
    finally { setSaving(false); }
  };

  const handleStatusChange = async (newStatus: string) => {
    setError("");
    try { await api.patch(`/jobs/${id}`, { status: newStatus }); setSuccess(`Status → ${newStatus}`); loadJob(); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Failed"); }
  };

  const handleDelete = async () => {
    if (!confirm("Delete this job?")) return;
    try { await api.delete(`/jobs/${id}`); router.push("/recruiter/jobs"); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Failed"); }
  };

  /* ── Question Bank actions ── */
  const linkBank = async (bankId: string) => {
    setQbError("");
    try {
      await api.put(`/question-banks/${bankId}`, { jobId: id });
      await loadQBanks();
    } catch { setQbError("Failed to link bank"); }
  };

  const unlinkBank = async (bankId: string) => {
    if (!confirm("Unlink this question bank from the job?")) return;
    setQbError("");
    try {
      await api.put(`/question-banks/${bankId}`, { jobId: null });
      await loadQBanks();
    } catch { setQbError("Failed to unlink bank"); }
  };

  const createBank = async () => {
    if (!newBankName.trim()) return;
    setSavingBank(true); setQbError("");
    try {
      await api.post("/question-banks", { name: newBankName.trim(), description: newBankDesc || undefined, jobId: id });
      setNewBankName(""); setNewBankDesc(""); setShowNewBank(false);
      await loadQBanks();
    } catch { setQbError("Failed to create bank"); }
    finally { setSavingBank(false); }
  };

  /* ── Status colors ── */
  const statusColor: Record<string, string> = {
    open: "bg-emerald-100 text-emerald-700 border border-emerald-300",
    closed: "bg-gray-100 text-gray-600 border border-gray-300",
    draft: "bg-amber-100 text-amber-700 border border-amber-300",
    paused: "bg-orange-100 text-orange-700 border border-orange-300",
  };

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: "details", label: "Details", icon: "📋" },
    { key: "candidates", label: "Candidates", icon: "👥" },
    { key: "question-bank", label: "Question Bank", icon: "📝" },
  ];

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <div className="h-8 w-8 animate-spin rounded-full border-3 border-blue-600 border-t-transparent" />
    </div>
  );
  if (!job) return <p className="text-red-600 font-medium">Job not found</p>;

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Back */}
        <button type="button" onClick={() => router.push("/recruiter/jobs")} className="text-sm font-medium text-blue-600 hover:text-blue-800 transition-colors">
          ← Back to Jobs
        </button>

        {/* Alerts */}
        {error && <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</div>}
        {success && <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{success}</div>}

        {/* ── Header Card ── */}
        <div className="rounded-2xl border border-gray-200 bg-gradient-to-br from-blue-50 via-white to-indigo-50 p-6 shadow-sm">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{job.title}</h1>
              <p className="mt-1 text-sm text-gray-500">{job.company_name} · {job.department || "—"} · {job.location || "—"}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusColor[job.status] ?? "bg-gray-100 text-gray-600"}`}>
              {job.status}
            </span>
          </div>
          {/* Quick actions */}
          <div className="mt-4 flex flex-wrap gap-2">
            {job.status === "draft" && <button type="button" onClick={() => handleStatusChange("open")} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition">Publish</button>}
            {job.status === "open" && (
              <>
                <button type="button" onClick={() => handleStatusChange("paused")} className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 transition">Pause</button>
                <button type="button" onClick={() => handleStatusChange("closed")} className="rounded-lg bg-gray-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-gray-600 transition">Close</button>
              </>
            )}
            {job.status === "paused" && <button type="button" onClick={() => handleStatusChange("open")} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition">Resume</button>}
            <button type="button" onClick={() => { setEditing(!editing); setTab("details"); }} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition">{editing ? "Cancel" : "Edit"}</button>
            <button type="button" onClick={() => router.push(`/recruiter/jobs/${job.id}/stages`)} className="rounded-lg border border-indigo-300 bg-white px-4 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 transition">Interview Stages</button>
            <button type="button" onClick={handleDelete} className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 transition">Delete</button>
          </div>
        </div>

        {/* ── Tab Bar ── */}
        <div className="flex rounded-xl border border-gray-200 bg-gray-50 p-1 shadow-sm">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all duration-200 ${
                tab === t.key
                  ? "bg-white text-blue-700 shadow-sm border border-blue-200"
                  : "text-gray-500 hover:text-gray-700 hover:bg-white/60"
              }`}
            >
              <span className="mr-1.5">{t.icon}</span>{t.label}
              {t.key === "candidates" && candidates.length > 0 && (
                <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">{candidates.length}</span>
              )}
            </button>
          ))}
        </div>

        {/* ════════════════ DETAILS TAB ════════════════ */}
        {tab === "details" && (
          editing ? (
            <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <h2 className="mb-5 text-lg font-bold text-gray-900">Edit Job</h2>
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">Title</label>
                  <input aria-label="Job title" placeholder="e.g. Senior Frontend Engineer" className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">Department</label>
                    <input aria-label="Department" placeholder="e.g. Engineering" className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">Location</label>
                    <input aria-label="Location" placeholder="e.g. Remote / Chennai" className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">Description</label>
                  <textarea aria-label="Job description" placeholder="Describe the role, responsibilities and requirements…" className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 min-h-[200px]" rows={12} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </div>
              </div>
              <button type="button" onClick={handleSave} disabled={saving} className="mt-5 rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition">
                {saving ? "Saving…" : "Save Changes"}
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <div className="grid grid-cols-2 gap-6 text-sm">
                <div><span className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-1">Employment Type</span><p className="font-semibold text-gray-900">{job.employment_type || "—"}</p></div>
                <div><span className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-1">Salary Range</span><p className="font-semibold text-gray-900">
                  {job.salary_min || job.salary_max ? `${job.salary_min?.toLocaleString() ?? "—"} – ${job.salary_max?.toLocaleString() ?? "—"}` : "Not specified"}
                </p></div>
                <div><span className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-1">Published</span><p className="font-semibold text-gray-900">{job.published_at ? new Date(job.published_at).toLocaleDateString() : "Not published"}</p></div>
                <div><span className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-1">Created</span><p className="font-semibold text-gray-900">{new Date(job.created_at).toLocaleDateString()}</p></div>
              </div>
              <hr className="my-5 border-gray-200" />
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400">Description</h3>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">
                {job.description || "No description provided."}
              </div>
            </div>
          )
        )}

        {/* ════════════════ CANDIDATES TAB ════════════════ */}
        {tab === "candidates" && (
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-gray-900">Candidates ({candidates.length})</h2>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowBulkUpload(true)} className="rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-semibold text-blue-600 shadow-sm hover:bg-blue-50 transition">
                  Bulk Upload (ZIP)
                </button>
                <button type="button" onClick={() => { setShowAddCandidate((v) => !v); setAddError(""); }} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 transition">
                  {showAddCandidate ? "Cancel" : "+ Add Candidate"}
                </button>
              </div>
            </div>

            {showBulkUpload && (
              <BulkUploadModal 
                jobId={id as string} 
                onClose={() => setShowBulkUpload(false)} 
                onSuccess={() => {
                  loadCandidates();
                  setSuccess("Bulk upload successful. Resumes are being parsed and scored.");
                  setTimeout(() => setSuccess(""), 8000);
                }} 
              />
            )}


            {/* ── Add Candidate Form ── */}
            {showAddCandidate && (
              <div className="mb-6 rounded-xl border border-blue-100 bg-blue-50 p-5">
                <h3 className="mb-4 text-sm font-bold text-gray-800">Add Candidate</h3>
                {addError && <p className="mb-3 text-xs text-red-600">{addError}</p>}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600">First Name <span className="text-red-500">*</span></label>
                    <input type="text" aria-label="First name" placeholder="Jane" value={addForm.firstName} onChange={(e) => setAddForm({ ...addForm, firstName: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600">Last Name</label>
                    <input type="text" aria-label="Last name" placeholder="Doe" value={addForm.lastName} onChange={(e) => setAddForm({ ...addForm, lastName: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600">Email <span className="text-red-500">*</span></label>
                    <input type="email" aria-label="Email" placeholder="jane@example.com" value={addForm.email} onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600">Phone</label>
                    <input type="tel" aria-label="Phone" placeholder="+91 98765 43210" value={addForm.phone} onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200" />
                  </div>
                </div>
                <div className="mt-3">
                  <label className="mb-1 block text-xs font-medium text-gray-600">Resume <span className="text-gray-400">(optional · PDF, DOC, DOCX)</span></label>
                  <div className="flex items-center gap-3">
                    <input ref={addResumeRef} type="file" accept=".pdf,.doc,.docx" className="hidden" aria-label="Attach resume"
                      onChange={(e) => setAddResume(e.target.files?.[0] ?? null)} />
                    <button type="button" onClick={() => addResumeRef.current?.click()}
                      className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 transition">
                      {addResume ? "Change file" : "Attach resume"}
                    </button>
                    {addResume && <span className="text-xs text-gray-600 truncate max-w-[200px]">{addResume.name}</span>}
                  </div>
                </div>
                <div className="mt-4 flex justify-end">
                  <button type="button" onClick={handleAddCandidate} disabled={addSaving}
                    className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition">
                    {addSaving ? "Adding…" : "Add Candidate"}
                  </button>
                </div>
              </div>
            )}

            {candLoading ? (
              <div className="flex justify-center py-10"><div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" /></div>
            ) : candidates.length === 0 ? (
              <div className="py-12 text-center">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gray-100">
                  <span className="text-3xl">👥</span>
                </div>
                <p className="text-gray-500 font-medium">No candidates yet — click <strong>+ Add Candidate</strong> to get started.</p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-gray-200">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50">
                      <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-500">Name</th>
                      <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-500">Email</th>
                      <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-500">Stage</th>
                      <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-500">Applied</th>
                      <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-500 text-center">Score %</th>
                      <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-500 text-center">Rank</th>

                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((c) => (
                      <tr key={c.id} className="border-b border-gray-100 hover:bg-blue-50 transition-colors cursor-pointer"
                          onClick={() => router.push(`/recruiter/candidates/${c.id}`)}>
                        <td className="px-4 py-3 font-semibold text-gray-900">{c.firstName} {c.lastName}</td>
                        <td className="px-4 py-3 text-gray-600">{c.email}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            c.status === "applied" ? "bg-blue-100 text-blue-700" :
                            c.status === "screening" ? "bg-amber-100 text-amber-700" :
                            c.status === "interviewing" ? "bg-purple-100 text-purple-700" :
                            c.status === "offered" ? "bg-emerald-100 text-emerald-700" :
                            "bg-gray-100 text-gray-600"
                          }`}>{c.status}</span>
                        </td>
                        <td className="px-4 py-3 text-gray-500">{c.appliedAt ? new Date(c.appliedAt).toLocaleDateString() : "—"}</td>
                        <td className="px-4 py-3 text-center">
                          {c.matchScore != null ? (
                            <div className="inline-flex flex-col items-center gap-1">
                              <div className="inline-flex items-center gap-1.5">
                                <span className={`text-sm font-black ${
                                  c.matchScore >= 75 ? "text-emerald-600" :
                                  c.matchScore >= 50 ? "text-orange-500" :
                                  "text-red-500"
                                }`}>
                                  {Math.round(c.matchScore)}%
                                </span>
                              </div>
                              <span className={`text-[10px] font-semibold uppercase tracking-tighter ${
                                c.recommendation === "shortlist" || (c.matchScore >= 75) ? "text-emerald-600" :
                                c.recommendation === "reject" || (c.matchScore < 40) ? "text-red-500" :
                                "text-orange-500"
                              }`}>
                                {c.recommendation === "shortlist" || (c.matchScore >= 75) ? "Shortlisted" : 
                                 c.recommendation === "reject" || (c.matchScore < 40) ? "Rejected" : "In Review"}
                              </span>
                            </div>
                          ) : c.hasResume ? (
                            <span className="text-[10px] text-amber-500">Scoring…</span>
                          ) : (
                            <span className="text-[10px] text-gray-400">No Resume</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {c.rank ? (
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                              #{c.rank}
                            </span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </td>

                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

          </div>
        )}

        {/* ════════════════ QUESTION BANK TAB ════════════════ */}
        {tab === "question-bank" && (() => {
          const linkedBanks  = allBanks.filter((b) => b.job_id === id);
          const available    = allBanks.filter((b) => b.job_id !== id);
          return (
            <div className="space-y-5">
              {qbError && <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{qbError}</div>}

              {/* Linked banks */}
              <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">Linked Question Banks</h2>
                    <p className="text-xs text-gray-500 mt-0.5">Question banks assigned to this job for interview stages.</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => router.push(`/recruiter/question-bank`)}
                      className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition">
                      Manage All Banks
                    </button>
                    <button type="button" onClick={() => { setShowNewBank((v) => !v); setQbError(""); }}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition">
                      + New Bank
                    </button>
                  </div>
                </div>

                {/* New bank form */}
                {showNewBank && (
                  <div className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3">
                    <p className="text-xs font-semibold text-blue-800">Create New Bank for this Job</p>
                    <input type="text" aria-label="Bank name" placeholder="Bank name *"
                      value={newBankName} onChange={(e) => setNewBankName(e.target.value)}
                      className="w-full rounded border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500" />
                    <input type="text" aria-label="Bank description" placeholder="Description (optional)"
                      value={newBankDesc} onChange={(e) => setNewBankDesc(e.target.value)}
                      className="w-full rounded border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500" />
                    <div className="flex gap-2">
                      <button type="button" onClick={createBank} disabled={savingBank || !newBankName.trim()}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40 transition">
                        {savingBank ? "Creating…" : "Create & Link"}
                      </button>
                      <button type="button" onClick={() => { setShowNewBank(false); setNewBankName(""); setNewBankDesc(""); }}
                        className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 transition">
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {qbLoading ? (
                  <div className="flex justify-center py-10"><div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" /></div>
                ) : linkedBanks.length === 0 ? (
                  <div className="py-10 text-center">
                    <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100">
                      <span className="text-2xl">📝</span>
                    </div>
                    <p className="text-sm text-gray-500">No question banks linked to this job yet.</p>
                    <p className="text-xs text-gray-400 mt-1">Create a new bank above, or link an existing company-wide bank below.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {linkedBanks.map((bank) => (
                      <div key={bank.id} className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">{bank.name}</p>
                          {bank.description && <p className="text-xs text-gray-500 mt-0.5">{bank.description}</p>}
                          <p className="text-xs text-emerald-600 mt-1 font-medium">{bank.question_count} question{bank.question_count !== 1 ? "s" : ""} · Linked</p>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <button type="button" onClick={() => router.push(`/recruiter/question-bank`)}
                            className="rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 transition">
                            Manage Questions
                          </button>
                          <button type="button" onClick={() => unlinkBank(bank.id)}
                            className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-50 transition">
                            Unlink
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Available company-wide banks to link */}
              {available.length > 0 && (
                <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
                  <h3 className="mb-1 text-sm font-bold text-gray-800">All Question Banks</h3>
                  <p className="mb-4 text-xs text-gray-500">Click "Assign to this Job" to link any bank to this job.</p>
                  <div className="space-y-2">
                    {available.map((bank) => (
                      <div key={bank.id} className="flex items-center justify-between rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-3">
                        <div>
                          <p className="text-sm font-semibold text-gray-800">{bank.name}</p>
                          {bank.description && <p className="text-xs text-gray-500 mt-0.5">{bank.description}</p>}
                          <p className="text-xs text-gray-400 mt-1">
                            {bank.question_count} question{bank.question_count !== 1 ? "s" : ""}
                            {bank.job_id ? <span className="ml-2 text-amber-500">· Currently linked to: {bank.job_title || "another job"}</span> : <span className="ml-2 text-gray-400">· Company-wide</span>}
                          </p>
                        </div>
                        <button type="button" onClick={() => linkBank(bank.id)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition shrink-0">
                          Assign to this Job
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </RoleGuard>
  );
}
