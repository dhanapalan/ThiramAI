const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string>),
  };

  const token =
    typeof window !== "undefined" ? localStorage.getItem("candidate_token") : null;
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const redirectToLogin = () => {
    if (typeof window === "undefined") return;
    const next = `${window.location.pathname}${window.location.search}`;
    window.location.href = `/login?next=${encodeURIComponent(next)}`;
  };

  let res = await fetch(`${BASE}${path}`, { ...init, headers });

  if (res.status === 401 && token) {
    const refreshToken = localStorage.getItem("candidate_refresh");
    if (refreshToken) {
      const rr = await fetch(`${BASE}/candidate-auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (rr.ok) {
        const data = await rr.json();
        localStorage.setItem("candidate_token", data.accessToken);
        localStorage.setItem("candidate_refresh", data.refreshToken);
        headers["Authorization"] = `Bearer ${data.accessToken}`;
        res = await fetch(`${BASE}${path}`, { ...init, headers });
      } else {
        localStorage.removeItem("candidate_token");
        localStorage.removeItem("candidate_refresh");
        redirectToLogin();
        throw new ApiError(401, "Session expired");
      }
    }
  }

  if (res.status === 401) {
    redirectToLogin();
    throw new ApiError(401, "Authentication required");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error ?? res.statusText);
  }

  return res.json() as Promise<T>;
}

export const candidateApi = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
