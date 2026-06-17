"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ────────────────────────────────────────────────────────────────────

type StageType = "ai_interview" | "coding_assessment" | "manual_interview" | "hr_round" | "document_check";

interface StageConfig {
  id?: string;
  stage_order: number;
  stage_name: string;
  stage_type: StageType;
  weightage: number;
  pass_threshold: number;
  max_attempts: number;
  duration_mins: number;
  auto_advance: boolean;
  requires_approval: boolean;
  instructions: string;
  question_bank_id?: string | null;
}

interface Job {
  id: string;
  title: string;
}

interface QuestionBank {
  id: string;
  name: string;
  question_count: number;
}

const STAGE_TYPE_OPTIONS: { value: StageType; label: string }[] = [
  { value: "ai_interview",       label: "AI Interview" },
  { value: "coding_assessment",  label: "Coding Assessment" },
  { value: "manual_interview",   label: "Manual Interview" },
  { value: "hr_round",           label: "HR Round" },
  { value: "document_check",     label: "Document Check" },
];

const DEFAULT_STAGE: Omit<StageConfig, "stage_order"> = {
  stage_name: "",
  stage_type: "ai_interview",
  weightage: 100,
  pass_threshold: 60,
  max_attempts: 2,
  duration_mins: 30,
  auto_advance: false,
  requires_approval: true,
  instructions: "",
};

function totalWeightage(stages: StageConfig[]) {
  return stages.reduce((s, c) => s + (Number(c.weightage) || 0), 0);
}

// ─── Stage Row ────────────────────────────────────────────────────────────────

const QUESTION_BANK_TYPES: StageType[] = ["ai_interview", "manual_interview"];

function StageRow({
  stage,
  index,
  total,
  banks,
  onChange,
  onMove,
  onRemove,
}: {
  stage: StageConfig;
  index: number;
  total: number;
  banks: QuestionBank[];
  onChange: (updated: StageConfig) => void;
  onMove: (dir: "up" | "down") => void;
  onRemove: () => void;
}) {
  const set = (field: keyof StageConfig, value: unknown) =>
    onChange({ ...stage, [field]: value });

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      {/* Row header */}
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
          {stage.stage_order}
        </span>
        <div className="flex-1 min-w-0">
          <input
            type="text"
            aria-label={`Stage ${stage.stage_order} name`}
            placeholder="Stage name (e.g. Technical Round)"
            value={stage.stage_name}
            onChange={(e) => set("stage_name", e.target.value)}
            className="w-full rounded border border-gray-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
        {/* Reorder */}
        <div className="flex gap-1">
          <button
            type="button"
            aria-label="Move stage up"
            onClick={() => onMove("up")}
            disabled={index === 0}
            className="rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-30"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Move stage down"
            onClick={() => onMove("down")}
            disabled={index === total - 1}
            className="rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-30"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </div>
        <button
          type="button"
          aria-label="Remove stage"
          onClick={onRemove}
          className="rounded p-1 text-red-400 hover:bg-red-50"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Grid of fields */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {/* Stage type */}
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Type</label>
          <select
            aria-label={`Stage ${stage.stage_order} type`}
            value={stage.stage_type}
            onChange={(e) => set("stage_type", e.target.value as StageType)}
            className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {STAGE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        {/* Weightage */}
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">
            Weightage <span className="text-gray-400">(%)</span>
          </label>
          <input
            type="number"
            aria-label={`Stage ${stage.stage_order} weightage`}
            min={0}
            max={100}
            value={stage.weightage}
            onChange={(e) => set("weightage", parseFloat(e.target.value) || 0)}
            className="w-full rounded border border-gray-200 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Pass threshold */}
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">
            Pass Threshold <span className="text-gray-400">(%)</span>
          </label>
          <input
            type="number"
            aria-label={`Stage ${stage.stage_order} pass threshold`}
            min={0}
            max={100}
            value={stage.pass_threshold}
            onChange={(e) => set("pass_threshold", parseFloat(e.target.value) || 0)}
            className="w-full rounded border border-gray-200 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Duration */}
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">
            Duration <span className="text-gray-400">(mins)</span>
          </label>
          <input
            type="number"
            aria-label={`Stage ${stage.stage_order} duration`}
            min={5}
            max={480}
            value={stage.duration_mins}
            onChange={(e) => set("duration_mins", parseInt(e.target.value) || 30)}
            className="w-full rounded border border-gray-200 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Max attempts */}
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Max Attempts</label>
          <input
            type="number"
            aria-label={`Stage ${stage.stage_order} max attempts`}
            min={1}
            max={5}
            value={stage.max_attempts}
            onChange={(e) => set("max_attempts", parseInt(e.target.value) || 1)}
            className="w-full rounded border border-gray-200 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Toggles */}
        <div className="flex flex-col justify-end gap-2">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={stage.auto_advance}
              onChange={(e) => set("auto_advance", e.target.checked)}
              className="rounded"
            />
            <span className="text-xs text-gray-600">Auto-advance on pass</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={stage.requires_approval}
              onChange={(e) => set("requires_approval", e.target.checked)}
              className="rounded"
            />
            <span className="text-xs text-gray-600">Requires recruiter approval</span>
          </label>
        </div>
      </div>

      {/* Question bank picker (ai_interview / manual_interview only) */}
      {QUESTION_BANK_TYPES.includes(stage.stage_type) && (
        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-gray-600">
            Question Bank <span className="text-gray-400">(optional)</span>
          </label>
          <select
            aria-label={`Stage ${stage.stage_order} question bank`}
            value={stage.question_bank_id ?? ""}
            onChange={(e) => set("question_bank_id", e.target.value || null)}
            className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="">— None —</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.question_count} Qs)
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Instructions */}
      <div className="mt-4">
        <label className="mb-1 block text-xs font-medium text-gray-600">
          Candidate Instructions <span className="text-gray-400">(optional)</span>
        </label>
        <textarea
          aria-label={`Stage ${stage.stage_order} instructions`}
          rows={2}
          placeholder="Shown to candidate before this stage starts…"
          value={stage.instructions}
          onChange={(e) => set("instructions", e.target.value)}
          className="w-full resize-none rounded border border-gray-200 px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function StageConfigPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const jobId = params.id;

  const [job, setJob] = useState<Job | null>(null);
  const [stages, setStages] = useState<StageConfig[]>([]);
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [jobData, stageData, bankData] = await Promise.all([
        api.get<Job>(`/jobs/${jobId}`),
        api.get<StageConfig[]>(`/jobs/${jobId}/stage-config`),
        api.get<QuestionBank[]>(`/question-banks?jobId=${jobId}`).catch(() => [] as QuestionBank[]),
      ]);
      setJob(jobData);
      setBanks(bankData);
      setStages(
        stageData.length > 0
          ? stageData
          : [{ ...DEFAULT_STAGE, stage_order: 1, stage_name: "Screening" }]
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load stage config");
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => { load(); }, [load]);

  function addStage() {
    const nextOrder = stages.length + 1;
    setStages((prev) => [...prev, { ...DEFAULT_STAGE, stage_order: nextOrder, stage_name: "" }]);
  }

  function updateStage(index: number, updated: StageConfig) {
    setStages((prev) => prev.map((s, i) => (i === index ? updated : s)));
  }

  function moveStage(index: number, dir: "up" | "down") {
    setStages((prev) => {
      const next = [...prev];
      const swap = dir === "up" ? index - 1 : index + 1;
      [next[index], next[swap]] = [next[swap], next[index]];
      return next.map((s, i) => ({ ...s, stage_order: i + 1 }));
    });
  }

  function removeStage(index: number) {
    setStages((prev) =>
      prev
        .filter((_, i) => i !== index)
        .map((s, i) => ({ ...s, stage_order: i + 1 }))
    );
  }

  async function save() {
    setError("");
    setSuccess("");

    // Validate names
    if (stages.some((s) => !s.stage_name.trim())) {
      setError("All stages must have a name.");
      return;
    }

    // Validate weightages sum to 100
    const total = totalWeightage(stages);
    if (Math.abs(total - 100) > 0.5) {
      setError(`Weightages must sum to 100 (currently ${total.toFixed(1)}).`);
      return;
    }

    setSaving(true);
    try {
      await api.put(`/jobs/${jobId}/stage-config`, { stages });
      setSuccess("Stage configuration saved.");
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  const weight = totalWeightage(stages);
  const weightOk = Math.abs(weight - 100) <= 0.5;

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      {/* Header */}
      <div className="mb-6 flex items-center gap-4">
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
          <h1 className="text-xl font-semibold text-gray-900">Interview Stage Config</h1>
          {job && <p className="text-sm text-gray-500">{job.title}</p>}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
        </div>
      ) : (
        <>
          {/* Weightage summary bar */}
          <div className={`mb-5 flex items-center justify-between rounded-lg px-4 py-3 text-sm font-medium ${
            weightOk ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"
          }`}>
            <span>
              Total weightage: <strong>{weight.toFixed(1)}%</strong>
              {!weightOk && " — must equal 100%"}
            </span>
            <span className="text-xs font-normal">
              {stages.length} stage{stages.length !== 1 ? "s" : ""}
            </span>
          </div>

          {/* Error / success */}
          {error && (
            <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>
          )}
          {success && (
            <div className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">{success}</div>
          )}

          {/* Stage list */}
          <div className="space-y-4">
            {stages.map((stage, i) => (
              <StageRow
                key={i}
                stage={stage}
                index={i}
                total={stages.length}
                banks={banks}
                onChange={(u) => updateStage(i, u)}
                onMove={(dir) => moveStage(i, dir)}
                onRemove={() => removeStage(i)}
              />
            ))}
          </div>

          {/* Add stage */}
          <button
            type="button"
            onClick={addStage}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 py-4 text-sm text-gray-400 transition-colors hover:border-blue-400 hover:text-blue-500"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add Stage
          </button>

          {/* Save */}
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="rounded-lg border border-gray-200 px-5 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving || !weightOk || stages.length === 0}
              className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save Configuration"}
            </button>
          </div>
        </>
      )}
    </RoleGuard>
  );
}
