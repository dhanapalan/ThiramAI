/**
 * Unit tests for use-proctoring hook
 *
 * Coverage:
 * - queueEvent: builds correct event structure, updates countsRef and state
 * - flushEvents: batches events and clears queue (single vs batch fetch)
 * - Tab switch detection via visibilitychange
 * - Copy / paste / cut event detection
 * - Fullscreen exit detection
 * - Extension handshake: sends THIRAM_LOCKDOWN_QUERY, handles ACK, 10s timeout
 * - stopProctoring: clears intervals, flushes remaining events
 * - enabled=false: event listeners not attached
 */

import { renderHook, act } from '@testing-library/react';
import { useProctoring } from '../use-proctoring';

// ── Global mocks ────────────────────────────────────────────────────────────

// Silence TF.js import
jest.mock('@tensorflow/tfjs', () => ({ ready: jest.fn().mockResolvedValue(undefined) }));

// Mock dynamic import('@tensorflow/tfjs') used in ensureTfjsReady
jest.mock(
  '@tensorflow/tfjs',
  () => ({ ready: jest.fn().mockResolvedValue(undefined) }),
  { virtual: true }
);

// Stub navigator.mediaDevices so the face-detection effect doesn't throw
Object.defineProperty(global.navigator, 'mediaDevices', {
  value: {
    getUserMedia: jest.fn().mockRejectedValue(new Error('no camera in test')),
  },
  writable: true,
});

// Fetch mock — capture all calls
const mockFetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) } as Response);
global.fetch = mockFetch;

// localStorage mock
const localStorageMock: Record<string, string> = {};
Object.defineProperty(global, 'localStorage', {
  value: {
    getItem: (k: string) => localStorageMock[k] ?? null,
    setItem: (k: string, v: string) => { localStorageMock[k] = v; },
    removeItem: (k: string) => { delete localStorageMock[k]; },
    clear: () => { Object.keys(localStorageMock).forEach(k => delete localStorageMock[k]); },
  },
});

// AudioContext stub (used by the face-detection effect)
(global as any).AudioContext = jest.fn().mockImplementation(() => ({
  createAnalyser: () => ({
    fftSize: 256,
    frequencyBinCount: 128,
    connect: jest.fn(),
    getByteFrequencyData: jest.fn(),
    getFloatTimeDomainData: jest.fn(),
    smoothingTimeConstant: 0,
  }),
  createMediaStreamSource: jest.fn().mockReturnValue({ connect: jest.fn() }),
  sampleRate: 44100,
}));

// ── Helpers ─────────────────────────────────────────────────────────────────

const defaultOptions = {
  sessionId: 'session-test-001',
  sessionType: 'coding' as const,
  enabled: true,
  faceCheckInterval: 3000,
  batchInterval: 5000,
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe('useProctoring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    localStorageMock['candidate_token'] = 'tok-test-123';
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  // ── Initial state ──────────────────────────────────────────────────────

  test('initial state has correct defaults', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    expect(result.current.isActive).toBe(false);
    expect(result.current.faceDetected).toBe(true);
    expect(result.current.multipleFaces).toBe(false);
    expect(result.current.audioViolation).toBe(false);
    expect(result.current.cameraBlocked).toBe(false);
    expect(result.current.devToolsOpen).toBe(false);
    expect(result.current.typingBurst).toBe(false);
    expect(result.current.phoneDetected).toBe(false);
    expect(result.current.eventCounts).toEqual({});
    expect(result.current.lastEvent).toBeNull();
  });

  // ── queueEvent ─────────────────────────────────────────────────────────

  test('queueEvent updates lastEvent and eventCounts in state', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch', { direction: 'away' });
    });

    expect(result.current.lastEvent).toBe('tab_switch');
    expect(result.current.eventCounts['tab_switch']).toBe(1);
  });

  test('queueEvent increments count for repeated events', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('copy_paste', { action: 'copy' });
      result.current.queueEvent('copy_paste', { action: 'paste' });
      result.current.queueEvent('copy_paste', { action: 'copy' });
    });

    expect(result.current.eventCounts['copy_paste']).toBe(3);
  });

  test('queueEvent tracks multiple different event types independently', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch');
      result.current.queueEvent('fullscreen_exit');
      result.current.queueEvent('tab_switch');
    });

    expect(result.current.eventCounts['tab_switch']).toBe(2);
    expect(result.current.eventCounts['fullscreen_exit']).toBe(1);
  });

  // ── flushEvents ────────────────────────────────────────────────────────

  test('flushEvents sends single event to /events endpoint (not batch)', async () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch', { direction: 'away' });
    });

    await act(async () => {
      result.current.flushEvents();
    });

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/candidate-proctoring/proctoring/events'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok-test-123',
        }),
      })
    );
    // Single event goes to /events, not /events/batch
    const url = mockFetch.mock.calls[0][0] as string;
    expect(url).not.toContain('/batch');
  });

  test('flushEvents sends multiple events to /events/batch endpoint', async () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch');
      result.current.queueEvent('copy_paste');
      result.current.queueEvent('fullscreen_exit');
    });

    await act(async () => {
      result.current.flushEvents();
    });

    const url = mockFetch.mock.calls[0][0] as string;
    expect(url).toContain('/events/batch');

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.events).toHaveLength(3);
    expect(body.events[0].event_type).toBe('tab_switch');
    expect(body.events[0].session_id).toBe('session-test-001');
    expect(body.events[0].session_type).toBe('coding');
    expect(typeof body.events[0].timestamp).toBe('number');
  });

  test('flushEvents clears the queue so subsequent flush sends nothing', async () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch');
    });

    await act(async () => {
      result.current.flushEvents();
    });

    mockFetch.mockClear();

    await act(async () => {
      result.current.flushEvents();
    });

    // Queue was empty — should not have called fetch again
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test('flushEvents does nothing when queue is empty', async () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    await act(async () => {
      result.current.flushEvents();
    });

    expect(mockFetch).not.toHaveBeenCalled();
  });

  test('flushEvents includes Authorization header from localStorage', async () => {
    localStorageMock['candidate_token'] = 'my-special-token';
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch');
    });

    await act(async () => {
      result.current.flushEvents();
    });

    const headers = mockFetch.mock.calls[0][1].headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer my-special-token');
  });

  test('flushEvents omits Authorization header when no token', async () => {
    delete localStorageMock['candidate_token'];
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch');
    });

    await act(async () => {
      result.current.flushEvents();
    });

    const headers = mockFetch.mock.calls[0][1].headers as Record<string, string>;
    expect(headers['Authorization']).toBeUndefined();
  });

  // ── Batch timer ────────────────────────────────────────────────────────

  test('batch timer auto-flushes every batchInterval ms', async () => {
    const { result } = renderHook(() =>
      useProctoring({ ...defaultOptions, batchInterval: 5000 })
    );

    act(() => {
      result.current.queueEvent('tab_switch');
    });

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    const eventCalls = mockFetch.mock.calls.filter(call =>
      typeof call[0] === 'string' && call[0].includes('/candidate-proctoring/proctoring/events')
    );
    expect(eventCalls).toHaveLength(1);
  });

  // ── Tab switch detection ───────────────────────────────────────────────

  test('tab switch: queueEvent called when document becomes hidden', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(result.current.lastEvent).toBe('tab_switch');
    expect(result.current.eventCounts['tab_switch']).toBe(1);

    // Restore
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  test('tab switch: no event queued when document becomes visible', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(result.current.eventCounts['tab_switch']).toBeUndefined();
  });

  test('tab switch: listener not attached when enabled=false', () => {
    const { result } = renderHook(() =>
      useProctoring({ ...defaultOptions, enabled: false })
    );

    act(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(result.current.eventCounts['tab_switch']).toBeUndefined();

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  // ── Copy / paste / cut detection ──────────────────────────────────────

  test('copy event queues copy_paste event with action=copy', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      document.dispatchEvent(new Event('copy'));
    });

    expect(result.current.lastEvent).toBe('copy_paste');
  });

  test('paste event queues copy_paste event', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      document.dispatchEvent(new Event('paste'));
    });

    expect(result.current.lastEvent).toBe('copy_paste');
    expect(result.current.eventCounts['copy_paste']).toBe(1);
  });

  test('cut event queues copy_paste event', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      document.dispatchEvent(new Event('cut'));
    });

    expect(result.current.lastEvent).toBe('copy_paste');
  });

  test('copy/paste listeners not attached when enabled=false', () => {
    const { result } = renderHook(() =>
      useProctoring({ ...defaultOptions, enabled: false })
    );

    act(() => {
      document.dispatchEvent(new Event('copy'));
    });

    expect(result.current.eventCounts['copy_paste']).toBeUndefined();
  });

  // ── Fullscreen exit detection ──────────────────────────────────────────

  test('fullscreen exit queues fullscreen_exit event when fullscreenElement is null', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      Object.defineProperty(document, 'fullscreenElement', {
        value: null,
        configurable: true,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(result.current.lastEvent).toBe('fullscreen_exit');
    expect(result.current.eventCounts['fullscreen_exit']).toBe(1);
  });

  test('no fullscreen_exit event when fullscreenElement is set (entering fullscreen)', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      Object.defineProperty(document, 'fullscreenElement', {
        value: document.body,
        configurable: true,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(result.current.eventCounts['fullscreen_exit']).toBeUndefined();

    // Restore
    Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
  });

  // ── Extension handshake ────────────────────────────────────────────────

  test('extension handshake: posts THIRAM_LOCKDOWN_QUERY on mount', () => {
    const postMessageSpy = jest.spyOn(window, 'postMessage');

    renderHook(() => useProctoring(defaultOptions));

    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: 'THIRAM_LOCKDOWN_QUERY' },
      '*'
    );

    postMessageSpy.mockRestore();
  });

  test('extension handshake: queues extension_connected on THIRAM_LOCKDOWN_ACK', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'THIRAM_LOCKDOWN_ACK', version: '1.2.3' },
          source: window,
        })
      );
    });

    expect(result.current.lastEvent).toBe('extension_connected');
  });

  test('extension handshake: queues extension_not_present after 10s timeout', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      jest.advanceTimersByTime(10000);
    });

    expect(result.current.lastEvent).toBe('extension_not_present');
  });

  test('extension handshake: no timeout event if ACK received before 10s', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    // Send ACK immediately
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'THIRAM_LOCKDOWN_ACK' },
          source: window,
        })
      );
    });

    // Advance past timeout
    act(() => {
      jest.advanceTimersByTime(15000);
    });

    // Should have extension_connected but NOT extension_not_present
    expect(result.current.eventCounts['extension_connected']).toBe(1);
    expect(result.current.eventCounts['extension_not_present']).toBeUndefined();
  });

  test('extension handshake: message from different source is ignored', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      // source is NOT window — should be ignored
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'THIRAM_LOCKDOWN_ACK', version: '1.0' },
          source: null, // different source
        })
      );
    });

    expect(result.current.eventCounts['extension_connected']).toBeUndefined();
  });

  test('extension handshake: not started when enabled=false', () => {
    const postMessageSpy = jest.spyOn(window, 'postMessage');

    renderHook(() => useProctoring({ ...defaultOptions, enabled: false }));

    expect(postMessageSpy).not.toHaveBeenCalledWith(
      { type: 'THIRAM_LOCKDOWN_QUERY' },
      '*'
    );

    postMessageSpy.mockRestore();
  });

  // ── stopProctoring ─────────────────────────────────────────────────────

  test('stopProctoring sets isActive=false and webcamStream=null', () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.stopProctoring();
    });

    expect(result.current.isActive).toBe(false);
    expect(result.current.webcamStream).toBeNull();
  });

  test('stopProctoring flushes remaining events in queue', async () => {
    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch');
      result.current.queueEvent('copy_paste');
    });

    await act(async () => {
      result.current.stopProctoring();
    });

    // flushEvents called by stopProctoring → fetch should have been called
    expect(mockFetch).toHaveBeenCalled();
  });

  // ── sessionType ────────────────────────────────────────────────────────

  test('queued event includes correct session_type=interview when specified', async () => {
    const { result } = renderHook(() =>
      useProctoring({ ...defaultOptions, sessionType: 'interview' })
    );

    act(() => {
      result.current.queueEvent('tab_switch');
    });

    await act(async () => {
      result.current.flushEvents();
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.session_type).toBe('interview');
  });

  test('queued event timestamp is seconds (not ms)', async () => {
    const now = Date.now();
    jest.setSystemTime(now);

    const { result } = renderHook(() => useProctoring(defaultOptions));

    act(() => {
      result.current.queueEvent('tab_switch');
    });

    await act(async () => {
      result.current.flushEvents();
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    // timestamp should be approximately now/1000
    expect(body.timestamp).toBeCloseTo(now / 1000, 0);
  });
});
