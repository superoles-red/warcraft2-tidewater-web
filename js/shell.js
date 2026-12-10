import {importGamePackage, readGamePackage, shareGameBuild} from './game-package.js';

const VERSION = '1.0.0';
const LANG_KEY = 'wc2web.lang';
const GAME_LANG_KEY = 'tidewater-language';
const managing = new URLSearchParams(location.search).has('manage');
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
  installRequested: false,
  standalone: false,
  package: null,
  importing: false,
  opening: false,
  packageStatus: '',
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
  const saved = safeGet(GAME_LANG_KEY) || safeGet(LANG_KEY);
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
  if (navigator.userAgentData?.platform === 'Android' || /Android/i.test(ua)) return 'android';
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
  return isStandalone() ? (managing ? 'add-files' : 'home') : 'install';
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
  renderPackage();
}

async function setLanguage(lang) {
  const next = LOCALES.includes(lang) ? lang : 'en';
  state.lang = next;
  safeSet(LANG_KEY, next);
  safeSet(GAME_LANG_KEY, next);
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
  renderPackage();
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
  document.querySelectorAll('[data-play]').forEach(node => node.addEventListener('click', openGame));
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
  if (isStandalone() || state.installRequested) {
    const installed = byId('platform-installed');
    if (installed) installed.hidden = false;
  } else {
    const platform = detectPlatform();
    const block = byId('platform-' + platform);
    if (block) block.hidden = false;
  }
  const androidButton = byId('install-button');
  const desktopButton = byId('install-button-desktop');
  if (androidButton) androidButton.hidden = !state.prompt;
  if (desktopButton) desktopButton.hidden = !state.prompt;
  const settingsInstall = byId('settings-install');
  if (settingsInstall) settingsInstall.hidden = isStandalone();
}

function showInstalledInstructions() {
  state.prompt = null;
  state.installRequested = true;
  renderPlatform();
}

async function promptInstall() {
  if (!state.prompt) return;
  const prompt = state.prompt;
  state.prompt = null;
  renderPlatform();
  try {
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === 'accepted') showInstalledInstructions();
  } catch {
    // The browser's install menu remains available.
  }
}

function wireInstall() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    state.prompt = event;
    renderPlatform();
  });
  window.addEventListener('appinstalled', showInstalledInstructions);
  const androidButton = byId('install-button');
  const desktopButton = byId('install-button-desktop');
  if (androidButton) androidButton.addEventListener('click', promptInstall);
  if (desktopButton) desktopButton.addEventListener('click', promptInstall);
  byId('share-build-action').addEventListener('click', () => shareGameBuild(state.lang));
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

// ---------- game package ----------

function renderPackage() {
  document.querySelectorAll('[data-play]').forEach(button => {
    button.hidden = !state.package;
    button.disabled = state.opening || state.importing;
  });
  const progress = byId('package-progress');
  progress.hidden = !state.importing;
  byId('dropzone').disabled = state.importing || state.opening;
  const key = state.packageStatus || (state.package ? 'files.ready' : '');
  for (const id of ['home-package-status', 'package-status']) {
    const status = byId(id);
    status.hidden = !key;
    status.textContent = key ? dict(key, status.dataset.fallback) : '';
  }
}

async function openGame() {
  if (!isStandalone() || state.importing || state.opening || !state.package) return;
  state.opening = true;
  state.packageStatus = 'files.opening';
  renderPackage();
  if (await waitForGameWorker()) {
    if (!safeGet(GAME_LANG_KEY)) safeSet(GAME_LANG_KEY, state.lang);
    location.replace(new URL('./play/index.html', location.href));
    return;
  }
  state.opening = false;
  state.packageStatus = 'files.connection';
  renderPackage();
}

async function handleSelection(file) {
  if (!file || state.importing || state.opening || !isStandalone()) return;
  state.importing = true;
  state.packageStatus = 'files.checking';
  const progress = byId('package-progress');
  progress.removeAttribute('value');
  renderPackage();
  try {
    state.package = await importGamePackage(file, {onProgress: ({loaded, total}) => {
      progress.max = total;
      progress.value = loaded;
    }});
    state.packageStatus = 'files.ready';
  } catch (error) {
    if (error.name === 'QuotaExceededError') state.packageStatus = 'files.storageFull';
    else if (error.code === 'profileUnavailable') state.packageStatus = 'files.connection';
    else state.packageStatus = 'files.errorText';
    return;
  } finally {
    state.importing = false;
    renderPackage();
  }
  await openGame();
}

function wireFiles() {
  const dropzone = byId('dropzone');
  const input = byId('file-input');
  dropzone.addEventListener('click', () => { input.value = ''; input.click(); });
  input.addEventListener('change', () => handleSelection(input.files[0]));
  dropzone.addEventListener('dragover', event => { event.preventDefault(); });
  dropzone.addEventListener('drop', event => {
    event.preventDefault();
    if (event.dataTransfer?.files.length === 1) handleSelection(event.dataTransfer.files[0]);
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

function gameWorkerInfo(worker) {
  if (!worker) return Promise.resolve(false);
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = result => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(result);
    };
    const timer = setTimeout(() => finish(false), 700);
    channel.port1.onmessage = event => finish(event.data?.game === true);
    try { worker.postMessage({type: 'WC2_SHELL_INFO'}, [channel.port2]); }
    catch { finish(false); }
  });
}

function waitForGameWorker() {
  const service = navigator.serviceWorker;
  if (!service) return Promise.resolve(false);
  return new Promise(resolve => {
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      service.removeEventListener('controllerchange', check);
      resolve(result);
    };
    const check = async () => {
      if (await gameWorkerInfo(service.controller)) finish(true);
    };
    const timer = setTimeout(() => finish(false), 12000);
    service.addEventListener('controllerchange', check);
    check();
  });
}

function registerServiceWorker() {
  const service = navigator.serviceWorker;
  if (!service) { setOffline('unavailable'); return; }
  const startingController = service.controller;
  if (startingController && !isStandalone()) {
    service.addEventListener('controllerchange', () => {
      if (service.controller && service.controller !== startingController) location.reload();
    });
  }
  service.register('./sw.js', {updateViaCache: 'none'}).catch(() => {});
  waitForGameWorker().then(ready => setOffline(ready ? 'ready' : 'unavailable'));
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
}

async function init() {
  setStandalone(
    window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches ||
    navigator.standalone === true,
  );
  state.lang = detectLanguage();
  renderRoute(currentHashRoute() || defaultRoute(), { focus: false });
  wireNavigation();
  wireInstall();
  wireFiles();
  wireGlobal();
  try {
    applyDict(await loadLocale(state.lang));
  } catch (error) {
    document.documentElement.lang = state.lang;
  }
  renderPlatform();
  registerServiceWorker();
  if (isStandalone()) state.package = await readGamePackage().catch(() => null);
  renderPackage();
  if (state.package && !managing && !currentHashRoute()) openGame();
  document.documentElement.dataset.shell = 'ready';
  document.documentElement.dataset.version = VERSION;
  window.__WC2_SHELL__ = Object.freeze({
    version: VERSION,
    get route() { return state.route; },
    get standalone() { return state.standalone; },
  });
}

init();
