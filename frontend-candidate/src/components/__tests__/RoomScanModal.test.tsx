/**
 * Tests for RoomScanModal component
 */
import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { RoomScanModal } from '../room-scan/RoomScanModal';
import { RoomScanState, ScanResult } from '@/hooks/use-room-scan';

// ── Mocks ──────────────────────────────────────────────────────────────────

// Mock the hook entirely so component tests focus on rendering/interaction
const mockStartScan = jest.fn();
const mockStopScan = jest.fn();
const mockUploadScan = jest.fn();
const mockRetake = jest.fn();
const mockSkipScan = jest.fn();
const mockInitSetup = jest.fn();

const defaultHookState: RoomScanState = {
  phase: 'setup',
  countdown: 60,
  coveragePercent: 0,
  detectedObjects: [],
  result: null,
  error: null,
  previewUrl: null,
};

let mockHookState = { ...defaultHookState };

jest.mock('@/hooks/use-room-scan', () => ({
  useRoomScan: jest.fn(() => ({
    state: mockHookState,
    startScan: mockStartScan,
    stopScan: mockStopScan,
    uploadScan: mockUploadScan,
    retake: mockRetake,
    skipScan: mockSkipScan,
    initSetup: mockInitSetup,
  })),
}));

// ── Helpers ────────────────────────────────────────────────────────────────

function makeStream(): MediaStream {
  return { getTracks: () => [], active: true } as unknown as MediaStream;
}

const defaultProps = {
  sessionId: 'session-001',
  apiToken: 'tok-abc',
  apiBase: 'http://localhost:4000/api',
  webcamStream: makeStream(),
  required: true,
  onComplete: jest.fn(),
  onSkip: jest.fn(),
};

function renderModal(overrides: Partial<typeof defaultProps> = {}) {
  return render(<RoomScanModal {...defaultProps} {...overrides} />);
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('RoomScanModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHookState = { ...defaultHookState };
  });

  test('renders setup phase instructions by default', () => {
    renderModal();
    expect(screen.getByText('360° Room Scan')).toBeInTheDocument();
    expect(screen.getByText(/Pan your camera slowly/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Begin Scan/i })).toBeInTheDocument();
  });

  test('"Begin Scan" button calls startScan()', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Begin Scan/i }));
    expect(mockStartScan).toHaveBeenCalledWith(defaultProps.webcamStream);
  });

  test('"Begin Scan" button disabled when webcamStream is null', () => {
    renderModal({ webcamStream: null });
    const btn = screen.getByRole('button', { name: /Camera not ready/i });
    expect(btn).toBeDisabled();
  });

  test('shows timer during scanning phase', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'scanning',
      countdown: 45,
    };
    renderModal();
    expect(screen.getByText(/0:45 remaining/i)).toBeInTheDocument();
  });

  test('shows coverage percentage during scanning phase', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'scanning',
      coveragePercent: 42,
      countdown: 30,
    };
    renderModal();
    // ScanProgress renders the percent in center
    expect(screen.getByText('42%')).toBeInTheDocument();
  });

  test('shows detected objects during scanning', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'scanning',
      countdown: 30,
      detectedObjects: ['person', 'cell phone'],
    };
    renderModal();
    expect(screen.getByText('person')).toBeInTheDocument();
    expect(screen.getByText('cell phone')).toBeInTheDocument();
  });

  test('shows processing spinner', () => {
    mockHookState = { ...defaultHookState, phase: 'processing' };
    renderModal();
    expect(screen.getByText(/Analyzing your environment/i)).toBeInTheDocument();
  });

  test('shows uploading state', () => {
    mockHookState = { ...defaultHookState, phase: 'uploading' };
    renderModal();
    expect(screen.getByText(/Uploading scan/i)).toBeInTheDocument();
  });

  test('shows approval UI when approved', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'approved',
      result: {
        approved: true,
        coveragePercent: 85,
        duration: 42,
        detectedObjects: [],
        flags: [],
        recordingId: 'rec-001',
      },
    };
    renderModal();
    expect(screen.getByText('Room scan approved')).toBeInTheDocument();
    expect(screen.getByText('85%')).toBeInTheDocument();
    expect(screen.getByText('42s')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue to Interview/i })).toBeInTheDocument();
  });

  test('"Continue to Interview" calls onComplete', () => {
    const onComplete = jest.fn();
    const mockResult: ScanResult = {
      approved: true,
      coveragePercent: 85,
      duration: 42,
      detectedObjects: [],
      flags: [],
    };
    mockHookState = {
      ...defaultHookState,
      phase: 'approved',
      result: mockResult,
    };
    renderModal({ onComplete });
    fireEvent.click(screen.getByRole('button', { name: /Continue to Interview/i }));
    expect(onComplete).toHaveBeenCalledWith(mockResult);
  });

  test('shows flags when flagged', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'flagged',
      result: {
        approved: false,
        coveragePercent: 30,
        duration: 20,
        detectedObjects: ['cell phone'],
        flags: ['Phone detected', 'Insufficient coverage (pan more slowly)'],
      },
    };
    renderModal();
    expect(screen.getByText('Scan flagged')).toBeInTheDocument();
    expect(screen.getByText('Phone detected')).toBeInTheDocument();
    expect(screen.getByText(/Insufficient coverage/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retake Scan/i })).toBeInTheDocument();
  });

  test('"Retake Scan" button calls retake()', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'flagged',
      result: {
        approved: false,
        coveragePercent: 30,
        duration: 20,
        detectedObjects: [],
        flags: ['Scan too short'],
      },
    };
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Retake Scan/i }));
    expect(mockRetake).toHaveBeenCalled();
  });

  test('Skip button visible and works when required=false', () => {
    const onSkip = jest.fn();
    renderModal({ required: false, onSkip });
    const skipBtn = screen.getByRole('button', { name: /Skip/i });
    expect(skipBtn).toBeInTheDocument();
    fireEvent.click(skipBtn);
    expect(mockSkipScan).toHaveBeenCalled();
    expect(onSkip).toHaveBeenCalled();
  });

  test('Skip button NOT visible when required=true', () => {
    renderModal({ required: true });
    expect(screen.queryByRole('button', { name: /^Skip$/i })).toBeNull();
  });

  test('shows error message in failed phase', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'failed',
      error: 'Upload timed out',
    };
    renderModal();
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('Upload timed out')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try Again/i })).toBeInTheDocument();
  });

  test('"Try Again" button in failed phase calls retake()', () => {
    mockHookState = {
      ...defaultHookState,
      phase: 'failed',
      error: 'Network error',
    };
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Try Again/i }));
    expect(mockRetake).toHaveBeenCalled();
  });
});
