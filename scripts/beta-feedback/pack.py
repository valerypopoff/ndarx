"""Build the private feedback ZIP without repacking any npm archive."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo

EXPECTED = 'a8136cd8571632e4763facc15e61e02e60bba29a775c43dea072597ae9fce5b5'


def pack(source, output):
    base = Path(__file__).resolve().parent
    manifest = (source / 'manifest.json').read_bytes()
    if sha256(manifest).hexdigest() != EXPECTED:
        raise ValueError('Unexpected manifest')
    meta = json.loads(manifest)
    files = {'archives/manifest.json': manifest}
    for item in [meta['root'], *meta['platforms']]:
        data = (source / item['file']).read_bytes()
        if sha256(data).hexdigest() != item['sha256']:
            raise ValueError('Unexpected archive ' + item['file'])
        files['archives/' + item['file']] = data
    for name in ['README.md', 'FEEDBACK.md', 'feedback.mjs']:
        files[name] = (base / name).read_bytes().replace(b'\r\n', b'\n')
    with ZipFile(output, 'x') as archive:
        for name, data in files.items():
            archive.writestr(ZipInfo(name), data)
    print(sha256(output.read_bytes()).hexdigest(), output)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('Usage: python pack.py <release-packages> <new.zip>')
    pack(Path(sys.argv[1]), Path(sys.argv[2]))
