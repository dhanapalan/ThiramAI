"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { candidateApi, ApiError } from "@/lib/api";

interface Slot {
  id: string;
  slot_date: string;       // "2026-04-01"
  start_time: string;      // "09:00:00"
  end_time: string;        // "09:30:00"
  timezone: string;
  duration_mins: number;
  notes: string | null;
}

interface Invitation {
  status: string;
  expires_at: string;
  job_id: string;
}

interface SlotsResponse {
  invitation: Invitation;
  slots: Slot[];
}

// Group slots by date for a calendar-style grid
function groupByDate(slots: Slot[]): Map<string, Slot[]> {
  const map = new Map<string, Slot[]>();
  for (const s of slots) {
    const existing = map.get(s.slot_date) ?? [];
    existing.push(s);
    map.set(s.slot_date, existing);
  }
  return map;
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

type PageState = "loading" | "accept_or_reject" | "pick_slot" | "confirming" | "done" | "error";

export default function ScheduleSlotPage() {
  const { inviteToken } = useParams<{ inviteToken: string }>();
  const router = useRouter();

  const [pageState, setPageState] = useState<PageState>("loading");
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [bookedSlot, setBookedSlot] = useState<Slot | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await candidateApi.get<SlotsResponse>(
        `/candidate/schedule/slots/${inviteToken}`
      );
      setInvitation(data.invitation);
      setSlots(data.slots);

      if (data.invitation.status === "booked") {
        setPageState("done");
      } else if (data.invitation.status === "slots_offered") {
        setPageState("pick_slot");
      } else {
        setPageState("accept_or_reject");
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to load invitation");
      setPageState("error");
    }
  }, [inviteToken]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAccept() {
    try {
      await candidateApi.post("/candidate/schedule/respond", {
        inviteToken,
        action: "accept",
      });
      setPageState("pick_slot");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to respond");
    }
  }

  async function handleReject() {
    try {
      await candidateApi.post("/candidate/schedule/respond", {
        inviteToken,
        action: "reject",
        rejectReason: rejectReason || undefined,
      });
      setPageState("done");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to respond");
    }
  }

  async function handleBook() {
    if (!selectedSlotId) return;
    setPageState("confirming");
    try {
      await candidateApi.post("/candidate/schedule/book", {
        slotId: selectedSlotId,
        inviteToken,
      });
      const booked = slots.find((s) => s.id === selectedSlotId) ?? null;
      setBookedSlot(booked);
      setPageState("done");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Booking failed");
      setPageState("pick_slot");
    }
  }

  // ── Render states ──

  if (pageState === "loading") {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <p className="text-sm text-gray-500">Loading invitation…</p>
      </div>
    );
  }

  if (pageState === "error") {
    return (
      <div className="mx-auto max-w-lg py-12 text-center">
        <p className="mb-4 text-red-600">{errorMsg}</p>
        <button
          onClick={() => router.push("/interviews")}
          className="text-sm text-blue-600 hover:underline"
        >
          Back to Interviews
        </button>
      </div>
    );
  }

  if (pageState === "done") {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        {bookedSlot ? (
          <>
            <div className="mb-4 text-4xl">✓</div>
            <h2 className="mb-2 text-xl font-semibold text-green-700">Interview Booked!</h2>
            <p className="text-gray-600">
              {formatDate(bookedSlot.slot_date)} ·{" "}
              {formatTime(bookedSlot.start_time)} – {formatTime(bookedSlot.end_time)}{" "}
              ({bookedSlot.timezone})
            </p>
            <p className="mt-2 text-sm text-gray-500">
              You&rsquo;ll receive a confirmation email with the meeting link.
            </p>
          </>
        ) : (
          <>
            <div className="mb-4 text-4xl">👍</div>
            <h2 className="mb-2 text-xl font-semibold">Response Recorded</h2>
            <p className="text-gray-500">The recruiter has been notified.</p>
          </>
        )}
        <button
          onClick={() => router.push("/interviews")}
          className="mt-6 text-sm text-blue-600 hover:underline"
        >
          Back to Interviews
        </button>
      </div>
    );
  }

  if (pageState === "accept_or_reject") {
    return (
      <div className="mx-auto max-w-lg py-12">
        <h1 className="mb-2 text-xl font-semibold">Interview Scheduling Request</h1>
        {invitation && (
          <p className="mb-6 text-sm text-gray-500">
            Expires {new Date(invitation.expires_at).toLocaleDateString()}
          </p>
        )}

        {errorMsg && (
          <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{errorMsg}</p>
        )}

        {rejecting ? (
          <div className="rounded-xl border border-gray-200 bg-white p-6">
            <h2 className="mb-3 font-medium text-gray-800">Reason for declining (optional)</h2>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="e.g. No longer interested, accepted another offer…"
              className="w-full rounded-lg border border-gray-300 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
            />
            <div className="mt-4 flex gap-3">
              <button
                onClick={handleReject}
                className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Confirm Decline
              </button>
              <button
                onClick={() => setRejecting(false)}
                className="rounded-md border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex gap-4">
            <button
              onClick={handleAccept}
              className="rounded-md bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              View available slots
            </button>
            <button
              onClick={() => setRejecting(true)}
              className="rounded-md border border-red-300 px-6 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              Decline
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── Slot picker ──
  const grouped = groupByDate(slots);
  const dates = Array.from(grouped.keys()).sort();

  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="mb-1 text-xl font-semibold">Pick an Interview Slot</h1>
      <p className="mb-6 text-sm text-gray-500">
        Select a time that works for you. The slot will be reserved when you confirm.
      </p>

      {errorMsg && (
        <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{errorMsg}</p>
      )}

      {slots.length === 0 ? (
        <p className="text-sm text-gray-400">
          No available slots at this time. Check back later or contact the recruiter.
        </p>
      ) : (
        <div className="space-y-6">
          {dates.map((date) => (
            <div key={date}>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
                {formatDate(date)}
              </h2>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {(grouped.get(date) ?? []).map((slot) => {
                  const selected = selectedSlotId === slot.id;
                  return (
                    <button
                      key={slot.id}
                      onClick={() => setSelectedSlotId(slot.id)}
                      className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                        selected
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:border-blue-400 hover:bg-blue-50"
                      }`}
                    >
                      <div className="font-medium">{formatTime(slot.start_time)}</div>
                      <div className="text-xs opacity-75">{slot.duration_mins} min</div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedSlotId && (
        <div className="mt-8 rounded-xl border border-blue-100 bg-blue-50 p-4">
          {(() => {
            const s = slots.find((sl) => sl.id === selectedSlotId)!;
            return (
              <p className="mb-4 text-sm text-blue-800">
                <span className="font-medium">Selected:</span> {formatDate(s.slot_date)},{" "}
                {formatTime(s.start_time)} – {formatTime(s.end_time)} ({s.timezone})
                {s.notes && <span className="ml-1 text-blue-600">· {s.notes}</span>}
              </p>
            );
          })()}
          <button
            onClick={handleBook}
            disabled={pageState === "confirming"}
            className="rounded-md bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {pageState === "confirming" ? "Booking…" : "Confirm Booking"}
          </button>
        </div>
      )}
    </div>
  );
}
