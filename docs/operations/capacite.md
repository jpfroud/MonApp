# Ce qu’une instance supporte

Mesures du lot 43, 23 décembre 2026. **Elles ne valent pas mesure sur l’OpenShift du propriétaire** : conteneur de session, 4 processeurs Intel Xeon à 2,30 GHz, 16 Gio, Node 24.24, disque local dont `fsync` prend 0,16 ms (médiane). Le serveur, le poste de mesure et la base partagent cette machine. Aucun réseau ni routeur entre eux.

## Rejouer

```bash
node scripts/organization-fixture.mjs --database /tmp/organisation.sqlite --accounts 45000 --boards 200000
node scripts/load-organization.mjs --database /tmp/organisation.sqlite --repeats 6
node scripts/load-organization-live.mjs --database /tmp/organisation.sqlite --people 1000,2000,4000
```

La base est inventée. Les mesures y ajoutent des sessions et des écritures : ne jamais viser une base réelle. Une vraie base garde beaucoup plus d’écritures par tableau ; celle-ci n’en garde qu’une, avec huit notes par tableau.

## Lectures, avant correction

Durée médiane, puis pire attente d’une autre personne au même moment. Le serveur n’a qu’un fil : une lecture lente retarde tout le monde.

| Lecture | 5 000 comptes, 20 000 tableaux | 45 000 comptes, 200 000 tableaux |
|---|---|---|
| Accueil, liste des tableaux (compte le plus chargé) | 5 ms · 6 ms | 5 ms · 5 ms |
| Ouvrir un tableau de huit notes | 3 ms · 4 ms | 3 ms · 4 ms |
| Partager, choisir une personne | 2 ms · 4 ms | 2 ms · 3 ms |
| Administration, membres d’un espace | 4 ms · 4 ms | 5 ms · 7 ms |
| **Recherche, mot courant** | 23 à 48 ms · 49 ms | **426 à 581 ms · 749 ms** |
| **Recherche, début de mot** | 23 à 46 ms · 48 ms | **321 à 611 ms · 631 ms** |
| Recherche, mot absent | 2 ms · 2 ms | 1 à 3 ms · 3 ms |
| **Annuaire, première page de 100 comptes** | 8 ms · 8 ms | **119 ms · 122 ms** |
| **Annuaire, dernière page** | 11 ms · 11 ms | **188 ms · 214 ms** |
| **Annuaire, retrouver une adresse** | 8 ms · 6 ms | **135 ms · 142 ms** |

Démarrage : 0,2 s et 0,7 s. Base : 283 Mio et 2,1 Gio.

## Personnes connectées en même temps

Tableaux différents, cinq personnes par tableau, base de 45 000 comptes, 12 s par palier. « Confirmation » : délai entre l’envoi d’un geste et sa confirmation durable (p95).

| Profil | Personnes | Écritures/s | Confirmation p95 | Autre lecture p95 | Processeur | Mémoire |
|---|---|---|---|---|---|---|
| Ordinaire | 1 000 | 200 | 14 ms | 12 ms | 0,42 | 214 Mio |
| Ordinaire | 2 000 | 400 | 126 ms | 416 ms | 0,78 | 289 Mio |
| Ordinaire | 4 000 | 800 | 161 ms | 707 ms | 0,91 | 354 Mio |
| Ordinaire | 6 000 | 1 200 demandées | **4 429 ms** | 15 170 ms | 0,86 | 446 Mio |
| Soutenu | 250 | 500 | 12 ms | 10 ms | 0,58 | 195 Mio |
| Soutenu | 500 | 1 000 | 185 ms | 413 ms | 0,86 | 206 Mio |
| Soutenu | 1 000 | 2 000 demandées | **5 938 ms** | 14 542 ms | 0,87 | 264 Mio |

- **Ordinaire**, hypothèse à confirmer : une écriture toutes les cinq secondes et deux positions de curseur par seconde, par personne connectée.
- **Soutenu** : deux écritures et dix positions par seconde sans pause, le rythme de `scripts/load.mjs`.

Une instance sature vers **1 000 écritures par seconde**, toutes personnes confondues. Au profil ordinaire, elle est à l’aise à 1 000 personnes connectées ; les autres lectures attendent déjà 0,4 s à 2 000 ; elle s’effondre entre 4 000 et 6 000. Un seul fil est occupé : un deuxième processeur n’y change presque rien. Un disque plus lent abaisse ce plafond.
