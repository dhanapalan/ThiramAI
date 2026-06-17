import { logger } from "./logger";

// Judge0 language IDs: https://judge0.com/#statuses-and-languages-language-id
const LANGUAGE_MAP: Record<string, number> = {
  python: 71,     // Python 3
  javascript: 63, // Node.js
  java: 62,       // Java (OpenJDK)
  cpp: 54,        // C++ (GCC)
  go: 60,         // Go
};

const JUDGE0_URL = process.env.JUDGE0_URL || "http://judge0:2358";

interface ExecutionResult {
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  status: { id: number; description: string };
  time: string | null;
  memory: number | null;
}

interface TestCaseResult {
  input: string;
  expected: string;
  actual: string;
  passed: boolean;
  time: string | null;
  memory: number | null;
  error: string | null;
}

export function getLanguageId(lang: string): number | undefined {
  return LANGUAGE_MAP[lang.toLowerCase()];
}

export function getSupportedLanguages(): string[] {
  return Object.keys(LANGUAGE_MAP);
}

// Execute code with custom input (single run)
export async function executeCode(
  code: string,
  language: string,
  stdin?: string,
  timeLimit = 5,
  memoryLimit = 256000
): Promise<ExecutionResult> {
  const languageId = getLanguageId(language);
  if (!languageId) throw new Error(`Unsupported language: ${language}`);

  // Encode in base64 for safe transport
  const payload = {
    source_code: Buffer.from(code).toString("base64"),
    language_id: languageId,
    stdin: stdin ? Buffer.from(stdin).toString("base64") : undefined,
    cpu_time_limit: timeLimit,
    memory_limit: memoryLimit,
    base64_encoded: true,
  };

  const createRes = await fetch(`${JUDGE0_URL}/submissions?base64_encoded=true&wait=true`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!createRes.ok) {
    const errBody = await createRes.text().catch(() => "Unknown error");
    logger.error("Judge0 submission failed", { status: createRes.status, body: errBody });
    throw new Error(`Judge0 error: ${createRes.status}`);
  }

  const result: any = await createRes.json();

  return {
    stdout: result.stdout ? Buffer.from(result.stdout, "base64").toString() : null,
    stderr: result.stderr ? Buffer.from(result.stderr, "base64").toString() : null,
    compile_output: result.compile_output ? Buffer.from(result.compile_output, "base64").toString() : null,
    status: result.status,
    time: result.time,
    memory: result.memory,
  };
}

// Run code against test cases and score
export async function runTestCases(
  code: string,
  language: string,
  testCases: { input: string; expected_output: string; is_hidden?: boolean }[],
  timeLimit = 5
): Promise<{ results: TestCaseResult[]; passed: number; total: number; score: number }> {
  const results: TestCaseResult[] = [];
  let passed = 0;

  for (const tc of testCases) {
    try {
      const exec = await executeCode(code, language, tc.input, timeLimit);

      const actual = (exec.stdout || "").trim();
      const expected = tc.expected_output.trim();
      const isOk = actual === expected;

      if (isOk) passed++;

      results.push({
        input: tc.input,
        expected,
        actual,
        passed: isOk,
        time: exec.time,
        memory: exec.memory,
        error: exec.stderr || exec.compile_output || null,
      });
    } catch (err: any) {
      results.push({
        input: tc.input,
        expected: tc.expected_output.trim(),
        actual: "",
        passed: false,
        time: null,
        memory: null,
        error: err.message || "Execution failed",
      });
    }
  }

  const total = testCases.length;
  const score = total > 0 ? Math.round((passed / total) * 100 * 100) / 100 : 0;

  return { results, passed, total, score };
}
