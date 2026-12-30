#!/usr/bin/env python3
"""Writes every extension's .trex manifest from its extension.json (one file to edit per extension).

    python3 tools/manifest.py            write <slug>/<file>.trex from <slug>/extension.json (all extensions)
    python3 tools/manifest.py --check    change nothing; exit 1 when a .trex is not what its extension.json gives
    python3 tools/manifest.py --extract  one-off: create extension.json from the existing .trex files

release.py runs this before its checks, and `release.py bump` raises "version" in extension.json, so
nobody edits a .trex by hand any more (a hand edit is overwritten, and `--check` / CI reports it).

extension.json — everything Tableau reads from the manifest, in plain JSON:

    {
      "file": "kpiCard.trex",                  the manifest's file name (never rename: workbooks and the
                                               top-level copies use it)
      "id": "com.ilyascoban.vizext.kpicard",   never change: Tableau ties saved workbooks to it
      "version": "2.5.0",                      extension-version (release.py bump changes it)
      "name": "KPI Card",                      shown in Tableau's extension list
      "description": "…",
      "author": { "name", "email", "organization", "website" },
      "minApiVersion": "1.11",
      "url": "https://cobani.github.io/tableau_extensions/kpi-card/",
      "icon": "icons/trex-icon.png",           70×70 PNG (tools/make_icons.py draws it), embedded as base64
      "encodings": [                           the tiles on the Marks card, in order
        { "id": "value", "name": "Measure", "dataTypes": ["numeric"], "roles": ["continuous-measure"],
          "maxCount": 1, "icon": "metric", "tooltip": "…" }
      ]
    }

Checks (a mistake stops with a plain message): required keys, version x.y.z, id = com.ilyascoban.vizext.<slug
without dashes>, url = the GitHub Pages folder of the slug, no localhost, unique tile ids that are not
Tableau's Tooltip tile (tooltip), at most four tiles, no icon on two tiles, known roles and data types, max count ≥ 1.
"""
import base64
import json
import pathlib
import re
import sys
from xml.sax.saxutils import escape

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGES = 'https://cobani.github.io/tableau_extensions/'
ROLES = {'continuous-measure', 'discrete-measure', 'continuous-dimension', 'discrete-dimension'}
DATA_TYPES = {'numeric', 'temporal', 'string', 'boolean'}
MAX_TILES = 4  # Tableau's manifest schema: a fifth <encoding> makes Tableau reject the whole .trex (error FD722608)
# Written before these limits were known; Tableau may refuse them. Take a line out when that extension is fixed.
KNOWN = {'bullet-gauge': 'has 5 tiles', 'cohort-grid': 'uses one icon on two tiles'}
RESERVED = {'tooltip'}  # the extensions read encodings with id 'tooltip' as Tableau's own Tooltip tile
REQUIRED = ('file', 'id', 'version', 'name', 'description', 'author', 'minApiVersion', 'url', 'icon', 'encodings')


def extensions():
    return sorted(p for p in ROOT.iterdir() if p.is_dir() and (p / 'extension.json').exists())


def x(s):
    """Text for an XML element or attribute (the manifests use straight quotes in text)."""
    return escape(str(s), {'"': '&quot;'})


def validate(slug, m):
    where = slug + '/extension.json'
    for k in REQUIRED:
        if k not in m or m[k] in ('', None):
            raise SystemExit('%s: "%s" is missing' % (where, k))
    if not re.fullmatch(r'\d+\.\d+\.\d+', m['version']):
        raise SystemExit('%s: version must look like 1.2.3, not %r' % (where, m['version']))
    want_id = 'com.ilyascoban.vizext.' + slug.replace('-', '')
    if m['id'] != want_id:
        raise SystemExit('%s: id must be %s (Tableau ties saved workbooks to it)' % (where, want_id))
    if m['url'] != PAGES + slug + '/':
        raise SystemExit('%s: url must be %s' % (where, PAGES + slug + '/'))
    if 'localhost' in json.dumps(m) or '127.0.0.1' in json.dumps(m):
        raise SystemExit('%s: no localhost manifests (owner\'s rule)' % where)
    if not m['file'].endswith('.trex'):
        raise SystemExit('%s: file must end in .trex' % where)
    for k in ('name', 'email', 'organization', 'website'):
        if k not in m['author']:
            raise SystemExit('%s: author.%s is missing' % (where, k))
    if not (ROOT / slug / m['icon']).exists():
        raise SystemExit('%s: icon %s not found (python3 tools/make_icons.py draws it)' % (where, m['icon']))
    seen = set()
    if not m['encodings']:
        raise SystemExit('%s: at least one tile (encodings) is needed' % where)
    icons = [e['icon'] for e in m['encodings'] if e.get('icon')]
    if slug not in KNOWN:
        if len(m['encodings']) > MAX_TILES:
            raise SystemExit('%s: %d tiles, but Tableau allows %d at most and rejects the .trex (FD722608). Use Tableau\'s own Tooltip / Detail tile for the rest' % (where, len(m['encodings']), MAX_TILES))
        if len(set(icons)) != len(icons):
            raise SystemExit('%s: two tiles have the same icon; Tableau rejects the .trex (ED626076). Leave "icon" out of one' % where)
    for e in m['encodings']:
        eid = e.get('id', '')
        if not re.fullmatch(r'[a-z][a-zA-Z0-9_-]*', eid or ''):
            raise SystemExit('%s: tile id %r: use letters, digits, - or _' % (where, eid))
        if eid in seen:
            raise SystemExit('%s: tile id "%s" is used twice' % (where, eid))
        if eid in RESERVED:
            raise SystemExit('%s: tile id "%s" is how the extensions recognise Tableau\'s Tooltip tile; pick another' % (where, eid))
        seen.add(eid)
        for k in ('name', 'maxCount', 'tooltip'):
            if k not in e:
                raise SystemExit('%s: tile "%s" has no "%s"' % (where, eid, k))
        if not isinstance(e['maxCount'], int) or e['maxCount'] < 1:
            raise SystemExit('%s: tile "%s": maxCount must be a whole number ≥ 1' % (where, eid))
        for r in e.get('roles', []):
            if r not in ROLES:
                raise SystemExit('%s: tile "%s": unknown role %r (use %s)' % (where, eid, r, ', '.join(sorted(ROLES))))
        for t in e.get('dataTypes', []):
            if t not in DATA_TYPES:
                raise SystemExit('%s: tile "%s": unknown data type %r (use %s)' % (where, eid, t, ', '.join(sorted(DATA_TYPES))))


def render(slug, m):
    """The .trex text, in the layout every manifest of this repo has always had."""
    validate(slug, m)
    a = m['author']
    icon = base64.b64encode((ROOT / slug / m['icon']).read_bytes()).decode('ascii')
    out = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<manifest manifest-version="0.1" xmlns="http://www.tableau.com/xml/extension_manifest">',
        '  <worksheet-extension id="%s" extension-version="%s">' % (x(m['id']), x(m['version'])),
        '    <default-locale>en_US</default-locale>',
        '    <name resource-id="name"/>',
        '    <description>%s</description>' % x(m['description']),
        '    <author name="%s" email="%s" organization="%s" website="%s"/>' % (x(a['name']), x(a['email']), x(a['organization']), x(a['website'])),
        '    <min-api-version>%s</min-api-version>' % x(m['minApiVersion']),
        '    <source-location>',
        '      <url>%s</url>' % x(m['url']),
        '    </source-location>',
        '    <icon>%s</icon>' % icon,
        '',
        '    <!-- Adds the "Format Extension" button that opens configure.html -->',
        '    <context-menu>',
        '      <configure-context-menu-item />',
        '    </context-menu>',
    ]
    res = ['    <resource id="name"><text locale="en_US">%s</text></resource>' % x(m['name'])]
    for e in m['encodings']:
        eid = e['id']
        out += ['', '    <encoding id="%s">' % x(eid),
                '      <display-name resource-id="%s-name">%s</display-name>' % (x(eid), x(e['name']))]
        if e.get('dataTypes'):
            out.append('      <data-spec>')
            out += ['        <data-type>%s</data-type>' % t for t in e['dataTypes']]
            out.append('      </data-spec>')
        if e.get('roles'):
            out.append('      <role-spec>')
            out += ['        <role-type>%s</role-type>' % r for r in e['roles']]
            out.append('      </role-spec>')
        out.append('      <fields max-count="%d"/>' % e['maxCount'])
        if e.get('icon'):
            out.append('      <encoding-icon token="%s"/>' % x(e['icon']))
        out.append('      <tooltip resource-id="%s-tooltip">%s</tooltip>' % (x(eid), x(e['tooltip'])))
        out.append('    </encoding>')
        res.append('    <resource id="%s-name"><text locale="en_US">%s</text></resource>' % (x(eid), x(e['name'])))
        res.append('    <resource id="%s-tooltip"><text locale="en_US">%s</text></resource>' % (x(eid), x(e['tooltip'])))
    out += ['  </worksheet-extension>', '', '  <resources>'] + res + ['  </resources>', '</manifest>', '']
    return '\n'.join(out)


def load(ext):
    return json.loads((ext / 'extension.json').read_text(encoding='utf-8'))


def build(check_only):
    """→ list of .trex files that are (check) or were (write) out of step with extension.json."""
    stale = []
    for ext in extensions():
        m = load(ext)
        text = render(ext.name, m)
        t = ext / m['file']
        if not t.exists() or t.read_text(encoding='utf-8') != text:
            stale.append(ext.name + '/' + m['file'])
            if not check_only:
                t.write_text(text, encoding='utf-8')
    return stale


def set_version(ext, version):
    """Rewrites "version" in extension.json in place, keeping the rest of the file as it is."""
    p = ext / 'extension.json'
    s = p.read_text(encoding='utf-8')
    s2, n = re.subn(r'("version":\s*")[^"]*(")', lambda mm: mm.group(1) + version + mm.group(2), s, count=1)
    if n != 1:
        raise SystemExit('%s: no "version" to change' % p)
    p.write_text(s2, encoding='utf-8')


def extract():
    import xml.etree.ElementTree as ET
    ns = {'t': 'http://www.tableau.com/xml/extension_manifest'}
    for ext in sorted(p for p in ROOT.iterdir() if p.is_dir() and any(p.glob('*.trex'))):
        if (ext / 'extension.json').exists():
            continue
        t = sorted(ext.glob('*.trex'))[0]
        root = ET.parse(t).getroot()
        we = root.find('t:worksheet-extension', ns)
        res = {r.get('id'): r.find('t:text', ns).text for r in root.findall('t:resources/t:resource', ns)}
        icon_b64 = we.find('t:icon', ns).text.strip()
        icon_path = 'icons/trex-icon.png'
        if base64.b64encode((ext / icon_path).read_bytes()).decode() != icon_b64 if (ext / icon_path).exists() else True:
            raise SystemExit('%s: icons/trex-icon.png is not the icon in %s' % (ext.name, t.name))
        a = we.find('t:author', ns)
        encs = []
        for e in we.findall('t:encoding', ns):
            eid = e.get('id')
            d = {'id': eid, 'name': res[eid + '-name']}
            dts = [n.text for n in e.findall('t:data-spec/t:data-type', ns)]
            roles = [n.text for n in e.findall('t:role-spec/t:role-type', ns)]
            if dts:
                d['dataTypes'] = dts
            if roles:
                d['roles'] = roles
            d['maxCount'] = int(e.find('t:fields', ns).get('max-count'))
            ic = e.find('t:encoding-icon', ns)
            if ic is not None:
                d['icon'] = ic.get('token')
            d['tooltip'] = res[eid + '-tooltip']
            encs.append(d)
        m = {
            'file': t.name,
            'id': we.get('id'),
            'version': we.get('extension-version'),
            'name': res['name'],
            'description': we.find('t:description', ns).text,
            'author': {k: a.get(k) for k in ('name', 'email', 'organization', 'website')},
            'minApiVersion': we.find('t:min-api-version', ns).text,
            'url': we.find('t:source-location/t:url', ns).text,
            'icon': icon_path,
            'encodings': encs,
        }
        (ext / 'extension.json').write_text(json.dumps(m, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        same = render(ext.name, m) == t.read_text(encoding='utf-8')
        print('%-20s %s' % (ext.name, 'identical' if same else 'DIFFERS'))


if __name__ == '__main__':
    if '--extract' in sys.argv:
        extract()
    else:
        check = '--check' in sys.argv
        bad = build(check)
        if check and bad:
            print('out of step with extension.json: ' + ', '.join(bad) + '\nrun: python3 release.py')
            sys.exit(1)
        print(('written: ' + ', '.join(bad)) if bad else 'all manifests match extension.json')
