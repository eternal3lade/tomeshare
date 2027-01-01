"""Package a reviewed Foundry build and an offline Windows x64 CLI. No staging tree."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'apps/foundry-module'
DIST = APP / 'dist'
PDF = ROOT / 'packages/pdf'
PDFJS = (PDF / 'node_modules/pdfjs-dist').resolve(strict=True)
CANVAS = (PDFJS.parent / '@napi-rs/canvas').resolve(strict=True)
NATIVE = (CANVAS.parent / 'canvas-win32-x64-msvc').resolve(strict=True)
ZOD = (ROOT / 'packages/schema/node_modules/zod').resolve(strict=True)


def read(base, name):
    path = base / name
    if path.resolve(strict=True) != base / name:
        raise ValueError(f'Linked payload: {path}')
    return path.read_bytes()


def notices(files, packages):
    files['INSTALL.md'] = read(ROOT, 'docs/INSTALL.md')
    inventory = ['TomeShare: UNLICENSED (private RC)', 'Bundled runtime packages:']
    for folder, expected, license_id in packages:
        meta = json.loads(read(folder, 'package.json'))
        if (meta['name'], meta['license']) != (expected, license_id):
            raise ValueError(f'Review dependency/license: {expected}')
        inventory.append(f"{expected} {meta['version']} {license_id}")
        for name in ['LICENSE', 'NOTICE']:
            if name == 'NOTICE' and not (folder / name).exists():
                continue
            # The native sibling is released under the parent canvas MIT license.
            source = CANVAS if folder == NATIVE else folder
            files[f'licenses/{expected}/{name}'] = read(source, name)
    files['DEPENDENCIES.txt'] = ('\n'.join(inventory) + '\n').encode()


ZOD_DEP = (ZOD, 'zod', 'MIT')
PDF_DEP = (PDFJS, 'pdfjs-dist', 'Apache-2.0')


def module_files(dist):
    files = {}
    for path in sorted(dist.rglob('*')):
        if not path.is_file() or path.suffix == '.map':
            continue
        name = path.relative_to(dist).as_posix()
        files[name] = read(dist, name)
    required = {'module.json', 'main.js', 'pdf.js', 'pdf.worker.js', 'tomeshare.css'}
    missing = required - files.keys()
    if missing:
        raise ValueError(f'Incomplete module build; missing: {sorted(missing)}')
    if files['module.json'] != read(APP, 'module.json'):
        raise ValueError('Stale module manifest; rebuild first')
    for name in ('main.js', 'pdf.js'):
        files[name] = files[name].removesuffix(f'//# sourceMappingURL={name}.map\n'.encode())
    if files['pdf.worker.js'] != read(PDFJS, 'legacy/build/pdf.worker.min.mjs'):
        raise ValueError('PDF worker mismatch; rebuild with locked PDF.js')
    notices(files, [ZOD_DEP, PDF_DEP])
    return files


def cli_files():
    # Keep the entry three levels deep: the CLI protects its installation tree.
    bundle = subprocess.check_output(['node', '--input-type=module', '-e', '''
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {isBuiltin} from 'node:module';
const result = await build({entryPoints:['packages/cli/src/main.ts'],
  alias:Object.fromEntries(['schema','core','profiles'].map(p =>
    ['@tomeshare/'+p, resolve('packages/'+p+'/src/index.ts')])),
  bundle:true, platform:'node', format:'esm', target:'node22', write:false, metafile:true});
for (const path of Object.keys(result.metafile.inputs)) {
  if (!/^packages\\/(cli|schema|core|profiles)\\/src\\/.*\\.ts$/.test(path) && !path.includes('node_modules/zod/'))
    throw Error('Unreviewed CLI input: '+path);
}
for (const imp of Object.values(result.metafile.outputs)[0].imports)
  if (!isBuiltin(imp.path)) throw Error('External dependency: '+imp.path);
process.stdout.write(result.outputFiles[0].contents);
'''], cwd=ROOT)
    files = {'packages/cli/dist/main.mjs': bundle}
    tools = ['layout.mjs', 'diagnose.mjs', 'text-items.mjs', 'flow.mjs']
    for name in tools:
        files['packages/pdf/' + name] = read(PDF, name)
    for folder, package, names in [
        (PDFJS, 'pdfjs-dist', ['legacy/build/pdf.mjs', 'legacy/build/pdf.worker.mjs']),
        (CANVAS, '@napi-rs/canvas', ['geometry.js', 'index.js', 'js-binding.js', 'load-image.js', 'node-canvas.js']),
        (NATIVE, '@napi-rs/canvas-win32-x64-msvc', ['skia.win32-x64-msvc.node', 'icudtl.dat']),
    ]:
        for name in ['package.json', *names]:
            files[f'node_modules/{package}/{name}'] = read(folder, name)
    notices(files, [ZOD_DEP, PDF_DEP, (CANVAS, '@napi-rs/canvas', 'MIT'),
                    (NATIVE, '@napi-rs/canvas-win32-x64-msvc', 'MIT')])
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--module-build', choices=['dist', 'free', 'release'], default='dist',
                        help='Foundry build to package (default: dist)')
    parser.add_argument('output', type=Path, help='New directory outside the repository')
    args = parser.parse_args()
    out = args.output.resolve()
    if out.is_relative_to(ROOT) or out.exists():
        parser.error('Use a NEW directory outside the repository')
    dist = DIST if args.module_build == 'dist' else APP / 'build' / args.module_build
    module = module_files(dist)
    meta = json.loads(module['module.json'])
    version = meta['version']
    if meta['id'] != 'tomeshare-import' or not re.fullmatch(r'\d+\.\d+\.\d+(?:-rc\.\d+)?', version):
        parser.error('Review manifest id/version')
    cli = cli_files()
    out.mkdir(parents=True)
    sums = []
    for root, suffix, files in [('tomeshare-import', '', module), ('tomeshare-cli', '-win32-x64', cli)]:
        path = out / f'{root}-{version}{suffix}.zip'
        with ZipFile(path, 'x') as archive:
            for name, data in sorted(files.items()):
                entry = ZipInfo(f'{root}/{name}', (1980, 1, 1, 0, 0, 0))
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=6)
        sums.append(f'{sha256(path.read_bytes()).hexdigest()}  {path.name}\n')
    (out / 'SHA256SUMS').write_bytes(''.join(sums).encode())
    print(''.join(sums), end='')


if __name__ == '__main__':
    main()
