import json
import time
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.utils.db import get_db, put_db, get_redis

router = APIRouter()

# ── Event weights for risk calculation ──
EVENT_WEIGHTS: dict[str, float] = {
    "tab_switch": 5.0,
    "copy_paste": 3.0,
    "fullscreen_exit": 4.0,
    "face_not_detected": 6.0,
    "multiple_faces": 8.0,
    "face_occluded": 4.0,
    # Phase 1 additions
    "camera_blocked": 5.0,           # Camera covered/obstructed
    "devtools_open": 6.0,            # Browser DevTools opened
    "typing_burst": 4.0,             # Abnormally fast typing (>150 WPM)
    # Phase 2 additions
    "head_misaligned": 3.0,          # Head significantly off-center / rotated
    "emotion_unusual": 3.0,          # Sustained fearful/angry/disgusted expression
    # Phase 3 additions
    "secondary_speaker": 8.0,        # Different voice detected — possible coaching/impersonation
    # Advanced AI signals
    "eye_off_screen": 7.0,           # Eye tracking: not looking at screen
    "object_detected": 6.0,          # Suspicious object (not face)
    "phone_detected": 10.0,          # Phone in frame
    "audio_violation": 7.0,          # Speech, background voices, phone rings
    "deepfake_detected": 20.0,       # Deepfake/spoofing detected
}

SEVERITY_MAP: dict[str, str] = {
    "tab_switch": "medium",
    "copy_paste": "low",
    "fullscreen_exit": "medium",
    "face_not_detected": "high",
    "multiple_faces": "critical",
    "face_occluded": "medium",
    # Phase 1 additions
    "camera_blocked": "medium",
    "devtools_open": "high",
    "typing_burst": "medium",
    # Phase 2 additions
    "head_misaligned": "low",
    "emotion_unusual": "medium",
    # Phase 3 additions
    "secondary_speaker": "critical",
    # Advanced AI signals
    "eye_off_screen": "high",
    "object_detected": "high",
    "phone_detected": "critical",
    "audio_violation": "high",
    "deepfake_detected": "critical",
}


# ── Models ──
class ProctoringEvent(BaseModel):
    session_id: str  # coding_test_session id OR interview_session id
    session_type: str = "coding"  # "coding" or "interview"
    event_type: str
    timestamp: float
    metadata: Optional[dict] = None


class ProctoringStatus(BaseModel):
    session_id: str
    flags: list[dict]
    risk_score: float
    risk_status: str
    event_counts: dict[str, int]
    risk_breakdown: list[dict] = []  # [{signal, count, weight, subtotal}]


class BatchEvents(BaseModel):
    events: list[ProctoringEvent]


# ── Endpoints ──

@router.post("/events")
async def ingest_event(event: ProctoringEvent):
    """Persist a proctoring event and update risk score in real time."""
    conn = get_db()
    try:
        with conn.cursor() as cur:
            # Insert telemetry event
            if event.session_type == "coding":
                cur.execute(
                    """INSERT INTO telemetry_events
                       (coding_session_id, event_type, event_data, timestamp)
                       VALUES (%s, %s, %s, to_timestamp(%s))
                       RETURNING id""",
                    (event.session_id, event.event_type,
                     json.dumps(event.metadata or {}), event.timestamp),
                )
            else:
                cur.execute(
                    """INSERT INTO telemetry_events
                       (session_id, event_type, event_data, timestamp)
                       VALUES (%s, %s, %s, to_timestamp(%s))
                       RETURNING id""",
                    (event.session_id, event.event_type,
                     json.dumps(event.metadata or {}), event.timestamp),
                )
            event_id = cur.fetchone()[0]

            # Create proctoring flag if severity warrants it
            severity = SEVERITY_MAP.get(event.event_type, "low")
            if event.session_type == "coding":
                cur.execute(
                    """INSERT INTO proctoring_flags
                       (coding_session_id, flag_type, severity, details)
                       VALUES (%s, %s, %s, %s)""",
                    (event.session_id, event.event_type, severity,
                     json.dumps(event.metadata or {})),
                )
            else:
                cur.execute(
                    """INSERT INTO proctoring_flags
                       (session_id, flag_type, severity, details)
                       VALUES (%s, %s, %s, %s)""",
                    (event.session_id, event.event_type, severity,
                     json.dumps(event.metadata or {})),
                )

            conn.commit()

        # Look up room_id for interview sessions so signaling can target the correct Socket.IO room
        room_id = None
        if event.session_type == "interview":
            with conn.cursor() as cur2:
                cur2.execute(
                    "SELECT room_id FROM interview_sessions WHERE id = %s",
                    (event.session_id,)
                )
                row = cur2.fetchone()
                if row:
                    room_id = row[0]

        # Update cached event count in Redis for fast lookups
        r = get_redis()
        if r:
            # Publish event for real-time listeners (like interview-service)
            r.publish("proctoring.flags", json.dumps({
                "sessionId": event.session_id,
                "roomId": room_id,
                "sessionType": event.session_type,
                "eventType": event.event_type,
                "severity": SEVERITY_MAP.get(event.event_type, "low"),
                "metadata": event.metadata,
                "timestamp": event.timestamp
            }))

            key = f"proctor:{event.session_id}:{event.event_type}"
            r.incr(key)
            r.expire(key, 86400)  # 24h TTL

        # Recalculate risk score
        _recalculate_risk(event.session_id, event.session_type)

        return {"received": True, "event_id": str(event_id), "event_type": event.event_type}
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        put_db(conn)


@router.post("/events/batch")
async def ingest_batch(batch: BatchEvents):
    """Ingest multiple events at once (for client batching)."""
    results = []
    for event in batch.events:
        try:
            res = await ingest_event(event)
            results.append(res)
        except Exception:
            results.append({"received": False, "event_type": event.event_type})
    return {"processed": len(results), "results": results}


@router.get("/status/{session_id}")
async def get_status(session_id: str, session_type: str = "coding"):
    """Return the current proctoring trust/risk score for a session."""
    conn = get_db()
    try:
        with conn.cursor() as cur:
            # Get flags
            if session_type == "coding":
                col = "coding_session_id"
            else:
                col = "session_id"

            cur.execute(
                f"""SELECT flag_type, severity, details, timestamp
                    FROM proctoring_flags
                    WHERE {col} = %s
                    ORDER BY timestamp DESC
                    LIMIT 50""",
                (session_id,),
            )
            flags = [
                {
                    "type": row[0],
                    "severity": row[1],
                    "details": row[2],
                    "timestamp": row[3].isoformat() if row[3] else None,
                }
                for row in cur.fetchall()
            ]

            # Get event counts
            cur.execute(
                f"""SELECT event_type, COUNT(*)
                    FROM telemetry_events
                    WHERE {col} = %s
                    GROUP BY event_type""",
                (session_id,),
            )
            event_counts = {row[0]: row[1] for row in cur.fetchall()}

            # Get risk score
            if session_type == "coding":
                cur.execute(
                    "SELECT score, status FROM coding_risk_scores WHERE coding_session_id = %s",
                    (session_id,),
                )
            else:
                cur.execute(
                    "SELECT score, status FROM risk_scores WHERE session_id = %s",
                    (session_id,),
                )
            risk_row = cur.fetchone()
            risk_score = float(risk_row[0]) if risk_row else 0.0
            risk_status = risk_row[1] if risk_row else "clean"

        # Build risk breakdown
        risk_breakdown = []
        for signal, weight in EVENT_WEIGHTS.items():
            count = event_counts.get(signal, 0)
            subtotal = count * weight
            if count > 0:
                risk_breakdown.append({
                    "signal": signal,
                    "count": count,
                    "weight": weight,
                    "subtotal": subtotal,
                })

        return ProctoringStatus(
            session_id=session_id,
            flags=flags,
            risk_score=risk_score,
            risk_status=risk_status,
            event_counts=event_counts,
            risk_breakdown=risk_breakdown,
        )
    finally:
        put_db(conn)


@router.get("/sessions/{session_id}/timeline")
async def get_timeline(session_id: str, session_type: str = "coding"):
    """Return chronological list of all events for a session."""
    conn = get_db()
    try:
        col = "coding_session_id" if session_type == "coding" else "session_id"
        with conn.cursor() as cur:
            cur.execute(
                f"""SELECT id, event_type, event_data, timestamp
                    FROM telemetry_events
                    WHERE {col} = %s
                    ORDER BY timestamp ASC""",
                (session_id,),
            )
            events = [
                {
                    "id": str(row[0]),
                    "event_type": row[1],
                    "event_data": row[2],
                    "timestamp": row[3].isoformat() if row[3] else None,
                }
                for row in cur.fetchall()
            ]
        return {"session_id": session_id, "events": events, "total": len(events)}
    finally:
        put_db(conn)


def _recalculate_risk(session_id: str, session_type: str = "coding"):
    """Recalculate risk score based on all events for the session."""
    conn = get_db()
    try:
        col = "coding_session_id" if session_type == "coding" else "session_id"
        with conn.cursor() as cur:
            cur.execute(
                f"""SELECT event_type, COUNT(*)
                    FROM telemetry_events
                    WHERE {col} = %s
                    GROUP BY event_type""",
                (session_id,),
            )
            counts = {row[0]: row[1] for row in cur.fetchall()}

        # Weighted score: sum of (count * weight), capped at 100
        raw = sum(
            counts.get(evt, 0) * weight
            for evt, weight in EVENT_WEIGHTS.items()
        )
        score = min(round(raw, 2), 100.0)

        # Determine status
        if score >= 50:
            status = "blocked"
        elif score >= 30:
            status = "flagged"
        elif score >= 15:
            status = "suspicious"
        else:
            status = "clean"

        factors = {evt: counts.get(evt, 0) for evt in EVENT_WEIGHTS if counts.get(evt, 0) > 0}

        with conn.cursor() as cur:
            if session_type == "coding":
                cur.execute(
                    """INSERT INTO coding_risk_scores
                       (coding_session_id, score, status, factors, calculated_at)
                       VALUES (%s, %s, %s, %s, NOW())
                       ON CONFLICT (coding_session_id)
                       DO UPDATE SET score = EXCLUDED.score,
                                     status = EXCLUDED.status,
                                     factors = EXCLUDED.factors,
                                     calculated_at = NOW()""",
                    (session_id, score, status, json.dumps(factors)),
                )
            else:
                cur.execute(
                    """INSERT INTO risk_scores
                       (session_id, score, status, factors, calculated_at)
                       VALUES (%s, %s, %s, %s, NOW())
                       ON CONFLICT (session_id)
                       DO UPDATE SET score = EXCLUDED.score,
                                     status = EXCLUDED.status,
                                     factors = EXCLUDED.factors,
                                     calculated_at = NOW()""",
                    (session_id, score, status, json.dumps(factors)),
                )
            conn.commit()
    except Exception:
        conn.rollback()
    finally:
        put_db(conn)
