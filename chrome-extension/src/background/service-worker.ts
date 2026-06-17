// Thiram Interview Lockdown — Background Service Worker (MV3)

interface LockdownSession {
  sessionId: string;
  roomId: string;
  apiBase: string;
  token: string;
  lockedTabId: number;
  startedAt: number;
}

interface Violation {
  type: string;
  timestamp: number;
  detail?: string;
}

let session: LockdownSession | null = null;
const violations: Violation[] = [];

// ── Session management ──────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'THIRAM_LOCKDOWN_START') {
    session = {
      sessionId: msg.sessionId,
      roomId: msg.roomId,
      apiBase: msg.apiBase,
      token: msg.token,
      lockedTabId: msg.tabId,
      startedAt: Date.now(),
    };
    chrome.storage.session.set({ thiramSession: session });
    chrome.alarms.create('flush-violations', { periodInMinutes: 0.5 });
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'THIRAM_LOCKDOWN_STOP') {
    flushViolations().then(() => {
      session = null;
      violations.length = 0;
      chrome.alarms.clear('flush-violations');
      chrome.storage.session.remove('thiramSession');
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === 'THIRAM_LOCKDOWN_QUERY') {
    sendResponse({ active: !!session, version: chrome.runtime.getManifest().version });
    return true;
  }

  if (msg.type === 'THIRAM_VIOLATION') {
    recordViolation(msg.violationType, msg.detail);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'THIRAM_LOCKDOWN_ACK') {
    // Content script acknowledged — forward to the interview tab
    if (session?.lockedTabId) {
      chrome.tabs.sendMessage(session.lockedTabId, msg).catch(() => {});
    }
    sendResponse({ ok: true });
    return true;
  }
});

function recordViolation(type: string, detail?: string) {
  violations.push({ type, timestamp: Date.now(), detail });
}

async function flushViolations(): Promise<void> {
  if (!session || violations.length === 0) return;
  const batch = violations.splice(0, violations.length);
  try {
    await fetch(`${session.apiBase}/candidate-proctoring/events/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        sessionId: session.sessionId,
        events: batch.map((v) => ({
          eventType: v.type,
          timestamp: new Date(v.timestamp).toISOString(),
          metadata: { detail: v.detail, source: 'chrome_extension' },
        })),
      }),
    });
  } catch {
    // Put violations back if flush failed
    violations.unshift(...batch);
  }
}

// ── Alarm: periodic flush ───────────────────────────────────────────────────
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'flush-violations') {
    flushViolations().catch(() => {});
  }
});

// ── Tab monitoring ──────────────────────────────────────────────────────────
chrome.tabs.onActivated.addListener(({ tabId }) => {
  if (!session) return;
  if (tabId !== session.lockedTabId) {
    recordViolation('tab_switch', `switched to tab ${tabId}`);
    // Refocus the interview tab
    chrome.tabs.update(session.lockedTabId, { active: true }).catch(() => {});
  }
});

chrome.tabs.onCreated.addListener((tab) => {
  if (!session) return;
  recordViolation('new_tab', `new tab ${tab.id}`);
  // Close new tabs immediately
  if (tab.id) {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (!session) return;
  if (tabId === session.lockedTabId) {
    recordViolation('interview_tab_closed', 'Interview tab was closed');
    session = null;
    chrome.storage.session.remove('thiramSession');
    chrome.alarms.clear('flush-violations');
  }
});

// Restore session on service worker restart
chrome.storage.session.get('thiramSession', (data) => {
  if (data.thiramSession) {
    session = data.thiramSession as LockdownSession;
  }
});

// Forward THIRAM_LOCKDOWN_QUERY from page scripts
chrome.runtime.onMessageExternal.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'THIRAM_LOCKDOWN_QUERY') {
    sendResponse({ active: !!session, version: chrome.runtime.getManifest().version });
    return true;
  }
});
