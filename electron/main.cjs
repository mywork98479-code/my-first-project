const { app, BrowserWindow, Tray, Menu, nativeImage, screen, session, globalShortcut, ipcMain } = require('electron');
const crypto = require('node:crypto');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const http = require('node:http');

const SATHI_API_TOKEN = process.env.SATHI_API_TOKEN || crypto.randomBytes(24).toString('hex');
process.env.SATHI_API_TOKEN = SATHI_API_TOKEN;

let win = null;
let tray = null;
let serverProc = null;
let serverPort = Number(process.env.PORT || 0);

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

function createOrbIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - 7.5;
      const dy = y - 7.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const idx = (y * size + x) * 4;
      if (dist <= 6.8) {
        buf[idx] = 124;
        buf[idx + 1] = 92;
        buf[idx + 2] = 255;
        buf[idx + 3] = 255;
      } else {
        buf[idx + 3] = 0;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function waitForServer(url, retries = 45) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (left <= 0) return reject(new Error('Server did not start in time'));
          setTimeout(() => attempt(left - 1), 200);
        });
    };
    attempt(retries);
  });
}

function startBackend(port) {
  const rootDir = path.join(__dirname, '..');
  const releaseBin = path.join(rootDir, 'target', 'release', process.platform === 'win32' ? 'sathi-ai-server.exe' : 'sathi-ai-server');
  const debugBin = path.join(rootDir, 'target', 'debug', process.platform === 'win32' ? 'sathi-ai-server.exe' : 'sathi-ai-server');
  const env = { ...process.env, SATHI_API_TOKEN, SATHI_PORT: String(port), PORT: String(port) };

  if (fs.existsSync(releaseBin)) {
    serverProc = spawn(releaseBin, [], { cwd: rootDir, env, stdio: 'ignore' });
  } else if (fs.existsSync(debugBin)) {
    serverProc = spawn(debugBin, [], { cwd: rootDir, env, stdio: 'ignore' });
  } else {
    serverProc = spawn('cargo', ['run', '--bin', 'sathi-ai-server'], { cwd: rootDir, env, stdio: 'ignore' });
  }
}

async function createWindow() {
  if (!serverPort) {
    serverPort = await findFreePort();
  }
  startBackend(serverPort);

  const icon = createOrbIcon();
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().workAreaSize;
  const winW = Math.min(1060, Math.max(820, screenW - 80));
  const winH = Math.min(720, Math.max(580, screenH - 80));

  win = new BrowserWindow({
    width: winW,
    height: winH,
    x: Math.max(0, Math.round((screenW - winW) / 2)),
    y: Math.max(0, Math.round((screenH - winH) / 2)),
    minWidth: 720,
    minHeight: 560,
    frame: true,
    transparent: false,
    alwaysOnTop: false,
    resizable: true,
    hasShadow: true,
    backgroundColor: '#030b18',
    icon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  win.maximize();
  await win.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(
        '<html><body style="margin:0;background:#030b18;color:#7dd3fc;display:flex;align-items:center;justify-content:center;height:100vh;font-family:Segoe UI,sans-serif"><div><h2>Sathi AI starting...</h2><p>Connecting to local backend...</p></div></body></html>'
      )
  );
  try {
    await waitForServer(`http://127.0.0.1:${serverPort}/api/health`, 120);
    await win.loadURL(`http://127.0.0.1:${serverPort}`);
  } catch (err) {
    await win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          `<html><body style="margin:0;background:#030b18;color:#fca5a5;padding:40px;font-family:Segoe UI,sans-serif"><h2>Backend failed to start on port ${serverPort}</h2><pre>${String(err)}</pre></body></html>`
        )
    );
  }

  win.on('close', (e) => {
    if (!app.isQuiting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function createTray() {
  const icon = createOrbIcon();
  tray = new Tray(icon);
  tray.setToolTip('Sathi AI');

  const toggleWindow = () => {
    if (!win) return;
    if (win.isVisible()) {
      win.hide();
    } else {
      win.show();
      win.focus();
    }
  };

  const menu = Menu.buildFromTemplate([
    { label: 'Show / Hide Sathi AI (Ctrl+Shift+Space)', click: toggleWindow },
    {
      label: 'Mute Audio / Voice',
      type: 'checkbox',
      checked: false,
      click: (item) => {
        if (win) win.webContents.setAudioMuted(item.checked);
      },
    },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: true,
      click: (item) => {
        if (win) win.setAlwaysOnTop(item.checked);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Sathi AI',
      click: () => {
        app.isQuiting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', toggleWindow);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (!win.isVisible()) win.show();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(['media', 'microphone', 'audioCapture'].includes(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
      return ['media', 'microphone', 'audioCapture'].includes(permission);
    });
    await createWindow();
    createTray();

    ipcMain.on('sathi:window-minimize', () => {
      const target = BrowserWindow.getFocusedWindow() || win;
      if (target && !target.isDestroyed()) target.minimize();
    });
    ipcMain.on('sathi:window-maximize', () => {
      const target = BrowserWindow.getFocusedWindow() || win;
      if (!target || target.isDestroyed()) return;
      if (target.isMaximized()) target.unmaximize();
      else target.maximize();
    });
    ipcMain.on('sathi:window-close', () => {
      app.isQuiting = true;
      if (serverProc && !serverProc.killed) {
        try { serverProc.kill(); } catch {}
      }
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
      app.quit();
    });
    globalShortcut.register('CommandOrControl+Shift+Space', () => {
      if (!win) return;
      if (win.isVisible()) win.hide();
      else {
        win.show();
        win.focus();
      }
    });
  });
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  app.isQuiting = true;
  if (serverProc && !serverProc.killed) {
    serverProc.kill();
  }
});
