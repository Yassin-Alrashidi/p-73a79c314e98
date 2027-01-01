#!/usr/bin/env python3
"""Stamp every script, stylesheet and data file the page loads with a content
hash, so a returning phone can never run a cached copy of an old build.
Run from the repo root: python3 tools/stamp.py"""
import glob, hashlib, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IDX = os.path.join(ROOT, 'index.html')

def md5(path):
    with open(path, 'rb') as f:
        return hashlib.md5(f.read()).hexdigest()[:10]

def main():
    html = open(IDX, encoding='utf-8').read()
    assets = {}
    for m in re.finditer(r'(?:src|href)="(assets/[^"?]+)(?:\?v=[^"]*)?"', html):
        rel = m.group(1)
        p = os.path.join(ROOT, rel)
        if os.path.exists(p):
            assets[rel] = md5(p)
    # one build id covering the whole set, exposed to app.js for the files it fetches itself.
    # the data files and the page images are fetched by app.js, not linked from index.html,
    # so fold them in explicitly or a content change would keep the same build stamp.
    extra = [os.path.join(ROOT, r) for r in ('assets/hotspots.json', 'assets/search.json')]
    extra += sorted(glob.glob(os.path.join(ROOT, 'pages', '*.webp')))
    tail = ''.join(md5(f) for f in extra if os.path.exists(f))
    build = hashlib.md5((''.join(assets[k] for k in sorted(assets)) + tail).encode()).hexdigest()[:10]
    for rel, h in assets.items():
        html = re.sub(r'(?:src|href)="' + re.escape(rel) + r'(?:\?v=[^"]*)?"',
                      ('src="%s?v=%s"' if 'src="' + rel in html else 'href="%s?v=%s"') % (rel, h),
                      html)
    tag = "<script>window.__V='%s';</script>" % build
    if 'window.__V=' in html:
        html = re.sub(r"<script>window\.__V='[^']*';</script>", tag, html)
    else:
        html = html.replace('<script src="assets/turn.js', tag + '\n<script src="assets/turn.js', 1)
    open(IDX, 'w', encoding='utf-8').write(html)
    print('build', build)
    for k in sorted(assets):
        print(' ', k, assets[k])

if __name__ == '__main__':
    main()
