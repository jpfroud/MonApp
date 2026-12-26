# Verdict sur un rapport Semgrep : semgrep.py <rapport> <code de sortie> <version attendue>. Un rapport douteux est un échec.
import json
from pathlib import Path, PurePosixPath
import sys

try:
    report = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
except (OSError, UnicodeError, json.JSONDecodeError):
    sys.exit("Rapport Semgrep illisible ou absent.")
if not isinstance(report, dict) or report.get("version") != sys.argv[3]:
    sys.exit("Format ou version du rapport Semgrep inattendu.")
findings, errors = report.get("results"), report.get("errors")
paths = report.get("paths")
scanned = paths.get("scanned") if isinstance(paths, dict) else None
if not all(isinstance(value, list) for value in (findings, errors, scanned)):
    sys.exit("Rapport Semgrep incomplet.")
if not all(isinstance(path, str) for path in scanned):
    sys.exit("Cibles Semgrep invalides.")
roots = set()
for target in scanned:
    path = PurePosixPath(target)
    if path.is_absolute():
        try:
            path = path.relative_to(Path.cwd().as_posix())
        except ValueError:
            sys.exit("Une cible Semgrep sort du projet.")
    if len(path.parts) < 2 or ".." in path.parts:
        sys.exit("Une cible Semgrep ne désigne pas un fichier du projet.")
    roots.add(path.parts[0])
print(f"Semgrep : {len(scanned)} fichiers analysés, {len(findings)} alertes, {len(errors)} erreurs.")
for error in errors[:5]:
    if isinstance(error, dict):
        print(f"Erreur de scan {error.get('type')!r} dans {error.get('path')!r}.")
if not {"server", "src"}.issubset(roots) or int(sys.argv[2]) or findings or errors:
    sys.exit("Analyse Semgrep incomplète ou signalement bloquant.")
