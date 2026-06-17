/**
 * Lightweight HTTP helper for API tests.
 * Tests run against the live Docker instance (localhost:4000).
 */

const BASE = process.env.API_URL ?? "http://localhost:4000/api";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface ReqOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface ApiResponse<T = unknown> {
  status: number;
  body: T;
  headers: Headers;
}

export async function request<T = unknown>(
  method: Method,
  path: string,
  options: ReqOptions = {}
): Promise<ApiResponse<T>> {
  const url = `${BASE}${path}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  if (options.token) headers["Authorization"] = `Bearer ${options.token}`;

  // Bypass rate limiting for automated test suites
  // Must match TEST_RATE_LIMIT_KEY env var on the server (default: api-test-bypass-key-dev)
  const testKey = process.env.TEST_RATE_LIMIT_KEY || "api-test-bypass-key-dev";
  headers["x-test-token"] = testKey;

  const res = await fetch(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let body: T;
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    body = (await res.json()) as T;
  } else {
    body = (await res.text()) as unknown as T;
  }

  return { status: res.status, body, headers: res.headers };
}

export const get    = <T = unknown>(path: string, opts?: ReqOptions) => request<T>("GET",    path, opts);
export const post   = <T = unknown>(path: string, opts?: ReqOptions) => request<T>("POST",   path, opts);
export const put    = <T = unknown>(path: string, opts?: ReqOptions) => request<T>("PUT",    path, opts);
export const patch  = <T = unknown>(path: string, opts?: ReqOptions) => request<T>("PATCH",  path, opts);
export const del    = <T = unknown>(path: string, opts?: ReqOptions) => request<T>("DELETE", path, opts);
