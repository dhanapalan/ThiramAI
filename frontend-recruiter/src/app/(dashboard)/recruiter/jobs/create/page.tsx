"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

interface SalaryBand { min: number; max: number; currency: string; }

interface GeneratedJD {
  title: string;
  summary: string;
  responsibilities: string[];
  requiredSkills: string[];
  niceToHaveSkills: string[];
  salaryBand: SalaryBand;
  kpis: string[];
  qualifications: string[];
  employmentType: string;
  location: string;
  department: string;
}

interface JobCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
  prompts: string[];
  sort_order: number;
}

type Step = "prompt" | "review";

export default function CreateJobPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("prompt");
  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [jd, setJd] = useState<GeneratedJD | null>(null);
  const [refineInput, setRefineInput] = useState("");
  const [refining, setRefining] = useState(false);

  // Categories from API
  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>("all");

  useEffect(() => {
    api.get<JobCategory[]>("/config/job-categories")
      .then((cats) => {
        setCategories(cats);
        if (cats.length > 0) setActiveCategory(cats[0].slug);
      })
      .catch(() => {
        // Fallback prompts if API fails
        setCategories([{
          id: "fallback",
          name: "Examples",
          slug: "all",
          icon: "✨",
          prompts: [
            "Senior Java Developer with microservices",
            "React Frontend Engineer",
            "DevOps Engineer with Kubernetes",
            "Data Scientist with ML experience",
          ],
          sort_order: 0,
        }]);
      });
  }, []);

  const currentCategory = categories.find((c) => c.slug === activeCategory);
  const visiblePrompts = currentCategory?.prompts ?? [];

  // ── Step 1: Generate ──────────────────────────────────────────────────────
  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setError("");
    setGenerating(true);
    try {
      const result = await api.post<GeneratedJD>("/jd/generate", { prompt });
      setJd(result);
      setStep("review");
    } catch (err: any) {
      setError(err.message || "Failed to generate job description. Try describing the role manually.");
    } finally {
      setGenerating(false);
    }
  };

  // ── Refine via AI ─────────────────────────────────────────────────────────
  const handleRefine = async () => {
    if (!refineInput.trim() || !jd) return;
    setRefining(true);
    try {
      const result = await api.post<GeneratedJD>("/jd/refine", {
        currentJd: jd,
        instructions: refineInput,
      });
      setJd(result);
      setRefineInput("");
    } catch {
      // keep current JD on refine failure
    } finally {
      setRefining(false);
    }
  };

  // ── Step 2: Save ──────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!jd) return;
    setSaving(true);
    setError("");
    try {
      await api.post("/jobs/from-jd", jd);
      router.push("/recruiter/jobs");
    } catch (err: any) {
      setError(err.message || "Failed to save job");
      setSaving(false);
    }
  };

  // ── Inline edit helpers ───────────────────────────────────────────────────
  const updateField = (field: keyof GeneratedJD, value: any) => {
    if (!jd) return;
    setJd({ ...jd, [field]: value });
  };

  type ListField = "responsibilities" | "requiredSkills" | "niceToHaveSkills" | "kpis" | "qualifications";

  const updateListItem = (field: ListField, index: number, value: string) => {
    if (!jd) return;
    const list = [...jd[field]];
    list[index] = value;
    setJd({ ...jd, [field]: list });
  };

  const removeListItem = (field: ListField, index: number) => {
    if (!jd) return;
    setJd({ ...jd, [field]: jd[field].filter((_: string, i: number) => i !== index) });
  };

  const addListItem = (field: ListField) => {
    if (!jd) return;
    setJd({ ...jd, [field]: [...jd[field], ""] });
  };

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mx-auto max-w-4xl">

        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              {step === "prompt" ? "AI Job Description Generator" : "Review & Edit JD"}
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              {step === "prompt"
                ? "Select a category and pick a role, or describe your own"
                : "Edit any section below, then save as a new job"}
            </p>
          </div>
          {step === "review" && (
            <button
              type="button"
              onClick={() => { setStep("prompt"); setJd(null); }}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              ← Start Over
            </button>
          )}
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* ───── STEP 1: Prompt ───── */}
        {step === "prompt" && (
          <div className="space-y-4">

            {/* Category Tab Bar */}
            {categories.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-white">
                {/* Tabs */}
                <div className="flex overflow-x-auto border-b border-gray-200 px-2 pt-2 scrollbar-hide">
                  {categories.map((cat) => (
                    <button
                      key={cat.slug}
                      type="button"
                      onClick={() => setActiveCategory(cat.slug)}
                      className={`flex shrink-0 items-center gap-1.5 rounded-t-lg px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                        activeCategory === cat.slug
                          ? "border-b-2 border-blue-600 text-blue-600 bg-blue-50"
                          : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      <span>{cat.icon}</span>
                      <span>{cat.name}</span>
                    </button>
                  ))}
                </div>

                {/* Prompt chips for selected category */}
                <div className="p-4">
                  {visiblePrompts.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {visiblePrompts.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPrompt(p)}
                          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                            prompt === p
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-gray-200 bg-gray-50 text-gray-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400">No example prompts for this category.</p>
                  )}
                </div>
              </div>
            )}

            {/* Prompt Input */}
            <div className="rounded-xl border border-gray-200 bg-white p-6">
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Describe the role (or pick one above)
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={`e.g. "${visiblePrompts[0] ?? "Senior Software Engineer with 5 years of experience"}"`}
                rows={4}
                maxLength={1000}
                className="w-full rounded-lg border border-gray-300 px-4 py-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <div className="mt-1 flex items-center justify-between">
                <p className="text-xs text-gray-400">
                  Add seniority, skills, industry, or company type for better results.
                </p>
                <span className="text-xs text-gray-400">{prompt.length}/1000</span>
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={generating || prompt.trim().length < 5}
                  className="rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {generating ? (
                    <span className="flex items-center gap-2">
                      <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      Generating JD…
                    </span>
                  ) : (
                    "✨ Generate JD"
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ───── STEP 2: Review & Edit ───── */}
        {step === "review" && jd && (
          <div className="space-y-5">
            {/* AI Refine bar */}
            <div className="flex gap-2 rounded-xl border border-blue-100 bg-blue-50 p-4">
              <input
                value={refineInput}
                onChange={(e) => setRefineInput(e.target.value)}
                placeholder="Ask AI to refine, e.g. 'make it more senior' or 'add Python skills'"
                className="flex-1 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
                onKeyDown={(e) => e.key === "Enter" && handleRefine()}
              />
              <button
                type="button"
                onClick={handleRefine}
                disabled={refining || !refineInput.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {refining ? "Refining…" : "Refine"}
              </button>
            </div>

            {/* Title & meta */}
            <Section title="Job Title">
              <input
                aria-label="Job title"
                value={jd.title}
                onChange={(e) => updateField("title", e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
              <div className="mt-3 grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="jd-department" className="mb-1 block text-xs text-gray-500">Department</label>
                  <input id="jd-department" value={jd.department} onChange={(e) => updateField("department", e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
                </div>
                <div>
                  <label htmlFor="jd-location" className="mb-1 block text-xs text-gray-500">Location</label>
                  <input id="jd-location" value={jd.location} onChange={(e) => updateField("location", e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
                </div>
                <div>
                  <label htmlFor="jd-employment-type" className="mb-1 block text-xs text-gray-500">Employment Type</label>
                  <select id="jd-employment-type" value={jd.employmentType} onChange={(e) => updateField("employmentType", e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none">
                    <option value="full-time">Full-Time</option>
                    <option value="part-time">Part-Time</option>
                    <option value="contract">Contract</option>
                    <option value="internship">Internship</option>
                  </select>
                </div>
              </div>
            </Section>

            <Section title="Summary">
              <textarea aria-label="Job summary" value={jd.summary} onChange={(e) => updateField("summary", e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
            </Section>

            <Section title="Responsibilities">
              <EditableList items={jd.responsibilities} onChange={(i, v) => updateListItem("responsibilities", i, v)} onRemove={(i) => removeListItem("responsibilities", i)} onAdd={() => addListItem("responsibilities")} />
            </Section>

            <Section title="Required Skills">
              <TagEditor items={jd.requiredSkills} onChange={(i, v) => updateListItem("requiredSkills", i, v)} onRemove={(i) => removeListItem("requiredSkills", i)} onAdd={() => addListItem("requiredSkills")} />
            </Section>

            <Section title="Nice to Have">
              <TagEditor items={jd.niceToHaveSkills} onChange={(i, v) => updateListItem("niceToHaveSkills", i, v)} onRemove={(i) => removeListItem("niceToHaveSkills", i)} onAdd={() => addListItem("niceToHaveSkills")} />
            </Section>

            <Section title="Salary Band">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="salary-min" className="mb-1 block text-xs text-gray-500">Min</label>
                  <input id="salary-min" type="number" value={jd.salaryBand.min || ""} onChange={(e) => updateField("salaryBand", { ...jd.salaryBand, min: Number(e.target.value) })} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
                </div>
                <div>
                  <label htmlFor="salary-max" className="mb-1 block text-xs text-gray-500">Max</label>
                  <input id="salary-max" type="number" value={jd.salaryBand.max || ""} onChange={(e) => updateField("salaryBand", { ...jd.salaryBand, max: Number(e.target.value) })} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
                </div>
                <div>
                  <label htmlFor="salary-currency" className="mb-1 block text-xs text-gray-500">Currency</label>
                  <input id="salary-currency" value={jd.salaryBand.currency || "USD"} onChange={(e) => updateField("salaryBand", { ...jd.salaryBand, currency: e.target.value })} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
                </div>
              </div>
            </Section>

            <Section title="Key Performance Indicators">
              <EditableList items={jd.kpis} onChange={(i, v) => updateListItem("kpis", i, v)} onRemove={(i) => removeListItem("kpis", i)} onAdd={() => addListItem("kpis")} />
            </Section>

            <Section title="Qualifications">
              <EditableList items={jd.qualifications} onChange={(i, v) => updateListItem("qualifications", i, v)} onRemove={(i) => removeListItem("qualifications", i)} onAdd={() => addListItem("qualifications")} />
            </Section>

            {/* Actions */}
            <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-4">
              <button type="button" onClick={handleSave} disabled={saving || !jd.title.trim()} className="rounded-lg bg-green-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50">
                {saving ? "Saving…" : "Save as Job (Draft)"}
              </button>
              <button type="button" onClick={() => { setStep("prompt"); setJd(null); }} className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                Discard
              </button>
            </div>
          </div>
        )}
      </div>
    </RoleGuard>
  );
}

// ── Reusable components ───────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <h3 className="mb-3 text-sm font-semibold text-gray-800">{title}</h3>
      {children}
    </div>
  );
}

function EditableList({ items, onChange, onRemove, onAdd }: {
  items: string[];
  onChange: (index: number, value: string) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
}) {
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs text-gray-500">{i + 1}</span>
          <input aria-label={`Item ${i + 1}`} value={item} onChange={(e) => onChange(i, e.target.value)} className="flex-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none" />
          <button type="button" onClick={() => onRemove(i)} className="shrink-0 text-gray-400 hover:text-red-500" title="Remove">×</button>
        </div>
      ))}
      <button type="button" onClick={onAdd} className="mt-1 text-xs font-medium text-blue-600 hover:text-blue-700">+ Add item</button>
    </div>
  );
}

function TagEditor({ items, onChange, onRemove, onAdd }: {
  items: string[];
  onChange: (index: number, value: string) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
}) {
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {items.map((item, i) => (
          <span key={i} className="group flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-sm">
            <input
              aria-label={`Skill ${i + 1}`}
              value={item}
              onChange={(e) => onChange(i, e.target.value)}
              className="border-none bg-transparent p-0 text-sm focus:outline-none"
              style={{ width: `${Math.max(item.length, 4)}ch` }}
            />
            <button type="button" onClick={() => onRemove(i)} className="hidden text-gray-400 hover:text-red-500 group-hover:inline" aria-label={`Remove skill ${i + 1}`}>×</button>
          </span>
        ))}
      </div>
      <button type="button" onClick={onAdd} className="mt-2 text-xs font-medium text-blue-600 hover:text-blue-700">+ Add skill</button>
    </div>
  );
}
