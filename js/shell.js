// Warcraft II Web — R2 onboarding shell.
//
// Two jobs:
//  1. Explain how to install the PWA. The app is usable only when installed:
//     there is no "continue in the browser" path.
//  2. Let the player pick any game files, inspect them locally and tell them
//     what was found or what is missing. Nothing is uploaded or stored yet;
//     packing/storage are the next steps (W2-012/W2-013).

import {
  analyzeSelection,
  baseName,
  collectDroppedItems,
  collectInputFiles,
  formatBytes,
  KIND,
} from './intake.js';

const VERSION = '0.2.1-r2';
const LANG_KEY = 'wc2web.lang';
const LOCALES = ['en', 'ru'];
const PUBLIC_ROUTES = new Set(['install', 'about']);
const ROUTES = {
  install: 'screen-install',
  home: 'screen-home',
  'add-files': 'screen-add-files',
  settings: 'screen-settings',
  about: 'screen-about',
};

const state = {
  dict: {},
  lang: 'en',
  route: 'install',
  offline: 'checking',
  prompt: null,
  standalone: false,
  selection: null,
};

function byId(id) {
  return document.getElementById(id);
}

function dict(key, fallback) {
  const value = state.dict[key];
  return typeof value === 'string' && value ? value : (fallback || '');
}

function safeGet(key) {
  try { return localStorage.getItem(key); } catch (error) { return null; }
}

function safeSet(key, value) {
  try { localStorage.setItem(key, value); } catch (error) { /* private mode */ }
}

function detectLanguage() {
  const saved = safeGet(LANG_KEY);
  if (saved && LOCALES.includes(saved)) return saved;
  const languages = navigator.languages && navigator.languages.length
    ? navigator.languages
    : [navigator.language || 'en'];
  for (const tag of languages) {
    if (String(tag).toLowerCase().startsWith('ru')) return 'ru';
  }
  return 'en';
}

function detectPlatform() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

function isStandalone() {
  return state.standalone;
}

function currentHashRoute() {
  const raw = String(location.hash || '').replace(/^#/, '');
  return Object.prototype.hasOwnProperty.call(ROUTES, raw) ? raw : null;
}

function routeAllowed(route) {
  return isStandalone() || PUBLIC_ROUTES.has(route);
}

function guardedRoute(route) {
  return routeAllowed(route) ? route : 'install';
}

function defaultRoute() {
  return isStandalone() ? 'home' : 'install';
}

// ---------- language ----------

async function loadLocale(lang) {
  const url = new URL('../locales/' + lang + '.json', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('locale unavailable');
  return response.json();
}

function applyDict(data) {
  state.dict = data || {};
  document.querySelectorAll('[data-i18n]').forEach(node => {
    const value = state.dict[node.dataset.i18n];
    if (typeof value === 'string' && value.trim()) node.textContent = value;
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach(node => {
    const value = state.dict[node.dataset.i18nAriaLabel];
    if (typeof value === 'string' && value.trim()) node.setAttribute('aria-label', value);
  });
  document.querySelectorAll('[data-language-toggle]').forEach(button => {
    button.textContent = state.lang === 'ru' ? 'EN' : 'RU';
  });
  document.querySelectorAll('[data-lang]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.lang === state.lang));
  });
  document.querySelectorAll('[data-version]').forEach(node => { node.textContent = VERSION; });
  const metaTitle = state.dict['meta.title'];
  if (metaTitle) document.title = metaTitle;
  const metaDescription = state.dict['meta.description'];
  if (metaDescription) {
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', metaDescription);
  }
  document.documentElement.lang = state.lang;
  setOffline(state.offline);
  updateTitle();
  renderPlatform();
}

async function setLanguage(lang) {
  const next = LOCALES.includes(lang) ? lang : 'en';
  state.lang = next;
  safeSet(LANG_KEY, next);
  try {
    applyDict(await loadLocale(next));
  } catch (error) {
    document.documentElement.lang = next;
  }
}

// ---------- routing ----------

function updateTitle() {
  const screen = byId(ROUTES[state.route]);
  if (state.route === 'home' || !screen) {
    const title = state.dict['meta.title'];
    if (title) document.title = title;
    return;
  }
  const heading = screen.querySelector('h1');
  const name = heading && heading.textContent ? heading.textContent : state.route;
  document.title = name + ' · Warcraft II Web';
}

function renderRoute(route, options) {
  const requested = ROUTES[route] ? route : defaultRoute();
  const next = guardedRoute(requested);
  if (requested !== next && location.hash) {
    try { history.replaceState(null, '', '#' + next); } catch (error) { /* ignore */ }
  }
  state.route = next;
  Object.keys(ROUTES).forEach(name => {
    const screen = byId(ROUTES[name]);
    if (screen) screen.hidden = name !== next;
  });
  updateTitle();
  if (!options || options.focus !== false) {
    const screen = byId(ROUTES[next]);
    const heading = screen && screen.querySelector('h1');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

function navigate(route) {
  if (!ROUTES[route]) return;
  const safe = guardedRoute(route);
  const target = '#' + safe;
  if (location.hash !== target) {
    location.hash = target;
  } else {
    renderRoute(safe);
  }
}

function wireNavigation() {
  window.addEventListener('hashchange', () => {
    renderRoute(currentHashRoute() || defaultRoute());
  });
  document.querySelectorAll('[data-nav]').forEach(node => {
    node.addEventListener('click', () => navigate(node.dataset.nav));
  });
}

// ---------- install ----------

function setStandalone(value) {
  state.standalone = Boolean(value);
  document.documentElement.dataset.standalone = String(state.standalone);
}

function renderPlatform() {
  const screen = byId('screen-install');
  if (!screen) return;
  const groups = ['platform-ios', 'platform-android', 'platform-desktop', 'platform-installed'];
  groups.forEach(id => { const node = byId(id); if (node) node.hidden = true; });
  if (isStandalone()) {
    const installed = byId('platform-installed');
    if (installed) installed.hidden = false;
  } else {
    const platform = detectPlatform();
    const block = byId('platform-' + platform);
    if (block) block.hidden = false;
  }
  const iosButton = byId('install-button');
  const desktopButton = byId('install-button-desktop');
  if (iosButton) iosButton.hidden = !state.prompt;
  if (desktopButton) desktopButton.hidden = !state.prompt;
  const settingsInstall = byId('settings-install');
  if (settingsInstall) settingsInstall.hidden = isStandalone();
}

async function promptInstall() {
  if (!state.prompt) return;
  const prompt = state.prompt;
  state.prompt = null;
  renderPlatform();
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice && choice.outcome === 'accepted') {
      setStandalone(true);
      navigate('home');
    }
  } catch (error) {
    renderPlatform();
  } finally {
    state.prompt = null;
    renderPlatform();
  }
}

function wireInstall() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    state.prompt = event;
    renderPlatform();
  });
  window.addEventListener('appinstalled', () => {
    state.prompt = null;
    setStandalone(true);
    renderPlatform();
    navigate('home');
  });
  const iosButton = byId('install-button');
  const desktopButton = byId('install-button-desktop');
  if (iosButton) iosButton.addEventListener('click', promptInstall);
  if (desktopButton) desktopButton.addEventListener('click', promptInstall);
  const settingsInstall = byId('settings-install');
  if (settingsInstall) settingsInstall.addEventListener('click', () => navigate('install'));
  const query = window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
  const sync = () => {
    setStandalone(query.matches || navigator.standalone === true);
    renderPlatform();
    if (isStandalone() && state.route === 'install') navigate('home');
    if (!isStandalone() && !PUBLIC_ROUTES.has(state.route)) navigate('install');
  };
  if (typeof query.addEventListener === 'function') query.addEventListener('change', sync);
  sync();
}

// ---------- files ----------

function resetFilePanels() {
  const result = byId('result');
  const error = byId('error');
  if (result) result.hidden = true;
  if (error) error.hidden = true;
  state.selection = null;
}

function showChecking() {
  const result = byId('result');
  const error = byId('error');
  if (error) error.hidden = true;
  if (result) {
    result.hidden = false;
    result.querySelectorAll('.rows li').forEach(row => {
      row.dataset.found = 'none';
      const value = row.querySelector('[data-state]');
      if (value) value.textContent = '—';
    });
    const line = byId('result-line');
    if (line) {
      line.className = 'status-line';
      line.textContent = dict('files.checking', 'Checking…');
    }
    const note = byId('result-note');
    if (note) note.hidden = true;
    const details = byId('result-details');
    if (details) details.textContent = '';
  }
}

function renderResult(summary) {
  const result = byId('result');
  const error = byId('error');
  if (error) error.hidden = true;
  if (!result) return;
  result.hidden = false;

  const roles = ['war2dat', 'war2patch', 'install'];
  roles.forEach(role => {
    const row = result.querySelector('[data-row="' + role + '"]');
    if (!row) return;
    const found = summary.found[role];
    const value = row.querySelector('[data-state]');
    if (found) {
      row.dataset.found = 'true';
      if (value) value.textContent = dict('files.found', 'found');
    } else {
      row.dataset.found = role === 'war2dat' ? 'false' : 'none';
      if (value) value.textContent = role === 'war2dat'
        ? dict('files.missing', 'not found')
        : '—';
    }
  });

  let statusKey = 'resultUnknown';
  if (summary.status === 'ok') statusKey = 'resultOk';
  else if (summary.status === 'dos') statusKey = 'resultDos';
  else if (summary.status === 'installer') statusKey = 'resultInstaller';
  else if (summary.status === 'unsupportedArchive') statusKey = summary.containers.rar ? 'resultRar' : 'result7z';
  else if (summary.status === 'archiveImage') statusKey = 'resultArchiveImage';
  else if (summary.status === 'archiveNested') statusKey = 'resultArchiveNested';
  else if (summary.status === 'discImage') statusKey = 'resultDiscImage';
  else if (summary.status === 'archiveNoFiles') statusKey = summary.containers.iso ? 'resultIsoEmpty' : 'resultArchiveNoFiles';
  const line = byId('result-line');
  if (line) {
    line.className = 'status-line ' + (summary.status === 'ok' ? 'ok' : summary.status === 'notFound' ? 'bad' : 'warn');
    line.textContent = dict('files.' + statusKey, statusKey);
  }
  const note = byId('result-note');
  if (note) note.hidden = summary.status !== 'ok';

  const details = byId('result-details');
  if (details) {
    const lines = [];
    lines.push(dict('files.detailsFiles', 'Files') + ': ' + summary.files + ' (' + formatBytes(summary.bytes) + ')');
    const parts = [];
    if (summary.containers.zip) parts.push('ZIP ' + summary.containers.zip);
    if (summary.containers.iso) parts.push('ISO ' + summary.containers.iso);
    if (summary.containers.rar) parts.push('RAR ' + summary.containers.rar);
    if (summary.containers['7z']) parts.push('7z ' + summary.containers['7z']);
    if (summary.containers.exe) parts.push('EXE ' + summary.containers.exe);
    if (parts.length) lines.push(dict('files.detailsContainers', 'Archives') + ': ' + parts.join(', '));
    roles.forEach(role => {
      const found = summary.found[role];
      lines.push(role + ': ' + (found
        ? found.path + ' (' + formatBytes(found.size) + (found.inside ? ', ' + dict('files.detailsInside', 'inside archive') : '') + ')'
        : dict('files.detailsNone', 'not found')));
    });
    const unrecognised = (summary.entries || [])
      .filter(entry => entry.kind === KIND.MPQ && !entry.inside && !Object.values(summary.found).some(found => found && found.path === entry.path))
      .map(entry => entry.path);
    if (unrecognised.length) lines.push(dict('files.detailsUnrecognised', 'Other MPQ files') + ': ' + unrecognised.slice(0, 10).join(', '));
    if (summary.dos) lines.push(dict('files.detailsDos', 'DOS data found'));
    const signalNames = summary.signals && summary.signals.names ? summary.signals.names : [];
    if (signalNames.length) lines.push(dict('files.detailsSignals', 'Installers / other archives') + ': ' + signalNames.join(', '));
    details.textContent = lines.join('\n');
  }
  result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function showError() {
  const result = byId('result');
  const error = byId('error');
  if (result) result.hidden = true;
  if (error) error.hidden = false;
  const text = byId('error-text');
  if (text) text.textContent = dict('files.errorText', 'Could not read the selection. Try a folder or fewer files.');
}

async function handleSelection(items) {
  if (!items || !items.length) return;
  showChecking();
  try {
    const summary = await analyzeSelection(items);
    state.selection = summary;
    renderResult(summary);
  } catch (error) {
    showError();
  }
}

function wireFiles() {
  const dropzone = byId('dropzone');
  const fileInput = byId('file-input');
  const folderInput = byId('folder-input');
  const folderButton = byId('choose-folder');
  if (!dropzone || !fileInput) return;

  const openFiles = () => { fileInput.value = ''; fileInput.click(); };
  dropzone.addEventListener('click', openFiles);
  dropzone.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openFiles();
    }
  });
  fileInput.addEventListener('change', async () => {
    await handleSelection(await collectInputFiles(fileInput));
  });
  if (folderInput && folderButton) {
    folderInput.addEventListener('change', async () => {
      await handleSelection(await collectInputFiles(folderInput));
    });
    folderButton.addEventListener('click', () => {
      folderInput.value = '';
      folderInput.click();
    });
    if (detectPlatform() === 'ios' || !('webkitdirectory' in folderInput)) folderButton.hidden = true;
  }

  let depth = 0;
  dropzone.addEventListener('dragenter', event => {
    event.preventDefault();
    depth += 1;
    dropzone.classList.add('over');
  });
  dropzone.addEventListener('dragover', event => {
    event.preventDefault();
  });
  dropzone.addEventListener('dragleave', event => {
    event.preventDefault();
    depth = Math.max(0, depth - 1);
    if (!depth) dropzone.classList.remove('over');
  });
  dropzone.addEventListener('drop', async event => {
    event.preventDefault();
    depth = 0;
    dropzone.classList.remove('over');
    if (!event.dataTransfer) return;
    await handleSelection(await collectDroppedItems(event.dataTransfer));
  });

  const again = byId('pick-again');
  if (again) again.addEventListener('click', () => { resetFilePanels(); openFiles(); });
  const errorAgain = byId('error-again');
  if (errorAgain) errorAgain.addEventListener('click', () => { resetFilePanels(); openFiles(); });
}

// ---------- help sheet ----------

function wireHelp() {
  const dialog = byId('help-dialog');
  if (!dialog) return;
  const open = () => {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };
  document.querySelectorAll('[data-open-help]').forEach(node => node.addEventListener('click', open));
  ['help-close', 'help-ok'].forEach(id => {
    const button = byId(id);
    if (button) button.addEventListener('click', () => dialog.close());
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  document.querySelectorAll('.query').forEach(button => {
    button.addEventListener('click', async () => {
      const value = button.dataset.copy || '';
      try {
        await navigator.clipboard.writeText(value);
        button.classList.add('copied');
        setTimeout(() => button.classList.remove('copied'), 1400);
      } catch (error) {
        const feedback = button.querySelector('small');
        if (feedback) {
          const original = feedback.textContent;
          feedback.textContent = dict('help.copied', 'Copied');
          setTimeout(() => { feedback.textContent = original; }, 1400);
        }
      }
    });
  });
}

// ---------- offline / PWA ----------

function setOffline(kind) {
  state.offline = kind;
  const node = byId('offline-state');
  if (!node) return;
  const key = kind === 'ready'
    ? 'settings.offlineReady'
    : kind === 'unavailable' ? 'settings.offlineUnavailable' : 'settings.offlineChecking';
  const value = state.dict[key];
  if (typeof value === 'string') node.textContent = value;
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') {
    setOffline('unavailable');
    return;
  }
  navigator.serviceWorker.register('./sw.js')
    .then(() => setOffline('ready'))
    .catch(() => setOffline('unavailable'));
}

// ---------- boot ----------

function wireGlobal() {
  document.querySelectorAll('[data-language-toggle]').forEach(button => {
    button.addEventListener('click', () => setLanguage(state.lang === 'ru' ? 'en' : 'ru'));
  });
  document.querySelectorAll('[data-lang]').forEach(button => {
    button.addEventListener('click', () => {
      if (button.dataset.lang !== state.lang) setLanguage(button.dataset.lang);
    });
  });
  window.addEventListener('online', () => setOffline(state.offline));
}

async function init() {
  setStandalone(
    window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches ||
    navigator.standalone === true,
  );
  state.lang = detectLanguage();
  wireNavigation();
  wireInstall();
  wireFiles();
  wireHelp();
  wireGlobal();
  renderRoute(currentHashRoute() || defaultRoute(), { focus: false });
  try {
    applyDict(await loadLocale(state.lang));
  } catch (error) {
    document.documentElement.lang = state.lang;
  }
  renderPlatform();
  registerServiceWorker();
  document.documentElement.dataset.shell = 'ready';
  document.documentElement.dataset.version = VERSION;
  window.__WC2_SHELL__ = Object.freeze({
    version: VERSION,
    get route() { return state.route; },
    get standalone() { return state.standalone; },
  });
}

init();
