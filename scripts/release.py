"""Build a portable ZIP from a production build, without private files or environments."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
folders = ['backup_v1', 'legacy', 'src', 'scripts', 'tests', 'public', 'dist', 'server']
files = ['.gitignore', '.prettierrc', 'README.md', 'TESTING.md', 'MODELS.md', 'models.sha256',
         'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.mjs', 'index.html', 'LICENSE.txt']
if not (root / 'dist/index.html').exists():
    raise SystemExit('Run npm run build first.')
for directory in folders:
    for path in sorted((root / directory).rglob('*')):
        if path.is_file() and not path.is_symlink() and '__pycache__' not in path.parts:
            if path.suffix in {'.pem', '.key', '.pyc', '.env'} or path.name.startswith('.env'):
                continue
            files.append(str(path.relative_to(root)))
with ZipFile(root / 'Irisline-updated.zip', 'w', ZIP_DEFLATED, compresslevel=6) as archive:
    for name in files:
        archive.write(root / name, 'Irisline/' + name)
print(f'Packaged {len(files)} files')
