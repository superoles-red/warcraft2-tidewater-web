import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = name => readFileSync(join(root, name), 'utf8');
const has = name => existsSync(join(root, name));

const html = read('index.html');
const en = JSON.parse(read('locales/en.json'));
const ru = JSON.parse(read('locales/ru.json'));
const manifest = JSON.parse(read('manifest.webmanifest'));
const sw = read('sw.js');
const shell = read('js/shell.js');
const intake = read('js/intake.js');
const css = read('css/shell.css');
const routes = ['install', 'home', 'add-files', 'settings', 'about'];

const SKIP = new Set(['.git', 'node_modules', 'local', '.local', 'test-results']);

function walk(dir = '', out = []) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const relative = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) walk(relative, out);
    else if (entry.isFile()) out.push(relative);
  }
  return out;
}

const files = walk();
const forbiddenExt = /\.(mpq|pud|smk|wav|mp3|m4a|ogg|flac|mp4|webm|avi|bik|grp|pcx)$/i;

test('index.html has an explicit favicon (W2-001 regression)', () => {
  assert.match(html, /<link rel="icon" href="\.\/assets\/icon-v2\.svg" type="image\/svg\+xml">/);
  assert.match(html, /<link rel="icon" href="\.\/assets\/icon-192-v2\.png" sizes="192x192"/);
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/assets\/icon-192-v2\.png">/);
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
});

test('all shell screens exist and are wired', () => {
  for (const route of routes) {
    assert.match(html, new RegExp('data-screen="' + route + '"'));
    assert.match(html, new RegExp('id="screen-' + route + '"'));
    assert.ok(shell.includes("'screen-" + route + "'"), 'route is not wired: ' + route);
  }
  assert.match(html, /id="platform-ios"/);
  assert.match(html, /id="platform-android"/);
  assert.match(html, /id="platform-desktop"/);
  assert.match(html, /id="platform-installed"/);
  assert.doesNotMatch(html, /install-continue/);
  assert.doesNotMatch(shell, /installSkipped/);
  assert.match(shell, /routeAllowed/);
  assert.match(html, /data-nav="about"/);
  assert.match(html, /id="file-input"/);
  assert.match(html, /id="folder-input"/);
  assert.match(html, /id="dropzone"/);
  assert.match(html, /id="help-dialog"/);
  assert.match(html, /data-row="war2dat"/);
  assert.match(html, /data-row="war2patch"/);
  assert.match(html, /data-row="install"/);
});

test('all local asset references in index.html exist', () => {
  const references = [...html.matchAll(/(?:href|src)="(\.\/[^"#]+)"/g)].map(match => match[1]);
  assert.ok(references.length >= 6, 'only ' + references.length + ' local references');
  for (const reference of references) {
    const path = reference.replace(/^\.\//, '');
    assert.ok(has(path), 'missing local asset: ' + reference);
  }
});

test('the shell loads no third-party resources', () => {
  const external = [...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map(match => match[1]);
  for (const url of external) {
    assert.ok(
      url.startsWith('https://github.com/superoles-red/warcraft2-tidewater-web'),
      'unexpected external link: ' + url,
    );
  }
  assert.doesNotMatch(html, /src="https?:\/\//);
  assert.doesNotMatch(shell, /http:\/\//);
  const shellRemote = shell.replace(/https:\/\/github\.com\/superoles-red\/warcraft2-tidewater-web/g, '');
  assert.doesNotMatch(shellRemote, /https?:\/\//);
  assert.doesNotMatch(intake, /https?:\/\//);
  assert.doesNotMatch(css, /@import/);
  assert.doesNotMatch(css, /url\(\s*['"]?https?:/);
  assert.doesNotMatch(sw, /https?:\/\//);
});

test('locales have identical keys and no empty strings', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ru).sort());
  for (const lang of [en, ru]) {
    for (const [key, value] of Object.entries(lang)) {
      assert.equal(typeof value, 'string', key);
      assert.ok(value.trim().length > 0, 'empty translation: ' + key);
    }
  }
});

test('every translated key used in HTML and JS exists in both locales', () => {
  const htmlKeys = [...html.matchAll(/data-i18n(?:-aria-label)?="([^"]+)"/g)].map(match => match[1]);
  assert.ok(htmlKeys.length > 40);
  const jsKeys = [...shell.matchAll(/(?:state\.dict|dict)\('([^']+)'/g)].map(match => match[1]);
  assert.ok(jsKeys.length > 0);
  for (const key of new Set([...htmlKeys, ...jsKeys])) {
    if (key.endsWith('.')) continue;
    assert.ok(Object.prototype.hasOwnProperty.call(en, key), 'missing en key: ' + key);
    assert.ok(Object.prototype.hasOwnProperty.call(ru, key), 'missing ru key: ' + key);
  }
});

test('install and file-check screens keep the intended controls', () => {
  assert.match(shell, /beforeinstallprompt/);
  assert.match(html, /data-i18n="install\.ios3"/);
  assert.match(shell, /analyzeSelection/);
  assert.match(shell, /collectDroppedItems/);
  assert.match(shell, /resultOk/);
  assert.match(shell, /resultDos/);
  assert.match(shell, /resultRar/);
});

test('web app manifest is installable and its icons exist', () => {
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.match(manifest.name, /Warcraft II/);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/png');
    const path = icon.src.replace(/^\.\//, '');
    assert.ok(has(path), 'missing icon: ' + icon.src);
    assert.ok(statSync(join(root, path)).size < 300 * 1024, 'icon is too large: ' + path);
  }
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
});

test('service worker precaches only existing shell files', () => {
  const match = sw.match(/const SHELL = \[([\s\S]*?)\];/);
  assert.ok(match, 'SHELL list is missing');
  const entries = [...match[1].matchAll(/'(\.\/[^']*)'/g)].map(item => item[1]);
  assert.ok(entries.length >= 11);
  for (const entry of entries) {
    if (entry === './') continue;
    const path = entry.replace(/^\.\//, '');
    assert.ok(has(path), 'cached file is missing: ' + entry);
    assert.doesNotMatch(path, forbiddenExt, 'game data must not be cached: ' + entry);
  }
  assert.match(sw, /wc2web-shell-0\.2\.2-r2/);
  assert.ok(entries.includes('./js/intake.js'));
});

test('source overlay is present, small and code-only', () => {
  for (const path of [
    'source/Cargo.lock',
    'source/README.md',
    'source/crates/web/src/lib.rs',
    'source/crates/web/README.md',
  ]) {
    assert.ok(has(path), 'missing source file: ' + path);
  }
  const sourceFiles = files.filter(file => file.startsWith('source/'));
  assert.ok(sourceFiles.length >= 24);
  let bytes = 0;
  for (const file of sourceFiles) {
    assert.doesNotMatch(file, forbiddenExt);
    bytes += statSync(join(root, file)).size;
  }
  assert.ok(bytes < 1024 * 1024, 'source overlay is unexpectedly large: ' + bytes);
});

test('licenses and notices are present', () => {
  assert.match(read('LICENSE'), /MIT License/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /Tidewater/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /MPL-2\.0/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /aca98d2c889d80741e1dc428ebf3043ade16e6e3/);
  assert.match(read('LICENSE-TIDEWATER.txt'), /Mozilla Public License Version 2\.0/);
  const readme = read('README.md');
  assert.match(readme, /no game data/i);
  assert.match(readme, /MIT/);
  assert.match(readme, /MPL-2\.0/);
  assert.doesNotMatch(readme, /warcraft2-tidewater-test/);
});

test('no tracked or working-tree file contains game data', () => {
  for (const file of files) {
    assert.doesNotMatch(file, forbiddenExt, 'forbidden file: ' + file);
    if (/\.(png|webp|jpe?g|gif|ico)$/i.test(file)) {
      assert.match(file, /^assets\//, 'image outside assets/: ' + file);
    }
  }
  const git = spawnSync('git', ['ls-files', '-z'], { cwd: root });
  if (git.status === 0) {
    const tracked = git.stdout.toString().split('\0').filter(Boolean);
    for (const file of tracked) {
      assert.doesNotMatch(file, forbiddenExt, 'forbidden tracked file: ' + file);
      assert.ok(!file.includes('tidewater-test'), 'baseline files must not be imported: ' + file);
    }
  }
});

test('the static data guard passes on the working tree', () => {
  const python = spawnSync('python3', ['tools/check_no_game_data.py'], { cwd: root, encoding: 'utf8' });
  assert.equal(python.error, undefined, 'python3 is required to run the data guard');
  assert.equal(python.status, 0, python.stdout + python.stderr);
  assert.match(python.stdout, /OK: no game data found/);
});

test('the static data guard passes on git history', () => {
  if (!has('.git')) return;
  const python = spawnSync('python3', ['tools/check_no_game_data.py', '--history'], { cwd: root, encoding: 'utf8' });
  assert.equal(python.status, 0, python.stdout + python.stderr);
  assert.match(python.stdout, /OK: no game data found/);
});

test('package.json exposes the static gate and has no dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.version, '0.2.2-r2');
  assert.ok(pkg.scripts['accept:static']);
  assert.match(pkg.scripts.test, /tests\/\*\.test\.mjs/);
  assert.ok(!pkg.dependencies);
  assert.ok(!pkg.devDependencies);
});

test('shell version matches between HTML, script and package', () => {
  assert.match(shell, /const VERSION = '0\.2\.2-r2'/);
  assert.ok(html.includes('0.2.2'));
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '0.2.2-r2');
});
