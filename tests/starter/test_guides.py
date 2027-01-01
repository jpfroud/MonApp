"""The English and French installation guides give the same steps: same sections, same commands, same values."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENGLISH, FRENCH = ROOT / 'docs/operations/installation.md', ROOT / 'docs/operations/installation.fr.md'
# Free names and placeholders, in the language of each guide.
NAMES = {'chez-nous': 'our-site', 'votre-modele': 'your-model', 'AAAAMMJJ': 'YYYYMMDD', 'Vérifié': 'Verified', 'ARRÊTER': 'STOP'}
FENCE = re.compile(r'^[ \t]*```(\w*)[^\n]*\n(.*?)^[ \t]*```', re.M | re.S)


def same(text):
    text = text.replace('\r', '')
    for french, english in NAMES.items():
        text = text.replace(french, english)
    return text


def commands(text):
    """Each block, without what a person reads in it: comments and announced messages."""
    blocks = []
    for language, body in FENCE.findall(same(text)):
        body = re.sub(r'(^|\s)# .*$', '', body, flags=re.M)
        body = re.sub(r"""\b(echo|Read-Host) +(?:'[^']*'|"[^"]*")""", r'\1 …', body)
        # Announced by the guide’s own verifier, or by the shell when a value is missing.
        body = re.sub(r"^( *verifier .*) '[^']*'$", r'\1 …', body, flags=re.M)
        body = re.sub(r'(\$\{\w+:\?)[^}]*\}', r'\1}', body)
        blocks.append((language, [' '.join(line.split()) for line in body.split('\n') if line.strip()]))
    return blocks


def shape(text):
    text = FENCE.sub('', same(text))
    return {
        'sections': [len(marks) for marks in re.findall(r'^(#+) ', text, re.M)],
        'table rows': len(re.findall(r'^\|', text, re.M)),
        'list items': len(re.findall(r'^\s*(?:[-*]|\d+\.) ', text, re.M)),
        'values': sorted(re.findall(r'`([^`\n]+)`', text)),
    }


class GuideTests(unittest.TestCase):
    maxDiff = None

    def setUp(self):
        self.english, self.french = (path.read_text(encoding='utf-8') for path in (ENGLISH, FRENCH))

    def test_same_commands(self):
        self.assertGreater(len(commands(self.english)), 10)
        self.assertEqual(commands(self.english), commands(self.french))

    def test_same_shape(self):
        self.assertEqual(shape(self.english), shape(self.french))

    def test_a_changed_command_is_seen(self):
        block = '```bash\n# {}\ndocker compose {} && echo \'{}\'\n```\n'
        self.assertEqual(commands(block.format('Start', 'up', 'Ready')), commands(block.format('Démarrer', 'up', 'Prêt')))
        self.assertNotEqual(commands(block.format('Start', 'up', 'Ready')), commands(block.format('Start', 'down', 'Ready')))


if __name__ == '__main__':
    unittest.main()
