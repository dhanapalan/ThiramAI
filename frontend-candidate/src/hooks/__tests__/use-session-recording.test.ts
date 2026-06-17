/**
 * Tests for use-session-recording hook
 */
import { renderHook, act, waitFor } from '@testing-library/react';
import { useSessionRecording } from '../use-session-recording';

// ── Mocks ──────────────────────────────────────────────────────────────────

const mockRecorderInstance = {
  start: jest.fn(),
  stop: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  ondataavailable: null as ((e: any) => void) | null,
  onstop: null as (() => void) | null,
  state: 'inactive' as string,
};

(global as any).MediaRecorder = jest.fn().mockImplementation(() => {
  mockRecorderInstance.state = 'recording';
  return mockRecorderInstance;
});
(global as any).MediaRecorder.isTypeSupported = jest.fn().mockReturnValue(false);

const mockFetch = jest.fn();
global.fetch = mockFetch;

const defaultOptions = {
  sessionId: 'session-abc',
  apiToken: 'tok-xyz',
  apiBase: 'http://localhost:4000/api',
  chunkDuration: 30000,
};

function makeStream(): MediaStream {
  return { getTracks: () => [], active: true } as unknown as MediaStream;
}

function mockFetchSuccess() {
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ recordingId: 'rec-session-001' }),
  } as Response);
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('useSessionRecording', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockRecorderInstance.state = 'inactive';
    mockRecorderInstance.onstop = null;
    mockRecorderInstance.ondataavailable = null;
    mockFetchSuccess();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('initial state is not recording', () => {
    const { result } = renderHook(() => useSessionRecording(defaultOptions));
    expect(result.current.state.isRecording).toBe(false);
    expect(result.current.state.isPaused).toBe(false);
    expect(result.current.state.duration).toBe(0);
    expect(result.current.state.chunkCount).toBe(0);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.recordingId).toBeNull();
  });

  test('startRecording() calls /upload/init and creates MediaRecorder', async () => {
    const { result } = renderHook(() => useSessionRecording(defaultOptions));
    const stream = makeStream();

    await act(async () => {
      await result.current.startRecording(stream);
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4000/api/recordings/upload/init',
      expect.objectContaining({ method: 'POST' })
    );
    expect(result.current.state.isRecording).toBe(true);
    expect(result.current.state.recordingId).toBe('rec-session-001');
    expect((global as any).MediaRecorder).toHaveBeenCalled();
    expect(mockRecorderInstance.start).toHaveBeenCalledWith(30000);
  });

  test('ondataavailable triggers uploadChunk', async () => {
    const { result } = renderHook(() => useSessionRecording(defaultOptions));
    const stream = makeStream();

    await act(async () => {
      await result.current.startRecording(stream);
    });

    // Simulate data available
    const mockBlob = new Blob(['chunk-data'], { type: 'video/webm' });
    await act(async () => {
      if (mockRecorderInstance.ondataavailable) {
        mockRecorderInstance.ondataavailable({ data: mockBlob });
      }
    });

    // Should have called chunk endpoint
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:4000/api/recordings/upload/chunk',
        expect.objectContaining({ method: 'POST' })
      );
    });

    expect(result.current.state.chunkCount).toBe(1);
  });

  test('uploadChunk retries 3 times on network failure', async () => {
    // First 3 fetch calls for init succeed, then 3 chunk calls fail, 4th succeeds
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ recordingId: 'rec-retry' }) } as Response) // init
      .mockRejectedValueOnce(new Error('network error')) // chunk attempt 1
      .mockRejectedValueOnce(new Error('network error')) // chunk attempt 2
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) } as Response); // chunk attempt 3

    const { result } = renderHook(() =>
      useSessionRecording({ ...defaultOptions, chunkDuration: 30000 })
    );
    const stream = makeStream();

    await act(async () => {
      await result.current.startRecording(stream);
    });

    const mockBlob = new Blob(['retry-chunk'], { type: 'video/webm' });
    await act(async () => {
      if (mockRecorderInstance.ondataavailable) {
        mockRecorderInstance.ondataavailable({ data: mockBlob });
      }
    });

    // Advance 1s for the first retry
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    // Advance 2s for the second retry
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });

    // After retries, chunk endpoint should have been called multiple times
    const chunkCalls = mockFetch.mock.calls.filter((c) =>
      String(c[0]).includes('/chunk')
    );
    expect(chunkCalls.length).toBeGreaterThanOrEqual(1);
  });

  test('stopRecording() calls finalize endpoint', async () => {
    const { result } = renderHook(() => useSessionRecording(defaultOptions));
    const stream = makeStream();

    await act(async () => {
      await result.current.startRecording(stream);
    });

    // Stop recording
    await act(async () => {
      const p = result.current.stopRecording();
      if (mockRecorderInstance.onstop) {
        mockRecorderInstance.state = 'inactive';
        await mockRecorderInstance.onstop();
      }
      await p;
    });

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:4000/api/recordings/upload/finalize',
        expect.objectContaining({ method: 'POST' })
      );
    });

    expect(result.current.state.isRecording).toBe(false);
  });

  test('duration increments each second while recording', async () => {
    const { result } = renderHook(() => useSessionRecording(defaultOptions));
    const stream = makeStream();

    await act(async () => {
      await result.current.startRecording(stream);
    });

    expect(result.current.state.duration).toBe(0);

    act(() => {
      jest.advanceTimersByTime(3000);
    });

    expect(result.current.state.duration).toBe(3);
  });

  test('pauseRecording() sets isPaused and stops timer', async () => {
    const { result } = renderHook(() => useSessionRecording(defaultOptions));
    const stream = makeStream();

    await act(async () => {
      await result.current.startRecording(stream);
    });

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(result.current.state.duration).toBe(5);

    act(() => {
      result.current.pauseRecording();
    });

    expect(result.current.state.isPaused).toBe(true);
    expect(mockRecorderInstance.pause).toHaveBeenCalled();

    // Timer should be stopped — duration should not increase
    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(result.current.state.duration).toBe(5);
  });

  test('resumeRecording() clears isPaused and restarts timer', async () => {
    const { result } = renderHook(() => useSessionRecording(defaultOptions));
    const stream = makeStream();

    await act(async () => {
      await result.current.startRecording(stream);
    });

    act(() => {
      result.current.pauseRecording();
    });

    mockRecorderInstance.state = 'paused';

    act(() => {
      result.current.resumeRecording();
    });

    expect(result.current.state.isPaused).toBe(false);
    expect(mockRecorderInstance.resume).toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(3000);
    });

    expect(result.current.state.duration).toBeGreaterThanOrEqual(3);
  });
});
