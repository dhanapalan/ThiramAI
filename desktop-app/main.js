const { app, BrowserWindow, globalShortcut, screen, ipcMain } = require('electron');
const path = require('path');
const exec = require('child_process').exec;

let mainWindow = null;

// Enforce single instance lock for custom protocol handling
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (event, commandLine) => {
    // Someone tried to run a second instance, we should focus our window.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    
    // Find the custom link in the command line argument
    const deepLink = commandLine.find(arg => arg.startsWith('hiringapp://'));
    if (deepLink) {
      handleDeepLink(deepLink);
    }
  });

  // Register custom protocol
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('hiringapp', process.execPath, [path.resolve(process.argv[1])]);
    }
  } else {
    app.setAsDefaultProtocolClient('hiringapp');
  }

  app.on('ready', () => {
    // Check if we received deep link args on launch
    const args = process.argv;
    const deepLink = args.find(arg => arg.startsWith('hiringapp://'));
    if (deepLink) {
      handleDeepLink(deepLink);
    } else {
      createWindow('http://localhost:3000/login');
    }
  });
}

function handleDeepLink(linkStr) {
  try {
    const parsed = new URL(linkStr);
    const roomId = parsed.searchParams.get('roomId');
    const token = parsed.searchParams.get('token');
    
    if (!roomId) return;
    
    const finalUrl = `http://localhost:3000/interviews/${roomId}?token=${token || ''}&desktop=true`;
    if (mainWindow) {
      mainWindow.loadURL(finalUrl);
    } else {
      createWindow(finalUrl);
    }
  } catch (err) {
    console.error('Failed to parse deep link:', err);
  }
}

function createWindow(targetUrl) {
  // Prevent multi-monitor setups if checked (can be enabled depending on requirements)
  const displays = screen.getAllDisplays();
  console.log(`Displays detected: ${displays.length}`);

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    fullscreen: true,       // Secure full-screen
    alwaysOnTop: true,      // Secure overlay
    kiosk: true,            // Suppress secondary OS keys
    frame: false,           // Frameless window
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadURL(targetUrl);

  // Suppress common OS-level window switching shortcuts
  globalShortcut.register('Alt+Tab', () => {
    console.log('Blocked Alt+Tab shortcut.');
  });
  globalShortcut.register('CommandOrControl+Tab', () => {
    console.log('Blocked Command/Control+Tab shortcut.');
  });
  globalShortcut.register('Escape', () => {
    console.log('Blocked Escape shortcut.');
  });

  mainWindow.on('blur', () => {
    // Notify the renderer that the secure window lost focus
    if (mainWindow && mainWindow.webContents) {
      mainWindow.webContents.send('window-focus-changed', false);
    }
  });

  mainWindow.on('focus', () => {
    if (mainWindow && mainWindow.webContents) {
      mainWindow.webContents.send('window-focus-changed', true);
    }
  });
}

// scan running background processes on host OS
ipcMain.handle('scan-processes', async () => {
  return new Promise((resolve) => {
    const cmd = process.platform === 'win32' ? 'tasklist' : 'ps -ax';
    exec(cmd, (err, stdout) => {
      if (err) return resolve([]);
      
      const blacklist = ['discord', 'zoom', 'teams', 'slack', 'obs64', 'anydesk', 'teamviewer', 'skype'];
      const found = [];
      const output = stdout.toLowerCase();
      
      blacklist.forEach(app => {
        if (output.includes(app)) {
          found.push(app);
        }
      });
      resolve(found);
    });
  });
});

// get displays API for multi-monitor checks
ipcMain.handle('get-displays', async () => {
  const displays = screen.getAllDisplays();
  return displays.map(d => ({
    id: d.id,
    bounds: d.bounds
  }));
});

// Handle custom protocol on macOS
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
