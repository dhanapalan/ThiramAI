chrome.runtime.sendMessage({ type: 'THIRAM_LOCKDOWN_QUERY' }, (response) => {
  const dot = document.getElementById('dot')!;
  const label = document.getElementById('statusLabel')!;
  const meta = document.getElementById('meta')!;
  const info = document.getElementById('info')!;
  const version = document.getElementById('version')!;

  const manifest = chrome.runtime.getManifest();
  version.textContent = `v${manifest.version}`;

  if (chrome.runtime.lastError || !response) {
    label.textContent = 'Extension error';
    info.textContent = 'Could not communicate with background service worker.';
    return;
  }

  if (response.active) {
    dot.classList.add('active');
    label.textContent = 'Lockdown Active';
    meta.textContent = 'Interview in progress';
    info.textContent = 'Browser lockdown is enforced. Tab switching, new tabs, copy/paste, and DevTools are blocked for the duration of this interview.';
  } else {
    dot.classList.add('inactive');
    label.textContent = 'Standby';
    meta.textContent = 'No active interview session';
    info.textContent = 'This extension will automatically activate when you enter a Thiram interview room. No action needed.';
  }
});
