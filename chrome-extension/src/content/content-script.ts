// Thiram Interview Lockdown — Content Script

interface Config {
  enabled: boolean;
  sessionId: string;
}

let config: Config = { enabled: false, sessionId: '' };

// ── Listen for activation from page ────────────────────────────────────────
window.addEventListener('message', (e) => {
  if (e.source !== window) return;
  const msg = e.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'THIRAM_LOCKDOWN_QUERY') {
    // Reply with extension presence
    window.postMessage({ type: 'THIRAM_LOCKDOWN_ACK', version: getVersion() }, '*');
    return;
  }

  if (msg.type === 'THIRAM_LOCKDOWN_START') {
    config = { enabled: true, sessionId: msg.sessionId };
    chrome.runtime.sendMessage(msg);
    installGuards();
    return;
  }

  if (msg.type === 'THIRAM_LOCKDOWN_STOP') {
    config = { enabled: false, sessionId: '' };
    chrome.runtime.sendMessage(msg);
    removeGuards();
    return;
  }
});

function getVersion(): string {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return 'unknown';
  }
}

// ── Keyboard blocking ───────────────────────────────────────────────────────
const BLOCKED_COMBOS: Array<{ ctrl?: boolean; meta?: boolean; key: string }> = [
  { ctrl: true, key: 'Tab' },
  { ctrl: true, key: 'w' },
  { ctrl: true, key: 'n' },
  { ctrl: true, key: 't' },
  { ctrl: true, key: 'c' },
  { ctrl: true, key: 'v' },
  { ctrl: true, key: 'x' },
  { ctrl: true, key: 'a' },
  { ctrl: true, key: 'u' }, // view source
  { ctrl: true, key: 'p' }, // print
  { key: 'F12' },
  { key: 'F5' },
  { key: 'F11' },
];

function isBlocked(e: KeyboardEvent): boolean {
  if (!config.enabled) return false;
  return BLOCKED_COMBOS.some((combo) => {
    const ctrlMatch = combo.ctrl === undefined || e.ctrlKey === combo.ctrl;
    const metaMatch = combo.meta === undefined || e.metaKey === combo.meta;
    return ctrlMatch && metaMatch && e.key === combo.key;
  });
}

function onKeydown(e: KeyboardEvent) {
  if (isBlocked(e)) {
    e.preventDefault();
    e.stopPropagation();
    reportViolation('blocked_key', e.key + (e.ctrlKey ? '+Ctrl' : ''));
  }
}

// ── Copy/paste blocking ─────────────────────────────────────────────────────
function onCopy(e: ClipboardEvent) {
  if (!config.enabled) return;
  e.preventDefault();
  reportViolation('copy_attempt', '');
}

function onPaste(e: ClipboardEvent) {
  if (!config.enabled) return;
  e.preventDefault();
  reportViolation('paste_attempt', '');
}

// ── Visibility change detection ─────────────────────────────────────────────
function onVisibilityChange() {
  if (!config.enabled) return;
  if (document.visibilityState === 'hidden') {
    reportViolation('tab_hidden', '');
  }
}

// ── Context menu blocking ───────────────────────────────────────────────────
function onContextMenu(e: MouseEvent) {
  if (!config.enabled) return;
  e.preventDefault();
}

// ── window.open override ────────────────────────────────────────────────────
const originalOpen = window.open.bind(window);
(window as any).open = function (...args: any[]) {
  if (config.enabled) {
    reportViolation('window_open_attempt', String(args[0]));
    return null;
  }
  return originalOpen(...args);
};

// ── DevTools detection ──────────────────────────────────────────────────────
let devtoolsCheckInterval: ReturnType<typeof setInterval> | null = null;

function startDevToolsDetection() {
  const threshold = 160;
  devtoolsCheckInterval = setInterval(() => {
    if (!config.enabled) return;
    if (
      window.outerHeight - window.innerHeight > threshold ||
      window.outerWidth - window.innerWidth > threshold
    ) {
      reportViolation('devtools_open', `diff h:${window.outerHeight - window.innerHeight} w:${window.outerWidth - window.innerWidth}`);
    }
  }, 3000);
}

function stopDevToolsDetection() {
  if (devtoolsCheckInterval) {
    clearInterval(devtoolsCheckInterval);
    devtoolsCheckInterval = null;
  }
}

// ── Fullscreen enforcement ──────────────────────────────────────────────────
function onFullscreenChange() {
  if (!config.enabled) return;
  if (!document.fullscreenElement) {
    reportViolation('fullscreen_exit', '');
    // Attempt to re-enter fullscreen
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
}

function installGuards() {
  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('copy', onCopy, true);
  document.addEventListener('paste', onPaste, true);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  startDevToolsDetection();
}

function removeGuards() {
  document.removeEventListener('keydown', onKeydown, true);
  document.removeEventListener('copy', onCopy, true);
  document.removeEventListener('paste', onPaste, true);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  document.removeEventListener('contextmenu', onContextMenu, true);
  document.removeEventListener('fullscreenchange', onFullscreenChange);
  stopDevToolsDetection();
}

function reportViolation(type: string, detail: string) {
  chrome.runtime.sendMessage({
    type: 'THIRAM_VIOLATION',
    violationType: type,
    detail,
    sessionId: config.sessionId,
  }).catch(() => {});
}
