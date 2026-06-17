"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "@/lib/api";

interface Job {
  id: string;
  title: string;
}

interface Candidate {
  id: string;
  name: string;
  email: string;
}

interface Interviewer {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface PanelMember {
  userId: string;
  name: string;
  email: string;
  role: string;
  isLead: boolean;
}

interface ScheduleInterviewModalProps {
  open: boolean;
  onClose: () => void;
  onScheduled: () => void;
  preselectedJobId?: string;
  preselectedCandidateId?: string;
  // When scheduling a pending interview, pass its id and prefill values
  existingInterviewId?: string;
  prefilledTitle?: string;
}

export function ScheduleInterviewModal({
  open,
  onClose,
  onScheduled,
  preselectedJobId,
  preselectedCandidateId,
  existingInterviewId,
  prefilledTitle,
}: ScheduleInterviewModalProps) {
  const [title, setTitle] = useState(prefilledTitle || "");
  const [jobId, setJobId] = useState(preselectedJobId || "");
  const [candidateId, setCandidateId] = useState(preselectedCandidateId || "");
  const [scheduledDate, setScheduledDate] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [duration, setDuration] = useState(60);
  const [interviewType, setInterviewType] = useState("video");
  const [panel, setPanel] = useState<PanelMember[]>([]);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [interviewerQuery, setInterviewerQuery] = useState("");
  const [interviewerResults, setInterviewerResults] = useState<Interviewer[]>([]);
  const [showInterviewerDropdown, setShowInterviewerDropdown] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Reset prefill values when the modal opens with new props
  useEffect(() => {
    if (!open) return;
    setTitle(prefilledTitle || "");
    setJobId(preselectedJobId || "");
    setCandidateId(preselectedCandidateId || "");
    setPanel([]);
    setScheduledDate("");
    setScheduledTime("");
    api.get<{ jobs?: Job[]; [key: string]: unknown }>("/jobs").then((data) => {
      const list = Array.isArray(data) ? data : data.jobs || [];
      setJobs(list as Job[]);
    }).catch(() => {});
    api.get<{ candidates?: Candidate[]; [key: string]: unknown }>("/candidates").then((data) => {
      const list = Array.isArray(data) ? data : data.candidates || [];
      setCandidates(list as Candidate[]);
    }).catch(() => {});
  }, [open, prefilledTitle, preselectedJobId, preselectedCandidateId]);

  // Search interviewers
  const searchInterviewers = useCallback(async (q: string) => {
    if (q.length < 2) { setInterviewerResults([]); return; }
    try {
      const results = await api.get<Interviewer[]>(`/interviews/interviewers/search?q=${encodeURIComponent(q)}`);
      setInterviewerResults(results);
      setShowInterviewerDropdown(true);
    } catch {
      setInterviewerResults([]);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => searchInterviewers(interviewerQuery), 300);
    return () => clearTimeout(timer);
  }, [interviewerQuery, searchInterviewers]);

  // Close dropdown on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowInterviewerDropdown(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const addPanelMember = (interviewer: Interviewer) => {
    if (panel.find((p) => p.userId === interviewer.id)) return;
    setPanel([...panel, {
      userId: interviewer.id,
      name: interviewer.name,
      email: interviewer.email,
      role: "interviewer",
      isLead: panel.length === 0,
    }]);
    setInterviewerQuery("");
    setShowInterviewerDropdown(false);
  };

  const removePanelMember = (userId: string) => {
    setPanel(panel.filter((p) => p.userId !== userId));
  };

  const toggleLead = (userId: string) => {
    setPanel(panel.map((p) => ({ ...p, isLead: p.userId === userId })));
  };

  const handleSubmit = async () => {
    setError("");
    if (!scheduledDate || !scheduledTime) {
      setError("Please select a date and time.");
      return;
    }
    if (!existingInterviewId && (!title || !jobId || !candidateId)) {
      setError("Please fill all required fields.");
      return;
    }
    if (interviewType !== "ai" && panel.length === 0) {
      setError("Please add at least one interviewer.");
      return;
    }

    setSubmitting(true);
    try {
      const scheduledAt = new Date(`${scheduledDate}T${scheduledTime}`).toISOString();
      const panelMembers = panel.map((p) => ({ userId: p.userId, role: p.role, isLead: p.isLead }));

      if (existingInterviewId) {
        // Schedule an existing pending interview
        await api.patch(`/interviews/${existingInterviewId}/schedule`, {
          scheduledAt, duration, interviewType, panelMembers,
        });
      } else {
        // Create a new interview
        await api.post("/interviews", {
          title, jobId, candidateId, scheduledAt, duration, interviewType, panelMembers,
        });
      }
      onScheduled();
      onClose();
      setTitle(""); setJobId(""); setCandidateId("");
      setScheduledDate(""); setScheduledTime("");
      setDuration(60); setPanel([]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to schedule interview");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="w-full max-w-2xl rounded-xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Schedule Interview</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">&times;</button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
        )}

        <div className="space-y-4">
          {/* Title */}
          {!existingInterviewId && (
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Title *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Technical Interview Round 1"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          {/* Job & Candidate — only for new interviews */}
          {!existingInterviewId && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Job Position *</label>
                <select
                  title="Select job position"
                  value={jobId}
                  onChange={(e) => setJobId(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Select job...</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Candidate *</label>
                <select
                  title="Select candidate"
                  value={candidateId}
                  onChange={(e) => setCandidateId(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Select candidate...</option>
                  {candidates.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.email})</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Date, Time, Duration */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Date *</label>
              <input
                type="date"
                title="Interview date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Time *</label>
              <input
                type="time"
                title="Interview time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Duration (min)</label>
              <select
                title="Interview duration"
                value={duration}
                onChange={(e) => setDuration(parseInt(e.target.value, 10))}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
                <option value={90}>90 min</option>
                <option value={120}>120 min</option>
              </select>
            </div>
          </div>

          {/* Interview Type */}
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Type</label>
            <div className="flex gap-4">
              {["video", "phone", "in_person", "technical", "behavioral", "ai"].map((t) => (
                <label key={t} className="flex items-center gap-1 text-sm">
                  <input
                    type="radio"
                    name="interviewType"
                    value={t}
                    checked={interviewType === t}
                    onChange={() => { setInterviewType(t); setError(""); }}
                  />
                  {t === "ai" ? "AI Voice" : t.replace("_", " ")}
                </label>
              ))}
            </div>
            {interviewType === "ai" && (
              <p className="mt-1 text-xs text-gray-500">
                AI Voice interviews are conducted by the AI interviewer — a human panel is optional.
              </p>
            )}
          </div>

          {/* Panel Members */}
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">
              Interview Panel{interviewType !== "ai" ? " *" : ""}
              {interviewType === "ai" && <span className="font-normal text-gray-400"> (optional)</span>}
            </label>
            <div className="relative" ref={dropdownRef}>
              <input
                type="text"
                value={interviewerQuery}
                onChange={(e) => setInterviewerQuery(e.target.value)}
                placeholder="Search interviewers by name or email..."
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
              {showInterviewerDropdown && interviewerResults.length > 0 && (
                <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
                  {interviewerResults.map((i) => (
                    <button
                      key={i.id}
                      onClick={() => addPanelMember(i)}
                      className="flex w-full items-center justify-between px-3 py-2 text-sm hover:bg-blue-50"
                    >
                      <span>{i.name} <span className="text-gray-400">({i.email})</span></span>
                      <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{i.role}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {panel.length > 0 && (
              <div className="mt-2 space-y-1">
                {panel.map((p) => (
                  <div key={p.userId} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{p.name}</span>
                      <span className="text-xs text-gray-400">{p.email}</span>
                      {p.isLead && (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">Lead</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {!p.isLead && (
                        <button onClick={() => toggleLead(p.userId)} className="text-xs text-blue-600 hover:underline">
                          Make Lead
                        </button>
                      )}
                      <button onClick={() => removePanelMember(p.userId)} className="text-xs text-red-500 hover:underline">
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="mt-6 flex justify-end gap-3">
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? "Scheduling..." : "Schedule Interview"}
          </button>
        </div>
      </div>
    </div>
  );
}
