"""Chaque lien relatif d'un document mène à un fichier, et chaque ancre à un titre."""
import re
import subprocess
import tempfile
import unittest
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
# Fiches et journaux datés : leurs liens décrivent l'état du dépôt à leur date.
HISTORY = ('specs/', '.specify/', '.agents/', '.claude/', 'docs/interne/journal-des-essais.md')
LINK = re.compile(r'\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)|(?:src|srcset|href)="([^"]+)"')
FENCE = re.compile(r'^(```|~~~).*?^\1', re.M | re.S)


def slug(title):
    title = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', title).replace('`', '').replace('*', '')
    return re.sub(r'\s', '-', re.sub(r'[^\w\s-]', '', title.strip().lower()))


def anchors(path):
    seen, found = {}, set()
    for title in re.findall(r'^#{1,6}\s+(.+?)\s*#*$', FENCE.sub('', path.read_text(encoding='utf-8')), re.M):
        name = slug(title)
        found.add(name + (f'-{seen[name]}' if name in seen else ''))
        seen[name] = seen.get(name, 0) + 1
    return found


def broken(root=ROOT):
    names = subprocess.run(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.md'], cwd=root, capture_output=True, text=True, check=True).stdout.split('\0')
    faults = []
    for name in names:
        file = root / name
        if not name or name.startswith(HISTORY) or not file.is_file():
            continue
        for match in LINK.finditer(re.sub(r'`[^`\n]*`', '', FENCE.sub('', file.read_text(encoding='utf-8')))):
            target = match.group(1) or match.group(2)
            if re.match(r'[a-z]+:|/', target) or '@' in target:
                continue
            path, _, anchor = unquote(target).partition('#')
            full = (file.parent / path).resolve() if path else file
            if not full.exists():
                faults.append(f'{name} : {target} (fichier absent)')
            elif anchor and full.suffix == '.md' and anchor not in anchors(full):
                faults.append(f'{name} : {target} (titre absent)')
    return faults


class LinkTests(unittest.TestCase):
    def test_links(self):
        self.assertEqual(broken(), [])

    def test_faults_are_seen(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            subprocess.run(['git', 'init', '-q', folder], check=True)
            (root / 'été.md').write_text('# Un titre\n[a](absent.md) [b](#rien) [c](%C3%A9t%C3%A9.md#un-titre)\n', encoding='utf-8')
            self.assertEqual(broken(root), ['été.md : absent.md (fichier absent)', 'été.md : #rien (titre absent)'])


if __name__ == '__main__':
    unittest.main()
