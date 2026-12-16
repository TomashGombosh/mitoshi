#!/usr/bin/env python3
"""Build a verified GNOME Extensions archive from tracked runtime files."""

import json
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'extension'
RUNTIME = re.compile(
    r'extension\.js|prefs\.js|metadata\.json|stylesheet-(light|dark)\.css|'
    r'(engine|monitor|panel|prefs|ui|wolf)/(?:[a-z-]+/)*[a-z0-9-]+\.js|'
    r'icons/[a-z0-9-]+\.svg|wolf/[a-z0-9-]+\.png'
)


def sources():
    tracked = subprocess.check_output(['git', 'ls-files', '-z', '--', '.'], cwd=SOURCE)
    files = {'LICENSE': ROOT / 'LICENSE', 'ARTWORK': ROOT / 'assets/ARTWORK'}
    for name in tracked.decode().rstrip('\0').split('\0'):
        if not RUNTIME.fullmatch(name):
            raise ValueError(f'Unexpected extension file: {name}')
        files[name] = SOURCE / name
    for name in ('extension.js', 'prefs.js', 'metadata.json', 'engine/main.js',
                 'stylesheet-light.css', 'stylesheet-dark.css'):
        if name not in files:
            raise ValueError(f'Missing runtime file: {name}')
    return files


def build():
    subprocess.run(['gjs', '-m', 'scripts/validate-metadata.js'], cwd=ROOT, check=True)
    files = sources()
    uuid = json.loads(files['metadata.json'].read_text())['uuid']
    output = ROOT / 'dist'
    output.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=output) as staging:
        archive = Path(staging) / f'{uuid}.shell-extension.zip'
        with ZipFile(archive, 'w') as bundle:
            for name, path in sorted(files.items()):
                if path.resolve() != path or not path.is_file():
                    raise ValueError(f'Expected a regular file: {name}')
                entry = ZipInfo(name)
                entry.external_attr = 0o100644 << 16
                bundle.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as bundle:
            if bundle.namelist() != sorted(files):
                raise ValueError('Unexpected ZIP contents')
            for name, path in files.items():
                if bundle.read(name) != path.read_bytes():
                    raise ValueError(f'ZIP content differs: {name}')
        print(archive.replace(output / archive.name))


if __name__ == '__main__':
    build()
