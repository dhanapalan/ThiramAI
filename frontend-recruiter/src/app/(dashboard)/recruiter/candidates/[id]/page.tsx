"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Skill {
  id: string;
  name: string;
  years: number | null;
  source: string;
}

interface Experience {
  id: string;
  company_name: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
  description: string | null;
  source: string;
}

interface Education {
  id: string;
  institution: string;
  degree: string | null;
  field_of_study: string | null;
  start_date: string | null;
  end_date: string | null;
  source: string;
}

interface Certification {
  id: string;
  name: string;
  issuer: string | null;
  issued_date: string | null;
  expiry_date: string | null;
  credential_url: string | null;
}

interface Resume {
  id: string;
  file_name: string;
  file_url: string;
  mime_type: string;
  file_size: number;
  is_primary: boolean;
  uploaded_at: string;
}

interface ParsedProfile {
  summary: string | null;
  years_experience: number | null;
  current_company: string | null;
  current_role: string | null;
}

interface ApplicationScore {
  application_id: string;
  job_id: string;
  job_title: string;
  application_status: string;
  applied_at: string;
  overall_score: number | null;
  education_score: number | null;
  semantic_score: number | null;
  dimension_scores: Record<string, number> | null;
  score_breakdown: Record<string, unknown> | null;
  scored_by: string | null;
  scored_at: string | null;
}

interface Candidate {
  id: string;
  email: string;
  phone: string | null;
  first_name: string;
  last_name: string;
  headline: string | null;
  summary: string | null;
  location: string | null;
  linkedin_url: string | null;
  resume_url: string | null;
  status: string;
  created_at: string;
  skills: Skill[];
  experience: Experience[];
  education: Education[];
  resumes: Resume[];
  certifications: Certification[];
  parsedProfile: ParsedProfile | null;
  applications: ApplicationScore[];
}

interface Evaluation {
  final_score: number;
  resume_score: number;
  interview_score: number;
  recommendation: string;
  recommendation_label: string;
  override_recommendation: string | null;
  effective_recommendation: string;
  reasoning: string;
  strengths: string[];
  concerns: string[];
  suggested_next_step: string | null;
}

interface SessionAnswer {
  question: string;
  answer: string;
  technical: number;
  communication: number;
  confidence: number;
  feedback: string;
  answered_at: string;
}

interface InterviewSession {
  id: string;
  status: string;
  questions: string[];
  answers: SessionAnswer[];
  avg_technical: number;
  avg_communication: number;
  avg_confidence: number;
  opening_text: string | null;
  closing_text: string | null;
}

interface SessionSummary {
  id: string;
  interview_id: string | null;
  job_id: string;
  job_title: string | null;
  status: string;
  current_index: number;
  max_questions: number;
  avg_technical: number;
  avg_communication: number;
  avg_confidence: number;
  started_at: string;
  completed_at: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  new:          { label: "New",          color: "bg-blue-100 text-blue-700 ring-1 ring-blue-200",       dot: "bg-blue-500" },
  screening:    { label: "Screening",    color: "bg-amber-100 text-amber-700 ring-1 ring-amber-200",    dot: "bg-amber-500" },
  interviewing: { label: "Interviewing", color: "bg-purple-100 text-purple-700 ring-1 ring-purple-200", dot: "bg-purple-500" },
  offered:      { label: "Offered",      color: "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200", dot: "bg-emerald-500" },
  hired:        { label: "Hired",        color: "bg-green-100 text-green-800 ring-1 ring-green-300",    dot: "bg-green-600" },
  rejected:     { label: "Rejected",     color: "bg-red-100 text-red-700 ring-1 ring-red-200",          dot: "bg-red-500" },
};

function scoreColor(v: number) {
  if (v >= 70) return "text-emerald-700 bg-emerald-50 ring-1 ring-emerald-200";
  if (v >= 55) return "text-amber-700 bg-amber-50 ring-1 ring-amber-200";
  return "text-red-700 bg-red-50 ring-1 ring-red-200";
}
function barColor(v: number) {
  if (v >= 70) return "bg-emerald-500";
  if (v >= 55) return "bg-amber-400";
  return "bg-red-500";
}

const recConfig: Record<string, { label: string; color: string; icon: string }> = {
  hire:        { label: "Hire",        color: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300", icon: "✓" },
  strong_hire: { label: "Strong Hire", color: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300", icon: "✓✓" },
  hold:        { label: "Hold",        color: "bg-amber-100 text-amber-800 ring-1 ring-amber-300",       icon: "~" },
  reject:      { label: "Reject",      color: "bg-red-100 text-red-800 ring-1 ring-red-300",             icon: "✕" },
};

function initials(c: Candidate) {
  return `${c.first_name?.[0] ?? ""}${c.last_name?.[0] ?? ""}`.toUpperCase() || "?";
}

function fmtDate(d: string | null) {
  return d ? new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short" }) : "Present";
}

function fmtBytes(b: number) {
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024).toFixed(0)} KB`;
}

// Tailwind width classes (dynamic widths require pre-generated full class names)
const W_CLASSES: Record<number, string> = {
  0: "w-0", 5: "w-[5%]", 10: "w-[10%]", 15: "w-[15%]", 20: "w-1/5",
  25: "w-1/4", 30: "w-[30%]", 35: "w-[35%]", 40: "w-2/5", 45: "w-[45%]",
  50: "w-1/2", 55: "w-[55%]", 60: "w-3/5", 65: "w-[65%]", 70: "w-[70%]",
  75: "w-3/4", 80: "w-4/5", 85: "w-[85%]", 90: "w-[90%]", 95: "w-[95%]", 100: "w-full",
};
function scoreWidth(v: number) {
  const step = Math.min(100, Math.max(0, Math.round(v / 5) * 5));
  return W_CLASSES[step] ?? "w-0";
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-gray-500">{label}</span>
        <span className={`font-semibold ${value >= 70 ? "text-emerald-600" : value >= 55 ? "text-amber-600" : "text-red-600"}`}>{value}</span>
      </div>
      <div className="h-2 w-full rounded-full bg-gray-100">
        <div className={`h-2 rounded-full transition-all duration-700 ${barColor(value)} ${scoreWidth(value)}`} />
      </div>
    </div>
  );
}

function MiniScoreRow({ label, value }: { label: string; value: number }) {
  const color = value >= 70 ? "bg-emerald-500" : value >= 55 ? "bg-amber-400" : "bg-red-500";
  const textColor = value >= 70 ? "text-emerald-700" : value >= 55 ? "text-amber-700" : "text-red-600";
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs text-gray-500">{label}</span>
      <div className="flex-1 h-1.5 rounded-full bg-gray-100">
        <div className={`h-1.5 rounded-full ${color} ${scoreWidth(value)}`} />
      </div>
      <span className={`w-7 text-right text-xs font-bold ${textColor}`}>{value}</span>
    </div>
  );
}

// Tab definition
const TABS = [
  { key: "overview",       label: "Overview",       icon: "⊞" },
  { key: "skills",         label: "Skills",          icon: "◈" },
  { key: "experience",     label: "Experience",      icon: "◷" },
  { key: "education",      label: "Education",       icon: "◎" },
  { key: "certifications", label: "Certifications",  icon: "✦" },
  { key: "resumes",        label: "Resumes",         icon: "◻" },
  { key: "ai_scores",      label: "AI Scores",       icon: "◉" },
  { key: "transcript",     label: "Interview",       icon: "◑" },
] as const;

type TabKey = typeof TABS[number]["key"];

// ─── Main Component ───────────────────────────────────────────────────────────

export default function CandidateDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");

  // Edit
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ firstName: "", lastName: "", email: "", phone: "", headline: "", location: "", linkedinUrl: "" });
  const [editError, setEditError] = useState("");
  const [editSuccess, setEditSuccess] = useState("");

  // Resume viewer
  const [viewingResume, setViewingResume] = useState<Resume | null>(null);
  const [viewerContent, setViewerContent] = useState("");
  const [viewerLoading, setViewerLoading] = useState(false);

  // Resume delete / primary
  const [deletingResumeId, setDeletingResumeId] = useState<string | null>(null);
  const [settingPrimaryId, setSettingPrimaryId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Resume upload
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState("");

  // AI Scores
  // AI Scores — per-job evaluation detail panel
  const [selectedJobId, setSelectedJobId] = useState("");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalError, setEvalError] = useState("");

  // Interview transcript
  const [availableSessions, setAvailableSessions] = useState<SessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [session, setSession] = useState<InterviewSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState("");

  // Reparse
  const [reparsing, setReparsing] = useState(false);
  const [reparseResult, setReparseResult] = useState("");

  // Enable AI
  const [enablingAI, setEnablingAI] = useState<string | null>(null);

  const API_BASE = process.env.NEXT_PUBLIC_API_URL?.replace("/api", "") || "http://localhost:4000";
  const getFileUrl = (fileUrl: string) => `${API_BASE}${fileUrl}`;

  // ── Load candidate
  const loadCandidate = useCallback(() => {
    if (!id) return;
    api.get<Candidate>(`/candidates/${id}`).then((c) => {
      setCandidate(c);
      setEditForm({
        firstName: c.first_name || "",
        lastName: c.last_name || "",
        email: c.email || "",
        phone: c.phone || "",
        headline: c.headline || "",
        location: c.location || "",
        linkedinUrl: c.linkedin_url || "",
      });
    }).catch(() => {}).finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { loadCandidate(); }, [loadCandidate]);

  // ── Load full evaluation detail when a job card is clicked
  useEffect(() => {
    if (!selectedJobId || !id) return;
    setEvalLoading(true); setEvalError(""); setEvaluation(null);
    api.get<Evaluation>(`/evaluation/${id}/${selectedJobId}`)
      .then(setEvaluation)
      .catch(() => setEvalError("No AI evaluation found yet. Run evaluation from the job pipeline view."))
      .finally(() => setEvalLoading(false));
  }, [selectedJobId, id]);

  // ── Open resume viewer
  const openResumeViewer = useCallback(async (resume: Resume) => {
    setViewingResume(resume);
    setViewerContent("");
    setViewerLoading(true);
    const isPdf = resume.mime_type.toLowerCase().includes("pdf");
    const viewerUrl = isPdf ? getFileUrl(resume.file_url) : `${process.env.NEXT_PUBLIC_API_URL}/resumes/${resume.id}/view`;
    setViewerContent(viewerUrl);
    setViewerLoading(false);
  }, []);

  // ── Save edit
  const handleSaveEdit = async () => {
    setSaving(true); setEditError(""); setEditSuccess("");
    try {
      await api.patch(`/candidates/${id}`, editForm);
      loadCandidate();
      setEditing(false);
      setEditSuccess("Profile updated successfully");
      setTimeout(() => setEditSuccess(""), 3000);
    } catch { setEditError("Failed to update candidate"); }
    finally { setSaving(false); }
  };

  // ── Delete resume
  const handleDeleteResume = async (resumeId: string) => {
    setDeletingResumeId(resumeId);
    try {
      await api.delete(`/candidates/${id}/resumes/${resumeId}`);
      setCandidate(prev => prev ? { ...prev, resumes: prev.resumes.filter(r => r.id !== resumeId) } : prev);
      setConfirmDeleteId(null);
    } catch { /* silent */ }
    finally { setDeletingResumeId(null); }
  };

  // ── Set primary resume
  const handleSetPrimary = async (resumeId: string) => {
    setSettingPrimaryId(resumeId);
    try {
      await api.put(`/candidates/${id}/resumes/${resumeId}/set-primary`, {});
      setCandidate(prev => prev ? {
        ...prev,
        resumes: prev.resumes.map(r => ({ ...r, is_primary: r.id === resumeId }))
      } : prev);
    } catch { /* silent */ }
    finally { setSettingPrimaryId(null); }
  };

  // ── Upload resume
  const handleUploadResume = async (file: File) => {
    setUploading(true); setUploadError(""); setUploadSuccess("");
    const formData = new FormData();
    formData.append("resume", file);
    try {
      await api.upload(`/candidates/${id}/resumes`, formData);
      setUploadSuccess("Resume uploaded! AI parsing has been queued.");
      loadCandidate();
      setTimeout(() => setUploadSuccess(""), 5000);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  // ── Load list of AI voice interview sessions for this candidate
  const loadSessions = useCallback(() => {
    if (!id) return;
    setSessionsLoading(true);
    api.get<{ sessions: SessionSummary[] }>(`/voice-interview/sessions/by-candidate/${id}`)
      .then((res) => {
        const sessions = res.sessions ?? [];
        setAvailableSessions(sessions);
      })
      .catch(() => setAvailableSessions([]))
      .finally(() => setSessionsLoading(false));
  }, [id]);

  useEffect(() => { loadSessions(); }, [loadSessions]);

  // ── Load a session's full transcript
  const handleLoadSession = useCallback(async (sessionId: string) => {
    if (!sessionId) return;
    setSessionLoading(true); setSessionError(""); setSession(null);
    try {
      const s = await api.get<InterviewSession>(`/voice-interview/session/${sessionId}`);
      setSession(s);
    } catch { setSessionError("Could not load this interview session."); }
    finally { setSessionLoading(false); }
  }, []);

  // Auto-load the most recent session once the list comes back
  useEffect(() => {
    if (availableSessions.length > 0 && !session) {
      handleLoadSession(availableSessions[0].id);
    }
  }, [availableSessions, session, handleLoadSession]);

  const handleEnableVoiceAI = (applicationId: string) => {
    setEnablingAI(applicationId);
    api.post(`/pipeline/${applicationId}/convert-to-ai`, {})
      .then(() => {
        loadCandidate(); // Refresh scores/status
        alert("Voice AI Interview enabled for this application.");
      })
      .catch((err) => {
        alert(err.response?.data?.error || "Failed to enable Voice AI");
      })
      .finally(() => setEnablingAI(null));
  };

  // ── Reparse resume
  const handleReparse = async () => {
    setReparsing(true); setReparseResult("");
    try {
      await api.post(`/candidates/${id}/reparse`, {});
      setReparseResult("Re-parsing enqueued! Refresh in 10–15 seconds.");
      setTimeout(() => setReparseResult(""), 6000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to trigger re-parse";
      setReparseResult(`Error: ${msg}`);
    } finally { setReparsing(false); }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <p className="text-sm text-gray-400">Loading candidate…</p>
        </div>
      </div>
    );
  }
  if (!candidate) return <p className="text-sm text-red-500">Candidate not found.</p>;

  const parsedSkills = candidate.skills.filter(s => s.source === "parsed");
  const manualSkills = candidate.skills.filter(s => s.source === "manual");
  const statusCfg = STATUS_CONFIG[candidate.status] ?? { label: candidate.status, color: "bg-gray-100 text-gray-700", dot: "bg-gray-400" };

  // Profile completeness
  let completeness = 0;
  if (candidate.summary || candidate.headline) completeness += 20;
  if (candidate.skills.length > 0) completeness += 20;
  if (candidate.experience.length > 0) completeness += 20;
  if (candidate.education.length > 0) completeness += 20;
  if (candidate.resumes.length > 0) completeness += 20;

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mx-auto max-w-5xl space-y-5">

        {/* ── Back nav ── */}
        <button
          type="button"
          onClick={() => router.back()}
          className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700 transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Back
        </button>

        {/* ── Toast notifications ── */}
        {editSuccess && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700 ring-1 ring-emerald-200">
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
            {editSuccess}
          </div>
        )}
        {editError && (
          <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">{editError}</div>
        )}

        {/* ═══════════════ HERO HEADER ═══════════════ */}
        <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-200">
          {/* Coloured banner */}
          <div className="h-24 bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600" />

          <div className="px-6 pb-6">
            <div className="flex items-end justify-between -mt-10 mb-4">
              {/* Avatar */}
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-white text-2xl font-bold text-indigo-700 shadow-lg ring-4 ring-white select-none">
                {initials(candidate)}
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-2 pb-1">
                {!editing && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6-6 3 3-6 6H9v-3z" /></svg>
                    Edit
                  </button>
                )}
                <span className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${statusCfg.color}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${statusCfg.dot}`} />
                  {statusCfg.label}
                </span>
              </div>
            </div>

            {/* ── Edit form or display ── */}
            {editing ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: "First Name", key: "firstName" as const },
                    { label: "Last Name",  key: "lastName"  as const },
                  ].map(({ label, key }) => (
                    <div key={key}>
                      <label htmlFor={`edit-${key}`} className="mb-1 block text-xs font-medium text-gray-500">{label}</label>
                      <input
                        id={`edit-${key}`}
                        aria-label={label}
                        className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none transition"
                        value={editForm[key]}
                        onChange={e => setEditForm({ ...editForm, [key]: e.target.value })}
                      />
                    </div>
                  ))}
                </div>
                <div>
                  <label htmlFor="edit-email" className="mb-1 block text-xs font-medium text-gray-500">Email</label>
                  <input
                    id="edit-email"
                    aria-label="Email"
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none transition"
                    value={editForm.email}
                    onChange={e => setEditForm({ ...editForm, email: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: "Phone",    key: "phone"    as const },
                    { label: "Location", key: "location" as const },
                  ].map(({ label, key }) => (
                    <div key={key}>
                      <label htmlFor={`edit-${key}`} className="mb-1 block text-xs font-medium text-gray-500">{label}</label>
                      <input
                        id={`edit-${key}`}
                        aria-label={label}
                        className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none transition"
                        value={editForm[key]}
                        onChange={e => setEditForm({ ...editForm, [key]: e.target.value })}
                      />
                    </div>
                  ))}
                </div>
                <div>
                  <label htmlFor="edit-headline" className="mb-1 block text-xs font-medium text-gray-500">Headline</label>
                  <input
                    id="edit-headline"
                    aria-label="Headline"
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none transition"
                    value={editForm.headline}
                    onChange={e => setEditForm({ ...editForm, headline: e.target.value })}
                  />
                </div>
                <div>
                  <label htmlFor="edit-linkedin" className="mb-1 block text-xs font-medium text-gray-500">LinkedIn URL</label>
                  <input
                    id="edit-linkedin"
                    aria-label="LinkedIn URL"
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none transition"
                    value={editForm.linkedinUrl}
                    onChange={e => setEditForm({ ...editForm, linkedinUrl: e.target.value })}
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={handleSaveEdit} disabled={saving}
                    className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition">
                    {saving ? "Saving…" : "Save Changes"}
                  </button>
                  <button type="button" onClick={() => setEditing(false)}
                    className="rounded-xl border border-gray-200 px-5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition">
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <h1 className="text-2xl font-bold text-gray-900 leading-tight">
                  {candidate.first_name} {candidate.last_name}
                </h1>
                {candidate.headline && (
                  <p className="mt-1 text-sm font-medium text-gray-500">{candidate.headline}</p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-gray-500">
                  <span className="flex items-center gap-1.5">
                    <svg className="h-3.5 w-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                    {candidate.email}
                  </span>
                  {candidate.phone && (
                    <span className="flex items-center gap-1.5">
                      <svg className="h-3.5 w-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
                      {candidate.phone}
                    </span>
                  )}
                  {candidate.location && (
                    <span className="flex items-center gap-1.5">
                      <svg className="h-3.5 w-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                      {candidate.location}
                    </span>
                  )}
                  {candidate.linkedin_url && (
                    <a href={candidate.linkedin_url} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-indigo-600 hover:text-indigo-700 font-medium transition">
                      <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>
                      LinkedIn
                    </a>
                  )}
                </div>

                {/* AI intel strip */}
                {candidate.parsedProfile && (
                  <div className="mt-4 flex flex-wrap gap-3">
                    {candidate.parsedProfile.years_experience != null && (
                      <div className="flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700">
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        {candidate.parsedProfile.years_experience}+ yrs experience
                      </div>
                    )}
                    {candidate.parsedProfile.current_role && (
                      <div className="flex items-center gap-1.5 rounded-lg bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-700">
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                        {candidate.parsedProfile.current_role}
                        {candidate.parsedProfile.current_company ? ` · ${candidate.parsedProfile.current_company}` : ""}
                      </div>
                    )}
                    {candidate.parsedProfile.summary && (
                      <p className="w-full text-sm text-gray-500 leading-relaxed mt-1 line-clamp-2">{candidate.parsedProfile.summary}</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ═══════════════ STATS ROW ═══════════════ */}
        {!editing && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Experience", value: candidate.parsedProfile?.years_experience ? `${candidate.parsedProfile.years_experience}+ yrs` : candidate.experience.length > 0 ? `${candidate.experience.length} role${candidate.experience.length > 1 ? "s" : ""}` : "N/A", icon: "◷", color: "text-indigo-600 bg-indigo-50" },
              { label: "Skills",     value: `${candidate.skills.length}`,     icon: "◈", color: "text-violet-600 bg-violet-50" },
              { label: "Education",  value: candidate.education[0]?.degree || candidate.education[0]?.institution || (candidate.education.length > 0 ? `${candidate.education.length} entries` : "N/A"), icon: "◎", color: "text-purple-600 bg-purple-50" },
              { label: "Resumes",    value: `${candidate.resumes.length}`,    icon: "◻", color: "text-blue-600 bg-blue-50" },
            ].map(({ label, value, icon, color }) => (
              <div key={label} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-gray-200">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base ${color}`}>{icon}</div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">{label}</div>
                  <div className="text-sm font-bold text-gray-900 truncate max-w-[100px]" title={value}>{value}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ═══════════════ TABS ═══════════════ */}
        <div className="flex gap-0.5 overflow-x-auto rounded-2xl bg-gray-100 p-1 scrollbar-hide">
          {TABS.map(t => {
            const count =
              t.key === "skills"         ? candidate.skills.length :
              t.key === "experience"     ? candidate.experience.length :
              t.key === "education"      ? candidate.education.length :
              t.key === "certifications" ? candidate.certifications.length :
              t.key === "resumes"        ? candidate.resumes.length : null;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                  activeTab === t.key
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                {t.label}
                {count !== null && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                    activeTab === t.key ? "bg-indigo-100 text-indigo-700" : "bg-gray-200 text-gray-500"
                  }`}>{count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* ═══════════════ TAB CONTENT ═══════════════ */}
        <div className="rounded-2xl bg-white shadow-sm ring-1 ring-gray-200">

          {/* ── OVERVIEW ── */}
          {activeTab === "overview" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-0 divide-y md:divide-y-0 md:divide-x divide-gray-100">
              {/* Main content */}
              <div className="md:col-span-2 p-6 space-y-6">
                {candidate.summary && (
                  <div>
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-gray-400">Summary</h3>
                    <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-wrap">{candidate.summary}</p>
                  </div>
                )}

                {candidate.skills.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-gray-400">Top Skills</h3>
                    <div className="flex flex-wrap gap-2">
                      {candidate.skills.slice(0, 18).map(s => (
                        <span key={s.id} className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                          s.source === "parsed" ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100" : "bg-gray-100 text-gray-700"
                        }`}>
                          {s.name}{s.years ? ` · ${s.years}y` : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {candidate.experience.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-gray-400">Latest Experience</h3>
                    <div className="space-y-3">
                      {candidate.experience.slice(0, 2).map(e => (
                        <div key={e.id} className="flex gap-3 rounded-xl bg-gray-50 p-4">
                          <div className="mt-1 h-8 w-8 shrink-0 rounded-lg bg-white shadow-sm ring-1 ring-gray-200 flex items-center justify-center text-xs font-bold text-gray-500">
                            {e.company_name?.[0] ?? "?"}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-gray-900 truncate">{e.title}</div>
                            <div className="text-xs text-gray-500">{e.company_name}</div>
                            <div className="text-xs text-gray-400 mt-0.5">{fmtDate(e.start_date)} – {fmtDate(e.end_date)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Sidebar */}
              <div className="p-6 space-y-5">
                {/* Profile completeness */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-widest text-gray-400">Profile</span>
                    <span className={`text-xs font-bold ${completeness === 100 ? "text-emerald-600" : completeness >= 60 ? "text-amber-600" : "text-red-500"}`}>{completeness}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-gray-100">
                    <div className={`h-2 rounded-full transition-all duration-700 ${scoreWidth(completeness)} ${completeness === 100 ? "bg-emerald-500" : completeness >= 60 ? "bg-amber-400" : "bg-red-400"}`} />
                  </div>
                  {completeness < 100 && (
                    <p className="mt-2 text-[11px] text-gray-400">Complete all sections for better AI matching.</p>
                  )}
                </div>

                <div className="border-t border-gray-100 pt-5">
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-gray-400">Actions</h3>
                  {reparseResult && (
                    <div className={`mb-3 rounded-lg px-3 py-2 text-xs ${reparseResult.startsWith("Error") ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-700"}`}>
                      {reparseResult}
                    </div>
                  )}
                  <button type="button" onClick={handleReparse} disabled={reparsing}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-700 disabled:opacity-50 transition">
                    {reparsing ? (
                      <><span className="h-3.5 w-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />Queuing…</>
                    ) : (
                      <><svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>Re-parse Resume</>
                    )}
                  </button>
                  <p className="mt-2 text-center text-[11px] text-gray-400">AI re-extracts skills and experience from primary resume.</p>
                  {candidate.linkedin_url && (
                    <a href={candidate.linkedin_url} target="_blank" rel="noreferrer"
                      className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 transition">
                      <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>
                      View LinkedIn
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── SKILLS ── */}
          {activeTab === "skills" && (
            <div className="p-6 space-y-6">
              {parsedSkills.length > 0 && (
                <div>
                  <div className="mb-3 flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-indigo-500" />
                    <h3 className="text-xs font-bold uppercase tracking-widest text-gray-400">AI-Extracted ({parsedSkills.length})</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {parsedSkills.map(s => (
                      <span key={s.id} className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-100">
                        {s.name}{s.years ? <span className="ml-1 text-indigo-400">· {s.years}y</span> : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {manualSkills.length > 0 && (
                <div>
                  <div className="mb-3 flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-gray-400" />
                    <h3 className="text-xs font-bold uppercase tracking-widest text-gray-400">Manual ({manualSkills.length})</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {manualSkills.map(s => (
                      <span key={s.id} className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700">
                        {s.name}{s.years ? ` · ${s.years}y` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {candidate.skills.length === 0 && (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="mb-3 text-4xl opacity-30">◈</div>
                  <p className="text-sm text-gray-400">No skills extracted yet. Upload a resume and trigger re-parse.</p>
                </div>
              )}
            </div>
          )}

          {/* ── EXPERIENCE ── */}
          {activeTab === "experience" && (
            <div className="p-6">
              {candidate.experience.length > 0 ? (
                <div className="relative">
                  <div className="absolute left-4 top-0 bottom-0 w-px bg-gradient-to-b from-indigo-200 via-indigo-100 to-transparent" />
                  <div className="space-y-6 pl-12">
                    {candidate.experience.map((e, i) => (
                      <div key={e.id} className="relative">
                        <div className="absolute -left-12 top-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-[10px] font-bold text-white shadow">
                          {i + 1}
                        </div>
                        <div className="rounded-xl bg-gray-50 p-4 hover:bg-gray-100/60 transition">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="text-sm font-bold text-gray-900">{e.title}</div>
                              <div className="text-sm text-gray-600 font-medium">{e.company_name}</div>
                            </div>
                            {e.source === "parsed" && (
                              <span className="shrink-0 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-600">AI</span>
                            )}
                          </div>
                          <div className="mt-1 text-xs text-gray-400">{fmtDate(e.start_date)} – {fmtDate(e.end_date)}</div>
                          {e.description && (
                            <p className="mt-2 text-sm text-gray-500 leading-relaxed whitespace-pre-wrap">{e.description}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState icon="◷" text="No experience data available." />
              )}
            </div>
          )}

          {/* ── EDUCATION ── */}
          {activeTab === "education" && (
            <div className="p-6 space-y-3">
              {candidate.education.length > 0 ? candidate.education.map(e => (
                <div key={e.id} className="flex items-start gap-4 rounded-xl border border-gray-100 bg-gray-50 p-4 hover:bg-gray-100/60 transition">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-gray-200 text-sm font-bold text-purple-600">
                    {e.institution?.[0] ?? "U"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-gray-900">
                      {e.degree}{e.field_of_study ? ` in ${e.field_of_study}` : ""}
                    </div>
                    <div className="text-sm text-gray-600">{e.institution}</div>
                    <div className="mt-0.5 text-xs text-gray-400">{fmtDate(e.start_date)} – {fmtDate(e.end_date)}</div>
                  </div>
                  {e.source === "parsed" && (
                    <span className="shrink-0 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-600">AI</span>
                  )}
                </div>
              )) : <EmptyState icon="◎" text="No education data available." />}
            </div>
          )}

          {/* ── CERTIFICATIONS ── */}
          {activeTab === "certifications" && (
            <div className="p-6 space-y-3">
              {candidate.certifications.length > 0 ? candidate.certifications.map(c => (
                <div key={c.id} className="flex items-start gap-4 rounded-xl border border-gray-100 bg-gray-50 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 ring-1 ring-amber-200 text-lg">✦</div>
                  <div className="flex-1">
                    <div className="text-sm font-semibold text-gray-900">{c.name}</div>
                    {c.issuer && <div className="text-xs text-gray-500 mt-0.5">Issued by {c.issuer}</div>}
                    <div className="mt-1 flex flex-wrap gap-3 text-xs text-gray-400">
                      {c.issued_date && <span>Issued: {fmtDate(c.issued_date)}</span>}
                      {c.expiry_date && <span>Expires: {fmtDate(c.expiry_date)}</span>}
                    </div>
                    {c.credential_url && (
                      <a href={c.credential_url} target="_blank" rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-700 font-medium">
                        View Credential
                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                      </a>
                    )}
                  </div>
                </div>
              )) : <EmptyState icon="✦" text="No certifications found." />}
            </div>
          )}

          {/* ── RESUMES ── */}
          {activeTab === "resumes" && (
            <div className="p-6 space-y-5">

              {/* ── Upload area ── */}
              <div>
                <label
                  htmlFor="resume-upload"
                  className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-8 transition-all ${
                    uploading
                      ? "border-indigo-300 bg-indigo-50/50"
                      : "border-gray-200 bg-gray-50 hover:border-indigo-300 hover:bg-indigo-50/30"
                  }`}
                >
                  <input
                    id="resume-upload"
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="sr-only"
                    disabled={uploading}
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) { handleUploadResume(file); e.target.value = ""; }
                    }}
                  />
                  {uploading ? (
                    <>
                      <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
                      <p className="text-sm font-medium text-indigo-600">Uploading…</p>
                    </>
                  ) : (
                    <>
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                        </svg>
                      </div>
                      <div className="text-center">
                        <p className="text-sm font-semibold text-gray-700">
                          Click to upload resume
                        </p>
                        <p className="mt-0.5 text-xs text-gray-400">PDF, DOC, or DOCX · Max 10 MB</p>
                      </div>
                    </>
                  )}
                </label>

                {uploadSuccess && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700 ring-1 ring-emerald-200">
                    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                    {uploadSuccess}
                  </div>
                )}
                {uploadError && (
                  <div className="mt-3 rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700 ring-1 ring-red-200">{uploadError}</div>
                )}
              </div>

              {/* ── Resume list ── */}
              {candidate.resumes.length > 0 ? (
                <div className="space-y-3">
                  {candidate.resumes.map(r => {
                    const isPdf = r.mime_type.toLowerCase().includes("pdf");
                    const isDeleting = deletingResumeId === r.id;
                    const isSettingPrimary = settingPrimaryId === r.id;
                    const isConfirming = confirmDeleteId === r.id;

                    return (
                      <div key={r.id} className={`group relative rounded-xl border transition-all ${
                        r.is_primary ? "border-indigo-200 bg-indigo-50/40" : "border-gray-100 bg-gray-50 hover:border-gray-200 hover:bg-white"
                      }`}>
                        <div className="flex items-center gap-4 p-4">
                          {/* File type badge */}
                          <div className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl shadow-sm ring-1 ${
                            isPdf ? "bg-red-50 ring-red-200 text-red-600" : "bg-blue-50 ring-blue-200 text-blue-600"
                          }`}>
                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            <span className="text-[9px] font-bold mt-0.5">{isPdf ? "PDF" : "DOC"}</span>
                          </div>

                          {/* File info */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-gray-900 truncate max-w-xs">{r.file_name}</span>
                              {r.is_primary && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  ★ PRIMARY
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-400">
                              <span>{fmtBytes(r.file_size)}</span>
                              <span>·</span>
                              <span>Uploaded {new Date(r.uploaded_at).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}</span>
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex items-center gap-2 shrink-0">
                            <button type="button" onClick={() => openResumeViewer(r)}
                              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition shadow-sm">
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                              View
                            </button>
                            <a href={getFileUrl(r.file_url)} target="_blank" rel="noopener noreferrer"
                              className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition shadow-sm">
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                              Download
                            </a>
                            {!r.is_primary && (
                              <button type="button" onClick={() => handleSetPrimary(r.id)} disabled={isSettingPrimary}
                                className="flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 transition disabled:opacity-50">
                                {isSettingPrimary ? (
                                  <span className="h-3 w-3 border border-indigo-400 border-t-transparent rounded-full animate-spin" />
                                ) : "★"}
                                <span className="hidden sm:inline">Set Primary</span>
                              </button>
                            )}
                            {/* Delete */}
                            {!isConfirming ? (
                              <button type="button" aria-label="Delete resume" onClick={() => setConfirmDeleteId(r.id)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 bg-red-50 text-red-500 hover:bg-red-100 hover:text-red-700 transition">
                                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                              </button>
                            ) : (
                              <div className="flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-1.5 text-xs ring-1 ring-red-200">
                                <span className="font-medium text-red-700">Delete?</span>
                                <button type="button" onClick={() => handleDeleteResume(r.id)} disabled={isDeleting}
                                  className="rounded-md bg-red-600 px-2 py-0.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50 transition">
                                  {isDeleting ? "…" : "Yes"}
                                </button>
                                <button type="button" onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-gray-200 bg-white px-2 py-0.5 font-medium text-gray-600 hover:bg-gray-50 transition">
                                  No
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8 text-center rounded-xl bg-gray-50">
                  <p className="text-sm font-medium text-gray-500">No resumes uploaded yet</p>
                  <p className="mt-0.5 text-xs text-gray-400">Upload a resume above to begin AI parsing.</p>
                </div>
              )}
            </div>
          )}

          {/* ── AI SCORES ── */}
          {activeTab === "ai_scores" && (
            <div className="p-6">
              {candidate.applications.length === 0 ? (
                <EmptyState icon="◉" text="This candidate hasn't applied to any jobs yet." />
              ) : (
                <div className="space-y-4">
                  {/* Applied jobs grid */}
                  <div className="space-y-3">
                    {candidate.applications.map(app => {
                      const score = app.overall_score;
                      const isSelected = selectedJobId === app.job_id;
                      const appStatusCfg = STATUS_CONFIG[app.application_status] ?? { label: app.application_status, color: "bg-gray-100 text-gray-600", dot: "bg-gray-400" };
                      return (
                        <button
                          key={app.job_id}
                          type="button"
                          onClick={() => {
                            if (isSelected) { setSelectedJobId(""); setEvaluation(null); setEvalError(""); }
                            else { setSelectedJobId(app.job_id); setEvaluation(null); setEvalError(""); }
                          }}
                          className={`w-full text-left rounded-xl border p-4 transition-all ${
                            isSelected
                              ? "border-indigo-300 bg-indigo-50 ring-2 ring-indigo-200"
                              : "border-gray-100 bg-gray-50 hover:border-gray-200 hover:bg-white"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-4">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-gray-900 truncate">{app.job_title}</span>
                                <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${appStatusCfg.color}`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${appStatusCfg.dot}`} />
                                  {appStatusCfg.label}
                                </span>
                              </div>
                              <div className="mt-1 text-xs text-gray-400">
                                Applied {new Date(app.applied_at).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}
                              </div>
                            </div>

                            {/* Score pill */}
                            <div className="shrink-0 flex items-center gap-3">
                              {app.application_status === "interviewing" && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleEnableVoiceAI(app.application_id);
                                  }}
                                  disabled={enablingAI === app.application_id}
                                  className="flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition disabled:opacity-50"
                                  title="Enable Voice AI for this interview"
                                >
                                  {enablingAI === app.application_id ? (
                                    <span className="h-3.5 w-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
                                  ) : (
                                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                                    </svg>
                                  )}
                                  Enable Voice AI
                                </button>
                              )}
                              {score != null ? (
                                <div className={`flex flex-col items-center justify-center h-14 w-14 rounded-xl font-bold text-xl ${scoreColor(score)}`}>
                                  {score}
                                  <span className="text-[9px] font-normal opacity-60 mt-0.5">/ 100</span>
                                </div>
                              ) : (
                                <div className="flex flex-col items-center justify-center h-14 w-14 rounded-xl bg-gray-100 text-gray-400">
                                  <span className="text-xs font-medium">N/A</span>
                                  <span className="text-[9px] opacity-60 mt-0.5">No score</span>
                                </div>
                              )}
                              <svg className={`h-4 w-4 transition-transform ${isSelected ? "rotate-90 text-indigo-500" : "text-gray-300"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                              </svg>
                            </div>
                          </div>

                          {/* Inline score bars when score exists */}
                          {score != null && (
                            <div className="mt-3 grid grid-cols-3 gap-3 pt-3 border-t border-gray-200">
                              {[
                                { label: "Education", val: app.education_score ?? 0 },
                                { label: "Semantic",  val: app.semantic_score ?? 0 },
                                { label: "Overall",   val: score },
                              ].map(({ label, val }) => (
                                <div key={label}>
                                  <div className="flex justify-between text-[10px] text-gray-400 mb-1">
                                    <span>{label}</span>
                                    <span className="font-semibold">{val}</span>
                                  </div>
                                  <div className="h-1.5 rounded-full bg-gray-200">
                                    <div className={`h-1.5 rounded-full ${barColor(val)} ${scoreWidth(val)}`} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Expanded evaluation detail */}
                  {selectedJobId && (
                    <div className="rounded-xl border border-indigo-100 bg-white p-5 space-y-5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-gray-900">
                          AI Evaluation — {candidate.applications.find(a => a.job_id === selectedJobId)?.job_title}
                        </h3>
                        <button type="button" aria-label="Close evaluation panel" onClick={() => { setSelectedJobId(""); setEvaluation(null); setEvalError(""); }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-100 text-gray-500 hover:bg-gray-200 transition">
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                      </div>

                      {evalLoading && (
                        <div className="flex items-center gap-2 py-4 text-sm text-gray-400">
                          <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                          Loading evaluation…
                        </div>
                      )}

                      {evalError && !evalLoading && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{evalError}</div>
                      )}

                      {evaluation && !evalLoading && (
                        <div className="space-y-5">
                          <div className="grid grid-cols-3 gap-3">
                            {[
                              { label: "Resume",    value: evaluation.resume_score },
                              { label: "Interview", value: evaluation.interview_score },
                              { label: "Final",     value: evaluation.final_score },
                            ].map(({ label, value }) => (
                              <div key={label} className={`rounded-xl px-4 py-4 text-center ${scoreColor(value)}`}>
                                <p className="text-xs font-medium mb-1 opacity-70">{label}</p>
                                <p className="text-3xl font-bold">{value}</p>
                                <p className="text-[10px] mt-0.5 opacity-50">/100</p>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Recommendation</span>
                            {(() => {
                              const cfg = recConfig[evaluation.effective_recommendation?.toLowerCase()] ?? { label: evaluation.effective_recommendation, color: "bg-gray-100 text-gray-700 ring-1 ring-gray-200", icon: "?" };
                              return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold ${cfg.color}`}>{cfg.icon} {cfg.label}</span>;
                            })()}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {evaluation.strengths?.length > 0 && (
                              <div className="rounded-xl bg-emerald-50 p-4">
                                <p className="mb-3 text-xs font-bold uppercase tracking-widest text-emerald-700">Strengths</p>
                                <ul className="space-y-2">
                                  {evaluation.strengths.map((s, i) => (
                                    <li key={i} className="flex items-start gap-2 text-sm text-emerald-900"><span className="mt-0.5 text-emerald-500 shrink-0">✓</span>{s}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {evaluation.concerns?.length > 0 && (
                              <div className="rounded-xl bg-amber-50 p-4">
                                <p className="mb-3 text-xs font-bold uppercase tracking-widest text-amber-700">Concerns</p>
                                <ul className="space-y-2">
                                  {evaluation.concerns.map((c, i) => (
                                    <li key={i} className="flex items-start gap-2 text-sm text-amber-900"><span className="mt-0.5 text-amber-500 shrink-0">⚠</span>{c}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>

                          {evaluation.suggested_next_step && (
                            <div className="rounded-xl bg-indigo-50 border border-indigo-100 px-4 py-3">
                              <p className="text-xs font-bold uppercase tracking-widest text-indigo-600 mb-1">Suggested Next Step</p>
                              <p className="text-sm text-indigo-900">{evaluation.suggested_next_step}</p>
                            </div>
                          )}

                          <div className="border-t border-gray-100 pt-3">
                            <button type="button" onClick={() => router.push(`/recruiter/candidates/${id}/${selectedJobId}/evaluation`)}
                              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition">
                              View Full Evaluation
                              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ── TRANSCRIPT ── */}
          {activeTab === "transcript" && (
            <div className="p-6 space-y-5">
              {sessionsLoading && (
                <div className="flex items-center gap-2 py-2 text-sm text-gray-400">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                  Looking for AI voice interviews…
                </div>
              )}

              {!sessionsLoading && availableSessions.length > 1 && (
                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-widest text-gray-400">AI Voice Interview Sessions</label>
                  <div className="flex flex-wrap gap-2">
                    {availableSessions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleLoadSession(s.id)}
                        className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                          session?.id === s.id
                            ? "border-indigo-300 bg-indigo-50 ring-2 ring-indigo-200"
                            : "border-gray-200 bg-gray-50 hover:border-gray-300 hover:bg-white"
                        }`}
                      >
                        <span className="block font-semibold text-gray-700">{s.job_title || "AI Voice Interview"}</span>
                        <span className="text-gray-400">
                          {s.status} · {new Date(s.started_at).toLocaleDateString()}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!sessionsLoading && availableSessions.length === 0 && !session && (
                <EmptyState icon="◑" text="No AI voice interview has been recorded for this candidate yet." />
              )}

              {sessionError && <p className="mt-2 text-sm text-red-600">{sessionError}</p>}

              {session && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="rounded-full bg-gray-100 px-2.5 py-1 font-semibold text-gray-700">{session.status}</span>
                    <span className="text-gray-400">Session: {session.id}</span>
                  </div>

                  <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4 space-y-4 max-h-[560px] overflow-y-auto">
                    {session.opening_text && (
                      <div className="flex justify-start">
                        <div className="max-w-[80%] rounded-2xl rounded-tl-sm bg-indigo-600 px-4 py-3 text-sm text-white">
                          <p className="text-[10px] font-bold uppercase tracking-wider mb-1 text-indigo-200">AI Interviewer</p>
                          {session.opening_text}
                        </div>
                      </div>
                    )}
                    {session.answers.map((item, i) => (
                      <div key={i} className="space-y-2">
                        <div className="flex justify-start">
                          <div className="max-w-[80%] rounded-2xl rounded-tl-sm bg-indigo-500 px-4 py-3 text-sm text-white">
                            <p className="text-[10px] font-bold uppercase tracking-wider mb-1 text-indigo-200">Q{i + 1}</p>
                            {item.question}
                          </div>
                        </div>
                        <div className="flex justify-end">
                          <div className="max-w-[80%] space-y-2">
                            <div className="rounded-2xl rounded-tr-sm bg-white border border-gray-200 px-4 py-3 text-sm text-gray-800 shadow-sm">
                              <p className="text-[10px] font-bold uppercase tracking-wider mb-1 text-gray-400">Candidate</p>
                              {item.answer || <span className="text-gray-400 italic">No answer recorded</span>}
                            </div>
                            <div className="rounded-xl border border-gray-100 bg-white px-3 py-2.5 space-y-2 shadow-sm">
                              <MiniScoreRow label="Technical" value={item.technical} />
                              <MiniScoreRow label="Communication" value={item.communication} />
                              <MiniScoreRow label="Confidence" value={item.confidence} />
                              {item.feedback && <p className="pt-1.5 border-t border-gray-100 text-xs text-gray-500 leading-relaxed">{item.feedback}</p>}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                    {session.closing_text && (
                      <div className="flex justify-start">
                        <div className="max-w-[80%] rounded-2xl rounded-tl-sm bg-indigo-600 px-4 py-3 text-sm text-white">
                          <p className="text-[10px] font-bold uppercase tracking-wider mb-1 text-indigo-200">AI Interviewer — Closing</p>
                          {session.closing_text}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: "Technical", value: session.avg_technical },
                      { label: "Communication", value: session.avg_communication },
                      { label: "Confidence", value: session.avg_confidence },
                    ].map(({ label, value }) => (
                      <div key={label} className={`rounded-xl px-3 py-3 text-center ${scoreColor(value)}`}>
                        <p className="text-xs opacity-70 mb-1">{label}</p>
                        <p className="text-xl font-bold">{value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sessionLoading && (
                <div className="flex items-center gap-2 py-2 text-sm text-gray-400">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                  Loading transcript…
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ═══════════════ RESUME VIEWER MODAL ═══════════════ */}
      {viewingResume && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="relative flex h-[92vh] w-full max-w-5xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
            {/* Modal header */}
            <div className="flex items-center justify-between border-b border-gray-100 bg-white px-5 py-3.5">
              <div className="flex items-center gap-3">
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl shadow-sm ring-1 ${
                  viewingResume.mime_type.includes("pdf") ? "bg-red-50 ring-red-200 text-red-600" : "bg-blue-50 ring-blue-200 text-blue-600"
                }`}>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-900">{viewingResume.file_name}</p>
                  <p className="text-xs text-gray-400">{fmtBytes(viewingResume.file_size)} · {new Date(viewingResume.uploaded_at).toLocaleDateString()}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a href={getFileUrl(viewingResume.file_url)} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                  Download
                </a>
                <button type="button" aria-label="Close resume viewer" onClick={() => { setViewingResume(null); setViewerContent(""); }}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-gray-100 text-gray-500 hover:bg-red-50 hover:text-red-600 transition">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            </div>
            {/* Modal body */}
            <div className="flex-1 overflow-auto bg-gray-100">
              {viewerLoading ? (
                <div className="flex h-full items-center justify-center">
                  <div className="flex flex-col items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                    <p className="text-sm text-gray-400">Loading document…</p>
                  </div>
                </div>
              ) : (
                <iframe src={viewerContent} className="h-full w-full border-0" title={viewingResume.file_name} />
              )}
            </div>
          </div>
        </div>
      )}
    </RoleGuard>
  );
}

// ─── Shared empty state ───────────────────────────────────────────────────────
function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="mb-3 text-4xl opacity-20">{icon}</div>
      <p className="text-sm text-gray-400">{text}</p>
    </div>
  );
}
