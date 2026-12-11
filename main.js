const { app, BrowserWindow, Menu, ipcMain, session, shell, nativeTheme, dialog, safeStorage, clipboard, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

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
/* ---------- локальный менеджер паролей ---------- */
const passwordFile = () => path.join(app.getPath('userData'), 'passwords.dat');
function readPasswords() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return [];
    const encrypted = fs.readFileSync(passwordFile(), 'utf8');
    return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted, 'base64')));
  } catch (e) {
    return [];
  }
}
function writePasswords(items) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Системное шифрование недоступно');
  const encrypted = safeStorage.encryptString(JSON.stringify(items)).toString('base64');
  const file = passwordFile();
  const temp = file + '.tmp';
  fs.writeFileSync(temp, encrypted, { mode: 0o600 });
  fs.renameSync(temp, file);
}
function parsePasswordCsv(text) {
  const clean = String(text).replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter = semicolonCount > commaCount && semicolonCount >= tabCount ? ';' :
    (tabCount > commaCount ? '\t' : ',');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"' && quoted && clean[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === delimiter && !quoted) { row.push(cell); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) {
      row.push(cell); cell = '';
      if (row.some(x => String(x).trim())) rows.push(row);
      row = [];
      if (ch === '\r' && clean[i + 1] === '\n') i++;
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(x => String(x).trim())) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map(x => String(x).trim().replace(/^\uFEFF/, '').toLowerCase());
  const find = (...names) => headers.findIndex(x => names.includes(x));
  const ui = find('url', 'website', 'origin', 'site', 'hostname');
  const li = find('username', 'user name', 'login', 'user', 'email');
  const pi = find('password', 'pass');
  if (ui < 0 || li < 0 || pi < 0) return [];
  return rows.slice(1).map(r => {
    const raw = String(r[ui] || '').trim();
    const username = String(r[li] || '').trim().slice(0, 512);
    const password = String(r[pi] || '');
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
      if (url.protocol !== 'https:' || !password || password.length > 4096) return null;
      return { origin: url.origin, username, password };
    } catch (_) { return null; }
  }).filter(Boolean);
}
function validPasswordOrigin(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.origin === value;
  } catch (e) { return false; }
}
ipcMain.handle('password-import', async (e) => {
  if (!win || e.sender !== win.webContents) return { ok: false, error: 'Нет доступа' };
  try {
    const picked = await dialog.showOpenDialog(win, {
      title: 'Импорт паролей Google / Яндекс',
      properties: ['openFile'],
      filters: [{ name: 'CSV', extensions: ['csv', 'txt'] }]
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
    const text = fs.readFileSync(picked.filePaths[0], 'utf8');
    const imported = parsePasswordCsv(text);
    if (!imported.length) return { ok: false, error: 'Не удалось распознать CSV: нужны столбцы URL, username и password' };
    const items = readPasswords();
    let added = 0, updated = 0;
    for (const incoming of imported) {
      const index = items.findIndex(x => x.origin === incoming.origin && x.username === incoming.username);
      const item = { id: index >= 0 ? items[index].id : crypto.randomUUID(), ...incoming };
      if (index >= 0) { items[index] = item; updated++; } else { items.unshift(item); added++; }
    }
    writePasswords(items);
    return { ok: true, added, updated };
  } catch (err) {
    return { ok: false, error: err.message || 'Ошибка импорта' };
  }
});
ipcMain.handle('password-list', (e) => {
  if (!win || e.sender !== win.webContents) return [];
  return readPasswords().map(({ id, origin, username }) => ({ id, origin, username }));
});
ipcMain.handle('password-save', (e, input) => {
  if (!win || e.sender !== win.webContents) return { ok: false, error: 'Нет доступа' };
  if (!input || !validPasswordOrigin(input.origin) ||
      typeof input.username !== 'string' || typeof input.password !== 'string' ||
      input.username.length > 512 || !input.password.length || input.password.length > 4096) {
    return { ok: false, error: 'Некорректные данные или небезопасный сайт' };
  }
  try {
    const items = readPasswords();
    const username = input.username.trim();
    const existing = items.findIndex(x => x.origin === input.origin && x.username === username);
    const item = { id: existing >= 0 ? items[existing].id : crypto.randomUUID(),
      origin: input.origin, username, password: input.password };
    if (existing >= 0) items[existing] = item; else items.push(item);
    writePasswords(items);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || 'Не удалось сохранить пароль' };
  }
});
ipcMain.handle('password-delete', (e, id) => {
  if (!win || e.sender !== win.webContents || typeof id !== 'string') return false;
  const items = readPasswords();
  const next = items.filter(x => x.id !== id);
  if (next.length === items.length) return false;
  try { writePasswords(next); return true; } catch (err) { return false; }
});
ipcMain.handle('password-copy', (e, id) => {
  if (!win || e.sender !== win.webContents || typeof id !== 'string') return false;
  const item = readPasswords().find(x => x.id === id);
  if (!item) return false;
  clipboard.writeText(item.password);
  return true;
});
ipcMain.handle('password-fill', (e, webContentsId, origin, username) => {
  if (!win || e.sender !== win.webContents || !validPasswordOrigin(origin)) return false;
  const target = webContents.fromId(Number(webContentsId));
  if (!target || target.getType() !== 'webview') return false;
  try { if (new URL(target.getURL()).origin !== origin) return false; } catch (err) { return false; }
  const item = readPasswords().find(x => x.origin === origin && x.username === username);
  if (!item) return false;
  target.send('password-fill', { username: item.username, password: item.password });
  return true;
});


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
