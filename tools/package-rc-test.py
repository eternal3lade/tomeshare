"""Exercise two real RC builds in a new external directory; keep the evidence."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile


def synthetic_pdf():
    stream = 'BT /F1 16 Tf 64 600 Td (Synthetic Orchard Sample) Tj ET'
    objects = [
        '/Type /Catalog /Pages 2 0 R', '/Type /Pages /Kids [3 0 R] /Count 1',
        '/Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R',
        '/Type /Font /Subtype /Type1 /BaseFont /Helvetica',
        f'/Length {len(stream)} >>\nstream\n{stream}\nendstream',
    ]
    data = '%PDF-1.4\n'
    offsets = ''
    for i, obj in enumerate(objects, 1):
        offsets += f'{len(data):010} 00000 n \n'
        data += f'{i} 0 obj\n<< {obj}' + (' >>' if i < 5 else '') + '\nendobj\n'
    return (data + 'xref\n0 6\n0000000000 65535 f \n' + offsets +
            f'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n{len(data)}\n%%EOF\n').encode()


script = Path(__file__).resolve().with_name('package-rc.py')
root = Path(sys.argv[1]).resolve()
if root.is_relative_to(script.parents[1]) or not __debug__:
    sys.exit('Use an external directory and enable Python assertions')
root.mkdir(parents=True)
for dest in ['a', 'b']:
    subprocess.run([sys.executable, script, root / dest], check=True)
sums = (root / 'a/SHA256SUMS').read_bytes()
assert sums == (root / 'b/SHA256SUMS').read_bytes()
assert len(sums.splitlines()) == 2
for line in sums.decode().splitlines():
    digest, name = line.split()
    archive = root / 'a' / name
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == digest
    with ZipFile(archive) as z:
        assert not z.testzip()
        assert not any(n.endswith(('.pdf', '.map', 'flow.json', 'manifest.json')) or '/bundles/' in n for n in z.namelist())
        z.extractall(root)
        print(name, len(z.namelist()), 'files')


def node(*args):
    return subprocess.check_output(['node', *args], cwd=root, text=True,
                                   env={**os.environ, 'NODE_PATH': '', 'NODE_OPTIONS': ''})


module = root / 'tomeshare-import'
assert json.loads((module / 'module.json').read_bytes())['id'] == module.name
for name in ('main.js', 'pdf.js', 'pdf.worker.js', 'tomeshare.css'):
    assert (module / name).is_file()
assert (module / 'assets/icons/pipe.svg').is_file()
assert (module / 'assets/trials-saruman-maps.json').is_file()
for path in module.glob('*.js'):
    subprocess.run(['node', '--input-type=module', '--check'], input=path.read_bytes(), check=True, cwd=root)
cli = 'tomeshare-cli/packages/cli/dist/main.mjs'
assert 'usage:' in node(cli)
(root / 'test.pdf').write_bytes(synthetic_pdf())
node('tomeshare-cli/packages/pdf/layout.mjs', 'test.pdf', 'private', '--flow')
assert 'Synthetic Orchard' in (root / 'private/flow.json').read_text(encoding='utf8')
opts = ['--pdf', 'test.pdf', '--book', 'lotr-core', '--edition', 'one', '--out', root / 'private']
assert json.loads(node(cli, 'inspect', 'private/flow.json', *opts))['pages'] == 1
(root / 'profile.json').write_text('{"synthetic":true,"bookTitle":"Synthetic Orchard","cultures":[]}')
node(cli, 'extract', *opts, '--flow', 'private/flow.json', '--profile-data', 'profile.json', '--synthetic-tables', '1')
manifest, = (root / 'private').rglob('manifest.json')
assert json.loads(node(cli, 'validate', manifest))['ok']
print('PASS: repeatability, ZIP integrity, module syntax, layout, inspect, extract, validate')
