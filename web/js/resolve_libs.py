#!/usr/bin/env python3
"""Finds on Maven the libraries that capforge.yml lists without a file or a version.

The web editor's build runs this before `capforge build`. A dependency is looked up when
it is:

  - a JAR or AAR file name that deps/ lacks and deps/urls.txt doesn't download,
    such as gson-2.13.1.jar;
  - a bare library name, such as gson or okhttp;
  - a coordinate without a version, or with the version "latest": com.google.code.gson:gson.

Each one found becomes a full Maven coordinate in capforge.yml, so `capforge build`
downloads it with the libraries it needs. Keys of `libraries:` follow it. Maven Central is
searched first, then Google's Maven repository.

Usage: resolve_libs.py [project-dir] [--report file.json]
Only the standard library is used. Exits 0 even when something isn't found: the build
then reports the missing library itself.
"""

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

CENTRAL_SEARCH = [
    'https://search.maven.org/solrsearch/select',
    'https://central.sonatype.com/solrsearch/select',
]
CENTRAL_REPO = 'https://repo1.maven.org/maven2'
GOOGLE_REPO = 'https://maven.google.com'

FILE_RE = re.compile(r'^(?P<a>[A-Za-z0-9_.+-]+?)-(?P<v>\d[A-Za-z0-9_.+-]*?)(?:-(?P<c>sources|javadoc))?\.(?P<ext>jar|aar)$', re.I)
NAME_RE = re.compile(r'^[A-Za-z0-9_.-]+$')
PART_RE = re.compile(r'^[A-Za-z0-9_.-]+$')


# ---------------------------------------------------------------- network

def _get(url, timeout=30, tries=5):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'capforge-web-build'})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            last = e
        except Exception as e:  # noqa: BLE001 - network errors of any kind
            last = e
        time.sleep(min(2 ** i, 10))
    raise IOError(f'{url}: {last}')


def get_text(url):
    data = _get(url)
    return None if data is None else data.decode('utf-8', 'replace')


def get_json(url):
    text = get_text(url)
    return None if text is None else json.loads(text)


# ---------------------------------------------------------------- versions

def version_key(v):
    parts = re.split(r'[.\-+_]', v)
    key = []
    for p in parts:
        if p.isdigit():
            key.append((2, int(p), ''))
        else:
            low = p.lower()
            # Pre-releases sort below releases.
            rank = 0 if re.match(r'(alpha|beta|rc|cr|m\d|snapshot|dev|preview|eap)', low) else 1
            key.append((rank, 0, low))
    return key


def is_stable(v):
    return not re.search(r'(alpha|beta|rc\d*$|-rc|\.rc|-m\d|snapshot|dev|preview|eap)', v, re.I)


def pick_latest(versions):
    versions = [v for v in versions if v]
    stable = [v for v in versions if is_stable(v)]
    pool = stable or versions
    return max(pool, key=version_key) if pool else None


# ---------------------------------------------------------------- repositories

class Maven:
    """Lookups, with the network calls in one place so tests can replace them."""

    def __init__(self, fetch_text=get_text, fetch_json=get_json):
        self.text = fetch_text
        self.json = fetch_json
        self._google_groups = None
        self._google_index = {}
        self.search_down = False

    # Maven Central

    def central_search(self, query, core=None, rows=40):
        params = {'q': query, 'rows': str(rows), 'wt': 'json'}
        if core:
            params['core'] = core
        for base in CENTRAL_SEARCH:
            try:
                res = self.json(base + '?' + urllib.parse.urlencode(params))
            except (IOError, ValueError):
                continue
            if res and 'response' in res:
                return res['response'].get('docs', [])
        self.search_down = True
        return []

    def central_versions(self, group, artifact):
        url = f"{CENTRAL_REPO}/{group.replace('.', '/')}/{artifact}/maven-metadata.xml"
        try:
            text = self.text(url)
        except IOError:
            return []
        if not text:
            return []
        try:
            root = ET.fromstring(text)
        except ET.ParseError:
            return []
        return [v.text for v in root.iter('version') if v.text]

    # Google's Maven repository

    def google_groups(self):
        if self._google_groups is None:
            try:
                text = self.text(f'{GOOGLE_REPO}/master-index.xml')
                self._google_groups = [e.tag for e in ET.fromstring(text)] if text else []
            except (IOError, ET.ParseError):
                self._google_groups = []
        return self._google_groups

    def google_group(self, group):
        if group not in self._google_index:
            try:
                text = self.text(f"{GOOGLE_REPO}/{group.replace('.', '/')}/group-index.xml")
                root = ET.fromstring(text) if text else None
                self._google_index[group] = {
                    e.tag: [v for v in e.get('versions', '').split(',') if v] for e in (root if root is not None else [])
                }
            except (IOError, ET.ParseError):
                self._google_index[group] = {}
        return self._google_index[group]

    def google_versions(self, group, artifact):
        return self.google_group(group).get(artifact, [])

    def google_find(self, artifact):
        """Groups of Google's repository that have this artifact, best guess first."""
        groups = self.google_groups()
        if not groups:
            return []
        first = artifact.split('-')[0].lower()
        def likely(g):
            last = g.split('.')[-1].lower()
            return last == first or last == artifact.lower() or g.lower().endswith('.' + first)
        candidates = [g for g in groups if likely(g)]
        found = []
        for g in candidates[:25]:
            if artifact in self.google_group(g):
                found.append(g)
        return found


REPACKAGERS = ('orbit', 'repack', 'shaded', 'bundles', 'servicemix', 'wso2', 'jenkins-ci', 'webjars', 'osgi')


def group_score(group, artifact):
    g = group.lower()
    a = artifact.lower()
    first = a.split('-')[0]
    if any(x in g.split('.') for x in REPACKAGERS):
        return 0
    score = 0
    if g.split('.')[-1] == a or g.split('.')[-1] == first:
        score += 3
    if first in g:
        score += 2
    if g.startswith(('com.google.', 'androidx.', 'org.apache.', 'org.jetbrains.', 'com.squareup.', 'io.reactivex')):
        score += 1
    return score


def find(maven, artifact, version=None, group=None):
    """Returns (group, artifact, version, source) or None."""
    if group:
        versions = maven.central_versions(group, artifact)
        source = 'Maven Central'
        if not versions:
            versions = maven.google_versions(group, artifact)
            source = "Google's Maven"
        if not versions:
            return None
        if version:
            return (group, artifact, version, source) if version in versions else None
        latest = pick_latest(versions)
        return (group, artifact, latest, source) if latest else None

    # Google's Maven repository, by groups named like the artifact (androidx.appcompat).
    google = None
    for g in maven.google_find(artifact):
        versions = maven.google_versions(g, artifact)
        if version and version in versions:
            google = (g, artifact, version, "Google's Maven")
        elif not version and versions:
            google = (g, artifact, pick_latest(versions), "Google's Maven")
        if google:
            break

    # Maven Central search by artifact (and version).
    if version:
        docs = maven.central_search(f'a:"{artifact}" AND v:"{version}"', core='gav')
        docs = [d for d in docs if d.get('a') == artifact and d.get('v') == version]
    else:
        docs = maven.central_search(f'a:"{artifact}"')
        docs = [d for d in docs if d.get('a') == artifact]
    central = None
    if docs:
        # Groups named like the artifact first; among those, the one with the most
        # releases (com.squareup.okhttp3 over the old com.squareup.okhttp and over
        # repackaged copies), then the shortest group.
        docs.sort(key=lambda d: (min(group_score(d.get('g', ''), artifact), 2), d.get('versionCount', 0),
                                 -len(d.get('g', '').split('.'))), reverse=True)
        g = docs[0]['g']
        if version:
            central = (g, artifact, version, 'Maven Central')
        else:
            latest = pick_latest(maven.central_versions(g, artifact)) or docs[0].get('latestVersion')
            if latest:
                central = (g, artifact, latest, 'Maven Central')

    # A short name like "annotation" is in many groups: take the one named like it.
    if central and google:
        return google if group_score(google[0], artifact) > group_score(central[0], artifact) else central
    return central or google


# ---------------------------------------------------------------- capforge.yml

def config_path(root):
    for name in ('capforge.yml', 'capforge.yaml', 'rush.yml', 'rush.yaml'):
        if os.path.isfile(os.path.join(root, name)):
            return os.path.join(root, name)
    return None


def list_block(lines, key):
    """(start, end) line range of the items of a top-level list, or None."""
    for i, line in enumerate(lines):
        if re.match(rf'^{key}:\s*(#.*)?$', line):
            j = i + 1
            end = j
            while j < len(lines):
                l = lines[j]
                if re.match(r'^\s*-\s', l) or re.match(r'^\s*-$', l):
                    end = j + 1
                elif l.strip() == '' or l.lstrip().startswith('#'):
                    pass
                else:
                    break
                j += 1
            return (i + 1, end)
    return None


ITEM_RE = re.compile(r'^(?P<pre>\s*-\s*)(?P<q>[\'"]?)(?P<val>[^\'"#]*?)(?P=q)(?P<post>\s*(#.*)?)$')


def dependency_items(lines):
    block = list_block(lines, 'dependencies')
    if not block:
        return []
    out = []
    for i in range(*block):
        m = ITEM_RE.match(lines[i])
        if m and m.group('val').strip():
            out.append((i, m.group('val').strip()))
    return out


def url_files(root):
    path = os.path.join(root, 'deps', 'urls.txt')
    if not os.path.isfile(path):
        return set()
    names = set()
    with open(path, encoding='utf-8') as f:
        for line in f:
            parts = line.split()
            if parts and not parts[0].startswith('#'):
                names.add(parts[0])
    return names


def wanted(dep, root, downloads):
    """What to look up for a dependency: (artifact, version, group) or None."""
    parts = dep.split(':')
    if len(parts) >= 2 and all(PART_RE.match(p) for p in parts):
        if len(parts) == 2:
            return (parts[1], None, parts[0])
        if len(parts) == 3 and parts[2].lower() in ('latest', '+', 'latest.release'):
            return (parts[1], None, parts[0])
        return None  # A full coordinate: capforge resolves it.
    if dep.lower().endswith(('.jar', '.aar')):
        if os.path.isfile(os.path.join(root, 'deps', dep)) or dep in downloads:
            return None
        m = FILE_RE.match(dep)
        if m:
            return (m.group('a'), m.group('v'), None)
        return (dep.rsplit('.', 1)[0], None, None)
    if NAME_RE.match(dep) and '.' not in dep:
        return (dep, None, None)
    return None


def rename_library_keys(lines, renames):
    block = None
    for i, line in enumerate(lines):
        if re.match(r'^libraries:\s*(#.*)?$', line):
            block = i
            break
    if block is None:
        return
    j = block + 1
    while j < len(lines) and (lines[j].startswith((' ', '\t')) or not lines[j].strip()):
        for old, new in renames.items():
            m = re.match(rf'^(\s*)([\'"]?){re.escape(old)}\2(\s*:.*)$', lines[j])
            if m:
                lines[j] = f'{m.group(1)}{new}{m.group(3)}'
        j += 1


def resolve(root, maven, log=print):
    path = config_path(root)
    if not path:
        return []
    with open(path, encoding='utf-8') as f:
        text = f.read()
    lines = text.split('\n')
    downloads = url_files(root)
    have = set()
    report = []
    renames = {}
    for i, dep in dependency_items(lines):
        want = wanted(dep, root, downloads)
        if not want:
            continue
        artifact, version, group = want
        try:
            hit = find(maven, artifact, version, group)
        except Exception as e:  # noqa: BLE001
            hit = None
            log(f'warning: looking up {dep} failed: {e}')
        if not hit:
            if maven.search_down:
                log(f'warning: Maven Central\'s search did not answer, so {dep} was not looked up. Build again in a moment.')
            else:
                log(f'warning: {dep} was not found on Maven Central or Google\'s Maven repository. '
                    'Add the file to deps/, or write its group:artifact:version in capforge.yml.')
            report.append({'from': dep, 'to': None})
            continue
        g, a, v, source = hit
        coord = f'{g}:{a}:{v}'
        if coord in have:
            lines[i] = None
        else:
            m = ITEM_RE.match(lines[i])
            lines[i] = f"{m.group('pre')}{coord}{m.group('post')}"
            have.add(coord)
        renames[dep] = f'{g}:{a}'
        log(f'> found {dep} on {source}: {coord}')
        report.append({'from': dep, 'to': coord, 'source': source})
    if renames:
        lines = [l for l in lines if l is not None]
        rename_library_keys(lines, {k: v for k, v in renames.items() if k.lower().endswith(('.jar', '.aar')) or ':' not in k})
        with open(path, 'w', encoding='utf-8') as f:
            f.write('\n'.join(lines))
    return report


def main(argv):
    root = '.'
    report_file = None
    args = list(argv)
    while args:
        a = args.pop(0)
        if a == '--report':
            report_file = args.pop(0)
        else:
            root = a
    report = resolve(root, Maven())
    if report_file:
        with open(report_file, 'w', encoding='utf-8') as f:
            json.dump(report, f)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
