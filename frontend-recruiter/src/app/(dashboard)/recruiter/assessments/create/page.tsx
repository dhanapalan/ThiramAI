"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

interface Job {
  id: string;
  title: string;
}

const LANGUAGES = ["python", "javascript", "java", "cpp", "go"];

interface TestCase {
  input: string;
  expected_output: string;
  is_hidden: boolean;
}

interface QuestionDraft {
  problem_statement: string;
  difficulty: "easy" | "medium" | "hard";
  language_support: string[];
  starter_code: Record<string, string>;
  test_cases: TestCase[];
  max_score: number;
}

const emptyQuestion = (): QuestionDraft => ({
  problem_statement: "",
  difficulty: "medium",
  language_support: ["python", "javascript"],
  starter_code: {},
  test_cases: [{ input: "", expected_output: "", is_hidden: false }],
  max_score: 100,
});

export default function CreateAssessmentPage() {
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [timeLimit, setTimeLimit] = useState(60);
  const [jobId, setJobId] = useState("");
  const [questions, setQuestions] = useState<QuestionDraft[]>([emptyQuestion()]);

  useEffect(() => {
    api.get<Job[]>("/jobs").then(setJobs).catch(() => {});
  }, []);

  const updateQuestion = (idx: number, patch: Partial<QuestionDraft>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const addQuestion = () => setQuestions((p) => [...p, emptyQuestion()]);

  const removeQuestion = (idx: number) =>
    setQuestions((p) => p.filter((_, i) => i !== idx));

  const toggleLang = (qIdx: number, lang: string) => {
    const q = questions[qIdx];
    const support = q.language_support.includes(lang)
      ? q.language_support.filter((l) => l !== lang)
      : [...q.language_support, lang];
    updateQuestion(qIdx, { language_support: support });
  };

  const updateTestCase = (qIdx: number, tcIdx: number, patch: Partial<TestCase>) => {
    const q = questions[qIdx];
    const cases = q.test_cases.map((tc, i) => (i === tcIdx ? { ...tc, ...patch } : tc));
    updateQuestion(qIdx, { test_cases: cases });
  };

  const addTestCase = (qIdx: number) => {
    const q = questions[qIdx];
    updateQuestion(qIdx, {
      test_cases: [...q.test_cases, { input: "", expected_output: "", is_hidden: false }],
    });
  };

  const removeTestCase = (qIdx: number, tcIdx: number) => {
    const q = questions[qIdx];
    updateQuestion(qIdx, { test_cases: q.test_cases.filter((_, i) => i !== tcIdx) });
  };

  const handleSave = async () => {
    setError("");
    if (!title.trim()) return setError("Title is required");
    if (questions.some((q) => !q.problem_statement.trim()))
      return setError("All questions must have a problem statement");

    setSaving(true);
    try {
      const test = await api.post<{ id: string }>("/coding/tests", {
        title,
        description,
        time_limit: timeLimit,
        job_id: jobId || null,
      });

      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        await api.post("/coding/questions", {
          test_id: test.id,
          problem_statement: q.problem_statement,
          difficulty: q.difficulty,
          language_support: q.language_support,
          starter_code: q.starter_code,
          test_cases: q.test_cases,
          max_score: q.max_score,
        });
      }

      router.push(`/recruiter/assessments/${test.id}`);
    } catch {
      setError("Failed to create assessment");
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mx-auto max-w-4xl">
        <button
          onClick={() => router.push("/recruiter/assessments")}
          className="mb-4 text-sm text-gray-500 hover:text-gray-700"
        >
          ← Back to Assessments
        </button>

        <h1 className="mb-6 text-xl font-semibold">Create Coding Assessment</h1>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Test details */}
        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="mb-4 text-sm font-semibold uppercase text-gray-500">Test Details</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Title *</label>
              <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Time Limit (min)</label>
              <input
                type="number"
                className={inputCls}
                value={timeLimit}
                onChange={(e) => setTimeLimit(Number(e.target.value))}
                min={1}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-gray-700">Description</label>
              <textarea
                className={inputCls}
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Link to Job (optional)</label>
              <select className={inputCls} value={jobId} onChange={(e) => setJobId(e.target.value)}>
                <option value="">— None —</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Questions */}
        {questions.map((q, qi) => (
          <div key={qi} className="mb-6 rounded-xl border border-gray-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase text-gray-500">
                Question {qi + 1}
              </h2>
              {questions.length > 1 && (
                <button
                  onClick={() => removeQuestion(qi)}
                  className="text-xs text-red-500 hover:text-red-700"
                >
                  Remove
                </button>
              )}
            </div>

            <div className="mb-4">
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Problem Statement *
              </label>
              <textarea
                className={inputCls}
                rows={4}
                value={q.problem_statement}
                onChange={(e) => updateQuestion(qi, { problem_statement: e.target.value })}
              />
            </div>

            <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Difficulty</label>
                <select
                  className={inputCls}
                  value={q.difficulty}
                  onChange={(e) =>
                    updateQuestion(qi, { difficulty: e.target.value as QuestionDraft["difficulty"] })
                  }
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Max Score</label>
                <input
                  type="number"
                  className={inputCls}
                  value={q.max_score}
                  onChange={(e) => updateQuestion(qi, { max_score: Number(e.target.value) })}
                  min={1}
                />
              </div>
            </div>

            {/* Language support */}
            <div className="mb-4">
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Supported Languages
              </label>
              <div className="flex flex-wrap gap-2">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => toggleLang(qi, lang)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      q.language_support.includes(lang)
                        ? "bg-blue-100 text-blue-700"
                        : "bg-gray-100 text-gray-500"
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>

            {/* Starter code per language */}
            <div className="mb-4">
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Starter Code (per language)
              </label>
              {q.language_support.map((lang) => (
                <div key={lang} className="mb-2">
                  <p className="mb-1 text-xs font-medium text-gray-500">{lang}</p>
                  <textarea
                    className={`${inputCls} font-mono text-xs`}
                    rows={3}
                    value={q.starter_code[lang] ?? ""}
                    onChange={(e) =>
                      updateQuestion(qi, {
                        starter_code: { ...q.starter_code, [lang]: e.target.value },
                      })
                    }
                    placeholder={`// starter code for ${lang}`}
                  />
                </div>
              ))}
            </div>

            {/* Test cases */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="text-sm font-medium text-gray-700">Test Cases</label>
                <button
                  type="button"
                  onClick={() => addTestCase(qi)}
                  className="text-xs text-blue-600 hover:underline"
                >
                  + Add Test Case
                </button>
              </div>
              {q.test_cases.map((tc, ti) => (
                <div
                  key={ti}
                  className="mb-2 grid grid-cols-[1fr_1fr_auto_auto] gap-2 items-start"
                >
                  <div>
                    <textarea
                      className={`${inputCls} font-mono text-xs`}
                      rows={2}
                      value={tc.input}
                      onChange={(e) => updateTestCase(qi, ti, { input: e.target.value })}
                      placeholder="Input"
                    />
                  </div>
                  <div>
                    <textarea
                      className={`${inputCls} font-mono text-xs`}
                      rows={2}
                      value={tc.expected_output}
                      onChange={(e) =>
                        updateTestCase(qi, ti, { expected_output: e.target.value })
                      }
                      placeholder="Expected Output"
                    />
                  </div>
                  <label className="flex items-center gap-1 pt-2 text-xs text-gray-500">
                    <input
                      type="checkbox"
                      checked={tc.is_hidden}
                      onChange={(e) =>
                        updateTestCase(qi, ti, { is_hidden: e.target.checked })
                      }
                    />
                    Hidden
                  </label>
                  {q.test_cases.length > 1 && (
                    <button
                      onClick={() => removeTestCase(qi, ti)}
                      className="pt-2 text-xs text-red-400 hover:text-red-600"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        <button
          type="button"
          onClick={addQuestion}
          className="mb-6 w-full rounded-lg border-2 border-dashed border-gray-300 py-3 text-sm text-gray-500 hover:border-blue-400 hover:text-blue-600"
        >
          + Add Question
        </button>

        <div className="flex gap-3">
          <button
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Creating…" : "Create Assessment"}
          </button>
          <button
            onClick={() => router.push("/recruiter/assessments")}
            className="rounded-lg border border-gray-300 px-6 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </RoleGuard>
  );
}
