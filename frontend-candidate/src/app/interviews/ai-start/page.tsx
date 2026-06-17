"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { candidateApi } from "@/lib/api";

interface Slot {
  id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  timezone: string;
  duration_mins: number;
  notes: string | null;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr + "T00:00:00").toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function formatTime(timeStr: string): string {
  const [h, m] = timeStr.split(":");
  const d = new Date();
  d.setHours(parseInt(h, 10), parseInt(m, 10), 0);
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function AiStartInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [interview, setInterview] = useState<any>(null);
  
  // New Stage 5 States
  const [accepted, setAccepted] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [consents, setConsents] = useState({
    gdpr: false,
    recording: false,
    aiProcessing: false
  });
  
  // Scheduling States
  const [showScheduling, setShowScheduling] = useState(false);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [booked, setBooked] = useState(false);
  const [showDesktopModal, setShowDesktopModal] = useState(false);

  useEffect(() => {
    if (!token) {
      setError("No invitation token found. Please check your email link.");
      setLoading(false);
      return;
    }

    candidateApi.get(`/candidate/interviews/invite/verify?token=${token}`)
      .then((data: any) => {
        setInterview(data);
        if (data.accessToken) {
          localStorage.setItem("candidate_token", data.accessToken);
        }
      })
      .catch((err) => {
        setError(err.message || "Invalid or expired invitation link.");
      })
      .finally(() => setLoading(false));
  }, [token]);

  const handleResponse = async (action: "accept" | "reject") => {
    if (action === "accept" && (!consents.gdpr || !consents.recording || !consents.aiProcessing)) {
      alert("Please provide all required consents to proceed.");
      return;
    }

    setSubmitting(true);
    try {
      await candidateApi.post("/candidate/interviews/invite/respond", {
        token,
        action,
        reason: action === "reject" ? declineReason : undefined
      });

      if (action === "reject") {
        setDeclined(true);
      } else {
        setAccepted(true);
      }
    } catch (err: any) {
      alert(err.message || "Failed to submit response.");
    } finally {
      setSubmitting(false);
    }
  };

  const fetchSlots = async () => {
    try {
      setLoading(true);
      const data = await candidateApi.get<Slot[]>(`/candidate/interviews/invite/slots?token=${token}`);
      setSlots(data);
      setShowScheduling(true);
    } catch (err: any) {
      alert("Failed to load available slots.");
    } finally {
      setLoading(false);
    }
  };

  const handleBook = async () => {
    if (!selectedSlotId) return;
    setSubmitting(true);
    try {
      await candidateApi.post("/candidate/interviews/invite/book", {
        token,
        slotId: selectedSlotId
      });
      setBooked(true);
    } catch (err: any) {
      alert(err.message || "Failed to book slot.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
          <p className="text-sm font-medium text-gray-500">Processing...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-2xl">⚠️</div>
          <h1 className="text-xl font-bold text-gray-900 mb-2">Invitation Error</h1>
          <p className="text-sm text-gray-500 mb-6">{error}</p>
          <button 
            onClick={() => router.push("/login")}
            className="w-full rounded-xl bg-gray-900 py-3 text-sm font-semibold text-white hover:bg-gray-800 transition-colors"
          >
            Go to Login
          </button>
        </div>
      </div>
    );
  }

  if (declined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-2xl">👋</div>
          <h1 className="text-xl font-bold text-gray-900 mb-2">Invitation Declined</h1>
          <p className="text-sm text-gray-500">We've updated your status and notified the recruiter. Thank you for letting us know.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-xl">
          {/* Header */}
          <div className="bg-gradient-to-br from-indigo-600 to-violet-700 px-8 py-10 text-white">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-md">
              <span className="text-2xl">🤖</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">AI Voice Interview</h1>
            <p className="mt-2 text-indigo-100">
              {interview?.companyName} · {interview?.jobTitle}
            </p>
          </div>

          <div className="p-8 sm:p-10">
            <div className="space-y-6">
              {!accepted ? (
                <>
                  <div className="rounded-2xl bg-indigo-50 p-6 text-indigo-900">
                    <h2 className="mb-2 font-bold flex items-center gap-2">
                      <span>✨</span> Welcome, {interview?.candidateName}
                    </h2>
                    <p className="text-sm leading-relaxed opacity-90">
                      You've been shortlisted for an AI-powered voice interview. 
                      This is a conversational session where you'll discuss your experience and skills in a natural way.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Duration</p>
                      <p className="mt-1 font-bold text-gray-900">~{interview?.durationMins || 15} Minutes</p>
                    </div>
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Format</p>
                      <p className="mt-1 font-bold text-gray-900">Voice Conversation</p>
                    </div>
                  </div>

                  {/* Consents (Stage 5 Requirement) */}
                  <div className="space-y-4 rounded-2xl border border-orange-100 bg-orange-50/50 p-6">
                    <h3 className="text-sm font-bold text-orange-900 flex items-center gap-2">
                       <span>🛡️</span> GDPR & Data Consent
                    </h3>
                    <div className="space-y-3">
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input 
                          type="checkbox" 
                          className="mt-1 h-4 w-4 rounded border-orange-300 text-orange-600 focus:ring-orange-500"
                          checked={consents.gdpr}
                          onChange={(e) => setConsents(prev => ({ ...prev, gdpr: e.target.checked }))}
                        />
                        <span className="text-sm text-orange-800">I agree to the <a href="#" className="underline">GDPR policy</a> and data usage terms.</span>
                      </label>
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input 
                          type="checkbox" 
                          className="mt-1 h-4 w-4 rounded border-orange-300 text-orange-600 focus:ring-orange-500"
                          checked={consents.recording}
                          onChange={(e) => setConsents(prev => ({ ...prev, recording: e.target.checked }))}
                        />
                        <span className="text-sm text-orange-800">I consent to the recording of this interview session for evaluation purposes.</span>
                      </label>
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input 
                          type="checkbox" 
                          className="mt-1 h-4 w-4 rounded border-orange-300 text-orange-600 focus:ring-orange-500"
                          checked={consents.aiProcessing}
                          onChange={(e) => setConsents(prev => ({ ...prev, aiProcessing: e.target.checked }))}
                        />
                        <span className="text-sm text-orange-800">I understand that my responses will be processed by AI systems to generate scoring.</span>
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row pt-4">
                    <button
                      onClick={() => handleResponse("accept")}
                      disabled={submitting || !consents.gdpr || !consents.recording || !consents.aiProcessing}
                      className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-4 text-lg font-bold text-white transition-all hover:bg-indigo-700 hover:shadow-lg hover:shadow-indigo-200 active:scale-[0.98] disabled:opacity-50 disabled:grayscale"
                    >
                      {submitting ? "Processing..." : "Accept Invitation"}
                      <span className="transition-transform group-hover:translate-x-1">→</span>
                    </button>
                    <button
                      onClick={() => {
                        const reason = prompt("Optional: Reason for declining?");
                        setDeclineReason(reason || "");
                        handleResponse("reject");
                      }}
                      disabled={submitting}
                      className="rounded-2xl border border-gray-200 bg-white px-8 py-4 text-lg font-bold text-gray-600 transition-all hover:bg-gray-50 active:scale-[0.98]"
                    >
                      Decline
                    </button>
                  </div>
                </>
              ) : booked ? (
                <div className="mx-auto max-w-lg py-8 text-center animate-in zoom-in-95 duration-500">
                  <div className="mb-4 text-5xl">🗓️</div>
                  <h2 className="mb-2 text-2xl font-bold text-indigo-900">Interview Scheduled!</h2>
                  <p className="text-gray-600 mb-8">
                    We've reserved the slot for you. A confirmation email with the link has been sent to your primary email address.
                  </p>
                  <button
                    onClick={() => router.push("/profile")}
                    className="w-full rounded-2xl bg-indigo-600 py-4 font-bold text-white hover:bg-indigo-700 transition-all"
                  >
                    Go to My Dashboard
                  </button>
                </div>
              ) : showScheduling ? (
                <div className="space-y-6 animate-in fade-in duration-500">
                   <div className="flex items-center justify-between">
                     <h2 className="text-xl font-bold text-gray-900">Pick an Interview Slot</h2>
                     <button onClick={() => setShowScheduling(false)} className="text-sm text-indigo-600 font-medium">← Back</button>
                   </div>
                   
                   {slots.length === 0 ? (
                     <p className="text-center py-10 text-gray-400 italic">No available slots found for this job. Please check back later.</p>
                   ) : (
                     <div className="space-y-6 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                       {Array.from(new Set(slots.map(s => s.slot_date))).sort().map(date => (
                         <div key={date} className="space-y-3">
                           <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{formatDate(date)}</h3>
                           <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                             {slots.filter(s => s.slot_date === date).map(slot => (
                               <button
                                 key={slot.id}
                                 onClick={() => setSelectedSlotId(slot.id)}
                                 className={`rounded-xl border-2 p-3 text-center transition-all ${
                                   selectedSlotId === slot.id 
                                     ? "border-indigo-600 bg-indigo-50 text-indigo-700" 
                                     : "border-gray-100 bg-white hover:border-indigo-200 hover:bg-gray-50"
                                 }`}
                               >
                                 <div className="font-bold text-sm">{formatTime(slot.start_time)}</div>
                                 <div className="text-[10px] opacity-60">{slot.duration_mins} min</div>
                               </button>
                             ))}
                           </div>
                         </div>
                       ))}
                     </div>
                   )}

                   {selectedSlotId && (
                     <div className="pt-4">
                        <button
                          onClick={handleBook}
                          disabled={submitting}
                          className="w-full rounded-2xl bg-indigo-600 py-4 text-lg font-bold text-white shadow-lg shadow-indigo-100 hover:bg-indigo-700 active:scale-[0.98]"
                        >
                          {submitting ? "Booking..." : "Confirm Booking"}
                        </button>
                     </div>
                   )}
                </div>
              ) : (
                <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="bg-green-50 border border-green-100 rounded-2xl p-6 text-green-900 text-center">
                    <div className="text-3xl mb-2">🎉</div>
                    <h2 className="font-bold text-lg text-green-800">Invitation Accepted!</h2>
                    <p className="text-sm opacity-90">Thank you for accepting. Ready to show your potential?</p>
                  </div>

                  <div className="grid gap-6">
                    <div 
                      onClick={() => setShowDesktopModal(true)}
                      className="group cursor-pointer rounded-2xl border-2 border-indigo-600 bg-indigo-50 p-6 transition-all hover:bg-indigo-100"
                    >
                      <h3 className="font-bold text-indigo-900 mb-1">🚀 Start Secure Tech Interview</h3>
                      <p className="text-sm text-indigo-700">Conduct your interview securely in our kiosk application.</p>
                    </div>

                    <div 
                      onClick={fetchSlots}
                      className="group cursor-pointer rounded-2xl border border-gray-200 bg-white p-6 transition-all hover:border-indigo-300 hover:bg-gray-50"
                    >
                      <h3 className="font-bold text-gray-900 mb-1">📅 Schedule for Later</h3>
                      <p className="text-sm text-gray-500">Pick a time that works best for you.</p>
                    </div>
                  </div>

                  <p className="text-center text-xs text-gray-400">
                    By proceeding, you confirm all provided information is accurate.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Secure Desktop App Launcher Modal */}
        {showDesktopModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-300">
            <div className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl border border-gray-100 animate-in zoom-in-95 duration-300">
              <div className="bg-gradient-to-r from-red-600 to-rose-700 px-6 py-6 text-white text-center">
                <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20">
                  <span className="text-2xl">🔒</span>
                </div>
                <h3 className="text-xl font-extrabold tracking-tight">Kiosk Mode Mandatory</h3>
                <p className="text-xs text-red-100 mt-1">To ensure fairness, this interview runs strictly inside our desktop application.</p>
              </div>
              
              <div className="p-6 space-y-6">
                <div className="space-y-4">
                  <div className="flex gap-4 items-start">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 font-bold text-sm">1</div>
                    <div>
                      <h4 className="font-bold text-gray-900 text-sm">Download the Desktop App</h4>
                      <p className="text-xs text-gray-500 mt-0.5">Install the secure kiosk shell. Supports Windows & macOS.</p>
                      <div className="flex gap-2 mt-2.5">
                        <a 
                          href="/downloads/HiringPlatform-Setup.exe" 
                          className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-gray-800 transition-colors"
                        >
                          <span>🪟</span> Windows Installer
                        </a>
                        <a 
                          href="/downloads/HiringPlatform-macOS.dmg" 
                          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50 transition-colors"
                        >
                          <span>🍎</span> macOS DMG
                        </a>
                      </div>
                    </div>
                  </div>

                  <hr className="border-gray-100" />

                  <div className="flex gap-4 items-start">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 font-bold text-sm">2</div>
                    <div>
                      <h4 className="font-bold text-gray-900 text-sm">Launch the Interview</h4>
                      <p className="text-xs text-gray-500 mt-0.5">Click the link below once installed to open your test lobby automatically.</p>
                      <a 
                        href={`hiringapp://join?roomId=${interview?.roomId}&token=${token}`}
                        onClick={() => setShowDesktopModal(false)}
                        className="inline-flex mt-2.5 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 hover:shadow-lg transition-all"
                      >
                        🚀 Launch Secure App
                      </a>
                    </div>
                  </div>
                </div>

                <hr className="border-gray-100" />

                <div className="flex justify-between items-center text-xs">
                  <button 
                    onClick={() => {
                      setShowDesktopModal(false);
                      router.push(`/interviews/${interview?.roomId}?token=${token}`);
                    }}
                    className="text-gray-400 hover:text-gray-600 font-medium underline"
                  >
                    Continue in browser (testing only)
                  </button>
                  <button 
                    onClick={() => setShowDesktopModal(false)}
                    className="rounded-lg bg-gray-100 px-3 py-1.5 font-bold text-gray-600 hover:bg-gray-200 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="p-8 text-center mt-auto">
        <p className="text-sm font-medium text-gray-400">Powered by ThiramAI</p>
      </footer>
    </div>
  );
}

export default function AiStartPage() {
  return (
    <Suspense fallback={<div>Loading…</div>}>
      <AiStartInner />
    </Suspense>
  );
}
