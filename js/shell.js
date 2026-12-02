// Warcraft II Web — R1 shell.
// No game data, no analytics, no external requests. Everything in this file is
// our own UI code. The engine is loaded only in later releases.

const VERSION = '0.1.0-r1';
const SOURCE_URL = 'https://github.com/superoles-red/warcraft2-tidewater-web';
const STORAGE_KEY = 'wc2web.lang';
const LOCALES = ['en', 'ru'];
const ROUTES = {
  'home': 'screen-home',
  'add-files': 'screen-add-files',
  'install': 'screen-install',
  'about': 'screen-about',
  'settings': 'screen-settings',
};

const state = {
  dict: {},
  lang: 'en',
  route: 'home',
  deferredPrompt: null,
};

let toastTimer;

function byId(id) {
  return document.getElementById(id);
}

function showToast(message, tone) {
  const node = byId('toast');
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4200);
}

function detectLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && LOCALES.includes(saved)) return saved;
  } catch (error) { /* storage can be unavailable; fall through */ }
  const languages = navigator.languages && navigator.languages.length
    ? navigator.languages
    : [navigator.language || 'en'];
  for (const tag of languages) {
    if (String(tag).toLowerCase().startsWith('ru')) return 'ru';
  }
  return 'en';
}

async function loadLocale(lang) {
  const url = new URL('../locales/' + lang + '.json', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('locale ' + lang + ' is unavailable');
  return response.json();
}

function applyDict(dict) {
  state.dict = dict || {};
  document.querySelectorAll('[data-i18n]').forEach(node => {
    const value = state.dict[node.dataset.i18n];
    if (typeof value === 'string' && value.trim()) node.textContent = value;
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach(node => {
    const value = state.dict[node.dataset.i18nAriaLabel];
    if (typeof value === 'string' && value.trim()) node.setAttribute('aria-label', value);
  });
  const title = state.dict['meta.title'];
  if (title) document.title = title;
  const description = state.dict['meta.description'];
  if (description) {
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', description);
  }
  document.querySelectorAll('[data-lang]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.lang === state.lang));
  });
  document.documentElement.lang = state.lang;
  setOfflineState(state.offline || 'checking');
  updateRouteTitle();
}

function updateRouteTitle() {
  if (state.route === 'home') {
    document.title = state.dict['meta.title'] || 'Warcraft II Web';
    return;
  }
  const screen = byId(ROUTES[state.route]);
  const heading = screen && screen.querySelector('h1');
  const name = heading && heading.textContent ? heading.textContent : state.route;
  document.title = name + ' · Warcraft II Web';
}

function setOfflineState(kind) {
  state.offline = kind;
  const node = byId('offline-state');
  if (!node) return;
  const key = kind === 'ready'
    ? 'settings.offlineReady'
    : kind === 'unavailable' ? 'settings.offlineUnavailable' : 'settings.offlineChecking';
  const value = state.dict[key];
  if (typeof value === 'string') node.textContent = value;
}

function routeName() {
  const raw = String(location.hash || '').replace(/^#/, '');
  return Object.prototype.hasOwnProperty.call(ROUTES, raw) ? raw : 'home';
}

function renderRoute(options) {
  const name = routeName();
  const first = !options || options.first !== false;
  state.route = name;
  Object.keys(ROUTES).forEach(route => {
    const screen = byId(ROUTES[route]);
    if (screen) screen.hidden = route !== name;
  });
  document.querySelectorAll('[data-nav]').forEach(link => {
    if (link.dataset.nav === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  updateRouteTitle();
  if (!first) {
    const screen = byId(ROUTES[name]);
    const heading = screen && screen.querySelector('h1');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

async function setLanguage(lang) {
  const next = LOCALES.includes(lang) ? lang : 'en';
  state.lang = next;
  try { localStorage.setItem(STORAGE_KEY, next); } catch (error) { /* ignore */ }
  try {
    const dict = await loadLocale(next);
    applyDict(dict);
  } catch (error) {
    // Keep the English text that is already in the HTML; nothing to fix.
    document.querySelectorAll('[data-lang]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.lang === next));
    });
    document.documentElement.lang = next;
  }
}

function wireNavigation() {
  window.addEventListener('hashchange', () => renderRoute({ first: false }));
  document.querySelectorAll('[data-nav]').forEach(link => {
    link.addEventListener('click', event => {
      const target = link.dataset.nav;
      if (!target) return;
      if (location.hash === '#' + target) {
        event.preventDefault();
        renderRoute({ first: false });
      }
    });
  });
}

function wireLanguage() {
  document.querySelectorAll('[data-lang]').forEach(button => {
    button.addEventListener('click', () => {
      if (button.dataset.lang !== state.lang) setLanguage(button.dataset.lang);
    });
  });
}

function wireInstall() {
  const button = byId('install-button');
  const hint = byId('install-hint');
  const standalone = window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  if (standalone) {
    if (button) button.hidden = true;
    if (hint) {
      hint.dataset.i18n = 'home.installedHint';
      const value = state.dict['home.installedHint'];
      if (value) hint.textContent = value;
      hint.hidden = false;
    }
    return;
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    state.deferredPrompt = event;
    if (button) button.hidden = false;
    if (hint) hint.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    state.deferredPrompt = null;
    if (button) button.hidden = true;
    if (hint) hint.hidden = true;
  });
  if (button) {
    button.addEventListener('click', async () => {
      if (!state.deferredPrompt) {
        showToast(state.dict['install.useSteps'] || 'Use the install steps on this page.');
        return;
      }
      const prompt = state.deferredPrompt;
      state.deferredPrompt = null;
      button.hidden = true;
      if (hint) hint.hidden = true;
      try {
        await prompt.prompt();
        await prompt.userChoice;
      } catch (error) {
        showToast(state.dict['install.useSteps'] || 'Use the install steps on this page.');
      }
    });
  }
}

function wirePlaceholders() {
  const choose = byId('choose-files');
  if (choose) {
    choose.addEventListener('click', () => {
      if (choose.getAttribute('aria-disabled') === 'true') {
        showToast(state.dict['import.notReady'] || 'Game import is coming in R2.');
        return;
      }
    });
  }
  const reset = byId('reset-settings');
  if (reset) {
    reset.addEventListener('click', () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch (error) { /* ignore */ }
      showToast(state.dict['settings.resetDone'] || 'Settings reset.');
      setLanguage(detectLanguage());
    });
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') {
    setOfflineState('unavailable');
    return;
  }
  navigator.serviceWorker.register('./sw.js').then(registration => {
    setOfflineState('ready');
    return registration;
  }).catch(() => setOfflineState('unavailable'));
}

async function init() {
  state.lang = detectLanguage();
  wireNavigation();
  wireLanguage();
  wireInstall();
  wirePlaceholders();
  renderRoute({ first: true });
  try {
    const dict = await loadLocale(state.lang);
    applyDict(dict);
  } catch (error) {
    document.querySelectorAll('[data-lang]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.lang === state.lang));
    });
    document.documentElement.lang = state.lang;
  }
  registerServiceWorker();
  document.documentElement.dataset.shell = 'ready';
  document.documentElement.dataset.version = VERSION;
  window.__WC2_SHELL__ = Object.freeze({ version: VERSION, source: SOURCE_URL });
}

init();
