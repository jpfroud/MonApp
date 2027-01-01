"""The documents that exist in one language only are in English (docs/engineering/langues.md)."""
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# French on purpose: French versions, working notes, tool files, and the French column of the glossary and of the message table.
FRENCH = ('specs/', 'docs/interne/', '.specify/', '.agents/', '.claude/', 'README.fr.md', 'docs/utilisation.md', 'docs/operations/installation.fr.md', 'docs/engineering/glossaire-anglais.md', 'docs/engineering/langues-messages.md')
# These two folders hold French notes, but say in English what they are.
ENGLISH = ('docs/interne/README.md', 'specs/README.md')
# Words that English does not use, or not several times in one line.
WORDS = re.compile(r"(?<![\w’'-])(?:le|les|la|des|du|une|est|sont|dans|pour|avec|pas|qui|aux|sur|ou|et|sans|cette|ce|par|au|ne|en|il|elle|se|son|sa|ses|être|plus|cela|leur|dont|chaque|[ldnscj]’\w+|qu’\w+)(?![\w’'-])", re.I)
ACCENT = re.compile(r'\w*[àâçéèêëîïôùûœ]\w*', re.I)
# Names and borrowed words.
KNOWN = {'café', 'naïve', 'résumé', 'français', 'française'}


def readable(text):
    """What a person reads: neither samples of the interface’s source code, written in French, nor code between backquotes, nor addresses, nor words quoted in French between « »."""
    text = re.sub(r'^```tsx$.*?^```$', lambda sample: '\n' * sample.group().count('\n'), text, flags=re.M | re.S)
    text = re.sub(r'`[^`\n]*`', '', text)
    text = re.sub(r'«[^»]*»', lambda quote: re.sub(r'[^\n]', '', quote.group()), text)
    return re.sub(r'https?://\S+|\]\([^)\n]*\)|<[^>\n]*>', ' ', text)


def french(text):
    kept, section = [], False
    for number, line in enumerate(readable(text.replace('\r', '')).split('\n'), 1):
        if re.match(r'#+ ', line):
            section = 'en français' in line.lower()
        # The way to the French version is written in French.
        if section or line.lstrip('*_> ').lower().startswith('en français'):
            continue
        accents = [word for word in ACCENT.findall(line) if word.lower() not in KNOWN]
        words = {word.lower() for word in WORDS.findall(line)}
        if accents or len(words) >= 2:
            kept.append((number, line.strip()[:120]))
    return kept


def faults(root=ROOT):
    names = subprocess.run(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.md'], cwd=root, capture_output=True, text=True, check=True).stdout.split('\0')
    found = []
    for name in names:
        file = root / name
        if not name or not file.is_file() or (name.startswith(FRENCH) and name not in ENGLISH):
            continue
        found += [f'{name}:{number}: {line}' for number, line in french(file.read_text(encoding='utf-8'))]
    return found


class EnglishTests(unittest.TestCase):
    def test_documents_are_in_english(self):
        self.assertEqual(faults(), [])

    def test_french_is_seen(self):
        for line in ('Le serveur vérifie chaque écriture.', 'Lancer la commande dans le dossier.', '| Port | Ouvert par le script |', '# sauvegarder avant la mise en service', 'L’image est dans le ZIP'):
            self.assertEqual(len(french(line)), 1, line)

    def test_english_is_accepted(self):
        for line in ('The server checks every write.', 'Run it on 24 March 2027.', 'The owner wrote « une seule version » (“a single version”).', 'Use `-Retour`, [guide](installation.fr.md#défauts-connus).', '*En français : [présentation](README.fr.md) et guide.*'):
            self.assertEqual(french(line), [], line)

    def test_french_places_are_left_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            subprocess.run(['git', 'init', '-q', folder], check=True)
            (root / 'specs').mkdir()
            for name in ('specs/note.md', 'specs/README.md', 'GUIDE.md'):
                (root / name).write_text('Tout est dans le dossier.\n', encoding='utf-8')
            self.assertEqual([line.split(':')[0] for line in faults(root)], ['GUIDE.md', 'specs/README.md'])


if __name__ == '__main__':
    unittest.main()
