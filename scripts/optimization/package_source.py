#!/usr/bin/env python3
"""Creates public/downloads/neurolens-source.zip (no node_modules, dist, caches or raw source archives)."""
import os, zipfile
root = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
os.chdir(root)
os.makedirs('public/downloads', exist_ok=True)
out = 'public/downloads/neurolens-source.zip'
if os.path.exists(out): os.remove(out)
top = ['index.html', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'README.md', 'ASSET_SOURCES.md', 'THIRD_PARTY_LICENSES.md']
with zipfile.ZipFile(out + '.tmp', 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in top: z.write(f, 'neurolens/' + f)
    for d in ['src', 'public', 'scripts', 'tests', 'docs']:
        for base, dirs, files in os.walk(d):
            dirs[:] = [x for x in dirs if x not in ('downloads', '__pycache__', 'node_modules')]
            for f in files:
                if not f.startswith('_'): z.write(os.path.join(base, f), 'neurolens/' + os.path.join(base, f))
os.replace(out + '.tmp', out)
print(out, round(os.path.getsize(out) / 1e6, 1), 'MB')
