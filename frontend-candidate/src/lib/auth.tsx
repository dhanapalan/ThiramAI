"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";
import { candidateApi } from "./api";

export interface Candidate {
  id: string;
  email: string;
  phone: string | null;
  firstName: string;
  lastName: string;
}

interface AuthState {
  candidate: Candidate | null;
  loading: boolean;
  loginOtp: (email: string, otp: string) => Promise<void>;
  sendOtp: (email: string) => Promise<void>;
  logout: () => void;
}

const AuthCtx = createContext<AuthState>(null!);

export function CandidateAuthProvider({ children }: { children: ReactNode }) {
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("candidate_token");
    if (!token) {
      setLoading(false);
      return;
    }
    candidateApi
      .get<Candidate>("/candidate-auth/me")
      .then(setCandidate)
      .catch(() => {
        localStorage.removeItem("candidate_token");
        localStorage.removeItem("candidate_refresh");
      })
      .finally(() => setLoading(false));
  }, []);

  const sendOtp = async (email: string) => {
    await candidateApi.post("/candidate-auth/send-otp", { email });
  };

  const loginOtp = async (email: string, otp: string) => {
    const res = await candidateApi.post<{
      accessToken: string;
      refreshToken: string;
      candidate: Candidate;
    }>("/candidate-auth/verify-otp", { email, otp });
    localStorage.setItem("candidate_token", res.accessToken);
    localStorage.setItem("candidate_refresh", res.refreshToken);
    setCandidate(res.candidate);
  };

  const logout = () => {
    candidateApi.post("/candidate-auth/logout").catch(() => {});
    localStorage.removeItem("candidate_token");
    localStorage.removeItem("candidate_refresh");
    setCandidate(null);
  };

  return (
    <AuthCtx.Provider value={{ candidate, loading, sendOtp, loginOtp, logout }}>
      {children}
    </AuthCtx.Provider>
  );
}

export function useCandidateAuth() {
  return useContext(AuthCtx);
}
