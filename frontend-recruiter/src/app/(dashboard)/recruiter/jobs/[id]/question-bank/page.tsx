"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ────────────────────────────────────────────────────────────────────

type Difficulty = "easy" | "medium" | "hard";
type Category = "technical" | "behavioral" | "situational" | "domain" | "culture_fit" | "other";

interface Question {
  id: string;
  question_text: string;
  category: Category;
  difficulty: Difficulty;
  expected_answer?: string;
  follow_up?: string;
  time_limit_s: number;
  score_weight: number;
  tags: string[];
  is_active: boolean;
  created_at: string;
}

interface Bank {
  id: string;
  name: string;
  description?: string;
  job_id?: string;
  job_title?: string;
  question_count: number;
  questions?: Question[];
}

interface Job { id: string; title: string; }

// ─── Helpers ──────────────────────────────────────────────────────────────────

const DIFFICULTY_COLORS: Record<Difficulty, string> = {
  easy:   "bg-green-100 text-green-700",
  medium: "bg-yellow-100 text-yellow-700",
  hard:   "bg-red-100 text-red-700",
};

const CATEGORY_LABELS: Record<Category, string> = {
  technical:    "Technical",
  behavioral:   "Behavioral",
  situational:  "Situational",
  domain:       "Domain",
  culture_fit:  "Culture Fit",
  other:        "Other",
};

const BLANK_QUESTION = {
  question_text: "",
  category: "technical" as Category,
  difficulty: "medium" as Difficulty,
  expected_answer: "",
  follow_up: "",
  time_limit_s: 120,
  score_weight: 1.0,
  tags: [] as string[],
};

// ─── Question Form ─────────────────────────────────────────────────────────────

function QuestionForm({
  initial,
  onSave,
  onCancel,
  saving,
}: {
  initial: typeof BLANK_QUESTION;
  onSave: (q: typeof BLANK_QUESTION) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [q, setQ] = useState(initial);
  const [tagInput, setTagInput] = useState(initial.tags.join(", "));

  const set = (field: keyof typeof BLANK_QUESTION, value: unknown) =>
    setQ((prev) => ({ ...prev, [field]: value }));

  function submit() {
    const tags = tagInput.split(",").map((t) => t.trim()).filter(Boolean);
    onSave({ ...q, tags });
  }

  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-4">
      {/* Question text */}
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-700">
          Question <span className="text-red-500">*</span>
        </label>
        <textarea
          rows={3}
          aria-label="Question text"
          placeholder="Enter interview question…"
          value={q.question_text}
          onChange={(e) => set("question_text", e.target.value)}
          className="w-full resize-none rounded border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>

      {/* Row 1 */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Category</label>
          <select
            aria-label="Question category"
            value={q.category}
            onChange={(e) => set("category", e.target.value as Category)}
            className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Difficulty</label>
          <select
            aria-label="Question difficulty"
            value={q.difficulty}
            onChange={(e) => set("difficulty", e.target.value as Difficulty)}
            className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Time (sec)</label>
          <input
            type="number"
            aria-label="Time limit in seconds"
            min={30}
            max={600}
            value={q.time_limit_s}
            onChange={(e) => set("time_limit_s", parseInt(e.target.value) || 120)}
            className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Weight</label>
          <input
            type="number"
            aria-label="Score weight"
            min={0.1}
            max={10}
            step={0.1}
            value={q.score_weight}
            onChange={(e) => set("score_weight", parseFloat(e.target.value) || 1)}
            className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Expected answer */}
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-600">
          Ideal Answer <span className="text-gray-400">(used by AI for scoring calibration)</span>
        </label>
        <textarea
          rows={2}
          aria-label="Expected answer"
          placeholder="What does a strong answer look like?"
          value={q.expected_answer}
          onChange={(e) => set("expected_answer", e.target.value)}
          className="w-full resize-none rounded border border-gray-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>

      {/* Follow-up */}
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-600">
          Follow-up Probe <span className="text-gray-400">(optional)</span>
        </label>
        <input
          type="text"
          aria-label="Follow-up probe"
          placeholder="Can you give me an example of…?"
          value={q.follow_up}
          onChange={(e) => set("follow_up", e.target.value)}
          className="w-full rounded border border-gray-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>

      {/* Tags */}
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-600">
          Tags <span className="text-gray-400">(comma-separated)</span>
        </label>
        <input
          type="text"
          aria-label="Tags"
          placeholder="react, hooks, performance"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          className="w-full rounded border border-gray-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>

      <div className="flex justify-end gap-3 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={saving || !q.question_text.trim()}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save Question"}
        </button>
      </div>
    </div>
  );
}

// ─── CSV/Excel Template ───────────────────────────────────────────────────────

const TEMPLATE_HEADERS = [
  "question_text", "category", "difficulty", "expected_answer",
  "follow_up", "time_limit_s", "score_weight", "tags",
];
const TEMPLATE_SAMPLE = [
  "Tell me about a time you led a project under tight deadlines",
  "behavioral", "medium",
  "Candidate should mention planning, delegation and outcome",
  "What would you do differently?", "120", "1", "leadership,communication",
];

function downloadTemplate() {
  const rows = [TEMPLATE_HEADERS, TEMPLATE_SAMPLE];
  const csv  = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = "question_bank_template.csv";
  a.click();
  URL.revokeObjectURL(url);
}

interface ImportResult {
  inserted: number;
  skipped: number;
  skipped_details: { row: number; reason: string }[];
}

// ─── Import Panel ─────────────────────────────────────────────────────────────

function ImportPanel({
  bankId,
  onDone,
  onClose,
}: {
  bankId: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const fileRef  = useRef<HTMLInputElement>(null);
  const [file, setFile]     = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [uploading, setUploading] = useState(false);
  const [err, setErr]       = useState("");

  function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setFile(f);
    setResult(null);
    setErr("");
  }

  async function runImport() {
    if (!file) return;
    setUploading(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.upload<ImportResult>(
        `/question-banks/${bankId}/questions/import`, fd
      );
      setResult(res);
      if (res.inserted > 0) onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Import failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-emerald-800">Import from CSV / Excel</p>
        <button type="button" aria-label="Close import panel" onClick={onClose}
          className="rounded p-1 text-emerald-600 hover:bg-emerald-100">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Column guide */}
      <div className="rounded-lg bg-white border border-emerald-100 p-3">
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
          Required & optional columns
        </p>
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATE_HEADERS.map((h) => (
            <span key={h}
              className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                h === "question_text" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-600"
              }`}>
              {h}{h === "question_text" ? " *" : ""}
            </span>
          ))}
        </div>
        <p className="mt-2 text-[10px] text-gray-400">
          category: technical | behavioral | situational | domain | culture_fit | other<br />
          difficulty: easy | medium | hard · tags: comma-separated
        </p>
      </div>

      {/* Download template */}
      <button type="button" onClick={downloadTemplate}
        className="flex items-center gap-2 text-xs text-emerald-700 hover:underline">
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
        </svg>
        Download CSV template
      </button>

      {/* File picker */}
      <label
        htmlFor="qb-file-upload"
        className={`block cursor-pointer rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors ${
          file ? "border-emerald-400 bg-white" : "border-emerald-300 hover:border-emerald-500"
        }`}
      >
        <input
          id="qb-file-upload"
          ref={fileRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          className="sr-only"
          onChange={pickFile}
        />
        {file ? (
          <>
            <p className="text-sm font-semibold text-gray-800">{file.name}</p>
            <p className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB · click to change</p>
          </>
        ) : (
          <>
            <svg className="mx-auto mb-2 h-8 w-8 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <p className="text-sm text-gray-600">Click to select CSV or Excel file</p>
            <p className="text-xs text-gray-400">Max 5 MB · .csv, .xlsx, .xls</p>
          </>
        )}
      </label>

      {/* Error */}
      {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{err}</p>}

      {/* Result */}
      {result && (
        <div className={`rounded-lg px-4 py-3 text-sm ${result.inserted > 0 ? "bg-green-50 border border-green-200" : "bg-amber-50 border border-amber-200"}`}>
          <p className="font-semibold text-gray-800">
            {result.inserted} question{result.inserted !== 1 ? "s" : ""} imported
            {result.skipped > 0 && `, ${result.skipped} skipped`}
          </p>
          {result.skipped_details.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-gray-500">
              {result.skipped_details.map((d, i) => (
                <li key={i}>Row {d.row}: {d.reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Import button */}
      {!result && (
        <button
          type="button"
          onClick={runImport}
          disabled={!file || uploading}
          className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
        >
          {uploading ? "Importing…" : "Import Questions"}
        </button>
      )}

      {result && result.inserted > 0 && (
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-lg border border-emerald-300 py-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-100"
        >
          Done
        </button>
      )}
    </div>
  );
}

// ─── Question Card ─────────────────────────────────────────────────────────────

function QuestionCard({
  q,
  onEdit,
  onDelete,
}: {
  q: Question;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-800 leading-snug">{q.question_text}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${DIFFICULTY_COLORS[q.difficulty]}`}>
              {q.difficulty}
            </span>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">
              {CATEGORY_LABELS[q.category]}
            </span>
            <span className="text-[10px] text-gray-400">{q.time_limit_s}s · ×{q.score_weight}</span>
            {q.tags.map((tag) => (
              <span key={tag} className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-600">
                {tag}
              </span>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Toggle details"
            onClick={() => setExpanded((v) => !v)}
            className="rounded p-1 text-gray-400 hover:bg-gray-100"
          >
            <svg className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Edit question"
            onClick={onEdit}
            className="rounded p-1 text-gray-400 hover:bg-blue-50 hover:text-blue-600"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Delete question"
            onClick={onDelete}
            className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-500"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
          {q.expected_answer && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Ideal Answer</p>
              <p className="mt-0.5 text-xs text-gray-600 whitespace-pre-wrap">{q.expected_answer}</p>
            </div>
          )}
          {q.follow_up && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Follow-up</p>
              <p className="mt-0.5 text-xs text-gray-600 italic">{q.follow_up}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function QuestionBankPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const jobId = params.id;

  const [job, setJob] = useState<Job | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [activeBank, setActiveBank] = useState<Bank | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingQ, setLoadingQ] = useState(false);
  const [error, setError] = useState("");

  // Bank creation
  const [showNewBank, setShowNewBank] = useState(false);
  const [newBankName, setNewBankName] = useState("");
  const [newBankDesc, setNewBankDesc] = useState("");
  const [savingBank, setSavingBank] = useState(false);

  // Question form
  const [showAddQ, setShowAddQ] = useState(false);
  const [editingQ, setEditingQ] = useState<Question | null>(null);
  const [savingQ, setSavingQ] = useState(false);

  // Filters
  const [filterCategory, setFilterCategory] = useState<string>("");
  const [filterDifficulty, setFilterDifficulty] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [jobData, banksData] = await Promise.all([
        api.get<Job>(`/jobs/${jobId}`),
        api.get<Bank[]>(`/question-banks?jobId=${jobId}`),
      ]);
      setJob(jobData);
      setBanks(banksData);
      if (banksData.length > 0 && !activeBank) {
        loadBank(banksData[0]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  useEffect(() => { load(); }, [load]);

  async function loadBank(bank: Bank) {
    setActiveBank(bank);
    setLoadingQ(true);
    setShowAddQ(false);
    setEditingQ(null);
    try {
      const data = await api.get<Bank>(`/question-banks/${bank.id}`);
      setQuestions((data.questions ?? []).filter((q) => q.is_active));
    } catch { /* ignore */ }
    finally { setLoadingQ(false); }
  }

  async function createBank() {
    if (!newBankName.trim()) return;
    setSavingBank(true);
    setError("");
    try {
      const created = await api.post<Bank>("/question-banks", {
        name: newBankName,
        description: newBankDesc,
        jobId,
      });
      setNewBankName("");
      setNewBankDesc("");
      setShowNewBank(false);
      await load();
      loadBank(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create bank");
    } finally { setSavingBank(false); }
  }

  async function saveQuestion(q: typeof BLANK_QUESTION) {
    if (!activeBank) return;
    setSavingQ(true);
    setError("");
    try {
      if (editingQ) {
        await api.put(`/question-banks/${activeBank.id}/questions/${editingQ.id}`, q);
      } else {
        await api.post(`/question-banks/${activeBank.id}/questions`, q);
      }
      setShowAddQ(false);
      setEditingQ(null);
      await loadBank(activeBank);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save question");
    } finally { setSavingQ(false); }
  }

  async function deleteQuestion(q: Question) {
    if (!activeBank) return;
    if (!confirm("Delete this question?")) return;
    try {
      await api.delete(`/question-banks/${activeBank.id}/questions/${q.id}`);
      setQuestions((prev) => prev.filter((x) => x.id !== q.id));
    } catch { /* ignore */ }
  }

  const filtered = questions.filter((q) => {
    if (filterCategory && q.category !== filterCategory) return false;
    if (filterDifficulty && q.difficulty !== filterDifficulty) return false;
    return true;
  });

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      {/* Header */}
      <div className="mb-5 flex items-center gap-4">
        <button
          type="button"
          aria-label="Go back"
          onClick={() => router.back()}
          className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Question Bank</h1>
          {job && <p className="text-sm text-gray-500">{job.title}</p>}
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
        </div>
      ) : (
        <div className="flex gap-6">
          {/* Left: Bank list */}
          <div className="w-56 shrink-0">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Banks</p>
              <button
                type="button"
                aria-label="New bank"
                onClick={() => setShowNewBank((v) => !v)}
                className="rounded p-0.5 text-blue-600 hover:bg-blue-50"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
              </button>
            </div>

            {/* New bank form */}
            {showNewBank && (
              <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
                <input
                  type="text"
                  aria-label="Bank name"
                  placeholder="Bank name"
                  value={newBankName}
                  onChange={(e) => setNewBankName(e.target.value)}
                  className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <input
                  type="text"
                  aria-label="Bank description"
                  placeholder="Description (optional)"
                  value={newBankDesc}
                  onChange={(e) => setNewBankDesc(e.target.value)}
                  className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewBank(false)}
                    className="flex-1 rounded border border-gray-200 py-1 text-xs text-gray-500 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={createBank}
                    disabled={savingBank || !newBankName.trim()}
                    className="flex-1 rounded bg-blue-600 py-1 text-xs text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    {savingBank ? "…" : "Create"}
                  </button>
                </div>
              </div>
            )}

            {/* Bank list */}
            <div className="space-y-1">
              {banks.length === 0 ? (
                <p className="text-xs text-gray-400 py-4 text-center">No banks yet</p>
              ) : (
                banks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => loadBank(b)}
                    className={`w-full rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                      activeBank?.id === b.id
                        ? "bg-blue-600 text-white"
                        : "text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    <p className="truncate font-medium">{b.name}</p>
                    <p className={`text-[10px] ${activeBank?.id === b.id ? "text-blue-200" : "text-gray-400"}`}>
                      {b.question_count} question{b.question_count !== 1 ? "s" : ""}
                      {b.job_id ? "" : " · company-wide"}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: Questions */}
          <div className="flex-1 min-w-0">
            {!activeBank ? (
              <div className="flex h-48 items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-sm text-gray-400">
                Select or create a question bank
              </div>
            ) : (
              <>
                {/* Bank header */}
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-gray-900">{activeBank.name}</h2>
                    {activeBank.description && (
                      <p className="text-xs text-gray-500">{activeBank.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => { setShowAddQ(true); setEditingQ(null); }}
                    className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Add Question
                  </button>
                </div>

                {/* Filters */}
                <div className="mb-4 flex items-center gap-3">
                  <select
                    aria-label="Filter by category"
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value)}
                    className="rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="">All Categories</option>
                    {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by difficulty"
                    value={filterDifficulty}
                    onChange={(e) => setFilterDifficulty(e.target.value)}
                    className="rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="">All Difficulties</option>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                  <span className="ml-auto text-xs text-gray-400">
                    {filtered.length} of {questions.length} question{questions.length !== 1 ? "s" : ""}
                  </span>
                </div>

                {/* Add / Edit form */}
                {(showAddQ || editingQ) && (
                  <div className="mb-4">
                    <QuestionForm
                      initial={editingQ ? {
                        question_text: editingQ.question_text,
                        category: editingQ.category,
                        difficulty: editingQ.difficulty,
                        expected_answer: editingQ.expected_answer ?? "",
                        follow_up: editingQ.follow_up ?? "",
                        time_limit_s: editingQ.time_limit_s,
                        score_weight: editingQ.score_weight,
                        tags: editingQ.tags,
                      } : BLANK_QUESTION}
                      onSave={saveQuestion}
                      onCancel={() => { setShowAddQ(false); setEditingQ(null); }}
                      saving={savingQ}
                    />
                  </div>
                )}

                {/* Question list */}
                {loadingQ ? (
                  <div className="flex items-center justify-center py-12">
                    <div className="h-6 w-6 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 py-12 text-sm text-gray-400">
                    <svg className="mb-3 h-10 w-10 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                        d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    {questions.length === 0 ? "No questions yet — add one above" : "No questions match filters"}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filtered.map((q) => (
                      <QuestionCard
                        key={q.id}
                        q={q}
                        onEdit={() => { setEditingQ(q); setShowAddQ(false); }}
                        onDelete={() => deleteQuestion(q)}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </RoleGuard>
  );
}
