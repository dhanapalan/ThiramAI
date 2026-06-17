"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";

interface AIModel {
  id: string;
  name: string;
  provider: string;
  endpoint: string;
  model: string;
  purpose: string;
  isActive: boolean;
}

export default function AIModelsPage() {
  const [models, setModels] = useState<AIModel[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadModels();
  }, []);

  const loadModels = async () => {
    try {
      const data = await api.get<AIModel[]>("/config/ai-models");
      setModels(data);
    } catch (error) {
      console.error("Failed to load AI models:", error);
    } finally {
      setLoading(false);
    }
  };

  const toggle = async (model: AIModel) => {
    const previousState = model.isActive;
    setModels((prev) =>
      prev.map((m) => (m.id === model.id ? { ...m, isActive: !previousState } : m))
    );
    try {
      await api.put(`/config/ai-models/${model.id}`, { isActive: !previousState });
    } catch (error) {
      console.error("Failed to override model:", error);
      setModels((prev) =>
        prev.map((m) => (m.id === model.id ? { ...m, isActive: previousState } : m))
      );
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div>
        <h1 className="bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text text-3xl font-bold tracking-tight text-transparent">
          AI Models Infrastructure
        </h1>
        <p className="mt-2 text-gray-400">
          Manage, configure, and monitor external AI endpoints powering ThiramAI.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {models.map((model) => (
          <div 
            key={model.id} 
            className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl shadow-xl transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl hover:border-white/20"
          >
            {/* Ambient Background Glow for Active Models */}
            {model.isActive && (
              <div className="absolute -top-24 -right-24 h-48 w-48 rounded-full bg-indigo-500/20 blur-3xl transition-opacity group-hover:bg-indigo-500/30" />
            )}

            <div className="relative flex items-start justify-between">
              <div className="flex-1 pr-6">
                <div className="flex items-center gap-3">
                  <h3 className="text-lg font-semibold text-white group-hover:text-indigo-200 transition-colors">
                    {model.name}
                  </h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase border shadow-sm ${
                      model.isActive
                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-[0_0_10px_rgba(16,185,129,0.1)]"
                        : "bg-white/5 text-gray-400 border-white/10"
                    }`}
                  >
                    {model.isActive ? "ONLINE" : "OFFLINE"}
                  </span>
                </div>
                <p className="mt-2 text-sm text-gray-400 leading-relaxed">
                  {model.purpose}
                </p>
                <div className="mt-5 grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-gray-500">Provider</span>
                    <span className="text-sm font-medium text-gray-200 flex items-center gap-2">
                      {model.provider === 'OpenAI' && <span className="h-2 w-2 rounded-full bg-green-500" />}
                      {model.provider}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-gray-500">Engine</span>
                    <code className="text-xs text-indigo-300 bg-indigo-500/10 rounded px-1.5 py-0.5 w-fit border border-indigo-500/20">
                      {model.model}
                    </code>
                  </div>
                  <div className="col-span-2 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-gray-500">Routing Endpoint</span>
                    <code className="text-xs text-gray-400 bg-black/40 rounded px-2 py-1 shadow-inner border border-white/5 truncate">
                      {model.endpoint}
                    </code>
                  </div>
                </div>
              </div>
              
              <button
                onClick={() => toggle(model)}
                className={`relative flex items-center justify-center shrink-0 h-10 w-24 rounded-xl text-xs font-bold transition-all duration-300 shadow-lg border ${
                  model.isActive
                    ? "bg-white/5 text-gray-300 border-white/10 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/20"
                    : "bg-gradient-to-r from-indigo-500 to-violet-500 text-white border-transparent hover:shadow-[0_0_20px_rgba(99,102,241,0.4)] hover:scale-105"
                }`}
              >
                {model.isActive ? "Disable" : "Enable Model"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
