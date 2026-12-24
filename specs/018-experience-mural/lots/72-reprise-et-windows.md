# Lot 72 · Reprendre où l’on était, installation Windows complète

**But.** Trois retours du propriétaire sur la septième préversion (`c2e490e9`), essayée sous Windows. Tâche T87.

- **A.** « Dans Mural, quand on quitte le board et qu’on revient dessus, on revient à l’endroit où on a quitté. »
- **B.** « je comprends pas pourquoi je ne peux pas inviter quelqu’un qui n’a pas de compte. J’avais demandé à ce que par défaut on puisse le faire. »
- **C.** « j’ai toujours pas vu l’interface d’admin général. L’admin de tout le produit, pas juste d’un espace. »

Cause de B et C : l’installation Windows du guide est en HTTP. Les liens visiteurs demandent HTTPS et `MONAPP_VISITOR_LINKS` ; l’administration générale demande une migration puis une désignation.

## Attendu

1. Dernière vue gardée par personne et par tableau : centre et zoom. Jamais visible par d’autres, effacée à la déconnexion, nombre de tableaux borné, aucun changement de schéma.
2. Priorités : lien vers un objet, un commentaire ou une présentation ; dernière vue ; vue de départ du tableau ; cadrage du contenu.
3. Rechargement, retour arrière, autre onglet, visiteur, suivi, présentation, recherche ; 1440 et 390 px ; trois moteurs ; aucun saut au premier affichage.
4. Un script PowerShell dans le ZIP de la préversion installe, met à jour et revient en arrière, en HTTPS local, visiteurs et administration générale compris. Il remet l’ancienne installation si une étape échoue.
5. La fenêtre Partager dit la vraie raison quand HTTPS manque ; l’administration générale a une entrée visible.
6. Limites gardées : cookies sûrs et origine HTTPS exacte pour les visiteurs, aucune désignation automatique, rien d’activé dans l’image seule. Relecture de sécurité.

## Résultat

### A · Reprendre où l’on était

- Un tableau se rouvre au même centre et au même zoom, dès la première image, même à un endroit vide ; « Cadrer le contenu » est alors affiché près du zoom. Vrai depuis l’accueil, la recherche, « Précédent », un rechargement et un autre onglet, et dans une fenêtre d’une autre taille.
- `src/last-view.ts` garde tout dans le navigateur : par compte pour un membre (100 tableaux, effacés à la déconnexion), par onglet pour un visiteur (effacé quand il ferme sa visite). Rien ne part au serveur.
- La vue de départ sert à la première visite, et tant que la personne n’a rien déplacé. Sa fenêtre et l’aide le disent.
- Une présentation ou la zone imposée d’un groupe ne remplace pas l’endroit quitté. Une vue suivie, elle, compte : c’est ce que l’on regardait en partant.

**Limites.** Avec une taille de tableau déclarée, un endroit hors de cette surface se rouvre à son bord. Recharger une adresse qui désigne un objet ramène à l’objet. Le même tableau dans deux onglets : le dernier déplacement l’emporte.

### B · Inviter sans compte, sous Windows

- `canevif.ps1`, dans le ZIP, installe et met à jour par la même commande, revient avec `-Retour`. Canevif s’ouvre en HTTPS sur `https://localhost:8443`, liens visiteurs ouverts. Le serveur HTTPS est l’image officielle de Caddy, figée par empreinte et contrôlée couche par couche.
- Le script vérifie les fichiers, copie la base, garde `canevif-donnees` et les réglages ajoutés à la main. Une étape qui échoue, `Ctrl+C` ou une coupure du PC : l’installation d’avant revient, tout de suite ou à la commande suivante.
- `-Reseau` ouvre aux PC du réseau, `-Inscription fermee` empêche d’y créer un compte, `-PreparerHttps` prépare un PC sans Docker Hub, `-IaAdresse`, `-IaModele`, `-IaCle` et `-SansIa` règlent l’IA. Le guide dit ce que l’ouverture au réseau expose.
- La fenêtre Partager dit que HTTPS manque, au lieu de « Fermé sur cette installation ».

### C · L’administration générale

- Le script l’installe, puis demande l’adresse de la personne qui administre. Sans réponse, personne ne l’est.
- Elle a son entrée en bas de la colonne de l’accueil. Celle d’un espace s’appelle maintenant « Administration de l’espace », et les pages commencent par « Espace … » ou « Toute l’installation ».

### Passage à PostgreSQL

`compose.https.yaml` donne la même chose avec Compose, par-dessus `compose.postgres.yaml` ; `https-postgres.sh` le prouve. À l’étape B2 du lot 44, `canevif.ps1` devra lancer Compose au lieu de `docker run`. Restent valables : le port, le volume des certificats, `Caddyfile`, les questions posées et les règles de reprise. Sur PostgreSQL, l’administration générale s’installe par `server/postgres/manage.mjs migrate --contract application-administration` (commande complète dans l’essai).

**Limites.** **Windows réel, Docker Desktop, son pare-feu et un deuxième PC n’ont pas été essayés** : PowerShell 7 sous Linux seulement, syntaxe contrôlée pour Windows PowerShell 5.1. Le navigateur avertit que le certificat est inconnu. Canevif voit tout le réseau sous une seule adresse, donc les limites de connexion sont communes. L’adresse change une fois, de `http://localhost:4173` à `https://localhost:8443` : les liens déjà donnés sont à renvoyer. L’essai PostgreSQL du guide n’installe pas l’administration générale.

### Relecture de sécurité

Une relecture, aucun point bloquant, quatre importants, tous corrigés dans `canevif.ps1` :

1. Une mise à jour coupée à la toute fin, puis servie des jours, était défaite au lancement suivant : le travail se perdait. Elle se termine maintenant. Si elle ne répond plus, ses données sont d’abord copiées sur le PC.
2. Une copie interne oubliée par une coupure pouvait remplacer la base. Elle ne sert plus que pendant la mise à jour qui l’a faite.
3. Un fichier du serveur HTTPS trafiqué passait le contrôle avec les bonnes couches et un autre programme de départ. Ses réglages sont contrôlés aussi, et le programme est imposé.
4. `-Retour` pouvait rouvrir le réseau ou l’inscription sans le dire. Il s’arrête et demande `-Rouvrir`.

Mineurs corrigés : un autre onglet ne réécrit plus la dernière vue après une déconnexion ; un `MONAPP_VISITOR_LINKS=0` choisi est gardé ; le guide dit la portée de l’ouverture au réseau et le cumul des copies.

**Restent à accepter par le propriétaire :**

- **Caddy 2.11.9 a 13 failles connues de gravité haute** (Trivy, 24 décembre 2026). Une est joignable sans compte, vérifié sur une instance jetable : un message de 60 Ko occupe un cœur plus de dix secondes. Exception préparée, non acceptée : [EXC-05](../../../docs/security/controls.md#exc-05--failles-de-caddy). Ni Dependabot ni la fabrication du ZIP ne surveillent cette image. nginx, HAProxy et Traefik officiels ont tous au moins une faille haute ce jour-là, dans BusyBox, qu’ils n’appellent pas.
- Une adresse de compte n’est pas vérifiée : désigner la personne qui administre avant d’ouvrir au réseau.
- Les copies de la base ont les droits du dossier où elles sont.

## Contrôles joués

- `pnpm check`, `pnpm build`, textes anglais complets.
- Suite produit : 3 678 essais, 67 sautés, 17 tombés pendant que d’autres suites tournaient ; leurs 14 fichiers rejoués seuls passent, 147 sur 147.
- Chromium, Firefox et WebKit, 1440 et 390 px : dernière vue, fenêtre Partager, administration générale, 27 parcours par moteur, puis dernière vue rejouée après la relecture.
- Chromium : les 174 fichiers qui rechargent un tableau. Trois parcours attendaient l’ancienne vue et ont été adaptés. `board-mermaid-export` (branches d’une carte mentale) dépasse son temps ici, et de la même façon sur la version d’avant ce lot.
- `canevif.ps1`, avec la vraie image : installation neuve, mise à jour depuis `7d206f3` et `c2e490e`, retour ; échec puis coupure à chaque commande, à la mise à jour et au retour (coupé après sa toute dernière commande, un retour est complet : le relancer ramène la nouvelle version) ; les treize blocs du guide ; `https-postgres.sh`.
- Écrans regardés aux deux largeurs : accueil, fenêtre Partager, administration d’un espace.

## Décisions prises en autonomie

- **Par navigateur, pas par compte.** L’aide publique de Mural ne dit ni où la dernière vue est gardée, ni ce que devient une vue de départ au retour (recherches du 24 décembre 2026 dans support.mural.co et learning.mural.co). Autre option : une table au serveur, donc un changement de schéma. Retour en arrière : retirer `readLastView` de `src/App.tsx` et de `src/visitor/use-visitor-visit.ts`.
- **Une session expirée garde les vues**, seule une déconnexion demandée les efface : la personne reprend où elle était après s’être reconnectée. Elles ne contiennent que des identifiants de tableaux et des coordonnées.
- **Le motif « HTTPS manque » est dit au propriétaire du tableau**, pas seulement à qui administre : l’adresse du navigateur le montre déjà. Autre option : une phrase vague pour les autres.
- **Un serveur HTTPS à part, avec un certificat fabriqué sur le PC.** Autres options : HTTPS dans Canevif lui-même, ou un certificat public, qui demande un nom de domaine. Le script n’ajoute aucune autorité au magasin de Windows.
- **Caddy n’est pas dans le ZIP** : 25 Mo de plus, et une image à suivre pour ses failles. `-PreparerHttps` couvre le PC sans Internet.
- **L’inscription reste ouverte par défaut**, comme avant : la fermer d’office empêcherait de créer le premier compte.
