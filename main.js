const { app, BrowserWindow, Menu, ipcMain, session, shell, nativeTheme, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

// ---------- обновления приложения через GitHub Releases ----------
const https = require('https');
const { execFile } = require('child_process');

function requestJson(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Слишком много перенаправлений'));
    https.get(url, { headers: { 'User-Agent': 'Dark-Browser-Updater', 'Accept': 'application/vnd.github+json' } }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return resolve(requestJson(res.headers.location, redirects + 1));
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('GitHub: HTTP ' + res.statusCode));
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

function downloadFile(url, destination, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 8) return reject(new Error('Слишком много перенаправлений'));
    https.get(url, { headers: { 'User-Agent': 'Dark-Browser-Updater' } }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return resolve(downloadFile(res.headers.location, destination, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('Не удалось скачать обновление: HTTP ' + res.statusCode));
      }
      const out = fs.createWriteStream(destination);
      res.pipe(out);
      out.on('finish', () => out.close(resolve));
      out.on('error', reject);
    }).on('error', reject);
  });
}

function versionParts(value) {
  return String(value || '').replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
}
function isNewer(remote, local) {
  const a = versionParts(remote), b = versionParts(local);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

async function checkForUpdates(manual = false) {
  if (!app.isPackaged || process.platform !== 'win32') {
    if (manual && win) await dialog.showMessageBox(win, { type: 'info', title: 'Обновления', message: 'Проверка обновлений доступна в установленной Windows-версии.' });
    return;
  }
  try {
    const release = await requestJson('https://api.github.com/repos/dima2021prog-droid/Browzerdjh/releases/latest');
    if (!release || release.draft || release.prerelease || !isNewer(release.tag_name, app.getVersion())) {
      if (manual) await dialog.showMessageBox(win, { type: 'info', title: 'Обновления', message: 'Установлена последняя версия Dark Browser.' });
      return;
    }
    const asset = (release.assets || []).find(x => x.name === 'DarkBrowser.exe');
    if (!asset || !asset.browser_download_url) return;
    const answer = await dialog.showMessageBox(win, {
      type: 'info',
      title: 'Доступно обновление Dark Browser',
      message: 'Доступна новая версия ' + release.tag_name,
      detail: 'Текущая версия: ' + app.getVersion() + '. Скачать и установить обновление?',
      buttons: ['Обновить', 'Позже'],
      defaultId: 0,
      cancelId: 1
    });
    if (answer.response !== 0) return;
    const target = process.execPath;
    const tempExe = path.join(app.getPath('temp'), 'DarkBrowser-update-' + Date.now() + '.exe');
    const script = path.join(app.getPath('temp'), 'dark-browser-update-' + Date.now() + '.cmd');
    const progress = new BrowserWindow({
      width: 390, height: 150, parent: win, modal: true, resizable: false,
      autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false }
    });
    progress.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<body style="font:14px Segoe UI;background:#171717;color:#fff;display:grid;place-items:center"><div>Скачиваем обновление Dark Browser…<p>Не закрывайте браузер.</p></div></body>'
    ));
    try {
      await downloadFile(asset.browser_download_url, tempExe);
    } finally {
      if (!progress.isDestroyed()) progress.close();
    }
    const bat = [
      '@echo off',
      'set "TARGET=' + target.replace(/"/g, '') + '"',
      'set "SOURCE=' + tempExe.replace(/"/g, '') + '"',
      'set "PID=' + process.pid + '"',
      ':waitloop',
      'tasklist /FI "PID eq %PID%" 2>NUL | find "%PID%" >NUL',
      'if not errorlevel 1 (timeout /t 1 /nobreak >NUL & goto waitloop)',
      'copy /Y "%SOURCE%" "%TARGET%" >NUL',
      'if errorlevel 1 (start "" "%SOURCE%" & exit /b 1)',
      'del "%SOURCE%"',
      'start "" "%TARGET%"',
      'del "%~f0"'
    ].join('\r\n');
    fs.writeFileSync(script, bat, 'utf8');
    const confirm = await dialog.showMessageBox(win, {
      type: 'info',
      title: 'Обновление загружено',
      message: 'Обновление ' + release.tag_name + ' готово к установке.',
      detail: 'Браузер закроется, заменит файл программы и запустится снова.',
      buttons: ['Перезапустить и установить', 'Позже'],
      defaultId: 0,
      cancelId: 1
    });
    if (confirm.response === 0) {
      execFile('cmd.exe', ['/c', 'start', '""', script], { windowsHide: true });
      app.quit();
    } else {
      dialog.showMessageBox(win, {
        type: 'info',
        title: 'Обновление скачано',
        message: 'Обновление сохранено во временной папке. Перезапустите браузер позже, чтобы установить его.'
      });
    }
  } catch (error) {
    console.error('Update check failed:', error);
    if (manual && win && !win.isDestroyed()) {
      await dialog.showMessageBox(win, { type: 'warning', title: 'Проверка обновлений', message: 'Не удалось проверить обновления.', detail: 'Возможно, ещё не опубликован релиз.\n' + error.message });
    }
  }
}


nativeTheme.themeSource = 'dark';

// обычный «браузерный» user-agent без слова Electron
app.userAgentFallback = app.userAgentFallback
  .replace(/\s*Electron\/\S+/i, '')
  .replace(/\s*dark-browser\/\S+/i, '');

let win = null;
let blockOn = true;
let nextId = 1;
const downloads = new Map(); // id -> { item, info }
const attached = new Set();

const TRACKERS = [
  'doubleclick.net', 'googlesyndication.com', 'google-analytics.com',
  'googletagmanager.com', 'googleadservices.com', 'adservice.google.com',
  'facebook.net', 'scorecardresearch.com', 'hotjar.com', 'adnxs.com',
  'taboola.com', 'outbrain.com', 'criteo.com', 'mc.yandex.ru', 'an.yandex.ru',
  'amazon-adsystem.com', 'moatads.com', 'quantserve.com', 'mixpanel.com'
];

function isTracker(host) {
  return TRACKERS.some((t) => host === t || host.endsWith('.' + t));
}

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function uniquePath(dir, name) {
  let p = path.join(dir, name);
  if (!fs.existsSync(p)) return p;
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let i = 1;
  while (fs.existsSync(path.join(dir, `${base} (${i})${ext}`))) i++;
  return path.join(dir, `${base} (${i})${ext}`);
}

function attach(ses) {
  if (attached.has(ses)) return;
  attached.add(ses);

  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    if (blockOn) {
      let host = '';
      try { host = new URL(details.url).hostname; } catch (e) { /* ignore */ }
      if (host && isTracker(host)) {
        send('blocked', 1);
        return cb({ cancel: true });
      }
    }
    cb({});
  });

  ses.on('will-download', (event, item) => {
    const id = nextId++;
    const file = uniquePath(app.getPath('downloads'), item.getFilename());
    item.setSavePath(file);
    const info = {
      id,
      name: path.basename(file),
      path: file,
      received: 0,
      total: item.getTotalBytes(),
      state: 'progressing',
      speed: 0
    };
    downloads.set(id, { item, info });
    send('dl', info);

    let last = 0;
    let lastBytes = 0;
    let lastSpeedAt = Date.now();
    item.on('updated', (e, state) => {
      const now = Date.now();
      if (state === 'progressing' && now - last < 250) return;
      last = now;
      info.received = item.getReceivedBytes();
      info.total = item.getTotalBytes();
      const elapsed = Math.max(1, now - lastSpeedAt);
      info.speed = Math.max(0, Math.round((info.received - lastBytes) * 1000 / elapsed));
      lastBytes = info.received;
      lastSpeedAt = now;
      info.state = item.isPaused() ? 'paused' : state;
      send('dl', info);
    });
    item.once('done', (e, state) => {
      info.received = item.getReceivedBytes();
      info.state = state;
      send('dl', info);
    });
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#000000',
    title: 'Dark Browser',
    frame: false,
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
  });
  win.on('closed', () => { win = null; });
}

ipcMain.on('window-control', (event, action) => {
  if (!win || win.isDestroyed()) return;
  if (action === 'minimize') win.minimize();
  else if (action === 'maximize') {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  } else if (action === 'close') win.close();
});
ipcMain.handle('check-updates', () => checkForUpdates(true));
ipcMain.handle('dl-list', () => [...downloads.values()].map((d) => d.info));
ipcMain.on('dl-open', (e, id) => {
  const d = downloads.get(id);
  if (d) shell.openPath(d.info.path);
});
ipcMain.on('dl-show', (e, id) => {
  const d = downloads.get(id);
  if (d) shell.showItemInFolder(d.info.path);
});
ipcMain.on('dl-pause', (e, id) => { const d = downloads.get(id); if (d && d.info.state === 'progressing') d.item.pause(); });
ipcMain.on('dl-resume', (e, id) => { const d = downloads.get(id); if (d && d.info.state === 'paused') d.item.resume(); });
ipcMain.on('dl-cancel', (e, id) => {
  const d = downloads.get(id);
  if (d && d.info.state === 'progressing') d.item.cancel();
});
ipcMain.on('dl-delete', (e, id) => {
  const d = downloads.get(id);
  if (!d) return;
  try { if (d.info.state === 'progressing') d.item.cancel(); } catch (err) { /* ignore */ }
  fs.unlink(d.info.path, () => {});
  downloads.delete(id);
  send('dl-removed', id);
});
/* ---------- расширения ---------- */
const extFile = () => path.join(app.getPath('userData'), 'extensions.json');
function readExt() {
  try { return JSON.parse(fs.readFileSync(extFile(), 'utf8')); } catch (e) { return []; }
}
function writeExt(list) {
  try { fs.writeFileSync(extFile(), JSON.stringify(list)); } catch (e) { /* ignore */ }
}
async function loadSaved() {
  for (const p of readExt()) {
    try { await session.defaultSession.loadExtension(p, { allowFileAccess: true }); }
    catch (e) { console.log('extension failed:', p, e.message); }
  }
}
function popupOf(x) {
  const m = x.manifest || {};
  return (m.action && m.action.default_popup) || (m.browser_action && m.browser_action.default_popup) || '';
}
function extInfo(x) {
  const d = x.manifest && x.manifest.description ? String(x.manifest.description) : '';
  return {
    id: x.id,
    name: x.name,
    version: x.version,
    description: d.startsWith('__MSG') ? '' : d,
    popup: !!popupOf(x)
  };
}
ipcMain.handle('ext-list', () => session.defaultSession.getAllExtensions().map(extInfo));
ipcMain.handle('ext-add', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Папка с расширением', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths.length) return { ok: false };
  const dir = r.filePaths[0];
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) return { ok: false, error: 'В этой папке нет manifest.json' };
  try {
    await session.defaultSession.loadExtension(dir, { allowFileAccess: true });
    const list = readExt();
    if (!list.includes(dir)) list.push(dir);
    writeExt(list);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Не удалось загрузить: ' + e.message };
  }
});
ipcMain.handle('ext-store', async (e, input) => {
  try {
    const dir = await require('./webstore').installFromStore(input, path.join(app.getPath('userData'), 'extensions'));
    await session.defaultSession.loadExtension(dir, { allowFileAccess: true });
    const list = readExt();
    if (!list.includes(dir)) list.push(dir);
    writeExt(list);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: 'Не удалось установить: ' + err.message };
  }
});
ipcMain.handle('ext-remove', async (e, id) => {
  const ses = session.defaultSession;
  const x = ses.getAllExtensions().find((y) => y.id === id);
  if (!x) return false;
  writeExt(readExt().filter((p) => p !== x.path));
  try { await ses.removeExtension(id); } catch (err) { /* ignore */ }
  return true;
});
ipcMain.on('ext-popup', (e, id) => {
  const ses = session.defaultSession;
  const x = ses.getAllExtensions().find((y) => y.id === id);
  if (!x) return;
  const popup = popupOf(x);
  if (!popup) return;
  const w = new BrowserWindow({
    width: 420, height: 600, parent: win, backgroundColor: '#ffffff',
    autoHideMenuBar: true, webPreferences: { session: ses }
  });
  w.loadURL('chrome-extension://' + id + '/' + popup).catch(() => {});
});

ipcMain.on('set-block', (e, v) => { blockOn = !!v; });
ipcMain.handle('clear-data', async () => {
  await session.defaultSession.clearStorageData();
  await session.defaultSession.clearCache();
});

app.on('web-contents-created', (e, contents) => {
  attach(contents.session);
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      send('open-tab', url);
      return { action: 'deny' };
    });
    contents.on('before-input-event', (ev, input) => {
      if (input.type !== 'keyDown') return;
      const k = String(input.key).toLowerCase();
      if (input.control && ['t', 'w', 'l', 'f', 'r'].includes(k)) {
        ev.preventDefault();
        send('shortcut', k);
      } else if (input.key === 'F12') {
        ev.preventDefault();
        contents.toggleDevTools();
      } else if (input.key === 'F5') {
        ev.preventDefault();
        send('shortcut', 'r');
      } else if (input.alt && input.key === 'ArrowLeft') {
        ev.preventDefault();
        send('shortcut', 'back');
      } else if (input.alt && input.key === 'ArrowRight') {
        ev.preventDefault();
        send('shortcut', 'forward');
      }
    });
  }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  attach(session.defaultSession);
  createWindow();
  // Load extensions after the window appears so startup is not blocked.
  loadSaved().catch((err) => console.log('extension startup failed:', err.message));
  setTimeout(checkForUpdates, 5000);
});

app.on('window-all-closed', () => app.quit());
