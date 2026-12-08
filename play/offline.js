const service = navigator.serviceWorker;
const workerUrl = new URL('../sw.js', import.meta.url).href;
let pageController = service?.controller;
let checking;
let reloading = false;
let lastCheck = -Infinity;
let titleTimer;

function atMainMenu() {
  const front = document.getElementById('front');
  const dialog = document.getElementById('modal');
  return front && !front.hidden && front.dataset.screen === 'main' && !dialog?.open;
}

function canApplyUpdate() {
  const front = document.getElementById('front');
  const dialog = document.getElementById('modal');
  return atMainMenu() || (front && !front.hidden && front.dataset.screen === 'settings' &&
    dialog?.open && dialog.dataset.layout === 'update');
}

function ask(worker, message, milliseconds = 3000) {
  if (!worker) return Promise.resolve(null);
  return new Promise(resolve => {
    const channel = new MessageChannel();
    function finish(value) {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(value);
    }
    const timeout = setTimeout(() => finish(null), milliseconds);
    channel.port1.onmessage = event => finish(event.data);
    try { worker.postMessage(message, [channel.port2]); }
    catch { finish(null); }
  });
}

const controllerInfo = ask(pageController, {type: 'WC2_SHELL_INFO'});

function reloadUpdatedPage() {
  pageController ??= service?.controller;
  if (!pageController || !service?.controller || service.controller === pageController) return false;
  if (!reloading && !document.hidden && canApplyUpdate()) {
    reloading = true;
    location.reload();
  }
  return true;
}

function waitForWorker(next, done) {
  return new Promise(resolve => {
    const timeout = setTimeout(() => finish(false), 90000);
    function finish(result) {
      clearTimeout(timeout);
      next.removeEventListener('statechange', check);
      service.removeEventListener('controllerchange', check);
      resolve(result);
    }
    function check() {
      if (done()) finish(true);
      else if (next.state === 'redundant') finish(false);
    }
    next.addEventListener('statechange', check);
    service.addEventListener('controllerchange', check);
    check();
  });
}

async function prepareUpdate(automatic) {
  if (!service || !navigator.onLine) return 'unavailable';
  if (reloadUpdatedPage()) return 'updated';
  const worker = await service.getRegistration(new URL('../', import.meta.url));
  const current = service.controller;
  if (!worker || !current) return 'unavailable';
  if (!worker.waiting && !worker.installing) {
    if (automatic && performance.now() - lastCheck < 30000) return 'current';
    lastCheck = performance.now();
    await worker.update();
  }
  const next = worker.installing || worker.waiting;
  if (!next) return reloadUpdatedPage() ? 'updated' : 'current';
  if (!await waitForWorker(next, () => ['installed', 'activating', 'activated'].includes(next.state))) return 'unavailable';
  if (service.controller !== current) return reloadUpdatedPage() ? 'updated' : 'current';
  if (!canApplyUpdate()) return 'deferred';
  const info = await ask(current, {type: 'WC2_SHELL_INFO'});
  if (!info?.build) return 'unavailable';
  if (next.state === 'installed' && !await ask(next, {type: 'WC2_APPLY_UPDATE', current: info.build}, 9000)) {
    return reloadUpdatedPage() ? 'updated' : 'deferred';
  }
  const applied = await waitForWorker(next, () => service.controller !== current);
  return applied && reloadUpdatedPage() ? 'updated' : 'unavailable';
}

function checkForUpdate(automatic = false) {
  checking ??= prepareUpdate(automatic).catch(() => 'unavailable').finally(() => { checking = undefined; });
  return checking;
}

function autoUpdate() {
  clearTimeout(titleTimer);
  if (document.hidden || !canApplyUpdate() || reloadUpdatedPage()) return;
  if (atMainMenu()) {
    if (navigator.onLine) checkForUpdate(true);
    titleTimer = setTimeout(autoUpdate, 60000);
  }
}
window.TidewaterOffline = Object.freeze({checkForUpdate});

if (service) {
  service.addEventListener('controllerchange', () => {
    if (!reloadUpdatedPage()) autoUpdate();
  });
  service.addEventListener('message', event => {
    if (event.data?.type !== 'WC2_CHECK_MENU' || event.source?.scriptURL !== workerUrl) return;
    controllerInfo.then(info => {
      event.ports[0]?.postMessage({ready: canApplyUpdate(), build: info?.clientBuild || info?.build});
    });
  });
  window.addEventListener('tidewater:home', autoUpdate);
  window.addEventListener('pageshow', autoUpdate);
  window.addEventListener('online', () => { lastCheck = -Infinity; autoUpdate(); });
  document.addEventListener('visibilitychange', autoUpdate);
  controllerInfo.then(info => {
    document.documentElement.dataset.offline = info?.game ? 'ready' : 'unavailable';
    if (info?.game) window.dispatchEvent(new Event('tidewater:offline-ready'));
  });
}
