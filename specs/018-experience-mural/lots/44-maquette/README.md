# Maquette du lot 44

Jetable : elle sert la seule [ADR-0007](../../../../docs/adr/0007-postgresql-et-plusieurs-pods.md) et disparaît avec le lot. Aucun code du produit, aucune dépendance ajoutée au dépôt, données inventées. Linux, Node 24, PostgreSQL 16 et compte système `postgres` ; à lancer en `root` dans un conteneur d’essai.

```bash
M=/var/tmp/maquette44; mkdir -p $M && cp base.sh $M/ && chown -R postgres $M && chmod 755 $M/base.sh
runuser -u postgres -- $M/base.sh init; runuser -u postgres -- $M/base.sh start </dev/null >/dev/null 2>&1
createdb -h 127.0.0.1 -p 5544 -U canevif canevif
mkdir /tmp/m && cp *.mjs /tmp/m/ && cd /tmp/m && npm init -y && npm i --ignore-scripts pg@8 ws@8.23.1
node essai.mjs lease pannes            # ou bus ; environ une minute
STEAL=1 node essai.mjs lease pannes    # reprise immédiate quand le pod ne répond plus
SABOTAGE=ack-early node essai.mjs bus pannes   # doit finir par ÉCHEC : le contrôle voit une perte
SABOTAGE=sans-echeance STEAL=1 node essai.mjs lease pannes   # ÉCHEC : un pod isolé resterait maître
node essai.mjs lease ajout boards=60 people=300 rate=5   # pod ajouté, puis tableaux cédés
TX=chatty NETMS=1 node essai.mjs lease charge seconds=5   # 14 appels par geste, 1 ms chacun
node essai.mjs bus charge boards=60 people=300 rate=5 pods=3 seconds=4
```

`deux-modes.mjs` joue un même corps de transaction sur SQLite et sur PostgreSQL. `pont.mjs` mesure un appel synchrone par-dessus PostgreSQL. `ecarts.mjs` compare 150 expressions entre SQLite et le traducteur de la tranche 2, dans une base créée par `CREATE DATABASE dialecte TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`. Depuis le dépôt, `node --import ./compte-requetes.mjs par-geste.mjs` compte les requêtes du vrai serveur pour un geste. Deux essais simultanés demandent deux bases (`base.sh init 2`, `CLUSTER=2`).
