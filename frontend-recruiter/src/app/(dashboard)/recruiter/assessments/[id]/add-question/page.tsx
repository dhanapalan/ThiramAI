"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

const LANGUAGES = ["python", "javascript", "java", "cpp", "go"];

interface TestCase {
  input: string;
  expected_output: string;
  is_hidden: boolean;
}

export default function AddQuestionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [problemStatement, setProblemStatement] = useState("");
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [maxScore, setMaxScore] = useState(100);
  const [languageSupport, setLanguageSupport] = useState<string[]>(["python", "javascript"]);
  const [starterCode, setStarterCode] = useState<Record<string, string>>({});
  const [testCases, setTestCases] = useState<TestCase[]>([
    { input: "", expected_output: "", is_hidden: false },
  ]);

  const toggleLang = (lang: string) => {
    setLanguageSupport((prev) =>
      prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]
    );
  };

  const updateTestCase = (idx: number, patch: Partial<TestCase>) => {
    setTestCases((prev) => prev.map((tc, i) => (i === idx ? { ...tc, ...patch } : tc)));
  };

  const handleSave = async () => {
    setError("");
    if (!problemStatement.trim()) return setError("Problem statement is required");
    setSaving(true);
    try {
      await api.post("/coding/questions", {
        test_id: id,
        problem_statement: problemStatement,
        difficulty,
        language_support: languageSupport,
        starter_code: starterCode,
        test_cases: testCases,
        max_score: maxScore,
      });
      router.push(`/recruiter/assessments/${id}`);
    } catch {
      setError("Failed to add question");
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
          onClick={() => router.push(`/recruiter/assessments/${id}`)}
          className="mb-4 text-sm text-gray-500 hover:text-gray-700"
        >
          ← Back to Assessment
        </button>

        <h1 className="mb-6 text-xl font-semibold">Add Question</h1>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-5">
          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium text-gray-700">Problem Statement *</label>
            <textarea
              className={inputCls}
              rows={6}
              value={problemStatement}
              onChange={(e) => setProblemStatement(e.target.value)}
            />
          </div>

          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Difficulty</label>
              <select
                className={inputCls}
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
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
                value={maxScore}
                onChange={(e) => setMaxScore(Number(e.target.value))}
                min={1}
              />
            </div>
          </div>

          {/* Language support */}
          <div className="mb-4">
            <label className="mb-2 block text-sm font-medium text-gray-700">Supported Languages</label>
            <div className="flex flex-wrap gap-2">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => toggleLang(lang)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    languageSupport.includes(lang)
                      ? "bg-blue-100 text-blue-700"
                      : "bg-gray-100 text-gray-500"
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>

          {/* Starter code */}
          <div className="mb-4">
            <label className="mb-2 block text-sm font-medium text-gray-700">Starter Code</label>
            {languageSupport.map((lang) => (
              <div key={lang} className="mb-2">
                <p className="mb-1 text-xs font-medium text-gray-500">{lang}</p>
                <textarea
                  className={`${inputCls} font-mono text-xs`}
                  rows={3}
                  value={starterCode[lang] ?? ""}
                  onChange={(e) => setStarterCode((p) => ({ ...p, [lang]: e.target.value }))}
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
                onClick={() =>
                  setTestCases((p) => [...p, { input: "", expected_output: "", is_hidden: false }])
                }
                className="text-xs text-blue-600 hover:underline"
              >
                + Add Test Case
              </button>
            </div>
            {testCases.map((tc, ti) => (
              <div key={ti} className="mb-2 grid grid-cols-[1fr_1fr_auto_auto] gap-2 items-start">
                <textarea
                  className={`${inputCls} font-mono text-xs`}
                  rows={2}
                  value={tc.input}
                  onChange={(e) => updateTestCase(ti, { input: e.target.value })}
                  placeholder="Input"
                />
                <textarea
                  className={`${inputCls} font-mono text-xs`}
                  rows={2}
                  value={tc.expected_output}
                  onChange={(e) => updateTestCase(ti, { expected_output: e.target.value })}
                  placeholder="Expected Output"
                />
                <label className="flex items-center gap-1 pt-2 text-xs text-gray-500">
                  <input
                    type="checkbox"
                    checked={tc.is_hidden}
                    onChange={(e) => updateTestCase(ti, { is_hidden: e.target.checked })}
                  />
                  Hidden
                </label>
                {testCases.length > 1 && (
                  <button
                    onClick={() => setTestCases((p) => p.filter((_, i) => i !== ti))}
                    className="pt-2 text-xs text-red-400 hover:text-red-600"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-3">
          <button
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Add Question"}
          </button>
          <button
            onClick={() => router.push(`/recruiter/assessments/${id}`)}
            className="rounded-lg border border-gray-300 px-6 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </RoleGuard>
  );
}
