#!/usr/bin/env python3
"""Fingerprint the Pages shell and optionally stage just its public files."""

import argparse
import base64
import hashlib
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PACKAGE_PROFILE = 'game-package-profile.json'
START = '// BEGIN GENERATED SHELL'
END = '// END GENERATED SHELL'
RUNTIME = 'play/tidewater_web.wasm'
PILOT_WASM_SHA256 = '615daf7ed619878a2dc18266468948cc85d6272634586d9b84e2f06f124050b3'
ROOT_FILES = {
    'index.html', 'manifest.webmanifest', PACKAGE_PROFILE,
}
COMPANION_FILES = {'.nojekyll', 'LICENSE', 'LICENSE-TIDEWATER.txt', 'THIRD_PARTY_NOTICES.md'}
PUBLIC_GROUPS = {
    'assets': r'assets/icon[-a-z0-9]*\.(?:png|svg)',
    'css': r'css/[a-z0-9-]+\.css',
    'js': r'js/[a-z0-9-]+\.m?js',
    'locales': r'locales/(?:en|ru)\.json',
    'play': (r'play/(?:index\.html|[a-z0-9-]+\.(?:js|css)|lib/[a-z0-9-]+\.js|'
             r'scenarios/data\.js|tidewater_web\.wasm)'),
}


def collected_files():
    paths = set(ROOT_FILES)
    for root, pattern in PUBLIC_GROUPS.items():
        for file in (ROOT / root).rglob('*'):
            name = file.relative_to(ROOT).as_posix()
            if file.is_symlink():
                raise ValueError('Public files cannot be symlinks: ' + name)
            if file.is_dir():
                continue
            if not re.fullmatch(pattern, name):
                raise ValueError('Unexpected file in public site: ' + name)
            paths.add(name)
    return paths


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, separators=(',', ':'), ensure_ascii=True)


def fingerprint_shell():
    files = {name: (ROOT / name).read_bytes() for name in sorted(collected_files())}
    for needed in ('play/index.html', 'play/offline.js', 'play/scenarios/data.js', RUNTIME):
        if needed not in files:
            raise ValueError('Public shell is missing ' + needed)
    profile = json.loads(files[PACKAGE_PROFILE])
    private_paths = {'play/' + item['path'] for item in profile['files']}
    if any(name in private_paths for name in files):
        raise ValueError('A local game file cannot be published')
    package_fingerprint = profile['fingerprint']
    if not re.fullmatch(r'[a-f0-9]{64}', package_fingerprint):
        raise ValueError('Invalid game-package fingerprint')
    engine_hash = sha256(files[RUNTIME])
    if engine_hash != PILOT_WASM_SHA256:
        raise ValueError('WASM differs from the reviewed pilot: ' + engine_hash)
    manifest = [
        (name, 'sha256-' + base64.b64encode(hashlib.sha256(data).digest()).decode('ascii'))
        for name, data in files.items()
    ]
    before, tail = (ROOT / 'sw.js').read_text(encoding='utf-8').split(START, 1)
    _, after = tail.split(END, 1)
    build = sha256((before + after + encode(manifest) + package_fingerprint).encode('utf-8'))[:16]
    entries = ',\n'.join('  ' + encode(item) for item in manifest)
    worker = (
        before + START + '\n'
        f"const BUILD = '{build}';\n"
        f"const PACKAGE_FINGERPRINT = '{package_fingerprint}';\n"
        f"const FILES = [\n{entries}\n];\n"
        + END + after
    )
    files['sw.js'] = worker.encode('utf-8')
    files['release.json'] = (encode({'version': 1, 'build': build}) + '\n').encode('utf-8')
    return files, build


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--write', action='store_true', help='Regenerate the checked-in release files for Pages.')
    mode.add_argument('--check', action='store_true', help='Check that the checked-in release files are current.')
    mode.add_argument('--output', type=Path, help='Create a standalone, allowlisted site in an empty directory.')
    args = parser.parse_args()
    files, build = fingerprint_shell()
    if args.output:
        target = args.output.resolve()
        # Keep build copies away from the checkout and its no-data checks.
        if target == ROOT or ROOT in target.parents:
            parser.error('Output must be outside the source checkout')
        if target.exists() and any(target.iterdir()):
            parser.error('Output directory must be empty')
        files.update({name: (ROOT / name).read_bytes() for name in COMPANION_FILES})
        for name, data in files.items():
            destination = target / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
    else:
        for name in ('sw.js', 'release.json'):
            path = ROOT / name
            if args.write:
                path.write_bytes(files[name])
            elif not path.is_file() or path.read_bytes() != files[name]:
                parser.error(f'{name} is stale. Run python3 tools/build_pages.py --write.')
    print(f'Warcraft II shell {build}: {len(files)} public files.')


if __name__ == '__main__':
    main()
