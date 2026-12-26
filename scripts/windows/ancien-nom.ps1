# L'ancien nom de Canevif, au seul endroit où les scripts Windows le gardent (lot 80) : ils passent une installation d'avant la onzième
# préversion au nouveau nom, et savent y revenir. À retirer à la treizième. Le serveur a le même fichier : server/former-name.mjs.
$ancienNom = 'monapp'
$ancienDossier = '/var/lib/monapp'
$ancienneOrigine = 'MONAPP_PUBLIC_ORIGIN'

# Un réglage d'avant sous son nom d'aujourd'hui, sinon $null. Oublié, il rouvrirait par exemple une inscription fermée.
function Nom-Du-Reglage([string]$nom) { if ($nom -cmatch '^(MONAPP|CANEVIF)_(.+)$') { return "CANEVIF_$($Matches[2])" } else { return $null } }

# Joué par bash dans l'image de PostgreSQL : /de, en lecture seule, passe dans /vers. Rien ne s'efface.
# La base remplace celle de /vers, mise de côté dans un dossier .avant-… du même volume. Pour le reste, seul ce qui manque dans /vers s'ajoute.
# Sans accent : Windows PowerShell 5.1 ne les transmettrait pas à kubectl.
$copieDeVolume = @'
set -euo pipefail
entrees() { find "$1" -mindepth 1 -maxdepth 1 ! -name lost+found ! -name '.avant-*' ! -name '.copie*' "${@:2}"; }
releve() { cd "$1"; find . -mindepth 1 \( -name lost+found -o -name '.avant-*' -o -name '.copie*' \) -prune -o \( -type d -printf 'd %m %P\n' -o -type l -printf 'l %l %P\n' -o -type f -printf 'f %m %s %P\n' \) | LC_ALL=C sort
  find . \( -name lost+found -o -name '.avant-*' -o -name '.copie*' \) -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum; }
garder=mode,timestamps,links
# Avec Docker, le dossier du volume lui-meme garde son compte ; Kubernetes le regle seul.
if [ "$(id -u)" = 0 ]; then garder=$garder,ownership; chown --reference=/de /vers; chmod --reference=/de /vers; fi
if [ -d /de/userdata ]; then
  [ ! -e /de/userdata/postmaster.pid ] && LC_ALL=C pg_controldata /de/userdata | grep -q '^Database cluster state: *shut down$' || { echo 'La base ne s est pas arretee proprement.' >&2; exit 4; }
  # Avant de rien deplacer : une coupure a cet instant laisse la marque.
  : > /vers/.copie-en-cours
  if [ -n "$(entrees /vers -print -quit)" ]; then
    cote="/vers/.avant-$(date -u +%Y%m%d-%H%M%S)"; mkdir "$cote"
    entrees /vers -exec mv -t "$cote" {} +
  fi
  entrees /de -exec cp -R --no-dereference --preserve=$garder -t /vers {} +
  [ "$(releve /de | sha256sum)" = "$(releve /vers | sha256sum)" ] || { echo 'La copie differe de l original.' >&2; exit 5; }
  sync
  rm /vers/.copie-en-cours
else
  # Chaque piece arrive entiere, sous un autre nom, avant de prendre sa place.
  rm -rf /vers/.copie-piece
  entrees /de -print0 | while IFS= read -r -d '' piece; do
    nom=$(basename "$piece")
    [ ! -e "/vers/$nom" ] || continue
    cp -R --no-dereference --preserve=$garder "$piece" /vers/.copie-piece
    sync
    mv -T /vers/.copie-piece "/vers/$nom"
  done
fi
sync
echo 'Copie faite.'
'@
