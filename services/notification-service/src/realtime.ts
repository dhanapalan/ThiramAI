/**
 * Real-time notification layer — Pusher.
 *
 * Channel naming convention
 * ─────────────────────────
 *   private-candidate-{candidateId}   — events visible to a single candidate
 *   private-company-{companyId}       — events visible to all recruiters at a company
 *
 * All channels are "private" so the Pusher auth endpoint (/notifications/pusher-auth)
 * must validate the requesting user before Pusher delivers events to them.
 *
 * Events emitted
 * ──────────────
 *   shortlisted         — candidate was shortlisted (→ candidate channel)
 *   pipeline-moved      — candidate moved to new stage (→ company channel)
 *   interview-invited   — AI interview invite sent (→ candidate channel)
 *   score-updated       — scoring complete (→ company channel)
 *   notification        — generic in-app notification (both channels)
 */

import Pusher from "pusher";
import { Pool } from "pg";
import { logger } from "./logger";

// ─── Pusher client singleton ─────────────────────────────────────────────────

let _pusher: Pusher | null = null;

function getPusher(): Pusher | null {
  if (_pusher) return _pusher;

  const appId   = process.env.PUSHER_APP_ID;
  const key     = process.env.PUSHER_KEY;
  const secret  = process.env.PUSHER_SECRET;
  const cluster = process.env.PUSHER_CLUSTER || "ap2";

  if (!appId || !key || !secret) {
    logger.warn("Pusher env vars not set — real-time push disabled");
    return null;
  }

  _pusher = new Pusher({ appId, key, secret, cluster, useTLS: true });
  logger.info(`Pusher initialised (cluster: ${cluster})`);
  return _pusher;
}

// ─── Channel helpers ─────────────────────────────────────────────────────────

export const candidateChannel = (candidateId: string) => `private-candidate-${candidateId}`;
export const companyChannel   = (companyId: string)   => `private-company-${companyId}`;

// ─── Push helpers ────────────────────────────────────────────────────────────

export interface PushPayload {
  [key: string]: unknown;
}

/**
 * Trigger a Pusher event on a channel.
 * Silently logs errors — push failures must never block the main flow.
 */
export async function push(
  channel: string,
  event: string,
  payload: PushPayload,
  db?: Pool,
): Promise<void> {
  const pusher = getPusher();
  if (!pusher) return;

  try {
    await pusher.trigger(channel, event, payload);
    logger.debug(`Pusher ▶ ${channel} / ${event}`);

    // Persist push log if DB pool supplied
    if (db) {
      await db.query(
        `INSERT INTO push_notification_log (channel, event_name, payload)
         VALUES ($1, $2, $3)`,
        [channel, event, JSON.stringify(payload)],
      ).catch(() => undefined);  // non-critical
    }
  } catch (err) {
    logger.error(`Pusher trigger failed on ${channel}/${event}`, err);
  }
}

// ─── Typed event emitters ────────────────────────────────────────────────────

export async function pushShortlisted(
  candidateId: string,
  data: { jobTitle: string; companyName: string; score: number; inviteUrl: string },
  db?: Pool,
) {
  await push(candidateChannel(candidateId), "shortlisted", {
    message: `Congratulations! You have been shortlisted for ${data.jobTitle} at ${data.companyName}.`,
    score:   data.score,
    inviteUrl: data.inviteUrl,
    timestamp: new Date().toISOString(),
  }, db);
}

export async function pushInterviewInvited(
  candidateId: string,
  data: { jobTitle: string; companyName: string; roomUrl: string; expiresAt: string },
  db?: Pool,
) {
  await push(candidateChannel(candidateId), "interview-invited", {
    message:   `Your AI interview for ${data.jobTitle} is ready. Click to begin.`,
    roomUrl:   data.roomUrl,
    expiresAt: data.expiresAt,
    timestamp: new Date().toISOString(),
  }, db);
}

export async function pushPipelineMoved(
  companyId: string,
  data: {
    candidateName: string;
    jobTitle: string;
    fromStage: string;
    toStage:   string;
    applicationId: string;
  },
  db?: Pool,
) {
  await push(companyChannel(companyId), "pipeline-moved", {
    message:       `${data.candidateName} moved from "${data.fromStage}" to "${data.toStage}" for ${data.jobTitle}.`,
    applicationId: data.applicationId,
    fromStage:     data.fromStage,
    toStage:       data.toStage,
    timestamp:     new Date().toISOString(),
  }, db);
}

export async function pushScoreUpdated(
  companyId: string,
  data: {
    candidateName: string;
    jobTitle:      string;
    score:         number;
    shortlisted:   boolean;
    applicationId: string;
  },
  db?: Pool,
) {
  await push(companyChannel(companyId), "score-updated", {
    message:       `${data.candidateName} scored ${data.score.toFixed(1)}/100 for ${data.jobTitle}${data.shortlisted ? " — shortlisted ✓" : ""}.`,
    score:         data.score,
    shortlisted:   data.shortlisted,
    applicationId: data.applicationId,
    timestamp:     new Date().toISOString(),
  }, db);
}

export async function pushGenericNotification(
  channel: string,
  title: string,
  message: string,
  link?: string,
  db?: Pool,
) {
  await push(channel, "notification", { title, message, link, timestamp: new Date().toISOString() }, db);
}

// ─── Pusher auth (called from Express route) ─────────────────────────────────

export function authenticatePusherSocket(
  socketId: string,
  channel: string,
  userData?: { id: string; name: string },
): string | null {
  const pusher = getPusher();
  if (!pusher) return null;

  try {
    if (channel.startsWith("presence-")) {
      const auth = pusher.authorizeChannel(socketId, channel, {
        user_id:   userData?.id || "anonymous",
        user_info: { name: userData?.name || "" },
      });
      return JSON.stringify(auth);
    }
    const auth = pusher.authorizeChannel(socketId, channel);
    return JSON.stringify(auth);
  } catch (err) {
    logger.error("Pusher auth failed", err);
    return null;
  }
}
