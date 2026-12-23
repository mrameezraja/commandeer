const { app, BrowserWindow, dialog, ipcMain, clipboard, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const pty = require('node-pty');

const isWindows = process.platform === 'win32';
const storeFile = () => path.join(app.getPath('userData'), 'repos.json');

let win = null;
let repos = []; // absolute paths
const shells = new Map(); // shell id -> { proc, repo }
let nextShellId = 1;

// ---------- Repo list ----------

// Bring the list over from when the app was called Repo Shell.
function importOldRepos() {
  const old = path.join(app.getPath('appData'), 'Repo Shell', 'repos.json');
  if (fs.existsSync(storeFile()) || !fs.existsSync(old)) return;
  try {
    fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
    fs.copyFileSync(old, storeFile());
  } catch (err) {
    console.error('Could not import the old repository list:', err.message);
  }
}

function loadRepos() {
  try {
    const saved = JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
    repos = Array.isArray(saved) ? saved.filter((p) => typeof p === 'string') : [];
  } catch {
    repos = [];
  }
}

function saveRepos() {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  const tmp = storeFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(repos, null, 2));
  fs.renameSync(tmp, storeFile());
}

// .git is a folder in a normal clone and a file in worktrees and submodules.
const isRepo = (dir) => fs.existsSync(path.join(dir, '.git'));

const pathKey = (p) => (isWindows ? p.toLowerCase() : p);

// A chosen folder may be a repo itself, or a parent folder that holds several.
function findRepos(dir) {
  if (isRepo(dir)) return [dir];
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(dir, entry.name))
      .filter(isRepo);
  } catch {
    return [];
  }
}

function addFolders(folders) {
  const known = new Set(repos.map(pathKey));
  const added = [];
  const notRepos = [];
  for (const folder of folders) {
    const found = findRepos(folder);
    if (!found.length) notRepos.push(folder);
    for (const repo of found) {
      if (known.has(pathKey(repo))) continue;
      known.add(pathKey(repo));
      repos.push(repo);
      added.push(repo);
    }
  }
  if (added.length) saveRepos();
  return { added, notRepos };
}

// ---------- Git status ----------

function repoInfo(repo) {
  const info = { path: repo, name: path.basename(repo) || repo, branch: '', changes: 0, ahead: 0, behind: 0, error: '' };
  if (!fs.existsSync(repo)) return Promise.resolve({ ...info, error: 'Folder not found' });

  // fsmonitor is off so that a repo's own config can't start a program here.
  const args = ['-c', 'core.fsmonitor=false', 'status', '--porcelain=v2', '--branch'];
  const options = {
    cwd: repo,
    timeout: 15000,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  };
  return new Promise((resolve) => {
    execFile('git', args, options, (err, stdout, stderr) => {
      if (err) {
        const reason = err.code === 'ENOENT' ? 'Git is not installed' : 'Git status unavailable';
        return resolve({ ...info, error: reason, detail: String(stderr || err.message).trim() });
      }
      let commit = '';
      for (const line of stdout.split('\n')) {
        if (line.startsWith('# branch.oid ')) commit = line.slice(13, 20);
        else if (line.startsWith('# branch.head ')) info.branch = line.slice(14).trim();
        else if (line.startsWith('# branch.ab ')) {
          const match = line.match(/\+(\d+) -(\d+)/);
          if (match) [info.ahead, info.behind] = [Number(match[1]), Number(match[2])];
        } else if (line && !line.startsWith('#')) info.changes++;
      }
      if (info.branch === '(detached)') info.branch = `detached at ${commit}`;
      resolve(info);
    });
  });
}

// ---------- Shells ----------

function shellEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    // Don't leak the settings of `npm start` or Electron into the user's shell.
    if (/^(npm_|ELECTRON_|INIT_CWD$|NODE_ENV$)/i.test(key)) continue;
    env[key] = value;
  }
  env.TERM_PROGRAM = 'commandeer';
  env.COLORTERM = 'truecolor';
  // PowerShell can't read inside the packaged app's archive, so this file sits beside it.
  env.COMMANDEER_THEME = path.join(__dirname, 'shell-theme.ps1').replace('app.asar', 'app.asar.unpacked');
  return env;
}

// Runs after the user's profile. Read as text so that it needs no change to the
// machine's script execution policy.
const powershellArgs = [
  '-NoLogo',
  '-NoExit',
  '-Command',
  '. ([scriptblock]::Create([IO.File]::ReadAllText($env:COMMANDEER_THEME)))',
];

function shellCandidates() {
  if (!isWindows) return [[process.env.SHELL || '/bin/bash', ['-l']]];
  return [
    ['pwsh.exe', powershellArgs],
    ['powershell.exe', powershellArgs],
    ['cmd.exe', []],
  ];
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function startShell(repo, cols, rows) {
  if (!repos.includes(repo)) throw new Error('This repository is not in the list.');
  if (!fs.existsSync(repo)) throw new Error(`Folder not found: ${repo}`);

  let lastError;
  for (const [file, args] of shellCandidates()) {
    try {
      const proc = pty.spawn(file, args, {
        name: 'xterm-256color',
        cols: Math.max(2, cols | 0),
        rows: Math.max(1, rows | 0),
        cwd: repo,
        env: shellEnv(),
      });
      const id = nextShellId++;
      shells.set(id, { proc, repo });
      proc.onData((data) => send('shell:data', { id, data }));
      proc.onExit(({ exitCode }) => {
        shells.delete(id);
        send('shell:exit', { id, exitCode });
      });
      return { id, shell: path.basename(file, '.exe') };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

function stopShell(id) {
  const shell = shells.get(id);
  if (!shell) return;
  shells.delete(id);
  try {
    shell.proc.kill();
  } catch {
    // It had already exited.
  }
}

const stopAllShells = () => [...shells.keys()].forEach(stopShell);

// ---------- IPC ----------

ipcMain.handle('repos:list', () => Promise.all(repos.map(repoInfo)));

ipcMain.handle('repos:add', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Add repositories',
    buttonLabel: 'Add',
    properties: ['openDirectory', 'multiSelections'],
  });
  return result.canceled ? { added: [], notRepos: [] } : addFolders(result.filePaths);
});

ipcMain.handle('repos:remove', async (_event, repo) => {
  const open = [...shells].filter(([, shell]) => shell.repo === repo);
  if (open.length) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: `Remove ${path.basename(repo)} from the list?`,
      detail: 'Its shell will close, along with anything running in it. The folder stays on your disk.',
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return false;
  }
  open.forEach(([id]) => stopShell(id));
  repos = repos.filter((p) => p !== repo);
  saveRepos();
  return true;
});

ipcMain.handle('repos:reorder', (_event, order) => {
  const rank = (repo) => (order.includes(repo) ? order.indexOf(repo) : order.length);
  repos.sort((a, b) => rank(a) - rank(b));
  saveRepos();
});

ipcMain.handle('shell:start', (_event, { repo, cols, rows }) => startShell(repo, cols, rows));
ipcMain.handle('shell:stop', (_event, id) => stopShell(id));
ipcMain.on('shell:write', (_event, { id, data }) => shells.get(id)?.proc.write(data));
ipcMain.on('shell:resize', (_event, { id, cols, rows }) => {
  try {
    if (cols > 1 && rows > 0) shells.get(id)?.proc.resize(cols, rows);
  } catch {
    // The shell exited between the resize and this message.
  }
});
ipcMain.on('clipboard:write', (_event, text) => clipboard.writeText(String(text)));

// ---------- Window ----------

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 680,
    minHeight: 420,
    backgroundColor: '#F0EEE6',
    title: 'Commandeer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => {
    win = null;
    stopAllShells();
  });
}

// The app was first called Repo Shell. This id keeps the old name on purpose: with the
// same id, the installer replaces the old app instead of adding a second one.
// Matches the installed shortcut, so a pinned taskbar icon and its window are one.
if (isWindows) app.setAppUserModelId('local.repo-shell');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    // Default menu shortcuts (Ctrl+W, Ctrl+R) would steal keys from the shell.
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    importOldRepos();
    loadRepos();
    createWindow();
    app.on('activate', () => {
      if (!win) createWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', stopAllShells);
}
