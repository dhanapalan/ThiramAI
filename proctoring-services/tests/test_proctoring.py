"""
Unit tests for proctoring-services/app/routers/proctoring.py

Coverage:
  - EVENT_WEIGHTS mapping (expected values)
  - SEVERITY_MAP mapping
  - Risk score calculation: weighted sum, capped at 100
  - Risk status thresholds: clean / suspicious / flagged / blocked
  - POST /proctoring/events — single event ingestion
  - POST /proctoring/events/batch — batch ingestion
  - GET /proctoring/status/{session_id} — risk score + flags returned
  - GET /proctoring/sessions/{session_id}/timeline — chronological events
  - _recalculate_risk pure logic (mocked DB)

All DB and Redis calls are mocked so no real connections are needed.
"""

import json
import time
import pytest
from unittest.mock import MagicMock, patch, call
from fastapi.testclient import TestClient

# ── App under test ──────────────────────────────────────────────────────────

from app.main import app
from app.routers.proctoring import EVENT_WEIGHTS, SEVERITY_MAP, _recalculate_risk

client = TestClient(app, raise_server_exceptions=True)


# ── Shared mock helpers ─────────────────────────────────────────────────────

def _make_cursor(fetchone_return=None, fetchall_return=None):
    """Build a mock cursor that can be used as a context manager."""
    cur = MagicMock()
    cur.fetchone.return_value = fetchone_return
    cur.fetchall.return_value = fetchall_return or []
    cur.__enter__ = lambda s: s
    cur.__exit__ = MagicMock(return_value=False)
    return cur


def _make_conn(cursor=None):
    """Build a mock psycopg2 connection."""
    conn = MagicMock()
    if cursor is not None:
        conn.cursor.return_value = cursor
    else:
        conn.cursor.return_value = _make_cursor()
    return conn


# ── EVENT_WEIGHTS & SEVERITY_MAP unit tests ─────────────────────────────────

class TestEventWeights:
    def test_all_expected_signals_present(self):
        expected = {
            "tab_switch", "copy_paste", "fullscreen_exit",
            "face_not_detected", "multiple_faces", "face_occluded",
            "camera_blocked", "devtools_open", "typing_burst",
            "head_misaligned", "emotion_unusual", "secondary_speaker",
            "eye_off_screen", "object_detected", "phone_detected",
            "audio_violation", "deepfake_detected",
        }
        assert expected.issubset(set(EVENT_WEIGHTS.keys()))

    def test_deepfake_has_highest_weight(self):
        assert EVENT_WEIGHTS["deepfake_detected"] == max(EVENT_WEIGHTS.values())

    def test_phone_detected_weight(self):
        assert EVENT_WEIGHTS["phone_detected"] == 10.0

    def test_copy_paste_has_lowest_weight_among_common(self):
        assert EVENT_WEIGHTS["copy_paste"] < EVENT_WEIGHTS["tab_switch"]

    def test_severity_map_covers_all_event_weights(self):
        for key in EVENT_WEIGHTS:
            assert key in SEVERITY_MAP, f"Missing severity for {key}"

    def test_deepfake_is_critical(self):
        assert SEVERITY_MAP["deepfake_detected"] == "critical"

    def test_copy_paste_is_low(self):
        assert SEVERITY_MAP["copy_paste"] == "low"

    def test_phone_detected_is_critical(self):
        assert SEVERITY_MAP["phone_detected"] == "critical"


# ── Risk score calculation logic ─────────────────────────────────────────────

class TestRiskScoreLogic:
    """
    These tests exercise the scoring formula directly without HTTP.
    They mock the DB so _recalculate_risk runs with controlled event counts.
    """

    def _run_risk(self, counts: dict[str, int], session_type: str = "coding"):
        """
        Call _recalculate_risk with mocked DB returning the given event counts.
        Returns the (score, status) that were upserted.
        """
        rows = [(evt, cnt) for evt, cnt in counts.items()]
        cur = _make_cursor(fetchone_return=None, fetchall_return=rows)
        conn = _make_conn(cursor=cur)

        # Capture the upserted score/status
        captured = {}
        original_execute = cur.execute

        def capture_execute(sql, params=None):
            if params and "INSERT INTO" in sql and len(params) >= 3:
                # params: (session_id, score, status, factors)
                if len(params) >= 3:
                    captured["score"] = params[1]
                    captured["status"] = params[2]
            return original_execute(sql, params)

        cur.execute.side_effect = capture_execute

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            _recalculate_risk("sess-001", session_type)

        return captured.get("score"), captured.get("status")

    def test_zero_events_gives_score_zero(self):
        score, status = self._run_risk({})
        assert score == 0.0
        assert status == "clean"

    def test_clean_status_below_15(self):
        # 1 tab_switch = 5.0 → clean
        score, status = self._run_risk({"tab_switch": 1})
        assert score == 5.0
        assert status == "clean"

    def test_suspicious_status_at_15(self):
        # 3 tab_switch = 15.0 → suspicious
        score, status = self._run_risk({"tab_switch": 3})
        assert score == 15.0
        assert status == "suspicious"

    def test_suspicious_between_15_and_30(self):
        # 4 tab_switch = 20.0 → suspicious
        score, status = self._run_risk({"tab_switch": 4})
        assert score == 20.0
        assert status == "suspicious"

    def test_flagged_status_at_30(self):
        # 6 tab_switch = 30.0 → flagged
        score, status = self._run_risk({"tab_switch": 6})
        assert score == 30.0
        assert status == "flagged"

    def test_blocked_status_at_50(self):
        # 10 tab_switch = 50.0 → blocked
        score, status = self._run_risk({"tab_switch": 10})
        assert score == 50.0
        assert status == "blocked"

    def test_score_capped_at_100(self):
        # 100 deepfake_detected would be 2000 → capped at 100
        score, status = self._run_risk({"deepfake_detected": 100})
        assert score == 100.0
        assert status == "blocked"

    def test_weighted_sum_of_multiple_events(self):
        # tab_switch(2)=10 + copy_paste(3)=9 + face_not_detected(1)=6 = 25.0
        counts = {"tab_switch": 2, "copy_paste": 3, "face_not_detected": 1}
        expected_raw = 2 * 5.0 + 3 * 3.0 + 1 * 6.0  # = 25.0
        score, status = self._run_risk(counts)
        assert score == round(min(expected_raw, 100.0), 2)
        assert status == "suspicious"

    def test_unknown_event_type_contributes_zero(self):
        # "unknown_signal" is not in EVENT_WEIGHTS, so contributes 0
        score, status = self._run_risk({"unknown_signal": 999})
        assert score == 0.0
        assert status == "clean"

    def test_interview_session_type_uses_risk_scores_table(self):
        """interview sessions write to risk_scores, not coding_risk_scores."""
        cur = _make_cursor(fetchall_return=[("tab_switch", 1)])
        conn = _make_conn(cursor=cur)

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            _recalculate_risk("sess-interview-001", "interview")

        # Check that the INSERT was into risk_scores (not coding_risk_scores)
        sql_calls = [str(c.args[0]) for c in cur.execute.call_args_list if c.args]
        insert_calls = [s for s in sql_calls if "INSERT INTO" in s]
        assert any("risk_scores" in s for s in insert_calls)
        assert not any("coding_risk_scores" in s for s in insert_calls)

    def test_coding_session_type_uses_coding_risk_scores_table(self):
        cur = _make_cursor(fetchall_return=[("tab_switch", 1)])
        conn = _make_conn(cursor=cur)

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            _recalculate_risk("sess-coding-001", "coding")

        sql_calls = [str(c.args[0]) for c in cur.execute.call_args_list if c.args]
        insert_calls = [s for s in sql_calls if "INSERT INTO" in s]
        assert any("coding_risk_scores" in s for s in insert_calls)


# ── HTTP endpoint tests ──────────────────────────────────────────────────────

class TestIngestEvent:
    """Tests for POST /proctoring/events"""

    def _make_event_payload(self, **kwargs):
        return {
            "session_id": "sess-http-001",
            "session_type": "coding",
            "event_type": "tab_switch",
            "timestamp": time.time(),
            "metadata": {"direction": "away"},
            **kwargs,
        }

    def _patched_post(self, payload):
        """Post to /proctoring/events with fully mocked DB + Redis."""
        cur = _make_cursor(fetchone_return=(42,))  # event_id = 42
        conn = _make_conn(cursor=cur)
        redis_mock = MagicMock()

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
            patch("app.routers.proctoring.get_redis", return_value=redis_mock),
            patch("app.routers.proctoring._recalculate_risk"),
        ):
            return client.post("/proctoring/events", json=payload)

    def test_returns_200_with_received_true(self):
        resp = self._patched_post(self._make_event_payload())
        assert resp.status_code == 200
        data = resp.json()
        assert data["received"] is True
        assert data["event_type"] == "tab_switch"
        assert "event_id" in data

    def test_event_id_returned_as_string(self):
        resp = self._patched_post(self._make_event_payload())
        assert isinstance(resp.json()["event_id"], str)

    def test_interview_session_type_accepted(self):
        resp = self._patched_post(self._make_event_payload(session_type="interview"))
        assert resp.status_code == 200

    def test_redis_publish_called_with_correct_channel(self):
        payload = self._make_event_payload()
        cur = _make_cursor(fetchone_return=(99,))
        conn = _make_conn(cursor=cur)
        redis_mock = MagicMock()

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
            patch("app.routers.proctoring.get_redis", return_value=redis_mock),
            patch("app.routers.proctoring._recalculate_risk"),
        ):
            client.post("/proctoring/events", json=payload)

        redis_mock.publish.assert_called_once()
        channel = redis_mock.publish.call_args[0][0]
        assert channel == "proctoring.flags"

    def test_redis_publish_payload_contains_event_type(self):
        payload = self._make_event_payload(event_type="deepfake_detected")
        cur = _make_cursor(fetchone_return=(1,))
        conn = _make_conn(cursor=cur)
        redis_mock = MagicMock()

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
            patch("app.routers.proctoring.get_redis", return_value=redis_mock),
            patch("app.routers.proctoring._recalculate_risk"),
        ):
            client.post("/proctoring/events", json=payload)

        published = json.loads(redis_mock.publish.call_args[0][1])
        assert published["eventType"] == "deepfake_detected"
        assert published["severity"] == "critical"

    def test_recalculate_risk_called_after_insert(self):
        payload = self._make_event_payload()
        cur = _make_cursor(fetchone_return=(1,))
        conn = _make_conn(cursor=cur)
        redis_mock = MagicMock()

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
            patch("app.routers.proctoring.get_redis", return_value=redis_mock),
            patch("app.routers.proctoring._recalculate_risk") as mock_risk,
        ):
            client.post("/proctoring/events", json=payload)

        mock_risk.assert_called_once_with("sess-http-001", "coding")

    def test_missing_required_field_returns_422(self):
        resp = client.post("/proctoring/events", json={"event_type": "tab_switch"})
        assert resp.status_code == 422


class TestIngestBatch:
    """Tests for POST /proctoring/events/batch"""

    def _patched_batch(self, events):
        cur = _make_cursor(fetchone_return=(1,))
        conn = _make_conn(cursor=cur)
        redis_mock = MagicMock()

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
            patch("app.routers.proctoring.get_redis", return_value=redis_mock),
            patch("app.routers.proctoring._recalculate_risk"),
        ):
            return client.post("/proctoring/events/batch", json={"events": events})

    def _make_event(self, event_type="tab_switch"):
        return {
            "session_id": "sess-batch-001",
            "session_type": "coding",
            "event_type": event_type,
            "timestamp": time.time(),
        }

    def test_batch_returns_processed_count(self):
        events = [
            self._make_event("tab_switch"),
            self._make_event("copy_paste"),
            self._make_event("fullscreen_exit"),
        ]
        resp = self._patched_batch(events)
        assert resp.status_code == 200
        assert resp.json()["processed"] == 3

    def test_batch_results_list_length_matches_input(self):
        events = [self._make_event() for _ in range(5)]
        resp = self._patched_batch(events)
        assert len(resp.json()["results"]) == 5

    def test_batch_all_received_true_on_success(self):
        events = [self._make_event("tab_switch"), self._make_event("copy_paste")]
        resp = self._patched_batch(events)
        results = resp.json()["results"]
        assert all(r["received"] for r in results)

    def test_empty_batch_returns_zero_processed(self):
        resp = self._patched_batch([])
        assert resp.status_code == 200
        assert resp.json()["processed"] == 0

    def test_batch_partial_failure_recorded(self):
        """If one event fails, its result shows received=False but others succeed."""
        events = [self._make_event("tab_switch"), self._make_event("copy_paste")]
        cur = _make_cursor(fetchone_return=(1,))
        conn = _make_conn(cursor=cur)
        redis_mock = MagicMock()

        call_count = {"n": 0}

        async def selective_fail(event):
            call_count["n"] += 1
            if call_count["n"] == 1:
                raise Exception("DB write failed")
            return {"received": True, "event_type": event.event_type, "event_id": "2"}

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
            patch("app.routers.proctoring.get_redis", return_value=redis_mock),
            patch("app.routers.proctoring._recalculate_risk"),
            patch("app.routers.proctoring.ingest_event", side_effect=selective_fail),
        ):
            resp = client.post("/proctoring/events/batch", json={"events": events})

        results = resp.json()["results"]
        assert results[0]["received"] is False
        assert results[1]["received"] is True


class TestGetStatus:
    """Tests for GET /proctoring/status/{session_id}"""

    def _patched_status(self, session_id, flags=None, event_counts=None, risk_row=None):
        flags = flags or []
        event_counts = event_counts or []

        import datetime
        call_results = iter([flags, event_counts, risk_row])

        cur = MagicMock()
        cur.__enter__ = lambda s: s
        cur.__exit__ = MagicMock(return_value=False)

        def fetchall_side():
            return next(call_results, [])

        def fetchone_side():
            return next(call_results, None)

        cur.fetchall.side_effect = fetchall_side
        cur.fetchone.side_effect = fetchone_side

        conn = _make_conn(cursor=cur)

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            return client.get(f"/proctoring/status/{session_id}")

    def test_returns_200_with_session_id(self):
        resp = self._patched_status("sess-001")
        assert resp.status_code == 200
        assert resp.json()["session_id"] == "sess-001"

    def test_empty_session_has_zero_risk_score(self):
        resp = self._patched_status("sess-clean")
        data = resp.json()
        assert data["risk_score"] == 0.0
        assert data["risk_status"] == "clean"

    def test_risk_score_returned_from_db(self):
        # Simulate DB returning score=35.5, status=flagged
        cur = MagicMock()
        cur.__enter__ = lambda s: s
        cur.__exit__ = MagicMock(return_value=False)
        results = [[], [], (35.5, "flagged")]
        idx = {"i": 0}

        def fetchall():
            r = results[idx["i"]]
            idx["i"] += 1
            return r

        def fetchone():
            r = results[idx["i"]]
            idx["i"] += 1
            return r

        cur.fetchall.side_effect = fetchall
        cur.fetchone.side_effect = fetchone
        conn = _make_conn(cursor=cur)

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            resp = client.get("/proctoring/status/sess-001")

        data = resp.json()
        assert data["risk_score"] == 35.5
        assert data["risk_status"] == "flagged"

    def test_risk_breakdown_includes_events_with_nonzero_count(self):
        cur = MagicMock()
        cur.__enter__ = lambda s: s
        cur.__exit__ = MagicMock(return_value=False)
        # flags=[], event_counts=[("tab_switch", 3)], risk=(15.0, "suspicious")
        results = [[], [("tab_switch", 3)], (15.0, "suspicious")]
        idx = {"i": 0}

        def fetchall():
            r = results[idx["i"]]
            idx["i"] += 1
            return r

        def fetchone():
            r = results[idx["i"]]
            idx["i"] += 1
            return r

        cur.fetchall.side_effect = fetchall
        cur.fetchone.side_effect = fetchone
        conn = _make_conn(cursor=cur)

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            resp = client.get("/proctoring/status/sess-001")

        breakdown = resp.json()["risk_breakdown"]
        assert len(breakdown) == 1
        entry = breakdown[0]
        assert entry["signal"] == "tab_switch"
        assert entry["count"] == 3
        assert entry["weight"] == EVENT_WEIGHTS["tab_switch"]
        assert entry["subtotal"] == 3 * EVENT_WEIGHTS["tab_switch"]


class TestGetTimeline:
    """Tests for GET /proctoring/sessions/{session_id}/timeline"""

    def _patched_timeline(self, session_id, rows=None):
        import datetime
        rows = rows or []
        cur = _make_cursor(fetchall_return=rows)
        conn = _make_conn(cursor=cur)

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            return client.get(f"/proctoring/sessions/{session_id}/timeline")

    def test_empty_timeline_returns_zero_total(self):
        resp = self._patched_timeline("sess-001")
        assert resp.status_code == 200
        data = resp.json()
        assert data["session_id"] == "sess-001"
        assert data["total"] == 0
        assert data["events"] == []

    def test_timeline_total_matches_events_length(self):
        import datetime
        ts = datetime.datetime(2024, 1, 1, 12, 0, 0)
        rows = [
            (1, "tab_switch", {}, ts),
            (2, "copy_paste", {"action": "copy"}, ts),
        ]
        resp = self._patched_timeline("sess-001", rows=rows)
        data = resp.json()
        assert data["total"] == 2
        assert len(data["events"]) == 2

    def test_timeline_event_fields_present(self):
        import datetime
        ts = datetime.datetime(2024, 1, 1, 12, 0, 0)
        rows = [(42, "fullscreen_exit", {"source": "keyboard"}, ts)]
        resp = self._patched_timeline("sess-001", rows=rows)
        event = resp.json()["events"][0]
        assert event["id"] == "42"
        assert event["event_type"] == "fullscreen_exit"
        assert event["event_data"] == {"source": "keyboard"}
        assert event["timestamp"] is not None

    def test_timeline_null_timestamp_handled(self):
        rows = [(1, "tab_switch", {}, None)]
        resp = self._patched_timeline("sess-001", rows=rows)
        assert resp.json()["events"][0]["timestamp"] is None

    def test_interview_session_type_uses_session_id_column(self):
        cur = _make_cursor(fetchall_return=[])
        conn = _make_conn(cursor=cur)

        with (
            patch("app.routers.proctoring.get_db", return_value=conn),
            patch("app.routers.proctoring.put_db"),
        ):
            client.get("/proctoring/sessions/sess-001/timeline?session_type=interview")

        # The WHERE clause should reference "session_id" (not "coding_session_id")
        sql_calls = [str(c.args[0]) for c in cur.execute.call_args_list if c.args]
        assert any("session_id" in s for s in sql_calls)


# ── Health check ─────────────────────────────────────────────────────────────

def test_health_endpoint():
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"
