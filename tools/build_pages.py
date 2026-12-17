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
PACKAGE_VERSIONS = 'game-package-versions.json'
START = '// BEGIN GENERATED SHELL'
END = '// END GENERATED SHELL'
RUNTIME = 'play/tidewater_web.wasm'
REVIEWED_WASM_SHA256 = 'c4f16e6f2f0bcbb630b4adfd80def930628cb75c4410da40fca1889d7b5e406c'
ROOT_FILES = {
    'index.html', 'manifest.webmanifest', PACKAGE_PROFILE, PACKAGE_VERSIONS,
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
    for spec in package_versions().values():
        name = spec['path']
        if not re.fullmatch(r'game-package-profile(?:-[a-z0-9-]+)?\.json', name):
            raise ValueError('Invalid package profile path: ' + name)
        paths.add(name)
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


def package_versions():
    return json.loads((ROOT / PACKAGE_VERSIONS).read_bytes())


def fingerprint_shell():
    files = {name: (ROOT / name).read_bytes() for name in sorted(collected_files())}
    for needed in ('play/index.html', 'play/offline.js', 'play/scenarios/data.js', RUNTIME):
        if needed not in files:
            raise ValueError('Public shell is missing ' + needed)
    versions = package_versions()
    if (versions.get('1.0') != {'path': PACKAGE_PROFILE,
                                'fingerprint': '24631a64e83dfbe81c3ec30181ea4ed94a27d17a9a5b4bbb2a7bd5ecb78d4f73'}
            or sha256(files[PACKAGE_PROFILE]) != 'f6bb20161292b78ba7103440c8273e95ea62efbdd42331011ee743463f5319b4'):
        raise ValueError('The 1.0 package profile must remain supported')
    private_paths = set()
    fingerprints = []
    for spec in versions.values():
        profile = json.loads(files[spec['path']])
        fingerprint = spec['fingerprint']
        if profile['fingerprint'] != fingerprint or not re.fullmatch(r'[a-f0-9]{64}', fingerprint):
            raise ValueError('Invalid game-package fingerprint')
        fingerprints.append(fingerprint)
        private_paths.update('play/' + item['path'] for item in profile['files'])
    if private_paths.intersection(files):
        raise ValueError('A local game file cannot be published')
    engine_hash = sha256(files[RUNTIME])
    if engine_hash != REVIEWED_WASM_SHA256:
        raise ValueError('WASM differs from the reviewed engine: ' + engine_hash)
    manifest = [
        (name, 'sha256-' + base64.b64encode(hashlib.sha256(data).digest()).decode('ascii'))
        for name, data in files.items()
    ]
    before, tail = (ROOT / 'sw.js').read_text(encoding='utf-8').split(START, 1)
    _, after = tail.split(END, 1)
    build = sha256((before + after + encode(manifest) + encode(fingerprints)).encode('utf-8'))[:16]
    entries = ',\n'.join('  ' + encode(item) for item in manifest)
    worker = (
        before + START + '\n'
        f"const BUILD = '{build}';\n"
        f"const PACKAGE_FINGERPRINTS = {encode(fingerprints)};\n"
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
