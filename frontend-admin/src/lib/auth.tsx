"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { api, ApiError } from "@/lib/api";

export interface User {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  companyId: string | null;
  companyName: string | null;
  roles: string[];
  permissions: string[];
}

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasRole: (...roles: string[]) => boolean;
  hasPermission: (...perms: string[]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async () => {
    try {
      const data = await api.get<User>("/auth/me");
      // Only allow platform admins into this portal
      if (!data.roles.includes("admin")) {
        setUser(null);
        localStorage.removeItem("adminAccessToken");
        localStorage.removeItem("adminRefreshToken");
      } else {
        setUser(data);
      }
    } catch {
      setUser(null);
      localStorage.removeItem("adminAccessToken");
      localStorage.removeItem("adminRefreshToken");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("adminAccessToken");
    if (token) {
      loadUser();
    } else {
      setLoading(false);
    }
  }, [loadUser]);

  const login = async (email: string, password: string) => {
    const data = await api.post<{
      user: User;
      accessToken: string;
      refreshToken: string;
    }>("/auth/login", { email, password });

    // Enforce: only admins can access this portal
    if (!data.user.roles.includes("admin")) {
      throw new ApiError(403, "Access restricted to platform administrators");
    }

    localStorage.setItem("adminAccessToken", data.accessToken);
    localStorage.setItem("adminRefreshToken", data.refreshToken);
    setUser(data.user);
  };

  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // ignore
    }
    localStorage.removeItem("adminAccessToken");
    localStorage.removeItem("adminRefreshToken");
    setUser(null);
  };

  const hasRole = (...roles: string[]) =>
    user?.roles.some((r) => roles.includes(r)) ?? false;

  const hasPermission = (...perms: string[]) =>
    perms.every((p) => user?.permissions.includes(p));

  return (
    <AuthContext.Provider
      value={{ user, loading, login, logout, hasRole, hasPermission }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
