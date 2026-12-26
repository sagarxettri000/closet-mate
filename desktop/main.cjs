const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const PORT_START = 3737;
const PORT_END = 3760;
const APP_NAME = 'Closet Mate';

let mainWindow = null;
let serverProcess = null;
let serverPort = PORT_START;
let quitting = false;

function serverDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'server');
  }
  return path.join(__dirname, '..', 'desktop-stage', 'server');
}

function nodeBinary() {
  if (app.isPackaged) {
    return path.join(
      process.resourcesPath,
      'node',
      process.platform === 'win32' ? 'node.exe' : 'node',
    );
  }
  if (process.env.CLOSET_MATE_NODE) {
    return process.env.CLOSET_MATE_NODE;
  }
  return process.execPath;
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function pickPort() {
  for (let port = PORT_START; port < PORT_END; port += 1) {
    if (await isPortFree(port)) {
      return port;
    }
  }
  throw new Error(`No free port found between ${PORT_START} and ${PORT_END}`);
}

function isServerReady(port) {
  return new Promise((resolve) => {
    const request = http.get(
      { host: '127.0.0.1', port, path: '/wardrobe', timeout: 1500 },
      (response) => {
        response.resume();
        resolve(response.statusCode >= 200 && response.statusCode < 400);
      },
    );
    request.on('error', () => resolve(false));
    request.on('timeout', () => {
      request.destroy();
      resolve(false);
    });
  });
}

function waitForServer(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = async () => {
      if (quitting) {
        return reject(new Error('App is closing.'));
      }
      if (await isServerReady(port)) {
        return resolve();
      }
      if (Date.now() - started > timeoutMs) {
        return reject(new Error('The Closet Mate server did not start in time.'));
      }
      setTimeout(check, 300);
    };
    check();
  });
}

async function startServer() {
  serverPort = await pickPort();
  const dir = serverDir();
  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const serverEntry = path.join(dir, 'dist', 'main.js');
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Server files are missing: ${serverEntry}`);
  }

  const env = {
    ...process.env,
    NODE_ENV: 'production',
    APP_NAME,
    PORT: String(serverPort),
    DATA_PATH: dataDir,
    DATABASE_TYPE: 'sqlite',
    DATABASE_SCHEMA: path.join(dataDir, 'sqlite3.db'),
    FILE_STORAGE_TYPE: 'local',
    AUTH_ENABLED: 'false',
    PWA_ENABLED: 'false',
    NODE_OPTIONS: '',
  };
  if (!app.isPackaged) {
    env.ELECTRON_RUN_AS_NODE = '1';
  }

  serverProcess = spawn(nodeBinary(), [serverEntry], {
    cwd: dir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let lastError = '';
  serverProcess.stdout.on('data', (chunk) => {
    lastError = (lastError + chunk.toString()).slice(-4000);
  });
  serverProcess.stderr.on('data', (chunk) => {
    lastError = (lastError + chunk.toString()).slice(-4000);
  });
  serverProcess.on('exit', (code) => {
    serverProcess = null;
    if (!quitting) {
      dialog.showErrorBox(
        `${APP_NAME} stopped`,
        `The local server stopped unexpectedly (code ${code ?? 'unknown'}).\n\n${lastError}`,
      );
      app.quit();
    }
  });

  try {
    await waitForServer(serverPort, 60000);
  } catch (error) {
    throw new Error(`${error.message}\n\n${lastError}`);
  }
}

function splashUrl() {
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
html,body{height:100%;margin:0;font-family:Segoe UI,Arial,sans-serif;background:#ffffff;color:#111827}
.wrap{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px}
.logo{width:84px;height:84px;border-radius:22px;background:#0A84FF;color:#fff;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:700;letter-spacing:-1px}
h1{margin:0;font-size:26px;color:#0A84FF}
p{margin:0;color:#6b7280;font-size:14px}
.spin{width:26px;height:26px;border:3px solid #dbeafe;border-top-color:#0A84FF;border-radius:50%;animation:s .8s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}
</style></head>
<body><div class="wrap"><div class="logo">CM</div><h1>Closet Mate</h1><p>Starting your wardrobe…</p><div class="spin"></div></div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 380,
    minHeight: 600,
    title: APP_NAME,
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = `http://127.0.0.1:${serverPort}`;
    if (!url.startsWith(allowed)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url);
      }
    }
  });

  void mainWindow.loadURL(splashUrl());
}

async function boot() {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.closetmate.desktop');
  }
  Menu.setApplicationMenu(null);
  createWindow();
  try {
    await startServer();
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(`http://127.0.0.1:${serverPort}/wardrobe`);
    }
  } catch (error) {
    dialog.showErrorBox(
      `${APP_NAME} could not start`,
      error instanceof Error ? error.message : String(error),
    );
    quitting = true;
    app.quit();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(boot);

  app.on('before-quit', () => {
    quitting = true;
    if (serverProcess) {
      serverProcess.kill();
      serverProcess = null;
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
