#!/usr/bin/env python3
"""Build a local ZIP from a verified Tidewater pilot and write its public data profile."""

import argparse
import base64
import hashlib
import json
import re
import zipfile
from pathlib import Path


DATA_ROOTS = {'art', 'game', 'scenarios'}
DATA_EXTENSIONS = {'.json', '.m4a', '.mp4', '.mpq', '.png', '.pud', '.txt', '.webp', '.woff', '.woff2'}
PATH_PATTERN = re.compile(r'[A-Za-z0-9_. -]+(?:/[A-Za-z0-9_. -]+)*')


def game_data(entries):
    for entry in entries:
        name = entry['path']
        relative = Path(name)
        if not relative.parts or relative.parts[0] not in DATA_ROOTS or relative.suffix.lower() not in DATA_EXTENSIONS:
            continue
        if not PATH_PATTERN.fullmatch(name) or any(part in {'.', '..'} for part in name.split('/')):
            raise ValueError(f'Invalid game path: {name}')
        if not entry['integrity'].startswith('sha256-'):
            raise ValueError(f'Missing SHA-256: {name}')
        digest = base64.b64decode(entry['integrity'][7:], validate=True)
        if len(digest) != 32 or not isinstance(entry['bytes'], int) or entry['bytes'] <= 0:
            raise ValueError(f'Invalid size or SHA-256: {name}')
        yield {'path': name, 'bytes': entry['bytes'], 'sha256': digest.hex()}


def profile_for(catalog):
    russian = list(game_data(catalog['localePacks']['ru']['files']))
    entries = sorted([*game_data(catalog['files']), *game_data(catalog['optional']), *russian],
                     key=lambda entry: entry['path'])
    if not entries or len(entries) != len({entry['path'] for entry in entries}):
        raise ValueError('The pilot data catalog is empty or contains duplicate paths')
    fingerprint = hashlib.sha256(json.dumps(entries, separators=(',', ':')).encode()).hexdigest()
    return {
        'version': 1,
        'pilotRelease': catalog['release'],
        'fingerprint': fingerprint,
        'totalBytes': sum(entry['bytes'] for entry in entries),
        'languagePacks': {'ru': {'bytes': sum(entry['bytes'] for entry in russian)}},
        'files': entries,
    }


def build(source, output, profile):
    handle = output.open('xb')
    try:
        with handle, zipfile.ZipFile(handle, 'w', compression=zipfile.ZIP_STORED, allowZip64=False) as archive:
            for entry in profile['files']:
                path = (source / entry['path']).resolve(strict=True)
                if not path.is_relative_to(source) or not path.is_file():
                    raise ValueError(f'Not a regular file in the pilot: {entry["path"]}')
                body = path.read_bytes()
                if len(body) != entry['bytes'] or hashlib.sha256(body).hexdigest() != entry['sha256']:
                    raise ValueError(f'File differs from the pilot catalog: {entry["path"]}')
                archive.writestr(entry['path'], body)
    except BaseException:
        output.unlink(missing_ok=True)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='local Tidewater pilot folder containing assets.json')
    parser.add_argument('output', type=Path, help='new ZIP path outside the public repository')
    parser.add_argument('--profile', type=Path, help='also write the matching public profile metadata')
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    output = args.output.resolve()
    repository = Path(__file__).resolve().parent.parent
    if output.is_relative_to(repository):
        parser.error('the game ZIP belongs outside the public repository')
    try:
        catalog = json.loads((source / 'assets.json').read_text())
        profile = profile_for(catalog)
        build(source, output, profile)
        if args.profile:
            args.profile.write_text(json.dumps(profile, separators=(',', ':')) + '\n')
    except (OSError, ValueError, KeyError, zipfile.LargeZipFile) as error:
        parser.exit(1, f'{error}\n')
    print(f'{len(profile["files"])} data files, {profile["totalBytes"]} bytes before ZIP headers')
    print(f'Package profile {profile["fingerprint"]}')


if __name__ == '__main__':
    main()
