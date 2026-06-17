"use client";

import { useEffect, useState, useCallback } from "react";
import { api, ApiError } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ──────────────────────────────────────────────────────────────────

interface Stage {
  id: string;
  name: string;
  display: string;
  position: number;
  color: string;
}

interface Candidate {
  pipelineId: string;
  applicationId: string;
  candidateId: string;
  firstName: string;
  lastName: string;
  email: string;
  jobId: string;
  jobTitle: string;
  enteredAt: string;
  overallScore?: number;
  applicationStatus?: string;
}

interface Column {
  stage: Stage;
  candidates: Candidate[];
}

interface Job {
  id: string;
  title: string;
}

interface StageProgress {
  id: string;
  stage_config_id: string;
  stage_name: string;
  stage_order: number;
  stage_type: string;
  status: string;
  score?: number;
  passed?: boolean;
  attempt_number: number;
  invited_at?: string;
  started_at?: string;
  completed_at?: string;
}

interface Note {
  id: string;
  note: string;
  is_private: boolean;
  created_by: string;
  created_at: string;
  author_name?: string;
}

interface Override {
  id: string;
  original_score?: number;
  override_score?: number;
  original_decision?: string;
  override_decision: string;
  notes: string;
  overridden_at: string;
  overrider_name?: string;
}

type SortKey = "name" | "job" | "stage" | "score" | "days";

// Static Tailwind color map keyed by stage name (avoids dynamic inline styles)
const STAGE_STYLE: Record<string, { dot: string; badge: string; activeBorder: string; activeBg: string }> = {
  applied:    { dot: "bg-gray-400",    badge: "bg-gray-100 text-gray-700",      activeBorder: "border-gray-400",    activeBg: "bg-gray-50"    },
  screening:  { dot: "bg-yellow-400",  badge: "bg-yellow-100 text-yellow-800",  activeBorder: "border-yellow-400",  activeBg: "bg-yellow-50"  },
  interview:  { dot: "bg-blue-400",    badge: "bg-blue-100 text-blue-800",      activeBorder: "border-blue-400",    activeBg: "bg-blue-50"    },
  assessment: { dot: "bg-purple-400",  badge: "bg-purple-100 text-purple-800",  activeBorder: "border-purple-400",  activeBg: "bg-purple-50"  },
  offer:      { dot: "bg-emerald-400", badge: "bg-emerald-100 text-emerald-800",activeBorder: "border-emerald-400", activeBg: "bg-emerald-50" },
  hired:      { dot: "bg-green-500",   badge: "bg-green-100 text-green-800",    activeBorder: "border-green-500",   activeBg: "bg-green-50"   },
  rejected:         { dot: "bg-red-400",     badge: "bg-red-100 text-red-700",        activeBorder: "border-red-400",     activeBg: "bg-red-50"     },
  pending_approval: { dot: "bg-orange-400",  badge: "bg-orange-100 text-orange-800", activeBorder: "border-orange-400",  activeBg: "bg-orange-50"  },
};
const defaultStyle = { dot: "bg-gray-300", badge: "bg-gray-100 text-gray-600", activeBorder: "border-gray-400", activeBg: "bg-gray-50" };
function stageStyle(name: string) { return STAGE_STYLE[name.toLowerCase()] ?? defaultStyle; }
type SortDir = "asc" | "desc";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function daysAgo(dateStr: string) {
  const d = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
  return d === 0 ? "Today" : d === 1 ? "1d ago" : `${d}d ago`;
}

function daysNum(dateStr: string) {
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}

function statusColor(status: string) {
  const map: Record<string, string> = {
    passed: "bg-green-100 text-green-700",
    failed: "bg-red-100 text-red-700",
    completed: "bg-blue-100 text-blue-700",
    in_progress: "bg-yellow-100 text-yellow-700",
    invited: "bg-purple-100 text-purple-700",
    scheduled: "bg-indigo-100 text-indigo-700",
    pending: "bg-gray-100 text-gray-500",
    skipped: "bg-gray-100 text-gray-400",
    screening: "bg-yellow-100 text-yellow-700",
    interviewing: "bg-blue-100 text-blue-700",
    rejected: "bg-red-100 text-red-600",
    offered: "bg-emerald-100 text-emerald-700",
    hired: "bg-green-100 text-green-700",
    reviewing: "bg-orange-100 text-orange-700",
  };
  return map[status] ?? "bg-gray-100 text-gray-500";
}

function scoreChip(score?: number) {
  if (score == null) return null;
  const color =
    score >= 75 ? "bg-green-100 text-green-700" :
    score >= 50 ? "bg-yellow-100 text-yellow-700" :
    "bg-red-100 text-red-700";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${color}`}>
      {score.toFixed(0)}%
    </span>
  );
}

const STAGE_TYPE_LABELS: Record<string, string> = {
  ai_interview: "AI Interview",
  coding_assessment: "Coding Test",
  manual_interview: "Manual Interview",
  hr_round: "HR Round",
  document_check: "Document Check",
};

// ─── Candidate Detail Panel ───────────────────────────────────────────────────

function CandidatePanel({
  candidate, stages, onClose, onMoved,
}: {
  candidate: Candidate;
  stages: Stage[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const [tab, setTab] = useState<"overview" | "progress" | "notes" | "override">("overview");
  const [progress, setProgress] = useState<StageProgress[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [loadingProgress, setLoadingProgress] = useState(false);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [loadingOverrides, setLoadingOverrides] = useState(false);

  const [newNote, setNewNote] = useState("");
  const [notePrivate, setNotePrivate] = useState(true);
  const [savingNote, setSavingNote] = useState(false);

  const [overrideScore, setOverrideScore] = useState("");
  const [overrideDecision, setOverrideDecision] = useState<"shortlist" | "reject" | "hold" | "advance">("hold");
  const [overrideNotes, setOverrideNotes] = useState("");
  const [savingOverride, setSavingOverride] = useState(false);

  const [targetStage, setTargetStage] = useState("");
  const [moving, setMoving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [actionError, setActionError] = useState("");

  const appId = candidate.applicationId;

  const loadProgress = useCallback(async () => {
    setLoadingProgress(true);
    try { const d = await api.get<StageProgress[]>(`/pipeline/${appId}/stage-progress`); setProgress(d); }
    catch { /* ignore */ } finally { setLoadingProgress(false); }
  }, [appId]);

  const loadNotes = useCallback(async () => {
    setLoadingNotes(true);
    try { const d = await api.get<Note[]>(`/pipeline/${appId}/notes`); setNotes(d); }
    catch { /* ignore */ } finally { setLoadingNotes(false); }
  }, [appId]);

  const loadOverrides = useCallback(async () => {
    setLoadingOverrides(true);
    try { const d = await api.get<Override[]>(`/pipeline/${appId}/override`); setOverrides(d); }
    catch { /* ignore */ } finally { setLoadingOverrides(false); }
  }, [appId]);

  useEffect(() => {
    if (tab === "progress") loadProgress();
    if (tab === "notes") loadNotes();
    if (tab === "override") loadOverrides();
  }, [tab, loadProgress, loadNotes, loadOverrides]);

  async function addNote() {
    if (!newNote.trim()) return;
    setSavingNote(true); setActionError("");
    try {
      await api.post(`/pipeline/${appId}/notes`, { note: newNote, isPrivate: notePrivate });
      setNewNote(""); await loadNotes();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Failed to save note");
    } finally { setSavingNote(false); }
  }

  async function submitOverride() {
    if (!overrideNotes.trim()) { setActionError("Justification notes are required for overrides"); return; }
    setSavingOverride(true); setActionError("");
    try {
      await api.post(`/pipeline/${appId}/override`, {
        override_score: overrideScore ? parseFloat(overrideScore) : undefined,
        override_decision: overrideDecision,
        notes: overrideNotes,
      });
      setOverrideNotes(""); setOverrideScore(""); await loadOverrides();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Failed to apply override");
    } finally { setSavingOverride(false); }
  }

  async function moveStage() {
    if (!targetStage) return;
    setMoving(true); setActionError("");
    try { await api.patch(`/pipeline/${appId}/move`, { stageId: targetStage }); onMoved(); onClose(); }
    catch (err) { setActionError(err instanceof ApiError ? err.message : "Failed to move candidate"); }
    finally { setMoving(false); }
  }

  async function handleApprove() {
    setApproving(true); setActionError("");
    try {
      await api.post(`/candidates/applications/${appId}/approve`, {});
      onMoved();
      onClose();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Failed to approve candidate");
    } finally { setApproving(false); }
  }

  const initials = `${candidate.firstName[0] ?? ""}${candidate.lastName[0] ?? ""}`.toUpperCase();
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "progress", label: "Stage Progress" },
    { key: "notes", label: "Notes" },
    { key: "override", label: "Override" },
  ] as const;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed right-0 top-0 z-50 flex h-full w-[480px] flex-col border-l border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start gap-4 border-b border-gray-100 px-6 py-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
            {initials}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="truncate text-base font-semibold text-gray-900">
              {candidate.firstName} {candidate.lastName}
            </h2>
            <p className="truncate text-xs text-gray-500">{candidate.email}</p>
            <p className="mt-0.5 truncate text-xs text-blue-600">{candidate.jobTitle}</p>
          </div>
          <button type="button" aria-label="Close panel" title="Close panel" onClick={onClose} className="ml-2 shrink-0 rounded-md p-1 text-gray-400 hover:bg-gray-100">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Move Stage Bar */}
        <div className="flex items-center gap-2 border-b border-gray-100 bg-gray-50 px-6 py-3">
          <span className="text-xs text-gray-500 shrink-0">Move to:</span>
          <select
            aria-label="Target pipeline stage"
            title="Target pipeline stage"
            className="flex-1 rounded border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-700"
            value={targetStage}
            onChange={(e) => setTargetStage(e.target.value)}
          >
            <option value="">— select stage —</option>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.display || s.name}</option>)}
          </select>
          <button
            type="button"
            onClick={moveStage}
            disabled={!targetStage || moving}
            className="shrink-0 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          >
            {moving ? "Moving…" : "Move"}
          </button>
        </div>

        {/* HR Approval Action */}
        {(candidate.applicationStatus === "reviewing") && (
          <div className="border-b border-orange-100 bg-orange-50 px-6 py-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <p className="text-xs font-semibold text-orange-800">Pending HR Approval</p>
                <p className="mt-0.5 text-[10px] text-orange-600 leading-tight">
                  This candidate has been shortlisted by AI. Review their evaluation and approve to send an interview invitation.
                </p>
              </div>
              <button
                type="button"
                onClick={handleApprove}
                disabled={approving}
                className="shrink-0 rounded-md bg-orange-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-orange-700 disabled:opacity-50 transition-all flex items-center gap-2"
              >
                {approving ? (
                  <>
                    <div className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Approving…
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    Approve
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex border-b border-gray-200 px-6">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => { setTab(t.key); setActionError(""); }}
              className={`mr-4 border-b-2 py-3 text-xs font-medium transition-colors ${
                tab === t.key ? "border-blue-600 text-blue-600" : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {actionError && (
          <div className="mx-6 mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{actionError}</div>
        )}

        <div className="flex-1 overflow-y-auto p-6">
          {/* OVERVIEW */}
          {tab === "overview" && (
            <div className="space-y-4">
              <InfoRow label="Candidate ID" value={candidate.candidateId.slice(0, 8) + "…"} />
              <InfoRow label="Application ID" value={candidate.applicationId.slice(0, 8) + "…"} />
              <InfoRow label="Job" value={candidate.jobTitle} />
              <InfoRow label="In stage since" value={daysAgo(candidate.enteredAt)} />
              {candidate.overallScore != null && (
                <InfoRow label="AI Score" value={`${candidate.overallScore.toFixed(1)}%`} />
              )}
              {candidate.applicationStatus && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gray-500">Status</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${statusColor(candidate.applicationStatus)}`}>
                    {candidate.applicationStatus.replace(/_/g, " ")}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* STAGE PROGRESS */}
          {tab === "progress" && (
            loadingProgress ? <p className="text-xs text-gray-400">Loading…</p> :
            progress.length === 0 ? <p className="text-xs text-gray-400">No stage progress configured for this job yet.</p> : (
              <div className="space-y-3">
                {progress.map((sp, i) => (
                  <div key={sp.id} className="relative flex gap-3">
                    {i < progress.length - 1 && <div className="absolute left-4 top-9 h-full w-px bg-gray-200" />}
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white z-10 ${
                      sp.status === "passed" ? "bg-green-500" : sp.status === "failed" ? "bg-red-400" :
                      sp.status === "completed" ? "bg-blue-500" : sp.status === "in_progress" ? "bg-yellow-400" : "bg-gray-300"
                    }`}>{sp.stage_order}</div>
                    <div className="flex-1 rounded-lg border border-gray-100 bg-gray-50 p-3">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-gray-800">{sp.stage_name}</p>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusColor(sp.status)}`}>{sp.status}</span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-gray-400">
                        {STAGE_TYPE_LABELS[sp.stage_type] ?? sp.stage_type} · Attempt {sp.attempt_number}
                      </p>
                      {sp.score != null && (
                        <div className="mt-2 flex items-center gap-2">
                          <meter className="h-1.5 flex-1" value={sp.score} min={0} max={100} low={50} high={75} optimum={100} />
                          <span className="text-[10px] font-medium text-gray-600">{sp.score.toFixed(0)}%</span>
                        </div>
                      )}
                      {sp.completed_at && <p className="mt-1 text-[10px] text-gray-400">Completed {daysAgo(sp.completed_at)}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* NOTES */}
          {tab === "notes" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-gray-200 p-4">
                <p className="mb-2 text-xs font-medium text-gray-700">Add Note</p>
                <textarea
                  rows={3}
                  className="w-full resize-none rounded border border-gray-200 px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                  placeholder="Write your note…"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
                <div className="mt-2 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs text-gray-500 cursor-pointer">
                    <input type="checkbox" checked={notePrivate} onChange={(e) => setNotePrivate(e.target.checked)} className="rounded" />
                    Private (team only)
                  </label>
                  <button type="button" onClick={addNote} disabled={savingNote || !newNote.trim()}
                    className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40">
                    {savingNote ? "Saving…" : "Save Note"}
                  </button>
                </div>
              </div>
              {loadingNotes ? <p className="text-xs text-gray-400">Loading…</p> :
               notes.length === 0 ? <p className="text-xs text-gray-400">No notes yet.</p> : (
                <div className="space-y-3">
                  {notes.map((n) => (
                    <div key={n.id} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-gray-700 whitespace-pre-wrap">{n.note}</p>
                        {n.is_private && <span className="shrink-0 rounded bg-gray-200 px-1.5 py-0.5 text-[9px] text-gray-500">private</span>}
                      </div>
                      <p className="mt-1.5 text-[10px] text-gray-400">{n.author_name ?? "Recruiter"} · {daysAgo(n.created_at)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* OVERRIDE */}
          {tab === "override" && (
            <div className="space-y-5">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <p className="mb-3 text-xs font-semibold text-amber-800">Recruiter Override</p>
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs text-gray-600">Override Score (optional)</label>
                    <input type="number" min="0" max="100" step="0.1" placeholder="0 – 100"
                      className="w-full rounded border border-gray-200 px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
                      value={overrideScore} onChange={(e) => setOverrideScore(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-gray-600">Decision</label>
                    <select
                      aria-label="Override decision"
                      title="Override decision"
                      className="w-full rounded border border-gray-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
                      value={overrideDecision} onChange={(e) => setOverrideDecision(e.target.value as typeof overrideDecision)}>
                      <option value="shortlist">Shortlist</option>
                      <option value="advance">Advance</option>
                      <option value="hold">Hold</option>
                      <option value="reject">Reject</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-gray-600">Justification <span className="text-red-500">*</span></label>
                    <textarea rows={3} placeholder="Required: explain your override decision…"
                      className="w-full resize-none rounded border border-gray-200 px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
                      value={overrideNotes} onChange={(e) => setOverrideNotes(e.target.value)} />
                  </div>
                  <button type="button" onClick={submitOverride} disabled={savingOverride || !overrideNotes.trim()}
                    className="w-full rounded-md bg-amber-600 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-40">
                    {savingOverride ? "Applying…" : "Apply Override"}
                  </button>
                </div>
              </div>
              {loadingOverrides ? <p className="text-xs text-gray-400">Loading history…</p> :
               overrides.length === 0 ? <p className="text-xs text-gray-400">No overrides on record.</p> : (
                <div>
                  <p className="mb-2 text-xs font-medium text-gray-600">Override History</p>
                  <div className="space-y-2">
                    {overrides.map((o) => (
                      <div key={o.id} className="rounded-lg border border-gray-100 bg-gray-50 p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium capitalize text-gray-800">{o.override_decision}</span>
                          {o.override_score != null && scoreChip(o.override_score)}
                        </div>
                        <p className="mt-1 text-gray-600 italic">{o.notes}</p>
                        <p className="mt-1 text-[10px] text-gray-400">{o.overrider_name ?? "Recruiter"} · {daysAgo(o.overridden_at)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-xs font-medium text-gray-800">{value}</span>
    </div>
  );
}

// ─── Sort icon ────────────────────────────────────────────────────────────────

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <span className={`ml-1 inline-block text-[10px] ${active ? "text-blue-600" : "text-gray-300"}`}>
      {!active ? "↕" : dir === "asc" ? "↑" : "↓"}
    </span>
  );
}

// ─── Main Pipeline Page ───────────────────────────────────────────────────────

export default function PipelinePage() {
  const [columns, setColumns] = useState<Column[]>([]);
  const [allStages, setAllStages] = useState<Stage[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJob, setSelectedJob] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Candidate | null>(null);

  // Filters & sort
  const [stageFilter, setStageFilter] = useState<string>(""); // stage id or ""
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("days");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [stagesData, boardData, jobsData] = await Promise.all([
        api.get<Stage[]>("/pipeline/stages"),
        api.get<Column[]>(`/pipeline/board${selectedJob ? `?jobId=${selectedJob}` : ""}`),
        api.get<Job[]>("/jobs?status=open&limit=100"),
      ]);
      const sortedStages = stagesData.sort((a, b) => a.position - b.position);
      setAllStages(sortedStages);
      setJobs(Array.isArray(jobsData) ? jobsData : (jobsData as any).jobs ?? []);
      const boardMap = new Map(boardData.map((col) => [col.stage.id, col]));
      setColumns(sortedStages.map((stage) => boardMap.get(stage.id) ?? { stage, candidates: [] }));
    } catch { setError("Failed to load pipeline"); }
    finally { setLoading(false); }
  }, [selectedJob]);

  useEffect(() => { load(); }, [load]);

  // Flatten all candidates
  const allCandidates: (Candidate & { stage: Stage })[] = columns.flatMap((col) =>
    col.candidates.map((c) => ({ ...c, stage: col.stage }))
  );

  // Apply filters
  const filtered = allCandidates.filter((c) => {
    if (stageFilter && c.stage.id !== stageFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      if (
        !c.firstName.toLowerCase().includes(q) &&
        !c.lastName.toLowerCase().includes(q) &&
        !c.email.toLowerCase().includes(q) &&
        !c.jobTitle.toLowerCase().includes(q)
      ) return false;
    }
    return true;
  });

  // Apply sort
  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0;
    if (sortKey === "name") cmp = `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
    else if (sortKey === "job") cmp = a.jobTitle.localeCompare(b.jobTitle);
    else if (sortKey === "stage") cmp = a.stage.position - b.stage.position;
    else if (sortKey === "score") cmp = (a.overallScore ?? -1) - (b.overallScore ?? -1);
    else if (sortKey === "days") cmp = daysNum(a.enteredAt) - daysNum(b.enteredAt);
    return sortDir === "asc" ? cmp : -cmp;
  });

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir("desc"); }
  }

  const totalCandidates = allCandidates.length;

  // KPI counts
  const stageCounts = Object.fromEntries(columns.map((col) => [col.stage.id, col.candidates.length]));

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      {/* ── Page header ── */}
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Candidate Pipeline</h1>
          <p className="text-sm text-gray-500">
            {totalCandidates} candidate{totalCandidates !== 1 ? "s" : ""} across {columns.length} stages
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            aria-label="Filter by job"
            title="Filter by job"
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={selectedJob}
            onChange={(e) => { setSelectedJob(e.target.value); setStageFilter(""); }}
          >
            <option value="">All Jobs</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
          </select>
          <button type="button" onClick={load}
            className="rounded-lg border border-gray-200 bg-white p-2 text-gray-500 shadow-sm hover:bg-gray-50"
            aria-label="Refresh">
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
        </div>
      ) : (
        <>
          {/* ── KPI stage cards ── */}
          <div className="mb-5 grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-9">
            {/* "All" card */}
            <button
              type="button"
              onClick={() => setStageFilter("")}
              className={`flex flex-col items-center rounded-xl border px-3 py-3 text-center transition-all ${
                stageFilter === ""
                  ? "border-blue-400 bg-blue-50 shadow-sm"
                  : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50"
              }`}
            >
              <span className="text-xl font-bold text-gray-800">{totalCandidates}</span>
              <span className="mt-0.5 text-[10px] font-medium text-gray-500">All</span>
            </button>

            {columns.map((col) => {
              const active = stageFilter === col.stage.id;
              const count = stageCounts[col.stage.id] ?? 0;
              const cs = stageStyle(col.stage.name);
              return (
                <button
                  key={col.stage.id}
                  type="button"
                  aria-label={`Filter by ${col.stage.display || col.stage.name}`}
                  title={`Filter by ${col.stage.display || col.stage.name}`}
                  onClick={() => setStageFilter(active ? "" : col.stage.id)}
                  className={`flex flex-col items-center rounded-xl border px-3 py-3 text-center transition-all ${
                    active
                      ? `${cs.activeBorder} ${cs.activeBg} shadow-sm`
                      : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50"
                  }`}
                >
                  <div className="flex items-center gap-1">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${cs.dot}`} />
                    <span className="text-xl font-bold text-gray-800">{count}</span>
                  </div>
                  <span className="mt-0.5 text-[10px] font-medium text-gray-500 leading-tight">
                    {col.stage.display || col.stage.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ── Search bar ── */}
          <div className="mb-4 flex items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
              </svg>
              <input
                type="text"
                placeholder="Search by name, email or job…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {(stageFilter || search) && (
              <button
                type="button"
                onClick={() => { setStageFilter(""); setSearch(""); }}
                className="text-xs text-gray-400 hover:text-gray-600"
              >
                Clear filters
              </button>
            )}
            <span className="ml-auto text-xs text-gray-400">{sorted.length} result{sorted.length !== 1 ? "s" : ""}</span>
          </div>

          {/* ── Candidate table ── */}
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3 text-left">
                    <button type="button" onClick={() => toggleSort("name")} className="flex items-center hover:text-gray-800">
                      Candidate <SortIcon active={sortKey === "name"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left">
                    <button type="button" onClick={() => toggleSort("job")} className="flex items-center hover:text-gray-800">
                      Job <SortIcon active={sortKey === "job"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left">
                    <button type="button" onClick={() => toggleSort("stage")} className="flex items-center hover:text-gray-800">
                      Stage <SortIcon active={sortKey === "stage"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left">
                    <button type="button" onClick={() => toggleSort("score")} className="flex items-center hover:text-gray-800">
                      AI Score <SortIcon active={sortKey === "score"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">
                    <button type="button" onClick={() => toggleSort("days")} className="flex items-center hover:text-gray-800">
                      In Stage <SortIcon active={sortKey === "days"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {sorted.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-sm text-gray-400">
                      {stageFilter || search ? "No candidates match your filters." : "No candidates in the pipeline yet."}
                    </td>
                  </tr>
                ) : (
                  sorted.map((c) => (
                    <tr
                      key={c.applicationId}
                      className="cursor-pointer hover:bg-gray-50 transition-colors"
                      onClick={() => setSelected(c)}
                    >
                      {/* Name */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
                            {(c.firstName?.[0] ?? "?")}{(c.lastName?.[0] ?? "")}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-gray-900">{c.firstName} {c.lastName}</p>
                            <p className="truncate text-xs text-gray-400">{c.email}</p>
                          </div>
                        </div>
                      </td>

                      {/* Job */}
                      <td className="px-4 py-3 text-xs text-gray-600 max-w-[160px]">
                        <p className="truncate">{c.jobTitle}</p>
                      </td>

                      {/* Stage */}
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${stageStyle(c.stage.name).badge}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${stageStyle(c.stage.name).dot}`} />
                          {c.stage.display || c.stage.name}
                        </span>
                      </td>

                      {/* Score */}
                      <td className="px-4 py-3">
                        {c.overallScore != null ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100">
                              <div
                                className={`h-full rounded-full ${
                                  c.overallScore >= 75 ? "bg-green-500" :
                                  c.overallScore >= 50 ? "bg-yellow-400" : "bg-red-400"
                                }`}
                                style={{ width: `${c.overallScore}%` }}
                              />
                            </div>
                            {scoreChip(c.overallScore)}
                          </div>
                        ) : (
                          <span className="text-xs text-gray-300">—</span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="px-4 py-3">
                        {c.applicationStatus ? (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${statusColor(c.applicationStatus)}`}>
                            {c.applicationStatus.replace(/_/g, " ")}
                          </span>
                        ) : <span className="text-xs text-gray-300">—</span>}
                      </td>

                      {/* Days in stage */}
                      <td className="px-4 py-3 text-xs text-gray-500">{daysAgo(c.enteredAt)}</td>

                      {/* Arrow */}
                      <td className="px-4 py-3 text-right">
                        <svg className="ml-auto h-4 w-4 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Candidate detail panel */}
      {selected && (
        <CandidatePanel
          candidate={selected}
          stages={allStages}
          onClose={() => setSelected(null)}
          onMoved={() => { setSelected(null); load(); }}
        />
      )}
    </RoleGuard>
  );
}
