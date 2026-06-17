"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";

interface FeatureFlag {
  id: string;
  key: string;
  description: string;
  enabled: boolean;
  scope: "global" | "company" | "role";
}

export default function FeatureFlagsPage() {
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadFlags();
  }, []);

  const loadFlags = async () => {
    try {
      const data = await api.get<FeatureFlag[]>("/config/feature-flags");
      setFlags(data);
    } catch (error) {
      console.error("Failed to load feature flags:", error);
    } finally {
      setLoading(false);
    }
  };

  const toggle = async (flag: FeatureFlag) => {
    const previousState = flag.enabled;
    // Optimistic UI update
    setFlags((prev) =>
      prev.map((f) => (f.id === flag.id ? { ...f, enabled: !previousState } : f))
    );
    try {
      await api.put(`/config/feature-flags/${flag.id}`, { enabled: !previousState });
    } catch (error) {
      console.error("Failed to override flag:", error);
      // Revert if error
      setFlags((prev) =>
        prev.map((f) => (f.id === flag.id ? { ...f, enabled: previousState } : f))
      );
    }
  };

  const scopeColors: Record<string, string> = {
    global: "bg-violet-500/10 text-violet-400 border border-violet-500/20",
    company: "bg-blue-500/10 text-blue-400 border border-blue-500/20",
    role: "bg-amber-500/10 text-amber-400 border border-amber-500/20",
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-violet-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div>
        <h1 className="bg-gradient-to-r from-violet-400 to-indigo-400 bg-clip-text text-3xl font-bold tracking-tight text-transparent">
          Feature Flags
        </h1>
        <p className="mt-2 text-gray-400">
          Toggle platform capabilities across different operational scopes in real-time.
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/10 bg-white/5">
            <tr>
              <th className="px-6 py-4 font-semibold text-gray-300">Feature</th>
              <th className="px-6 py-4 font-semibold text-gray-300">Key</th>
              <th className="px-6 py-4 font-semibold text-gray-300">Scope</th>
              <th className="px-6 py-4 font-semibold text-gray-300">Status</th>
              <th className="px-6 py-4 font-semibold text-gray-300">Toggle</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {flags.map((flag) => (
              <tr 
                key={flag.id} 
                className="group transition-all hover:bg-white/[0.03]"
              >
                <td className="px-6 py-4">
                  <span className="font-medium text-gray-200 group-hover:text-white transition-colors">
                    {flag.description}
                  </span>
                </td>
                <td className="px-6 py-4">
                  <code className="rounded-lg bg-black/40 px-2 py-1 text-xs font-mono text-gray-400 shadow-inner group-hover:text-gray-300 transition-colors">
                    {flag.key}
                  </code>
                </td>
                <td className="px-6 py-4">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase shadow-sm ${scopeColors[flag.scope]}`}
                  >
                    {flag.scope}
                  </span>
                </td>
                <td className="px-6 py-4">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border ${
                      flag.enabled
                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-[0_0_10px_rgba(16,185,129,0.1)]"
                        : "bg-white/5 text-gray-400 border-white/10"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${flag.enabled ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'}`}></span>
                    {flag.enabled ? "Active" : "Disabled"}
                  </span>
                </td>
                <td className="px-6 py-4">
                  <button
                    onClick={() => toggle(flag)}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-violet-500/50 focus:ring-offset-2 focus:ring-offset-gray-900 ${
                      flag.enabled ? "bg-gradient-to-r from-violet-500 to-indigo-500 shadow-[0_0_15px_rgba(139,92,246,0.3)]" : "bg-gray-700 hover:bg-gray-600"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-300 ease-in-out ${
                        flag.enabled ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
