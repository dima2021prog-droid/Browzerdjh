'use strict';

/* ---------- утилиты ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};
const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };

const store = {
  get(k, d) {
    try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
  },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
};

const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  fwd: '<path d="M9 5l7 7-7 7"/>',
  reload: '<path d="M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5"/>',
  home: '<path d="M4 11l8-7 8 7M6 10v10h12V10"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M5 20h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  puzzle: '<path d="M10 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v4H5v-4h2a2 2 0 1 0 0-4H5V6h5z"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>'
};
function icon(name, size) {
  const s = size || 20;
  return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s +
    '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    ICONS[name] + '</svg>';
}

const ENGINES = {
  'DuckDuckGo': 'https://duckduckgo.com/?q=',
  'Google': 'https://www.google.com/search?q=',
  'Bing': 'https://www.bing.com/search?q=',
  'Brave Search': 'https://search.brave.com/search?q=',
  'Yandex': 'https://yandex.ru/search/?text='
};

/* ---------- состояние ---------- */
let engine = store.get('engine', 'DuckDuckGo');
let blockOn = store.get('block', true);
let blocked = store.get('blocked', 0);
const tabs = [];
let active = null;
let restoringSession = false;
let closedTabs = store.get('closedTabs', []);
let homeLinks = store.get('homeLinks', [
  { label: 'Google', url: 'https://www.google.com', icon: 'G' },
  { label: 'YouTube', url: 'https://www.youtube.com', icon: 'Y' },
  { label: 'Wikipedia', url: 'https://ru.wikipedia.org', icon: 'W' },
  { label: 'DuckDuckGo', url: 'https://duckduckgo.com', icon: 'D' }
]);
let homePrefs = store.get('homePrefs', { background: '#000000', accent: '#e8202a', clockColor: '#ffffff', clockSize: 220, clockFormat: '24', showClock: true, showDate: true });
// Переносим старый размер часов по умолчанию на крупный размер из нового оформления.
if (Number(homePrefs.clockSize) === 120) { homePrefs.clockSize = 220; store.set('homePrefs', homePrefs); }
let homePresets = store.get('homePresets', []);
let nextTab = 1;
const dls = new Map();
const seenDl = new Set();
let drawerRender = null;

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.style.display = 'none'; }, 2200);
}

/* ---------- история, закладки, недавние ---------- */
function addHistory(title, url) {
  if (!url || url.startsWith('about:') || url.startsWith('data:') || url.startsWith('chrome-error:')) return;
  const list = store.get('history', []);
  if (list.length && list[0].u === url) return;
  list.unshift({ t: title || url, u: url });
  store.set('history', list.slice(0, 300));
}
function addRecent(q) {
  const list = store.get('recent', []).filter((x) => x !== q);
  list.unshift(q);
  store.set('recent', list.slice(0, 15));
}
function isBookmarked(url) {
  return store.get('bookmarks', []).some((b) => b.u === url);
}
function toggleBookmark() {
  if (!active || active.home || !active.url) { toast('Сначала откройте страницу'); return; }
  let list = store.get('bookmarks', []);
  if (isBookmarked(active.url)) {
    list = list.filter((b) => b.u !== active.url);
    toast('Удалено из закладок');
  } else {
    list.unshift({ t: active.title || active.url, u: active.url });
    toast('Добавлено в закладки');
  }
  store.set('bookmarks', list);
  updateStar();
}
function updateStar() {
  const on = !!(active && !active.home && active.url && isBookmarked(active.url));
  $('#bStar').classList.toggle('on', on);
}

/* ---------- вкладки ---------- */
function wire(tab) {
  const v = tab.view;
  v.addEventListener('ipc-message', async (e) => {
    if (e.channel === 'password-candidate') {
      const data = e.args && e.args[0];
      let origin = '';
      try { origin = new URL(v.getURL()).origin; } catch (err) { return; }
      if (!origin.startsWith('https://') || !data || typeof data.password !== 'string') return;
      const username = String(data.username || '').slice(0, 512);
      if (!window.confirm('Сохранить пароль для ' + origin + '?\\nЛогин: ' + (username || 'не определён'))) return;
      const result = await window.api.passwordSave({ origin, username, password: data.password });
      toast(result && result.ok ? 'Пароль сохранён в зашифрованном хранилище' : (result.error || 'Не удалось сохранить пароль'));
    } else if (e.channel === 'password-fill-request') {
      const now = Date.now();
      if (tab.passwordPromptAt && now - tab.passwordPromptAt < 2500) return;
      tab.passwordPromptAt = now;
      let origin = '';
      try { origin = new URL(v.getURL()).origin; } catch (err) { return; }
      if (!origin.startsWith('https://')) return;
      const entries = (await window.api.passwordList()).filter(x => x.origin === origin);
      if (!entries.length) return;
      let selected = entries[0];
      if (entries.length > 1) {
        const requested = window.prompt('Для ' + origin + ' сохранены логины:\\n' +
          entries.map(x => x.username).join('\\n') + '\\n\\nВведите нужный логин:');
        if (requested === null) return;
        selected = entries.find(x => x.username === requested);
        if (!selected) return;
      }
      if (!window.confirm('Заполнить сохранённые данные для ' + selected.username + ' на ' + origin + '?')) return;
      const ok = await window.api.passwordFill(v.getWebContentsId(), origin, selected.username);
      if (!ok) toast('Не удалось заполнить данные');
    }
  });
  v.addEventListener('dom-ready', () => { tab.ready = true; updateNav(); });
  v.addEventListener('page-title-updated', (e) => { tab.title = e.title; renderTabs(); });
  const nav = (url) => {
    if (url.startsWith('chrome-error:')) return;
    tab.url = url;
    saveSession();
    if (tab === active) {
      if (document.activeElement !== $('#urlInput')) $('#urlInput').value = url;
      updateNav();
      updateStar();
    }
  };
  v.addEventListener('did-navigate', (e) => nav(e.url));
  v.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame) nav(e.url); });
  v.addEventListener('did-start-loading', () => {
    tab.loading = true;
    tab.err = null;
    if (tab === active) { $('#err').classList.remove('on'); setLoad(true); }
  });
  v.addEventListener('did-fail-load', (e) => {
    if (!e.isMainFrame || e.errorCode === -3) return;
    tab.err = { url: e.validatedURL, desc: e.errorDescription, code: e.errorCode };
    if (tab === active) activate(tab);
  });
  v.addEventListener('did-stop-loading', () => {
    tab.loading = false;
    if (tab === active) setLoad(false);
    const url = safe(() => v.getURL(), '');
    addHistory(safe(() => v.getTitle(), url), url);
    updateNav();
  });
  v.addEventListener('focus', () => { closeMenu(); });
  v.addEventListener('found-in-page', (e) => {
    const r = e.result;
    if (r) $('#findCount').textContent = r.matches ? r.activeMatchOrdinal + '/' + r.matches : '0';
  });
}

function saveSession() {
  if (restoringSession) return;
  store.set('sessionTabs', tabs.map(t => ({ url: t.home ? '' : (t.url || ''), title: t.title || '' })));
  store.set('activeSessionIndex', Math.max(0, tabs.indexOf(active)));
}

function renderShortcuts() {
  const box = $('#shortcuts');
  box.innerHTML = '';
  homeLinks.forEach((link, index) => {
    const d = el('div', 'sc');
    const c = el('div', 'c');
    c.textContent = link.icon || link.label.slice(0, 1).toUpperCase();
    const l = el('div');
    l.textContent = link.label;
    d.append(c, l);
    d.title = link.url;
    d.addEventListener('click', () => go(link.url, false));
    d.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (confirm('Удалить ссылку «' + link.label + '»?')) {
        homeLinks.splice(index, 1);
        store.set('homeLinks', homeLinks);
        renderShortcuts();
      }
    });
    box.appendChild(d);
  });
}

function applyHomePrefs() {
  document.documentElement.style.setProperty('--home-bg', homePrefs.background || '#000000');
  document.documentElement.style.setProperty('--red', homePrefs.accent || '#e8202a');
  $('#clock').style.display = homePrefs.showClock ? '' : 'none';
  $('#clock').style.color = homePrefs.clockColor || '#ffffff';
  $('#clock').style.fontSize = Math.max(64, Math.min(300, Number(homePrefs.clockSize) || 220)) + 'px';
  $('#date').style.display = homePrefs.showDate ? '' : 'none';
  $('#home').style.background = homePrefs.background || '#000000';
}

function showHomeSettings() {
  const add = el('button', 'dtext');
  add.textContent = '+ Ссылка';
  add.addEventListener('click', () => {
    const label = prompt('Название ссылки:');
    if (!label) return;
    const url = prompt('Адрес сайта (например, https://example.com):');
    if (!url) return;
    const target = (url.startsWith('http://') || url.startsWith('https://')) ? url : 'https://' + url;
    homeLinks.push({ label: label.trim(), url: target, icon: label.trim().slice(0, 1).toUpperCase() });
    store.set('homeLinks', homeLinks);
    renderShortcuts();
    drawerRender && drawerRender();
  });
  openDrawer('Главный экран', (body) => {
    const note = el('div', 'empty');
    note.textContent = 'Добавить ссылку — кнопка сверху. Щёлкните правой кнопкой по ссылке на главном экране, чтобы удалить её.';
    body.appendChild(note);

    const presetTitle = el('div', 'n');
    presetTitle.textContent = 'Пресеты оформления';
    body.appendChild(presetTitle);
    const presetCreate = el('button', 'dtext');
    presetCreate.textContent = '+ Сохранить текущий стиль';
    presetCreate.addEventListener('click', () => {
      const name = prompt('Название пресета:');
      if (!name || !name.trim()) return;
      homePresets.push({ id: Date.now(), name: name.trim(), prefs: { ...homePrefs } });
      store.set('homePresets', homePresets);
      drawerRender && drawerRender();
      toast('Пресет сохранён');
    });
    body.appendChild(presetCreate);
    if (!homePresets.length) {
      const emptyPresets = el('div', 'empty');
      emptyPresets.textContent = 'Сохранённых пресетов пока нет.';
      body.appendChild(emptyPresets);
    }
    homePresets.forEach((preset) => {
      const row = el('div', 'row');
      const name = el('span');
      name.textContent = preset.name;
      name.style.flex = '1';
      const apply = el('button', 'dtext');
      apply.textContent = 'Применить';
      apply.addEventListener('click', () => {
        homePrefs = { ...homePrefs, ...preset.prefs };
        store.set('homePrefs', homePrefs);
        applyHomePrefs();
        drawerRender && drawerRender();
        toast('Пресет применён');
      });
      const remove = el('button', 'dtext');
      remove.textContent = 'Удалить';
      remove.addEventListener('click', () => {
        homePresets = homePresets.filter((item) => item.id !== preset.id);
        store.set('homePresets', homePresets);
        drawerRender && drawerRender();
        toast('Пресет удалён');
      });
      row.append(name, apply, remove);
      body.appendChild(row);
    });

    const bg = el('div', 'row');
    bg.innerHTML = '<div class="n">Цвет фона</div>';
    const bgInput = el('input'); bgInput.type = 'color'; bgInput.value = homePrefs.background || '#000000';
    bgInput.addEventListener('input', () => { homePrefs.background = bgInput.value; store.set('homePrefs', homePrefs); applyHomePrefs(); });
    bg.appendChild(bgInput); body.appendChild(bg);
    const ac = el('div', 'row'); ac.innerHTML = '<div class="n">Акцентный цвет</div>';
    const acInput = el('input'); acInput.type = 'color'; acInput.value = homePrefs.accent || '#e8202a';
    acInput.addEventListener('input', () => { homePrefs.accent = acInput.value; store.set('homePrefs', homePrefs); applyHomePrefs(); });
    ac.appendChild(acInput); body.appendChild(ac);
    const clockColorRow = el('div', 'row');
    const clockColorLabel = el('div', 'n'); clockColorLabel.textContent = 'Цвет часов';
    const clockColorInput = el('input'); clockColorInput.type = 'color'; clockColorInput.value = homePrefs.clockColor || '#ffffff';
    clockColorInput.addEventListener('input', () => { homePrefs.clockColor = clockColorInput.value; store.set('homePrefs', homePrefs); applyHomePrefs(); });
    clockColorRow.append(clockColorLabel, clockColorInput); body.appendChild(clockColorRow);

    const clockSizeRow = el('div', 'row');
    const clockSizeLabel = el('div', 'n'); clockSizeLabel.textContent = 'Размер часов: ' + (homePrefs.clockSize || 220) + ' px';
    const clockSizeInput = el('input'); clockSizeInput.type = 'range'; clockSizeInput.min = '64'; clockSizeInput.max = '300'; clockSizeInput.step = '4'; clockSizeInput.value = homePrefs.clockSize || 220;
    clockSizeInput.addEventListener('input', () => { homePrefs.clockSize = Number(clockSizeInput.value); clockSizeLabel.textContent = 'Размер часов: ' + homePrefs.clockSize + ' px'; store.set('homePrefs', homePrefs); applyHomePrefs(); });
    clockSizeRow.append(clockSizeLabel, clockSizeInput); body.appendChild(clockSizeRow);

    const clockFormatRow = el('div', 'row');
    const clockFormatLabel = el('div', 'n'); clockFormatLabel.textContent = 'Формат времени';
    const clockFormatSelect = el('select');
    [['24','24 часа'],['12','12 часов']].forEach(([value,label]) => { const option = el('option'); option.value = value; option.textContent = label; clockFormatSelect.appendChild(option); });
    clockFormatSelect.value = homePrefs.clockFormat || '24';
    clockFormatSelect.addEventListener('change', () => { homePrefs.clockFormat = clockFormatSelect.value; store.set('homePrefs', homePrefs); tick(); });
    clockFormatRow.append(clockFormatLabel, clockFormatSelect); body.appendChild(clockFormatRow);

    [['showClock', 'Показывать часы'], ['showDate', 'Показывать дату']].forEach(([key, label]) => {
      const row = el('div', 'row'); const check = el('input'); check.type = 'checkbox'; check.checked = !!homePrefs[key];
      check.addEventListener('change', () => { homePrefs[key] = check.checked; store.set('homePrefs', homePrefs); applyHomePrefs(); });
      const text = el('span'); text.textContent = ' ' + label; row.append(check, text); body.appendChild(row);
    });
  }, add);
}

function restoreClosedTab() {
  if (!closedTabs.length) { toast('Нет закрытых вкладок'); return; }
  const item = closedTabs.pop();
  store.set('closedTabs', closedTabs);
  newTab(item.url || '');
}

function newTab(url) {
  const view = document.createElement('webview');
  view.setAttribute('preload', window.api.webviewPreloadPath);
  // Разрешаем сайтам открывать ссылки в новых окнах; main.js перенаправляет их в новые вкладки.
  view.setAttribute('allowpopups', '');
  $('#views').appendChild(view);
  const tab = { id: nextTab++, view, home: !url, title: '', url: url || '', ready: false, loading: false };
  tabs.push(tab);
  wire(tab);
  saveSession();
  if (url) view.src = url;
  activate(tab);
  if (!url) setTimeout(() => $('#homeInput').focus(), 50);
  return tab;
}

function closeTab(tab) {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  if (!restoringSession) {
    closedTabs.push({ url: tab.home ? '' : (tab.url || '') });
    closedTabs = closedTabs.slice(-20);
    store.set('closedTabs', closedTabs);
  }
  tabs.splice(i, 1);
  tab.view.remove();
  saveSession();
  if (!tabs.length) { newTab(); return; }
  if (active === tab) activate(tabs[Math.min(i, tabs.length - 1)]);
  else renderTabs();
}

function activate(tab) {
  active = tab;
  tabs.forEach((t) => t.view.classList.toggle('on', t === tab && !t.home));
  $('#home').classList.toggle('on', tab.home);
  $('#urlInput').value = tab.home ? '' : tab.url;
  showErr(tab);
  setLoad(tab.loading);
  renderTabs();
  updateNav();
  updateStar();
  saveSession();
}

function errHint(code) {
  if (code === -105) return 'Адрес сайта не найден. Проверьте написание, интернет и DNS.';
  if (code === -106) return 'Нет соединения с интернетом.';
  if (code === -102 || code === -101 || code === -100 || code === -118 || code === -109) {
    return 'Соединение не удалось или было сброшено. Возможно, сайт недоступен или заблокирован: попробуйте VPN.';
  }
  if (code <= -200 && code > -300) return 'Проблема с сертификатом безопасности сайта.';
  return 'Страница не загрузилась. Попробуйте ещё раз.';
}

function showErr(tab) {
  const on = !!tab.err && !tab.home;
  $('#err').classList.toggle('on', on);
  if (!on) return;
  $('#eu').textContent = tab.err.url;
  $('#ed').textContent = errHint(tab.err.code) + '  (' + tab.err.desc + ')';
}

function renderTabs() {
  const box = $('#tabs');
  box.innerHTML = '';
  tabs.forEach((t) => {
    const d = el('div', 'tab' + (t === active ? ' on' : ''));
    const s = el('span', 'tt');
    s.textContent = t.home ? 'Новая вкладка' : (t.title || t.url || 'Загрузка…');
    const x = el('button', 'tx', icon('close', 12));
    x.addEventListener('click', (e) => { e.stopPropagation(); closeTab(t); });
    d.append(s, x);
    d.addEventListener('click', () => activate(t));
    d.addEventListener('auxclick', (e) => { if (e.button === 1) closeTab(t); });
    box.appendChild(d);
  });
  const p = el('button', 'tplus', icon('plus', 16));
  p.title = 'Новая вкладка (Ctrl+T)';
  p.addEventListener('click', () => newTab());
  box.appendChild(p);
}

function setLoad(on) {
  const b = $('#loadbar');
  if (on) { b.style.opacity = '1'; b.style.width = '70%'; }
  else { b.style.width = '100%'; setTimeout(() => { b.style.opacity = '0'; b.style.width = '0'; }, 250); }
}

function updateNav() {
  const t = active;
  if (!t) return;
  $('#bBack').disabled = t.home || !t.ready || !safe(() => t.view.canGoBack(), false);
  $('#bFwd').disabled = t.home || !t.ready || !safe(() => t.view.canGoForward(), false);
}

/* ---------- переходы ---------- */
function resolve(input) {
  const t = (input || '').trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (/^localhost(:\d+)?(\/.*)?$/i.test(t)) return 'http://' + t;
  if (!t.includes(' ') && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(t)) return 'https://' + t;
  return (ENGINES[engine] || ENGINES['DuckDuckGo']) + encodeURIComponent(t);
}

function go(input, remember) {
  const url = resolve(input);
  if (!url || !active) return;
  if (remember) addRecent(input.trim());
  active.home = false;
  active.url = url;
  active.view.src = url;
  $('#homeInput').value = '';
  activate(active);
}

function goHome() { active.home = true; activate(active); }
function reload() { if (!active.home && active.ready) safe(() => active.view.reload()); }
function goBack() { if (!active.home && safe(() => active.view.canGoBack(), false)) active.view.goBack(); }
function goFwd() { if (!active.home && safe(() => active.view.canGoForward(), false)) active.view.goForward(); }

/* ---------- недавние запросы ---------- */
function attachRecent(input) {
  const dd = el('div', 'dd');
  input.closest('.pill').appendChild(dd);
  function render() {
    const q = input.value.trim().toLowerCase();
    let items = store.get('recent', []);
    if (q && !/^https?:/.test(q)) items = items.filter((x) => x.toLowerCase().includes(q));
    items = items.slice(0, 8);
    dd.innerHTML = '';
    if (!items.length) { dd.style.display = 'none'; return; }
    items.forEach((x) => {
      const d = el('div', 'ddi', icon('clock', 18));
      const s = el('span');
      s.textContent = x;
      d.appendChild(s);
      d.addEventListener('mousedown', (e) => {
        e.preventDefault();
        dd.style.display = 'none';
        input.blur();
        go(x, true);
      });
      dd.appendChild(d);
    });
    dd.style.display = 'block';
  }
  input.addEventListener('focus', () => { input.select(); render(); });
  input.addEventListener('input', render);
  input.addEventListener('blur', () => { dd.style.display = 'none'; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      dd.style.display = 'none';
      const v = input.value;
      input.blur();
      go(v, true);
    } else if (e.key === 'Escape') {
      input.blur();
    }
  });
}

/* ---------- меню ---------- */
function closeMenu() { $('#menu').classList.remove('on'); }

function menuIconBtn(name, label, fn) {
  const g = el('div', 'gi');
  const c = el('div', 'c', icon(name, 24));
  const l = el('div');
  l.textContent = label;
  g.append(c, l);
  g.addEventListener('click', () => { closeMenu(); fn(); });
  return g;
}

function tile(title, valueFn, activeFn, onClick) {
  const t = el('div', 'tile');
  const top = el('div', 'tl');
  const a = el('span');
  a.textContent = title;
  const dot = el('span', 'dot');
  dot.style.width = '8px';
  dot.style.height = '8px';
  top.append(a, dot);
  const v = el('div', 'tv');
  t.append(top, v);
  function refresh() {
    const on = activeFn();
    t.classList.toggle('on', on);
    dot.style.visibility = on ? 'visible' : 'hidden';
    v.textContent = valueFn();
  }
  t.addEventListener('click', () => { onClick(); refresh(); });
  refresh();
  return t;
}

function openMenu() {
  const m = $('#menu');
  if (m.classList.contains('on')) { closeMenu(); return; }
  buildMenu();
  m.classList.add('on');
}

function buildMenu() {
  const m = $('#menu');
  m.innerHTML = '';
  const title = el('div', 'mt');
  title.textContent = 'Меню';
  m.appendChild(title);

  const grid = el('div', 'grid');
  [
    ['star', 'Закладки', showBookmarks],
    ['plus', 'В закладки', toggleBookmark],
    ['clock', 'История', showHistory],
    ['copy', 'Пароли', showPasswords],
    ['search', 'Поиск', openFind],
    ['copy', 'Копировать', copyUrl],
    ['trash', 'Очистить', clearAll],
    ['puzzle', 'Дополнения', showExtensions],
    ['download', 'Загрузки', showDownloads],
    ['clock', 'Вернуть вкладку', restoreClosedTab],
    ['search', 'Главный экран', showHomeSettings],
    ['download', 'Проверить обновления', () => { closeMenu(); window.api.checkUpdates(); }]
  ].forEach((x) => grid.appendChild(menuIconBtn(x[0], x[1], x[2])));
  m.appendChild(grid);

  const tiles = el('div', 'tiles');
  tiles.append(
    tile('БЛОК ТРЕКЕРОВ', () => (blockOn ? 'ВКЛ' : 'ВЫКЛ'), () => blockOn, () => {
      blockOn = !blockOn;
      store.set('block', blockOn);
      ['winMin','winMax','winClose'].forEach((id, i) => {
  const action = ['minimize','maximize','close'][i];
  const button = document.getElementById(id);
  if (button) button.addEventListener('click', () => window.api.windowControl(action));
});
window.api.setBlock(blockOn);
    }),
    tile('НОВАЯ ВКЛАДКА', () => 'Ctrl+T', () => false, () => { closeMenu(); newTab(); }),
    tile('ПОИСКОВИК', () => engine, () => false, () => buildEngines()),
    tile('ЗАБЛОКИРОВАНО', () => String(blocked), () => false, () => {})
  );
  m.appendChild(tiles);
}

function buildEngines() {
  const m = $('#menu');
  m.innerHTML = '';
  const title = el('div', 'mt');
  const back = el('button', 'ib', icon('back', 20));
  back.addEventListener('click', buildMenu);
  const tt = el('span');
  tt.textContent = 'Поисковик';
  title.append(back, tt);
  m.appendChild(title);
  Object.keys(ENGINES).forEach((name) => {
    const row = el('div', 'eng');
    const r = el('span', 'r' + (name === engine ? ' on' : ''));
    const n = el('span');
    n.textContent = name;
    row.append(r, n);
    row.addEventListener('click', () => { engine = name; store.set('engine', name); buildMenu(); });
    m.appendChild(row);
  });
}

/* ---------- боковая панель ---------- */
function closeDrawer() {
  $('#drawer').classList.remove('on');
  drawerRender = null;
}

function openDrawer(title, render, extra) {
  const d = $('#drawer');
  d.innerHTML = '';
  const h = el('div', 'dh');
  const t = el('div', 'dt');
  t.textContent = title;
  h.appendChild(t);
  if (extra) h.appendChild(extra);
  const c = el('button', 'ib', icon('close', 18));
  c.addEventListener('click', closeDrawer);
  h.appendChild(c);
  const body = el('div', 'db');
  d.append(h, body);
  drawerRender = () => { body.innerHTML = ''; render(body); };
  drawerRender();
  d.classList.add('on');
}

function listDrawer(title, key, withClear) {
  let extra = null;
  if (withClear) {
    extra = el('button', 'dtext');
    extra.textContent = 'Очистить';
    extra.addEventListener('click', () => { store.set(key, []); drawerRender(); });
  }
  openDrawer(title, (body) => {
    const list = store.get(key, []);
    if (!list.length) {
      const e = el('div', 'empty');
      e.textContent = 'Пусто';
      body.appendChild(e);
      return;
    }
    list.forEach((it) => {
      const row = el('div', 'row link');
      const box = el('div', 'tx2');
      const n = el('div', 'n');
      n.textContent = it.t;
      const i = el('div', 'i');
      i.textContent = it.u;
      box.append(n, i);
      const x = el('button', 'ib', icon('close', 16));
      x.title = 'Удалить';
      x.addEventListener('click', (e) => {
        e.stopPropagation();
        store.set(key, store.get(key, []).filter((y) => y.u !== it.u));
        drawerRender();
        updateStar();
      });
      row.append(box, x);
      row.addEventListener('click', () => { closeDrawer(); go(it.u, false); });
      body.appendChild(row);
    });
  }, extra);
}
function showBookmarks() { listDrawer('Закладки', 'bookmarks', false); }
async function showPasswords() {
  const extra = el('button', 'dtext');
  extra.textContent = 'Импорт CSV';
  extra.addEventListener('click', async () => {
    const result = await window.api.passwordImport();
    if (result && result.ok) {
      toast('Импортировано: ' + result.added + ', обновлено: ' + result.updated);
      if (drawerRender) drawerRender();
    } else if (result && !result.canceled) toast(result.error || 'Не удалось импортировать');
  });
  openDrawer('Менеджер паролей', (body) => {
    window.api.passwordList().then((items) => {
      if (!$('#drawer').classList.contains('on') || $('#drawer .dt').textContent !== 'Менеджер паролей') return;
      body.innerHTML = '';
      if (!items.length) {
        const empty = el('div', 'empty');
        empty.textContent = 'Сохранённых паролей пока нет. При входе на HTTPS-сайт браузер предложит сохранить пароль.';
        body.appendChild(empty);
        return;
      }
      items.forEach((item) => {
        const row = el('div', 'row');
        const name = el('div', 'n');
        name.textContent = item.origin;
        const login = el('div', 'i');
        login.textContent = item.username || 'Логин не указан';
        const actions = el('div', 'btns');
        actions.appendChild(pbtn('Копировать пароль', true, async () => {
          const ok = await window.api.passwordCopy(item.id);
          toast(ok ? 'Пароль скопирован' : 'Не удалось скопировать пароль');
        }));
        actions.appendChild(pbtn('Удалить', false, async () => {
          await window.api.passwordDelete(item.id);
          toast('Запись удалена');
          showPasswords();
        }));
        row.append(name, login, actions);
        body.appendChild(row);
      });
    }).catch(() => {
      const error = el('div', 'empty');
      error.textContent = 'Не удалось открыть хранилище паролей.';
      body.appendChild(error);
    });
  }, extra);
}


function showHistory() { listDrawer('История', 'history', true); }

/* ---------- загрузки ---------- */
function fmt(n) {
  if (!n || n < 0) return '0 Б';
  const u = ['Б', 'КБ', 'МБ', 'ГБ'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i === 0 ? Math.round(n) : n.toFixed(1)) + ' ' + u[i];
}

function dlAction(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['exe', 'msi', 'msix'].includes(ext)) return 'Установить';
  if (['mp3', 'm4a', 'ogg', 'oga', 'wav', 'flac', 'aac', 'opus'].includes(ext)) return 'Слушать';
  if (['mp4', 'mkv', 'webm', 'avi', 'mov', '3gp'].includes(ext)) return 'Смотреть';
  return 'Открыть';
}

function pbtn(text, filled, fn) {
  const b = el('button', 'pb' + (filled ? ' f' : ''));
  b.textContent = text;
  b.addEventListener('click', fn);
  return b;
}

function renderDownloads(body) {
  const list = [...dls.values()].sort((a, b) => b.id - a.id);
  if (!list.length) {
    const e = el('div', 'empty');
    e.textContent = 'Пока ничего не скачано';
    body.appendChild(e);
    return;
  }
  list.forEach((d) => {
    const row = el('div', 'row');
    const n = el('div', 'n');
    n.textContent = d.name;
    const i = el('div', 'i');
    row.append(n, i);
    const btns = el('div', 'btns');
    const running = d.state === 'progressing' || d.state === 'paused';
    if (running) {
      const bar = el('div', 'bar' + (d.total > 0 ? '' : ' ind'));
      const fill = el('div');
      fill.style.width = d.total > 0 ? Math.min(100, Math.round(d.received * 100 / d.total)) + '%' : '';
      bar.appendChild(fill);
      row.appendChild(bar);
      i.textContent = (d.state === 'paused' ? 'Пауза · ' : '') +
        (d.total > 0 ? Math.round(d.received * 100 / d.total) + '%  ·  ' + fmt(d.received) + ' из ' + fmt(d.total) : fmt(d.received));
      i.textContent += d.speed ? ' · ' + fmt(d.speed) + '/с' : '';
      btns.append(
        pbtn(d.state === 'paused' ? 'Продолжить' : 'Пауза', false, () => d.state === 'paused' ? window.api.dlResume(d.id) : window.api.dlPause(d.id)),
        pbtn('Отмена', false, () => window.api.dlCancel(d.id))
      );
    } else if (d.state === 'completed') {
      i.textContent = fmt(d.total || d.received);
      btns.append(
        pbtn(dlAction(d.name), true, () => window.api.dlOpen(d.id)),
        pbtn('В папке', false, () => window.api.dlShow(d.id)),
        pbtn('Удалить', false, () => window.api.dlDelete(d.id))
      );
    } else {
      i.textContent = d.state === 'cancelled' ? 'Отменено' : 'Ошибка загрузки';
      btns.appendChild(pbtn('Удалить', false, () => window.api.dlDelete(d.id)));
    }
    row.appendChild(btns);
    body.appendChild(row);
  });
}

function showDownloads() { openDrawer('Загрузки', renderDownloads); }

/* ---------- дополнения ---------- */
async function renderExtensions(body) {
  const note = el('div');
  note.style.cssText = 'margin:4px 4px 12px;font-size:12px;color:#8a8a8a;line-height:1.4';
  note.textContent = 'Подходят распакованные расширения Chrome: папка, где лежит manifest.json. Работает не всё: Electron поддерживает лишь часть функций расширений.';
  body.appendChild(note);
  const store = el('div');
  store.style.cssText = 'display:flex;gap:8px;margin:0 4px 12px';
  const inp = el('input');
  inp.placeholder = 'Ссылка из Chrome Web Store';
  inp.style.cssText = 'flex:1;min-width:0;height:36px;border:0;outline:0;border-radius:18px;background:#1c1c1e;color:#fff;padding:0 14px;font:inherit;font-size:13px';
  const go = pbtn('Установить', true, async () => {
    if (!inp.value.trim()) return;
    toast('Скачиваю…');
    const r = await window.api.extStore(inp.value);
    if (r && r.ok) { toast('Расширение установлено'); drawerRender(); }
    else toast((r && r.error) || 'Ошибка');
  });
  store.append(inp, go);
  body.appendChild(store);
  let list = [];
  try { list = await window.api.extList(); } catch (e) { list = []; }
  if (!list.length) {
    const e = el('div', 'empty');
    e.textContent = 'Расширений нет';
    body.appendChild(e);
    return;
  }
  list.forEach((x) => {
    const row = el('div', 'row');
    const n = el('div', 'n');
    n.textContent = x.name;
    const i = el('div', 'i');
    i.textContent = 'v' + x.version + (x.description ? ' · ' + x.description : '');
    const btns = el('div', 'btns');
    if (x.popup) btns.appendChild(pbtn('Окно', true, () => window.api.extPopup(x.id)));
    btns.appendChild(pbtn('Удалить', false, async () => {
      await window.api.extRemove(x.id);
      toast('Расширение удалено');
      drawerRender();
    }));
    row.append(n, i, btns);
    body.appendChild(row);
  });
}

function showExtensions() {
  const add = el('button', 'dtext');
  add.textContent = '+ Добавить';
  add.addEventListener('click', async () => {
    const r = await window.api.extAdd();
    if (r && r.error) toast(r.error);
    else if (r && r.ok) { toast('Расширение добавлено'); drawerRender(); }
  });
  openDrawer('Дополнения', renderExtensions, add);
}

/* ---------- поиск по странице ---------- */
function openFind() {
  if (!active || active.home) { toast('Сначала откройте страницу'); return; }
  $('#find').classList.add('on');
  $('#findInput').focus();
  $('#findInput').select();
}
function closeFind() {
  $('#find').classList.remove('on');
  $('#findCount').textContent = '';
  if (active && !active.home) safe(() => active.view.stopFindInPage('clearSelection'));
}
function findNext(forward) {
  const q = $('#findInput').value;
  if (!q || !active || active.home) return;
  safe(() => active.view.findInPage(q, { forward, findNext: true }));
}

/* ---------- прочее ---------- */
function copyUrl() {
  if (!active || active.home || !active.url) { toast('Сначала откройте страницу'); return; }
  const done = () => toast('Ссылка скопирована');
  if (navigator.clipboard) navigator.clipboard.writeText(active.url).then(done, () => toast('Не удалось скопировать'));
  else toast('Не удалось скопировать');
}

async function clearAll() {
  await window.api.clearData();
  store.set('history', []);
  store.set('recent', []);
  toast('Данные очищены');
}

const weatherPrefs = store.get('weatherPrefs', { city: '' });
const weatherCodes = {
  0: 'Ясно', 1: 'Преимущественно ясно', 2: 'Переменная облачность', 3: 'Пасмурно',
  45: 'Туман', 48: 'Изморозь', 51: 'Морось', 53: 'Морось', 55: 'Сильная морось',
  61: 'Небольшой дождь', 63: 'Дождь', 65: 'Сильный дождь', 71: 'Небольшой снег',
  73: 'Снег', 75: 'Сильный снег', 80: 'Ливень', 81: 'Ливень', 82: 'Сильный ливень',
  95: 'Гроза', 96: 'Гроза с градом', 99: 'Сильная гроза'
};
async function loadWeather() {
  const out = $('#weatherText');
  if (!weatherPrefs.city) { out.textContent = 'Погода: выберите город'; return; }
  out.textContent = 'Загружаем погоду…';
  try {
    const geoUrl = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(weatherPrefs.city) + '&count=1&language=ru&format=json';
    const geoRes = await fetch(geoUrl);
    if (!geoRes.ok) throw new Error('Город не найден');
    const geo = await geoRes.json();
    if (!geo.results || !geo.results.length) throw new Error('Город не найден');
    const place = geo.results[0];
    const forecastUrl = 'https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude + '&longitude=' + place.longitude + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1';
    const forecastRes = await fetch(forecastUrl);
    if (!forecastRes.ok) throw new Error('Погода недоступна');
    const data = await forecastRes.json();
    const current = data.current;
    const daily = data.daily;
    const condition = weatherCodes[current.weather_code] || 'Переменная погода';
    out.textContent = place.name + (place.country ? ', ' + place.country : '') + ' · ' +
      Math.round(current.temperature_2m) + '°C · ' + condition +
      ' · ощущается ' + Math.round(current.apparent_temperature) + '° · ветер ' +
      Math.round(current.wind_speed_10m) + ' км/ч · ' +
      Math.round(daily.temperature_2m_min[0]) + '°…' + Math.round(daily.temperature_2m_max[0]) + '°';
  } catch (error) {
    out.textContent = 'Не удалось загрузить погоду. Проверьте город и интернет.';
  }
}
function chooseWeatherCity() {
  const city = prompt('Введите город для погоды:', weatherPrefs.city || '');
  if (city === null) return;
  weatherPrefs.city = city.trim();
  store.set('weatherPrefs', weatherPrefs);
  loadWeather();
}

function updateBlockedText() {
  $('#blockedText').textContent = 'ТРЕКЕРОВ ЗАБЛОКИРОВАНО  ·  ' + blocked;
}

function tick() {
  const d = new Date();
  $('#clock').textContent = homePrefs.clockFormat === '12' ? d.toLocaleTimeString('ru-RU', { hour: 'numeric', minute: '2-digit', hour12: true }) : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  $('#date').textContent = d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
}

function shortcut(k) {
  if (k === 't') newTab();
  else if (k === 'w') closeTab(active);
  else if (k === 'l') { if (active.home) $('#homeInput').focus(); else $('#urlInput').focus(); }
  else if (k === 'f') openFind();
  else if (k === 'r') reload();
  else if (k === 'back') goBack();
  else if (k === 'forward') goFwd();
}

/* ---------- запуск ---------- */
document.querySelectorAll('[data-icon]').forEach((e) => { e.innerHTML = icon(e.dataset.icon, e.id.startsWith('find') ? 18 : 20); });

renderShortcuts();
applyHomePrefs();

attachRecent($('#urlInput'));
attachRecent($('#homeInput'));

$('#winMin').addEventListener('click', () => window.api.windowControl('minimize'));
$('#winMax').addEventListener('click', () => window.api.windowControl('maximize'));
$('#winClose').addEventListener('click', () => window.api.windowControl('close'));

$('#bBack').addEventListener('click', goBack);
$('#bFwd').addEventListener('click', goFwd);
$('#bReload').addEventListener('click', reload);
$('#bHome').addEventListener('click', goHome);
$('#eRetry').addEventListener('click', () => {
  if (!active || !active.err) return;
  const u = active.err.url;
  active.err = null;
  $('#err').classList.remove('on');
  active.view.src = u;
  safe(() => active.view.loadURL(u));
});
$('#bStar').addEventListener('click', toggleBookmark);
$('#bDl').addEventListener('click', showDownloads);
$('#bExt').addEventListener('click', showExtensions);
$('#bMenu').addEventListener('click', (e) => { e.stopPropagation(); openMenu(); });
$('#findUp').addEventListener('click', () => findNext(false));
$('#findDown').addEventListener('click', () => findNext(true));
$('#findClose').addEventListener('click', closeFind);
$('#findInput').addEventListener('input', () => {
  const q = $('#findInput').value;
  if (!active || active.home) return;
  if (q) safe(() => active.view.findInPage(q));
  else { $('#findCount').textContent = ''; safe(() => active.view.stopFindInPage('clearSelection')); }
});
$('#findInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') findNext(!e.shiftKey);
  else if (e.key === 'Escape') closeFind();
});

document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('#menu') && !e.target.closest('#bMenu')) closeMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey) {
    const k = e.key.toLowerCase();
    if (['t', 'w', 'l', 'f', 'r'].includes(k)) { e.preventDefault(); shortcut(k); }
  } else if (e.key === 'F5') { e.preventDefault(); shortcut('r'); }
  else if (e.altKey && e.key === 'ArrowLeft') shortcut('back');
  else if (e.altKey && e.key === 'ArrowRight') shortcut('forward');
});

window.api.onBlocked((n) => {
  blocked += n;
  store.set('blocked', blocked);
  updateBlockedText();
});
window.api.onOpenTab((u) => newTab(u));
window.api.onShortcut(shortcut);
window.api.onDownload((d) => {
  dls.set(d.id, d);
  if (!seenDl.has(d.id)) { seenDl.add(d.id); showDownloads(); }
  else if (drawerRender && $('#drawer .dt').textContent === 'Загрузки') drawerRender();
});
window.api.onDownloadRemoved((id) => {
  dls.delete(id);
  if (drawerRender && $('#drawer .dt').textContent === 'Загрузки') drawerRender();
});

window.api.setBlock(blockOn);
updateBlockedText();
$('#clockSettings').addEventListener('click', showHomeSettings);
$('#weatherCity').addEventListener('click', chooseWeatherCity);
$('#weatherRefresh').addEventListener('click', loadWeather);
loadWeather();
tick();
setInterval(tick, 1000);
const savedSession = store.get('sessionTabs', []);
if (savedSession.length) {
  restoringSession = true;
  savedSession.forEach(item => newTab(item.url || ''));
  const wanted = Math.min(store.get('activeSessionIndex', savedSession.length - 1), tabs.length - 1);
  if (tabs[wanted]) activate(tabs[wanted]);
  restoringSession = false;
} else newTab();
window.addEventListener('beforeunload', saveSession);
window.addEventListener('pagehide', saveSession);
