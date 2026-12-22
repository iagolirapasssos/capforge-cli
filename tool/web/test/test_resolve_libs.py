"""Tests of web/js/resolve_libs.py, the step of the web build that finds libraries on Maven.

Run: python3 -m unittest discover -s tool/web/test -p 'test_*.py'
With LIVE=1 the last test also asks Maven Central and Google's Maven repository.
"""

import json
import os
import sys
import tempfile
import unittest
import urllib.parse

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', '..', 'web', 'js'))
import resolve_libs as R  # noqa: E402

CENTRAL_META = {
    'com/google/code/gson/gson': ['2.10.1', '2.11.0', '2.13.1', '3.0.0-rc1'],
    'com/squareup/okhttp3/okhttp': ['4.11.0', '4.12.0', '5.0.0-alpha.14'],
    'com/squareup/okhttp/okhttp': ['2.7.4', '2.7.5'],
    'org/apache/commons/commons-lang3': ['3.16.0', '3.17.0'],
}
SEARCH = [
    {'g': 'org.lucee', 'a': 'gson', 'v': '2.13.1', 'latestVersion': '2.9.0', 'versionCount': 3, 'timestamp': 1760000000000},
    {'g': 'com.google.code.gson', 'a': 'gson', 'v': '2.13.1', 'latestVersion': '2.13.1', 'versionCount': 40, 'timestamp': 1740000000000},
    {'g': 'com.squareup.okhttp', 'a': 'okhttp', 'v': '2.7.5', 'latestVersion': '2.7.5', 'versionCount': 30, 'timestamp': 1450000000000},
    {'g': 'org.wso2.orbit.com.squareup.okhttp', 'a': 'okhttp', 'v': '4.12.0.wso2v5', 'latestVersion': '4.12.0.wso2v5', 'versionCount': 5, 'timestamp': 1760000000000},
    {'g': 'com.squareup.okhttp3', 'a': 'okhttp', 'v': '4.12.0', 'latestVersion': '5.0.0-alpha.14', 'versionCount': 60, 'timestamp': 1750000000000},
    {'g': 'org.apache.commons', 'a': 'commons-lang3', 'v': '3.17.0', 'latestVersion': '3.17.0', 'versionCount': 20},
]
GOOGLE = {
    'master-index.xml': '<?xml version="1.0"?><metadata><androidx.annotation/><androidx.appcompat/><com.google.android.material/></metadata>',
    'androidx/annotation/group-index.xml': '<?xml version="1.0"?><androidx.annotation><annotation versions="1.8.0,1.9.0,1.9.1,1.10.0-alpha01"/></androidx.annotation>',
    'androidx/appcompat/group-index.xml': '<?xml version="1.0"?><androidx.appcompat><appcompat versions="1.6.1,1.7.0"/></androidx.appcompat>',
    'com/google/android/material/group-index.xml': '<?xml version="1.0"?><com.google.android.material><material versions="1.12.0"/></com.google.android.material>',
}


def fake_text(url):
    if url.startswith(R.GOOGLE_REPO):
        return GOOGLE.get(url[len(R.GOOGLE_REPO) + 1:])
    if url.startswith(R.CENTRAL_REPO):
        key = url[len(R.CENTRAL_REPO) + 1:].rsplit('/', 1)[0]
        if key not in CENTRAL_META:
            return None
        return '<metadata><versioning><versions>' + ''.join(f'<version>{v}</version>' for v in CENTRAL_META[key]) + '</versions></versioning></metadata>'
    raise AssertionError(url)


def fake_json(url):
    q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)['q'][0]
    a = q.split('a:"')[1].split('"')[0]
    v = q.split('v:"')[1].split('"')[0] if 'v:"' in q else None
    docs = [d for d in SEARCH if d['a'] == a and (v is None or d['v'] == v)]
    return {'response': {'docs': docs}}


def project(yml, files=()):
    root = tempfile.mkdtemp()
    os.makedirs(os.path.join(root, 'deps'))
    with open(os.path.join(root, 'capforge.yml'), 'w') as f:
        f.write(yml)
    for name in files:
        with open(os.path.join(root, name), 'w') as f:
            f.write('x')
    return root


def read(root):
    with open(os.path.join(root, 'capforge.yml')) as f:
        return f.read()


class ResolveTest(unittest.TestCase):
    def run_resolve(self, root):
        logs = []
        report = R.resolve(root, R.Maven(fake_text, fake_json), log=logs.append)
        return report, logs

    def test_file_names_become_coordinates(self):
        root = project("version: '1.0'\ndependencies:\n- gson-2.13.1.jar   # JSON\n- commons-lang3-3.17.0.jar\n- annotation-1.9.1.aar\nlibraries:\n  gson-2.13.1.jar: provided\n")
        report, logs = self.run_resolve(root)
        text = read(root)
        self.assertIn('- com.google.code.gson:gson:2.13.1   # JSON', text)
        self.assertIn('- org.apache.commons:commons-lang3:3.17.0', text)
        self.assertIn('- androidx.annotation:annotation:1.9.1', text)
        self.assertIn('  com.google.code.gson:gson: provided', text)
        self.assertEqual("Google's Maven", report[2]['source'])
        self.assertTrue(any('found gson-2.13.1.jar' in l for l in logs))

    def test_names_and_versionless_coordinates_get_the_latest_stable(self):
        root = project('dependencies:\n- okhttp\n- com.google.code.gson:gson\n- appcompat\n- com.squareup.okhttp3:okhttp:latest\n')
        self.run_resolve(root)
        text = read(root)
        self.assertIn('- com.squareup.okhttp3:okhttp:4.12.0\n', text)
        self.assertIn('- com.google.code.gson:gson:2.13.1\n', text)
        self.assertIn('- androidx.appcompat:appcompat:1.7.0\n', text)
        # The same library twice is listed once.
        self.assertEqual(1, text.count('okhttp3:okhttp'))

    def test_files_that_exist_or_download_and_full_coordinates_are_left_alone(self):
        yml = 'dependencies:\n- mine.jar\n- later-1.0.jar\n- com.google.code.gson:gson:2.10.1\n#- gson-2.13.1.jar\n'
        root = project(yml, ['deps/mine.jar'])
        with open(os.path.join(root, 'deps', 'urls.txt'), 'w') as f:
            f.write('later-1.0.jar https://example.com/later-1.0.jar\n')
        report, _ = self.run_resolve(root)
        self.assertEqual([], report)
        self.assertEqual(yml, read(root))

    def test_unknown_libraries_are_reported_and_kept(self):
        yml = 'dependencies:\n- nothing-here-1.0.jar\n'
        root = project(yml)
        report, logs = self.run_resolve(root)
        self.assertEqual([{'from': 'nothing-here-1.0.jar', 'to': None}], report)
        self.assertEqual(yml, read(root))
        self.assertTrue(any(l.startswith('warning:') for l in logs))

    def test_report_file(self):
        root = project('dependencies:\n- gson-2.13.1.jar\n')
        out = os.path.join(root, 'report.json')
        cwd = os.getcwd()
        old = R.Maven.__init__.__defaults__
        R.Maven.__init__.__defaults__ = (fake_text, fake_json)
        try:
            R.main([root, '--report', out])
        finally:
            R.Maven.__init__.__defaults__ = old
            os.chdir(cwd)
        with open(out) as f:
            self.assertEqual('com.google.code.gson:gson:2.13.1', json.load(f)[0]['to'])

    def test_version_order(self):
        self.assertEqual('2.13.1', R.pick_latest(['2.9.0', '2.13.1', '2.10', '3.0.0-rc1']))
        self.assertEqual('1.0-beta', R.pick_latest(['1.0-alpha', '1.0-beta']))

    @unittest.skipUnless(os.environ.get('LIVE') == '1', 'set LIVE=1 to ask the real repositories')
    def test_live(self):
        root = project('dependencies:\n- gson-2.13.1.jar\n- commons-lang3-3.17.0.jar\n- annotation-1.9.1.jar\n- okhttp\n')
        report = R.resolve(root, R.Maven(), log=print)
        text = read(root)
        print(text)
        self.assertIn('com.google.code.gson:gson:2.13.1', text)
        self.assertIn('org.apache.commons:commons-lang3:3.17.0', text)
        self.assertIn('androidx.annotation:annotation:1.9.1', text)
        self.assertIn('com.squareup.okhttp3:okhttp:', text)
        self.assertNotIn('com.squareup.okhttp:okhttp:', text)
        self.assertNotIn('wso2', text)
        self.assertTrue(all(r['to'] for r in report))


if __name__ == '__main__':
    unittest.main()
